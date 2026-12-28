-- 직원 서류 · 입사/퇴사 순서 · 안전교육 기록. (0138 의 순서 틀과 0151 의 문서함을 쓴다)
--  급여 금액은 보이지도 저장하지도 않는다. 4대보험 신고는 전산이 하지 않고, 한 날짜만 남긴다.
--  법에 맞는지는 전산이 말하지 않는다: 「기록이 있어요 / 없어요」 까지만.

-- ───────────────────────── 입사 · 퇴사
CREATE TABLE IF NOT EXISTS public.hr_moves (
  id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('in','out')),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  on_date date NOT NULL,                                    -- 입사: 일 시작하는 날, 퇴사: 퇴사일(마지막 일한 날의 다음 날)
  last_day date,                                            -- 퇴사: 마지막으로 일한 날
  reason_kind text CHECK (reason_kind IN ('스스로 그만둠','계약 기간 끝남','정년','회사 사정','그 밖')), reason text CHECK (length(reason) <= 200),
  status text NOT NULL DEFAULT '하는 중' CHECK (status IN ('하는 중','취소')), cancel_reason text,
  created_by uuid, created_by_name text, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'in' OR (last_day IS NOT NULL AND on_date > last_day AND reason_kind IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS hr_moves_employee ON public.hr_moves (employee_id);
CREATE UNIQUE INDEX IF NOT EXISTS hr_moves_one ON public.hr_moves (employee_id, kind, on_date) WHERE status <> '취소';
CREATE TABLE IF NOT EXISTS public.hr_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  move_id uuid NOT NULL REFERENCES public.hr_moves(id) ON DELETE CASCADE,
  step text NOT NULL, key text NOT NULL, title text NOT NULL, hint text NOT NULL DEFAULT '',
  due_on date, basis text NOT NULL DEFAULT '', source_url text, checked text NOT NULL DEFAULT '',
  required boolean NOT NULL DEFAULT true, sort int NOT NULL,
  status text NOT NULL DEFAULT '할 일' CHECK (status IN ('할 일','끝','해당 없음')),
  done_on date, note text CHECK (length(note) <= 200), done_by_name text, done_at timestamptz,
  UNIQUE (move_id, key), CHECK (status <> '해당 없음' OR coalesce(length(btrim(note)), 0) >= 2)
);

-- ───────────────────────── 교육
CREATE TABLE IF NOT EXISTS public.safety_targets (
  key text PRIMARY KEY, kind text NOT NULL, title text NOT NULL, minutes int CHECK (minutes BETWEEN 5 AND 6000),
  per text NOT NULL CHECK (per IN ('half','year','once')), who text NOT NULL CHECK (who IN ('office','field','all')),
  basis text NOT NULL DEFAULT '', source_url text, checked text NOT NULL DEFAULT '', confirmed_by text, confirmed_on date,
  is_active boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 100
);
INSERT INTO public.safety_targets (key, kind, title, minutes, per, who, basis, source_url, checked, is_active, sort) VALUES
 ('safety_office', '정기 안전교육', '정기 안전교육(사무)', 360, 'half', 'office', '산업안전보건법', 'https://seumedu.kr/custom/safety_view.html?no=64&p=6', '우리 업종 시간은 노무사·안전보건공단 확인 전', true, 10),
 ('safety_field', '정기 안전교육', '정기 안전교육(정비·현장)', 720, 'half', 'field', '산업안전보건법', 'https://seumedu.kr/custom/safety_view.html?no=64&p=6', '우리 업종 시간은 노무사·안전보건공단 확인 전', true, 20),
 ('harassment', '성희롱 예방', '성희롱 예방교육', NULL, 'year', 'all', '남녀고용평등법', 'https://www.moel.go.kr/policy/policydata/view.do?bbs_seq=20260301034', '', true, 40),
 ('disability', '장애인 인식개선', '장애인 인식개선 교육', NULL, 'year', 'all', '장애인고용법', 'https://www.moel.go.kr/policy/policydata/view.do?bbs_seq=20260301034', '', true, 50),
 ('privacy', '개인정보', '개인정보 교육', NULL, 'year', 'all', '', NULL, '주기는 확인 전', true, 60),
 ('pension', '퇴직연금', '퇴직연금 교육', NULL, 'year', 'all', '퇴직급여법', 'https://shiftee.io/ko/blog/article/2027-labor-law-amendments', '퇴직연금이 있을 때만. 노무사 확인 전', false, 70)
