-- 입금전표 (천년경영 「입금전표」처럼): 입금액 + 할인금액, 결제방법·통장, 한 번 받은 돈은 한 전표(batch)로 묶는다.
-- 할인은 돈이 들어온 게 아니라 깎아 준 것: 미수는 줄이지만 「입금」 합계·약속 지킴에는 넣지 않는다.
ALTER TABLE public.finance_payments
  ADD COLUMN IF NOT EXISTS is_discount boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bank_account text,
  ADD COLUMN IF NOT EXISTS batch_id uuid;
CREATE INDEX IF NOT EXISTS finance_payments_batch_idx ON public.finance_payments (batch_id);
CREATE INDEX IF NOT EXISTS finance_payments_paid_date_idx ON public.finance_payments (paid_date);

-- p = {customer_id, amount, discount, paid_date, method, bank_account, note}
--   입금액을 먼저, 그다음 할인을 남은 미수금에 나눠 넣는다 (천년경영 미수 → 직접·원장 입력 → 나머지, 오래된 것부터).
CREATE OR REPLACE FUNCTION public.record_customer_payment(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  _cust uuid := (p->>'customer_id')::uuid;
  _amt bigint := greatest(0, coalesce(nullif(p->>'amount', '')::bigint, 0));
  _disc bigint := greatest(0, coalesce(nullif(p->>'discount', '')::bigint, 0));
  _date date := coalesce(nullif(p->>'paid_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _batch uuid := gen_random_uuid();
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
  _bank text := nullif(left(btrim(coalesce(p->>'bank_account', '')), 100), '');
  _open bigint;
  _bal bigint;
  _left bigint;
  _pass int;
  _r record;
  _take bigint;
  _done jsonb := '[]'::jsonb;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 입금을 처리할 수 있어요'; END IF;
  IF _amt + _disc <= 0 THEN RAISE EXCEPTION '입금액이나 할인금액을 적어 주세요'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.finance_records WHERE customer_id = _cust AND source_type = 'ledger') THEN
    SELECT balance INTO _bal FROM public.mj_receivables() WHERE customer_id = _cust;
    IF coalesce(_bal, 0) > 0 THEN
      INSERT INTO public.finance_records (record_type, source_type, customer_id, amount, paid_amount, is_paid, mj_balance, notes, created_by, updated_by)
      VALUES ('receivable', 'ledger', _cust, _bal, 0, false, _bal, '천년경영 미수', auth.uid(), auth.uid());
    END IF;
  END IF;

  SELECT coalesce(sum(amount - paid_amount), 0) INTO _open FROM public.finance_records
   WHERE customer_id = _cust AND record_type = 'receivable' AND NOT is_paid AND amount > paid_amount;
  IF _open = 0 THEN RAISE EXCEPTION '이 고객은 받을 미수금이 없어요'; END IF;
  IF _amt + _disc > _open THEN RAISE EXCEPTION '입금+할인(%원)이 남은 미수금(%원)보다 많아요', _amt + _disc, _open; END IF;

  FOR _pass IN 1..2 LOOP
    _left := CASE _pass WHEN 1 THEN _amt ELSE _disc END;
    CONTINUE WHEN _left <= 0;
    FOR _r IN
      SELECT id, amount - paid_amount AS owe FROM public.finance_records
       WHERE customer_id = _cust AND record_type = 'receivable' AND NOT is_paid AND amount > paid_amount
       ORDER BY CASE source_type WHEN 'ledger' THEN 0 WHEN 'manual' THEN 1 WHEN 'app_ledger' THEN 1 ELSE 2 END, created_at
       FOR UPDATE
    LOOP
      EXIT WHEN _left <= 0;
      _take := least(_left, _r.owe);
      INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, is_discount, bank_account, batch_id)
      VALUES (_r.id, _take, _date, CASE _pass WHEN 1 THEN nullif(p->>'method', '') ELSE '할인' END, _note, auth.uid(),
              _pass = 2, CASE _pass WHEN 1 THEN _bank END, _batch);
      UPDATE public.finance_records SET paid_amount = paid_amount + _take, is_paid = paid_amount + _take >= amount,
             paid_date = greatest(coalesce(paid_date, _date), _date), updated_by = auth.uid()
       WHERE id = _r.id;
      _done := _done || jsonb_build_object('finance_id', _r.id, 'amount', _take, 'discount', _pass = 2);
      _left := _left - _take;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('batch_id', _batch, 'allocations', _done, 'remaining', _open - _amt - _disc);
END $$;

-- 입금 지우기: 전표로 받은 입금이면 그 전표(입금·할인 줄 모두)를 지우고, 미수금마다 받은 돈을 다시 계산한다.
CREATE OR REPLACE FUNCTION public.delete_customer_payment(p_payment uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  _batch uuid;
  _ids uuid[];
  _fids uuid[];
  _fid uuid;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 지울 수 있어요'; END IF;
  SELECT batch_id INTO _batch FROM public.finance_payments WHERE id = p_payment;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지워진 입금이에요'; END IF;
  SELECT array_agg(id), array_agg(DISTINCT finance_id) INTO _ids, _fids FROM public.finance_payments
   WHERE id = p_payment OR (_batch IS NOT NULL AND batch_id = _batch);
  IF EXISTS (SELECT 1 FROM public.bank_deposits d, unnest(_ids) i
              WHERE d.allocations @> jsonb_build_array(jsonb_build_object('payment_id', i))) THEN
    RAISE EXCEPTION '입금 문자에서 온 입금이에요. 미수금 관리 → 입금 확인에서 되돌려 주세요';
  END IF;
  PERFORM 1 FROM public.finance_records WHERE id = ANY (_fids) FOR UPDATE;
  DELETE FROM public.finance_payments WHERE id = ANY (_ids);
  FOREACH _fid IN ARRAY _fids LOOP
    UPDATE public.finance_records f
       SET paid_amount = s.paid, is_paid = f.amount - s.paid <= 0, paid_date = s.last, updated_by = auth.uid()
      FROM (SELECT coalesce(sum(amount), 0) AS paid, max(paid_date) AS last FROM public.finance_payments WHERE finance_id = _fid) s
     WHERE f.id = _fid;
  END LOOP;
END $$;
