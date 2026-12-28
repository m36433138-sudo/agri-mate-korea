-- 0146 통장에서 나가고 들어온 돈이 모두 제자리를 찾게 (통장·자금, 입금 확인, 맡아 둔 계약금)
--  · 출금 종류: 월급 / 세금·4대보험 / 대출 갚음 / 어음 갚음 / 대표가 가져감 / 보증금 / 계약금 돌려줌 / 그 밖 (섞어 나누기)
--  · 입금 종류: 대출금·보험금·카드사·이자·보조금·거래처 환불·계약금·대표가 넣음·세금 환급·보증금·그 밖, 「이미 적은 입금」 잇기
--  · customer_advances: 맡아 둔 계약금 (쓴 돈은 finance_payments.advance_id 로 센다)
-- 있는 행은 바꾸지 않는다. 새 칸은 비어 있거나 기본값이고, 새 함수·새 표만 더한다.

-- ───────── 1. 표와 칸 ─────────
CREATE TABLE IF NOT EXISTS public.bank_target_sources (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  label text NOT NULL,
  active boolean NOT NULL DEFAULT true
);
ALTER TABLE public.bank_target_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bank_target_sources FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bank_target_sources TO service_role;

CREATE TABLE IF NOT EXISTS public.customer_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  received_on date NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0 AND amount < 100000000000),
  method text NOT NULL CHECK (method IN ('현금', '계좌이체', '카드', '기타')),
  purpose text NOT NULL CHECK (char_length(btrim(purpose)) BETWEEN 1 AND 100),
  machine_id uuid REFERENCES public.machines(id) ON DELETE SET NULL,
  note text CHECK (char_length(note) <= 200),
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  bank_deposit_id uuid REFERENCES public.bank_deposits(id),
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_advances_customer_idx ON public.customer_advances (customer_id, received_on);
CREATE INDEX IF NOT EXISTS customer_advances_deposit_idx ON public.customer_advances (bank_deposit_id) WHERE bank_deposit_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.customer_advance_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advance_id uuid NOT NULL REFERENCES public.customer_advances(id) ON DELETE RESTRICT,
  amount bigint NOT NULL CHECK (amount > 0),
  refunded_on date NOT NULL,
  method text NOT NULL CHECK (method IN ('현금', '계좌이체', '카드', '기타')),
  note text CHECK (char_length(note) <= 200),
  bank_transaction_id uuid REFERENCES public.bank_transactions(id),
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_advance_refunds_idx ON public.customer_advance_refunds (advance_id);

-- 통장에 찍힌 이름을 지난번에 어떻게 정리했는지 (고객·거래처 이름은 counterparty_aliases 가 맡는다)
CREATE TABLE IF NOT EXISTS public.bank_party_habits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name_norm text NOT NULL CHECK (char_length(name_norm) BETWEEN 2 AND 80),
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  kind text NOT NULL,
  label text NOT NULL DEFAULT '',
  ref_id uuid,
  branch text,
  hits integer NOT NULL DEFAULT 1,
  last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_party_habits_uq ON public.bank_party_habits
  (name_norm, direction, kind, label, coalesce(ref_id, '00000000-0000-0000-0000-000000000000'::uuid));

ALTER TABLE public.customer_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_advance_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_party_habits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_advances, public.customer_advance_refunds, public.bank_party_habits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.customer_advances, public.customer_advance_refunds, public.bank_party_habits TO service_role;
GRANT SELECT ON public.customer_advances, public.customer_advance_refunds TO authenticated;
DROP POLICY IF EXISTS "Staff read advances" ON public.customer_advances;
CREATE POLICY "Staff read advances" ON public.customer_advances FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff read advance refunds" ON public.customer_advance_refunds;
CREATE POLICY "Staff read advance refunds" ON public.customer_advance_refunds FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));

ALTER TABLE public.finance_payments ADD COLUMN IF NOT EXISTS advance_id uuid; -- 맡아 둔 계약금으로 낸 입금 (외래키 없음: 휴지통에서 되살릴 때 트리거가 확인한다)
CREATE INDEX IF NOT EXISTS finance_payments_advance_idx ON public.finance_payments (advance_id) WHERE advance_id IS NOT NULL;
ALTER TABLE public.loan_events ADD COLUMN IF NOT EXISTS bank_transaction_id uuid REFERENCES public.bank_transactions(id);
CREATE INDEX IF NOT EXISTS loan_events_bank_tx_idx ON public.loan_events (bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;
ALTER TABLE public.yanmar_bills ADD COLUMN IF NOT EXISTS bank_transaction_id uuid REFERENCES public.bank_transactions(id);
CREATE INDEX IF NOT EXISTS yanmar_bills_bank_tx_idx ON public.yanmar_bills (bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;

ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS match_kinds text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS habit_id uuid;
ALTER TABLE public.bank_transactions DROP CONSTRAINT IF EXISTS bank_transactions_match_type_check;
ALTER TABLE public.bank_transactions ADD CONSTRAINT bank_transactions_match_type_check
  CHECK (match_type IN ('customer', 'vendor', 'expense', 'card_settlement', 'internal_transfer', 'pre_switch', 'none', 'other_out', 'other_in'));

ALTER TABLE public.bank_deposits ADD COLUMN IF NOT EXISTS others jsonb NOT NULL DEFAULT '[]'::jsonb; -- 미수금이 아닌 몫 (종류·금액·이은 기록)
ALTER TABLE public.bank_deposits DROP CONSTRAINT IF EXISTS bank_deposits_status_check;
ALTER TABLE public.bank_deposits ADD CONSTRAINT bank_deposits_status_check CHECK (status IN ('pending', 'approved', 'ignored', 'other'));
CREATE INDEX IF NOT EXISTS bank_deposits_alloc_idx ON public.bank_deposits USING gin (allocations jsonb_path_ops);

ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS label text CHECK (char_length(label) <= 40);
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS period text CHECK (period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$');
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS note text CHECK (char_length(note) <= 200);
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS fee bigint NOT NULL DEFAULT 0 CHECK (fee >= 0);
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS loan_id uuid REFERENCES public.loans(id) ON DELETE SET NULL;
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS loan_event_id uuid;
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS bill_id uuid REFERENCES public.yanmar_bills(id) ON DELETE SET NULL;
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS advance_id uuid REFERENCES public.customer_advances(id) ON DELETE SET NULL;
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS refund_id uuid;
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS target_source text;
ALTER TABLE public.bank_tx_allocations ADD COLUMN IF NOT EXISTS target_ref uuid;
ALTER TABLE public.bank_tx_allocations DROP CONSTRAINT IF EXISTS bank_tx_allocations_kind_check;
ALTER TABLE public.bank_tx_allocations ADD CONSTRAINT bank_tx_allocations_kind_check CHECK (kind IN (
  'customer', 'vendor', 'expense', 'card_settlement', 'payroll', 'tax', 'loan_principal', 'loan_interest', 'loan_in', 'bill', 'owner', 'deposit',
  'advance', 'card_payout', 'insurance', 'interest_income', 'subsidy', 'vendor_refund', 'tax_refund', 'other'));

DROP TRIGGER IF EXISTS trg_audit ON public.customer_advances;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.customer_advances FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.customer_advance_refunds;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.customer_advance_refunds FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- ───────── 2. 누가 월급 줄을 보나 ─────────
-- 급여 기능이 생기면 그쪽의 _can_view_payroll() 이 정한다. 아직 없으면 관리자와 급여 권한을 받은 사람.
CREATE OR REPLACE FUNCTION public._bank_sees_payroll()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _ok boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  IF to_regprocedure('public._can_view_payroll()') IS NOT NULL THEN
    EXECUTE 'SELECT public._can_view_payroll()' INTO _ok;
    RETURN coalesce(_ok, false);
  END IF;
  RETURN public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'view_payroll') OR public.has_permission(auth.uid(), 'manage_payroll');
END $$;

DROP POLICY IF EXISTS "Bank viewers read transactions" ON public.bank_transactions;
CREATE POLICY "Bank viewers read transactions" ON public.bank_transactions FOR SELECT TO authenticated
  USING ((SELECT public._can_view_bank()) AND (NOT (match_kinds @> ARRAY['payroll']) OR (SELECT public._bank_sees_payroll())));
DROP POLICY IF EXISTS "Bank viewers read allocations" ON public.bank_tx_allocations;
CREATE POLICY "Bank viewers read allocations" ON public.bank_tx_allocations FOR SELECT TO authenticated
  USING ((SELECT public._can_view_bank()) AND (kind <> 'payroll' OR (SELECT public._bank_sees_payroll())));

-- 급여 권한이 없는 사람에게는 이름도 금액도 없이 「월급」이라는 줄만 (잔액이 왜 줄었는지는 알 수 있게)
CREATE OR REPLACE FUNCTION public.bank_hidden_payroll(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  IF public._bank_sees_payroll() THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'bank_account_id', t.bank_account_id, 'tx_date', t.tx_date, 'decided_by_name', t.decided_by_name, 'mine', t.decided_by IS NOT DISTINCT FROM auth.uid()) ORDER BY t.tx_date DESC, t.id)
    FROM public.bank_transactions t WHERE t.match_kinds @> ARRAY['payroll'] AND t.tx_date BETWEEN p_from AND p_to), '[]'::jsonb);
END $$;

