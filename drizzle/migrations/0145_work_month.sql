-- 근태 확정: 지문 도장·고친 시각·휴가·공휴일로 하루하루를 법 기준 시간으로 나누고, 이상한 날만 사람이 확인해 달을 굳힌다.
-- 급여(0146·0147)를 볼 사람 명단도 여기서 만든다. 관리자라고 저절로 되지 않는다 (공급가표 price_book_viewers 와 같은 생각).
-- 표는 누구에게도 바로 열지 않고(REVOKE), 아래 함수로만 읽고 쓴다. 변경 기록(audit_row)·휴지통(trash_capture)을 붙이지 않는다.

-- ═════════ 급여를 볼 사람 ═════════
CREATE TABLE IF NOT EXISTS public.payroll_viewers (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  level text NOT NULL DEFAULT 'view' CHECK (level IN ('view', 'edit', 'owner')),
  added_by_name text,
  added_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.payroll_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor uuid DEFAULT auth.uid(),
  actor_name text,
  action text NOT NULL CHECK (char_length(action) <= 40),
  employee_id uuid,
  run_id uuid,
  note text CHECK (char_length(note) <= 500),
  detail jsonb
);
CREATE INDEX IF NOT EXISTS payroll_log_at_idx ON public.payroll_log (at DESC);
ALTER TABLE public.payroll_viewers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payroll_viewers, public.payroll_log FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._payroll_level() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT v.level FROM public.payroll_viewers v WHERE v.user_id = auth.uid() AND public.is_staff(v.user_id)
$$;
CREATE OR REPLACE FUNCTION public._can_view_payroll() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public._payroll_level() IS NOT NULL $$;
CREATE OR REPLACE FUNCTION public._can_manage_payroll() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT coalesce(public._payroll_level() IN ('edit', 'owner'), false) $$;
/** 화면이 메뉴를 보일지 묻는 함수. 명단에 없으면 null */
CREATE OR REPLACE FUNCTION public.payroll_access() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public._payroll_level() $$;

CREATE OR REPLACE FUNCTION public._payroll_say(p_action text, p_employee uuid, p_run uuid, p_note text DEFAULT NULL, p_detail jsonb DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.payroll_log (actor_name, action, employee_id, run_id, note, detail)
  VALUES (public._actor_name(auth.uid()), p_action, p_employee, p_run, left(p_note, 500), p_detail)
$$;

CREATE OR REPLACE FUNCTION public.payroll_viewer_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public._payroll_level() IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION '급여를 볼 사람은 대표(주인)만 볼 수 있어요'; END IF;
  RETURN jsonb_build_object(
    'viewers', (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', v.user_id, 'name', coalesce(public._actor_name(v.user_id), '이름 없음'), 'level', v.level,
                  'added_by', v.added_by_name, 'added_at', v.added_at, 'me', v.user_id = auth.uid(), 'staff', public.is_staff(v.user_id)) ORDER BY v.added_at), '[]'::jsonb) FROM public.payroll_viewers v),
    'staff', (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', e.user_id, 'name', e.name) ORDER BY e.name), '[]'::jsonb)
                FROM public.employees e WHERE e.user_id IS NOT NULL AND public.is_staff(e.user_id)
                 AND NOT EXISTS (SELECT 1 FROM public.payroll_viewers v WHERE v.user_id = e.user_id)),
    'log', (SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) FROM (
              SELECT g.at, g.actor_name AS who, g.action, g.note, e.name AS employee FROM public.payroll_log g LEFT JOIN public.employees e ON e.id = g.employee_id
               ORDER BY g.id DESC LIMIT 100) l));
END $$;

CREATE OR REPLACE FUNCTION public.set_payroll_viewer(p_user uuid, p_level text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _was text;
BEGIN
  IF public._payroll_level() IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION '급여를 볼 사람은 대표(주인)만 정할 수 있어요'; END IF;
  IF p_level IS NOT NULL AND p_level NOT IN ('view', 'edit', 'owner') THEN RAISE EXCEPTION '볼 수 있는 정도를 골라 주세요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payroll_viewers'));
  SELECT level INTO _was FROM public.payroll_viewers WHERE user_id = p_user FOR UPDATE;
  IF _was = 'owner' AND p_level IS DISTINCT FROM 'owner'
     AND (SELECT count(*) FROM public.payroll_viewers v WHERE v.level = 'owner' AND public.is_staff(v.user_id)) <= 1 THEN
    RAISE EXCEPTION '주인은 적어도 한 사람 있어야 해요. 다른 사람을 먼저 주인으로 정해 주세요';
  END IF;
  IF p_level IS NULL THEN
    DELETE FROM public.payroll_viewers WHERE user_id = p_user;
  ELSE
    IF NOT public.is_staff(p_user) THEN RAISE EXCEPTION '지금 일하는 직원 계정만 넣을 수 있어요'; END IF;
    INSERT INTO public.payroll_viewers (user_id, level, added_by_name) VALUES (p_user, p_level, public._actor_name(auth.uid()))
    ON CONFLICT (user_id) DO UPDATE SET level = excluded.level;
  END IF;
  IF _was IS DISTINCT FROM p_level THEN
    PERFORM public._payroll_say('볼 사람 바꿈', (SELECT id FROM public.employees WHERE user_id = p_user ORDER BY created_at LIMIT 1), NULL,
      coalesce(public._actor_name(p_user), '이름 없음') || ': ' || CASE _was WHEN 'view' THEN '보기' WHEN 'edit' THEN '고치기' WHEN 'owner' THEN '주인' ELSE '없음' END || ' → ' || CASE p_level WHEN 'view' THEN '보기' WHEN 'edit' THEN '고치기' WHEN 'owner' THEN '주인' ELSE '없음' END);
  END IF;
  RETURN public.payroll_viewer_list();
END $$;

-- ═════════ 근무 규칙 (날짜별) ═════════
CREATE TABLE IF NOT EXISTS public.work_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  valid_from date NOT NULL UNIQUE,
  start_min smallint NOT NULL DEFAULT 510 CHECK (start_min BETWEEN 0 AND 1439),
  end_min smallint NOT NULL DEFAULT 1050 CHECK (end_min BETWEEN 1 AND 1440),
  lunch_from smallint NOT NULL DEFAULT 720,
  lunch_to smallint NOT NULL DEFAULT 780,
  rest2_from smallint, rest2_to smallint,               -- 17:30~18:00 을 쉬는 시간으로 볼지. 비우면 일한 시간으로 센다
  off_dow smallint NOT NULL DEFAULT 6 CHECK (off_dow BETWEEN 1 AND 6),   -- 일요일(0)은 늘 주휴일
  off_kind text NOT NULL DEFAULT '휴무일' CHECK (off_kind IN ('휴무일', '휴일')),
  off_all_ot boolean NOT NULL DEFAULT true,             -- 휴무일에 일하면 주 40시간 안이어도 연장으로
  count_early boolean NOT NULL DEFAULT true,
  dawn_min smallint NOT NULL DEFAULT 300 CHECK (dawn_min BETWEEN 0 AND 480),   -- 이 시각 전 첫 도장은 전날 퇴근인지 묻는다
  deduct_late boolean NOT NULL DEFAULT false,           -- 지각·조퇴를 월급에서 뺄지
  unpaid_leaves text[] NOT NULL DEFAULT ARRAY['무급휴가'],
  period_kind text NOT NULL DEFAULT 'last_sunday' CHECK (period_kind IN ('last_sunday', 'month_end')),
  monthly_hours numeric(6, 2) NOT NULL DEFAULT 209 CHECK (monthly_hours > 0),
  unchecked text[] NOT NULL DEFAULT ARRAY['off', 'rest2', 'lunch', 'early', 'dawn', 'late', 'period', 'hours'],   -- 노무사에게 아직 안 물어본 것
  note text CHECK (char_length(note) <= 500),
  updated_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_min > start_min), CHECK (lunch_to >= lunch_from), CHECK ((rest2_from IS NULL) = (rest2_to IS NULL)), CHECK (rest2_to IS NULL OR rest2_to > rest2_from)
);
-- 처음 값 = 지금 회사가 하는 방식 (평일 08:30~17:30, 18시 뒤와 08:30 전이 연장, 마지막 일요일에 끊음)
INSERT INTO public.work_rules (valid_from, rest2_from, rest2_to, note)
SELECT DATE '2026-01-01', 1050, 1080, '처음 값은 지금 회사가 하는 방식이에요. 노무사에게 물어보고 확인 표시를 해 주세요.'
 WHERE NOT EXISTS (SELECT 1 FROM public.work_rules);

