-- 0107 사업자 통장 마스터 · 양방향 통장 원장 (이슈 #96, PR 1)
-- 회사 통장(bank_accounts)과 그 통장의 입금·출금(bank_transactions)을 한 곳에 모은다.
--  · 들어오는 길: 은행 문자(deposit-sms, 입금+출금)와 NH농협 거래내역 엑셀(화면에서 읽어 upsert_bank_transactions). 같은 거래는 한 줄로 합친다.
--  · 입금은 지금처럼 bank_deposits(미수금 관리 「입금 확인」)에서 사람이 승인하고, 그 결과가 통장 원장에 따라온다.
--  · 출금은 사람이 거래처 출금 / 지출 / 카드대금 / 통장 간 이체 중 하나로 정리한다. 저절로 승인되는 것은 없다.
--  · 거래처 출금은 vendor_payments 만 만든다(지출은 매입 때 이미 들어가 있다). 이미 손으로 적은 출금·지출이 있으면 새로 만들지 않고 잇는다.
--  · 통장 거래 줄은 지우거나 금액을 고칠 수 없다. 계좌번호는 저장하지 않는다(가린 번호와 열쇠를 넣은 해시만).

-- ── 1) 기존 표 넓히기 ─────────────────────────────────────────
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS entity_type text;
DO $$ BEGIN
  ALTER TABLE public.companies ADD CONSTRAINT companies_entity_type_check CHECK (entity_type IS NULL OR entity_type IN ('corp', 'sole'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 정해 둔 값만 받는 칸을 넓힌다 (0023 은 손으로 적용돼 제약 이름이 다를 수 있어 내용으로 찾는다)
DO $$
DECLARE _c record;
BEGIN
  FOR _c IN SELECT con.conname, con.conrelid::regclass AS tbl FROM pg_constraint con
             WHERE con.contype = 'c'
               AND ((con.conrelid = 'public.bank_deposits'::regclass AND pg_get_constraintdef(con.oid) LIKE '%''paste''%')
                 OR (con.conrelid = 'public.deposit_sms_inbox'::regclass AND pg_get_constraintdef(con.oid) LIKE '%''not_deposit''%')) LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', _c.tbl, _c.conname);
  END LOOP;
END $$;
ALTER TABLE public.bank_deposits ADD CONSTRAINT bank_deposits_source_check CHECK (source IN ('sms', 'paste', 'excel', 'api'));
ALTER TABLE public.deposit_sms_inbox ADD CONSTRAINT deposit_sms_inbox_result_check
  CHECK (result IN ('saved', 'saved_out', 'duplicate', 'not_deposit', 'no_account', 'unauthorized', 'empty', 'test', 'error'));

-- ── 2) 권한 ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._can_view_bank()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_permission(auth.uid(), 'view_bank') OR public.has_permission(auth.uid(), 'manage_bank'))
$$;
CREATE OR REPLACE FUNCTION public._can_manage_bank()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'manage_bank'))
$$;
REVOKE ALL ON FUNCTION public._can_view_bank(), public._can_manage_bank() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_view_bank(), public._can_manage_bank() TO authenticated;

-- ── 3) 새 표 ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  branch text CHECK (branch IS NULL OR branch IN ('장흥', '강진')),
  nickname text NOT NULL CHECK (char_length(btrim(nickname)) BETWEEN 1 AND 30),
  bank_code text NOT NULL DEFAULT '0011' CHECK (bank_code ~ '^[0-9]{4}$'),
  bank_name text NOT NULL DEFAULT 'NH농협은행',
  account_number_masked text NOT NULL,
  account_number_hash text NOT NULL UNIQUE,
  -- 기준일 첫 거래 전 잔액 (= 전날 마감 잔액)
  opening_balance bigint NOT NULL DEFAULT 0,
  opening_date date NOT NULL,
  last_bank_balance bigint,
  last_bank_at timestamptz,
  sync_provider text NOT NULL DEFAULT 'manual' CHECK (sync_provider IN ('manual', 'popbill')),
  sync_status text NOT NULL DEFAULT 'never' CHECK (sync_status IN ('never', 'ok', 'error')),
  last_synced_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bank_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_id uuid NOT NULL REFERENCES public.bank_accounts(id) ON DELETE RESTRICT,
  source text NOT NULL CHECK (source IN ('excel', 'api')),
  file_name text,
  from_date date,
  to_date date,
  total int NOT NULL DEFAULT 0,
  inserted int NOT NULL DEFAULT 0,
  merged int NOT NULL DEFAULT 0,
  duplicate int NOT NULL DEFAULT 0,
  before_opening int NOT NULL DEFAULT 0,
  pre_switch int NOT NULL DEFAULT 0,
  file_balance bigint,
  book_balance bigint,
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bank_sync_runs_account_idx ON public.bank_sync_runs (bank_account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.bank_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_id uuid NOT NULL REFERENCES public.bank_accounts(id) ON DELETE RESTRICT,
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  amount bigint NOT NULL CHECK (amount > 0),
  occurred_at timestamptz NOT NULL,
  -- 한국 날짜 (트리거가 채운다)
  tx_date date NOT NULL,
  -- 파일에 시각이 없이 날짜만 있으면 false
  time_known boolean NOT NULL DEFAULT true,
  balance_after bigint,
  counterparty text,
  description text,
  memo text,
  source text NOT NULL CHECK (source IN ('sms', 'excel', 'api', 'manual')),
  external_tx_id text UNIQUE,
  tx_fingerprint text NOT NULL UNIQUE,
  -- 같은 파일 안에서의 시간 순서 (같은 초에 여러 줄일 때 잔액을 이어 보려고)
  line_no int,
  match_status text NOT NULL DEFAULT 'pending' CHECK (match_status IN ('pending', 'matched', 'ignored')),
  match_type text CHECK (match_type IN ('customer', 'vendor', 'expense', 'card_settlement', 'internal_transfer', 'pre_switch', 'none')),
  pair_tx_id uuid REFERENCES public.bank_transactions(id),
  to_account_id uuid REFERENCES public.bank_accounts(id),
  -- 서로 다른 사업자의 통장끼리 옮긴 돈 (가지급금·가수금 확인용)
  inter_company boolean NOT NULL DEFAULT false,
  -- 거래한 사업장과 돈이 오간 통장의 사업자가 다름
  cross_company boolean NOT NULL DEFAULT false,
  card_id uuid REFERENCES public.company_cards(id) ON DELETE SET NULL,
  note text,
  raw_text text,
  sync_run_id uuid REFERENCES public.bank_sync_runs(id),
  decided_by uuid,
  decided_by_name text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_transactions_state_check CHECK ((match_status = 'pending') = (match_type IS NULL))
);
CREATE INDEX IF NOT EXISTS bank_transactions_account_idx ON public.bank_transactions (bank_account_id, occurred_at, line_no);
CREATE INDEX IF NOT EXISTS bank_transactions_date_idx ON public.bank_transactions (tx_date DESC);
CREATE INDEX IF NOT EXISTS bank_transactions_amount_idx ON public.bank_transactions (amount, direction, tx_date);
CREATE INDEX IF NOT EXISTS bank_transactions_pending_idx ON public.bank_transactions (direction, tx_date) WHERE match_status = 'pending';

CREATE TABLE IF NOT EXISTS public.bank_tx_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.bank_transactions(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('customer', 'vendor', 'expense', 'card_settlement')),
  amount bigint NOT NULL CHECK (amount > 0),
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL,
  card_id uuid REFERENCES public.company_cards(id) ON DELETE SET NULL,
  finance_payment_id uuid,
  vendor_payment_id uuid,
  expense_id uuid,
  -- true = 이 정리가 만든 기록(되돌리면 지움), false = 전에 적어 둔 기록을 이은 것(되돌리면 끊기만)
  created_record boolean NOT NULL DEFAULT false,
  cross_company boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bank_tx_allocations_tx_idx ON public.bank_tx_allocations (transaction_id);