-- ───────── 3. 상대 기억하기 ─────────
CREATE OR REPLACE FUNCTION public._bank_party_norm(p_counterparty text, p_description text, p_memo text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT left(public._bank_norm_name(coalesce(nullif(btrim(p_counterparty), ''), nullif(btrim(p_description), ''), p_memo)), 80)
$$;

-- 정리하면 종류(match_kinds)를 적고 이름을 기억하고, 되돌리면 잊는다
CREATE OR REPLACE FUNCTION public.bank_transactions_habit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _k text[]; _n text; _kind text; _label text; _ref uuid; _branch text; _refs uuid[]; _labels text[];
BEGIN
  IF (NEW.match_status, NEW.match_type) IS NOT DISTINCT FROM (OLD.match_status, OLD.match_type) THEN RETURN NEW; END IF;
  IF OLD.habit_id IS NOT NULL THEN
    UPDATE public.bank_party_habits SET hits = hits - 1 WHERE id = OLD.habit_id;
    DELETE FROM public.bank_party_habits WHERE id = OLD.habit_id AND hits <= 0;
    NEW.habit_id := NULL;
  END IF;
  NEW.match_kinds := '{}';
  IF NEW.match_status <> 'matched' THEN RETURN NEW; END IF;
  _k := ARRAY(SELECT a.kind FROM public.bank_tx_allocations a WHERE a.transaction_id = NEW.id GROUP BY a.kind ORDER BY sum(a.amount) DESC, a.kind);
  NEW.match_kinds := _k;
  _n := public._bank_party_norm(NEW.counterparty, NEW.description, NEW.memo);
  IF length(coalesce(_n, '')) < 2 THEN RETURN NEW; END IF;
  IF NEW.match_type = 'internal_transfer' THEN
    IF NEW.direction <> 'out' OR NEW.to_account_id IS NULL THEN RETURN NEW; END IF;
    _kind := 'internal_transfer'; _ref := NEW.to_account_id;
  ELSIF _k <@ ARRAY['loan_principal', 'loan_interest'] AND cardinality(_k) > 0 THEN
    SELECT array_agg(DISTINCT a.loan_id) INTO _refs FROM public.bank_tx_allocations a WHERE a.transaction_id = NEW.id;
    IF cardinality(_refs) <> 1 THEN RETURN NEW; END IF;
    _kind := CASE WHEN cardinality(_k) = 2 THEN 'loan' ELSE _k[1] END; _ref := _refs[1];
  ELSIF cardinality(_k) = 1 AND _k[1] NOT IN ('customer', 'vendor', 'advance') THEN
    _kind := _k[1];
    IF _kind = 'expense' THEN
      SELECT array_agg(DISTINCT e.category), min(e.branch) INTO _labels, _branch
        FROM public.bank_tx_allocations a JOIN public.expenses e ON e.id = a.expense_id WHERE a.transaction_id = NEW.id;
    ELSE
      SELECT array_agg(DISTINCT coalesce(a.label, '')), array_agg(DISTINCT coalesce(a.card_id, a.loan_id, a.vendor_id)) INTO _labels, _refs
        FROM public.bank_tx_allocations a WHERE a.transaction_id = NEW.id;
      IF cardinality(_refs) = 1 THEN _ref := _refs[1]; END IF;
    END IF;
    IF cardinality(_labels) <> 1 THEN RETURN NEW; END IF;
    _label := left(_labels[1], 40);
  ELSE
    RETURN NEW;
  END IF;
  INSERT INTO public.bank_party_habits AS h (name_norm, direction, kind, label, ref_id, branch)
  VALUES (_n, NEW.direction, _kind, coalesce(_label, ''), _ref, _branch)
  ON CONFLICT (name_norm, direction, kind, label, coalesce(ref_id, '00000000-0000-0000-0000-000000000000'::uuid))
  DO UPDATE SET hits = h.hits + 1, last_used_at = now(), branch = coalesce(EXCLUDED.branch, h.branch)
  RETURNING id INTO NEW.habit_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_bank_transactions_habit ON public.bank_transactions;
CREATE TRIGGER trg_bank_transactions_habit BEFORE UPDATE ON public.bank_transactions FOR EACH ROW EXECUTE FUNCTION public.bank_transactions_habit();

-- 이미 정리해 둔 출금에서도 배워 둔다 (새 표에 넣기만 한다)
INSERT INTO public.bank_party_habits (name_norm, direction, kind, label, ref_id, branch, hits, last_used_at)
SELECT n, 'out', kind, label, ref_id, max(branch), count(*)::int, max(at) FROM (
  SELECT DISTINCT ON (t.id) t.id, public._bank_party_norm(t.counterparty, t.description, t.memo) n, t.match_type kind,
         CASE WHEN t.match_type = 'expense' THEN left(e.category, 40) ELSE '' END label,
         CASE t.match_type WHEN 'card_settlement' THEN t.card_id WHEN 'internal_transfer' THEN t.to_account_id END ref_id, e.branch, coalesce(t.decided_at, now()) at
    FROM public.bank_transactions t LEFT JOIN public.bank_tx_allocations a ON a.transaction_id = t.id LEFT JOIN public.expenses e ON e.id = a.expense_id
   WHERE t.direction = 'out' AND t.match_status = 'matched' AND t.match_type IN ('expense', 'card_settlement', 'internal_transfer')
     AND (t.match_type <> 'expense' OR e.category IS NOT NULL)
   ORDER BY t.id, a.amount DESC) x
 WHERE length(n) >= 2 AND NOT EXISTS (SELECT 1 FROM public.bank_party_habits)
 GROUP BY n, kind, label, ref_id
ON CONFLICT DO NOTHING;

-- ───────── 4. 통장과 이어진 기록 지키기 ─────────
CREATE OR REPLACE FUNCTION public.bank_tied_record_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o jsonb; n jsonb; _k text;
BEGIN
  IF coalesce(current_setting('app.bank_match', true), '') = 'on' OR coalesce(current_setting('app.restoring', true), '') = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '통장 거래와 잇는 것은 통장·자금에서 해 주세요'; END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '통장 거래와 이어진 기록이에요. 통장·자금의 거래 내역에서 그 거래를 먼저 되돌려 주세요'; END IF;
    RETURN OLD;
  END IF;
  IF NEW.bank_transaction_id IS DISTINCT FROM OLD.bank_transaction_id THEN RAISE EXCEPTION '통장 거래와 잇는 것은 통장·자금에서 해 주세요'; END IF;
  IF OLD.bank_transaction_id IS NOT NULL THEN
    o := to_jsonb(OLD); n := to_jsonb(NEW);
    FOREACH _k IN ARRAY TG_ARGV LOOP
      IF (o->_k) IS DISTINCT FROM (n->_k) THEN
        RAISE EXCEPTION '통장 거래와 이어진 기록이라 금액·날짜를 고칠 수 없어요. 통장·자금의 거래 내역에서 그 거래를 먼저 되돌려 주세요';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_bank_tied_guard ON public.loan_events;
CREATE TRIGGER trg_bank_tied_guard BEFORE INSERT OR UPDATE OR DELETE ON public.loan_events FOR EACH ROW EXECUTE FUNCTION public.bank_tied_record_guard('loan_id', 'kind', 'amount', 'event_date');
DROP TRIGGER IF EXISTS trg_bank_tied_guard ON public.yanmar_bills;
CREATE TRIGGER trg_bank_tied_guard BEFORE INSERT OR UPDATE OR DELETE ON public.yanmar_bills FOR EACH ROW EXECUTE FUNCTION public.bank_tied_record_guard('branch', 'amount', 'settled_on');
DROP TRIGGER IF EXISTS trg_bank_tied_guard ON public.customer_advance_refunds;
CREATE TRIGGER trg_bank_tied_guard BEFORE INSERT OR UPDATE OR DELETE ON public.customer_advance_refunds FOR EACH ROW EXECUTE FUNCTION public.bank_tied_record_guard('advance_id', 'amount', 'refunded_on');

-- 통장 입금과 이은 입금 기록이 다른 화면(수리 지우기 등)에서 사라져 입금 확인만 남는 일을 막는다
CREATE OR REPLACE FUNCTION public.finance_payments_bank_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(current_setting('app.bank_match', true), '') <> 'on'
     AND EXISTS (SELECT 1 FROM public.bank_deposits d WHERE d.allocations @> jsonb_build_array(jsonb_build_object('payment_id', OLD.id))) THEN
    RAISE EXCEPTION '통장 입금과 이어진 입금이에요. 미수금 관리 → 입금 확인 「처리됨」에서 그 입금을 먼저 되돌려 주세요';
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS trg_finance_payments_bank_guard ON public.finance_payments;
CREATE TRIGGER trg_finance_payments_bank_guard BEFORE DELETE ON public.finance_payments FOR EACH ROW EXECUTE FUNCTION public.finance_payments_bank_guard();

-- ───────── 5. 맡아 둔 계약금 ─────────
CREATE OR REPLACE FUNCTION public._advance_left(p_id uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.amount - coalesce((SELECT sum(p.amount) FROM public.finance_payments p WHERE p.advance_id = a.id), 0)::bigint
                  - coalesce((SELECT sum(r.amount) FROM public.customer_advance_refunds r WHERE r.advance_id = a.id), 0)::bigint
    FROM public.customer_advances a WHERE a.id = p_id
$$;

CREATE OR REPLACE FUNCTION public.customer_advances_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d date;
BEGIN
  IF TG_OP = 'UPDATE' AND ((to_jsonb(NEW) - ARRAY['customer_id', 'note', 'purpose', 'machine_id', 'company_id', 'bank_deposit_id', 'bank_transaction_id'])
                           = (to_jsonb(OLD) - ARRAY['customer_id', 'note', 'purpose', 'machine_id', 'company_id', 'bank_deposit_id', 'bank_transaction_id'])) THEN
    RETURN NEW;
  END IF;
  FOR _d IN SELECT DISTINCT x FROM unnest(ARRAY[CASE WHEN TG_OP <> 'INSERT' THEN (to_jsonb(OLD)->>TG_ARGV[0])::date END,
                                                CASE WHEN TG_OP <> 'DELETE' THEN (to_jsonb(NEW)->>TG_ARGV[0])::date END]) x WHERE x IS NOT NULL LOOP
    IF public._is_closed_date(_d) THEN PERFORM public._close_refuse(_d, '계약금 기록은'); END IF;
  END LOOP;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
DROP TRIGGER IF EXISTS zz_customer_advances_close_guard ON public.customer_advances;
CREATE TRIGGER zz_customer_advances_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.customer_advances FOR EACH ROW EXECUTE FUNCTION public.customer_advances_close_guard('received_on');
DROP TRIGGER IF EXISTS zz_customer_advance_refunds_close_guard ON public.customer_advance_refunds;
CREATE TRIGGER zz_customer_advance_refunds_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.customer_advance_refunds FOR EACH ROW EXECUTE FUNCTION public.customer_advances_close_guard('refunded_on');

-- 계약금으로 낸 입금은 맡아 둔 돈보다 많을 수 없다 (지우면 저절로 다시 맡아 둔 돈이 된다)
CREATE OR REPLACE FUNCTION public.finance_payments_advance_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _a public.customer_advances; _left bigint;
BEGIN
  IF NEW.advance_id IS NULL THEN
    IF TG_OP = 'UPDATE' AND OLD.advance_id IS NOT NULL THEN RAISE EXCEPTION '맡아 둔 계약금으로 낸 입금이에요. 지운 뒤 다시 적어 주세요'; END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO _a FROM public.customer_advances WHERE id = NEW.advance_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '이 입금에 쓴 계약금 기록이 이미 지워졌어요. 입금을 새로 적어 주세요'; END IF;
  IF NEW.method IS DISTINCT FROM '계약금' OR NEW.is_discount THEN RAISE EXCEPTION '맡아 둔 계약금으로 낸 입금이라 방법을 바꿀 수 없어요. 지운 뒤 다시 적어 주세요'; END IF;
  _left := public._advance_left(_a.id) + CASE WHEN TG_OP = 'UPDATE' AND OLD.advance_id = NEW.advance_id THEN OLD.amount ELSE 0 END;
  IF NEW.amount > _left THEN RAISE EXCEPTION '맡아 둔 계약금(남은 %원)보다 많이 쓸 수 없어요', to_char(_left, 'FM999,999,999,999'); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_finance_payments_advance ON public.finance_payments;
CREATE TRIGGER trg_finance_payments_advance BEFORE INSERT OR UPDATE OF amount, method, is_discount, advance_id ON public.finance_payments FOR EACH ROW EXECUTE FUNCTION public.finance_payments_advance_guard();

CREATE OR REPLACE FUNCTION public._advance_insert(p jsonb, p_force boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _cust uuid := nullif(p->>'customer_id', '')::uuid; _amt bigint := nullif(p->>'amount', '')::bigint; _id uuid; _old record;
  _on date := coalesce(nullif(p->>'received_on', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _purpose text := nullif(left(btrim(coalesce(p->>'purpose', '')), 100), '');
BEGIN
  IF _cust IS NULL OR NOT EXISTS (SELECT 1 FROM public.customers WHERE id = _cust) THEN RAISE EXCEPTION '누구의 계약금인지 골라 주세요'; END IF;
  IF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION '계약금 금액을 적어 주세요'; END IF;
  IF _purpose IS NULL THEN RAISE EXCEPTION '무엇을 위한 계약금인지 적어 주세요 (예: 이앙기 계약금)'; END IF;
  IF _on > (now() AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '받은 날이 오늘보다 뒤예요'; END IF;
  IF _on < public.ledger_switch_date() THEN RAISE EXCEPTION '장부 전환일(%) 전에 받은 돈은 천년경영 기록을 따라요', public.ledger_switch_date(); END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer_advance|' || _cust::text, 0));
  IF NOT coalesce(p_force, false) THEN
    SELECT a.received_on, a.created_by_name INTO _old FROM public.customer_advances a
     WHERE a.customer_id = _cust AND a.amount = _amt AND a.received_on BETWEEN _on - 14 AND _on + 14 LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION '% 에 같은 금액으로 맡아 둔 계약금이 이미 있어요. 같은 돈이면 다시 넣지 마세요', to_char(_old.received_on, 'FMMM"월" FMDD"일"') USING HINT = 'bank_duplicate';
    END IF;
  END IF;
  INSERT INTO public.customer_advances (customer_id, received_on, amount, method, purpose, machine_id, note, company_id, bank_deposit_id, created_by, created_by_name)
  VALUES (_cust, _on, _amt, coalesce(nullif(p->>'method', ''), '현금'), _purpose, nullif(p->>'machine_id', '')::uuid, nullif(left(btrim(coalesce(p->>'note', '')), 200), ''),
          nullif(p->>'company_id', '')::uuid, nullif(p->>'bank_deposit_id', '')::uuid, auth.uid(), public._actor_name(auth.uid())) RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.add_customer_advance(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 계약금을 적을 수 있어요'; END IF;
  RETURN public._advance_insert(p - ARRAY['bank_deposit_id', 'company_id'], coalesce((p->>'force')::boolean, false));
END $$;

-- 맡아 둔 계약금을 미수금 갚는 데 쓴다 (오래된 것부터, 일부만 써도 된다)
CREATE OR REPLACE FUNCTION public.use_customer_advance(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _cust uuid := nullif(p->>'customer_id', '')::uuid; _only uuid := nullif(p->>'advance_id', '')::uuid; _amt bigint := nullif(p->>'amount', '')::bigint;
  _on date := coalesce(nullif(p->>'on', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date); _rest bigint; _take bigint; _a record; _r jsonb; _used jsonb := '[]'::jsonb; _total bigint; _early date;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 계약금을 쓸 수 있어요'; END IF;
  IF _only IS NOT NULL THEN
    SELECT customer_id INTO _cust FROM public.customer_advances WHERE id = _only AND (_cust IS NULL OR customer_id = _cust);
  END IF;
  IF _cust IS NULL THEN RAISE EXCEPTION '맡아 둔 계약금을 찾지 못했어요'; END IF;
  IF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION '쓸 금액을 적어 주세요'; END IF;
  PERFORM 1 FROM public.customer_advances WHERE customer_id = _cust AND (_only IS NULL OR id = _only) ORDER BY id FOR UPDATE;
  SELECT coalesce(sum(public._advance_left(id)) FILTER (WHERE received_on <= _on), 0), min(received_on) FILTER (WHERE received_on > _on) INTO _total, _early
    FROM public.customer_advances WHERE customer_id = _cust AND (_only IS NULL OR id = _only);
  IF _total = 0 AND _early IS NOT NULL THEN RAISE EXCEPTION '계약금을 받은 날(%)보다 앞선 날에는 쓸 수 없어요', _early; END IF;
  -- 화면이 보고 있던 남은 돈과 다르면 그사이 누가 썼거나 두 번 눌린 것이다
  IF nullif(p->>'expect_left', '')::bigint <> _total THEN RAISE EXCEPTION '그사이 맡아 둔 계약금이 바뀌었어요(지금 %원). 다시 확인하고 눌러 주세요', to_char(_total, 'FM999,999,999,999') USING HINT = 'advance_changed'; END IF;
  IF _amt > _total THEN RAISE EXCEPTION '맡아 둔 계약금(남은 %원)보다 많이 쓸 수 없어요', to_char(_total, 'FM999,999,999,999'); END IF;
  _rest := _amt;
  FOR _a IN SELECT id, purpose, public._advance_left(id) AS remain FROM public.customer_advances
             WHERE customer_id = _cust AND (_only IS NULL OR id = _only) AND received_on <= _on ORDER BY received_on, created_at LOOP
    EXIT WHEN _rest <= 0;
    _take := least(_rest, _a.remain);
    CONTINUE WHEN _take <= 0;
    _r := public.record_customer_payment(jsonb_build_object('customer_id', _cust, 'amount', _take, 'paid_date', _on, 'method', '계약금',
            'note', left(concat_ws(' · ', '맡아 둔 계약금', _a.purpose, nullif(btrim(coalesce(p->>'note', '')), '')), 200)));
    UPDATE public.finance_payments SET advance_id = _a.id WHERE batch_id = (_r->>'batch_id')::uuid;
    _used := _used || jsonb_build_object('advance_id', _a.id, 'batch_id', _r->>'batch_id', 'amount', _take);
    _rest := _rest - _take;
  END LOOP;
  RETURN jsonb_build_object('used', _used, 'amount', _amt, 'left', _total - _amt, 'remaining', _r->'remaining', 'batch_id', _r->>'batch_id');
END $$;

CREATE OR REPLACE FUNCTION public._advance_refund(p_advance uuid, p_amount bigint, p_on date, p_method text, p_note text, p_tx uuid, p_force boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _a public.customer_advances; _left bigint; _id uuid;
BEGIN
  SELECT * INTO _a FROM public.customer_advances WHERE id = p_advance FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '맡아 둔 계약금을 찾지 못했어요'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION '돌려준 금액을 적어 주세요'; END IF;
  IF p_on < _a.received_on THEN RAISE EXCEPTION '계약금을 받은 날(%)보다 앞선 날이에요', _a.received_on; END IF;
  _left := public._advance_left(_a.id);
  IF p_amount > _left THEN RAISE EXCEPTION '맡아 둔 계약금(남은 %원)보다 많이 돌려줄 수 없어요', to_char(_left, 'FM999,999,999,999'); END IF;
  IF NOT coalesce(p_force, false) AND EXISTS (SELECT 1 FROM public.customer_advance_refunds r WHERE r.advance_id = _a.id AND r.amount = p_amount
        AND r.refunded_on BETWEEN p_on - 14 AND p_on + 14 AND r.bank_transaction_id IS NULL) THEN
    RAISE EXCEPTION '같은 금액을 이미 돌려준 것으로 적어 뒀어요. 같은 돈이면 그 기록을 골라 주세요' USING HINT = 'bank_duplicate';
  END IF;
  INSERT INTO public.customer_advance_refunds (advance_id, amount, refunded_on, method, note, bank_transaction_id, created_by, created_by_name)
  VALUES (_a.id, p_amount, p_on, p_method, nullif(left(btrim(coalesce(p_note, '')), 200), ''), p_tx, auth.uid(), public._actor_name(auth.uid())) RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.refund_customer_advance(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _on date := coalesce(nullif(p->>'on', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 계약금을 돌려줄 수 있어요'; END IF;
  IF _on > (now() AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '돌려준 날이 오늘보다 뒤예요'; END IF;
  RETURN public._advance_refund(nullif(p->>'advance_id', '')::uuid, nullif(p->>'amount', '')::bigint, _on, coalesce(nullif(p->>'method', ''), '현금'), p->>'note', NULL, coalesce((p->>'force')::boolean, false));
END $$;

CREATE OR REPLACE FUNCTION public.undo_advance_refund(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 되돌릴 수 있어요'; END IF;
  DELETE FROM public.customer_advance_refunds WHERE id = p_id; -- 통장 출금과 이은 것은 트리거가 막는다
  IF NOT FOUND THEN RAISE EXCEPTION '이미 되돌린 기록이에요'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.delete_customer_advance(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _a public.customer_advances;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 지울 수 있어요'; END IF;
  SELECT * INTO _a FROM public.customer_advances WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지운 계약금이에요'; END IF;
  IF _a.bank_deposit_id IS NOT NULL THEN RAISE EXCEPTION '통장 입금으로 받은 계약금이에요. 미수금 관리 → 입금 확인 「처리됨」에서 그 입금을 되돌려 주세요'; END IF;
  IF public._advance_left(p_id) <> _a.amount THEN RAISE EXCEPTION '이미 쓰거나 돌려준 계약금이에요. 쓴 것·돌려준 것을 먼저 되돌려 주세요'; END IF;
  DELETE FROM public.customer_advances WHERE id = p_id;
END $$;

-- 한 고객의 계약금(고객 화면) 또는 남아 있는 계약금 모두(미수금 관리)
CREATE OR REPLACE FUNCTION public.customer_advance_list(p_customer uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'customer_id', a.customer_id, 'customer', c.name, 'received_on', a.received_on, 'amount', a.amount, 'left', x.remain,
      'method', a.method, 'purpose', a.purpose, 'machine_id', a.machine_id, 'machine', m.model_name, 'note', a.note, 'bank', a.bank_deposit_id IS NOT NULL, 'by', a.created_by_name,
      'moves', coalesce((SELECT jsonb_agg(j ORDER BY j->>'on', j->>'at') FROM (
          SELECT jsonb_build_object('type', 'use', 'id', (array_agg(p.id))[1], 'on', max(p.paid_date), 'at', min(p.created_at), 'amount', sum(p.amount), 'note', NULL) j
            FROM public.finance_payments p WHERE p.advance_id = a.id GROUP BY coalesce(p.batch_id, p.id)
          UNION ALL SELECT jsonb_build_object('type', 'refund', 'id', r.id, 'on', r.refunded_on, 'at', r.created_at, 'amount', r.amount, 'note', r.note, 'method', r.method, 'bank', r.bank_transaction_id IS NOT NULL)
            FROM public.customer_advance_refunds r WHERE r.advance_id = a.id) q), '[]'::jsonb)) ORDER BY (x.remain > 0) DESC, a.received_on DESC, a.created_at DESC)
    FROM public.customer_advances a JOIN public.customers c ON c.id = a.customer_id LEFT JOIN public.machines m ON m.id = a.machine_id
    CROSS JOIN LATERAL (SELECT public._advance_left(a.id) AS remain) x
   WHERE CASE WHEN p_customer IS NULL THEN x.remain > 0 ELSE a.customer_id = p_customer END), '[]'::jsonb);
END $$;

-- 기계 판매와 계약금 쓰기를 한 번에 (하나라도 안 되면 둘 다 안 한다)
CREATE OR REPLACE FUNCTION public.sell_machine_with_advance(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r jsonb; _amt bigint := nullif(p#>>'{advance,amount}', '')::bigint; _buyer uuid;
BEGIN
  _r := public.sell_machine(p - 'advance');
  IF coalesce(_amt, 0) > 0 THEN
    _buyer := nullif(_r->>'buyer_customer_id', '')::uuid;
    IF _buyer IS NULL THEN RAISE EXCEPTION '계약금은 구매자를 고객으로 골라야 쓸 수 있어요'; END IF;
    _r := _r || jsonb_build_object('advance', public.use_customer_advance(jsonb_build_object('customer_id', _buyer, 'amount', _amt, 'on', p->>'sale_date', 'note', '기계 판매')));
  END IF;
  RETURN _r;
END $$;

-- ───────── 6. 급여·세금 쪽에서 「낼 것」을 알려 주는 자리 ─────────
-- 원천마다 _bank_targets_<key>() 와 _bank_target_apply_<key>(ref, tx, 금액, 되돌리기) 를 만들고 bank_target_sources 에 한 줄 넣으면 여기서 부른다.
CREATE OR REPLACE FUNCTION public._bank_targets()
RETURNS TABLE (source text, ref_id uuid, kind text, title text, amount bigint, due_on date, company_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _k text;
BEGIN
  FOR _k IN SELECT s.key FROM public.bank_target_sources s WHERE s.active ORDER BY s.key LOOP
    CONTINUE WHEN to_regprocedure(format('public.%I()', '_bank_targets_' || _k)) IS NULL
               OR to_regprocedure(format('public.%I(uuid,uuid,bigint,boolean)', '_bank_target_apply_' || _k)) IS NULL;
    RETURN QUERY EXECUTE format('SELECT %L::text, x.ref_id, x.kind, x.title, x.amount, x.due_on, x.company_id FROM public.%I() x', _k, '_bank_targets_' || _k);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public._bank_target_apply(p_source text, p_ref uuid, p_tx uuid, p_amount bigint, p_undo boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_source !~ '^[a-z][a-z0-9_]{1,30}$' OR to_regprocedure(format('public.%I(uuid,uuid,bigint,boolean)', '_bank_target_apply_' || p_source)) IS NULL THEN
    RAISE EXCEPTION '이어 줄 곳을 찾지 못했어요. 화면을 새로 고친 뒤 다시 골라 주세요';
  END IF;
  EXECUTE format('SELECT public.%I($1, $2, $3, $4)', '_bank_target_apply_' || p_source) USING p_ref, p_tx, p_amount, p_undo;
END $$;

-- 통장 줄의 종류 이름: payroll 은 월급, 나머지(급여 원천세·보험 납부, 세금)는 세금·보험
CREATE OR REPLACE FUNCTION public._bank_target_kind(p_kind text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT CASE WHEN p_kind = 'payroll' THEN 'payroll' ELSE 'tax' END $$;

-- 어음에 남은 돈 (이미 결제 표시했어도 센다)
CREATE OR REPLACE FUNCTION public._yanmar_bill_left(p_id uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (b.amount - coalesce((SELECT sum(x.amount) FROM public.yanmar_bill_payments x WHERE x.bill_id = b.id), 0)
                   - coalesce((SELECT sum(x.amount) FROM public.yanmar_bills x WHERE x.parent_bill_id = b.id), 0))::bigint
    FROM public.yanmar_bills b WHERE b.id = p_id
$$;

-- 같은 거래처의 가까운 매입·지출 (±31일): 새 지출을 만들기 전에 「혹시 이 매입 값인가요?」
CREATE OR REPLACE FUNCTION public._bank_near(p_on date, p_norm text, p_amount bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH v AS (
    SELECT v.id FROM public.vendors v WHERE length(p_norm) >= 2 AND public._bank_norm_name(v.name) = p_norm
    UNION SELECT a.vendor_id FROM public.counterparty_aliases a WHERE a.alias_norm = p_norm AND a.vendor_id IS NOT NULL)
  SELECT coalesce(jsonb_agg(j ORDER BY same DESC, dist) FILTER (WHERE rn <= 5), '[]'::jsonb) FROM (
    SELECT j, same, dist, row_number() OVER (ORDER BY same DESC, dist) rn FROM (
      SELECT jsonb_build_object('type', 'purchase', 'id', p.id, 'vendor_id', p.vendor_id, 'vendor', x.name, 'date', p.purchase_date, 'amount', p.total_amount, 'method', p.payment_method,
               'same', p.total_amount = p_amount,
               'expense_ids', coalesce((SELECT jsonb_agg(e.id) FROM public.expenses e WHERE p.expense_group IS NOT NULL AND e.receipt_group::text = p.expense_group AND e.bank_transaction_id IS NULL), '[]'::jsonb)) j,
             p.total_amount = p_amount same, abs(p.purchase_date - p_on) dist
        FROM public.purchases p JOIN v ON v.id = p.vendor_id JOIN public.vendors x ON x.id = p.vendor_id
       WHERE p.purchase_date BETWEEN p_on - 31 AND p_on + 31 AND NOT coalesce(p.is_return, false) AND coalesce(p.payment_method, '') NOT IN ('현금', '카드')
      UNION ALL
      SELECT jsonb_build_object('type', 'expense', 'id', (array_agg(e.id))[1], 'vendor', max(e.vendor), 'date', max(e.expense_date), 'amount', sum(e.amount), 'method', max(e.payment_method),
               'same', sum(e.amount) = p_amount, 'expense_ids', jsonb_agg(e.id), 'category', max(e.category)), sum(e.amount) = p_amount, min(abs(e.expense_date - p_on))
        FROM public.expenses e
       WHERE length(p_norm) >= 2 AND e.bank_transaction_id IS NULL AND e.expense_date BETWEEN p_on - 31 AND p_on + 31 AND public._bank_norm_name(e.vendor) = p_norm
         AND coalesce(e.payment_method, '') NOT IN ('현금', '카드', '외상', '어음')
         AND NOT EXISTS (SELECT 1 FROM public.purchases q WHERE q.expense_group IS NOT NULL AND q.expense_group = e.receipt_group::text)
       GROUP BY coalesce(e.receipt_group, e.id) HAVING sum(e.amount) = p_amount) a) b
$$;

CREATE OR REPLACE FUNCTION public.bank_near_records(p_tx uuid, p_name text, p_amount bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.bank_transactions;
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  SELECT * INTO _t FROM public.bank_transactions WHERE id = p_tx;
  IF NOT FOUND THEN RETURN '[]'::jsonb; END IF;
  RETURN public._bank_near(_t.tx_date, public._bank_norm_name(p_name), coalesce(p_amount, _t.amount));
END $$;

-- ───────── 7. 나간 돈 정리 (여러 종류로 나누기) ─────────
CREATE OR REPLACE FUNCTION public._bank_out_row(_t public.bank_transactions, _r jsonb, _force boolean, _group uuid, _note text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _kind text := _r->>'kind'; _amt bigint := nullif(_r->>'amount', '')::bigint; _id uuid; _x record; _sum bigint := 0; _vat bigint; _made boolean := true;
  _label text := nullif(left(btrim(coalesce(_r->>'label', '')), 40), ''); _period text := nullif(_r->>'period', ''); _n text := nullif(left(btrim(coalesce(_r->>'note', '')), 200), '');
  _loan uuid := nullif(_r->>'loan_id', '')::uuid; _ref uuid := nullif(_r->>'target_ref', '')::uuid; _src text := nullif(_r->>'target_source', '');
  _acc text := public._bank_account_label(_t.bank_account_id); _vendor text; _norm text;
  _ek text := CASE _kind WHEN 'loan_interest' THEN '이자' ELSE '상환' END;
BEGIN
  -- 이미 적어 둔 기록과 잇기
  IF _kind = 'vendor' AND nullif(_r->>'payment_id', '') IS NOT NULL THEN
    SELECT * INTO _x FROM public.vendor_payments WHERE id = (_r->>'payment_id')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '적어 둔 출금을 찾지 못했어요'; END IF;
    IF _x.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '이미 다른 통장 거래와 이어진 출금이에요'; END IF;
    IF _x.amount <= 0 THEN RAISE EXCEPTION '출금 금액을 확인해 주세요'; END IF;
    PERFORM public._bank_open_check(_x.paid_date);
    UPDATE public.vendor_payments SET bank_account_id = _t.bank_account_id, bank_transaction_id = _t.id WHERE id = _x.id;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, vendor_id, vendor_payment_id, created_record, cross_company)
    VALUES (_t.id, 'vendor', _x.amount, _x.vendor_id, _x.id, false, public._bank_is_cross(_t.bank_account_id, 'vendor', _x.vendor_id));
    RETURN _x.amount;
  END IF;
  IF _kind = 'expense' AND jsonb_array_length(coalesce(_r->'expense_ids', '[]'::jsonb)) > 0 THEN
    FOR _id IN SELECT x::uuid FROM jsonb_array_elements_text(_r->'expense_ids') x LOOP
      SELECT * INTO _x FROM public.expenses WHERE id = _id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '적어 둔 지출을 찾지 못했어요'; END IF;
      IF _x.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '이미 다른 통장 거래와 이어진 지출이에요'; END IF;
      PERFORM public._bank_open_check(_x.expense_date);
      UPDATE public.expenses SET bank_account_id = _t.bank_account_id, bank_transaction_id = _t.id WHERE id = _id;
      IF round(_x.amount) > 0 THEN
        INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, expense_id, created_record) VALUES (_t.id, 'expense', round(_x.amount)::bigint, _id, false);
      END IF;
      _sum := _sum + round(_x.amount)::bigint;
    END LOOP;
    RETURN _sum;
  END IF;

  IF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION '금액을 확인해 주세요'; END IF;
  IF _period IS NOT NULL AND _period !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION '몇 월분인지 확인해 주세요'; END IF;
  -- 예전에는 갈 곳이 없어 「지출」로 적던 돈이다. 이미 지출로 적었으면 두 번 잡힌다
  IF NOT _force AND _kind IN ('payroll', 'tax', 'loan_principal', 'loan_interest', 'bill', 'owner', 'deposit')
     AND EXISTS (SELECT 1 FROM public.expenses x WHERE x.bank_transaction_id IS NULL AND x.payment_method = '계좌이체' AND x.expense_date BETWEEN _t.tx_date - 7 AND _t.tx_date + 7
                  GROUP BY coalesce(x.receipt_group, x.id) HAVING sum(x.amount) = _amt) THEN
    RAISE EXCEPTION '같은 금액을 지출에 계좌이체로 이미 적어 둔 것이 있어요. 같은 돈이면 「지출」에서 그 기록과 이어 주세요' USING HINT = 'bank_duplicate';
  END IF;

  CASE _kind
  WHEN 'vendor' THEN
    _id := nullif(_r->>'vendor_id', '')::uuid;
    IF _id IS NULL OR NOT EXISTS (SELECT 1 FROM public.vendors WHERE id = _id) THEN RAISE EXCEPTION '거래처를 골라 주세요'; END IF;
    IF NOT _force AND EXISTS (SELECT 1 FROM public.vendor_payments x WHERE x.vendor_id = _id AND x.amount = _amt AND x.bank_transaction_id IS NULL AND x.paid_date BETWEEN _t.tx_date - 7 AND _t.tx_date + 7) THEN
      RAISE EXCEPTION '같은 거래처에 같은 금액으로 이미 적어 둔 출금이 있어요. 그 기록과 이어 주세요' USING HINT = 'bank_duplicate';
    END IF;
    IF NOT _force AND EXISTS (SELECT 1 FROM public.purchases x WHERE x.vendor_id = _id AND x.total_amount = _amt AND x.payment_method = '계좌이체' AND NOT x.is_return AND x.purchase_date BETWEEN _t.tx_date - 7 AND _t.tx_date + 7) THEN
      RAISE EXCEPTION '매입할 때 「계좌이체」로 이미 낸 것으로 적은 매입이 있어요. 「이미 적은 지출」과 이어 주세요' USING HINT = 'bank_duplicate';
    END IF;
    INSERT INTO public.vendor_payments (vendor_id, paid_date, amount, method, bank_account, notes, created_by, bank_account_id, bank_transaction_id)
    VALUES (_id, _t.tx_date, _amt, '계좌이체', _acc, left(concat_ws(' · ', '계좌 출금 매칭', _t.counterparty, coalesce(_n, _note)), 200), auth.uid(), _t.bank_account_id, _t.id) RETURNING id INTO _ref;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, vendor_id, vendor_payment_id, created_record, cross_company)
    VALUES (_t.id, 'vendor', _amt, _id, _ref, true, public._bank_is_cross(_t.bank_account_id, 'vendor', _id));

  WHEN 'expense' THEN
    _vat := nullif(_r->>'vat', '')::bigint;
    IF _vat < 0 OR _vat >= _amt THEN RAISE EXCEPTION '부가세를 확인해 주세요'; END IF;
    IF nullif(btrim(coalesce(_r->>'category', '')), '') IS NULL THEN RAISE EXCEPTION '지출 분류를 골라 주세요'; END IF;
    _vendor := nullif(left(btrim(coalesce(_r->>'vendor', _t.counterparty, '')), 100), ''); _norm := public._bank_norm_name(_vendor);
    IF NOT _force AND EXISTS (SELECT 1 FROM public.expenses x WHERE x.bank_transaction_id IS NULL AND x.payment_method = '계좌이체' AND x.expense_date BETWEEN _t.tx_date - 7 AND _t.tx_date + 7
                               GROUP BY coalesce(x.receipt_group, x.id) HAVING sum(x.amount) = _amt) THEN
      RAISE EXCEPTION '같은 금액을 계좌이체로 이미 적어 둔 지출이 있어요. 그 지출과 이어 주세요' USING HINT = 'bank_duplicate';
    END IF;
    IF NOT _force AND EXISTS (SELECT 1 FROM jsonb_array_elements(public._bank_near(_t.tx_date, _norm, _amt)) j WHERE (j->>'same')::boolean) THEN
      RAISE EXCEPTION '같은 거래처에서 같은 금액의 매입·지출이 한 달 안에 있어요. 그 값을 낸 거면 그 기록을 골라 주세요' USING HINT = 'bank_duplicate';
    END IF;
    INSERT INTO public.expenses (expense_date, vendor, category, description, amount, vat, payment_method, branch, notes, source, receipt_group, created_by, bank_account_id, bank_transaction_id)
    VALUES (_t.tx_date, _vendor, btrim(_r->>'category'), coalesce(nullif(left(btrim(coalesce(_r->>'description', '')), 200), ''), _t.counterparty, '통장 출금'), _amt, _vat, '계좌이체', nullif(_r->>'branch', ''),
            _n, 'bank', _group, auth.uid(), _t.bank_account_id, _t.id) RETURNING id INTO _id;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, expense_id, created_record) VALUES (_t.id, 'expense', _amt, _id, true);

  WHEN 'card_settlement' THEN
    _id := nullif(_r->>'card_id', '')::uuid;
    IF _id IS NULL OR NOT EXISTS (SELECT 1 FROM public.company_cards WHERE id = _id) THEN RAISE EXCEPTION '어느 카드 대금인지 골라 주세요'; END IF;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, card_id) VALUES (_t.id, 'card_settlement', _amt, _id);

  WHEN 'payroll', 'tax' THEN
    IF _ref IS NOT NULL THEN
      SELECT * INTO _x FROM public._bank_targets() x WHERE x.source = _src AND x.ref_id = _ref;
      IF NOT FOUND THEN RAISE EXCEPTION '이미 냈거나 없어진 항목이에요. 화면을 새로 고친 뒤 다시 골라 주세요'; END IF;
      IF public._bank_target_kind(_x.kind) <> _kind THEN RAISE EXCEPTION '종류가 달라요. 다시 골라 주세요'; END IF;
      IF _amt > _x.amount THEN RAISE EXCEPTION '낼 금액보다 많아요. 금액을 확인해 주세요'; END IF;
      IF _kind = 'tax' THEN _label := coalesce(_label, left(_x.title, 40)); END IF;
      PERFORM public._bank_target_apply(_src, _ref, _t.id, _amt, false);
    ELSIF _kind = 'tax' AND _label IS NULL THEN
      RAISE EXCEPTION '무슨 세금·보험료인지 골라 주세요';
    ELSIF NOT _force AND _period IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.bank_tx_allocations a JOIN public.bank_transactions o ON o.id = a.transaction_id
       WHERE a.transaction_id <> _t.id AND a.kind = _kind AND a.period = _period AND a.amount = _amt AND a.label IS NOT DISTINCT FROM _label
         AND (_kind = 'tax' OR public._bank_norm_name(o.counterparty) = public._bank_norm_name(_t.counterparty))) THEN
      RAISE EXCEPTION '% 같은 금액을 이미 낸 것으로 정리했어요. 두 번 낸 게 맞는지 확인해 주세요', concat_ws(' ', to_char((_period || '-01')::date, 'FMMM"월분"'), coalesce(_label, '월급')) USING HINT = 'bank_duplicate';
    END IF;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, label, period, note, target_source, target_ref, created_record)
    VALUES (_t.id, _kind, _amt, CASE WHEN _kind = 'tax' THEN _label END, _period, _n, CASE WHEN _ref IS NOT NULL THEN _src END, _ref, false);

  WHEN 'loan_principal', 'loan_interest' THEN
    IF nullif(_r->>'loan_event_id', '') IS NOT NULL THEN
      SELECT * INTO _x FROM public.loan_events WHERE id = (_r->>'loan_event_id')::uuid FOR UPDATE;
      IF NOT FOUND OR _x.kind <> _ek THEN RAISE EXCEPTION '적어 둔 대출 기록을 찾지 못했어요'; END IF;
      IF _x.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '이미 다른 통장 거래와 이어진 대출 기록이에요'; END IF;
      IF _x.amount <> _amt THEN RAISE EXCEPTION '적어 둔 대출 기록과 금액이 달라요'; END IF;
      _loan := _x.loan_id; _id := _x.id; _made := false;
    ELSIF _loan IS NOT NULL THEN
      IF NOT _force AND EXISTS (SELECT 1 FROM public.loan_events e WHERE e.loan_id = _loan AND e.kind = _ek
                                   AND e.amount = _amt AND e.event_date BETWEEN _t.tx_date - 7 AND _t.tx_date + 7 AND e.bank_transaction_id IS NULL) THEN
        RAISE EXCEPTION '이 대출에 같은 금액을 이미 적어 뒀어요. 그 기록과 이어 주세요' USING HINT = 'bank_duplicate';
      END IF;
      _id := public.add_loan_event(jsonb_build_object('loan_id', _loan, 'kind', _ek, 'event_date', _t.tx_date, 'amount', _amt, 'memo', coalesce(_n, '통장 출금')));
    END IF;
    IF _id IS NOT NULL THEN UPDATE public.loan_events SET bank_transaction_id = _t.id WHERE id = _id; END IF;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, note, loan_id, loan_event_id, created_record) VALUES (_t.id, _kind, _amt, _n, _loan, _id, _id IS NOT NULL AND _made);

  WHEN 'bill' THEN
    _id := nullif(_r->>'bill_id', '')::uuid; _made := false;
    IF _id IS NOT NULL THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('yanmar_bills|' || (SELECT b.branch FROM public.yanmar_bills b WHERE b.id = _id), 0));
      SELECT * INTO _x FROM public.yanmar_bills WHERE id = _id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '어음을 찾지 못했어요'; END IF;
      IF _x.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '이미 다른 통장 출금으로 갚은 어음이에요'; END IF;
      IF public._yanmar_bill_left(_id) <> _amt THEN RAISE EXCEPTION '이 어음에 남은 돈과 금액이 달라요. 어음 하나에 맞춰 금액을 나눠 주세요'; END IF;
      _made := _x.settled_on IS NULL; -- 이미 손으로 결제 표시한 어음이면 잇기만 한다
      UPDATE public.yanmar_bills SET bank_transaction_id = _t.id, settled_on = coalesce(settled_on, _t.tx_date), settled_note = CASE WHEN _made THEN '통장 출금으로 갚음' ELSE settled_note END WHERE id = _id;
    ELSIF _n IS NULL THEN
      RAISE EXCEPTION '어느 어음인지 고르거나, 모르면 메모를 적어 주세요';
    END IF;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, note, bill_id, created_record) VALUES (_t.id, 'bill', _amt, _n, _id, _made);

  WHEN 'advance' THEN
    IF nullif(_r->>'refund_id', '') IS NOT NULL THEN
      SELECT * INTO _x FROM public.customer_advance_refunds WHERE id = (_r->>'refund_id')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '돌려준 기록을 찾지 못했어요'; END IF;
      IF _x.bank_transaction_id IS NOT NULL THEN RAISE EXCEPTION '이미 다른 통장 출금과 이어진 기록이에요'; END IF;
      IF _x.amount <> _amt THEN RAISE EXCEPTION '적어 둔 금액과 달라요'; END IF;
      UPDATE public.customer_advance_refunds SET bank_transaction_id = _t.id WHERE id = _x.id;
      _id := _x.id; _ref := _x.advance_id; _made := false;
    ELSE
      _ref := nullif(_r->>'advance_id', '')::uuid;
      IF _ref IS NULL THEN RAISE EXCEPTION '누구의 계약금을 돌려줬는지 골라 주세요'; END IF;
      _id := public._advance_refund(_ref, _amt, _t.tx_date, '계좌이체', coalesce(_n, '통장에서 돌려줌'), _t.id, _force);
    END IF;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, note, customer_id, advance_id, refund_id, created_record)
    SELECT _t.id, 'advance', _amt, _n, a.customer_id, a.id, _id, _made FROM public.customer_advances a WHERE a.id = _ref;

  WHEN 'owner', 'deposit', 'other' THEN
    IF length(coalesce(_n, '')) < 2 THEN
      RAISE EXCEPTION '%', CASE _kind WHEN 'owner' THEN '대표가 가져간 돈은 무엇 때문인지 적어 주세요 (세무사가 물어봐요)' WHEN 'deposit' THEN '무슨 보증금인지 적어 주세요' ELSE '무슨 돈인지 적어 주세요' END;
    END IF;
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, note) VALUES (_t.id, _kind, _amt, _n);
  ELSE
    RAISE EXCEPTION '어떤 돈인지 골라 주세요';
  END CASE;
  RETURN _amt;
END $$;

-- p {tx_id, note, force, rows: [{kind, amount, …}]}
CREATE OR REPLACE FUNCTION public.approve_bank_outflow_mix(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _t public.bank_transactions := public._bank_take_outflow((p->>'tx_id')::uuid);
  _r jsonb; _sum bigint := 0; _group uuid := gen_random_uuid(); _kinds text[]; _v uuid; _card uuid; _type text;
  _rows jsonb := coalesce(p->'rows', '[]'::jsonb); _note text := nullif(btrim(coalesce(p->>'note', '')), '');
BEGIN
  IF jsonb_typeof(_rows) <> 'array' OR jsonb_array_length(_rows) = 0 THEN RAISE EXCEPTION '어떤 돈인지 골라 주세요'; END IF;
  IF jsonb_array_length(_rows) > 30 THEN RAISE EXCEPTION '한 번에 30줄까지 나눌 수 있어요'; END IF;
  PERFORM set_config('app.bank_match', 'on', true);
  FOR _r IN SELECT * FROM jsonb_array_elements(_rows) LOOP
    _sum := _sum + public._bank_out_row(_t, _r, coalesce((p->>'force')::boolean, false), _group, _note);
  END LOOP;
  IF _sum <> _t.amount THEN RAISE EXCEPTION '나눈 금액 합계(%원)가 출금액(%원)과 달라요', to_char(_sum, 'FM999,999,999,999'), to_char(_t.amount, 'FM999,999,999,999'); END IF;
  SELECT array_agg(DISTINCT a.kind), CASE WHEN count(*) = 1 THEN (array_agg(a.vendor_id))[1] END, CASE WHEN count(*) = 1 THEN (array_agg(a.card_id))[1] END
    INTO _kinds, _v, _card FROM public.bank_tx_allocations a WHERE a.transaction_id = _t.id;
  _type := CASE WHEN _kinds = ARRAY['vendor'] THEN 'vendor' WHEN _kinds = ARRAY['expense'] THEN 'expense' WHEN _kinds = ARRAY['card_settlement'] AND _card IS NOT NULL THEN 'card_settlement' ELSE 'other_out' END;
  IF _type = 'vendor' THEN PERFORM public._bank_learn_alias(_t.counterparty, NULL, _v, 1); END IF;
  PERFORM public._bank_close_outflow(_t.id, _type, _note, _card);
  PERFORM set_config('app.bank_match', '', true);
  RETURN jsonb_build_object('id', _t.id, 'kinds', to_jsonb(_kinds));
END $$;

CREATE OR REPLACE FUNCTION public.revert_bank_outflow(p_tx uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _t public.bank_transactions; _a public.bank_tx_allocations; _ids uuid[]; _d date; _v uuid; _skip text := coalesce(current_setting('app.trash_skip', true), '');
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '출금을 정리할 권한이 없어요'; END IF;
  SELECT * INTO _t FROM public.bank_transactions WHERE id = p_tx FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '통장 거래를 찾지 못했어요'; END IF;
  IF _t.match_status = 'pending' THEN RAISE EXCEPTION '아직 정리하지 않은 거래예요'; END IF;
  IF _t.match_kinds @> ARRAY['payroll'] AND _t.decided_by IS DISTINCT FROM auth.uid() AND NOT public._bank_sees_payroll() THEN
    RAISE EXCEPTION '월급으로 정리한 출금이에요. 정리한 사람이나 급여를 보는 사람이 되돌릴 수 있어요';
  END IF;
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
  -- 급여·세금 쪽 표시를 먼저 푼다
  FOR _a IN SELECT * FROM public.bank_tx_allocations WHERE transaction_id = _t.id AND target_ref IS NOT NULL LOOP
    PERFORM public._bank_target_apply(_a.target_source, _a.target_ref, _t.id, _a.amount, true);
  END LOOP;
  FOR _a IN SELECT * FROM public.bank_tx_allocations WHERE transaction_id = _t.id AND created_record LOOP
    DELETE FROM public.vendor_payments WHERE id = _a.vendor_payment_id;
    DELETE FROM public.expenses WHERE id = _a.expense_id;
    DELETE FROM public.loan_events WHERE id = _a.loan_event_id;
    DELETE FROM public.customer_advance_refunds WHERE id = _a.refund_id;
    UPDATE public.yanmar_bills SET settled_on = NULL, settled_note = NULL WHERE id = _a.bill_id;
  END LOOP;
  UPDATE public.vendor_payments SET bank_account_id = NULL, bank_transaction_id = NULL WHERE bank_transaction_id = _t.id;
  UPDATE public.expenses SET bank_account_id = NULL, bank_transaction_id = NULL WHERE bank_transaction_id = _t.id;
  UPDATE public.loan_events SET bank_transaction_id = NULL WHERE bank_transaction_id = _t.id;
  UPDATE public.yanmar_bills SET bank_transaction_id = NULL WHERE bank_transaction_id = _t.id;
  UPDATE public.customer_advance_refunds SET bank_transaction_id = NULL WHERE bank_transaction_id = _t.id;
  DELETE FROM public.bank_tx_allocations WHERE transaction_id = _t.id;
  UPDATE public.bank_transactions SET match_status = 'pending', match_type = NULL, pair_tx_id = NULL, to_account_id = NULL, inter_company = false, cross_company = false,
    card_id = NULL, note = NULL, decided_by = NULL, decided_by_name = NULL, decided_at = NULL WHERE id = ANY (_ids);
  UPDATE public.bank_deposits SET status = 'pending', note = NULL, decided_by = NULL, decided_at = NULL WHERE bank_transaction_id = ANY (_ids);
  PERFORM set_config('app.bank_match', '', true);
  PERFORM set_config('app.trash_skip', _skip, true);
END $function$;

-- 화면 준비물: 거래처·카드·배운 이름·규칙 + 대출·지난번 정리·할 수 있는 일
CREATE OR REPLACE FUNCTION public.bank_outflow_options()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _pay boolean; _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  _pay := public._bank_sees_payroll();
  RETURN jsonb_build_object(
    'vendors', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'balance', coalesce(b.balance, 0),
        'holders', to_jsonb(ARRAY(SELECT va.account_holder FROM public.vendor_bank_accounts va WHERE va.vendor_id = v.id))) ORDER BY v.name)
      FROM public.vendors v LEFT JOIN public.vendor_balances() b ON b.vendor_id = v.id), '[]'::jsonb),
    'cards', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'issuer', c.issuer, 'last4', c.last4) ORDER BY c.name) FROM public.company_cards c WHERE c.is_active), '[]'::jsonb),
    'aliases', coalesce((SELECT jsonb_agg(jsonb_build_object('alias_norm', x.alias_norm, 'vendor_id', x.vendor_id, 'hits', x.hits)) FROM public.counterparty_aliases x WHERE x.vendor_id IS NOT NULL), '[]'::jsonb),
    'rules', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'keyword', r.keyword, 'category', r.category) ORDER BY r.keyword) FROM public.bank_category_rules r), '[]'::jsonb),
    'loans', coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'name', coalesce(l.nickname, l.loan_kind), 'lender', l.lender, 'balance', l.balance, 'pay_account_id', l.pay_account_id,
        'interest_day', l.interest_day, 'monthly', round(l.balance * coalesce((SELECT e.applied_rate FROM public.loan_events e WHERE e.loan_id = l.id AND e.kind = '금리변경' AND e.event_date <= _today
              ORDER BY e.event_date DESC, e.created_at DESC LIMIT 1), 0) / 1200)) ORDER BY l.lender, l.start_date) FROM public.loans l WHERE l.status = 'active'), '[]'::jsonb),
    -- 월급으로 기억한 이름은, 급여 권한이 없으면 지금 정리할 줄에 이미 보이는 이름만
    'habits', coalesce((SELECT jsonb_agg(jsonb_build_object('n', h.name_norm, 'kind', h.kind, 'label', nullif(h.label, ''), 'ref', h.ref_id, 'branch', h.branch, 'hits', h.hits) ORDER BY h.hits DESC, h.last_used_at DESC)
      FROM public.bank_party_habits h WHERE h.direction = 'out' AND (h.kind <> 'payroll' OR _pay OR h.name_norm IN (
        SELECT public._bank_party_norm(t.counterparty, t.description, t.memo) FROM public.bank_transactions t WHERE t.direction = 'out' AND t.match_status = 'pending'))), '[]'::jsonb),
    'can', jsonb_build_object('payroll', _pay, 'bills', public._can_view_accounting()));
