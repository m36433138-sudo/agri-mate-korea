-- 재고 작업기를 기계에 달기 / 떼기
-- 승용 이앙기용 측조시비기(FT06·FT08)처럼 기계와 같이 들어와 기계에 달려 나가는 작업기는
-- 매입 때 기계관리(machines)에 재고로 한 대 들어온다. 「재고에서 달기」는 그 재고 한 대를
-- 이앙기·트랙터의 작업기(machine_attachments)로 옮기고, 기계가 팔리면 작업기도 같이 넘어간다.
-- 원래 machines 행·매입 줄·사진·원가는 from_stock 에 남겨 「재고로 되돌리기」가 같은 id로 되살린다.

ALTER TABLE public.machine_attachments ADD COLUMN IF NOT EXISTS from_stock jsonb;
COMMENT ON COLUMN public.machine_attachments.from_stock IS
  '재고(기계관리)에서 옮겨 단 작업기: 원래 machines 행, 매입 줄 id, 사진 행, 원가표, 기계 원가에 더한 금액 (재고로 되돌릴 때 쓴다)';

-- 작업기 달기·떼기는 옮기는 것이라 휴지통에 넣지 않는다 (되살리면 재고와 작업기가 겹친다)
CREATE OR REPLACE FUNCTION public.trash_capture()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE o jsonb;
BEGIN
  IF coalesce(current_setting('app.restoring', true), '') = 'on'
     OR coalesce(current_setting('app.trash_skip', true), '') = 'on' THEN RETURN NULL; END IF;
  o := to_jsonb(OLD) - 'resident_number' - 'customer_ssn';
  INSERT INTO public.deleted_rows (table_name, row_id, data, deleted_by)
  VALUES (TG_TABLE_NAME, o->>'id', o, auth.uid());
  RETURN NULL;
END $function$;