ON CONFLICT (key) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.safety_sessions (
  id uuid PRIMARY KEY, rev int NOT NULL DEFAULT 1,
  kind text NOT NULL CHECK (kind IN ('정기 안전교육','채용 때','작업 바뀔 때','특별교육','관리감독자','작업 전 회의','성희롱 예방','장애인 인식개선','개인정보','퇴직연금','기타')),
  held_on date NOT NULL, minutes int NOT NULL CHECK (minutes BETWEEN 5 AND 960), branch text CHECK (branch IN ('장흥','강진')),
  topic text NOT NULL CHECK (length(btrim(topic)) BETWEEN 2 AND 80), points text CHECK (length(points) <= 1000), teacher text CHECK (length(teacher) <= 40),
  closed_at timestamptz, closed_by_name text, created_by uuid, created_by_name text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.safety_attendees (
  session_id uuid NOT NULL REFERENCES public.safety_sessions(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  name text NOT NULL, signature text, signed_at timestamptz, signed_how text CHECK (signed_how IN ('본인 계정','돌아가며')), signed_by uuid,
  PRIMARY KEY (session_id, employee_id)
);
CREATE INDEX IF NOT EXISTS safety_attendees_employee ON public.safety_attendees (employee_id);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['hr_moves','hr_tasks','safety_targets','safety_sessions','safety_attendees'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;

-- 이 사람의 서류가 있나 (화면 서명·종이 서명·문서함 어디에 있든). 급여가 적힌 계약서도 있고 없고만 알려 준다
CREATE OR REPLACE FUNCTION public._has_paper(p_emp uuid, p_key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.signed_docs s WHERE s.employee_id = p_emp AND s.template_key = p_key AND s.status = '서명함')
      OR (p_key IN ('labor','license') AND EXISTS (SELECT 1 FROM public.company_documents d WHERE d.employee_id = p_emp AND d.kind = p_key AND d.closed_on IS NULL))
$$;
CREATE OR REPLACE FUNCTION public._hr_missing(p_emp uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(array_agg(v.l) FILTER (WHERE nullif(btrim(v.x), '') IS NULL), '{}') FROM public.employees e
    CROSS JOIN LATERAL (VALUES ('전화', e.phone), ('주소', e.address), ('생년월일', e.birth_date::text), ('입사일', e.join_date::text), ('팀', e.team), ('지점', e.branch), ('비상 연락처', e.emergency_contact), ('소속 회사', e.company_id::text)) v(l, x) WHERE e.id = p_emp
$$;
-- 이 사람이 맡은 끝나지 않은 일
CREATE OR REPLACE FUNCTION public._hr_open_work(p_emp uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'board', (SELECT count(*) FROM public.operation_rows r WHERE NOT coalesce(r.is_completed, false) AND public._name_key(e.name) = ANY (SELECT public._name_key(x) FROM regexp_split_to_table(coalesce(r.technician, ''), '[,/]') x)),
    'visits', (SELECT count(*) FROM public.onsite_visits v WHERE v.status <> '완료' AND public._name_key(e.name) = ANY (SELECT public._name_key(x) FROM regexp_split_to_table(coalesce(v.technician, ''), '[,/]') x)),
    'tasks', (SELECT count(*) FROM public.tasks t WHERE t.user_id = e.user_id AND coalesce(t.status, '') NOT IN ('완료','done')))
    FROM public.employees e WHERE e.id = p_emp
$$;
-- 전산이 스스로 알 수 있는 일은 저절로 끝난 것으로 본다. 모르면 null
CREATE OR REPLACE FUNCTION public._hr_auto(m public.hr_moves, p_key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE p_key
    WHEN 'info' THEN cardinality(public._hr_missing(m.employee_id)) = 0
    WHEN 'labor' THEN public._has_paper(m.employee_id, 'labor') WHEN 'consent_staff' THEN public._has_paper(m.employee_id, 'consent_staff')
    WHEN 'consent_finger' THEN public._has_paper(m.employee_id, 'consent_finger') WHEN 'secrecy' THEN public._has_paper(m.employee_id, 'secrecy')
    WHEN 'license' THEN public._has_paper(m.employee_id, 'license') WHEN 'return_items' THEN public._has_paper(m.employee_id, 'return_items')
    WHEN 'safety' THEN EXISTS (SELECT 1 FROM public.safety_attendees a JOIN public.safety_sessions s ON s.id = a.session_id WHERE a.employee_id = m.employee_id AND a.signed_at IS NOT NULL AND s.kind = '채용 때' AND s.held_on >= m.on_date - 7)
    WHEN 'account' THEN (SELECT e.user_id IS NOT NULL FROM public.employees e WHERE e.id = m.employee_id)
    WHEN 'account_off' THEN (SELECT NOT e.is_active AND NOT coalesce(public.has_role(e.user_id, 'admin'::public.app_role), false) FROM public.employees e WHERE e.id = m.employee_id)
    WHEN 'work' THEN (SELECT (w->>'board')::int + (w->>'visits')::int + (w->>'tasks')::int = 0 FROM public._hr_open_work(m.employee_id) w)
    WHEN 'finger_up' THEN EXISTS (SELECT 1 FROM public.fingerprint_days f JOIN public.employees e ON e.id = m.employee_id WHERE f.work_date >= m.last_day AND (e.branch IS NULL OR f.branch = e.branch))
  END
$$;
CREATE OR REPLACE FUNCTION public._hr_done(t public.hr_tasks) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT t.status <> '할 일' OR coalesce((SELECT public._hr_auto(m, t.key) FROM public.hr_moves m WHERE m.id = t.move_id), false)
$$;
CREATE OR REPLACE FUNCTION public._hr_task_json(t public.hr_tasks) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT to_jsonb(t) || jsonb_build_object('done', public._hr_done(t), 'auto', public._hr_auto(m, t.key),
    'more', CASE t.key WHEN 'info' THEN to_jsonb(public._hr_missing(m.employee_id)) WHEN 'work' THEN public._hr_open_work(m.employee_id)
      WHEN 'account_off' THEN to_jsonb(coalesce(public.has_role(e.user_id, 'admin'::public.app_role), false)) END)
    FROM public.hr_moves m JOIN public.employees e ON e.id = m.employee_id WHERE m.id = t.move_id
$$;

CREATE OR REPLACE FUNCTION public.start_hr_move(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid := (p->>'id')::uuid; _emp public.employees; _kind text := p->>'kind'; _d date := (p->>'on_date')::date; _last date := nullif(p->>'last_day', '')::date; _next date; _old public.hr_moves;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 할 수 있어요'; END IF;
  IF _id IS NULL THEN RAISE EXCEPTION '번호가 없어요'; END IF;
  SELECT * INTO _emp FROM public.employees WHERE id = nullif(p->>'employee_id', '')::uuid FOR UPDATE;
  IF _emp.id IS NULL THEN RAISE EXCEPTION '직원을 골라 주세요'; END IF;
  IF _kind = 'out' THEN _d := _last + 1; END IF;
  IF _kind NOT IN ('in','out') OR _d IS NULL THEN RAISE EXCEPTION '날짜를 골라 주세요'; END IF;
  SELECT * INTO _old FROM public.hr_moves WHERE id = _id OR (employee_id = _emp.id AND kind = _kind AND status <> '취소' AND on_date > _d - 60 AND on_date < _d + 60) ORDER BY (id = _id) DESC LIMIT 1;
  IF _old.id IS NOT NULL THEN RETURN jsonb_build_object('id', _old.id, 'already', true); END IF;
  IF _kind = 'out' THEN
    IF NOT _emp.is_active THEN RAISE EXCEPTION '이미 퇴사로 된 직원이에요'; END IF;
    IF _emp.join_date IS NOT NULL AND _last < _emp.join_date THEN RAISE EXCEPTION '마지막 일한 날이 입사일보다 빨라요'; END IF;
    IF nullif(p->>'reason_kind', '') IS NULL THEN RAISE EXCEPTION '왜 그만두는지 골라 주세요'; END IF;
  END IF;
  PERFORM public._doc_no_resident(p->>'reason');
  INSERT INTO public.hr_moves (id, kind, employee_id, on_date, last_day, reason_kind, reason, created_by, created_by_name)
  VALUES (_id, _kind, _emp.id, _d, CASE WHEN _kind = 'out' THEN _last END, CASE WHEN _kind = 'out' THEN p->>'reason_kind' END, nullif(btrim(coalesce(p->>'reason', '')), ''), auth.uid(), public._actor_name(auth.uid()));
  _next := (date_trunc('month', _d) + interval '1 month 14 days')::date;   -- 다음 달 15일
  IF _kind = 'in' THEN
    IF _emp.join_date IS NULL THEN UPDATE public.employees SET join_date = _d WHERE id = _emp.id; END IF;
    INSERT INTO public.hr_tasks (move_id, step, key, title, hint, due_on, basis, source_url, checked, required, sort) VALUES
     (_id, 'info', 'info', '인사 기록 칸 채우기', '전화, 주소, 생년월일, 비상 연락처', _d, '근로자명부(근로기준법 41조)', 'https://www.shoplworks.com/blog-insight/employee-record-card-requirements-retention-guide', '', true, 10),
     (_id, 'contract', 'labor', '근로계약서 쓰고 한 부 주기', '화면에서 서명받거나, 종이로 썼으면 문서함에 올려요', _d, '근로조건을 글로 적어 주기(근로기준법 17조)', 'https://www.bizforms.co.kr/guide/list/labor/labor022.asp', '', true, 20),
     (_id, 'contract', 'pay_paper', '임금 조건서를 종이로 주기', '금액은 급여 담당이 적어요. 이 화면에는 준 날만 남겨요', _d, '임금 항목·계산방법·지급방법(근로기준법 17조)', 'https://www.bizforms.co.kr/guide/list/labor/labor022.asp', '', true, 30),
     (_id, 'papers', 'consent_staff', '개인정보 동의서', '', _d + 7, '개인정보 보호법 15조', 'https://www.nepla.ai/law/개인정보-보호법', '', true, 40),
     (_id, 'papers', 'consent_finger', '지문 동의서', '원하지 않으면 「해당 없음」을 누르고 대신 쓸 방법을 적어요. 동의 전에는 지문을 등록하지 마세요', _d, '개인정보 보호법 23조', 'https://www.lawtimes.co.kr/news/articleView.html?idxno=183228', '', true, 50),
     (_id, 'papers', 'secrecy', '회사 정보·물건 지키기 약속', '열쇠·카드·공구를 준 것도 같이 적어요', _d + 7, '', NULL, '', true, 60),
     (_id, 'papers', 'bank_copy', '통장 사본은 급여 담당에게', '전산에 사진을 올리지 말고 급여 담당에게 바로 줘요', _d + 7, '', NULL, '', true, 70),
     (_id, 'papers', 'license', '자격증·면허 올리기', '운전면허, 지게차. 신분증 사진은 올리지 마세요', _d + 14, '', NULL, '', false, 80),
     (_id, 'insurance', 'nhis_on', '건강보험 가입 신고', '공단이나 세무사가 해요. 한 날을 적어 주세요', _d + 13, '입사한 날부터 14일 안', 'https://www.watax.kr/employment/four-major-insurance-hire-resign-guide', '', true, 90),
     (_id, 'insurance', 'nps_on', '국민연금·고용보험·산재보험 가입 신고', '', _next, '다음 달 15일까지', 'https://www.watax.kr/employment/four-major-insurance-hire-resign-guide', '', true, 100),
     (_id, 'start', 'safety', '채용 때 안전교육', '「안전교육」에 채용 때 교육으로 적고 서명받으면 저절로 끝나요', _d, '산업안전보건법', 'https://seumedu.kr/custom/safety_view.html?no=64&p=6', '교육 시간은 노무사·안전보건공단 확인 전', true, 110),
     (_id, 'start', 'account', '전산 계정 만들고 권한 주기', '', _d, '', NULL, '', true, 120);
  ELSE
    INSERT INTO public.hr_tasks (move_id, step, key, title, hint, due_on, basis, source_url, checked, required, sort) VALUES
     (_id, 'reason', 'dates', '마지막 일한 날과 사유를 본인과 맞추기', '사유는 실업급여와 이어져요. 본인이 말한 그대로 적어요', _last, '', NULL, '', true, 10),
     (_id, 'reason', 'letter', '사직서 받기', '받았으면 문서함 「근로자명부에 붙는 서류」로 올려요. 회사 사정이면 「해당 없음」', _last, '', NULL, '', true, 20),
     (_id, 'handover', 'work', '맡은 일 넘기기', '작업현황판·방문수리의 담당을 바꿔요', _last, '', NULL, '', true, 30),
     (_id, 'settle', 'finger_up', '마지막 주 지문 올리기', '급여 담당이 근태를 마치려면 필요해요', _d, '', NULL, '', true, 40),
     (_id, 'settle', 'payslip', '급여명세서 받아 두라고 알리기', '계정을 닫으면 본인이 볼 수 없어요', _d, '', NULL, '', true, 50),
     (_id, 'settle', 'settle', '마지막 월급·연차·퇴직금 주기', '금액은 급여 담당이 정해요. 이 화면에는 준 날만 남겨요', _last + 14, '퇴사하고 14일 안', 'https://www.easylaw.go.kr/CSA/template/hwp/csm/1694/1-2-1-1/parsed/content.view.html', '', true, 60),
     (_id, 'insurance', 'nhis_off', '건강보험 상실 신고', '', _last + 14, '퇴사한 날부터 14일 안', 'https://www.watax.kr/employment/four-major-insurance-hire-resign-guide', '', true, 70),
     (_id, 'insurance', 'nps_off', '국민연금·고용보험·산재보험 상실 신고', '', _next, '다음 달 15일까지', 'https://www.watax.kr/employment/four-major-insurance-hire-resign-guide', '', true, 80),
     (_id, 'insurance', 'leave_paper', '이직확인서가 필요한지 묻기', '실업급여를 받으려면 본인이 달라고 해요', NULL, '', NULL, '기한은 노무사 확인 전', true, 90),
     (_id, 'insurance', 'tax_end', '중도 퇴사 연말정산을 세무사에게', '', NULL, '', NULL, '세무사 확인 전', true, 100),
     (_id, 'close', 'return_items', '열쇠·카드·공구 돌려받기', '「퇴사 물건 돌려받기 확인」에 서명받으면 저절로 끝나요', _last, '', NULL, '', true, 110),
     (_id, 'close', 'finger_off', '지문 단말기에서 지우기', '장흥·강진 단말기에서 직접 지워요', _d, '개인정보 보호법 21조', 'https://www.nepla.ai/law/개인정보-보호법', '', true, 120),
     (_id, 'close', 'account_off', '전산 계정 닫기', '이 단추를 누르면 바로 전산에 못 들어와요', _d, '', NULL, '', true, 130),
     (_id, 'keep', 'keep', '서류 보관 날짜 보기', '저절로 지우지 않아요. 그날이 지나면 「개인정보 정리」에서 골라 지워요', NULL, '근로자명부·계약서 3년(근로기준법 42조)', 'https://www.nepla.ai/law/근로기준법', '', true, 140);
  END IF;
  PERFORM public._doc_log_add('hr', _id, CASE _kind WHEN 'in' THEN '입사' ELSE '퇴사' END, '시작');
  RETURN jsonb_build_object('id', _id);
END $$;

CREATE OR REPLACE FUNCTION public.set_hr_task(p_id uuid, p_status text, p_done_on date DEFAULT NULL, p_note text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.hr_tasks; _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 할 수 있어요'; END IF;
  SELECT t.* INTO _t FROM public.hr_tasks t JOIN public.hr_moves m ON m.id = t.move_id AND m.status <> '취소' WHERE t.id = p_id FOR UPDATE OF t;
  IF _t.id IS NULL THEN RAISE EXCEPTION '없는 할 일이에요'; END IF;
  IF p_status NOT IN ('할 일','끝','해당 없음') THEN RAISE EXCEPTION '모르는 상태예요'; END IF;
  PERFORM public._doc_no_resident(p_note);
  IF p_note ~ '[0-9][0-9,]{3,} *(원|만)' THEN RAISE EXCEPTION '여기에는 금액을 적지 마세요. 금액은 급여 화면에만 둬요'; END IF;
  IF p_status = '해당 없음' AND coalesce(length(btrim(p_note)), 0) < 2 THEN RAISE EXCEPTION '왜 안 해도 되는지 적어 주세요'; END IF;
  -- 사람이 눌러 넘길 수 없는 것: 전산이 직접 확인한다
  IF p_status <> '할 일' AND _t.key IN ('account_off') THEN RAISE EXCEPTION '「계정 닫기」를 눌러 주세요'; END IF;
  IF p_status = '해당 없음' AND _t.key = 'finger_off' AND public._has_paper((SELECT employee_id FROM public.hr_moves WHERE id = _t.move_id), 'consent_finger') THEN RAISE EXCEPTION '지문 동의서가 있는 직원이에요. 단말기에서 지우고 「끝냈어요」를 눌러 주세요'; END IF;
  IF p_done_on > _today THEN RAISE EXCEPTION '한 날은 오늘까지만 적을 수 있어요'; END IF;
  UPDATE public.hr_tasks SET status = p_status, done_on = CASE WHEN p_status = '끝' THEN coalesce(p_done_on, _today) END, note = nullif(btrim(coalesce(p_note, '')), ''),
    done_by_name = CASE WHEN p_status <> '할 일' THEN public._actor_name(auth.uid()) END, done_at = CASE WHEN p_status <> '할 일' THEN now() END WHERE id = p_id RETURNING * INTO _t;
  PERFORM public._doc_log_add('hr', _t.move_id, _t.title, p_status);
  RETURN public._hr_task_json(_t);
END $$;

-- 계정 닫기: 직원 기록은 남기고 전산에만 못 들어오게 한다. p_open 이면 되돌린다
CREATE OR REPLACE FUNCTION public.close_hr_account(p_move uuid, p_open boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m public.hr_moves; _e public.employees;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 할 수 있어요'; END IF;
  SELECT * INTO _m FROM public.hr_moves WHERE id = p_move AND kind = 'out' AND status <> '취소';
  IF _m.id IS NULL THEN RAISE EXCEPTION '퇴사 순서를 먼저 시작해 주세요'; END IF;
  SELECT * INTO _e FROM public.employees WHERE id = _m.employee_id FOR UPDATE;
  IF p_open THEN
    UPDATE public.employees SET is_active = true, resigned_at = NULL WHERE id = _e.id AND NOT is_active;
    PERFORM public._doc_log_add('hr', p_move, '전산 계정', '다시 엶');
    RETURN jsonb_build_object('active', true);
  END IF;
  IF _e.user_id = auth.uid() THEN RAISE EXCEPTION '내 계정은 닫을 수 없어요. 다른 관리자에게 부탁해 주세요'; END IF;
  IF (now() AT TIME ZONE 'Asia/Seoul')::date < _m.last_day THEN RAISE EXCEPTION '아직 일하는 날이 남았어요. 마지막 일한 날에 닫아 주세요'; END IF;
  UPDATE public.employees SET is_active = false, resigned_at = _m.on_date WHERE id = _e.id AND is_active;
  PERFORM public._doc_log_add('hr', p_move, '전산 계정', '닫음');
  RETURN jsonb_build_object('active', false, 'admin_left', coalesce(public.has_role(_e.user_id, 'admin'::public.app_role), false));
END $$;
CREATE OR REPLACE FUNCTION public.cancel_hr_move(p_id uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m public.hr_moves;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 할 수 있어요'; END IF;
  IF coalesce(length(btrim(p_reason)), 0) < 2 THEN RAISE EXCEPTION '왜 그만두는지 적어 주세요'; END IF;
  SELECT * INTO _m FROM public.hr_moves WHERE id = p_id FOR UPDATE;
  IF _m.id IS NULL THEN RAISE EXCEPTION '없는 순서예요'; END IF;
  IF _m.kind = 'out' AND EXISTS (SELECT 1 FROM public.employees e WHERE e.id = _m.employee_id AND NOT e.is_active) THEN RAISE EXCEPTION '계정을 먼저 다시 열어 주세요'; END IF;
  UPDATE public.hr_moves SET status = '취소', cancel_reason = left(btrim(p_reason), 200) WHERE id = p_id;
  UPDATE public.flow_runs SET status = 'cancelled', cancel_reason = left(btrim(p_reason), 200) WHERE flow_key IN ('hire','leave_job') AND subject_key = p_id::text AND status <> 'cancelled';
  PERFORM public._doc_log_add('hr', p_id, CASE _m.kind WHEN 'in' THEN '입사' ELSE '퇴사' END, '취소', p_reason);
  RETURN jsonb_build_object('id', p_id);
END $$;

CREATE OR REPLACE FUNCTION public.hr_move(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 볼 수 있어요'; END IF;
  RETURN (SELECT to_jsonb(m) - 'created_by' || jsonb_build_object('name', e.name, 'branch', e.branch, 'active', e.is_active, 'today', (now() AT TIME ZONE 'Asia/Seoul')::date,
    'run_id', (SELECT r.id FROM public.flow_runs r WHERE r.flow_key = CASE m.kind WHEN 'in' THEN 'hire' ELSE 'leave_job' END AND r.subject_key = m.id::text AND r.status <> 'cancelled' LIMIT 1),
    'keep_until', CASE WHEN m.kind = 'out' THEN (m.on_date + interval '3 years')::date END,
    'tasks', (SELECT jsonb_agg(public._hr_task_json(t) ORDER BY t.sort) FROM public.hr_tasks t WHERE t.move_id = m.id))
    FROM public.hr_moves m JOIN public.employees e ON e.id = m.employee_id WHERE m.id = p_id);
END $$;
-- 직원 서류 한눈에: 서류마다 있고 없고
CREATE OR REPLACE FUNCTION public.hr_papers() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 볼 수 있어요'; END IF;
  RETURN jsonb_build_object(
    'people', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'branch', e.branch, 'team', e.team, 'active', e.is_active, 'join_date', e.join_date, 'resigned_on', e.resigned_at, 'account', e.user_id IS NOT NULL, 'missing', to_jsonb(public._hr_missing(e.id)),
       'has', jsonb_build_object('labor', public._has_paper(e.id, 'labor'), 'consent_staff', public._has_paper(e.id, 'consent_staff'), 'consent_finger', public._has_paper(e.id, 'consent_finger'), 'consent_location', public._has_paper(e.id, 'consent_location'), 'secrecy', public._has_paper(e.id, 'secrecy')),
       'waiting', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title)), '[]'::jsonb) FROM public.signed_docs s WHERE s.employee_id = e.id AND s.status = '작성 중'),
       'docs', (SELECT count(*) FROM public.company_documents d WHERE d.employee_id = e.id AND NOT d.pay AND d.closed_on IS NULL)) ORDER BY e.is_active DESC, e.name), '[]'::jsonb) FROM public.employees e),
    'moves', (SELECT coalesce(jsonb_agg(z.j ORDER BY z.on_date DESC), '[]'::jsonb) FROM (SELECT m.on_date, jsonb_build_object('id', m.id, 'kind', m.kind, 'name', e.name, 'employee_id', e.id, 'on_date', m.on_date,
        'left', (SELECT count(*) FROM public.hr_tasks t WHERE t.move_id = m.id AND t.required AND NOT public._hr_done(t)), 'total', (SELECT count(*) FROM public.hr_tasks t WHERE t.move_id = m.id AND t.required)) AS j
        FROM public.hr_moves m JOIN public.employees e ON e.id = m.employee_id WHERE m.status <> '취소' ORDER BY m.on_date DESC LIMIT 40) z));
END $$;
-- 내 서류: 본인 것만
CREATE OR REPLACE FUNCTION public.my_docs() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _e uuid;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  SELECT id INTO _e FROM public.employees WHERE user_id = auth.uid() AND is_active ORDER BY created_at LIMIT 1;
  RETURN jsonb_build_object('linked', _e IS NOT NULL,
    'signed', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'status', s.status, 'signed_at', s.signed_at, 'created_at', s.created_at, 'doc_no', s.doc_no, 'practice', s.practice, 'paper_only', t.paper_only) ORDER BY s.status = '작성 중' DESC, coalesce(s.signed_at, s.created_at) DESC), '[]'::jsonb) FROM public.signed_docs s JOIN public.doc_templates t ON t.id = s.template_id WHERE s.employee_id = _e),
    'docs', (SELECT coalesce(jsonb_agg(public._doc_json(d, 'self') - ARRAY['note','notify','keep_reason'] ORDER BY d.closed_on NULLS FIRST, d.valid_until NULLS LAST), '[]'::jsonb) FROM public.company_documents d WHERE d.employee_id = _e),
    'lessons', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'topic', s.topic, 'points', s.points, 'held_on', s.held_on, 'minutes', s.minutes, 'teacher', s.teacher, 'signed_at', a.signed_at) ORDER BY a.signed_at IS NULL DESC, s.held_on DESC), '[]'::jsonb) FROM public.safety_attendees a JOIN public.safety_sessions s ON s.id = a.session_id WHERE a.employee_id = _e));
