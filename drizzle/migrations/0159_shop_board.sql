-- 0159 정비 현장: 작업현황판 한 줄에 약속한 날 · 하는 날 · 진단(예상 금액, 손님 답) · 나가기 전 확인 · 손님께 알림을 더한다.
-- 모두 전산 전용 칸이다 (구글시트로 나가지 않고, 시트 가져오기도 건드리지 않는다). 있는 줄은 그대로 두고 빈 칸만 생긴다.

ALTER TABLE public.operation_rows
  ADD COLUMN IF NOT EXISTS promised_on date,
  ADD COLUMN IF NOT EXISTS plan_on date,
  ADD COLUMN IF NOT EXISTS diagnosis text,
  ADD COLUMN IF NOT EXISTS quote_amount bigint,
  ADD COLUMN IF NOT EXISTS quote_consent text,
  ADD COLUMN IF NOT EXISTS quote_consent_how text,
  ADD COLUMN IF NOT EXISTS quote_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS quote_consent_by text,
  ADD COLUMN IF NOT EXISTS told_what text,
  ADD COLUMN IF NOT EXISTS told_at timestamptz,
  ADD COLUMN IF NOT EXISTS told_by text;

COMMENT ON COLUMN public.operation_rows.promised_on IS '손님께 다 된다고 약속한 날 (전산 전용)';
COMMENT ON COLUMN public.operation_rows.plan_on IS '이 작업을 하기로 한 날 = 하루 일감 (전산 전용)';
COMMENT ON COLUMN public.operation_rows.quote_amount IS '손님께 말씀드릴 예상 금액, 부가세 포함. 장부와 상관없다 (전산 전용)';

ALTER TABLE public.operation_rows DROP CONSTRAINT IF EXISTS operation_rows_job_chk;
ALTER TABLE public.operation_rows ADD CONSTRAINT operation_rows_job_chk CHECK (
  char_length(coalesce(diagnosis, '')) <= 1000
  AND (quote_amount IS NULL OR quote_amount BETWEEN 1 AND 1000000000)
  AND (quote_consent IS NULL OR (quote_consent IN ('동의', '안 함') AND quote_amount IS NOT NULL))
  AND (quote_consent_how IS NULL OR quote_consent_how IN ('전화', '만나서', '문자'))
  AND (told_what IS NULL OR told_what IN ('접수', '예상 금액', '부품', '약속 변경', '다 됨')));

CREATE INDEX IF NOT EXISTS operation_rows_promised_idx ON public.operation_rows (promised_on) WHERE promised_on IS NOT NULL AND NOT is_completed;

-- 조달 메모: 언제 시켰고 언제 오는지. 「왔다」는 지금처럼 is_done
ALTER TABLE public.repair_notes
  ADD COLUMN IF NOT EXISTS ordered_on date,
  ADD COLUMN IF NOT EXISTS ordered_by text,
  ADD COLUMN IF NOT EXISTS expected_on date;
ALTER TABLE public.repair_notes DROP CONSTRAINT IF EXISTS repair_notes_order_chk;
ALTER TABLE public.repair_notes ADD CONSTRAINT repair_notes_order_chk CHECK (expected_on IS NULL OR ordered_on IS NOT NULL);

-- 시킨 사람은 서버가 적는다
CREATE OR REPLACE FUNCTION public.repair_notes_order_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.ordered_on IS NULL THEN NEW.ordered_by := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.ordered_on IS NULL THEN NEW.ordered_by := public._actor_name(auth.uid());
  ELSE NEW.ordered_by := OLD.ordered_by;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.repair_notes_order_stamp() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_repair_notes_order_stamp ON public.repair_notes;
CREATE TRIGGER trg_repair_notes_order_stamp BEFORE INSERT OR UPDATE ON public.repair_notes FOR EACH ROW EXECUTE FUNCTION public.repair_notes_order_stamp();

