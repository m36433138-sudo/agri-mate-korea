-- 보안 정리: 실행 권한 좁히기, 바깥(로그인 전) 권한 걷기, 대화방·알림 기기·저장 공간 규칙 다듬기.
-- 자료는 바꾸지 않는다. 여러 번 돌려도 같은 결과다.

-- ───────── 1. 도면 부품 찾기: 글을 이어 붙이지 않는 고정 SQL (운영에 먼저 들어간 것과 같은 본문) ─────────
CREATE OR REPLACE FUNCTION public.ask_diagram_parts(p_q text, p_model text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public SET plan_cache_mode = 'force_custom_plan' AS $$
DECLARE
  _no jsonb := public._ask_denied('view_diagrams'); _model text := public.norm_model(p_model); _models text[]; _words text[]; _codes text[] := '{}'; _names text[] := '{}'; _x text; _out jsonb;
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  IF _model IS NOT NULL THEN
    SELECT array_agg(model_name) INTO _models FROM (SELECT DISTINCT d.model_name FROM diagrams d WHERE d.kind = 'diagram' AND norm_model(d.model_name) LIKE '%' || _model || '%' LIMIT 40) x;
    IF _models IS NULL THEN
      RETURN jsonb_build_object('total', 0, 'rows', '[]'::jsonb, 'no_model', true, 'near', (SELECT coalesce(jsonb_agg(model_name), '[]'::jsonb)
        FROM (SELECT DISTINCT d.model_name FROM diagrams d WHERE d.kind = 'diagram' AND norm_model(d.model_name) LIKE '%' || left(_model, 4) || '%' LIMIT 15) x));
    END IF;
  END IF;
  SELECT array_agg(w) INTO _words FROM (SELECT w FROM regexp_split_to_table(btrim(left(coalesce(p_q, ''), 80)), '\s+') w WHERE w ~ '[0-9A-Za-z가-힣]' LIMIT 5) y;
  IF _words IS NULL THEN RETURN jsonb_build_object('total', 0, 'rows', '[]'::jsonb); END IF;
  -- 찾는 말은 값으로만 넣는다. force_custom_plan 이라 글자 찾기 색인을 그대로 탄다
  FOREACH _x IN ARRAY _words LOOP
    _codes := array_append(_codes, '%' || upper(regexp_replace(_x, '[^0-9A-Za-z가-힣]', '', 'g')) || '%');
    _names := array_append(_names, '%' || replace(replace(replace(_x, '\', ''), '%', ''), '_', '\_') || '%');
  END LOOP;
    WITH hit AS (
      SELECT h.part_code, h.part_name, h.callout_no, d.id, d.title, d.model_name FROM public.diagram_hotspots h JOIN public.diagrams d ON d.id = h.diagram_id AND d.kind = 'diagram'
       WHERE h.part_code <> '' AND (_models IS NULL OR d.model_name = ANY (_models))
         AND (_codes[1] IS NULL OR upper(regexp_replace(h.part_code, '[^0-9A-Za-z가-힣]', '', 'g')) LIKE _codes[1] OR h.part_name ILIKE _names[1])
         AND (_codes[2] IS NULL OR upper(regexp_replace(h.part_code, '[^0-9A-Za-z가-힣]', '', 'g')) LIKE _codes[2] OR h.part_name ILIKE _names[2])
         AND (_codes[3] IS NULL OR upper(regexp_replace(h.part_code, '[^0-9A-Za-z가-힣]', '', 'g')) LIKE _codes[3] OR h.part_name ILIKE _names[3])
         AND (_codes[4] IS NULL OR upper(regexp_replace(h.part_code, '[^0-9A-Za-z가-힣]', '', 'g')) LIKE _codes[4] OR h.part_name ILIKE _names[4])
         AND (_codes[5] IS NULL OR upper(regexp_replace(h.part_code, '[^0-9A-Za-z가-힣]', '', 'g')) LIKE _codes[5] OR h.part_name ILIKE _names[5])
       LIMIT 3000
    ), one AS (SELECT part_code, max(part_name) AS name, count(DISTINCT id) AS sheets, count(DISTINCT model_name) AS models FROM hit GROUP BY 1),
    top AS (SELECT * FROM one ORDER BY sheets DESC, part_code LIMIT 15)
    SELECT jsonb_build_object('total', (SELECT count(*) FROM one), 'rows', coalesce(jsonb_agg(jsonb_build_object('code', t.part_code, 'name', t.name, 'sheet_count', t.sheets,
        'sheets', (SELECT jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'model', x.model_name, 'no', x.callout_no)) FROM (SELECT DISTINCT ON (h.id) h.* FROM hit h WHERE h.part_code = t.part_code ORDER BY h.id LIMIT 3) x),
        'stock', (SELECT jsonb_agg(jsonb_build_object('branch', i.branch, 'qty', coalesce(i.quantity, 0), 'loc', nullif(concat_ws(' ', nullif(i.location_main, ''), nullif(i.location_sub, '')), '')) ORDER BY i.branch) FROM public.inventory i WHERE i.part_code = t.part_code)
      ) ORDER BY t.sheets DESC, t.part_code), '[]'::jsonb)) INTO _out FROM top t;
  RETURN _out;
END $$;

REVOKE ALL ON FUNCTION public.ask_diagram_parts(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ask_diagram_parts(text, text) TO authenticated, service_role;

-- ───────── 2. 이름으로 부르는 일은 아무도 직접 못 부르는 안쪽 함수로 ─────────
-- 화면이 부르는 함수에는 EXECUTE 를 두지 않는다. 안쪽 함수는 권한을 아무에게도 주지 않고, 부를 수 있는 이름도 스스로 확인한다.

-- 순서대로 하기의 「지금 할 것」. 새 흐름을 더하는 방법은 그대로다: flow_kinds 한 줄 + _flow_suggest_<key>()
CREATE OR REPLACE FUNCTION public._flow_suggest(p_flow text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r jsonb;
BEGIN
  IF p_flow !~ '^[a-z0-9_]+$' OR NOT EXISTS (SELECT 1 FROM public.flow_kinds k WHERE k.key = p_flow) THEN RAISE EXCEPTION '없는 흐름이에요'; END IF;
  EXECUTE format('SELECT public.%I()', '_flow_suggest_' || p_flow) INTO _r;
  RETURN _r;
END $$;

-- 휴지통에서 한 줄 되살리기. 어느 표를 되살릴지는 restore_deleted 가 이미 가렸다. 오류(이어진 자료 없음, 같은 값 있음)는 그대로 올라간다
CREATE OR REPLACE FUNCTION public._restore_row(p_table text, p_data jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _cols text; _rel oid;
BEGIN
  SELECT c.oid INTO _rel FROM pg_catalog.pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = p_table AND c.relkind IN ('r', 'p');
  IF _rel IS NULL THEN RAISE EXCEPTION '되살릴 수 없는 자료예요'; END IF;
  SELECT string_agg(quote_ident(a.attname), ',' ORDER BY a.attnum) INTO _cols
    FROM pg_catalog.pg_attribute a
   WHERE a.attrelid = _rel AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attidentity = '' AND p_data ? a.attname;
  EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)', p_table, _cols, _cols, p_table) USING p_data;
END $$;

-- 경영 현황의 월급 합계 (급여 꾸러미가 있을 때만, 5명이 넘는 달만)
CREATE OR REPLACE FUNCTION public._mg_payroll(p_from date, p_to date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _x jsonb;
BEGIN
  IF to_regprocedure('public.payroll_totals(date, date)') IS NULL THEN RETURN NULL; END IF;
  EXECUTE 'SELECT jsonb_build_object(''month'', z.m, ''people'', z.h, ''amt'', z.a) FROM (SELECT pay_month AS m, sum(headcount)::int AS h, sum(gross + co_insurance)::bigint AS a FROM public.payroll_totals($1, $2) GROUP BY 1 ORDER BY 1 DESC LIMIT 1) z WHERE z.h >= 5'
    INTO _x USING p_from, p_to;
  RETURN _x;
END $$;
-- 통장에서 월급 줄을 볼 수 있는 사람. 급여(0147~0149)가 들어왔으니 이어 붙이지 않고 바로 묻는다 (0146 은 급여보다 먼저 들어가 이름으로 불렀다)
CREATE OR REPLACE FUNCTION public._bank_sees_payroll() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND public._can_view_payroll()
$$;
REVOKE ALL ON FUNCTION public._flow_suggest(text), public._restore_row(text, jsonb), public._mg_payroll(date, date) FROM PUBLIC, anon, authenticated;

-- 화면이 부르는 세 함수는 지금 본문에서 그 줄만 바꾼다 (앞 번호에서 본문이 달라졌어도 다른 줄은 건드리지 않는다)
DO $patch$
DECLARE _d text; _o text;
BEGIN
  _d := pg_get_functiondef('public.flow_board()'::regprocedure);
  _o := regexp_replace(_d, 'EXECUTE format\(''SELECT public\.%I\(\)'', ''_flow_suggest_'' \|\| _k\.key\) INTO _sug;', '_sug := public._flow_suggest(_k.key);');
  IF _o <> _d THEN EXECUTE _o; END IF;

  _d := pg_get_functiondef('public.restore_deleted(bigint)'::regprocedure);
  _o := regexp_replace(_d, 'SELECT string_agg\(quote_ident\(a\.attname\).*?USING r\.data;', 'PERFORM public._restore_row(r.table_name, r.data);');
  IF _o <> _d THEN EXECUTE _o; END IF;

  _d := pg_get_functiondef('public.management_overview()'::regprocedure);
  _o := regexp_replace(_d, 'EXECUTE ''SELECT jsonb_build_object\(''''month''''.*?INTO _x USING (\(_m0 - interval ''2 months''\)::date), _m1;', '_x := public._mg_payroll(\1, _m1);');
  IF _o <> _d THEN EXECUTE _o; END IF;
END $patch$;

-- ───────── 3. 권한 판단 ─────────
-- 퇴사 처리한 계정, 직원이 아니게 된 계정은 예전에 켜 둔 권한이 남아 있어도 쓰지 못한다
CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.employee_permissions ep
    WHERE ep.permission_key = _permission
      AND ep.is_allowed = true
      AND (
        ep.employee_id = _user_id
        OR ep.employee_id IN (SELECT e.id FROM public.employees e WHERE e.user_id = _user_id)
      )
  )
  AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = _user_id AND ur.role IN ('admin', 'employee'))
  AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.user_id = _user_id AND e.is_active = false)
$$;
CREATE OR REPLACE FUNCTION public.can_view_price_book() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.price_book_viewers v WHERE v.user_id = auth.uid())
     AND public.is_staff(auth.uid())
     AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.user_id = auth.uid() AND e.is_active = false)
$$;

-- ───────── 4. 사내 대화방: 들어 있는 방의 글과 파일만 ─────────
-- 내 참여 줄에서 바꿀 수 있는 것은 「어디까지 읽었나」뿐
REVOKE UPDATE ON public.chat_room_members FROM authenticated;
GRANT UPDATE (last_read_at) ON public.chat_room_members TO authenticated;
-- 방 정보는 화면이 고치지 않는다 (마지막 글 시각은 트리거가 적는다). 이름과 이어 둔 고객·기계만 남긴다
REVOKE UPDATE ON public.chat_rooms FROM authenticated;
GRANT UPDATE (name, related_customer_id, related_machine_id) ON public.chat_rooms TO authenticated;
DO $chat$
DECLARE _p record;
BEGIN
  FOR _p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_messages' AND cmd = 'UPDATE' LOOP
    EXECUTE format('DROP POLICY %I ON public.chat_messages', _p.policyname);
  END LOOP;
  FOR _p IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND cmd IN ('SELECT', 'INSERT') AND coalesce(qual, with_check) LIKE '%chat-files%' LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', _p.policyname);
  END LOOP;
END $chat$;
CREATE POLICY "Own messages in own rooms can be edited" ON public.chat_messages FOR UPDATE TO authenticated
  USING (sender_id = (SELECT auth.uid()) AND public.is_staff((SELECT auth.uid())) AND public.is_chat_room_member(room_id, (SELECT auth.uid())))
  WITH CHECK (sender_id = (SELECT auth.uid()) AND public.is_chat_room_member(room_id, (SELECT auth.uid())));

-- 파일 자리는 「방 번호/파일」. 방 번호가 아닌 옛 자리는 올린 사람과 그 글이 있는 방 사람만
CREATE OR REPLACE FUNCTION public._can_open_chat_file(p_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_staff(auth.uid()) AND (
    public.is_chat_room_member(CASE WHEN split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN split_part(p_name, '/', 1)::uuid END, auth.uid())
    OR EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.file_path = p_name AND public.is_chat_room_member(m.room_id, auth.uid())))
$$;
REVOKE ALL ON FUNCTION public._can_open_chat_file(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_open_chat_file(text) TO authenticated, service_role;
CREATE POLICY "Chat files for room members" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'chat-files' AND (owner = (SELECT auth.uid()) OR public._can_open_chat_file(name)));
CREATE POLICY "Chat files go into own rooms" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'chat-files' AND owner = (SELECT auth.uid()) AND public._can_open_chat_file(name));

