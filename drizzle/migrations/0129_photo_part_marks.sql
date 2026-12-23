-- 사진 ↔ 도면 맞추기: 실물 사진(diagrams.kind = 'photo')의 한 점이 도면의 어느 부품인지 쌓아 둔다.
-- 부품번호로 이어 두므로 같은 부품을 쓰는 다른 기종에서도 그 사진을 쓸 수 있다.
-- 재고·도면·부품 상자(diagram_hotspots)는 건드리지 않는다.

CREATE TABLE public.photo_part_marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  photo_id uuid NOT NULL REFERENCES public.diagrams(id) ON DELETE CASCADE,
  -- 사진 안의 자리 (가로·세로 %)
  x numeric(6,3) NOT NULL CHECK (x BETWEEN 0 AND 100),
  y numeric(6,3) NOT NULL CHECK (y BETWEEN 0 AND 100),
  part_code text NOT NULL CHECK (char_length(part_code) BETWEEN 3 AND 40),
  part_name text CHECK (char_length(part_name) <= 200),
  -- 맞춘 도면 (도면이 지워져도 부품번호는 남는다). 도면에 없는 부품은 비어 있다
  diagram_id uuid REFERENCES public.diagrams(id) ON DELETE SET NULL,
  callout_no text CHECK (char_length(callout_no) <= 20),
  status text NOT NULL DEFAULT '추정' CHECK (status IN ('추정', '확인함')),
  note text CHECK (char_length(note) <= 200),
  created_by uuid,
  created_by_name text,
  confirmed_by uuid,
  confirmed_by_name text,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX photo_part_marks_photo_idx ON public.photo_part_marks (photo_id);
CREATE INDEX photo_part_marks_code_idx ON public.photo_part_marks (part_code);
CREATE INDEX photo_part_marks_diagram_idx ON public.photo_part_marks (diagram_id) WHERE diagram_id IS NOT NULL;

ALTER TABLE public.photo_part_marks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.photo_part_marks FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.photo_part_marks TO authenticated;
GRANT ALL ON public.photo_part_marks TO service_role;
CREATE POLICY "Staff read photo part marks" ON public.photo_part_marks FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "Diagram managers write photo part marks" ON public.photo_part_marks FOR ALL TO authenticated
  USING ((SELECT public.can_manage_diagrams())) WITH CHECK ((SELECT public.can_manage_diagrams()));

-- 누가 찍고 누가 확인했는지는 화면이 보내는 값을 믿지 않고 여기서 적는다
CREATE FUNCTION public.photo_part_marks_stamp() RETURNS trigger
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
REVOKE ALL ON FUNCTION public.photo_part_marks_stamp() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER photo_part_marks_stamp BEFORE INSERT OR UPDATE ON public.photo_part_marks
  FOR EACH ROW EXECUTE FUNCTION public.photo_part_marks_stamp();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.photo_part_marks
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 사진 목록에 보일 개수와 지금까지 쌓은 부품 가짓수
CREATE FUNCTION public.photo_mark_counts() RETURNS json
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $function$
  SELECT json_build_object(
    'parts', (SELECT count(DISTINCT part_code) FROM public.photo_part_marks),
    'sure', (SELECT count(DISTINCT part_code) FROM public.photo_part_marks WHERE status = '확인함'),
    'photos', coalesce((SELECT json_object_agg(p.photo_id, json_build_array(p.n, p.ok))
      FROM (SELECT photo_id, count(*) AS n, count(*) FILTER (WHERE status = '확인함') AS ok FROM public.photo_part_marks GROUP BY photo_id) p), '{}'::json))
$function$;

