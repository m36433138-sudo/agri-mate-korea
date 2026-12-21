-- 대출 (통장·자금 「대출」 탭, ?tab=loan)
-- 회사가 은행에서 빌린 돈의 원금·잔액·금리·이자 내는 날·만기를 적고, 만기와 이자 자동이체가 다가오면 알린다.
-- 대출 계좌번호와 자동이체 계좌번호는 저장하지 않는다: 대출 계좌는 끝 4자리만, 이자가 나가는 통장은 등록한 통장에서 고른다.
-- 금액·금리는 데이터로만 넣는다 (코드·마이그레이션·시험에는 지어낸 값만).
-- 읽기: 관리자 또는 「통장·자금 조회」(_can_view_bank) / 쓰기: 관리자 또는 「통장 거래 정리」(_can_manage_bank), 쓰기는 함수로만.
-- 잔액·지금 만기·갚음 상태는 기록(loan_events)에서 _loan_refresh 가 채운다. 금리는 「금리 바뀜」 기록의 날짜로 화면이 고른다.

-- ── 1) 대출 ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  lender text NOT NULL CHECK (char_length(btrim(lender)) BETWEEN 1 AND 30),
  lender_office text CHECK (lender_office IS NULL OR char_length(lender_office) <= 40),
  office_phone text CHECK (office_phone IS NULL OR office_phone ~ '^[0-9][0-9-]{6,14}$'),
  loan_kind text NOT NULL CHECK (char_length(btrim(loan_kind)) BETWEEN 1 AND 60),
  nickname text CHECK (nickname IS NULL OR char_length(nickname) <= 30),
  -- 대출 계좌번호 끝 4자리 (번호 전체는 저장하지 않는다)
  account_tail text CHECK (account_tail IS NULL OR account_tail ~ '^[0-9]{4}$'),
  principal bigint NOT NULL CHECK (principal > 0 AND principal < 1000000000000),
  start_date date NOT NULL,
  -- 처음 약정한 만기 (만기 연장 기록이 없으면 이 날이 만기)
  first_maturity date NOT NULL,
  repayment_type text NOT NULL DEFAULT '일시상환' CHECK (repayment_type IN ('일시상환', '원금균등', '원리금균등', '기타')),
  rate_kind text CHECK (rate_kind IS NULL OR char_length(rate_kind) <= 40),
  rate_reset_months smallint CHECK (rate_reset_months IS NULL OR rate_reset_months BETWEEN 1 AND 60),
  interest_day smallint CHECK (interest_day IS NULL OR interest_day BETWEEN 1 AND 31),
  interest_cycle_months smallint NOT NULL DEFAULT 1 CHECK (interest_cycle_months IN (1, 3, 6, 12)),
  pay_account_id uuid REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  collateral text CHECK (collateral IS NULL OR char_length(collateral) <= 80),
  memo text CHECK (memo IS NULL OR char_length(memo) <= 500),
  -- 알림 받을 직원 이름 (「직원A, 직원B」). 관리자는 늘 받고, 통장·자금을 볼 수 있는 사람만 받는다
  notify text CHECK (notify IS NULL OR char_length(notify) <= 200),
  interest_alert boolean NOT NULL DEFAULT true,
  -- 아래 넷은 _loan_refresh 가 기록에서 채운다
  balance bigint NOT NULL DEFAULT 0,
  maturity_date date NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'repaid')),
  repaid_on date,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loans_dates_check CHECK (first_maturity >= start_date AND maturity_date >= start_date)
);
CREATE INDEX IF NOT EXISTS loans_company_idx ON public.loans (company_id);
CREATE INDEX IF NOT EXISTS loans_active_maturity_idx ON public.loans (maturity_date) WHERE status = 'active';

