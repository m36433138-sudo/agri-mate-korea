-- 지식베이스를 책처럼: 책 한 권 = knowledge_documents 한 줄(format 'book') + 쪽마다 knowledge_pages 한 줄.
-- 쪽 그림은 비공개 버킷 knowledge-docs 의 books/<책 id>/ 아래에 쪽마다 따로 올린다 (큰 PDF도 한 번에 큰 파일을 보내지 않는다).
-- 두 번 돌려도 같다.

-- ── 1) 책 칸 ──
ALTER TABLE public.knowledge_documents
  ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'file',
  ADD COLUMN IF NOT EXISTS page_count integer,
  ADD COLUMN IF NOT EXISTS cover_path text,
  ADD COLUMN IF NOT EXISTS toc jsonb,
  -- 이어 올릴 때 같은 파일인지 보는 이름, 예전 파일로 만든 책이면 그 파일들
  ADD COLUMN IF NOT EXISTS source_name text,
  ADD COLUMN IF NOT EXISTS made_from uuid[];

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'knowledge_documents_format_check') THEN
    ALTER TABLE public.knowledge_documents ADD CONSTRAINT knowledge_documents_format_check CHECK (format IN ('file', 'book'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'knowledge_documents_book_check') THEN
    ALTER TABLE public.knowledge_documents ADD CONSTRAINT knowledge_documents_book_check
      CHECK (format <> 'book' OR (page_count IS NOT NULL AND page_count BETWEEN 1 AND 5000 AND char_length(title) BETWEEN 1 AND 200));
  END IF;
END $$;

-- ── 2) 쪽 ──
CREATE TABLE IF NOT EXISTS public.knowledge_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.knowledge_documents(id) ON DELETE CASCADE,
  page_no integer NOT NULL CHECK (page_no >= 1),
  image_path text NOT NULL,
  thumb_path text,
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0),
  -- 찾기와 AI가 쓰는 글: pdf = PDF에 든 글자, ai = AI가 쪽 그림을 보고 정리한 글
  content text NOT NULL DEFAULT '' CHECK (char_length(content) <= 20000),
  content_from text NOT NULL DEFAULT 'none' CHECK (content_from IN ('none', 'pdf', 'ai')),
  -- todo = AI가 읽어야 함, done = 글 있음, blank = 빈 쪽, failed = 못 읽음
  read_state text NOT NULL DEFAULT 'todo' CHECK (read_state IN ('todo', 'done', 'blank', 'failed')),
  read_error text,
  indexed_at timestamptz,
  -- 여러 화면이 같은 쪽을 두 번 읽지 않게 잠깐 맡아 둔 때
  claimed_at timestamptz,
  -- 띄어쓰기를 무시하고 찾는다 (PDF 글자는 띄어쓰기가 어긋난 곳이 많다)
  search_text text GENERATED ALWAYS AS (lower(regexp_replace(content, '\s+', '', 'g'))) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, page_no)
);
CREATE INDEX IF NOT EXISTS knowledge_pages_search_idx ON public.knowledge_pages USING gin (search_text extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS knowledge_pages_work_idx ON public.knowledge_pages (document_id, page_no) WHERE read_state IN ('todo', 'failed') OR indexed_at IS NULL;
CREATE INDEX IF NOT EXISTS knowledge_chunks_page_idx ON public.knowledge_chunks (document_id, page_start);

-- 글이 바뀌면 다시 색인한다
CREATE OR REPLACE FUNCTION public.knowledge_pages_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' AND NEW.content IS DISTINCT FROM OLD.content AND NEW.indexed_at IS NOT DISTINCT FROM OLD.indexed_at THEN
    NEW.indexed_at := NULL;
  END IF;
  RETURN NEW;
END $function$;
-- 함수(ingest-document)가 읽을 쪽·색인할 쪽을 맡는다. 3분 안에 끝나지 않으면 다시 맡을 수 있다
CREATE OR REPLACE FUNCTION public.claim_knowledge_pages(p_document uuid, p_mode text, p_limit integer DEFAULT 8)
RETURNS TABLE (id uuid, page_no integer, image_path text, content text)
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $function$
  UPDATE public.knowledge_pages k SET claimed_at = now()
   WHERE k.id IN (
     SELECT x.id FROM public.knowledge_pages x
      WHERE x.document_id = p_document
        AND CASE p_mode WHEN 'read' THEN x.read_state = 'todo' WHEN 'index' THEN x.read_state = 'done' AND x.indexed_at IS NULL ELSE false END
        AND (x.claimed_at IS NULL OR x.claimed_at < now() - interval '3 minutes')
      ORDER BY x.page_no LIMIT least(greatest(p_limit, 1), 60)
      FOR UPDATE SKIP LOCKED)
  RETURNING k.id, k.page_no, k.image_path, k.content;
$function$;
REVOKE ALL ON FUNCTION public.claim_knowledge_pages(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_knowledge_pages(uuid, text, integer) TO service_role;

DROP TRIGGER IF EXISTS trg_knowledge_pages_stamp ON public.knowledge_pages;
CREATE TRIGGER trg_knowledge_pages_stamp BEFORE UPDATE ON public.knowledge_pages
  FOR EACH ROW EXECUTE FUNCTION public.knowledge_pages_stamp();

-- ── 3) 권한: 보기는 직원 모두, 올리기·고치기·지우기는 관리자와 「지식베이스 자료 업로드·삭제」 권한 ──
CREATE OR REPLACE FUNCTION public._can_manage_knowledge()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'manage_knowledge');
$function$;
REVOKE ALL ON FUNCTION public._can_manage_knowledge() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_manage_knowledge() TO authenticated, service_role;

