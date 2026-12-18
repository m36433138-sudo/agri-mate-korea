-- 기존 도면은 판본 미지정으로 유지한다. 복원 RPC도 전체 행을 JSON으로 보관한다.
ALTER TABLE public.diagrams
  ADD COLUMN catalog_edition text CHECK (length(catalog_edition) BETWEEN 1 AND 100),
  ADD COLUMN serial_start text,
  ADD COLUMN serial_end text,
  ADD CONSTRAINT diagram_serial_range CHECK (
    (serial_start IS NULL AND serial_end IS NULL) OR
    (serial_start IS NOT NULL AND serial_end IS NOT NULL
     AND serial_start ~ '^[A-Z0-9-]{0,39}[0-9]$' AND serial_end ~ '^[A-Z0-9-]{0,39}[0-9]$'
     AND length(serial_start) = length(serial_end)
     AND regexp_replace(serial_start, '[0-9]+$', '') = regexp_replace(serial_end, '[0-9]+$', '')
     AND serial_start COLLATE "C" <= serial_end COLLATE "C")
  );
--> statement-breakpoint
ALTER TABLE public.diagram_hotspots ADD COLUMN fitment jsonb
  CHECK (fitment IS NULL OR (jsonb_typeof(fitment) = 'object'
    AND fitment ? 'models' AND jsonb_typeof(fitment->'models') = 'array'));
--> statement-breakpoint
-- 쪽과 부품표는 함께 저장해야 이어 올리기에서 실패한 쪽이 건너뛰어지지 않는다.
CREATE FUNCTION public.import_diagram_page(p_page jsonb, p_spots jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF NOT public.can_manage_diagrams() THEN RAISE EXCEPTION '도면 등록 권한이 필요해요'; END IF;
  INSERT INTO public.diagrams(title, model_name, machine_type, manufacturer, image_path, kind,
    sort_order, notes, catalog_edition, serial_start, serial_end)
  SELECT title, model_name, machine_type, manufacturer, image_path, 'diagram',
    sort_order, notes, catalog_edition, serial_start, serial_end
  FROM jsonb_populate_record(NULL::public.diagrams, p_page)
  RETURNING id INTO new_id;

  INSERT INTO public.diagram_hotspots(diagram_id, part_code, part_name, callout_no, x, y, w, h, notes, fitment)
  SELECT new_id, part_code, part_name, callout_no, x, y, w, h, notes, fitment
  FROM jsonb_populate_recordset(NULL::public.diagram_hotspots, p_spots);
  RETURN new_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.import_diagram_page(jsonb, jsonb) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.import_diagram_page(jsonb, jsonb) TO authenticated;
