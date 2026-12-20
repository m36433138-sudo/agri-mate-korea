-- 1단계-2: 예전 방식 작업기(machine_attachments) → 기계 행(machines.kind '작업기', mounted_on = 본기계)
--
-- 0099부터 작업기는 기계관리의 한 대(machines)로 두고 본기계에 「달린」 것으로 적는다. 이 마이그레이션은
-- 예전 「작업기 추가」 칸(machine_attachments)에 적힌 것을 모두 기계 행으로 옮기고, 그 칸에 새로 넣는 것도
-- 저절로 기계 행이 되게 한다 (옛 화면·옛 시트 가져오기 함수가 남아 있어도 같은 결과).
--
-- 옮기는 규칙 (_unit_from_attachment):
--  1) 재고에서 단 작업기(0086 from_stock): 원래 재고 기계 행을 같은 id로 되살려 본기계에 단다. 본기계가 아직 재고면
--     원가표와 본기계에 더했던 원가를 되돌리고(0086 「재고로」와 같음), 이미 팔렸으면 그 판매 원가에 들어 있으니 그대로 둔다.
--  2) 2026-11 정리 때 기계관리에서 옮겨 온 것(mj_scratch.moved_attachment_machines): 그때 기계 행을 같은 id로 되살린다.
--  3) 같은 제조번호 기계가 이미 있으면: 주인이 같은 작업기면 그 기계를 단다. 아니면 번호를 비우고 메모로 남긴다.
--  4) 작업기(본기계 아님)에 적혀 있던 것: 같은 것을 두 번 적은 경우라 그 작업기에 제조번호·정보만 채운다.
--  5) 나머지: 새 작업기 행 (id = 예전 칸 id, 주인·상태·판매일은 본기계를 따른다, 번호 없으면 미확인-).
-- 원래 칸은 mj_scratch.attachments_0100 에 그대로 보관하고(unit_id, how 로 어디로 갔는지), 칸에서는 지운다(휴지통에 안 남김).

CREATE SCHEMA IF NOT EXISTS mj_scratch;