END $function$;

CREATE OR REPLACE FUNCTION public.bank_outflow_candidates(p_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  RETURN coalesce((WITH tg AS MATERIALIZED (SELECT * FROM public._bank_targets()),
    bl AS MATERIALIZED (SELECT * FROM public._yanmar_open_bills()),
    st AS MATERIALIZED (SELECT DISTINCT public._bank_norm_name(e.name) n FROM public.employees e WHERE length(public._bank_norm_name(e.name)) >= 2)
    SELECT jsonb_object_agg(t.id, jsonb_build_object(
    'payments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'vendor_id', x.vendor_id, 'vendor', v.name, 'date', x.paid_date, 'method', x.method) ORDER BY abs(x.paid_date - t.tx_date))
        FROM public.vendor_payments x JOIN public.vendors v ON v.id = x.vendor_id
       WHERE x.bank_transaction_id IS NULL AND x.amount = t.amount AND x.paid_date BETWEEN t.tx_date - 7 AND t.tx_date + 7), '[]'::jsonb),
    'expenses', coalesce((SELECT jsonb_agg(jsonb_build_object('ids', g.ids, 'vendor', g.vendor, 'description', g.descr, 'category', g.category, 'date', g.d) ORDER BY abs(g.d - t.tx_date))
        FROM (SELECT array_agg(e.id) ids, max(e.vendor) vendor, left(string_agg(e.description, ', '), 80) descr, max(e.category) category, max(e.expense_date) d
                FROM public.expenses e WHERE e.bank_transaction_id IS NULL AND e.expense_date BETWEEN t.tx_date - 7 AND t.tx_date + 7
                 AND (e.payment_method IS NULL OR e.payment_method NOT IN ('카드', '현금', '외상', '어음'))
               GROUP BY coalesce(e.receipt_group, e.id) HAVING sum(e.amount) = t.amount) g), '[]'::jsonb),
    'transfers', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'account_id', i.bank_account_id, 'counterparty', i.counterparty, 'occurred_at', i.occurred_at)
          ORDER BY abs(extract(epoch FROM i.occurred_at - t.occurred_at)))
        FROM public.bank_transactions i WHERE i.direction = 'in' AND i.match_status = 'pending' AND i.amount = t.amount AND i.bank_account_id <> t.bank_account_id
         AND i.tx_date BETWEEN t.tx_date - 3 AND t.tx_date + 3), '[]'::jsonb),
    'bills', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'branch', b.branch, 'due_on', b.due_on) ORDER BY abs(b.due_on - t.tx_date))
        FROM bl b WHERE b.remaining = t.amount AND b.due_on BETWEEN t.tx_date - 10 AND t.tx_date + 10), '[]'::jsonb),
    'loan_events', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'loan_id', e.loan_id, 'loan', coalesce(l.nickname, l.loan_kind), 'lender', l.lender, 'kind', e.kind, 'date', e.event_date) ORDER BY abs(e.event_date - t.tx_date))
        FROM public.loan_events e JOIN public.loans l ON l.id = e.loan_id
       WHERE e.bank_transaction_id IS NULL AND e.kind IN ('이자', '상환') AND e.amount = t.amount AND e.event_date BETWEEN t.tx_date - 7 AND t.tx_date + 7), '[]'::jsonb),
    'targets', coalesce((SELECT jsonb_agg(jsonb_build_object('source', g.source, 'ref', g.ref_id, 'kind', public._bank_target_kind(g.kind), 'due_on', g.due_on,
          'title', CASE WHEN g.kind = 'payroll' AND NOT public._bank_sees_payroll() THEN '월급' ELSE g.title END) ORDER BY abs(coalesce(g.due_on, t.tx_date) - t.tx_date))
        FROM tg g WHERE g.amount = t.amount), '[]'::jsonb),
    'near', public._bank_near(t.tx_date, public._bank_norm_name(t.counterparty), t.amount),
    -- 받는 사람이 계약금을 맡긴 고객이면 돌려준 돈일 수 있다. 손으로 적어 둔 「돌려줌」이 있으면 그것부터
    'advances', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'customer', c.name, 'purpose', a.purpose, 'same', x.remain = t.amount, 'refund', r.id) ORDER BY (r.id IS NOT NULL) DESC, (x.remain = t.amount) DESC, a.received_on)
        FROM public.customer_advances a JOIN public.customers c ON c.id = a.customer_id CROSS JOIN LATERAL (SELECT public._advance_left(a.id) AS remain) x
        LEFT JOIN LATERAL (SELECT f.id FROM public.customer_advance_refunds f WHERE f.advance_id = a.id AND f.bank_transaction_id IS NULL AND f.method = '계좌이체' AND f.amount = t.amount
                              AND f.refunded_on BETWEEN t.tx_date - 7 AND t.tx_date + 7 ORDER BY abs(f.refunded_on - t.tx_date) LIMIT 1) r ON true
       WHERE public._bank_norm_name(c.name) = public._bank_norm_name(t.counterparty) AND length(public._bank_norm_name(c.name)) >= 2 AND a.received_on <= t.tx_date AND (x.remain >= t.amount OR r.id IS NOT NULL)), '[]'::jsonb),
    'owner', EXISTS (SELECT 1 FROM public.companies o WHERE length(public._bank_norm_name(o.ceo_name)) >= 2 AND public._bank_norm_name(o.ceo_name) = public._bank_norm_name(t.counterparty)),
    'staff', EXISTS (SELECT 1 FROM st WHERE st.n = regexp_replace(public._bank_norm_name(t.counterparty), '([0-9]{1,2}월)?분?(급여|월급|상여금?|봉급)', ''))))
    FROM public.bank_transactions t WHERE t.id = ANY (p_ids[1:300]) AND t.direction = 'out' AND (NOT (t.match_kinds @> ARRAY['payroll']) OR public._bank_sees_payroll())), '{}'::jsonb);
