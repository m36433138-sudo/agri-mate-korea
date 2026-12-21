-- 0115 현금 출납부 (통장·자금 「현금 출납부」 탭)
-- 구글 시트 「현금출납부(장흥)」 탭을 한 번 가져온 뒤로는 앱에서 지점마다 현금 들어온 것·나간 것을 적는다.
--  · 잔액 = 기초 잔액(기초 날짜 첫 거래 전) + 입금 − 출금. 저장해 두지 않고 늘 더해서 보여 준다.
--  · 보기는 통장·자금 조회, 적기·고치기·지우기는 통장 거래 정리, 기초 잔액과 시트 가져오기는 관리자만 (0107·0097 규칙 그대로).
--  · 월마감(0102)한 날짜는 새로 적거나 금액·날짜를 고치거나 지울 수 없다. 시트를 처음 가져올 때만 마감한 날짜도 넣는다.
--  · 다른 장부(지출·미수금·통장)는 만들거나 고치지 않는다.

CREATE TABLE IF NOT EXISTS public.cash_book_settings (
  branch text PRIMARY KEY CHECK (branch IN ('장흥', '강진')),
  opening_balance bigint NOT NULL DEFAULT 0,
  -- 이 날짜 첫 거래 전 잔액이 opening_balance. 이 날짜보다 앞선 거래는 적을 수 없다
  opening_date date,
  imported_at timestamptz,
  imported_tab text,
  imported_count int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cash_book_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch text NOT NULL CHECK (branch IN ('장흥', '강진')),
  entry_date date NOT NULL,
  -- 같은 날 안에서의 순서 (시트는 줄 순서, 앱은 그날 마지막 다음)
  seq_no int NOT NULL DEFAULT 0,
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  amount bigint NOT NULL CHECK (amount > 0),
  category text CHECK (category IS NULL OR char_length(category) <= 60),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 300),
  counterparty text CHECK (counterparty IS NULL OR char_length(counterparty) <= 100),
  memo text CHECK (memo IS NULL OR char_length(memo) <= 500),
  -- 시트에 적혀 있던 잔액 (대조용)
  sheet_balance bigint,
  source text NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'sheet_import', 'excel_import')),
  -- 가져온 줄의 열쇠 (같은 줄을 두 번 넣지 않게). 앱에서 적은 줄은 비어 있다
  source_key text UNIQUE,
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cash_book_entries_date_idx ON public.cash_book_entries (branch, entry_date, seq_no);

-- ── 권한 ─────────────────────────────────────────────────────
ALTER TABLE public.cash_book_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_book_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cash_book_settings, public.cash_book_entries FROM anon, authenticated;
GRANT ALL ON public.cash_book_settings, public.cash_book_entries TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.cash_book_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cash_book_entries TO authenticated;

DROP POLICY IF EXISTS "Bank viewers read cash settings" ON public.cash_book_settings;
CREATE POLICY "Bank viewers read cash settings" ON public.cash_book_settings FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Admins add cash settings" ON public.cash_book_settings;
CREATE POLICY "Admins add cash settings" ON public.cash_book_settings FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
DROP POLICY IF EXISTS "Admins edit cash settings" ON public.cash_book_settings;
CREATE POLICY "Admins edit cash settings" ON public.cash_book_settings FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

DROP POLICY IF EXISTS "Bank viewers read cash entries" ON public.cash_book_entries;
CREATE POLICY "Bank viewers read cash entries" ON public.cash_book_entries FOR SELECT TO authenticated USING ((SELECT public._can_view_bank()));
DROP POLICY IF EXISTS "Bank managers add cash entries" ON public.cash_book_entries;
CREATE POLICY "Bank managers add cash entries" ON public.cash_book_entries FOR INSERT TO authenticated WITH CHECK ((SELECT public._can_manage_bank()));
DROP POLICY IF EXISTS "Bank managers edit cash entries" ON public.cash_book_entries;
CREATE POLICY "Bank managers edit cash entries" ON public.cash_book_entries FOR UPDATE TO authenticated
  USING ((SELECT public._can_manage_bank())) WITH CHECK ((SELECT public._can_manage_bank()));
