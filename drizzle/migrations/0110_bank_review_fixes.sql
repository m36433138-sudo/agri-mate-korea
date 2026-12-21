-- 0110 통장·자금(0107) 교차 검토 반영
-- 0107 은 이미 main 에 들어가 고치지 않고, 바뀌는 함수만 여기서 다시 만든다. 이미 저장된 줄은 건드리지 않는다.
--  1) 등록한 통장의 입금 중복 열쇠에 통장을 넣는다 (다른 통장의 같은 입금이 하나로 합쳐지지 않게)
--  2) 마감한 날짜의 출금·지출 기록은 통장 거래와 잇거나 끊지 못한다
--  3) 문자와 엑셀은 한국 날짜가 같을 때만 저절로 합친다. 후보가 둘 이상이면 고르게 하고, 합치며 바뀐 날짜는 입금 확인·전환일 상태까지 함께 맞춘다
--  4) 문자 원문에 든 계좌번호는 저장하기 전에 가린다
--  5) 통장과 이어진 거래처 출금의 거래처·통장은 고칠 수 없다
--  6) 이체 짝은 적어 둔 받는 통장에 들어온 입금만 잇는다
--  7) 거래가 있는 통장의 사업자, 마감한 기간에 걸친 기초 잔액·기준일은 바꿀 수 없다

ALTER TABLE public.bank_sync_runs ADD COLUMN IF NOT EXISTS ambiguous int NOT NULL DEFAULT 0;

