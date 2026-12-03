-- 0069 거래 원장 빼기(−) 줄 · 천년경영 겹침 검토 · 기계 판매 손익
-- 1) 거래 입력에 빼기 줄: 수량이 음수인 줄(반납·반품·에누리·겹친 거래 취소)은 잔액에서 빠진다.
--    창고 부품을 빼기 줄로 넣으면 그 창고 재고로 되돌리고, 합계가 음수일 때 그 자리에서 돌려준 돈은 「환불 지급」 줄로 적는다
--    (기계 판매 취소의 「환불 지급」과 같은 방식). 전표를 지우면 delete_ledger_slip이 재고까지 되돌린다 (음수 수량이라 그대로 맞는다).
-- 2) 천년경영 겹침 검토: 장부 전환일 전에 천년경영(신천년)에 이미 적힌 거래를 앱에서 전환일 뒤 날짜로 또 저장하면 원장에 두 번 잡힌다
--    (예: 8/10 천년경영 「중고콤바인」 4,800만원을 12/3 앱에서 판매 처리). ledger_mj_overlaps가 같은 고객·같은 금액 짝을 찾고,
--    기계 판매는 set_machine_sale_date로 판매일을 천년경영 날짜로 옮기면(전환일 전) 원장 줄이 저절로 빠진다. 다른 거래면 표시해서 숨긴다.
-- 3) 기계 판매 손익: 판매 한 건(machine_sales_history 'sale')마다 매입가·부품대금·공임·기타 비용을 남겨
--    판매가 − (매입가 + 부품대금 + 공임 + 기타) = 남는 돈을 세금 신고 때 기간별로 본다.

-- ── 1) 거래 입력 빼기 줄 ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.post_ledger_slip(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _slip uuid := gen_random_uuid();
  _cust uuid := nullif(p->>'customer_id', '')::uuid;
  _date date := coalesce(nullif(p->>'entry_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _paid bigint := greatest(0, coalesce(nullif(p->>'paid', '')::bigint, 0));
  _refund bigint := greatest(0, coalesce(nullif(p->>'refund', '')::bigint, 0));
  _method text := nullif(btrim(coalesce(p->>'method', '')), '');
  _branch text := nullif(btrim(coalesce(p->>'branch', '')), '');
  _s date := public.ledger_switch_date();
  _total bigint := 0; _n int := 0; _l jsonb; _amt bigint; _qty numeric; _price bigint; _code text; _new int; _pname text; _acc uuid; _who text := public.my_employee_name();
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 거래를 넣을 수 있어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = _cust) THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF _date < _s THEN RAISE EXCEPTION '장부 전환일(%) 전 거래는 천년경영 기간이라 넣을 수 없어요', _s; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION '품목을 한 줄 이상 적어 주세요'; END IF;
  FOR _l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    IF btrim(coalesce(_l->>'name', '')) = '' THEN RAISE EXCEPTION '품목 이름을 적어 주세요'; END IF;
    -- 빼기 줄(반납·반품·에누리)은 수량이 음수
    _qty := coalesce(nullif(_l->>'qty', '')::numeric, 0);
    _price := coalesce(nullif(_l->>'unit_price', '')::bigint, -1);
    IF _qty = 0 OR _price < 0 THEN RAISE EXCEPTION '수량·단가를 확인해 주세요'; END IF;
    _amt := round(_qty * _price);
    _code := nullif(btrim(coalesce(_l->>'part_code', '')), '');
    _n := _n + 1;
    _total := _total + _amt;
    INSERT INTO public.ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_code, item_name, spec, quantity, unit_price,
                                       supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, staff, recorded_at, imported_by,
                                       origin_type, origin_id, stock_branch)
    VALUES (_cust, 'app', 'app:' || _slip || ':' || _n, 'app', _date, 'sale', _code, left(btrim(_l->>'name'), 300), nullif(btrim(coalesce(_l->>'spec', '')), ''),
            _qty, _price, round(_amt / 1.1), _amt - round(_amt / 1.1), _amt, 0, 0, _amt = 0, _who, now(), auth.uid(),
            'slip', _slip, CASE WHEN _code IS NOT NULL THEN _branch END);
    IF _code IS NOT NULL AND _branch IS NOT NULL THEN
      IF _qty <> trunc(_qty) THEN RAISE EXCEPTION '부품 수량은 정수로 적어 주세요 (%)', _code; END IF;
      -- 파는 줄은 재고에서 빼고, 빼기 줄(반품)은 재고로 되돌린다
      UPDATE public.inventory SET quantity = coalesce(quantity, 0) - _qty::int WHERE part_code = _code AND branch = _branch
      RETURNING quantity, part_name INTO _new, _pname;
      IF FOUND THEN
        INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
        VALUES (_branch, _code, coalesce(_pname, btrim(_l->>'name')), _new + _qty::int, _new, -_qty::int,
                CASE WHEN _qty < 0 THEN '거래 입력 반품' ELSE '거래 입력' END, _who);
      END IF;
    END IF;
  END LOOP;
  IF btrim(coalesce(p->>'memo', '')) <> '' THEN
    INSERT INTO public.ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_name, staff, recorded_at, imported_by, origin_type, origin_id)
    VALUES (_cust, 'app', 'app:' || _slip || ':memo', 'app', _date, 'memo', left(btrim(p->>'memo'), 300), _who, now(), auth.uid(), 'slip', _slip);
  END IF;
  IF _paid > 0 AND _refund > 0 THEN RAISE EXCEPTION '받은 돈과 돌려준 돈을 한 전표에 같이 넣을 수 없어요'; END IF;
  IF _paid > greatest(_total, 0) THEN RAISE EXCEPTION '받은 돈이 합계(%원)보다 많아요', greatest(_total, 0); END IF;
  IF _refund > greatest(-_total, 0) THEN RAISE EXCEPTION '돌려준 돈이 뺀 금액(%원)보다 많아요', greatest(-_total, 0); END IF;
  -- 빼기 거래에서 그 자리에서 돌려준 돈 = 손님에게 나간 돈이라 잔액에 다시 더한다 (기계 반납의 「환불 지급」과 같다)
  IF _refund > 0 THEN
    INSERT INTO public.ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_name, quantity, unit_price,
                                       supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, staff, recorded_at, imported_by,
                                       origin_type, origin_id)
    VALUES (_cust, 'app', 'app:' || _slip || ':refund', 'app', _date, 'sale', '환불 지급' || coalesce('(' || _method || ')', ''), NULL, 0,
            round(_refund / 1.1), _refund - round(_refund / 1.1), _refund, 0, 0, false, _who, now(), auth.uid(), 'slip', _slip);
  END IF;
  _acc := public._refresh_customer_account(_cust, true);
  IF _paid > 0 THEN
    INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, origin_type, origin_id)
    VALUES (_acc, _paid, _date, _method, '거래 때 받은 돈', auth.uid(), 'slip', _slip);
  END IF;
  RETURN _slip;