DROP POLICY IF EXISTS "Bank managers delete cash entries" ON public.cash_book_entries;
CREATE POLICY "Bank managers delete cash entries" ON public.cash_book_entries FOR DELETE TO authenticated USING ((SELECT public._can_manage_bank()));

-- ── 지키는 트리거 ────────────────────────────────────────────
-- app.cash_import: 'first' = 그 지점을 처음 가져오는 중(마감한 날짜도 됨), 'again' = 다시 가져오는 중. import_cash_book_entries 만 켠다
-- 지점 잠금: 그날 순서(seq_no) 매기기, 기초 날짜 검사, 기초 잔액 바꾸기, 가져오기는 모두 같은 열쇠
-- pg_advisory_xact_lock(hashtext('cash_book|' || 지점)) 을 잡아 지점마다 한 줄로 선다 (두 사람이 같은 날 같은 순서를 받거나,
-- 기초 날짜를 옮기는 사이에 그 전 날짜 거래가 끼어들지 않게). 기초 잔액 줄(row) 잠금 → 지점 잠금 순서를 지켜 서로 물리지 않는다.
CREATE OR REPLACE FUNCTION public.cash_book_entries_stamp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _import boolean := coalesce(current_setting('app.cash_import', true), '') IN ('first', 'again'); _open date;
  -- 새로 놓이는 줄 (새로 적기, 또는 날짜·지점 옮기기)
  _placed boolean := CASE WHEN TG_OP = 'INSERT' THEN true ELSE (NEW.branch, NEW.entry_date) IS DISTINCT FROM (OLD.branch, OLD.entry_date) END;
BEGIN
  NEW.category := nullif(btrim(coalesce(public._bank_mask_text(NEW.category), '')), '');
  NEW.description := btrim(public._bank_mask_text(NEW.description));
  NEW.counterparty := nullif(btrim(coalesce(public._bank_mask_text(NEW.counterparty), '')), '');
  NEW.memo := nullif(btrim(coalesce(public._bank_mask_text(NEW.memo), '')), '');
  IF TG_OP = 'INSERT' THEN
    IF NOT _import THEN
      NEW.source := 'app'; NEW.source_key := NULL; NEW.sheet_balance := NULL;
    END IF;
    IF auth.uid() IS NOT NULL THEN
      NEW.created_by := auth.uid();
      NEW.created_by_name := public._actor_name(auth.uid());
    END IF;
    NEW.created_at := now();
  ELSE
    -- 어디서 온 줄인지·누가 적었는지는 고칠 수 없다
    NEW.source := OLD.source; NEW.source_key := OLD.source_key; NEW.sheet_balance := OLD.sheet_balance;
    NEW.created_by := OLD.created_by; NEW.created_by_name := OLD.created_by_name; NEW.created_at := OLD.created_at;
  END IF;
  IF _placed THEN
    -- 지점을 옮길 때는 두 지점을 이름 순서로 잡는다
    IF TG_OP = 'UPDATE' AND OLD.branch IS DISTINCT FROM NEW.branch THEN
      PERFORM pg_advisory_xact_lock(hashtext('cash_book|' || least(OLD.branch, NEW.branch)));
      PERFORM pg_advisory_xact_lock(hashtext('cash_book|' || greatest(OLD.branch, NEW.branch)));
    ELSE
      PERFORM pg_advisory_xact_lock(hashtext('cash_book|' || NEW.branch));
    END IF;
    -- 앱에서 새로 적거나 날짜·지점을 옮기면 그날 맨 끝에 놓는다. 그 밖의 고치기는 순서를 그대로 둔다
    IF NOT _import THEN
      SELECT coalesce(max(e.seq_no), 0) + 1 INTO NEW.seq_no FROM public.cash_book_entries e
       WHERE e.branch = NEW.branch AND e.entry_date = NEW.entry_date AND e.id <> NEW.id;
    END IF;
    SELECT s.opening_date INTO _open FROM public.cash_book_settings s WHERE s.branch = NEW.branch;
    IF NEW.entry_date < _open THEN
      RAISE EXCEPTION '% 현금 출납부는 %부터예요. 그 전 날짜는 기초 잔액에 들어 있어서 적을 수 없어요.', NEW.branch, to_char(_open, 'YYYY"년" FMMM"월" FMDD"일"');
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_cash_book_entries_stamp ON public.cash_book_entries;
CREATE TRIGGER trg_cash_book_entries_stamp BEFORE INSERT OR UPDATE ON public.cash_book_entries
  FOR EACH ROW EXECUTE FUNCTION public.cash_book_entries_stamp();

