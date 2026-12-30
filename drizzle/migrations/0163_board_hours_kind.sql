-- 0163 작업현황판: 기계 사용시간 · 하는 일(새기계 세팅 / 분해수리) · 기다리는 부품을 줄마다 적는다.
-- 전산 전용 칸이다 (구글시트로 안 나가고, 시트 가져오기도 안 건드린다). 여섯 단계는 그대로다.

ALTER TABLE public.operation_rows
  ADD COLUMN IF NOT EXISTS machine_hours integer,
  ADD COLUMN IF NOT EXISTS work_kind text,
  ADD COLUMN IF NOT EXISTS waiting_for text;
COMMENT ON COLUMN public.operation_rows.machine_hours IS '기계 계기판의 사용시간. 수리내역(operation_repair_drafts.operating_hours)과 서로 따라간다 (전산 전용)';
COMMENT ON COLUMN public.operation_rows.work_kind IS '하는 일. 비어 있으면 자동: 재고 새 기계는 세팅, 나머지는 수리 (전산 전용)';
COMMENT ON COLUMN public.operation_rows.waiting_for IS '기다리는 부품·물건. 비어 있으면 안 기다림 (전산 전용)';
ALTER TABLE public.operation_rows DROP CONSTRAINT IF EXISTS operation_rows_shop_chk;
ALTER TABLE public.operation_rows ADD CONSTRAINT operation_rows_shop_chk CHECK (
  (machine_hours IS NULL OR machine_hours BETWEEN 0 AND 99999)
  AND (work_kind IS NULL OR work_kind IN ('수리', '세팅', '분해수리'))
  AND (waiting_for IS NULL OR char_length(btrim(waiting_for)) BETWEEN 1 AND 200));

-- (0159) 다른 손님 일이 들어오면 새 칸도 지운다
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
    -- 같이 새로 적어 보낸 값은 둔다
    IF NEW.machine_hours IS NOT DISTINCT FROM OLD.machine_hours THEN NEW.machine_hours := NULL; END IF;
    IF NEW.work_kind IS NOT DISTINCT FROM OLD.work_kind THEN NEW.work_kind := NULL; END IF;
    IF NEW.waiting_for IS NOT DISTINCT FROM OLD.waiting_for THEN NEW.waiting_for := NULL; END IF;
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

-- (0159) 새 칸 셋도 받는다
CREATE OR REPLACE FUNCTION public.save_board_job(p_row uuid, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE _r public.operation_rows; _bad text; _amount bigint; _consent text;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION '저장할 내용이 없어요'; END IF;
  SELECT k INTO _bad FROM jsonb_object_keys(p) k WHERE k NOT IN ('promised_on', 'plan_on', 'technician', 'diagnosis', 'quote_amount', 'consent', 'consent_how', 'told', 'machine_hours', 'work_kind', 'waiting_for') LIMIT 1;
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
    machine_hours = CASE WHEN p ? 'machine_hours' THEN nullif(p ->> 'machine_hours', '')::integer ELSE o.machine_hours END,
    work_kind = CASE WHEN p ? 'work_kind' THEN nullif(p ->> 'work_kind', '') ELSE o.work_kind END,
    waiting_for = CASE WHEN p ? 'waiting_for' THEN nullif(btrim(p ->> 'waiting_for'), '') ELSE o.waiting_for END,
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

-- (0159) 되살릴 때 새 칸도 같이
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
                                     promised_on, plan_on, diagnosis, quote_amount, quote_consent, quote_consent_how, quote_consent_at, quote_consent_by, told_what, told_at, told_by, machine_hours, work_kind, waiting_for)
  VALUES (_x.id, _x.branch, p_row_index, 'active', _x.status_label, _x.customer_name, _x.machine, _x.model, _x.phone, _x.address,
          _x.location, _x.technician, _x.requirements, _x.serial_number, _x.entry_date, _x.repair_start_date, _x.repair_done_date,
          _x.dispatch_date, _x.contacted, _x.contact_note, coalesce(_x.is_completed, false), _x.notes, _x.writer,
          coalesce(_x.priority, '보통'), coalesce(_born.at, now()), coalesce(_x.created_by, _born.user_id),
          _machine, coalesce(_x.insurance_work, false), coalesce(_x.general_work, true), _ins,
          CASE WHEN _machine IS NOT NULL OR _x.machine_id IS NULL THEN _x.prep_checks END, CASE WHEN _machine IS NOT NULL THEN _buyer END,
          _x.promised_on, _x.plan_on, _x.diagnosis, _x.quote_amount, _x.quote_consent, _x.quote_consent_how, _x.quote_consent_at, _x.quote_consent_by, _x.told_what, _x.told_at, _x.told_by, _x.machine_hours, _x.work_kind, _x.waiting_for)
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

-- 사용시간은 현황판과 수리내역 중 어디에 적어도 같다. 수리내역에서 지운 것(빈 값)은 현황판을 지우지 않는다
CREATE OR REPLACE FUNCTION public.board_hours_from_draft() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.operating_hours BETWEEN 1 AND 99999 AND (TG_OP = 'INSERT' OR NEW.operating_hours IS DISTINCT FROM OLD.operating_hours) THEN
    UPDATE public.operation_rows o SET machine_hours = NEW.operating_hours
     WHERE o.branch = NEW.branch AND o.row_index = NEW.row_index AND o.source_tab = 'active' AND NOT o.is_completed
       AND public._board_name(o.customer_name) = public._board_name(NEW.customer_name) AND o.machine_hours IS DISTINCT FROM NEW.operating_hours;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.board_hours_from_draft() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_board_hours_from_draft ON public.operation_repair_drafts;
CREATE TRIGGER trg_board_hours_from_draft AFTER INSERT OR UPDATE OF operating_hours ON public.operation_repair_drafts
  FOR EACH ROW EXECUTE FUNCTION public.board_hours_from_draft();

CREATE OR REPLACE FUNCTION public.board_hours_to_draft() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.operation_repair_drafts d SET operating_hours = NEW.machine_hours
   WHERE d.branch = NEW.branch AND d.row_index = NEW.row_index AND NOT coalesce(d.is_finalized, false)
     AND public._board_name(d.customer_name) = public._board_name(NEW.customer_name) AND d.operating_hours IS DISTINCT FROM NEW.machine_hours;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.board_hours_to_draft() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_board_hours_to_draft ON public.operation_rows;
CREATE TRIGGER trg_board_hours_to_draft AFTER UPDATE OF machine_hours ON public.operation_rows
  FOR EACH ROW WHEN (NEW.source_tab = 'active' AND OLD.machine_hours IS DISTINCT FROM NEW.machine_hours AND OLD.row_index = NEW.row_index)
  EXECUTE FUNCTION public.board_hours_to_draft();

-- 이미 수리내역에 적어 둔 시간을 진행 중인 줄에 옮긴다
UPDATE public.operation_rows o SET machine_hours = d.operating_hours
  FROM public.operation_repair_drafts d
 WHERE d.branch = o.branch AND d.row_index = o.row_index AND o.source_tab = 'active' AND NOT o.is_completed AND o.machine_hours IS NULL
   AND d.operating_hours BETWEEN 1 AND 99999 AND public._board_name(d.customer_name) = public._board_name(o.customer_name);