END $$;
REVOKE ALL ON FUNCTION public.post_ledger_slip(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_ledger_slip(jsonb) TO authenticated;

-- ── 2) 천년경영 겹침 검토 ───────────────────────────────────────────
CREATE INDEX IF NOT EXISTS machine_sales_history_machine_idx ON public.machine_sales_history (machine_id, created_at);
CREATE INDEX IF NOT EXISTS machine_sales_history_type_date_idx ON public.machine_sales_history (event_type, event_date);

-- 「다른 거래예요」로 표시한 짝 (거래마다 한 줄)
CREATE TABLE IF NOT EXISTS public.ledger_overlap_dismissals (
  origin_type text NOT NULL,
  origin_id uuid NOT NULL,
  amount bigint,
  mj_date date,
  dismissed_by uuid DEFAULT auth.uid(),
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (origin_type, origin_id)
);
ALTER TABLE public.ledger_overlap_dismissals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ledger_overlap_dismissals FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.ledger_overlap_dismissals TO authenticated;
GRANT ALL ON public.ledger_overlap_dismissals TO service_role;
DROP POLICY IF EXISTS "Staff read overlap dismissals" ON public.ledger_overlap_dismissals;
CREATE POLICY "Staff read overlap dismissals" ON public.ledger_overlap_dismissals FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Receivable managers dismiss overlaps" ON public.ledger_overlap_dismissals;
CREATE POLICY "Receivable managers dismiss overlaps" ON public.ledger_overlap_dismissals FOR INSERT TO authenticated
  WITH CHECK ((SELECT public._can_manage_receivables()));
DROP POLICY IF EXISTS "Receivable managers undo dismissals" ON public.ledger_overlap_dismissals;
CREATE POLICY "Receivable managers undo dismissals" ON public.ledger_overlap_dismissals FOR DELETE TO authenticated
  USING ((SELECT public._can_manage_receivables()));

