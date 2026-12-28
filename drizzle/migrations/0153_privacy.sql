-- 개인정보 정리: 어디에 무엇이 얼마나 있는지 보이고, 정한 기간이 지난 것을 사람이 골라 지운다. (관리자만)
--  저절로 지우는 것은 없다. 돌려받을 수 없는 일이라 고른 개수를 다시 적어야 하고, 무엇을 몇 개 왜 지웠는지(이름 없이) 남긴다.
--  기간은 보고서에 출처가 있는 것만 적었고, 나머지는 「확인 전」 으로 둔다.
CREATE TABLE IF NOT EXISTS public.privacy_items (
  key text PRIMARY KEY, title text NOT NULL, what text NOT NULL, place text NOT NULL, purpose text NOT NULL,
  action text NOT NULL CHECK (action IN ('pick','show','auto')),
  keep_days int, min_days int, keep_note text NOT NULL DEFAULT '', source_url text, checked text NOT NULL DEFAULT '',
  decided_by text, decided_on date, url text, sort int NOT NULL
);
CREATE TABLE IF NOT EXISTS public.privacy_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, item text NOT NULL, title text NOT NULL, picked int NOT NULL, removed int NOT NULL,
  reason text NOT NULL, detail text, actor uuid, actor_name text, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.privacy_processors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 60), work text NOT NULL, data text NOT NULL,
  place text NOT NULL DEFAULT '모름' CHECK (place IN ('국내','국외','회사 안','모름')), keep_note text NOT NULL DEFAULT '', contract boolean, checked_on date, checked_by_name text, note text, is_active boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 100
);
CREATE UNIQUE INDEX IF NOT EXISTS privacy_processors_name ON public.privacy_processors (name);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['privacy_items','privacy_runs','privacy_processors'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;
-- 주민등록번호를 왜 갖고 있는지
ALTER TABLE public.customer_private ADD COLUMN IF NOT EXISTS purpose text;
ALTER TABLE public.customer_private ADD COLUMN IF NOT EXISTS purpose_by_name text;
ALTER TABLE public.customer_private ADD COLUMN IF NOT EXISTS purpose_on date;

INSERT INTO public.privacy_items (key, title, what, place, purpose, action, keep_days, min_days, keep_note, source_url, checked, url, sort) VALUES
 ('customer_resident', '고객 주민등록번호', '숨겨서 저장한 주민등록번호', '고객 상세', '법에 근거가 있는 서류를 만들 때만', 'pick', NULL, NULL, '쓰는 까닭을 안 적은 것부터 정리해요. 동의만으로는 갖고 있을 수 없어요(개인정보 보호법 24조의2)', 'https://casenote.kr/법령/개인정보_보호법/제24조의2', '어떤 서류에 필요한지는 변호사·세무사 확인 전', NULL, 10),
 ('quote_resident', '옛 견적서의 주민등록번호', '숨기지 않고 남아 있는 옛 칸', '견적서', '지금은 쓰지 않는 칸', 'pick', NULL, NULL, '숨기지 않은 번호는 갖고 있으면 안 돼요(개인정보 보호법 24조의2)', 'https://casenote.kr/법령/개인정보_보호법/제24조의2', '', NULL, 20),
 ('employee_resident', '퇴사한 직원 주민등록번호', '숨겨서 저장한 주민등록번호', '직원', '4대보험·세금 신고', 'pick', 1825, 1825, '퇴사하고 5년(세금 서류 기간에 맞춤, 국세기본법 85조의3)', 'https://casenote.kr/법령/국세기본법/제85조의3', '세무사 확인 전', NULL, 30),
 ('location_old', '옛 출퇴근 위치', '출퇴근할 때 찍힌 좌표', '위치 기록', '출퇴근 확인(지금은 안 씀)', 'pick', 90, 7, '쓸 일이 끝나면 바로 지워요(위치정보법 23조). 90일은 우리가 정한 날이에요', 'https://www.nepla.ai/law/위치정보의 보호 및 이용 등에 관한 법률', '대표가 정하기 전', '/location-history', 40),
 ('location_attend', '옛 출퇴근 기록의 좌표', '출퇴근 기록에 붙은 좌표. 시각은 남겨요', '출퇴근 기록', '출퇴근 확인(지금은 안 씀)', 'pick', 90, 7, '쓸 일이 끝나면 바로 지워요(위치정보법 23조). 90일은 우리가 정한 날이에요', 'https://www.nepla.ai/law/위치정보의 보호 및 이용 등에 관한 법률', '대표가 정하기 전', NULL, 50),
 ('location_live', '공유를 끈 사람의 마지막 위치', '출장 위치의 마지막 좌표', '출장 위치 공유', '출장 때 가까운 사람 찾기', 'pick', 1, 1, '공유를 끄고 하루가 지난 것', 'https://www.nepla.ai/law/위치정보의 보호 및 이용 등에 관한 법률', '', NULL, 60),
 ('staff_docs', '보관 기간이 지난 서류', '문서함의 파일', '문서함', '계약·직원·세금 서류', 'pick', NULL, NULL, '서류마다 기간이 달라요. 문서함에 적힌 날이 지난 것만 나와요', NULL, '', '/documents', 70),
 ('signed_docs', '보관 기간이 지난 서명 문서', '서명한 계약서·인수증·동의서', '서명 문서', '거래와 약속 확인', 'pick', NULL, NULL, '계약서·인수증 10년(상법 33조), 직원 서류 퇴사 뒤 3년(근로기준법 42조)', 'https://casenote.kr/법령/상법/제33조', '', '/documents?tab=sign', 80),
 ('signed_drafts', '쓰다 만 서명 문서', '서명받지 않은 문서', '서명 문서', '없음', 'pick', 30, 1, '만들고 30일이 지난 것. 30일은 우리가 정한 날이에요', NULL, '', '/documents?tab=sign', 90),
 ('safety', '지난 교육 기록', '교육 이름과 서명', '안전·교육', '교육한 기록', 'pick', 1095, 1095, '3년', 'https://casenote.kr/법령/산업안전보건법/제164조', '교육마다 기간은 노무사 확인 전', '/hr?tab=safety', 100),
 ('fingerprint', '퇴사한 직원 지문 도장', '출퇴근을 찍은 시각(지문은 전산에 없어요)', '지문 근태', '일한 시간 계산', 'pick', 1095, 1095, '3년(근로기준법 시행령 22조)', 'https://www.nepla.ai/law/근로기준법-시행령', '', NULL, 110),
 ('ai_chats', '물어보기 대화', '직원이 물어본 말과 답', '물어보기', '이어서 묻기', 'pick', 365, 30, '마지막으로 물은 날부터 1년. 1년은 우리가 정한 날이에요', NULL, '대표가 정하기 전', NULL, 120),
 ('help_questions', '옛 도우미 질문', '예전 도우미에게 물어본 말', '도우미', '안내 고치기', 'pick', 365, 30, '1년은 우리가 정한 날이에요', NULL, '대표가 정하기 전', NULL, 130),
 ('orphan_files', '주인 없는 파일', '올리다 만 사진·PDF', '문서 보관함', '없음', 'pick', 1, 1, '올리고 하루가 지났는데 어느 문서에도 안 붙은 것', NULL, '', NULL, 140),
 ('customers', '고객', '이름, 전화, 주소', '고객 관리', '판매·수리·대금', 'show', NULL, NULL, '거래가 있는 고객은 장부 때문에 남겨요(상법 33조, 10년). 거래가 없는 고객은 고객 화면에서 지워요', 'https://casenote.kr/법령/상법/제33조', '', '/customers', 200),
 ('employees', '직원', '이름, 전화, 주소, 비상 연락처', '인사관리', '일과 급여', 'show', NULL, NULL, '근로자명부는 퇴사 뒤 3년(근로기준법 42조)', 'https://www.nepla.ai/law/근로기준법', '', '/hr', 210),
 ('audit', '변경 기록', '누가 무엇을 고쳤는지. 고객 이름·전화가 섞여 있어요', '변경 기록', '잘못 고친 것 찾기', 'show', NULL, NULL, '통째로 지우지 않아요. 보관 기간은 아직 안 정했어요', NULL, '기간은 변호사 확인 전', '/audit', 220),
 ('access_log', '주민번호를 본 기록', '누가 언제 봤는지', '고객·직원', '함부로 보지 않았는지 확인', 'show', NULL, NULL, '2년은 남겨요(안전성 확보조치 기준 8조)', 'https://itwiki.kr/w/개인정보의 안전성 확보조치 기준', '', NULL, 230),
 ('chat_messages', '사내 채팅', '직원끼리 나눈 말과 파일', '채팅', '일 나누기', 'show', NULL, NULL, '보관 기간은 아직 안 정했어요', NULL, '대표가 정하기 전', NULL, 240),
 ('trash', '휴지통', '지운 줄의 내용', '휴지통', '되살리기', 'auto', 180, NULL, '180일이 지나면 저절로 비워요(전부터 있던 규칙)', NULL, '', '/trash', 250),
 ('sms', '은행 문자 기록', '입금 문자가 들어온 기록', '입금 확인', '문자 연결 확인', 'auto', 30, NULL, '30일이 지나면 저절로 지워요(전부터 있던 규칙)', NULL, '', NULL, 260)
ON CONFLICT (key) DO NOTHING;
INSERT INTO public.privacy_processors (name, work, data, place, keep_note, note, sort) VALUES
 ('전산을 올려 둔 회사(서버·자료 보관)', '전산 화면과 자료를 보관', '전산에 있는 모든 자료', '모름', '', '회사 이름과 나라를 계약에서 확인해 주세요', 10),
 ('AI 회사', '물어보기 답, 영수증·정산서·명판 읽기', '물어본 말, 올린 사진', '국외', '30일 뒤 지운다고 안내함(그 회사 안내문)', '계약과 안내문을 확인해 주세요', 20),
 ('구글(시트·휴대폰 알림)', '작업현황판·방문수리 시트 사본, 알림 보내기', '고객 이름·전화·주소, 알림 글', '국외', '', '', 30),
 ('지도·주소 찾기', '주소로 지도 자리 찾기', '고객 주소', '모름', '', '', 40),
 ('세무사 사무실', '세금 신고', '거래처·직원 자료', '국내', '', '맡긴 계약서가 있는지 확인해 주세요', 50),
 ('문자 전달 앱(회사 휴대폰)', '은행 문자를 전산으로 넘기기', '입금한 사람 이름', '회사 안', '', '', 60)
ON CONFLICT (name) DO NOTHING;

-- 지금 지워도 되는 것(정한 기간이 지난 것)만 돌려준다. ok = false 는 보이기만 하고 못 고른다
CREATE OR REPLACE FUNCTION public._privacy_rows(p_item text) RETURNS TABLE (id text, label text, sub text, at date, n bigint, ok boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _cut date := _t - coalesce((SELECT i.keep_days FROM public.privacy_items i WHERE i.key = p_item), 0);
BEGIN
  IF p_item = 'customer_resident' THEN RETURN QUERY
    SELECT p.customer_id::text, c.name || coalesce(' · ' || right(regexp_replace(c.phone, '\D', '', 'g'), 4), ''), coalesce('쓰는 까닭: ' || p.purpose, '쓰는 까닭을 안 적음'), (p.updated_at AT TIME ZONE 'Asia/Seoul')::date, 1::bigint, p.purpose IS NULL
      FROM public.customer_private p JOIN public.customers c ON c.id = p.customer_id WHERE p.resident_enc IS NOT NULL ORDER BY p.purpose IS NOT NULL, c.name;
  ELSIF p_item = 'quote_resident' THEN RETURN QUERY
    SELECT q.id::text, coalesce(q.customer_name, '이름 없음'), '견적서 ' || coalesce(q.quote_number, ''), q.quote_date, 1::bigint, true FROM public.quotes q WHERE nullif(btrim(coalesce(q.customer_ssn, '')), '') IS NOT NULL ORDER BY q.quote_date;
  ELSIF p_item = 'employee_resident' THEN RETURN QUERY
    SELECT p.employee_id::text, e.name, '퇴사 ' || e.resigned_at, e.resigned_at::date, 1::bigint, true FROM public.employee_private p JOIN public.employees e ON e.id = p.employee_id WHERE NOT e.is_active AND e.resigned_at::date < _cut ORDER BY e.resigned_at;
  ELSIF p_item = 'location_old' THEN RETURN QUERY
    SELECT coalesce(l.technician_name, '') || '|' || to_char(l.created_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM'), coalesce(l.technician_name, '이름 없음'), to_char(l.created_at AT TIME ZONE 'Asia/Seoul', 'YYYY"년" FMMM"월"'), min((l.created_at AT TIME ZONE 'Asia/Seoul')::date), count(*), true
      FROM public.technician_locations l WHERE (l.created_at AT TIME ZONE 'Asia/Seoul')::date < _cut GROUP BY 1, 2, 3 ORDER BY 4, 2;
  ELSIF p_item = 'location_attend' THEN RETURN QUERY
    SELECT r.employee_id || '|' || to_char(r.date, 'YYYY-MM'), coalesce(e.name, '이름 없음'), to_char(r.date, 'YYYY"년" FMMM"월"'), min(r.date), count(*), true FROM public.attendance_records r LEFT JOIN public.employees e ON e.id = r.employee_id
     WHERE r.date < _cut AND coalesce(r.latitude_in, r.longitude_in, r.latitude_out, r.longitude_out) IS NOT NULL GROUP BY 1, 2, 3 ORDER BY 4, 2;
  ELSIF p_item = 'location_live' THEN RETURN QUERY
    SELECT l.employee_id::text, coalesce(l.name, '이름 없음'), '마지막 위치', (l.updated_at AT TIME ZONE 'Asia/Seoul')::date, 1::bigint, true FROM public.staff_live_locations l
     WHERE coalesce(l.lat, l.lng) IS NOT NULL AND (NOT l.sharing OR l.share_until < now()) AND l.updated_at < now() - interval '1 day' ORDER BY l.name;
  ELSIF p_item = 'staff_docs' THEN RETURN QUERY
    SELECT d.id::text, d.title, k.title || coalesce(' · ' || (SELECT e.name FROM public.employees e WHERE e.id = d.employee_id), ''), public._doc_keep_until(d), 1::bigint, true FROM public.company_documents d JOIN public.doc_kinds k ON k.key = d.kind
     WHERE public._doc_level(d) = 'manage' AND NOT d.legal_hold AND public._doc_keep_until(d) <= _t ORDER BY 4;
  ELSIF p_item = 'signed_docs' THEN RETURN QUERY
    SELECT s.id::text, s.title || ' · ' || s.party_name, coalesce(s.doc_no, ''), z.u, 1::bigint, true FROM public.signed_docs s JOIN public.doc_templates t ON t.id = s.template_id
      CROSS JOIN LATERAL (SELECT public._keep_until(t.keep_from, t.keep_years, (s.signed_at AT TIME ZONE 'Asia/Seoul')::date, NULL, (SELECT e.resigned_at::date FROM public.employees e WHERE e.id = s.employee_id AND NOT e.is_active)) AS u) z
     WHERE s.status <> '작성 중' AND z.u <= _t ORDER BY z.u;
  ELSIF p_item = 'signed_drafts' THEN RETURN QUERY
    SELECT s.id::text, s.title || ' · ' || s.party_name, '서명 안 받음', (s.created_at AT TIME ZONE 'Asia/Seoul')::date, 1::bigint, true FROM public.signed_docs s WHERE s.status = '작성 중' AND (s.created_at AT TIME ZONE 'Asia/Seoul')::date < _cut ORDER BY s.created_at;
  ELSIF p_item = 'safety' THEN RETURN QUERY
    SELECT s.id::text, s.kind || ' · ' || s.topic, (SELECT count(*) FROM public.safety_attendees a WHERE a.session_id = s.id) || '명', s.held_on, 1::bigint, true FROM public.safety_sessions s WHERE s.held_on < _cut ORDER BY s.held_on;
  ELSIF p_item = 'fingerprint' THEN RETURN QUERY
    SELECT f.employee_name || '|' || to_char(f.work_date, 'YYYY'), f.employee_name, to_char(f.work_date, 'YYYY"년"'), min(f.work_date), count(*), true FROM public.fingerprint_days f
     WHERE f.work_date < _cut AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.is_active AND public._name_key(e.name) = public._name_key(f.employee_name))
       AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE NOT e.is_active AND (e.resigned_at IS NULL OR e.resigned_at::date >= _cut) AND public._name_key(e.name) = public._name_key(f.employee_name)) GROUP BY 1, 2, 3 ORDER BY 4, 2;
  ELSIF p_item = 'ai_chats' THEN RETURN QUERY
    SELECT c.id::text, coalesce(c.user_name, '이름 없음'), '질문 ' || (SELECT count(*) FROM public.ai_messages m WHERE m.chat_id = c.id AND m.role = 'user') || '개', (c.last_at AT TIME ZONE 'Asia/Seoul')::date, 1::bigint, true FROM public.ai_chats c WHERE (c.last_at AT TIME ZONE 'Asia/Seoul')::date < _cut ORDER BY c.last_at;
  ELSIF p_item = 'help_questions' THEN RETURN QUERY
    SELECT coalesce(h.user_name, '') || '|' || to_char(h.created_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM'), coalesce(h.user_name, '이름 없음'), to_char(h.created_at AT TIME ZONE 'Asia/Seoul', 'YYYY"년" FMMM"월"'), min((h.created_at AT TIME ZONE 'Asia/Seoul')::date), count(*), true
      FROM public.help_questions h WHERE (h.created_at AT TIME ZONE 'Asia/Seoul')::date < _cut GROUP BY 1, 2, 3 ORDER BY 4, 2;
  ELSIF p_item = 'orphan_files' THEN RETURN QUERY
    SELECT o.name, '파일', right(o.name, 12), (o.created_at AT TIME ZONE 'Asia/Seoul')::date, 1::bigint, true FROM storage.objects o WHERE o.bucket_id = 'company-docs' AND o.created_at < now() - interval '1 day' AND NOT EXISTS (SELECT 1 FROM public.doc_files f WHERE f.path = o.name) ORDER BY o.created_at;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.privacy_home() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n jsonb;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 볼 수 있어요'; END IF;
  SELECT jsonb_object_agg(z.k, jsonb_build_object('n', z.n, 'from', z.f)) INTO _n FROM (
    SELECT 'customer_resident' AS k, count(*) AS n, min(updated_at)::date AS f FROM public.customer_private WHERE resident_enc IS NOT NULL
    UNION ALL SELECT 'quote_resident', count(*), min(quote_date) FROM public.quotes WHERE nullif(btrim(coalesce(customer_ssn, '')), '') IS NOT NULL
    UNION ALL SELECT 'employee_resident', count(*), min(updated_at)::date FROM public.employee_private
    UNION ALL SELECT 'location_old', count(*), min(created_at)::date FROM public.technician_locations
    UNION ALL SELECT 'location_attend', count(*), min(date) FROM public.attendance_records WHERE coalesce(latitude_in, longitude_in, latitude_out, longitude_out) IS NOT NULL
    UNION ALL SELECT 'location_live', count(*), min(updated_at)::date FROM public.staff_live_locations WHERE coalesce(lat, lng) IS NOT NULL
    UNION ALL SELECT 'staff_docs', count(*), min(created_at)::date FROM public.company_documents
    UNION ALL SELECT 'signed_docs', count(*), min(signed_at)::date FROM public.signed_docs WHERE status <> '작성 중'
    UNION ALL SELECT 'signed_drafts', count(*), min(created_at)::date FROM public.signed_docs WHERE status = '작성 중'
    UNION ALL SELECT 'safety', count(*), min(held_on) FROM public.safety_sessions
    UNION ALL SELECT 'fingerprint', count(*), min(work_date) FROM public.fingerprint_days
    UNION ALL SELECT 'ai_chats', count(*), min(created_at)::date FROM public.ai_chats
    UNION ALL SELECT 'help_questions', count(*), min(created_at)::date FROM public.help_questions
    UNION ALL SELECT 'orphan_files', count(*), min(o.created_at)::date FROM storage.objects o WHERE o.bucket_id = 'company-docs' AND NOT EXISTS (SELECT 1 FROM public.doc_files d WHERE d.path = o.name)
    UNION ALL SELECT 'customers', count(*), min(created_at)::date FROM public.customers WHERE coalesce(account_kind, '') <> 'walkin'
    UNION ALL SELECT 'employees', count(*), min(created_at)::date FROM public.employees
    UNION ALL SELECT 'audit', count(*), min(at)::date FROM public.audit_log
    UNION ALL SELECT 'access_log', (SELECT count(*) FROM public.customer_private_access_log) + (SELECT count(*) FROM public.employee_private_access_log), least((SELECT min(at) FROM public.customer_private_access_log), (SELECT min(at) FROM public.employee_private_access_log))::date
    UNION ALL SELECT 'chat_messages', count(*), min(created_at)::date FROM public.chat_messages
    UNION ALL SELECT 'trash', count(*), min(deleted_at)::date FROM public.deleted_rows
    UNION ALL SELECT 'sms', count(*), min(received_at)::date FROM public.deposit_sms_inbox) z;
  RETURN jsonb_build_object('today', (now() AT TIME ZONE 'Asia/Seoul')::date,
    'items', (SELECT jsonb_agg(to_jsonb(i) || coalesce(_n->i.key, '{}'::jsonb) || jsonb_build_object('past', CASE WHEN i.action = 'pick' THEN (SELECT coalesce(sum(r.n), 0) FROM public._privacy_rows(i.key) r WHERE r.ok) END) ORDER BY i.sort) FROM public.privacy_items i),
    'runs', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'removed', r.removed, 'reason', r.reason, 'detail', r.detail, 'by', r.actor_name, 'at', r.at) ORDER BY r.id DESC), '[]'::jsonb) FROM (SELECT * FROM public.privacy_runs ORDER BY id DESC LIMIT 100) r),
    'processors', (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.sort, p.name), '[]'::jsonb) FROM public.privacy_processors p WHERE p.is_active),
    -- 동의서 없이 쓰고 있는 사람
    'no_consent', jsonb_build_object(
      'finger', (SELECT count(*) FROM public.employees e WHERE e.is_active AND NOT public._has_paper(e.id, 'consent_finger') AND EXISTS (SELECT 1 FROM public.fingerprint_days f WHERE f.work_date > current_date - 60 AND cardinality(f.stamps) > 0 AND public._name_key(f.employee_name) = public._name_key(e.name))),
      'location', (SELECT count(*) FROM public.employees e WHERE e.is_active AND NOT public._has_paper(e.id, 'consent_location') AND EXISTS (SELECT 1 FROM public.staff_live_locations l WHERE l.employee_id = e.id))));
