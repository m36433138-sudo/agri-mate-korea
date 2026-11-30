-- 고객 거래 원장에서 바로: 천년경영처럼 거래(매출 전표) 입력, 입금 처리.
-- 전표 줄은 ledger_entries에 장부 'app'(앱 입력)으로 넣어 천년경영 줄과 같은 모양으로 보이고,
-- 돈은 미수금(finance_records/finance_payments)으로 움직여 미수금 관리와 바로 맞는다.
-- 천년경영 장부(new·old-*)는 그대로 관리자만 쓴다. mj_receivables·맞추기는 'new'만 보므로 앱 입력은 천년경영 잔액을 바꾸지 않는다.

DROP POLICY IF EXISTS "receivable managers add app ledger" ON public.ledger_entries;
DROP POLICY IF EXISTS "receivable managers delete app ledger" ON public.ledger_entries;
CREATE POLICY "receivable managers add app ledger" ON public.ledger_entries FOR INSERT TO authenticated
  WITH CHECK (book = 'app' AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
                               OR (SELECT public.has_permission((SELECT auth.uid()), 'manage_receivables'))));
CREATE POLICY "receivable managers delete app ledger" ON public.ledger_entries FOR DELETE TO authenticated
  USING (book = 'app' AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
                          OR (SELECT public.has_permission((SELECT auth.uid()), 'manage_receivables'))));

CREATE OR REPLACE FUNCTION public._can_manage_receivables()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'manage_receivables'))
$$;

-- 1) 거래 입력 (매출 전표): p = {customer_id, entry_date, lines:[{name, spec, qty, unit_price}], memo, paid, method}
--    외상으로 남는 돈은 미수금(source_type 'app_ledger', source_id = 전표 번호), 그 자리에서 받은 돈은 입금으로 남긴다.
CREATE OR REPLACE FUNCTION public.post_ledger_slip(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  _slip uuid := gen_random_uuid();
  _cust uuid := (p->>'customer_id')::uuid;
  _date date := coalesce(nullif(p->>'entry_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _paid bigint := greatest(0, coalesce(nullif(p->>'paid', '')::bigint, 0));
  _total bigint := 0;
  _n int := 0;
  _l jsonb;
  _amt bigint;
  _fin uuid;
  _who text := public.my_employee_name();
  _label text;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 거래를 넣을 수 있어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = _cust) THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF jsonb_typeof(p->'lines') <> 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION '품목을 한 줄 이상 적어 주세요'; END IF;

  FOR _l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    IF btrim(coalesce(_l->>'name', '')) = '' THEN RAISE EXCEPTION '품목 이름을 적어 주세요'; END IF;
    IF coalesce((_l->>'qty')::numeric, 0) <= 0 OR coalesce((_l->>'unit_price')::bigint, -1) < 0 THEN RAISE EXCEPTION '수량·단가를 확인해 주세요'; END IF;
    _amt := round((_l->>'qty')::numeric * (_l->>'unit_price')::bigint);
    _n := _n + 1;
    _total := _total + _amt;
    INSERT INTO public.ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_name, spec, quantity, unit_price,
                                       supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, staff, recorded_at, imported_by)
    VALUES (_cust, 'app', 'app:' || _slip || ':' || _n, 'app', _date, 'sale', btrim(_l->>'name'), nullif(btrim(coalesce(_l->>'spec', '')), ''),
            (_l->>'qty')::numeric, (_l->>'unit_price')::bigint, round(_amt / 1.1), _amt - round(_amt / 1.1), _amt, 0, 0, _amt = 0, _who, now(), auth.uid());
  END LOOP;
  IF btrim(coalesce(p->>'memo', '')) <> '' THEN
    INSERT INTO public.ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_name, staff, recorded_at, imported_by)
    VALUES (_cust, 'app', 'app:' || _slip || ':memo', 'app', _date, 'memo', left(btrim(p->>'memo'), 300), _who, now(), auth.uid());
  END IF;
  IF _paid > _total THEN RAISE EXCEPTION '받은 돈이 합계(%원)보다 많아요', _total; END IF;

  IF _total > 0 THEN
    SELECT string_agg(btrim(x->>'name'), ', ') INTO _label FROM (SELECT x FROM jsonb_array_elements(p->'lines') x LIMIT 3) s;
    INSERT INTO public.finance_records (created_by, updated_by, record_type, customer_id, source_type, source_id, amount, paid_amount, is_paid, paid_date, notes)
    VALUES (auth.uid(), auth.uid(), 'receivable', _cust, 'app_ledger', _slip, _total, _paid, _paid >= _total, CASE WHEN _paid > 0 THEN _date END,
            left('원장 입력 · ' || coalesce(_label, '') || CASE WHEN _n > 3 THEN ' 외 ' || (_n - 3) || '줄' ELSE '' END, 200))
    RETURNING id INTO _fin;
    IF _paid > 0 THEN
      INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by)
      VALUES (_fin, _paid, _date, nullif(p->>'method', ''), '거래 때 받은 돈', auth.uid());
    END IF;
  END IF;
  RETURN _slip;
