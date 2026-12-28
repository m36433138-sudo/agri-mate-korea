-- 사업자 나누기 + 지출 증빙 (0143)
-- 직원에게 사업자를 묻지 않는다: 직접 고른 값 → 계산서 → 통장·카드 → 규칙 순서로 알아내고, 모르는 것만 관리자 목록에 남긴다.
-- 규칙(company_rules)을 하나도 정하지 않아도 다른 기능은 지금 그대로 돈다. 기존 행은 고치지 않는다.

-- ── 1. 규칙 · 직접 고른 값 ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.company_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('기계 판매','부품 판매','수리','보험수리','매입','지출','현금','급여','재고')),
  branch text CHECK (branch IN ('장흥','강진')),   -- null = 모든 지점
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  valid_from date NOT NULL DEFAULT '2000-01-01',
  created_by_name text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS company_rules_key ON public.company_rules (scope, coalesce(branch, ''), valid_from);

-- 거래 하나의 사업자를 사람이 고른 값. 표마다 칸을 더하지 않고 여기 하나에 모은다(거래 입력처럼 머리 행이 없는 것도 고를 수 있게).
CREATE TABLE IF NOT EXISTS public.company_picks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  origin text NOT NULL CHECK (origin IN ('repair','part_sale','machine','slip','manual','insurance','purchase','expense','vendor_payment','payment','cash')),
  ref_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  picked_by_name text, picked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (origin, ref_id)
);
ALTER TABLE public.company_cards ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id);

