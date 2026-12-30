-- 회계 장부 (0164): 손으로 치는 전표, 기초 잔액, 더한 계정, 계정·거래처 잔액과 원장
-- · 저절로 만들어지는 전표(gl_vouchers, 0157)는 그대로다. 손으로 친 전표는 gl_manual 에 있다가 승인되면 gl_vouchers 에 kind 'manual' 한 장으로 들어가고, 승인을 풀면 빠진다
-- · 손 전표와 기초 잔액의 계정은 「acc:번호」로 적는다. 저절로 만든 전표의 열쇠(sales_goods …)가 어느 번호인지는 화면(src/lib/chart.ts)만 안다
-- · 잔액 = 그 사업자의 기초 잔액(기준일 끝) + 기준일 뒤 전표. 기초 잔액이 없으면 장부 시작일부터 움직인 만큼뿐이고, 화면이 그렇게 말한다
-- · 표에는 아무도 직접 손대지 못한다. 누가 언제 무엇을 바꿨는지는 gl_book_log 에 남는다(금액이 들어 있어 세무·마감 권한으로만 gl_book_history 로 읽는다)

-- ───────── 1. 권한과 도움 함수 ─────────
CREATE OR REPLACE FUNCTION public._gl_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin'::public.app_role)
$$;
/* 전표를 적고 기초 잔액·계정을 고칠 수 있는 사람: 관리자, 또는 세무·마감을 보면서 「전표 입력」 권한이 있는 직원 */
CREATE OR REPLACE FUNCTION public._can_write_books() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT auth.uid() IS NOT NULL AND public._can_view_accounting() AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'manage_accounting'))
$$;
CREATE OR REPLACE FUNCTION public._gl_date(p text, p_what text) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
BEGIN
  IF coalesce(p, '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION '%를 확인해 주세요', p_what; END IF;
  RETURN p::date;
EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN RAISE EXCEPTION '%를 확인해 주세요', p_what;
END $$;
/* 손 전표의 줄을 살피고 우리가 아는 칸(k, s, a, p, m)만 남긴다. p_strict = 승인 올릴 때: 계정·금액이 다 차 있고 차변 합 = 대변 합 */
CREATE OR REPLACE FUNCTION public._gl_manual_lines(p jsonb, p_strict boolean) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE _x jsonb; _out jsonb := '[]'::jsonb; _k text; _s text; _a bigint; _p text; _m text; _n int := 0;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'array' THEN RAISE EXCEPTION '전표 줄을 확인해 주세요'; END IF;
  IF jsonb_array_length(p) > 200 THEN RAISE EXCEPTION '전표 한 장에는 200줄까지 적을 수 있어요. 나눠서 적어 주세요'; END IF;
  FOR _x IN SELECT e FROM jsonb_array_elements(p) e LOOP
    _n := _n + 1;
    IF jsonb_typeof(_x) <> 'object' THEN RAISE EXCEPTION '%번째 줄을 확인해 주세요', _n; END IF;
    _k := btrim(coalesce(_x->>'k', '')); _s := coalesce(_x->>'s', '');
    IF _s NOT IN ('D', 'C') THEN RAISE EXCEPTION '%번째 줄이 차변인지 대변인지 골라 주세요', _n; END IF;
    IF _k <> '' AND _k !~ '^acc:[0-9]{3,6}$' THEN RAISE EXCEPTION '%번째 줄의 계정을 목록에서 골라 주세요', _n; END IF;
    IF coalesce(_x->>'a', '0') !~ '^[0-9]{1,13}$' THEN RAISE EXCEPTION '%번째 줄의 금액은 원 단위 숫자로 적어 주세요', _n; END IF;
    _a := coalesce(_x->>'a', '0')::bigint;
    IF p_strict AND _k = '' THEN RAISE EXCEPTION '%번째 줄에 계정이 없어요', _n; END IF;
    IF p_strict AND _a = 0 THEN RAISE EXCEPTION '%번째 줄에 금액이 없어요', _n; END IF;
    _p := nullif(left(btrim(regexp_replace(coalesce(_x->>'p', ''), '\s+', ' ', 'g')), 80), '');
    _m := nullif(left(btrim(regexp_replace(coalesce(_x->>'m', ''), '\s+', ' ', 'g')), 200), '');
    IF public._tax_has_resident(concat_ws(' ', _p, _m)) THEN RAISE EXCEPTION '%번째 줄에 주민등록번호처럼 보이는 숫자가 있어요. 빼고 적어 주세요', _n; END IF;
    _out := _out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('k', _k, 's', _s, 'a', _a, 'p', _p, 'm', _m)));
  END LOOP;
  IF p_strict THEN
    IF _n < 2 THEN RAISE EXCEPTION '차변과 대변을 한 줄씩은 적어야 해요'; END IF;
    IF NOT public._gl_balanced(_out) THEN RAISE EXCEPTION '차변 합과 대변 합이 달라요. 맞춘 뒤에 올려 주세요' USING HINT = 'gl_unbalanced'; END IF;
  END IF;
  RETURN _out;
END $$;

