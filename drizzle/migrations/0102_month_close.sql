-- 월마감 잠금 (2단계-2)
-- ledger_settings.closed_through(마감일)까지, 장부 시작일(switch_date)부터의 날짜에 묶인 돈 기록은
-- 새로 넣기·금액/날짜 고치기·지우기를 DB에서 막는다. 마감/다시 열기는 관리자만 set_accounting_close로 하고
-- accounting_close_log에 누가·언제·어디까지·그 기간 합계를 남긴다.
-- 고객 합치기(merge_customers)·기계 합치기(merge_machines)·미수 함께(_customer_rebill)처럼 금액·날짜가 그대로인
-- 정리는 계속 된다. 마감한 원장 줄의 과세 구분·공급가·부가세는 고객 과세 구분이 바뀌어도 그대로 둔다.

ALTER TABLE public.ledger_settings
  ADD COLUMN IF NOT EXISTS closed_through date,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_by uuid;

CREATE TABLE IF NOT EXISTS public.accounting_close_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action text NOT NULL CHECK (action IN ('close', 'reopen')),
  through_before date,
  through_after date,
  note text,
  totals jsonb,
  actor uuid DEFAULT auth.uid(),
  actor_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS accounting_close_log_created_idx ON public.accounting_close_log (created_at DESC);
ALTER TABLE public.accounting_close_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Accounting viewers read close log" ON public.accounting_close_log;
CREATE POLICY "Accounting viewers read close log" ON public.accounting_close_log
  FOR SELECT TO authenticated USING (public._can_view_accounting());
REVOKE ALL ON public.accounting_close_log FROM anon;
GRANT SELECT ON public.accounting_close_log TO authenticated;

-- 마감일 (없으면 null)
CREATE OR REPLACE FUNCTION public.accounting_closed_through()
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT closed_through FROM public.ledger_settings WHERE id = 1
$$;
REVOKE ALL ON FUNCTION public.accounting_closed_through() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_closed_through() TO authenticated, service_role;

-- 그 날짜가 마감한 기간(장부 시작일 ~ 마감일)인지
CREATE OR REPLACE FUNCTION public._is_closed_date(p_date date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_date IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.ledger_settings s
     WHERE s.id = 1 AND s.closed_through IS NOT NULL AND p_date <= s.closed_through AND p_date >= s.switch_date)