ALTER TABLE public.company_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_picks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_rules, public.company_picks FROM anon, authenticated;
GRANT SELECT ON public.company_rules, public.company_picks TO authenticated;
GRANT ALL ON public.company_rules, public.company_picks TO service_role;
DROP POLICY IF EXISTS "accounting read company rules" ON public.company_rules;
CREATE POLICY "accounting read company rules" ON public.company_rules FOR SELECT TO authenticated USING ((SELECT public._can_view_accounting()) OR (SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "accounting read company picks" ON public.company_picks;
CREATE POLICY "accounting read company picks" ON public.company_picks FOR SELECT TO authenticated USING ((SELECT public._can_view_accounting()) OR (SELECT public._can_view_bank()));
DROP TRIGGER IF EXISTS trg_audit ON public.company_rules;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.company_rules FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.company_picks;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.company_picks FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- ── 2. 어느 사업자 일인가 ─────────────────────────────────────────────────
-- 그날의 규칙. 지점 것이 먼저, 없으면 「모든 지점」. 지점을 모르면 두 지점이 같은 사업자일 때만 답한다.
CREATE OR REPLACE FUNCTION public._company_rule(p_scope text, p_branch text, p_on date)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH one AS (
    SELECT b.branch, (SELECT r.company_id FROM public.company_rules r
                       WHERE r.scope = p_scope AND (r.branch = b.branch OR r.branch IS NULL) AND r.valid_from <= coalesce(p_on, current_date)
                       ORDER BY (r.branch IS NOT NULL) DESC, r.valid_from DESC LIMIT 1) AS c
      FROM unnest(CASE WHEN p_branch IN ('장흥', '강진') THEN ARRAY[p_branch] ELSE ARRAY['장흥', '강진'] END) AS b(branch))
  SELECT CASE WHEN count(*) = count(o.c) AND count(DISTINCT o.c) = 1 THEN min(o.c::text)::uuid END FROM one o
$$;

CREATE OR REPLACE FUNCTION public._staff_branch(p_names text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.branch FROM public.employees e
   WHERE e.name = btrim(split_part(regexp_replace(coalesce(p_names, ''), '[/·]', ',', 'g'), ',', 1)) AND e.branch IN ('장흥', '강진')
   ORDER BY e.is_active DESC, e.created_at LIMIT 1
$$;

-- 거래의 업무·지점·날짜. 지점: 수리는 부품 창고 → 기사 지점(실적 현황과 같은 규칙), 기계 판매는 판매 직원 지점
CREATE OR REPLACE FUNCTION public._company_base(p_origin text, p_id uuid)
RETURNS TABLE (scope text, branch text, on_date date) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
BEGIN
  CASE p_origin
    WHEN 'repair' THEN RETURN QUERY
      SELECT '수리'::text, coalesce((SELECT rp.branch FROM public.repair_parts rp WHERE rp.repair_id = r.id GROUP BY rp.branch ORDER BY count(*) DESC, rp.branch LIMIT 1), public._staff_branch(r.technician)), r.repair_date
        FROM public.repairs r WHERE r.id = p_id;
    WHEN 'part_sale' THEN RETURN QUERY SELECT '부품 판매'::text, s.branch, s.sale_date FROM public.part_sales s WHERE s.id = p_id;
    WHEN 'machine' THEN RETURN QUERY
      SELECT '기계 판매'::text, public._staff_branch(m.salesperson), h.event_date FROM public.machine_sales_history h LEFT JOIN public.machines m ON m.id = h.machine_id WHERE h.id = p_id;
    WHEN 'slip' THEN RETURN QUERY
      SELECT CASE WHEN bool_or(l.item_code IS NOT NULL) OR NOT bool_or(l.item_name ~ '^(공임|출장)') THEN '부품 판매' ELSE '수리' END, min(l.stock_branch), min(l.entry_date)
        FROM public.ledger_entries l WHERE l.origin_type = 'slip' AND l.origin_id = p_id AND l.kind <> 'payment' HAVING count(*) > 0;
    WHEN 'insurance' THEN RETURN QUERY
      SELECT '보험수리'::text, i.branch, coalesce(i.repair_done_at, (i.completed_at AT TIME ZONE 'Asia/Seoul')::date, i.accident_date, (i.created_at AT TIME ZONE 'Asia/Seoul')::date) FROM public.insurance_repairs i WHERE i.id = p_id;
    WHEN 'purchase' THEN RETURN QUERY SELECT '매입'::text, p.branch, p.purchase_date FROM public.purchases p WHERE p.id = p_id;
    WHEN 'expense' THEN RETURN QUERY SELECT '지출'::text, e.branch, e.expense_date FROM public.expenses e WHERE e.id = p_id;
    WHEN 'vendor_payment' THEN RETURN QUERY SELECT '매입'::text, NULL::text, v.paid_date FROM public.vendor_payments v WHERE v.id = p_id;
    WHEN 'payment' THEN RETURN QUERY SELECT NULL::text, NULL::text, f.paid_date FROM public.finance_payments f WHERE f.id = p_id;
    WHEN 'cash' THEN RETURN QUERY SELECT '현금'::text, c.branch, c.entry_date FROM public.cash_book_entries c WHERE c.id = p_id;
    WHEN 'manual' THEN RETURN QUERY SELECT NULL::text, NULL::text, min(l.entry_date) FROM public.ledger_entries l WHERE l.origin_type = 'manual' AND l.origin_id = p_id HAVING count(*) > 0;
    ELSE RETURN;
  END CASE;
END $$;

-- 매출의 계산서: 같은 고객(청구받은 고객)·같은 금액·31일 안의 매출 계산서가 한 사업자 것뿐일 때만
CREATE OR REPLACE FUNCTION public._company_of_sale_invoice(p_customer uuid, p_total bigint, p_on date)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN count(DISTINCT i.company_id) = 1 THEN min(i.company_id::text)::uuid END
    FROM public.tax_invoices i
   WHERE i.direction = 'sales' AND i.customer_id = p_customer AND i.total_amount = p_total AND p_total <> 0 AND i.write_date BETWEEN p_on - 31 AND p_on + 31
$$;

-- how: 직접 · 계산서 · 통장 · 카드 · 규칙 · 확인 필요
CREATE OR REPLACE FUNCTION public._company_of(p_origin text, p_id uuid)
RETURNS TABLE (company_id uuid, how text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE _c uuid; _k text; _b record; _s record; _h record; _p uuid; _bank uuid; _tx uuid; _card uuid;
BEGIN
  IF p_id IS NULL THEN RETURN QUERY SELECT NULL::uuid, '확인 필요'::text; RETURN; END IF;
  SELECT x.company_id INTO _c FROM public.company_picks x WHERE x.origin = p_origin AND x.ref_id = p_id;
  IF _c IS NOT NULL THEN RETURN QUERY SELECT _c, '직접'::text; RETURN; END IF;

  -- 매입에 딸린 지출은 그 매입을, 반납·보상 중고는 그 판매를 따른다
  IF p_origin = 'expense' THEN
    SELECT p.id INTO _p FROM public.expenses e JOIN public.purchases p ON p.expense_group = e.receipt_group::text WHERE e.id = p_id LIMIT 1;
    IF _p IS NOT NULL THEN RETURN QUERY SELECT * FROM public._company_of('purchase', _p); RETURN; END IF;
  ELSIF p_origin = 'machine' THEN
    SELECT h.* INTO _h FROM public.machine_sales_history h WHERE h.id = p_id;
    IF FOUND AND _h.event_type <> 'sale' THEN
      SELECT s.id INTO _p FROM public.machine_sales_history s
       WHERE s.event_type = 'sale' AND s.machine_id = CASE WHEN _h.event_type = 'return' THEN _h.machine_id ELSE _h.related_machine_id END
         AND (s.id = _h.sale_history_id OR s.created_at <= _h.created_at OR _h.event_type = 'trade_in')
       ORDER BY (s.id = _h.sale_history_id) DESC NULLS LAST, s.created_at DESC LIMIT 1;
      IF _p IS NOT NULL THEN RETURN QUERY SELECT * FROM public._company_of('machine', _p); RETURN; END IF;
    END IF;
  END IF;

  IF p_origin IN ('purchase', 'expense') THEN
    SELECT CASE WHEN count(DISTINCT i.company_id) = 1 THEN min(i.company_id::text)::uuid END INTO _c
      FROM public.tax_invoice_links l JOIN public.tax_invoices i ON i.id = l.invoice_id WHERE l.target_type = p_origin AND l.target_id = p_id;
    IF _c IS NOT NULL THEN RETURN QUERY SELECT _c, '계산서'::text; RETURN; END IF;
  ELSIF p_origin IN ('repair', 'part_sale', 'machine', 'slip', 'manual') THEN
    -- 매출은 통장으로 정하지 않는다(다른 통장으로 받으면 「대신 받은 돈」이다). 계산서만 본다
    SELECT l.customer_id, sum(l.total_amount)::bigint AS total, min(l.entry_date) AS d INTO _s FROM public.ledger_entries l
     WHERE l.origin_type = p_origin AND l.origin_id = p_id AND l.kind = 'sale' AND l.item_name NOT LIKE '환불 지급%'
     GROUP BY l.customer_id ORDER BY 2 DESC LIMIT 1;
    IF FOUND THEN _c := public._company_of_sale_invoice(_s.customer_id, _s.total, _s.d); END IF;
    IF _c IS NOT NULL THEN RETURN QUERY SELECT _c, '계산서'::text; RETURN; END IF;
  END IF;

  IF p_origin = 'expense' THEN
    SELECT e.bank_account_id, e.bank_transaction_id, e.card_id INTO _bank, _tx, _card FROM public.expenses e WHERE e.id = p_id;
  ELSIF p_origin = 'vendor_payment' THEN
    SELECT v.bank_account_id, v.bank_transaction_id INTO _bank, _tx FROM public.vendor_payments v WHERE v.id = p_id;
  ELSIF p_origin = 'purchase' THEN SELECT p.card_id INTO _card FROM public.purchases p WHERE p.id = p_id;
  ELSIF p_origin = 'payment' THEN SELECT a.transaction_id INTO _tx FROM public.bank_tx_allocations a WHERE a.finance_payment_id = p_id LIMIT 1;
  END IF;
  _bank := coalesce((SELECT t.bank_account_id FROM public.bank_transactions t WHERE t.id = _tx), _bank);
  SELECT b.company_id INTO _c FROM public.bank_accounts b WHERE b.id = _bank;
  IF _c IS NOT NULL THEN RETURN QUERY SELECT _c, '통장'::text; RETURN; END IF;
  SELECT c.company_id INTO _c FROM public.company_cards c WHERE c.id = _card;
  IF _c IS NOT NULL THEN RETURN QUERY SELECT _c, '카드'::text; RETURN; END IF;

  SELECT * INTO _b FROM public._company_base(p_origin, p_id);
  IF FOUND AND _b.scope IS NOT NULL THEN _c := public._company_rule(_b.scope, _b.branch, _b.on_date); END IF;
  RETURN QUERY SELECT _c, CASE WHEN _c IS NULL THEN '확인 필요' ELSE '규칙' END;
END $$;

-- 부가세에 넣는 매출 줄(vat_summary 와 같은 장부 규칙)마다 사업자. 천년경영 줄은 거래 번호가 없어 고객 지점의 규칙으로만 본다
CREATE OR REPLACE FUNCTION public._company_sales(p_from date, p_to date)
RETURNS TABLE (line_id uuid, d date, src text, customer_id uuid, origin text, origin_id uuid, item text, spec text, qty numeric, tax_type text, supply bigint, vat bigint, total bigint, company_id uuid, how text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH s AS (SELECT public.ledger_switch_date() AS d),
  l AS MATERIALIZED (
    SELECT e.* FROM public.ledger_entries e, s
     WHERE e.kind = 'sale' AND coalesce(e.total_amount, 0) <> 0 AND e.entry_date BETWEEN p_from AND p_to
       AND ((e.book = 'new' AND e.entry_date < s.d) OR (e.book = 'app' AND e.entry_date >= s.d))
       AND coalesce(e.item_name, '') NOT LIKE '환불 지급%'),
  -- 거래마다 _company_of 와 같은 답을 한꺼번에 낸다(반년치 수천 건을 하나씩 부르면 느리다). 고칠 때 둘을 같이 고친다: companySplitSql.test.ts 가 비교한다
  t AS MATERIALIZED (SELECT DISTINCT ON (x.origin_type, x.origin_id) x.* FROM (
         SELECT origin_type, origin_id, customer_id, sum(total_amount)::bigint AS total, min(entry_date) AS d,
                bool_or(item_code IS NOT NULL) OR NOT bool_or(item_name ~ '^(공임|출장)') AS parts, min(stock_branch) AS sb
           FROM l WHERE book = 'app' AND origin_id IS NOT NULL AND origin_type <> 'machine' GROUP BY 1, 2, 3) x ORDER BY x.origin_type, x.origin_id, x.total DESC),
  b AS MATERIALIZED (
    SELECT t.*, pk.company_id AS pick_c, CASE WHEN pk.company_id IS NULL THEN public._company_of_sale_invoice(t.customer_id, t.total, t.d) END AS inv_c,
           CASE t.origin_type WHEN 'repair' THEN '수리' WHEN 'part_sale' THEN '부품 판매' WHEN 'slip' THEN CASE WHEN t.parts THEN '부품 판매' ELSE '수리' END END AS scope,
           CASE t.origin_type WHEN 'repair' THEN coalesce(rb.branch, public._staff_branch(r.technician)) WHEN 'part_sale' THEN ps.branch WHEN 'slip' THEN t.sb END AS branch,
           coalesce(r.repair_date, ps.sale_date, t.d) AS on_date
      FROM t LEFT JOIN public.company_picks pk ON pk.origin = t.origin_type AND pk.ref_id = t.origin_id
      LEFT JOIN public.repairs r ON t.origin_type = 'repair' AND r.id = t.origin_id LEFT JOIN public.part_sales ps ON t.origin_type = 'part_sale' AND ps.id = t.origin_id
      LEFT JOIN LATERAL (SELECT rp.branch FROM public.repair_parts rp WHERE t.origin_type = 'repair' AND rp.repair_id = t.origin_id GROUP BY rp.branch ORDER BY count(*) DESC, rp.branch LIMIT 1) rb ON true),
  ru AS MATERIALIZED (SELECT x.scope, x.branch, x.on_date, public._company_rule(x.scope, x.branch, x.on_date) AS c FROM (SELECT DISTINCT scope, branch, on_date FROM b WHERE scope IS NOT NULL AND pick_c IS NULL AND inv_c IS NULL) x),
  o AS MATERIALIZED (
    SELECT b.origin_type, b.origin_id, coalesce(b.pick_c, b.inv_c, ru.c) AS company_id, CASE WHEN b.pick_c IS NOT NULL THEN '직접' WHEN b.inv_c IS NOT NULL THEN '계산서' WHEN ru.c IS NOT NULL THEN '규칙' ELSE '확인 필요' END AS how
      FROM b LEFT JOIN ru ON b.pick_c IS NULL AND b.inv_c IS NULL AND ru.scope = b.scope AND ru.branch IS NOT DISTINCT FROM b.branch AND ru.on_date = b.on_date
    UNION ALL
    SELECT x.origin_type, x.origin_id, c.company_id, c.how FROM (SELECT DISTINCT origin_type, origin_id FROM l WHERE book = 'app' AND origin_type = 'machine' AND origin_id IS NOT NULL) x, LATERAL public._company_of('machine', x.origin_id) c),
  m AS MATERIALIZED (SELECT x.customer_id, x.entry_date, public._company_rule(CASE WHEN x.labor THEN '수리' ELSE '부품 판매' END, cu.branch, x.entry_date) AS rule_c,
                            public._company_of_sale_invoice(x.customer_id, x.total, x.entry_date) AS inv_c
          FROM (SELECT customer_id, entry_date, bool_or(item_name ~ '^(공임|출장)') AS labor, sum(total_amount)::bigint AS total FROM l WHERE book = 'new' GROUP BY 1, 2) x
          LEFT JOIN public.customers cu ON cu.id = x.customer_id)
  SELECT l.id, l.entry_date, CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END, l.customer_id, l.origin_type, l.origin_id, l.item_name, l.spec, l.quantity,
         coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END), coalesce(l.supply_amount, 0), coalesce(l.vat_amount, 0), l.total_amount,
         CASE WHEN l.book = 'app' THEN o.company_id ELSE coalesce(m.inv_c, m.rule_c) END,
         CASE WHEN l.book = 'app' THEN coalesce(o.how, '확인 필요') WHEN m.inv_c IS NOT NULL THEN '계산서' WHEN m.rule_c IS NOT NULL THEN '규칙' ELSE '확인 필요' END
    FROM l LEFT JOIN o ON l.book = 'app' AND o.origin_type = l.origin_type AND o.origin_id = l.origin_id
           LEFT JOIN m ON l.book = 'new' AND m.customer_id = l.customer_id AND m.entry_date = l.entry_date
$$;

-- ── 3. 규칙 표 · 추천 · 저장 ──────────────────────────────────────────────
-- 추천은 지난 1년 자료에서 가장 많이 나온 사업자. 저장하기 전에는 아무 데도 쓰지 않는다.
CREATE OR REPLACE FUNCTION public.company_rules_board()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _out jsonb;
BEGIN
  IF NOT (public._can_view_accounting() OR public._can_view_bank()) THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  WITH seen AS (
    -- 1순위: 그 업무의 거래에 이미 붙은 계산서·통장·카드
    SELECT CASE q.o WHEN 'purchase' THEN '매입' ELSE '지출' END AS scope, q.branch, c.company_id, 1 AS rank, '계산서·통장·카드' AS why
      FROM (SELECT 'purchase' AS o, p.id, p.branch FROM public.purchases p WHERE p.purchase_date > _t - 365
            UNION ALL SELECT 'expense', e.id, e.branch FROM public.expenses e WHERE e.expense_date > _t - 365
                         AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group = e.receipt_group::text)) q,
           LATERAL public._company_of(q.o, q.id) c WHERE c.how IN ('계산서', '통장', '카드', '직접') AND q.branch IN ('장흥', '강진')
    UNION ALL
    SELECT CASE x.origin WHEN 'machine' THEN '기계 판매' WHEN 'repair' THEN '수리' ELSE '부품 판매' END, cu.branch, x.company_id, 1, '매출 계산서'
      FROM (SELECT DISTINCT s.origin, s.origin_id, s.customer_id, s.company_id FROM public._company_sales(_t - 365, _t) s WHERE s.src = 'app' AND s.how IN ('계산서', '직접')) x JOIN public.customers cu ON cu.id = x.customer_id AND cu.branch IN ('장흥', '강진')
    UNION ALL
    -- 2순위: 그 지점 고객에게 끊은 매출 계산서
    SELECT s.scope, cu.branch, i.company_id, 2, '이 지점 고객에게 끊은 계산서'
      FROM public.tax_invoices i JOIN public.customers cu ON cu.id = i.customer_id CROSS JOIN unnest(ARRAY['기계 판매', '부품 판매', '수리']) s(scope)
     WHERE i.direction = 'sales' AND i.write_date > _t - 365 AND cu.branch IN ('장흥', '강진')
    UNION ALL
    -- 3순위: 그 지점 통장의 주인
    SELECT s.scope, a.branch, a.company_id, 3, '이 지점 통장의 사업자'
      FROM public.bank_accounts a CROSS JOIN unnest(ARRAY['기계 판매', '부품 판매', '수리', '보험수리', '매입', '지출', '현금', '급여', '재고']) s(scope) WHERE a.is_active AND a.branch IN ('장흥', '강진')
  ), cnt AS (SELECT scope, branch, rank, company_id, why, count(*) AS n, sum(count(*)) OVER (PARTITION BY scope, branch, rank) AS total FROM seen GROUP BY 1, 2, 3, 4, 5),
  best AS (SELECT DISTINCT ON (scope, branch) * FROM cnt ORDER BY scope, branch, rank, n DESC, company_id)
  SELECT jsonb_build_object(
    'companies', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.company_name, 'entity_type', c.entity_type) ORDER BY c.sort_order, c.company_name) FROM public.companies c), '[]'::jsonb),
    'rules', coalesce((SELECT jsonb_agg(jsonb_build_object('scope', r.scope, 'branch', r.branch, 'company_id', r.company_id, 'valid_from', r.valid_from, 'by', r.created_by_name) ORDER BY r.scope, r.branch, r.valid_from) FROM public.company_rules r), '[]'::jsonb),
    'suggest', coalesce((SELECT jsonb_agg(jsonb_build_object('scope', b.scope, 'branch', b.branch, 'company_id', b.company_id, 'n', b.n, 'total', b.total, 'why', b.why)) FROM best b), '[]'::jsonb),
    'closed_through', public.accounting_closed_through()) INTO _out;
  RETURN _out;
