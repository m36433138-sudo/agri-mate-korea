-- 통장 입금을 승인할 때 할인도 같이 (입금 문자 · 붙여넣기 · 엑셀)
-- approve_bank_deposit / settle_bank_deposit 의 고객 줄에 discount 를 더 받는다. 안 보내면 예전과 똑같다.
-- 할인 기록도 bank_deposits.allocations 에 {…, discount: true} 로 남겨, 되돌리기 한 번에 입금과 할인이 같이 지워지고
-- 다른 화면에서 할인만 따로 지우거나 옮기지 못한다. 통장 거래(bank_tx_allocations)에는 할인을 넣지 않는다.

CREATE OR REPLACE FUNCTION public.approve_bank_deposit(_deposit_id uuid, _allocations jsonb)
RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  _dep public.bank_deposits; _a jsonb; _fid uuid; _amt bigint; _rec public.finance_records; _sum bigint := 0; _pid uuid;
  _done jsonb := '[]'::jsonb; _customer uuid; _paid_date date; _bank text; _disc bigint; _batch uuid;
BEGIN
  SELECT * INTO _dep FROM public.bank_deposits WHERE id = _deposit_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '입금 기록을 찾을 수 없어요'; END IF;
  IF _dep.status <> 'pending' THEN RAISE EXCEPTION '이미 처리된 입금이에요'; END IF;
  IF jsonb_typeof(_allocations) <> 'array' OR jsonb_array_length(_allocations) = 0 THEN
    RAISE EXCEPTION '연결할 미수금을 골라주세요';
  END IF;
  _paid_date := (_dep.deposited_at AT TIME ZONE 'Asia/Seoul')::date;
  IF _paid_date < public.ledger_switch_date() THEN
    RAISE EXCEPTION '장부 전환일(%) 전 입금은 천년경영 기록을 따라요. 이 문자는 「무시」로 정리해 주세요', public.ledger_switch_date();
  END IF;
  _bank := public._bank_account_label(_dep.bank_account_id);
  -- 할인이 있으면 입금과 같은 묶음으로 (입금 내역에 한 줄로 보인다)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_allocations) x WHERE coalesce(nullif(x->>'discount', '')::bigint, 0) > 0) THEN _batch := gen_random_uuid(); END IF;

  FOR _a IN SELECT * FROM jsonb_array_elements(_allocations) LOOP
    _fid := (_a->>'finance_id')::uuid;
    _amt := (_a->>'amount')::bigint;
    _disc := coalesce(nullif(_a->>'discount', '')::bigint, 0);
    IF _disc < 0 THEN RAISE EXCEPTION '할인금액을 확인해 주세요'; END IF;
    IF _amt IS NULL OR _amt < 0 OR _amt + _disc = 0 THEN RAISE EXCEPTION '나눠 넣을 금액을 확인해주세요'; END IF;
    SELECT * INTO _rec FROM public.finance_records WHERE id = _fid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '미수금을 찾을 수 없어요'; END IF;
    IF _rec.is_paid OR _amt + _disc > (_rec.amount - _rec.paid_amount) THEN
      RAISE EXCEPTION '%미수금 잔액보다 많이 넣을 수 없어요 (잔액 %원)', CASE WHEN _disc > 0 THEN '입금과 할인을 더해 ' ELSE '' END, (_rec.amount - _rec.paid_amount);
    END IF;
    _sum := _sum + _amt;
    _customer := COALESCE(_customer, _rec.customer_id);
    IF _amt > 0 THEN
      INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, bank_account, batch_id)
      VALUES (_fid, _amt, _paid_date, '계좌이체',
              left('계좌 입금 매칭 · ' || _dep.bank || ' · 입금자 ' || COALESCE(_dep.depositor_name, '-'), 200), auth.uid(), _bank, _batch)
      RETURNING id INTO _pid;
      _done := _done || jsonb_build_object('finance_id', _fid, 'amount', _amt, 'payment_id', _pid);
    END IF;
    IF _disc > 0 THEN
      INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, is_discount, batch_id)
      VALUES (_fid, _disc, _paid_date, '할인', left('통장 입금과 같이 할인 · 입금자 ' || COALESCE(_dep.depositor_name, '-'), 200), auth.uid(), true, _batch)
      RETURNING id INTO _pid;
      _done := _done || jsonb_build_object('finance_id', _fid, 'amount', _disc, 'payment_id', _pid, 'discount', true);
    END IF;
  END LOOP;

  IF _sum <= 0 THEN RAISE EXCEPTION '받은 돈을 어느 미수금에 넣을지 골라 주세요'; END IF;
  IF _sum > _dep.amount THEN RAISE EXCEPTION '입금액보다 많이 나눠 넣을 수 없어요'; END IF;
  UPDATE public.bank_deposits
     SET status = 'approved', customer_id = _customer, allocations = _done,
         unallocated_amount = _dep.amount - _sum, decided_by = auth.uid(), decided_at = now()
   WHERE id = _deposit_id;