-- 전환일 뒤 CSGM 원장 거래(수리·부품 판매·기계 판매·거래 입력·직접 입력) 중 전환일 전 p_days일 안의 천년경영 매출과 같은 금액인 것.
-- 거래 합계 또는 10만원 이상 한 줄 ↔ 천년경영 한 줄 또는 그날 매출 합계. 이미 같은 금액 빼기 줄이 있으면(지운 것) 뺀다.
-- 100만원 아래(공임 10만원 같은 흔한 금액)는 우연히 같은 일이 많아 전환일 전 60일 안만 본다 (src/lib/mjOverlap.ts와 같은 규칙).
CREATE OR REPLACE FUNCTION public.ledger_mj_overlaps(p_days integer DEFAULT 365, p_include_dismissed boolean DEFAULT false)
RETURNS TABLE(customer_id uuid, customer_name text, origin_type text, origin_id uuid, app_date date, amount bigint, app_names text,
              mj_date date, mj_names text, match_kind text, dismissed boolean)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH s AS (SELECT public.ledger_switch_date() AS d),
  app_lines AS (
    SELECT l.customer_id, l.origin_type, l.origin_id, l.entry_date, l.total_amount::bigint AS amt, l.item_name, l.source_key
      FROM public.ledger_entries l, s
     WHERE l.book = 'app' AND l.kind = 'sale' AND l.entry_date >= s.d AND l.customer_id IS NOT NULL
       AND l.origin_type IS NOT NULL AND l.origin_type <> 'payment' AND l.origin_id IS NOT NULL
  ),
  grp AS (
    SELECT a.customer_id, a.origin_type, a.origin_id, min(a.entry_date) AS d, sum(a.amt)::bigint AS amt,
           string_agg(a.item_name, ' / ' ORDER BY a.source_key) AS names, count(*) AS n
      FROM app_lines a GROUP BY a.customer_id, a.origin_type, a.origin_id
  ),
  cand AS (
    SELECT g.customer_id, g.origin_type, g.origin_id, g.d, g.amt, g.names FROM grp g WHERE g.amt >= 100000
    UNION
    SELECT a.customer_id, a.origin_type, a.origin_id, a.entry_date, a.amt, a.item_name
      FROM app_lines a JOIN grp g ON g.customer_id = a.customer_id AND g.origin_type = a.origin_type AND g.origin_id = a.origin_id
     WHERE g.n > 1 AND a.amt >= 100000 AND a.amt <> g.amt
  ),
  mj AS (
    SELECT l.customer_id, l.entry_date, l.total_amount::bigint AS amt, l.item_name AS names, 1 AS rk
      FROM public.ledger_entries l, s
     WHERE l.book = 'new' AND l.kind = 'sale' AND l.entry_date < s.d AND l.entry_date >= s.d - p_days AND l.total_amount >= 100000
       AND l.customer_id IN (SELECT c.customer_id FROM cand c)
    UNION ALL
    SELECT l.customer_id, l.entry_date, sum(l.total_amount)::bigint, string_agg(l.item_name, ' / ' ORDER BY l.source_key), 2
      FROM public.ledger_entries l, s
     WHERE l.book = 'new' AND l.kind = 'sale' AND l.entry_date < s.d AND l.entry_date >= s.d - p_days
       AND l.customer_id IN (SELECT c.customer_id FROM cand c)
     GROUP BY l.customer_id, l.entry_date HAVING count(*) > 1 AND sum(l.total_amount) >= 100000
  ),
  hit AS (
    SELECT DISTINCT ON (c.origin_type, c.origin_id, c.amt, m.entry_date)
           c.customer_id, cu.name AS customer_name, c.origin_type, c.origin_id, c.d AS app_date, c.amt AS amount, c.names AS app_names,
           m.entry_date AS mj_date, m.names AS mj_names, CASE WHEN m.rk = 1 THEN 'line' ELSE 'day' END AS match_kind,
           (dm.origin_id IS NOT NULL) AS dismissed
      FROM cand c
      JOIN mj m ON m.customer_id = c.customer_id AND m.amt = c.amt
      JOIN public.customers cu ON cu.id = c.customer_id
      LEFT JOIN public.ledger_overlap_dismissals dm ON dm.origin_type = c.origin_type AND dm.origin_id = c.origin_id
     WHERE (p_include_dismissed OR dm.origin_id IS NULL)
       AND (c.amt >= 1000000 OR m.entry_date >= (SELECT s.d FROM s) - 60)
       -- 같은 금액을 이미 빼기 줄(거래 입력 −, 기계 반납 매출 취소)로 지웠으면 끝난 것
       AND NOT EXISTS (SELECT 1 FROM app_lines x WHERE x.customer_id = c.customer_id AND x.amt = -c.amt
                         AND NOT (x.origin_type = c.origin_type AND x.origin_id = c.origin_id))
     ORDER BY c.origin_type, c.origin_id, c.amt, m.entry_date, m.rk
  )
  SELECT h.customer_id, h.customer_name, h.origin_type, h.origin_id, h.app_date, h.amount, h.app_names, h.mj_date, h.mj_names, h.match_kind, h.dismissed
    FROM hit h ORDER BY h.app_date DESC, h.customer_name, h.mj_date DESC