END $$;

-- rows: [{scope, branch, company_id|null}], valid_from 이 없으면 「처음부터」(2000-01-01). 마감한 달의 사업자가 바뀌면 거절한다
CREATE OR REPLACE FUNCTION public.save_company_rules(p jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r jsonb; _from date := coalesce(nullif(p->>'valid_from', '')::date, '2000-01-01'); _closed date := public.accounting_closed_through();
        _scope text; _branch text; _c uuid; _old uuid; _new uuid; _name text; _n int := 0; _b text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION '사업자를 정하는 것은 관리자만 할 수 있어요'; END IF;
  _name := left(coalesce(public._actor_name(auth.uid()), '관리자'), 40);
  PERFORM pg_advisory_xact_lock(hashtext('company_rules'));
  FOR _r IN SELECT * FROM jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) LOOP
    _scope := _r->>'scope'; _branch := nullif(_r->>'branch', ''); _c := nullif(_r->>'company_id', '')::uuid;
    FOREACH _b IN ARRAY CASE WHEN _branch IS NULL THEN ARRAY['장흥', '강진'] ELSE ARRAY[_branch] END LOOP
      -- 마감한 마지막 날의 답이 바뀌는지로 본다(아직 정하지 않았던 칸을 채우는 것은 된다)
      _old := CASE WHEN _closed IS NOT NULL THEN public._company_rule(_scope, _b, _closed) END;
      IF _old IS NOT NULL AND _from <= _closed AND _old IS DISTINCT FROM _c THEN PERFORM public._close_refuse(_closed, '사업자는'); END IF;
    END LOOP;
    IF _c IS NULL THEN
      DELETE FROM public.company_rules WHERE scope = _scope AND branch IS NOT DISTINCT FROM _branch AND valid_from >= _from;
    ELSE
      _new := NULL;
      UPDATE public.company_rules SET company_id = _c, created_by_name = _name, updated_at = now()
       WHERE scope = _scope AND branch IS NOT DISTINCT FROM _branch AND valid_from = _from RETURNING id INTO _new;
      IF _new IS NULL THEN INSERT INTO public.company_rules (scope, branch, company_id, valid_from, created_by_name) VALUES (_scope, _branch, _c, _from, _name); END IF;
    END IF;
    _n := _n + 1;
  END LOOP;
  RETURN _n;
