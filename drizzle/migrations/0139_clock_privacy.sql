-- 출근·퇴근 버튼을 없애고(지문 도장과 시트로만 본다) 근태·수당·위치의 개인정보 구멍을 막는다.
-- 옛 출퇴근 기록(attendance_records, attendance_breaks, overtime_settlements)은 그대로 둔다. 이 파일은 있는 자료를 지우거나 고치지 않는다.

-- ── 1) 본인 지문 도장 보기 ─────────────────────────────────────────────
-- 이름 비교용: 띄어쓰기와 괄호를 빼고 견준다 (시트의 「직원B(강진)」 = 이름 + 지점)
CREATE OR REPLACE FUNCTION public._name_key(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT regexp_replace(coalesce(p_name, ''), '[\s()（）·]', '', 'g')
$$;
REVOKE ALL ON FUNCTION public._name_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._name_key(text) TO authenticated, service_role;

-- fingerprint_days 는 관리자만 읽는다. 직원은 이 함수로 자기 줄만 본다 (누구인지는 employees.user_id 로 서버가 찾는다).
-- 도장은 이름으로 이어져 있어서, 같은 이름이 또 있으면 자기 지점 것만, 지점까지 같으면 아무것도 돌려주지 않는다.
CREATE OR REPLACE FUNCTION public.my_fingerprint(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid uuid := auth.uid();
  _id uuid; _name text; _branch text; _key text;
  _same int; _near int;
  _state text := 'ok';
  _days jsonb; _fixes jsonb; _hidden int := 0; _ever boolean; _up jsonb;
BEGIN
  IF _uid IS NULL OR NOT public.is_staff(_uid) THEN
    RAISE EXCEPTION '직원만 볼 수 있어요' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 100 THEN
    RAISE EXCEPTION '기간을 다시 골라 주세요 (한 번에 100일까지)';
  END IF;
  SELECT coalesce(jsonb_object_agg(x.branch, x.until), '{}'::jsonb) INTO _up
    FROM (SELECT f.branch, max(f.work_date) AS until FROM public.fingerprint_days f GROUP BY f.branch) x;

  SELECT e.id, btrim(e.name), nullif(btrim(e.branch), '') INTO _id, _name, _branch
    FROM public.employees e WHERE e.user_id = _uid AND e.is_active ORDER BY e.created_at LIMIT 1;
  IF _id IS NULL THEN
    RETURN jsonb_build_object('state', 'no_employee', 'name', NULL, 'branch', NULL, 'ever', false,
      'days', '[]'::jsonb, 'fixes', '[]'::jsonb, 'fixes_hidden', 0, 'uploaded', _up);
  END IF;
  _key := public._name_key(_name);

  -- 같은 이름: 지금 다니는 사람과, 그 기간에 다녔던 사람
  SELECT count(*), count(*) FILTER (WHERE _branch IS NULL OR nullif(btrim(e.branch), '') IS NULL OR btrim(e.branch) = _branch)
    INTO _same, _near
    FROM public.employees e
   WHERE e.id <> _id AND public._name_key(e.name) = _key AND (e.is_active OR e.resigned_at IS NULL OR e.resigned_at >= p_from);
  IF _same > 0 THEN _state := CASE WHEN _near > 0 THEN 'same_name' ELSE 'branch_only' END; END IF;
  IF _state = 'same_name' THEN
    RETURN jsonb_build_object('state', _state, 'name', _name, 'branch', _branch, 'ever', false,
      'days', '[]'::jsonb, 'fixes', '[]'::jsonb, 'fixes_hidden', 0, 'uploaded', _up);
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('employee_name', _name, 'branch', f.branch, 'work_date', f.work_date, 'stamps', f.stamps)
                            ORDER BY f.work_date, f.branch), '[]'::jsonb) INTO _days
    FROM public.fingerprint_days f
   WHERE public._name_key(f.employee_name) = _key AND f.work_date BETWEEN p_from AND p_to
     AND (_state = 'ok' OR f.branch = _branch);
  SELECT EXISTS (SELECT 1 FROM public.fingerprint_days f
                  WHERE public._name_key(f.employee_name) = _key AND (_state = 'ok' OR f.branch = _branch)) INTO _ever;

  -- 고친 시각은 이름과 날짜로만 적혀 지점을 모른다: 같은 이름이 있으면 보여 주지 않고 몇 건인지만 말한다
  IF _state = 'ok' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('employee_name', _name, 'work_date', x.work_date, 'in_at', x.in_at, 'out_at', x.out_at, 'note', x.note)
                              ORDER BY x.work_date), '[]'::jsonb) INTO _fixes
      FROM public.fingerprint_fixes x WHERE public._name_key(x.employee_name) = _key AND x.work_date BETWEEN p_from AND p_to;
  ELSE
    _fixes := '[]'::jsonb;
    SELECT count(*) INTO _hidden FROM public.fingerprint_fixes x
     WHERE public._name_key(x.employee_name) = _key AND x.work_date BETWEEN p_from AND p_to;
  END IF;
  RETURN jsonb_build_object('state', _state, 'name', _name, 'branch', _branch, 'ever', _ever,
    'days', _days, 'fixes', _fixes, 'fixes_hidden', _hidden, 'uploaded', _up);