-- ───────── 5. 알림 기기: 진짜 알림 서버 주소만, 고칠 수 있는 것은 받을 종류만 ─────────
CREATE OR REPLACE FUNCTION public._push_endpoint_ok(p_endpoint text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT length(coalesce(p_endpoint, '')) <= 1000
     AND coalesce(p_endpoint, '') ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com)/'
$$;
REVOKE ALL ON FUNCTION public._push_endpoint_ok(text) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.register_push_subscription(_endpoint text, _p256dh text, _auth text, _user_agent text DEFAULT NULL, _topics text[] DEFAULT NULL)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.is_staff(_uid) THEN
    RAISE EXCEPTION '직원만 알림을 켤 수 있어요';
  END IF;
  IF NOT public._push_endpoint_ok(_endpoint) OR coalesce(_p256dh, '') = '' OR coalesce(_auth, '') = '' OR length(_p256dh) > 200 OR length(_auth) > 100 THEN
    RAISE EXCEPTION '알림 구독 정보가 올바르지 않아요';
  END IF;
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, topics, kind)
  VALUES (_uid, _endpoint, _p256dh, _auth, left(_user_agent, 300), coalesce(_topics, ARRAY['onsite','chat','deposit','general','repair']), 'web')
  ON CONFLICT (endpoint) DO UPDATE SET user_id = _uid, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
    user_agent = EXCLUDED.user_agent, topics = coalesce(_topics, public.push_subscriptions.topics), fail_count = 0
  RETURNING id INTO _id;
  RETURN _id;