-- ───────── 2. 표 ─────────
CREATE TABLE IF NOT EXISTS public.gl_accounts (
  code text PRIMARY KEY CHECK (code ~ '^[0-9]{3,6}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  grp text CHECK (grp IS NULL OR grp IN ('당좌자산', '재고자산', '투자자산', '유형자산', '무형자산', '기타비유동자산', '유동부채', '비유동부채', '자본금', '자본잉여금', '자본조정', '기타포괄손익', '이익잉여금',
    '매출액', '매출원가', '판매비와관리비', '영업외수익', '영업외비용', '법인세등')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by_name text
);
COMMENT ON TABLE public.gl_accounts IS '우리가 더한 계정과목. 표준 계정과 전산이 쓰는 계정은 src/lib/chart.ts 에 있다';
CREATE TABLE IF NOT EXISTS public.gl_openings (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id),
  as_of date,                                         -- 그날 끝의 잔액. null = 아직 안 넣음
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,           -- [{k: acc:번호, p?, dr, cr}]
  rev int NOT NULL DEFAULT 1,
  saved_by uuid, saved_by_name text, saved_at timestamptz
);
COMMENT ON TABLE public.gl_openings IS '사업자마다 하나인 기초 잔액. 기준일까지의 전표는 장부에서 이 잔액으로 갈음한다';
CREATE TABLE IF NOT EXISTS public.gl_manual (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no int NOT NULL, yr int NOT NULL,                   -- 그 해·사업자 안의 차례
  d date NOT NULL,
  company_id uuid NOT NULL REFERENCES public.companies(id),
  branch text, memo text,
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,           -- [{k: acc:번호, s: D|C, a, p?, m?}]
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'waiting', 'approved', 'rejected')),
  rev int NOT NULL DEFAULT 1,
  reason text,                                        -- 돌려보낸 까닭
  client_key text,                                    -- 같은 저장을 두 번 눌렀을 때 한 장만
  created_by uuid, created_by_name text, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by_name text,
  decided_by uuid, decided_by_name text, decided_at timestamptz,
  CONSTRAINT gl_manual_no_key UNIQUE (company_id, yr, no)
);
COMMENT ON TABLE public.gl_manual IS '손으로 친 전표. 승인된 것만 gl_vouchers 에 kind manual 로 들어간다';
CREATE UNIQUE INDEX IF NOT EXISTS gl_manual_client_key ON public.gl_manual (created_by, client_key) WHERE client_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS gl_manual_d_idx ON public.gl_manual (d);
CREATE INDEX IF NOT EXISTS gl_manual_waiting_idx ON public.gl_manual (status) WHERE status = 'waiting';
CREATE TABLE IF NOT EXISTS public.gl_book_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(), actor uuid, actor_name text,
  what text NOT NULL CHECK (what IN ('manual', 'opening', 'account')), ref text NOT NULL, act text NOT NULL,
  was jsonb, now jsonb
);
CREATE INDEX IF NOT EXISTS gl_book_log_ref_idx ON public.gl_book_log (what, ref, id);
ALTER TABLE public.gl_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_openings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_manual ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_book_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gl_accounts, public.gl_openings, public.gl_manual, public.gl_book_log FROM PUBLIC, anon, authenticated;

-- 저장된 전표에 손 전표 한 종류를 더한다
ALTER TABLE public.gl_vouchers DROP CONSTRAINT IF EXISTS gl_vouchers_kind_check;
ALTER TABLE public.gl_vouchers ADD CONSTRAINT gl_vouchers_kind_check CHECK (kind IN ('auto', 'adjust', 'manual'));

CREATE OR REPLACE FUNCTION public._gl_log(p_what text, p_ref text, p_act text, p_was jsonb, p_now jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  INSERT INTO public.gl_book_log (actor, actor_name, what, ref, act, was, now) VALUES (auth.uid(), left(coalesce(public._actor_name(auth.uid()), '전산'), 40), p_what, p_ref, p_act, p_was, p_now)
$$;

-- ───────── 3. 더한 계정 ─────────
CREATE OR REPLACE FUNCTION public.gl_account_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  RETURN jsonb_build_object('can_write', public._can_write_books(),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'grp', a.grp, 'is_active', a.is_active) ORDER BY a.code) FROM public.gl_accounts a), '[]'::jsonb));
END $$;
/* p {code, name, grp, is_active, remove?}. 한 번이라도 쓰인 계정은 지우지 못하고 끈다 */
CREATE OR REPLACE FUNCTION public.gl_account_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _code text := btrim(coalesce(p->>'code', '')); _name text := btrim(regexp_replace(coalesce(p->>'name', ''), '\s+', ' ', 'g')); _grp text := nullif(p->>'grp', ''); _on boolean := coalesce((p->>'is_active')::boolean, true);
  _who text := left(coalesce(public._actor_name(auth.uid()), '전산'), 40); _old public.gl_accounts; _new public.gl_accounts; _hit jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._can_write_books() THEN RAISE EXCEPTION '전표 입력 권한이 있어야 계정을 고칠 수 있어요'; END IF;
  IF _code !~ '^[0-9]{3,6}$' THEN RAISE EXCEPTION '계정 번호는 숫자 3~6자리로 적어 주세요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('gl_accounts'));
  SELECT * INTO _old FROM public.gl_accounts WHERE code = _code;
  IF coalesce((p->>'remove')::boolean, false) THEN
    IF _old.code IS NULL THEN RETURN jsonb_build_object('removed', false); END IF;
    _hit := jsonb_build_array(jsonb_build_object('k', 'acc:' || _code));
    IF EXISTS (SELECT 1 FROM public.gl_manual m WHERE m.lines @> _hit) OR EXISTS (SELECT 1 FROM public.gl_openings o WHERE o.lines @> _hit) OR EXISTS (SELECT 1 FROM public.gl_vouchers v WHERE v.kind = 'manual' AND v.lines @> _hit) THEN
      RAISE EXCEPTION '이 계정은 전표나 기초 잔액에 쓰여서 지울 수 없어요. 「쓰지 않음」으로 꺼 주세요' USING HINT = 'gl_account_used';
    END IF;
    DELETE FROM public.gl_accounts WHERE code = _code;
    PERFORM public._gl_log('account', _code, 'delete', to_jsonb(_old), NULL);
    RETURN jsonb_build_object('removed', true);
  END IF;
  IF char_length(_name) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION '계정 이름을 40자 안으로 적어 주세요'; END IF;
  IF _grp IS NOT NULL AND _grp NOT IN ('당좌자산', '재고자산', '투자자산', '유형자산', '무형자산', '기타비유동자산', '유동부채', '비유동부채', '자본금', '자본잉여금', '자본조정', '기타포괄손익', '이익잉여금',
    '매출액', '매출원가', '판매비와관리비', '영업외수익', '영업외비용', '법인세등') THEN RAISE EXCEPTION '계정의 묶음을 목록에서 골라 주세요'; END IF;
  INSERT INTO public.gl_accounts (code, name, grp, is_active, created_by_name, updated_by_name) VALUES (_code, _name, _grp, _on, _who, _who)
    ON CONFLICT (code) DO UPDATE SET name = excluded.name, grp = excluded.grp, is_active = excluded.is_active, updated_at = now(), updated_by_name = _who RETURNING * INTO _new;
  PERFORM public._gl_log('account', _code, CASE WHEN _old.code IS NULL THEN 'create' ELSE 'update' END, CASE WHEN _old.code IS NULL THEN NULL ELSE to_jsonb(_old) END, to_jsonb(_new));
  RETURN jsonb_build_object('code', _new.code, 'name', _new.name, 'grp', _new.grp, 'is_active', _new.is_active);