ALTER TABLE public.knowledge_pages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.knowledge_pages FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_pages TO authenticated;
GRANT ALL ON public.knowledge_pages TO service_role;
DROP POLICY IF EXISTS "Staff read knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Staff read knowledge pages" ON public.knowledge_pages FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'employee'));
DROP POLICY IF EXISTS "Managers write knowledge pages" ON public.knowledge_pages;
CREATE POLICY "Managers write knowledge pages" ON public.knowledge_pages FOR ALL TO authenticated
  USING (public._can_manage_knowledge()) WITH CHECK (public._can_manage_knowledge());

DROP POLICY IF EXISTS "Staff can insert documents" ON public.knowledge_documents;
DROP POLICY IF EXISTS "Staff can update documents" ON public.knowledge_documents;
DROP POLICY IF EXISTS "Staff can delete documents" ON public.knowledge_documents;
DROP POLICY IF EXISTS "Managers insert documents" ON public.knowledge_documents;
DROP POLICY IF EXISTS "Managers update documents" ON public.knowledge_documents;
DROP POLICY IF EXISTS "Managers delete documents" ON public.knowledge_documents;
CREATE POLICY "Managers insert documents" ON public.knowledge_documents FOR INSERT TO authenticated WITH CHECK (public._can_manage_knowledge());
CREATE POLICY "Managers update documents" ON public.knowledge_documents FOR UPDATE TO authenticated USING (public._can_manage_knowledge()) WITH CHECK (public._can_manage_knowledge());
CREATE POLICY "Managers delete documents" ON public.knowledge_documents FOR DELETE TO authenticated USING (public._can_manage_knowledge());

DROP POLICY IF EXISTS "Staff can manage chunks" ON public.knowledge_chunks;
DROP POLICY IF EXISTS "Managers write chunks" ON public.knowledge_chunks;
CREATE POLICY "Managers write chunks" ON public.knowledge_chunks FOR ALL TO authenticated
  USING (public._can_manage_knowledge()) WITH CHECK (public._can_manage_knowledge());

DROP POLICY IF EXISTS "Staff can upload knowledge-docs" ON storage.objects;
DROP POLICY IF EXISTS "Staff can delete knowledge-docs" ON storage.objects;
DROP POLICY IF EXISTS "Managers upload knowledge-docs" ON storage.objects;
DROP POLICY IF EXISTS "Managers delete knowledge-docs" ON storage.objects;
CREATE POLICY "Managers upload knowledge-docs" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'knowledge-docs' AND public._can_manage_knowledge());
CREATE POLICY "Managers delete knowledge-docs" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'knowledge-docs' AND public._can_manage_knowledge());