END $function$;

-- 한 출금을 고르는 창에서: 낼 것(급여·세금), 남은 어음, 맡아 둔 계약금, 손으로 적어 둔 돌려준 기록·대출 기록
CREATE OR REPLACE FUNCTION public.bank_outflow_targets(p_tx uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.bank_transactions; _pay boolean; _acct boolean;
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  SELECT * INTO _t FROM public.bank_transactions WHERE id = p_tx;
  IF NOT FOUND THEN RAISE EXCEPTION '통장 거래를 찾지 못했어요'; END IF;
  _pay := public._bank_sees_payroll(); _acct := public._can_view_accounting();
  RETURN jsonb_build_object(
    'targets', coalesce((SELECT jsonb_agg(jsonb_build_object('source', g.source, 'ref', g.ref_id, 'kind', public._bank_target_kind(g.kind), 'due_on', g.due_on, 'same', g.amount = _t.amount,
          'title', CASE WHEN g.kind = 'payroll' AND NOT _pay THEN '월급' ELSE g.title END, 'amount', CASE WHEN g.kind = 'payroll' AND NOT _pay THEN NULL ELSE g.amount END)
          ORDER BY (g.amount = _t.amount) DESC, g.due_on NULLS LAST) FROM public._bank_targets() g), '[]'::jsonb),
    -- 어음 금액은 세무·마감 권한이 있을 때만 숫자로, 없으면 이 출금과 같은지만
    'bills', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'branch', b.branch, 'due_on', b.due_on, 'same', b.remaining = _t.amount, 'left', CASE WHEN _acct THEN b.remaining END) ORDER BY (b.remaining = _t.amount) DESC, b.due_on)
          FROM public._yanmar_open_bills() b), '[]'::jsonb),
    'advances', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'customer', c.name, 'left', x.remain, 'purpose', a.purpose, 'on', a.received_on) ORDER BY (x.remain = _t.amount) DESC, a.received_on)
          FROM public.customer_advances a JOIN public.customers c ON c.id = a.customer_id CROSS JOIN LATERAL (SELECT public._advance_left(a.id) AS remain) x WHERE x.remain > 0), '[]'::jsonb),
    'refunds', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'customer', c.name, 'amount', r.amount, 'on', r.refunded_on, 'same', r.amount = _t.amount) ORDER BY (r.amount = _t.amount) DESC, r.refunded_on DESC)
          FROM public.customer_advance_refunds r JOIN public.customer_advances a ON a.id = r.advance_id JOIN public.customers c ON c.id = a.customer_id
         WHERE r.bank_transaction_id IS NULL AND r.method = '계좌이체' AND r.refunded_on BETWEEN _t.tx_date - 31 AND _t.tx_date + 31), '[]'::jsonb),
    'loan_events', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'loan_id', e.loan_id, 'kind', e.kind, 'amount', e.amount, 'date', e.event_date) ORDER BY abs(e.event_date - _t.tx_date))
          FROM public.loan_events e WHERE e.bank_transaction_id IS NULL AND e.kind IN ('이자', '상환') AND e.event_date BETWEEN _t.tx_date - 14 AND _t.tx_date + 14), '[]'::jsonb));
