-- 부가세 준비 순서 + 영세율 확인 + 세무 달력 (0144). 0138(순서·기한 틀)과 0143(사업자 나누기·지출 증빙) 다음에 실행한다.
-- 정본은 홈택스 계산서이고 장부는 빠진 것을 찾는 비교 대상이다. 여기서 나오는 세액은 모두 「예상」이며 신고·납부를 대신하지 않는다.
-- 기존 자료는 바꾸지 않는다. zero_rate_rules 의 처음 값은 모두 「영세율 됨」이라 지금 계산과 똑같다.

-- ── 1. 영세율 품목 규칙 ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.zero_rate_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_class text NOT NULL CHECK (item_class IN ('기계','작업기','부품 판매','수리 부품','공임','출장비')),
  zero_ok boolean NOT NULL,
  basis text CHECK (char_length(basis) <= 200),       -- 「세무사 확인 2027-01-15」. 비어 있으면 화면에 「세무사 확인 전」
  valid_from date NOT NULL DEFAULT '2000-01-01',
  confirmed_by_name text, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_class, valid_from)
);
INSERT INTO public.zero_rate_rules (item_class, zero_ok) SELECT c, true FROM unnest(ARRAY['기계','작업기','부품 판매','수리 부품','공임','출장비']) c ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public._zero_class(p_origin text, p_origin_id uuid, p_item text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_item ~ '^출장' THEN '출장비' WHEN p_item ~ '^(공임|수리비 조정)' THEN '공임'
              WHEN p_origin = 'machine' THEN coalesce((SELECT CASE WHEN m.kind = '작업기' THEN '작업기' END FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id WHERE h.id = p_origin_id), '기계')
              WHEN p_origin = 'repair' THEN '수리 부품' ELSE '부품 판매' END
$$;
CREATE OR REPLACE FUNCTION public._zero_ok(p_class text, p_on date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT r.zero_ok FROM public.zero_rate_rules r WHERE r.item_class = p_class AND r.valid_from <= p_on ORDER BY r.valid_from DESC LIMIT 1), true)
$$;

-- 0101 의 본문 그대로에, 「영세 고객이라도 그 품목이 영세율이 아니면 과세」 한 토막만 더했다
CREATE OR REPLACE FUNCTION public.ledger_entries_tax()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.book IS DISTINCT FROM 'app' OR coalesce(NEW.kind, '') NOT IN ('sale', 'discount') THEN RETURN NEW; END IF;
  IF NEW.tax_type IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.customer_id IS DISTINCT FROM OLD.customer_id AND NEW.tax_type IS NOT DISTINCT FROM OLD.tax_type) THEN
    NEW.tax_type := coalesce((SELECT c.tax_type FROM public.customers c WHERE c.id = NEW.customer_id), '과세');
  END IF;
  IF NEW.kind = 'sale' AND NEW.tax_type = '영세' AND EXISTS (SELECT 1 FROM public.zero_rate_rules r WHERE NOT r.zero_ok AND r.valid_from <= NEW.entry_date)
     AND NOT public._zero_ok(public._zero_class(NEW.origin_type, NEW.origin_id, coalesce(NEW.item_name, '')), NEW.entry_date) THEN
    NEW.tax_type := '과세';
  END IF;
  IF NEW.kind = 'sale' THEN
    NEW.supply_amount := CASE WHEN NEW.tax_type = '과세' THEN round(coalesce(NEW.total_amount, 0) / 1.1) ELSE coalesce(NEW.total_amount, 0) END;
    NEW.vat_amount := coalesce(NEW.total_amount, 0) - NEW.supply_amount;
  END IF;
  RETURN NEW;
END $$;

-- ── 2. 영세율 농민 확인 ───────────────────────────────────────────────────
-- customer_id 에 FK 를 걸지 않는다: 고객을 지웠다 휴지통에서 되살리면 확인도 그대로 붙고, 합치면 아래 트리거가 옮긴다
CREATE TABLE IF NOT EXISTS public.customer_farm_proofs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('농업경영체 등록','농업회사법인·영농조합','기타')),
  checked_on date NOT NULL, valid_until date CHECK (valid_until IS NULL OR valid_until >= checked_on),
  photo_path text, memo text CHECK (char_length(memo) <= 200),
  checked_by uuid DEFAULT auth.uid(), checked_by_name text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_farm_proofs_customer ON public.customer_farm_proofs (customer_id);
CREATE OR REPLACE FUNCTION public.farm_proofs_follow_merge()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN UPDATE public.customer_farm_proofs SET customer_id = NEW.dst_id WHERE customer_id = NEW.src_id; RETURN NULL; END $$;
DROP TRIGGER IF EXISTS farm_proofs_follow_merge ON public.customer_merge_log;
CREATE TRIGGER farm_proofs_follow_merge AFTER INSERT ON public.customer_merge_log FOR EACH ROW EXECUTE FUNCTION public.farm_proofs_follow_merge();

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('farm-proofs', 'farm-proofs', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS "accounting reads farm proofs" ON storage.objects;
CREATE POLICY "accounting reads farm proofs" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'farm-proofs' AND public._can_view_accounting());
DROP POLICY IF EXISTS "accounting uploads farm proofs" ON storage.objects;
CREATE POLICY "accounting uploads farm proofs" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'farm-proofs' AND public._can_manage_tax_invoices());
DROP POLICY IF EXISTS "accounting deletes farm proofs" ON storage.objects;
CREATE POLICY "accounting deletes farm proofs" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'farm-proofs' AND public._can_manage_tax_invoices());

-- 원장과 계산서가 다른 까닭(부가세 준비 6단계). 금액이 바뀌면 다시 묻는다
CREATE TABLE IF NOT EXISTS public.vat_diff_reasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  period_key text NOT NULL CHECK (period_key ~ '^20[0-9]{2}(h[12]|q[1-4])$'),
  customer_id uuid NOT NULL, diff bigint NOT NULL,
  reason text NOT NULL CHECK (reason IN ('카드·현금영수증으로 받음','계산서를 나중에 끊음','다른 기간 거래','원장을 고쳐야 함','그 밖')),
  by_name text, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, period_key, customer_id)
);

-- ── 3. 세무 달력 ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.company_tax_profiles (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  vat_prelim text NOT NULL DEFAULT '모름' CHECK (vat_prelim IN ('예정신고','예정고지','모름')),
  withholding text NOT NULL DEFAULT '모름' CHECK (withholding IN ('매월','반기','모름')),
  sincere_filing boolean,                                   -- 성실신고 확인 대상 (null = 모름)
  rule_flags jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(rule_flags) = 'object'),   -- {"wage_report": false} 처럼 기본과 다른 것만
  confirmed_by_name text, updated_at timestamptz NOT NULL DEFAULT now()
);
-- 기한은 _tax_schedule 이 그때그때 계산하고, 여기에는 사람이 만진 것(상태·금액·메모)과 직접 더한 것만 남는다
CREATE TABLE IF NOT EXISTS public.tax_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE RESTRICT,   -- null = 회사 공통
  rule_key text NOT NULL CHECK (rule_key ~ '^[a-z_]{3,30}$'), period_key text NOT NULL CHECK (char_length(period_key) <= 40),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80), due_on date NOT NULL, period_from date, period_to date,
  state text NOT NULL DEFAULT '할 일' CHECK (state IN ('할 일','자료 보냄','신고됨','냄','해당 없음')),
  amount bigint,                                            -- 음수 = 돌려받을 돈
  done_on date, memo text CHECK (char_length(memo) <= 300),
  updated_by_name text, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tax_tasks_one ON public.tax_tasks (coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), rule_key, period_key);
