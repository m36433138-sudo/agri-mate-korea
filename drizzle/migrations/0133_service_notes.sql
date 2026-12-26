-- 정비 자료: 기술매뉴얼에서 짧게 옮긴 배선·유압·주의점·점검값을 부품번호와 3D 자리에 붙인다.
-- 내용은 데이터로만 넣는다 (매뉴얼 글과 그림은 코드·커밋에 넣지 않는다). 직원이 부품에 적는 말은 지금처럼 부품 팁(part_tips)에 쌓인다.

CREATE TABLE public.service_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- 같은 것을 두 번 넣지 않게 하는 열쇠
  source_key text NOT NULL UNIQUE CHECK (char_length(source_key) BETWEEN 1 AND 80),
  -- 어느 책인가 (src/lib/serviceNotes.ts NOTE_BOOKS)와 책에 인쇄된 쪽, PDF 쪽
  book text NOT NULL CHECK (char_length(book) BETWEEN 1 AND 40),
  page_label text CHECK (char_length(page_label) <= 40),
  page_no integer CHECK (page_no > 0),
  kind text NOT NULL CHECK (kind IN ('주의', '점검', '유압', '배선', '조임', '분해')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 4000),
  -- 콤바인 전체 3D의 묶음 또는 묶음:조각 (예: 'wheels:284')
  places text[] NOT NULL DEFAULT '{}' CHECK (cardinality(places) <= 40),
  -- 그 책이 다루는 모델
  models text[] NOT NULL DEFAULT '{}' CHECK (cardinality(models) <= 20),
  -- 배치가 같아 같이 보여 주는 형제 모델 (화면에 「○○ 책 기준」이 붙는다)
  also text[] NOT NULL DEFAULT '{}' CHECK (cardinality(also) <= 20),
  part_codes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(part_codes) <= 80),
  sort integer NOT NULL DEFAULT 0,
  updated_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- 틀린 것은 없애지 않고 화면에서만 뺀다
  hidden_at timestamptz,
  -- 어디에도 붙지 않은 것은 아무 데서도 보이지 않는다
  CHECK (cardinality(places) + cardinality(part_codes) > 0)
);
CREATE INDEX service_notes_codes_idx ON public.service_notes USING gin (part_codes);
CREATE INDEX service_notes_places_idx ON public.service_notes USING gin (places);

ALTER TABLE public.service_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_notes FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.service_notes TO authenticated;
GRANT ALL ON public.service_notes TO service_role;
CREATE POLICY "Staff read service notes" ON public.service_notes FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "Diagram managers correct service notes" ON public.service_notes FOR UPDATE TO authenticated
  USING ((SELECT public.can_manage_diagrams())) WITH CHECK ((SELECT public.can_manage_diagrams()));

CREATE FUNCTION public.service_notes_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  NEW.title := btrim(NEW.title);
  NEW.body := btrim(NEW.body, E' \n\r\t');
  NEW.part_codes := coalesce((SELECT array_agg(s.c ORDER BY s.n) FROM (
    SELECT upper(btrim(u.x)) AS c, min(u.o) AS n FROM unnest(NEW.part_codes) WITH ORDINALITY AS u(x, o)
    WHERE btrim(coalesce(u.x, '')) <> '' GROUP BY 1) s), '{}');
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL THEN
    -- 화면에서는 글과 붙인 자리만 고친다. 어느 책의 몇 쪽인지는 그대로
    NEW.source_key := OLD.source_key; NEW.book := OLD.book; NEW.page_label := OLD.page_label; NEW.page_no := OLD.page_no;
    NEW.models := OLD.models; NEW.created_at := OLD.created_at;
    NEW.updated_by_name := public._actor_name(auth.uid());
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.service_notes_stamp() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER service_notes_stamp BEFORE INSERT OR UPDATE ON public.service_notes
  FOR EACH ROW EXECUTE FUNCTION public.service_notes_stamp();
CREATE TRIGGER trg_audit AFTER UPDATE OR DELETE ON public.service_notes
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 에러코드 → 그 센서·스위치·컨트롤러의 부품번호 (도면·재고·점검값으로 이어진다)
ALTER TABLE public.error_code_catalog ADD COLUMN part_codes text[] NOT NULL DEFAULT '{}';
CREATE INDEX error_code_catalog_parts_idx ON public.error_code_catalog USING gin (part_codes);