END $$;

-- ───────── 8. 들어온 돈 정리 ─────────
CREATE OR REPLACE FUNCTION public.bank_deposits_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _new_link boolean := CASE WHEN TG_OP = 'INSERT' THEN NEW.bank_transaction_id IS NOT NULL OR NEW.bank_account_id IS NOT NULL
                            ELSE (NEW.bank_transaction_id, NEW.bank_account_id) IS DISTINCT FROM (OLD.bank_transaction_id, OLD.bank_account_id) END;
  _pre boolean := (NEW.deposited_at AT TIME ZONE 'Asia/Seoul')::date < public.ledger_switch_date();
  _ingest boolean := coalesce(current_setting('app.bank_ingest', true), '') = 'on';
  _match boolean := coalesce(current_setting('app.bank_match', true), '') = 'on';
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
  IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NEW.bank_transaction_id IS NOT NULL AND NOT _match
     AND EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.id = NEW.bank_transaction_id AND t.match_type = 'internal_transfer') THEN
    RAISE EXCEPTION '우리 통장끼리 옮긴 돈으로 정리한 입금이에요. 통장·자금에서 그 이체를 되돌려 주세요';
  END IF;
  -- 미수금이 아닌 돈의 종류와 이은 기록은 정해진 길(settle·revert)로만 바뀐다
  IF NOT _match AND (NEW.status = 'other' OR NEW.others <> '[]'::jsonb OR (TG_OP = 'UPDATE' AND OLD.status = 'other'))
     AND (TG_OP = 'INSERT' OR (NEW.status, NEW.others) IS DISTINCT FROM (OLD.status, OLD.others)) THEN
    RAISE EXCEPTION '이 입금은 미수금 관리 → 입금 확인에서 정리해 주세요';
  END IF;
  IF TG_OP = 'UPDATE' AND NOT _match AND NOT _ingest AND NEW.status = 'ignored' AND OLD.status = 'pending' AND length(btrim(coalesce(NEW.note, ''))) < 2 THEN
    RAISE EXCEPTION '「미수금 아님」은 이유를 적어야 해요. 화면을 새로 고치면 이유 칸이 보여요';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.bank_deposits_after()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _new uuid := CASE WHEN NEW.status IN ('approved', 'other') THEN NEW.customer_id END; _old uuid := CASE WHEN OLD.status IN ('approved', 'other') THEN OLD.customer_id END;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.bank_transaction_id IS DISTINCT FROM OLD.bank_transaction_id THEN
    PERFORM public._bank_sync_deposit(NEW.id);
  END IF;
  -- 남의 이름으로 들어온 돈을 한 번 승인하면 다음부터 그 고객을 추천한다
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF _old IS NOT NULL THEN PERFORM public._bank_learn_alias(OLD.depositor_name, _old, NULL, -1); END IF;
    IF _new IS NOT NULL THEN PERFORM public._bank_learn_alias(NEW.depositor_name, _new, NULL, 1); END IF;
  END IF;
  RETURN NULL;