END $$;

CREATE OR REPLACE FUNCTION public.settle_bank_deposit(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _d public.bank_deposits; _on date; _r jsonb; _kind text; _amt bigint; _sum bigint := 0; _rows jsonb := coalesce(p->'rows', '[]'::jsonb); _force boolean := coalesce((p->>'force')::boolean, false);
  _done jsonb := '[]'::jsonb; _others jsonb := '[]'::jsonb; _cust uuid; _x record; _id uuid; _ref uuid; _one jsonb; _n text; _label text; _bank text; _company uuid; _made boolean; _fee bigint; _disc bigint; _batch uuid;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 입금을 정리할 수 있어요'; END IF;
  SELECT * INTO _d FROM public.bank_deposits WHERE id = nullif(p->>'deposit_id', '')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '입금 기록을 찾을 수 없어요'; END IF;
  IF _d.status <> 'pending' THEN RAISE EXCEPTION '이미 처리된 입금이에요'; END IF;
  IF jsonb_typeof(_rows) <> 'array' OR jsonb_array_length(_rows) = 0 THEN RAISE EXCEPTION '무슨 돈인지 골라 주세요'; END IF;
  IF jsonb_array_length(_rows) > 30 THEN RAISE EXCEPTION '한 번에 30줄까지 나눌 수 있어요'; END IF;
  _on := (_d.deposited_at AT TIME ZONE 'Asia/Seoul')::date;
  IF _on < public.ledger_switch_date() THEN RAISE EXCEPTION '장부 전환일(%) 전 입금은 천년경영 기록을 따라요. 이 문자는 「미수금 아님」으로 정리해 주세요', public.ledger_switch_date(); END IF;
  PERFORM public._bank_open_check(_on);
  _bank := public._bank_account_label(_d.bank_account_id);
  SELECT company_id INTO _company FROM public.bank_accounts WHERE id = _d.bank_account_id;
  PERFORM set_config('app.bank_match', 'on', true);
  FOR _r IN SELECT * FROM jsonb_array_elements(_rows) LOOP
    _kind := _r->>'kind'; _amt := nullif(_r->>'amount', '')::bigint; _id := NULL; _ref := NULL; _made := false; _fee := 0;
    _n := nullif(left(btrim(coalesce(_r->>'note', '')), 200), ''); _label := nullif(left(btrim(coalesce(_r->>'label', '')), 40), '');
    -- 이미 적은 입금과 잇기: 새 입금을 만들지 않는다
    IF _kind = 'customer' AND jsonb_array_length(coalesce(_r->'payment_ids', '[]'::jsonb)) > 0 THEN
      FOR _x IN SELECT fp.id, fp.amount, fp.is_discount, fp.method, fp.finance_id, f.customer_id FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id
                 WHERE fp.id IN (SELECT x::uuid FROM jsonb_array_elements_text(_r->'payment_ids') x) ORDER BY fp.id FOR UPDATE OF fp LOOP
        IF _x.is_discount OR _x.amount <= 0 OR _x.method IN ('계약금', '융자금', '판매금융') THEN RAISE EXCEPTION '통장으로 들어온 입금만 이을 수 있어요 (할인·계약금·융자금은 안 돼요)'; END IF;
        IF EXISTS (SELECT 1 FROM public.bank_deposits o WHERE o.allocations @> jsonb_build_array(jsonb_build_object('payment_id', _x.id))) THEN RAISE EXCEPTION '이미 다른 통장 입금과 이어진 입금이에요'; END IF;
        _done := _done || jsonb_build_object('finance_id', _x.finance_id, 'amount', _x.amount, 'payment_id', _x.id, 'existing', true);
        _sum := _sum + _x.amount; _cust := coalesce(_cust, _x.customer_id); _made := true;
      END LOOP;
      IF NOT _made THEN RAISE EXCEPTION '적어 둔 입금을 찾지 못했어요'; END IF;
      CONTINUE;
    END IF;
    _disc := CASE WHEN _kind = 'customer' THEN coalesce(nullif(_r->>'discount', '')::bigint, 0) ELSE 0 END;
    IF _disc < 0 THEN RAISE EXCEPTION '할인금액을 확인해 주세요'; END IF;
    IF _amt IS NULL OR _amt < 0 OR _amt + _disc = 0 THEN RAISE EXCEPTION '금액을 확인해 주세요'; END IF;
    IF _r->>'period' IS NOT NULL AND _r->>'period' !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION '몇 월분인지 확인해 주세요'; END IF;
    CASE _kind
    WHEN 'customer' THEN
      SELECT * INTO _x FROM public.finance_records WHERE id = nullif(_r->>'finance_id', '')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '어느 고객의 미수금인지 골라 주세요'; END IF;
      IF _x.is_paid OR _amt + _disc > _x.amount - _x.paid_amount THEN RAISE EXCEPTION '%미수금 잔액(%원)보다 많이 넣을 수 없어요', CASE WHEN _disc > 0 THEN '입금과 할인을 더해 ' ELSE '' END, to_char(greatest(_x.amount - _x.paid_amount, 0), 'FM999,999,999,999'); END IF;
      _cust := coalesce(_cust, _x.customer_id);
      IF _disc > 0 THEN _batch := coalesce(_batch, gen_random_uuid()); END IF;
      IF _amt > 0 THEN
        INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, bank_account, batch_id)
        VALUES (_x.id, _amt, _on, '계좌이체', left('계좌 입금 매칭 · ' || _d.bank || ' · 입금자 ' || coalesce(_d.depositor_name, '-'), 200), auth.uid(), _bank, CASE WHEN _disc > 0 THEN _batch END) RETURNING id INTO _id;
        _done := _done || jsonb_build_object('finance_id', _x.id, 'amount', _amt, 'payment_id', _id);
      END IF;
      IF _disc > 0 THEN
        INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, is_discount, batch_id)
        VALUES (_x.id, _disc, _on, '할인', left('통장 입금과 같이 할인 · 입금자 ' || coalesce(_d.depositor_name, '-'), 200), auth.uid(), true, _batch) RETURNING id INTO _id;
        _done := _done || jsonb_build_object('finance_id', _x.id, 'amount', _disc, 'payment_id', _id, 'discount', true);
      END IF;
      _sum := _sum + _amt; CONTINUE;
    WHEN 'advance' THEN
      IF nullif(_r->>'advance_id', '') IS NOT NULL THEN
        SELECT * INTO _x FROM public.customer_advances WHERE id = (_r->>'advance_id')::uuid FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION '맡아 둔 계약금을 찾지 못했어요'; END IF;
        IF _x.bank_deposit_id IS NOT NULL THEN RAISE EXCEPTION '이미 다른 통장 입금과 이어진 계약금이에요'; END IF;
        IF _x.amount <> _amt THEN RAISE EXCEPTION '적어 둔 계약금과 금액이 달라요'; END IF;
        UPDATE public.customer_advances SET bank_deposit_id = _d.id, company_id = coalesce(company_id, _company) WHERE id = _x.id;
        _ref := _x.id; _cust := coalesce(_cust, _x.customer_id);
      ELSE
        _ref := public._advance_insert(jsonb_build_object('customer_id', _r->>'customer_id', 'amount', _amt, 'received_on', _on, 'method', '계좌이체', 'purpose', _r->>'purpose',
                  'machine_id', _r->>'machine_id', 'note', _n, 'company_id', _company, 'bank_deposit_id', _d.id), _force);
        _cust := coalesce(_cust, (_r->>'customer_id')::uuid); _made := true;
      END IF;
      _one := jsonb_build_object('advance_id', _ref);
    WHEN 'loan_in' THEN
      _ref := nullif(_r->>'loan_id', '')::uuid; _one := jsonb_build_object('loan_id', _ref);
      IF _ref IS NOT NULL AND NOT public._can_view_bank() THEN RAISE EXCEPTION '대출과 이으려면 통장·자금 권한이 있어야 해요'; END IF;
      IF _ref IS NOT NULL AND coalesce((_r->>'more')::boolean, false) THEN -- 있던 대출에서 더 빌린 돈
        IF NOT _force AND EXISTS (SELECT 1 FROM public.loan_events e WHERE e.loan_id = _ref AND e.kind = '추가대출' AND e.amount = _amt AND e.event_date BETWEEN _on - 7 AND _on + 7) THEN
          RAISE EXCEPTION '이 대출에 같은 금액의 추가대출을 이미 적어 뒀어요. 「처음 빌린 돈·이미 적은 돈」으로 골라 주세요' USING HINT = 'bank_duplicate';
        END IF;
        _id := public.add_loan_event(jsonb_build_object('loan_id', _ref, 'kind', '추가대출', 'event_date', _on, 'amount', _amt, 'memo', coalesce(_n, '통장 입금')));
        _made := true; _one := _one || jsonb_build_object('loan_event_id', _id);
      END IF;
    WHEN 'vendor_refund' THEN
      _ref := nullif(_r->>'vendor_id', '')::uuid;
      IF _ref IS NULL OR NOT EXISTS (SELECT 1 FROM public.vendors WHERE id = _ref) THEN RAISE EXCEPTION '어느 거래처가 돌려준 돈인지 골라 주세요'; END IF;
      _one := jsonb_build_object('vendor_id', _ref);
      IF coalesce((_r->>'post')::boolean, false) THEN -- 거래처 외상값에 반영: 보낸 돈이 그만큼 줄어든 것으로
        IF NOT _force AND EXISTS (SELECT 1 FROM public.vendor_payments x WHERE x.vendor_id = _ref AND x.amount = -_amt AND x.paid_date BETWEEN _on - 7 AND _on + 7) THEN
          RAISE EXCEPTION '이 거래처에 같은 금액의 환불을 이미 적어 뒀어요' USING HINT = 'bank_duplicate';
        END IF;
        INSERT INTO public.vendor_payments (vendor_id, paid_date, amount, method, bank_account, notes, created_by, bank_account_id, bank_transaction_id)
        VALUES (_ref, _on, -_amt, '계좌이체', _bank, left(concat_ws(' · ', '거래처 환불', _d.depositor_name, _n), 200), auth.uid(), _d.bank_account_id, _d.bank_transaction_id) RETURNING id INTO _id;
        _made := true; _one := _one || jsonb_build_object('vendor_payment_id', _id);
      END IF;
    WHEN 'card_payout' THEN
      _fee := coalesce(nullif(_r->>'fee', '')::bigint, 0); _one := '{}'::jsonb;
      IF _fee < 0 OR _fee > _amt THEN RAISE EXCEPTION '카드 수수료를 확인해 주세요'; END IF;
    WHEN 'insurance', 'interest_income', 'subsidy', 'tax_refund' THEN _one := '{}'::jsonb;
    WHEN 'owner', 'deposit', 'other' THEN
      _one := '{}'::jsonb;
      IF length(coalesce(_n, '')) < 2 THEN
        RAISE EXCEPTION '%', CASE _kind WHEN 'owner' THEN '대표가 넣은 돈은 무엇 때문인지 적어 주세요 (세무사가 물어봐요)' WHEN 'deposit' THEN '무슨 보증금인지 적어 주세요' ELSE '무슨 돈인지 적어 주세요' END;
      END IF;
    ELSE RAISE EXCEPTION '무슨 돈인지 골라 주세요';
    END CASE;
    _others := _others || jsonb_strip_nulls(jsonb_build_object('kind', _kind, 'amount', _amt, 'label', _label, 'period', _r->>'period', 'note', _n, 'fee', nullif(_fee, 0), 'created', _made) || _one);
    _sum := _sum + _amt;
  END LOOP;
  IF _sum <> _d.amount THEN RAISE EXCEPTION '나눈 금액 합계(%원)가 입금액(%원)과 달라요', to_char(_sum, 'FM999,999,999,999'), to_char(_d.amount, 'FM999,999,999,999'); END IF;
  UPDATE public.bank_deposits SET status = CASE WHEN _others = '[]'::jsonb THEN 'approved' ELSE 'other' END, customer_id = _cust, allocations = _done, others = _others, unallocated_amount = 0,
         note = nullif(left(btrim(coalesce(p->>'note', '')), 200), ''), decided_by = auth.uid(), decided_at = now() WHERE id = _d.id;
  PERFORM set_config('app.bank_match', '', true);
  RETURN jsonb_build_object('id', _d.id, 'customer_id', _cust);