END $$;

-- ───────────────────────── 교육 기록
CREATE OR REPLACE FUNCTION public.save_safety_session(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid := (p->>'id')::uuid; _s public.safety_sessions; _ids uuid[]; _signed boolean; _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NOT public._can_manage_documents() THEN RAISE EXCEPTION '교육을 적을 권한이 없어요'; END IF;
  IF _id IS NULL THEN RAISE EXCEPTION '번호가 없어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('safety|' || _id::text));
  SELECT * INTO _s FROM public.safety_sessions WHERE id = _id FOR UPDATE;
  IF _s.id IS NOT NULL AND p->>'rev' IS NULL THEN RETURN jsonb_build_object('id', _id, 'already', true); END IF;
  IF _s.closed_at IS NOT NULL THEN RAISE EXCEPTION '마친 교육이에요. 먼저 다시 열어 주세요'; END IF;
  IF _s.id IS NOT NULL AND _s.rev IS DISTINCT FROM (p->>'rev')::int THEN RAISE EXCEPTION '그사이 다른 사람이 고쳤어요. 다시 열어 주세요' USING HINT = 'doc_changed'; END IF;
  IF (p->>'held_on')::date IS NULL OR (p->>'held_on')::date > _t THEN RAISE EXCEPTION '교육한 날은 오늘까지만 적을 수 있어요'; END IF;
  IF coalesce((p->>'minutes')::int, 0) NOT BETWEEN 5 AND 960 THEN RAISE EXCEPTION '몇 분 했는지 적어 주세요 (5분~16시간)'; END IF;
  IF coalesce(length(btrim(p->>'topic')), 0) < 2 THEN RAISE EXCEPTION '무엇을 가르쳤는지 적어 주세요'; END IF;
  PERFORM public._doc_no_resident(p->>'topic', p->>'points', p->>'teacher');
  SELECT array_agg(DISTINCT x::uuid) INTO _ids FROM jsonb_array_elements_text(coalesce(p->'people', '[]'::jsonb)) x WHERE EXISTS (SELECT 1 FROM public.employees e WHERE e.id = x::uuid);
  IF coalesce(cardinality(_ids), 0) = 0 THEN RAISE EXCEPTION '교육받은 사람을 골라 주세요'; END IF;
  IF _s.id IS NULL THEN
    INSERT INTO public.safety_sessions (id, kind, held_on, minutes, branch, topic, points, teacher, created_by, created_by_name)
    VALUES (_id, p->>'kind', (p->>'held_on')::date, (p->>'minutes')::int, nullif(p->>'branch', ''), btrim(p->>'topic'), nullif(btrim(coalesce(p->>'points', '')), ''), nullif(btrim(coalesce(p->>'teacher', '')), ''), auth.uid(), public._actor_name(auth.uid()));
    PERFORM public._doc_log_add('safety', _id, btrim(p->>'topic'), '만듦');
  ELSE
    SELECT EXISTS (SELECT 1 FROM public.safety_attendees a WHERE a.session_id = _id AND a.signed_at IS NOT NULL) INTO _signed;
    -- 서명은 그때 적힌 내용에 한 것이라, 내용이 바뀌면 서명을 다시 받는다
    IF _signed AND (_s.kind, _s.held_on, _s.minutes, _s.topic, _s.points) IS DISTINCT FROM (p->>'kind', (p->>'held_on')::date, (p->>'minutes')::int, btrim(p->>'topic'), nullif(btrim(coalesce(p->>'points', '')), '')) THEN
      IF NOT coalesce((p->>'clear_signs')::boolean, false) THEN RAISE EXCEPTION '이미 서명한 사람이 있어요. 고치면 서명을 다시 받아야 해요' USING HINT = 'safety_signed'; END IF;
      UPDATE public.safety_attendees SET signature = NULL, signed_at = NULL, signed_how = NULL, signed_by = NULL WHERE session_id = _id;
      PERFORM public._doc_log_add('safety', _id, _s.topic, '내용을 고쳐 서명을 지움');
    END IF;
    IF EXISTS (SELECT 1 FROM public.safety_attendees a WHERE a.session_id = _id AND a.signed_at IS NOT NULL AND NOT a.employee_id = ANY (_ids)) THEN RAISE EXCEPTION '이미 서명한 사람은 뺄 수 없어요'; END IF;
    UPDATE public.safety_sessions SET rev = rev + 1, kind = p->>'kind', held_on = (p->>'held_on')::date, minutes = (p->>'minutes')::int, branch = nullif(p->>'branch', ''), topic = btrim(p->>'topic'), points = nullif(btrim(coalesce(p->>'points', '')), ''), teacher = nullif(btrim(coalesce(p->>'teacher', '')), ''), updated_at = now() WHERE id = _id;
    DELETE FROM public.safety_attendees a WHERE a.session_id = _id AND NOT a.employee_id = ANY (_ids);
  END IF;
  INSERT INTO public.safety_attendees (session_id, employee_id, name) SELECT _id, e.id, e.name FROM public.employees e WHERE e.id = ANY (_ids) ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('id', _id);
END $$;
CREATE OR REPLACE FUNCTION public.sign_safety(p_session uuid, p_employee uuid, p_signature text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.safety_sessions; _a public.safety_attendees; _mine boolean := public._is_my_employee(p_employee);
BEGIN
  IF NOT (_mine OR public._can_manage_documents()) THEN RAISE EXCEPTION '서명을 받을 권한이 없어요'; END IF;
  SELECT * INTO _s FROM public.safety_sessions WHERE id = p_session;
  SELECT * INTO _a FROM public.safety_attendees WHERE session_id = p_session AND employee_id = p_employee FOR UPDATE;
  IF _a.session_id IS NULL THEN RAISE EXCEPTION '이 교육을 받은 사람이 아니에요'; END IF;
  IF _a.signed_at IS NOT NULL THEN RETURN jsonb_build_object('already', true); END IF;
  IF _s.closed_at IS NOT NULL THEN RAISE EXCEPTION '마친 교육이에요'; END IF;
  IF coalesce(p_signature, '') !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' OR length(p_signature) NOT BETWEEN 300 AND 400000 THEN RAISE EXCEPTION '서명이 비어 있어요. 손가락으로 서명해 주세요'; END IF;
  UPDATE public.safety_attendees SET signature = p_signature, signed_at = now(), signed_how = CASE WHEN _mine THEN '본인 계정' ELSE '돌아가며' END, signed_by = auth.uid() WHERE session_id = p_session AND employee_id = p_employee;
  RETURN jsonb_build_object('ok', true);
END $$;
CREATE OR REPLACE FUNCTION public.close_safety_session(p_id uuid, p_reopen boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.safety_sessions; _n int;
BEGIN
  IF NOT public._can_manage_documents() THEN RAISE EXCEPTION '교육을 적을 권한이 없어요'; END IF;
  SELECT * INTO _s FROM public.safety_sessions WHERE id = p_id FOR UPDATE;
  IF _s.id IS NULL THEN RAISE EXCEPTION '없는 교육이에요'; END IF;
  IF (_s.closed_at IS NULL) = p_reopen THEN RETURN jsonb_build_object('already', true); END IF;
  SELECT count(*) INTO _n FROM public.safety_attendees WHERE session_id = p_id AND signed_at IS NOT NULL;
  IF NOT p_reopen AND _n = 0 THEN RAISE EXCEPTION '서명한 사람이 한 명도 없어요'; END IF;
  UPDATE public.safety_sessions SET closed_at = CASE WHEN p_reopen THEN NULL ELSE now() END, closed_by_name = CASE WHEN p_reopen THEN NULL ELSE public._actor_name(auth.uid()) END, rev = rev + 1 WHERE id = p_id;
  PERFORM public._doc_log_add('safety', p_id, _s.topic, CASE WHEN p_reopen THEN '다시 엶' ELSE '마침' END);
  RETURN jsonb_build_object('ok', true, 'signed', _n);
END $$;
CREATE OR REPLACE FUNCTION public.delete_safety_session(p_id uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.safety_sessions; _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NOT public._can_manage_documents() THEN RAISE EXCEPTION '교육을 적을 권한이 없어요'; END IF;
  SELECT * INTO _s FROM public.safety_sessions WHERE id = p_id FOR UPDATE;
  IF _s.id IS NULL THEN RETURN jsonb_build_object('already', true); END IF;
  IF coalesce(length(btrim(p_reason)), 0) < 2 THEN RAISE EXCEPTION '왜 지우는지 적어 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.safety_attendees WHERE session_id = p_id AND signed_at IS NOT NULL) AND _s.held_on + interval '3 years' > _t THEN RAISE EXCEPTION '서명한 교육 기록은 3년 동안 지울 수 없어요' USING HINT = 'doc_keep'; END IF;
  IF _s.held_on + interval '3 years' <= _t AND NOT public._doc_is_admin() THEN RAISE EXCEPTION '지난 기록은 관리자만 지울 수 있어요'; END IF;
  DELETE FROM public.safety_sessions WHERE id = p_id;
  PERFORM public._doc_log_add('safety', p_id, _s.topic, '지움', p_reason);
  RETURN jsonb_build_object('id', p_id);
END $$;
CREATE OR REPLACE FUNCTION public.safety_session(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_documents() THEN RAISE EXCEPTION '교육 기록을 볼 권한이 없어요'; END IF;
  RETURN (SELECT to_jsonb(s) - 'created_by' || jsonb_build_object('people', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.employee_id, 'name', a.name, 'signature', a.signature, 'signed_at', a.signed_at, 'how', a.signed_how) ORDER BY a.name), '[]'::jsonb) FROM public.safety_attendees a WHERE a.session_id = s.id)) FROM public.safety_sessions s WHERE s.id = p_id);
END $$;
CREATE OR REPLACE FUNCTION public.safety_home(p_year int DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _y int := coalesce(p_year, extract(year FROM (now() AT TIME ZONE 'Asia/Seoul'))::int);
BEGIN
  IF NOT public._can_view_documents() THEN RAISE EXCEPTION '교육 기록을 볼 권한이 없어요'; END IF;
  RETURN jsonb_build_object('today', _t, 'year', _y, 'can', public._can_manage_documents(), 'admin', public._doc_is_admin(),
    'targets', (SELECT jsonb_agg(to_jsonb(g) ORDER BY g.sort) FROM public.safety_targets g WHERE g.is_active OR public._doc_is_admin()),
    'people', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'team', e.team, 'branch', e.branch,
        'done', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'held_on', s.held_on, 'minutes', s.minutes)), '[]'::jsonb) FROM public.safety_attendees a JOIN public.safety_sessions s ON s.id = a.session_id WHERE a.employee_id = e.id AND a.signed_at IS NOT NULL AND extract(year FROM s.held_on) = _y)) ORDER BY e.name), '[]'::jsonb) FROM public.employees e WHERE e.is_active),
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'rev', s.rev, 'kind', s.kind, 'held_on', s.held_on, 'minutes', s.minutes, 'branch', s.branch, 'topic', s.topic, 'closed_at', s.closed_at,
        'people', (SELECT count(*) FROM public.safety_attendees a WHERE a.session_id = s.id), 'signed', (SELECT count(*) FROM public.safety_attendees a WHERE a.session_id = s.id AND a.signed_at IS NOT NULL)) ORDER BY s.held_on DESC, s.created_at DESC), '[]'::jsonb) FROM public.safety_sessions s WHERE extract(year FROM s.held_on) = _y));