$$;
REVOKE ALL ON FUNCTION public._is_closed_date(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._is_closed_date(date) TO authenticated, service_role;

-- 막을 때 내는 말: p_what 은 「수리 기록은」처럼 조사까지 붙여서 넘긴다
CREATE OR REPLACE FUNCTION public._close_refuse(p_date date, p_what text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t date := public.accounting_closed_through();
BEGIN
  RAISE EXCEPTION '%은 마감한 기간이에요(%까지 마감). 마감한 기간의 % 새로 넣거나 고치거나 지울 수 없어요. 꼭 고쳐야 하면 관리자가 세무·마감 → 월마감에서 그 기간을 다시 열어 주세요.',
    to_char(p_date, 'YYYY"년" FMMM"월" FMDD"일"'), to_char(_t, 'YYYY"년" FMMM"월" FMDD"일"'), p_what
    USING ERRCODE = 'P0001', HINT = 'accounting_closed';
END $$;
REVOKE ALL ON FUNCTION public._close_refuse(date, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._close_merging()
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(current_setting('app.close_merge', true), '') = 'on'
$$;
REVOKE ALL ON FUNCTION public._close_merging() FROM PUBLIC, anon, authenticated;

-- ── 원본 전표 잠금 ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.repairs_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(NEW.repair_date) THEN PERFORM public._close_refuse(NEW.repair_date, '수리 기록은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(OLD.repair_date) THEN PERFORM public._close_refuse(OLD.repair_date, '수리 기록은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(OLD.repair_date) OR public._is_closed_date(NEW.repair_date))
     AND ((NEW.repair_date, NEW.labor_cost, NEW.total_cost, NEW.is_free_service, NEW.waived_amount, NEW.stock_repair)
            IS DISTINCT FROM (OLD.repair_date, OLD.labor_cost, OLD.total_cost, OLD.is_free_service, OLD.waived_amount, OLD.stock_repair)
          OR (NOT public._close_merging()
              AND (NEW.machine_id, NEW.bill_customer_id) IS DISTINCT FROM (OLD.machine_id, OLD.bill_customer_id))) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.repair_date) THEN OLD.repair_date ELSE NEW.repair_date END,
                                 '수리의 날짜·금액·기계·청구 고객은');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.repairs_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_repairs_close_guard ON public.repairs;
CREATE TRIGGER zz_repairs_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.repairs
  FOR EACH ROW EXECUTE FUNCTION public.repairs_close_guard();

CREATE OR REPLACE FUNCTION public.repair_parts_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _old date; _new date;
BEGIN
  IF TG_OP <> 'INSERT' THEN SELECT repair_date INTO _old FROM public.repairs WHERE id = OLD.repair_id; END IF;
  IF TG_OP <> 'DELETE' THEN SELECT repair_date INTO _new FROM public.repairs WHERE id = NEW.repair_id; END IF;
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(_new) THEN PERFORM public._close_refuse(_new, '수리 부품은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(_old) THEN PERFORM public._close_refuse(_old, '수리 부품은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(_old) OR public._is_closed_date(_new))
     AND (NEW.repair_id, NEW.part_id, NEW.quantity, NEW.unit_price, NEW.branch)
         IS DISTINCT FROM (OLD.repair_id, OLD.part_id, OLD.quantity, OLD.unit_price, OLD.branch) THEN
    PERFORM public._close_refuse(coalesce(CASE WHEN public._is_closed_date(_old) THEN _old END, _new), '수리 부품은');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.repair_parts_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_repair_parts_close_guard ON public.repair_parts;
CREATE TRIGGER zz_repair_parts_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.repair_parts
  FOR EACH ROW EXECUTE FUNCTION public.repair_parts_close_guard();

CREATE OR REPLACE FUNCTION public.part_sales_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(NEW.sale_date) THEN PERFORM public._close_refuse(NEW.sale_date, '부품 판매는'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(OLD.sale_date) THEN PERFORM public._close_refuse(OLD.sale_date, '부품 판매는'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(OLD.sale_date) OR public._is_closed_date(NEW.sale_date))
     AND ((NEW.sale_date, NEW.branch, NEW.subtotal, NEW.discount, NEW.total_amount)
            IS DISTINCT FROM (OLD.sale_date, OLD.branch, OLD.subtotal, OLD.discount, OLD.total_amount)
          OR (NOT public._close_merging() AND NEW.customer_id IS DISTINCT FROM OLD.customer_id)) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.sale_date) THEN OLD.sale_date ELSE NEW.sale_date END,
                                 '부품 판매의 날짜·금액·고객은');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.part_sales_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_part_sales_close_guard ON public.part_sales;
CREATE TRIGGER zz_part_sales_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.part_sales
  FOR EACH ROW EXECUTE FUNCTION public.part_sales_close_guard();

CREATE OR REPLACE FUNCTION public.part_sale_items_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _old date; _new date;
BEGIN
  IF TG_OP <> 'INSERT' THEN SELECT sale_date INTO _old FROM public.part_sales WHERE id = OLD.sale_id; END IF;
  IF TG_OP <> 'DELETE' THEN SELECT sale_date INTO _new FROM public.part_sales WHERE id = NEW.sale_id; END IF;
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(_new) THEN PERFORM public._close_refuse(_new, '부품 판매 품목은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(_old) THEN PERFORM public._close_refuse(_old, '부품 판매 품목은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(_old) OR public._is_closed_date(_new))
     AND (NEW.sale_id, NEW.branch, NEW.part_code, NEW.quantity, NEW.unit_price)
         IS DISTINCT FROM (OLD.sale_id, OLD.branch, OLD.part_code, OLD.quantity, OLD.unit_price) THEN
    PERFORM public._close_refuse(coalesce(CASE WHEN public._is_closed_date(_old) THEN _old END, _new), '부품 판매 품목은');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.part_sale_items_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_part_sale_items_close_guard ON public.part_sale_items;