-- 지문 기계 이름 → 직원 (이름이 같은 직원이 한 명뿐이면 저절로 잇고, 아니면 사람이 고른다)
CREATE TABLE IF NOT EXISTS public.fingerprint_names (
  fp_name text NOT NULL CHECK (char_length(fp_name) BETWEEN 1 AND 40),
  branch text NOT NULL,
  employee_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  ignored boolean NOT NULL DEFAULT false,
  set_by_name text, set_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fp_name, branch), CHECK (ignored OR employee_id IS NOT NULL)
);
-- 근태를 안 보는 사람 (대표처럼 도장을 안 찍는 사람)
CREATE TABLE IF NOT EXISTS public.work_skips (
  employee_id uuid PRIMARY KEY REFERENCES public.employees(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 2 AND 100),
  set_by_name text, set_at timestamptz NOT NULL DEFAULT now()
);
-- 이상한 날에 사람이 정한 답
CREATE TABLE IF NOT EXISTS public.work_day_answers (
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('time', 'absent', 'off', 'leave')),
  in_min smallint CHECK (in_min BETWEEN 0 AND 1439),
  out_min smallint CHECK (out_min BETWEEN 1 AND 2160),   -- 그날 0시부터 분. 다음 날 01:00 = 1500
  lunch boolean NOT NULL DEFAULT true,                   -- 점심을 쉬었는지
  leave_id uuid REFERENCES public.leave_requests(id) ON DELETE SET NULL,
  note text CHECK (char_length(note) <= 200),
  prev_fix jsonb,                                        -- 「지문 근태」에서 고쳐 둔 시각을 바꿨으면 그 전 값
  answered_by_name text, answered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, work_date),
  CHECK ((kind = 'time') = (in_min IS NOT NULL AND out_min IS NOT NULL)), CHECK (kind <> 'time' OR out_min > in_min)
);
-- 직원이 알린 「이 날 달라요」
CREATE TABLE IF NOT EXISTS public.work_day_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  in_min smallint CHECK (in_min BETWEEN 0 AND 1439),
  out_min smallint CHECK (out_min BETWEEN 1 AND 2160),
  message text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 2 AND 300),
  status text NOT NULL DEFAULT '보냄' CHECK (status IN ('보냄', '고쳤어요', '그대로예요', '취소')),
  answer_note text CHECK (char_length(answer_note) <= 300),
  answered_by_name text, answered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS work_day_reports_open ON public.work_day_reports (employee_id, work_date) WHERE status = '보냄';