-- ── 계좌번호 가리기 (supabase/functions/_shared/depositSms.ts maskAccountNumbers 와 같은 규칙) ──
-- 숫자 10자리부터: 앞 3자리와 뒤 최대 6자리만 남기고 가운데 4자리 이상을 * 로. 모양(-)은 그대로 둔다
CREATE OR REPLACE FUNCTION public._bank_hide_digits(p text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE _n int := length(regexp_replace(p, '[^0-9*xX]', '', 'g')); _i int := 0; _out text := ''; _c text; _tail int;
BEGIN
  IF _n < 10 THEN RETURN p; END IF;
  _tail := least(6, _n - 7);
  FOREACH _c IN ARRAY regexp_split_to_array(p, '') LOOP
    IF _c ~ '[0-9*xX]' THEN
      _i := _i + 1;
      IF _i > 3 AND _i <= _n - _tail THEN _c := '*'; END IF;
    END IF;
    _out := _out || _c;
  END LOOP;
  RETURN _out;
END $$;

CREATE OR REPLACE FUNCTION public._bank_mask_text(p text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE _t text := p; _m text; _re text;
BEGIN
  IF p IS NULL OR p !~ '[0-9]' THEN RETURN p; END IF;
  FOREACH _re IN ARRAY ARRAY[
    '((?<![0-9*])[0-9][0-9*xX]+(?:[-‐‑–—−.][0-9*xX]{1,8}){1,4}(?![0-9*]))',
    '((?<![0-9*,.])(?<!잔액\s*[:：]?\s*)[0-9]{10,}(?![0-9*,]|\s*원))',
    '((?<![0-9*:./,-])[0-9]{3,6}(?: [0-9]{2,6}){2,3}(?![0-9*:,./-]|\s*원))'
  ] LOOP
    FOR _m IN SELECT DISTINCT x[1] FROM regexp_matches(_t, _re, 'g') x LOOP
      _t := replace(_t, _m, public._bank_hide_digits(_m));
    END LOOP;
  END LOOP;
  RETURN _t;
END $$;

-- 통장에 보여 주는 가린 번호도 짧은 번호(10~12자리)에서 가운데 4자리 이상을 가린다. 13자리(농협)는 0107 과 같다
CREATE OR REPLACE FUNCTION public._bank_mask(p_digits text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN length(p_digits) = 13 THEN left(p_digits, 3) || '-****-' || substr(p_digits, 8, 4) || '-' || right(p_digits, 2)
              ELSE left(p_digits, 3) || '-' || repeat('*', length(p_digits) - 3 - least(6, length(p_digits) - 7)) || '-' || right(p_digits, least(6, length(p_digits) - 7)) END
$$;

-- 문자 원문에 찍힌 번호 (accountHintOf 와 같은 규칙: 날짜 2026-12-10 은 자릿수가 모자라 걸러진다)
CREATE OR REPLACE FUNCTION public._bank_text_hint(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT m[1] FROM regexp_matches(p, '((?<![0-9])[0-9]{2,6}-[0-9*xX]{2,6}-[0-9*xX]{2,8}(?:-[0-9*xX]{1,4})?)', 'g') WITH ORDINALITY AS t(m, i)
   WHERE length(replace(m[1], '-', '')) >= 10 ORDER BY i LIMIT 1
$$;
-- 통장을 모르던 입금이 이 통장 것일 수 있는지: 번호가 없으면 그럴 수 있고, 다른 번호가 찍혀 있으면 아니다
CREATE OR REPLACE FUNCTION public._bank_text_fits(p text, p_account uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public._bank_text_hint(p) IS NULL
      OR public._bank_mask_match((SELECT a.account_number_masked FROM public.bank_accounts a WHERE a.id = p_account), public._bank_text_hint(p))
$$;

-- 전환일 전 입금에 저절로 붙는 말 (이 말이 붙은 「무시」는 사람이 아니라 날짜로 정리한 것)
CREATE OR REPLACE FUNCTION public._bank_pre_note()
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT '장부 전환일 전 입금'::text $$;

-- 통장 이름은 통장·미수금 권한이 있는 사람과 서버만 (auth.uid() 가 없는 것은 서버: anon 은 실행 권한이 없다)
CREATE OR REPLACE FUNCTION public._bank_account_label(p_account uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT nickname FROM public.bank_accounts
   WHERE id = p_account AND (auth.uid() IS NULL OR public._can_view_bank() OR public._can_manage_receivables() OR public.has_permission(auth.uid(), 'view_receivables'))
$$;

REVOKE ALL ON FUNCTION public._bank_hide_digits(text), public._bank_mask_text(text), public._bank_mask(text), public._bank_text_hint(text),
  public._bank_text_fits(text, uuid), public._bank_pre_note() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._bank_account_label(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._bank_account_label(uuid) TO authenticated;

-- ── 지키는 트리거 ────────────────────────────────────────────
-- 입금(0107): + 원문의 계좌번호 가리기, 전환일 전 입금은 확인 대기에 쌓지 않고 정리된 것으로 넣기
CREATE OR REPLACE FUNCTION public.bank_deposits_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _new_link boolean := CASE WHEN TG_OP = 'INSERT' THEN NEW.bank_transaction_id IS NOT NULL OR NEW.bank_account_id IS NOT NULL
                            ELSE (NEW.bank_transaction_id, NEW.bank_account_id) IS DISTINCT FROM (OLD.bank_transaction_id, OLD.bank_account_id) END;
  _pre boolean := (NEW.deposited_at AT TIME ZONE 'Asia/Seoul')::date < public.ledger_switch_date();
  _ingest boolean := coalesce(current_setting('app.bank_ingest', true), '') = 'on';
BEGIN
  IF _new_link AND NOT _ingest THEN RAISE EXCEPTION '입금과 통장 거래는 저절로 이어져요. 직접 바꿀 수 없어요'; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.raw_text := public._bank_mask_text(NEW.raw_text);
    IF NEW.status = 'pending' AND _pre THEN NEW.status := 'ignored'; NEW.note := public._bank_pre_note(); END IF;
  END IF;
  IF NEW.status <> 'pending' AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) AND auth.uid() IS NULL
     AND NOT (_pre AND NEW.status = 'ignored' AND NEW.note IS NOT DISTINCT FROM public._bank_pre_note()) THEN
    RAISE EXCEPTION '입금은 직원이 확인해야 처리할 수 있어요';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NEW.bank_transaction_id IS NOT NULL
     AND coalesce(current_setting('app.bank_match', true), '') <> 'on'
     AND EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.id = NEW.bank_transaction_id AND t.match_type = 'internal_transfer') THEN
    RAISE EXCEPTION '우리 통장끼리 옮긴 돈으로 정리한 입금이에요. 통장·자금에서 그 이체를 되돌려 주세요';
  END IF;
  RETURN NEW;
END $$;

-- 받은 문자 기록: 계좌번호는 가리고, 모르는 통장의 출금은 내용을 남기지 않는다 (서버 기능이 예전 것이어도)
CREATE OR REPLACE FUNCTION public.deposit_sms_inbox_mask()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  NEW.raw_text := CASE WHEN NEW.result = 'no_account' THEN NULL ELSE public._bank_mask_text(NEW.raw_text) END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_deposit_sms_inbox_mask ON public.deposit_sms_inbox;
CREATE TRIGGER trg_deposit_sms_inbox_mask BEFORE INSERT OR UPDATE OF raw_text ON public.deposit_sms_inbox
  FOR EACH ROW EXECUTE FUNCTION public.deposit_sms_inbox_mask();

-- 통장과 이어진 거래처 출금·지출(0107): + 거래처와 통장도 고칠 수 없다
CREATE OR REPLACE FUNCTION public.bank_linked_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o jsonb; n jsonb; _date text := TG_ARGV[0];
BEGIN
  IF coalesce(current_setting('app.bank_match', true), '') = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '통장 거래와 잇는 것은 통장·자금에서 해 주세요'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '통장 출금과 이어진 기록이에요. 통장·자금에서 그 출금을 먼저 되돌려 주세요'; END IF;
    RETURN OLD;
  END IF;
  IF NEW.bank_transaction_id IS DISTINCT FROM OLD.bank_transaction_id THEN RAISE EXCEPTION '통장 거래와 잇는 것은 통장·자금에서 해 주세요'; END IF;
  IF OLD.bank_transaction_id IS NOT NULL THEN
    o := to_jsonb(OLD); n := to_jsonb(NEW);
    IF (o->'amount') IS DISTINCT FROM (n->'amount') OR (o->_date) IS DISTINCT FROM (n->_date) THEN
      RAISE EXCEPTION '통장 출금과 이어진 기록이라 금액·날짜를 고칠 수 없어요. 통장·자금에서 그 출금을 먼저 되돌려 주세요';
    END IF;
    -- 지출(expenses)에는 vendor_id 가 없어 통장만 본다
    IF (o->'vendor_id') IS DISTINCT FROM (n->'vendor_id') OR (o->'bank_account_id') IS DISTINCT FROM (n->'bank_account_id') THEN
      RAISE EXCEPTION '통장 출금과 이어진 기록이라 거래처·통장을 고칠 수 없어요. 통장·자금에서 그 출금을 되돌린 뒤 다시 정리해 주세요';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- 월마감(0102): 마감한 날짜의 기록은 통장 거래와 잇거나 끊지도 못한다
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
     AND (NEW.expense_date, NEW.category, NEW.quantity, NEW.unit_price, NEW.amount, NEW.vat, NEW.payment_method, NEW.card_id, NEW.branch, NEW.bank_account_id, NEW.bank_transaction_id)
         IS DISTINCT FROM (OLD.expense_date, OLD.category, OLD.quantity, OLD.unit_price, OLD.amount, OLD.vat, OLD.payment_method, OLD.card_id, OLD.branch, OLD.bank_account_id, OLD.bank_transaction_id) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.expense_date) THEN OLD.expense_date ELSE NEW.expense_date END,
                                 '지출의 날짜·분류·금액·부가세·결제·통장 연결은');
  END IF;
  RETURN NEW;
END $$;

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
     AND (NEW.vendor_id, NEW.paid_date, NEW.amount, NEW.method, NEW.bank_account, NEW.bank_account_id, NEW.bank_transaction_id)
         IS DISTINCT FROM (OLD.vendor_id, OLD.paid_date, OLD.amount, OLD.method, OLD.bank_account, OLD.bank_account_id, OLD.bank_transaction_id) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.paid_date) THEN OLD.paid_date ELSE NEW.paid_date END,
                                 '거래처 출금의 날짜·금액·방법·통장 연결은');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bank_deposits_guard(), public.deposit_sms_inbox_mask(), public.bank_linked_guard(), public.expenses_close_guard(),
  public.vendor_payments_close_guard() FROM PUBLIC, anon, authenticated;

-- ── 통장 등록·수정 (0107 + 사업자·기초 잔액 지키기) ──────────────
CREATE OR REPLACE FUNCTION public.save_bank_account(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _id uuid := nullif(p->>'id', '')::uuid;
  _num text := regexp_replace(coalesce(p->>'account_number', ''), '\D', '', 'g');
  _key text; _hash text; _mask text; _old public.bank_accounts;
  _name text := btrim(coalesce(p->>'nickname', ''));
  _open date := nullif(p->>'opening_date', '')::date;
  _closed date := public.accounting_closed_through();
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '통장 등록은 관리자만 할 수 있어요'; END IF;
  IF nullif(p->>'company_id', '') IS NULL THEN RAISE EXCEPTION '어느 사업자 통장인지 골라 주세요'; END IF;
  IF _name = '' THEN RAISE EXCEPTION '통장 이름을 적어 주세요'; END IF;
  IF _open IS NULL THEN RAISE EXCEPTION '기준일을 적어 주세요'; END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO _old FROM public.bank_accounts WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '통장을 찾지 못했어요'; END IF;
    -- 사업자간 이체·다른 사업자 통장 표시는 정리할 때의 사업자로 남아 있어, 거래가 있으면 사업자를 바꾸지 못한다
    IF (p->>'company_id')::uuid IS DISTINCT FROM _old.company_id
       AND EXISTS (SELECT 1 FROM public.bank_transactions WHERE bank_account_id = _id OR to_account_id = _id) THEN
      RAISE EXCEPTION '거래가 들어온 통장은 사업자를 바꿀 수 없어요. 처음에 잘못 골랐으면 개발 담당에게 알려 주세요';
    END IF;
    IF _closed IS NOT NULL AND least(_open, _old.opening_date) <= _closed
       AND (_open, coalesce(nullif(p->>'opening_balance', '')::bigint, _old.opening_balance)) IS DISTINCT FROM (_old.opening_date, _old.opening_balance) THEN
      PERFORM public._close_refuse(_closed, '통장 잔액에 들어가는 기초 잔액·기준일은');
    END IF;
  ELSIF _num = '' THEN RAISE EXCEPTION '계좌번호를 적어 주세요';
  END IF;
  IF _num <> '' THEN
    IF length(_num) NOT BETWEEN 10 AND 16 THEN RAISE EXCEPTION '계좌번호 자릿수를 확인해 주세요'; END IF;
    SELECT decrypted_secret INTO _key FROM vault.decrypted_secrets WHERE name = 'bank_account_key' LIMIT 1;
    IF _key IS NULL THEN RAISE EXCEPTION '암호화 키가 없어요. 관리자에게 알려 주세요'; END IF;
    _hash := encode(extensions.hmac(_num, _key, 'sha256'), 'hex');
    _mask := public._bank_mask(_num);
    IF EXISTS (SELECT 1 FROM public.bank_accounts WHERE account_number_hash = _hash AND id IS DISTINCT FROM _id) THEN RAISE EXCEPTION '이미 등록한 통장이에요'; END IF;
    IF _id IS NOT NULL AND _hash <> _old.account_number_hash AND EXISTS (SELECT 1 FROM public.bank_transactions WHERE bank_account_id = _id) THEN
      RAISE EXCEPTION '거래가 들어온 통장은 번호를 바꿀 수 없어요. 새 통장으로 등록해 주세요';
    END IF;
  END IF;
  IF _id IS NOT NULL AND _open > _old.opening_date
     AND EXISTS (SELECT 1 FROM public.bank_transactions WHERE bank_account_id = _id AND tx_date < _open) THEN
    RAISE EXCEPTION '그 날짜 전 거래가 이미 있어서 기준일을 뒤로 옮길 수 없어요';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.bank_accounts (company_id, branch, nickname, bank_code, bank_name, account_number_masked, account_number_hash, opening_balance, opening_date, is_active, sort_order)
    VALUES ((p->>'company_id')::uuid, nullif(p->>'branch', ''), _name, coalesce(nullif(p->>'bank_code', ''), '0011'), coalesce(nullif(btrim(p->>'bank_name'), ''), 'NH농협은행'),
            _mask, _hash, coalesce(nullif(p->>'opening_balance', '')::bigint, 0), _open, coalesce((p->>'is_active')::boolean, true), coalesce((p->>'sort_order')::int, 0))
    RETURNING id INTO _id;
  ELSE
    UPDATE public.bank_accounts SET company_id = (p->>'company_id')::uuid, branch = nullif(p->>'branch', ''), nickname = _name,
        bank_code = coalesce(nullif(p->>'bank_code', ''), bank_code), bank_name = coalesce(nullif(btrim(p->>'bank_name'), ''), bank_name),
        account_number_masked = coalesce(_mask, account_number_masked), account_number_hash = coalesce(_hash, account_number_hash),
        opening_balance = coalesce(nullif(p->>'opening_balance', '')::bigint, opening_balance), opening_date = _open,
        is_active = coalesce((p->>'is_active')::boolean, is_active), sort_order = coalesce((p->>'sort_order')::int, sort_order)
     WHERE id = _id;
  END IF;
  -- 통장을 등록하기 전에 온 입금 문자에도 어느 통장인지 붙인다
  PERFORM set_config('app.bank_ingest', 'on', true);
  UPDATE public.bank_deposits d SET bank_account_id = _id
   WHERE d.bank_account_id IS NULL AND public._bank_find_account(public._bank_text_hint(d.raw_text)) = _id;
  PERFORM set_config('app.bank_ingest', '', true);
  RETURN _id;
END $$;

-- ── 거래 넣기 (0107 을 바꿈) ─────────────────────────────────
-- 결과: inserted / merged(문자로 먼저 온 줄과 합침) / duplicate / before_opening / ambiguous(같은 거래로 보이는 문자가 여럿이라 넣지 않음)
--  은행 자료 줄(p_source 'excel'·'api')에 사람이 고른 답: merge_with = 이 문자와 같은 거래, distinct = 다른 거래
--  r.deposit_id = 이 거래로 이을 입금 기록 (record_bank_sms 만 넣는다)
CREATE OR REPLACE FUNCTION public._bank_ingest_row(p_account uuid, r jsonb, p_source text, p_run uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _a public.bank_accounts; _x public.bank_transactions; _dep uuid; _id uuid; _res text;
  _dir text := r->>'direction';
  _amt bigint := (r->>'amount')::bigint;
  _at timestamptz := (r->>'occurred_at')::timestamptz;
  _timed boolean := coalesce((r->>'time_known')::boolean, true);
  _bal bigint := nullif(r->>'balance_after', '')::bigint;
  _name text := nullif(left(btrim(public._bank_mask_text(coalesce(r->>'counterparty', ''))), 100), '');
  _desc text := nullif(left(btrim(public._bank_mask_text(coalesce(r->>'description', ''))), 200), '');
  _memo text := nullif(left(btrim(public._bank_mask_text(coalesce(r->>'memo', ''))), 200), '');
  _raw text := nullif(left(public._bank_mask_text(coalesce(r->>'raw_text', '')), 2000), '');
  _norm text; _date date; _fp text; _switch date := public.ledger_switch_date(); _pre boolean := false; _open boolean; _old_dep boolean := false;
  _with uuid := CASE WHEN p_source <> 'sms' THEN nullif(r->>'merge_with', '')::uuid END;
  _distinct boolean := p_source <> 'sms' AND coalesce((r->>'distinct')::boolean, false);
  _strong uuid[]; _all uuid[]; _check text;
BEGIN
  IF _dir IS NULL OR _dir NOT IN ('in', 'out') OR _amt IS NULL OR _amt <= 0 OR _at IS NULL THEN RAISE EXCEPTION '거래 줄의 날짜·금액을 확인해 주세요'; END IF;
  SELECT * INTO _a FROM public.bank_accounts WHERE id = p_account;
  _date := (_at AT TIME ZONE 'Asia/Seoul')::date;
  _norm := public._bank_norm_name(_name);
  IF _date < _a.opening_date THEN RETURN jsonb_build_object('result', 'before_opening', 'pre_switch', false); END IF;
  _fp := public._bank_fingerprint(p_account, _dir, _at, _timed, _amt, _bal, _name, coalesce((r->>'seq')::int, 1));

  SELECT * INTO _x FROM public.bank_transactions WHERE tx_fingerprint = _fp FOR UPDATE;
  IF NOT FOUND AND _with IS NOT NULL THEN
    -- 사람이 고른 문자 줄: 금액·방향이 같고, 5분 안이거나 같은 날이고, 잔액이 어긋나지 않아야 한다
    SELECT * INTO _x FROM public.bank_transactions t
     WHERE t.id = _with AND t.bank_account_id = p_account AND t.direction = _dir AND t.amount = _amt AND t.source = 'sms'
       AND (t.tx_date = _date OR (_timed AND t.time_known AND abs(extract(epoch FROM t.occurred_at - _at)) <= 300))
       AND (_bal IS NULL OR t.balance_after IS NULL OR t.balance_after = _bal) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '고른 문자 거래와 합칠 수 없어요. 파일을 다시 넣고 확인해 주세요'; END IF;
  ELSIF NOT FOUND AND NOT _distinct THEN
    -- 문자와 은행 자료는 한국 날짜가 같고 시각이 5분 안이며, 잔액(모르면 이름)까지 같으면 같은 거래
    SELECT array_agg(c.id) FILTER (WHERE c.strong), array_agg(c.id ORDER BY abs(extract(epoch FROM c.occurred_at - _at)), c.id) INTO _strong, _all FROM (
      SELECT t.id, t.occurred_at, _bal IS NOT NULL AND t.balance_after IS NOT NULL AS strong FROM public.bank_transactions t
       WHERE t.bank_account_id = p_account AND t.direction = _dir AND t.amount = _amt AND (t.source = 'sms') <> (p_source = 'sms') AND t.tx_date = _date
         AND (NOT _timed OR NOT t.time_known OR abs(extract(epoch FROM t.occurred_at - _at)) <= 300)
         AND CASE WHEN _bal IS NOT NULL AND t.balance_after IS NOT NULL THEN t.balance_after = _bal
                  ELSE length(_norm) >= 2 AND public._bank_norm_name(t.counterparty) = _norm END) c;
    IF cardinality(_strong) = 1 THEN _all := _strong; END IF;
    -- 후보가 여럿이면 은행 자료는 넣지 않고 사람에게 묻는다. 문자는 은행 자료에 이미 다 있는 거래라 더 넣지 않는다
    IF cardinality(_all) > 1 AND p_source <> 'sms' THEN RETURN jsonb_build_object('result', 'ambiguous', 'pre_switch', false); END IF;
    IF cardinality(_all) >= 1 THEN SELECT * INTO _x FROM public.bank_transactions WHERE id = _all[1] FOR UPDATE; END IF;
    -- 자정을 사이에 둔 비슷한 거래는 따로 넣고 확인하라고 적어 둔다
    IF _x.id IS NULL AND _timed AND EXISTS (SELECT 1 FROM public.bank_transactions t
         WHERE t.bank_account_id = p_account AND t.direction = _dir AND t.amount = _amt AND (t.source = 'sms') <> (p_source = 'sms') AND t.tx_date <> _date AND t.time_known
           AND abs(extract(epoch FROM t.occurred_at - _at)) <= 300
           AND CASE WHEN _bal IS NOT NULL AND t.balance_after IS NOT NULL THEN t.balance_after = _bal
                    ELSE length(_norm) >= 2 AND public._bank_norm_name(t.counterparty) = _norm END) THEN
      _check := '자정 앞뒤로 비슷한 거래가 있어요. 같은 거래인지 확인해 주세요';
    END IF;
  END IF;

  PERFORM set_config('app.bank_ingest', 'on', true);
  IF _x.id IS NOT NULL THEN
    _id := _x.id; _res := 'duplicate';
    IF _x.source = 'sms' AND p_source <> 'sms' THEN
      -- 문자로 먼저 온 줄을 은행 자료의 시각·내용으로 맞춘다. 이미 정리한 줄은 날짜가 바뀌지 않을 때만 시각을 맞춘다.
      -- 날짜가 바뀌면 전환일 전/후 상태도 다시 정한다
      _res := 'merged';
      _open := _x.match_status = 'pending' OR _x.match_type = 'pre_switch';
      _pre := _open AND _date < _switch;
      UPDATE public.bank_transactions t SET
          occurred_at = CASE WHEN _open OR t.tx_date = _date THEN _at ELSE t.occurred_at END,
          time_known = CASE WHEN _open OR t.tx_date = _date THEN _timed ELSE t.time_known END,
          match_status = CASE WHEN NOT _open THEN t.match_status WHEN _pre THEN 'ignored' ELSE 'pending' END,
          match_type = CASE WHEN NOT _open THEN t.match_type WHEN _pre THEN 'pre_switch' END,
          note = CASE WHEN _open THEN NULL ELSE t.note END,
          balance_after = coalesce(_bal, t.balance_after), counterparty = coalesce(_name, t.counterparty), description = coalesce(_desc, t.description),
          memo = coalesce(_memo, t.memo), source = p_source, tx_fingerprint = _fp, line_no = (r->>'line_no')::int, sync_run_id = p_run,
          external_tx_id = coalesce(nullif(r->>'external_tx_id', ''), t.external_tx_id)
       WHERE t.id = _id;
    END IF;
  ELSE
    _res := 'inserted';
    _pre := _date < _switch;
    IF _pre THEN _check := NULL; END IF;
    INSERT INTO public.bank_transactions (bank_account_id, direction, amount, occurred_at, tx_date, time_known, balance_after, counterparty, description, memo,
      source, external_tx_id, tx_fingerprint, line_no, match_status, match_type, note, raw_text, sync_run_id)
    VALUES (p_account, _dir, _amt, _at, _date, _timed, _bal, _name, _desc, _memo, p_source, nullif(r->>'external_tx_id', ''), _fp, (r->>'line_no')::int,
      CASE WHEN _pre THEN 'ignored' ELSE 'pending' END, CASE WHEN _pre THEN 'pre_switch' END, _check, _raw, p_run)
    RETURNING id INTO _id;
  END IF;

  IF _dir = 'in' THEN
    SELECT id INTO _dep FROM public.bank_deposits WHERE bank_transaction_id = _id FOR UPDATE;
    _old_dep := _dep IS NOT NULL;
    IF _dep IS NULL THEN
      IF nullif(r->>'deposit_id', '') IS NOT NULL THEN
        SELECT d.id INTO _dep FROM public.bank_deposits d WHERE d.id = (r->>'deposit_id')::uuid AND d.bank_transaction_id IS NULL AND d.amount = _amt FOR UPDATE;
      ELSE
        SELECT array_agg(c.id) FILTER (WHERE c.strong), array_agg(c.id) INTO _strong, _all FROM (
          SELECT d.id, _bal IS NOT NULL AND d.balance IS NOT NULL AS strong FROM public.bank_deposits d
           WHERE d.bank_transaction_id IS NULL AND d.amount = _amt
             AND (d.bank_account_id = p_account OR (d.bank_account_id IS NULL AND public._bank_text_fits(d.raw_text, p_account)))
             AND (d.deposited_at AT TIME ZONE 'Asia/Seoul')::date = _date
             AND (NOT _timed OR abs(extract(epoch FROM d.deposited_at - _at)) <= 300)
             AND CASE WHEN _bal IS NOT NULL AND d.balance IS NOT NULL THEN d.balance = _bal
                      ELSE length(_norm) >= 2 AND public._bank_norm_name(d.depositor_name) = _norm END) c;
        IF cardinality(_strong) = 1 THEN _all := _strong; END IF;
        IF cardinality(_all) = 1 THEN SELECT d.id INTO _dep FROM public.bank_deposits d WHERE d.id = _all[1] FOR UPDATE;
        ELSIF cardinality(_all) > 1 THEN _check := '비슷한 입금이 여러 건 있어요. 같은 거래인지 확인해 주세요'; END IF;
      END IF;
      IF _dep IS NOT NULL THEN
        _old_dep := true;
        UPDATE public.bank_deposits SET bank_account_id = p_account, bank_transaction_id = _id WHERE id = _dep;
      ELSIF p_source = 'sms' OR _date >= _switch THEN
        INSERT INTO public.bank_deposits (source, bank, depositor_name, amount, deposited_at, balance, raw_text, dedupe_key, bank_account_id, bank_transaction_id, note)
        VALUES (coalesce(nullif(r->>'deposit_source', ''), p_source), coalesce(nullif(r->>'bank', ''), '농협'), _name, _amt, _at, _bal,
                coalesce(_raw, nullif(concat_ws(' · ', _desc, _memo), ''), '은행 거래내역'),
                coalesce(nullif(r->>'dedupe_key', ''), 'tx|' || _fp), p_account, _id, _check)
        RETURNING id INTO _dep;
      END IF;
    END IF;
    -- 승인하지 않은 입금은 은행 자료의 날짜를 따라가고, 전환일 전/후도 통장 줄과 같게 둔다 (사람이 처리한 입금은 그대로)
    IF _old_dep AND p_source <> 'sms' AND _res <> 'duplicate' THEN
      UPDATE public.bank_deposits d SET
          deposited_at = CASE WHEN _timed OR (d.deposited_at AT TIME ZONE 'Asia/Seoul')::date <> _date THEN _at ELSE d.deposited_at END,
          status = CASE WHEN _date < _switch THEN 'ignored' ELSE 'pending' END,
          note = CASE WHEN _date < _switch THEN public._bank_pre_note() END
       WHERE d.id = _dep AND (d.status = 'pending' OR (d.status = 'ignored' AND d.note = public._bank_pre_note()));
    END IF;
  END IF;
  PERFORM set_config('app.bank_ingest', '', true);

  IF _res <> 'duplicate' AND _bal IS NOT NULL THEN
    UPDATE public.bank_accounts SET last_bank_balance = _bal, last_bank_at = _at WHERE id = p_account AND (last_bank_at IS NULL OR last_bank_at <= _at);
  END IF;
  RETURN jsonb_build_object('result', _res, 'tx_id', _id, 'deposit_id', _dep, 'pre_switch', _pre);
END $$;
REVOKE ALL ON FUNCTION public._bank_ingest_row(uuid, jsonb, text, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.upsert_bank_transactions(p_account uuid, p_rows jsonb, p_file text DEFAULT NULL, p_source text DEFAULT 'excel')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _run uuid; _r jsonb; _x jsonb; _n int; _ins int := 0; _mer int := 0; _dup int := 0; _bef int := 0; _pre int := 0; _amb int := 0;
  _last jsonb; _from date; _to date; _book bigint;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public._can_manage_bank() THEN RAISE EXCEPTION '통장 거래를 넣을 권한이 없어요'; END IF;
  IF p_source IS NULL OR p_source NOT IN ('excel', 'api') THEN RAISE EXCEPTION '알 수 없는 자료예요'; END IF;
  PERFORM 1 FROM public.bank_accounts WHERE id = p_account AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '쓰고 있는 통장을 골라 주세요'; END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) = 0 THEN RAISE EXCEPTION '넣을 거래가 없어요'; END IF;
  _n := jsonb_array_length(p_rows);
  IF _n > 3000 THEN RAISE EXCEPTION '한 번에 3,000줄까지 넣을 수 있어요. 기간을 나눠 내려받아 주세요'; END IF;
  INSERT INTO public.bank_sync_runs (bank_account_id, source, file_name, total, created_by_name)
  VALUES (p_account, p_source, left(public._bank_mask_text(p_file), 200), _n, CASE WHEN auth.uid() IS NULL THEN NULL ELSE public._actor_name(auth.uid()) END) RETURNING id INTO _run;
  FOR _r IN SELECT e FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS t(e, i) ORDER BY i LOOP
    -- 입금 기록·중복 열쇠는 서버가 정한다
    _x := public._bank_ingest_row(p_account, _r - 'deposit_id' - 'dedupe_key' - 'deposit_source', p_source, _run);
    CASE _x->>'result' WHEN 'inserted' THEN _ins := _ins + 1; WHEN 'merged' THEN _mer := _mer + 1; WHEN 'duplicate' THEN _dup := _dup + 1;
      WHEN 'ambiguous' THEN _amb := _amb + 1; ELSE _bef := _bef + 1; END CASE;
    IF (_x->>'pre_switch')::boolean THEN _pre := _pre + 1; END IF;
  END LOOP;
  SELECT min(((e->>'occurred_at')::timestamptz AT TIME ZONE 'Asia/Seoul')::date), max(((e->>'occurred_at')::timestamptz AT TIME ZONE 'Asia/Seoul')::date)
    INTO _from, _to FROM jsonb_array_elements(p_rows) e;
  SELECT e INTO _last FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS t(e, i) WHERE nullif(e->>'balance_after', '') IS NOT NULL
   ORDER BY (e->>'occurred_at')::timestamptz DESC, coalesce((e->>'line_no')::int, i::int) DESC LIMIT 1;
  -- 기초 잔액 + 그 줄까지의 입출금 = 파일 마지막 잔액이면 빠진 거래가 없다
  IF _last IS NOT NULL AND _to >= (SELECT opening_date FROM public.bank_accounts WHERE id = p_account) THEN
    SELECT a.opening_balance + coalesce((SELECT sum(CASE t.direction WHEN 'in' THEN t.amount ELSE -t.amount END) FROM public.bank_transactions t
             WHERE t.bank_account_id = a.id AND t.tx_date >= a.opening_date
               AND (t.occurred_at, coalesce(t.line_no, 0)) <= ((_last->>'occurred_at')::timestamptz, coalesce((_last->>'line_no')::int, 2147483647))), 0)
      INTO _book FROM public.bank_accounts a WHERE a.id = p_account;
  END IF;
  UPDATE public.bank_sync_runs SET from_date = _from, to_date = _to, inserted = _ins, merged = _mer, duplicate = _dup, before_opening = _bef, pre_switch = _pre, ambiguous = _amb,
    file_balance = (_last->>'balance_after')::bigint, book_balance = _book WHERE id = _run;
  UPDATE public.bank_accounts SET sync_status = 'ok', last_synced_at = now() WHERE id = p_account;
  RETURN jsonb_build_object('run_id', _run, 'total', _n, 'inserted', _ins, 'merged', _mer, 'duplicate', _dup, 'before_opening', _bef, 'pre_switch', _pre, 'ambiguous', _amb,
    'file_balance', (_last->>'balance_after')::bigint, 'book_balance', _book);
END $$;

-- 은행 문자 한 통: 등록한 통장의 중복 열쇠는 통장까지 넣는다.
-- 통장을 모르던 때의 열쇠(0020 모양)로 남은 입금은 그 통장 것일 때만 같은 문자로 보고, 통장 줄이 없으면 지금 만들어 잇는다
CREATE OR REPLACE FUNCTION public.record_bank_sms(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _acc uuid; _dep uuid; _tx uuid; _x jsonb; _in boolean := coalesce(p->>'direction', '') = 'in'; _plain text := nullif(p->>'dedupe_key', ''); _key text;
  _r jsonb := p - 'deposit_id' - 'merge_with' - 'distinct';
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public._can_manage_bank() OR (_in AND public._can_manage_receivables())) THEN RAISE EXCEPTION '문자를 넣을 권한이 없어요'; END IF;
  _acc := public._bank_find_account(p->>'account_hint');
  IF _acc IS NULL THEN RETURN jsonb_build_object('result', 'no_account'); END IF;
  PERFORM 1 FROM public.bank_accounts WHERE id = _acc FOR UPDATE;
  IF _in AND _plain IS NOT NULL THEN
    _key := 'acct|' || _acc || '|' || _plain;
    SELECT id INTO _dep FROM public.bank_deposits WHERE dedupe_key = _key;
    IF FOUND THEN RETURN jsonb_build_object('result', 'duplicate', 'deposit_id', _dep); END IF;
    SELECT d.id, d.bank_transaction_id INTO _dep, _tx FROM public.bank_deposits d
     WHERE d.dedupe_key = _plain AND (d.bank_account_id = _acc OR (d.bank_account_id IS NULL AND public._bank_text_fits(d.raw_text, _acc)));
    IF FOUND THEN
      IF _tx IS NULL THEN
        _x := public._bank_ingest_row(_acc, _r || jsonb_build_object('deposit_id', _dep, 'dedupe_key', _key), 'sms', NULL);
        IF _x->>'result' = 'before_opening' THEN
          PERFORM set_config('app.bank_ingest', 'on', true);
          UPDATE public.bank_deposits SET bank_account_id = _acc WHERE id = _dep AND bank_account_id IS NULL;
          PERFORM set_config('app.bank_ingest', '', true);
        END IF;
      END IF;
      RETURN jsonb_build_object('result', 'duplicate', 'deposit_id', _dep);
    END IF;
    _r := _r || jsonb_build_object('dedupe_key', _key);
  END IF;
  _x := public._bank_ingest_row(_acc, _r, 'sms', NULL);
  -- 기준일 전 문자는 통장 원장에 못 넣으니 예전처럼 입금만
  IF _x->>'result' = 'before_opening' THEN RETURN jsonb_build_object('result', 'no_account'); END IF;
  RETURN _x || jsonb_build_object('account', public._bank_account_label(_acc));
END $$;

-- ── 출금 정리 (0107 + 이을 기록의 날짜도 마감 확인) ────────────────
CREATE OR REPLACE FUNCTION public.approve_bank_outflow_vendor(p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _t public.bank_transactions := public._bank_take_outflow((p->>'tx_id')::uuid);
  _a jsonb; _v uuid; _amt bigint; _sum bigint := 0; _pid uuid; _pay public.vendor_payments;
  _label text := public._bank_account_label(_t.bank_account_id);
  _existing jsonb := coalesce(p->'existing_payment_ids', '[]'::jsonb);
  _rows jsonb := coalesce(p->'allocations', '[]'::jsonb);
  _force boolean := coalesce((p->>'force')::boolean, false);
BEGIN
  IF jsonb_array_length(_existing) + jsonb_array_length(_rows) = 0 THEN RAISE EXCEPTION '거래처를 골라 주세요'; END IF;
  PERFORM set_config('app.bank_match', 'on', true);
  FOR _pid IN SELECT x::uuid FROM jsonb_array_elements_text(_existing) x LOOP
    SELECT * INTO _pay FROM public.vendor_payments WHERE id = _pid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '적어 둔 출금을 찾지 못했어요'; END IF;
    IF _pay.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '이미 다른 통장 거래와 이어진 출금이에요'; END IF;
    IF _pay.amount <= 0 THEN RAISE EXCEPTION '출금 금액을 확인해 주세요'; END IF;
    PERFORM public._bank_open_check(_pay.paid_date);
    UPDATE public.vendor_payments SET bank_account_id = _t.bank_account_id, bank_transaction_id = _t.id WHERE id = _pid;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, vendor_id, vendor_payment_id, created_record, cross_company)
    VALUES (_t.id, 'vendor', _pay.amount, _pay.vendor_id, _pid, false, public._bank_is_cross(_t.bank_account_id, 'vendor', _pay.vendor_id));
    _sum := _sum + _pay.amount;
  END LOOP;
  FOR _a IN SELECT * FROM jsonb_array_elements(_rows) LOOP
    _v := (_a->>'vendor_id')::uuid; _amt := (_a->>'amount')::bigint;
    IF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION '금액을 확인해 주세요'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.vendors WHERE id = _v) THEN RAISE EXCEPTION '거래처를 찾지 못했어요'; END IF;
    IF NOT _force AND EXISTS (SELECT 1 FROM public.vendor_payments x WHERE x.vendor_id = _v AND x.amount = _amt AND x.bank_transaction_id IS NULL
                                AND x.paid_date BETWEEN _t.tx_date - 7 AND _t.tx_date + 7) THEN
      RAISE EXCEPTION '같은 거래처에 같은 금액으로 이미 적어 둔 출금이 있어요. 그 기록과 이어 주세요' USING HINT = 'bank_duplicate';
    END IF;
    -- 매입할 때 「계좌이체」로 적었으면 미지급이 없으니, 출금을 또 적으면 미지급이 잘못 줄어든다
    IF NOT _force AND EXISTS (SELECT 1 FROM public.purchases x WHERE x.vendor_id = _v AND x.total_amount = _amt AND x.payment_method = '계좌이체' AND NOT x.is_return
                                AND x.purchase_date BETWEEN _t.tx_date - 7 AND _t.tx_date + 7) THEN
      RAISE EXCEPTION '매입할 때 「계좌이체」로 이미 낸 것으로 적은 매입이 있어요. 「이미 적은 지출」과 이어 주세요' USING HINT = 'bank_duplicate';
    END IF;
    INSERT INTO public.vendor_payments (vendor_id, paid_date, amount, method, bank_account, notes, created_by, bank_account_id, bank_transaction_id)
    VALUES (_v, _t.tx_date, _amt, '계좌이체', _label, left(concat_ws(' · ', '계좌 출금 매칭', _t.counterparty, nullif(btrim(coalesce(p->>'note', '')), '')), 200),
            auth.uid(), _t.bank_account_id, _t.id) RETURNING id INTO _pid;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, vendor_id, vendor_payment_id, created_record, cross_company)
    VALUES (_t.id, 'vendor', _amt, _v, _pid, true, public._bank_is_cross(_t.bank_account_id, 'vendor', _v));
    _sum := _sum + _amt;
  END LOOP;
  IF _sum <> _t.amount THEN RAISE EXCEPTION '나눈 금액 합계(%원)가 출금액(%원)과 달라요', _sum, _t.amount; END IF;
  -- 한 거래처에 보낸 돈일 때만 통장에 찍힌 이름을 배운다
  SELECT CASE WHEN count(*) = 1 THEN (array_agg(vendor_id))[1] END INTO _v FROM public.bank_tx_allocations WHERE transaction_id = _t.id;
  PERFORM public._bank_learn_alias(_t.counterparty, NULL, _v, 1);
  PERFORM public._bank_close_outflow(_t.id, 'vendor', p->>'note');
  PERFORM set_config('app.bank_match', '', true);
END $$;

CREATE OR REPLACE FUNCTION public.approve_bank_outflow_expense(p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _t public.bank_transactions := public._bank_take_outflow((p->>'tx_id')::uuid);
  _a jsonb; _id uuid; _e public.expenses; _amt bigint; _vat bigint; _sum numeric := 0; _group uuid := gen_random_uuid();
  _existing jsonb := coalesce(p->'existing_expense_ids', '[]'::jsonb);
  _rows jsonb := coalesce(p->'lines', '[]'::jsonb);
BEGIN
  IF jsonb_array_length(_existing) + jsonb_array_length(_rows) = 0 THEN RAISE EXCEPTION '지출 내용을 적어 주세요'; END IF;
  IF jsonb_array_length(_rows) > 0 AND NOT coalesce((p->>'force')::boolean, false)
     AND EXISTS (SELECT 1 FROM public.expenses x WHERE x.bank_transaction_id IS NULL AND x.expense_date BETWEEN _t.tx_date - 7 AND _t.tx_date + 7
                    AND x.payment_method = '계좌이체'
                  GROUP BY coalesce(x.receipt_group, x.id) HAVING sum(x.amount) = _t.amount) THEN
    RAISE EXCEPTION '같은 금액을 계좌이체로 이미 적어 둔 지출이 있어요. 그 지출과 이어 주세요' USING HINT = 'bank_duplicate';
  END IF;
  PERFORM set_config('app.bank_match', 'on', true);
  FOR _id IN SELECT x::uuid FROM jsonb_array_elements_text(_existing) x LOOP
    SELECT * INTO _e FROM public.expenses WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '적어 둔 지출을 찾지 못했어요'; END IF;
    IF _e.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '이미 다른 통장 거래와 이어진 지출이에요'; END IF;
    PERFORM public._bank_open_check(_e.expense_date);
    UPDATE public.expenses SET bank_account_id = _t.bank_account_id, bank_transaction_id = _t.id WHERE id = _id;
    IF round(_e.amount) > 0 THEN
      INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, expense_id, created_record) VALUES (_t.id, 'expense', round(_e.amount)::bigint, _id, false);
    END IF;
    _sum := _sum + _e.amount;
  END LOOP;
  FOR _a IN SELECT * FROM jsonb_array_elements(_rows) LOOP
    _amt := (_a->>'amount')::bigint; _vat := nullif(_a->>'vat', '')::bigint;
    IF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION '금액을 확인해 주세요'; END IF;
    IF _vat < 0 OR _vat >= _amt THEN RAISE EXCEPTION '부가세를 확인해 주세요'; END IF;
    IF nullif(btrim(coalesce(_a->>'category', '')), '') IS NULL THEN RAISE EXCEPTION '지출 분류를 골라 주세요'; END IF;
    INSERT INTO public.expenses (expense_date, vendor, category, description, amount, vat, payment_method, branch, notes, source, receipt_group, created_by, bank_account_id, bank_transaction_id)
    VALUES (_t.tx_date, nullif(left(btrim(coalesce(_a->>'vendor', _t.counterparty, '')), 100), ''), btrim(_a->>'category'),
            coalesce(nullif(left(btrim(coalesce(_a->>'description', '')), 200), ''), _t.counterparty, '통장 출금'), _amt, _vat, '계좌이체', nullif(_a->>'branch', ''),
            nullif(left(btrim(coalesce(_a->>'notes', '')), 200), ''), 'bank', _group, auth.uid(), _t.bank_account_id, _t.id) RETURNING id INTO _id;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, expense_id, created_record) VALUES (_t.id, 'expense', _amt, _id, true);
    _sum := _sum + _amt;
  END LOOP;
  IF _sum <> _t.amount THEN RAISE EXCEPTION '지출 합계(%원)가 출금액(%원)과 달라요', round(_sum), _t.amount; END IF;
  PERFORM public._bank_close_outflow(_t.id, 'expense', p->>'note');
  PERFORM set_config('app.bank_match', '', true);