CREATE TABLE IF NOT EXISTS public.tax_task_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tax_tasks(id) ON DELETE RESTRICT,
  tx_id uuid NOT NULL REFERENCES public.bank_transactions(id) ON DELETE RESTRICT,
  amount bigint NOT NULL CHECK (amount > 0), created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (task_id, tx_id)
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['zero_rate_rules', 'customer_farm_proofs', 'vat_diff_reasons', 'company_tax_profiles', 'tax_tasks', 'tax_task_payments'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS "accounting reads" ON public.%I', t);
    EXECUTE format('CREATE POLICY "accounting reads" ON public.%I FOR SELECT TO authenticated USING ((SELECT public._can_view_accounting()))', t);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_row()', t);
  END LOOP;
END $$;

-- 신고 기간 이름 → 날짜. 2026h2 = 7~12월, 2026q3 = 7~9월
CREATE OR REPLACE FUNCTION public._vat_period(p_key text, OUT d1 date, OUT d2 date)
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT s.d, (s.d + CASE WHEN p_key ~ 'h' THEN interval '6 months' ELSE interval '3 months' END - interval '1 day')::date
    FROM (SELECT CASE WHEN p_key ~ '^20[0-9]{2}(h[12]|q[1-4])$' THEN make_date(left(p_key, 4)::int, (right(p_key, 1)::int - 1) * CASE WHEN p_key ~ 'h' THEN 6 ELSE 3 END + 1, 1) END AS d) s
$$;

-- 기한표. 날짜 규칙은 여기 한 곳에만 둔다(12월 결산). 휴일이면 다음 영업일. 2027-01-01 기한부터 만든다
-- pay: 낼 돈이 있는 일 · sure=false: 법이 바뀌는 중 · ask: 회사 설정이 「모름」이라 고르라고 할 것 · alt: 「모름」이라 같이 보이는 두 번째 경우
CREATE OR REPLACE FUNCTION public._tax_schedule(p_from date, p_to date)
RETURNS TABLE (company_id uuid, rule_key text, period_key text, title text, due_on date, period_from date, period_to date, pay boolean, note text, sure boolean, ask text, alt boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH y AS (SELECT generate_series(extract(year FROM p_from)::int - 1, extract(year FROM p_to)::int) AS y),
  m AS (SELECT make_date(y.y, x.m, 1) AS d1, (make_date(y.y, x.m, 1) + interval '1 month - 1 day')::date AS d2, (make_date(y.y, x.m, 1) + interval '1 month')::date AS n FROM y, generate_series(1, 12) x(m)),
  c AS (SELECT c.id, c.entity_type AS kind, coalesce(p.vat_prelim, '모름') AS prelim, coalesce(p.withholding, '모름') AS wh, p.sincere_filing AS sincere, coalesce(p.rule_flags, '{}'::jsonb) AS f
          FROM public.companies c LEFT JOIN public.company_tax_profiles p ON p.company_id = c.id),
  h AS (SELECT y.y::text || 'h' || x.h AS k, y.y, x.h, make_date(y.y, x.h * 6 - 5, 1) AS d1, (make_date(y.y, x.h * 6 - 5, 1) + interval '6 months - 1 day')::date AS d2 FROM y, generate_series(1, 2) x(h)),
  q AS (SELECT y.y::text || 'q' || x.q AS k, y.y, x.q, make_date(y.y, x.q * 3 - 2, 1) AS d1, (make_date(y.y, x.q * 3 - 2, 1) + interval '3 months - 1 day')::date AS d2 FROM y, generate_series(1, 4) x(q)),
  r AS (
    -- 부가세 확정: 끝난 다음 달 25일. 예정신고를 하는 법인은 뒤 석 달만
    SELECT c.id AS cid, 'vat' AS rule, CASE WHEN c.kind = 'corp' AND c.prelim = '예정신고' THEN h.y || 'q' || h.h * 2 ELSE h.k END AS pk, h.y || '년 ' || h.h || '기 부가세 확정신고 · 납부' AS t, h.d2 + 25 AS legal,
           CASE WHEN c.kind = 'corp' AND c.prelim = '예정신고' THEN (h.d1 + interval '3 months')::date ELSE h.d1 END AS a, h.d2 AS b, true AS pay, NULL::text AS note, true AS sure,
           CASE WHEN c.kind = 'corp' AND c.prelim = '모름' THEN 'vat_prelim' END AS ask, false AS alt, true AS on_default FROM c, h
    UNION ALL
    SELECT c.id, 'vat_pre', q.k, q.y || '년 ' || (q.q + 1) / 2 || '기 부가세 ' || CASE WHEN c.kind = 'sole' OR c.prelim = '예정고지' THEN '예정고지 납부' WHEN c.prelim = '예정신고' THEN '예정신고 · 납부' ELSE '예정(신고 또는 고지서)' END, q.d2 + 25, q.d1, q.d2, true,
           CASE WHEN c.kind = 'sole' OR c.prelim <> '예정신고' THEN '고지서가 오면 그 금액을 내요. 안 오면 「해당 없음」으로 두세요' END, true, CASE WHEN c.kind = 'corp' AND c.prelim = '모름' THEN 'vat_prelim' END, false, true FROM c, q WHERE q.q IN (1, 3)
    UNION ALL
    SELECT NULL, 'invoice_issue', to_char(m.d1, 'YYYY-MM'), extract(month FROM m.d1) || '월분 세금계산서 발급', m.n + 9, m.d1, m.d2, false, '홈택스 전송은 발급한 다음 날까지예요', true, NULL, false, true FROM m
    UNION ALL
    SELECT c.id, 'withholding', to_char(m.d1, 'YYYY-MM'), extract(month FROM m.d1) || '월 지급분 원천세 · 지방소득세' || CASE WHEN c.wh = '모름' THEN ' (매달 내면)' ELSE '' END, m.n + 9, m.d1, m.d2, true, NULL, true, CASE WHEN c.wh = '모름' THEN 'withholding' END, false, true FROM c, m WHERE c.wh <> '반기'
    UNION ALL
    SELECT c.id, 'withholding', h.k, h.y || '년 ' || CASE h.h WHEN 1 THEN '상반기' ELSE '하반기' END || ' 원천세 · 지방소득세' || CASE WHEN c.wh = '모름' THEN ' (반기로 내면)' ELSE '' END, h.d2 + 10, h.d1, h.d2, true, NULL, true, CASE WHEN c.wh = '모름' THEN 'withholding' END, c.wh = '모름', true FROM c, h WHERE c.wh <> '매월'
    UNION ALL
    -- 근로 간이지급명세서: 2026년 하반기분까지 반기, 2027년 1월 지급분부터 매달
    SELECT c.id, 'simple_wage', '2026h2', '2026년 하반기 근로 간이지급명세서', DATE '2027-01-31', DATE '2026-07-01', DATE '2026-12-31', false, NULL, true, NULL, false, true FROM c
    UNION ALL
    SELECT c.id, 'simple_wage', to_char(m.d1, 'YYYY-MM'), extract(month FROM m.d1) || '월 지급분 근로 간이지급명세서', (m.n + interval '1 month - 1 day')::date, m.d1, m.d2, false, '2027년 지급분부터 매달 내요. 되돌리는 법안이 있어 세무사에게 한 번 더 확인하세요', false, NULL, false, true FROM c, m WHERE m.d1 >= DATE '2027-01-01'
    UNION ALL
    SELECT c.id, 'daily_report', to_char(m.d1, 'YYYY-MM'), extract(month FROM m.d1) || '월 지급분 일용 · 외주 지급명세서', (m.n + interval '1 month - 1 day')::date, m.d1, m.d2, false, '일용직이나 외주 기사에게 준 달만 내요', true, NULL, false, false FROM c, m
    UNION ALL
    SELECT c.id, v.rule, y.y::text, y.y || v.t, v.legal, make_date(y.y, 1, 1), make_date(y.y, 12, 31), v.pay, v.note, true, v.ask, false, v.on_default
      FROM c, y, LATERAL (VALUES
        ('wage_report', '년 연말정산 · 근로 지급명세서', make_date(y.y + 1, 3, 10), false, '2월 월급에서 정산해요', NULL, true, true),
        ('other_report', '년 이자 · 배당 · 기타 지급명세서', make_date(y.y + 1, 3, 1) - 1, false, NULL, NULL, false, true),
        ('corp_tax', '년 법인세 신고 · 납부', CASE WHEN c.sincere THEN make_date(y.y + 1, 4, 30) ELSE make_date(y.y + 1, 3, 31) END, true, CASE WHEN c.sincere IS NULL THEN '성실신고 확인 대상이면 4월 30일까지예요' END, CASE WHEN c.sincere IS NULL THEN 'sincere' END, true, c.kind = 'corp'),
        ('corp_local', '년 법인지방소득세', make_date(y.y + 1, 4, 30), true, NULL, NULL, true, c.kind = 'corp'),
        ('sole_income', '년 종합소득세 신고 · 납부', CASE WHEN c.sincere THEN make_date(y.y + 1, 6, 30) ELSE make_date(y.y + 1, 5, 31) END, true, CASE WHEN c.sincere IS NULL THEN '성실신고 확인 대상이면 6월 30일까지예요' END, CASE WHEN c.sincere IS NULL THEN 'sincere' END, true, c.kind = 'sole'),
        ('corp_mid', '년 법인세 중간예납', make_date(y.y, 8, 31), true, NULL, NULL, true, c.kind = 'corp'),
        ('sole_mid', '년 소득세 중간예납', make_date(y.y, 11, 30), true, NULL, NULL, true, c.kind = 'sole'),
        ('resident_tax', '년 주민세 사업소분', make_date(y.y, 8, 31), true, NULL, NULL, true, true)) v(rule, t, legal, pay, note, ask, on_default, fits) WHERE v.fits)
  SELECT s.* FROM (
    SELECT r.cid, r.rule, r.pk, r.t, public._loan_business_day(r.legal) AS due, r.a, r.b, r.pay, r.note, r.sure, r.ask, r.alt
      FROM r LEFT JOIN c ON c.id = r.cid
     WHERE r.legal BETWEEN p_from - 15 AND p_to AND coalesce((c.f ->> r.rule)::boolean, r.on_default)) s
   WHERE s.due BETWEEN greatest(p_from, DATE '2027-01-01') AND p_to
$$;

-- 급여 화면(pay)이 있으면 그 기간에 뗀 세금 합계를 참고로 보인다
CREATE OR REPLACE FUNCTION public._tax_payroll_hint(p_company uuid, p_from date, p_to date)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n bigint;
BEGIN
  IF p_company IS NULL OR to_regprocedure('public.payroll_totals(date, date)') IS NULL THEN RETURN NULL; END IF;
  EXECUTE 'SELECT sum(coalesce(income_tax, 0) + coalesce(local_tax, 0))::bigint FROM public.payroll_totals($1, $2) WHERE company_id = $3 AND pay_date BETWEEN $1 AND $2' INTO _n USING p_from, p_to, p_company;
  RETURN _n;
EXCEPTION WHEN OTHERS THEN RETURN NULL;   -- 급여 화면 모양이 달라져도 달력은 열린다
END $$;

CREATE OR REPLACE FUNCTION public.tax_calendar(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 800 THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  WITH s AS (SELECT * FROM public._tax_schedule(p_from, p_to)),
  a AS (
    SELECT t.id, s.company_id, s.rule_key, s.period_key, s.title, s.due_on, s.period_from, s.period_to, s.pay, s.note, s.sure, s.ask, s.alt, coalesce(t.state, '할 일') AS state, t.amount, t.done_on, t.memo, t.updated_at, t.updated_by_name
      FROM s LEFT JOIN public.tax_tasks t ON t.rule_key = s.rule_key AND t.period_key = s.period_key AND t.company_id IS NOT DISTINCT FROM s.company_id
    UNION ALL
    -- 직접 더한 것, 그리고 설정이 바뀌어 규칙에서는 빠졌지만 이미 적어 둔 것
    SELECT t.id, t.company_id, t.rule_key, t.period_key, t.title, t.due_on, t.period_from, t.period_to, t.rule_key = 'custom' OR t.amount IS NOT NULL, NULL, true, NULL, false, t.state, t.amount, t.done_on, t.memo, t.updated_at, t.updated_by_name
      FROM public.tax_tasks t WHERE t.due_on BETWEEN p_from AND p_to AND (t.rule_key = 'custom' OR t.state <> '할 일' OR t.amount IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM s WHERE s.rule_key = t.rule_key AND s.period_key = t.period_key AND s.company_id IS NOT DISTINCT FROM t.company_id))
  SELECT jsonb_build_object('can', public._can_manage_tax_invoices(),
    'items', coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object(
        'paid', coalesce((SELECT sum(x.amount) FROM public.tax_task_payments x WHERE x.task_id = a.id), 0),
        'hint', CASE WHEN a.rule_key = 'withholding' AND a.amount IS NULL THEN public._tax_payroll_hint(a.company_id, a.period_from, a.period_to) END) ORDER BY a.due_on, a.rule_key, a.title), '[]'::jsonb),
    'companies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.company_name, 'entity_type', c.entity_type, 'vat_prelim', coalesce(p.vat_prelim, '모름'), 'withholding', coalesce(p.withholding, '모름'),
        'sincere', p.sincere_filing, 'flags', coalesce(p.rule_flags, '{}'::jsonb), 'by', p.confirmed_by_name, 'at', p.updated_at) ORDER BY c.sort_order, c.company_name), '[]'::jsonb) FROM public.companies c LEFT JOIN public.company_tax_profiles p ON p.company_id = c.id)) INTO _out FROM a;
  RETURN _out;
