-- 작업현황판: 입력자(올린 사람)는 저장할 때 자동으로 적고, 누가 올리고·고치고·지웠는지 변경 기록으로 보여 준다.
-- 지점을 옮겨도 같은 작업으로 고치고(조달 메모·수리내역·배정이 따라감), 지운 작업은 변경 기록에서 되살린다.

ALTER TABLE public.operation_rows ADD COLUMN IF NOT EXISTS created_by uuid;

-- 올린 사람: 등록한 계정(created_by, 없으면 로그인한 사람)의 직원 이름, 직원 정보가 없으면 이메일 꼴이 아닌 표시 이름.
-- 한 번 적힌 입력자는 바뀌지 않는다(수정·시트 가져오기로 지워지거나 덮어써지지 않게). created_by도 처음 값 그대로.
-- 다만 시트 가져오기로 같은 줄에 다른 손님 작업이 들어오면(시트 줄이 밀린 경우) 그 줄의 입력자를 따른다.
CREATE OR REPLACE FUNCTION public.operation_rows_stamp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _me text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(NEW.created_by, auth.uid());
    IF nullif(btrim(coalesce(NEW.writer, '')), '') IS NULL AND NEW.created_by IS NOT NULL THEN
      SELECT e.name INTO _me FROM public.employees e WHERE e.user_id = NEW.created_by ORDER BY e.created_at LIMIT 1;
      IF nullif(btrim(coalesce(_me, '')), '') IS NULL THEN
        SELECT p.display_name INTO _me FROM public.profiles p WHERE p.id = NEW.created_by AND coalesce(p.display_name, '') NOT LIKE '%@%';
      END IF;
      NEW.writer := nullif(btrim(coalesce(_me, '')), '');
    END IF;
  ELSE
    NEW.created_by := OLD.created_by;
    IF nullif(btrim(coalesce(OLD.writer, '')), '') IS NOT NULL
       AND NOT (NEW.customer_name IS DISTINCT FROM OLD.customer_name
                AND nullif(btrim(coalesce(NEW.writer, '')), '') IS NOT NULL) THEN
      NEW.writer := OLD.writer;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.operation_rows_stamp() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_operation_rows_stamp ON public.operation_rows;
CREATE TRIGGER trg_operation_rows_stamp BEFORE INSERT OR UPDATE ON public.operation_rows
  FOR EACH ROW EXECUTE FUNCTION public.operation_rows_stamp();

-- 지점을 옮기면(지점·행 번호가 바뀌면) 그 작업의 조달 메모·수리내역·배정이 따라간다. 옮길 자리에 이미 있으면 건드리지 않는다.
CREATE OR REPLACE FUNCTION public.operation_rows_follow_key()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.branch IS DISTINCT FROM OLD.branch OR NEW.row_index IS DISTINCT FROM OLD.row_index THEN
    UPDATE public.repair_notes SET branch = NEW.branch, row_index = NEW.row_index
     WHERE branch = OLD.branch AND row_index = OLD.row_index;
    UPDATE public.operation_repair_drafts SET branch = NEW.branch, row_index = NEW.row_index
     WHERE branch = OLD.branch AND row_index = OLD.row_index
       AND NOT EXISTS (SELECT 1 FROM public.operation_repair_drafts d WHERE d.branch = NEW.branch AND d.row_index = NEW.row_index);
    UPDATE public.sheet_assignments SET branch = NEW.branch, row_index = NEW.row_index
     WHERE branch = OLD.branch AND row_index = OLD.row_index
       AND NOT EXISTS (SELECT 1 FROM public.sheet_assignments s WHERE s.branch = NEW.branch AND s.row_index = NEW.row_index);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.operation_rows_follow_key() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_operation_rows_follow_key ON public.operation_rows;
CREATE TRIGGER trg_operation_rows_follow_key AFTER UPDATE OF branch, row_index ON public.operation_rows
  FOR EACH ROW EXECUTE FUNCTION public.operation_rows_follow_key();

