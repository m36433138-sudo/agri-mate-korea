-- 0104 세무사 자료 (더존 분개 내보내기)
-- 세무·마감 「세무사 자료」 탭이 기간의 매출·입금·매입·출금·지출을 한 번에 읽어
-- 더존(Smart A·WEHAGO T)에 맞춘 매입매출 / 일반전표 / 분개장 엑셀로 만든다.
-- 계정과목 코드는 더존 기본 계정이 기본값이고(src/lib/douzoneExport.ts), 세무사 계정과 다르면
-- 관리자가 화면에서 바꾼 값만 accounting_account_map 에 남는다.

CREATE TABLE IF NOT EXISTS public.accounting_account_map (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (char_length(key) BETWEEN 1 AND 40),
  code text NOT NULL CHECK (code ~ '^[0-9]{3,6}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 30),
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.accounting_account_map ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.accounting_account_map FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounting_account_map TO authenticated;

DROP POLICY IF EXISTS "Accounting viewers read account map" ON public.accounting_account_map;
CREATE POLICY "Accounting viewers read account map" ON public.accounting_account_map
  FOR SELECT TO authenticated USING (public._can_view_accounting());
DROP POLICY IF EXISTS "Admins write account map" ON public.accounting_account_map;
CREATE POLICY "Admins write account map" ON public.accounting_account_map
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE OR REPLACE FUNCTION public.accounting_account_map_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_by := auth.uid();
  NEW.updated_at := now();
  NEW.name := btrim(NEW.name);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS accounting_account_map_stamp ON public.accounting_account_map;
CREATE TRIGGER accounting_account_map_stamp BEFORE INSERT OR UPDATE ON public.accounting_account_map
  FOR EACH ROW EXECUTE FUNCTION public.accounting_account_map_stamp();

DROP TRIGGER IF EXISTS trg_audit ON public.accounting_account_map;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.accounting_account_map
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 기간의 원자료. 장부 전환일 전은 천년경영(신천년) 원장, 뒤는 CSGM 장부(book 'app')를 쓴다 (vat_summary 와 같은 규칙).
-- 매출은 날짜·고객·원본·구분(기계/공임/부품·기타)·과세 구분·부호로 묶고, 입금·할인·대물은 줄마다,
-- 매입·거래처 출금·지출(매입 전표 밖)은 전표마다 돌려준다. 계정 나누기는 화면(src/lib/douzoneExport.ts)이 한다.
CREATE OR REPLACE FUNCTION public.accounting_export(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN jsonb_build_object(
    'switch_date', _s,
    'sales', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.customer, x.origin_id) FROM (
        SELECT l.entry_date d,
               CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               l.origin_type, l.origin_id, l.customer_id,
               coalesce(c.name, '(고객 없음)') customer, c.business_number bizno,
               CASE WHEN l.origin_type = 'machine' THEN 'machine'
                    WHEN coalesce(l.item_name, '') ~ '^(공임|출장)' THEN 'labor'
                    ELSE 'goods' END cls,
               coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END) tax_type,
               (coalesce(l.item_name, '') LIKE '환불 지급%') refund,
               CASE WHEN coalesce(l.item_name, '') LIKE '환불 지급%'
                    THEN substring(l.item_name FROM '환불 지급\(([^)]*)\)') END refund_method,
               count(*)::int n,
               sum(coalesce(l.supply_amount, l.total_amount))::bigint supply,
               sum(coalesce(l.vat_amount, 0))::bigint vat,
               sum(l.total_amount)::bigint total,
               left(string_agg(DISTINCT regexp_replace(coalesce(l.item_name, ''), '\s+', ' ', 'g'), ', '), 120) items
          FROM public.ledger_entries l
          LEFT JOIN public.customers c ON c.id = l.customer_id
         WHERE l.kind = 'sale' AND coalesce(l.total_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
         GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, sign(l.total_amount)) x), '[]'::jsonb),
    'receipts', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.customer) FROM (
        SELECT l.entry_date d,
               CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               l.kind, l.origin_type, l.customer_id,
               coalesce(c.name, '(고객 없음)') customer, c.business_number bizno,
               coalesce(fp.method,
                        CASE WHEN l.origin_type = 'machine' THEN '대물'
                             ELSE substring(coalesce(l.item_name, '') FROM '^입금\(([^)]*)\)') END) method,
               fp.bank_account,
               CASE WHEN l.kind = 'discount' THEN coalesce(l.discount_amount, 0) ELSE coalesce(l.paid_amount, 0) END::bigint amount,
               regexp_replace(coalesce(l.item_name, ''), '\s+', ' ', 'g') item
          FROM public.ledger_entries l
          LEFT JOIN public.customers c ON c.id = l.customer_id
          LEFT JOIN public.finance_payments fp ON l.origin_type = 'payment' AND fp.id = l.origin_id
         WHERE l.kind IN ('payment', 'discount') AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
           AND (CASE WHEN l.kind = 'discount' THEN coalesce(l.discount_amount, 0) ELSE coalesce(l.paid_amount, 0) END) <> 0) x), '[]'::jsonb),
    'purchases', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.vendor) FROM (
        SELECT p.id, p.purchase_date d, coalesce(v.name, p.vendor_name, '(거래처 없음)') vendor,
               coalesce(p.business_number, v.business_number) bizno, p.kind,
               coalesce(p.supply_amount, coalesce(p.total_amount, 0) - coalesce(p.vat_amount, 0))::bigint supply,
               coalesce(p.vat_amount, 0)::bigint vat, coalesce(p.total_amount, 0)::bigint total,
               (p.vat_amount IS NULL) no_vat,
               p.payment_method method, coalesce(p.tax_invoice, false) tax_invoice, coalesce(p.is_return, false) is_return,
               cc.name card, p.doc_number, p.branch,
               (SELECT left(string_agg(i.name, ', ' ORDER BY i.line_no), 120) FROM public.purchase_items i WHERE i.purchase_id = p.id) items
          FROM public.purchases p
          LEFT JOIN public.vendors v ON v.id = p.vendor_id
          LEFT JOIN public.company_cards cc ON cc.id = p.card_id
         WHERE p.purchase_date BETWEEN p_from AND p_to) x), '[]'::jsonb),
    'vendor_payments', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.vendor) FROM (
        SELECT vp.id, vp.paid_date d, coalesce(v.name, '(거래처 없음)') vendor, v.business_number bizno,
               vp.amount::bigint amount, vp.method, vp.bank_account, vp.notes
          FROM public.vendor_payments vp
          LEFT JOIN public.vendors v ON v.id = vp.vendor_id
         WHERE vp.paid_date BETWEEN p_from AND p_to) x), '[]'::jsonb),
    'expenses', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.vendor) FROM (
        SELECT e.id, e.expense_date d, coalesce(nullif(btrim(e.vendor), ''), '(거래처 없음)') vendor, e.business_number bizno,
               e.category, e.description, round(coalesce(e.amount, 0))::bigint amount, round(coalesce(e.vat, 0))::bigint vat,
               e.payment_method method, cc.name card, e.branch
          FROM public.expenses e
          LEFT JOIN public.company_cards cc ON cc.id = e.card_id
         WHERE e.expense_date BETWEEN p_from AND p_to
           AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group IS NOT NULL AND p.expense_group = e.receipt_group::text)) x), '[]'::jsonb),
    'stock_machines', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.machine_type, x.kind) FROM (
        SELECT m.machine_type, m.kind, count(*)::int n,
               count(*) FILTER (WHERE coalesce(m.purchase_price, 0) > 0)::int priced,
               coalesce(sum(m.purchase_price) FILTER (WHERE coalesce(m.purchase_price, 0) > 0), 0)::bigint amount
          FROM public.machines m
         WHERE m.machine_type NOT IN ('타사기계', '타사구매')
           AND m.entry_date <= p_to
           AND (m.status = '재고중' OR (m.status = '판매완료' AND m.sale_date > p_to))
         GROUP BY 1, 2) x), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.accounting_export(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_export(date, date) TO authenticated;