END $$;

CREATE OR REPLACE FUNCTION public._bank_sync_deposit(p_deposit uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _d public.bank_deposits; _t public.bank_transactions; _cross boolean := false; _prev text := coalesce(current_setting('app.bank_derive', true), ''); _pm text := coalesce(current_setting('app.bank_match', true), '');
BEGIN
  SELECT * INTO _d FROM public.bank_deposits WHERE id = p_deposit;
  IF _d.bank_transaction_id IS NULL THEN RETURN; END IF;
  SELECT * INTO _t FROM public.bank_transactions WHERE id = _d.bank_transaction_id FOR UPDATE;
  IF _t.match_type IN ('internal_transfer', 'pre_switch') THEN RETURN; END IF;
  DELETE FROM public.bank_tx_allocations WHERE transaction_id = _t.id;
  IF _d.status IN ('approved', 'other') THEN
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, customer_id, finance_payment_id, created_record, cross_company, created_by)
    SELECT _t.id, 'customer', (a->>'amount')::bigint, f.customer_id, (a->>'payment_id')::uuid, NOT coalesce((a->>'existing')::boolean, false),
           CASE WHEN f.customer_id IS NULL THEN false ELSE public._bank_is_cross(_t.bank_account_id, 'customer', f.customer_id) END, _d.decided_by
      FROM jsonb_array_elements(_d.allocations) a LEFT JOIN public.finance_records f ON f.id = (a->>'finance_id')::uuid
     WHERE NOT coalesce((a->>'discount')::boolean, false); -- 할인은 통장에 들어온 돈이 아니다
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, label, period, note, fee, loan_id, loan_event_id, vendor_id, vendor_payment_id, advance_id, customer_id, created_record, created_by)
    SELECT _t.id, o->>'kind', (o->>'amount')::bigint, o->>'label', o->>'period', o->>'note', coalesce((o->>'fee')::bigint, 0), (o->>'loan_id')::uuid, (o->>'loan_event_id')::uuid,
           (o->>'vendor_id')::uuid, (o->>'vendor_payment_id')::uuid, v.id, v.customer_id, coalesce((o->>'created')::boolean, false), _d.decided_by
      FROM jsonb_array_elements(_d.others) o LEFT JOIN public.customer_advances v ON v.id = (o->>'advance_id')::uuid;
    SELECT coalesce(bool_or(cross_company), false) INTO _cross FROM public.bank_tx_allocations WHERE transaction_id = _t.id;
    -- 같이 만든 기록에도 통장 거래를 적어 다른 화면에서 지우거나 고치지 못하게 한다
    IF _d.others <> '[]'::jsonb THEN
      PERFORM set_config('app.bank_match', 'on', true);
      UPDATE public.loan_events e SET bank_transaction_id = _t.id FROM jsonb_array_elements(_d.others) o WHERE e.id = (o->>'loan_event_id')::uuid AND e.bank_transaction_id IS DISTINCT FROM _t.id;
      UPDATE public.vendor_payments e SET bank_transaction_id = _t.id, bank_account_id = _t.bank_account_id FROM jsonb_array_elements(_d.others) o WHERE e.id = (o->>'vendor_payment_id')::uuid AND e.bank_transaction_id IS DISTINCT FROM _t.id;
      PERFORM set_config('app.bank_match', _pm, true);
    END IF;
  END IF;
  PERFORM set_config('app.bank_derive', 'on', true);
  UPDATE public.bank_transactions
     SET match_status = CASE _d.status WHEN 'approved' THEN 'matched' WHEN 'other' THEN 'matched' WHEN 'ignored' THEN 'ignored' ELSE 'pending' END,
         match_type = CASE _d.status WHEN 'approved' THEN 'customer' WHEN 'other' THEN 'other_in' WHEN 'ignored' THEN 'none' END,
         cross_company = _cross, decided_by = _d.decided_by, decided_at = _d.decided_at,
         decided_by_name = CASE WHEN _d.decided_by IS NULL THEN NULL ELSE public._actor_name(_d.decided_by) END
   WHERE id = _t.id;
  PERFORM set_config('app.bank_derive', _prev, true);
END $function$;

REVOKE ALL ON FUNCTION public.approve_bank_deposit(uuid, jsonb), public.settle_bank_deposit(jsonb), public._bank_sync_deposit(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._bank_sync_deposit(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.approve_bank_deposit(uuid, jsonb), public.settle_bank_deposit(jsonb) TO authenticated, service_role;
