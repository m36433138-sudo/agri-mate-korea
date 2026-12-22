-- 얀마 부품책을 책 번호(0CNP7-M04590)로 관리한다: 책 목록, 번호 없이 등록된 책 찾기, 등록된 책의 빈칸 채우기.
-- 채우기는 비어 있는 값만 넣고, 바꾸기 전 값은 diagram_fill_log에 남긴다. 도면 그림·번호 표시는 지우거나 새로 만들지 않는다.

CREATE TABLE public.diagram_books (
  book_no text PRIMARY KEY CHECK (book_no ~ '^0[A-Z0-9]{4}-[A-Z][0-9]{5}$'),
  models text[] NOT NULL DEFAULT '{}' CHECK (cardinality(models) <= 40 AND length(array_to_string(models, ',')) <= 1000),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE public.diagram_books ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.diagram_books FROM PUBLIC, anon;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.diagram_books TO authenticated;
--> statement-breakpoint
CREATE POLICY "staff read diagram books" ON public.diagram_books FOR SELECT TO authenticated USING ((SELECT public.is_staff(auth.uid())));
--> statement-breakpoint
CREATE POLICY "diagram managers add books" ON public.diagram_books FOR INSERT TO authenticated WITH CHECK ((SELECT public.can_manage_diagrams()));
--> statement-breakpoint
CREATE POLICY "diagram managers edit books" ON public.diagram_books FOR UPDATE TO authenticated
  USING ((SELECT public.can_manage_diagrams())) WITH CHECK ((SELECT public.can_manage_diagrams()));
--> statement-breakpoint
-- 얀마 부품 검색 화면에 나온 이앙기·엔진 책 (나라 표시까지 그대로)
INSERT INTO public.diagram_books (book_no, models) VALUES
  ('0CNP3-M66100', ARRAY['FC420V-DG80', 'YRM831VH']),
  ('0CNP3-M86000', ARRAY['FC420V-DG80', 'YRM850VH']),
  ('0CNP6-M00940', ARRAY['YRE120']),
  ('0CNP6-M03530', ARRAY['YRV70-L', 'YRV85-L']),
  ('0CNP6-M04321', ARRAY['YR8D', 'YR8D,D-KR', 'YR8D-KR']),
  ('0CNP6-M04331', ARRAY['YR6D-KR', 'YR6D,D-KR']),
  ('0CNP6-M05240', ARRAY['YR60D', 'YR60D-KR']),
  ('0CNP6-M06950', ARRAY['YR60D', 'YR60D-IR']),
  ('0CNP6-M09370', ARRAY['FJ180D-CB00', 'YR4S,KR']),
  ('0CNP7-M00490', ARRAY['YR6DA,D-KR', 'YR6DA-KR']),
  ('0CNP7-M00500', ARRAY['YR8DA,D-KR', 'YR8DA-KR']),
  ('0CNP7-M02470', ARRAY['YR6DA', 'YR6DA,G-KR']),
  ('0CNP7-M02480', ARRAY['YR8DA', 'YR8DA,G-KR']),
  ('0CNP7-M04580', ARRAY['YR08', 'FT08', 'RYN-8D', 'FT08-KR', 'RYN-8D,KR', 'YR08,G-KR', 'YR08-KR']),
  ('0CNP7-M04590', ARRAY['YR06', 'FT06', 'RYN-8D', 'FT06-KR', 'RYN-8D,KR', 'YR06,G-KR', 'YR06-KR']);
--> statement-breakpoint
-- 책 목록 화면: 등록된 얀마 도면을 판본·기종·파일로, 우리가 다루는 얀마 본기계를 기종으로 센다 (작업기·타사기계 제외)
CREATE FUNCTION public.diagram_book_shelf()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'shelf', coalesce((SELECT jsonb_agg(to_jsonb(s)) FROM (
      SELECT d.catalog_edition edition, d.model_name model, substring(d.notes from '^(.+) \d+(?:~\d+)?쪽') file, count(*)::int n
        FROM public.diagrams d
       WHERE d.kind = 'diagram' AND coalesce(d.manufacturer, '얀마') = '얀마'
       GROUP BY 1, 2, 3) s), '[]'),
    'machines', coalesce((SELECT jsonb_agg(to_jsonb(m)) FROM (
      SELECT upper(btrim(x.model_name)) model, count(*)::int n
        FROM public.machines x
       WHERE x.manufacturer = '얀마' AND x.kind = '본기계' AND coalesce(x.machine_type, '') NOT IN ('타사기계', '타사구매')
         AND btrim(coalesce(x.model_name, '')) <> ''
       GROUP BY 1) m), '[]'))