END $$;

-- ── 4. 모르는 것 · 직접 고르기 · 나눠 보기 · 사업자끼리 ──────────────────────
CREATE OR REPLACE FUNCTION public._company_label(p_origin text, p_id uuid)
RETURNS TABLE (title text, party text, branch text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_origin = 'purchase' THEN
    RETURN QUERY SELECT coalesce((SELECT string_agg(i.name, ', ' ORDER BY i.line_no) FROM (SELECT * FROM public.purchase_items x WHERE x.purchase_id = p.id ORDER BY x.line_no LIMIT 2) i), '매입'), p.vendor_name, NULL::text
                   FROM public.purchases p WHERE p.id = p_id;
  ELSIF p_origin = 'expense' THEN
    RETURN QUERY SELECT coalesce(nullif(e.description, ''), e.category), e.vendor, NULL::text FROM public.expenses e WHERE e.id = p_id;
  ELSE
    RETURN QUERY SELECT left(min(l.item_name), 80), min(c.name), min(c.branch) FROM public.ledger_entries l LEFT JOIN public.customers c ON c.id = l.customer_id
                  WHERE l.origin_type = p_origin AND l.origin_id = p_id AND l.kind = 'sale' AND l.item_name NOT LIKE '환불 지급%';
  END IF;
END $$;

-- 기간의 매입과, 매입에 딸리지 않은 지출마다 사업자
CREATE OR REPLACE FUNCTION public._company_buys(p_from date, p_to date)
RETURNS TABLE (origin text, ref_id uuid, d date, amount bigint, company_id uuid, how text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT 'purchase', p.id, p.purchase_date, CASE WHEN p.is_return THEN -p.total_amount ELSE p.total_amount END, c.company_id, c.how
    FROM public.purchases p, LATERAL public._company_of('purchase', p.id) c WHERE p.purchase_date BETWEEN p_from AND p_to
  UNION ALL
  SELECT 'expense', e.id, e.expense_date, round(e.amount)::bigint, c.company_id, c.how
    FROM public.expenses e, LATERAL public._company_of('expense', e.id) c
   WHERE e.expense_date BETWEEN p_from AND p_to AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group = e.receipt_group::text)
$$;

CREATE OR REPLACE FUNCTION public.company_split(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요(1년까지)'; END IF;
  WITH l AS MATERIALIZED (SELECT * FROM public._company_sales(p_from, p_to)),
  q AS MATERIALIZED (
    SELECT s.origin, s.origin_id AS ref_id, min(s.d) AS d, sum(s.total)::bigint AS amount, min(s.company_id::text)::uuid AS company_id, min(s.how) AS how FROM l s WHERE s.src = 'app' AND s.origin_id IS NOT NULL GROUP BY 1, 2
    UNION ALL SELECT * FROM public._company_buys(p_from, p_to)),
  g AS (SELECT CASE WHEN q.origin IN ('purchase', 'expense') THEN q.origin ELSE 'sale' END AS kind, q.company_id, q.how, count(*)::int AS n, sum(q.amount)::bigint AS amount FROM q GROUP BY 1, 2, 3),
  mj AS (SELECT s.company_id, s.how, count(*)::int AS n, sum(s.total)::bigint AS amount FROM l s WHERE s.src = 'mj' GROUP BY 1, 2)
  SELECT jsonb_build_object(
    'has_rules', EXISTS (SELECT 1 FROM public.company_rules),
    'groups', coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM g), '[]'::jsonb) || coalesce((SELECT jsonb_agg(to_jsonb(mj) || '{"kind":"mj"}'::jsonb) FROM mj), '[]'::jsonb),
    'unknown_n', (SELECT count(*)::int FROM q WHERE q.company_id IS NULL),
    'unknown', coalesce((SELECT jsonb_agg(to_jsonb(u) ORDER BY u.d DESC) FROM (
        -- guess: 지점을 몰라 못 정한 매출은 고객의 지점으로 어림한 추천(누르기 전에는 쓰지 않는다)
        SELECT q.origin, q.ref_id AS id, q.d, q.amount, t.title, t.party, b.branch, b.scope, public._company_rule(coalesce(b.scope, '부품 판매'), t.branch, q.d) AS guess
          FROM (SELECT * FROM q WHERE q.company_id IS NULL ORDER BY q.d DESC LIMIT 200) q
          LEFT JOIN LATERAL public._company_label(q.origin, q.ref_id) t ON true LEFT JOIN LATERAL public._company_base(q.origin, q.ref_id) b ON true) u), '[]'::jsonb),
    'picked', coalesce((SELECT jsonb_agg(to_jsonb(u) ORDER BY u.d DESC) FROM (
        SELECT q.origin, q.ref_id AS id, q.d, q.amount, q.company_id, t.title, t.party FROM (SELECT * FROM q WHERE q.how = '직접' ORDER BY q.d DESC LIMIT 100) q
          LEFT JOIN LATERAL public._company_label(q.origin, q.ref_id) t ON true) u), '[]'::jsonb)) INTO _out;
  RETURN _out;
