-- 정비 자료마다 「책의 어느 쪽 어느 자리를 보여 줄까」를 적어 둔다. 그림은 지식베이스 책의 쪽 그림을 잘라서 보여 주므로 따로 올리지 않는다.
-- [{ "p": PDF 쪽, "n": 그림 이름, "r": 90(옆으로 누운 쪽), "b": [왼쪽, 위, 너비, 높이], "s": [{ "t": 선 번호, "b": [...] }] }]  자리는 모두 바로 세운 쪽에서의 %
ALTER TABLE public.service_notes ADD COLUMN views jsonb
  CONSTRAINT service_notes_views_check CHECK (views IS NULL OR CASE WHEN jsonb_typeof(views) = 'array' THEN jsonb_array_length(views) BETWEEN 1 AND 8 AND char_length(views::text) <= 12000 ELSE false END);

CREATE OR REPLACE FUNCTION public.service_notes_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  NEW.title := btrim(NEW.title);
  NEW.body := btrim(NEW.body, E' \n\r\t');
  NEW.part_codes := coalesce((SELECT array_agg(s.c ORDER BY s.n) FROM (
    SELECT upper(btrim(u.x)) AS c, min(u.o) AS n FROM unnest(NEW.part_codes) WITH ORDINALITY AS u(x, o)
    WHERE btrim(coalesce(u.x, '')) <> '' GROUP BY 1) s), '{}');
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL THEN
    -- 화면에서는 글과 붙인 자리만 고친다. 어느 책의 몇 쪽 어느 그림인지는 그대로
    NEW.source_key := OLD.source_key; NEW.book := OLD.book; NEW.page_label := OLD.page_label; NEW.page_no := OLD.page_no;
    NEW.models := OLD.models; NEW.created_at := OLD.created_at; NEW.views := OLD.views;
    NEW.updated_by_name := public._actor_name(auth.uid());
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.service_notes_stamp() FROM PUBLIC, anon, authenticated;