-- 이 도면이 들어 있는 책의 부품 중 실물 사진이 이어진 가짓수
CREATE FUNCTION public.photo_match_progress(p_diagram uuid) RETURNS json
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $function$
  WITH d AS (
    SELECT model_name, manufacturer, catalog_edition FROM public.diagrams WHERE id = p_diagram AND kind = 'diagram' AND model_name IS NOT NULL
  ), book AS (
    SELECT x.id FROM public.diagrams x JOIN d ON x.model_name = d.model_name AND x.manufacturer IS NOT DISTINCT FROM d.manufacturer
      AND x.catalog_edition IS NOT DISTINCT FROM d.catalog_edition WHERE x.kind = 'diagram'
  ), codes AS (
    SELECT DISTINCT h.part_code FROM public.diagram_hotspots h JOIN book ON book.id = h.diagram_id WHERE h.target_diagram_id IS NULL AND h.part_code <> ''
  ), m AS (
    SELECT part_code, bool_or(status = '확인함') AS sure FROM public.photo_part_marks GROUP BY part_code
  )
  SELECT json_build_object('total', count(*), 'matched', count(m.part_code), 'sure', count(*) FILTER (WHERE m.sure))
  FROM codes LEFT JOIN m ON m.part_code = codes.part_code
$function$;

-- 고른 책 안에서만 부품 찾기. search_diagram_parts는 전체 도면에서 300장까지만 돌려줘 「베어링」처럼 흔한 이름은 그 책 도면이 빠진다.
-- 띄어쓰기·하이픈은 무시하고, 적은 낱말이 이름이나 번호에 모두 들어 있으면 맞는 것으로 본다
CREATE FUNCTION public.search_book_parts(p_models text[], p_term text) RETURNS json
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $function$
  WITH w AS (
    SELECT array_agg('%' || x.t || '%') AS words
    FROM (SELECT upper(regexp_replace(t, '[^0-9A-Za-z가-힣]', '', 'g')) AS t FROM regexp_split_to_table(btrim(left(p_term, 80)), '\s+') t) x WHERE x.t <> ''
  ), hit AS (
    SELECT h.diagram_id, h.part_code
    FROM public.diagrams d JOIN public.diagram_hotspots h ON h.diagram_id = d.id CROSS JOIN w
    WHERE d.kind = 'diagram' AND d.model_name = ANY (p_models[1:40]) AND h.part_code <> '' AND w.words IS NOT NULL
      AND upper(regexp_replace(h.part_code || '|' || coalesce(h.part_name, ''), '[^0-9A-Za-z가-힣|]', '', 'g')) LIKE ALL (w.words)
    GROUP BY 1, 2
  )
  SELECT coalesce(json_agg(json_build_object('id', g.diagram_id, 'n', g.n, 'codes', g.codes)), '[]'::json)
  FROM (SELECT diagram_id, count(*) AS n, (array_agg(part_code ORDER BY part_code))[1:3] AS codes FROM hit GROUP BY diagram_id) g