END $$;

-- p: {items:[{origin,id}], company_id|null(규칙대로)}. 마감한 날의 거래는 모르던 것을 채우는 것만 된다
CREATE OR REPLACE FUNCTION public.set_company_pick(p jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i jsonb; _c uuid := nullif(p->>'company_id', '')::uuid; _o text; _id uuid; _b record; _now uuid; _after uuid; _name text; _n int := 0;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '거래의 사업자를 고를 권한이 없어요'; END IF;
  IF jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION '한 번에 300건까지 고를 수 있어요'; END IF;
  IF _c IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.companies x WHERE x.id = _c) THEN RAISE EXCEPTION '사업자를 찾지 못했어요'; END IF;
  _name := left(coalesce(public._actor_name(auth.uid()), '직원'), 40);
  FOR _i IN SELECT * FROM jsonb_array_elements(p->'items') LOOP
    _o := _i->>'origin'; _id := (_i->>'id')::uuid;
    PERFORM pg_advisory_xact_lock(hashtext('company_pick|' || _o || '|' || _id));
    SELECT * INTO _b FROM public._company_base(_o, _id);
    IF NOT FOUND THEN RAISE EXCEPTION '거래를 찾지 못했어요. 그 사이 지워졌을 수 있어요'; END IF;
    SELECT x.company_id INTO _now FROM public._company_of(_o, _id) x;
    IF _c IS NULL THEN DELETE FROM public.company_picks WHERE origin = _o AND ref_id = _id;
    ELSE INSERT INTO public.company_picks (origin, ref_id, company_id, picked_by_name) VALUES (_o, _id, _c, _name)
           ON CONFLICT (origin, ref_id) DO UPDATE SET company_id = excluded.company_id, picked_by_name = excluded.picked_by_name, picked_at = now(); END IF;
    SELECT x.company_id INTO _after FROM public._company_of(_o, _id) x;
    IF _now IS NOT NULL AND _after IS DISTINCT FROM _now AND public._is_closed_date(_b.on_date) THEN PERFORM public._close_refuse(_b.on_date, '거래의 사업자는'); END IF;
    _n := _n + 1;
  END LOOP;
  RETURN _n;
