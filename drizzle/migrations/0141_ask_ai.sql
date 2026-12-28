-- 0141 물어보기: 대화 저장(ai_chats, ai_messages)과 AI가 자료를 찾는 함수(ask_*).
--
-- 대화: 본인만 읽고 이름 바꾸고 지운다. 관리자는 읽기만 한다. 글은 서버 함수(service_role)만 넣는다.
-- 찾기: AI는 표를 직접 읽지 못하고 ask_* 함수로만 찾는다. 모두 물어본 사람의 로그인으로 돌고(SECURITY INVOKER, 도면 찾기 하나만 예외),
--   화면을 볼 권한이 없으면 {"denied": 권한 이름} 만 준다. 전화는 가운데를 가리고, 주소는 읍·면까지만 준다.
--   매입가는 매입 조회 권한이 있을 때만 나가고, 공급가·원가표·급여·주민등록번호·계좌번호를 읽는 함수는 없다.

-- ───────── 1. 대화 ─────────

CREATE TABLE IF NOT EXISTS public.ai_chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_name text,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_chats_title_len CHECK (char_length(btrim(title)) BETWEEN 1 AND 80)
);
CREATE INDEX IF NOT EXISTS ai_chats_user_idx ON public.ai_chats (user_id, last_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES public.ai_chats(id) ON DELETE CASCADE,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  role text NOT NULL,
  content text NOT NULL DEFAULT '',
  -- running 답하는 중 · done 끝 · stopped 직원이 멈춤 · error 실패
  status text NOT NULL DEFAULT 'done',
  -- 답: sources(누를 수 있는 근거), steps(찾아본 것), careful, degraded, error · 질문: photos(작은 그림), route, screen, problems
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  helpful boolean,
  -- 다시 물어 새 답으로 바뀐 옛 답 (화면에는 안 보이고 관리자만 본다)
  replaced boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CONSTRAINT ai_messages_role CHECK (role IN ('user', 'assistant')),
  CONSTRAINT ai_messages_status CHECK (status IN ('running', 'done', 'stopped', 'error')),
  CONSTRAINT ai_messages_len CHECK (char_length(content) <= 20000)
);
CREATE INDEX IF NOT EXISTS ai_messages_chat_idx ON public.ai_messages (chat_id, seq);
CREATE INDEX IF NOT EXISTS ai_messages_recent_idx ON public.ai_messages (created_at DESC) WHERE role = 'assistant';

ALTER TABLE public.ai_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ai_chats, public.ai_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.ai_chats TO authenticated;
GRANT UPDATE (title) ON public.ai_chats TO authenticated;
GRANT SELECT ON public.ai_messages TO authenticated;
GRANT UPDATE (helpful) ON public.ai_messages TO authenticated;
GRANT ALL ON public.ai_chats, public.ai_messages TO service_role;

DROP POLICY IF EXISTS "본인과 관리자 읽기" ON public.ai_chats;
CREATE POLICY "본인과 관리자 읽기" ON public.ai_chats FOR SELECT TO authenticated
  USING ((user_id = (SELECT auth.uid()) AND (SELECT public.is_staff((SELECT auth.uid())))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
DROP POLICY IF EXISTS "본인 이름 바꾸기" ON public.ai_chats;
CREATE POLICY "본인 이름 바꾸기" ON public.ai_chats FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.is_staff((SELECT auth.uid()))))
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "본인 지우기" ON public.ai_chats;
CREATE POLICY "본인 지우기" ON public.ai_chats FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.is_staff((SELECT auth.uid()))));

-- 대화를 볼 수 있는 사람만 그 안의 글을 본다 (안쪽 찾기에도 위 규칙이 걸린다)
DROP POLICY IF EXISTS "대화를 보는 사람 읽기" ON public.ai_messages;
CREATE POLICY "대화를 보는 사람 읽기" ON public.ai_messages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.ai_chats c WHERE c.id = chat_id));
DROP POLICY IF EXISTS "본인 답에 표시" ON public.ai_messages;
CREATE POLICY "본인 답에 표시" ON public.ai_messages FOR UPDATE TO authenticated
  USING (role = 'assistant' AND EXISTS (SELECT 1 FROM public.ai_chats c WHERE c.id = chat_id AND c.user_id = (SELECT auth.uid())))
  WITH CHECK (role = 'assistant');

-- 질문을 적고 답 자리를 만든다. p_key = 화면이 정한 질문 번호: 같은 질문이 두 번 와도 한 번만 적힌다.
-- p_retry = 다시 물을 답: 옛 답은 replaced 로 남기고 새 답 자리를 만든다.
CREATE OR REPLACE FUNCTION public.ask_begin(p_user uuid, p_chat uuid, p_key uuid, p_question text, p_meta jsonb DEFAULT '{}'::jsonb, p_retry uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _q text := left(btrim(coalesce(p_question, '')), 4000);
  _chat public.ai_chats;
  _ask public.ai_messages;
  _answer uuid;
  _new boolean := false;
BEGIN
  IF p_user IS NULL OR NOT public.is_staff(p_user) THEN RAISE EXCEPTION '직원만 쓸 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ask|' || p_user::text));

  IF p_retry IS NOT NULL THEN
    SELECT c.* INTO _chat FROM public.ai_messages m JOIN public.ai_chats c ON c.id = m.chat_id
     WHERE m.id = p_retry AND m.role = 'assistant' AND c.user_id = p_user;
    IF _chat.id IS NULL THEN RAISE EXCEPTION '다시 물을 답을 찾지 못했어요'; END IF;
    SELECT m.* INTO _ask FROM public.ai_messages m
     WHERE m.chat_id = _chat.id AND m.role = 'user' AND m.seq < (SELECT seq FROM public.ai_messages WHERE id = p_retry) ORDER BY m.seq DESC LIMIT 1;
    -- 이미 새 답이 있으면 (두 번 누름) 그 답을 준다
    SELECT m.id INTO _answer FROM public.ai_messages m WHERE m.chat_id = _chat.id AND m.role = 'assistant' AND m.status = 'running' AND NOT m.replaced
       AND m.seq > _ask.seq AND m.id <> p_retry AND m.created_at > now() - interval '3 minutes' LIMIT 1;
    IF _answer IS NOT NULL THEN RETURN jsonb_build_object('dup', true, 'chat', _chat.id, 'answer', _answer); END IF;
    UPDATE public.ai_messages SET replaced = true WHERE chat_id = _chat.id AND role = 'assistant' AND seq > _ask.seq AND NOT replaced;
  ELSE
    IF _q = '' THEN RAISE EXCEPTION '물어볼 말이 비어 있어요'; END IF;
    IF p_key IS NOT NULL THEN
      SELECT m.* INTO _ask FROM public.ai_messages m JOIN public.ai_chats c ON c.id = m.chat_id WHERE m.id = p_key AND c.user_id = p_user;
      IF _ask.id IS NOT NULL THEN
        SELECT m.id INTO _answer FROM public.ai_messages m WHERE m.chat_id = _ask.chat_id AND m.role = 'assistant' AND m.seq > _ask.seq AND NOT m.replaced ORDER BY m.seq LIMIT 1;
        RETURN jsonb_build_object('dup', true, 'chat', _ask.chat_id, 'answer', _answer);
      END IF;
    END IF;
    SELECT * INTO _chat FROM public.ai_chats WHERE id = p_chat AND user_id = p_user;
    IF _chat.id IS NULL THEN
      INSERT INTO public.ai_chats (user_id, user_name, title)
      VALUES (p_user, public._actor_name(p_user), left(regexp_replace(_q, '\s+', ' ', 'g'), 60)) RETURNING * INTO _chat;
      _new := true;
    END IF;
    INSERT INTO public.ai_messages (id, chat_id, role, content, meta)
    VALUES (coalesce(p_key, gen_random_uuid()), _chat.id, 'user', _q, coalesce(p_meta, '{}'::jsonb)) RETURNING * INTO _ask;
  END IF;

  INSERT INTO public.ai_messages (chat_id, role, status) VALUES (_chat.id, 'assistant', 'running') RETURNING id INTO _answer;
  UPDATE public.ai_chats SET last_at = now() WHERE id = _chat.id;
  RETURN jsonb_build_object('chat', _chat.id, 'title', _chat.title, 'new', _new, 'answer', _answer, 'question', _ask.content,
    'history', (SELECT coalesce(jsonb_agg(jsonb_build_object('role', h.role, 'content', h.content, 'sources', h.meta -> 'sources') ORDER BY h.seq), '[]'::jsonb)
                  FROM (SELECT m.* FROM public.ai_messages m WHERE m.chat_id = _chat.id AND m.seq < _ask.seq AND NOT m.replaced AND m.content <> '' AND m.status IN ('done', 'stopped')
                         ORDER BY m.seq DESC LIMIT 12) h));