CREATE INDEX IF NOT EXISTS bank_tx_allocations_customer_idx ON public.bank_tx_allocations (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bank_tx_allocations_vendor_idx ON public.bank_tx_allocations (vendor_id) WHERE vendor_id IS NOT NULL;

-- 통장에 찍히는 이름 → 고객·거래처 (사람이 승인할 때 배운다. 추천에만 쓴다)
CREATE TABLE IF NOT EXISTS public.counterparty_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alias text NOT NULL,
  alias_norm text NOT NULL CHECK (char_length(alias_norm) >= 2),
  customer_id uuid REFERENCES public.customers(id) ON DELETE CASCADE,
  vendor_id uuid REFERENCES public.vendors(id) ON DELETE CASCADE,
  hits int NOT NULL DEFAULT 1,
  last_used_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT counterparty_aliases_one_party CHECK ((customer_id IS NULL) <> (vendor_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS counterparty_aliases_customer_uq ON public.counterparty_aliases (alias_norm, customer_id) WHERE customer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS counterparty_aliases_vendor_uq ON public.counterparty_aliases (alias_norm, vendor_id) WHERE vendor_id IS NOT NULL;

-- 「전력」이 들어가면 전기·수도·가스처럼, 지출 분류를 추천하는 규칙
CREATE TABLE IF NOT EXISTS public.bank_category_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  keyword text NOT NULL CHECK (char_length(btrim(keyword)) BETWEEN 2 AND 40),
  category text NOT NULL CHECK (char_length(btrim(category)) BETWEEN 1 AND 30),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_category_rules_keyword_uq ON public.bank_category_rules (lower(btrim(keyword)));

-- 거래처가 돈 받는 통장 (예금주 이름이 상호와 다를 때 추천에 쓴다). 번호는 가려서만 적는다.
-- 거래처 표(vendors)는 읽는 사람이 넓어서 계좌 정보는 거기 두지 않고 이 표에만 둔다.
CREATE TABLE IF NOT EXISTS public.vendor_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  bank_name text,
  account_number_masked text CHECK (account_number_masked IS NULL OR account_number_masked LIKE '%*%'),
  account_holder text NOT NULL CHECK (char_length(btrim(account_holder)) BETWEEN 1 AND 60),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vendor_bank_accounts_vendor_idx ON public.vendor_bank_accounts (vendor_id);

ALTER TABLE public.bank_deposits
  ADD COLUMN IF NOT EXISTS bank_account_id uuid REFERENCES public.bank_accounts(id),
  ADD COLUMN IF NOT EXISTS bank_transaction_id uuid REFERENCES public.bank_transactions(id);
CREATE UNIQUE INDEX IF NOT EXISTS bank_deposits_tx_uq ON public.bank_deposits (bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bank_deposits_amount_idx ON public.bank_deposits (amount, deposited_at);
ALTER TABLE public.vendor_payments
  ADD COLUMN IF NOT EXISTS bank_account_id uuid REFERENCES public.bank_accounts(id),
  ADD COLUMN IF NOT EXISTS bank_transaction_id uuid REFERENCES public.bank_transactions(id);
CREATE INDEX IF NOT EXISTS vendor_payments_bank_tx_idx ON public.vendor_payments (bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS bank_account_id uuid REFERENCES public.bank_accounts(id),
  ADD COLUMN IF NOT EXISTS bank_transaction_id uuid REFERENCES public.bank_transactions(id);
CREATE INDEX IF NOT EXISTS expenses_bank_tx_idx ON public.expenses (bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;

-- ── 4) RLS: 읽기만 열고 쓰기는 아래 함수로만 ───────────────────
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_tx_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.counterparty_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_category_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_bank_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bank_accounts, public.bank_sync_runs, public.bank_transactions, public.bank_tx_allocations,
  public.counterparty_aliases, public.bank_category_rules, public.vendor_bank_accounts FROM anon, authenticated;
GRANT ALL ON public.bank_accounts, public.bank_sync_runs, public.bank_transactions, public.bank_tx_allocations,
  public.counterparty_aliases, public.bank_category_rules, public.vendor_bank_accounts TO service_role;
-- 번호 해시는 화면에 내려보내지 않는다
GRANT SELECT (id, company_id, branch, nickname, bank_code, bank_name, account_number_masked, opening_balance, opening_date, last_bank_balance,
  last_bank_at, sync_provider, sync_status, last_synced_at, is_active, sort_order, created_at, updated_at) ON public.bank_accounts TO authenticated;
GRANT SELECT ON public.bank_sync_runs, public.bank_transactions, public.bank_tx_allocations TO authenticated;
GRANT SELECT, DELETE ON public.counterparty_aliases TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.bank_category_rules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vendor_bank_accounts TO authenticated;

DROP POLICY IF EXISTS "Bank viewers read accounts" ON public.bank_accounts;
CREATE POLICY "Bank viewers read accounts" ON public.bank_accounts FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Bank viewers read runs" ON public.bank_sync_runs;
CREATE POLICY "Bank viewers read runs" ON public.bank_sync_runs FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Bank viewers read transactions" ON public.bank_transactions;
CREATE POLICY "Bank viewers read transactions" ON public.bank_transactions FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Bank viewers read allocations" ON public.bank_tx_allocations;
CREATE POLICY "Bank viewers read allocations" ON public.bank_tx_allocations FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Money staff read aliases" ON public.counterparty_aliases;
CREATE POLICY "Money staff read aliases" ON public.counterparty_aliases FOR SELECT TO authenticated
  USING ((SELECT public._can_view_bank()) OR (SELECT public.has_permission((SELECT auth.uid()), 'view_receivables')));
DROP POLICY IF EXISTS "Bank managers delete aliases" ON public.counterparty_aliases;
CREATE POLICY "Bank managers delete aliases" ON public.counterparty_aliases FOR DELETE TO authenticated USING ((SELECT public._can_manage_bank()));
DROP POLICY IF EXISTS "Bank viewers read rules" ON public.bank_category_rules;
CREATE POLICY "Bank viewers read rules" ON public.bank_category_rules FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Bank managers write rules" ON public.bank_category_rules;
CREATE POLICY "Bank managers write rules" ON public.bank_category_rules FOR ALL TO authenticated
  USING ((SELECT public._can_manage_bank())) WITH CHECK ((SELECT public._can_manage_bank()));
DROP POLICY IF EXISTS "Purchase viewers read vendor accounts" ON public.vendor_bank_accounts;
CREATE POLICY "Purchase viewers read vendor accounts" ON public.vendor_bank_accounts FOR SELECT TO authenticated
  USING ((SELECT public.can_view_purchases()) OR (SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Purchase managers write vendor accounts" ON public.vendor_bank_accounts;
CREATE POLICY "Purchase managers write vendor accounts" ON public.vendor_bank_accounts FOR ALL TO authenticated
  USING ((SELECT public.can_manage_purchases()) OR (SELECT public._can_manage_bank()))
  WITH CHECK ((SELECT public.can_manage_purchases()) OR (SELECT public._can_manage_bank()));

-- ── 5) 작은 도우미 ───────────────────────────────────────────
-- 번호를 숨길 때 쓰는 열쇠는 vault 에만
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'bank_account_key') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'bank_account_key', '회사 통장 번호 해시 열쇠');
  END IF;
END $$;

-- 「(주)업체A」「업체 A」 → 「업체a」 (src/lib/bankReconcile.ts normalizeParty 와 같은 규칙)
CREATE OR REPLACE FUNCTION public._bank_norm_name(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT regexp_replace(lower(regexp_replace(regexp_replace(coalesce(p, ''), '주식회사|유한회사|㈜', '', 'g'), '[(（][^)）]*[)）]', '', 'g')), '[^가-힣a-z0-9]', '', 'g')
$$;

-- 앞 3자리·뒤 6자리만 보이게 (농협 문자와 같은 모양: 301-****-0000-00)
CREATE OR REPLACE FUNCTION public._bank_mask(p_digits text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN length(p_digits) = 13 THEN left(p_digits, 3) || '-****-' || substr(p_digits, 8, 4) || '-' || right(p_digits, 2)
              ELSE left(p_digits, 3) || '-' || repeat('*', length(p_digits) - 9) || '-' || right(p_digits, 6) END
$$;

-- 가린 번호끼리 같은 통장인지: 자릿수가 같고, 둘 다 보이는 자리는 모두 같고, 그런 자리가 5개 이상
CREATE OR REPLACE FUNCTION public._bank_mask_match(p_a text, p_b text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  _a text := regexp_replace(translate(lower(coalesce(p_a, '')), 'x', '*'), '[^0-9*]', '', 'g');
  _b text := regexp_replace(translate(lower(coalesce(p_b, '')), 'x', '*'), '[^0-9*]', '', 'g');
  _n int := 0; _x text; _y text;
BEGIN
  IF length(_a) < 10 OR length(_a) <> length(_b) THEN RETURN false; END IF;
  FOR i IN 1..length(_a) LOOP
    _x := substr(_a, i, 1); _y := substr(_b, i, 1);
    CONTINUE WHEN _x = '*' OR _y = '*';
    IF _x <> _y THEN RETURN false; END IF;
    _n := _n + 1;
  END LOOP;
  RETURN _n >= 5;
END $$;

-- 문자에 찍힌 번호 → 등록한 통장 (딱 하나일 때만)
CREATE OR REPLACE FUNCTION public._bank_find_account(p_hint text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN count(*) = 1 THEN (array_agg(a.id))[1] END
    FROM public.bank_accounts a WHERE a.is_active AND public._bank_mask_match(a.account_number_masked, p_hint)
$$;

-- 같은 거래인지 보는 열쇠 (src/lib/bankExcel.ts txFingerprint 와 같은 모양)
CREATE OR REPLACE FUNCTION public._bank_fingerprint(p_account uuid, p_dir text, p_at timestamptz, p_timed boolean, p_amount bigint, p_balance bigint, p_name text, p_seq int)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT concat_ws('|', p_account::text, p_dir,
    to_char(p_at AT TIME ZONE 'Asia/Seoul', CASE WHEN p_timed THEN 'YYYYMMDDHH24MI' ELSE 'YYYYMMDD' END),
    p_amount::text, coalesce(p_balance::text, 'n:' || public._bank_norm_name(p_name)), greatest(coalesce(p_seq, 1), 1)::text)
$$;

CREATE OR REPLACE FUNCTION public._bank_account_label(p_account uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT nickname FROM public.bank_accounts WHERE id = p_account
$$;

-- 고객·거래처와 지난 1년 거래한 사업장의 사업자들. 지점(부품 창고·매입 지점)을 그 지점 통장의 사업자로 바꿔 본다.
-- 고객은 지점 기록이 없으면 견적서에 고른 사업자를 본다. 모르면 빈 목록 (배지를 붙이지 않는다).
CREATE OR REPLACE FUNCTION public._bank_party_companies(p_kind text, p_id uuid)
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _b text[]; _c uuid[]; _from date := (now() AT TIME ZONE 'Asia/Seoul')::date - 365;
BEGIN
  IF p_kind = 'customer' THEN
    SELECT array_agg(DISTINCT x.branch) INTO _b FROM (
      SELECT s.branch FROM public.part_sales s WHERE s.customer_id = p_id AND s.sale_date >= _from
      UNION SELECT rp.branch FROM public.repairs r JOIN public.repair_parts rp ON rp.repair_id = r.id JOIN public.machines m ON m.id = r.machine_id
             WHERE coalesce(r.bill_customer_id, m.customer_id) = p_id AND r.repair_date >= _from) x WHERE x.branch IS NOT NULL;
  ELSE
    SELECT array_agg(DISTINCT p.branch) INTO _b FROM public.purchases p
     WHERE p.vendor_id = p_id AND p.purchase_date >= _from AND NOT p.is_return AND p.branch IS NOT NULL;
  END IF;
  SELECT array_agg(DISTINCT a.company_id) INTO _c FROM public.bank_accounts a WHERE a.is_active AND a.branch = ANY (_b);
  IF _c IS NULL AND p_kind = 'customer' THEN
    SELECT array_agg(DISTINCT q.company_id) INTO _c FROM public.quotes q
     WHERE q.customer_id = p_id AND q.company_id IS NOT NULL AND q.quote_date >= _from;
  END IF;
  RETURN coalesce(_c, '{}'::uuid[]);
END $$;

CREATE OR REPLACE FUNCTION public._bank_is_cross(p_account uuid, p_kind text, p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT cardinality(x.c) > 0 AND NOT (a.company_id = ANY (x.c))
                     FROM public.bank_accounts a, LATERAL (SELECT public._bank_party_companies(p_kind, p_id) AS c) x WHERE a.id = p_account), false)
$$;

-- 월마감(0102)한 날짜의 통장 거래는 정리하거나 되돌리지 못한다
CREATE OR REPLACE FUNCTION public._bank_open_check(p_date date)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public._is_closed_date(p_date) THEN PERFORM public._close_refuse(p_date, '통장 거래 정리는'); END IF;
END $$;

CREATE OR REPLACE FUNCTION public._bank_learn_alias(p_name text, p_customer uuid, p_vendor uuid, p_step int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n text := public._bank_norm_name(p_name); _own text;
BEGIN
  IF length(_n) < 2 OR (p_customer IS NULL) = (p_vendor IS NULL) THEN RETURN; END IF;
  IF p_step < 0 THEN
    DELETE FROM public.counterparty_aliases WHERE alias_norm = _n AND customer_id IS NOT DISTINCT FROM p_customer AND vendor_id IS NOT DISTINCT FROM p_vendor AND hits <= 1;
    UPDATE public.counterparty_aliases SET hits = hits - 1 WHERE alias_norm = _n AND customer_id IS NOT DISTINCT FROM p_customer AND vendor_id IS NOT DISTINCT FROM p_vendor;
    RETURN;
  END IF;
  SELECT coalesce((SELECT name FROM public.customers WHERE id = p_customer), (SELECT name FROM public.vendors WHERE id = p_vendor)) INTO _own;
  IF public._bank_norm_name(_own) = _n THEN RETURN; END IF;
  UPDATE public.counterparty_aliases SET hits = hits + 1, last_used_at = now()
   WHERE alias_norm = _n AND customer_id IS NOT DISTINCT FROM p_customer AND vendor_id IS NOT DISTINCT FROM p_vendor;
  IF NOT FOUND THEN
    INSERT INTO public.counterparty_aliases (alias, alias_norm, customer_id, vendor_id) VALUES (left(btrim(p_name), 60), _n, p_customer, p_vendor);
  END IF;
END $$;

REVOKE ALL ON FUNCTION public._bank_norm_name(text), public._bank_mask(text), public._bank_mask_match(text, text), public._bank_find_account(text),
  public._bank_fingerprint(uuid, text, timestamptz, boolean, bigint, bigint, text, int), public._bank_account_label(uuid),
  public._bank_party_companies(text, uuid), public._bank_is_cross(uuid, text, uuid), public._bank_open_check(date),
  public._bank_learn_alias(text, uuid, uuid, int) FROM PUBLIC, anon, authenticated;
-- 입금 승인(approve_bank_deposit, INVOKER)이 입금 줄에 통장 이름을 적을 때 쓴다 (이름만 돌려준다)
GRANT EXECUTE ON FUNCTION public._bank_account_label(uuid) TO authenticated;

-- ── 6) 지키는 트리거 ─────────────────────────────────────────
-- 통장 거래: 지울 수 없고, 은행이 적은 값은 고칠 수 없고, 정리(pending → 그 밖)는 로그인한 사람만 한다.
--  app.bank_ingest = 거래를 넣거나 문자로 먼저 온 줄을 엑셀 값으로 맞출 때, app.bank_derive = 사람이 처리한 입금 결과를 따라갈 때
CREATE OR REPLACE FUNCTION public.bank_transactions_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION '통장 거래는 지울 수 없어요'; END IF;
  NEW.tx_date := (NEW.occurred_at AT TIME ZONE 'Asia/Seoul')::date;
  IF TG_OP = 'UPDATE' AND coalesce(current_setting('app.bank_ingest', true), '') <> 'on'
     AND (NEW.bank_account_id, NEW.direction, NEW.amount, NEW.occurred_at, NEW.balance_after, NEW.counterparty, NEW.description, NEW.memo, NEW.source, NEW.tx_fingerprint, NEW.raw_text)
         IS DISTINCT FROM (OLD.bank_account_id, OLD.direction, OLD.amount, OLD.occurred_at, OLD.balance_after, OLD.counterparty, OLD.description, OLD.memo, OLD.source, OLD.tx_fingerprint, OLD.raw_text) THEN
    RAISE EXCEPTION '통장 거래의 날짜·금액은 고칠 수 없어요';
  END IF;
  IF NEW.match_status <> 'pending' AND (TG_OP = 'INSERT' OR NEW.match_status IS DISTINCT FROM OLD.match_status) THEN
    IF NEW.match_type = 'pre_switch' THEN
      IF NEW.tx_date >= public.ledger_switch_date() THEN RAISE EXCEPTION '장부 전환일 뒤 거래는 직접 정리해 주세요'; END IF;
    ELSIF auth.uid() IS NULL AND coalesce(current_setting('app.bank_derive', true), '') <> 'on' THEN
      RAISE EXCEPTION '통장 거래는 직원이 확인해야 정리할 수 있어요';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_bank_transactions_guard ON public.bank_transactions;
CREATE TRIGGER trg_bank_transactions_guard BEFORE INSERT OR UPDATE OR DELETE ON public.bank_transactions
  FOR EACH ROW EXECUTE FUNCTION public.bank_transactions_guard();

-- 입금: 처리는 로그인한 사람만, 통장 거래와 잇는 것은 넣는 함수만. 통장 간 이체로 정리한 입금은 「통장·자금」에서만 되돌린다
CREATE OR REPLACE FUNCTION public.bank_deposits_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _new_link boolean := CASE WHEN TG_OP = 'INSERT' THEN NEW.bank_transaction_id IS NOT NULL OR NEW.bank_account_id IS NOT NULL
                                  ELSE (NEW.bank_transaction_id, NEW.bank_account_id) IS DISTINCT FROM (OLD.bank_transaction_id, OLD.bank_account_id) END;
BEGIN
  IF _new_link AND coalesce(current_setting('app.bank_ingest', true), '') <> 'on' THEN RAISE EXCEPTION '입금과 통장 거래는 저절로 이어져요. 직접 바꿀 수 없어요'; END IF;
  IF NEW.status <> 'pending' AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) AND auth.uid() IS NULL THEN
    RAISE EXCEPTION '입금은 직원이 확인해야 처리할 수 있어요';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NEW.bank_transaction_id IS NOT NULL
     AND coalesce(current_setting('app.bank_match', true), '') <> 'on'
     AND EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.id = NEW.bank_transaction_id AND t.match_type = 'internal_transfer') THEN
    RAISE EXCEPTION '우리 통장끼리 옮긴 돈으로 정리한 입금이에요. 통장·자금에서 그 이체를 되돌려 주세요';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_bank_deposits_guard ON public.bank_deposits;
CREATE TRIGGER trg_bank_deposits_guard BEFORE INSERT OR UPDATE ON public.bank_deposits
  FOR EACH ROW EXECUTE FUNCTION public.bank_deposits_guard();

-- 입금 처리 결과를 통장 원장에 옮긴다 (승인 → 고객 배정, 미수금 아님 → 제외, 되돌리기 → 다시 대기)
CREATE OR REPLACE FUNCTION public._bank_sync_deposit(p_deposit uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.bank_deposits; _t public.bank_transactions; _cross boolean := false; _prev text := coalesce(current_setting('app.bank_derive', true), '');
BEGIN
  SELECT * INTO _d FROM public.bank_deposits WHERE id = p_deposit;
  IF _d.bank_transaction_id IS NULL THEN RETURN; END IF;
  SELECT * INTO _t FROM public.bank_transactions WHERE id = _d.bank_transaction_id FOR UPDATE;
  IF _t.match_type IN ('internal_transfer', 'pre_switch') THEN RETURN; END IF;
  DELETE FROM public.bank_tx_allocations WHERE transaction_id = _t.id;
  IF _d.status = 'approved' THEN
    INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, customer_id, finance_payment_id, created_record, cross_company, created_by)
    SELECT _t.id, 'customer', (a->>'amount')::bigint, f.customer_id, (a->>'payment_id')::uuid, true,
           CASE WHEN f.customer_id IS NULL THEN false ELSE public._bank_is_cross(_t.bank_account_id, 'customer', f.customer_id) END, _d.decided_by
      FROM jsonb_array_elements(_d.allocations) a LEFT JOIN public.finance_records f ON f.id = (a->>'finance_id')::uuid;
    SELECT coalesce(bool_or(cross_company), false) INTO _cross FROM public.bank_tx_allocations WHERE transaction_id = _t.id;
  END IF;
  PERFORM set_config('app.bank_derive', 'on', true);
  UPDATE public.bank_transactions
     SET match_status = CASE _d.status WHEN 'approved' THEN 'matched' WHEN 'ignored' THEN 'ignored' ELSE 'pending' END,
         match_type = CASE _d.status WHEN 'approved' THEN 'customer' WHEN 'ignored' THEN 'none' END,
         cross_company = _cross, decided_by = _d.decided_by, decided_at = _d.decided_at,
         decided_by_name = CASE WHEN _d.decided_by IS NULL THEN NULL ELSE public._actor_name(_d.decided_by) END
   WHERE id = _t.id;
  PERFORM set_config('app.bank_derive', _prev, true);
END $$;
REVOKE ALL ON FUNCTION public._bank_sync_deposit(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bank_deposits_after()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.bank_transaction_id IS DISTINCT FROM OLD.bank_transaction_id THEN
    PERFORM public._bank_sync_deposit(NEW.id);
  END IF;
  -- 남의 이름으로 들어온 돈을 한 번 승인하면 다음부터 그 고객을 추천한다
  IF NEW.status = 'approved' AND OLD.status <> 'approved' THEN PERFORM public._bank_learn_alias(NEW.depositor_name, NEW.customer_id, NULL, 1);
  ELSIF OLD.status = 'approved' AND NEW.status <> 'approved' THEN PERFORM public._bank_learn_alias(OLD.depositor_name, OLD.customer_id, NULL, -1);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_bank_deposits_after ON public.bank_deposits;
CREATE TRIGGER trg_bank_deposits_after AFTER UPDATE OF status, bank_transaction_id ON public.bank_deposits
  FOR EACH ROW EXECUTE FUNCTION public.bank_deposits_after();

-- 통장 거래와 이어진 거래처 출금·지출: 금액·날짜를 고치거나 지우려면 먼저 통장에서 되돌린다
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
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_bank_link_guard ON public.vendor_payments;
CREATE TRIGGER trg_bank_link_guard BEFORE INSERT OR UPDATE OR DELETE ON public.vendor_payments
  FOR EACH ROW EXECUTE FUNCTION public.bank_linked_guard('paid_date');
DROP TRIGGER IF EXISTS trg_bank_link_guard ON public.expenses;
CREATE TRIGGER trg_bank_link_guard BEFORE INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.bank_linked_guard('expense_date');

DROP TRIGGER IF EXISTS set_bank_accounts_updated_at ON public.bank_accounts;
CREATE TRIGGER set_bank_accounts_updated_at BEFORE UPDATE ON public.bank_accounts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 변경 기록: 통장은 설정을 바꿀 때만(문자마다 바뀌는 마지막 잔액은 빼고), 거래·입금은 사람이 처리한 것만
DROP TRIGGER IF EXISTS trg_audit ON public.bank_accounts;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE OF company_id, branch, nickname, bank_name, account_number_masked, opening_balance, opening_date, is_active
  ON public.bank_accounts FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.bank_transactions;
CREATE TRIGGER trg_audit AFTER UPDATE ON public.bank_transactions FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.bank_deposits;
CREATE TRIGGER trg_audit AFTER UPDATE OR DELETE ON public.bank_deposits FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.bank_tx_allocations;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.bank_tx_allocations FOR EACH ROW EXECUTE FUNCTION public.audit_row();

REVOKE ALL ON FUNCTION public.bank_transactions_guard(), public.bank_deposits_guard(), public.bank_deposits_after(), public.bank_linked_guard()
  FROM PUBLIC, anon, authenticated;

-- ── 7) 통장 등록 (관리자) ─────────────────────────────────────
-- p = {id?, company_id, branch?, nickname, bank_name?, bank_code?, account_number?(새로 넣거나 바꿀 때만), opening_balance, opening_date, is_active?, sort_order?}
CREATE OR REPLACE FUNCTION public.save_bank_account(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _id uuid := nullif(p->>'id', '')::uuid;
  _num text := regexp_replace(coalesce(p->>'account_number', ''), '\D', '', 'g');
  _key text; _hash text; _mask text; _old public.bank_accounts;
  _name text := btrim(coalesce(p->>'nickname', ''));
  _open date := nullif(p->>'opening_date', '')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '통장 등록은 관리자만 할 수 있어요'; END IF;
  IF nullif(p->>'company_id', '') IS NULL THEN RAISE EXCEPTION '어느 사업자 통장인지 골라 주세요'; END IF;
  IF _name = '' THEN RAISE EXCEPTION '통장 이름을 적어 주세요'; END IF;
  IF _open IS NULL THEN RAISE EXCEPTION '기준일을 적어 주세요'; END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO _old FROM public.bank_accounts WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '통장을 찾지 못했어요'; END IF;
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
   WHERE d.bank_account_id IS NULL
     AND public._bank_find_account(substring(d.raw_text FROM '[0-9]{2,6}-[0-9*]{2,6}-[0-9*]{2,8}(?:-[0-9*]{1,4})?')) = _id;
  PERFORM set_config('app.bank_ingest', '', true);
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.save_bank_account(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_bank_account(jsonb) TO authenticated;

-- ── 8) 거래 넣기 ─────────────────────────────────────────────
-- 한 줄 넣기. 돌려주는 결과: inserted / merged(문자로 먼저 온 줄과 합침) / duplicate / before_opening
--  p_source 'sms' = 문자, 'excel'·'api' = 은행 자료. r.deposit_source = 입금 확인 목록에 적을 출처
CREATE OR REPLACE FUNCTION public._bank_ingest_row(p_account uuid, r jsonb, p_source text, p_run uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _a public.bank_accounts; _x public.bank_transactions; _dep uuid; _id uuid; _res text;
  _dir text := r->>'direction';
  _amt bigint := (r->>'amount')::bigint;
  _at timestamptz := (r->>'occurred_at')::timestamptz;
  _timed boolean := coalesce((r->>'time_known')::boolean, true);
  _bal bigint := nullif(r->>'balance_after', '')::bigint;
  _name text := nullif(left(btrim(coalesce(r->>'counterparty', '')), 100), '');
  _desc text := nullif(left(btrim(coalesce(r->>'description', '')), 200), '');
  _memo text := nullif(left(btrim(coalesce(r->>'memo', '')), 200), '');
  _date date; _fp text; _pre boolean := false;
BEGIN
  IF _dir IS NULL OR _dir NOT IN ('in', 'out') OR _amt IS NULL OR _amt <= 0 OR _at IS NULL THEN RAISE EXCEPTION '거래 줄의 날짜·금액을 확인해 주세요'; END IF;
  SELECT * INTO _a FROM public.bank_accounts WHERE id = p_account;
  _date := (_at AT TIME ZONE 'Asia/Seoul')::date;
  IF _date < _a.opening_date THEN RETURN jsonb_build_object('result', 'before_opening', 'pre_switch', false); END IF;
  _fp := public._bank_fingerprint(p_account, _dir, _at, _timed, _amt, _bal, _name, coalesce((r->>'seq')::int, 1));

  SELECT * INTO _x FROM public.bank_transactions WHERE tx_fingerprint = _fp FOR UPDATE;
  IF NOT FOUND THEN
    -- 문자와 은행 자료는 시각이 조금 달라도(5분) 금액과 잔액, 잔액을 모르면 이름까지 같으면 같은 거래
    SELECT * INTO _x FROM public.bank_transactions t
     WHERE t.bank_account_id = p_account AND t.direction = _dir AND t.amount = _amt AND (t.source = 'sms') <> (p_source = 'sms')
       AND CASE WHEN _timed AND t.time_known THEN abs(extract(epoch FROM t.occurred_at - _at)) <= 300 ELSE t.tx_date = _date END
       AND CASE WHEN _bal IS NOT NULL AND t.balance_after IS NOT NULL THEN t.balance_after = _bal
                ELSE length(public._bank_norm_name(_name)) >= 2 AND public._bank_norm_name(t.counterparty) = public._bank_norm_name(_name) END
     ORDER BY abs(extract(epoch FROM t.occurred_at - _at)) LIMIT 1 FOR UPDATE;
  END IF;

  PERFORM set_config('app.bank_ingest', 'on', true);
  IF _x.id IS NOT NULL THEN
    _id := _x.id; _res := 'duplicate';
    IF _x.source = 'sms' AND p_source <> 'sms' THEN
      -- 문자로 먼저 온 줄을 은행 자료의 시각·내용으로 맞춘다. 이미 정리한 줄은 날짜가 바뀌지 않을 때만 시각을 맞춘다
      _res := 'merged';
      UPDATE public.bank_transactions t SET
          occurred_at = CASE WHEN t.match_status = 'pending' OR t.tx_date = _date THEN _at ELSE t.occurred_at END,
          time_known = CASE WHEN t.match_status = 'pending' OR t.tx_date = _date THEN _timed ELSE t.time_known END,
          balance_after = coalesce(_bal, t.balance_after), counterparty = coalesce(_name, t.counterparty), description = coalesce(_desc, t.description),
          memo = coalesce(_memo, t.memo), source = p_source, tx_fingerprint = _fp, line_no = (r->>'line_no')::int, sync_run_id = p_run,
          external_tx_id = coalesce(nullif(r->>'external_tx_id', ''), t.external_tx_id)
       WHERE t.id = _id;
    END IF;
  ELSE
    _res := 'inserted';
    _pre := _date < public.ledger_switch_date();
    INSERT INTO public.bank_transactions (bank_account_id, direction, amount, occurred_at, tx_date, time_known, balance_after, counterparty, description, memo,
      source, external_tx_id, tx_fingerprint, line_no, match_status, match_type, raw_text, sync_run_id)
    VALUES (p_account, _dir, _amt, _at, _date, _timed, _bal, _name, _desc, _memo, p_source, nullif(r->>'external_tx_id', ''), _fp, (r->>'line_no')::int,
      CASE WHEN _pre THEN 'ignored' ELSE 'pending' END, CASE WHEN _pre THEN 'pre_switch' END, nullif(left(coalesce(r->>'raw_text', ''), 2000), ''), p_run)
    RETURNING id INTO _id;
  END IF;

  IF _dir = 'in' THEN
    SELECT id INTO _dep FROM public.bank_deposits WHERE bank_transaction_id = _id;
    IF _dep IS NULL THEN
      SELECT d.id INTO _dep FROM public.bank_deposits d
       WHERE d.bank_transaction_id IS NULL AND d.amount = _amt AND (d.bank_account_id IS NULL OR d.bank_account_id = p_account)
         AND CASE WHEN _timed THEN abs(extract(epoch FROM d.deposited_at - _at)) <= 300 ELSE (d.deposited_at AT TIME ZONE 'Asia/Seoul')::date = _date END
         AND CASE WHEN _bal IS NOT NULL AND d.balance IS NOT NULL THEN d.balance = _bal
                  ELSE length(public._bank_norm_name(_name)) >= 2 AND public._bank_norm_name(d.depositor_name) = public._bank_norm_name(_name) END
       ORDER BY abs(extract(epoch FROM d.deposited_at - _at)) LIMIT 1 FOR UPDATE;
      IF _dep IS NOT NULL THEN
        UPDATE public.bank_deposits SET bank_account_id = p_account, bank_transaction_id = _id WHERE id = _dep;
      ELSIF p_source = 'sms' OR _date >= public.ledger_switch_date() THEN
        INSERT INTO public.bank_deposits (source, bank, depositor_name, amount, deposited_at, balance, raw_text, dedupe_key, bank_account_id, bank_transaction_id)
        VALUES (coalesce(nullif(r->>'deposit_source', ''), p_source), coalesce(nullif(r->>'bank', ''), '농협'), _name, _amt, _at, _bal,
                coalesce(nullif(left(coalesce(r->>'raw_text', ''), 2000), ''), nullif(concat_ws(' · ', _desc, _memo), ''), '은행 거래내역'),
                coalesce(nullif(r->>'dedupe_key', ''), 'tx|' || _fp), p_account, _id)
        RETURNING id INTO _dep;
      END IF;
    END IF;
  END IF;
  PERFORM set_config('app.bank_ingest', '', true);

  IF _res <> 'duplicate' AND _bal IS NOT NULL THEN
    UPDATE public.bank_accounts SET last_bank_balance = _bal, last_bank_at = _at WHERE id = p_account AND (last_bank_at IS NULL OR last_bank_at <= _at);
  END IF;
  RETURN jsonb_build_object('result', _res, 'tx_id', _id, 'deposit_id', _dep, 'pre_switch', _pre);
END $$;
REVOKE ALL ON FUNCTION public._bank_ingest_row(uuid, jsonb, text, uuid) FROM PUBLIC, anon, authenticated;

-- 은행 자료(엑셀, 나중에 API) 한 번에 넣기. 같은 파일을 다시 올려도 늘어나지 않는다.
CREATE OR REPLACE FUNCTION public.upsert_bank_transactions(p_account uuid, p_rows jsonb, p_file text DEFAULT NULL, p_source text DEFAULT 'excel')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _run uuid; _r jsonb; _x jsonb; _n int; _ins int := 0; _mer int := 0; _dup int := 0; _bef int := 0; _pre int := 0;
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
  VALUES (p_account, p_source, left(p_file, 200), _n, CASE WHEN auth.uid() IS NULL THEN NULL ELSE public._actor_name(auth.uid()) END) RETURNING id INTO _run;
  FOR _r IN SELECT e FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS t(e, i) ORDER BY i LOOP
    _x := public._bank_ingest_row(p_account, _r, p_source, _run);
    CASE _x->>'result' WHEN 'inserted' THEN _ins := _ins + 1; WHEN 'merged' THEN _mer := _mer + 1; WHEN 'duplicate' THEN _dup := _dup + 1; ELSE _bef := _bef + 1; END CASE;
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
  UPDATE public.bank_sync_runs SET from_date = _from, to_date = _to, inserted = _ins, merged = _mer, duplicate = _dup, before_opening = _bef, pre_switch = _pre,
    file_balance = (_last->>'balance_after')::bigint, book_balance = _book WHERE id = _run;
  UPDATE public.bank_accounts SET sync_status = 'ok', last_synced_at = now() WHERE id = p_account;
  RETURN jsonb_build_object('run_id', _run, 'total', _n, 'inserted', _ins, 'merged', _mer, 'duplicate', _dup, 'before_opening', _bef, 'pre_switch', _pre,
    'file_balance', (_last->>'balance_after')::bigint, 'book_balance', _book);
END $$;
REVOKE ALL ON FUNCTION public.upsert_bank_transactions(uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_bank_transactions(uuid, jsonb, text, text) TO authenticated, service_role;

-- 은행 문자 한 통 (deposit-sms 서버 기능, 또는 「문자 붙여넣기」). 등록한 통장 문자일 때만 원장에 넣는다.
-- 통장을 못 찾으면 result 'no_account' 만 돌려주고, 부른 쪽이 예전처럼 입금만 저장한다(출금은 저장하지 않는다 — 개인 통장 문자일 수 있다).
CREATE OR REPLACE FUNCTION public.record_bank_sms(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _acc uuid; _dep uuid; _x jsonb; _in boolean := coalesce(p->>'direction', '') = 'in';
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public._can_manage_bank() OR (_in AND public._can_manage_receivables())) THEN RAISE EXCEPTION '문자를 넣을 권한이 없어요'; END IF;
  _acc := public._bank_find_account(p->>'account_hint');
  IF _acc IS NULL THEN RETURN jsonb_build_object('result', 'no_account'); END IF;
  PERFORM 1 FROM public.bank_accounts WHERE id = _acc FOR UPDATE;
  IF _in THEN
    SELECT id INTO _dep FROM public.bank_deposits WHERE dedupe_key = p->>'dedupe_key';
    IF _dep IS NOT NULL THEN
      PERFORM set_config('app.bank_ingest', 'on', true);
      UPDATE public.bank_deposits SET bank_account_id = _acc WHERE id = _dep AND bank_account_id IS NULL;
      PERFORM set_config('app.bank_ingest', '', true);
      RETURN jsonb_build_object('result', 'duplicate', 'deposit_id', _dep);
    END IF;
  END IF;
  _x := public._bank_ingest_row(_acc, p, 'sms', NULL);
  -- 기준일 전 문자는 통장 원장에 못 넣으니 예전처럼 입금만
  IF _x->>'result' = 'before_opening' THEN RETURN jsonb_build_object('result', 'no_account'); END IF;
  RETURN _x || jsonb_build_object('account', public._bank_account_label(_acc));
END $$;
REVOKE ALL ON FUNCTION public.record_bank_sms(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_bank_sms(jsonb) TO authenticated, service_role;

-- ── 9) 입금 승인: 받은 통장 이름을 남긴다 (나머지는 0067 과 같다) ──
CREATE OR REPLACE FUNCTION public.approve_bank_deposit(_deposit_id uuid, _allocations jsonb)
RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  _dep public.bank_deposits; _a jsonb; _fid uuid; _amt bigint; _rec public.finance_records; _sum bigint := 0; _pid uuid;
  _done jsonb := '[]'::jsonb; _customer uuid; _paid_date date; _bank text;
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

  FOR _a IN SELECT * FROM jsonb_array_elements(_allocations) LOOP
    _fid := (_a->>'finance_id')::uuid;
    _amt := (_a->>'amount')::bigint;
    IF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION '나눠 넣을 금액을 확인해주세요'; END IF;
    SELECT * INTO _rec FROM public.finance_records WHERE id = _fid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '미수금을 찾을 수 없어요'; END IF;
    IF _rec.is_paid OR _amt > (_rec.amount - _rec.paid_amount) THEN
      RAISE EXCEPTION '미수금 잔액보다 많이 넣을 수 없어요 (잔액 %원)', (_rec.amount - _rec.paid_amount);
    END IF;
    _sum := _sum + _amt;
    _customer := COALESCE(_customer, _rec.customer_id);
    INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, bank_account)
    VALUES (_fid, _amt, _paid_date, '계좌이체',
            left('계좌 입금 매칭 · ' || _dep.bank || ' · 입금자 ' || COALESCE(_dep.depositor_name, '-'), 200), auth.uid(), _bank)
    RETURNING id INTO _pid;
    _done := _done || jsonb_build_object('finance_id', _fid, 'amount', _amt, 'payment_id', _pid);
  END LOOP;

  IF _sum > _dep.amount THEN RAISE EXCEPTION '입금액보다 많이 나눠 넣을 수 없어요'; END IF;
  UPDATE public.bank_deposits
     SET status = 'approved', customer_id = _customer, allocations = _done,
         unallocated_amount = _dep.amount - _sum, decided_by = auth.uid(), decided_at = now()
   WHERE id = _deposit_id;
END $$;

-- ── 10) 출금 정리 ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._bank_take_outflow(p_tx uuid)
RETURNS public.bank_transactions LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.bank_transactions;
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '출금을 정리할 권한이 없어요'; END IF;
  SELECT * INTO _t FROM public.bank_transactions WHERE id = p_tx FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '통장 거래를 찾지 못했어요'; END IF;
  IF _t.direction <> 'out' THEN RAISE EXCEPTION '출금만 여기서 정리해요. 입금은 미수금 관리에서 확인해 주세요'; END IF;
  IF _t.match_status <> 'pending' THEN RAISE EXCEPTION '이미 정리한 출금이에요'; END IF;
  PERFORM public._bank_open_check(_t.tx_date);
  RETURN _t;
END $$;
CREATE OR REPLACE FUNCTION public._bank_close_outflow(p_tx uuid, p_type text, p_note text, p_card uuid DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.bank_transactions SET match_status = CASE p_type WHEN 'none' THEN 'ignored' ELSE 'matched' END, match_type = p_type, card_id = p_card,
    note = nullif(left(btrim(coalesce(p_note, '')), 200), ''), decided_by = auth.uid(), decided_by_name = public._actor_name(auth.uid()), decided_at = now(),
    cross_company = coalesce((SELECT bool_or(a.cross_company) FROM public.bank_tx_allocations a WHERE a.transaction_id = p_tx), false)
   WHERE id = p_tx
$$;
REVOKE ALL ON FUNCTION public._bank_take_outflow(uuid), public._bank_close_outflow(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- 거래처에 보낸 돈: vendor_payments 만 만든다. 지출(expenses)은 매입 때 이미 들어가 있으니 절대 만들지 않는다.
-- p = {tx_id, allocations:[{vendor_id, amount}], existing_payment_ids:[…], note, force}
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

-- 지출: 새로 적거나(lines), 이미 적은 지출과 잇는다(existing_expense_ids)
-- p = {tx_id, lines:[{category, description, vendor, amount, vat, branch, notes}], existing_expense_ids:[…], note, force}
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

-- 카드대금: 쓴 날 지출로 이미 들어가 있으니 지출을 만들지 않고 어느 카드 대금인지만 적는다
CREATE OR REPLACE FUNCTION public.approve_bank_outflow_card_settlement(p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.bank_transactions := public._bank_take_outflow((p->>'tx_id')::uuid); _card uuid := nullif(p->>'card_id', '')::uuid;
BEGIN
  IF _card IS NULL OR NOT EXISTS (SELECT 1 FROM public.company_cards WHERE id = _card) THEN RAISE EXCEPTION '어느 카드 대금인지 골라 주세요'; END IF;
  INSERT INTO public.bank_tx_allocations (transaction_id, kind, amount, card_id) VALUES (_t.id, 'card_settlement', _t.amount, _card);
  PERFORM public._bank_close_outflow(_t.id, 'card_settlement', p->>'note', _card);
END $$;

-- 우리 통장끼리 옮긴 돈: 매출·비용·미수·미지급에 넣지 않는다. 사업자가 다르면 inter_company.
-- 받은 쪽 줄이 아직 없으면 받은 통장만 적어 두고(to_account_id), 나중에 그 줄이 들어오면 같은 함수로 짝을 잇는다.
-- p = {tx_id, pair_tx_id?, to_account_id?, note}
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
  ELSE
    _t := public._bank_take_outflow((p->>'tx_id')::uuid);
  END IF;
  IF _pair IS NOT NULL THEN
    SELECT * INTO _in FROM public.bank_transactions WHERE id = _pair FOR UPDATE;
    IF NOT FOUND OR _in.direction <> 'in' THEN RAISE EXCEPTION '받은 쪽 입금을 찾지 못했어요'; END IF;
    IF _in.match_status <> 'pending' THEN RAISE EXCEPTION '받은 쪽 입금이 이미 처리됐어요. 미수금 관리에서 먼저 되돌려 주세요'; END IF;
    IF _in.amount <> _t.amount THEN RAISE EXCEPTION '보낸 돈과 받은 돈의 금액이 달라요'; END IF;
    IF abs(_in.tx_date - _t.tx_date) > 3 THEN RAISE EXCEPTION '보낸 날과 받은 날이 너무 멀어요'; END IF;
    PERFORM public._bank_open_check(_in.tx_date);
    _to := _in.bank_account_id;
  END IF;
  IF _to IS NULL THEN RAISE EXCEPTION '어느 통장으로 옮겼는지 골라 주세요'; END IF;
  IF _to = _t.bank_account_id THEN RAISE EXCEPTION '같은 통장으로는 옮길 수 없어요'; END IF;
  SELECT a.company_id <> b.company_id INTO _inter FROM public.bank_accounts a, public.bank_accounts b WHERE a.id = _t.bank_account_id AND b.id = _to;
  IF _inter IS NULL THEN RAISE EXCEPTION '통장을 찾지 못했어요'; END IF;
  UPDATE public.bank_transactions SET match_status = 'matched', match_type = 'internal_transfer', pair_tx_id = _pair, to_account_id = _to, inter_company = _inter,
    note = coalesce(nullif(left(btrim(coalesce(p->>'note', '')), 200), ''), note), decided_by = auth.uid(), decided_by_name = public._actor_name(auth.uid()), decided_at = now()
   WHERE id = _t.id;
  IF _pair IS NOT NULL THEN
    UPDATE public.bank_transactions SET match_status = 'matched', match_type = 'internal_transfer', pair_tx_id = _t.id, inter_company = _inter,
      decided_by = auth.uid(), decided_by_name = public._actor_name(auth.uid()), decided_at = now() WHERE id = _pair;
    PERFORM set_config('app.bank_match', 'on', true);
    UPDATE public.bank_deposits SET status = 'ignored', decided_by = auth.uid(), decided_at = now(),
      note = CASE WHEN _inter THEN '사업자간 이체' ELSE '우리 통장 간 이체' END WHERE bank_transaction_id = _pair;
    PERFORM set_config('app.bank_match', '', true);
  END IF;
END $$;

-- 장부에 넣지 않을 출금 (이유 필수)
CREATE OR REPLACE FUNCTION public.ignore_bank_outflow(p_tx uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.bank_transactions := public._bank_take_outflow(p_tx);
BEGIN
  IF length(btrim(coalesce(p_note, ''))) < 2 THEN RAISE EXCEPTION '장부에 넣지 않는 이유를 적어 주세요'; END IF;
  PERFORM public._bank_close_outflow(_t.id, 'none', p_note);
END $$;

-- 되돌리기: 이 정리가 만든 기록은 지우고, 전에 적어 둔 기록은 끊기만 한다. 이체는 짝까지 함께.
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
  FOR _d IN SELECT tx_date FROM public.bank_transactions WHERE id = ANY (_ids) LOOP PERFORM public._bank_open_check(_d); END LOOP;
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

REVOKE ALL ON FUNCTION public.approve_bank_outflow_vendor(jsonb), public.approve_bank_outflow_expense(jsonb), public.approve_bank_outflow_card_settlement(jsonb),
  public.approve_bank_outflow_transfer(jsonb), public.ignore_bank_outflow(uuid, text), public.revert_bank_outflow(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_bank_outflow_vendor(jsonb), public.approve_bank_outflow_expense(jsonb), public.approve_bank_outflow_card_settlement(jsonb),
  public.approve_bank_outflow_transfer(jsonb), public.ignore_bank_outflow(uuid, text), public.revert_bank_outflow(uuid) TO authenticated;

-- ── 11) 화면이 읽는 것 ───────────────────────────────────────
-- 통장마다 잔액(p_on 하루 끝 기준, 없으면 오늘): 은행이 알려 준 마지막 잔액과 기초+입출금으로 센 잔액, 이어지지 않는 곳, 그날 입출금, 정리 전
CREATE OR REPLACE FUNCTION public.bank_account_balances(p_on date DEFAULT NULL)
RETURNS TABLE (id uuid, company_id uuid, company_name text, entity_type text, branch text, nickname text, bank_code text, bank_name text, account_number_masked text,
  is_active boolean, sort_order int, opening_balance bigint, opening_date date, balance bigint, book_balance bigint, bank_balance bigint, bank_balance_at timestamptz,
  diff bigint, gap_count int, first_gap_on date, day_in bigint, day_out bigint, pending_in_count int, pending_in_amount bigint, pending_out_count int, pending_out_amount bigint,
  last_tx_at timestamptz, last_synced_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE _on date := coalesce(p_on, (now() AT TIME ZONE 'Asia/Seoul')::date);
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  RETURN QUERY
  WITH t AS (
    SELECT x.*, CASE x.direction WHEN 'in' THEN x.amount ELSE -x.amount END AS signed,
           row_number() OVER w AS rn,
           a.opening_balance + sum(CASE x.direction WHEN 'in' THEN x.amount ELSE -x.amount END) OVER (w ROWS UNBOUNDED PRECEDING) AS running,
           CASE WHEN row_number() OVER w = 1 THEN a.opening_balance ELSE lag(x.balance_after) OVER w END AS prev_balance
      FROM public.bank_transactions x JOIN public.bank_accounts a ON a.id = x.bank_account_id
     WHERE x.tx_date BETWEEN a.opening_date AND _on
    WINDOW w AS (PARTITION BY x.bank_account_id ORDER BY x.occurred_at, x.line_no NULLS LAST, x.created_at, x.id)
  ), gaps AS (
    SELECT t.bank_account_id, count(*)::int AS n, min(t.tx_date) AS first_on FROM t
     WHERE t.balance_after IS NOT NULL AND t.prev_balance IS NOT NULL AND t.prev_balance + t.signed <> t.balance_after
       -- 문자는 분까지만 찍혀 같은 분 안에서는 순서가 바뀔 수 있다
       AND NOT EXISTS (SELECT 1 FROM public.bank_transactions y WHERE y.bank_account_id = t.bank_account_id AND y.id <> t.id
                          AND y.occurred_at BETWEEN t.occurred_at - interval '1 minute' AND t.occurred_at + interval '1 minute' AND y.balance_after = t.balance_after - t.signed)
     GROUP BY 1
  ), last_known AS (
    SELECT DISTINCT ON (t.bank_account_id) t.bank_account_id, t.balance_after, t.occurred_at, t.running FROM t WHERE t.balance_after IS NOT NULL
     ORDER BY t.bank_account_id, t.rn DESC
  ), s AS (
    SELECT t.bank_account_id, sum(t.signed)::bigint AS net, max(t.occurred_at) AS last_at,
           coalesce(sum(t.amount) FILTER (WHERE t.tx_date = _on AND t.direction = 'in'), 0)::bigint AS d_in,
           coalesce(sum(t.amount) FILTER (WHERE t.tx_date = _on AND t.direction = 'out'), 0)::bigint AS d_out,
           (count(*) FILTER (WHERE t.match_status = 'pending' AND t.direction = 'in'))::int AS pin,
           coalesce(sum(t.amount) FILTER (WHERE t.match_status = 'pending' AND t.direction = 'in'), 0)::bigint AS pin_amt,
           (count(*) FILTER (WHERE t.match_status = 'pending' AND t.direction = 'out'))::int AS pout,
           coalesce(sum(t.amount) FILTER (WHERE t.match_status = 'pending' AND t.direction = 'out'), 0)::bigint AS pout_amt
      FROM t GROUP BY 1
  )
  SELECT a.id, a.company_id, c.company_name, c.entity_type, a.branch, a.nickname, a.bank_code, a.bank_name, a.account_number_masked, a.is_active, a.sort_order,
         a.opening_balance, a.opening_date,
         -- 은행 잔액을 알면 그 뒤 잔액 없는 줄만 더하고, 모르면 센 잔액
         coalesce(k.balance_after + (a.opening_balance + coalesce(s.net, 0) - k.running), a.opening_balance + coalesce(s.net, 0))::bigint,
         (a.opening_balance + coalesce(s.net, 0))::bigint, k.balance_after, k.occurred_at, (k.running - k.balance_after)::bigint,
         coalesce(g.n, 0), g.first_on, coalesce(s.d_in, 0)::bigint, coalesce(s.d_out, 0)::bigint,
         coalesce(s.pin, 0), coalesce(s.pin_amt, 0)::bigint, coalesce(s.pout, 0), coalesce(s.pout_amt, 0)::bigint, s.last_at, a.last_synced_at
    FROM public.bank_accounts a JOIN public.companies c ON c.id = a.company_id
    LEFT JOIN s ON s.bank_account_id = a.id LEFT JOIN last_known k ON k.bank_account_id = a.id LEFT JOIN gaps g ON g.bank_account_id = a.id
   ORDER BY a.is_active DESC, a.sort_order, c.sort_order, a.created_at;
END $$;

-- 미수금 화면(통장 잔액을 볼 권한이 없어도)이 쓰는 통장 이름·사업자
CREATE OR REPLACE FUNCTION public.bank_account_labels()
RETURNS TABLE (id uuid, nickname text, company_id uuid, company_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.id, a.nickname, a.company_id, c.company_name FROM public.bank_accounts a JOIN public.companies c ON c.id = a.company_id
   WHERE public._can_view_bank() OR (auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'view_receivables'))
$$;

CREATE OR REPLACE FUNCTION public.bank_party_companies(p_kind text, p_ids uuid[])
RETURNS TABLE (party_id uuid, company_ids uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT x.id, public._bank_party_companies(p_kind, x.id) FROM (SELECT DISTINCT i AS id FROM unnest(p_ids[1:300]) i) x
   WHERE p_kind IN ('customer', 'vendor') AND (public._can_view_bank() OR (auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'view_receivables')))
$$;

-- 출금 정리 창이 고르는 것: 거래처(미지급·예금주), 카드, 배운 이름, 분류 규칙
CREATE OR REPLACE FUNCTION public.bank_outflow_options()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  RETURN jsonb_build_object(
    'vendors', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'balance', coalesce(b.balance, 0),
        'holders', to_jsonb(ARRAY(SELECT va.account_holder FROM public.vendor_bank_accounts va WHERE va.vendor_id = v.id))) ORDER BY v.name)
      FROM public.vendors v LEFT JOIN public.vendor_balances() b ON b.vendor_id = v.id), '[]'::jsonb),
    'cards', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'issuer', c.issuer, 'last4', c.last4) ORDER BY c.name) FROM public.company_cards c WHERE c.is_active), '[]'::jsonb),
    'aliases', coalesce((SELECT jsonb_agg(jsonb_build_object('alias_norm', x.alias_norm, 'vendor_id', x.vendor_id, 'hits', x.hits)) FROM public.counterparty_aliases x WHERE x.vendor_id IS NOT NULL), '[]'::jsonb),
    'rules', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'keyword', r.keyword, 'category', r.category) ORDER BY r.keyword) FROM public.bank_category_rules r), '[]'::jsonb));