END $$;

-- 사업자끼리 정리할 것: 통장 이체, 대신 받은 돈, 대신 낸 돈, 사업자가 다른 창고 이동. 보여 주기만 한다
CREATE OR REPLACE FUNCTION public.company_between(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요(1년까지)'; END IF;
  WITH moved AS (
    SELECT '통장 이체'::text AS kind, t.tx_date AS d, a.company_id AS from_c, coalesce(b.company_id, b2.company_id) AS to_c, t.amount::bigint AS amount, coalesce(t.counterparty, t.description, '') AS note, t.id AS ref
      FROM public.bank_transactions t JOIN public.bank_accounts a ON a.id = t.bank_account_id LEFT JOIN public.bank_accounts b ON b.id = t.to_account_id
      LEFT JOIN public.bank_transactions pt ON pt.id = t.pair_tx_id LEFT JOIN public.bank_accounts b2 ON b2.id = pt.bank_account_id
     WHERE t.direction = 'out' AND t.inter_company AND t.tx_date BETWEEN p_from AND p_to
  ), got AS (
    -- 고객이 낸 돈: 그 고객의 지난 1년 매출이 한 사업자 것뿐인데 다른 사업자 통장으로 들어왔다
    SELECT t.tx_date AS d, a.company_id AS bank_c, al.customer_id, sum(al.amount)::bigint AS amount, t.id AS ref
      FROM public.bank_tx_allocations al JOIN public.bank_transactions t ON t.id = al.transaction_id JOIN public.bank_accounts a ON a.id = t.bank_account_id
     WHERE al.customer_id IS NOT NULL AND t.direction = 'in' AND t.tx_date BETWEEN p_from AND p_to GROUP BY 1, 2, 3, 5
  ), owner AS (
    SELECT g.customer_id, CASE WHEN count(DISTINCT s.company_id) = 1 AND bool_and(s.company_id IS NOT NULL) THEN min(s.company_id::text)::uuid END AS c
      FROM (SELECT DISTINCT customer_id FROM got) g JOIN public._company_sales(p_from - 365, p_to) s ON s.customer_id = g.customer_id GROUP BY 1
  ), instead_in AS (
    SELECT '대신 받은 돈'::text, g.d, g.bank_c, o.c, g.amount, coalesce(cu.name, ''), g.ref
      FROM got g JOIN owner o ON o.customer_id = g.customer_id AND o.c IS NOT NULL AND o.c <> g.bank_c LEFT JOIN public.customers cu ON cu.id = g.customer_id
  ), instead_out AS (
    -- 계산서나 직접 고른 사업자와 돈이 나간 통장의 사업자가 다르다: 낸 쪽이 받을 돈
    SELECT '대신 낸 돈'::text, e.expense_date, c.company_id, a.company_id, round(e.amount)::bigint, coalesce(e.vendor, e.description), e.id
      FROM public.expenses e JOIN public.bank_accounts a ON a.id = e.bank_account_id, LATERAL public._company_of('expense', e.id) c
     WHERE e.expense_date BETWEEN p_from AND p_to AND c.company_id IS NOT NULL AND c.company_id <> a.company_id
    UNION ALL
    SELECT '대신 낸 돈', v.paid_date, o.c, a.company_id, v.amount, ve.name, v.id
      FROM public.vendor_payments v JOIN public.bank_accounts a ON a.id = v.bank_account_id JOIN public.vendors ve ON ve.id = v.vendor_id
      JOIN LATERAL (SELECT CASE WHEN count(DISTINCT c.company_id) = 1 AND bool_and(c.company_id IS NOT NULL) THEN min(c.company_id::text)::uuid END AS c
                      FROM public.purchases p, LATERAL public._company_of('purchase', p.id) c WHERE p.vendor_id = v.vendor_id AND p.purchase_date BETWEEN v.paid_date - 365 AND v.paid_date) o ON o.c IS NOT NULL AND o.c <> a.company_id
     WHERE v.paid_date BETWEEN p_from AND p_to
  ), parts AS (
    -- 창고 이동: 재고 주인이 다를 때만. 금액은 지금 매입가(모르면 얀마 공급가)로 어림한 값
    SELECT '부품 이동'::text, (x.created_at AT TIME ZONE 'Asia/Seoul')::date, public._company_rule('재고', x.to_branch, (x.created_at AT TIME ZONE 'Asia/Seoul')::date), public._company_rule('재고', x.from_branch, (x.created_at AT TIME ZONE 'Asia/Seoul')::date),
           (SELECT coalesce(sum(i.quantity * coalesce(public._inv_ref_cost(i.part_code, (SELECT v.purchase_price FROM public.inventory v WHERE v.part_code = i.part_code AND v.branch = x.to_branch LIMIT 1)::int), 0)), 0)::bigint FROM public.part_transfer_items i WHERE i.transfer_id = x.id),
           x.from_branch || ' → ' || x.to_branch || ' ' || (SELECT count(*) FROM public.part_transfer_items i WHERE i.transfer_id = x.id) || '가지', x.id
      FROM public.part_transfers x WHERE (x.created_at AT TIME ZONE 'Asia/Seoul')::date BETWEEN p_from AND p_to
  ), rows AS (
    SELECT * FROM moved UNION ALL SELECT * FROM instead_in UNION ALL SELECT * FROM instead_out
    UNION ALL SELECT p.* FROM parts AS p(kind, d, from_c, to_c, amount, note, ref) WHERE p.from_c IS NOT NULL AND p.to_c IS NOT NULL AND p.from_c <> p.to_c)
  SELECT jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object('kind', r.kind, 'd', r.d, 'from', r.from_c, 'to', r.to_c, 'amount', r.amount, 'note', r.note, 'ref', r.ref) ORDER BY r.d DESC, r.kind), '[]'::jsonb),
                            'has_stock_rule', EXISTS (SELECT 1 FROM public.company_rules x WHERE x.scope = '재고')) INTO _out FROM rows r;
  RETURN _out;