END $$;
REVOKE ALL ON FUNCTION public.my_fingerprint(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_fingerprint(date, date) TO authenticated, service_role;

-- ── 2) 초과수당 확인 서명과 지급을 나눈다 ───────────────────────────────
-- 서명(signed_at) = 본인이 그 금액을 봤다. 지급(is_paid) = 관리자가 줬다고 체크했다.
-- period_*·hours·overtime_amount·bonus_amount·total_amount = 서명할 때 본인이 본 값. 전에는 서명하면 is_paid 도 켜졌다: 그런 옛 줄은 paid_by 가 비어 있다.
ALTER TABLE public.overtime_payout_signatures
  ADD COLUMN IF NOT EXISTS paid_by uuid,
  ADD COLUMN IF NOT EXISTS paid_by_name text,
  ADD COLUMN IF NOT EXISTS paid_amount numeric,
  ADD COLUMN IF NOT EXISTS previous jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMENT ON COLUMN public.overtime_payout_signatures.previous IS '금액이 바뀌어 다시 서명했을 때 그 전 서명들';

-- 로그인한 직원의 줄인지: employee_id 가 있으면 그것으로, 없는 옛 줄은 이름(같은 이름이 있으면 이름+지점)으로
CREATE OR REPLACE FUNCTION public._payout_is_mine(p_employee uuid, p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.employees e
     WHERE e.user_id = auth.uid() AND e.is_active
       AND CASE WHEN p_employee IS NOT NULL THEN e.id = p_employee
                ELSE (nullif(btrim(e.branch), '') IS NOT NULL AND public._name_key(p_name) = public._name_key(e.name || e.branch))
                  OR (public._name_key(p_name) = public._name_key(e.name)
                      AND NOT EXISTS (SELECT 1 FROM public.employees o WHERE o.id <> e.id AND public._name_key(o.name) = public._name_key(e.name)))
           END)
$$;
REVOKE ALL ON FUNCTION public._payout_is_mine(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._payout_is_mine(uuid, text) TO authenticated, service_role;

ALTER TABLE public.overtime_payout_signatures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS admin_all_overtime_signatures ON public.overtime_payout_signatures;
DROP POLICY IF EXISTS employee_sign_own_overtime ON public.overtime_payout_signatures;
DROP POLICY IF EXISTS employee_update_own_overtime ON public.overtime_payout_signatures;
DROP POLICY IF EXISTS employee_view_own_overtime_signature ON public.overtime_payout_signatures;
DROP POLICY IF EXISTS overtime_signatures_read ON public.overtime_payout_signatures;
CREATE POLICY overtime_signatures_read ON public.overtime_payout_signatures FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
      OR ((SELECT public.is_staff((SELECT auth.uid()))) AND public._payout_is_mine(employee_id, employee_name)));
REVOKE ALL ON public.overtime_payout_signatures FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.overtime_payout_signatures FROM authenticated;
GRANT SELECT ON public.overtime_payout_signatures TO authenticated;