-- ═════════ 확정한 달 ═════════
CREATE TABLE IF NOT EXISTS public.work_closings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pay_month text NOT NULL UNIQUE CHECK (pay_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  period_from date NOT NULL, period_to date NOT NULL,
  rules jsonb NOT NULL,                                  -- 그때 쓴 규칙을 통째로 (나중에 규칙을 바꿔도 그대로)
  engine_version text NOT NULL,
  status text NOT NULL DEFAULT '확정' CHECK (status IN ('확정', '다시 엶')),
  rev int NOT NULL DEFAULT 1,
  confirmed_by_name text, confirmed_at timestamptz,
  CHECK (period_to >= period_from)
);
CREATE TABLE IF NOT EXISTS public.work_people (
  closing_id uuid NOT NULL REFERENCES public.work_closings(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  source_hash text NOT NULL,
  work_days int NOT NULL DEFAULT 0, real_min int NOT NULL DEFAULT 0, paid_off_min int NOT NULL DEFAULT 0,
  ot_min int NOT NULL DEFAULT 0, night_min int NOT NULL DEFAULT 0, hol_min int NOT NULL DEFAULT 0, hol_over_min int NOT NULL DEFAULT 0,
  extra_min int NOT NULL DEFAULT 0, short_min int NOT NULL DEFAULT 0, absent_min int NOT NULL DEFAULT 0,
  legacy_ot_min int NOT NULL DEFAULT 0 CHECK (legacy_ot_min >= 0),   -- 지금까지 쓰던 방식(주 40시간 초과만)으로 센 연장
  over52_weeks int NOT NULL DEFAULT 0,
  PRIMARY KEY (closing_id, employee_id)
);
CREATE TABLE IF NOT EXISTS public.work_day_results (
  closing_id uuid NOT NULL REFERENCES public.work_closings(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  day_kind text NOT NULL CHECK (day_kind IN ('근무일', '휴무일', '주휴일', '공휴일', '노동절', '휴일')),
  source text NOT NULL CHECK (source IN ('지문', '고침', '답', '휴가', '없음')),
  in_min smallint, out_min smallint CHECK (out_min <= 2160),
  leave_kind text,
  real_min smallint NOT NULL DEFAULT 0 CHECK (real_min BETWEEN 0 AND 1440),
  paid_off_min smallint NOT NULL DEFAULT 0 CHECK (paid_off_min BETWEEN 0 AND 480),   -- 유급휴가 (월급에 이미 들어 있다. 52시간에는 안 센다)
  ot_min smallint NOT NULL DEFAULT 0 CHECK (ot_min >= 0),             -- 하루 8시간 초과
  week_ot_min smallint NOT NULL DEFAULT 0 CHECK (week_ot_min >= 0),   -- 주 40시간 초과 중 하루 초과로 안 센 것
  off_ot_min smallint NOT NULL DEFAULT 0 CHECK (off_ot_min >= 0),     -- 휴무일 근무 중 더 쳐 주는 것
  night_min smallint NOT NULL DEFAULT 0 CHECK (night_min >= 0),       -- 22:00~06:00
  hol_min smallint NOT NULL DEFAULT 0 CHECK (hol_min BETWEEN 0 AND 480),
  hol_over_min smallint NOT NULL DEFAULT 0 CHECK (hol_over_min >= 0),
  extra_min smallint NOT NULL DEFAULT 0 CHECK (extra_min BETWEEN 0 AND 480),    -- 반차 날 정해진 시간 밖에서 더 일한 시간 (가산 없이 1배)
  short_min smallint NOT NULL DEFAULT 0 CHECK (short_min BETWEEN 0 AND 480),    -- 지각·조퇴로 모자란 시간 (기록만)
  absent_min smallint NOT NULL DEFAULT 0 CHECK (absent_min BETWEEN 0 AND 480),  -- 월급에서 뺄 시간 (결근·무급휴가, 규칙에 따라 지각·조퇴)
  note text CHECK (char_length(note) <= 300),
  PRIMARY KEY (closing_id, employee_id, work_date),
  CHECK ((in_min IS NULL) = (out_min IS NULL)), CHECK (in_min IS NULL OR out_min > in_min)
);
CREATE INDEX IF NOT EXISTS work_day_results_emp_idx ON public.work_day_results (employee_id, work_date);
CREATE TABLE IF NOT EXISTS public.work_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(), actor uuid DEFAULT auth.uid(), actor_name text,
  pay_month text, action text NOT NULL, note text CHECK (char_length(note) <= 500)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['work_rules', 'fingerprint_names', 'work_skips', 'work_day_answers', 'work_day_reports', 'work_closings', 'work_people', 'work_day_results', 'work_log'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;

-- 근태를 확정하는 사람: 관리자 또는 급여 담당. 여기에는 금액이 없다
CREATE OR REPLACE FUNCTION public._can_work_month(p_write boolean DEFAULT true) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public._can_manage_payroll() OR (NOT p_write AND public._can_view_payroll()))
$$;
CREATE OR REPLACE FUNCTION public._work_say(p_month text, p_action text, p_note text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.work_log (actor_name, pay_month, action, note) VALUES (public._actor_name(auth.uid()), p_month, p_action, left(p_note, 500))
$$;
/** 이 달 급여를 이미 확정해서 근태를 못 여는 이유. 급여 표가 생기는 0147 이 바꾼다 */
CREATE OR REPLACE FUNCTION public._work_month_locked(p_month text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT NULL::text $$;

CREATE OR REPLACE FUNCTION public._last_sunday(p_month text) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT e.d - extract(dow FROM e.d)::int FROM (SELECT ((p_month || '-01')::date + interval '1 month - 1 day')::date AS d) e
$$;
/** 그 달 계산 기간. 앞 달을 이미 확정했으면 그 다음 날부터라 규칙을 바꿔도 빠지거나 겹치는 날이 없다 */
CREATE OR REPLACE FUNCTION public._work_period(p_month text, OUT d_from date, OUT d_to date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _first date; _prev text; _kind text;
BEGIN
  IF p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION '몇 월인지 알 수 없어요'; END IF;
  _first := (p_month || '-01')::date;
  _prev := to_char(_first - 1, 'YYYY-MM');
  SELECT r.period_kind INTO _kind FROM public.work_rules r WHERE r.valid_from <= (_first + interval '1 month - 1 day')::date ORDER BY r.valid_from DESC LIMIT 1;
  IF _kind IS NULL THEN RAISE EXCEPTION '이 달에 맞는 근무 규칙이 없어요. 근무 규칙을 먼저 정해 주세요'; END IF;
  d_to := CASE WHEN _kind = 'month_end' THEN (_first + interval '1 month - 1 day')::date ELSE public._last_sunday(p_month) END;
  SELECT c.period_to + 1 INTO d_from FROM public.work_closings c WHERE c.pay_month = _prev AND c.status = '확정';
  d_from := coalesce(d_from, CASE WHEN _kind = 'month_end' THEN _first ELSE public._last_sunday(_prev) + 1 END);
END $$;
CREATE OR REPLACE FUNCTION public._work_rules_for(p_from date, p_to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(r) - 'updated_by_name' - 'updated_at' - 'note' ORDER BY r.valid_from), '[]'::jsonb) FROM public.work_rules r
   WHERE r.valid_from <= p_to AND r.valid_from >= coalesce((SELECT max(x.valid_from) FROM public.work_rules x WHERE x.valid_from <= p_from), DATE '1900-01-01')
$$;

CREATE OR REPLACE FUNCTION public._fp_names()
RETURNS TABLE (fp_name text, branch text, employee_id uuid, ignored boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT f.employee_name, f.branch, coalesce(n.employee_id, CASE WHEN n.fp_name IS NULL AND s.n = 1 THEN s.id END), coalesce(n.ignored, false)
    FROM (SELECT DISTINCT d.employee_name, d.branch FROM public.fingerprint_days d) f
    LEFT JOIN public.fingerprint_names n ON n.fp_name = f.employee_name AND n.branch = f.branch
    LEFT JOIN LATERAL (SELECT count(*) AS n, (array_agg(e.id))[1] AS id FROM public.employees e WHERE btrim(e.name) = btrim(f.employee_name)) s ON true
$$;
/** 도장은 있는데 누구인지 모르는 지문 이름 */
CREATE OR REPLACE FUNCTION public._fp_unknown(p_from date, p_to date)
RETURNS TABLE (fp_name text, branch text, days int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT n.fp_name, n.branch, count(*)::int FROM public._fp_names() n JOIN public.fingerprint_days d ON d.employee_name = n.fp_name AND d.branch = n.branch
   WHERE n.employee_id IS NULL AND NOT n.ignored AND d.work_date BETWEEN p_from AND p_to AND cardinality(d.stamps) > 0
   GROUP BY 1, 2 ORDER BY 1, 2
$$;

/** 한 사람의 원래 자료 (계산 전). 확정할 때 이 묶음의 지문(hash)이 화면이 본 것과 같은지 본다 */
CREATE OR REPLACE FUNCTION public._work_person(p_employee uuid, p_from date, p_to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH nm AS MATERIALIZED (SELECT n.fp_name, n.branch FROM public._fp_names() n WHERE n.employee_id = p_employee)
  SELECT jsonb_build_object(
    'until', (SELECT max(d.work_date) FROM public.fingerprint_days d JOIN nm ON nm.fp_name = d.employee_name AND nm.branch = d.branch),
    'stamps', (SELECT coalesce(jsonb_object_agg(x.d, x.st), '{}'::jsonb) FROM (
        SELECT d.work_date AS d, coalesce(jsonb_agg(DISTINCT s.t ORDER BY s.t) FILTER (WHERE s.t IS NOT NULL), '[]'::jsonb) AS st
          FROM public.fingerprint_days d JOIN nm ON nm.fp_name = d.employee_name AND nm.branch = d.branch LEFT JOIN LATERAL unnest(d.stamps) s(t) ON true
         WHERE d.work_date BETWEEN p_from AND p_to GROUP BY 1) x),
    'fixes', (SELECT coalesce(jsonb_object_agg(f.work_date, jsonb_build_object('in', f.in_at, 'out', f.out_at, 'note', f.note, 'at', f.fixed_at)), '{}'::jsonb)
                FROM public.fingerprint_fixes f WHERE f.work_date BETWEEN p_from AND p_to
                 AND (f.employee_name IN (SELECT nm.fp_name FROM nm)
                   OR (f.employee_name = (SELECT e.name FROM public.employees e WHERE e.id = p_employee) AND (SELECT count(*) FROM public.employees e WHERE e.name = f.employee_name) = 1))),
    'answers', (SELECT coalesce(jsonb_object_agg(a.work_date, jsonb_build_object('kind', a.kind, 'in', a.in_min, 'out', a.out_min, 'lunch', a.lunch, 'note', a.note, 'by', a.answered_by_name, 'at', a.answered_at)), '{}'::jsonb)
                  FROM public.work_day_answers a WHERE a.employee_id = p_employee AND a.work_date BETWEEN p_from AND p_to),
    'leaves', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'from', l.start_date, 'to', l.end_date, 'status', l.status) ORDER BY l.start_date, l.id), '[]'::jsonb)
                 FROM public.leave_requests l WHERE l.employee_id = p_employee AND l.status IN ('신청', '승인') AND l.start_date <= p_to AND l.end_date >= p_from))
$$;
/** 이 달에 볼 사람 (다니는 동안이 기간과 겹치는 사람) */
CREATE OR REPLACE FUNCTION public._work_staff(p_from date, p_to date) RETURNS SETOF public.employees
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.* FROM public.employees e
   WHERE coalesce(e.join_date, DATE '1900-01-01') <= p_to AND (e.resigned_at >= p_from OR (e.is_active AND e.resigned_at IS NULL))
$$;

/** 근태 확정 화면이 읽는 하나 */
CREATE OR REPLACE FUNCTION public.work_month_source(p_month text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _f date; _t date; _m date; _s date; _c public.work_closings;
BEGIN
  IF NOT public._can_work_month(false) THEN RAISE EXCEPTION '근태를 볼 권한이 없어요'; END IF;
  SELECT d_from, d_to INTO _f, _t FROM public._work_period(p_month);
  SELECT * INTO _c FROM public.work_closings WHERE pay_month = p_month;
  IF _c.status = '확정' THEN _f := _c.period_from; _t := _c.period_to; END IF;
  _m := _f - ((extract(dow FROM _f)::int + 6) % 7);          -- 그 주 월요일 (주 40시간은 달을 걸쳐 센다)
  _s := _t + ((7 - extract(dow FROM _t)::int) % 7);          -- 그 주 일요일
  RETURN jsonb_build_object('month', p_month, 'from', _f, 'to', _t, 'can', public._can_work_month(true), 'today', (now() AT TIME ZONE 'Asia/Seoul')::date,
    'rules', CASE WHEN _c.status = '확정' THEN _c.rules ELSE public._work_rules_for(_m, _s) END,
    'closing', CASE WHEN _c.id IS NULL THEN NULL ELSE jsonb_build_object('status', _c.status, 'by', _c.confirmed_by_name, 'at', _c.confirmed_at, 'rev', _c.rev, 'locked', public._work_month_locked(p_month)) END,
    'uploads', (SELECT coalesce(jsonb_object_agg(x.branch, x.d), '{}'::jsonb) FROM (SELECT d.branch, max(d.work_date) AS d FROM public.fingerprint_days d GROUP BY 1) x),
    'unknown', (SELECT coalesce(jsonb_agg(to_jsonb(u)), '[]'::jsonb) FROM public._fp_unknown(_f, _t) u),
    'off_days', (SELECT coalesce(jsonb_agg(jsonb_build_object('date', g.d::date, 'title', v.title, 'branch', v.branch) ORDER BY g.d), '[]'::jsonb) FROM public.company_events v CROSS JOIN LATERAL generate_series(greatest(v.start_date, _m), least(v.end_date, _s), interval '1 day') g(d)
                   WHERE v.kind = '휴무' AND v.people IS NULL AND v.start_date <= _s AND v.end_date >= _m),
    'names', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'active', e.is_active) ORDER BY e.is_active DESC, e.name), '[]'::jsonb) FROM public.employees e),
    'people', (SELECT coalesce(jsonb_agg(w.p || jsonb_build_object('id', e.id, 'name', e.name, 'branch', e.branch, 'team', e.team, 'join', e.join_date, 'resigned', e.resigned_at,
                  'has_account', e.user_id IS NOT NULL, 'skip', k.reason, 'hash', md5(w.p::text),
                  'reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'date', r.work_date, 'in', r.in_min, 'out', r.out_min, 'message', r.message, 'status', r.status, 'note', r.answer_note) ORDER BY r.work_date), '[]'::jsonb)
                                FROM public.work_day_reports r WHERE r.employee_id = e.id AND r.work_date BETWEEN _m AND _s AND r.status <> '취소')) ORDER BY e.branch, e.name), '[]'::jsonb)
                 FROM public._work_staff(_f, _t) e CROSS JOIN LATERAL (SELECT public._work_person(e.id, _m, _s) AS p) w LEFT JOIN public.work_skips k ON k.employee_id = e.id),
    'saved', CASE WHEN _c.status = '확정' THEN (SELECT coalesce(jsonb_agg(to_jsonb(d) - 'closing_id' ORDER BY d.employee_id, d.work_date), '[]'::jsonb) FROM public.work_day_results d WHERE d.closing_id = _c.id) END,
    'sums', CASE WHEN _c.status = '확정' THEN (SELECT coalesce(jsonb_agg(to_jsonb(w) - 'closing_id' - 'source_hash'), '[]'::jsonb) FROM public.work_people w WHERE w.closing_id = _c.id) END,
    'log', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'who', l.actor_name, 'action', l.action, 'note', l.note) ORDER BY l.id DESC), '[]'::jsonb) FROM public.work_log l WHERE l.pay_month = p_month));