$$;
--> statement-breakpoint
-- 번호 없이 등록된 같은 책 찾기. p_pages = [{label: '12', codes: [...]}] — 같은 쪽 번호에서 품번이 90% 넘게 같은 쪽을 센다.
-- 규격 볼트·너트(2xxxx-xxxxxx)는 어느 책에나 있어 빼고 본다 (src/lib/yanmarBooks.ts samplePages와 같은 규칙).
CREATE FUNCTION public.find_diagram_book(p_pages jsonb)
RETURNS TABLE(model_name text, file_name text, matched int, seen int)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH p AS (
    SELECT x->>'label' label, ARRAY(SELECT DISTINCT jsonb_array_elements_text(x->'codes')) codes
      FROM jsonb_array_elements(p_pages) x LIMIT 20
  ), d AS (
    SELECT q.id, q.model_name, p.label, p.codes, substring(q.notes from '^(.+) \d+(?:~\d+)?쪽') file
      FROM p JOIN public.diagrams q ON substring(q.notes from '^.+ (\d+(?:~\d+)?)쪽') = p.label
     WHERE q.kind = 'diagram' AND q.catalog_edition IS NULL AND coalesce(q.manufacturer, '얀마') = '얀마'
  ), c AS (
    SELECT d.model_name, d.file, cardinality(d.codes) want,
           (SELECT count(DISTINCT h.part_code) FROM public.diagram_hotspots h WHERE h.diagram_id = d.id AND h.callout_no IS NULL AND h.part_code !~ '^2\d{4}-\d{6}$') have,
           (SELECT count(DISTINCT h.part_code) FROM public.diagram_hotspots h WHERE h.diagram_id = d.id AND h.callout_no IS NULL AND h.part_code = ANY (d.codes)) same
      FROM d
  )
  SELECT c.model_name, c.file, (count(*) FILTER (WHERE c.same >= 0.9 * greatest(c.want, c.have)))::int, count(*)::int
    FROM c GROUP BY 1, 2 HAVING count(*) FILTER (WHERE c.same >= 0.9 * greatest(c.want, c.have)) > 0
$$;
--> statement-breakpoint
-- 채우기 전 값 (되돌릴 때 쓰는 보관용)
CREATE TABLE public.diagram_fill_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  diagram_id uuid NOT NULL,
  old_sheet jsonb NOT NULL,
  old_spots jsonb NOT NULL,
  added uuid[] NOT NULL DEFAULT '{}',
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX diagram_fill_log_diagram_idx ON public.diagram_fill_log (diagram_id);
--> statement-breakpoint
ALTER TABLE public.diagram_fill_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.diagram_fill_log FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT SELECT ON public.diagram_fill_log TO authenticated;
--> statement-breakpoint
CREATE POLICY "admins read diagram fill log" ON public.diagram_fill_log FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(), 'admin'::public.app_role)));
--> statement-breakpoint
-- p_items = [{id, title?, spots: [{id, part_name?, fitment?, x?, y?, w?, h?}], add: [{part_code, part_name, x, y, w, h, fitment}]}]
-- p_model을 주면 이 도면들의 기종 이름도 고친다 (화면에서 사람이 고른 때만 보낸다).
CREATE FUNCTION public.fill_diagram_book(p_items jsonb, p_edition text, p_model text DEFAULT NULL)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _item jsonb; _d public.diagrams; _new public.diagrams; _spots jsonb; _added uuid[]; _n int := 0;
  _no text := substring(upper(p_edition) from '^0[A-Z0-9]{4}-[A-Z][0-9]{5}');