END $$;

-- 정리 전 출금마다 이미 적어 둔 출금·지출(±7일)과 다른 통장의 같은 금액 입금(±3일)
CREATE OR REPLACE FUNCTION public.bank_outflow_candidates(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  RETURN coalesce((SELECT jsonb_object_agg(t.id, jsonb_build_object(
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
         AND i.tx_date BETWEEN t.tx_date - 3 AND t.tx_date + 3), '[]'::jsonb)))
    FROM public.bank_transactions t WHERE t.id = ANY (p_ids[1:300]) AND t.direction = 'out'), '{}'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.bank_account_balances(date), public.bank_account_labels(), public.bank_party_companies(text, uuid[]),
  public.bank_outflow_options(), public.bank_outflow_candidates(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bank_account_balances(date), public.bank_account_labels(), public.bank_party_companies(text, uuid[]),
  public.bank_outflow_options(), public.bank_outflow_candidates(uuid[]) TO authenticated;

-- ── 12) 다른 기능과 맞추기 ────────────────────────────────────
-- 휴지통(0080): 통장과 이어진 돈 기록은 여기서 되살리지 않는다
CREATE OR REPLACE FUNCTION public._trash_block_reason(p_tx bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.deleted_rows d WHERE d.tx = p_tx
                  AND d.table_name IN ('purchases','purchase_items','part_receipts','part_receipt_items'))
      THEN '매입·입고를 지운 것은 여기서 되살릴 수 없어요. 매입관리에서 다시 등록해 주세요'
    WHEN EXISTS (SELECT 1 FROM public.deleted_rows d JOIN public.customer_merge_log m ON m.src_id::text = d.row_id
                  WHERE d.tx = p_tx AND d.table_name = 'customers')
      THEN '고객 합치기로 없어진 고객이에요. 합친 고객에 기록이 모두 옮겨져 있어요'
    WHEN EXISTS (SELECT 1 FROM public.deleted_rows d WHERE d.tx = p_tx AND d.table_name = 'finance_payments' AND d.data->>'origin_type' = 'slip')
      THEN '거래 입력을 지운 것은 여기서 되살릴 수 없어요. 거래 원장에서 다시 입력해 주세요'
    WHEN EXISTS (SELECT 1 FROM public.deleted_rows d WHERE d.tx = p_tx AND d.table_name = 'finance_payments'
                  AND (d.data->>'notes' LIKE '입금 문자 매칭%' OR d.data->>'notes' LIKE '계좌 입금 매칭%'))
      THEN '입금 문자로 넣은 입금이에요. 미수금 관리 「입금 문자」에서 다시 승인해 주세요'
    WHEN EXISTS (SELECT 1 FROM public.deleted_rows d WHERE d.tx = p_tx AND d.table_name IN ('vendor_payments', 'expenses') AND d.data->>'bank_transaction_id' IS NOT NULL)
      THEN '통장 출금을 정리해 넣은 기록이에요. 통장·자금에서 그 출금을 다시 정리해 주세요'
  END