-- ── 2) 대출 기록: 이자 냄 · 원금 갚음 · 더 빌림 · 금리 바뀜 · 만기 연장 ───────────
CREATE TABLE IF NOT EXISTS public.loan_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('이자', '상환', '추가대출', '금리변경', '만기연장')),
  event_date date NOT NULL,
  amount bigint CHECK (amount IS NULL OR (amount > 0 AND amount < 1000000000000)),
  base_rate numeric(6,3) CHECK (base_rate IS NULL OR base_rate BETWEEN 0 AND 30),
  spread numeric(6,3) CHECK (spread IS NULL OR spread BETWEEN -10 AND 30),
  applied_rate numeric(6,3) CHECK (applied_rate IS NULL OR applied_rate BETWEEN 0 AND 30),
  new_maturity date,
  memo text CHECK (memo IS NULL OR char_length(memo) <= 200),
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loan_events_shape CHECK (CASE kind
    WHEN '금리변경' THEN applied_rate IS NOT NULL AND amount IS NULL AND new_maturity IS NULL
    WHEN '만기연장' THEN new_maturity IS NOT NULL AND amount IS NULL AND applied_rate IS NULL AND base_rate IS NULL AND spread IS NULL
    ELSE amount IS NOT NULL AND applied_rate IS NULL AND base_rate IS NULL AND spread IS NULL AND new_maturity IS NULL END)
);
CREATE INDEX IF NOT EXISTS loan_events_loan_idx ON public.loan_events (loan_id, event_date);

-- ── 3) 보낸 알림 (같은 대출·날짜·단계는 한 번만) ─────────────────────
CREATE TABLE IF NOT EXISTS public.loan_alerts (
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('maturity', 'interest')),
  due date NOT NULL,
  stage text NOT NULL,
  recipients int NOT NULL DEFAULT 0,
  devices int,
  delivered int,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (loan_id, kind, due, stage)
);

ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_alerts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Bank viewers read loans" ON public.loans;
CREATE POLICY "Bank viewers read loans" ON public.loans FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Bank viewers read loan events" ON public.loan_events;
CREATE POLICY "Bank viewers read loan events" ON public.loan_events FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Bank viewers read loan alerts" ON public.loan_alerts;
CREATE POLICY "Bank viewers read loan alerts" ON public.loan_alerts FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
REVOKE ALL ON public.loans, public.loan_events, public.loan_alerts FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.loans, public.loan_events, public.loan_alerts FROM authenticated;
GRANT SELECT ON public.loans, public.loan_events, public.loan_alerts TO authenticated;