END $$;

-- 2) 입금 처리: p = {customer_id, amount, paid_date, method, note}
--    남은 미수금에 나눠 넣는다: 천년경영 미수 → 직접·원장 입력 → 그 밖의 미수금, 오래된 것부터.
--    천년경영 미수 건이 아직 없으면(맞추기 전) 신천년 잔액으로 만든다.
CREATE OR REPLACE FUNCTION public.record_customer_payment(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  _cust uuid := (p->>'customer_id')::uuid;
  _amt bigint := coalesce(nullif(p->>'amount', '')::bigint, 0);
  _date date := coalesce(nullif(p->>'paid_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _left bigint;
  _open bigint;
  _bal bigint;
  _r record;
  _take bigint;
  _done jsonb := '[]'::jsonb;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 입금을 처리할 수 있어요'; END IF;
  IF _amt <= 0 THEN RAISE EXCEPTION '입금액을 적어 주세요'; END IF;

  -- 아직 맞추기 전이라 천년경영 미수 건이 없으면, 맞추기와 같은 값(신천년 잔액)으로 이 고객 것만 만든다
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
  IF _amt > _open THEN RAISE EXCEPTION '남은 미수금(%원)보다 많이 넣을 수 없어요', _open; END IF;

  _left := _amt;
  FOR _r IN
    SELECT id, amount - paid_amount AS owe FROM public.finance_records
     WHERE customer_id = _cust AND record_type = 'receivable' AND NOT is_paid AND amount > paid_amount
     ORDER BY CASE source_type WHEN 'ledger' THEN 0 WHEN 'manual' THEN 1 WHEN 'app_ledger' THEN 1 ELSE 2 END, created_at
     FOR UPDATE
  LOOP
    EXIT WHEN _left <= 0;
    _take := least(_left, _r.owe);
    INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by)
    VALUES (_r.id, _take, _date, nullif(p->>'method', ''), nullif(left(btrim(coalesce(p->>'note', '')), 200), ''), auth.uid());
    UPDATE public.finance_records SET paid_amount = paid_amount + _take, is_paid = paid_amount + _take >= amount,
           paid_date = greatest(coalesce(paid_date, _date), _date), updated_by = auth.uid()
     WHERE id = _r.id;
    _done := _done || jsonb_build_object('finance_id', _r.id, 'amount', _take);
    _left := _left - _take;
  END LOOP;
  RETURN jsonb_build_object('allocations', _done, 'remaining', _open - _amt);
END $$;

-- 3) 지우기: 원장 입력 전표(줄·미수금·그 자리 입금 함께), 입금 한 건(미수금 받은 돈 다시 계산)
CREATE OR REPLACE FUNCTION public.delete_ledger_slip(p_slip uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 지울 수 있어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id
              WHERE f.source_type = 'app_ledger' AND f.source_id = p_slip AND coalesce(fp.notes, '') <> '거래 때 받은 돈') THEN
    RAISE EXCEPTION '이 거래에 나중에 받은 입금이 있어요. 그 입금을 먼저 지워 주세요';
  END IF;
  DELETE FROM public.finance_records WHERE source_type = 'app_ledger' AND source_id = p_slip;
  DELETE FROM public.ledger_entries WHERE book = 'app' AND source_key LIKE 'app:' || p_slip || ':%';
END $$;

CREATE OR REPLACE FUNCTION public.delete_customer_payment(p_payment uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE _fid uuid;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 지울 수 있어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.bank_deposits WHERE allocations @> jsonb_build_array(jsonb_build_object('payment_id', p_payment))) THEN
    RAISE EXCEPTION '입금 문자에서 온 입금이에요. 미수금 관리 → 입금 확인에서 되돌려 주세요';
  END IF;
  SELECT finance_id INTO _fid FROM public.finance_payments WHERE id = p_payment;
  IF _fid IS NULL THEN RAISE EXCEPTION '이미 지워진 입금이에요'; END IF;
  PERFORM 1 FROM public.finance_records WHERE id = _fid FOR UPDATE;
  DELETE FROM public.finance_payments WHERE id = p_payment;
  UPDATE public.finance_records f
     SET paid_amount = s.paid, is_paid = f.amount - s.paid <= 0, paid_date = s.last, updated_by = auth.uid()
    FROM (SELECT coalesce(sum(amount), 0) AS paid, max(paid_date) AS last FROM public.finance_payments WHERE finance_id = _fid) s
   WHERE f.id = _fid;
END $$;

REVOKE ALL ON FUNCTION public._can_manage_receivables(), public.post_ledger_slip(jsonb), public.record_customer_payment(jsonb),
  public.delete_ledger_slip(uuid), public.delete_customer_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_manage_receivables(), public.post_ledger_slip(jsonb), public.record_customer_payment(jsonb),
  public.delete_ledger_slip(uuid), public.delete_customer_payment(uuid) TO authenticated;