BEGIN
  IF NOT public.can_manage_diagrams() THEN RAISE EXCEPTION '도면 등록 권한이 필요해요'; END IF;
  IF _no IS NULL OR length(p_edition) > 100 THEN RAISE EXCEPTION '책 번호를 확인해 주세요'; END IF;
  IF length(btrim(p_model)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '기종 이름을 확인해 주세요'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) > 100 THEN RAISE EXCEPTION '한 번에 100장까지 채울 수 있어요'; END IF;
  FOR _item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO _d FROM public.diagrams WHERE id = (_item->>'id')::uuid AND kind = 'diagram' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '도면이 없어졌어요. 파일을 다시 골라 주세요'; END IF;
    IF _d.catalog_edition IS NOT NULL AND position(_no IN upper(_d.catalog_edition)) = 0 THEN
      RAISE EXCEPTION '「%」은(는) 다른 책(%)으로 등록돼 있어요', _d.title, _d.catalog_edition;
    END IF;

    _new := _d;
    _new.catalog_edition := coalesce(_d.catalog_edition, p_edition);
    _new.title := coalesce(nullif(btrim(left(_item->>'title', 200)), ''), _d.title);
    _new.model_name := coalesce(btrim(p_model), _d.model_name);

    WITH s AS (
      SELECT * FROM jsonb_to_recordset(coalesce(_item->'spots', '[]')) AS t(id uuid, part_name text, fitment jsonb, x numeric, y numeric, w numeric, h numeric)
    ), old AS (
      SELECT o.id, o.part_name, o.fitment, o.x, o.y, o.w, o.h FROM public.diagram_hotspots o JOIN s USING (id)
       WHERE o.diagram_id = _d.id AND o.callout_no IS NULL AND o.target_diagram_id IS NULL FOR UPDATE OF o
    ), up AS (
      UPDATE public.diagram_hotspots o SET part_name = coalesce(old.part_name, s.part_name), fitment = coalesce(old.fitment, s.fitment),
             x = coalesce(s.x, old.x), y = coalesce(s.y, old.y), w = coalesce(s.w, old.w), h = coalesce(s.h, old.h)
        FROM s JOIN old USING (id)
       WHERE o.id = s.id AND ((old.part_name IS NULL AND s.part_name IS NOT NULL) OR (old.fitment IS NULL AND s.fitment IS NOT NULL)
         OR (s.x, s.y, s.w, s.h) IS DISTINCT FROM (old.x, old.y, old.w, old.h) AND s.y IS NOT NULL)
      RETURNING o.id
    )
    SELECT coalesce(jsonb_agg(to_jsonb(old)), '[]') INTO _spots FROM old WHERE old.id IN (SELECT up.id FROM up);

    -- 빠졌던 표 줄: 같은 자리(높이)에 같은 품번이 이미 있으면 넣지 않아 두 번 눌러도 늘지 않는다
    WITH a AS (
      SELECT * FROM jsonb_to_recordset(coalesce(_item->'add', '[]')) AS t(part_code text, part_name text, fitment jsonb, x numeric, y numeric, w numeric, h numeric)
    ), ins AS (
      INSERT INTO public.diagram_hotspots (diagram_id, part_code, part_name, fitment, x, y, w, h)
      SELECT _d.id, a.part_code, a.part_name, a.fitment, a.x, a.y, a.w, a.h FROM a
       WHERE a.part_code ~ '^[0-9A-Z]{5,6}-[0-9A-Z]{5,6}(-[0-9A-Z]{1,3})?$'
         AND NOT EXISTS (SELECT 1 FROM public.diagram_hotspots o WHERE o.diagram_id = _d.id AND o.part_code = a.part_code AND o.callout_no IS NULL AND abs(o.y - a.y) < 0.9)
      RETURNING id
    )
    SELECT coalesce(array_agg(id), '{}') INTO _added FROM ins;

    IF (_new.catalog_edition, _new.title, _new.model_name) IS DISTINCT FROM (_d.catalog_edition, _d.title, _d.model_name) THEN
      UPDATE public.diagrams SET catalog_edition = _new.catalog_edition, title = _new.title, model_name = _new.model_name WHERE id = _d.id;
    ELSIF _spots = '[]' AND _added = '{}' THEN
      CONTINUE;
    END IF;
    INSERT INTO public.diagram_fill_log (diagram_id, old_sheet, old_spots, added)
    VALUES (_d.id, jsonb_build_object('catalog_edition', _d.catalog_edition, 'title', _d.title, 'model_name', _d.model_name), _spots, _added);
    _n := _n + 1;
  END LOOP;
  RETURN _n;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.diagram_book_shelf(), public.find_diagram_book(jsonb), public.fill_diagram_book(jsonb, text, text) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.diagram_book_shelf(), public.find_diagram_book(jsonb), public.fill_diagram_book(jsonb, text, text) TO authenticated;
