-- 0101: 과세 구분 (과세 · 영세율 · 면세) + 부가세 집계
-- 천년경영(신천년)에서는 고객마다 부가세가 정해져 있다: 영세율 농업인은 같은 값을 받되 공급가 = 합계, 부가세 0으로 적는다.
-- CSGM 장부(book 'app') 매출 줄도 청구 고객(customer_id)의 구분을 따라 공급가·부가세를 나눈다.
-- 세무·마감 화면(view_accounting)은 vat_summary 로 기간별 매출·매입 부가세를 모아 본다.

ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS tax_type text NOT NULL DEFAULT '과세';
DO $$ BEGIN
  ALTER TABLE public.customers ADD CONSTRAINT customers_tax_type_check CHECK (tax_type IN ('과세', '영세', '면세'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.ledger_entries ADD COLUMN IF NOT EXISTS tax_type text;
DO $$ BEGIN
  ALTER TABLE public.ledger_entries ADD CONSTRAINT ledger_entries_tax_type_check CHECK (tax_type IS NULL OR tax_type IN ('과세', '영세', '면세'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 세무·마감 화면을 볼 수 있는 사람 (관리자 또는 「세무·마감 조회」)
CREATE OR REPLACE FUNCTION public._can_view_accounting()
RETURNS boolean LANGUAGE sql STABLE SET search_path = 'public' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'view_accounting'))
$$;
REVOKE ALL ON FUNCTION public._can_view_accounting() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_view_accounting() TO authenticated;

-- 앱 장부 매출·할인 줄: 과세 구분을 청구 고객에서 가져오고 매출 줄의 공급가·부가세를 다시 나눈다.
-- 천년경영 줄(book new/old-*)은 손대지 않는다 (가져온 값 그대로).
CREATE OR REPLACE FUNCTION public.ledger_entries_tax()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.book IS DISTINCT FROM 'app' OR coalesce(NEW.kind, '') NOT IN ('sale', 'discount') THEN RETURN NEW; END IF;
  IF NEW.tax_type IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.customer_id IS DISTINCT FROM OLD.customer_id AND NEW.tax_type IS NOT DISTINCT FROM OLD.tax_type) THEN
    NEW.tax_type := coalesce((SELECT c.tax_type FROM public.customers c WHERE c.id = NEW.customer_id), '과세');
  END IF;
  IF NEW.kind = 'sale' THEN
    NEW.supply_amount := CASE WHEN NEW.tax_type = '과세' THEN round(coalesce(NEW.total_amount, 0) / 1.1) ELSE coalesce(NEW.total_amount, 0) END;
    NEW.vat_amount := coalesce(NEW.total_amount, 0) - NEW.supply_amount;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ledger_entries_tax() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ledger_entries_tax ON public.ledger_entries;
CREATE TRIGGER trg_ledger_entries_tax BEFORE INSERT OR UPDATE ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.ledger_entries_tax();

-- 고객 과세 구분을 바꾸면 장부 전환일 뒤 그 고객 앞 앱 매출·할인 줄도 따라간다
CREATE OR REPLACE FUNCTION public.customers_tax_type_follow()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.ledger_entries SET tax_type = NEW.tax_type
   WHERE book = 'app' AND customer_id = NEW.id AND kind IN ('sale', 'discount')
     AND entry_date >= public.ledger_switch_date() AND tax_type IS DISTINCT FROM NEW.tax_type;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.customers_tax_type_follow() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_customers_tax_type_follow ON public.customers;
CREATE TRIGGER trg_customers_tax_type_follow AFTER UPDATE OF tax_type ON public.customers
  FOR EACH ROW WHEN (NEW.tax_type IS DISTINCT FROM OLD.tax_type) EXECUTE FUNCTION public.customers_tax_type_follow();

-- 채우기: 천년경영 매출 줄의 부가세로 고객 구분을 정한다.
-- 신천년 줄이 있으면 신천년만, 없으면 구천년(장흥·강진)으로. 반이 넘게 부가세 0이면 영세율.
CREATE SCHEMA IF NOT EXISTS mj_scratch;
CREATE TABLE IF NOT EXISTS mj_scratch.tax_type_0101 (
  customer_id uuid PRIMARY KEY,
  n_new int NOT NULL, z_new int NOT NULL, n_old int NOT NULL, z_old int NOT NULL,
  chosen text NOT NULL, mixed boolean NOT NULL, prev text, set_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO mj_scratch.tax_type_0101 (customer_id, n_new, z_new, n_old, z_old, chosen, mixed, prev)
SELECT x.customer_id, x.n_new, x.z_new, x.n_old, x.z_old,
       CASE WHEN x.n_new > 0 THEN CASE WHEN x.z_new * 2 > x.n_new THEN '영세' ELSE '과세' END
            ELSE CASE WHEN x.z_old * 2 > x.n_old THEN '영세' ELSE '과세' END END,
       CASE WHEN x.n_new > 0 THEN x.z_new > 0 AND x.z_new < x.n_new ELSE x.z_old > 0 AND x.z_old < x.n_old END,
       c.tax_type
  FROM (SELECT l.customer_id,
               count(*) FILTER (WHERE l.book = 'new')::int n_new,
               count(*) FILTER (WHERE l.book = 'new' AND coalesce(l.vat_amount, 0) = 0)::int z_new,
               count(*) FILTER (WHERE l.book <> 'new')::int n_old,
               count(*) FILTER (WHERE l.book <> 'new' AND coalesce(l.vat_amount, 0) = 0)::int z_old
          FROM public.ledger_entries l
         WHERE l.kind = 'sale' AND coalesce(l.total_amount, 0) <> 0 AND l.customer_id IS NOT NULL
           AND l.book IN ('new', 'old-jh', 'old-gj')
         GROUP BY l.customer_id) x
  JOIN public.customers c ON c.id = x.customer_id
ON CONFLICT (customer_id) DO NOTHING;

UPDATE public.customers c SET tax_type = t.chosen
  FROM mj_scratch.tax_type_0101 t
 WHERE t.customer_id = c.id AND t.chosen <> '과세' AND c.tax_type = '과세';

-- 남은 앱 줄(과세 고객)도 구분을 적고 공급가·부가세를 다시 나눈다
UPDATE public.ledger_entries SET tax_type = NULL
 WHERE book = 'app' AND kind IN ('sale', 'discount') AND tax_type IS NULL;

-- 부가세 집계: 기간 안 매출(장부 전환일 전은 천년경영 신천년, 뒤는 CSGM), 입금 할인(참고), 매입, 매입 밖 지출, 고객 구분 수.
-- 천년경영 줄은 구분 칸이 없어 부가세가 있으면 과세, 0이면 영세로 본다. 「환불 지급」 줄은 돈을 돌려준 것이라 뺀다.
CREATE OR REPLACE FUNCTION public.vat_summary(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN jsonb_build_object(
    'switch_date', _s,
    'sales', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ym, x.src, x.tax_type) FROM (
        SELECT to_char(l.entry_date, 'YYYY-MM') ym,
               CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END) tax_type,
               count(*)::int n, sum(coalesce(l.supply_amount, 0))::bigint supply,
               sum(coalesce(l.vat_amount, 0))::bigint vat, sum(l.total_amount)::bigint total
          FROM public.ledger_entries l
         WHERE l.kind = 'sale' AND coalesce(l.total_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
           AND coalesce(l.item_name, '') NOT LIKE '환불 지급%'
         GROUP BY 1, 2, 3) x), '[]'::jsonb),
    'discounts', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ym, x.src) FROM (
        SELECT to_char(l.entry_date, 'YYYY-MM') ym, CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               count(*)::int n, sum(coalesce(l.discount_amount, 0))::bigint amount
          FROM public.ledger_entries l
         WHERE l.kind = 'discount' AND coalesce(l.discount_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
         GROUP BY 1, 2) x), '[]'::jsonb),
    'purchases', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ym, x.invoice, x.is_return) FROM (
        SELECT to_char(p.purchase_date, 'YYYY-MM') ym, coalesce(p.tax_invoice, false) invoice, coalesce(p.is_return, false) is_return,
               count(*)::int n,
               sum(coalesce(p.supply_amount, coalesce(p.total_amount, 0) - coalesce(p.vat_amount, 0)))::bigint supply,
               sum(coalesce(p.vat_amount, 0))::bigint vat, sum(coalesce(p.total_amount, 0))::bigint total,
               count(*) FILTER (WHERE p.vat_amount IS NULL)::int n_no_vat
          FROM public.purchases p
         WHERE p.purchase_date BETWEEN p_from AND p_to
         GROUP BY 1, 2, 3) x), '[]'::jsonb),
    'expenses', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ym) FROM (
        SELECT to_char(e.expense_date, 'YYYY-MM') ym, count(*)::int n,
               sum(coalesce(e.amount, 0))::bigint amount, sum(coalesce(e.vat, 0))::bigint vat,
               count(*) FILTER (WHERE coalesce(e.vat, 0) = 0)::int n_no_vat
          FROM public.expenses e
         WHERE e.expense_date BETWEEN p_from AND p_to
           AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group IS NOT NULL AND p.expense_group = e.receipt_group::text)
         GROUP BY 1) x), '[]'::jsonb),
    'customers', (SELECT jsonb_object_agg(t.tax_type, t.n) FROM (SELECT c.tax_type, count(*)::int n FROM public.customers c GROUP BY 1) t)
  );
END $$;
REVOKE ALL ON FUNCTION public.vat_summary(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vat_summary(date, date) TO authenticated;