-- ── 4) 책장: 책마다 올라간 쪽·AI가 읽을 쪽 수 ──
CREATE OR REPLACE FUNCTION public.knowledge_library()
RETURNS TABLE (
  id uuid, title text, format text, status text, error_message text, mime_type text, file_path text, file_size bigint,
  page_count integer, cover_path text, chunk_count integer, source_name text, made_from uuid[], uploaded_by uuid, created_at timestamptz,
  pages_up integer, pages_todo integer, pages_failed integer, pages_unindexed integer, refused boolean
) LANGUAGE sql STABLE SET search_path TO 'public' AS $function$
  SELECT d.id, d.title, d.format, d.status, d.error_message, d.mime_type, d.file_path, d.file_size,
         d.page_count, d.cover_path, d.chunk_count, d.source_name, d.made_from, d.uploaded_by, d.created_at,
         coalesce(p.up, 0)::int, coalesce(p.todo, 0)::int, coalesce(p.failed, 0)::int, coalesce(p.unindexed, 0)::int,
         -- 예전 방식에서 AI가 「통째로 옮겨 적을 수 없다」고 한 답만 저장된 파일
         d.format = 'file' AND d.chunk_count <= 2 AND EXISTS (
           SELECT 1 FROM public.knowledge_chunks c WHERE c.document_id = d.id AND c.content ~* '^\s*(I''m sorry|I can''t|I cannot|죄송)')
    FROM public.knowledge_documents d
    LEFT JOIN (
      SELECT document_id, count(*) AS up,
             count(*) FILTER (WHERE read_state = 'todo') AS todo,
             count(*) FILTER (WHERE read_state = 'failed') AS failed,
             count(*) FILTER (WHERE read_state = 'done' AND indexed_at IS NULL) AS unindexed
        FROM public.knowledge_pages GROUP BY document_id
    ) p ON p.document_id = d.id
   ORDER BY d.created_at DESC;
$function$;

-- ── 5) 내용 찾기: 띄어 쓴 낱말이 모두 든 쪽. 부르는 사람 권한(RLS)으로 돈다 ──
CREATE OR REPLACE FUNCTION public.search_knowledge_pages(p_q text, p_document uuid DEFAULT NULL, p_limit integer DEFAULT 60)
RETURNS TABLE (document_id uuid, title text, page_no integer, thumb_path text, snippet text, total bigint)
LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $function$
DECLARE
  words text[];
  first_word text;
BEGIN
  SELECT array_agg(w) INTO words FROM (
    SELECT DISTINCT lower(t) AS w FROM regexp_split_to_table(trim(coalesce(p_q, '')), '\s+') t WHERE t <> '' LIMIT 8) x;
  IF words IS NULL OR char_length(array_to_string(words, '')) < 2 THEN RETURN; END IF;
  first_word := lower((regexp_split_to_array(trim(p_q), '\s+'))[1]);
  RETURN QUERY
    SELECT h.document_id, d.title, h.page_no, h.thumb_path,
           trim(regexp_replace(substr(h.content, greatest(1, strpos(lower(h.content), first_word) - 30), 140), '\s+', ' ', 'g')),
           count(*) OVER ()
      FROM public.knowledge_pages h
      JOIN public.knowledge_documents d ON d.id = h.document_id
     WHERE (p_document IS NULL OR h.document_id = p_document)
       AND NOT EXISTS (SELECT 1 FROM unnest(words) w WHERE strpos(h.search_text, w) = 0)
     ORDER BY d.title, h.document_id, h.page_no
     LIMIT least(greatest(coalesce(p_limit, 60), 1), 200);
END $function$;

-- ── 6) AI 어시스턴트가 쓰는 뜻 찾기. 예전 match_knowledge_chunks 는 직원에게 실행 권한이 없어 늘 빈 결과였다 ──
CREATE OR REPLACE FUNCTION public.match_knowledge_pages(query_embedding vector, match_count integer DEFAULT 6)
RETURNS TABLE (document_id uuid, document_title text, page_no integer, content text, similarity double precision)
LANGUAGE sql STABLE SET search_path TO 'public' AS $function$
  SELECT c.document_id, d.title, CASE WHEN d.format = 'book' THEN c.page_start END, c.content, 1 - (c.embedding <=> query_embedding)
    FROM public.knowledge_chunks c
    JOIN public.knowledge_documents d ON d.id = c.document_id
   WHERE c.embedding IS NOT NULL AND d.status = 'ready'
     AND c.content !~* '^\s*(I''m sorry|I can''t|I cannot)'
     -- 책으로 다시 만든 예전 파일은 책 쪽으로만 찾는다
     AND NOT EXISTS (SELECT 1 FROM public.knowledge_documents b WHERE b.format = 'book' AND b.status = 'ready' AND c.document_id = ANY (b.made_from))
   ORDER BY c.embedding <=> query_embedding
   LIMIT least(greatest(match_count, 1), 20);
$function$;

REVOKE ALL ON FUNCTION public.knowledge_library(), public.search_knowledge_pages(text, uuid, integer), public.match_knowledge_pages(vector, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.knowledge_library(), public.search_knowledge_pages(text, uuid, integer), public.match_knowledge_pages(vector, integer) TO authenticated, service_role;