$$;

-- 고객 합치기(0090 → 0102 감싼 함수): 통장 배정과 배운 이름도 남는 고객으로 옮긴다
CREATE OR REPLACE FUNCTION public.merge_customers(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _prev text := coalesce(current_setting('app.close_merge', true), ''); _r jsonb; _n int; _more jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION '관리자만 고객을 합칠 수 있어요'; END IF;
  IF p_src IS DISTINCT FROM p_dst AND EXISTS (SELECT 1 FROM public.customers WHERE id = p_dst) THEN
    UPDATE public.bank_tx_allocations SET customer_id = p_dst WHERE customer_id = p_src;
    GET DIAGNOSTICS _n = ROW_COUNT;
    IF _n > 0 THEN _more := _more || jsonb_build_object('bank_tx_allocations.customer_id', _n); END IF;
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
END $$;
REVOKE ALL ON FUNCTION public.merge_customers(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_customers(uuid, uuid, text) TO service_role;

-- 월마감 전 확인(0102): 정리하지 않은 출금도 세어 준다. 원래 함수를 그대로 부르고 한 칸만 더한다.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = '_accounting_close_preview_core') THEN
    ALTER FUNCTION public.accounting_close_preview(date) RENAME TO _accounting_close_preview_core;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._accounting_close_preview_core(date) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.accounting_close_preview(p_through date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r jsonb := public._accounting_close_preview_core(p_through);
BEGIN
  RETURN jsonb_set(_r, '{checks,bank_out_pending}', to_jsonb((SELECT count(*) FROM public.bank_transactions
    WHERE direction = 'out' AND match_status = 'pending' AND tx_date BETWEEN (_r->>'from')::date AND (_r->>'to')::date)));
END $$;
REVOKE ALL ON FUNCTION public.accounting_close_preview(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_close_preview(date) TO authenticated;