DROP TRIGGER IF EXISTS set_loans_updated_at ON public.loans;
CREATE TRIGGER set_loans_updated_at BEFORE UPDATE ON public.loans FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_audit ON public.loans;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.loans FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.loan_events;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.loan_events FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- ── 4) 잔액·만기·갚음 다시 세기 ─────────────────────────────────
CREATE OR REPLACE FUNCTION public._loan_refresh(p_loan uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _principal bigint; _first date; _start date; _bal bigint; _mat date; _paid date;
BEGIN
  SELECT principal, first_maturity, start_date INTO _principal, _first, _start FROM public.loans WHERE id = p_loan FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT _principal + coalesce(sum(amount) FILTER (WHERE kind = '추가대출'), 0) - coalesce(sum(amount) FILTER (WHERE kind = '상환'), 0)
    INTO _bal FROM public.loan_events WHERE loan_id = p_loan;
  IF _bal < 0 THEN RAISE EXCEPTION '갚은 돈이 빌린 돈보다 많아져요. 금액을 확인해 주세요'; END IF;
  SELECT new_maturity INTO _mat FROM public.loan_events
   WHERE loan_id = p_loan AND kind = '만기연장' ORDER BY event_date DESC, created_at DESC LIMIT 1;
  IF _bal = 0 THEN
    SELECT max(event_date) INTO _paid FROM public.loan_events WHERE loan_id = p_loan AND kind = '상환';
  END IF;
  UPDATE public.loans
     SET balance = _bal,
         maturity_date = greatest(coalesce(_mat, _first), _start),
         status = CASE WHEN _bal = 0 THEN 'repaid' ELSE 'active' END,
         repaid_on = CASE WHEN _bal = 0 THEN _paid END
   WHERE id = p_loan
     AND (balance, maturity_date, status, repaid_on) IS DISTINCT FROM
         (_bal, greatest(coalesce(_mat, _first), _start), CASE WHEN _bal = 0 THEN 'repaid' ELSE 'active' END, CASE WHEN _bal = 0 THEN _paid END);
END $$;
REVOKE ALL ON FUNCTION public._loan_refresh(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.loan_events_refresh()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM public._loan_refresh(OLD.loan_id); END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.loan_id IS DISTINCT FROM OLD.loan_id) THEN PERFORM public._loan_refresh(NEW.loan_id); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS loan_events_refresh_trg ON public.loan_events;
CREATE TRIGGER loan_events_refresh_trg AFTER INSERT OR UPDATE OR DELETE ON public.loan_events
  FOR EACH ROW EXECUTE FUNCTION public.loan_events_refresh();

-- ── 5) 쓰기 함수 ────────────────────────────────────────────
-- 대출 등록·고치기. 새로 등록할 때는 그때 금리(applied_rate, 기준·가산, rate_since)를 첫 「금리 바뀜」 기록으로 남긴다.
-- 고칠 때 금리는 바꾸지 않는다 (금리는 「금리 바뀜」 기록으로).
CREATE OR REPLACE FUNCTION public.save_loan(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _id uuid := nullif(p->>'id', '')::uuid;
  _tail text := nullif(regexp_replace(coalesce(p->>'account_tail', ''), '[^0-9]', '', 'g'), '');
  _phone text := nullif(btrim(coalesce(p->>'office_phone', '')), '');
  _start date := (p->>'start_date')::date;
  _mat date := (p->>'first_maturity')::date;
  _principal bigint := (p->>'principal')::bigint;
  _base numeric := nullif(p->>'base_rate', '')::numeric;
  _spread numeric := nullif(p->>'spread', '')::numeric;
  _rate numeric := nullif(p->>'applied_rate', '')::numeric;
  _since date := coalesce(nullif(p->>'rate_since', '')::date, _start);
  _day int := nullif(p->>'interest_day', '')::int;
  _cycle int := coalesce(nullif(p->>'interest_cycle_months', '')::int, 1);
  _reset int := nullif(p->>'rate_reset_months', '')::int;
  _pay uuid := nullif(p->>'pay_account_id', '')::uuid;
  _who text := public._actor_name(auth.uid());
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '대출을 적을 권한이 없어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = nullif(p->>'company_id', '')::uuid) THEN RAISE EXCEPTION '빌린 사업자를 골라 주세요'; END IF;
  IF nullif(btrim(coalesce(p->>'lender', '')), '') IS NULL THEN RAISE EXCEPTION '은행을 적어 주세요'; END IF;
  IF nullif(btrim(coalesce(p->>'loan_kind', '')), '') IS NULL THEN RAISE EXCEPTION '대출 종류를 적어 주세요'; END IF;
  IF _principal IS NULL OR _principal <= 0 THEN RAISE EXCEPTION '대출금액을 적어 주세요'; END IF;
  IF _start IS NULL OR _mat IS NULL THEN RAISE EXCEPTION '대출일과 만기일을 적어 주세요'; END IF;
  IF _mat < _start THEN RAISE EXCEPTION '만기일이 대출일보다 빨라요'; END IF;
  -- 번호를 통째로 붙여 넣어도 끝 4자리만 남긴다
  IF _tail IS NOT NULL THEN
    IF length(_tail) < 4 THEN RAISE EXCEPTION '대출 계좌번호 끝 4자리를 적어 주세요'; END IF;
    _tail := right(_tail, 4);
  END IF;
  IF _pay IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bank_accounts WHERE id = _pay) THEN RAISE EXCEPTION '이자 나가는 통장을 찾지 못했어요'; END IF;

  IF _id IS NULL THEN
    IF _rate IS NULL AND _base IS NOT NULL AND _spread IS NOT NULL THEN _rate := _base + _spread; END IF;
    IF _rate IS NULL THEN RAISE EXCEPTION '지금 적용 금리를 적어 주세요'; END IF;
    IF _since < _start THEN RAISE EXCEPTION '금리 적용일이 대출일보다 빨라요'; END IF;
    INSERT INTO public.loans (company_id, lender, lender_office, office_phone, loan_kind, nickname, account_tail, principal, start_date,
      first_maturity, maturity_date, balance, repayment_type, rate_kind, rate_reset_months, interest_day, interest_cycle_months, pay_account_id,
      collateral, memo, notify, interest_alert)
    VALUES ((p->>'company_id')::uuid, btrim(p->>'lender'), nullif(btrim(coalesce(p->>'lender_office', '')), ''), _phone, btrim(p->>'loan_kind'),
      nullif(btrim(coalesce(p->>'nickname', '')), ''), _tail, _principal, _start, _mat, _mat, _principal,
      coalesce(nullif(p->>'repayment_type', ''), '일시상환'), nullif(btrim(coalesce(p->>'rate_kind', '')), ''), _reset, _day, _cycle, _pay,
      nullif(btrim(coalesce(p->>'collateral', '')), ''), public._bank_mask_text(nullif(btrim(coalesce(p->>'memo', '')), '')),
      nullif(btrim(coalesce(p->>'notify', '')), ''), coalesce((p->>'interest_alert')::boolean, true))
    RETURNING id INTO _id;
    INSERT INTO public.loan_events (loan_id, kind, event_date, base_rate, spread, applied_rate, memo, created_by_name)
    VALUES (_id, '금리변경', _since, _base, _spread, _rate, '등록할 때 금리', _who);
  ELSE
    PERFORM 1 FROM public.loans WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '대출을 찾지 못했어요'; END IF;
    IF EXISTS (SELECT 1 FROM public.loan_events WHERE loan_id = _id AND event_date < _start) THEN
      RAISE EXCEPTION '대출일보다 앞선 기록이 있어요. 기록 날짜를 먼저 고쳐 주세요';
    END IF;
    UPDATE public.loans SET
      company_id = (p->>'company_id')::uuid, lender = btrim(p->>'lender'), lender_office = nullif(btrim(coalesce(p->>'lender_office', '')), ''),
      office_phone = _phone, loan_kind = btrim(p->>'loan_kind'), nickname = nullif(btrim(coalesce(p->>'nickname', '')), ''), account_tail = _tail,
      principal = _principal, start_date = _start, first_maturity = _mat, maturity_date = greatest(maturity_date, _start),
      repayment_type = coalesce(nullif(p->>'repayment_type', ''), '일시상환'), rate_kind = nullif(btrim(coalesce(p->>'rate_kind', '')), ''),
      rate_reset_months = _reset, interest_day = _day, interest_cycle_months = _cycle, pay_account_id = _pay,
      collateral = nullif(btrim(coalesce(p->>'collateral', '')), ''), memo = public._bank_mask_text(nullif(btrim(coalesce(p->>'memo', '')), '')),
      notify = nullif(btrim(coalesce(p->>'notify', '')), ''), interest_alert = coalesce((p->>'interest_alert')::boolean, true)
    WHERE id = _id;
  END IF;
  PERFORM public._loan_refresh(_id);
  RETURN _id;