END $$;

-- 답을 적는다. 그 사이 직원이 멈췄으면(running 아님) 그대로 둔다
CREATE OR REPLACE FUNCTION public.ask_finish(p_answer uuid, p_content text, p_status text, p_meta jsonb DEFAULT '{}'::jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.ai_messages SET content = left(coalesce(p_content, ''), 20000), status = p_status, meta = coalesce(p_meta, '{}'::jsonb), finished_at = now()
   WHERE id = p_answer AND status = 'running';
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.ask_running(p_answer uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.ai_messages WHERE id = p_answer AND status = 'running')
$$;

-- 직원이 「멈추기」: 그때까지 본 글을 남긴다
CREATE OR REPLACE FUNCTION public.ask_stop(p_answer uuid, p_content text DEFAULT '')
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 쓸 수 있어요'; END IF;
  UPDATE public.ai_messages m SET status = 'stopped', content = left(coalesce(p_content, ''), 20000), finished_at = now()
    FROM public.ai_chats c WHERE m.id = p_answer AND m.status = 'running' AND c.id = m.chat_id AND c.user_id = auth.uid();
  RETURN FOUND;
END $$;

-- 내 지난 대화 (제목이나 글에서 찾기)
CREATE OR REPLACE FUNCTION public.ask_history(p_q text DEFAULT '', p_before timestamptz DEFAULT NULL, p_limit integer DEFAULT 30)
RETURNS TABLE (id uuid, title text, last_at timestamptz, snippet text) LANGUAGE sql STABLE SET search_path = public AS $$
  WITH q AS (SELECT '%' || replace(replace(replace(btrim(left(coalesce(p_q, ''), 60)), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS n, btrim(coalesce(p_q, '')) <> '' AS on_)
  SELECT c.id, c.title, c.last_at,
         (SELECT regexp_replace(left(m.content, 90), '\s+', ' ', 'g') FROM public.ai_messages m
           WHERE m.chat_id = c.id AND NOT m.replaced AND m.content <> '' AND (NOT q.on_ AND m.role = 'user' OR q.on_ AND m.content ILIKE q.n)
           ORDER BY m.seq DESC LIMIT 1)
    FROM public.ai_chats c CROSS JOIN q
   WHERE c.user_id = auth.uid() AND (p_before IS NULL OR c.last_at < p_before)
     AND (NOT q.on_ OR c.title ILIKE q.n OR EXISTS (SELECT 1 FROM public.ai_messages m WHERE m.chat_id = c.id AND NOT m.replaced AND m.content ILIKE q.n))
   ORDER BY c.last_at DESC LIMIT least(greatest(coalesce(p_limit, 30), 1), 100)
$$;

-- 오늘 회사 전체가 쓴 AI 금액 (물어보기가 서류 읽기 몫까지 쓰지 않게, 서버만)
CREATE OR REPLACE FUNCTION public.ai_spent_today() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('spent', round(coalesce((SELECT sum(cost_usd) FROM public.ai_usage WHERE day = (now() AT TIME ZONE 'Asia/Seoul')::date), 0) * s.usd_krw), 'budget', s.daily_budget_krw)
    FROM public.ai_settings s WHERE s.id
$$;

REVOKE ALL ON FUNCTION public.ask_begin(uuid, uuid, uuid, text, jsonb, uuid), public.ask_finish(uuid, text, text, jsonb), public.ask_running(uuid), public.ai_spent_today() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ask_begin(uuid, uuid, uuid, text, jsonb, uuid), public.ask_finish(uuid, text, text, jsonb), public.ask_running(uuid), public.ai_spent_today() TO service_role;
REVOKE ALL ON FUNCTION public.ask_stop(uuid, text), public.ask_history(text, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ask_stop(uuid, text), public.ask_history(text, timestamptz, integer) TO authenticated;

-- ───────── 2. 가리기와 권한 ─────────

-- 물어본 사람이 이 자료를 볼 수 있나. 볼 수 있으면 null, 없으면 {"denied": "view_…"}
CREATE OR REPLACE FUNCTION public._ask_denied(VARIADIC p_need text[] DEFAULT '{}') RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE
    WHEN NOT coalesce(public.is_staff(auth.uid()), false) THEN jsonb_build_object('denied', 'staff')
    WHEN cardinality(p_need) = 0 OR public.has_role(auth.uid(), 'admin'::public.app_role) THEN NULL
    WHEN EXISTS (SELECT 1 FROM unnest(p_need) k WHERE public.has_permission(auth.uid(), k)) THEN NULL
    ELSE jsonb_build_object('denied', p_need[1]) END
$$;

-- 수리 이력: 표 규칙이 「수리이력 등록」 권한이 있는 직원에게만 줄을 준다. 조회 권한만 있어 한 줄도 안 보이면 「없어요」가 아니라 권한을 말한다
CREATE OR REPLACE FUNCTION public._ask_no_repairs() RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(public._ask_denied('view_repairs', 'manage_repairs'), CASE WHEN EXISTS (SELECT 1 FROM public.repairs) THEN NULL ELSE public._ask_denied('manage_repairs') END)
$$;

-- 자유롭게 적은 글에서 전화·주민번호·계좌처럼 긴 번호를 가리고 줄인다 (부품번호와 날짜는 그대로)
CREATE OR REPLACE FUNCTION public._ask_clean(p text, p_max integer DEFAULT 200) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE _t text; _m text;
BEGIN
  IF p IS NULL THEN RETURN NULL; END IF;
  _t := btrim(regexp_replace(p, '\s+', ' ', 'g'));
  IF _t ~ '[0-9]{4}' THEN
    _t := regexp_replace(_t, '(?<![0-9])[0-9]{6} ?- ?[1-8][0-9]{6}(?![0-9])', '******-*******', 'g');
    _t := regexp_replace(_t, '(?<![0-9])(01[016789])[-. ]?[0-9]{3,4}[-. ]?([0-9]{4})(?![0-9])', '\1-****-\2', 'g');
    _t := regexp_replace(_t, '(?<![0-9-])(0[2-6][0-9]?)[-. )]+[0-9]{3,4}[-. ]([0-9]{4})(?![0-9-])', '\1-****-\2', 'g');
    FOR _m IN SELECT DISTINCT x[1] FROM regexp_matches(_t, '((?<![0-9A-Za-z-])[0-9]{2,6}(?:-[0-9]{2,6}){2,}(?![0-9A-Za-z-]))', 'g') x LOOP
      IF char_length(replace(_m, '-', '')) >= 10 THEN _t := replace(_t, _m, left(_m, 3) || '…'); END IF;
    END LOOP;
    _t := regexp_replace(_t, '(?<![0-9A-Za-z-])([0-9]{3})[0-9]{8,}(?![0-9A-Za-z-])', '\1…', 'g');
  END IF;
  RETURN nullif(CASE WHEN char_length(_t) > p_max THEN left(_t, p_max) || '…' ELSE _t END, '');
END $$;

-- 전화는 앞자리와 끝 네 자리만
CREATE OR REPLACE FUNCTION public._ask_phone(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN char_length(d) >= 8 THEN CASE WHEN d LIKE '02%' THEN '02' ELSE left(d, 3) END || '-****-' || right(d, 4) END
    FROM (SELECT regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') AS d) x
$$;

-- 주소는 읍·면·동까지만
CREATE OR REPLACE FUNCTION public._ask_area(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT nullif(btrim(coalesce((regexp_match(btrim(coalesce(p, '')), '^((?:\S+\s+){0,4}?\S*[가-힣]\d*(?:읍|면|동))(?=\s|$)'))[1], array_to_string((regexp_split_to_array(btrim(coalesce(p, '')), '\s+'))[1:2], ' '))), '')
$$;

-- 찾는 말을 낱말로: 띄어쓰기와 하이픈을 뺀 소문자, 가린 전화(010-****-1234)는 % 로
CREATE OR REPLACE FUNCTION public._ask_words(p text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(array_agg('%' || regexp_replace(replace(replace(replace(regexp_replace(lower(w), '-', '', 'g'), '\', ''), '_', '\_'), '%', ''), '[*]+', '%', 'g') || '%'), '{}')
    FROM (SELECT w FROM regexp_split_to_table(btrim(left(coalesce(p, ''), 120)), '\s+') w WHERE regexp_replace(w, '[-*%\\]', '', 'g') <> '' LIMIT 6) x
$$;

-- 작업현황판의 단계 (화면의 getStatus 와 같은 규칙: 적힌 상태 → 날짜)
CREATE OR REPLACE FUNCTION public._ask_stage(p_label text, p_entry text, p_start text, p_done text, p_out text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN p_label ~ '입고대기' THEN '입고대기' WHEN p_label ~ '수리 ?대기' THEN '수리대기' WHEN p_label ~ '수리 ?중' THEN '수리중'
    WHEN p_label ~ '수리 ?완료' THEN '수리완료' WHEN p_label ~ '출고 ?대기' THEN '출고대기' WHEN p_label ~ '보류' THEN '보류'
    WHEN coalesce(p_done, '') <> '' AND coalesce(p_out, '') = '' THEN '출고대기'
    WHEN coalesce(p_start, '') <> '' AND coalesce(p_done, '') = '' THEN '수리중'
    WHEN coalesce(p_entry, '') <> '' AND coalesce(p_start, '') = '' THEN '수리대기'
    ELSE '입고대기' END
$$;

-- 기계 상태를 직원이 쓰는 말로 (손님이 가진 타사기계는 「판매완료」라고 하지 않는다)
CREATE OR REPLACE FUNCTION public._ask_machine_state(p_type text, p_status text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN p_type IN ('타사기계', '타사구매') THEN '손님 기계(타사)' WHEN p_status = '판매완료' THEN '판매함' ELSE '재고' END
$$;

-- ───────── 3. 찾기 ─────────

-- 고객 찾기: 이름·주소 낱말·전화 끝자리. 낱말이 모두 맞는 사람만
CREATE OR REPLACE FUNCTION public.ask_customers(p_q text) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied(); _w text[] := public._ask_words(p_q);
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  RETURN (WITH hit AS (
      SELECT c.id, c.name, c.phone, c.phone2, c.address, (search_normalize(c.name) = search_normalize(p_q)) AS same
        FROM customers c WHERE cardinality(_w) > 0 AND search_normalize(concat_ws(' ', c.name, c.address, c.phone, c.phone2)) LIKE ALL (_w)
    ), top AS (SELECT * FROM hit ORDER BY same DESC, name, id LIMIT 10)
    SELECT jsonb_build_object('total', (SELECT count(*) FROM hit), 'rows', coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'area', _ask_area(t.address), 'phone', _ask_phone(t.phone),
        'machines', (SELECT count(*) FROM machines m WHERE m.customer_id = t.id),
        'models', (SELECT string_agg(x.model_name, ', ') FROM (SELECT DISTINCT m.model_name FROM machines m WHERE m.customer_id = t.id AND m.kind = '본기계' LIMIT 4) x)
      ) ORDER BY t.same DESC, t.name, t.id), '[]'::jsonb)) FROM top t);
END $$;

-- 고객 한 사람: 기계·최근 수리·방문 예정·잔액 (권한마다 따로)
CREATE OR REPLACE FUNCTION public.ask_customer(p_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied(); _c customers; _money jsonb; _head uuid;
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  SELECT * INTO _c FROM customers WHERE id = p_id;
  IF _c.id IS NULL THEN RETURN jsonb_build_object('missing', true); END IF;
  _money := _ask_denied('view_receivables', 'manage_receivables');
  IF _money IS NULL THEN
    _head := coalesce(_c.bill_to, _c.id);
    _money := jsonb_build_object(
      'balance', (SELECT coalesce(sum(f.amount - coalesce(f.paid_amount, 0)), 0) FROM finance_records f WHERE f.customer_id = _head AND f.source_type = 'ledger'),
      'billed_to', (SELECT h.name FROM customers h WHERE h.id = _c.bill_to),
      'promises', (SELECT coalesce(jsonb_agg(jsonb_build_object('on', x.promised_on, 'amount', x.amount) ORDER BY x.promised_on), '[]'::jsonb)
                     FROM (SELECT * FROM receivable_promises r WHERE r.customer_id = _c.id AND r.status = 'open' ORDER BY r.promised_on DESC LIMIT 5) x));
  END IF;
  RETURN jsonb_build_object('id', _c.id, 'name', _c.name, 'area', _ask_area(_c.address), 'phone', _ask_phone(_c.phone), 'phone2', _ask_phone(_c.phone2), 'tax', _c.tax_type,
    'machine_total', (SELECT count(*) FROM machines m WHERE m.customer_id = _c.id),
    'machines', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'model', m.model_name, 'serial', CASE WHEN m.serial_number LIKE '미확인-%' THEN NULL ELSE m.serial_number END,
                   'maker', m.manufacturer, 'kind', m.classification, 'state', _ask_machine_state(m.machine_type, m.status), 'sold_on', m.sale_date, 'key', m.key_number,
                   'on', (SELECT h.model_name FROM machines h WHERE h.id = m.mounted_on)) ORDER BY m.kind, m.sale_date DESC NULLS LAST), '[]'::jsonb)
                   FROM (SELECT * FROM machines m WHERE m.customer_id = _c.id ORDER BY m.kind, m.sale_date DESC NULLS LAST LIMIT 20) m),
    'repairs', coalesce(_ask_no_repairs(), (SELECT jsonb_build_object('total', count(*) , 'rows', coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'machine_id', r.machine_id, 'on', r.repair_date, 'model', r.model_name,
                   'text', _ask_clean(r.repair_content, 160), 'by', r.technician, 'cost', r.total_cost, 'free', r.is_free_service) ORDER BY r.repair_date DESC) FILTER (WHERE r.k <= 8), '[]'::jsonb))
                   FROM (SELECT r.*, m.model_name, row_number() OVER (ORDER BY r.repair_date DESC, r.created_at DESC) AS k FROM repairs r JOIN machines m ON m.id = r.machine_id
                          WHERE m.customer_id = _c.id OR r.bill_customer_id = _c.id) r)),
    'visits', coalesce(_ask_denied('view_onsite', 'manage_onsite'), (SELECT coalesce(jsonb_agg(jsonb_build_object('on', v.scheduled_on, 'status', v.status, 'category', v.category, 'text', _ask_clean(v.detail, 120), 'by', v.technician) ORDER BY v.scheduled_on), '[]'::jsonb)
                   FROM onsite_visits v WHERE v.customer_id = _c.id AND v.status <> '완료')),
    'money', _money);
END $$;

-- 기계 찾기. p_where: 재고 | 중고 | 새기계 | 손님 | (빈칸 = 모두)
CREATE OR REPLACE FUNCTION public.ask_machines(p_q text DEFAULT '', p_where text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied(); _w text[] := public._ask_words(p_q); _wh text := btrim(coalesce(p_where, ''));
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  RETURN (WITH hit AS (
      SELECT m.*, c.name AS owner, _ask_machine_state(m.machine_type, m.status) AS state,
             (search_normalize(m.model_name) = search_normalize(p_q) OR search_normalize(m.serial_number) = search_normalize(p_q) OR search_normalize(m.key_number) = search_normalize(p_q)) AS same
        FROM machines m LEFT JOIN customers c ON c.id = m.customer_id
       WHERE (cardinality(_w) = 0 OR search_normalize(concat_ws(' ', m.model_name, m.serial_number, m.manufacturer, m.engine_number, '키', m.key_number, m.classification, m.machine_type, m.storage_location, c.name)) LIKE ALL (_w))
         AND CASE _wh WHEN '재고' THEN _ask_machine_state(m.machine_type, m.status) = '재고'
                      WHEN '중고' THEN m.status = '재고중' AND m.machine_type = '중고기계'
                      WHEN '새기계' THEN m.status = '재고중' AND m.machine_type = '새기계'
                      WHEN '손님' THEN m.customer_id IS NOT NULL ELSE true END
    ), top AS (SELECT * FROM hit ORDER BY same DESC, (state = '재고') DESC, kind, coalesce(sale_date, entry_date) DESC NULLS LAST, id LIMIT 15)
    SELECT jsonb_build_object('total', (SELECT count(*) FROM hit),
      'groups', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', g.classification, 'model', g.model_name, 'type', g.machine_type, 'state', g.state, 'n', g.n)), '[]'::jsonb)
                   FROM (SELECT classification, model_name, machine_type, state, count(*) AS n FROM hit WHERE state = '재고' GROUP BY 1, 2, 3, 4 ORDER BY n DESC, model_name LIMIT 40) g),
      'rows', coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'model', t.model_name, 'serial', CASE WHEN t.serial_number LIKE '미확인-%' THEN NULL ELSE t.serial_number END, 'maker', t.manufacturer,
        'kind', t.classification, 'type', t.machine_type, 'state', t.state, 'unit', t.kind = '작업기', 'key', t.key_number, 'place', t.storage_location, 'owner', t.owner, 'entered', t.entry_date, 'sold_on', t.sale_date,
        'on', (SELECT h.model_name FROM machines h WHERE h.id = t.mounted_on),
        'listing', CASE WHEN t.state = '재고' THEN (SELECT jsonb_strip_nulls(jsonb_build_object('asking', nullif(u.asking_price, 0), 'year', u.model_year, 'hours', u.hours, 'hp', u.horsepower,
                     'status', CASE u.status WHEN 'preparing' THEN '판매 준비' WHEN 'listed' THEN '판매중' WHEN 'reserved' THEN '예약중' ELSE NULL END)) FROM used_listings u WHERE u.machine_id = t.id LIMIT 1) END
      ) ORDER BY t.same DESC, (t.state = '재고') DESC, t.kind, coalesce(t.sale_date, t.entry_date) DESC NULLS LAST, t.id), '[]'::jsonb)) FROM top t);
END $$;

-- 기계 한 대: 주인·달린 작업기·수리 이력·50시간 A/S·작업현황판
CREATE OR REPLACE FUNCTION public.ask_machine(p_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied(); _m machines;
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  SELECT * INTO _m FROM machines WHERE id = p_id;
  IF _m.id IS NULL THEN RETURN jsonb_build_object('missing', true); END IF;
  RETURN jsonb_build_object('id', _m.id, 'model', _m.model_name, 'serial', CASE WHEN _m.serial_number LIKE '미확인-%' THEN NULL ELSE _m.serial_number END, 'maker', _m.manufacturer, 'engine', _m.engine_number,
    'kind', _m.classification, 'type', _m.machine_type, 'state', _ask_machine_state(_m.machine_type, _m.status), 'key', _m.key_number, 'place', _m.storage_location, 'entered', _m.entry_date, 'sold_on', _m.sale_date,
    'sale_price', CASE WHEN _ask_machine_state(_m.machine_type, _m.status) = '판매함' THEN nullif(_m.sale_price, 0) END,
    'owner', (SELECT jsonb_build_object('id', c.id, 'name', c.name) FROM customers c WHERE c.id = _m.customer_id),
    'units', (SELECT coalesce(jsonb_agg(u.model_name), '[]'::jsonb) FROM machines u WHERE u.mounted_on = _m.id),
    'on', (SELECT h.model_name FROM machines h WHERE h.id = _m.mounted_on),
    'service50', (SELECT jsonb_build_object('done_on', s.done_on, 'hours', s.hours, 'ycms', s.ycms_done, 'skipped', s.skipped) FROM machine_50h_services s WHERE s.machine_id = _m.id LIMIT 1),
    'board', coalesce(_ask_denied('view_operations'), (SELECT to_jsonb(x) FROM (SELECT o.branch, _ask_stage(o.status_label, o.entry_date, o.repair_start_date, o.repair_done_date, o.dispatch_date) AS stage, _ask_clean(o.requirements, 120) AS text
                 FROM operation_rows o WHERE o.machine_id = _m.id AND o.source_tab = 'active' AND NOT o.is_completed LIMIT 1) x)),
    'repairs', coalesce(_ask_no_repairs(), (SELECT jsonb_build_object('total', count(*), 'rows', coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'on', r.repair_date, 'text', _ask_clean(r.repair_content, 260), 'by', r.technician, 'hours', r.operating_hours,
                 'cost', r.total_cost, 'free', r.is_free_service, 'parts', (SELECT string_agg(concat_ws(' ', p.part_number, p.part_name) || ' ×' || trim_scale(rp.quantity), ', ') FROM (SELECT * FROM repair_parts x WHERE x.repair_id = r.id LIMIT 12) rp JOIN parts p ON p.id = rp.part_id)
                 ) ORDER BY r.repair_date DESC) FILTER (WHERE r.k <= 12), '[]'::jsonb)) FROM (SELECT x.*, row_number() OVER (ORDER BY x.repair_date DESC, x.created_at DESC) AS k FROM repairs x WHERE x.machine_id = _m.id) r)))
    || CASE WHEN can_view_purchases() AND coalesce(_m.purchase_price, 0) > 1 THEN jsonb_build_object('purchase_price', _m.purchase_price) ELSE '{}'::jsonb END;
END $$;

-- 부품 재고: 두 창고의 수량·위치·판매가. 품번·이름·위치로 찾는다. p_low = 적정 재고보다 적은 것만
CREATE OR REPLACE FUNCTION public.ask_parts(p_q text DEFAULT '', p_low boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied('view_parts', 'view_diagrams'); _w text[] := public._ask_words(p_q); _n text := public.search_normalize(p_q); _cost boolean := public.can_view_purchases();
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  RETURN (WITH hit AS (
      SELECT i.part_code FROM inventory i
       WHERE CASE WHEN p_low THEN coalesce(i.quantity, 0) < coalesce(i.min_stock, 1) AND (cardinality(_w) = 0 OR search_normalize(i.part_name || ' ' || i.part_code || ' ' || coalesce(i.alt_part_code, '')) LIKE ALL (_w))
                  ELSE cardinality(_w) > 0 AND (search_normalize(i.part_name || ' ' || i.part_code || ' ' || coalesce(i.alt_part_code, '')) LIKE ALL (_w) OR search_normalize(i.location_main) = _n) END
       GROUP BY 1
    ), sum_ AS (
      SELECT i.part_code, max(i.part_name) AS name, max(nullif(i.sales_price, 0)) AS price, max(nullif(i.purchase_price, 0)) AS cost, max(i.alt_part_code) AS alt, sum(greatest(coalesce(i.quantity, 0), 0)) AS qty,
             jsonb_agg(jsonb_build_object('branch', i.branch, 'qty', coalesce(i.quantity, 0), 'loc', nullif(concat_ws(' ', nullif(i.location_main, ''), nullif(i.location_sub, '')), ''), 'min', i.min_stock) ORDER BY i.branch) AS stock
        FROM inventory i JOIN hit USING (part_code) GROUP BY 1
    ), top AS (SELECT s.*, (search_normalize(s.part_code) = _n) AS same, (_n <> '' AND search_normalize(s.part_code) LIKE _n || '%') AS head FROM sum_ s ORDER BY same DESC, head DESC, (s.qty > 0) DESC, s.part_code LIMIT 15)
    SELECT jsonb_build_object('total', (SELECT count(*) FROM hit), 'rows', coalesce(jsonb_agg(jsonb_build_object('code', t.part_code, 'name', t.name, 'price', t.price, 'alt', t.alt, 'stock', t.stock,
        'linked', (SELECT string_agg(DISTINCT CASE WHEN l.old_code = t.part_code THEN '새 번호 ' || l.new_code ELSE '옛 번호 ' || l.old_code END, ', ') FROM part_code_links l WHERE t.part_code IN (l.old_code, l.new_code)),
        'held', (SELECT nullif(sum(h.quantity), 0) FROM part_hold_items h JOIN part_holds p ON p.id = h.hold_id AND p.status = 'held' WHERE h.part_code = t.part_code))
        || CASE WHEN _cost AND t.cost IS NOT NULL THEN jsonb_build_object('purchase_price', t.cost) ELSE '{}'::jsonb END
      ORDER BY t.same DESC, t.head DESC, (t.qty > 0) DESC, t.part_code), '[]'::jsonb)) FROM top t);
END $$;

-- 도면에서 부품 찾기: 번호나 이름, 기종으로 좁히기. 두 창고 재고를 같이 준다.
-- 이것만 SECURITY DEFINER: 표 규칙이 걸리면 글자 찾기 색인을 못 타 수십만 줄을 다 읽는다(2초). 권한은 첫 줄에서 똑같이 막고, 읽는 것은 직원이면 누구나 보는 도면·재고뿐이다
CREATE OR REPLACE FUNCTION public.ask_diagram_parts(p_q text, p_model text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _no jsonb := public._ask_denied('view_diagrams'); _model text := public.norm_model(p_model); _models text[]; _words text[]; _cond text := ''; _x text; _out jsonb;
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
  -- 찾는 말을 글자 그대로 넣어야 색인(트라이그램)을 탄다
  FOREACH _x IN ARRAY _words LOOP
    _cond := _cond || format(' AND (upper(regexp_replace(h.part_code, ''[^0-9A-Za-z가-힣]'', '''', ''g'')) LIKE %L OR h.part_name ILIKE %L)',
      '%' || upper(regexp_replace(_x, '[^0-9A-Za-z가-힣]', '', 'g')) || '%', '%' || replace(replace(replace(_x, '\', ''), '%', ''), '_', '\_') || '%');
  END LOOP;
  EXECUTE format($q$
    WITH hit AS (
      SELECT h.part_code, h.part_name, h.callout_no, d.id, d.title, d.model_name FROM public.diagram_hotspots h JOIN public.diagrams d ON d.id = h.diagram_id AND d.kind = 'diagram'
       WHERE h.part_code <> '' AND ($1::text[] IS NULL OR d.model_name = ANY ($1)) %s LIMIT 3000
    ), one AS (SELECT part_code, max(part_name) AS name, count(DISTINCT id) AS sheets, count(DISTINCT model_name) AS models FROM hit GROUP BY 1),
    top AS (SELECT * FROM one ORDER BY sheets DESC, part_code LIMIT 15)
    SELECT jsonb_build_object('total', (SELECT count(*) FROM one), 'rows', coalesce(jsonb_agg(jsonb_build_object('code', t.part_code, 'name', t.name, 'sheet_count', t.sheets,
        'sheets', (SELECT jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'model', x.model_name, 'no', x.callout_no)) FROM (SELECT DISTINCT ON (h.id) h.* FROM hit h WHERE h.part_code = t.part_code ORDER BY h.id LIMIT 3) x),
        'stock', (SELECT jsonb_agg(jsonb_build_object('branch', i.branch, 'qty', coalesce(i.quantity, 0), 'loc', nullif(concat_ws(' ', nullif(i.location_main, ''), nullif(i.location_sub, '')), '')) ORDER BY i.branch) FROM public.inventory i WHERE i.part_code = t.part_code)
      ) ORDER BY t.sheets DESC, t.part_code), '[]'::jsonb)) FROM top t $q$, _cond) INTO _out USING _models;
  RETURN _out;
END $$;

-- 수리 이력 찾기: 증상·부품·기종·손님·기사. 비슷한 고장을 어떻게 고쳤는지도 이걸로 본다
CREATE OR REPLACE FUNCTION public.ask_repairs(p_q text DEFAULT '', p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_by text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_no_repairs(); _w text[] := public._ask_words(p_q); _by text := btrim(coalesce(p_by, ''));
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  RETURN (WITH pt AS MATERIALIZED (  -- 찾는 말이 든 부품을 쓴 수리만 먼저 모은다
      SELECT rp.repair_id, string_agg(p.part_name || ' ' || p.part_number, ' ') AS names FROM parts p JOIN repair_parts rp ON rp.part_id = p.id
       WHERE cardinality(_w) > 0 AND search_normalize(p.part_name || ' ' || p.part_number) LIKE ANY (_w) GROUP BY 1
    ), hit AS (
      SELECT r.*, m.model_name, m.serial_number, c.name AS owner FROM repairs r JOIN machines m ON m.id = r.machine_id LEFT JOIN customers c ON c.id = m.customer_id LEFT JOIN pt ON pt.repair_id = r.id
       WHERE (p_from IS NULL OR r.repair_date >= p_from) AND (p_to IS NULL OR r.repair_date <= p_to) AND (_by = '' OR strpos(coalesce(r.technician, ''), _by) > 0)
         AND (cardinality(_w) = 0 OR search_normalize(concat_ws(' ', r.repair_content, r.notes, r.technician, m.model_name, m.serial_number, c.name, pt.names)) LIKE ALL (_w))
    ), top AS (SELECT * FROM hit ORDER BY repair_date DESC NULLS LAST, created_at DESC LIMIT 12)
    SELECT jsonb_build_object('total', (SELECT count(*) FROM hit), 'sum', (SELECT coalesce(sum(total_cost) FILTER (WHERE NOT coalesce(stock_repair, false)), 0) FROM hit), 'rows', coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'machine_id', t.machine_id, 'on', t.repair_date,
        'model', t.model_name, 'owner', t.owner, 'text', _ask_clean(t.repair_content, 260), 'by', t.technician, 'cost', t.total_cost, 'free', t.is_free_service, 'stock', t.stock_repair,
        'parts', (SELECT string_agg(concat_ws(' ', p.part_number, p.part_name) || ' ×' || trim_scale(rp.quantity), ', ') FROM (SELECT * FROM repair_parts x WHERE x.repair_id = t.id LIMIT 10) rp JOIN parts p ON p.id = rp.part_id)
      ) ORDER BY t.repair_date DESC NULLS LAST, t.created_at DESC), '[]'::jsonb)) FROM top t);
END $$;

-- 작업현황판 지금: 지점·단계마다 몇 건, 어떤 일
CREATE OR REPLACE FUNCTION public.ask_board(p_branch text DEFAULT '', p_stage text DEFAULT '', p_q text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied('view_operations'); _w text[] := public._ask_words(p_q);
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  RETURN (WITH live AS (
      SELECT o.*, _ask_stage(o.status_label, o.entry_date, o.repair_start_date, o.repair_done_date, o.dispatch_date) AS stage FROM operation_rows o WHERE o.source_tab = 'active' AND NOT o.is_completed AND coalesce(btrim(o.customer_name), '') <> ''
    ), hit AS (SELECT * FROM live WHERE (coalesce(p_branch, '') = '' OR branch = p_branch) AND (coalesce(p_stage, '') = '' OR stage = p_stage)
        AND (cardinality(_w) = 0 OR search_normalize(concat_ws(' ', customer_name, machine, model, serial_number, technician, requirements, status_label, location, phone)) LIKE ALL (_w))
    ), top AS (SELECT * FROM hit ORDER BY branch DESC, array_position(ARRAY['입고대기', '수리대기', '수리중', '수리완료', '출고대기', '보류'], stage), row_index LIMIT 25)
    SELECT jsonb_build_object('total', (SELECT count(*) FROM hit),
      'counts', (SELECT coalesce(jsonb_agg(jsonb_build_object('branch', g.branch, 'stage', g.stage, 'n', g.n)), '[]'::jsonb) FROM (SELECT branch, stage, count(*) AS n FROM live GROUP BY 1, 2 ORDER BY 1 DESC, array_position(ARRAY['입고대기', '수리대기', '수리중', '수리완료', '출고대기', '보류'], stage)) g),
      'rows', coalesce(jsonb_agg(jsonb_build_object('branch', t.branch, 'stage', t.stage, 'label', t.status_label, 'owner', t.customer_name, 'machine', t.machine, 'model', t.model, 'by', nullif(t.technician, ''), 'entered', nullif(t.entry_date, ''),
        'text', _ask_clean(t.requirements, 160), 'place', _ask_clean(t.location, 60), 'machine_id', t.machine_id, 'insurance', t.insurance_work,
        'waiting', (SELECT string_agg(_ask_clean(n.content, 80), ' / ') FROM (SELECT * FROM repair_notes x WHERE x.branch = t.branch AND x.row_index = t.row_index AND NOT coalesce(x.is_done, false) ORDER BY x.created_at LIMIT 5) n)
      ) ORDER BY t.branch DESC, array_position(ARRAY['입고대기', '수리대기', '수리중', '수리완료', '출고대기', '보류'], t.stage), t.row_index), '[]'::jsonb)) FROM top t);
END $$;

-- 방문수리: 기간을 안 주면 아직 안 끝난 것
CREATE OR REPLACE FUNCTION public.ask_onsite(p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_by text DEFAULT '', p_q text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied('view_onsite', 'manage_onsite'); _w text[] := public._ask_words(p_q); _by text := btrim(coalesce(p_by, ''));
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  RETURN (WITH hit AS (
      SELECT v.*, coalesce(v.completed_on, v.scheduled_on) AS on_ FROM onsite_visits v
       WHERE CASE WHEN p_from IS NULL AND p_to IS NULL THEN v.status <> '완료' OR cardinality(_w) > 0
                  ELSE (p_from IS NULL OR coalesce(v.completed_on, v.scheduled_on) >= p_from) AND (p_to IS NULL OR coalesce(v.completed_on, v.scheduled_on) <= p_to) END
         AND (_by = '' OR strpos(coalesce(v.technician, ''), _by) > 0)
         AND (cardinality(_w) = 0 OR search_normalize(concat_ws(' ', v.customer_name, v.machine, v.model, v.detail, v.address, v.category, v.technician)) LIKE ALL (_w))
    ), top AS (SELECT * FROM hit ORDER BY (status = '완료'), on_ NULLS LAST, created_at LIMIT 25)
    SELECT jsonb_build_object('total', (SELECT count(*) FROM hit), 'undated', (SELECT count(*) FROM hit WHERE on_ IS NULL),
      'rows', coalesce(jsonb_agg(jsonb_build_object('on', t.on_, 'status', t.status, 'category', t.category, 'branch', t.branch, 'owner', t.customer_name, 'customer_id', t.customer_id, 'area', _ask_area(t.address), 'machine', concat_ws(' ', t.machine, t.model),
        'text', _ask_clean(t.detail, 160), 'by', nullif(t.technician, ''), 'no_record', t.status = '완료' AND t.repair_id IS NULL AND t.no_repair_reason IS NULL) ORDER BY (t.status = '완료'), t.on_ NULLS LAST, t.created_at), '[]'::jsonb)) FROM top t);
END $$;

-- 고장 자료: 에러코드 매뉴얼, 정비 자료, 우리가 고친 기록. 고르고 줄 세우는 일은 서버 함수(serviceContext.ts)가 한다
CREATE OR REPLACE FUNCTION public.ask_service(p_patterns text[] DEFAULT '{}', p_words text[] DEFAULT '{}', p_codes text[] DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied('view_error_codes', 'view_diagrams'); _like text[]; _parts text[];
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  SELECT coalesce(array_agg('%' || replace(replace(replace(w, '\', ''), '%', ''), '_', '\_') || '%'), '{}') INTO _like FROM unnest(p_words[1:6]) w WHERE char_length(btrim(w)) >= 2;
  SELECT coalesce(array_agg(DISTINCT x), '{}') INTO _parts FROM (SELECT unnest(p_codes[1:10]) AS x UNION SELECT unnest(e.part_codes) FROM error_code_catalog e WHERE e.code LIKE ANY (p_patterns[1:4])) y;
  RETURN jsonb_build_object(
    'errors', (SELECT coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) FROM (SELECT id, code, series, controller, part, symptom, cause, remedy, recovery, part_codes FROM error_code_catalog
                 WHERE code LIKE ANY (p_patterns[1:4]) OR (cardinality(p_patterns) = 0 AND cardinality(_like) > 0 AND concat_ws(' ', part, symptom) ILIKE ALL (_like)) ORDER BY sort_order LIMIT 40) e),
    'notes', (SELECT coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb) FROM (SELECT id, book, page_label, page_no, kind, title, body, models, also, part_codes FROM service_notes
                 WHERE hidden_at IS NULL AND (title ILIKE ANY (_like) OR body ILIKE ANY (_like) OR part_codes && _parts)
                 ORDER BY (SELECT count(*) FROM unnest(_like) l WHERE title ILIKE l) * 3 + (SELECT count(*) FROM unnest(_like) l WHERE body ILIKE l) DESC, sort LIMIT 60) n),
    'records', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', r.error_code, 'on', coalesce(p.repair_date, r.occurred_on), 'model', coalesce(m.model_name, r.model_name), 'machine_id', m.id, 'symptom', _ask_clean(r.symptom, 160), 'cause', _ask_clean(r.cause, 160),
                 'action', _ask_clean(r.action_taken, 240), 'parts', _ask_clean(r.parts_used, 160), 'fixed', r.is_resolved)), '[]'::jsonb)
                 FROM (SELECT * FROM repair_error_codes x WHERE regexp_replace(x.error_code, '[^0-9A-Za-z]', '', 'g') ILIKE ANY (SELECT regexp_replace(replace(pt, '__', ''), '[^0-9A-Za-z%]', '', 'g') FROM unnest(p_patterns[1:4]) pt)
                          OR (cardinality(_like) > 0 AND concat_ws(' ', x.symptom, x.cause, x.action_taken) ILIKE ALL (_like)) ORDER BY x.created_at DESC LIMIT 6) r
                 LEFT JOIN repairs p ON p.id = r.repair_id LEFT JOIN machines m ON m.id = coalesce(r.machine_id, p.machine_id)));
END $$;

-- 지식베이스 책에서 쪽 찾기 (글자 찾기). 낱말이 많이 맞는 쪽부터, 앞뒤 글을 잘라서 준다
CREATE OR REPLACE FUNCTION public.ask_book_pages(p_q text, p_book text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied('view_knowledge', 'manage_knowledge'); _w text[]; _like text[];
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  SELECT array_agg(w), array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%') INTO _w, _like
    FROM (SELECT DISTINCT lower(w) AS w FROM regexp_split_to_table(btrim(left(coalesce(p_q, ''), 120)), '\s+') w WHERE char_length(w) >= 2 LIMIT 6) x;
  IF _w IS NULL THEN RETURN jsonb_build_object('total', 0, 'rows', '[]'::jsonb); END IF;
  RETURN (WITH hit AS (
      SELECT p.document_id, p.page_no, p.content, d.title, (SELECT count(*) FROM unnest(_w) w WHERE strpos(p.search_text, w) > 0) AS n,
             (SELECT sum(least((char_length(p.search_text) - char_length(replace(p.search_text, w, ''))) / char_length(w), 5)) FROM unnest(_w) w) AS times,
             (SELECT min(nullif(strpos(lower(p.content), w), 0)) FROM unnest(_w) w) AS at_
        FROM knowledge_pages p JOIN knowledge_documents d ON d.id = p.document_id AND d.status = 'ready'
       WHERE p.search_text LIKE ANY (_like) AND (btrim(coalesce(p_book, '')) = '' OR search_normalize(d.title) LIKE '%' || search_normalize(p_book) || '%')
    ), good AS (SELECT * FROM hit WHERE n >= (SELECT max(n) FROM hit) OR n >= cardinality(_w) * 0.7),
    top AS (SELECT * FROM good ORDER BY n DESC, times DESC, title, page_no LIMIT 6)
    SELECT jsonb_build_object('total', (SELECT count(*) FROM good), 'words', cardinality(_w), 'rows', coalesce(jsonb_agg(jsonb_build_object('doc', t.document_id, 'title', t.title, 'page', t.page_no, 'hit', t.n,
        'text', regexp_replace(substr(t.content, greatest(1, coalesce(t.at_, 1) - 250), 800), '\s+', ' ', 'g')) ORDER BY t.n DESC, t.times DESC, t.title, t.page_no), '[]'::jsonb),
      'books', CASE WHEN (SELECT count(*) FROM hit) = 0 THEN (SELECT jsonb_agg(d.title) FROM (SELECT title FROM knowledge_documents WHERE status = 'ready' ORDER BY title LIMIT 40) d) END) FROM top t);
END $$;

CREATE OR REPLACE FUNCTION public.ask_book_page(p_doc uuid, p_page integer) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied('view_knowledge', 'manage_knowledge');
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  RETURN coalesce((SELECT jsonb_build_object('doc', d.id, 'title', d.title, 'page', p.page_no, 'pages', d.page_count, 'text', left(p.content, 5000))
    FROM knowledge_pages p JOIN knowledge_documents d ON d.id = p.document_id WHERE d.id = p_doc AND p.page_no = p_page), jsonb_build_object('missing', true));
END $$;

-- 회사 달력: 일정·휴가·쉬는 날
CREATE OR REPLACE FUNCTION public.ask_calendar(p_from date, p_to date) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied(); _a date := coalesce(p_from, (now() AT TIME ZONE 'Asia/Seoul')::date); _b date;
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  _b := least(greatest(coalesce(p_to, _a + 13), _a), _a + 92);
  RETURN jsonb_build_object('from', _a, 'to', _b,
    'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'title', _ask_clean(e.title, 80), 'from', e.start_date, 'to', e.end_date, 'time', to_char(e.start_time, 'HH24:MI'), 'place', e.place, 'people', e.people, 'branch', e.branch) ORDER BY e.start_date, e.start_time), '[]'::jsonb)
                 FROM (SELECT * FROM company_events x WHERE x.start_date <= _b AND x.end_date >= _a ORDER BY x.start_date LIMIT 40) e),
    'leave', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'kind', l.kind, 'from', l.start_date, 'to', l.end_date, 'status', l.status)), '[]'::jsonb) FROM (SELECT * FROM leave_calendar(_a, _b) LIMIT 40) l),
    'holidays', (SELECT coalesce(jsonb_agg(g.d::date ORDER BY g.d), '[]'::jsonb) FROM generate_series(_a, _b, interval '1 day') g(d) WHERE kr_is_holiday(g.d::date) AND extract(isodow FROM g.d) < 6));
END $$;

-- 내 할 일: 다가오는 기한, 하던 순서, 내 이름으로 된 작업·방문
CREATE OR REPLACE FUNCTION public.ask_my_work() RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied(); _me text := public.my_employee_name();
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  RETURN jsonb_build_object('name', _me,
    'due', (SELECT coalesce(jsonb_agg(jsonb_build_object('area', d.area, 'title', _ask_clean(d.title, 100), 'on', d.due_on, 'days', d.days, 'url', d.url)), '[]'::jsonb) FROM (SELECT * FROM due_feed(14) LIMIT 15) d),
    'flows', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f ->> 'id', 'title', f ->> 'title', 'on', f ->> 'due_on', 'done', f -> 'done', 'total', f -> 'total')), '[]'::jsonb) FROM jsonb_array_elements(my_flows()) f),
    'board', coalesce(_ask_denied('view_operations'), (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM (SELECT o.branch, _ask_stage(o.status_label, o.entry_date, o.repair_start_date, o.repair_done_date, o.dispatch_date) AS stage, o.customer_name AS owner, concat_ws(' ', o.machine, o.model) AS machine, _ask_clean(o.requirements, 100) AS text
               FROM operation_rows o WHERE o.source_tab = 'active' AND NOT o.is_completed AND _me IS NOT NULL AND _me = ANY (regexp_split_to_array(btrim(o.technician), '\s*[,/·&+×]\s*|\s+')) ORDER BY o.row_index LIMIT 15) x)),
    'visits', coalesce(_ask_denied('view_onsite', 'manage_onsite'), (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM (SELECT v.scheduled_on AS on, v.status, v.customer_name AS owner, _ask_area(v.address) AS area, concat_ws(' ', v.machine, v.model) AS machine, _ask_clean(v.detail, 100) AS text
               FROM onsite_visits v WHERE v.status <> '완료' AND _me IS NOT NULL AND _me = ANY (regexp_split_to_array(btrim(v.technician), '\s*[,/·&+×]\s*|\s+')) ORDER BY v.scheduled_on NULLS LAST LIMIT 15) x)));
END $$;

-- 매출·매입 합계 (실적 현황·매입 관리와 같은 기준)
CREATE OR REPLACE FUNCTION public.ask_sales(p_from date, p_to date) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _sale jsonb := public._ask_denied('view_stats'); _buy jsonb := public._ask_denied('view_purchases', 'manage_purchases');
BEGIN
  IF _sale IS NOT NULL AND _buy IS NOT NULL THEN RETURN _sale; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 800 THEN RETURN jsonb_build_object('bad_range', true); END IF;
  IF _sale IS NULL THEN
    _sale := jsonb_build_object(
      'repairs', coalesce(_ask_no_repairs(), (SELECT jsonb_build_object('n', count(*), 'sum', coalesce(sum(CASE WHEN stock_repair THEN 0 ELSE total_cost END), 0), 'free', count(*) FILTER (WHERE is_free_service)) FROM repairs WHERE repair_date BETWEEN p_from AND p_to)),
      'part_sales', coalesce(_ask_denied('view_part_sales', 'manage_part_sales'), (SELECT jsonb_build_object('n', count(*), 'sum', coalesce(sum(total_amount), 0)) FROM part_sales WHERE sale_date BETWEEN p_from AND p_to)),
      'machines', (SELECT jsonb_build_object('n', count(*), 'sum', coalesce(sum(sale_price), 0)) FROM machines WHERE sale_date BETWEEN p_from AND p_to AND machine_type NOT IN ('타사기계', '타사구매') AND (mounted_on IS NULL OR sale_price > 0)),
      'by_kind', (SELECT coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) FROM (SELECT classification AS kind, count(*) AS n, coalesce(sum(sale_price), 0) AS sum FROM machines WHERE sale_date BETWEEN p_from AND p_to AND machine_type NOT IN ('타사기계', '타사구매') AND (mounted_on IS NULL OR sale_price > 0) GROUP BY 1 ORDER BY 3 DESC LIMIT 12) g),
      'visits', coalesce(_ask_denied('view_onsite', 'manage_onsite'), (SELECT to_jsonb(count(*)) FROM onsite_visits WHERE status = '완료' AND coalesce(completed_on, scheduled_on) BETWEEN p_from AND p_to)));
  END IF;
  IF _buy IS NULL THEN
    _buy := (SELECT jsonb_build_object('n', count(*), 'sum', coalesce(sum(CASE WHEN is_return THEN -total_amount ELSE total_amount END), 0),
      'by_vendor', (SELECT coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) FROM (SELECT vendor_name AS vendor, count(*) AS n, sum(CASE WHEN is_return THEN -total_amount ELSE total_amount END) AS sum FROM purchases WHERE purchase_date BETWEEN p_from AND p_to GROUP BY 1 ORDER BY 3 DESC LIMIT 8) g)) FROM purchases WHERE purchase_date BETWEEN p_from AND p_to);
  END IF;
  RETURN jsonb_build_object('from', p_from, 'to', p_to, 'sales', _sale, 'purchases', _buy);
END $$;

-- 미수금: 모두 얼마, 많은 순, 지난 약속
CREATE OR REPLACE FUNCTION public.ask_receivables() RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE _no jsonb := public._ask_denied('view_receivables', 'manage_receivables'); _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF _no IS NOT NULL THEN RETURN _no; END IF;
  RETURN (WITH a AS (SELECT f.customer_id, sum(f.amount - coalesce(f.paid_amount, 0)) AS left_ FROM finance_records f WHERE f.source_type = 'ledger' GROUP BY 1)
    SELECT jsonb_build_object('total', coalesce(sum(left_) FILTER (WHERE left_ > 0), 0), 'people', count(*) FILTER (WHERE left_ > 0),
      'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'left', x.left_) ORDER BY x.left_ DESC), '[]'::jsonb) FROM (SELECT * FROM a WHERE left_ > 0 ORDER BY left_ DESC LIMIT 15) x JOIN customers c ON c.id = x.customer_id),
      'promises', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'on', p.promised_on, 'amount', p.amount, 'late', p.promised_on < _today) ORDER BY p.promised_on), '[]'::jsonb)
                     FROM (SELECT * FROM receivable_promises r WHERE r.status = 'open' AND r.promised_on BETWEEN _today - 60 AND _today + 14 ORDER BY r.promised_on LIMIT 20) p JOIN customers c ON c.id = p.customer_id)) FROM a);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_ask_denied', '_ask_no_repairs', '_ask_clean', '_ask_phone', '_ask_area', '_ask_words', '_ask_stage', '_ask_machine_state',
    'ask_customers', 'ask_customer', 'ask_machines', 'ask_machine', 'ask_parts', 'ask_diagram_parts', 'ask_repairs', 'ask_board', 'ask_onsite', 'ask_service', 'ask_book_pages', 'ask_book_page', 'ask_calendar', 'ask_my_work', 'ask_sales', 'ask_receivables') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;