END $$;

CREATE OR REPLACE FUNCTION public.save_tax_profile(p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _c uuid := (p->>'company_id')::uuid;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세무 달력을 고칠 권한이 없어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _c) THEN RAISE EXCEPTION '사업자를 찾지 못했어요'; END IF;
  INSERT INTO public.company_tax_profiles AS t (company_id, vat_prelim, withholding, sincere_filing, rule_flags, confirmed_by_name)
  VALUES (_c, coalesce(p->>'vat_prelim', '모름'), coalesce(p->>'withholding', '모름'), (p->>'sincere')::boolean, coalesce(p->'flags', '{}'::jsonb), left(public._actor_name(auth.uid()), 40))
  ON CONFLICT (company_id) DO UPDATE SET vat_prelim = excluded.vat_prelim, withholding = excluded.withholding, sincere_filing = excluded.sincere_filing, rule_flags = excluded.rule_flags, confirmed_by_name = excluded.confirmed_by_name, updated_at = now();
END $$;

-- p: {company_id, rule_key, period_key, state, amount, done_on, memo, updated_at} / 직접 더하기: {rule_key:'custom', id?, title, due_on, company_id?}
CREATE OR REPLACE FUNCTION public.save_tax_task(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.tax_tasks; _s record; _co uuid := nullif(p->>'company_id', '')::uuid; _rule text := p->>'rule_key'; _pk text := p->>'period_key'; _state text := coalesce(p->>'state', '할 일');
        _amount bigint := (p->>'amount')::bigint; _today date := (now() AT TIME ZONE 'Asia/Seoul')::date; _paid bigint; _title text; _due date; _a date; _b date; _pay boolean; _memo text := nullif(left(btrim(public._bank_mask_text(public._tax_mask(p->>'memo'))), 300), '');
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세무 달력을 고칠 권한이 없어요'; END IF;
  IF _rule = 'custom' THEN _pk := coalesce(nullif(_pk, ''), gen_random_uuid()::text); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('tax_task|' || coalesce(_co::text, '') || '|' || _rule || '|' || _pk));
  SELECT * INTO _t FROM public.tax_tasks t WHERE t.company_id IS NOT DISTINCT FROM _co AND t.rule_key = _rule AND t.period_key = _pk FOR UPDATE;
  IF _t.id IS NOT NULL AND (p->>'updated_at')::timestamptz IS DISTINCT FROM _t.updated_at THEN
    RAISE EXCEPTION '그 사이 다른 사람이 고쳤어요. 다시 열어서 보고 저장해 주세요' USING HINT = 'tax_changed'; END IF;
  IF _rule = 'custom' THEN
    _title := btrim(coalesce(p->>'title', _t.title)); _due := coalesce((p->>'due_on')::date, _t.due_on); _pay := false;
    IF coalesce(_title, '') = '' OR _due IS NULL THEN RAISE EXCEPTION '할 일 이름과 날짜를 적어 주세요'; END IF;
  ELSE
    SELECT s.* INTO _s FROM public._tax_schedule(_today - 1100, _today + 800) s WHERE s.company_id IS NOT DISTINCT FROM _co AND s.rule_key = _rule AND s.period_key = _pk LIMIT 1;
    IF FOUND THEN _title := _s.title; _due := _s.due_on; _a := _s.period_from; _b := _s.period_to; _pay := _s.pay;
    ELSIF _t.id IS NOT NULL THEN _title := _t.title; _due := _t.due_on; _a := _t.period_from; _b := _t.period_to; _pay := true;
    ELSIF _rule IN ('vat', 'vat_pre') AND _co IS NOT NULL AND (public._vat_period(_pk)).d1 IS NOT NULL THEN   -- 부가세 준비 순서에서 연 기간이 지금 설정과 다를 때
      SELECT d1, d2 INTO _a, _b FROM public._vat_period(_pk); _due := public._loan_business_day(_b + 25); _title := left(_pk, 4) || '년 부가세 신고 (' || extract(month FROM _a) || '~' || extract(month FROM _b) || '월)'; _pay := true;
    ELSE RAISE EXCEPTION '달력에 없는 일이에요. 새로 고쳐서 다시 열어 주세요'; END IF;
  END IF;
  IF _pay AND _state IN ('신고됨', '냄') AND _amount IS NULL THEN RAISE EXCEPTION '금액을 적어 주세요. 낼 돈이 없으면 0, 돌려받으면 「돌려받아요」를 골라 주세요'; END IF;
  IF _state = '냄' AND coalesce(_amount, 1) < 0 THEN RAISE EXCEPTION '돌려받을 돈은 「신고됨」까지만 적어 주세요'; END IF;
  SELECT coalesce(sum(x.amount), 0) INTO _paid FROM public.tax_task_payments x WHERE x.task_id = _t.id;
  IF _paid > 0 AND (coalesce(_amount, 0) < _paid OR _state NOT IN ('신고됨', '냄')) THEN RAISE EXCEPTION '통장 출금과 이미 이어져 있어요. 통장·자금에서 그 출금을 먼저 되돌려 주세요'; END IF;
  INSERT INTO public.tax_tasks AS t (id, company_id, rule_key, period_key, title, due_on, period_from, period_to, state, amount, done_on, memo, updated_by_name, updated_at)
  VALUES (coalesce(_t.id, gen_random_uuid()), _co, _rule, _pk, _title, _due, _a, _b, _state, _amount, CASE WHEN _state IN ('신고됨', '냄', '자료 보냄') THEN coalesce((p->>'done_on')::date, _today) END, _memo, left(public._actor_name(auth.uid()), 40), clock_timestamp())
  ON CONFLICT (id) DO UPDATE SET title = excluded.title, due_on = excluded.due_on, state = excluded.state, amount = excluded.amount, done_on = excluded.done_on, memo = excluded.memo, updated_by_name = excluded.updated_by_name, updated_at = excluded.updated_at
  RETURNING t.id INTO _t.id;
  RETURN _t.id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_tax_task(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세무 달력을 고칠 권한이 없어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.tax_task_payments x WHERE x.task_id = p_id) THEN RAISE EXCEPTION '통장 출금과 이어져 있어요. 통장·자금에서 먼저 되돌려 주세요'; END IF;
  DELETE FROM public.tax_tasks WHERE id = p_id AND rule_key = 'custom';
  IF NOT FOUND THEN RAISE EXCEPTION '직접 더한 일만 지울 수 있어요. 필요 없는 기한은 「해당 없음」으로 두세요'; END IF;
