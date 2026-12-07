-- 0075: 직접 입력 미수 지우기·고치기
-- 손으로 넣은 미수(finance_records, source_id 없음)는 넣는 순간 원장에 「직접 입력」 줄로 적히고 고객 계정에 합쳐진다.
-- 지금까지는 그 줄을 지울 길이 없었고, 미수 금액을 0으로 고쳐도 원장 줄은 그대로 남아 잔액이 줄지 않았다.

-- 1) 직접 입력 미수의 금액·고객을 고치거나 미수를 지우면 원장 줄도 따라간다
CREATE OR REPLACE FUNCTION public.finance_records_manual_sync_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _l record; _acc uuid;
BEGIN
  SELECT customer_id, entry_date, item_name INTO _l
    FROM public.ledger_entries WHERE origin_type = 'manual' AND origin_id = OLD.id ORDER BY source_key LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  DELETE FROM public.ledger_entries WHERE origin_type = 'manual' AND origin_id = OLD.id;
  IF TG_OP = 'UPDATE' AND NEW.customer_id IS NOT NULL AND coalesce(NEW.amount, 0) <> 0 THEN
    PERFORM public._ledger_line(NEW.customer_id, 'manual', NEW.id, 1, _l.entry_date, 'sale', NULL, _l.item_name,
      NULL, NULL, 0, NEW.amount, 0, 0, false);
    _acc := public._refresh_customer_account(public._bill_customer(NEW.customer_id), true);
    IF NEW.merged_into IS DISTINCT FROM _acc THEN
      UPDATE public.finance_records SET merged_into = _acc WHERE id = NEW.id;
    END IF;
  END IF;
  PERFORM public._refresh_customer_account(_l.customer_id);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_finance_records_manual_sync_upd ON public.finance_records;
CREATE TRIGGER trg_finance_records_manual_sync_upd
  AFTER UPDATE OF amount, customer_id ON public.finance_records
  FOR EACH ROW
  WHEN (OLD.source_type IS DISTINCT FROM 'ledger'
        AND (OLD.amount IS DISTINCT FROM NEW.amount OR OLD.customer_id IS DISTINCT FROM NEW.customer_id))
  EXECUTE FUNCTION public.finance_records_manual_sync_trg();

DROP TRIGGER IF EXISTS trg_finance_records_manual_sync_del ON public.finance_records;
CREATE TRIGGER trg_finance_records_manual_sync_del
  AFTER DELETE ON public.finance_records
  FOR EACH ROW
  WHEN (OLD.source_type IS DISTINCT FROM 'ledger')
  EXECUTE FUNCTION public.finance_records_manual_sync_trg();

-- 2) 원장 카드에서 직접 입력 미수를 지운다 (미수금 관리 권한). 수리·판매에서 생긴 미수는 그 화면에서 고친다
CREATE OR REPLACE FUNCTION public.delete_manual_receivable(p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _f record;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 지울 수 있어요'; END IF;
  SELECT id, customer_id, record_type, source_type, source_id INTO _f FROM public.finance_records WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '그 미수를 찾지 못했어요. 이미 지워졌을 수 있어요'; END IF;
  IF _f.record_type <> 'receivable' OR _f.source_type IS NOT DISTINCT FROM 'ledger' OR _f.source_id IS NOT NULL THEN
    RAISE EXCEPTION '손으로 넣은 미수만 여기서 지울 수 있어요. 수리·판매 금액은 그 화면에서 고쳐 주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.finance_payments WHERE finance_id = p_id) THEN
    RAISE EXCEPTION '이 미수에 입금이 붙어 있어요. 입금을 먼저 지워 주세요';
  END IF;
  DELETE FROM public.finance_records WHERE id = p_id;
  RETURN _f.customer_id;
END $$;
REVOKE ALL ON FUNCTION public.delete_manual_receivable(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_manual_receivable(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.delete_manual_receivable(uuid) TO authenticated;

-- 3) 이미 금액을 0으로 고쳤거나 지운 직접 입력 미수의 원장 줄을 맞춘다
DO $$
DECLARE _c uuid;
BEGIN
  FOR _c IN SELECT DISTINCT l.customer_id FROM public.ledger_entries l
             WHERE l.origin_type = 'manual'
               AND NOT EXISTS (SELECT 1 FROM public.finance_records f WHERE f.id = l.origin_id AND coalesce(f.amount, 0) <> 0) LOOP
    DELETE FROM public.ledger_entries l
     WHERE l.customer_id = _c AND l.origin_type = 'manual'
       AND NOT EXISTS (SELECT 1 FROM public.finance_records f WHERE f.id = l.origin_id AND coalesce(f.amount, 0) <> 0);
    PERFORM public._refresh_customer_account(_c);
  END LOOP;
END $$;