CREATE TRIGGER zz_part_sale_items_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.part_sale_items
  FOR EACH ROW EXECUTE FUNCTION public.part_sale_items_close_guard();

-- 입금: 어느 미수 계정에 붙었는지(finance_id)는 합치기·미수 함께 때문에 바뀔 수 있다
CREATE OR REPLACE FUNCTION public.finance_payments_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(NEW.paid_date) THEN PERFORM public._close_refuse(NEW.paid_date, '입금·할인은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(OLD.paid_date) THEN PERFORM public._close_refuse(OLD.paid_date, '입금·할인은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(OLD.paid_date) OR public._is_closed_date(NEW.paid_date))
     AND (NEW.amount, NEW.paid_date, NEW.is_discount, NEW.method, NEW.bank_account)
         IS DISTINCT FROM (OLD.amount, OLD.paid_date, OLD.is_discount, OLD.method, OLD.bank_account) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.paid_date) THEN OLD.paid_date ELSE NEW.paid_date END,
                                 '입금의 금액·날짜·방법·통장은');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.finance_payments_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_finance_payments_close_guard ON public.finance_payments;
CREATE TRIGGER zz_finance_payments_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_payments
  FOR EACH ROW EXECUTE FUNCTION public.finance_payments_close_guard();

-- 직접 입력 미수(finance_records, 원장 계정 줄이 아닌 것): 원장 줄 날짜로 판단
CREATE OR REPLACE FUNCTION public.finance_records_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d date;
BEGIN
  IF OLD.source_type IS NOT DISTINCT FROM 'ledger' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  SELECT entry_date INTO _d FROM public.ledger_entries
   WHERE origin_type = 'manual' AND origin_id = OLD.id AND book = 'app' ORDER BY source_key LIMIT 1;
  IF public._is_closed_date(_d) THEN
    IF TG_OP = 'DELETE' THEN
      PERFORM public._close_refuse(_d, '직접 입력 미수는');
    ELSIF NEW.amount IS DISTINCT FROM OLD.amount
       OR (NOT public._close_merging() AND NEW.customer_id IS DISTINCT FROM OLD.customer_id) THEN
      PERFORM public._close_refuse(_d, '직접 입력 미수의 금액·고객은');
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION public.finance_records_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_finance_records_close_guard ON public.finance_records;
CREATE TRIGGER zz_finance_records_close_guard BEFORE UPDATE OR DELETE ON public.finance_records
  FOR EACH ROW EXECUTE FUNCTION public.finance_records_close_guard();

CREATE OR REPLACE FUNCTION public.machine_history_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(NEW.event_date) THEN PERFORM public._close_refuse(NEW.event_date, '기계 판매·인수·반납 기록은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(OLD.event_date) THEN PERFORM public._close_refuse(OLD.event_date, '기계 판매·인수·반납 기록은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(OLD.event_date) OR public._is_closed_date(NEW.event_date))
     AND ((NEW.event_type, NEW.event_date, NEW.price, NEW.deduction)
            IS DISTINCT FROM (OLD.event_type, OLD.event_date, OLD.price, OLD.deduction)
          OR (NOT public._close_merging()
              AND (NEW.machine_id, NEW.from_customer_id, NEW.to_customer_id, NEW.related_machine_id)
                  IS DISTINCT FROM (OLD.machine_id, OLD.from_customer_id, OLD.to_customer_id, OLD.related_machine_id))) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.event_date) THEN OLD.event_date ELSE NEW.event_date END,
                                 '기계 판매의 날짜·금액·고객은');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.machine_history_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_machine_history_close_guard ON public.machine_sales_history;
CREATE TRIGGER zz_machine_history_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.machine_sales_history
  FOR EACH ROW EXECUTE FUNCTION public.machine_history_close_guard();