END $$;

-- ── 4. 신고한 기간 잠금 ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._vat_filed(p_company uuid, p_on date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.tax_tasks t WHERE t.rule_key IN ('vat', 'vat_pre') AND t.state IN ('신고됨', '냄') AND t.title NOT LIKE '%예정고지%' AND p_on BETWEEN t.period_from AND t.period_to AND (p_company IS NULL OR t.company_id = p_company))
$$;
CREATE OR REPLACE FUNCTION public.expenses_vat_filed_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (NEW.vat_deductible, NEW.no_deduct_reason, NEW.proof_type) IS DISTINCT FROM (OLD.vat_deductible, OLD.no_deduct_reason, OLD.proof_type)
     AND public._vat_filed(NULL, NEW.expense_date) AND public._vat_filed((SELECT c.company_id FROM public._company_of('expense', NEW.id) c), NEW.expense_date) THEN
    RAISE EXCEPTION '부가세 신고를 마친 기간이에요. 고쳐야 하면 세무사와 먼저 이야기하고, 세무 달력에서 신고 표시를 풀어 주세요' USING HINT = 'vat_filed';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_expenses_vat_filed_guard ON public.expenses;
CREATE TRIGGER zz_expenses_vat_filed_guard BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.expenses_vat_filed_guard();

-- 영세율 규칙 고치기. 값이 그대로면 확인한 근거만 적고, 바뀌면 그날부터의 새 줄을 만들어 그날 이후 원장 줄만 다시 나눈다
CREATE OR REPLACE FUNCTION public.save_zero_rate_rule(p jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _c text := p->>'item_class'; _ok boolean := (p->>'zero_ok')::boolean; _from date := (p->>'valid_from')::date; _basis text := nullif(btrim(p->>'basis'), ''); _now record; _name text; _n int := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION '영세율 규칙은 관리자만 고칠 수 있어요'; END IF;
  IF _ok IS NULL OR _basis IS NULL OR char_length(_basis) < 2 THEN RAISE EXCEPTION '세무사에게 확인한 내용을 적어 주세요(예: 세무사 확인 1월 15일)'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('zero_rate_rules'));
  _name := left(coalesce(public._actor_name(auth.uid()), '관리자'), 40);
  SELECT * INTO _now FROM public.zero_rate_rules r WHERE r.item_class = _c ORDER BY r.valid_from DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION '없는 품목이에요'; END IF;
  IF _now.zero_ok = _ok THEN UPDATE public.zero_rate_rules SET basis = left(_basis, 200), confirmed_by_name = _name, updated_at = now() WHERE id = _now.id; RETURN 0; END IF;
  IF _from IS NULL OR _from < _now.valid_from THEN RAISE EXCEPTION '언제부터 바꿀지 날짜를 골라 주세요'; END IF;
  IF public._is_closed_date(_from) THEN PERFORM public._close_refuse(_from, '영세율 규칙은'); END IF;
  IF EXISTS (SELECT 1 FROM public.tax_tasks t WHERE t.rule_key IN ('vat', 'vat_pre') AND t.state IN ('신고됨', '냄') AND t.title NOT LIKE '%예정고지%' AND t.period_to >= _from) THEN
    RAISE EXCEPTION '이미 부가세를 신고한 기간이 들어 있어요. 신고한 기간 다음 날부터로 골라 주세요' USING HINT = 'vat_filed'; END IF;
  INSERT INTO public.zero_rate_rules (item_class, zero_ok, basis, valid_from, confirmed_by_name) VALUES (_c, _ok, left(_basis, 200), _from, _name)
    ON CONFLICT (item_class, valid_from) DO UPDATE SET zero_ok = excluded.zero_ok, basis = excluded.basis, confirmed_by_name = excluded.confirmed_by_name, updated_at = now();
  UPDATE public.ledger_entries l SET tax_type = '영세' FROM public.customers cu   -- 트리거가 규칙을 다시 보고 과세/영세를 정한다
   WHERE cu.id = l.customer_id AND cu.tax_type = '영세' AND l.book = 'app' AND l.kind = 'sale' AND l.tax_type IN ('영세', '과세')
     AND l.entry_date >= greatest(_from, public.ledger_switch_date()) AND public._zero_class(l.origin_type, l.origin_id, coalesce(l.item_name, '')) = _c;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

