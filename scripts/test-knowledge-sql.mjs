// 지식베이스 책 SQL(0119, 0135) 회귀 시험. 내 컴퓨터의 임시 Postgres(PGlite, 메모리)에서만 돌고 운영 DB에는 닿지 않는다.
// 준비: scripts/test-bank-sql.mjs 와 같은 곳(PGLITE_DIR, 기본 /tmp/pglite)에 @electric-sql/pglite 와 @electric-sql/pglite-pgvector 를 깐다.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(join(resolve(process.env.PGLITE_DIR ?? "/tmp/pglite"), "x.js"));
const load = (n) => import(/* @vite-ignore */ pathToFileURL(req.resolve(n)).href);
const { PGlite } = await load("@electric-sql/pglite");
const { pg_trgm } = await load("@electric-sql/pglite/contrib/pg_trgm");
const { vector } = await load("@electric-sql/pglite-pgvector");
const sql0119 = readFileSync(join(here, "../drizzle/migrations/0119_knowledge_books.sql"), "utf8");
const sql0135 = readFileSync(join(here, "../drizzle/migrations/0135_knowledge_clean_pages.sql"), "utf8");

const db = await PGlite.create({ extensions: { vector, pg_trgm } });
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ADMIN, MANAGER, STAFF, CUSTOMER] = [1, 2, 3, 4].map(U);
await db.exec(`
CREATE EXTENSION vector; CREATE SCHEMA IF NOT EXISTS extensions; CREATE EXTENSION pg_trgm SCHEMA extensions;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth; CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TYPE app_role AS ENUM ('admin', 'employee');
CREATE TABLE perms (uid uuid, key text);
CREATE FUNCTION has_role(u uuid, r app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM perms WHERE uid = u AND key = r::text) $$;
CREATE FUNCTION has_permission(u uuid, k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM perms WHERE uid = u AND key = k) $$;
INSERT INTO perms VALUES ('${ADMIN}', 'admin'), ('${MANAGER}', 'employee'), ('${MANAGER}', 'manage_knowledge'), ('${STAFF}', 'employee');
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT ALL ON storage.objects TO authenticated;
CREATE TABLE knowledge_documents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, file_path text NOT NULL, mime_type text, file_size bigint,
  status text NOT NULL DEFAULT 'processing', error_message text, chunk_count int DEFAULT 0, uploaded_by uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  total_segments int, processed_segments int);
CREATE TABLE knowledge_chunks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_id uuid NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE, chunk_index int NOT NULL,
  content text NOT NULL, embedding vector(3), created_at timestamptz NOT NULL DEFAULT now(), segment_index int, page_start int, page_end int);
ALTER TABLE knowledge_documents ENABLE ROW LEVEL SECURITY; ALTER TABLE knowledge_chunks ENABLE ROW LEVEL SECURITY;
GRANT ALL ON knowledge_documents, knowledge_chunks TO authenticated, service_role;
CREATE POLICY "Staff can view documents" ON knowledge_documents FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'employee'));
CREATE POLICY "Staff can view chunks" ON knowledge_chunks FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'employee'));
CREATE POLICY "Staff can insert documents" ON knowledge_documents FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(), 'employee'));
CREATE POLICY "Staff can delete documents" ON knowledge_documents FOR DELETE TO authenticated USING (has_role(auth.uid(), 'employee'));
CREATE POLICY "Staff can manage chunks" ON knowledge_chunks FOR ALL TO authenticated USING (has_role(auth.uid(), 'employee')) WITH CHECK (has_role(auth.uid(), 'employee'));
CREATE POLICY "Staff can upload knowledge-docs" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'knowledge-docs' AND has_role(auth.uid(), 'employee'));
INSERT INTO knowledge_documents (id, title, file_path, status, chunk_count) VALUES ('${U(90)}', '예전 책 (p.1-2).pdf', 'old/a.pdf', 'ready', 1), ('${U(91)}', '거절된 책.pdf', 'old/b.pdf', 'ready', 1);
INSERT INTO knowledge_chunks (document_id, chunk_index, content, embedding) VALUES ('${U(90)}', 0, '클러치 조정 예전 글', '[1,0,0]'), ('${U(91)}', 0, 'I''m sorry, but I can''t reproduce the full text', '[1,0,0]');
`);
await db.exec(sql0119);
await db.exec(sql0119); // 두 번 돌려도 같다
await db.exec(sql0135);
await db.exec(sql0135);