$function$;
REVOKE ALL ON FUNCTION public.photo_mark_counts(), public.photo_match_progress(uuid), public.search_book_parts(text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.photo_mark_counts(), public.photo_match_progress(uuid), public.search_book_parts(text[], text) TO authenticated, service_role;

-- 사진이나 도면을 휴지통에 넣었다가 되살리면 표시한 부품도 그대로 돌아온다
ALTER TABLE public.diagram_trash ADD COLUMN marks jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.trash_diagram(p_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _d public.diagrams; _t uuid;
BEGIN
  IF NOT public.can_delete_diagrams() THEN RAISE EXCEPTION '도면을 지울 권한이 없어요. 관리자에게 부탁해 주세요'; END IF;
  SELECT * INTO _d FROM public.diagrams WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지워진 도면이에요'; END IF;
  INSERT INTO public.diagram_trash (diagram_id, title, model_name, kind, image_path, row_data, hotspots, inbound, estimate_items, marks, deleted_by_name)
  VALUES (
    _d.id, _d.title, _d.model_name, _d.kind, _d.image_path, to_jsonb(_d),
    coalesce((SELECT jsonb_agg(to_jsonb(hs.*)) FROM public.diagram_hotspots hs WHERE hs.diagram_id = p_id), '[]'::jsonb),
    coalesce((SELECT jsonb_agg(to_jsonb(hs.*)) FROM public.diagram_hotspots hs WHERE hs.target_diagram_id = p_id AND hs.diagram_id <> p_id), '[]'::jsonb),
    coalesce((SELECT array_agg(i.id) FROM public.insurance_estimate_items i WHERE i.diagram_id = p_id), '{}'),
    coalesce((SELECT jsonb_agg(to_jsonb(m.*)) FROM public.photo_part_marks m WHERE m.photo_id = p_id OR m.diagram_id = p_id), '[]'::jsonb),
    public.my_employee_name())
  RETURNING id INTO _t;
  DELETE FROM public.diagrams WHERE id = p_id;
  RETURN _t;
END $function$;

CREATE OR REPLACE FUNCTION public.restore_diagram(p_trash uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _t public.diagram_trash; _was text;
BEGIN
  IF NOT public.can_delete_diagrams() THEN RAISE EXCEPTION '도면을 되살릴 권한이 없어요'; END IF;
  SELECT * INTO _t FROM public.diagram_trash WHERE id = p_trash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '휴지통에 없는 도면이에요'; END IF;
  IF EXISTS (SELECT 1 FROM public.diagrams WHERE id = _t.diagram_id) THEN RAISE EXCEPTION '이미 되살린 도면이에요'; END IF;
  INSERT INTO public.diagrams SELECT * FROM jsonb_populate_record(NULL::public.diagrams, _t.row_data);
  INSERT INTO public.diagram_hotspots
    SELECT hs.* FROM jsonb_populate_recordset(NULL::public.diagram_hotspots, _t.hotspots) hs
     WHERE hs.target_diagram_id IS NULL OR EXISTS (SELECT 1 FROM public.diagrams x WHERE x.id = hs.target_diagram_id)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.diagram_hotspots
    SELECT hs.* FROM jsonb_populate_recordset(NULL::public.diagram_hotspots, _t.inbound) hs
     WHERE EXISTS (SELECT 1 FROM public.diagrams x WHERE x.id = hs.diagram_id)
  ON CONFLICT DO NOTHING;
  UPDATE public.insurance_estimate_items SET diagram_id = _t.diagram_id WHERE id = ANY (_t.estimate_items) AND diagram_id IS NULL;
  -- 찍은 사람·확인한 사람을 그대로 두려고 되살리는 동안 도장을 멈춘다
  _was := coalesce(current_setting('app.restoring', true), '');
  PERFORM set_config('app.restoring', 'on', true);
  INSERT INTO public.photo_part_marks
    SELECT m.* FROM jsonb_array_elements(_t.marks) e
      CROSS JOIN LATERAL jsonb_populate_record(NULL::public.photo_part_marks,
        CASE WHEN EXISTS (SELECT 1 FROM public.diagrams x WHERE x.id = (e->>'diagram_id')::uuid) THEN e ELSE e || '{"diagram_id": null}'::jsonb END) m
     WHERE EXISTS (SELECT 1 FROM public.diagrams x WHERE x.id = (e->>'photo_id')::uuid)
  ON CONFLICT DO NOTHING;
  -- 도면만 지웠던 경우: 남아 있던 점에 도면을 다시 잇는다 (그 사이 다른 부품으로 바꾼 점은 그대로)
  UPDATE public.photo_part_marks m SET diagram_id = _t.diagram_id
    FROM jsonb_array_elements(_t.marks) e
   WHERE m.id = (e->>'id')::uuid AND e->>'diagram_id' = _t.diagram_id::text AND m.diagram_id IS NULL AND m.part_code = e->>'part_code';
  PERFORM set_config('app.restoring', _was, true);
  DELETE FROM public.diagram_trash WHERE id = p_trash;
  RETURN _t.diagram_id;
END $function$;