-- 시트의 한 줄에 맞는 서명 줄 찾기·자리 비우기. 시트에 줄이 끼어들면 줄 번호가 밀리므로 (이름, 기간)을 먼저 본다.
CREATE OR REPLACE FUNCTION public._payout_row(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _tab text := btrim(coalesce(p->>'tab', '')); _row int := nullif(p->>'row_index', '')::int; _name text := btrim(coalesce(p->>'name', ''));
  _from text := nullif(btrim(coalesce(p->>'period_start', '')), ''); _to text := nullif(btrim(coalesce(p->>'period_end', '')), '');
  _id uuid := nullif(p->>'id', '')::uuid;
BEGIN
  IF _tab = '' OR char_length(_tab) > 80 OR _row IS NULL OR _row < 1 OR _row > 2000 OR _name = '' OR char_length(_name) > 60 THEN
    RAISE EXCEPTION '시트의 어느 줄인지 알 수 없어요. 새로고침한 뒤 다시 해 주세요';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('overtime_payout|' || _tab));
  IF _id IS NOT NULL THEN
    SELECT s.id INTO _id FROM public.overtime_payout_signatures s
     WHERE s.id = _id AND s.sheet_tab = _tab AND public._name_key(s.employee_name) = public._name_key(_name) FOR UPDATE;
    IF _id IS NULL THEN RAISE EXCEPTION '시트가 바뀌었어요. 새로고침한 뒤 다시 해 주세요'; END IF;
  ELSE
    SELECT s.id INTO _id FROM public.overtime_payout_signatures s
     WHERE s.sheet_tab = _tab AND public._name_key(s.employee_name) = public._name_key(_name)
       AND s.period_start IS NOT DISTINCT FROM _from AND s.period_end IS NOT DISTINCT FROM _to
     ORDER BY (s.row_index = _row) DESC, s.created_at LIMIT 1 FOR UPDATE;
  END IF;
  -- 그 줄 번호를 다른 기록이 쓰고 있으면 밀린 것이다: 음수 번호로 비켜 둔다 (이름과 기간으로 계속 찾는다)
  UPDATE public.overtime_payout_signatures s
     SET row_index = least(0, (SELECT min(m.row_index) FROM public.overtime_payout_signatures m WHERE m.sheet_tab = _tab)) - 1
   WHERE s.sheet_tab = _tab AND s.row_index = _row AND s.id IS DISTINCT FROM _id;
  IF _id IS NULL THEN
    INSERT INTO public.overtime_payout_signatures (sheet_tab, row_index, employee_name, period_start, period_end)
    VALUES (_tab, _row, _name, _from, _to) RETURNING id INTO _id;
  ELSE
    -- 서명한 기간은 서명할 때만 바뀐다 (그 전에는 시트를 따라간다)
    UPDATE public.overtime_payout_signatures SET row_index = _row,
      period_start = CASE WHEN signed_at IS NULL THEN _from ELSE period_start END,
      period_end = CASE WHEN signed_at IS NULL THEN _to ELSE period_end END
    WHERE id = _id;
  END IF;
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public._payout_row(jsonb) FROM PUBLIC, anon, authenticated;