END $function$;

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
      FROM jsonb_array_elements(_d.allocations) a LEFT JOIN public.finance_records f ON f.id = (a->>'finance_id')::uuid;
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

-- 한 입금을 여러 몫으로: 고객 미수금 / 이미 적은 입금 / 계약금 / 대출금·보험금·카드사·이자·보조금·거래처 환불·대표·세금 환급·보증금·그 밖
-- p {deposit_id, force, rows: [{kind, amount, …}]}
CREATE OR REPLACE FUNCTION public.settle_bank_deposit(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _d public.bank_deposits; _on date; _r jsonb; _kind text; _amt bigint; _sum bigint := 0; _rows jsonb := coalesce(p->'rows', '[]'::jsonb); _force boolean := coalesce((p->>'force')::boolean, false);
  _done jsonb := '[]'::jsonb; _others jsonb := '[]'::jsonb; _cust uuid; _x record; _id uuid; _ref uuid; _one jsonb; _n text; _label text; _bank text; _company uuid; _made boolean; _fee bigint;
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
    IF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION '금액을 확인해 주세요'; END IF;
    IF _r->>'period' IS NOT NULL AND _r->>'period' !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION '몇 월분인지 확인해 주세요'; END IF;
    CASE _kind
    WHEN 'customer' THEN
      SELECT * INTO _x FROM public.finance_records WHERE id = nullif(_r->>'finance_id', '')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '어느 고객의 미수금인지 골라 주세요'; END IF;
      IF _x.is_paid OR _amt > _x.amount - _x.paid_amount THEN RAISE EXCEPTION '미수금 잔액(%원)보다 많이 넣을 수 없어요', to_char(greatest(_x.amount - _x.paid_amount, 0), 'FM999,999,999,999'); END IF;
      _cust := coalesce(_cust, _x.customer_id);
      INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, bank_account)
      VALUES (_x.id, _amt, _on, '계좌이체', left('계좌 입금 매칭 · ' || _d.bank || ' · 입금자 ' || coalesce(_d.depositor_name, '-'), 200), auth.uid(), _bank) RETURNING id INTO _id;
      _done := _done || jsonb_build_object('finance_id', _x.id, 'amount', _amt, 'payment_id', _id);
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

CREATE OR REPLACE FUNCTION public.ignore_bank_deposit(p_deposit uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.bank_deposits;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 입금을 정리할 수 있어요'; END IF;
  IF length(btrim(coalesce(p_note, ''))) < 2 THEN RAISE EXCEPTION '왜 미수금이 아닌지 이유를 적어 주세요'; END IF;
  SELECT * INTO _d FROM public.bank_deposits WHERE id = p_deposit FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '입금 기록을 찾을 수 없어요'; END IF;
  IF _d.status <> 'pending' THEN RAISE EXCEPTION '이미 처리된 입금이에요'; END IF;
  PERFORM public._bank_open_check((_d.deposited_at AT TIME ZONE 'Asia/Seoul')::date);
  UPDATE public.bank_deposits SET status = 'ignored', note = left(btrim(p_note), 200), decided_by = auth.uid(), decided_at = now() WHERE id = _d.id;
END $$;

-- 되돌리기: 이 입금이 만든 기록만 지우고, 원래 있던 기록은 짝만 끊는다
CREATE OR REPLACE FUNCTION public.revert_bank_deposit(_deposit_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _dep public.bank_deposits; _a jsonb; _v uuid; _skip text := coalesce(current_setting('app.trash_skip', true), '');
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 되돌릴 수 있어요'; END IF;
  SELECT * INTO _dep FROM public.bank_deposits WHERE id = _deposit_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '입금 기록을 찾을 수 없어요'; END IF;
  IF _dep.status = 'pending' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.id = _dep.bank_transaction_id AND t.match_type = 'internal_transfer') THEN
    RAISE EXCEPTION '우리 통장끼리 옮긴 돈으로 정리한 입금이에요. 통장·자금에서 그 이체를 되돌려 주세요';
  END IF;
  PERFORM public._bank_open_check((_dep.deposited_at AT TIME ZONE 'Asia/Seoul')::date);
  PERFORM set_config('app.bank_match', 'on', true);
  FOR _a IN SELECT * FROM jsonb_array_elements(_dep.allocations) LOOP
    CONTINUE WHEN coalesce((_a->>'existing')::boolean, false);
    DELETE FROM public.finance_payments WHERE id = (_a->>'payment_id')::uuid;
  END LOOP;
  IF _dep.others <> '[]'::jsonb THEN
    PERFORM set_config('app.trash_skip', 'on', true);
    DELETE FROM public.bank_tx_allocations WHERE transaction_id = _dep.bank_transaction_id;
    FOR _a IN SELECT * FROM jsonb_array_elements(_dep.others) LOOP
      IF coalesce((_a->>'created')::boolean, false) THEN
        _v := (_a->>'advance_id')::uuid;
        IF _v IS NOT NULL THEN
          PERFORM 1 FROM public.customer_advances WHERE id = _v FOR UPDATE;
          IF public._advance_left(_v) <> (SELECT amount FROM public.customer_advances WHERE id = _v) THEN
            RAISE EXCEPTION '이 입금으로 맡아 둔 계약금을 이미 쓰거나 돌려줬어요. 고객 화면의 「맡아 둔 계약금」에서 그것부터 되돌려 주세요';
          END IF;
          DELETE FROM public.customer_advances WHERE id = _v;
        END IF;
        DELETE FROM public.loan_events WHERE id = (_a->>'loan_event_id')::uuid;
        DELETE FROM public.vendor_payments WHERE id = (_a->>'vendor_payment_id')::uuid;
      ELSE
        UPDATE public.customer_advances SET bank_deposit_id = NULL WHERE id = (_a->>'advance_id')::uuid;
      END IF;
    END LOOP;
    PERFORM set_config('app.trash_skip', _skip, true);
  END IF;
  UPDATE public.bank_deposits
     SET status = 'pending', customer_id = NULL, allocations = '[]'::jsonb, others = '[]'::jsonb, unallocated_amount = 0, note = NULL, decided_by = NULL, decided_at = NULL
   WHERE id = _deposit_id;
  PERFORM set_config('app.bank_match', '', true);
END $function$;

-- 이미 적어 둔 것과 같은 돈인지: 같은 금액의 입금전표(±14일)와 손으로 적은 계약금
CREATE OR REPLACE FUNCTION public.bank_deposit_candidates(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT (public._can_manage_receivables() OR public.has_permission(auth.uid(), 'view_receivables')) THEN RAISE EXCEPTION '미수금을 볼 권한이 없어요'; END IF;
  RETURN coalesce((SELECT jsonb_object_agg(d.id, jsonb_build_object(
    'payments', coalesce((SELECT jsonb_agg(jsonb_build_object('ids', g.ids, 'customer_id', g.cid, 'customer', g.cname, 'date', g.d, 'amount', g.s, 'method', g.m, 'account', g.acc) ORDER BY abs(g.d - x.on_))
        FROM (SELECT array_agg(fp.id ORDER BY fp.id) ids, (array_agg(f.customer_id))[1] cid, max(c.name) cname, max(fp.paid_date) d, sum(fp.amount) s, max(fp.method) m, max(fp.bank_account) acc
                FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id LEFT JOIN public.customers c ON c.id = f.customer_id
               WHERE NOT fp.is_discount AND f.record_type = 'receivable' AND coalesce(fp.method, '') NOT IN ('계약금', '융자금', '판매금융', '카드') AND fp.paid_date BETWEEN x.on_ - 14 AND x.on_ + 14
               GROUP BY coalesce(fp.batch_id, fp.id) HAVING sum(fp.amount) = d.amount) g
       WHERE NOT EXISTS (SELECT 1 FROM public.bank_deposits o, unnest(g.ids) i WHERE o.allocations @> jsonb_build_array(jsonb_build_object('payment_id', i)))), '[]'::jsonb),
    'advances', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'customer_id', a.customer_id, 'customer', c.name, 'date', a.received_on, 'amount', a.amount, 'purpose', a.purpose) ORDER BY abs(a.received_on - x.on_))
        FROM public.customer_advances a JOIN public.customers c ON c.id = a.customer_id
       WHERE a.bank_deposit_id IS NULL AND a.method = '계좌이체' AND a.amount = d.amount AND a.received_on BETWEEN x.on_ - 14 AND x.on_ + 14), '[]'::jsonb),
    -- 적요에 「계약금」이 있으면 같은 이름의 고객
    'customers', CASE WHEN d.raw_text ~ '계약금|예약금|선수금|착수금' AND length(trim(coalesce(d.depositor_name, ''))) >= 2 THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name))
        FROM (SELECT id, name FROM public.customers WHERE name = trim(d.depositor_name) ORDER BY created_at LIMIT 3) c), '[]'::jsonb) ELSE '[]'::jsonb END,
    'owner', EXISTS (SELECT 1 FROM public.companies o WHERE length(public._bank_norm_name(o.ceo_name)) >= 2 AND public._bank_norm_name(o.ceo_name) = x.n),
    -- 우리 다른 통장에서 같은 금액이 나갔고, 어느 한쪽에 우리 사업자 이름이 찍혔다 (출금 쪽에서 「내 통장끼리」로 정리하면 같이 정리된다)
    'own', (SELECT coalesce(b.nickname, '다른 통장') FROM public.bank_transactions t JOIN public.bank_accounts b ON b.id = t.bank_account_id
             WHERE t.direction = 'out' AND t.amount = d.amount AND t.bank_account_id <> d.bank_account_id AND t.tx_date BETWEEN x.on_ - 3 AND x.on_ + 3
               AND (t.match_status = 'pending' OR (t.match_type = 'internal_transfer' AND t.pair_tx_id IS NULL))
               AND EXISTS (SELECT 1 FROM public.companies o WHERE length(public._bank_norm_name(o.company_name)) >= 2 AND public._bank_norm_name(o.company_name) IN (x.n, public._bank_norm_name(t.counterparty)))
             ORDER BY abs(t.tx_date - x.on_) LIMIT 1)))
    FROM public.bank_deposits d CROSS JOIN LATERAL (SELECT (d.deposited_at AT TIME ZONE 'Asia/Seoul')::date AS on_, public._bank_norm_name(d.depositor_name) AS n) x WHERE d.id = ANY (p_ids[1:100]) AND d.status = 'pending'), '{}'::jsonb);