END $$;
CREATE OR REPLACE FUNCTION public.privacy_list(p_item text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 볼 수 있어요'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) FROM (SELECT * FROM public._privacy_rows(p_item) LIMIT 1000) r);
END $$;

CREATE OR REPLACE FUNCTION public.privacy_purge(p_item text, p_ids text[], p_count int, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.privacy_items; _ids text[]; _n bigint := 0; _paths text[] := '{}'; _more text[]; _x text; _detail text; _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 지울 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('privacy_purge'));
  SELECT * INTO _i FROM public.privacy_items WHERE key = p_item AND action = 'pick';
  IF _i.key IS NULL THEN RAISE EXCEPTION '여기서는 지울 수 없는 자료예요'; END IF;
  IF coalesce(cardinality(p_ids), 0) = 0 THEN RAISE EXCEPTION '지울 것을 골라 주세요'; END IF;
  IF cardinality(p_ids) > 500 THEN RAISE EXCEPTION '한 번에 500개까지만 지울 수 있어요'; END IF;
  IF p_count IS DISTINCT FROM cardinality(p_ids) THEN RAISE EXCEPTION '적은 개수가 고른 개수와 달라요'; END IF;
  IF coalesce(length(btrim(p_reason)), 0) < 2 THEN RAISE EXCEPTION '왜 지우는지 적어 주세요'; END IF;
  PERFORM public._doc_no_resident(p_reason);
  -- 화면을 연 뒤 달라졌을 수 있으니 지금도 지워도 되는 것만 남긴다
  SELECT array_agg(r.id), coalesce(sum(r.n), 0), min(r.at) || ' ~ ' || max(r.at) INTO _ids, _n, _detail FROM public._privacy_rows(p_item) r WHERE r.ok AND r.id = ANY (p_ids);
  IF coalesce(cardinality(_ids), 0) = 0 THEN RAISE EXCEPTION '지금은 지울 수 있는 것이 없어요. 다시 열어 주세요'; END IF;
  -- 휴지통에 남으면 지운 것이 아니다
  PERFORM set_config('app.trash_skip', 'on', true);
  CASE p_item
    WHEN 'customer_resident' THEN
      DELETE FROM public.customer_private p WHERE p.customer_id::text = ANY (_ids);
      INSERT INTO public.customer_private_access_log (customer_id, action, user_id) SELECT x::uuid, 'clear', auth.uid() FROM unnest(_ids) x;
    WHEN 'quote_resident' THEN UPDATE public.quotes q SET customer_ssn = NULL WHERE q.id::text = ANY (_ids);
    WHEN 'employee_resident' THEN
      DELETE FROM public.employee_private p WHERE p.employee_id::text = ANY (_ids);
      INSERT INTO public.employee_private_access_log (employee_id, action, user_id) SELECT x::uuid, 'clear', auth.uid() FROM unnest(_ids) x;
    WHEN 'location_old' THEN DELETE FROM public.technician_locations l WHERE (l.created_at AT TIME ZONE 'Asia/Seoul')::date < _t - _i.keep_days AND coalesce(l.technician_name, '') || '|' || to_char(l.created_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM') = ANY (_ids);
    WHEN 'location_attend' THEN UPDATE public.attendance_records r SET latitude_in = NULL, longitude_in = NULL, latitude_out = NULL, longitude_out = NULL WHERE r.date < _t - _i.keep_days AND r.employee_id || '|' || to_char(r.date, 'YYYY-MM') = ANY (_ids);
    WHEN 'location_live' THEN UPDATE public.staff_live_locations l SET lat = NULL, lng = NULL, accuracy = NULL WHERE l.employee_id::text = ANY (_ids);
    WHEN 'staff_docs' THEN FOREACH _x IN ARRAY _ids LOOP _paths := _paths || public._doc_destroy(_x::uuid, p_reason); END LOOP;
    WHEN 'signed_docs', 'signed_drafts' THEN
      WITH f AS (DELETE FROM public.doc_files f WHERE f.owner_type = 'signed' AND f.owner_id::text = ANY (_ids) RETURNING f.path) SELECT coalesce(array_agg(f.path), '{}') INTO _more FROM f;
      _paths := _paths || _more;
      PERFORM set_config('app.doc_purge', 'on', true);
      DELETE FROM public.signed_docs s WHERE s.id::text = ANY (_ids);
      PERFORM set_config('app.doc_purge', '', true);
    WHEN 'safety' THEN DELETE FROM public.safety_sessions s WHERE s.id::text = ANY (_ids);
    WHEN 'fingerprint' THEN DELETE FROM public.fingerprint_days f WHERE f.work_date < _t - _i.keep_days AND f.employee_name || '|' || to_char(f.work_date, 'YYYY') = ANY (_ids);
    WHEN 'ai_chats' THEN DELETE FROM public.ai_chats c WHERE c.id::text = ANY (_ids);
    WHEN 'help_questions' THEN DELETE FROM public.help_questions h WHERE (h.created_at AT TIME ZONE 'Asia/Seoul')::date < _t - _i.keep_days AND coalesce(h.user_name, '') || '|' || to_char(h.created_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM') = ANY (_ids);
    WHEN 'orphan_files' THEN _paths := _ids;                -- 파일은 화면이 보관함에서 지운다
  END CASE;
  PERFORM set_config('app.trash_skip', '', true);
  INSERT INTO public.privacy_runs (item, title, picked, removed, reason, detail, actor, actor_name) VALUES (p_item, _i.title, cardinality(p_ids), _n, left(btrim(p_reason), 200), _detail, auth.uid(), public._actor_name(auth.uid()));
  RETURN jsonb_build_object('removed', _n, 'skipped', cardinality(p_ids) - cardinality(_ids), 'paths', to_jsonb(_paths));
END $$;

CREATE OR REPLACE FUNCTION public.set_privacy_item(p_key text, p_days int, p_by text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.privacy_items;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 정할 수 있어요'; END IF;
  SELECT * INTO _i FROM public.privacy_items WHERE key = p_key AND action = 'pick' AND keep_days IS NOT NULL FOR UPDATE;
  IF _i.key IS NULL THEN RAISE EXCEPTION '기간을 정할 수 없는 자료예요'; END IF;
  IF p_days IS NULL OR p_days > 7300 THEN RAISE EXCEPTION '며칠인지 다시 적어 주세요'; END IF;
  IF p_days < _i.min_days THEN RAISE EXCEPTION '%일보다 짧게는 정할 수 없어요', _i.min_days; END IF;
  IF coalesce(length(btrim(p_by)), 0) < 2 THEN RAISE EXCEPTION '누가 정했는지 적어 주세요'; END IF;
  UPDATE public.privacy_items SET keep_days = p_days, decided_by = left(btrim(p_by), 40), decided_on = (now() AT TIME ZONE 'Asia/Seoul')::date WHERE key = p_key RETURNING * INTO _i;
  PERFORM public._doc_log_add('privacy', NULL, _i.title, '보관 기간 정함', p_days || '일');
  RETURN to_jsonb(_i);
END $$;
CREATE OR REPLACE FUNCTION public.set_resident_purpose(p_customer uuid, p_purpose text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 적을 수 있어요'; END IF;
  PERFORM public._doc_no_resident(p_purpose);
  UPDATE public.customer_private SET purpose = nullif(left(btrim(coalesce(p_purpose, '')), 60), ''), purpose_by_name = public._actor_name(auth.uid()), purpose_on = (now() AT TIME ZONE 'Asia/Seoul')::date WHERE customer_id = p_customer;
  IF NOT FOUND THEN RAISE EXCEPTION '저장된 번호가 없어요'; END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
CREATE OR REPLACE FUNCTION public.save_privacy_processor(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid := nullif(p->>'id', '')::uuid;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 고칠 수 있어요'; END IF;
  IF _id IS NULL THEN RAISE EXCEPTION '번호가 없어요'; END IF;
  PERFORM public._doc_no_resident(p->>'name', p->>'note');
  IF coalesce(length(btrim(p->>'name')), 0) < 2 OR nullif(btrim(coalesce(p->>'work', '')), '') IS NULL OR nullif(btrim(coalesce(p->>'data', '')), '') IS NULL THEN RAISE EXCEPTION '맡긴 곳, 맡긴 일, 넘어가는 자료를 적어 주세요'; END IF;
  INSERT INTO public.privacy_processors AS x (id, name, work, data, place, keep_note, contract, checked_on, checked_by_name, note, is_active)
  VALUES (_id, btrim(p->>'name'), left(p->>'work', 200), left(p->>'data', 200), coalesce(nullif(p->>'place', ''), '모름'), left(coalesce(p->>'keep_note', ''), 200), (p->>'contract')::boolean, (now() AT TIME ZONE 'Asia/Seoul')::date, public._actor_name(auth.uid()), nullif(left(p->>'note', 300), ''), coalesce((p->>'is_active')::boolean, true))
  ON CONFLICT (id) DO UPDATE SET name = excluded.name, work = excluded.work, data = excluded.data, place = excluded.place, keep_note = excluded.keep_note, contract = excluded.contract, checked_on = excluded.checked_on, checked_by_name = excluded.checked_by_name, note = excluded.note, is_active = excluded.is_active;
  PERFORM public._doc_log_add('privacy', _id, btrim(p->>'name'), '맡긴 곳 적음');
  RETURN jsonb_build_object('id', _id);
END $$;
DO $$
DECLARE f text;
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public._privacy_rows(text) FROM PUBLIC, anon, authenticated';
  FOREACH f IN ARRAY ARRAY['privacy_home()', 'privacy_list(text)', 'privacy_purge(text,text[],int,text)', 'set_privacy_item(text,int,text)', 'set_resident_purpose(uuid,text)', 'save_privacy_processor(jsonb)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated';
  END LOOP;
END $$;
