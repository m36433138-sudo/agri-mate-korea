-- 재고(중고) 기계 수리를 한곳에: 작업현황판 줄 ↔ 수리이력 ↔ 중고기계 원가
--
-- 1) 같은 날 팔았다가 다시 들여온 기계: 들여온 뒤에 적은 수리는 그 판매의 원가가 아니라 지금 재고의 원가다.
--    (전에는 날짜만 봐서, 같은 날 다시 인수한 기계의 수리가 이미 끝난 판매로 들어가 중고기계 화면에서 사라졌다)
CREATE OR REPLACE FUNCTION public._stock_repair_sale(p_machine uuid, p_date date, p_created timestamptz)
RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT h.id FROM public.machine_sales_history h
   WHERE h.machine_id = p_machine AND h.event_type = 'sale' AND h.event_date >= p_date AND NOT public._sale_cancelled(h.id)
     AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history t
                      WHERE t.machine_id = h.machine_id AND t.event_type = 'trade_in'
                        AND t.created_at > h.created_at AND t.event_date <= p_date AND t.created_at < p_created)
   ORDER BY h.event_date, h.created_at LIMIT 1
$$;
REVOKE ALL ON FUNCTION public._stock_repair_sale(uuid, date, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._stock_repair_sale(uuid, date, timestamptz) TO authenticated;
CREATE OR REPLACE FUNCTION public._stock_repair_sums(p_machine uuid, p_sale uuid, p_until date DEFAULT NULL)
RETURNS TABLE(n int, parts bigint, labor bigint) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT count(*)::int,
         coalesce(sum(round(coalesce((SELECT sum(rp.quantity * rp.unit_price) FROM public.repair_parts rp WHERE rp.repair_id = r.id), 0))), 0)::bigint,
         coalesce(sum(coalesce(r.labor_cost, 0)), 0)::bigint
    FROM public.repairs r
   WHERE r.machine_id = p_machine AND r.stock_repair
     AND CASE WHEN p_until IS NOT NULL THEN r.repair_date <= p_until
              ELSE public._stock_repair_sale(r.machine_id, r.repair_date, r.created_at) IS NOT DISTINCT FROM p_sale END
$$;
-- 2) 수리가 끝난 재고 기계: 이미 수리이력에 올린 수리를 작업현황판 줄의 수리로 확인한다 (한 번에: 잇기 · 빈칸 채우기 · 출고 전 할 일).
--    p = {row_id, repair_id, technician?, hours?, prep_key?}. 기사·시간은 수리이력이 비어 있을 때만 채운다.
CREATE OR REPLACE FUNCTION public.confirm_board_repair(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  o public.operation_rows%ROWTYPE; r public.repairs%ROWTYPE; d public.operation_repair_drafts%ROWTYPE;
  v_tech text := nullif(btrim(p->>'technician'), ''); v_hours int := nullif(p->>'hours', '')::int; v_key text := nullif(p->>'prep_key', '');
  v_filled boolean := false; v_need boolean;
BEGIN
  SELECT * INTO o FROM public.operation_rows WHERE id = (p->>'row_id')::uuid FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION '작업현황판에서 이 작업을 찾지 못했어요. 새로고침해 주세요'; END IF;
  IF o.machine_id IS NULL THEN RAISE EXCEPTION '재고 기계와 이어진 작업이 아니에요'; END IF;
  SELECT * INTO r FROM public.repairs WHERE id = (p->>'repair_id')::uuid;
  IF r.id IS NULL THEN RAISE EXCEPTION '수리이력에서 이 수리를 찾지 못했어요. 새로고침해 주세요'; END IF;
  IF r.machine_id IS DISTINCT FROM o.machine_id OR NOT coalesce(r.stock_repair, false) THEN
    RAISE EXCEPTION '이 작업의 기계에 한 재고 수리가 아니에요';
  END IF;

  SELECT * INTO d FROM public.operation_repair_drafts WHERE branch = o.branch AND row_index = o.row_index FOR UPDATE;
  IF d.repair_id IS NOT NULL AND d.repair_id <> r.id THEN
    RAISE EXCEPTION '이 작업은 이미 다른 수리로 확인했어요. 먼저 「확인 풀기」를 눌러 주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.operation_repair_drafts x WHERE x.repair_id = r.id AND x.id IS DISTINCT FROM d.id) THEN
    RAISE EXCEPTION '이 수리는 작업현황판의 다른 작업과 이미 이어져 있어요';
  END IF;

  v_need := (v_tech IS NOT NULL AND nullif(btrim(r.technician), '') IS NULL) OR (v_hours > 0 AND coalesce(r.operating_hours, 0) = 0);
  IF v_need THEN
    UPDATE public.repairs SET
      technician = coalesce(nullif(btrim(technician), ''), v_tech),
      operating_hours = CASE WHEN coalesce(operating_hours, 0) = 0 AND v_hours > 0 THEN v_hours ELSE operating_hours END
     WHERE id = r.id;
    v_filled := FOUND;   -- 수리이력을 고칠 권한이 없으면 채우지 못하고 잇기만 한다
  END IF;

  INSERT INTO public.operation_repair_drafts (branch, row_index, customer_name, machine_type, model, technician, repair_id, is_finalized, converted_at, updated_at)
  VALUES (o.branch, o.row_index, o.customer_name, o.machine, o.model, coalesce(v_tech, o.technician), r.id, true, now(), now())
  ON CONFLICT (branch, row_index) DO UPDATE SET repair_id = EXCLUDED.repair_id, is_finalized = true, converted_at = now(), updated_at = now();

  IF v_key IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(o.prep_checks, '[]'::jsonb)) x WHERE x->>'k' = v_key) THEN
    PERFORM public.set_prep_check(o.id, v_key, true);
  END IF;
  RETURN jsonb_build_object('repair_id', r.id, 'filled', v_filled, 'fill_skipped', v_need AND NOT v_filled);
END $$;
REVOKE ALL ON FUNCTION public.confirm_board_repair(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_board_repair(jsonb) TO authenticated;