END $$;

-- 통장 간 이체(0107): + 적어 둔 받는 통장과 입금된 통장이 같아야 잇는다
CREATE OR REPLACE FUNCTION public.approve_bank_outflow_transfer(p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _t public.bank_transactions; _in public.bank_transactions; _to uuid := nullif(p->>'to_account_id', '')::uuid; _pair uuid := nullif(p->>'pair_tx_id', '')::uuid;
  _inter boolean;
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '출금을 정리할 권한이 없어요'; END IF;
  SELECT * INTO _t FROM public.bank_transactions WHERE id = (p->>'tx_id')::uuid FOR UPDATE;
  IF _t.match_type = 'internal_transfer' AND _t.direction = 'out' AND _t.pair_tx_id IS NULL AND _pair IS NOT NULL THEN
    PERFORM public._bank_open_check(_t.tx_date);
    IF _to IS NOT NULL AND _to IS DISTINCT FROM _t.to_account_id THEN
      RAISE EXCEPTION '받는 통장을 바꾸려면 거래 내역에서 이 이체를 먼저 되돌려 주세요';
    END IF;
    _to := _t.to_account_id;
  ELSE
    _t := public._bank_take_outflow((p->>'tx_id')::uuid);
  END IF;
  IF _pair IS NOT NULL THEN
    SELECT * INTO _in FROM public.bank_transactions WHERE id = _pair FOR UPDATE;
    IF NOT FOUND OR _in.direction <> 'in' THEN RAISE EXCEPTION '받은 쪽 입금을 찾지 못했어요'; END IF;
    IF _in.match_status <> 'pending' THEN RAISE EXCEPTION '받은 쪽 입금이 이미 처리됐어요. 미수금 관리에서 먼저 되돌려 주세요'; END IF;
    IF _in.amount <> _t.amount THEN RAISE EXCEPTION '보낸 돈과 받은 돈의 금액이 달라요'; END IF;
    IF abs(_in.tx_date - _t.tx_date) > 3 THEN RAISE EXCEPTION '보낸 날과 받은 날이 너무 멀어요'; END IF;
    IF _to IS NOT NULL AND _to <> _in.bank_account_id THEN
      RAISE EXCEPTION '받는 통장으로 고른 곳과 돈이 들어온 통장이 달라요. 받는 통장을 바꾸려면 거래 내역에서 이 이체를 먼저 되돌려 주세요';
    END IF;
    PERFORM public._bank_open_check(_in.tx_date);
    _to := _in.bank_account_id;
  END IF;
  IF _to IS NULL THEN RAISE EXCEPTION '어느 통장으로 옮겼는지 골라 주세요'; END IF;
  IF _to = _t.bank_account_id THEN RAISE EXCEPTION '같은 통장으로는 옮길 수 없어요'; END IF;
  SELECT a.company_id <> b.company_id INTO _inter FROM public.bank_accounts a, public.bank_accounts b WHERE a.id = _t.bank_account_id AND b.id = _to;
  IF _inter IS NULL THEN RAISE EXCEPTION '통장을 찾지 못했어요'; END IF;
  -- 정리 전에 붙어 있던 메모는 「같은 거래인지 확인해 주세요」뿐이라 정리하면 지운다
  UPDATE public.bank_transactions SET match_status = 'matched', match_type = 'internal_transfer', pair_tx_id = _pair, to_account_id = _to, inter_company = _inter,
    note = coalesce(nullif(left(btrim(coalesce(p->>'note', '')), 200), ''), CASE WHEN _t.match_status = 'pending' THEN NULL ELSE note END),
    decided_by = auth.uid(), decided_by_name = public._actor_name(auth.uid()), decided_at = now()
   WHERE id = _t.id;
  IF _pair IS NOT NULL THEN
    UPDATE public.bank_transactions SET match_status = 'matched', match_type = 'internal_transfer', pair_tx_id = _t.id, inter_company = _inter, note = NULL,
      decided_by = auth.uid(), decided_by_name = public._actor_name(auth.uid()), decided_at = now() WHERE id = _pair;
    PERFORM set_config('app.bank_match', 'on', true);
    UPDATE public.bank_deposits SET status = 'ignored', decided_by = auth.uid(), decided_at = now(),
      note = CASE WHEN _inter THEN '사업자간 이체' ELSE '우리 통장 간 이체' END WHERE bank_transaction_id = _pair;
    PERFORM set_config('app.bank_match', '', true);
  END IF;
END $$;

-- 되돌리기(0107): + 이어 둔 기록의 날짜가 마감됐으면 끊지 못한다
CREATE OR REPLACE FUNCTION public.revert_bank_outflow(p_tx uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.bank_transactions; _a public.bank_tx_allocations; _ids uuid[]; _d date; _v uuid; _skip text := coalesce(current_setting('app.trash_skip', true), '');
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '출금을 정리할 권한이 없어요'; END IF;
  SELECT * INTO _t FROM public.bank_transactions WHERE id = p_tx FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '통장 거래를 찾지 못했어요'; END IF;
  IF _t.match_status = 'pending' THEN RAISE EXCEPTION '아직 정리하지 않은 거래예요'; END IF;
  IF _t.match_type = 'pre_switch' THEN RAISE EXCEPTION '장부 전환일 전 거래는 정리하지 않아요'; END IF;
  IF _t.direction = 'in' AND _t.match_type <> 'internal_transfer' THEN RAISE EXCEPTION '입금은 미수금 관리 → 입금 확인에서 되돌려 주세요'; END IF;
  _ids := array_remove(ARRAY[_t.id, _t.pair_tx_id], NULL);
  PERFORM 1 FROM public.bank_transactions WHERE id = ANY (_ids) ORDER BY id FOR UPDATE;
  FOR _d IN SELECT tx_date FROM public.bank_transactions WHERE id = ANY (_ids)
            UNION SELECT paid_date FROM public.vendor_payments WHERE bank_transaction_id = _t.id
            UNION SELECT expense_date FROM public.expenses WHERE bank_transaction_id = _t.id LOOP PERFORM public._bank_open_check(_d); END LOOP;
  PERFORM set_config('app.bank_match', 'on', true);
  PERFORM set_config('app.trash_skip', 'on', true);
  IF _t.match_type = 'vendor' THEN
    SELECT CASE WHEN count(*) = 1 THEN (array_agg(vendor_id))[1] END INTO _v FROM public.bank_tx_allocations WHERE transaction_id = _t.id;
    PERFORM public._bank_learn_alias(_t.counterparty, NULL, _v, -1);
  END IF;
  FOR _a IN SELECT * FROM public.bank_tx_allocations WHERE transaction_id = _t.id AND created_record LOOP
    DELETE FROM public.vendor_payments WHERE id = _a.vendor_payment_id;
    DELETE FROM public.expenses WHERE id = _a.expense_id;
  END LOOP;
  UPDATE public.vendor_payments SET bank_account_id = NULL, bank_transaction_id = NULL WHERE bank_transaction_id = _t.id;
  UPDATE public.expenses SET bank_account_id = NULL, bank_transaction_id = NULL WHERE bank_transaction_id = _t.id;
  DELETE FROM public.bank_tx_allocations WHERE transaction_id = _t.id;
  UPDATE public.bank_transactions SET match_status = 'pending', match_type = NULL, pair_tx_id = NULL, to_account_id = NULL, inter_company = false, cross_company = false,
    card_id = NULL, note = NULL, decided_by = NULL, decided_by_name = NULL, decided_at = NULL WHERE id = ANY (_ids);
  UPDATE public.bank_deposits SET status = 'pending', note = NULL, decided_by = NULL, decided_at = NULL WHERE bank_transaction_id = ANY (_ids);
  PERFORM set_config('app.bank_match', '', true);
  PERFORM set_config('app.trash_skip', _skip, true);
END $$;

-- 다시 만든 함수의 실행 권한은 CREATE OR REPLACE 로 남지만, 0107 과 같은 상태임을 분명히 한다
REVOKE ALL ON FUNCTION public.save_bank_account(jsonb), public.upsert_bank_transactions(uuid, jsonb, text, text), public.record_bank_sms(jsonb),
  public.approve_bank_outflow_vendor(jsonb), public.approve_bank_outflow_expense(jsonb), public.approve_bank_outflow_transfer(jsonb), public.revert_bank_outflow(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_bank_account(jsonb), public.approve_bank_outflow_vendor(jsonb), public.approve_bank_outflow_expense(jsonb),
  public.approve_bank_outflow_transfer(jsonb), public.revert_bank_outflow(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_bank_transactions(uuid, jsonb, text, text), public.record_bank_sms(jsonb) TO authenticated, service_role;