-- ── 1) 한 칸을 기계 행으로 ──
CREATE OR REPLACE FUNCTION public._unit_from_attachment(a public.machine_attachments, p_backup jsonb DEFAULT NULL, p_strict boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  h public.machines;
  x public.machines;
  m public.machines;
  v_cat_brand text; v_cat_model text; v_cat_name text;
  v_serial text := nullif(btrim(coalesce(a.serial_number, '')), '');
  v_label text := nullif(btrim(coalesce(a.name, '')), '');
  v_model text := nullif(btrim(coalesce(a.model, '')), '');
  v_brand text := nullif(btrim(coalesce(a.brand, '')), '');
  v_anote text := nullif(btrim(coalesce(a.notes, '')), '');
  v_blade text := nullif(btrim(coalesce(a.rotary_blade, '')), '');
  v_note text;
  v_id uuid;
  v_text text;
  v_items uuid[];
  ph jsonb;
  v_sheet public.machine_sale_costs;
  v_added numeric;
BEGIN
  SELECT * INTO h FROM public.machines WHERE id = a.machine_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '작업기를 달 기계를 찾지 못했어요'; END IF;
  IF a.catalog_id IS NOT NULL THEN
    SELECT c.brand, c.model, c.name INTO v_cat_brand, v_cat_model, v_cat_name FROM public.attachment_catalog c WHERE c.id = a.catalog_id;
  END IF;
  v_brand := coalesce(v_brand, nullif(btrim(coalesce(v_cat_brand, '')), ''));
  v_model := coalesce(v_model, nullif(btrim(coalesce(v_cat_model, '')), ''));
  v_label := coalesce(v_label, nullif(btrim(coalesce(v_cat_name, '')), ''));
  v_note := nullif(concat_ws(' / ',
    CASE WHEN v_label IS NOT NULL AND v_model IS NOT NULL AND upper(v_label) <> upper(v_model) THEN '작업기: ' || v_label END,
    v_anote,
    CASE WHEN v_blade IS NOT NULL THEN '로터리 날: ' || v_blade END), '');

  -- 1) 재고에서 단 작업기: 원래 재고 기계 행을 되살린다
  IF a.from_stock IS NOT NULL AND jsonb_typeof(a.from_stock->'machine') = 'object' THEN
    m := jsonb_populate_record(NULL::public.machines, a.from_stock->'machine');
    IF m.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.machines WHERE id = m.id) THEN
      IF nullif(btrim(coalesce(m.serial_number, '')), '') IS NULL
         OR EXISTS (SELECT 1 FROM public.machines WHERE upper(btrim(serial_number)) = upper(btrim(m.serial_number))) THEN
        IF nullif(btrim(coalesce(m.serial_number, '')), '') IS NOT NULL THEN
          m.notes := concat_ws(E'\n', nullif(m.notes, ''), '제조번호 ' || m.serial_number || '가 다른 기계에 이미 있어서 비워 뒀어요(확인 필요)');
        END IF;
        m.serial_number := '미확인-' || left(replace(m.id::text, '-', ''), 8);
      END IF;
      m.kind := '작업기';
      m.mounted_on := h.id;
      m.customer_id := h.customer_id;
      m.status := h.status;
      m.search_vec := NULL;
      IF h.status = '재고중' THEN
        m.sale_date := NULL;
        m.sale_price := NULL;
      ELSE
        m.sale_date := h.sale_date;
        m.sale_price := NULL;
        m.storage_location := NULL;
        m.notes := concat_ws(E'\n', nullif(m.notes, ''), '본기계와 같이 판매 (원가는 본기계 판매 원가에 들어 있어요)');
      END IF;
      INSERT INTO public.machines SELECT (m).*;

      SELECT coalesce(array_agg(i::uuid), '{}') INTO v_items FROM jsonb_array_elements_text(coalesce(a.from_stock->'purchase_items', '[]'::jsonb)) i;
      UPDATE public.purchase_items SET machine_id = m.id WHERE id = ANY(v_items) AND machine_id IS NULL;

      FOR ph IN SELECT * FROM jsonb_array_elements(coalesce(a.from_stock->'photos', '[]'::jsonb)) LOOP
        IF NOT EXISTS (SELECT 1 FROM public.machine_photos WHERE id = (ph->>'id')::uuid)
           AND NOT EXISTS (SELECT 1 FROM public.machine_photos WHERE machine_id = m.id AND file_path = ph->>'file_path') THEN
          INSERT INTO public.machine_photos SELECT (jsonb_populate_record(NULL::public.machine_photos, ph || jsonb_build_object('machine_id', m.id))).*;
        END IF;
      END LOOP;

      IF h.status = '재고중' THEN
        IF jsonb_typeof(a.from_stock->'cost_sheet') = 'object' THEN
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
      END IF;
      RETURN jsonb_build_object('unit', m.id, 'how', 'stock_restored');
    END IF;
    v_serial := coalesce(v_serial, nullif(btrim(coalesce(m.serial_number, '')), ''));
  END IF;

  -- 2) 기계관리에서 옮겨 왔던 것: 그때 기계 행을 되살린다 (칸 메모 「기계관리에서 옮김 …」은 그때 붙인 것이라 버린다)
  IF p_backup IS NOT NULL THEN
    m := jsonb_populate_record(NULL::public.machines, p_backup);
    IF m.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.machines WHERE id = m.id) THEN
      IF nullif(btrim(coalesce(m.serial_number, '')), '') IS NULL
         OR EXISTS (SELECT 1 FROM public.machines WHERE upper(btrim(serial_number)) = upper(btrim(m.serial_number))) THEN
        IF nullif(btrim(coalesce(m.serial_number, '')), '') IS NOT NULL THEN
          m.notes := concat_ws(E'\n', nullif(m.notes, ''), '제조번호 ' || m.serial_number || '가 다른 기계에 이미 있어서 비워 뒀어요(확인 필요)');
        END IF;
        m.serial_number := '미확인-' || left(replace(m.id::text, '-', ''), 8);
      END IF;
      m.kind := '작업기';
      m.mounted_on := h.id;
      m.customer_id := h.customer_id;
      m.status := h.status;
      m.catalog_id := coalesce(m.catalog_id, a.catalog_id);
      m.manufacturer := coalesce(nullif(btrim(coalesce(m.manufacturer, '')), ''), v_brand);
      m.storage_location := NULL;
      m.search_vec := NULL;
      IF h.status = '재고중' THEN m.sale_date := NULL; m.sale_price := NULL; END IF;
      v_note := nullif(concat_ws(' / ',
        CASE WHEN v_anote IS NOT NULL AND v_anote NOT LIKE '기계관리에서 옮김%' THEN v_anote END,
        CASE WHEN v_blade IS NOT NULL THEN '로터리 날: ' || v_blade END), '');
      IF v_note IS NOT NULL AND position(v_note IN coalesce(m.notes, '')) = 0 THEN
        m.notes := concat_ws(E'\n', nullif(m.notes, ''), v_note);
      END IF;
      INSERT INTO public.machines SELECT (m).*;
      RETURN jsonb_build_object('unit', m.id, 'how', 'backup_restored');
    END IF;
  END IF;

  -- 3) 같은 제조번호 기계가 이미 있으면
  IF v_serial IS NOT NULL THEN
    SELECT * INTO x FROM public.machines WHERE upper(btrim(serial_number)) = upper(v_serial) ORDER BY (id = h.id) DESC LIMIT 1;
    IF FOUND THEN
      IF x.id <> h.id AND h.kind = '본기계' AND x.kind = '작업기'
         AND (x.mounted_on IS NULL OR x.mounted_on = h.id)
         AND x.customer_id IS NOT DISTINCT FROM h.customer_id
         AND (h.customer_id IS NOT NULL OR x.status IS NOT DISTINCT FROM h.status) THEN
        UPDATE public.machines
           SET mounted_on = h.id,
               catalog_id = coalesce(catalog_id, a.catalog_id),
               notes = CASE WHEN v_note IS NOT NULL AND position(v_note IN coalesce(notes, '')) = 0
                            THEN concat_ws(E'\n', nullif(notes, ''), v_note) ELSE notes END
         WHERE id = x.id;
        RETURN jsonb_build_object('unit', x.id, 'how', 'mounted_existing');
      END IF;
      IF p_strict THEN
        RAISE EXCEPTION '제조번호 %인 기계(%)가 이미 있어요. 같은 작업기면 「기계 달기」에서 그 기계를 고르세요', v_serial, x.model_name;
      END IF;
      v_note := concat_ws(' / ', v_note, '적어 둔 제조번호 ' || v_serial || '가 '
        || CASE WHEN x.id = h.id THEN '본기계' ELSE '다른 기계(' || x.model_name || ')' END
        || ' 제조번호와 같아서 비워 뒀어요(확인 필요)');
      v_serial := NULL;
    END IF;
  END IF;

  -- 4) 작업기에 적혀 있던 것: 같은 작업기를 두 번 적은 것이라 그 작업기에 정보만 채운다
  IF h.kind <> '본기계' THEN
    IF p_strict THEN RAISE EXCEPTION '%은(는) 작업기라 다른 작업기를 달 수 없어요', h.model_name; END IF;
    UPDATE public.machines
       SET serial_number = CASE WHEN v_serial IS NOT NULL AND (serial_number LIKE '미확인-%' OR btrim(serial_number) = '') THEN v_serial ELSE serial_number END,
           manufacturer = coalesce(nullif(btrim(coalesce(manufacturer, '')), ''), v_brand),
           catalog_id = coalesce(catalog_id, a.catalog_id),
           notes = concat_ws(E'\n', nullif(notes, ''),
                     '작업기 칸에 따로 적혀 있던 것: ' || concat_ws(' · ', v_brand, coalesce(v_model, v_label), v_serial, v_note))
     WHERE id = h.id;
    RETURN jsonb_build_object('unit', h.id, 'how', 'merged_into_host');
  END IF;

  -- 5) 새 작업기 행
  v_id := CASE WHEN a.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.machines WHERE id = a.id) THEN a.id ELSE gen_random_uuid() END;
  v_text := upper(concat_ws(' ', v_label, v_model));
  INSERT INTO public.machines (id, model_name, serial_number, machine_type, status, entry_date, sale_date, customer_id, notes,
                               classification, manufacturer, catalog_id, kind, mounted_on, created_at, updated_by)
  VALUES (v_id,
          upper(coalesce(v_model, v_label, '작업기')),
          coalesce(v_serial, '미확인-' || left(replace(v_id::text, '-', ''), 8)),
          CASE WHEN h.machine_type IN ('타사기계', '타사구매') THEN '타사기계' ELSE coalesce(nullif(h.machine_type, ''), '새기계') END,
          h.status,
          coalesce(h.entry_date, (a.created_at AT TIME ZONE 'Asia/Seoul')::date, current_date),
          CASE WHEN h.status = '판매완료' THEN h.sale_date END,
          h.customer_id,
          v_note,
          CASE WHEN v_text ~ '약제|(^| )PS[0-9]' THEN '약제살포기'
               WHEN v_text ~ '묘매트|(^| )TS[0-9]' THEN '묘매트살포기'
               WHEN v_text ~ '측조|시비기|(^| )FT0' THEN '측조시비기'
               ELSE '기타' END,
          v_brand,
          a.catalog_id,
          '작업기',
          h.id,
          coalesce(a.created_at, now()),
          a.updated_by);
  RETURN jsonb_build_object('unit', v_id, 'how', 'created');