-- 작업현황판 변경 기록: 최근 것부터, 각 줄에 그 작업이 누구 것인지(지금 값, 없으면 마지막 등록·삭제 때 값)와
-- 방문수리로 옮긴 삭제인지(같은 순간에 같은 사람이 방문수리를 등록)를 붙인다. INVOKER라 변경 기록 RLS가 그대로 적용된다.
CREATE OR REPLACE FUNCTION public.operation_log(p_before timestamptz DEFAULT NULL, p_limit integer DEFAULT 100, p_action text DEFAULT NULL)
RETURNS TABLE(id bigint, row_id text, action text, changed jsonb, user_id uuid, at timestamptz,
              customer_name text, machine text, model text, branch text, status_label text,
              moved_to_onsite boolean, row_alive boolean)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT a.id, a.row_id, a.action, a.changed, a.user_id, a.at,
         coalesce(r.customer_name, s.changed->>'customer_name'),
         coalesce(r.machine, s.changed->>'machine'),
         coalesce(r.model, s.changed->>'model'),
         coalesce(r.branch, s.changed->>'branch'),
         coalesce(r.status_label, s.changed->>'status_label'),
         (a.action = '삭제' AND EXISTS (
           SELECT 1 FROM public.audit_log o
            WHERE o.table_name = 'onsite_visits' AND o.action = '등록' AND o.at = a.at
              AND o.user_id IS NOT DISTINCT FROM a.user_id)),
         (r.id IS NOT NULL)
    FROM public.audit_log a
    LEFT JOIN public.operation_rows r ON r.id::text = a.row_id
    LEFT JOIN LATERAL (
      SELECT x.changed FROM public.audit_log x
       WHERE x.table_name = 'operation_rows' AND x.row_id = a.row_id AND x.action IN ('등록', '삭제')
       ORDER BY x.at DESC LIMIT 1
    ) s ON r.id IS NULL
   WHERE a.table_name = 'operation_rows'
     AND (p_before IS NULL OR a.at < p_before)
     AND (p_action IS NULL OR a.action = p_action)
   ORDER BY a.at DESC, a.id DESC
   LIMIT least(greatest(coalesce(p_limit, 100), 1), 500)
$$;
REVOKE ALL ON FUNCTION public.operation_log(timestamptz, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.operation_log(timestamptz, integer, text) TO authenticated;

-- 지운 작업 되살리기: 삭제 기록에 남은 값으로 같은 작업(같은 id라 기록이 이어짐)을 다시 넣는다.
-- 행 번호는 화면이 시트 백업에 새로 붙인 번호(실패하면 앱 전용 음수). 예전 자리를 아무도 안 쓰면 조달 메모·수리내역도 다시 붙인다.
-- 방문수리로 옮긴 작업은 되살리지 않는다. INVOKER라 작업현황판 RLS(직원)가 그대로 적용된다.
CREATE OR REPLACE FUNCTION public.restore_operation_row(p_log_id bigint, p_row_index integer)
RETURNS public.operation_rows
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  _a public.audit_log;
  _x public.operation_rows;
  _born public.audit_log;
  _r public.operation_rows;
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

  INSERT INTO public.operation_rows (id, branch, row_index, source_tab, status_label, customer_name, machine, model, phone, address,
                                     location, technician, requirements, serial_number, entry_date, repair_start_date, repair_done_date,
                                     dispatch_date, contacted, contact_note, is_completed, notes, writer, priority, created_at, created_by)
  VALUES (_x.id, _x.branch, p_row_index, 'active', _x.status_label, _x.customer_name, _x.machine, _x.model, _x.phone, _x.address,
          _x.location, _x.technician, _x.requirements, _x.serial_number, _x.entry_date, _x.repair_start_date, _x.repair_done_date,
          _x.dispatch_date, _x.contacted, _x.contact_note, coalesce(_x.is_completed, false), _x.notes, _x.writer,
          coalesce(_x.priority, '보통'), coalesce(_born.at, now()), coalesce(_x.created_by, _born.user_id))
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
$$;
REVOKE ALL ON FUNCTION public.restore_operation_row(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_operation_row(bigint, integer) TO authenticated;