END $$;
REVOKE UPDATE ON public.push_subscriptions FROM authenticated;
GRANT UPDATE (topics) ON public.push_subscriptions TO authenticated;

-- ───────── 6. 저장 공간: 한 파일 크기와 종류 (이미 정해 둔 것은 그대로) ─────────
UPDATE storage.buckets b SET
  file_size_limit = coalesce(b.file_size_limit, v.mb * 1024 * 1024),
  allowed_mime_types = coalesce(b.allowed_mime_types, v.mimes)
 FROM (VALUES
  ('machine-photos', 20, ARRAY['image/*']), ('part-photos', 20, ARRAY['image/*']), ('blade-photos', 20, ARRAY['image/*']), ('error-code-photos', 20, ARRAY['image/*']),
  ('product-images', 20, ARRAY['image/jpeg', 'image/png', 'image/webp']), ('diagram-images', 30, ARRAY['image/*']),
  ('receipts', 20, ARRAY['image/*', 'application/pdf']), ('settlements', 20, ARRAY['image/*', 'application/pdf']),
  ('knowledge-docs', 50, ARRAY['image/*', 'application/pdf']),
  ('insurance-photos', 50, NULL), ('chat-files', 50, NULL)
 ) AS v(id, mb, mimes)
 WHERE b.id = v.id AND (b.file_size_limit IS NULL OR (b.allowed_mime_types IS NULL AND v.mimes IS NOT NULL));