END $$;
REVOKE ALL ON FUNCTION public._unit_from_attachment(public.machine_attachments, jsonb, boolean) FROM PUBLIC, anon, authenticated;

-- ── 2) 화면의 「작업기 추가」: 새 작업기를 기계로 등록하고 바로 단다 (예전 칸과 같이 직원이면 누구나) ──
CREATE OR REPLACE FUNCTION public.add_machine_unit(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a public.machine_attachments;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'employee')) THEN
    RAISE EXCEPTION '작업기를 등록할 권한이 없어요';
  END IF;
  IF nullif(btrim(coalesce(p->>'host_id', '')), '') IS NULL THEN RAISE EXCEPTION '작업기를 달 기계를 골라 주세요'; END IF;
  IF nullif(btrim(coalesce(p->>'name', '')), '') IS NULL AND nullif(btrim(coalesce(p->>'model', '')), '') IS NULL
     AND nullif(btrim(coalesce(p->>'catalog_id', '')), '') IS NULL THEN
    RAISE EXCEPTION '작업기 이름이나 모델을 적어 주세요';
  END IF;
  a := jsonb_populate_record(NULL::public.machine_attachments, jsonb_build_object(
        'id', gen_random_uuid(),
        'machine_id', p->>'host_id',
        'catalog_id', nullif(btrim(coalesce(p->>'catalog_id', '')), ''),
        'name', p->>'name', 'model', p->>'model', 'brand', p->>'brand',
        'serial_number', p->>'serial_number', 'notes', p->>'notes', 'rotary_blade', p->>'rotary_blade',
        'created_at', now(), 'updated_by', auth.uid()));
  RETURN public._unit_from_attachment(a, NULL, true);