CREATE OR REPLACE FUNCTION public.purchases_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(NEW.purchase_date) THEN PERFORM public._close_refuse(NEW.purchase_date, '매입은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(OLD.purchase_date) THEN PERFORM public._close_refuse(OLD.purchase_date, '매입은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(OLD.purchase_date) OR public._is_closed_date(NEW.purchase_date))
     AND (NEW.purchase_date, NEW.vendor_id, NEW.kind, NEW.branch, NEW.supply_amount, NEW.vat_amount, NEW.total_amount,
          NEW.payment_method, NEW.card_id, NEW.tax_invoice, NEW.is_return, NEW.return_of)
         IS DISTINCT FROM (OLD.purchase_date, OLD.vendor_id, OLD.kind, OLD.branch, OLD.supply_amount, OLD.vat_amount, OLD.total_amount,
          OLD.payment_method, OLD.card_id, OLD.tax_invoice, OLD.is_return, OLD.return_of) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.purchase_date) THEN OLD.purchase_date ELSE NEW.purchase_date END,
                                 '매입의 날짜·거래처·금액·결제·계산서는');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.purchases_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_purchases_close_guard ON public.purchases;
CREATE TRIGGER zz_purchases_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.purchases
  FOR EACH ROW EXECUTE FUNCTION public.purchases_close_guard();

-- 매입 품목: 어느 기계로 들어갔는지(machine_id)·카탈로그 연결은 기계 합치기 때문에 바뀔 수 있다
CREATE OR REPLACE FUNCTION public.purchase_items_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _old date; _new date;
BEGIN
  IF TG_OP <> 'INSERT' THEN SELECT purchase_date INTO _old FROM public.purchases WHERE id = OLD.purchase_id; END IF;
  IF TG_OP <> 'DELETE' THEN SELECT purchase_date INTO _new FROM public.purchases WHERE id = NEW.purchase_id; END IF;
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(_new) THEN PERFORM public._close_refuse(_new, '매입 품목은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(_old) THEN PERFORM public._close_refuse(_old, '매입 품목은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(_old) OR public._is_closed_date(_new))
     AND (NEW.purchase_id, NEW.item_kind, NEW.part_code, NEW.quantity, NEW.unit_price, NEW.amount, NEW.expense_category)
         IS DISTINCT FROM (OLD.purchase_id, OLD.item_kind, OLD.part_code, OLD.quantity, OLD.unit_price, OLD.amount, OLD.expense_category) THEN
    PERFORM public._close_refuse(coalesce(CASE WHEN public._is_closed_date(_old) THEN _old END, _new), '매입 품목은');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.purchase_items_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_purchase_items_close_guard ON public.purchase_items;
CREATE TRIGGER zz_purchase_items_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.purchase_items
  FOR EACH ROW EXECUTE FUNCTION public.purchase_items_close_guard();

CREATE OR REPLACE FUNCTION public.expenses_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(NEW.expense_date) THEN PERFORM public._close_refuse(NEW.expense_date, '지출은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(OLD.expense_date) THEN PERFORM public._close_refuse(OLD.expense_date, '지출은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(OLD.expense_date) OR public._is_closed_date(NEW.expense_date))
     AND (NEW.expense_date, NEW.category, NEW.quantity, NEW.unit_price, NEW.amount, NEW.vat, NEW.payment_method, NEW.card_id, NEW.branch)
         IS DISTINCT FROM (OLD.expense_date, OLD.category, OLD.quantity, OLD.unit_price, OLD.amount, OLD.vat, OLD.payment_method, OLD.card_id, OLD.branch) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.expense_date) THEN OLD.expense_date ELSE NEW.expense_date END,
                                 '지출의 날짜·분류·금액·부가세·결제는');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.expenses_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_expenses_close_guard ON public.expenses;
CREATE TRIGGER zz_expenses_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.expenses_close_guard();