END $$;

/** 날짜가 든, 이미 확정한 달 (없으면 null) */
CREATE OR REPLACE FUNCTION public._work_closed_month(p_date date) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.pay_month FROM public.work_closings c WHERE c.status = '확정' AND p_date BETWEEN c.period_from AND c.period_to LIMIT 1
$$;
CREATE OR REPLACE FUNCTION public._work_closed_refuse(p_date date) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m text := public._work_closed_month(p_date);
BEGIN
  IF _m IS NOT NULL THEN RAISE EXCEPTION '%은 %월 근태로 이미 확정했어요. 고치려면 근태 확정을 먼저 다시 열어 주세요', to_char(p_date, 'FMMM"월" FMDD"일"'), ltrim(split_part(_m, '-', 2), '0') USING HINT = 'work_closed'; END IF;
END $$;

-- 규칙 저장: 확정한 달은 규칙을 통째로 들고 있어 바뀌지 않는다
CREATE OR REPLACE FUNCTION public.work_rule_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_work_month(false) THEN RAISE EXCEPTION '근무 규칙을 볼 권한이 없어요'; END IF;
  RETURN jsonb_build_object('can', public._can_work_month(true), 'rules', (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.valid_from DESC), '[]'::jsonb) FROM public.work_rules r),
    'closed_to', (SELECT max(c.period_to) FROM public.work_closings c WHERE c.status = '확정'));
