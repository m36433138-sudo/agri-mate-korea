-- 받지 않을 통장: 농협은 문자 번호가 하나라서 회사 통장과 같은 휴대폰으로 오는 개인 통장 문자도 함께 넘어온다.
-- 여기 적은 통장의 입금·출금은 저장하지 않고, 알리지 않고, 「최근 받은 기록」에도 내용을 남기지 않는다.
-- 서버 기능(deposit-sms)은 그대로 둔다: record_bank_sms 가 'inserted' 도 'no_account' 도 아닌 값을 주면 저장·알림 없이 기록만 남기고, 그 기록은 아래 트리거가 비운다.

CREATE TABLE IF NOT EXISTS public.bank_excluded_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- 가린 번호만 둔다 (전체 번호는 저장하지 않는다)
  account_number_masked text NOT NULL UNIQUE CHECK (account_number_masked LIKE '%*%' AND account_number_masked = public._bank_hide_digits(account_number_masked)),
  created_by uuid,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.bank_excluded_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bank_excluded_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bank_excluded_accounts TO authenticated;
GRANT ALL ON public.bank_excluded_accounts TO service_role;
DROP POLICY IF EXISTS "admins read excluded accounts" ON public.bank_excluded_accounts;
CREATE POLICY "admins read excluded accounts" ON public.bank_excluded_accounts FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

/** 등록한 회사 통장이 먼저다. 같은 번호가 회사 통장으로 등록되면 그때부터 받는다 */
CREATE OR REPLACE FUNCTION public._bank_is_excluded(p_hint text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_hint IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.bank_excluded_accounts x WHERE public._bank_mask_match(x.account_number_masked, p_hint))
     AND NOT EXISTS (SELECT 1 FROM public.bank_accounts a WHERE a.is_active AND public._bank_mask_match(a.account_number_masked, p_hint))
$$;
REVOKE ALL ON FUNCTION public._bank_is_excluded(text) FROM PUBLIC, anon, authenticated;

-- 받은 문자 기록(0111): + 받지 않을 통장은 결과만, 인증번호 문자는 숫자를 가린다
ALTER TABLE public.deposit_sms_inbox DROP CONSTRAINT IF EXISTS deposit_sms_inbox_result_check;
ALTER TABLE public.deposit_sms_inbox ADD CONSTRAINT deposit_sms_inbox_result_check
  CHECK (result IN ('saved', 'saved_out', 'duplicate', 'not_deposit', 'no_account', 'unauthorized', 'empty', 'test', 'error', 'excluded'));
CREATE OR REPLACE FUNCTION public.deposit_sms_inbox_mask()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.result NOT IN ('saved', 'saved_out') AND public._bank_is_excluded(public._bank_text_hint(NEW.raw_text)) THEN NEW.result := 'excluded'; END IF;
  NEW.raw_text := CASE WHEN NEW.result IN ('no_account', 'excluded') THEN NULL ELSE public._bank_mask_text(NEW.raw_text) END;
  -- 은행이 같은 번호로 보내는 인증번호는 다른 사람이 볼 일이 없다
  IF NEW.result = 'not_deposit' AND NEW.raw_text ~* '인증|OTP|비밀번호' THEN NEW.raw_text := regexp_replace(NEW.raw_text, '[0-9]', '*', 'g'); END IF;
  RETURN NEW;
END $$;

/** 받지 않을 통장 더하기. 문자를 통째로 붙여넣어도 번호만 찾아 가려서 저장한다 */
CREATE OR REPLACE FUNCTION public.add_excluded_bank_account(p_number text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _hint text := coalesce(public._bank_text_hint(p_number), btrim(coalesce(p_number, ''))); _mask text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '받지 않을 통장은 관리자만 정할 수 있어요'; END IF;
  IF _hint !~ '^[0-9*xX -]+$' OR length(regexp_replace(_hint, '[^0-9*xX]', '', 'g')) NOT BETWEEN 10 AND 16 OR length(regexp_replace(_hint, '[^0-9]', '', 'g')) < 5 THEN
    RAISE EXCEPTION '은행 문자에 찍힌 계좌번호를 그대로 적어 주세요 (예: 301-****-0000-00)';
  END IF;
  _mask := public._bank_hide_digits(translate(replace(_hint, ' ', '-'), 'xX', '**'));
  IF EXISTS (SELECT 1 FROM public.bank_accounts a WHERE a.is_active AND public._bank_mask_match(a.account_number_masked, _mask)) THEN
    RAISE EXCEPTION '회사 통장으로 등록한 번호예요. 통장·자금의 「통장 설정」에서 먼저 확인해 주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bank_excluded_accounts x WHERE public._bank_mask_match(x.account_number_masked, _mask)) THEN RAISE EXCEPTION '이미 넣은 통장이에요'; END IF;
  INSERT INTO public.bank_excluded_accounts (account_number_masked, created_by, created_by_name) VALUES (_mask, auth.uid(), public._actor_name(auth.uid()));
  -- 먼저 들어와 기다리던 입금은 「처리됨」으로 (지우지 않는다), 기록에 남은 내용은 비운다
  UPDATE public.bank_deposits d SET status = 'ignored', note = '받지 않을 통장 입금', decided_by = auth.uid(), decided_at = now()
   WHERE d.status = 'pending' AND d.bank_account_id IS NULL AND public._bank_mask_match(_mask, public._bank_text_hint(d.raw_text));
  UPDATE public.deposit_sms_inbox i SET result = 'excluded', raw_text = NULL WHERE i.raw_text IS NOT NULL AND public._bank_mask_match(_mask, public._bank_text_hint(i.raw_text));
  RETURN _mask;
END $$;

CREATE OR REPLACE FUNCTION public.remove_excluded_bank_account(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '받지 않을 통장은 관리자만 정할 수 있어요'; END IF;
  DELETE FROM public.bank_excluded_accounts WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.add_excluded_bank_account(text), public.remove_excluded_bank_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_excluded_bank_account(text), public.remove_excluded_bank_account(uuid) TO authenticated;

-- 문자 넣기(0111): + 받지 않을 통장이면 'excluded' (입금도 확인 대기에 올리지 않는다)
CREATE OR REPLACE FUNCTION public.record_bank_sms(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _acc uuid; _dep uuid; _tx uuid; _x jsonb; _in boolean := coalesce(p->>'direction', '') = 'in'; _plain text := nullif(p->>'dedupe_key', ''); _key text;
  _r jsonb := p - 'deposit_id' - 'merge_with' - 'distinct';
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public._can_manage_bank() OR (_in AND public._can_manage_receivables())) THEN RAISE EXCEPTION '문자를 넣을 권한이 없어요'; END IF;
  _acc := public._bank_find_account(p->>'account_hint');
  IF _acc IS NULL THEN RETURN jsonb_build_object('result', CASE WHEN public._bank_is_excluded(p->>'account_hint') THEN 'excluded' ELSE 'no_account' END); END IF;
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