END $$;

-- ── 5. 지출 증빙 ────────────────────────────────────────────────────────
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS proof_type text;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS vat_deductible boolean;          -- null = 아직 안 정함
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS no_deduct_reason text;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS guests text;                     -- 접대: 누구와
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS proof_checked_by text;           -- 사람이 고른 줄만 이름이 있다(없으면 전산이 채운 값)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'expenses_proof_check') THEN
    ALTER TABLE public.expenses ADD CONSTRAINT expenses_proof_check CHECK (
      (proof_type IS NULL OR proof_type IN ('세금계산서','계산서','카드','현금영수증','간이영수증','없음'))
      AND (no_deduct_reason IS NULL OR no_deduct_reason IN ('접대','승용차','면세 관련','사업과 무관','계산서 없음'))
      AND (guests IS NULL OR char_length(guests) <= 200));
  END IF;
END $$;

-- 저장할 때 저절로 채우는 규칙. src/lib/expenseProof.ts 의 guessProof 와 같이 고친다
CREATE OR REPLACE FUNCTION public._proof_guess(p_source text, p_method text, p_card uuid)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN p_source = 'tax_invoice' THEN '세금계산서' WHEN p_card IS NOT NULL OR coalesce(p_method, '') ~ '카드' THEN '카드' WHEN coalesce(p_method, '') ~ '현금영수증' THEN '현금영수증' END
$$;
-- 공제: 접대는 안 됨, 간이영수증·없음은 안 됨, 계산서(면세)는 안 됨, 기름·차량 유지는 트럭인지 승용차인지 몰라 묻는다
CREATE OR REPLACE FUNCTION public._deduct_guess(p_category text, p_proof text)
RETURNS TABLE (ok boolean, reason text) LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN p_category = '접대' THEN false WHEN p_proof IN ('간이영수증', '없음', '계산서') THEN false WHEN p_category IN ('유류비', '차량 유지') THEN NULL WHEN p_proof IN ('세금계산서', '카드', '현금영수증') THEN true END,
         CASE WHEN p_category = '접대' THEN '접대' WHEN p_proof IN ('간이영수증', '없음') THEN '계산서 없음' WHEN p_proof = '계산서' THEN '면세 관련' END
$$;

CREATE OR REPLACE FUNCTION public.expenses_proof_fill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _g record; _last record;
BEGIN
  IF coalesce(current_setting('app.restoring', true), '') = 'on' OR NEW.proof_checked_by IS NOT NULL THEN RETURN NEW; END IF;
  -- 등록할 때 사람이 공제를 골라 보냈으면 고른 사람을 적고 그대로 둔다
  IF TG_OP = 'INSERT' AND NEW.vat_deductible IS NOT NULL THEN
    NEW.proof_checked_by := left(coalesce(public._actor_name(auth.uid()), '직원'), 40);
    NEW.proof_type := coalesce(NEW.proof_type, public._proof_guess(NEW.source, NEW.payment_method, NEW.card_id));
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.category, NEW.payment_method, NEW.card_id) IS NOT DISTINCT FROM (OLD.category, OLD.payment_method, OLD.card_id) THEN RETURN NEW; END IF;
    -- 분류·결제를 고치면 전산이 채웠던 값도 다시 채운다
    NEW.proof_type := public._proof_guess(NEW.source, NEW.payment_method, NEW.card_id); NEW.vat_deductible := NULL; NEW.no_deduct_reason := NULL;
  END IF;
  NEW.proof_type := coalesce(NEW.proof_type, public._proof_guess(NEW.source, NEW.payment_method, NEW.card_id));
  IF NEW.vat_deductible IS NULL THEN
    SELECT * INTO _g FROM public._deduct_guess(NEW.category, NEW.proof_type);
    NEW.vat_deductible := _g.ok; NEW.no_deduct_reason := _g.reason;
    -- 같은 카드·같은 분류를 사람이 고른 적이 있으면 그대로(트럭 주유 카드를 매번 묻지 않게)
    IF _g.ok IS NULL AND NEW.card_id IS NOT NULL THEN
      SELECT e.vat_deductible AS ok, e.no_deduct_reason AS reason INTO _last FROM public.expenses e
       WHERE e.card_id = NEW.card_id AND e.category = NEW.category AND e.proof_checked_by IS NOT NULL AND e.vat_deductible IS NOT NULL ORDER BY e.expense_date DESC, e.created_at DESC LIMIT 1;
      IF FOUND THEN NEW.vat_deductible := _last.ok; NEW.no_deduct_reason := _last.reason; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS expenses_proof_fill ON public.expenses;