END $$;
REVOKE ALL ON FUNCTION public.add_machine_unit(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_machine_unit(jsonb) TO authenticated;

-- ── 3) 옛 화면·옛 시트 가져오기가 칸에 넣어도 기계 행이 된다 (칸에는 아무것도 안 남는다) ──
CREATE OR REPLACE FUNCTION public.machine_attachments_to_unit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'employee')) THEN
    RAISE EXCEPTION '작업기를 등록할 권한이 없어요';
  END IF;
  NEW.id := coalesce(NEW.id, gen_random_uuid());
  PERFORM public._unit_from_attachment(NEW, NULL, false);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS zz_machine_attachments_to_unit ON public.machine_attachments;
CREATE TRIGGER zz_machine_attachments_to_unit BEFORE INSERT ON public.machine_attachments
  FOR EACH ROW EXECUTE FUNCTION public.machine_attachments_to_unit();

-- 0086 「재고에서 달기」(옛 화면): 이제 기계 행 그대로 단다 (mount_machine)
CREATE OR REPLACE FUNCTION public.mount_stock_attachment(p_host uuid, p_unit uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  RETURN public.mount_machine(p_host, p_unit);
END $$;
REVOKE ALL ON FUNCTION public.mount_stock_attachment(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mount_stock_attachment(uuid, uuid) TO authenticated;

-- ── 4) 지금 칸에 있는 것 모두 옮기기 (원래 칸은 mj_scratch.attachments_0100 에 보관) ──
CREATE TABLE IF NOT EXISTS mj_scratch.attachments_0100 AS
  SELECT a.*, NULL::uuid AS unit_id, NULL::text AS how, now() AS backed_up_at FROM public.machine_attachments a WITH NO DATA;
INSERT INTO mj_scratch.attachments_0100
  SELECT a.*, NULL::uuid, NULL::text, now() FROM public.machine_attachments a
   WHERE NOT EXISTS (SELECT 1 FROM mj_scratch.attachments_0100 b WHERE b.id = a.id);

DO $$
DECLARE
  a public.machine_attachments;
  b jsonb;
  r jsonb;
  has_bk boolean := to_regclass('mj_scratch.moved_attachment_machines') IS NOT NULL;
BEGIN
  FOR a IN SELECT * FROM public.machine_attachments ORDER BY created_at, id LOOP
    b := NULL;
    IF has_bk THEN
      EXECUTE 'SELECT to_jsonb(x) - ''host_id'' - ''attachment_id'' - ''moved_at'' - ''search_vec'' FROM mj_scratch.moved_attachment_machines x WHERE x.attachment_id = $1 LIMIT 1'
        INTO b USING a.id;
    END IF;
    r := public._unit_from_attachment(a, b, false);
    UPDATE mj_scratch.attachments_0100 SET unit_id = (r->>'unit')::uuid, how = r->>'how' WHERE id = a.id;
    PERFORM set_config('app.trash_skip', 'on', true);
    DELETE FROM public.machine_attachments WHERE id = a.id;
    PERFORM set_config('app.trash_skip', '', true);
  END LOOP;
END $$;

-- ── 5) 손익·매출: 본기계 값에 포함돼 같이 넘어간 작업기(따로 받은 값 없음)는 판매 한 건으로 세지 않는다 ──
CREATE OR REPLACE FUNCTION public.machine_sale_profits(p_from date, p_to date)
RETURNS TABLE(history_id uuid, machine_id uuid, sale_date date, sale_price bigint, buyer_id uuid, buyer_name text,
              model_name text, manufacturer text, serial_number text, machine_type text, classification text, entry_date date,
              purchase_cost bigint, purchase_hint bigint, parts_cost bigint, labor_cost bigint, transport_cost bigint, other_cost bigint, memo text,
              has_costs boolean, costs_updated_at timestamptz, repair_parts bigint, repair_labor bigint, repair_count int, source text)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT s.history_id, s.machine_id, s.sale_date, s.sale_price, s.buyer_id, s.buyer_name, s.model_name, s.manufacturer, s.serial_number,
         s.machine_type, s.classification, s.entry_date, s.purchase_cost, s.purchase_hint, s.parts_cost, s.labor_cost, s.transport_cost,
         s.other_cost, s.memo, s.has_costs, s.costs_updated_at, s.repair_parts, s.repair_labor, s.repair_count, s.source
  FROM (
    -- 앱에서 판매 처리한 판매 (취소 안 된 것)
    SELECT h.id AS history_id, h.machine_id, h.event_date AS sale_date, h.price::bigint AS sale_price, h.to_customer_id AS buyer_id,
           coalesce(c.name, nullif(btrim(substring(coalesce(h.notes, '') from '구매자: ([^/]+)')), '')) AS buyer_name,
           m.model_name, m.manufacturer, m.serial_number, m.machine_type, m.classification, m.entry_date,
           sc.purchase_cost,
           coalesce(
             (SELECT t.price FROM public.machine_sales_history t
               WHERE t.machine_id = h.machine_id AND t.event_type = 'trade_in' AND t.created_at < h.created_at AND coalesce(t.price, 0) > 0
               ORDER BY t.created_at DESC LIMIT 1),
             CASE WHEN NOT EXISTS (SELECT 1 FROM public.machine_sales_history x
                                    WHERE x.machine_id = h.machine_id AND x.created_at > h.created_at AND x.event_type IN ('sale', 'trade_in'))
                  THEN nullif(m.purchase_price, 0) END)::bigint AS purchase_hint,
           coalesce(sc.parts_cost, 0) AS parts_cost, coalesce(sc.labor_cost, 0) AS labor_cost, coalesce(sc.transport_cost, 0) AS transport_cost,
           coalesce(sc.other_cost, 0) AS other_cost, sc.memo, sc.id IS NOT NULL AS has_costs, sc.updated_at AS costs_updated_at,
           rs.parts AS repair_parts, rs.labor AS repair_labor, rs.n AS repair_count, 'app'::text AS source, h.created_at AS sort_at
      FROM public.machine_sales_history h
      JOIN public.machines m ON m.id = h.machine_id
      LEFT JOIN public.customers c ON c.id = h.to_customer_id
      LEFT JOIN public.machine_sale_costs sc ON sc.history_id = h.id
      CROSS JOIN LATERAL public._stock_repair_sums(h.machine_id, h.id, NULL) rs
     WHERE h.event_type = 'sale' AND h.event_date BETWEEN p_from AND p_to
       AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매')
       AND NOT public._sale_cancelled(h.id)
       -- 본기계와 같이 판 작업기 중 값을 따로 안 받은 것 (원가가 적혀 있으면 보여 준다)
       AND NOT (h.related_machine_id IS NOT NULL AND coalesce(h.price, 0) = 0 AND sc.id IS NULL)
    UNION ALL
    -- 앱 이전 판매: 판매 처리 기록 없이 판매일만 있는 기계
    SELECT NULL::uuid, m.id, m.sale_date, m.sale_price::bigint, m.customer_id, c.name,
           m.model_name, m.manufacturer, m.serial_number, m.machine_type, m.classification, m.entry_date,
           NULL::bigint, nullif(m.purchase_price, 0)::bigint, 0::bigint, 0::bigint, 0::bigint, 0::bigint, NULL::text, false, NULL::timestamptz,
           rs.parts, rs.labor, rs.n, 'imported'::text, m.created_at
      FROM public.machines m
      LEFT JOIN public.customers c ON c.id = m.customer_id
      CROSS JOIN LATERAL public._stock_repair_sums(m.id, NULL, m.sale_date) rs
     WHERE m.sale_date BETWEEN p_from AND p_to
       AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매')
       AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = m.id AND x.event_type = 'sale')
       AND NOT (m.mounted_on IS NOT NULL AND coalesce(m.sale_price, 0) = 0)
  ) s
  ORDER BY s.sale_date DESC, s.sort_at DESC
$$;
REVOKE ALL ON FUNCTION public.machine_sale_profits(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.machine_sale_profits(date, date) TO authenticated;