-- 손님 이름 비교용 (괄호 글·띄어쓰기 빼고)
CREATE OR REPLACE FUNCTION public._board_name(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT lower(regexp_replace(regexp_replace(coalesce(p, ''), '\([^)]*\)|\[[^\]]*\]', '', 'g'), '[[:space:],.·]', '', 'g'))
$$;
REVOKE ALL ON FUNCTION public._board_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._board_name(text) TO authenticated, service_role;

-- 답·알림을 누가 언제 적었는지는 서버가 적고, 시트 가져오기로 같은 칸에 다른 손님 일이 들어오면 앞 손님의 약속·진단을 지운다
CREATE OR REPLACE FUNCTION public.operation_rows_job_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _phone_old text := regexp_replace(coalesce(OLD.phone, ''), '\D', '', 'g'); _phone_new text := regexp_replace(coalesce(NEW.phone, ''), '\D', '', 'g');
BEGIN
  IF (public._board_name(OLD.customer_name) <> public._board_name(NEW.customer_name)
        AND (_phone_old = '' OR _phone_old <> _phone_new)
        AND (OLD.model, OLD.machine, OLD.requirements) IS DISTINCT FROM (NEW.model, NEW.machine, NEW.requirements))
     OR (OLD.machine_id IS NOT NULL AND NEW.machine_id IS NOT NULL AND OLD.machine_id <> NEW.machine_id
        AND (OLD.model, OLD.serial_number) IS DISTINCT FROM (NEW.model, NEW.serial_number)) THEN
    NEW.promised_on := NULL; NEW.plan_on := NULL; NEW.diagnosis := NULL; NEW.quote_amount := NULL; NEW.quote_consent := NULL;
    NEW.told_what := NULL; NEW.told_at := NULL; NEW.told_by := NULL;
    IF OLD.machine_id IS NULL AND NEW.machine_id IS NULL THEN NEW.prep_checks := NULL; END IF;
  END IF;
  -- 예상 금액이 바뀌면 앞서 받은 답은 다른 금액에 한 답이라 다시 여쭤 봐야 한다
  IF NEW.quote_amount IS DISTINCT FROM OLD.quote_amount AND NEW.quote_consent_at IS NOT DISTINCT FROM OLD.quote_consent_at THEN NEW.quote_consent := NULL; END IF;
  IF NEW.quote_consent IS NULL THEN
    NEW.quote_consent_how := NULL; NEW.quote_consent_at := NULL; NEW.quote_consent_by := NULL;
  ELSIF (NEW.quote_consent, NEW.quote_consent_at) IS DISTINCT FROM (OLD.quote_consent, OLD.quote_consent_at) THEN
    NEW.quote_consent_at := now(); NEW.quote_consent_by := public._actor_name(auth.uid());
  ELSE NEW.quote_consent_by := OLD.quote_consent_by;
  END IF;
  IF NEW.told_what IS NULL THEN NEW.told_at := NULL; NEW.told_by := NULL;
  ELSIF NEW.told_at IS DISTINCT FROM OLD.told_at THEN NEW.told_at := now(); NEW.told_by := public._actor_name(auth.uid());
  ELSE NEW.told_by := OLD.told_by;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.operation_rows_job_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_operation_rows_job_guard ON public.operation_rows;
CREATE TRIGGER trg_operation_rows_job_guard BEFORE UPDATE ON public.operation_rows FOR EACH ROW EXECUTE FUNCTION public.operation_rows_job_guard();

-- 작업 챙기기 저장: 보낸 칸만 바꾼다 (다른 사람이 같은 때 다른 칸을 적어도 서로 안 지운다). 단계·장부·시트는 건드리지 않는다
CREATE OR REPLACE FUNCTION public.save_board_job(p_row uuid, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE _r public.operation_rows; _bad text; _amount bigint; _consent text;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION '저장할 내용이 없어요'; END IF;
  SELECT k INTO _bad FROM jsonb_object_keys(p) k WHERE k NOT IN ('promised_on', 'plan_on', 'technician', 'diagnosis', 'quote_amount', 'consent', 'consent_how', 'told') LIMIT 1;
  IF _bad IS NOT NULL THEN RAISE EXCEPTION '모르는 칸이에요: %', _bad; END IF;
  SELECT * INTO _r FROM public.operation_rows WHERE id = p_row AND source_tab = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '이 작업을 찾지 못했어요. 다른 사람이 지웠거나 옮겼을 수 있으니 새로고침해 주세요'; END IF;
  IF _r.is_completed THEN RAISE EXCEPTION '이미 출고 완료한 작업이에요'; END IF;
  _amount := CASE WHEN p ? 'quote_amount' THEN nullif(p ->> 'quote_amount', '')::bigint ELSE _r.quote_amount END;
  IF _amount IS NOT NULL AND _amount NOT BETWEEN 1 AND 1000000000 THEN RAISE EXCEPTION '예상 금액을 다시 확인해 주세요'; END IF;
  _consent := nullif(p ->> 'consent', '');
  IF _consent IS NOT NULL AND _consent NOT IN ('동의', '안 함') THEN RAISE EXCEPTION '손님 답은 「동의」나 「안 함」이에요'; END IF;
  IF _consent IS NOT NULL AND _amount IS NULL THEN RAISE EXCEPTION '예상 금액을 먼저 적어 주세요'; END IF;
  UPDATE public.operation_rows o SET
    promised_on = CASE WHEN p ? 'promised_on' THEN nullif(p ->> 'promised_on', '')::date ELSE o.promised_on END,
    plan_on = CASE WHEN p ? 'plan_on' THEN nullif(p ->> 'plan_on', '')::date ELSE o.plan_on END,
    technician = CASE WHEN p ? 'technician' THEN nullif(btrim(p ->> 'technician'), '') ELSE o.technician END,
    diagnosis = CASE WHEN p ? 'diagnosis' THEN nullif(btrim(p ->> 'diagnosis'), '') ELSE o.diagnosis END,
    quote_amount = _amount,
    quote_consent = CASE WHEN p ? 'consent' THEN _consent WHEN _amount IS NULL THEN NULL ELSE o.quote_consent END,
    quote_consent_how = CASE WHEN p ? 'consent' THEN nullif(p ->> 'consent_how', '') ELSE o.quote_consent_how END,
    quote_consent_at = CASE WHEN p ? 'consent' AND _consent IS NOT NULL THEN clock_timestamp() ELSE o.quote_consent_at END,
    told_what = CASE WHEN p ? 'told' THEN nullif(p ->> 'told', '') ELSE o.told_what END,
    told_at = CASE WHEN nullif(p ->> 'told', '') IS NOT NULL THEN clock_timestamp() ELSE o.told_at END
   WHERE o.id = p_row RETURNING * INTO _r;
  IF NOT FOUND THEN RAISE EXCEPTION '이 작업을 고칠 권한이 없어요'; END IF;
  RETURN to_jsonb(_r);
END $$;
REVOKE ALL ON FUNCTION public.save_board_job(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_board_job(uuid, jsonb) TO authenticated, service_role;

-- 나가기 전 확인: 재고 기계의 「출고 준비」 목록(prep_checks)을 손님 기계에도 쓴다. 손님 기계는 처음 열 때 기본 목록을 넣는다
ALTER TABLE public.board_prep_templates DROP CONSTRAINT IF EXISTS board_prep_templates_kind_check;
ALTER TABLE public.board_prep_templates ADD CONSTRAINT board_prep_templates_kind_check CHECK (kind IN ('new', 'used', 'customer'));
INSERT INTO public.board_prep_templates (kind, items, updated_by) VALUES
  ('customer', ARRAY['손님이 말한 고장이 고쳐졌는지 돌려 봄', '기름·물 새는 곳 없음', '볼트·덮개 다 조임', '경고등·에러코드 없음', '공구·바꾼 헌 부품 치움'], NULL)
ON CONFLICT (kind) DO NOTHING;

CREATE OR REPLACE FUNCTION public.start_board_check(p_row uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE _r public.operation_rows; _items text[];
BEGIN
  SELECT * INTO _r FROM public.operation_rows WHERE id = p_row AND NOT is_completed FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '작업을 찾지 못했어요. 새로고침해 주세요'; END IF;
  IF jsonb_array_length(coalesce(_r.prep_checks, '[]'::jsonb)) > 0 THEN RETURN _r.prep_checks; END IF;
  IF _r.machine_id IS NOT NULL THEN RAISE EXCEPTION '재고 기계는 「출고 준비」에서 해 주세요'; END IF;
  SELECT t.items INTO _items FROM public.board_prep_templates t WHERE t.kind = 'customer';
  IF coalesce(cardinality(_items), 0) = 0 THEN RAISE EXCEPTION '확인할 목록이 비어 있어요. 관리자가 기본 목록을 적어 주세요'; END IF;
  UPDATE public.operation_rows SET prep_checks = (
    SELECT jsonb_agg(jsonb_build_object('k', substr(md5(random()::text || n::text), 1, 8), 'label', x, 'done_at', NULL, 'done_by', NULL) ORDER BY n) FROM unnest(_items) WITH ORDINALITY u(x, n))
   WHERE id = p_row RETURNING prep_checks INTO _r.prep_checks;
  RETURN _r.prep_checks;
END $$;
REVOKE ALL ON FUNCTION public.start_board_check(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_board_check(uuid) TO authenticated, service_role;

-- (0091) 손님 기계 줄을 재고 기계로 바꾸면 손님 기계용 목록 대신 재고 기계 목록으로 시작한다. 그 밖은 그대로
CREATE OR REPLACE FUNCTION public.operation_rows_prep_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
begin
  if tg_op = 'UPDATE' and old.machine_id is not null and new.machine_id is null then
    new.prep_checks := null;
    new.buyer_customer_id := null;
  elsif new.machine_id is not null
        and (tg_op = 'INSERT' or old.machine_id is distinct from new.machine_id) then
    if tg_op = 'UPDATE' then
      new.prep_checks := null;
      if old.machine_id is not null then new.buyer_customer_id := null; end if;
    end if;
    if new.prep_checks is null then
      new.prep_checks := public._prep_template_for(new.machine_id);
    end if;
  end if;
  return new;
end
$function$;
REVOKE ALL ON FUNCTION public.operation_rows_prep_sync() FROM PUBLIC, anon, authenticated;

-- (0083) 지운 작업을 되살릴 때 약속·진단·확인·알림도 같이. 더한 칸 말고는 그대로
CREATE OR REPLACE FUNCTION public.restore_operation_row(p_log_id bigint, p_row_index integer)
 RETURNS operation_rows
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  _a public.audit_log;
  _x public.operation_rows;
  _born public.audit_log;
  _r public.operation_rows;
  _machine uuid;
  _ins uuid;
  _buyer uuid;
BEGIN
  SELECT * INTO _a FROM public.audit_log WHERE id = p_log_id AND table_name = 'operation_rows' AND action = '삭제';
  IF NOT FOUND THEN RAISE EXCEPTION '지운 기록을 찾지 못했어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.operation_rows WHERE id::text = _a.row_id) THEN
    RAISE EXCEPTION '이미 되살린 작업이에요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.audit_log o WHERE o.table_name = 'onsite_visits' AND o.action = '등록' AND o.at = _a.at
               AND o.user_id IS NOT DISTINCT FROM _a.user_id) THEN
    RAISE EXCEPTION '방문수리로 옮긴 작업이에요. 방문수리 화면에서 찾아 주세요';
  END IF;
  IF p_row_index IS NULL THEN RAISE EXCEPTION '행 번호가 없어요'; END IF;

  _x := jsonb_populate_record(NULL::public.operation_rows, _a.changed);
  IF _x.id IS NULL OR _x.branch IS NULL THEN RAISE EXCEPTION '지운 기록에 작업 내용이 없어요'; END IF;
  SELECT * INTO _born FROM public.audit_log
   WHERE table_name = 'operation_rows' AND row_id = _a.row_id AND action = '등록' ORDER BY at LIMIT 1;
  SELECT m.id INTO _machine FROM public.machines m WHERE m.id = _x.machine_id;
  SELECT i.id INTO _ins FROM public.insurance_repairs i
   WHERE i.id = _x.insurance_repair_id
     AND NOT EXISTS (SELECT 1 FROM public.operation_rows o WHERE o.insurance_repair_id = i.id);
  SELECT c.id INTO _buyer FROM public.customers c WHERE c.id = _x.buyer_customer_id;

  INSERT INTO public.operation_rows (id, branch, row_index, source_tab, status_label, customer_name, machine, model, phone, address,
                                     location, technician, requirements, serial_number, entry_date, repair_start_date, repair_done_date,
                                     dispatch_date, contacted, contact_note, is_completed, notes, writer, priority, created_at, created_by,
                                     machine_id, insurance_work, general_work, insurance_repair_id, prep_checks, buyer_customer_id,
                                     promised_on, plan_on, diagnosis, quote_amount, quote_consent, quote_consent_how, quote_consent_at, quote_consent_by, told_what, told_at, told_by)
  VALUES (_x.id, _x.branch, p_row_index, 'active', _x.status_label, _x.customer_name, _x.machine, _x.model, _x.phone, _x.address,
          _x.location, _x.technician, _x.requirements, _x.serial_number, _x.entry_date, _x.repair_start_date, _x.repair_done_date,
          _x.dispatch_date, _x.contacted, _x.contact_note, coalesce(_x.is_completed, false), _x.notes, _x.writer,
          coalesce(_x.priority, '보통'), coalesce(_born.at, now()), coalesce(_x.created_by, _born.user_id),
          _machine, coalesce(_x.insurance_work, false), coalesce(_x.general_work, true), _ins,
          CASE WHEN _machine IS NOT NULL OR _x.machine_id IS NULL THEN _x.prep_checks END, CASE WHEN _machine IS NOT NULL THEN _buyer END,
          _x.promised_on, _x.plan_on, _x.diagnosis, _x.quote_amount, _x.quote_consent, _x.quote_consent_how, _x.quote_consent_at, _x.quote_consent_by, _x.told_what, _x.told_at, _x.told_by)
  RETURNING * INTO _r;

  IF _x.row_index IS NOT NULL AND _x.row_index IS DISTINCT FROM p_row_index
     AND NOT EXISTS (SELECT 1 FROM public.operation_rows o WHERE o.branch = _x.branch AND o.source_tab = 'active'
                       AND o.row_index = _x.row_index) THEN
    UPDATE public.repair_notes SET row_index = p_row_index WHERE branch = _x.branch AND row_index = _x.row_index;
    UPDATE public.operation_repair_drafts SET row_index = p_row_index
     WHERE branch = _x.branch AND row_index = _x.row_index
       AND NOT EXISTS (SELECT 1 FROM public.operation_repair_drafts d WHERE d.branch = _x.branch AND d.row_index = p_row_index);
    UPDATE public.sheet_assignments SET row_index = p_row_index
     WHERE branch = _x.branch AND row_index = _x.row_index
       AND NOT EXISTS (SELECT 1 FROM public.sheet_assignments s WHERE s.branch = _x.branch AND s.row_index = p_row_index);
  END IF;
  RETURN _r;
END
$function$;
REVOKE ALL ON FUNCTION public.restore_operation_row(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_operation_row(bigint, integer) TO authenticated, service_role;

-- 다가오는 기한: 손님께 약속한 날. 고치는 기사에게만 보이고(정한 기사가 없으면 올린 사람), 수리가 끝나면 빠진다
CREATE OR REPLACE FUNCTION public._due_feed_board(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT o.id::text, 'view_operations',
         coalesce((SELECT array_agg(e.user_id) FROM public.employees e WHERE e.user_id IS NOT NULL AND coalesce(e.is_active, true)
             AND e.name = ANY (regexp_split_to_array(btrim(o.technician), '\s*[,/·&+×]\s*|\s+'))), CASE WHEN o.created_by IS NOT NULL THEN ARRAY[o.created_by] END),
         '작업현황판', '수리 약속 · ' || concat_ws(' ', o.customer_name, coalesce(nullif(o.model, ''), nullif(o.machine, ''))), o.promised_on, '/dashboard/operations?job=' || o.id
    FROM public.operation_rows o
   WHERE o.source_tab = 'active' AND NOT o.is_completed AND o.promised_on BETWEEN p_today - 14 AND p_until AND coalesce(btrim(o.customer_name), '') <> ''
     AND public._ask_stage(o.status_label, o.entry_date, o.repair_start_date, o.repair_done_date, o.dispatch_date) IN ('입고대기', '수리대기', '수리중')
$$;
REVOKE ALL ON FUNCTION public._due_feed_board(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._due_feed_board(date, date) TO service_role;
INSERT INTO public.due_sources (key, sort) VALUES ('board', 45) ON CONFLICT (key) DO NOTHING;