-- ───────── 7. 검색 자리 고정 ─────────
ALTER FUNCTION public._inv_kind(text) SET search_path = '';
ALTER FUNCTION public._inv_group(text, text) SET search_path = '';

-- ───────── 8. 실행 권한과 표 권한 (이 파일보다 앞에서 만든 것 모두) ─────────
-- 로그인 전(anon)에는 함수도 표도 쓸 일이 없다. 트리거 함수는 누구도 직접 부르지 않는다(트리거는 권한 없이도 돈다).
DO $grants$
DECLARE _f record;
BEGIN
  FOR _f IN
    SELECT p.oid::regprocedure AS sig, p.prorettype = 'trigger'::regtype AS trg,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth, has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
       AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR (p.prorettype = 'trigger'::regtype AND has_function_privilege('authenticated', p.oid, 'EXECUTE')))
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', _f.sig);
    IF _f.trg THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', _f.sig);
    ELSIF _f.auth THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', _f.sig); END IF;
    IF _f.svc THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', _f.sig); END IF;
  END LOOP;
END $grants$;
-- 어느 화면도 부르지 않는 함수 (다른 사람의 계정 종류·지점을 묻거나, 다른 함수로 바뀐 것)
REVOKE EXECUTE ON FUNCTION public.get_user_role(uuid), public.current_employee_branch(uuid), public.mount_stock_attachment(uuid, uuid), public.unmount_stock_attachment(uuid) FROM authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
-- TRUNCATE 는 줄마다 보는 규칙(RLS)을 지나친다. 화면은 쓰지 않는다
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLES FROM authenticated;