END $$;
CREATE OR REPLACE FUNCTION public.set_safety_target(p_key text, p_minutes int, p_active boolean, p_by text, p_on date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _g public.safety_targets;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 할 수 있어요'; END IF;
  IF p_minutes IS NOT NULL AND p_minutes NOT BETWEEN 5 AND 6000 THEN RAISE EXCEPTION '시간을 다시 적어 주세요'; END IF;
  IF p_on > (now() AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '확인한 날은 오늘까지만 적을 수 있어요'; END IF;
  UPDATE public.safety_targets SET minutes = p_minutes, is_active = p_active, confirmed_by = nullif(left(btrim(coalesce(p_by, '')), 60), ''), confirmed_on = CASE WHEN nullif(btrim(coalesce(p_by, '')), '') IS NOT NULL THEN coalesce(p_on, (now() AT TIME ZONE 'Asia/Seoul')::date) END WHERE key = p_key RETURNING * INTO _g;
  IF _g.key IS NULL THEN RAISE EXCEPTION '없는 교육이에요'; END IF;
  PERFORM public._doc_log_add('safety', NULL, _g.title, '기준 고침', coalesce(p_minutes::text || '분', '횟수만'));
  RETURN to_jsonb(_g);
END $$;

-- ───────────────────────── 순서대로 하기 (0138)
INSERT INTO public.flow_kinds (key, title, sort) VALUES ('hire', '새 직원', 40), ('leave_job', '그만두는 직원', 50) ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION public._flow_can_hire(p_write boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public._doc_is_admin() $$;
CREATE OR REPLACE FUNCTION public._flow_can_leave_job(p_write boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public._doc_is_admin() $$;
CREATE OR REPLACE FUNCTION public._hr_suggest(p_kind text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('subject', m.id, 'title', left(e.name, 40) || CASE m.kind WHEN 'in' THEN ' 님 입사' ELSE ' 님 퇴사' END, 'company', NULL, 'due_on', m.on_date) ORDER BY m.on_date), '[]'::jsonb)
    FROM public.hr_moves m JOIN public.employees e ON e.id = m.employee_id WHERE m.kind = p_kind AND m.status <> '취소'
$$;
CREATE OR REPLACE FUNCTION public._flow_suggest_hire() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public._hr_suggest('in') $$;
CREATE OR REPLACE FUNCTION public._flow_suggest_leave_job() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public._hr_suggest('out') $$;
-- 한 단계의 숫자: 꼭 할 일 몇 가지가 남았나
CREATE OR REPLACE FUNCTION public._hr_step(p_move text, p_step text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('left', count(*) FILTER (WHERE t.required AND NOT z.done), 'total', count(*) FILTER (WHERE t.required), 'late', count(*) FILTER (WHERE t.required AND NOT z.done AND t.due_on < (now() AT TIME ZONE 'Asia/Seoul')::date))
    FROM public.hr_tasks t CROSS JOIN LATERAL (SELECT public._hr_done(t) AS done) z WHERE t.move_id = p_move::uuid AND t.step = p_step
$$;
CREATE OR REPLACE FUNCTION public._flow_facts_hire(p_subject text, p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE a jsonb; b jsonb; c jsonb; d jsonb; e jsonb;
BEGIN
  IF p_subject !~ '^[0-9a-f-]{36}$' OR NOT EXISTS (SELECT 1 FROM public.hr_moves WHERE id = p_subject::uuid AND kind = 'in') THEN RAISE EXCEPTION '입사 순서를 먼저 시작해 주세요'; END IF;
  a := public._hr_step(p_subject, 'info'); b := public._hr_step(p_subject, 'contract'); c := public._hr_step(p_subject, 'papers'); d := public._hr_step(p_subject, 'insurance'); e := public._hr_step(p_subject, 'start');
  RETURN jsonb_build_array(
    jsonb_build_object('key', 'info', 'kind', 'action', 'done', (a->>'left')::int = 0, 'facts', a),
    jsonb_build_object('key', 'contract', 'kind', 'action', 'done', (b->>'left')::int = 0, 'facts', b),
    jsonb_build_object('key', 'papers', 'kind', 'action', 'done', (c->>'left')::int = 0, 'facts', c),
    jsonb_build_object('key', 'insurance', 'kind', 'action', 'done', (d->>'left')::int = 0, 'facts', d),
    jsonb_build_object('key', 'start', 'kind', 'action', 'done', (e->>'left')::int = 0, 'facts', e));
END $$;
CREATE OR REPLACE FUNCTION public._flow_facts_leave_job(p_subject text, p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE a jsonb; b jsonb; c jsonb; d jsonb; e jsonb; f jsonb;
BEGIN
  IF p_subject !~ '^[0-9a-f-]{36}$' OR NOT EXISTS (SELECT 1 FROM public.hr_moves WHERE id = p_subject::uuid AND kind = 'out') THEN RAISE EXCEPTION '퇴사 순서를 먼저 시작해 주세요'; END IF;
  a := public._hr_step(p_subject, 'reason'); b := public._hr_step(p_subject, 'handover'); c := public._hr_step(p_subject, 'settle'); d := public._hr_step(p_subject, 'insurance'); e := public._hr_step(p_subject, 'close'); f := public._hr_step(p_subject, 'keep');
  RETURN jsonb_build_array(
    jsonb_build_object('key', 'reason', 'kind', 'action', 'done', (a->>'left')::int = 0, 'facts', a),
    jsonb_build_object('key', 'handover', 'kind', 'action', 'done', (b->>'left')::int = 0, 'facts', b),
    jsonb_build_object('key', 'close', 'kind', 'action', 'done', (e->>'left')::int = 0, 'facts', e),
    jsonb_build_object('key', 'settle', 'kind', 'action', 'done', (c->>'left')::int = 0, 'facts', c),
    jsonb_build_object('key', 'insurance', 'kind', 'action', 'done', (d->>'left')::int = 0, 'facts', d),
    jsonb_build_object('key', 'keep', 'kind', 'action', 'done', (f->>'left')::int = 0, 'facts', f));
END $$;

INSERT INTO public.due_sources (key, sort) VALUES ('staff_move', 14) ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION public._due_feed_staff_move(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT t.id::text, 'admin', NULL::uuid[], '직원', CASE m.kind WHEN 'in' THEN '새 직원 · ' ELSE '그만두는 직원 · ' END || t.title, t.due_on, '/hr?tab=moves&move=' || m.id
    FROM public.hr_tasks t JOIN public.hr_moves m ON m.id = t.move_id AND m.status <> '취소'
   WHERE t.status = '할 일' AND t.required AND t.due_on <= p_until AND NOT public._hr_done(t)
$$;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['_has_paper(uuid,text)', '_hr_missing(uuid)', '_hr_open_work(uuid)', '_hr_auto(public.hr_moves,text)', '_hr_done(public.hr_tasks)', '_hr_task_json(public.hr_tasks)', '_hr_suggest(text)', '_hr_step(text,text)', '_flow_can_hire(boolean)', '_flow_can_leave_job(boolean)', '_flow_suggest_hire()', '_flow_suggest_leave_job()',
    '_flow_facts_hire(text,uuid)', '_flow_facts_leave_job(text,uuid)', '_due_feed_staff_move(date,date)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon, authenticated';
  END LOOP;
  FOREACH f IN ARRAY ARRAY['start_hr_move(jsonb)', 'set_hr_task(uuid,text,date,text)', 'close_hr_account(uuid,boolean)', 'cancel_hr_move(uuid,text)', 'hr_move(uuid)', 'hr_papers()', 'my_docs()', 'save_safety_session(jsonb)', 'sign_safety(uuid,uuid,text)', 'close_safety_session(uuid,boolean)', 'delete_safety_session(uuid,text)', 'safety_session(uuid)', 'safety_home(int)', 'set_safety_target(text,int,boolean,text,date)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated';
  END LOOP;
END $$;
