/**
 * 0122_diagram_books.sql 을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만).
 * 표는 함수가 읽는 칸만 만들고, 기종·품번은 지어낸 것.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const LIB = resolve(".pgtmp/node_modules/@electric-sql/pglite/dist/index.js");
const DIR = "drizzle/migrations";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE TYPE public.app_role AS ENUM ('admin', 'employee');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT ''${id(99)}''::uuid';
CREATE TABLE public.flags (staff boolean, manage boolean, admin boolean); INSERT INTO public.flags VALUES (true, true, true); GRANT SELECT ON public.flags TO authenticated; GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION public.is_staff(_user_id uuid) RETURNS boolean LANGUAGE sql AS 'SELECT staff FROM public.flags';
CREATE FUNCTION public.can_manage_diagrams() RETURNS boolean LANGUAGE sql AS 'SELECT manage FROM public.flags';
CREATE FUNCTION public.has_role(_u uuid, _r public.app_role) RETURNS boolean LANGUAGE sql AS 'SELECT admin FROM public.flags';
CREATE TABLE public.diagrams (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, model_name text, notes text, kind text NOT NULL DEFAULT 'diagram', manufacturer text NOT NULL DEFAULT '얀마', catalog_edition text);
CREATE TABLE public.diagram_hotspots (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), diagram_id uuid NOT NULL REFERENCES public.diagrams(id) ON DELETE CASCADE, part_code text NOT NULL, part_name text,
  x numeric NOT NULL, y numeric NOT NULL, w numeric NOT NULL, h numeric NOT NULL, notes text, target_diagram_id uuid, callout_no text, fitment jsonb);
CREATE TABLE public.machines (id uuid DEFAULT gen_random_uuid(), manufacturer text, model_name text, kind text NOT NULL DEFAULT '본기계', machine_type text);
GRANT SELECT ON public.diagrams, public.diagram_hotspots, public.machines TO authenticated;
`;
const code = (p: number, i: number) => `1C7${100 + p}-0${1000 + i}`;

describe.skipIf(!existsSync(LIB))("0122 얀마 책 SQL (임시 Postgres)", () => {
  let q: <T = Record<string, unknown>>(sql: string, p?: unknown[]) => Promise<T[]>;
  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(LIB).href);
    const db = new PGlite();
    await db.exec(BASE);
    await db.exec(readFileSync(`${DIR}/${readdirSync(DIR).find(f => f.startsWith("0122_"))}`, "utf8"));
    q = async (sql, p) => (await db.query(sql, p)).rows;
    // 책 가: 2~11쪽, 쪽마다 부품 6개 + 규격 볼트 1개. 책 나: 같은 부품인데 쪽 번호가 한 쪽씩 밀렸다
    for (let p = 2; p <= 11; p++) for (const [book, shift] of [["가", 0], ["나", 1]] as const) {
      const d = id(p * 10 + shift);
      await q("INSERT INTO public.diagrams (id, title, model_name, notes) VALUES ($1, $2, $3, $4)", [d, `Fig.${p}. 구역 (기종${book})`, `기종${book}`, `${book} 책 (1).pdf ${p + shift}쪽 자동 등록`]);
      for (let i = 0; i < 6; i++) await q("INSERT INTO public.diagram_hotspots (id, diagram_id, part_code, x, y, w, h) VALUES ($1, $2, $3, 54, $4, 42, 1.7)", [id(p * 1000 + shift * 100 + i), d, code(p, i), 12 + i * 2]);
      await q("INSERT INTO public.diagram_hotspots (diagram_id, part_code, x, y, w, h) VALUES ($1, '26014-060162', 54, 30, 42, 1.7)", [d]);
      await q("INSERT INTO public.diagram_hotspots (diagram_id, part_code, callout_no, x, y, w, h, notes) VALUES ($1, $2, '1', 10, 10, 2, 2, 'ocr-auto')", [d, code(p, 0)]);
    }
  }, 60_000);
  const pages = (from: number, n: number) => JSON.stringify(Array.from({ length: n }, (_, k) => ({ label: String(from + k), codes: Array.from({ length: 6 }, (_, i) => code(from + k, i)) })));
  const item = { id: id(20), title: "Fig.2. 에어클리너 (기종가)", spots: [
    { id: id(2000), part_name: "이름0", fitment: { no: "1", models: [] } }, { id: id(2001), part_name: "이름1", x: 54, y: 50, w: 42, h: 1.7 }, { id: id(3000), part_name: "다른 도면 줄" },
  ], add: [{ part_code: "1C7102-09999", part_name: "빠진 줄", x: 54, y: 40, w: 42, h: 1.7, fitment: { no: "9", models: [] } }, { part_code: "이상한 번호", part_name: null, x: 1, y: 1, w: 1, h: 1 }] };
  const fill = (items: unknown[], edition: string, model: string | null = null) => q<{ n: number }>("SELECT public.fill_diagram_book($1::jsonb, $2, $3) n", [JSON.stringify(items), edition, model]);

  it("얀마 화면에 나온 책 15권이 목록에 들어 있다", async () => {
    expect((await q<{ n: number }>("SELECT count(*)::int n FROM public.diagram_books"))[0].n).toBe(15);
    await expect(q("INSERT INTO public.diagram_books (book_no) VALUES ('YR6D')")).rejects.toThrow();
  });
  it("같은 쪽 번호에 같은 부품이 있는 책만 찾고, 쪽이 밀린 책은 찾지 않는다", async () => {
    expect(await q("SELECT * FROM public.find_diagram_book($1::jsonb)", [pages(2, 10)])).toEqual([{ model_name: "기종가", file_name: "가 책 (1).pdf", matched: 10, seen: 10 }]);
    expect(await q("SELECT * FROM public.find_diagram_book($1::jsonb)", [JSON.stringify([{ label: "2", codes: ["9Z9999-99999"] }])])).toEqual([]);
  });
  it("비어 있는 칸만 채우고, 다시 해도 늘지 않으며, 바꾸기 전 값을 남긴다", async () => {
    await q("UPDATE public.diagram_hotspots SET part_name = '직원이 적은 이름' WHERE id = $1", [id(2000)]);
    expect((await fill([item], "0CNP7-M00490KO · Nov., 2026"))[0].n).toBe(1);
    expect((await fill([item], "0CNP7-M00490KO · Nov., 2026"))[0].n).toBe(0);
    expect((await q("SELECT title, model_name, catalog_edition, notes FROM public.diagrams WHERE id = $1", [id(20)]))[0])
      .toEqual({ title: "Fig.2. 에어클리너 (기종가)", model_name: "기종가", catalog_edition: "0CNP7-M00490KO · Nov., 2026", notes: "가 책 (1).pdf 2쪽 자동 등록" });
    expect(await q("SELECT part_name, fitment->>'no' no, y::float y FROM public.diagram_hotspots WHERE id = ANY ($1) ORDER BY id", [[id(2000), id(2001), id(2002), id(3000)]]))
      .toEqual([{ part_name: "직원이 적은 이름", no: "1", y: 12 }, { part_name: "이름1", no: null, y: 50 }, { part_name: null, no: null, y: 16 }, { part_name: null, no: null, y: 12 }]);
    expect((await q<{ n: number }>("SELECT count(*)::int n FROM public.diagram_hotspots WHERE diagram_id = $1", [id(20)]))[0].n).toBe(9);
    expect((await q("SELECT part_code FROM public.diagram_hotspots WHERE diagram_id = $1 AND callout_no IS NOT NULL", [id(20)]))).toHaveLength(1);
    const log = await q<{ old_sheet: Record<string, unknown>; old_spots: { id: string; y: number; part_name: string | null }[]; added: string[] }>("SELECT old_sheet, old_spots, added FROM public.diagram_fill_log");
    expect(log).toHaveLength(1);
    expect(log[0].old_sheet).toEqual({ title: "Fig.2. 구역 (기종가)", model_name: "기종가", catalog_edition: null });
    expect(log[0].old_spots.map(s => [s.id, s.y, s.part_name]).sort()).toEqual([[id(2000), 12, "직원이 적은 이름"], [id(2001), 14, null]]);
    expect(log[0].added).toHaveLength(1);
  });
  it("번호가 달린 뒤에는 번호 없는 책 찾기에서 빠지고, 다른 책 번호로는 덮지 않는다", async () => {
    expect((await q<{ matched: number }>("SELECT * FROM public.find_diagram_book($1::jsonb)", [pages(2, 10)]))[0].matched).toBe(9);
    await expect(fill([item], "0CNP7-M00500KO · Nov., 2026")).rejects.toThrow(/다른 책/);
    await expect(fill([item], "번호 아님")).rejects.toThrow(/책 번호/);
    await expect(fill([{ id: id(777), spots: [], add: [] }], "0CNP7-M00490")).rejects.toThrow(/없어졌어요/);
  });
  it("기종 이름은 보낸 때만 고친다", async () => {
    expect((await fill([{ id: id(30), title: "Fig.3. 구역 (기종다)", spots: [], add: [] }], "0CNP7-M00490KO · Nov., 2026", " 기종다 "))[0].n).toBe(1);
    expect(await q("SELECT model_name, title FROM public.diagrams WHERE id = $1", [id(30)])).toEqual([{ model_name: "기종다", title: "Fig.3. 구역 (기종다)" }]);
    await expect(fill([{ id: id(30), spots: [], add: [] }], "0CNP7-M00490", " ")).rejects.toThrow(/기종 이름/);
  });
  it("책장: 등록된 도면은 판본·기종·파일로, 얀마 기계만 기종으로 센다", async () => {
    await q("INSERT INTO public.machines (manufacturer, model_name) VALUES ('얀마', 'yr6dz-f '), ('얀마', 'YR6DZ-F'), ('얀마', ''), ('기타', 'ABC1')");
    await q("INSERT INTO public.machines (manufacturer, model_name, kind, machine_type) VALUES ('얀마', 'PS6D', '작업기', '새기계'), ('얀마', 'LS7195', '본기계', '타사기계')");
    const { s } = (await q<{ s: { shelf: { edition: string | null; model: string; file: string; n: number }[]; machines: unknown[] } }>("SELECT public.diagram_book_shelf() s"))[0];
    expect(s.machines).toEqual([{ model: "YR6DZ-F", n: 2 }]);
    expect(s.shelf.find(x => x.model === "기종나")).toEqual({ edition: null, model: "기종나", file: "나 책 (1).pdf", n: 10 });
    expect(s.shelf.reduce((n, x) => n + x.n, 0)).toBe(20);
  });
  it("권한이 없으면 채우지도 목록을 고치지도 못하고, 보관 기록은 관리자만 본다", async () => {
    await q("UPDATE public.flags SET manage = false, admin = false");
    await expect(fill([item], "0CNP7-M00490")).rejects.toThrow(/권한/);
    await q("SET ROLE authenticated");
    try {
      await expect(q("INSERT INTO public.diagram_books (book_no) VALUES ('0CNP9-M00001')")).rejects.toThrow(/row-level security/);
      expect(await q("UPDATE public.diagram_books SET models = '{}' RETURNING book_no")).toEqual([]);
      await expect(q("DELETE FROM public.diagram_books")).rejects.toThrow(/permission denied/);
      await expect(q("INSERT INTO public.diagram_fill_log (diagram_id, old_sheet, old_spots) VALUES (gen_random_uuid(), '{}', '[]')")).rejects.toThrow(/permission denied/);
      expect(await q("SELECT 1 FROM public.diagram_fill_log")).toEqual([]);
      expect(await q("SELECT 1 FROM public.diagram_books")).toHaveLength(15);
    } finally { await q("RESET ROLE"); }
  });
});