let pass = 0; const failed = [];
const ok = (name, cond, got) => { if (cond) pass++; else { failed.push(name); console.error("  ✗", name, got === undefined ? "" : JSON.stringify(got)); } };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
const rows = async (q, p) => (await db.query(q, p)).rows;
const as = async (uid, role = "authenticated") => { await db.exec(`RESET ROLE; SELECT set_config('test.uid', '${uid ?? ""}', false); SET ROLE ${role};`); };
const refuses = async (name, re, fn) => { try { await fn(); ok(name, false, "막지 않았어요"); } catch (e) { ok(name, re.test(e.message), e.message); } };

const BOOK = U(50);
const page = (no, content, from, state, w = 1400, h = 2000) =>
  db.query("INSERT INTO knowledge_pages (document_id, page_no, image_path, thumb_path, width, height, content, content_from, read_state) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [BOOK, no, `books/${BOOK}/${no}.webp`, `books/${BOOK}/t${no}.jpg`, w, h, content, from, state]);

// 권한
await as(STAFF);
await refuses("보기만 되는 직원은 책을 못 만든다", /row-level security/, () => db.query("INSERT INTO knowledge_documents (id, title, file_path, format, page_count) VALUES ($1,'책','x','book',3)", [U(51)]));
await refuses("보기만 되는 직원은 파일을 못 올린다", /row-level security/, () => db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('knowledge-docs', 'a')"));
await db.query("DELETE FROM knowledge_documents WHERE id = $1", [U(90)]);
await as(MANAGER);
eq("보기만 되는 직원은 못 지운다", (await rows("SELECT count(*)::int n FROM knowledge_documents WHERE id = $1", [U(90)]))[0].n, 1);
await db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('knowledge-docs', 'a')");
await db.query("INSERT INTO knowledge_documents (id, title, file_path, format, page_count, status, made_from) VALUES ($1,'이앙기 정비서','books/x','book',5,'uploading',$2)", [BOOK, [U(90)]]);
await page(1, "이앙기 정비서 표지", "pdf", "done");
await page(2, "클러치 페달 조 정 방법\n유격 20~30mm", "pdf", "done");
await page(3, "", "none", "todo");
await page(4, "", "none", "blank");
await refuses("같은 쪽은 두 번 못 넣는다", /duplicate key/, () => page(2, "", "none", "todo"));
await refuses("쪽 수 없는 책은 안 된다", /book_check/, () => db.query("INSERT INTO knowledge_documents (title, file_path, format) VALUES ('책','x','book')"));
await refuses("이름 없는 책은 안 된다", /book_check/, () => db.query("INSERT INTO knowledge_documents (title, file_path, format, page_count) VALUES ('','x','book',1)"));

// 책장
const lib = await rows("SELECT * FROM knowledge_library()");
const b = lib.find((r) => r.id === BOOK);
eq("책장 쪽 수", [b.pages_up, b.pages_todo, b.pages_failed, b.pages_unindexed], [4, 1, 0, 2]);
eq("거절 답만 있는 파일을 알려 준다", [lib.find((r) => r.id === U(91)).refused, lib.find((r) => r.id === U(90)).refused, b.refused], [true, false, false]);

// 찾기: 띄어쓰기가 어긋나도, 낱말이 떨어져 있어도
const find = async (q, d) => (await rows("SELECT page_no, snippet, total::int FROM search_knowledge_pages($1, $2)", [q, d ?? null])).map((r) => r.page_no);
eq("띄어쓰기 무시", await find("조정방법"), [2]);
eq("낱말 여러 개", await find("유격 클러치"), [2]);
eq("한 낱말이라도 없으면 빠진다", await find("유격 브레이크"), []);
eq("한 글자는 찾지 않는다", await find("클"), []);
eq("% 는 글자 그대로", await find("%%"), []);
eq("다른 책으로 좁히면 없다", await find("클러치", U(91)), []);
await as(CUSTOMER);
eq("고객 계정에는 안 보인다", [await find("클러치"), (await rows("SELECT * FROM knowledge_library()")).length], [[], 0]);
await refuses("고객·직원은 읽을 쪽을 못 맡는다", /permission denied/, () => db.query("SELECT * FROM claim_knowledge_pages($1, 'read')", [BOOK]));

// AI 읽기·색인
await as(null, "service_role");
eq("읽을 쪽만 맡는다", (await rows("SELECT page_no FROM claim_knowledge_pages($1, 'read', 8)", [BOOK])).map((r) => r.page_no), [3]);
eq("맡은 쪽은 3분 동안 다시 안 준다", (await rows("SELECT page_no FROM claim_knowledge_pages($1, 'read', 8)", [BOOK])).length, 0);
await db.query("UPDATE knowledge_pages SET claimed_at = now() - interval '4 minutes' WHERE page_no = 3");
eq("3분이 지나면 다시 맡는다", (await rows("SELECT page_no FROM claim_knowledge_pages($1, 'read', 8)", [BOOK])).length, 1);
await db.query("UPDATE knowledge_pages SET content = '에러코드 E12 유압 센서', content_from = 'ai', read_state = 'done', claimed_at = null WHERE page_no = 3");
eq("색인할 쪽", (await rows("SELECT page_no FROM claim_knowledge_pages($1, 'index', 60)", [BOOK])).map((r) => r.page_no).sort(), [1, 2, 3]);
await db.query("UPDATE knowledge_pages SET indexed_at = now(), claimed_at = null WHERE document_id = $1 AND read_state = 'done'", [BOOK]);
await db.query("INSERT INTO knowledge_chunks (document_id, chunk_index, content, embedding, page_start, page_end) VALUES ($1, 200, '클러치 페달 조정 방법', '[1,0,0]', 2, 2), ($1, 300, '에러코드 E12', '[0,1,0]', 3, 3)", [BOOK]);
eq("다 색인됨", (await rows("SELECT pages_todo, pages_unindexed FROM knowledge_library() WHERE id = $1", [BOOK]))[0], { pages_todo: 0, pages_unindexed: 0 });
await db.query("UPDATE knowledge_pages SET content = '클러치 페달 고친 글' WHERE document_id = $1 AND page_no = 2", [BOOK]);
eq("글이 바뀌면 다시 색인할 쪽이 된다", (await rows("SELECT indexed_at FROM knowledge_pages WHERE document_id = $1 AND page_no = 2", [BOOK]))[0].indexed_at, null);

// 선명하게 다시 그린 쪽 (0135)
const clean = (path, no = 2) => db.query("UPDATE knowledge_pages SET clean_path = $1 WHERE document_id = $2 AND page_no = $3 RETURNING image_path, clean_path", [path, BOOK, no]);
eq("선명한 그림을 달아도 원래 그림은 그대로", (await clean(`books/${BOOK}/c2.webp`)).rows, [{ image_path: `books/${BOOK}/2.webp`, clean_path: `books/${BOOK}/c2.webp` }]);
await refuses("원래 그림을 선명한 그림으로 달 수 없다", /knowledge_pages_clean_path_check/, () => clean(`books/${BOOK}/2.webp`));
await refuses("책 폴더 밖의 파일은 못 단다", /knowledge_pages_clean_path_check/, () => clean("old/a.pdf"));
await as(STAFF);
eq("보기만 되는 직원은 못 바꾸고 볼 수는 있다", [(await clean(null)).rows.length, (await rows("SELECT clean_path FROM knowledge_pages WHERE document_id = $1 AND page_no = 2", [BOOK]))[0].clean_path], [0, `books/${BOOK}/c2.webp`]);

// AI 어시스턴트 검색 (예전 함수는 직원 권한이 없어 늘 비었다)
await as(STAFF);
const match = async () => (await rows("SELECT document_title, page_no FROM match_knowledge_pages('[1,0,0]', 6)")).map((r) => `${r.document_title}|${r.page_no}`);
eq("올리는 중인 책은 답에 안 쓰고, 거절 답도 뺀다", await match(), ["예전 책 (p.1-2).pdf|"].map((x) => x + "null"));
await as(MANAGER);
await db.query("UPDATE knowledge_documents SET status = 'ready' WHERE id = $1", [BOOK]);
await as(STAFF);
eq("책이 되면 쪽 번호와 함께, 원래 파일은 빠진다", await match(), ["이앙기 정비서|2", "이앙기 정비서|3"]);
await as(CUSTOMER);
eq("고객 계정에는 자료가 안 나온다", await match(), []);
await as(MANAGER);
await db.query("DELETE FROM knowledge_documents WHERE id = $1", [BOOK]);
eq("책을 지우면 쪽과 색인도 지워진다", [(await rows("SELECT count(*)::int n FROM knowledge_pages"))[0].n, (await rows("SELECT count(*)::int n FROM knowledge_chunks WHERE document_id = $1", [BOOK]))[0].n], [0, 0]);
await db.exec("RESET ROLE");
await db.close();
export const result = { pass, failed };
console.log(`지식베이스 책 SQL: ${pass}개 통과, ${failed.length}개 실패`);