-- 월마감 (0102): 마감한 날짜는 넣기·지우기·금액/날짜/지점/순서/구분 고치기를 막는다. 적요·거래처·메모는 고칠 수 있다
CREATE OR REPLACE FUNCTION public.cash_book_entries_close_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF coalesce(current_setting('app.cash_import', true), '') <> 'first' AND public._is_closed_date(NEW.entry_date) THEN
      PERFORM public._close_refuse(NEW.entry_date, '현금 출납은');
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(OLD.entry_date) THEN PERFORM public._close_refuse(OLD.entry_date, '현금 출납은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(OLD.entry_date) OR public._is_closed_date(NEW.entry_date))
     AND (NEW.branch, NEW.entry_date, NEW.seq_no, NEW.direction, NEW.amount, NEW.category)
         IS DISTINCT FROM (OLD.branch, OLD.entry_date, OLD.seq_no, OLD.direction, OLD.amount, OLD.category) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.entry_date) THEN OLD.entry_date ELSE NEW.entry_date END,
                                 '현금 출납의 지점·날짜·순서·금액·구분은');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_cash_book_entries_close_guard ON public.cash_book_entries;
CREATE TRIGGER zz_cash_book_entries_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.cash_book_entries
  FOR EACH ROW EXECUTE FUNCTION public.cash_book_entries_close_guard();

-- 기초 잔액: 가져온 기록은 화면에서 못 고치고, 적힌 거래보다 늦은 기초 날짜와 마감한 기간에 걸친 변경은 막는다
CREATE OR REPLACE FUNCTION public.cash_book_settings_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _mode text := coalesce(current_setting('app.cash_import', true), ''); _first date; _from date;
  _changed boolean := CASE WHEN TG_OP = 'INSERT' THEN true
                           ELSE (NEW.opening_balance, NEW.opening_date) IS DISTINCT FROM (OLD.opening_balance, OLD.opening_date) END;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.branch IS DISTINCT FROM OLD.branch THEN RAISE EXCEPTION '지점은 바꿀 수 없어요'; END IF;
  IF _mode NOT IN ('first', 'again') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.imported_at := NULL; NEW.imported_tab := NULL; NEW.imported_count := 0;
    ELSE
      NEW.imported_at := OLD.imported_at; NEW.imported_tab := OLD.imported_tab; NEW.imported_count := OLD.imported_count;
    END IF;
  END IF;
  IF _changed THEN
    -- 거래 적기(cash_book_entries_stamp)와 같은 지점 잠금: 아래 첫 거래 날짜 검사 사이에 더 이른 거래가 끼어들지 않게
    PERFORM pg_advisory_xact_lock(hashtext('cash_book|' || NEW.branch));
    IF NEW.opening_date IS NULL AND NEW.opening_balance <> 0 THEN RAISE EXCEPTION '기초 잔액의 날짜를 넣어 주세요'; END IF;
    SELECT min(e.entry_date) INTO _first FROM public.cash_book_entries e WHERE e.branch = NEW.branch;
    IF _first < NEW.opening_date THEN
      RAISE EXCEPTION '%에 이미 적은 현금 거래가 있어서 기초 날짜를 그보다 늦게 잡을 수 없어요.', to_char(_first, 'YYYY"년" FMMM"월" FMDD"일"');
    END IF;
    _from := CASE WHEN TG_OP = 'UPDATE' THEN least(OLD.opening_date, NEW.opening_date, _first) ELSE least(NEW.opening_date, _first) END;
    IF _mode <> 'first' AND _from <= public.accounting_closed_through() THEN
      PERFORM public._close_refuse(public.accounting_closed_through(), '현금 출납부 기초 잔액은');
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_cash_book_settings_guard ON public.cash_book_settings;
CREATE TRIGGER trg_cash_book_settings_guard BEFORE INSERT OR UPDATE ON public.cash_book_settings
  FOR EACH ROW EXECUTE FUNCTION public.cash_book_settings_guard();