END $$;

-- 고객을 골라 직접 찾기: 아직 통장과 안 이어진 입금 (±45일)
CREATE OR REPLACE FUNCTION public.bank_deposit_payments_of(p_deposit uuid, p_customer uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _on date;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 입금을 정리할 수 있어요'; END IF;
  SELECT (deposited_at AT TIME ZONE 'Asia/Seoul')::date INTO _on FROM public.bank_deposits WHERE id = p_deposit;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('ids', g.ids, 'date', g.d, 'amount', g.s, 'method', g.m, 'account', g.acc) ORDER BY abs(g.d - _on), g.d DESC)
    FROM (SELECT array_agg(fp.id ORDER BY fp.id) ids, max(fp.paid_date) d, sum(fp.amount) s, max(fp.method) m, max(fp.bank_account) acc
            FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id
           WHERE f.customer_id IN (p_customer, public._bill_customer(p_customer)) AND f.record_type = 'receivable' AND NOT fp.is_discount AND fp.amount > 0
             AND coalesce(fp.method, '') NOT IN ('계약금', '융자금', '판매금융') AND fp.paid_date BETWEEN _on - 45 AND _on + 45
             AND NOT EXISTS (SELECT 1 FROM public.bank_deposits o WHERE o.allocations @> jsonb_build_array(jsonb_build_object('payment_id', fp.id)))
           GROUP BY coalesce(fp.batch_id, fp.id)) g), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.bank_deposit_options()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _bank boolean;
BEGIN
  IF NOT (public._can_manage_receivables() OR public.has_permission(auth.uid(), 'view_receivables')) THEN RAISE EXCEPTION '미수금을 볼 권한이 없어요'; END IF;
  _bank := public._can_view_bank();
  RETURN jsonb_build_object(
    'can', jsonb_build_object('bank', _bank, 'loan', public._can_manage_bank()),
    'loans', CASE WHEN _bank THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'name', coalesce(l.nickname, l.loan_kind), 'lender', l.lender, 'start_date', l.start_date, 'principal', l.principal) ORDER BY l.lender, l.start_date DESC)
        FROM public.loans l WHERE l.status = 'active'), '[]'::jsonb) ELSE '[]'::jsonb END,
    'vendors', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'balance', coalesce(b.balance, 0)) ORDER BY v.name) FROM public.vendors v LEFT JOIN public.vendor_balances() b ON b.vendor_id = v.id), '[]'::jsonb),
    'habits', coalesce((SELECT jsonb_agg(jsonb_build_object('n', h.name_norm, 'kind', h.kind, 'label', nullif(h.label, ''), 'ref', h.ref_id, 'hits', h.hits) ORDER BY h.hits DESC, h.last_used_at DESC)
      FROM public.bank_party_habits h WHERE h.direction = 'in'), '[]'::jsonb));
END $$;