END $$;

-- ───────── 4. 기초 잔액 ─────────
CREATE OR REPLACE FUNCTION public.gl_opening_get(p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _o public.gl_openings;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company) THEN RAISE EXCEPTION '사업자를 골라 주세요'; END IF;
  SELECT * INTO _o FROM public.gl_openings WHERE company_id = p_company;
  RETURN jsonb_build_object('company_id', p_company, 'rev', coalesce(_o.rev, 0), 'as_of', _o.as_of, 'lines', coalesce(_o.lines, '[]'::jsonb), 'saved_by_name', _o.saved_by_name, 'saved_at', _o.saved_at,
    'can_write', public._can_write_books(), 'start_on', public.ledger_switch_date(), 'closed_through', public.accounting_closed_through());
END $$;
/* p {company_id, rev, as_of, lines [{k, p?, dr, cr}]}. 줄이 없으면 기초 잔액을 비운다 */
CREATE OR REPLACE FUNCTION public.gl_opening_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _co uuid := nullif(p->>'company_id', '')::uuid; _rev int := coalesce((p->>'rev')::int, 0); _as date; _start date := public.ledger_switch_date(); _o public.gl_openings; _x jsonb; _lines jsonb := '[]'::jsonb;
  _n int := 0; _k text; _dr bigint; _cr bigint; _p text; _sd bigint := 0; _sc bigint := 0; _who text := left(coalesce(public._actor_name(auth.uid()), '전산'), 40); _was jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._can_write_books() THEN RAISE EXCEPTION '전표 입력 권한이 있어야 기초 잔액을 넣을 수 있어요'; END IF;
  IF _co IS NULL OR NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _co) THEN RAISE EXCEPTION '사업자를 골라 주세요'; END IF;
  IF jsonb_typeof(coalesce(p->'lines', '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION '기초 잔액 줄을 확인해 주세요'; END IF;
  IF jsonb_array_length(coalesce(p->'lines', '[]'::jsonb)) > 3000 THEN RAISE EXCEPTION '기초 잔액은 3,000줄까지 넣을 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('gl_openings|' || _co::text));
  SELECT * INTO _o FROM public.gl_openings WHERE company_id = _co FOR UPDATE;
  IF coalesce(_o.rev, 0) <> _rev THEN RAISE EXCEPTION '다른 사람이 먼저 기초 잔액을 고쳤어요. 다시 열어서 고쳐 주세요' USING HINT = 'gl_stale'; END IF;
  FOR _x IN SELECT e FROM jsonb_array_elements(coalesce(p->'lines', '[]'::jsonb)) e LOOP
    _n := _n + 1;
    _k := btrim(coalesce(_x->>'k', ''));
    IF _k !~ '^acc:[0-9]{3,6}$' THEN RAISE EXCEPTION '%번째 줄의 계정을 목록에서 골라 주세요', _n; END IF;
    IF coalesce(_x->>'dr', '0') !~ '^[0-9]{1,13}$' OR coalesce(_x->>'cr', '0') !~ '^[0-9]{1,13}$' THEN RAISE EXCEPTION '%번째 줄의 금액은 원 단위 숫자로 적어 주세요', _n; END IF;
    _dr := coalesce(_x->>'dr', '0')::bigint; _cr := coalesce(_x->>'cr', '0')::bigint;
    CONTINUE WHEN _dr = 0 AND _cr = 0;
    _p := nullif(left(btrim(regexp_replace(coalesce(_x->>'p', ''), '\s+', ' ', 'g')), 80), '');
    IF public._tax_has_resident(_p) THEN RAISE EXCEPTION '%번째 줄에 주민등록번호처럼 보이는 숫자가 있어요. 빼고 적어 주세요', _n; END IF;
    _sd := _sd + _dr; _sc := _sc + _cr;
    _lines := _lines || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('k', _k, 'p', _p, 'dr', _dr, 'cr', _cr)));
  END LOOP;
  IF jsonb_array_length(_lines) = 0 THEN _as := NULL;
  ELSE
    _as := public._gl_date(p->>'as_of', '기준일');
    IF _as < _start - 1 THEN RAISE EXCEPTION '기준일은 장부 시작일 하루 전(%)이거나 그 뒤여야 해요', to_char(_start - 1, 'YYYY-MM-DD'); END IF;
    IF _as > (now() AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '기준일이 오늘보다 뒤예요'; END IF;
    IF _sd <> _sc THEN RAISE EXCEPTION '차변 합(%)과 대변 합(%)이 달라요. 맞춘 뒤에 저장해 주세요', _sd, _sc USING HINT = 'gl_unbalanced'; END IF;
  END IF;
  -- 마감한 기간 안의 날짜를 기준일로 두거나, 그런 기준일의 잔액을 고치거나 옮기거나 지우면 굳은 달의 한가운데가 달라진다.
  -- 장부 시작일 하루 전이나 마감 뒤의 날짜는 받는다: 세무사 자료를 늦게 받아도 달을 다시 열지 않고 넣을 수 있다
  PERFORM 1 FROM public.ledger_settings s WHERE s.id = 1 FOR SHARE;
  IF public._is_closed_date(_as) THEN PERFORM public._close_refuse(_as, '기초 잔액은'); END IF;
  IF public._is_closed_date(_o.as_of) THEN PERFORM public._close_refuse(_o.as_of, '기초 잔액은'); END IF;
  _was := CASE WHEN _o.company_id IS NULL THEN NULL ELSE jsonb_build_object('as_of', _o.as_of, 'lines', _o.lines) END;
  INSERT INTO public.gl_openings (company_id, as_of, lines, rev, saved_by, saved_by_name, saved_at) VALUES (_co, _as, _lines, 1, auth.uid(), _who, now())
    ON CONFLICT (company_id) DO UPDATE SET as_of = excluded.as_of, lines = excluded.lines, rev = public.gl_openings.rev + 1, saved_by = excluded.saved_by, saved_by_name = excluded.saved_by_name, saved_at = excluded.saved_at;
  PERFORM public._gl_log('opening', _co::text, CASE WHEN _as IS NULL THEN 'clear' ELSE 'save' END, _was, jsonb_build_object('as_of', _as, 'lines', _lines));
  RETURN public.gl_opening_get(_co);
END $$;

-- ───────── 5. 손으로 치는 전표 ─────────
CREATE OR REPLACE FUNCTION public._gl_manual_json(m public.gl_manual) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object('id', m.id, 'rev', m.rev, 'no', m.no, 'd', m.d, 'company_id', m.company_id, 'branch', m.branch, 'memo', m.memo, 'lines', m.lines,
    'total', (SELECT coalesce(sum((x->>'a')::bigint), 0) FROM jsonb_array_elements(m.lines) x WHERE x->>'s' = 'D'), 'status', m.status, 'reason', m.reason,
    'created_by', m.created_by, 'created_by_name', m.created_by_name, 'created_at', m.created_at, 'updated_at', m.updated_at, 'decided_by_name', m.decided_by_name, 'decided_at', m.decided_at,
    'closed', public._is_closed_date(m.d), 'mine', m.created_by IS NOT DISTINCT FROM auth.uid())
$$;
/* 승인된 전표를 저장된 전표에 한 장으로 넣는다 */
CREATE OR REPLACE FUNCTION public._gl_manual_post(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  DELETE FROM public.gl_vouchers WHERE key = 'manual|' || p_id::text;
  INSERT INTO public.gl_vouchers (key, kind, grp, source, origin_type, origin_id, d, company_id, branch, partner, memo, lines, hash)
  SELECT 'manual|' || m.id::text, 'manual', 'trade', '직접 입력', 'gl_manual', m.id, m.d, m.company_id, m.branch,
         (SELECT CASE WHEN count(DISTINCT x->>'p') = 1 THEN min(x->>'p') END FROM jsonb_array_elements(m.lines) x WHERE nullif(x->>'p', '') IS NOT NULL), m.memo, m.lines,
         md5(concat_ws('~', m.d, m.company_id, m.branch, m.memo, m.lines))
    FROM public.gl_manual m WHERE m.id = p_id AND m.status = 'approved';
END $$;
/* 올리거나 승인하기 전에: 날짜와 꺼 둔 계정 */
CREATE OR REPLACE FUNCTION public._gl_manual_ready(p_d date, p_lines jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _off text;
BEGIN
  -- 월마감과 동시에 눌러도 마감한 달에 전표가 끼어들지 않게, 마감 설정 줄을 잡고 나서 본다
  PERFORM 1 FROM public.ledger_settings s WHERE s.id = 1 FOR SHARE;
  IF p_d < public.ledger_switch_date() THEN RAISE EXCEPTION '장부 시작일(%) 전 날짜에는 전표를 적을 수 없어요', to_char(public.ledger_switch_date(), 'YYYY-MM-DD') USING HINT = 'gl_before_start'; END IF;
  IF public._is_closed_date(p_d) THEN PERFORM public._close_refuse(p_d, '전표는'); END IF;
  SELECT string_agg(a.code || ' ' || a.name, ', ') INTO _off FROM public.gl_accounts a WHERE NOT a.is_active AND p_lines @> jsonb_build_array(jsonb_build_object('k', 'acc:' || a.code));
  IF _off IS NOT NULL THEN RAISE EXCEPTION '쓰지 않기로 한 계정(%)이 들어 있어요. 다른 계정으로 바꿔 주세요', _off; END IF;
END $$;

/* p {id?, from?, to?, company?, branch?, status?, q?, limit?, offset?}. 날짜가 없으면 모든 날짜 (승인 기다리는 전표 모아 보기) */
CREATE OR REPLACE FUNCTION public.gl_manual_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _from date := nullif(p->>'from', '')::date; _to date := nullif(p->>'to', '')::date; _co uuid := nullif(p->>'company', '')::uuid; _br text := nullif(p->>'branch', ''); _st text := nullif(p->>'status', ''); _id uuid := nullif(p->>'id', '')::uuid;
  _q text := lower(regexp_replace(coalesce(p->>'q', ''), '\s', '', 'g')); _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  WITH f AS MATERIALIZED (
    SELECT m, public._gl_manual_json(m) AS j FROM public.gl_manual m
     WHERE (_id IS NULL OR m.id = _id) AND (_from IS NULL OR m.d >= _from) AND (_to IS NULL OR m.d <= _to) AND (_co IS NULL OR m.company_id = _co) AND (_br IS NULL OR (_br = 'none' AND m.branch IS NULL) OR m.branch = _br) AND (_st IS NULL OR m.status = _st)),
  g AS MATERIALIZED (SELECT f.* FROM f WHERE _q = '' OR lower(regexp_replace(concat((f.m).memo, (f.m).lines::text, (f.m).created_by_name), '\s', '', 'g')) LIKE '%' || replace(replace(_q, '%', '\%'), '_', '\_') || '%' OR (f.j->>'total') = replace(_q, ',', ''))
  SELECT jsonb_build_object('n', (SELECT count(*) FROM g), 'waiting', (SELECT count(*) FROM public.gl_manual m WHERE m.status = 'waiting'),
    'can_write', public._can_write_books(), 'can_approve', public._gl_admin(),
    'rows', coalesce((SELECT jsonb_agg(x.j ORDER BY x.d DESC, x.no DESC) FROM (SELECT (g.m).d AS d, (g.m).no AS no, g.j FROM g ORDER BY (g.m).d DESC, (g.m).no DESC, (g.m).id LIMIT least(coalesce((p->>'limit')::int, 100), 5000) OFFSET coalesce((p->>'offset')::int, 0)) x), '[]'::jsonb)) INTO _out;
  RETURN _out;
END $$;

/* p {id?, rev?, d, company_id, branch, memo, lines, submit, approve?, client_key?}. 쓰는 중(draft)은 차·대가 안 맞아도 저장된다 */
CREATE OR REPLACE FUNCTION public.gl_manual_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _uid uuid := auth.uid(); _id uuid := nullif(p->>'id', '')::uuid; _approve boolean := coalesce((p->>'approve')::boolean, false); _submit boolean := coalesce((p->>'submit')::boolean, false) OR coalesce((p->>'approve')::boolean, false);
  _d date; _co uuid := nullif(p->>'company_id', '')::uuid; _br text := nullif(left(btrim(coalesce(p->>'branch', '')), 20), ''); _memo text := nullif(left(btrim(regexp_replace(coalesce(p->>'memo', ''), '\s+', ' ', 'g')), 200), '');
  _key text := nullif(left(coalesce(p->>'client_key', ''), 80), ''); _lines jsonb; _m public.gl_manual; _old public.gl_manual; _who text; _status text; _no int;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._can_write_books() THEN RAISE EXCEPTION '전표 입력 권한이 있어야 전표를 적을 수 있어요'; END IF;
  IF _approve AND NOT public._gl_admin() THEN RAISE EXCEPTION '승인은 관리자만 할 수 있어요. 「승인 올리기」로 저장해 주세요'; END IF;
  _d := public._gl_date(p->>'d', '전표 날짜');
  IF _co IS NULL OR NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _co) THEN RAISE EXCEPTION '어느 사업자의 전표인지 골라 주세요'; END IF;
  IF public._tax_has_resident(_memo) THEN RAISE EXCEPTION '적요에 주민등록번호처럼 보이는 숫자가 있어요. 빼고 적어 주세요'; END IF;
  _lines := public._gl_manual_lines(p->'lines', _submit);
  PERFORM public._gl_manual_ready(_d, CASE WHEN _submit THEN _lines ELSE '[]'::jsonb END);
  _who := left(coalesce(public._actor_name(_uid), '전산'), 40);
  _status := CASE WHEN _approve THEN 'approved' WHEN _submit THEN 'waiting' ELSE 'draft' END;
  IF _id IS NULL AND _key IS NOT NULL THEN
    SELECT * INTO _m FROM public.gl_manual WHERE created_by = _uid AND client_key = _key;
    IF FOUND THEN RETURN public._gl_manual_json(_m) || '{"replayed": true}'::jsonb; END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('gl_manual|' || _co::text || '|' || extract(year FROM _d)::int));
  IF _id IS NOT NULL THEN
    SELECT * INTO _old FROM public.gl_manual WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '전표를 찾을 수 없어요. 지워졌을 수 있어요' USING HINT = 'gl_gone'; END IF;
    IF _old.rev <> coalesce((p->>'rev')::int, -1) THEN RAISE EXCEPTION '다른 사람이 먼저 이 전표를 고쳤어요. 다시 열어서 고쳐 주세요' USING HINT = 'gl_stale'; END IF;
    IF _old.status = 'approved' THEN RAISE EXCEPTION '승인된 전표는 고칠 수 없어요. 관리자가 승인을 풀면 고칠 수 있어요' USING HINT = 'gl_approved'; END IF;
  END IF;
  IF _id IS NULL OR _old.company_id <> _co OR _old.yr <> extract(year FROM _d)::int THEN
    SELECT coalesce(max(m.no), 0) + 1 INTO _no FROM public.gl_manual m WHERE m.company_id = _co AND m.yr = extract(year FROM _d)::int;
  ELSE _no := _old.no; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.gl_manual (no, yr, d, company_id, branch, memo, lines, status, client_key, created_by, created_by_name, updated_by_name, decided_by, decided_by_name, decided_at)
    VALUES (_no, extract(year FROM _d)::int, _d, _co, _br, _memo, _lines, _status, _key, _uid, _who, _who, CASE WHEN _approve THEN _uid END, CASE WHEN _approve THEN _who END, CASE WHEN _approve THEN now() END) RETURNING * INTO _m;
    PERFORM public._gl_log('manual', _m.id::text, CASE _status WHEN 'approved' THEN 'create+approve' WHEN 'waiting' THEN 'create+submit' ELSE 'create' END, NULL, to_jsonb(_m) - 'client_key');
  ELSE
    UPDATE public.gl_manual SET no = _no, yr = extract(year FROM _d)::int, d = _d, company_id = _co, branch = _br, memo = _memo, lines = _lines, status = _status, rev = rev + 1,
           reason = CASE WHEN _status = 'draft' THEN reason END, updated_at = now(), updated_by_name = _who,
           decided_by = CASE WHEN _approve THEN _uid END, decided_by_name = CASE WHEN _approve THEN _who END, decided_at = CASE WHEN _approve THEN now() END
     WHERE id = _id RETURNING * INTO _m;
    PERFORM public._gl_log('manual', _m.id::text, CASE _status WHEN 'approved' THEN 'update+approve' WHEN 'waiting' THEN 'update+submit' ELSE 'update' END, to_jsonb(_old) - 'client_key', to_jsonb(_m) - 'client_key');
  END IF;
  IF _approve THEN PERFORM public._gl_manual_post(_m.id); END IF;
  RETURN public._gl_manual_json(_m);
END $$;

/* p {id, rev, act: approve | reject | reopen, reason}. 관리자만. reopen = 승인 풀기 (장부에서 빠지고 다시 「승인 기다림」) */
CREATE OR REPLACE FUNCTION public.gl_manual_decide(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _uid uuid := auth.uid(); _id uuid := nullif(p->>'id', '')::uuid; _act text := coalesce(p->>'act', ''); _why text := nullif(left(btrim(coalesce(p->>'reason', '')), 200), ''); _old public.gl_manual; _m public.gl_manual; _who text;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._gl_admin() THEN RAISE EXCEPTION '전표 승인은 관리자만 할 수 있어요'; END IF;
  IF _act NOT IN ('approve', 'reject', 'reopen') THEN RAISE EXCEPTION '무엇을 할지 확인해 주세요'; END IF;
  SELECT * INTO _old FROM public.gl_manual WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '전표를 찾을 수 없어요. 지워졌을 수 있어요' USING HINT = 'gl_gone'; END IF;
  IF _old.rev <> coalesce((p->>'rev')::int, -1) THEN RAISE EXCEPTION '다른 사람이 먼저 이 전표를 고쳤어요. 다시 열어서 확인해 주세요' USING HINT = 'gl_stale'; END IF;
  _who := left(coalesce(public._actor_name(_uid), '전산'), 40);
  IF _act = 'approve' THEN
    IF _old.status <> 'waiting' THEN RAISE EXCEPTION '승인을 기다리는 전표만 승인할 수 있어요'; END IF;
    PERFORM public._gl_manual_lines(_old.lines, true);
    PERFORM public._gl_manual_ready(_old.d, _old.lines);
    UPDATE public.gl_manual SET status = 'approved', rev = rev + 1, reason = NULL, decided_by = _uid, decided_by_name = _who, decided_at = now(), updated_at = now() WHERE id = _id RETURNING * INTO _m;
    PERFORM public._gl_manual_post(_id);
  ELSIF _act = 'reject' THEN
    IF _old.status <> 'waiting' THEN RAISE EXCEPTION '승인을 기다리는 전표만 돌려보낼 수 있어요'; END IF;
    IF _why IS NULL OR char_length(_why) < 2 THEN RAISE EXCEPTION '돌려보내는 까닭을 적어 주세요'; END IF;
    UPDATE public.gl_manual SET status = 'rejected', rev = rev + 1, reason = _why, decided_by = _uid, decided_by_name = _who, decided_at = now(), updated_at = now() WHERE id = _id RETURNING * INTO _m;
  ELSE
    IF _old.status <> 'approved' THEN RAISE EXCEPTION '승인된 전표만 승인을 풀 수 있어요'; END IF;
    IF public._is_closed_date(_old.d) THEN PERFORM public._close_refuse(_old.d, '전표는'); END IF;
    DELETE FROM public.gl_vouchers WHERE key = 'manual|' || _id::text;
    UPDATE public.gl_manual SET status = 'waiting', rev = rev + 1, reason = _why, decided_by = NULL, decided_by_name = NULL, decided_at = NULL, updated_at = now() WHERE id = _id RETURNING * INTO _m;
  END IF;
  PERFORM public._gl_log('manual', _id::text, _act, jsonb_build_object('status', _old.status, 'rev', _old.rev), jsonb_build_object('status', _m.status, 'rev', _m.rev, 'reason', _why));
  RETURN public._gl_manual_json(_m);
END $$;

/* p {id, rev}. 승인 전 것만, 자기가 쓴 것 또는 관리자 */
CREATE OR REPLACE FUNCTION public.gl_manual_delete(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _id uuid := nullif(p->>'id', '')::uuid; _old public.gl_manual;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._can_write_books() THEN RAISE EXCEPTION '전표 입력 권한이 있어야 전표를 지울 수 있어요'; END IF;
  SELECT * INTO _old FROM public.gl_manual WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('deleted', false); END IF;
  IF _old.rev <> coalesce((p->>'rev')::int, -1) THEN RAISE EXCEPTION '다른 사람이 먼저 이 전표를 고쳤어요. 다시 열어서 확인해 주세요' USING HINT = 'gl_stale'; END IF;
  IF _old.status = 'approved' THEN RAISE EXCEPTION '승인된 전표는 지울 수 없어요. 관리자가 승인을 푼 뒤에 지워 주세요' USING HINT = 'gl_approved'; END IF;
  IF _old.created_by IS DISTINCT FROM auth.uid() AND NOT public._gl_admin() THEN RAISE EXCEPTION '다른 사람이 쓴 전표는 관리자만 지울 수 있어요'; END IF;
  DELETE FROM public.gl_manual WHERE id = _id;
  PERFORM public._gl_log('manual', _id::text, 'delete', to_jsonb(_old) - 'client_key', NULL);
  RETURN jsonb_build_object('deleted', true);
END $$;

/* p {what: manual | opening | account, ref, limit?}: 누가 언제 무엇을 바꿨는지 */
CREATE OR REPLACE FUNCTION public.gl_book_history(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id DESC) FROM (
    SELECT l.id, l.at, l.actor_name, l.what, l.ref, l.act, l.was, l.now FROM public.gl_book_log l WHERE l.what = p->>'what' AND (nullif(p->>'ref', '') IS NULL OR l.ref = p->>'ref')
     ORDER BY l.id DESC LIMIT least(coalesce((p->>'limit')::int, 50), 500)) x), '[]'::jsonb);
END $$;

-- ───────── 6. 장부: 잔액과 줄 ─────────
/*
 * 장부에 드는 줄을 한 줄씩 편다 (amt: + 차변, − 대변).
 * 사업자에 기초 잔액이 있으면 기준일까지의 전표는 빼고 기초 잔액 줄(opening)을 넣는다. 기초 잔액은 지점이 없어 「전체」나 「공통」에서만 든다.
 */
CREATE OR REPLACE FUNCTION public._gl_flat(p_until date, p_co text, p_br text, p_keys text[])
RETURNS TABLE (vid uuid, d date, k text, amt bigint, p text, m text, i int, opening boolean, secret boolean)
LANGUAGE sql STABLE SET search_path TO '' SET jit TO 'off' AS $$
  SELECT v.id, v.d, x.l->>'k', CASE WHEN x.l->>'s' = 'D' THEN (x.l->>'a')::bigint ELSE -(x.l->>'a')::bigint END,
         coalesce(nullif(btrim(x.l->>'p'), ''), nullif(btrim(v.partner), '')), coalesce(nullif(x.l->>'m', ''), v.memo), x.i::int, false, v.secret
    FROM public.gl_vouchers v LEFT JOIN public.gl_openings o ON o.company_id = v.company_id AND o.as_of IS NOT NULL
         CROSS JOIN LATERAL jsonb_array_elements(v.lines) WITH ORDINALITY x(l, i)
   WHERE v.d <= p_until AND (o.as_of IS NULL OR v.d > o.as_of)
     AND (p_co IS NULL OR (p_co = 'none' AND v.company_id IS NULL) OR v.company_id::text = p_co) AND (p_br IS NULL OR (p_br = 'none' AND v.branch IS NULL) OR v.branch = p_br)
     AND (p_keys IS NULL OR x.l->>'k' = ANY (p_keys))
  UNION ALL
  SELECT NULL::uuid, o.as_of, x.l->>'k', coalesce((x.l->>'dr')::bigint, 0) - coalesce((x.l->>'cr')::bigint, 0), nullif(btrim(x.l->>'p'), ''), NULL::text, x.i::int, true, false
    FROM public.gl_openings o CROSS JOIN LATERAL jsonb_array_elements(o.lines) WITH ORDINALITY x(l, i)
   WHERE o.as_of IS NOT NULL AND o.as_of <= p_until AND (p_co IS NULL OR o.company_id::text = p_co) AND (p_br IS NULL OR p_br = 'none') AND (p_keys IS NULL OR x.l->>'k' = ANY (p_keys))
$$;

/*
 * p {from, to, company?(uuid | none), branch?(이름 | none), by: account | partner | day | month, keys?}
 * open = 기간 앞까지의 잔액(차변 − 대변, 기초 잔액 포함). 기초 잔액의 기준일이 기간 안이면 그날까지는 기초로 치고 다음 날부터가 움직임이다.
 * by = day · month 는 움직임 줄({k, t, dr, cr})과 따로 기간 앞 잔액 줄({k, t: null, open})을 준다 (더하면 맞는다).
 */
CREATE OR REPLACE FUNCTION public.gl_balances(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _from date; _to date; _co text := nullif(p->>'company', ''); _br text := nullif(p->>'branch', ''); _by text := coalesce(nullif(p->>'by', ''), 'account'); _keys text[]; _pay boolean := public._can_view_payroll(); _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  _from := public._gl_date(p->>'from', '기간'); _to := public._gl_date(p->>'to', '기간');
  IF _to < _from OR _to - _from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요(1년까지)'; END IF;
  IF _by NOT IN ('account', 'partner', 'day', 'month') THEN RAISE EXCEPTION '묶는 방법을 확인해 주세요'; END IF;
  IF _co IS NOT NULL AND _co <> 'none' AND _co !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION '사업자를 확인해 주세요'; END IF;
  IF jsonb_typeof(p->'keys') = 'array' AND jsonb_array_length(p->'keys') > 0 THEN SELECT array_agg(e) INTO _keys FROM jsonb_array_elements_text(p->'keys') e; END IF;
  WITH f AS MATERIALIZED (SELECT * FROM public._gl_flat(_to, _co, _br, _keys)),
  g AS (
    SELECT f.k, CASE WHEN _by = 'partner' THEN f.p END AS gp,
           CASE WHEN _by IN ('day', 'month') AND NOT (f.opening OR f.d < _from) THEN to_char(f.d, CASE _by WHEN 'day' THEN 'YYYY-MM-DD' ELSE 'YYYY-MM' END) END AS gt,
           sum(CASE WHEN f.opening OR f.d < _from THEN f.amt ELSE 0 END)::bigint AS open,
           sum(CASE WHEN NOT f.opening AND f.d >= _from AND f.amt > 0 THEN f.amt ELSE 0 END)::bigint AS dr,
           sum(CASE WHEN NOT f.opening AND f.d >= _from AND f.amt < 0 THEN -f.amt ELSE 0 END)::bigint AS cr
      FROM f WHERE _pay OR NOT f.secret GROUP BY 1, 2, 3)
  SELECT jsonb_build_object('from', _from, 'to', _to, 'start_on', public.ledger_switch_date(), 'by', _by,
    'openings', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', c.id, 'name', c.company_name, 'as_of', o.as_of) ORDER BY c.sort_order, c.company_name)
                            FROM public.companies c LEFT JOIN public.gl_openings o ON o.company_id = c.id WHERE _co IS NULL OR c.id::text = _co), '[]'::jsonb),
    'hidden', (SELECT count(DISTINCT f.vid) FROM f WHERE f.secret AND NOT _pay),
    'no_company', (SELECT count(*) FROM public.gl_vouchers v WHERE v.company_id IS NULL AND v.d BETWEEN _from AND _to AND (_pay OR NOT v.secret) AND v.lines <> '[]'::jsonb),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('k', g.k, 'open', g.open, 'dr', g.dr, 'cr', g.cr)
                        || CASE WHEN _by = 'partner' THEN jsonb_build_object('p', g.gp) WHEN _by IN ('day', 'month') THEN jsonb_build_object('t', g.gt) ELSE '{}'::jsonb END ORDER BY g.k, g.gt NULLS FIRST, g.gp NULLS FIRST)
                        FROM g WHERE g.open <> 0 OR g.dr <> 0 OR g.cr <> 0), '[]'::jsonb)) INTO _out;
  RETURN _out;