DROP TRIGGER IF EXISTS trg_audit ON public.cash_book_entries;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.cash_book_entries FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.cash_book_settings;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.cash_book_settings FOR EACH ROW EXECUTE FUNCTION public.audit_row();
REVOKE ALL ON FUNCTION public.cash_book_entries_stamp(), public.cash_book_entries_close_guard(), public.cash_book_settings_guard() FROM PUBLIC, anon, authenticated;

-- ── 시트 가져오기 (관리자) ───────────────────────────────────
-- 같은 source_key 는 건너뛰므로 다시 눌러도 늘지 않는다. 마감한 날짜에 넣는 것은 그 지점을 처음 가져올 때만.
-- 기초 잔액은 더 이른 날짜 것이 이긴다. 이미 가져온 지점의 같은 날짜 기초 잔액은 그대로 둔다(관리자가 고쳤을 수 있어서).
CREATE OR REPLACE FUNCTION public.import_cash_book_entries(p_branch text, p_tab text, p_opening_balance bigint, p_opening_date date, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s public.cash_book_settings; _first boolean; _total int; _ins int; _open_date date; _open_set boolean; _prefix text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION '현금 출납부 가져오기는 관리자만 할 수 있어요';
  END IF;
  IF p_branch IS NULL OR p_branch NOT IN ('장흥', '강진') THEN RAISE EXCEPTION '지점을 골라 주세요'; END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) = 0 THEN RAISE EXCEPTION '가져올 줄이 없어요'; END IF;
  _total := jsonb_array_length(p_rows);
  IF _total > 20000 THEN RAISE EXCEPTION '한 번에 20,000줄까지 가져올 수 있어요'; END IF;
  _prefix := 'sheet|' || p_branch || '|';
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) r WHERE NOT starts_with(coalesce(r->>'source_key', ''), _prefix)) THEN
    RAISE EXCEPTION '가져올 줄의 지점이 맞지 않아요. 미리보기를 다시 열어 주세요';
  END IF;

  -- 잠금 순서는 기초 잔액 줄 → 지점 (화면에서 기초 잔액을 고칠 때와 같은 순서). 지점 잠금을 잡은 뒤에 다시 읽는다
  PERFORM 1 FROM public.cash_book_settings WHERE branch = p_branch FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtext('cash_book|' || p_branch));
  SELECT * INTO _s FROM public.cash_book_settings WHERE branch = p_branch FOR UPDATE;
  _first := _s.imported_at IS NULL;
  _open_date := coalesce(p_opening_date, (SELECT min((r->>'entry_date')::date) FROM jsonb_array_elements(p_rows) r));
  _open_set := _s.opening_date IS NULL OR _open_date < _s.opening_date OR (_open_date = _s.opening_date AND _first);

  PERFORM set_config('app.cash_import', CASE WHEN _first THEN 'first' ELSE 'again' END, true);
  IF _s.branch IS NULL THEN
    INSERT INTO public.cash_book_settings (branch, opening_balance, opening_date) VALUES (p_branch, coalesce(p_opening_balance, 0), _open_date);
  ELSIF _open_set THEN
    UPDATE public.cash_book_settings SET opening_balance = coalesce(p_opening_balance, 0), opening_date = _open_date WHERE branch = p_branch;
  END IF;

  -- 이미 있는 줄은 먼저 뺀다 (마감 지킴이는 ON CONFLICT 보다 먼저 돌아서, 있는 줄 때문에 막히지 않게)
  -- 열쇠에는 적요·거래처가 들어 있어서 계좌번호를 가린 모양으로만 남긴다 (화면의 cashSourceKeys 도 같은 규칙으로 가려 보낸다)
  INSERT INTO public.cash_book_entries (branch, entry_date, seq_no, direction, amount, category, description, counterparty, memo, sheet_balance, source, source_key)
  SELECT p_branch, (r->>'entry_date')::date, coalesce((r->>'seq_no')::int, i::int), r->>'direction', (r->>'amount')::bigint,
         left(r->>'category', 60), left(coalesce(nullif(btrim(r->>'description'), ''), '(적요 없음)'), 300), left(r->>'counterparty', 100), left(r->>'memo', 500),
         (r->>'sheet_balance')::bigint, CASE WHEN r->>'source' = 'excel_import' THEN 'excel_import' ELSE 'sheet_import' END, k.key
    FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS t(r, i)
   CROSS JOIN LATERAL (SELECT public._bank_mask_text(r->>'source_key') AS key) k
   WHERE NOT EXISTS (SELECT 1 FROM public.cash_book_entries e WHERE e.source_key = k.key)
   ORDER BY i
  ON CONFLICT (source_key) DO NOTHING;
  GET DIAGNOSTICS _ins = ROW_COUNT;

  UPDATE public.cash_book_settings
     SET imported_at = now(), imported_tab = left(public._bank_mask_text(btrim(p_tab)), 100), imported_count = imported_count + _ins
   WHERE branch = p_branch RETURNING * INTO _s;
  PERFORM set_config('app.cash_import', '', true);

  RETURN jsonb_build_object('total', _total, 'inserted', _ins, 'skipped', _total - _ins, 'opening_balance', _s.opening_balance, 'opening_date', _s.opening_date,
    'balance', _s.opening_balance + coalesce((SELECT sum(CASE e.direction WHEN 'in' THEN e.amount ELSE -e.amount END) FROM public.cash_book_entries e WHERE e.branch = p_branch), 0));
