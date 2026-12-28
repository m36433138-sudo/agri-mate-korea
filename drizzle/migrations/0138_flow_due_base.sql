-- 순서대로 하기(flow)와 기한 모으기(due)의 공통 바탕. 새 업무·새 기한은 이 파일을 고치지 않고 표 한 줄과 정해진 이름의 함수로 더한다.
-- 순서 화면 공통 틀: 묶음(flow_runs) + 사람이 누른 확인(flow_marks). 단계의 「끝남」은 되도록 진짜 자료에서 센다.
CREATE TABLE public.flow_kinds (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{2,30}$'),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 40),
  sort int NOT NULL DEFAULT 100,
  is_active boolean NOT NULL DEFAULT true
);
INSERT INTO public.flow_kinds (key, title, sort) VALUES ('month_close', '월말 마감', 10);

CREATE TABLE public.flow_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_key text NOT NULL REFERENCES public.flow_kinds(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  subject_key text NOT NULL CHECK (char_length(subject_key) BETWEEN 1 AND 60),
  company_id uuid REFERENCES public.companies(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  due_on date,
  status text NOT NULL DEFAULT 'doing' CHECK (status IN ('doing', 'done', 'cancelled')),
  started_by uuid DEFAULT auth.uid(),
  started_by_name text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  cancel_reason text CHECK (char_length(cancel_reason) <= 300)
);
CREATE UNIQUE INDEX flow_runs_one ON public.flow_runs
  (flow_key, subject_key, coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE status <> 'cancelled';

CREATE TABLE public.flow_marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.flow_runs(id) ON DELETE CASCADE,
  step_key text NOT NULL CHECK (char_length(step_key) <= 40),
  mark text NOT NULL CHECK (mark IN ('confirm', 'outside', 'skip')),
  seen jsonb NOT NULL DEFAULT '{}'::jsonb,
  seen_hash text NOT NULL,
  note text CHECK (char_length(note) <= 500),
  done_on date,
  actor uuid DEFAULT auth.uid(),
  actor_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz,
  undone_by_name text,
  undo_reason text CHECK (char_length(undo_reason) <= 300)
);
CREATE UNIQUE INDEX flow_marks_live ON public.flow_marks (run_id, step_key) WHERE undone_at IS NULL;

ALTER TABLE public.flow_kinds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flow_marks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.flow_kinds, public.flow_runs, public.flow_marks FROM PUBLIC, anon, authenticated;

-- 업무(kind) 하나 = 함수 셋. 새 업무는 flow_kinds 한 줄과 이 세 함수만 더하면 되고, 아래 공통 함수는 고치지 않는다.
--   _flow_can_<key>(p_write boolean) → boolean                누가 보고(false) 누르는지(true)
--   _flow_facts_<key>(p_subject text, p_company uuid) → jsonb  [{key, kind, done, facts, blocked:[{text,url}], warn:[{text,url}]}] 를 순서대로
--   _flow_suggest_<key>() → jsonb                              지금 시작할 것 [{subject, title, company, due_on}] (없으면 [])
-- facts 에는 개수와 상태만 넣는다. 월급 금액은 넣지 않는다 (사람이 확인하면 flow_marks.seen 에 남는다).
CREATE FUNCTION public._flow_can(p_flow text, p_write boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _ok boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.flow_kinds k WHERE k.key = p_flow AND k.is_active) THEN RETURN false; END IF;
  EXECUTE format('SELECT public.%I($1)', '_flow_can_' || p_flow) INTO _ok USING p_write;
  RETURN coalesce(_ok, false);
END $$;

CREATE FUNCTION public._flow_facts(p_flow text, p_subject text, p_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _j jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.flow_kinds k WHERE k.key = p_flow AND k.is_active) THEN RAISE EXCEPTION '모르는 순서예요: %', p_flow; END IF;
  EXECUTE format('SELECT public.%I($1, $2)', '_flow_facts_' || p_flow) INTO _j USING p_subject, p_company;
  RETURN _j;
END $$;

-- ───────── 첫 업무: 월말 마감 (subject = 2026-12) ─────────
CREATE FUNCTION public._flow_can_month_close(p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public._can_view_accounting() $$;

CREATE FUNCTION public._flow_suggest_month_close()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  -- 끝났는데 아직 안 닫은 달 (장부 시작 달부터, 오래된 것 먼저)
  SELECT coalesce(jsonb_agg(jsonb_build_object('subject', to_char(m, 'YYYY-MM'), 'title', to_char(m, 'YYYY"년" FMMM"월 마감"'),
           'due_on', (m + interval '1 month' + interval '9 day')::date) ORDER BY m), '[]'::jsonb)
    FROM generate_series(date_trunc('month', public.ledger_switch_date()::timestamp),
                         date_trunc('month', now() AT TIME ZONE 'Asia/Seoul') - interval '1 month', interval '1 month') m
   WHERE (m + interval '1 month - 1 day')::date > coalesce(public.accounting_closed_through(), DATE '1900-01-01')
$$;

CREATE FUNCTION public._flow_facts_month_close(p_subject text, p_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _last date;
  _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  _p jsonb; _c jsonb; _closed boolean; _late boolean;
BEGIN
  IF p_subject !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION '몇 월 마감인지 알 수 없어요'; END IF;
  _last := ((p_subject || '-01')::date + interval '1 month - 1 day')::date;
  _closed := coalesce(public.accounting_closed_through() >= _last, false); _late := _last >= _today;
  _p := CASE WHEN _closed OR _late THEN '{}'::jsonb ELSE public.accounting_close_preview(_last) END;
  _c := coalesce(_p->'checks', '{}'::jsonb);
  RETURN jsonb_build_array(
    jsonb_build_object('key', 'bank', 'kind', 'auto',
      'done', _closed OR (NOT _late AND coalesce((_c->>'deposits_pending')::int, 0) + coalesce((_c->>'bank_out_pending')::int, 0) = 0),
      'facts', jsonb_build_object('in', coalesce((_c->>'deposits_pending')::int, 0), 'out', coalesce((_c->>'bank_out_pending')::int, 0)),
      'blocked', CASE WHEN _late THEN jsonb_build_array(jsonb_build_object('text', '아직 이 달이 끝나지 않았어요', 'url', NULL)) ELSE '[]'::jsonb END),
    jsonb_build_object('key', 'missing', 'kind', 'confirm', 'done', _closed, 'facts', jsonb_build_object('onsite', _c->'onsite_unrecorded', 'receipts', _c->'receipts_waiting')),
    jsonb_build_object('key', 'papers', 'kind', 'confirm', 'done', _closed, 'facts', jsonb_build_object('no_invoice', _c->'purchases_no_invoice', 'no_vat', _c->'expenses_no_vat')),
    jsonb_build_object('key', 'close', 'kind', 'action', 'done', _closed, 'facts', coalesce(_p->'totals', '{}'::jsonb),
      'blocked', CASE WHEN _late THEN jsonb_build_array(jsonb_build_object('text', '아직 이 달이 끝나지 않았어요', 'url', NULL)) WHEN NOT public.has_role(auth.uid(), 'admin'::public.app_role) AND NOT _closed
                      THEN jsonb_build_array(jsonb_build_object('text', '마감은 관리자만 눌러요. 여기까지 해 두면 관리자에게 보여요', 'url', NULL)) ELSE '[]'::jsonb END),
    jsonb_build_object('key', 'send', 'kind', 'outside', 'facts', '{}'::jsonb));
END $$;

-- 화면이 읽는 하나: 단계마다 state = done | stale | blocked | ready | waiting
CREATE FUNCTION public.flow_state(p_run uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _r public.flow_runs; _s jsonb; _m public.flow_marks; _out jsonb := '[]'::jsonb; _hash text; _st text; _open text; _n int := 0; _done int := 0;
BEGIN
  SELECT * INTO _r FROM public.flow_runs WHERE id = p_run;
  IF NOT FOUND OR NOT public._flow_can(_r.flow_key, false) THEN RAISE EXCEPTION '이 순서를 볼 권한이 없어요'; END IF;
  FOR _s IN SELECT e FROM jsonb_array_elements(public._flow_facts(_r.flow_key, _r.subject_key, _r.company_id)) WITH ORDINALITY AS x(e, o) ORDER BY o LOOP
    _n := _n + 1;
    _hash := md5(coalesce(_s->'facts', '{}'::jsonb)::text);
    SELECT * INTO _m FROM public.flow_marks WHERE run_id = p_run AND step_key = _s->>'key' AND undone_at IS NULL;
    _st := CASE
      WHEN coalesce((_s->>'done')::boolean, false) THEN 'done'
      WHEN _m.id IS NOT NULL AND (_m.mark <> 'confirm' OR _m.seen_hash = _hash) THEN 'done'
      WHEN _open IS NOT NULL THEN 'waiting'
      WHEN jsonb_array_length(coalesce(_s->'blocked', '[]'::jsonb)) > 0 THEN 'blocked'
      WHEN _m.id IS NOT NULL THEN 'stale'
      ELSE 'ready' END;
    IF _st = 'done' THEN _done := _done + 1; ELSIF _open IS NULL THEN _open := _s->>'key'; END IF;
    _out := _out || jsonb_build_object('key', _s->>'key', 'kind', _s->>'kind', 'state', _st, 'hash', _hash,
      'facts', coalesce(_s->'facts', '{}'::jsonb), 'blocked', coalesce(_s->'blocked', '[]'::jsonb), 'warn', coalesce(_s->'warn', '[]'::jsonb),
      'mark', CASE WHEN _m.id IS NULL THEN NULL ELSE jsonb_build_object('mark', _m.mark, 'by', _m.actor_name, 'at', _m.created_at, 'note', _m.note, 'done_on', _m.done_on) END);
  END LOOP;
  RETURN jsonb_build_object('id', _r.id, 'flow', _r.flow_key, 'subject', _r.subject_key, 'company', _r.company_id, 'can', public._flow_can(_r.flow_key, true), 'title', _r.title, 'due_on', _r.due_on, 'status', _r.status,
    'now', _open, 'done', _done, 'total', _n, 'steps', _out);
END $$;

CREATE FUNCTION public.flow_open(p_flow text, p_subject text, p_title text, p_company uuid DEFAULT NULL, p_due date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid;
BEGIN
  IF NOT public._flow_can(p_flow, true) THEN RAISE EXCEPTION '이 일을 시작할 권한이 없어요'; END IF;
  PERFORM public._flow_facts(p_flow, p_subject, p_company);
  PERFORM pg_advisory_xact_lock(hashtext('flow|' || p_flow || '|' || p_subject || '|' || coalesce(p_company::text, '')));
  SELECT id INTO _id FROM public.flow_runs WHERE flow_key = p_flow AND subject_key = p_subject AND company_id IS NOT DISTINCT FROM p_company AND status <> 'cancelled';
  IF _id IS NULL THEN
    INSERT INTO public.flow_runs (flow_key, subject_key, company_id, title, due_on, started_by_name)
    VALUES (p_flow, p_subject, p_company, p_title, p_due, public._actor_name(auth.uid())) RETURNING id INTO _id;
  END IF;
  RETURN _id;
END $$;

CREATE FUNCTION public.flow_mark(p_run uuid, p_step text, p_hash text, p_mark text DEFAULT 'confirm', p_note text DEFAULT NULL, p_done_on date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.flow_runs; _s jsonb; _state jsonb;
BEGIN
  SELECT * INTO _r FROM public.flow_runs WHERE id = p_run FOR UPDATE;
  IF NOT FOUND OR NOT public._flow_can(_r.flow_key, true) THEN RAISE EXCEPTION '이 순서를 누를 권한이 없어요'; END IF;
  SELECT x INTO _s FROM jsonb_array_elements(public.flow_state(p_run)->'steps') x WHERE x->>'key' = p_step;
  IF _s IS NULL THEN RAISE EXCEPTION '없는 단계예요'; END IF;
  IF _s->>'state' = 'done' THEN RETURN public.flow_state(p_run); END IF;
  IF _s->>'state' = 'waiting' THEN RAISE EXCEPTION '앞 단계를 먼저 끝내 주세요'; END IF;
  IF _s->>'state' = 'blocked' THEN RAISE EXCEPTION '%', _s->'blocked'->0->>'text'; END IF;
  IF p_mark = 'skip' AND length(btrim(coalesce(p_note, ''))) < 2 THEN RAISE EXCEPTION '건너뛰는 이유를 적어 주세요'; END IF;
  IF _s->>'kind' = 'action' OR (_s->>'kind' = 'auto' AND p_mark <> 'skip') THEN RAISE EXCEPTION '이 단계는 자료가 맞으면 저절로 끝나요'; END IF;
  IF p_hash IS DISTINCT FROM _s->>'hash' THEN
    RAISE EXCEPTION '보는 사이에 숫자가 바뀌었어요. 다시 보고 눌러 주세요' USING HINT = 'flow_changed';
  END IF;
  UPDATE public.flow_marks SET undone_at = now(), undone_by_name = public._actor_name(auth.uid()), undo_reason = '숫자가 바뀌어 다시 확인'
   WHERE run_id = p_run AND step_key = p_step AND undone_at IS NULL;
  INSERT INTO public.flow_marks (run_id, step_key, mark, seen, seen_hash, note, done_on, actor_name)
  VALUES (p_run, p_step, p_mark, _s->'facts', p_hash, nullif(btrim(p_note), ''), p_done_on, public._actor_name(auth.uid()));
  _state := public.flow_state(p_run);
  UPDATE public.flow_runs SET status = CASE WHEN _state->>'now' IS NULL THEN 'done' ELSE 'doing' END,
         finished_at = CASE WHEN _state->>'now' IS NULL THEN now() END WHERE id = p_run;
  RETURN public.flow_state(p_run);
END $$;

CREATE FUNCTION public.flow_undo(p_run uuid, p_step text, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.flow_runs; _steps jsonb; _i int; _later text;
BEGIN
  SELECT * INTO _r FROM public.flow_runs WHERE id = p_run FOR UPDATE;
  IF NOT FOUND OR NOT public._flow_can(_r.flow_key, true) THEN RAISE EXCEPTION '이 순서를 되돌릴 권한이 없어요'; END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 2 THEN RAISE EXCEPTION '되돌리는 이유를 적어 주세요'; END IF;
  _steps := public.flow_state(p_run)->'steps';
  SELECT o INTO _i FROM jsonb_array_elements(_steps) WITH ORDINALITY x(e, o) WHERE e->>'key' = p_step;
  IF _i IS NULL THEN RAISE EXCEPTION '없는 단계예요'; END IF;
  SELECT e->>'key' INTO _later FROM jsonb_array_elements(_steps) WITH ORDINALITY x(e, o)
   WHERE o > _i AND e->>'state' = 'done' AND (e->>'kind' = 'action' OR e->'mark' <> 'null'::jsonb) ORDER BY o DESC LIMIT 1;
  IF _later IS NOT NULL THEN RAISE EXCEPTION '뒤에 끝낸 단계부터 되돌려 주세요' USING HINT = 'flow_later:' || _later; END IF;
  UPDATE public.flow_marks SET undone_at = now(), undone_by_name = public._actor_name(auth.uid()), undo_reason = btrim(p_reason)
   WHERE run_id = p_run AND step_key = p_step AND undone_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION '이 단계는 그 화면에서 되돌려요' USING HINT = 'flow_action'; END IF;
  UPDATE public.flow_runs SET status = 'doing', finished_at = NULL WHERE id = p_run;
  RETURN public.flow_state(p_run);
END $$;

-- 잘못 연 순서 접기 (이유 필수). 기록은 남고, 같은 일을 다시 열 수 있다
CREATE FUNCTION public.flow_cancel(p_run uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.flow_runs;
BEGIN
  SELECT * INTO _r FROM public.flow_runs WHERE id = p_run FOR UPDATE;
  IF NOT FOUND OR NOT public._flow_can(_r.flow_key, true) THEN RAISE EXCEPTION '이 순서를 그만둘 권한이 없어요'; END IF;
  IF _r.status = 'done' THEN RAISE EXCEPTION '이미 끝낸 순서예요. 고칠 단계를 되돌려 주세요'; END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 2 THEN RAISE EXCEPTION '그만두는 이유를 적어 주세요'; END IF;
  UPDATE public.flow_runs SET status = 'cancelled', finished_at = now(), cancel_reason = left(btrim(p_reason), 300) WHERE id = p_run;
END $$;

CREATE FUNCTION public.my_flows()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(public.flow_state(r.id) - 'steps' ORDER BY r.due_on NULLS LAST, r.started_at), '[]'::jsonb)
    FROM public.flow_runs r WHERE r.status = 'doing' AND public._flow_can(r.flow_key, false)
$$;

-- 「순서대로 하기」 첫 화면: 볼 수 있는 업무마다 하던 것과 지금 시작할 것
CREATE FUNCTION public.flow_board()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _k public.flow_kinds; _out jsonb := '[]'::jsonb; _sug jsonb; _runs jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인이 필요해요'; END IF;
  FOR _k IN SELECT * FROM public.flow_kinds WHERE is_active ORDER BY sort, key LOOP
    CONTINUE WHEN NOT public._flow_can(_k.key, false);
    SELECT coalesce(jsonb_agg(public.flow_state(r.id) - 'steps' ORDER BY r.due_on NULLS LAST, r.started_at), '[]'::jsonb) INTO _runs
      FROM public.flow_runs r WHERE r.flow_key = _k.key AND r.status = 'doing';
    EXECUTE format('SELECT public.%I()', '_flow_suggest_' || _k.key) INTO _sug;
    -- 이미 시작한 것은 뺀다
    SELECT coalesce(jsonb_agg(s ORDER BY o), '[]'::jsonb) INTO _sug FROM jsonb_array_elements(coalesce(_sug, '[]'::jsonb)) WITH ORDINALITY x(s, o)
     WHERE NOT EXISTS (SELECT 1 FROM public.flow_runs r WHERE r.flow_key = _k.key AND r.subject_key = s->>'subject'
                         AND r.company_id IS NOT DISTINCT FROM (s->>'company')::uuid AND r.status <> 'cancelled');
    _out := _out || jsonb_build_object('key', _k.key, 'title', _k.title, 'can', public._flow_can(_k.key, true), 'runs', _runs, 'suggest', _sug,
      'last', (SELECT jsonb_build_object('id', r.id, 'title', r.title, 'at', r.finished_at) FROM public.flow_runs r
                WHERE r.flow_key = _k.key AND r.status = 'done' ORDER BY r.finished_at DESC NULLS LAST LIMIT 1));
  END LOOP;
  RETURN _out;
END $$;

-- 자료가 바뀌어 끝난 순서도 상태를 맞춰 둔다 (자동·저장 단계는 flow_mark 를 거치지 않으므로 화면이 열 때 부른다)
CREATE FUNCTION public.flow_refresh(p_run uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s jsonb := public.flow_state(p_run); _done boolean := _s->>'now' IS NULL;
BEGIN
  IF _s->>'status' <> 'cancelled' AND (_s->>'status' = 'done') IS DISTINCT FROM _done THEN
    UPDATE public.flow_runs SET status = CASE WHEN _done THEN 'done' ELSE 'doing' END, finished_at = CASE WHEN _done THEN now() END WHERE id = p_run;
    _s := public.flow_state(p_run);
  END IF;
  RETURN _s;
END $$;

REVOKE ALL ON FUNCTION public._flow_can(text, boolean), public._flow_facts(text, text, uuid), public._flow_can_month_close(boolean),
  public._flow_suggest_month_close(), public._flow_facts_month_close(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.flow_state(uuid), public.flow_refresh(uuid), public.flow_board(), public.flow_open(text, text, text, uuid, date), public.flow_mark(uuid, text, text, text, text, date),
  public.flow_undo(uuid, text, text), public.flow_cancel(uuid, text), public.my_flows() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.flow_state(uuid), public.flow_refresh(uuid), public.flow_board(), public.flow_open(text, text, text, uuid, date), public.flow_mark(uuid, text, text, text, text, date),
  public.flow_undo(uuid, text, text), public.flow_cancel(uuid, text), public.my_flows() TO authenticated;

-- ═════════ 기한 모으기 ═════════
-- 기한 한 줄로 모으기: 법정·사내 기한만 새 표에 두고, 나머지(대출·검사·어음·결제일·약속·방문)는 원래 표에서 읽기만 한다.
CREATE TABLE public.due_sources (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{2,30}$'),
  sort int NOT NULL DEFAULT 100,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.due_rules (
  key text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{3,40}$'),
  title text NOT NULL CHECK (char_length(title) <= 60),
  area text NOT NULL CHECK (area IN ('세금', '4대보험', '노무', '등기·허가', '보험·계약', '사내')),
  months int[] NOT NULL CHECK (months <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12] AND cardinality(months) > 0),
  day int NOT NULL CHECK (day BETWEEN 1 AND 31),
  shift boolean NOT NULL DEFAULT true,
  entity_types text[] CHECK (entity_types <@ ARRAY['corp', 'sole']),
  audience text NOT NULL,
  flow_key text,
  url text CHECK (url IS NULL OR url LIKE '/%'),
  law text, source_url text, checked_on date,
  is_active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.due_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_key text REFERENCES public.due_rules(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  company_id uuid REFERENCES public.companies(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  area text NOT NULL,
  audience text NOT NULL,
  legal_on date NOT NULL,
  due_on date NOT NULL CHECK (due_on >= legal_on),
  amount bigint CHECK (amount >= 0),
  flow_key text, url text,
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'done', 'skip')),
  done_on date, done_by_name text, note text CHECK (char_length(note) <= 500),
  bank_transaction_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX due_items_one ON public.due_items
  (rule_key, coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), legal_on) WHERE rule_key IS NOT NULL;
CREATE INDEX due_items_open ON public.due_items (due_on) WHERE status = 'todo';
CREATE TABLE public.due_alerts (
  source text NOT NULL, source_id text NOT NULL, due_on date NOT NULL, stage text NOT NULL, user_id uuid NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(), delivered int NOT NULL DEFAULT 0, error text,
  PRIMARY KEY (source, source_id, due_on, stage, user_id)
);
ALTER TABLE public.due_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.due_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.due_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.due_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.due_sources, public.due_rules, public.due_items, public.due_alerts FROM PUBLIC, anon, authenticated;

-- audience = 'staff' | 'admin' | 권한 키. 한 곳에서만 판정한다
CREATE FUNCTION public._due_ok(p_uid uuid, p_audience text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_uid IS NOT NULL AND CASE p_audience
    WHEN 'staff' THEN public.is_staff(p_uid)
    WHEN 'admin' THEN public.has_role(p_uid, 'admin'::public.app_role)
    ELSE public.has_role(p_uid, 'admin'::public.app_role) OR public.has_permission(p_uid, p_audience) END
$$;

-- 규칙 → 그 기간의 할 일. 여러 번 불러도 같은 줄은 하나 (공휴일 표가 2028년까지라 그 뒤는 만들지 않는다)
CREATE FUNCTION public.due_items_fill(p_from date, p_to date)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '관리자만 할 수 있어요'; END IF;
  INSERT INTO public.due_items (rule_key, company_id, title, area, audience, legal_on, due_on, flow_key, url)
  SELECT r.key, c.id, concat_ws(' · ', r.title, c.company_name), r.area, r.audience, d.on_day,
         CASE WHEN r.shift THEN public._loan_business_day(d.on_day) ELSE d.on_day END, r.flow_key, r.url
    FROM public.due_rules r
    CROSS JOIN generate_series(date_trunc('month', p_from), least(p_to, DATE '2028-12-31'), interval '1 month') g(m)
    CROSS JOIN LATERAL (SELECT least(g.m::date + (r.day - 1), (g.m + interval '1 month - 1 day')::date) AS on_day) d
    LEFT JOIN public.companies c ON r.entity_types IS NOT NULL AND c.entity_type = ANY (r.entity_types)
   WHERE r.is_active AND extract(month FROM g.m)::int = ANY (r.months) AND d.on_day BETWEEN p_from AND p_to
     AND (r.entity_types IS NULL OR c.id IS NOT NULL)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

-- 아직 안 갚은 외상·어음 매입 (src/lib/purchases.ts allocatePayments 와 같은 규칙: 기초 → 오래된 매입 순서로 출금을 채운다)
-- 얀마 본사 것은 is_yanmar 로 알려 준다: 어음·정산서가 따로 세므로 부르는 쪽에서 뺀다 (같은 빚을 두 번 세지 않게)
CREATE FUNCTION public._purchase_open_dues()
RETURNS TABLE (id uuid, vendor_id uuid, vendor_name text, branch text, purchase_date date, due_date date, remaining bigint, is_yanmar boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH credit AS (
    SELECT p.*, v.opening_date, greatest(coalesce(v.opening_balance, 0), 0) AS opening, v.name AS vname
      FROM public.purchases p JOIN public.vendors v ON v.id = p.vendor_id
     WHERE p.payment_method IN ('외상', '어음') AND (v.opening_date IS NULL OR p.purchase_date > v.opening_date)
  ), paid AS (
    SELECT z.vendor_id, sum(z.amt) AS amt FROM (
      SELECT x.vendor_id, x.amount AS amt FROM public.vendor_payments x JOIN public.vendors v ON v.id = x.vendor_id
       WHERE v.opening_date IS NULL OR x.paid_date > v.opening_date
      UNION ALL SELECT c.vendor_id, c.total_amount FROM credit c WHERE c.is_return) z GROUP BY 1
  ), run AS (
    SELECT c.*, c.opening + sum(c.total_amount) OVER (PARTITION BY c.vendor_id ORDER BY c.purchase_date, c.created_at, c.id) AS cum
      FROM credit c WHERE NOT c.is_return
  )
  SELECT r.id, r.vendor_id, r.vname, r.branch, r.purchase_date, r.due_date,
         least(r.total_amount, greatest(0, r.cum - coalesce(d.amt, 0)))::bigint,
         regexp_replace(regexp_replace(lower(r.vname), '\(주\)|㈜|주식회사|\(유\)|유한회사', '', 'g'), '[^a-z0-9가-힣]', '', 'g')
           ~ '^(한국)?(얀마|yanmar)(농기)?(코리아|한국|korea)?(부품|제품|본사)*$'
    FROM run r LEFT JOIN paid d ON d.vendor_id = r.vendor_id
   WHERE least(r.total_amount, greatest(0, r.cum - coalesce(d.amt, 0))) > 0
$$;

CREATE FUNCTION public._yanmar_open_bills()
RETURNS TABLE (id uuid, branch text, due_on date, remaining bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT b.id, b.branch, b.due_on, (b.amount - coalesce(p.s, 0) - coalesce(k.s, 0))::bigint
    FROM public.yanmar_bills b
    LEFT JOIN LATERAL (SELECT sum(x.amount) s FROM public.yanmar_bill_payments x WHERE x.bill_id = b.id) p ON true
    LEFT JOIN LATERAL (SELECT sum(x.amount) s FROM public.yanmar_bills x WHERE x.parent_bill_id = b.id) k ON true
   WHERE b.settled_on IS NULL AND b.amount - coalesce(p.s, 0) - coalesce(k.s, 0) > 0
$$;

-- 기한이 나오는 곳(source) 하나 = due_sources 한 줄 + _due_feed_<key>(p_today, p_until). 아래 모으는 함수는 고치지 않는다.
-- audience = 볼 수 있는 사람('staff' | 'admin' | 권한 키), people = 꼭 이 사람들에게만 (null 이면 audience 전부). 제목에 금액·급여는 넣지 않는다.
CREATE FUNCTION public._due_feed_item(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.id::text, i.audience, NULL::uuid[], i.area, i.title, i.due_on, coalesce(CASE WHEN i.flow_key IS NOT NULL THEN '/flow/' || i.flow_key END, i.url, '/management')
    FROM public.due_items i WHERE i.status = 'todo' AND i.due_on <= p_until
$$;
CREATE FUNCTION public._due_feed_vehicle(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT v.id::text, 'view_assets', NULL::uuid[], '차량', '정기검사 · ' || v.name, v.inspection_due, '/assets?tab=vehicles'
    FROM public.assets_vehicles v WHERE v.status = '사용중' AND v.inspection_due <= p_until
$$;
CREATE FUNCTION public._due_feed_loan(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.id::text, 'view_bank', NULL::uuid[], '대출', '대출 만기 · ' || coalesce(nullif(l.nickname, ''), l.lender), l.maturity_date, '/bank?tab=loan&loan=' || l.id
    FROM public.loans l WHERE l.status = 'active' AND l.maturity_date <= p_until
$$;
CREATE FUNCTION public._due_feed_loan_interest(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.id::text, 'view_bank', NULL::uuid[], '대출', '이자 나가는 날 · ' || coalesce(nullif(l.nickname, ''), l.lender), n.d, '/bank?tab=loan&loan=' || l.id
    FROM public.loans l CROSS JOIN LATERAL (SELECT public.loan_next_interest(l.interest_day, l.interest_cycle_months, l.start_date, p_today) AS d) n
   WHERE l.status = 'active' AND n.d < l.maturity_date AND n.d <= p_until
$$;
CREATE FUNCTION public._due_feed_purchase(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT x.id::text, 'view_purchases', NULL::uuid[], '거래처', '외상 갚는 날 · ' || x.vendor_name, x.due_date, '/purchases?purchase=' || x.id
    FROM public._purchase_open_dues() x WHERE NOT x.is_yanmar AND x.due_date <= p_until
$$;
CREATE FUNCTION public._due_feed_bill(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT b.id::text, 'view_accounting', NULL::uuid[], '얀마', '어음 만기 · ' || b.branch, b.due_on, '/purchases?tab=settle'
    FROM public._yanmar_open_bills() b WHERE b.due_on <= p_until
$$;
CREATE FUNCTION public._due_feed_promise(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id::text, 'view_receivables', NULL::uuid[], '미수금', '입금 약속 · ' || c.name, p.promised_on, '/receivables?tab=promise'
    FROM public.receivable_promises p JOIN public.customers c ON c.id = p.customer_id
   WHERE p.status = 'open' AND p.promised_on BETWEEN p_today AND p_until
$$;
INSERT INTO public.due_sources (key, sort) VALUES ('item', 10), ('vehicle', 20), ('loan', 30), ('loan_interest', 40), ('purchase', 50), ('bill', 60), ('promise', 70);

CREATE FUNCTION public._due_feed_all(p_today date, p_until date)
RETURNS TABLE (source text, source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _k text;
BEGIN
  FOR _k IN SELECT s.key FROM public.due_sources s WHERE s.is_active ORDER BY s.sort, s.key LOOP
    RETURN QUERY EXECUTE format('SELECT %L::text, x.* FROM public.%I($1, $2) x', _k, '_due_feed_' || _k) USING p_today, p_until;
  END LOOP;
END $$;

-- 화면용: 내가 볼 수 있는 것만
CREATE FUNCTION public.due_feed(p_days int DEFAULT 14)
RETURNS TABLE (source text, source_id text, area text, title text, due_on date, days int, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH t AS (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date AS d),
  ok AS MATERIALIZED (SELECT a.audience, public._due_ok(auth.uid(), a.audience) AS y
                        FROM (SELECT DISTINCT f.audience FROM t, public._due_feed_all(t.d, t.d + least(greatest(p_days, 0), 120)) f) a)
  SELECT f.source, f.source_id, f.area, f.title, f.due_on, (f.due_on - t.d)::int, f.url
    FROM t CROSS JOIN LATERAL public._due_feed_all(t.d, t.d + least(greatest(p_days, 0), 120)) f JOIN ok ON ok.audience = f.audience AND ok.y
   WHERE f.people IS NULL OR auth.uid() = ANY (f.people)
   ORDER BY f.due_on, f.title
$$;

-- 아침 알림: 사람마다 한 통. 같은 (기한, 단계, 사람)은 한 번만. p_skip = 예전 알림 함수가 아직 맡는 것
CREATE FUNCTION public.claim_due_digest(p_today date DEFAULT NULL, p_skip text[] DEFAULT ARRAY['vehicle', 'loan', 'loan_interest'])
RETURNS TABLE (user_id uuid, n int, overdue int, titles text[])
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH t AS (SELECT coalesce(p_today, (now() AT TIME ZONE 'Asia/Seoul')::date) AS d),
  staged AS (
    SELECT f.*, (f.due_on - t.d) AS days,
           -- 하루 못 돌아도 다음 날 보낸다: 7~4일 전 d7, 3~2일 전 d3, 전날 d1, 그날 d0, 지나면 7일마다 late0, late1 …
           CASE WHEN f.due_on < t.d THEN 'late' || ((t.d - f.due_on - 1) / 7) WHEN f.due_on = t.d THEN 'd0'
                WHEN f.due_on - t.d = 1 THEN 'd1' WHEN f.due_on - t.d <= 3 THEN 'd3' ELSE 'd7' END AS stage
      FROM t CROSS JOIN LATERAL public._due_feed_all(t.d, t.d + 7) f WHERE NOT f.source = ANY (p_skip)
  ), who AS (
    SELECT DISTINCT u.user_id FROM public.user_roles u
     WHERE u.role IN ('admin'::public.app_role, 'employee'::public.app_role) AND public.is_staff(u.user_id)
  ), claimed AS (
    INSERT INTO public.due_alerts AS a (source, source_id, due_on, stage, user_id)
    SELECT s.source, s.source_id, s.due_on, s.stage, w.user_id FROM staged s CROSS JOIN who w
     WHERE (CASE WHEN s.people IS NULL THEN public._due_ok(w.user_id, s.audience) ELSE w.user_id = ANY (s.people) END)
    ON CONFLICT DO NOTHING RETURNING a.source, a.source_id, a.due_on, a.user_id
  )
  SELECT c.user_id, count(*)::int, (count(*) FILTER (WHERE s.days < 0))::int, (array_agg(s.title ORDER BY s.due_on))[1:3]
    FROM claimed c JOIN staged s USING (source, source_id, due_on) GROUP BY 1
$$;
REVOKE ALL ON FUNCTION public._due_ok(uuid, text), public._due_feed_all(date, date), public._due_feed_item(date, date), public._due_feed_vehicle(date, date), public._due_feed_loan(date, date), public._due_feed_loan_interest(date, date), public._due_feed_purchase(date, date), public._due_feed_bill(date, date), public._due_feed_promise(date, date), public._purchase_open_dues(), public._yanmar_open_bills(),
  public.claim_due_digest(date, text[]), public.due_items_fill(date, date), public.due_feed(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.due_feed(int), public.due_items_fill(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_digest(date, text[]) TO service_role;