-- 권한 확인 없이 옮기는 본체 (운영 정리와 아래 RPC가 같이 쓴다)
CREATE OR REPLACE FUNCTION public._mount_stock_attachment(p_host uuid, p_unit uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  h public.machines;
  u public.machines;
  c public.attachment_catalog;
  s public.machine_sale_costs;
  v_items uuid[];
  v_photos jsonb;
  v_cost numeric := 0;
  v_added numeric := 0;
  v_label text;
  v_serial text;
  v_id uuid;
BEGIN
  IF p_host IS NULL OR p_unit IS NULL THEN RAISE EXCEPTION '기계와 작업기를 골라 주세요'; END IF;
  IF p_host = p_unit THEN RAISE EXCEPTION '같은 기계에는 달 수 없어요'; END IF;
  SELECT * INTO h FROM public.machines WHERE id = p_host FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '작업기를 달 기계를 찾지 못했어요'; END IF;
  SELECT * INTO u FROM public.machines WHERE id = p_unit FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '재고 작업기를 찾지 못했어요 (이미 달았을 수 있어요)'; END IF;
  IF u.status IS DISTINCT FROM '재고중' THEN
    RAISE EXCEPTION '재고중인 작업기만 달 수 있어요 (지금 상태: %)', coalesce(u.status, '없음');
  END IF;
  IF u.classification IN ('농업용트랙터', '콤바인', '이앙기') THEN
    RAISE EXCEPTION '트랙터·콤바인·이앙기는 작업기로 달 수 없어요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.repairs WHERE machine_id = p_unit)
     OR EXISTS (SELECT 1 FROM public.repair_logs WHERE machine_id = p_unit)
     OR EXISTS (SELECT 1 FROM public.documents WHERE machine_id = p_unit) THEN
    RAISE EXCEPTION '수리 이력이나 문서가 있는 기계라 작업기로 옮길 수 없어요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.machine_sales_history WHERE machine_id = p_unit) THEN
    RAISE EXCEPTION '판매·인수 기록이 있는 기계라 작업기로 옮길 수 없어요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.used_listings WHERE machine_id = p_unit AND (publish_market OR status IN ('판매중', '예약중'))) THEN
    RAISE EXCEPTION '중고 매물로 올라가 있는 기계예요. 매물을 내린 뒤 달아 주세요';
  END IF;

  v_serial := CASE WHEN u.serial_number IS NULL OR u.serial_number LIKE '미확인-%' THEN NULL ELSE u.serial_number END;
  IF v_serial IS NOT NULL AND EXISTS (SELECT 1 FROM public.machine_attachments WHERE upper(serial_number) = upper(v_serial)) THEN
    RAISE EXCEPTION '제조번호 %인 작업기가 이미 어느 기계에 달려 있어요', v_serial;
  END IF;

  SELECT * INTO c FROM public.attachment_catalog WHERE id = u.catalog_id;
  SELECT coalesce(array_agg(id), '{}') INTO v_items FROM public.purchase_items WHERE machine_id = p_unit;
  SELECT coalesce(jsonb_agg(to_jsonb(ph)), '[]'::jsonb) INTO v_photos FROM public.machine_photos ph WHERE ph.machine_id = p_unit;
  SELECT * INTO s FROM public.machine_sale_costs WHERE machine_id = p_unit AND history_id IS NULL;
  v_cost := coalesce(s.purchase_cost, nullif(u.purchase_price, 0), 0)
          + coalesce(s.parts_cost, 0) + coalesce(s.labor_cost, 0) + coalesce(s.transport_cost, 0) + coalesce(s.other_cost, 0);
  v_label := concat_ws(' ', coalesce(c.model, u.model_name), v_serial);

  -- 재고 기계에 달면 작업기 원가를 그 기계 재고 원가(기타)에 더해 판매 손익에 들어가게 한다
  IF h.status = '재고중' AND v_cost > 0 THEN
    INSERT INTO public.machine_sale_costs (machine_id, history_id, other_cost, memo)
    VALUES (p_host, NULL, v_cost, '작업기 ' || v_label || ' 원가 ' || to_char(v_cost, 'FM999,999,999,990') || '원')
    ON CONFLICT (machine_id) WHERE history_id IS NULL DO UPDATE
      SET other_cost = coalesce(public.machine_sale_costs.other_cost, 0) + EXCLUDED.other_cost,
          memo = concat_ws(E'\n', nullif(public.machine_sale_costs.memo, ''), EXCLUDED.memo),
          updated_at = now();
    v_added := v_cost;
  END IF;

  INSERT INTO public.machine_attachments (machine_id, catalog_id, brand, name, model, serial_number, notes, from_stock)
  VALUES (p_host, u.catalog_id, coalesce(c.brand, u.manufacturer), coalesce(c.name, u.model_name), coalesce(c.model, u.model_name),
          v_serial, nullif(trim(coalesce(u.notes, '')), ''),
          jsonb_build_object(
            'machine', to_jsonb(u) - 'search_vec',
            'purchase_items', to_jsonb(v_items),
            'photos', v_photos,
            'cost_sheet', CASE WHEN s.id IS NULL THEN NULL ELSE to_jsonb(s) END,
            'cost', v_cost,
            'host_cost_added', v_added,
            'mounted_at', now(),
            'mounted_by', auth.uid()))
  RETURNING id INTO v_id;

  PERFORM set_config('app.trash_skip', 'on', true);
  DELETE FROM public.machine_sale_costs WHERE machine_id = p_unit AND history_id IS NULL;
  DELETE FROM public.machines WHERE id = p_unit;
  PERFORM set_config('app.trash_skip', '', true);

  RETURN jsonb_build_object('attachment_id', v_id, 'cost_added', v_added, 'label', v_label);
END $function$;

REVOKE ALL ON FUNCTION public._mount_stock_attachment(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.mount_stock_attachment(p_host uuid, p_unit uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.can_manage_used() THEN
    RAISE EXCEPTION '작업기를 달 권한이 없어요 (기계 등록·수정 권한이 필요해요)';
  END IF;
  RETURN public._mount_stock_attachment(p_host, p_unit);
END $function$;

REVOKE ALL ON FUNCTION public.mount_stock_attachment(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mount_stock_attachment(uuid, uuid) TO authenticated;

-- 재고로 되돌리기: 같은 id·제조번호로 재고 기계를 되살리고 매입 줄·사진·원가표를 다시 잇는다
CREATE OR REPLACE FUNCTION public.unmount_stock_attachment(p_attachment uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  a public.machine_attachments;
  h public.machines;
  m public.machines;
  v_added numeric;
  v_items uuid[];
  ph jsonb;
  v_sheet public.machine_sale_costs;
BEGIN
  IF NOT public.can_manage_used() THEN
    RAISE EXCEPTION '작업기를 뗄 권한이 없어요 (기계 등록·수정 권한이 필요해요)';
  END IF;
  SELECT * INTO a FROM public.machine_attachments WHERE id = p_attachment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '작업기를 찾지 못했어요'; END IF;
  IF a.from_stock IS NULL OR a.from_stock->'machine' IS NULL THEN
    RAISE EXCEPTION '재고에서 단 작업기만 재고로 되돌릴 수 있어요';
  END IF;
  SELECT * INTO h FROM public.machines WHERE id = a.machine_id FOR UPDATE;
  IF h.status IS DISTINCT FROM '재고중' THEN
    RAISE EXCEPTION '이 기계는 이미 팔려서 작업기도 같이 넘어갔어요 (지금 상태: %)', coalesce(h.status, '없음');
  END IF;

  m := jsonb_populate_record(NULL::public.machines, a.from_stock->'machine');
  IF EXISTS (SELECT 1 FROM public.machines WHERE id = m.id) THEN RAISE EXCEPTION '이 작업기는 이미 재고에 있어요'; END IF;
  IF m.serial_number IS NOT NULL AND EXISTS (SELECT 1 FROM public.machines WHERE serial_number = m.serial_number) THEN
    RAISE EXCEPTION '제조번호 %인 기계가 이미 있어요', m.serial_number;
  END IF;
  m.status := '재고중';
  m.customer_id := NULL;
  m.sale_date := NULL;
  m.sale_price := NULL;
  INSERT INTO public.machines SELECT (m).*;

  SELECT coalesce(array_agg(x::uuid), '{}') INTO v_items FROM jsonb_array_elements_text(coalesce(a.from_stock->'purchase_items', '[]'::jsonb)) x;
  UPDATE public.purchase_items SET machine_id = m.id WHERE id = ANY(v_items) AND machine_id IS NULL;

  FOR ph IN SELECT * FROM jsonb_array_elements(coalesce(a.from_stock->'photos', '[]'::jsonb)) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.machine_photos WHERE id = (ph->>'id')::uuid)
       AND NOT EXISTS (SELECT 1 FROM public.machine_photos WHERE machine_id = m.id AND file_path = ph->>'file_path') THEN
      INSERT INTO public.machine_photos SELECT (jsonb_populate_record(NULL::public.machine_photos, ph || jsonb_build_object('machine_id', m.id))).*;
    END IF;
  END LOOP;

  IF a.from_stock->'cost_sheet' IS NOT NULL AND jsonb_typeof(a.from_stock->'cost_sheet') = 'object' THEN
    v_sheet := jsonb_populate_record(NULL::public.machine_sale_costs, a.from_stock->'cost_sheet');
    IF NOT EXISTS (SELECT 1 FROM public.machine_sale_costs WHERE id = v_sheet.id)
       AND NOT EXISTS (SELECT 1 FROM public.machine_sale_costs WHERE machine_id = m.id AND history_id IS NULL) THEN
      INSERT INTO public.machine_sale_costs SELECT (v_sheet).*;
    END IF;
  END IF;

  v_added := coalesce((a.from_stock->>'host_cost_added')::numeric, 0);
  IF v_added > 0 THEN
    UPDATE public.machine_sale_costs
       SET other_cost = greatest(0, coalesce(other_cost, 0) - v_added),
           memo = nullif(trim(both E'\n' from regexp_replace(coalesce(memo, ''),
                    '(^|\n)작업기 ' || regexp_replace(concat_ws(' ', a.model, a.serial_number), '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || ' 원가 [0-9,]+원', '', 'g')), ''),
           updated_at = now()
     WHERE machine_id = h.id AND history_id IS NULL;
  END IF;

  PERFORM set_config('app.trash_skip', 'on', true);
  DELETE FROM public.machine_attachments WHERE id = a.id;
  PERFORM set_config('app.trash_skip', '', true);
  RETURN m.id;
END $function$;

REVOKE ALL ON FUNCTION public.unmount_stock_attachment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unmount_stock_attachment(uuid) TO authenticated;