CREATE OR REPLACE FUNCTION public.vendor_payments_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(NEW.paid_date) THEN PERFORM public._close_refuse(NEW.paid_date, '거래처 출금은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(OLD.paid_date) THEN PERFORM public._close_refuse(OLD.paid_date, '거래처 출금은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(OLD.paid_date) OR public._is_closed_date(NEW.paid_date))
     AND (NEW.vendor_id, NEW.paid_date, NEW.amount, NEW.method, NEW.bank_account)
         IS DISTINCT FROM (OLD.vendor_id, OLD.paid_date, OLD.amount, OLD.method, OLD.bank_account) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.paid_date) THEN OLD.paid_date ELSE NEW.paid_date END,
                                 '거래처 출금의 날짜·금액·방법은');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.vendor_payments_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_vendor_payments_close_guard ON public.vendor_payments;
CREATE TRIGGER zz_vendor_payments_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.vendor_payments
  FOR EACH ROW EXECUTE FUNCTION public.vendor_payments_close_guard();

-- ── 거래 원장 줄 잠금 (book 'app') ─────────────────────────────
-- 원장 줄은 원본이 바뀔 때마다 지우고 다시 쓴다(ledger_post_*). 마감한 줄을 지우면 이 거래 안에서만 잠깐 맡겨 두고,
-- 금액·날짜·종류·품번·수량·단가가 똑같은 줄이 다시 들어오면 맡긴 것을 찾아가며 과세 구분·공급가·부가세를 그대로 돌려준다.
-- 거래가 끝날 때(지연 제약 트리거) 찾아가지 않은 줄이 남아 있으면 = 마감한 줄을 지우거나 바꾼 것이라 거절한다.
CREATE TABLE IF NOT EXISTS public.ledger_close_hold (
  id bigserial PRIMARY KEY,
  tx bigint NOT NULL DEFAULT txid_current(),
  origin_type text,
  origin_id uuid,
  entry_date date,
  kind text,
  item_code text,
  quantity numeric,
  unit_price bigint,
  total_amount bigint,
  paid_amount bigint,
  discount_amount bigint,
  tax_type text,
  supply_amount bigint,
  vat_amount bigint,
  source_key text
);
CREATE INDEX IF NOT EXISTS ledger_close_hold_tx_idx ON public.ledger_close_hold (tx, origin_type, origin_id);
ALTER TABLE public.ledger_close_hold ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ledger_close_hold FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.ledger_entries_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _h record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.book = 'app' AND public._is_closed_date(OLD.entry_date) THEN
      INSERT INTO public.ledger_close_hold (origin_type, origin_id, entry_date, kind, item_code, quantity, unit_price,
                                            total_amount, paid_amount, discount_amount, tax_type, supply_amount, vat_amount, source_key)
      VALUES (OLD.origin_type, OLD.origin_id, OLD.entry_date, OLD.kind, OLD.item_code, OLD.quantity, OLD.unit_price,
              OLD.total_amount, OLD.paid_amount, OLD.discount_amount, OLD.tax_type, OLD.supply_amount, OLD.vat_amount, OLD.source_key);
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.book = 'app' AND public._is_closed_date(NEW.entry_date) THEN
      SELECT h.id, h.tax_type, h.supply_amount, h.vat_amount INTO _h
        FROM public.ledger_close_hold h
       WHERE h.tx = txid_current()
         AND h.origin_type IS NOT DISTINCT FROM NEW.origin_type AND h.origin_id IS NOT DISTINCT FROM NEW.origin_id
         AND h.entry_date = NEW.entry_date AND h.kind IS NOT DISTINCT FROM NEW.kind
         AND h.item_code IS NOT DISTINCT FROM NEW.item_code AND h.quantity IS NOT DISTINCT FROM NEW.quantity
         AND h.unit_price IS NOT DISTINCT FROM NEW.unit_price AND h.total_amount IS NOT DISTINCT FROM NEW.total_amount
         AND h.paid_amount IS NOT DISTINCT FROM NEW.paid_amount AND h.discount_amount IS NOT DISTINCT FROM NEW.discount_amount
       ORDER BY h.id LIMIT 1;
      IF NOT FOUND THEN PERFORM public._close_refuse(NEW.entry_date, '거래 원장 줄은'); END IF;
      DELETE FROM public.ledger_close_hold WHERE id = _h.id;
      NEW.tax_type := _h.tax_type;
      NEW.supply_amount := _h.supply_amount;
      NEW.vat_amount := _h.vat_amount;
    END IF;
    RETURN NEW;
  END IF;
  IF (OLD.book = 'app' AND public._is_closed_date(OLD.entry_date)) OR (NEW.book = 'app' AND public._is_closed_date(NEW.entry_date)) THEN
    IF (NEW.book, NEW.origin_type, NEW.origin_id, NEW.entry_date, NEW.kind, NEW.item_code, NEW.quantity, NEW.unit_price,
        NEW.total_amount, NEW.paid_amount, NEW.discount_amount)
       IS DISTINCT FROM (OLD.book, OLD.origin_type, OLD.origin_id, OLD.entry_date, OLD.kind, OLD.item_code, OLD.quantity, OLD.unit_price,
        OLD.total_amount, OLD.paid_amount, OLD.discount_amount) THEN
      PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.entry_date) THEN OLD.entry_date ELSE NEW.entry_date END,
                                   '거래 원장 줄의 날짜·금액은');
    END IF;
    -- 고객이 옮겨 가도(합치기·미수 함께) 마감한 줄의 과세 구분·공급가·부가세는 그대로
    NEW.tax_type := OLD.tax_type;
    NEW.supply_amount := OLD.supply_amount;
    NEW.vat_amount := OLD.vat_amount;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ledger_entries_close_guard() FROM PUBLIC, anon, authenticated;