END $$;

-- 기록 하나 넣기: kind 이자·상환·추가대출(amount) / 금리변경(applied_rate 또는 기준+가산) / 만기연장(new_maturity)
CREATE OR REPLACE FUNCTION public.add_loan_event(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _loan public.loans;
  _kind text := p->>'kind';
  _date date := nullif(p->>'event_date', '')::date;
  _amount bigint := nullif(p->>'amount', '')::bigint;
  _base numeric := nullif(p->>'base_rate', '')::numeric;
  _spread numeric := nullif(p->>'spread', '')::numeric;
  _rate numeric := nullif(p->>'applied_rate', '')::numeric;
  _new date := nullif(p->>'new_maturity', '')::date;
  _id uuid;
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '대출 기록을 적을 권한이 없어요'; END IF;
  SELECT * INTO _loan FROM public.loans WHERE id = nullif(p->>'loan_id', '')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '대출을 찾지 못했어요'; END IF;
  IF _kind IS NULL OR _kind NOT IN ('이자', '상환', '추가대출', '금리변경', '만기연장') THEN RAISE EXCEPTION '기록 종류를 골라 주세요'; END IF;
  IF _date IS NULL THEN RAISE EXCEPTION '날짜를 적어 주세요'; END IF;
  IF _date < _loan.start_date THEN RAISE EXCEPTION '대출일(%)보다 앞선 날짜예요', _loan.start_date; END IF;
  IF _kind IN ('이자', '상환', '추가대출') THEN
    IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION '금액을 적어 주세요'; END IF;
    IF _kind = '상환' AND _amount > _loan.balance THEN RAISE EXCEPTION '남은 대출(%원)보다 많이 갚을 수 없어요', to_char(_loan.balance, 'FM999,999,999,999'); END IF;
    _base := NULL; _spread := NULL; _rate := NULL; _new := NULL;
  ELSIF _kind = '금리변경' THEN
    IF _rate IS NULL AND _base IS NOT NULL AND _spread IS NOT NULL THEN _rate := _base + _spread; END IF;
    IF _rate IS NULL THEN RAISE EXCEPTION '바뀐 적용 금리를 적어 주세요'; END IF;
    _amount := NULL; _new := NULL;
  ELSE
    IF _new IS NULL THEN RAISE EXCEPTION '새 만기일을 적어 주세요'; END IF;
    IF _new < _date THEN RAISE EXCEPTION '새 만기일이 연장한 날보다 빨라요'; END IF;
    _amount := NULL; _base := NULL; _spread := NULL; _rate := NULL;
  END IF;
  INSERT INTO public.loan_events (loan_id, kind, event_date, amount, base_rate, spread, applied_rate, new_maturity, memo, created_by, created_by_name)
  VALUES (_loan.id, _kind, _date, _amount, _base, _spread, _rate, _new,
          public._bank_mask_text(nullif(btrim(coalesce(p->>'memo', '')), '')), auth.uid(), public._actor_name(auth.uid()))
  RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_loan_event(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _e public.loan_events;
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '대출 기록을 지울 권한이 없어요'; END IF;
  SELECT * INTO _e FROM public.loan_events WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION '기록을 찾지 못했어요'; END IF;
  PERFORM 1 FROM public.loans WHERE id = _e.loan_id FOR UPDATE;
  IF _e.kind = '금리변경' AND NOT EXISTS (SELECT 1 FROM public.loan_events WHERE loan_id = _e.loan_id AND kind = '금리변경' AND id <> _e.id) THEN
    RAISE EXCEPTION '금리 기록은 하나는 있어야 해요. 금리가 틀렸으면 맞는 금리를 먼저 적고 지워 주세요';
  END IF;
  DELETE FROM public.loan_events WHERE id = p_id;
END $$;

-- 대출 지우기 (휴지통에서 되살릴 수 있다)
CREATE OR REPLACE FUNCTION public.delete_loan(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '대출을 지울 권한이 없어요'; END IF;
  DELETE FROM public.loans WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION '대출을 찾지 못했어요'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.save_loan(jsonb), public.add_loan_event(jsonb), public.delete_loan_event(uuid), public.delete_loan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_loan(jsonb), public.add_loan_event(jsonb), public.delete_loan_event(uuid), public.delete_loan(uuid) TO authenticated;

-- ── 6) 휴지통: 지운 대출을 기록과 함께 보관 (기록 하나만 지운 것도 되살릴 수 있게 loan_events 도 순서를 준다) ──
DROP TRIGGER IF EXISTS trg_trash_capture ON public.loans;
CREATE TRIGGER trg_trash_capture AFTER DELETE ON public.loans FOR EACH ROW EXECUTE FUNCTION public.trash_capture();
DROP TRIGGER IF EXISTS trg_trash_capture ON public.loan_events;
CREATE TRIGGER trg_trash_capture AFTER DELETE ON public.loan_events FOR EACH ROW EXECUTE FUNCTION public.trash_capture();
CREATE OR REPLACE FUNCTION public._trash_priority(p_table text)
RETURNS int LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_table
    WHEN 'customers' THEN 1 WHEN 'machines' THEN 2 WHEN 'repairs' THEN 3 WHEN 'part_sales' THEN 4
    WHEN 'quotes' THEN 5 WHEN 'onsite_visits' THEN 6 WHEN 'insurance_repairs' THEN 7 WHEN 'purchases' THEN 8
    WHEN 'expenses' THEN 9 WHEN 'vendors' THEN 10 WHEN 'inventory' THEN 11 WHEN 'finance_records' THEN 12
    WHEN 'finance_payments' THEN 13 WHEN 'vendor_payments' THEN 14 WHEN 'receivable_promises' THEN 15
    WHEN 'repair_error_codes' THEN 16 WHEN 'machine_50h_services' THEN 17 WHEN 'customer_relations' THEN 18
    WHEN 'part_holds' THEN 19 WHEN 'machine_attachments' THEN 20 WHEN 'loans' THEN 21
    WHEN 'loan_events' THEN 22
    ELSE 100 END
$$;

-- ── 7) 알림 ───────────────────────────────────────────────
-- 만기 단계: 90·60·30·14·7·1일 전, 당일, 지난 뒤로는 1주마다 (화면 loanMaturityStage 와 같게)
CREATE OR REPLACE FUNCTION public.loan_maturity_stage(p_due date, p_today date)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN p_due IS NULL OR p_today IS NULL OR p_due - p_today > 90 THEN NULL
    WHEN p_due - p_today > 60 THEN 'd90'
    WHEN p_due - p_today > 30 THEN 'd60'
    WHEN p_due - p_today > 14 THEN 'd30'
    WHEN p_due - p_today > 7 THEN 'd14'
    WHEN p_due - p_today > 1 THEN 'd7'
    WHEN p_due - p_today = 1 THEN 'd1'
    WHEN p_due = p_today THEN 'd0'
    ELSE 'late' || ((p_today - p_due - 1) / 7)
  END
$$;

-- 주말·공휴일이면 다음 은행 영업일
CREATE OR REPLACE FUNCTION public._loan_business_day(p date)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE _d date := p; _i int := 0;
BEGIN
  IF p IS NULL THEN RETURN NULL; END IF;
  WHILE public.kr_is_holiday(_d) AND _i < 15 LOOP _d := _d + 1; _i := _i + 1; END LOOP;
  RETURN _d;
END $$;

-- 오늘이나 그 뒤 첫 이자 출금일 (예정일이 주말·공휴일이면 다음 영업일). 대출일이 있는 달부터 주기마다 센다.
-- 화면 nextInterestDate 와 같게 맞춘다.
CREATE OR REPLACE FUNCTION public.loan_next_interest(p_day int, p_cycle int, p_start date, p_today date)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE _m date; _s date; _i int; _diff int;
BEGIN
  IF p_day IS NULL OR p_start IS NULL OR p_today IS NULL THEN RETURN NULL; END IF;
  -- 지난달부터 본다: 예정일이 휴일이라 밀린 출금이 오늘 뒤일 수 있다
  _m := date_trunc('month', greatest(p_today - 31, p_start))::date;
  FOR _i IN 0..14 LOOP
    _diff := (extract(year FROM _m)::int * 12 + extract(month FROM _m)::int) - (extract(year FROM p_start)::int * 12 + extract(month FROM p_start)::int);
    IF _diff >= 0 AND _diff % coalesce(nullif(p_cycle, 0), 1) = 0 THEN
      _s := least(_m + (p_day - 1), (date_trunc('month', _m) + interval '1 month - 1 day')::date);
      IF _s > p_start THEN
        _s := public._loan_business_day(_s);
        IF _s >= p_today THEN RETURN _s; END IF;
      END IF;
    END IF;
    _m := (_m + interval '1 month')::date;
  END LOOP;
  RETURN NULL;
END $$;

-- 받는 사람: 관리자 + 그 대출 「알림 받을 사람」 중 통장·자금을 볼 수 있는 재직 직원
CREATE OR REPLACE FUNCTION public._loan_alert_recipients(p_notify text)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT ARRAY(SELECT DISTINCT u FROM (
    SELECT r.user_id AS u FROM public.user_roles r WHERE r.role = 'admin'
    UNION
    SELECT e.user_id FROM public.employees e
     WHERE e.user_id IS NOT NULL AND e.is_active AND e.resigned_at IS NULL
       AND e.name IN (SELECT btrim(x) FROM regexp_split_to_table(coalesce(p_notify, ''), '[,·/]+') AS x WHERE btrim(x) <> '')
       AND (public.has_permission(e.user_id, 'view_bank') OR public.has_permission(e.user_id, 'manage_bank'))
  ) s WHERE u IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION public._loan_alert_recipients(text) FROM PUBLIC, anon, authenticated;

-- 오늘 보낼 알림을 집어(기록하고) 돌려준다. 만기: 갚는 중인 대출 / 이자: 이자 알림을 켠 대출의 출금 0~2일 전 (만기일 이자는 만기 알림이 같이 알린다)
CREATE OR REPLACE FUNCTION public.claim_loan_alerts(p_today date DEFAULT NULL)
RETURNS TABLE(loan_id uuid, kind text, due date, days integer, stage text, lender text, loan_kind text, nickname text, account_tail text,
              company_name text, recipients uuid[])
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH t AS (SELECT coalesce(p_today, (now() AT TIME ZONE 'Asia/Seoul')::date) AS today),
  cand AS (
    SELECT l.id, 'maturity'::text AS kind, l.maturity_date AS due, public.loan_maturity_stage(l.maturity_date, t.today) AS st, t.today
      FROM public.loans l, t WHERE l.status = 'active'
    UNION ALL
    SELECT l.id, 'interest', n.d, CASE WHEN n.d - t.today BETWEEN 0 AND 2 THEN 'i' END, t.today
      FROM public.loans l CROSS JOIN t
      CROSS JOIN LATERAL (SELECT public.loan_next_interest(l.interest_day, l.interest_cycle_months, l.start_date, t.today) AS d) n
     WHERE l.status = 'active' AND l.interest_alert AND n.d IS NOT NULL AND n.d < l.maturity_date
  ), who AS (
    SELECT l.id, public._loan_alert_recipients(l.notify) AS ids FROM public.loans l WHERE l.id IN (SELECT c.id FROM cand c WHERE c.st IS NOT NULL)
  ), claimed AS (
    INSERT INTO public.loan_alerts AS a (loan_id, kind, due, stage, recipients)
    SELECT c.id, c.kind, c.due, c.st, cardinality(w.ids) FROM cand c JOIN who w ON w.id = c.id WHERE c.st IS NOT NULL
    ON CONFLICT DO NOTHING
    RETURNING a.loan_id, a.kind, a.due, a.stage
  )
  SELECT l.id, cl.kind, cl.due, (cl.due - (SELECT today FROM t))::integer, cl.stage, l.lender, l.loan_kind, l.nickname, l.account_tail,
         co.company_name, w.ids
    FROM claimed cl JOIN public.loans l ON l.id = cl.loan_id JOIN who w ON w.id = l.id
    LEFT JOIN public.companies co ON co.id = l.company_id
$$;
REVOKE ALL ON FUNCTION public.claim_loan_alerts(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_loan_alerts(date) TO service_role;

-- 매일 아침 08:20 (KST) = 23:20 UTC 에 loan-reminders 함수를 부른다 (값은 vault 에만)
DO $do$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL AND to_regnamespace('vault') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'cron_loan_reminders') THEN
      PERFORM vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'cron_loan_reminders', '대출 만기·이자 알림(loan-reminders) 예약 호출 확인용');
    END IF;
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'loan-reminders-daily';
    PERFORM cron.schedule('loan-reminders-daily', '20 23 * * *', $job$
      SELECT net.http_post(
        url := 'https://kdycruiptkxwrwuyifhp.supabase.co/functions/v1/loan-reminders',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_loan_reminders')),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000)
    $job$);
  END IF;
END $do$;
