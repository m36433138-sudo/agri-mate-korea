/** 0123_diagram_list.sql 을 임시 Postgres(PGlite)에서 돌려 화면 쪽 규칙(diagramList.ts)과 맞는지 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeDiagramList, isDiagramList, isWhole, mergeDiagramList, type DiagramListData } from "./diagramList";

const LIB = resolve(".pgtmp/node_modules/@electric-sql/pglite/dist/index.js");
const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TABLE public.flags (staff boolean); INSERT INTO public.flags VALUES (true); GRANT SELECT ON public.flags TO authenticated;
CREATE TABLE public.diagrams (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, model_name text, machine_type text, notes text, image_path text NOT NULL, kind text NOT NULL DEFAULT 'diagram',
  sort_order int NOT NULL DEFAULT 0, manufacturer text NOT NULL DEFAULT '얀마', catalog_edition text, serial_start text, serial_end text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.diagrams ENABLE ROW LEVEL SECURITY; CREATE POLICY r ON public.diagrams FOR SELECT TO authenticated USING ((SELECT staff FROM public.flags)); GRANT SELECT ON public.diagrams TO authenticated;
INSERT INTO public.diagrams (title, model_name, image_path, sort_order, kind, catalog_edition, created_at, updated_at)
  SELECT 'Fig.' || g || '. 구역', CASE WHEN g % 2 = 0 THEN '기종A' END, 'p/' || g || '.webp', g % 7, CASE WHEN g = 5 THEN 'photo' ELSE 'diagram' END, CASE WHEN g > 20 THEN '책 "1"' END,
    '2026-01-01'::timestamptz + g * interval '1 minute', '2026-01-02' FROM generate_series(1, 40) g;`;

describe.skipIf(!existsSync(LIB))("0123 도면 목록 SQL (임시 Postgres)", () => {
  let q: <T = Record<string, unknown>>(sql: string, p?: unknown[]) => Promise<T[]>;
  const list = async (since: string | null = null) => (await q<{ l: DiagramListData }>("SELECT public.diagram_list($1) AS l", [since]))[0].l;
  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(LIB).href);
    const db = new PGlite();
    await db.exec(BASE);
    await db.exec(readFileSync("drizzle/migrations/0123_diagram_list.sql", "utf8"));
    await db.exec("SET ROLE authenticated");
    q = async (sql, p) => (await db.query(sql, p)).rows;
  });
  it("예전 목록과 같은 도면을 같은 순서로 준다", async () => {
    const l = await list();
    expect(isDiagramList(l) && isWhole(l)).toBe(true);
    expect(l.books.length).toBeLessThanOrEqual(5);
    const want = await q("SELECT id, title, model_name, machine_type, image_path, kind, sort_order, manufacturer, catalog_edition, serial_start, serial_end FROM public.diagrams ORDER BY sort_order, created_at DESC, id");
    expect(decodeDiagramList(l).map(({ created_at: _c, ...d }) => d)).toEqual(want);
  });
  it("바뀐 도면만 보내고, 합치면 새로 받은 것과 같다. 지운 도면이 있으면 전체를 다시 받게 한다", async () => {
    const base = await list();
    await q("RESET ROLE");
    await q("UPDATE public.diagrams SET title = '고친 이름', model_name = '새 기종', updated_at = now() WHERE title = 'Fig.3. 구역'");
    await q("INSERT INTO public.diagrams (title, image_path, sort_order) VALUES ('새 도면', 'p/n.webp', 3)");
    await q("SET ROLE authenticated");
    const delta = await list("2026-06-01T00:00:00Z");
    expect(delta.id).toHaveLength(2);
    expect(decodeDiagramList(mergeDiagramList(base, delta)!)).toEqual(decodeDiagramList(await list()));
    await q("RESET ROLE");
    await q("DELETE FROM public.diagrams WHERE title = 'Fig.4. 구역'");
    await q("SET ROLE authenticated");
    expect(mergeDiagramList(base, await list("2026-06-01T00:00:00Z"))).toBeNull();
  });
  it("직원이 아니면 비어 있다", async () => {
    await q("RESET ROLE"); await q("UPDATE public.flags SET staff = false"); await q("SET ROLE authenticated");
    expect(await list()).toMatchObject({ n: 0, sum: 0, id: [], books: [] });
  });
});