END $$;
CREATE OR REPLACE FUNCTION public.save_work_rule(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid := nullif(p->>'id', '')::uuid; _from date := (p->>'valid_from')::date; _closed date; _old public.work_rules; _n public.work_rules;
BEGIN
  IF NOT public._can_work_month(true) THEN RAISE EXCEPTION '근무 규칙은 관리자나 급여 담당만 바꿀 수 있어요'; END IF;
  IF _from IS NULL THEN RAISE EXCEPTION '언제부터 쓰는 규칙인지 날짜를 넣어 주세요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('work_rules'));
  SELECT max(c.period_to) INTO _closed FROM public.work_closings c WHERE c.status = '확정';
  IF _id IS NOT NULL THEN
    SELECT * INTO _old FROM public.work_rules WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '규칙을 찾지 못했어요'; END IF;
    -- 노무사 확인 표시와 메모는 언제든 고친다. 계산이 달라지는 값은 이미 확정한 기간에 쓴 규칙이면 새 날짜로
    IF _closed IS NOT NULL AND _old.valid_from <= _closed
       AND (to_jsonb(_old) - 'unchecked' - 'note' - 'updated_by_name' - 'updated_at' - 'id') IS DISTINCT FROM
           (to_jsonb(jsonb_populate_record(_old, p - 'updated_at' - 'updated_by_name')) - 'unchecked' - 'note' - 'updated_by_name' - 'updated_at' - 'id') THEN
      RAISE EXCEPTION '이 규칙으로 이미 확정한 달이 있어요. 바뀌는 날짜로 새 규칙을 만들어 주세요' USING HINT = 'work_rule_used';
    END IF;
  ELSIF _closed IS NOT NULL AND _from <= _closed THEN
    RAISE EXCEPTION '%까지는 이미 확정했어요. 그 다음 날부터로 정해 주세요', to_char(_closed, 'FMMM"월" FMDD"일"');
  END IF;
  _n := jsonb_populate_record(coalesce(_old, (SELECT r FROM public.work_rules r ORDER BY r.valid_from DESC LIMIT 1)), p - 'id' - 'updated_at' - 'updated_by_name');
  _n.id := coalesce(_id, gen_random_uuid()); _n.updated_by_name := public._actor_name(auth.uid()); _n.updated_at := now();
  IF EXISTS (SELECT 1 FROM public.work_rules r WHERE r.valid_from = _from AND r.id <> _n.id) THEN RAISE EXCEPTION '같은 날짜부터 쓰는 규칙이 이미 있어요. 그 규칙을 고쳐 주세요'; END IF;
  DELETE FROM public.work_rules WHERE id = _n.id;
  INSERT INTO public.work_rules SELECT (_n).*;
  PERFORM public._work_say(NULL, '근무 규칙', to_char(_from, 'YYYY-MM-DD') || CASE WHEN _id IS NULL THEN '부터 새 규칙' ELSE ' 규칙 고침' END);
  RETURN _n.id;
END $$;

CREATE OR REPLACE FUNCTION public.set_fingerprint_name(p_name text, p_branch text, p_employee uuid, p_ignore boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_work_month(true) THEN RAISE EXCEPTION '지문 이름은 관리자나 급여 담당만 이을 수 있어요'; END IF;
  IF NOT p_ignore AND p_employee IS NULL THEN RAISE EXCEPTION '누구인지 골라 주세요'; END IF;
  INSERT INTO public.fingerprint_names (fp_name, branch, employee_id, ignored, set_by_name) VALUES (p_name, p_branch, CASE WHEN p_ignore THEN NULL ELSE p_employee END, p_ignore, public._actor_name(auth.uid()))
  ON CONFLICT (fp_name, branch) DO UPDATE SET employee_id = excluded.employee_id, ignored = excluded.ignored, set_by_name = excluded.set_by_name, set_at = now();
END $$;
CREATE OR REPLACE FUNCTION public.set_work_skip(p_employee uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_work_month(true) THEN RAISE EXCEPTION '관리자나 급여 담당만 정할 수 있어요'; END IF;
  IF nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN DELETE FROM public.work_skips WHERE employee_id = p_employee;
  ELSE
    INSERT INTO public.work_skips (employee_id, reason, set_by_name) VALUES (p_employee, btrim(p_reason), public._actor_name(auth.uid()))
    ON CONFLICT (employee_id) DO UPDATE SET reason = excluded.reason, set_by_name = excluded.set_by_name, set_at = now();
  END IF;
END $$;

/** 답을 지우면 그 전 상태로: 「지문 근태」의 고친 시각과 이 답이 만든 휴가까지 되돌린다 */
CREATE OR REPLACE FUNCTION public._work_answer_drop(p_employee uuid, p_date date) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _a public.work_day_answers; _name text := (SELECT e.name FROM public.employees e WHERE e.id = p_employee);
BEGIN
  DELETE FROM public.work_day_answers WHERE employee_id = p_employee AND work_date = p_date RETURNING * INTO _a;
  IF _a.employee_id IS NULL THEN RETURN false; END IF;
  IF _a.leave_id IS NOT NULL THEN UPDATE public.leave_requests SET status = '취소' WHERE id = _a.leave_id AND status = '승인'; END IF;
  IF _a.prev_fix IS NOT NULL THEN
    DELETE FROM public.fingerprint_fixes WHERE employee_name = _name AND work_date = p_date;
    IF _a.prev_fix ? 'in_at' THEN INSERT INTO public.fingerprint_fixes (employee_name, work_date, in_at, out_at, note) VALUES (_name, p_date, _a.prev_fix->>'in_at', _a.prev_fix->>'out_at', _a.prev_fix->>'note'); END IF;
  END IF;
  RETURN true;
END $$;

/** 이상한 날에 답하기 (여러 날 한 번에). kind: time 시각 / absent 결근 / off 일 안 함 / leave 휴가 */
CREATE OR REPLACE FUNCTION public.save_work_answers(p jsonb) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _x jsonb; _e uuid; _d date; _k text; _in int; _out int; _n int := 0; _leave uuid; _name text; _fix public.fingerprint_fixes; _prev jsonb; _solo boolean;
BEGIN
  IF NOT public._can_work_month(true) THEN RAISE EXCEPTION '근태는 관리자나 급여 담당만 고칠 수 있어요'; END IF;
  IF jsonb_typeof(p) <> 'array' OR jsonb_array_length(p) = 0 OR jsonb_array_length(p) > 200 THEN RAISE EXCEPTION '고칠 날을 골라 주세요'; END IF;
  FOR _x IN SELECT v FROM jsonb_array_elements(p) v ORDER BY v->>'employee_id', v->>'date' LOOP
    _e := (_x->>'employee_id')::uuid; _d := (_x->>'date')::date; _k := _x->>'kind'; _in := (_x->>'in')::int; _out := (_x->>'out')::int; _leave := NULL; _prev := NULL;
    SELECT e.name INTO _name FROM public.employees e WHERE e.id = _e FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '직원을 찾지 못했어요'; END IF;
    PERFORM public._work_closed_refuse(_d);
    IF _d > (now() AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '아직 오지 않은 날이에요'; END IF;
    PERFORM public._work_answer_drop(_e, _d);
    IF _k = 'time' THEN
      IF _in IS NULL OR _out IS NULL OR _out <= _in THEN RAISE EXCEPTION '퇴근이 출근보다 늦어야 해요'; END IF;
      IF _out > 2160 THEN RAISE EXCEPTION '퇴근은 다음 날 낮 12시까지만 적을 수 있어요'; END IF;
      _solo := (SELECT count(*) FROM public.employees e WHERE e.name = _name) = 1;
      -- 같은 날 안이면 「지문 근태」·「근태 현황」도 같은 시각을 보게 맞춘다 (자정을 넘긴 날은 그 표에 적을 수 없다)
      IF _solo AND _out <= 1439 THEN
        SELECT * INTO _fix FROM public.fingerprint_fixes WHERE employee_name = _name AND work_date = _d;
        _prev := CASE WHEN _fix.id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('in_at', _fix.in_at, 'out_at', _fix.out_at, 'note', _fix.note) END;
        INSERT INTO public.fingerprint_fixes (employee_name, work_date, in_at, out_at, note)
        VALUES (_name, _d, to_char(make_interval(mins => _in), 'HH24:MI'), to_char(make_interval(mins => _out), 'HH24:MI'), left(coalesce(nullif(btrim(_x->>'note'), ''), '근태 확정에서 확인'), 200))
        ON CONFLICT (employee_name, work_date) DO UPDATE SET in_at = excluded.in_at, out_at = excluded.out_at, note = excluded.note;
      END IF;
    ELSIF _k = 'leave' THEN
      IF EXISTS (SELECT 1 FROM public.leave_requests l WHERE l.employee_id = _e AND l.status IN ('신청', '승인') AND _d BETWEEN l.start_date AND l.end_date) THEN
        RAISE EXCEPTION '% %에는 이미 신청한 휴가가 있어요. 휴가 승인에서 먼저 정리해 주세요', _name, to_char(_d, 'FMMM"월" FMDD"일"');
      END IF;
      IF public.leave_days(_x->>'leave_kind', _d, _d) <= 0 THEN RAISE EXCEPTION '쉬는 날에는 휴가를 넣을 수 없어요'; END IF;
      INSERT INTO public.leave_requests (employee_id, kind, start_date, end_date, days, reason, status, decided_by, decided_at)
      VALUES (_e, _x->>'leave_kind', _d, _d, public.leave_days(_x->>'leave_kind', _d, _d), '근태 확정에서 등록', '승인', auth.uid(), now()) RETURNING id INTO _leave;
    ELSIF _k NOT IN ('absent', 'off') THEN RAISE EXCEPTION '무엇으로 할지 골라 주세요';
    END IF;
    INSERT INTO public.work_day_answers (employee_id, work_date, kind, in_min, out_min, lunch, leave_id, note, prev_fix, answered_by_name)
    VALUES (_e, _d, _k, CASE WHEN _k = 'time' THEN _in END, CASE WHEN _k = 'time' THEN _out END, coalesce((_x->>'lunch')::boolean, true), _leave, nullif(left(btrim(coalesce(_x->>'note', '')), 200), ''), _prev, public._actor_name(auth.uid()));
    _n := _n + 1;
  END LOOP;
  RETURN _n;
END $$;
CREATE OR REPLACE FUNCTION public.clear_work_answer(p_employee uuid, p_date date) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_work_month(true) THEN RAISE EXCEPTION '근태는 관리자나 급여 담당만 고칠 수 있어요'; END IF;
  PERFORM public._work_closed_refuse(p_date);
  RETURN public._work_answer_drop(p_employee, p_date);
END $$;

-- 직원이 알린 것
CREATE OR REPLACE FUNCTION public.report_work_day(p_date date, p_message text, p_in int DEFAULT NULL, p_out int DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _e uuid; _id uuid; _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  SELECT e.id INTO _e FROM public.employees e WHERE e.user_id = auth.uid() AND public.is_staff(auth.uid()) ORDER BY e.created_at LIMIT 1;
  IF _e IS NULL THEN RAISE EXCEPTION '이 계정에 직원 정보가 연결돼 있지 않아요'; END IF;
  IF p_date IS NULL OR p_date > _today OR p_date < _today - 95 THEN RAISE EXCEPTION '지난 석 달 안의 날만 알릴 수 있어요'; END IF;
  IF length(btrim(coalesce(p_message, ''))) < 2 THEN RAISE EXCEPTION '무엇이 다른지 적어 주세요'; END IF;
  IF p_in IS NOT NULL AND p_out IS NOT NULL AND p_out <= p_in THEN RAISE EXCEPTION '퇴근이 출근보다 늦어야 해요'; END IF;
  INSERT INTO public.work_day_reports (employee_id, work_date, in_min, out_min, message) VALUES (_e, p_date, p_in, p_out, left(btrim(p_message), 300))
  ON CONFLICT (employee_id, work_date) WHERE status = '보냄' DO UPDATE SET in_min = excluded.in_min, out_min = excluded.out_min, message = excluded.message, created_at = now()
  RETURNING id INTO _id;
  RETURN _id;
END $$;
CREATE OR REPLACE FUNCTION public.cancel_work_report(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.work_day_reports r SET status = '취소' WHERE r.id = p_id AND r.status = '보냄' AND r.employee_id IN (SELECT e.id FROM public.employees e WHERE e.user_id = auth.uid());
  IF NOT FOUND THEN RAISE EXCEPTION '취소할 수 있는 알림이 아니에요'; END IF;
END $$;
/** 답하기. 시각을 고치는 것은 save_work_answers 로 먼저 한다. 돌려주는 이름으로 화면이 본인에게 알림을 보낸다 */
CREATE OR REPLACE FUNCTION public.answer_work_report(p_id uuid, p_fixed boolean, p_note text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.work_day_reports;
BEGIN
  IF NOT public._can_work_month(true) THEN RAISE EXCEPTION '근태는 관리자나 급여 담당만 고칠 수 있어요'; END IF;
  UPDATE public.work_day_reports SET status = CASE WHEN p_fixed THEN '고쳤어요' ELSE '그대로예요' END, answer_note = nullif(left(btrim(coalesce(p_note, '')), 300), ''),
         answered_by_name = public._actor_name(auth.uid()), answered_at = now() WHERE id = p_id AND status = '보냄' RETURNING * INTO _r;
  IF _r.id IS NULL THEN RAISE EXCEPTION '이미 답했거나 직원이 취소한 알림이에요'; END IF;
  RETURN (SELECT e.name FROM public.employees e WHERE e.id = _r.employee_id);
END $$;

/** 내 근태: 내 도장·휴가와, 확정한 달이면 나눠 셈한 시간 */
CREATE OR REPLACE FUNCTION public.my_work_month(p_month text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _e public.employees; _f date; _t date; _c public.work_closings;
BEGIN
  SELECT * INTO _e FROM public.employees e WHERE e.user_id = auth.uid() AND public.is_staff(auth.uid()) ORDER BY e.created_at LIMIT 1;
  IF _e.id IS NULL THEN RETURN NULL; END IF;
  SELECT d_from, d_to INTO _f, _t FROM public._work_period(p_month);
  SELECT * INTO _c FROM public.work_closings WHERE pay_month = p_month AND status = '확정';
  IF _c.id IS NOT NULL THEN _f := _c.period_from; _t := _c.period_to; END IF;
  RETURN jsonb_build_object('month', p_month, 'from', _f, 'to', _t, 'today', (now() AT TIME ZONE 'Asia/Seoul')::date, 'join', _e.join_date, 'name', _e.name,
      'confirmed', _c.id IS NOT NULL, 'skip', EXISTS (SELECT 1 FROM public.work_skips k WHERE k.employee_id = _e.id))
    || (public._work_person(_e.id, _f, _t) - 'until')
    || jsonb_build_object(
      'reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'date', r.work_date, 'in', r.in_min, 'out', r.out_min, 'message', r.message, 'status', r.status, 'note', r.answer_note) ORDER BY r.created_at), '[]'::jsonb)
                    FROM public.work_day_reports r WHERE r.employee_id = _e.id AND r.work_date BETWEEN _f AND _t AND r.status <> '취소'),
      'days', (SELECT coalesce(jsonb_agg(to_jsonb(d) - 'closing_id' - 'employee_id' ORDER BY d.work_date), '[]'::jsonb) FROM public.work_day_results d WHERE d.closing_id = _c.id AND d.employee_id = _e.id),
      'sum', (SELECT to_jsonb(w) - 'closing_id' - 'employee_id' - 'source_hash' - 'legacy_ot_min' FROM public.work_people w WHERE w.closing_id = _c.id AND w.employee_id = _e.id));
END $$;

-- 확정: 화면(src/lib/workRules.ts)이 센 하루하루를 서버가 다시 맞춰 본 뒤 통째로 굳힌다
CREATE OR REPLACE FUNCTION public.confirm_work_month(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _month text := p->>'month'; _f date; _t date; _m date; _s date; _c public.work_closings; _rules jsonb; _bad record; _n int; _p jsonb; _hash text; _name text; _id uuid;
BEGIN
  IF NOT public._can_work_month(true) THEN RAISE EXCEPTION '근태는 관리자나 급여 담당만 확정할 수 있어요'; END IF;
  SELECT d_from, d_to INTO _f, _t FROM public._work_period(_month);
  PERFORM pg_advisory_xact_lock(hashtext('work_month'));
  SELECT * INTO _c FROM public.work_closings WHERE pay_month = _month FOR UPDATE;
  IF _c.status = '확정' THEN RETURN jsonb_build_object('already', true, 'id', _c.id, 'rev', _c.rev); END IF;
  IF _t >= (now() AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '아직 %까지 지나지 않았어요', to_char(_t, 'FMMM"월" FMDD"일"') USING HINT = 'work_early'; END IF;
  IF EXISTS (SELECT 1 FROM public.work_closings c WHERE c.status = '확정' AND c.pay_month > _month) THEN RAISE EXCEPTION '뒤 달을 이미 확정했어요. 뒤 달부터 다시 열어 주세요'; END IF;
  _m := _f - ((extract(dow FROM _f)::int + 6) % 7); _s := _t + ((7 - extract(dow FROM _t)::int) % 7);
  _rules := public._work_rules_for(_m, _s);
  -- 옛 화면이 옛 식으로 센 것은 받지 않는다 (src/lib/workRules.ts WORK_ENGINE)
  IF p->>'engine' IS DISTINCT FROM '1' THEN RAISE EXCEPTION '앱이 새로 바뀌었어요. 화면을 새로 연 뒤 눌러 주세요' USING HINT = 'work_changed'; END IF;
  IF p->'rules' IS DISTINCT FROM _rules THEN RAISE EXCEPTION '보는 사이에 근무 규칙이 바뀌었어요. 다시 보고 눌러 주세요' USING HINT = 'work_changed'; END IF;
  SELECT u.fp_name INTO _name FROM public._fp_unknown(_f, _t) u LIMIT 1;
  IF _name IS NOT NULL THEN RAISE EXCEPTION '지문 이름 「%」가 누구인지 먼저 정해 주세요', _name USING HINT = 'work_names'; END IF;
  SELECT e.name INTO _name FROM public.work_day_reports r JOIN public.employees e ON e.id = r.employee_id WHERE r.status = '보냄' AND r.work_date BETWEEN _f AND _t LIMIT 1;
  IF _name IS NOT NULL THEN RAISE EXCEPTION '%님이 알린 「이 날 달라요」에 먼저 답해 주세요', _name USING HINT = 'work_reports'; END IF;

  CREATE TEMP TABLE IF NOT EXISTS _wd (employee_id uuid, work_date date, day_kind text, source text, in_min int, out_min int, leave_kind text, real_min int, paid_off_min int, ot_min int, week_ot_min int, off_ot_min int,
    night_min int, hol_min int, hol_over_min int, extra_min int, short_min int, absent_min int, note text) ON COMMIT DROP;
  TRUNCATE pg_temp._wd;
  INSERT INTO pg_temp._wd (employee_id, work_date, day_kind, source, in_min, out_min, leave_kind, real_min, paid_off_min, ot_min, week_ot_min, off_ot_min, night_min, hol_min, hol_over_min, extra_min, short_min, absent_min, note)
  SELECT (x->>'id')::uuid, d.work_date, d.day_kind, d.source, d.in_min, d.out_min, d.leave_kind, d.real_min, d.paid_off_min, d.ot_min, d.week_ot_min, d.off_ot_min, d.night_min, d.hol_min, d.hol_over_min, d.extra_min, d.short_min, d.absent_min, left(d.note, 300)
    FROM jsonb_array_elements(p->'people') x CROSS JOIN LATERAL jsonb_to_recordset(x->'days') AS d(work_date date, day_kind text, source text, in_min int, out_min int, leave_kind text, real_min int, paid_off_min int, ot_min int, week_ot_min int, off_ot_min int,
      night_min int, hol_min int, hol_over_min int, extra_min int, short_min int, absent_min int, note text);

  -- 사람과 자료: 빠진 사람, 보는 사이 바뀐 자료, 빠지거나 겹친 날
  FOR _bad IN SELECT e.id, e.name, e.join_date, e.resigned_at FROM public._work_staff(_f, _t) e WHERE NOT EXISTS (SELECT 1 FROM public.work_skips k WHERE k.employee_id = e.id) ORDER BY e.name LOOP
    SELECT x INTO _p FROM jsonb_array_elements(p->'people') x WHERE x->>'id' = _bad.id::text;
    IF _p IS NULL THEN RAISE EXCEPTION '%님 근태가 빠졌어요. 화면을 새로 열어 주세요', _bad.name USING HINT = 'work_changed'; END IF;
    _hash := md5(public._work_person(_bad.id, _m, _s)::text);
    IF _hash IS DISTINCT FROM _p->>'hash' THEN RAISE EXCEPTION '보는 사이에 %님 도장이나 휴가가 바뀌었어요. 다시 보고 눌러 주세요', _bad.name USING HINT = 'work_changed'; END IF;
    SELECT count(*) INTO _n FROM generate_series(greatest(_f, coalesce(_bad.join_date, _f)), least(_t, coalesce(_bad.resigned_at, _t)), interval '1 day') g(d)
     WHERE NOT EXISTS (SELECT 1 FROM pg_temp._wd w WHERE w.employee_id = _bad.id AND w.work_date = g.d::date);
    IF _n > 0 THEN RAISE EXCEPTION '%님은 아직 안 정한 날이 %일 있어요', _bad.name, _n USING HINT = 'work_open'; END IF;
    IF (SELECT count(*) FROM pg_temp._wd w WHERE w.employee_id = _bad.id) <> greatest(0, least(_t, coalesce(_bad.resigned_at, _t)) - greatest(_f, coalesce(_bad.join_date, _f)) + 1) THEN
      RAISE EXCEPTION '%님 날짜가 맞지 않아요. 화면을 새로 열어 주세요', _bad.name USING HINT = 'work_changed'; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p->'people') x WHERE NOT EXISTS (SELECT 1 FROM public._work_staff(_f, _t) e WHERE e.id = (x->>'id')::uuid)
             OR EXISTS (SELECT 1 FROM public.work_skips k WHERE k.employee_id = (x->>'id')::uuid)) THEN RAISE EXCEPTION '이 달에 볼 사람이 아닌 직원이 섞였어요. 화면을 새로 열어 주세요' USING HINT = 'work_changed'; END IF;

  -- 시간 사이의 앞뒤 관계 (법 기준: 휴일은 8시간 안/넘음, 그 밖은 하루 8시간 초과 + 주 40시간 초과)
  SELECT w.*, e.name INTO _bad FROM (
    SELECT w.*, sum(CASE WHEN w.day_kind IN ('근무일', '휴무일') THEN least(w.real_min, 480) ELSE 0 END) OVER wk AS cum,
           min(w.work_date) OVER (PARTITION BY w.employee_id, date_trunc('week', w.work_date)) AS wk_first, count(*) OVER (PARTITION BY w.employee_id, date_trunc('week', w.work_date)) AS wk_days
      FROM pg_temp._wd w WINDOW wk AS (PARTITION BY w.employee_id, date_trunc('week', w.work_date) ORDER BY w.work_date)) w JOIN public.employees e ON e.id = w.employee_id
   WHERE w.real_min IS NULL OR w.real_min < 0 OR (w.in_min IS NULL AND w.real_min > 0) OR w.real_min > w.out_min - w.in_min
      OR (w.day_kind IN ('주휴일', '공휴일', '노동절', '휴일') AND (w.hol_min <> least(w.real_min, 480) OR w.hol_over_min <> greatest(w.real_min - 480, 0) OR w.ot_min + w.week_ot_min + w.off_ot_min + w.absent_min + w.short_min + w.extra_min + w.paid_off_min <> 0))
      OR (w.day_kind IN ('근무일', '휴무일') AND (w.ot_min <> greatest(w.real_min - 480, 0) OR w.hol_min + w.hol_over_min <> 0 OR w.week_ot_min + w.off_ot_min > least(w.real_min, 480)))
      OR w.night_min > w.real_min OR w.extra_min > w.real_min OR (w.extra_min > 0 AND (w.leave_kind IS NULL OR w.day_kind <> '근무일'))
      OR (w.wk_days = 7 AND w.day_kind IN ('근무일', '휴무일') AND w.week_ot_min <> greatest(w.cum - 2400, 0) - greatest(w.cum - least(w.real_min, 480) - 2400, 0))
   LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION '%님 % 시간 계산이 맞지 않아요. 화면을 새로 열어 주세요', _bad.name, to_char(_bad.work_date, 'FMMM"월" FMDD"일"') USING HINT = 'work_changed'; END IF;

  INSERT INTO public.work_closings (pay_month, period_from, period_to, rules, engine_version, confirmed_by_name, confirmed_at)
  VALUES (_month, _f, _t, _rules, p->>'engine', public._actor_name(auth.uid()), now())
  ON CONFLICT (pay_month) DO UPDATE SET period_from = excluded.period_from, period_to = excluded.period_to, rules = excluded.rules, engine_version = excluded.engine_version, status = '확정',
    rev = public.work_closings.rev + 1, confirmed_by_name = excluded.confirmed_by_name, confirmed_at = excluded.confirmed_at
  RETURNING id INTO _id;
  DELETE FROM public.work_day_results WHERE closing_id = _id; DELETE FROM public.work_people WHERE closing_id = _id;
  INSERT INTO public.work_day_results (closing_id, employee_id, work_date, day_kind, source, in_min, out_min, leave_kind, real_min, paid_off_min, ot_min, week_ot_min, off_ot_min, night_min, hol_min, hol_over_min, extra_min, short_min, absent_min, note)
  SELECT _id, w.employee_id, w.work_date, w.day_kind, w.source, w.in_min, w.out_min, w.leave_kind, w.real_min, w.paid_off_min, w.ot_min, w.week_ot_min, w.off_ot_min, w.night_min, w.hol_min, w.hol_over_min, w.extra_min, w.short_min, w.absent_min, w.note
    FROM pg_temp._wd w;
  INSERT INTO public.work_people (closing_id, employee_id, source_hash, legacy_ot_min, over52_weeks, work_days, real_min, paid_off_min, ot_min, night_min, hol_min, hol_over_min, extra_min, short_min, absent_min)
  SELECT _id, (x->>'id')::uuid, x->>'hash', coalesce((x->>'legacy_ot_min')::int, 0), coalesce((x->>'over52')::int, 0), z.* FROM jsonb_array_elements(p->'people') x CROSS JOIN LATERAL (
    SELECT (count(*) FILTER (WHERE w.real_min > 0))::int, coalesce(sum(w.real_min), 0)::int, coalesce(sum(w.paid_off_min), 0)::int, coalesce(sum(w.ot_min + w.week_ot_min + w.off_ot_min), 0)::int, coalesce(sum(w.night_min), 0)::int,
           coalesce(sum(w.hol_min), 0)::int, coalesce(sum(w.hol_over_min), 0)::int, coalesce(sum(w.extra_min), 0)::int, coalesce(sum(w.short_min), 0)::int, coalesce(sum(w.absent_min), 0)::int
      FROM public.work_day_results w WHERE w.closing_id = _id AND w.employee_id = (x->>'id')::uuid) z;
  PERFORM public._work_say(_month, '확정', NULL);
  RETURN jsonb_build_object('already', false, 'id', _id);
END $$;

CREATE OR REPLACE FUNCTION public.reopen_work_month(p_month text, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _c public.work_closings; _why text;
BEGIN
  IF NOT public._can_work_month(true) THEN RAISE EXCEPTION '근태는 관리자나 급여 담당만 다시 열 수 있어요'; END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 2 THEN RAISE EXCEPTION '다시 여는 이유를 적어 주세요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('work_month'));
  SELECT * INTO _c FROM public.work_closings WHERE pay_month = p_month FOR UPDATE;
  IF _c.id IS NULL OR _c.status <> '확정' THEN RAISE EXCEPTION '확정한 달이 아니에요'; END IF;
  _why := public._work_month_locked(p_month);
  IF _why IS NOT NULL THEN RAISE EXCEPTION '%', _why USING HINT = 'work_locked'; END IF;
  IF EXISTS (SELECT 1 FROM public.work_closings c WHERE c.status = '확정' AND c.pay_month > p_month) THEN RAISE EXCEPTION '뒤 달을 이미 확정했어요. 뒤 달부터 다시 열어 주세요'; END IF;
  UPDATE public.work_closings SET status = '다시 엶', rev = rev + 1 WHERE id = _c.id;
  PERFORM public._work_say(p_month, '다시 엶', btrim(p_reason));
END $$;

/** 달마다 확정했는지 (최근 것부터) */
CREATE OR REPLACE FUNCTION public.work_month_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_work_month(false) THEN RAISE EXCEPTION '근태를 볼 권한이 없어요'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('month', c.pay_month, 'status', c.status, 'from', c.period_from, 'to', c.period_to, 'by', c.confirmed_by_name, 'at', c.confirmed_at) ORDER BY c.pay_month DESC), '[]'::jsonb) FROM public.work_closings c);
END $$;

DO $$ DECLARE f text; BEGIN
  -- 안에서만 부르는 것
  FOREACH f IN ARRAY ARRAY['_payroll_level()', '_can_view_payroll()', '_can_manage_payroll()', '_payroll_say(text,uuid,uuid,text,jsonb)', '_can_work_month(boolean)', '_work_say(text,text,text)', '_work_month_locked(text)', '_last_sunday(text)',
    '_work_period(text)', '_work_rules_for(date,date)', '_fp_names()', '_fp_unknown(date,date)', '_work_person(uuid,date,date)', '_work_staff(date,date)', '_work_closed_month(date)', '_work_closed_refuse(date)', '_work_answer_drop(uuid,date)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon, authenticated';
  END LOOP;
  -- 화면이 부르는 것 (안에서 사람을 다시 확인한다)
  FOREACH f IN ARRAY ARRAY['payroll_access()', 'payroll_viewer_list()', 'set_payroll_viewer(uuid,text)', 'work_month_source(text)', 'work_month_list()', 'work_rule_list()', 'save_work_rule(jsonb)', 'set_fingerprint_name(text,text,uuid,boolean)', 'set_work_skip(uuid,text)',
    'save_work_answers(jsonb)', 'clear_work_answer(uuid,date)', 'report_work_day(date,text,int,int)', 'cancel_work_report(uuid)', 'answer_work_report(uuid,boolean,text)', 'my_work_month(text)', 'confirm_work_month(jsonb)', 'reopen_work_month(text,text)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated';
  END LOOP;
END $$;
