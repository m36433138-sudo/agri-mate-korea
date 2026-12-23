-- 사진 ↔ 도면 맞추기: 점 하나로는 어디까지가 그 부품인지 알 수 없어 네모 영역을 함께 적는다.
-- 사진: (x, y) = 네모 한가운데, w·h = 가로·세로 (%). 도면: sheet_* = 그 부품 그림의 네모 (왼쪽 위 x·y, 가로·세로 %).
-- 이미 찍은 점은 그대로 두고, 영역은 비어 있어도 된다.
ALTER TABLE public.photo_part_marks
  ADD COLUMN w numeric(6,3), ADD COLUMN h numeric(6,3),
  ADD COLUMN sheet_x numeric(6,3), ADD COLUMN sheet_y numeric(6,3), ADD COLUMN sheet_w numeric(6,3), ADD COLUMN sheet_h numeric(6,3),
  ADD CONSTRAINT photo_part_marks_area_chk CHECK ((num_nonnulls(w, h) = 0) OR (num_nonnulls(w, h) = 2 AND w > 0 AND w <= 100 AND h > 0 AND h <= 100)),
  ADD CONSTRAINT photo_part_marks_sheet_area_chk CHECK ((num_nonnulls(sheet_x, sheet_y, sheet_w, sheet_h) = 0)
    OR (num_nonnulls(sheet_x, sheet_y, sheet_w, sheet_h) = 4 AND sheet_x >= 0 AND sheet_y >= 0 AND sheet_w > 0 AND sheet_h > 0 AND sheet_x + sheet_w <= 100.01 AND sheet_y + sheet_h <= 100.01));

-- 0129와 같고, 다른 부품·도면으로 바꾸면서 도면 영역을 같이 보내지 않으면(예전 화면) 앞 부품의 영역을 비우는 것만 더했다
CREATE OR REPLACE FUNCTION public.photo_part_marks_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  IF coalesce(current_setting('app.restoring', true), '') = 'on' THEN RETURN NEW; END IF;
  NEW.part_code := upper(btrim(NEW.part_code));
  NEW.part_name := nullif(btrim(NEW.part_name), '');
  NEW.callout_no := nullif(btrim(NEW.callout_no), '');
  NEW.note := nullif(btrim(NEW.note), '');
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    NEW.created_by_name := public._actor_name(auth.uid());
    NEW.created_at := now();
    IF NOT EXISTS (SELECT 1 FROM public.diagrams WHERE id = NEW.photo_id AND kind = 'photo') THEN
      RAISE EXCEPTION '기계 사진에만 부품을 표시할 수 있어요';
    END IF;
  ELSE
    NEW.photo_id := OLD.photo_id;
    NEW.created_by := OLD.created_by;
    NEW.created_by_name := OLD.created_by_name;
    NEW.created_at := OLD.created_at;
    -- 도면이 지워져 diagram_id만 비는 때는 영역을 남겨 둔다 (되살리면 다시 맞는다)
    IF NEW.diagram_id IS NOT NULL
       AND (NEW.diagram_id, NEW.callout_no, NEW.part_code) IS DISTINCT FROM (OLD.diagram_id, OLD.callout_no, OLD.part_code)
       AND (NEW.sheet_x, NEW.sheet_y, NEW.sheet_w, NEW.sheet_h) IS NOT DISTINCT FROM (OLD.sheet_x, OLD.sheet_y, OLD.sheet_w, OLD.sheet_h) THEN
      NEW.sheet_x := NULL; NEW.sheet_y := NULL; NEW.sheet_w := NULL; NEW.sheet_h := NULL;
    END IF;
  END IF;
  IF NEW.diagram_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.diagram_id IS DISTINCT FROM OLD.diagram_id)
     AND NOT EXISTS (SELECT 1 FROM public.diagrams WHERE id = NEW.diagram_id AND kind = 'diagram') THEN
    RAISE EXCEPTION '부품 도면이 아니에요';
  END IF;
  IF NEW.status <> '확인함' THEN
    NEW.confirmed_by := NULL; NEW.confirmed_by_name := NULL; NEW.confirmed_at := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.status <> '확인함' OR NEW.part_code <> OLD.part_code THEN
    -- 새로 확인했거나, 확인한 부품을 다른 부품으로 바꿨을 때
    NEW.confirmed_by := auth.uid();
    NEW.confirmed_by_name := public._actor_name(auth.uid());
    NEW.confirmed_at := now();
  ELSE
    NEW.confirmed_by := OLD.confirmed_by; NEW.confirmed_by_name := OLD.confirmed_by_name; NEW.confirmed_at := OLD.confirmed_at;
  END IF;
  RETURN NEW;
END $function$;