CREATE TRIGGER expenses_proof_fill BEFORE INSERT OR UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.expenses_proof_fill();

-- 지출마다 지금의 증빙·공제. 예전 줄(칸이 빈 줄)은 저장하지 않고 같은 규칙으로 계산만 한다. 계산서와 이어졌으면 증빙은 계산서다
CREATE OR REPLACE FUNCTION public._expense_vat(p_from date, p_to date)
RETURNS TABLE (id uuid, d date, vendor text, category text, description text, amount bigint, vat bigint, branch text, method text, proof text, ok boolean, reason text, guests text, checked_by text, linked boolean, owned boolean, company_id uuid, how text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.id, e.expense_date, e.vendor, e.category, e.description, round(e.amount)::bigint, round(coalesce(e.vat, 0))::bigint, e.branch, e.payment_method, x.proof,
         CASE WHEN e.proof_checked_by IS NOT NULL OR e.vat_deductible IS NOT NULL THEN e.vat_deductible ELSE g.ok END,
         CASE WHEN e.proof_checked_by IS NOT NULL OR e.vat_deductible IS NOT NULL THEN e.no_deduct_reason ELSE g.reason END,
         e.guests, e.proof_checked_by, inv.tax IS NOT NULL, own.y, c.company_id, c.how
    FROM public.expenses e
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group = e.receipt_group::text) AS y) own
    CROSS JOIN LATERAL (SELECT min(CASE WHEN i.tax_type = '면세' THEN '계산서' ELSE '세금계산서' END) AS tax FROM public.tax_invoice_links l JOIN public.tax_invoices i ON i.id = l.invoice_id WHERE l.target_type = 'expense' AND l.target_id = e.id) inv
    CROSS JOIN LATERAL (SELECT coalesce(inv.tax, e.proof_type, public._proof_guess(e.source, e.payment_method, e.card_id)) AS proof) x
    CROSS JOIN LATERAL public._deduct_guess(e.category, x.proof) g
    CROSS JOIN LATERAL public._company_of('expense', e.id) c
   WHERE e.expense_date BETWEEN p_from AND p_to
$$;

-- 사람이 고치기: p {ids[], proof_type?, deductible? (true|false), reason?, guests?}. 보낸 칸만 바꾼다. 이미 신고한 기간은 0144 의 문지기가 막는다
CREATE OR REPLACE FUNCTION public.set_expense_proof(p jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _ids uuid[]; _n int; _proof text := nullif(p->>'proof_type', ''); _ok boolean := (p->>'deductible')::boolean; _why text := nullif(p->>'reason', ''); _name text;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'manage_expenses') OR public._can_manage_tax_invoices()) THEN RAISE EXCEPTION '지출을 고칠 권한이 없어요'; END IF;
  SELECT array_agg(DISTINCT x::uuid) INTO _ids FROM jsonb_array_elements_text(coalesce(p->'ids', '[]'::jsonb)) x;
  IF coalesce(cardinality(_ids), 0) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION '한 번에 500건까지 고칠 수 있어요'; END IF;
  IF _ok = false AND _why IS NULL THEN RAISE EXCEPTION '공제가 안 되는 까닭을 골라 주세요'; END IF;
  IF p ? 'vat' AND (cardinality(_ids) > 1 OR EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = _ids[1] AND abs(coalesce((p->>'vat')::numeric, 0)) > abs(e.amount) / 11 + 10)) THEN
    RAISE EXCEPTION '부가세는 금액의 11분의 1을 넘을 수 없어요'; END IF;
  _name := left(coalesce(public._actor_name(auth.uid()), '직원'), 40);
  UPDATE public.expenses e SET
    proof_type = coalesce(_proof, e.proof_type, public._proof_guess(e.source, e.payment_method, e.card_id)),
    vat_deductible = CASE WHEN p ? 'deductible' THEN _ok ELSE e.vat_deductible END,
    no_deduct_reason = CASE WHEN p ? 'deductible' THEN CASE WHEN _ok = false THEN _why END ELSE e.no_deduct_reason END,
    vat = CASE WHEN p ? 'vat' THEN (p->>'vat')::numeric ELSE e.vat END,
    guests = CASE WHEN p ? 'guests' THEN nullif(left(btrim(p->>'guests'), 200), '') ELSE e.guests END,
    proof_checked_by = _name
   WHERE e.id = ANY (_ids);
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n <> cardinality(_ids) THEN RAISE EXCEPTION '지출을 찾지 못했어요. 그 사이 지워졌을 수 있어요'; END IF;
  RETURN _n;
END $$;

-- ── 6. 권한 ────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public._company_rule(text, text, date), public._staff_branch(text), public._company_base(text, uuid), public._company_of_sale_invoice(uuid, bigint, date), public._company_of(text, uuid),
  public._company_sales(date, date), public._company_label(text, uuid), public._company_buys(date, date), public._proof_guess(text, text, uuid), public._deduct_guess(text, text), public.expenses_proof_fill(), public._expense_vat(date, date),
  public.company_rules_board(), public.save_company_rules(jsonb), public.company_split(date, date), public.set_company_pick(jsonb), public.company_between(date, date), public.set_expense_proof(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.company_rules_board(), public.save_company_rules(jsonb), public.company_split(date, date), public.set_company_pick(jsonb), public.company_between(date, date), public.set_expense_proof(jsonb) TO authenticated;

-- 짧은 조회인데 실행 계획을 기계어로 옮기느라(jit) 1초씩 더 걸린다. 이 함수들에서만 끈다
ALTER FUNCTION public.company_rules_board() SET jit = off;
ALTER FUNCTION public.company_split(date, date) SET jit = off;
ALTER FUNCTION public.company_between(date, date) SET jit = off;