-- 이름순으로 trg_ledger_entries_tax 다음에 돌아야 과세 재계산을 되돌릴 수 있다
DROP TRIGGER IF EXISTS zz_ledger_entries_close_guard ON public.ledger_entries;
CREATE TRIGGER zz_ledger_entries_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.ledger_entries_close_guard();

CREATE OR REPLACE FUNCTION public.ledger_close_hold_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d date;
BEGIN
  SELECT entry_date INTO _d FROM public.ledger_close_hold WHERE id = NEW.id;
  IF FOUND THEN PERFORM public._close_refuse(_d, '거래 원장 줄은'); END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.ledger_close_hold_check() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS ledger_close_hold_check ON public.ledger_close_hold;
CREATE CONSTRAINT TRIGGER ledger_close_hold_check AFTER INSERT ON public.ledger_close_hold
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.ledger_close_hold_check();

-- 마감한 기간이 있으면 장부 시작일을 바꾸지 못한다(기간이 통째로 움직이므로)
CREATE OR REPLACE FUNCTION public.ledger_settings_close_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.closed_through IS NOT NULL AND NEW.closed_through IS NOT NULL AND NEW.switch_date IS DISTINCT FROM OLD.switch_date THEN
    RAISE EXCEPTION '마감한 기간이 있어 장부 시작일을 바꿀 수 없어요. 먼저 세무·마감 → 월마감에서 모두 다시 열어 주세요.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ledger_settings_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS ledger_settings_close_guard ON public.ledger_settings;
CREATE TRIGGER ledger_settings_close_guard BEFORE UPDATE ON public.ledger_settings
  FOR EACH ROW EXECUTE FUNCTION public.ledger_settings_close_guard();