CREATE OR REPLACE FUNCTION public.save_farm_proof(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid; _path text := nullif(p->>'photo_path', '');
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '농민 확인을 적을 권한이 없어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.customers c WHERE c.id = (p->>'customer_id')::uuid) THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF _path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'farm-proofs' AND o.name = _path) THEN RAISE EXCEPTION '사진이 올라가지 않았어요. 다시 찍어 주세요'; END IF;
  INSERT INTO public.customer_farm_proofs (customer_id, kind, checked_on, valid_until, photo_path, memo, checked_by_name)
  VALUES ((p->>'customer_id')::uuid, p->>'kind', coalesce((p->>'checked_on')::date, (now() AT TIME ZONE 'Asia/Seoul')::date), (p->>'valid_until')::date, _path, nullif(left(btrim(public._tax_mask(p->>'memo')), 200), ''), left(public._actor_name(auth.uid()), 40)) RETURNING id INTO _id;
  RETURN _id;
END $$;
-- 지울 사진 경로를 돌려준다(파일은 화면이 지운다)
CREATE OR REPLACE FUNCTION public.delete_farm_proof(p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _p text;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '농민 확인을 지울 권한이 없어요'; END IF;
  DELETE FROM public.customer_farm_proofs WHERE id = p_id RETURNING photo_path INTO _p;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지워졌어요'; END IF;
  RETURN _p;
END $$;

-- ── 5. 부가세 준비 숫자 ──────────────────────────────────────────────────
-- 매입 쪽 한 줄씩. state: 공제 · 공제 안 됨 · 확인 필요 · 장부에만(홈택스 계산서를 못 찾음)
CREATE OR REPLACE FUNCTION public._vat_buys(p_company uuid, p_from date, p_to date)
RETURNS TABLE (src text, id uuid, d date, party text, biz_no text, item text, supply bigint, vat bigint, state text, reason text, category text, linked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH ev AS MATERIALIZED (SELECT * FROM public._expense_vat(p_from - 60, p_to + 60)),
  inv AS (SELECT i.*, own.y AS inter FROM public.tax_invoices i, LATERAL (SELECT i.counterparty_biz_no = ANY (public._tax_own_numbers()) AS y) own
           WHERE i.direction = 'purchase' AND i.company_id = p_company AND i.write_date BETWEEN p_from AND p_to AND i.tax_type <> '면세'),
  -- 계산서가 이어진 지출 가운데 공제 안 되는 몫(나눠 이은 만큼)
  part AS (SELECT i.id, ev.ok, ev.reason, ev.category, ev.id AS eid, round(i.vat_amount::numeric * l.allocated_amount / nullif(i.total_amount, 0))::bigint AS vat, round(i.supply_amount::numeric * l.allocated_amount / nullif(i.total_amount, 0))::bigint AS supply
             FROM inv i JOIN public.tax_invoice_links l ON l.invoice_id = i.id AND l.target_type = 'expense' JOIN ev ON ev.id = l.target_id WHERE ev.ok IS DISTINCT FROM true)
  SELECT '계산서', i.id, i.write_date, i.counterparty_name, i.counterparty_biz_no, NULL, i.supply_amount - coalesce(x.supply, 0), i.vat_amount - coalesce(x.vat, 0), '공제', NULL, NULL, i.reconcile_status IN ('matched', 'ignored')
    FROM inv i LEFT JOIN (SELECT p.id, sum(p.vat) AS vat, sum(p.supply) AS supply FROM part p GROUP BY 1) x ON x.id = i.id WHERE i.vat_amount - coalesce(x.vat, 0) <> 0 OR x.id IS NULL
  UNION ALL
  SELECT '계산서', p.eid, i.write_date, i.counterparty_name, i.counterparty_biz_no, NULL, p.supply, p.vat, CASE WHEN p.ok = false THEN '공제 안 됨' ELSE '확인 필요' END, p.reason, p.category, true FROM part p JOIN inv i ON i.id = p.id
  UNION ALL
  SELECT coalesce(ev.proof, '증빙 모름'), ev.id, ev.d, ev.vendor, NULL, ev.description, ev.amount - ev.vat, ev.vat,
         CASE WHEN ev.proof IN ('카드', '현금영수증') THEN CASE WHEN ev.ok THEN '공제' WHEN ev.ok = false THEN '공제 안 됨' ELSE '확인 필요' END WHEN ev.proof IS NULL OR ev.proof = '세금계산서' THEN CASE WHEN ev.ok = false THEN '공제 안 됨' ELSE '장부에만' END ELSE '공제 안 됨' END,
         ev.reason, ev.category, false
    FROM ev WHERE ev.company_id = p_company AND ev.d BETWEEN p_from AND p_to AND NOT ev.linked AND NOT ev.owned AND ev.vat <> 0
  UNION ALL
  SELECT CASE WHEN p.payment_method ~ '카드' THEN '카드' WHEN p.payment_method ~ '현금영수증' THEN '현금영수증' ELSE '세금계산서' END, p.id, p.purchase_date, p.vendor_name, p.business_number, coalesce(p.kind, '매입'), s.k * coalesce(p.supply_amount, p.total_amount - p.vat_amount), s.k * p.vat_amount,
         CASE WHEN p.payment_method ~ '카드|현금영수증' AND NOT coalesce(p.tax_invoice, false) THEN '공제' ELSE '장부에만' END, NULL, '매입', false
    FROM public.purchases p, LATERAL (SELECT CASE WHEN coalesce(p.is_return, false) THEN -1 ELSE 1 END AS k) s, LATERAL public._company_of('purchase', p.id) c
   WHERE p.purchase_date BETWEEN p_from AND p_to AND c.company_id = p_company AND coalesce(p.vat_amount, 0) <> 0 AND NOT EXISTS (SELECT 1 FROM public.tax_invoice_links l WHERE l.target_type = 'purchase' AND l.target_id = p.id)
$$;

-- 고객마다 과세 매출(원장)과 과세 계산서. 사업자끼리는 뺀다
CREATE OR REPLACE FUNCTION public._vat_diffs(p_company uuid, p_from date, p_to date, p_sales jsonb)
RETURNS TABLE (customer_id uuid, name text, book_supply bigint, book_vat bigint, inv_supply bigint, inv_vat bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH b AS (SELECT (x->>'c')::uuid AS cid, sum((x->>'s')::bigint)::bigint AS s, sum((x->>'v')::bigint)::bigint AS v FROM jsonb_array_elements(p_sales) x WHERE x->>'t' = '과세' AND (x->>'co')::uuid = p_company GROUP BY 1),
  i AS (SELECT t.customer_id AS cid, sum(t.supply_amount)::bigint AS s, sum(t.vat_amount)::bigint AS v FROM public.tax_invoices t
         WHERE t.direction = 'sales' AND t.company_id = p_company AND t.tax_type = '과세' AND t.write_date BETWEEN p_from AND p_to AND t.customer_id IS NOT NULL AND NOT coalesce(t.counterparty_biz_no = ANY (public._tax_own_numbers()), false) GROUP BY 1)
  SELECT coalesce(b.cid, i.cid), cu.name, coalesce(b.s, 0), coalesce(b.v, 0), coalesce(i.s, 0), coalesce(i.v, 0) FROM b FULL JOIN i ON i.cid = b.cid LEFT JOIN public.customers cu ON cu.id = coalesce(b.cid, i.cid)
$$;

-- 매출을 고객·과세 종류·사업자로 묶은 것과, 사업자를 모르는 거래 수. 한 번만 계산해 돌려쓴다
CREATE OR REPLACE FUNCTION public._vat_sales(p_from date, p_to date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH s AS MATERIALIZED (SELECT * FROM public._company_sales(p_from, p_to))
  SELECT jsonb_build_object('unknown', (SELECT count(DISTINCT s.origin_id) FROM s WHERE s.company_id IS NULL AND s.src = 'app'),
    'mj_unknown', (SELECT count(*) FROM s WHERE s.company_id IS NULL AND s.src = 'mj'),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('c', x.customer_id, 't', x.tax_type, 'co', x.company_id, 's', x.s, 'v', x.v, 'n', x.n, 'last', x.d))
      FROM (SELECT customer_id, tax_type, company_id, sum(supply)::bigint AS s, sum(vat)::bigint AS v, count(*)::int AS n, max(d) AS d FROM s GROUP BY 1, 2, 3) x), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public._vat_ready(p_company uuid, p_from date, p_to date, p_key text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _all jsonb := public._vat_sales(p_from, p_to); _sales jsonb := _all->'rows'; _own text[] := public._tax_own_numbers(); _out jsonb; _s jsonb; _loose record; _b jsonb; _ov bigint; _iv bigint;
BEGIN
  SELECT jsonb_build_object(
    'tax', jsonb_build_object('n', count(*) FILTER (WHERE tax_type = '과세'), 'supply', coalesce(sum(supply_amount) FILTER (WHERE tax_type = '과세'), 0), 'vat', coalesce(sum(vat_amount) FILTER (WHERE tax_type = '과세'), 0)),
    'zero', jsonb_build_object('n', count(*) FILTER (WHERE tax_type = '영세'), 'supply', coalesce(sum(supply_amount) FILTER (WHERE tax_type = '영세'), 0)),
    'free', jsonb_build_object('n', count(*) FILTER (WHERE tax_type = '면세'), 'supply', coalesce(sum(supply_amount) FILTER (WHERE tax_type = '면세'), 0)),
    'inter', jsonb_build_object('n', count(*) FILTER (WHERE counterparty_biz_no = ANY (_own)), 'supply', coalesce(sum(supply_amount) FILTER (WHERE counterparty_biz_no = ANY (_own)), 0), 'vat', coalesce(sum(vat_amount) FILTER (WHERE counterparty_biz_no = ANY (_own)), 0)),
    'no_customer', count(*) FILTER (WHERE customer_id IS NULL AND NOT coalesce(counterparty_biz_no = ANY (_own), false)),
    'uploaded', max((created_at AT TIME ZONE 'Asia/Seoul')::date), 'last', max(write_date), 'n', count(*)) INTO _s
    FROM public.tax_invoices WHERE direction = 'sales' AND company_id = p_company AND write_date BETWEEN p_from AND p_to;

  SELECT count(*) FILTER (WHERE d.book_vat > d.inv_vat)::int AS n, coalesce(sum(greatest(d.book_supply - d.inv_supply, 0)) FILTER (WHERE d.book_vat > d.inv_vat), 0)::bigint AS supply, coalesce(sum(d.book_vat - d.inv_vat) FILTER (WHERE d.book_vat > d.inv_vat), 0)::bigint AS vat,
         count(*) FILTER (WHERE d.inv_vat > d.book_vat)::int AS over_n,
         count(*) FILTER (WHERE abs(d.book_vat - d.inv_vat) > 1 AND NOT EXISTS (SELECT 1 FROM public.vat_diff_reasons r WHERE r.company_id = p_company AND r.period_key = p_key AND r.customer_id = d.customer_id AND r.diff = d.book_vat - d.inv_vat))::int AS ask_n
    INTO _loose FROM public._vat_diffs(p_company, p_from, p_to, _sales) d;

  SELECT jsonb_build_object(
    'invoice', jsonb_build_object('n', count(DISTINCT b.id) FILTER (WHERE b.src = '계산서' AND b.state = '공제'), 'supply', coalesce(sum(b.supply) FILTER (WHERE b.src = '계산서' AND b.state = '공제'), 0), 'vat', coalesce(sum(b.vat) FILTER (WHERE b.src = '계산서'), 0)),
    'card', jsonb_build_object('n', count(*) FILTER (WHERE b.src <> '계산서' AND b.state <> '장부에만'), 'vat', coalesce(sum(b.vat) FILTER (WHERE b.src <> '계산서' AND b.state <> '장부에만'), 0)),
    'no_deduct', coalesce(sum(b.vat) FILTER (WHERE b.state = '공제 안 됨'), 0), 'no_deduct_n', count(*) FILTER (WHERE b.state = '공제 안 됨'),
    'ask', coalesce(sum(b.vat) FILTER (WHERE b.state = '확인 필요'), 0), 'ask_n', count(*) FILTER (WHERE b.state = '확인 필요'),
    'only_book', jsonb_build_object('n', count(*) FILTER (WHERE b.state = '장부에만'), 'vat', coalesce(sum(b.vat) FILTER (WHERE b.state = '장부에만'), 0)),
    'ok', coalesce(sum(b.vat) FILTER (WHERE b.state = '공제'), 0)) INTO _b FROM public._vat_buys(p_company, p_from, p_to) b;
  _b := _b || (SELECT jsonb_build_object('n', count(*), 'open', count(*) FILTER (WHERE reconcile_status IN ('unmatched', 'partial') AND NOT coalesce(counterparty_biz_no = ANY (_own), false)),
      'uploaded', max((created_at AT TIME ZONE 'Asia/Seoul')::date), 'last', max(write_date)) FROM public.tax_invoices WHERE direction = 'purchase' AND company_id = p_company AND write_date BETWEEN p_from AND p_to);
  -- 이 사업자 카드·모르는 카드 지출 가운데 부가세가 안 적힌 것
  _b := _b || (SELECT jsonb_build_object('card_no_vat', count(*)) FROM public._expense_vat(p_from, p_to) e WHERE e.proof IN ('카드', '현금영수증') AND e.vat = 0 AND NOT e.linked AND NOT e.owned AND e.ok IS DISTINCT FROM false AND e.company_id = p_company);

  _ov := (_s->'tax'->>'vat')::bigint + _loose.vat; _iv := (_b->>'ok')::bigint;
  _out := jsonb_build_object('company', p_company, 'from', p_from, 'to', p_to, 'key', p_key, 'has_rules', EXISTS (SELECT 1 FROM public.company_rules),
    'sales', _s, 'loose', jsonb_build_object('n', _loose.n, 'supply', _loose.supply, 'vat', _loose.vat, 'over_n', _loose.over_n, 'ask_n', _loose.ask_n), 'buys', _b,
    'out_vat', _ov, 'in_vat', _iv, 'diff', _ov - _iv,
    'zero_book', (SELECT coalesce(sum((x->>'s')::bigint), 0) FROM jsonb_array_elements(_sales) x WHERE x->>'t' = '영세' AND (x->>'co')::uuid = p_company),
    'unknown', (_all->>'unknown')::int + (SELECT count(*) FROM public._company_buys(p_from, p_to) q WHERE q.company_id IS NULL), 'mj_unknown', _all->'mj_unknown',
    'farm_n', (SELECT count(DISTINCT x->>'c') FROM jsonb_array_elements(_sales) x WHERE x->>'t' = '영세' AND ((x->>'co') IS NULL OR (x->>'co')::uuid = p_company) AND (x->>'s')::bigint > 0
                 AND NOT EXISTS (SELECT 1 FROM public.customer_farm_proofs f WHERE f.customer_id = (x->>'c')::uuid AND (f.valid_until IS NULL OR f.valid_until >= (x->>'last')::date))),
    'zero_unconfirmed', (SELECT count(*) FROM public.zero_rate_rules r WHERE r.basis IS NULL),
    'prepaid', (SELECT coalesce(sum(t.amount), 0) FROM public.tax_tasks t WHERE t.company_id = p_company AND t.rule_key = 'vat_pre' AND t.state IN ('신고됨', '냄') AND t.title LIKE '%예정고지%' AND t.period_from >= p_from AND t.period_to <= p_to),
    'task', (SELECT jsonb_build_object('id', t.id, 'state', t.state, 'amount', t.amount, 'done_on', t.done_on, 'updated_at', t.updated_at, 'memo', t.memo) FROM public.tax_tasks t WHERE t.company_id = p_company AND t.period_key = p_key AND t.rule_key IN ('vat', 'vat_pre') LIMIT 1));
  RETURN _out;
END $$;

-- p_key: 2026h2 · 2026q4
CREATE OR REPLACE FUNCTION public.vat_ready(p_company uuid, p_key text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _p record;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  SELECT * INTO _p FROM public._vat_period(p_key);
  IF _p.d1 IS NULL OR p_company IS NULL THEN RAISE EXCEPTION '사업자와 신고 기간을 골라 주세요'; END IF;
  RETURN public._vat_ready(p_company, _p.d1, _p.d2, p_key);
END $$;

-- 영세율로 판 것: 줄마다 품목·고객·기계·농민 확인, 달마다 합계. p_company null = 모두
CREATE OR REPLACE FUNCTION public.zero_rate_sales(p_company uuid, p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요(1년까지)'; END IF;
  WITH z AS MATERIALIZED (
    SELECT s.d, s.src, s.customer_id, s.item, s.qty, s.supply, s.company_id, CASE WHEN s.src = 'mj' THEN CASE WHEN s.item ~ '^출장' THEN '출장비' WHEN s.item ~ '^공임' THEN '공임' ELSE '천년경영 판매' END ELSE public._zero_class(s.origin, s.origin_id, coalesce(s.item, '')) END AS cls,
           m.model_name AS model, m.serial_number AS serial, cu.name, cu.branch,
           EXISTS (SELECT 1 FROM public.customer_farm_proofs f WHERE f.customer_id = s.customer_id AND (f.valid_until IS NULL OR f.valid_until >= s.d)) AS proof
      FROM public._company_sales(p_from, p_to) s LEFT JOIN public.customers cu ON cu.id = s.customer_id
      LEFT JOIN public.machine_sales_history h ON s.origin = 'machine' AND h.id = s.origin_id LEFT JOIN public.machines m ON m.id = h.machine_id
     WHERE s.tax_type = '영세' AND (p_company IS NULL OR s.company_id = p_company OR s.company_id IS NULL))
  SELECT jsonb_build_object(
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(z) ORDER BY z.d, z.name) FROM z), '[]'::jsonb),
    'monthly', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ym, x.cls) FROM (SELECT to_char(z.d, 'YYYY-MM') AS ym, z.cls, count(*)::int AS n, sum(coalesce(z.qty, 1)) AS qty, sum(z.supply)::bigint AS supply FROM z GROUP BY 1, 2) x), '[]'::jsonb),
    'people', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.proof, x.supply DESC) FROM (SELECT z.customer_id AS id, z.name, z.branch, bool_and(z.proof) AS proof, count(*)::int AS n, sum(z.supply)::bigint AS supply FROM z GROUP BY 1, 2, 3 HAVING sum(z.supply) > 0) x), '[]'::jsonb),
    'proofs', coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'customer_id', f.customer_id, 'kind', f.kind, 'checked_on', f.checked_on, 'valid_until', f.valid_until, 'photo_path', f.photo_path, 'memo', f.memo, 'by', f.checked_by_name) ORDER BY f.checked_on DESC)
        FROM public.customer_farm_proofs f WHERE f.customer_id IN (SELECT z.customer_id FROM z)), '[]'::jsonb),
    'rules', (SELECT jsonb_agg(jsonb_build_object('item_class', r.item_class, 'zero_ok', r.zero_ok, 'basis', r.basis, 'valid_from', r.valid_from, 'by', r.confirmed_by_name) ORDER BY r.item_class, r.valid_from) FROM public.zero_rate_rules r)) INTO _out;
  RETURN _out;