-- ───────── 9. 고객 합치기: 맡아 둔 계약금도 같이 ─────────
CREATE OR REPLACE FUNCTION public._merge_customers_before_tax(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _prev text := coalesce(current_setting('app.close_merge', true), ''); _r jsonb; _n int; _more jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION '관리자만 고객을 합칠 수 있어요'; END IF;
  IF p_src IS DISTINCT FROM p_dst AND EXISTS (SELECT 1 FROM public.customers WHERE id = p_dst) THEN
    UPDATE public.bank_tx_allocations SET customer_id = p_dst WHERE customer_id = p_src;
    GET DIAGNOSTICS _n = ROW_COUNT;
    IF _n > 0 THEN _more := _more || jsonb_build_object('bank_tx_allocations.customer_id', _n); END IF;
    UPDATE public.customer_advances SET customer_id = p_dst WHERE customer_id = p_src;
    GET DIAGNOSTICS _n = ROW_COUNT;
    IF _n > 0 THEN _more := _more || jsonb_build_object('customer_advances.customer_id', _n); END IF;
    UPDATE public.counterparty_aliases d SET hits = d.hits + s.hits FROM public.counterparty_aliases s
     WHERE s.customer_id = p_src AND d.customer_id = p_dst AND d.alias_norm = s.alias_norm;
    DELETE FROM public.counterparty_aliases s USING public.counterparty_aliases d
     WHERE s.customer_id = p_src AND d.customer_id = p_dst AND d.alias_norm = s.alias_norm;
    UPDATE public.counterparty_aliases SET customer_id = p_dst WHERE customer_id = p_src;
  END IF;
  PERFORM set_config('app.close_merge', 'on', true);
  _r := public._merge_customers_core(p_src, p_dst, p_reason);
  PERFORM set_config('app.close_merge', _prev, true);
  IF _more <> '{}'::jsonb THEN
    UPDATE public.customer_merge_log SET moved = coalesce(moved, '{}'::jsonb) || _more WHERE src_id = p_src AND dst_id = p_dst;
  END IF;
  RETURN _r || _more;
END $function$;

-- ───────── 10. 월말 마감: 새 종류를 안다 ─────────
CREATE OR REPLACE FUNCTION public.accounting_close_preview(p_through date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _r jsonb := public._accounting_close_preview_core(p_through); _f date := (_r->>'from')::date; _t date := (_r->>'to')::date;
BEGIN
  RETURN jsonb_set(_r, '{checks}', (_r->'checks') || jsonb_build_object(
    'bank_out_pending', (SELECT count(*) FROM public.bank_transactions WHERE direction = 'out' AND match_status = 'pending' AND tx_date BETWEEN _f AND _t),
    -- 세무사가 물어볼 돈: 「그 밖」·대표가 넣고 가져간 돈
    'bank_ask', (SELECT count(*) FROM public.bank_tx_allocations a JOIN public.bank_transactions t ON t.id = a.transaction_id WHERE a.kind IN ('other', 'owner') AND t.tx_date BETWEEN _f AND _t),
    -- 어느 대출·어음인지 안 이은 돈
    'bank_loose', (SELECT count(*) FROM public.bank_tx_allocations a JOIN public.bank_transactions t ON t.id = a.transaction_id
                    WHERE t.tx_date BETWEEN _f AND _t AND ((a.kind IN ('loan_principal', 'loan_interest', 'loan_in') AND a.loan_id IS NULL) OR (a.kind = 'bill' AND a.bill_id IS NULL))),
    -- 석 달 넘게 맡고 있는 계약금
    'advances_old', (SELECT count(*) FROM public.customer_advances a WHERE a.received_on < _t - 90 AND public._advance_left(a.id) > 0)));
END $function$;

CREATE OR REPLACE FUNCTION public._flow_facts_month_close(p_subject text, p_company uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _last date;
  _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  _p jsonb; _c jsonb; _closed boolean; _late boolean; _warn jsonb := '[]'::jsonb;
BEGIN
  IF p_subject !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION '몇 월 마감인지 알 수 없어요'; END IF;
  _last := ((p_subject || '-01')::date + interval '1 month - 1 day')::date;
  _closed := coalesce(public.accounting_closed_through() >= _last, false); _late := _last >= _today;
  _p := CASE WHEN _closed OR _late THEN '{}'::jsonb ELSE public.accounting_close_preview(_last) END;
  _c := coalesce(_p->'checks', '{}'::jsonb);
  IF coalesce((_c->>'bank_loose')::int, 0) > 0 THEN _warn := _warn || jsonb_build_object('text', format('어느 대출·어음인지 안 고른 돈이 %s건 있어요', _c->>'bank_loose'), 'url', '/bank?tab=tx'); END IF;
  IF coalesce((_c->>'bank_ask')::int, 0) > 0 THEN _warn := _warn || jsonb_build_object('text', format('「그 밖」이나 대표님 돈으로 정리한 것이 %s건 있어요. 메모가 맞는지 한 번 봐 주세요', _c->>'bank_ask'), 'url', '/bank?tab=tx'); END IF;
  IF coalesce((_c->>'advances_old')::int, 0) > 0 THEN _warn := _warn || jsonb_build_object('text', format('석 달 넘게 맡고 있는 계약금이 %s건 있어요', _c->>'advances_old'), 'url', '/receivables?tab=advance'); END IF;
  RETURN jsonb_build_array(
    jsonb_build_object('key', 'bank', 'kind', 'auto',
      'done', _closed OR (NOT _late AND coalesce((_c->>'deposits_pending')::int, 0) + coalesce((_c->>'bank_out_pending')::int, 0) = 0),
      'facts', jsonb_build_object('in', coalesce((_c->>'deposits_pending')::int, 0), 'out', coalesce((_c->>'bank_out_pending')::int, 0)), 'warn', _warn,
      'blocked', CASE WHEN _late THEN jsonb_build_array(jsonb_build_object('text', '아직 이 달이 끝나지 않았어요', 'url', NULL)) ELSE '[]'::jsonb END),
    jsonb_build_object('key', 'missing', 'kind', 'confirm', 'done', _closed, 'facts', jsonb_build_object('onsite', _c->'onsite_unrecorded', 'receipts', _c->'receipts_waiting')),
    jsonb_build_object('key', 'papers', 'kind', 'confirm', 'done', _closed, 'facts', jsonb_build_object('no_invoice', _c->'purchases_no_invoice', 'no_vat', _c->'expenses_no_vat')),
    jsonb_build_object('key', 'close', 'kind', 'action', 'done', _closed, 'facts', coalesce(_p->'totals', '{}'::jsonb),
      'blocked', CASE WHEN _late THEN jsonb_build_array(jsonb_build_object('text', '아직 이 달이 끝나지 않았어요', 'url', NULL)) WHEN NOT public.has_role(auth.uid(), 'admin'::public.app_role) AND NOT _closed
                      THEN jsonb_build_array(jsonb_build_object('text', '마감은 관리자만 눌러요. 여기까지 해 두면 관리자에게 보여요', 'url', NULL)) ELSE '[]'::jsonb END),
    jsonb_build_object('key', 'send', 'kind', 'outside', 'facts', '{}'::jsonb));
END $function$;

-- ───────── 11. 세무사 자료: 새 종류의 원자료 ─────────
-- 거래처 출금·지출·고객 입금은 accounting_export 에 이미 있으니 뺀다. 월급은 이름 없이 날짜·통장별 합계만.
CREATE OR REPLACE FUNCTION public.bank_flow_export(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _pay jsonb; _sees boolean := public._bank_sees_payroll(); _staff text[] := ARRAY(SELECT e.name FROM public.employees e WHERE char_length(e.name) > 1);
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 1년까지만 볼 수 있어요'; END IF;
  -- 월급은 날짜·통장별 합계만. 그날 한 번뿐이고 한꺼번에 보낸 이체로 보이지 않으면 그 합계가 곧 한 사람 금액이므로 급여를 못 보는 사람에게는 뺀다
  SELECT coalesce(jsonb_agg(to_jsonb(g) || jsonb_build_object('one', g.n = 1 AND NOT (g.who ~ '급여|월급|상여|대량|일괄' AND NOT EXISTS (SELECT 1 FROM unnest(_staff) s WHERE strpos(g.who, s) > 0)))), '[]'::jsonb) INTO _pay FROM (
    SELECT t.tx_date d, t.direction dir, a.period, b.nickname account, max(co.company_name) company, sum(a.amount)::bigint amount, count(DISTINCT t.id)::int n, max(coalesce(t.counterparty, t.description, '')) who
      FROM public.bank_tx_allocations a JOIN public.bank_transactions t ON t.id = a.transaction_id JOIN public.bank_accounts b ON b.id = t.bank_account_id LEFT JOIN public.companies co ON co.id = b.company_id
     WHERE t.tx_date BETWEEN p_from AND p_to AND t.match_status = 'matched' AND a.kind = 'payroll' GROUP BY t.tx_date, t.direction, a.period, b.id, b.nickname) g;
  RETURN jsonb_build_object(
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.dir, x.kind, x.amount DESC) FROM (
        SELECT t.tx_date d, t.direction dir, a.kind, a.amount::bigint amount, a.fee::bigint fee, a.label, a.period, a.note, coalesce(t.counterparty, t.description, '') party,
               b.nickname account, co.company_name company, coalesce(l.nickname, l.loan_kind) loan, l.lender, l.first_maturity - l.start_date > 366 long_term, c.name customer, v.name vendor, k.name card,
               a.vendor_payment_id IS NOT NULL posted, 1 n
          FROM public.bank_tx_allocations a JOIN public.bank_transactions t ON t.id = a.transaction_id JOIN public.bank_accounts b ON b.id = t.bank_account_id
          LEFT JOIN public.companies co ON co.id = b.company_id LEFT JOIN public.loans l ON l.id = a.loan_id LEFT JOIN public.customers c ON c.id = a.customer_id
          LEFT JOIN public.vendors v ON v.id = a.vendor_id LEFT JOIN public.company_cards k ON k.id = a.card_id
         WHERE t.tx_date BETWEEN p_from AND p_to AND t.match_status = 'matched' AND a.kind NOT IN ('customer', 'vendor', 'expense', 'payroll')
        UNION ALL
        SELECT (g->>'d')::date, g->>'dir', 'payroll', (g->>'amount')::bigint, 0, NULL, g->>'period', NULL, '', g->>'account', g->>'company', NULL, NULL, NULL, NULL, NULL, NULL, false, (g->>'n')::int
          FROM jsonb_array_elements(_pay) g WHERE _sees OR NOT (g->>'one')::boolean) x), '[]'::jsonb),
    'payroll_hidden', (SELECT count(*) FROM jsonb_array_elements(_pay) g WHERE NOT _sees AND (g->>'one')::boolean),
    'transfers', coalesce((SELECT jsonb_agg(jsonb_build_object('d', t.tx_date, 'amount', t.amount, 'from', f.nickname, 'to', g.nickname, 'inter', t.inter_company, 'from_company', cf.company_name, 'to_company', cg.company_name) ORDER BY t.tx_date, t.amount DESC)
        FROM public.bank_transactions t JOIN public.bank_accounts f ON f.id = t.bank_account_id JOIN public.bank_accounts g ON g.id = t.to_account_id
        LEFT JOIN public.companies cf ON cf.id = f.company_id LEFT JOIN public.companies cg ON cg.id = g.company_id
       WHERE t.direction = 'out' AND t.match_type = 'internal_transfer' AND t.tx_date BETWEEN p_from AND p_to), '[]'::jsonb),
    -- 통장 줄이 없는 계약금(현금·카드로 받거나 손으로 적은 것)
    'advances', coalesce((SELECT jsonb_agg(jsonb_build_object('d', a.received_on, 'customer', c.name, 'amount', a.amount, 'method', a.method, 'purpose', a.purpose) ORDER BY a.received_on)
        FROM public.customer_advances a JOIN public.customers c ON c.id = a.customer_id LEFT JOIN public.bank_deposits d ON d.id = a.bank_deposit_id
       WHERE a.received_on BETWEEN p_from AND p_to AND d.bank_transaction_id IS NULL), '[]'::jsonb),
    'refunds', coalesce((SELECT jsonb_agg(jsonb_build_object('d', r.refunded_on, 'customer', c.name, 'amount', r.amount, 'method', r.method) ORDER BY r.refunded_on)
        FROM public.customer_advance_refunds r JOIN public.customer_advances a ON a.id = r.advance_id JOIN public.customers c ON c.id = a.customer_id
       WHERE r.refunded_on BETWEEN p_from AND p_to AND r.bank_transaction_id IS NULL), '[]'::jsonb),
    'pending', (SELECT count(*) FROM public.bank_transactions t WHERE t.match_status = 'pending' AND t.tx_date BETWEEN p_from AND p_to),
    'loans_by_hand', (SELECT count(*) FROM public.loan_events e WHERE e.kind IN ('이자', '상환', '추가대출') AND e.bank_transaction_id IS NULL AND e.event_date BETWEEN p_from AND p_to),
    'bills_by_hand', (SELECT count(*) FROM public.yanmar_bills b WHERE b.settled_on BETWEEN p_from AND p_to AND b.bank_transaction_id IS NULL));
END $$;

-- 계산서 짝 찾기: 월급·세금·대출·이자처럼 계산서가 없는 돈은 본다고 해도 「계산서 없음」이 붙지 않게 뺀다
CREATE OR REPLACE FUNCTION public.tax_cash_match(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _s date := public.ledger_switch_date(); _own text[] := public._tax_own_numbers();
  _staff text[] := ARRAY(SELECT public._bank_norm_name(e.name) FROM public.employees e); _ours text[] := ARRAY(SELECT public._party_core(o.company_name) FROM public.companies o);
BEGIN
  IF NOT (public._can_view_accounting() AND public._can_view_bank()) THEN RETURN NULL; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 460 THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  RETURN (
    WITH inv AS MATERIALIZED (
      SELECT i.id, CASE i.direction WHEN 'sales' THEN 'in' ELSE 'out' END side, i.write_date d, i.total_amount amt, i.tax_type tt, i.counterparty_name nm, i.counterparty_ceo ceo, i.counterparty_id_type idt,
             i.vendor_id vid, coalesce(c.bill_to, i.customer_id) cid,
             coalesce('c:' || coalesce(c.bill_to, i.customer_id), 'v:' || i.vendor_id, 'b:' || CASE WHEN i.counterparty_id_type = 'biz_no' THEN i.counterparty_biz_no END, 'n:' || public._bank_norm_name(i.counterparty_name)) pid
        FROM public.tax_invoices i LEFT JOIN public.customers c ON c.id = i.customer_id
       WHERE i.reconcile_status <> 'ignored' AND i.write_date BETWEEN p_from AND p_to
         AND NOT (i.counterparty_id_type = 'biz_no' AND i.counterparty_biz_no = ANY (_own))
    ), party AS MATERIALIZED (
      SELECT side, pid, (array_agg(cid))[1] cid, (array_agg(vid))[1] vid, max(nm) nm,
             jsonb_agg(jsonb_build_object('id', id, 'on', d, 'total', amt, 'type', tt, 'name', nm) ORDER BY d) js FROM inv GROUP BY 1, 2
    ), pk AS MATERIALIZED ( -- 상대를 알아볼 이름들: 계산서 상호·대표자, 고객·업체 이름, 배운 이름
      SELECT i.side, i.pid, k FROM inv i, unnest(public._party_keys(i.nm)) k
      UNION SELECT i.side, i.pid, k FROM inv i, unnest(public._party_keys(regexp_replace(i.ceo, '\s*외\s*[0-9]+\s*(명|인).*$', ''))) k WHERE i.idt = 'biz_no'
      UNION SELECT p.side, p.pid, k FROM party p JOIN public.customers c ON c.id = p.cid OR c.bill_to = p.cid, unnest(public._party_keys(c.name)) k
      UNION SELECT p.side, p.pid, k FROM party p JOIN public.vendors v ON v.id = p.vid, unnest(public._party_keys(v.name) || public._party_keys(v.representative)) k
      UNION SELECT p.side, p.pid, a.alias_norm FROM party p JOIN public.counterparty_aliases a ON (p.side = 'in' AND a.customer_id = p.cid) OR (p.side = 'out' AND a.vendor_id = p.vid)
    ), tx AS MATERIALIZED (
      SELECT t.id, t.direction side, t.tx_date d, t.amount::bigint amt, t.counterparty nm, concat_ws(' ', t.description, t.memo) ds, public._bank_norm_name(t.counterparty) nk, public._party_keys(t.counterparty) keys
        FROM public.bank_transactions t
       WHERE t.tx_date BETWEEN p_from AND p_to AND t.match_type IS DISTINCT FROM 'internal_transfer' AND NOT (t.match_status = 'ignored' AND t.match_type = 'none')
         AND (t.match_type NOT IN ('other_out', 'other_in') OR t.match_type IS NULL OR t.match_kinds && ARRAY['customer', 'vendor', 'expense'])
         AND NOT (t.match_kinds @> ARRAY['payroll'])
    ), hit AS (
      SELECT t.id, p.pid, 1 r FROM tx t JOIN public.bank_tx_allocations a ON a.transaction_id = t.id LEFT JOIN public.customers c ON c.id = a.customer_id
        JOIN party p ON p.side = t.side AND p.pid IN ('c:' || coalesce(c.bill_to, c.id), 'v:' || a.vendor_id)
      UNION SELECT t.id, pk.pid, 2 FROM tx t JOIN LATERAL unnest(t.keys) x ON true JOIN pk ON pk.side = t.side AND pk.k = x
      -- 통장에는 긴 상호가 잘려서 찍힌다
      UNION SELECT t.id, pk.pid, 3 FROM tx t JOIN LATERAL unnest(t.keys) x ON length(x) >= 5 JOIN pk ON pk.side = t.side AND length(pk.k) >= 5 AND pk.k <> x AND (starts_with(pk.k, x) OR starts_with(x, pk.k))
      UNION SELECT q.id, 'c:' || q.cid, 4 FROM (
        SELECT t.id, (array_agg(DISTINCT coalesce(c.bill_to, c.id)))[1] cid FROM tx t JOIN public.ledger_entries l ON l.kind = 'payment' AND l.paid_amount = t.amt AND l.entry_date BETWEEN t.d - 1 AND t.d + 1
             AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s)) JOIN public.customers c ON c.id = coalesce(l.for_customer_id, l.customer_id)
         WHERE t.side = 'in' AND t.amt >= 100000 GROUP BY t.id HAVING count(DISTINCT coalesce(c.bill_to, c.id)) = 1) q
        WHERE EXISTS (SELECT 1 FROM party p WHERE p.side = 'in' AND p.pid = 'c:' || q.cid)
    ), pick AS (
      SELECT DISTINCT ON (h.id) h.id, h.pid, h.r, count(*) OVER (PARTITION BY h.id, h.r) many
        FROM (SELECT id, pid, min(r) r FROM hit GROUP BY 1, 2) h JOIN tx t ON t.id = h.id
       ORDER BY h.id, h.r, (SELECT min(abs(i.d - t.d)) FROM inv i WHERE i.side = t.side AND i.pid = h.pid AND i.amt = t.amt) NULLS LAST, h.pid
    )
    SELECT jsonb_build_object(
      'parties', coalesce((SELECT jsonb_agg(jsonb_build_object('key', pid, 'side', side, 'name', coalesce((SELECT c.name FROM public.customers c WHERE c.id = cid), (SELECT v.name FROM public.vendors v WHERE v.id = vid), nm),
                    'customer_id', cid, 'vendor_id', vid, 'invoices', js)) FROM party), '[]'::jsonb),
      'txs', coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'side', t.side, 'on', t.d, 'amount', t.amt, 'name', t.nm, 'desc', t.ds, 'key', coalesce(p.pid, 'n:' || coalesce(t.keys[1], t.nk)),
                    'how', CASE p.r WHEN 1 THEN 'matched' WHEN 2 THEN 'name' WHEN 3 THEN 'cut' WHEN 4 THEN 'ledger' ELSE 'none' END, 'many', coalesce(p.many, 0) > 1,
                    'staff', t.keys && _staff, 'own', t.keys && _ours) ORDER BY t.d, t.id)
                  FROM tx t LEFT JOIN pick p ON p.id = t.id), '[]'::jsonb)));
END $function$;

-- ───────── 12. 쓸 수 있는 사람 ─────────
REVOKE ALL ON FUNCTION public._bank_sees_payroll(), public._bank_party_norm(text, text, text), public.bank_transactions_habit(), public.bank_tied_record_guard(), public.finance_payments_bank_guard(),
  public._advance_left(uuid), public.customer_advances_close_guard(), public.finance_payments_advance_guard(), public._advance_insert(jsonb, boolean), public._advance_refund(uuid, bigint, date, text, text, uuid, boolean),
  public._bank_targets(), public._bank_target_apply(text, uuid, uuid, bigint, boolean), public._bank_target_kind(text), public._yanmar_bill_left(uuid), public._bank_near(date, text, bigint),
  public._bank_out_row(public.bank_transactions, jsonb, boolean, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._bank_sees_payroll() TO authenticated; -- 표의 읽기 규칙이 부른다
REVOKE ALL ON FUNCTION public.bank_hidden_payroll(date, date), public.add_customer_advance(jsonb), public.use_customer_advance(jsonb), public.refund_customer_advance(jsonb), public.undo_advance_refund(uuid),
  public.delete_customer_advance(uuid), public.customer_advance_list(uuid), public.sell_machine_with_advance(jsonb), public.bank_near_records(uuid, text, bigint), public.approve_bank_outflow_mix(jsonb),
  public.bank_outflow_targets(uuid), public.settle_bank_deposit(jsonb), public.ignore_bank_deposit(uuid, text), public.bank_deposit_candidates(uuid[]), public.bank_deposit_payments_of(uuid, uuid),
  public.bank_deposit_options(), public.bank_flow_export(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bank_hidden_payroll(date, date), public.add_customer_advance(jsonb), public.use_customer_advance(jsonb), public.refund_customer_advance(jsonb), public.undo_advance_refund(uuid),
  public.delete_customer_advance(uuid), public.customer_advance_list(uuid), public.sell_machine_with_advance(jsonb), public.bank_near_records(uuid, text, bigint), public.approve_bank_outflow_mix(jsonb),
  public.bank_outflow_targets(uuid), public.settle_bank_deposit(jsonb), public.ignore_bank_deposit(uuid, text), public.bank_deposit_candidates(uuid[]), public.bank_deposit_payments_of(uuid, uuid),
  public.bank_deposit_options(), public.bank_flow_export(date, date) TO authenticated;

-- 세금 달력(0144)이 먼저 들어간 전산에서는 거기서 줄을 못 넣었으므로 여기서 넣는다. 급여(payroll)는 뒤에 들어오면 스스로 넣는다
INSERT INTO public.bank_target_sources (key, label)
SELECT v.key, v.label FROM (VALUES ('tax', '세금'), ('payroll', '월급·세금보험')) v(key, label)
 WHERE to_regprocedure(format('public.%I()', '_bank_targets_' || v.key)) IS NOT NULL
ON CONFLICT (key) DO NOTHING;