END $$;

/*
 * p {from, to, keys?, company?, branch?, partner?('' = 거래처 없는 줄), q?, limit?, offset?}: 한 계정(열쇠 여럿)이나 한 거래처의 줄, 날짜 순.
 * bal 은 기간 앞 잔액에서 이어 온 값이라 쪽을 넘기거나 찾는 말을 넣어도 달라지지 않는다. dr·cr·n 은 찾는 말에 걸린 줄만 센다.
 */
CREATE OR REPLACE FUNCTION public.gl_book(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _from date; _to date; _co text := nullif(p->>'company', ''); _br text := nullif(p->>'branch', ''); _keys text[]; _pt text := p->>'partner'; _q text := lower(regexp_replace(coalesce(p->>'q', ''), '\s', '', 'g'));
  _pay boolean := public._can_view_payroll(); _lim int := least(greatest(coalesce((p->>'limit')::int, 100), 1), 20000); _off int := greatest(coalesce((p->>'offset')::int, 0), 0); _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  _from := public._gl_date(p->>'from', '기간'); _to := public._gl_date(p->>'to', '기간');
  IF _to < _from OR _to - _from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요(1년까지)'; END IF;
  IF _co IS NOT NULL AND _co <> 'none' AND _co !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION '사업자를 확인해 주세요'; END IF;
  IF jsonb_typeof(p->'keys') = 'array' AND jsonb_array_length(p->'keys') > 0 THEN SELECT array_agg(e) INTO _keys FROM jsonb_array_elements_text(p->'keys') e; END IF;
  IF _pt IS NOT NULL THEN _pt := btrim(_pt); END IF;
  WITH f AS MATERIALIZED (SELECT * FROM public._gl_flat(_to, _co, _br, _keys) x WHERE _pt IS NULL OR (_pt = '' AND x.p IS NULL) OR x.p = _pt),
  vis AS MATERIALIZED (SELECT * FROM f WHERE _pay OR NOT f.secret),
  o AS (SELECT coalesce(sum(vis.amt), 0)::bigint AS open FROM vis WHERE vis.opening OR vis.d < _from),
  run AS MATERIALIZED (SELECT vis.*, (SELECT o.open FROM o) + sum(vis.amt) OVER (ORDER BY vis.d, vis.vid, vis.i ROWS UNBOUNDED PRECEDING) AS bal, row_number() OVER (ORDER BY vis.d, vis.vid, vis.i) AS rn FROM vis WHERE NOT vis.opening AND vis.d >= _from),
  hit AS MATERIALIZED (SELECT * FROM run WHERE _q = '' OR lower(regexp_replace(concat(run.p, run.m), '\s', '', 'g')) LIKE '%' || replace(replace(_q, '%', '\%'), '_', '\_') || '%' OR abs(run.amt)::text = replace(_q, ',', '')),
  pg AS (SELECT * FROM hit ORDER BY hit.rn LIMIT _lim OFFSET _off)
  SELECT jsonb_build_object('open', (SELECT o.open FROM o), 'dr', (SELECT coalesce(sum(hit.amt) FILTER (WHERE hit.amt > 0), 0) FROM hit), 'cr', (SELECT coalesce(-sum(hit.amt) FILTER (WHERE hit.amt < 0), 0) FROM hit),
    'n', (SELECT count(*) FROM hit), 'hidden', (SELECT count(DISTINCT f.vid) FROM f WHERE f.secret AND NOT _pay),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'i', pg.i, 'd', pg.d, 'source', v.source, 'kind', v.kind, 'partner', pg.p, 'memo', pg.m, 'k', pg.k,
                          'dr', CASE WHEN pg.amt > 0 THEN pg.amt ELSE 0 END, 'cr', CASE WHEN pg.amt < 0 THEN -pg.amt ELSE 0 END, 'bal', pg.bal, 'origin_type', v.origin_type, 'origin_id', v.origin_id,
                          'others', coalesce((SELECT jsonb_agg(DISTINCT y->>'k') FROM jsonb_array_elements(v.lines) y WHERE y->>'k' <> pg.k), '[]'::jsonb)) ORDER BY pg.rn)
                        FROM pg JOIN public.gl_vouchers v ON v.id = pg.vid), '[]'::jsonb)) INTO _out;
  RETURN _out;
END $$;

-- ───────── 7. 권한 ─────────
REVOKE ALL ON FUNCTION public._gl_admin(), public._can_write_books(), public._gl_date(text, text), public._gl_manual_lines(jsonb, boolean), public._gl_log(text, text, text, jsonb, jsonb), public._gl_manual_json(public.gl_manual),
  public._gl_manual_post(uuid), public._gl_manual_ready(date, jsonb), public._gl_flat(date, text, text, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_account_list(), public.gl_account_save(jsonb), public.gl_opening_get(uuid), public.gl_opening_save(jsonb), public.gl_manual_list(jsonb), public.gl_manual_save(jsonb), public.gl_manual_decide(jsonb),
  public.gl_manual_delete(jsonb), public.gl_book_history(jsonb), public.gl_balances(jsonb), public.gl_book(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gl_account_list(), public.gl_account_save(jsonb), public.gl_opening_get(uuid), public.gl_opening_save(jsonb), public.gl_manual_list(jsonb), public.gl_manual_save(jsonb), public.gl_manual_decide(jsonb),
  public.gl_manual_delete(jsonb), public.gl_book_history(jsonb), public.gl_balances(jsonb), public.gl_book(jsonb) TO authenticated, service_role;