END $$;

-- 세무사에게 줄 자료와 화면의 자세한 표
CREATE OR REPLACE FUNCTION public.vat_detail(p_company uuid, p_key text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _p record;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  SELECT * INTO _p FROM public._vat_period(p_key);
  IF _p.d1 IS NULL OR p_company IS NULL THEN RAISE EXCEPTION '사업자와 신고 기간을 골라 주세요'; END IF;
  RETURN jsonb_build_object(
    'buys', coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.d, b.party) FROM public._vat_buys(p_company, _p.d1, _p.d2) b), '[]'::jsonb),
    'free_buys', coalesce((SELECT jsonb_agg(jsonb_build_object('d', i.write_date, 'party', i.counterparty_name, 'biz_no', i.counterparty_biz_no, 'supply', i.supply_amount) ORDER BY i.write_date) FROM public.tax_invoices i WHERE i.direction = 'purchase' AND i.company_id = p_company AND i.tax_type = '면세' AND i.write_date BETWEEN _p.d1 AND _p.d2), '[]'::jsonb),
    'sales', coalesce((SELECT jsonb_agg(jsonb_build_object('d', i.write_date, 'party', i.counterparty_name, 'biz_no', CASE WHEN i.counterparty_id_type = 'biz_no' THEN i.counterparty_biz_no END, 'tax_type', i.tax_type, 'supply', i.supply_amount, 'vat', i.vat_amount, 'inter', coalesce(i.counterparty_biz_no = ANY (public._tax_own_numbers()), false)) ORDER BY i.write_date, i.counterparty_name)
        FROM public.tax_invoices i WHERE i.direction = 'sales' AND i.company_id = p_company AND i.write_date BETWEEN _p.d1 AND _p.d2), '[]'::jsonb),
    'diffs', coalesce((SELECT jsonb_agg(to_jsonb(d) || jsonb_build_object('reason', r.reason, 'by', r.by_name) ORDER BY abs(d.book_vat - d.inv_vat) DESC) FROM public._vat_diffs(p_company, _p.d1, _p.d2, public._vat_sales(_p.d1, _p.d2)->'rows') d
        LEFT JOIN public.vat_diff_reasons r ON r.company_id = p_company AND r.period_key = p_key AND r.customer_id = d.customer_id AND r.diff = d.book_vat - d.inv_vat WHERE abs(d.book_vat - d.inv_vat) > 1), '[]'::jsonb));