$$;
REVOKE ALL ON FUNCTION public.ledger_mj_overlaps(integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ledger_mj_overlaps(integer, boolean) TO authenticated;

-- 판매일 고치기: 판매 기록(과 그 판매에 딸린 보상 중고)의 날짜를 옮긴다. 원장 트리거가 줄을 다시 적어서,
-- 전환일 전 날짜로 옮기면 원장에서 빠지고(천년경영 기록이 장부), 전환일 뒤면 그 날짜로 옮겨진다.
CREATE OR REPLACE FUNCTION public.set_machine_sale_date(p_history uuid, p_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _h public.machine_sales_history;
  _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  _trade uuid[];
BEGIN
  IF NOT (public.can_manage_used() OR public._can_manage_receivables()) THEN
    RAISE EXCEPTION '판매일을 고칠 권한이 없어요 (기계 등록·수정 또는 미수금 관리 권한 필요)';
  END IF;
  SELECT * INTO _h FROM public.machine_sales_history WHERE id = p_history FOR UPDATE;
  IF NOT FOUND OR _h.event_type IS DISTINCT FROM 'sale' THEN RAISE EXCEPTION '판매 기록을 찾지 못했어요'; END IF;
  IF p_date IS NULL OR p_date > _today THEN RAISE EXCEPTION '판매일을 확인해 주세요 (오늘 뒤 날짜는 안 돼요)'; END IF;
  IF coalesce((SELECT r.event_type FROM public.machine_sales_history r
                WHERE r.machine_id = _h.machine_id AND r.created_at > _h.created_at AND r.event_type IN ('sale', 'return', 'trade_in')
                ORDER BY r.created_at LIMIT 1), '') = 'return' THEN
    RAISE EXCEPTION '판매 취소(반납)된 판매는 날짜를 바꿀 수 없어요';
  END IF;
  IF _h.event_date = p_date THEN RETURN jsonb_build_object('changed', false); END IF;

  UPDATE public.machine_sales_history SET event_date = p_date WHERE id = p_history;
  -- 그 판매 때 받은 보상 중고도 같은 날로 (원장의 대물 줄도 같이 옮겨진다)
  WITH t AS (
    UPDATE public.machine_sales_history SET event_date = p_date
     WHERE event_type = 'trade_in' AND related_machine_id = _h.machine_id AND machine_id <> _h.machine_id
       AND event_date = _h.event_date AND from_customer_id IS NOT DISTINCT FROM _h.to_customer_id
    RETURNING machine_id)
  SELECT array_agg(machine_id) INTO _trade FROM t;
  UPDATE public.machines SET entry_date = p_date WHERE id = ANY (coalesce(_trade, '{}'::uuid[])) AND entry_date = _h.event_date;
  -- 지금 판매(마지막 판매)면 기계 판매일과 중고 매물 판매일도
  UPDATE public.machines SET sale_date = p_date WHERE id = _h.machine_id AND status = '판매완료' AND sale_date = _h.event_date;
  UPDATE public.used_listings SET sold_at = (p_date + time '12:00') AT TIME ZONE 'Asia/Seoul'
   WHERE machine_id = _h.machine_id AND status = 'sold' AND (sold_at AT TIME ZONE 'Asia/Seoul')::date = _h.event_date;
  RETURN jsonb_build_object('changed', true, 'from', _h.event_date, 'to', p_date,
                            'trade_ins', cardinality(coalesce(_trade, '{}'::uuid[])), 'before_switch', p_date < public.ledger_switch_date());
END $$;
REVOKE ALL ON FUNCTION public.set_machine_sale_date(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_machine_sale_date(uuid, date) TO authenticated;

-- ── 3) 기계 판매 손익 ─────────────────────────────────────────────────
-- 판매 한 건마다 한 줄 (machine_id는 FK 없이 둔다: machines 쪽 embed가 헷갈리지 않게, 판매 기록이 지워지면 같이 지워진다)
CREATE TABLE IF NOT EXISTS public.machine_sale_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  history_id uuid NOT NULL UNIQUE REFERENCES public.machine_sales_history(id) ON DELETE CASCADE,
  machine_id uuid NOT NULL,
  purchase_cost bigint CHECK (purchase_cost IS NULL OR purchase_cost >= 0),
  parts_cost bigint NOT NULL DEFAULT 0 CHECK (parts_cost >= 0),
  labor_cost bigint NOT NULL DEFAULT 0 CHECK (labor_cost >= 0),
  other_cost bigint NOT NULL DEFAULT 0 CHECK (other_cost >= 0),
  memo text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
CREATE INDEX IF NOT EXISTS machine_sale_costs_machine_idx ON public.machine_sale_costs (machine_id);
COMMENT ON TABLE public.machine_sale_costs IS '기계 판매 손익: 판매가 − (매입가 + 부품대금 + 공임 + 기타) — 세금 신고용';

-- 볼 수 있는 사람: 관리자, 기계 등록·수정(판매 처리하는 사람), 매입 조회·관리
CREATE OR REPLACE FUNCTION public.can_view_sale_costs()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.can_manage_used()
      OR (public.has_role(auth.uid(), 'employee'::public.app_role)
          AND (public.has_permission(auth.uid(), 'view_purchases') OR public.has_permission(auth.uid(), 'manage_purchases')))
$$;
REVOKE ALL ON FUNCTION public.can_view_sale_costs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_sale_costs() TO authenticated;

ALTER TABLE public.machine_sale_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.machine_sale_costs FROM anon, authenticated;
GRANT SELECT ON public.machine_sale_costs TO authenticated;
GRANT ALL ON public.machine_sale_costs TO service_role;
DROP POLICY IF EXISTS "Cost viewers read sale costs" ON public.machine_sale_costs;
CREATE POLICY "Cost viewers read sale costs" ON public.machine_sale_costs FOR SELECT TO authenticated
  USING ((SELECT public.can_view_sale_costs()));
DROP TRIGGER IF EXISTS trg_audit ON public.machine_sale_costs;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.machine_sale_costs FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 판매 손익 넣기·고치기. 이 판매가 그 기계의 마지막 일이면 기계 매입가도 같이 맞춘다.
CREATE OR REPLACE FUNCTION public.set_machine_sale_costs(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _hid uuid := nullif(p->>'history_id', '')::uuid;
  _h public.machine_sales_history;
  _pc bigint := nullif(p->>'purchase_cost', '')::numeric::bigint;
  _parts bigint := coalesce(nullif(p->>'parts_cost', '')::numeric::bigint, 0);
  _labor bigint := coalesce(nullif(p->>'labor_cost', '')::numeric::bigint, 0);
  _other bigint := coalesce(nullif(p->>'other_cost', '')::numeric::bigint, 0);
  _memo text := nullif(btrim(coalesce(p->>'memo', '')), '');
  _id uuid;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '판매 손익은 기계 등록·수정 권한이 있어야 넣을 수 있어요'; END IF;
  SELECT * INTO _h FROM public.machine_sales_history WHERE id = _hid;
  IF NOT FOUND OR _h.event_type IS DISTINCT FROM 'sale' THEN RAISE EXCEPTION '판매 기록을 찾지 못했어요'; END IF;
  IF _pc < 0 OR _parts < 0 OR _labor < 0 OR _other < 0 THEN RAISE EXCEPTION '금액은 0원 이상으로 넣어 주세요'; END IF;
  INSERT INTO public.machine_sale_costs AS c (history_id, machine_id, purchase_cost, parts_cost, labor_cost, other_cost, memo, updated_by)
  VALUES (_hid, _h.machine_id, _pc, _parts, _labor, _other, _memo, auth.uid())
  ON CONFLICT (history_id) DO UPDATE
    SET purchase_cost = EXCLUDED.purchase_cost, parts_cost = EXCLUDED.parts_cost, labor_cost = EXCLUDED.labor_cost,
        other_cost = EXCLUDED.other_cost, memo = EXCLUDED.memo, updated_by = auth.uid(), updated_at = now()
  RETURNING c.id INTO _id;
  IF _pc IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.machine_sales_history x
        WHERE x.machine_id = _h.machine_id AND x.created_at > _h.created_at AND x.event_type IN ('sale', 'return', 'trade_in')) THEN
    UPDATE public.machines SET purchase_price = _pc::integer WHERE id = _h.machine_id AND purchase_price IS DISTINCT FROM _pc::integer;
  END IF;
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.set_machine_sale_costs(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_machine_sale_costs(jsonb) TO authenticated;

-- 기간 안의 판매(취소 안 된 것)와 손익. 매입가를 아직 안 넣었으면 purchase_hint(이 판매 전 마지막 중고 인수·보상가, 없으면 기계 매입가)를 준다.
CREATE OR REPLACE FUNCTION public.machine_sale_profits(p_from date, p_to date)
RETURNS TABLE(history_id uuid, machine_id uuid, sale_date date, sale_price bigint, buyer_id uuid, buyer_name text,
              model_name text, manufacturer text, serial_number text, machine_type text, classification text, entry_date date,
              purchase_cost bigint, purchase_hint bigint, parts_cost bigint, labor_cost bigint, other_cost bigint, memo text,
              has_costs boolean, costs_updated_at timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT h.id, h.machine_id, h.event_date, h.price::bigint, h.to_customer_id,
         coalesce(c.name, nullif(btrim(substring(coalesce(h.notes, '') from '구매자: ([^/]+)')), '')),
         m.model_name, m.manufacturer, m.serial_number, m.machine_type, m.classification, m.entry_date,
         sc.purchase_cost,
         coalesce(
           (SELECT t.price FROM public.machine_sales_history t
             WHERE t.machine_id = h.machine_id AND t.event_type = 'trade_in' AND t.created_at < h.created_at AND coalesce(t.price, 0) > 0
             ORDER BY t.created_at DESC LIMIT 1),
           CASE WHEN NOT EXISTS (SELECT 1 FROM public.machine_sales_history x
                                  WHERE x.machine_id = h.machine_id AND x.created_at > h.created_at AND x.event_type IN ('sale', 'trade_in'))
                THEN nullif(m.purchase_price, 0) END)::bigint,
         coalesce(sc.parts_cost, 0), coalesce(sc.labor_cost, 0), coalesce(sc.other_cost, 0), sc.memo, sc.id IS NOT NULL, sc.updated_at
    FROM public.machine_sales_history h
    JOIN public.machines m ON m.id = h.machine_id
    LEFT JOIN public.customers c ON c.id = h.to_customer_id
    LEFT JOIN public.machine_sale_costs sc ON sc.history_id = h.id
   WHERE h.event_type = 'sale' AND h.event_date BETWEEN p_from AND p_to
     AND coalesce(m.machine_type, '') <> '타사기계'
     -- 판매 취소(반납)된 판매는 뺀다: 이 판매 다음 일이 반납이면
     AND coalesce((SELECT r.event_type FROM public.machine_sales_history r
                    WHERE r.machine_id = h.machine_id AND r.created_at > h.created_at AND r.event_type IN ('sale', 'return', 'trade_in')
                    ORDER BY r.created_at LIMIT 1), '') <> 'return'
   ORDER BY h.event_date DESC, h.created_at DESC
$$;
REVOKE ALL ON FUNCTION public.machine_sale_profits(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.machine_sale_profits(date, date) TO authenticated;

-- 판매 처리 때 손익도 같이: p.costs = {purchase_cost, parts_cost, labor_cost, other_cost, memo} (매입가를 넣으면 기계 매입가도)
CREATE OR REPLACE FUNCTION public.sell_machine(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _mid uuid := nullif(p->>'machine_id', '')::uuid;
  _m public.machines;
  _link_only boolean := coalesce((p->>'link_only')::boolean, false);
  _b jsonb := coalesce(p->'buyer', '{}'::jsonb);
  _bmode text := coalesce(nullif(_b->>'mode', ''), 'existing');
  _buyer uuid;
  _bname text; _bphone text;
  _label text;
  _price bigint := nullif(p->>'sale_price', '')::numeric::bigint;
  _date date := coalesce(nullif(p->>'sale_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _notes text := nullif(btrim(p->>'notes'), '');
  _po jsonb := p->'prev_owner';
  _poid uuid; _poname text; _pophone text;
  _t jsonb := p->'trade_in';
  _tmode text; _tid uuid; _tm public.machines; _tprice bigint; _tserial text; _tmaker text; _tmodel text;
  _tprev jsonb;
  _c jsonb := CASE WHEN jsonb_typeof(p->'costs') = 'object' THEN p->'costs' END;
  _pc bigint; _hid uuid;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '판매 처리 권한이 없어요 (기계 등록·수정 권한 필요)'; END IF;
  SELECT * INTO _m FROM public.machines WHERE id = _mid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  IF _m.status IS DISTINCT FROM '재고중' THEN RAISE EXCEPTION '재고인 기계만 판매할 수 있어요 (지금: %)', coalesce(_m.status, '-'); END IF;
  IF NOT _link_only AND (_price IS NULL OR _price < 0) THEN RAISE EXCEPTION '판매가를 넣어 주세요'; END IF;
  IF _link_only THEN _c := NULL; END IF;
  IF _c IS NOT NULL THEN
    _pc := nullif(_c->>'purchase_cost', '')::numeric::bigint;
    IF _pc < 0 OR coalesce(nullif(_c->>'parts_cost', '')::numeric, 0) < 0 OR coalesce(nullif(_c->>'labor_cost', '')::numeric, 0) < 0
       OR coalesce(nullif(_c->>'other_cost', '')::numeric, 0) < 0 THEN
      RAISE EXCEPTION '손익 금액은 0원 이상으로 넣어 주세요';
    END IF;
  END IF;

  IF _bmode = 'existing' THEN
    _buyer := nullif(_b->>'customer_id', '')::uuid;
    SELECT name, phone INTO _bname, _bphone FROM public.customers WHERE id = _buyer;
    IF _bname IS NULL THEN RAISE EXCEPTION '고객을 골라 주세요'; END IF;
  ELSIF _bmode = 'new' THEN
    _bname := nullif(btrim(_b->>'name'), '');
    IF _bname IS NULL THEN RAISE EXCEPTION '새 고객 이름을 적어 주세요'; END IF;
    _bphone := coalesce(btrim(_b->>'phone'), '');
    INSERT INTO public.customers (name, phone, address) VALUES (_bname, _bphone, nullif(btrim(_b->>'address'), ''))
    RETURNING id INTO _buyer;
  ELSIF _bmode = 'unknown' THEN
    IF _link_only THEN RAISE EXCEPTION '고객 연결은 고객을 골라야 해요'; END IF;
    _label := coalesce(nullif(btrim(_b->>'name'), ''), '이름 모름');
  ELSE
    RAISE EXCEPTION '구매자 종류가 잘못됐어요';
  END IF;

  IF _po IS NOT NULL AND jsonb_typeof(_po) = 'object' AND EXISTS (SELECT 1 FROM public.used_listings WHERE machine_id = _mid) THEN
    _poname := nullif(btrim(_po->>'name'), '');
    _pophone := nullif(btrim(_po->>'phone'), '');
    SELECT prev_owner_customer_id INTO _poid FROM public.used_listings WHERE machine_id = _mid;
    IF _poid IS NULL AND coalesce((_po->>'register')::boolean, false) AND _poname IS NOT NULL THEN
      INSERT INTO public.customers (name, phone) VALUES (_poname, coalesce(_pophone, '')) RETURNING id INTO _poid;
    END IF;
    UPDATE public.used_listings
       SET prev_owner_name = _poname, prev_owner_phone = _pophone, prev_owner_customer_id = _poid,
           fuel_card_status = CASE WHEN _po->>'fuel_card_status' IN ('pending', 'done', 'na') THEN _po->>'fuel_card_status' ELSE fuel_card_status END
     WHERE machine_id = _mid;
  END IF;

  UPDATE public.machines
     SET status = '판매완료', customer_id = _buyer,
         sale_price = CASE WHEN _link_only THEN NULL ELSE _price END,
         sale_date = CASE WHEN _link_only THEN NULL ELSE _date END,
         purchase_price = CASE WHEN _pc IS NOT NULL THEN _pc::integer ELSE purchase_price END,
         notes = CASE WHEN _label IS NOT NULL THEN concat_ws(' / ', nullif(_m.notes, ''), '구매자: ' || _label) ELSE _m.notes END
   WHERE id = _mid;
  INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes)
  VALUES (_mid, CASE WHEN _link_only THEN 'customer_link' ELSE 'sale' END, _date, _m.customer_id, _buyer,
          CASE WHEN _link_only THEN NULL ELSE _price END,
          nullif(concat_ws(' / ', _notes, CASE WHEN _label IS NOT NULL THEN '구매자: ' || _label END), ''))
  RETURNING id INTO _hid;

  IF _c IS NOT NULL THEN
    INSERT INTO public.machine_sale_costs (history_id, machine_id, purchase_cost, parts_cost, labor_cost, other_cost, memo, updated_by)
    VALUES (_hid, _mid, _pc,
            coalesce(nullif(_c->>'parts_cost', '')::numeric::bigint, 0), coalesce(nullif(_c->>'labor_cost', '')::numeric::bigint, 0),
            coalesce(nullif(_c->>'other_cost', '')::numeric::bigint, 0), nullif(btrim(coalesce(_c->>'memo', '')), ''), auth.uid());
  END IF;

  IF NOT _link_only AND _t IS NOT NULL AND jsonb_typeof(_t) = 'object' THEN
    _tmode := coalesce(nullif(_t->>'mode', ''), 'new');
    _tprice := nullif(_t->>'price', '')::numeric::bigint;
    IF _tprice IS NULL OR _tprice < 0 THEN RAISE EXCEPTION '보상 중고 매입가(보상가)를 넣어 주세요'; END IF;
    IF _tmode = 'existing' THEN
      SELECT * INTO _tm FROM public.machines WHERE id = nullif(_t->>'machine_id', '')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '보상으로 받을 기계를 찾지 못했어요'; END IF;
      IF _buyer IS NULL OR _tm.customer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION '구매자의 기계만 보상으로 받을 수 있어요'; END IF;
      IF _tm.id = _mid THEN RAISE EXCEPTION '파는 기계를 보상으로 받을 수는 없어요'; END IF;
      _tprev := jsonb_build_object(
        'machine_type', _tm.machine_type, 'status', _tm.status, 'customer_id', _tm.customer_id,
        'sale_price', _tm.sale_price, 'sale_date', _tm.sale_date, 'entry_date', _tm.entry_date, 'purchase_price', _tm.purchase_price,
        'listing', (SELECT jsonb_build_object('status', l.status, 'publish_market', l.publish_market, 'listed_at', l.listed_at, 'sold_at', l.sold_at,
                      'prev_owner_customer_id', l.prev_owner_customer_id, 'prev_owner_name', l.prev_owner_name, 'prev_owner_phone', l.prev_owner_phone,
                      'fuel_card_status', l.fuel_card_status)
                    FROM public.used_listings l WHERE l.machine_id = _tm.id));
      UPDATE public.machines
         SET status = '재고중', machine_type = '중고기계', customer_id = NULL, sale_price = NULL, sale_date = NULL,
             entry_date = _date, purchase_price = _tprice
       WHERE id = _tm.id;
      _tid := _tm.id;
    ELSE
      _tmodel := upper(nullif(btrim(_t->>'model_name'), ''));
      IF _tmodel IS NULL THEN RAISE EXCEPTION '보상 중고 모델명을 적어 주세요'; END IF;
      _tmaker := coalesce(nullif(btrim(_t->>'manufacturer'), ''), '얀마');
      _tserial := nullif(btrim(_t->>'serial_number'), '');
      IF _tserial IS NULL THEN
        IF _tmaker ~* '^(얀마|yanmar)$' THEN RAISE EXCEPTION '얀마 기계는 보상 중고도 제조번호를 적어 주세요'; END IF;
        _tserial := '미확인-' || substr(md5(gen_random_uuid()::text), 1, 8);
      END IF;
      BEGIN
        INSERT INTO public.machines (model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, notes)
        VALUES (_tmodel, _tserial, _tmaker, coalesce(nullif(_t->>'classification', ''), '농업용트랙터'), '중고기계', '재고중', _date, _tprice,
                concat_ws(' / ', nullif(btrim(_t->>'notes'), ''), '보상 중고 (' || coalesce(_m.model_name, '') || ' 판매)'))
        RETURNING id INTO _tid;
      EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION '제조번호 %인 기계가 이미 있어요. 손님 기계로 등록돼 있으면 「구매자 기계에서 고르기」로 골라 주세요', _tserial;
      END;
      _tprev := jsonb_build_object('created', true);
      UPDATE public.used_listings
         SET prev_owner_customer_id = _buyer,
             prev_owner_name = coalesce(_bname, _label),
             prev_owner_phone = nullif(_bphone, ''),
             fuel_card_status = 'pending'
       WHERE machine_id = _tid;
    END IF;
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id, prev_state)
    VALUES (_tid, 'trade_in', _date, _buyer, NULL, _tprice, '보상 중고 (' || coalesce(_m.model_name, '') || ' 판매)', _mid, _tprev);
  END IF;

  RETURN jsonb_build_object('buyer_customer_id', _buyer, 'prev_owner_customer_id', _poid, 'trade_in_machine_id', _tid, 'sale_history_id', _hid);
END $$;
REVOKE ALL ON FUNCTION public.sell_machine(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sell_machine(jsonb) TO authenticated;
