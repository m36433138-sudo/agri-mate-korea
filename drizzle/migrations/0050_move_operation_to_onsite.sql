-- 작업현황판 → 방문수리: 기계를 들이지 않고 현장에서 고치기로 한 작업을 방문수리로 옮긴다.
-- 한 트랜잭션에서 방문수리 줄을 만들고 작업현황판 줄을 지운다 (둘 다 변경 기록에 남는다).
-- SECURITY INVOKER: 방문수리 쓰기 권한(manage_onsite 또는 관리자)이 없으면 RLS가 막는다.
CREATE OR REPLACE FUNCTION public.move_operation_to_onsite(p_branch text, p_row_index integer, p_visit jsonb)
RETURNS public.onsite_visits LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  _op public.operation_rows;
  _d public.operation_repair_drafts;
  _v public.onsite_visits;
BEGIN
  SELECT * INTO _op FROM public.operation_rows
   WHERE branch = p_branch AND source_tab = 'active' AND row_index = p_row_index FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '작업현황판에서 이미 빠진 작업이에요. 새로고침해 주세요'; END IF;

  -- 기사가 가져간 부품·수리 내용을 적어 둔 작업은 옮기면 기록이 갈 곳이 없다
  SELECT * INTO _d FROM public.operation_repair_drafts WHERE branch = p_branch AND row_index = p_row_index;
  IF FOUND THEN
    IF coalesce(_d.is_finalized, false) = false AND (btrim(coalesce(_d.description, '')) <> ''
       OR EXISTS (SELECT 1 FROM public.operation_repair_draft_parts WHERE draft_id = _d.id)) THEN
      RAISE EXCEPTION '수리내역이 적혀 있는 작업이에요. 수리이력으로 전환하거나 수리내역을 지운 뒤 옮겨 주세요';
    END IF;
    DELETE FROM public.operation_repair_drafts WHERE id = _d.id;
  END IF;

  INSERT INTO public.onsite_visits (status, category, branch, priority, requested, customer_name, phone, address, detail,
                                    machine, model, technician, scheduled_on, completed_on, customer_id, created_by, updated_by)
  SELECT coalesce(x.status, '대기'), coalesce(x.category, '출장'), coalesce(x.branch, _op.branch), x.priority, x.requested,
         coalesce(nullif(btrim(x.customer_name), ''), _op.customer_name), x.phone, x.address, x.detail,
         x.machine, x.model, x.technician, x.scheduled_on, x.completed_on, x.customer_id, auth.uid(), auth.uid()
    FROM jsonb_populate_record(NULL::public.onsite_visits, p_visit) x
  RETURNING * INTO _v;

  -- 조달 메모는 화면에서 요청 내용에 옮겨 적었다. 같은 줄 번호가 다시 쓰여도 엉뚱한 작업에 붙지 않게 지운다.
  DELETE FROM public.repair_notes WHERE branch = p_branch AND row_index = p_row_index;
  DELETE FROM public.operation_rows WHERE id = _op.id;
  RETURN _v;
END $$;
REVOKE ALL ON FUNCTION public.move_operation_to_onsite(text, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_operation_to_onsite(text, integer, jsonb) TO authenticated;