END $$;
REVOKE ALL ON FUNCTION public.import_cash_book_entries(text, text, bigint, date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_cash_book_entries(text, text, bigint, date, jsonb) TO authenticated;

-- ── 잔액 (지점마다 한 줄) ────────────────────────────────────
-- balance = 지금까지 모두, before_balance = 고른 기간 첫 거래 전, period_in/out = 고른 기간
CREATE OR REPLACE FUNCTION public.cash_book_summary(p_from date, p_to date)
RETURNS TABLE (branch text, opening_balance bigint, opening_date date, imported_at timestamptz, imported_tab text, imported_count int,
  balance bigint, before_balance bigint, period_in bigint, period_out bigint)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT b.name, coalesce(s.opening_balance, 0), s.opening_date, s.imported_at, s.imported_tab, coalesce(s.imported_count, 0),
         (coalesce(s.opening_balance, 0) + coalesce(sum(x.signed), 0))::bigint,
         (coalesce(s.opening_balance, 0) + coalesce(sum(x.signed) FILTER (WHERE x.entry_date < p_from), 0))::bigint,
         coalesce(sum(x.amount) FILTER (WHERE x.direction = 'in' AND x.entry_date BETWEEN p_from AND p_to), 0)::bigint,
         coalesce(sum(x.amount) FILTER (WHERE x.direction = 'out' AND x.entry_date BETWEEN p_from AND p_to), 0)::bigint
    FROM (VALUES (1, '장흥'), (2, '강진')) AS b(ord, name)
    LEFT JOIN public.cash_book_settings s ON s.branch = b.name
    LEFT JOIN LATERAL (SELECT e.entry_date, e.direction, e.amount, CASE e.direction WHEN 'in' THEN e.amount ELSE -e.amount END AS signed
                         FROM public.cash_book_entries e WHERE e.branch = b.name) x ON true
   WHERE public._can_view_bank()
   GROUP BY b.ord, b.name, s.branch, s.opening_balance, s.opening_date, s.imported_at, s.imported_tab, s.imported_count
   ORDER BY b.ord
$$;
REVOKE ALL ON FUNCTION public.cash_book_summary(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cash_book_summary(date, date) TO authenticated;