END $$;

-- 차이 이유 적기 (reason null = 지우기)
CREATE OR REPLACE FUNCTION public.set_vat_diff_reason(p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _c uuid := (p->>'company_id')::uuid; _k text := p->>'period_key'; _cu uuid := (p->>'customer_id')::uuid;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '이유를 적을 권한이 없어요'; END IF;
  IF nullif(p->>'reason', '') IS NULL THEN DELETE FROM public.vat_diff_reasons WHERE company_id = _c AND period_key = _k AND customer_id = _cu; RETURN; END IF;
  INSERT INTO public.vat_diff_reasons (company_id, period_key, customer_id, diff, reason, by_name) VALUES (_c, _k, _cu, (p->>'diff')::bigint, p->>'reason', left(public._actor_name(auth.uid()), 40))
    ON CONFLICT (company_id, period_key, customer_id) DO UPDATE SET diff = excluded.diff, reason = excluded.reason, by_name = excluded.by_name, updated_at = now();
END $$;

-- ── 6. 순서 화면: 부가세 준비 (subject = 2026h2, 사업자마다) ──────────────────
INSERT INTO public.flow_kinds (key, title, sort) VALUES ('vat_prep', '부가세 신고 준비', 20) ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION public._flow_can_vat_prep(p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT CASE WHEN p_write THEN public._can_manage_tax_invoices() ELSE public._can_view_accounting() END $$;

CREATE OR REPLACE FUNCTION public._flow_suggest_vat_prep()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  -- 기한이 45일 안으로 온 신고. 고지서만 내면 되는 것(예정고지·모름)은 뺀다
  SELECT coalesce(jsonb_agg(jsonb_build_object('subject', s.period_key, 'title', left(c.company_name || ' ' || replace(replace(s.title, ' 확정신고 · 납부', ''), ' 예정신고 · 납부', ' 예정'), 80), 'company', s.company_id, 'due_on', s.due_on) ORDER BY s.due_on, c.sort_order), '[]'::jsonb)
    FROM (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date AS t) n, LATERAL public._tax_schedule(n.t - 60, n.t + 45) s JOIN public.companies c ON c.id = s.company_id
   WHERE (s.rule_key = 'vat' OR (s.rule_key = 'vat_pre' AND s.title LIKE '%예정신고%'))
     AND NOT EXISTS (SELECT 1 FROM public.tax_tasks t WHERE t.company_id = s.company_id AND t.rule_key = s.rule_key AND t.period_key = s.period_key AND t.state IN ('신고됨', '냄', '해당 없음'))
$$;

CREATE OR REPLACE FUNCTION public._flow_facts_vat_prep(p_subject text, p_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _p record; _r jsonb; _filed boolean; _s jsonb; _b jsonb; _today date := (now() AT TIME ZONE 'Asia/Seoul')::date; _w jsonb := '[]'::jsonb; _w2 jsonb := '[]'::jsonb; _w3 jsonb := '[]'::jsonb; _up date;
BEGIN
  SELECT * INTO _p FROM public._vat_period(p_subject);
  IF _p.d1 IS NULL THEN RAISE EXCEPTION '어느 신고 기간인지 알 수 없어요'; END IF;
  IF p_company IS NULL OR NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company) THEN RAISE EXCEPTION '사업자를 골라 주세요'; END IF;
  _r := public._vat_ready(p_company, _p.d1, _p.d2, p_subject); _s := _r->'sales'; _b := _r->'buys';
  _filed := coalesce(_r->'task'->>'state' IN ('신고됨', '냄') AND _r->'task'->>'amount' IS NOT NULL, false);
  IF _p.d2 >= _today THEN _w := _w || jsonb_build_object('text', '아직 이 기간이 끝나지 않았어요. 미리 준비하고, 끝난 뒤에 계산서를 한 번 더 올려 주세요', 'url', NULL); END IF;
  IF EXISTS (SELECT 1 FROM public._tax_schedule(_p.d2 + 1, _p.d2 + 60) x WHERE x.company_id = p_company AND x.rule_key = 'vat' AND x.ask IS NOT NULL) THEN
    _w := _w || jsonb_build_object('text', '예정신고를 하는 회사인지 아직 안 정했어요. 맞으면 뒤 석 달만 신고해요', 'url', '/accounting?tab=calendar'); END IF;
  IF NOT (_r->>'has_rules')::boolean THEN _w := _w || jsonb_build_object('text', '어느 사업자 일인지 아직 안 정해서 계산서만으로 계산해요', 'url', '/quotes/companies'); END IF;
  _up := least((_s->>'uploaded')::date, (_b->>'uploaded')::date);
  IF (_s->>'n')::int = 0 OR (_b->>'n')::int = 0 THEN _w2 := _w2 || jsonb_build_object('text', CASE WHEN (_s->>'n')::int = 0 THEN '매출' ELSE '매입' END || ' 계산서가 한 장도 없어요. 홈택스에서 받아 올려 주세요', 'url', '/accounting?tab=invoice');
  ELSIF _up < _p.d2 + 11 THEN _w2 := _w2 || jsonb_build_object('text', '마지막으로 올린 날이 ' || to_char(_up, 'FMMM"월 "FMDD"일"') || '이에요. 계산서는 다음 달 10일까지 끊으니 그 뒤에 한 번 더 올려 주세요', 'url', '/accounting?tab=invoice'); END IF;
  IF (_r->>'unknown')::int > 0 THEN _w3 := _w3 || jsonb_build_object('text', '어느 사업자 것인지 모르는 거래가 ' || (_r->>'unknown') || '건 있어요', 'url', '/accounting?tab=company'); END IF;
  IF (_s->>'no_customer')::int > 0 THEN _w3 := _w3 || jsonb_build_object('text', '고객을 못 찾은 매출 계산서가 ' || (_s->>'no_customer') || '장 있어요', 'url', '/accounting?tab=invoice'); END IF;
  RETURN jsonb_build_array(
    jsonb_build_object('key', 'period', 'kind', 'confirm', 'done', _filed, 'facts', jsonb_build_object('from', _p.d1, 'to', _p.d2), 'warn', _w),
    jsonb_build_object('key', 'hometax', 'kind', 'confirm', 'done', _filed, 'facts', jsonb_build_object('sales', _s->'n', 'buys', _b->'n', 'sales_last', _s->'last', 'buys_last', _b->'last'), 'warn', _w2),
    jsonb_build_object('key', 'purchases', 'kind', 'auto', 'done', _filed OR (_b->>'open')::int = 0, 'facts', jsonb_build_object('open', _b->'open', 'only_book', _b->'only_book'->'n')),
    jsonb_build_object('key', 'farm', 'kind', 'auto', 'done', _filed OR (_r->>'farm_n')::int = 0, 'facts', jsonb_build_object('n', _r->'farm_n')),
    jsonb_build_object('key', 'deduct', 'kind', 'auto', 'done', _filed OR (_b->>'ask_n')::int = 0, 'facts', jsonb_build_object('ask', _b->'ask_n', 'no', _b->'no_deduct_n', 'no_vat', _b->'card_no_vat')),
    jsonb_build_object('key', 'compare', 'kind', 'confirm', 'done', _filed, 'facts', jsonb_build_object('ask', _r->'loose'->'ask_n', 'unknown', _r->'unknown', 'refund', (_r->>'diff')::bigint < 0), 'warn', _w3),
    jsonb_build_object('key', 'send', 'kind', 'outside', 'done', _filed, 'facts', '{}'::jsonb),
    jsonb_build_object('key', 'result', 'kind', 'action', 'done', _filed, 'facts', jsonb_build_object('state', _r->'task'->'state')));
END $$;

-- ── 7. 기한 모으기 · 통장 출금 짝 ───────────────────────────────────────────
INSERT INTO public.due_sources (key, sort) VALUES ('tax', 15) ON CONFLICT (key) DO NOTHING;
-- 같은 일은 사업자를 묶어 한 줄. 금액은 넣지 않는다
CREATE OR REPLACE FUNCTION public._due_feed_tax(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH a AS (
    SELECT s.rule_key, s.due_on, s.title, c.company_name AS co FROM public._tax_schedule(p_today - 90, p_until) s LEFT JOIN public.companies c ON c.id = s.company_id
     WHERE NOT s.alt AND NOT EXISTS (SELECT 1 FROM public.tax_tasks t WHERE t.rule_key = s.rule_key AND t.period_key = s.period_key AND t.company_id IS NOT DISTINCT FROM s.company_id AND t.state IN ('신고됨', '냄', '해당 없음') AND NOT (t.state = '신고됨' AND coalesce(t.amount, 0) > 0))
    UNION ALL
    SELECT 'custom:' || t.id, t.due_on, t.title, c.company_name FROM public.tax_tasks t LEFT JOIN public.companies c ON c.id = t.company_id WHERE t.rule_key = 'custom' AND t.state IN ('할 일', '자료 보냄') AND t.due_on BETWEEN p_today - 90 AND p_until)
  SELECT a.rule_key || ':' || a.due_on, 'view_accounting', NULL::uuid[], '세무', min(a.title) || CASE WHEN count(a.co) > 1 THEN ' (사업자 ' || count(DISTINCT a.co) || '곳)' WHEN count(a.co) = 1 THEN ' (' || min(a.co) || ')' ELSE '' END, a.due_on, '/accounting?tab=calendar'
    FROM a GROUP BY a.rule_key, a.due_on
$$;

-- 통장 정리(bank)가 이름으로 부르는 둘. 원천세는 급여 화면(pay)이 있으면 그쪽이 맡는다
CREATE OR REPLACE FUNCTION public._bank_targets_tax()
RETURNS TABLE (ref_id uuid, kind text, title text, amount bigint, due_on date, company_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT t.id, 'tax', t.title, t.amount - p.paid, t.due_on, t.company_id FROM public.tax_tasks t, LATERAL (SELECT coalesce(sum(x.amount), 0)::bigint AS paid FROM public.tax_task_payments x WHERE x.task_id = t.id) p
   WHERE t.amount > p.paid AND t.state IN ('할 일', '자료 보냄', '신고됨') AND NOT (t.rule_key = 'withholding' AND to_regprocedure('public._bank_targets_payroll()') IS NOT NULL)
$$;
CREATE OR REPLACE FUNCTION public._bank_target_apply_tax(p_ref uuid, p_tx uuid, p_amount bigint, p_undo boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.tax_tasks; _paid bigint;
BEGIN
  SELECT * INTO _t FROM public.tax_tasks WHERE id = p_ref FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '세무 달력에서 그 일을 찾지 못했어요'; END IF;
  IF p_undo THEN DELETE FROM public.tax_task_payments WHERE task_id = p_ref AND tx_id = p_tx;
  ELSE
    SELECT coalesce(sum(amount), 0) INTO _paid FROM public.tax_task_payments WHERE task_id = p_ref AND tx_id <> p_tx;
    IF coalesce(_t.amount, 0) < _paid + p_amount THEN RAISE EXCEPTION '세무 달력에 적힌 금액보다 많아요. 세무 달력에서 금액을 먼저 확인해 주세요'; END IF;
    INSERT INTO public.tax_task_payments (task_id, tx_id, amount) VALUES (p_ref, p_tx, p_amount) ON CONFLICT (task_id, tx_id) DO UPDATE SET amount = excluded.amount;
  END IF;
  SELECT coalesce(sum(amount), 0) INTO _paid FROM public.tax_task_payments WHERE task_id = p_ref;
  UPDATE public.tax_tasks SET state = CASE WHEN _paid >= amount AND _paid > 0 THEN '냄' ELSE '신고됨' END,
         done_on = CASE WHEN _paid >= amount AND _paid > 0 THEN (SELECT b.tx_date FROM public.bank_transactions b WHERE b.id = p_tx) ELSE done_on END, updated_at = clock_timestamp() WHERE id = p_ref;
END $$;
DO $$ BEGIN
  IF to_regclass('public.bank_target_sources') IS NOT NULL THEN
    EXECUTE $q$INSERT INTO public.bank_target_sources (key, label, active) VALUES ('tax', '세금', true) ON CONFLICT (key) DO NOTHING$q$;
  END IF;
END $$;

-- ── 8. 권한 ────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public._zero_class(text, uuid, text), public._zero_ok(text, date), public.ledger_entries_tax(), public.farm_proofs_follow_merge(), public._vat_period(text), public._tax_schedule(date, date), public._tax_payroll_hint(uuid, date, date),
  public.tax_calendar(date, date), public.save_tax_profile(jsonb), public.save_tax_task(jsonb), public.delete_tax_task(uuid), public._vat_filed(uuid, date), public.expenses_vat_filed_guard(), public.save_zero_rate_rule(jsonb), public.save_farm_proof(jsonb), public.delete_farm_proof(uuid),
  public._vat_buys(uuid, date, date), public._vat_diffs(uuid, date, date, jsonb), public._vat_sales(date, date), public._vat_ready(uuid, date, date, text), public.vat_ready(uuid, text), public.zero_rate_sales(uuid, date, date), public.vat_detail(uuid, text), public.set_vat_diff_reason(jsonb),
  public._flow_can_vat_prep(boolean), public._flow_suggest_vat_prep(), public._flow_facts_vat_prep(text, uuid), public._due_feed_tax(date, date), public._bank_targets_tax(), public._bank_target_apply_tax(uuid, uuid, bigint, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tax_calendar(date, date), public.save_tax_profile(jsonb), public.save_tax_task(jsonb), public.delete_tax_task(uuid), public.save_zero_rate_rule(jsonb), public.save_farm_proof(jsonb), public.delete_farm_proof(uuid),
  public.vat_ready(uuid, text), public.zero_rate_sales(uuid, date, date), public.vat_detail(uuid, text), public.set_vat_diff_reason(jsonb) TO authenticated;

-- 짧은 조회인데 실행 계획을 기계어로 옮기느라(jit) 1초씩 더 걸린다. 이 함수들에서만 끈다
DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['tax_calendar(date, date)', 'vat_ready(uuid, text)', 'zero_rate_sales(uuid, date, date)', 'vat_detail(uuid, text)', '_flow_suggest_vat_prep()', '_flow_facts_vat_prep(text, uuid)', '_due_feed_tax(date, date)', '_bank_targets_tax()'] LOOP
    EXECUTE format('ALTER FUNCTION public.%s SET jit = off', f);
  END LOOP;
END $$;