-- 본인이 「확인했어요」 서명. 지급 표시는 건드리지 않는다. p {tab, row_index, id?, name, period_start, period_end, hours, amount, bonus, total, signature}
CREATE OR REPLACE FUNCTION public.sign_overtime_payout(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid uuid := auth.uid(); _emp uuid; _id uuid; s record; _again boolean := false;
  _sig text := coalesce(p->>'signature', '');
  _h numeric := nullif(p->>'hours', '')::numeric; _a numeric := nullif(p->>'amount', '')::numeric;
  _b numeric := nullif(p->>'bonus', '')::numeric; _t numeric := nullif(p->>'total', '')::numeric;
  _from text := nullif(btrim(coalesce(p->>'period_start', '')), ''); _to text := nullif(btrim(coalesce(p->>'period_end', '')), '');
BEGIN
  IF _uid IS NULL OR NOT public.is_staff(_uid) THEN RAISE EXCEPTION '직원만 서명할 수 있어요' USING ERRCODE = '42501'; END IF;
  SELECT e.id INTO _emp FROM public.employees e WHERE e.user_id = _uid AND e.is_active ORDER BY e.created_at LIMIT 1;
  IF _emp IS NULL THEN RAISE EXCEPTION '내 직원 정보가 계정에 이어져 있지 않아요. 관리자에게 말해 주세요' USING ERRCODE = '42501'; END IF;
  IF NOT public._payout_is_mine(NULL, p->>'name') THEN
    RAISE EXCEPTION '서명은 본인만 할 수 있어요. 시트의 이름이 내 이름과 다르거나 같은 이름의 직원이 있으면 관리자에게 말해 주세요' USING ERRCODE = '42501';
  END IF;
  IF _sig !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' OR char_length(_sig) < 200 OR char_length(_sig) > 600000 THEN
    RAISE EXCEPTION '서명을 다시 그려 주세요';
  END IF;
  _id := public._payout_row(p);
  SELECT * INTO s FROM public.overtime_payout_signatures WHERE id = _id;
  IF s.employee_id IS NOT NULL AND s.employee_id <> _emp THEN RAISE EXCEPTION '다른 사람의 서명 자리예요. 새로고침한 뒤 다시 해 주세요' USING ERRCODE = '42501'; END IF;
  IF s.signed_at IS NOT NULL THEN
    IF (s.hours, s.overtime_amount, s.bonus_amount, s.total_amount, s.period_start, s.period_end) IS NOT DISTINCT FROM (_h, _a, _b, _t, _from, _to) THEN
      UPDATE public.overtime_payout_signatures SET employee_id = _emp WHERE id = _id AND employee_id IS NULL;
      RETURN jsonb_build_object('id', _id, 'signed_at', s.signed_at, 'already', true);
    END IF;
    _again := true;
  END IF;
  UPDATE public.overtime_payout_signatures SET
    previous = CASE WHEN _again THEN previous || jsonb_build_object('signed_at', s.signed_at, 'period_start', s.period_start, 'period_end', s.period_end, 'hours', s.hours, 'amount', s.overtime_amount,
                 'bonus', s.bonus_amount, 'total', s.total_amount, 'signature', s.signature_data) ELSE previous END,
    employee_id = _emp, employee_name = btrim(p->>'name'), period_start = _from, period_end = _to,
    hours = _h, overtime_amount = _a, bonus_amount = _b, total_amount = _t, signature_data = _sig, signed_by = _uid, signed_at = now()
  WHERE id = _id;
  RETURN jsonb_build_object('id', _id, 'signed_at', now(), 'already', false, 'again', _again);
END $$;
REVOKE ALL ON FUNCTION public.sign_overtime_payout(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sign_overtime_payout(jsonb) TO authenticated, service_role;

-- 관리자가 「지급했어요」 체크·풀기. 서명은 건드리지 않는다. p {tab, row_index, id?, name, period_start, period_end, total, paid}
CREATE OR REPLACE FUNCTION public.set_overtime_payout_paid(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid uuid := auth.uid(); _id uuid; s record; _emp uuid;
  _paid boolean := coalesce((p->>'paid')::boolean, false); _t numeric := nullif(p->>'total', '')::numeric;
BEGIN
  IF _uid IS NULL OR NOT public.has_role(_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION '지급 표시는 관리자만 할 수 있어요' USING ERRCODE = '42501';
  END IF;
  _id := public._payout_row(p);
  SELECT * INTO s FROM public.overtime_payout_signatures WHERE id = _id;
  IF s.is_paid = _paid AND (NOT _paid OR (s.paid_by IS NOT NULL AND s.paid_amount IS NOT DISTINCT FROM _t)) THEN
    RETURN jsonb_build_object('id', _id, 'paid', _paid, 'already', true);
  END IF;
  IF s.employee_id IS NULL THEN
    SELECT min(e.id::text)::uuid INTO _emp FROM public.employees e
     WHERE public._name_key(p->>'name') IN (public._name_key(e.name), public._name_key(e.name || coalesce(e.branch, '')))
    HAVING count(*) = 1;
  END IF;
  UPDATE public.overtime_payout_signatures SET
    is_paid = _paid, paid_at = CASE WHEN _paid THEN now() END, paid_by = CASE WHEN _paid THEN _uid END,
    paid_by_name = CASE WHEN _paid THEN public._actor_name(_uid) END, paid_amount = CASE WHEN _paid THEN _t END,
    employee_id = coalesce(employee_id, _emp)
  WHERE id = _id;
  RETURN jsonb_build_object('id', _id, 'paid', _paid, 'already', false);
END $$;
REVOKE ALL ON FUNCTION public.set_overtime_payout_paid(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_overtime_payout_paid(jsonb) TO authenticated, service_role;

-- ── 3) 출퇴근 위치(technician_locations): 관리자와 본인만 읽고, 직원은 더 적거나 고치지 못한다 ──
ALTER TABLE public.technician_locations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin/employee access technician_locations" ON public.technician_locations;
DROP POLICY IF EXISTS technician_locations_read ON public.technician_locations;
CREATE POLICY technician_locations_read ON public.technician_locations FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
      OR ((SELECT public.is_staff((SELECT auth.uid()))) AND technician_name = (SELECT public.my_employee_name())));
DROP POLICY IF EXISTS technician_locations_admin_delete ON public.technician_locations;
CREATE POLICY technician_locations_admin_delete ON public.technician_locations FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- 오래된 위치 정리. 만들어만 둔다: 이 파일은 부르지도, 날마다 돌게 걸지도 않는다 (대표 허락 뒤 따로).
--   · 출근·퇴근 때 남은 위치(technician_locations)와 옛 출퇴근 기록의 좌표: p_days 일 지난 것
--   · 출장 위치 공유(staff_live_locations): 공유가 끝나고 하루 지난 마지막 좌표
-- p_dry = true 면 몇 건인지만 센다. 출퇴근 기록 줄은 지우지 않고 좌표만 비운다.
CREATE OR REPLACE FUNCTION public.prune_locations(p_days int DEFAULT 90, p_dry boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _cut timestamptz; _a int; _b int; _c int;
BEGIN
  IF p_days IS NULL OR p_days < 7 THEN RAISE EXCEPTION '7일보다 짧게는 지울 수 없어요'; END IF;
  _cut := now() - make_interval(days => p_days);
  SELECT count(*) INTO _a FROM public.technician_locations t WHERE t.created_at < _cut;
  SELECT count(*) INTO _b FROM public.attendance_records r
   WHERE r.date < (_cut AT TIME ZONE 'Asia/Seoul')::date AND coalesce(r.latitude_in, r.longitude_in, r.latitude_out, r.longitude_out) IS NOT NULL;
  SELECT count(*) INTO _c FROM public.staff_live_locations l
   WHERE coalesce(l.lat, l.lng) IS NOT NULL AND (NOT l.sharing OR l.share_until < now()) AND l.updated_at < now() - interval '1 day';
  IF NOT coalesce(p_dry, true) THEN
    DELETE FROM public.technician_locations t WHERE t.created_at < _cut;
    UPDATE public.attendance_records r SET latitude_in = NULL, longitude_in = NULL, latitude_out = NULL, longitude_out = NULL
     WHERE r.date < (_cut AT TIME ZONE 'Asia/Seoul')::date AND coalesce(r.latitude_in, r.longitude_in, r.latitude_out, r.longitude_out) IS NOT NULL;
    UPDATE public.staff_live_locations l SET lat = NULL, lng = NULL, accuracy = NULL
     WHERE coalesce(l.lat, l.lng) IS NOT NULL AND (NOT l.sharing OR l.share_until < now()) AND l.updated_at < now() - interval '1 day';
  END IF;
  RETURN jsonb_build_object('dry', coalesce(p_dry, true), 'days', p_days, 'technician_locations', _a, 'attendance_coords', _b, 'live_locations', _c);
END $$;
REVOKE ALL ON FUNCTION public.prune_locations(int, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_locations(int, boolean) TO service_role;

-- ── 4) 기록이 있는 직원은 지우지 못한다 (퇴사 처리만) ────────────────────
-- 직원을 지우면 출퇴근·휴가·정산이 함께 사라졌다(ON DELETE CASCADE). employees 를 가리키는 모든 표를 그때그때 찾아 보므로
-- 나중에 생기는 표(급여 등)도 저절로 지켜진다. 돌려주는 값은 화면에 그대로 보여 주는 이유들.
CREATE OR REPLACE FUNCTION public._employee_keep_reasons(p_id uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _e record; r record; _n bigint; _out text[] := '{}'; _key text;
BEGIN
  SELECT * INTO _e FROM public.employees WHERE id = p_id;
  IF NOT FOUND THEN RETURN _out; END IF;
  IF _e.user_id IS NOT NULL THEN _out := _out || '로그인 계정이 이어져 있음'::text; END IF;
  FOR r IN SELECT DISTINCT k.relname::text AS tbl, a.attname::text AS col
             FROM pg_catalog.pg_constraint c
             JOIN pg_catalog.pg_class k ON k.oid = c.conrelid
             JOIN pg_catalog.pg_namespace ns ON ns.oid = k.relnamespace AND ns.nspname = 'public'
             JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
            WHERE c.contype = 'f' AND c.confrelid = 'public.employees'::regclass AND k.relname <> 'staff_live_locations'
            ORDER BY 1, 2 LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = $1', r.tbl, r.col) INTO _n USING p_id;
    IF _n > 0 THEN
      _out := _out || (CASE r.tbl WHEN 'attendance_records' THEN '출퇴근 기록' WHEN 'attendance_breaks' THEN '외출 기록' WHEN 'leave_requests' THEN '휴가'
        WHEN 'leave_adjustments' THEN '휴가 조정' WHEN 'overtime_settlements' THEN '초과근무 정산' WHEN 'overtime_payout_signatures' THEN '초과수당 서명'
        WHEN 'sheet_assignments' THEN '작업 배정' ELSE '다른 기록(' || r.tbl || ')' END || ' ' || _n || '건');
    END IF;
  END LOOP;
  -- 이름으로만 이어진 기록 (같은 이름의 다른 직원이 있으면 누구 것인지 몰라서 이유로 세지 않는다)
  _key := public._name_key(_e.name);
  IF NOT EXISTS (SELECT 1 FROM public.employees o WHERE o.id <> p_id AND public._name_key(o.name) = _key) THEN
    SELECT count(*) INTO _n FROM public.fingerprint_days f WHERE public._name_key(f.employee_name) = _key AND cardinality(f.stamps) > 0;
    IF _n > 0 THEN _out := _out || ('지문 도장 ' || _n || '일')::text; END IF;
    SELECT count(*) INTO _n FROM public.overtime_payout_signatures s WHERE s.employee_id IS NULL AND public._name_key(s.employee_name) = _key;
    IF _n > 0 THEN _out := _out || ('초과수당 서명 ' || _n || '건')::text; END IF;
  END IF;
  RETURN _out;
END $$;
REVOKE ALL ON FUNCTION public._employee_keep_reasons(uuid) FROM PUBLIC, anon, authenticated;

-- 관리자 화면용: 지울 수 있는지 먼저 물어본다
CREATE OR REPLACE FUNCTION public.employee_delete_check(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r text[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION '관리자만 할 수 있어요' USING ERRCODE = '42501';
  END IF;
  _r := public._employee_keep_reasons(p_id);
  RETURN jsonb_build_object('ok', cardinality(_r) = 0, 'reasons', to_jsonb(_r));
END $$;
REVOKE ALL ON FUNCTION public.employee_delete_check(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employee_delete_check(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.employees_keep_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    _r := public._employee_keep_reasons(OLD.id);
    IF cardinality(_r) > 0 THEN
      RAISE EXCEPTION '% 님은 기록이 있어 지울 수 없어요 (%). 「퇴사 처리」를 쓰면 기록은 남고 로그인만 막혀요', OLD.name, array_to_string(_r, ', ')
        USING HINT = 'employee_has_records';
    END IF;
    RETURN OLD;
  END IF;
  -- 퇴사한 사람의 계정을 떼면 「퇴사」 표시가 계정에서 떨어져 다시 들어올 수 있게 된다 (is_staff 는 이어진 직원 줄로 퇴사를 안다)
  IF NOT OLD.is_active AND NOT NEW.is_active AND OLD.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id
     AND EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id = OLD.user_id AND u.role = 'employee'::public.app_role)
     AND EXISTS (SELECT 1 FROM auth.users a WHERE a.id = OLD.user_id) THEN  -- 계정 자체를 지우는 길(ON DELETE SET NULL)은 막지 않는다
    RAISE EXCEPTION '퇴사한 % 님의 계정 연동을 풀면 그 계정으로 다시 들어올 수 있어요. 계정 역할을 먼저 「고객」으로 바꾼 뒤 풀어 주세요', OLD.name
      USING HINT = 'resigned_account';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.employees_keep_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_employees_keep_guard ON public.employees;
CREATE TRIGGER trg_employees_keep_guard BEFORE DELETE OR UPDATE OF user_id ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.employees_keep_guard();

-- ── 5) 거래 기록이 있는 고객은 지우지 못한다 ──────────────────────────────
-- 잔액이 0 이면 미수금 줄이 없어서 고객이 지워졌고, 그때 거래 원장이 함께 사라졌다(ledger_entries ON DELETE CASCADE).
-- 고객 합치기는 기록을 먼저 옮긴 뒤 지우므로 그대로 되고, 휴지통 되살리기는 넣기만 해서 상관없다.
CREATE OR REPLACE FUNCTION public.customers_delete_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _out text[] := '{}'; _n bigint; r record;
BEGIN
  IF EXISTS (SELECT 1 FROM public.customers c WHERE c.bill_to = OLD.id) THEN
    RAISE EXCEPTION '이 고객 장부에 함께 적는 가족이 있어요. 가족·관계에서 먼저 미수를 따로로 바꿔 주세요';
  END IF;
  SELECT count(*) INTO _n FROM public.ledger_entries l WHERE l.customer_id = OLD.id OR l.for_customer_id = OLD.id;
  IF _n > 0 THEN _out := _out || ('거래 원장 ' || _n || '줄')::text; END IF;
  FOR r IN SELECT * FROM (VALUES
      ('machines', 'customer_id', '기계'), ('part_sales', 'customer_id', '부품 판매'), ('repairs', 'bill_customer_id', '수리비 청구'),
      ('repair_logs', 'customer_id', '옛 정비 기록'), ('machine_sales_history', 'to_customer_id', '기계 판매'), ('machine_sales_history', 'from_customer_id', '기계 인수·반납'),
      ('finance_records', 'customer_id', '미수금'), ('receivable_promises', 'customer_id', '입금 약속'), ('bank_deposits', 'customer_id', '통장 입금'),
      ('bank_tx_allocations', 'customer_id', '통장 거래'), ('tax_invoices', 'customer_id', '세금계산서'), ('documents', 'customer_id', '문서')) v(tbl, col, label) LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = $1', r.tbl, r.col) INTO _n USING OLD.id;
    IF _n > 0 THEN _out := _out || (r.label || ' ' || _n || '건')::text; END IF;
  END LOOP;
  IF cardinality(_out) > 0 THEN
    RAISE EXCEPTION '% 고객은 거래 기록이 있어 지울 수 없어요 (%). 같은 사람이 두 번 등록됐으면 「다른 고객과 합치기」를 써 주세요', OLD.name, array_to_string(_out, ', ')
      USING HINT = 'customer_has_books';
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.customers_delete_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_customers_delete_guard ON public.customers;
CREATE TRIGGER trg_customers_delete_guard BEFORE DELETE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.customers_delete_guard();

-- ── 6) 변경 기록에 월급·시급 값을 남기지 않는다 ───────────────────────────
-- 바뀐 사실만 「바뀜」으로 남기고, 새로 넣거나 지울 때는 아예 뺀다. 출퇴근 좌표도 더 남기지 않는다. 그 밖은 그대로.
CREATE OR REPLACE FUNCTION public.audit_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  o jsonb; n jsonb; d jsonb := '{}'::jsonb; k text;
  skip text[] := ARRAY['updated_at','updated_by','created_at','resident_number','customer_ssn','search_text','geocoded_address',
                       'latitude_in','longitude_in','latitude_out','longitude_out'];
  secret text[] := ARRAY['salary','overtime_hourly_rate'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    n := to_jsonb(NEW) - skip - secret;
    INSERT INTO public.audit_log (table_name, row_id, action, changed, user_id)
    VALUES (TG_TABLE_NAME, n->>'id', CASE WHEN coalesce(current_setting('app.restoring', true), '') = 'on' THEN '되살림' ELSE '등록' END, n, auth.uid());
  ELSIF TG_OP = 'DELETE' THEN
    o := to_jsonb(OLD) - skip - secret;
    INSERT INTO public.audit_log (table_name, row_id, action, changed, user_id) VALUES (TG_TABLE_NAME, o->>'id', '삭제', o, auth.uid());
  ELSE
    o := to_jsonb(OLD); n := to_jsonb(NEW);
    FOR k IN SELECT jsonb_object_keys(n) LOOP
      IF NOT (k = ANY (skip)) AND (o->k) IS DISTINCT FROM (n->k) THEN
        d := d || jsonb_build_object(k, CASE WHEN k = ANY (secret) THEN to_jsonb('바뀜'::text) ELSE jsonb_build_array(o->k, n->k) END);
      END IF;
    END LOOP;
    IF d = '{}'::jsonb THEN RETURN NULL; END IF;
    INSERT INTO public.audit_log (table_name, row_id, action, changed, user_id) VALUES (TG_TABLE_NAME, n->>'id', '수정', d, auth.uid());
  END IF;
  RETURN NULL;
END;
$function$;