-- ── 합치기는 계속 되게: app.close_merge 를 켜고 원래 함수를 부른다 ──
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'public' AND p.proname = '_merge_customers_core') THEN
    ALTER FUNCTION public.merge_customers(uuid, uuid, text) RENAME TO _merge_customers_core;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'public' AND p.proname = '_merge_machines_core') THEN
    ALTER FUNCTION public.merge_machines(jsonb) RENAME TO _merge_machines_core;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._merge_customers_core(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._merge_customers_core(uuid, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public._merge_machines_core(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._merge_machines_core(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.merge_customers(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _prev text := coalesce(current_setting('app.close_merge', true), ''); _r jsonb;
BEGIN
  PERFORM set_config('app.close_merge', 'on', true);
  _r := public._merge_customers_core(p_src, p_dst, p_reason);
  PERFORM set_config('app.close_merge', _prev, true);
  RETURN _r;
END $$;
REVOKE ALL ON FUNCTION public.merge_customers(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_customers(uuid, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.merge_machines(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _prev text := coalesce(current_setting('app.close_merge', true), ''); _r jsonb;
BEGIN
  PERFORM set_config('app.close_merge', 'on', true);
  _r := public._merge_machines_core(p);
  PERFORM set_config('app.close_merge', _prev, true);
  RETURN _r;
END $$;
REVOKE ALL ON FUNCTION public.merge_machines(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_machines(jsonb) TO authenticated, service_role;

-- ── 마감 합계·점검·마감/다시 열기 ─────────────────────────────

CREATE OR REPLACE FUNCTION public._close_totals(p_from date, p_to date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'from', p_from, 'to', p_to,
    'sales', (SELECT jsonb_build_object('n', count(*), 'total', coalesce(sum(total_amount), 0), 'vat', coalesce(sum(vat_amount), 0))
                FROM public.ledger_entries
               WHERE book = 'app' AND kind = 'sale' AND coalesce(total_amount, 0) <> 0 AND entry_date BETWEEN p_from AND p_to
                 AND coalesce(item_name, '') NOT LIKE '환불 지급%'),
    'refunds', (SELECT coalesce(sum(total_amount), 0) FROM public.ledger_entries
                 WHERE book = 'app' AND kind = 'sale' AND entry_date BETWEEN p_from AND p_to AND coalesce(item_name, '') LIKE '환불 지급%'),
    'discounts', (SELECT coalesce(sum(discount_amount), 0) FROM public.ledger_entries
                   WHERE book = 'app' AND kind = 'discount' AND entry_date BETWEEN p_from AND p_to),
    'received', (SELECT coalesce(sum(paid_amount), 0) FROM public.ledger_entries
                  WHERE book = 'app' AND entry_date BETWEEN p_from AND p_to),
    'repairs', (SELECT count(*) FROM public.repairs WHERE repair_date BETWEEN p_from AND p_to),
    'part_sales', (SELECT count(*) FROM public.part_sales WHERE sale_date BETWEEN p_from AND p_to),
    'machine_sales', (SELECT count(*) FROM public.machine_sales_history WHERE event_type = 'sale' AND event_date BETWEEN p_from AND p_to),
    'purchases', (SELECT jsonb_build_object('n', count(*),
                    'total', coalesce(sum(CASE WHEN coalesce(is_return, false) THEN -1 ELSE 1 END * coalesce(total_amount, 0)), 0),
                    'vat', coalesce(sum(CASE WHEN coalesce(is_return, false) THEN -1 ELSE 1 END * coalesce(vat_amount, 0)), 0))
                    FROM public.purchases WHERE purchase_date BETWEEN p_from AND p_to),
    'expenses', (SELECT jsonb_build_object('n', count(*), 'total', coalesce(sum(amount), 0), 'vat', coalesce(sum(vat), 0))
                   FROM public.expenses e
                  WHERE e.expense_date BETWEEN p_from AND p_to
                    AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group IS NOT NULL AND p.expense_group = e.receipt_group::text)),
    'vendor_paid', (SELECT coalesce(sum(amount), 0) FROM public.vendor_payments WHERE paid_date BETWEEN p_from AND p_to)
  )
$$;
REVOKE ALL ON FUNCTION public._close_totals(date, date) FROM PUBLIC, anon, authenticated;

-- 마감하기 전에 볼 것: 그 기간 합계와 빠졌을지 모르는 것
CREATE OR REPLACE FUNCTION public.accounting_close_preview(p_through date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date; _cur date; _from date;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  SELECT switch_date, closed_through INTO _s, _cur FROM public.ledger_settings WHERE id = 1;
  IF p_through IS NULL OR p_through < _s THEN RAISE EXCEPTION '장부 시작일(%) 뒤 날짜를 골라 주세요', _s; END IF;
  _from := CASE WHEN _cur IS NOT NULL AND _cur >= _s AND _cur < p_through THEN _cur + 1 ELSE _s END;
  IF p_through - _from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN jsonb_build_object(
    'switch_date', _s, 'closed_through', _cur, 'from', _from, 'to', p_through,
    'totals', public._close_totals(_from, p_through),
    'checks', jsonb_build_object(
      'deposits_pending', (SELECT count(*) FROM public.bank_deposits
                            WHERE status = 'pending' AND (deposited_at AT TIME ZONE 'Asia/Seoul')::date BETWEEN _from AND p_through),
      'onsite_unrecorded', (SELECT count(*) FROM public.onsite_visits
                             WHERE status = '완료' AND repair_id IS NULL AND no_repair_reason IS NULL
                               AND coalesce(completed_on, scheduled_on, (updated_at AT TIME ZONE 'Asia/Seoul')::date) BETWEEN _from AND p_through),
      'purchases_no_invoice', (SELECT count(*) FROM public.purchases
                                WHERE purchase_date BETWEEN _from AND p_through AND NOT coalesce(tax_invoice, false) AND NOT coalesce(is_return, false)),
      'expenses_no_vat', (SELECT count(*) FROM public.expenses e
                           WHERE e.expense_date BETWEEN _from AND p_through AND coalesce(e.vat, 0) = 0
                             AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group IS NOT NULL AND p.expense_group = e.receipt_group::text)),
      'receipts_waiting', (SELECT count(*) FROM public.part_receipts
                            WHERE status = '입고 대기' AND coalesce(doc_date, (created_at AT TIME ZONE 'Asia/Seoul')::date) BETWEEN _from AND p_through)
    )
  );
END $$;
REVOKE ALL ON FUNCTION public.accounting_close_preview(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_close_preview(date) TO authenticated;

-- 마감(마감일을 뒤로) 또는 다시 열기(마감일을 앞으로, 이유 필수). p_through null = 모두 다시 열기
CREATE OR REPLACE FUNCTION public.set_accounting_close(p_through date, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s date; _cur date; _new date := p_through; _action text; _totals jsonb;
  _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  _note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '관리자만 마감하거나 다시 열 수 있어요'; END IF;
  SELECT switch_date, closed_through INTO _s, _cur FROM public.ledger_settings WHERE id = 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '장부 설정이 없어요'; END IF;
  IF _new IS NOT NULL AND _new < _s THEN _new := NULL; END IF;
  IF _new IS NOT DISTINCT FROM _cur THEN
    RAISE EXCEPTION '%', CASE WHEN _cur IS NULL THEN '아직 마감한 기간이 없어요' ELSE '이미 그 날짜까지 마감돼 있어요' END;
  END IF;
  IF _new IS NOT NULL AND (_cur IS NULL OR _new > _cur) THEN
    _action := 'close';
    IF _new >= _today THEN RAISE EXCEPTION '마감은 어제 날짜까지만 할 수 있어요'; END IF;
    _totals := public._close_totals(coalesce(_cur + 1, _s), _new);
  ELSE
    _action := 'reopen';
    IF length(coalesce(_note, '')) < 2 THEN RAISE EXCEPTION '다시 여는 이유를 적어 주세요'; END IF;
    _totals := public._close_totals(coalesce(_new + 1, _s), _cur);
  END IF;
  UPDATE public.ledger_settings SET closed_through = _new, closed_at = now(), closed_by = auth.uid() WHERE id = 1;
  INSERT INTO public.accounting_close_log (action, through_before, through_after, note, totals, actor, actor_name)
  VALUES (_action, _cur, _new, left(_note, 500), _totals, auth.uid(), public._actor_name(auth.uid()));
  RETURN jsonb_build_object('action', _action, 'closed_through', _new, 'before', _cur, 'totals', _totals);
END $$;
REVOKE ALL ON FUNCTION public.set_accounting_close(date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_accounting_close(date, text) TO authenticated;
