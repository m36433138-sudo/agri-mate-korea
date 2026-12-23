/** 0129_photo_part_marks.sql, 0130_photo_mark_areas.sql 을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const LIB = resolve(".pgtmp/node_modules/@electric-sql/pglite/dist/index.js");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [PHOTO, PHOTO2, SHEET, SHEET2, OTHER] = [id(1), id(2), id(11), id(12), id(13)];
const [TECH, SENIOR, READER] = [id(91), id(92), id(93)]; // 직원A, 직원B(둘 다 도면 권한), 보기만 하는 직원
const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
CREATE FUNCTION public.is_staff(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u IS NOT NULL $$;
CREATE FUNCTION public.can_manage_diagrams() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IN ('${TECH}', '${SENIOR}') $$;
CREATE FUNCTION public.can_delete_diagrams() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() = '${SENIOR}' $$;
CREATE FUNCTION public._actor_name(u uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT CASE u WHEN '${TECH}' THEN '직원A' WHEN '${SENIOR}' THEN '직원B' END $$;
CREATE FUNCTION public.my_employee_name() RETURNS text LANGUAGE sql STABLE AS $$ SELECT public._actor_name(auth.uid()) $$;
CREATE TABLE public.audit_log (table_name text, action text);
CREATE FUNCTION public.audit_row() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN
  INSERT INTO public.audit_log VALUES (TG_TABLE_NAME, CASE WHEN current_setting('app.restoring', true) = 'on' THEN '되살림' ELSE TG_OP END); RETURN NULL; END $$;
CREATE TABLE public.diagrams (id uuid PRIMARY KEY, title text, model_name text, manufacturer text DEFAULT '얀마', catalog_edition text, image_path text, kind text NOT NULL DEFAULT 'diagram');
CREATE TABLE public.diagram_hotspots (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), diagram_id uuid NOT NULL REFERENCES public.diagrams(id) ON DELETE CASCADE, part_code text NOT NULL, part_name text,
  callout_no text, target_diagram_id uuid REFERENCES public.diagrams(id) ON DELETE CASCADE);
CREATE TABLE public.insurance_estimate_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), diagram_id uuid REFERENCES public.diagrams(id) ON DELETE SET NULL);
CREATE TABLE public.diagram_trash (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), diagram_id uuid NOT NULL, title text, model_name text, kind text, image_path text, row_data jsonb NOT NULL, hotspots jsonb NOT NULL,
  inbound jsonb NOT NULL, estimate_items uuid[] NOT NULL DEFAULT '{}', deleted_by uuid DEFAULT auth.uid(), deleted_by_name text, deleted_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.diagrams, public.diagram_hotspots TO authenticated;
INSERT INTO public.diagrams (id, title, model_name, kind, catalog_edition) VALUES ('${PHOTO}', '사진 1', '기종A', 'photo', NULL), ('${PHOTO2}', '사진 2', '기종B', 'photo', NULL),
  ('${SHEET}', 'Fig.1', '기종A', 'diagram', '책1'), ('${SHEET2}', 'Fig.2', '기종A', 'diagram', '책1'), ('${OTHER}', 'Fig.1', '기종B', 'diagram', '책2');
INSERT INTO public.diagram_hotspots (diagram_id, part_code) VALUES ('${SHEET}', 'AAA111-00010'), ('${SHEET}', 'AAA111-00010'), ('${SHEET}', 'AAA111-00020'), ('${SHEET2}', 'AAA111-00030'), ('${OTHER}', 'AAA111-00010');`;

describe.skipIf(!existsSync(LIB))("0129·0130 사진 ↔ 도면 맞추기 SQL (임시 Postgres)", () => {
  type Row = Record<string, unknown>;
  let q: <T = Row>(sql: string, p?: unknown[]) => Promise<T[]>;
  const as = async (uid: string | null) => { await q("RESET ROLE"); await q("SELECT set_config('app.uid', $1, false)", [uid ?? ""]); await q("SET ROLE authenticated"); };
  const add = async (over: Row = {}) => {
    const m: Row = { photo_id: PHOTO, x: 10.1234, y: 20, part_code: " aaa111-00010 ", part_name: "부품가", diagram_id: SHEET, callout_no: "1", status: "추정", ...over };
    const k = Object.keys(m);
    return (await q(`INSERT INTO public.photo_part_marks (${k}) VALUES (${k.map((_, i) => `$${i + 1}`)}) RETURNING *`, Object.values(m)))[0];
  };
  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(LIB).href);
    const db = new PGlite();
    await db.exec(BASE);
    await db.exec(readFileSync("drizzle/migrations/0129_photo_part_marks.sql", "utf8"));
    // 0130 전에 점만 찍어 둔 것은 그대로 남아야 한다
    await db.exec(`INSERT INTO public.photo_part_marks (id, photo_id, x, y, part_code) VALUES ('${id(50)}', '${PHOTO}', 12.345, 67.89, 'OLD111-00001')`);
    await db.exec(readFileSync("drizzle/migrations/0130_photo_mark_areas.sql", "utf8"));
    q = async (sql, p) => (await db.query(sql, p)).rows;
  });

  it("예전에 찍은 점은 그대로 두고 네모만 비어 있다", async () => {
    await as(TECH);
    const [old] = await q("SELECT * FROM public.photo_part_marks WHERE id = $1", [id(50)]);
    expect(old).toMatchObject({ part_code: "OLD111-00001", w: null, h: null, sheet_x: null, sheet_h: null });
    expect([Number(old.x), Number(old.y)]).toEqual([12.345, 67.89]);
    await q("DELETE FROM public.photo_part_marks");
  });

  it("사진·도면 네모는 다 있거나 다 비어야 하고, 예전 화면이 부품만 바꾸면 앞 부품의 도면 네모를 비운다", async () => {
    await as(TECH);
    const sheet = { sheet_x: 1, sheet_y: 2, sheet_w: 3, sheet_h: 4 };
    await expect(add({ w: 10 })).rejects.toThrow(/photo_part_marks_area_chk/);
    await expect(add({ w: 10, h: 0 })).rejects.toThrow(/photo_part_marks_area_chk/);
    await expect(add({ sheet_x: 1 })).rejects.toThrow(/photo_part_marks_sheet_area_chk/);
    await expect(add({ ...sheet, sheet_x: 98 })).rejects.toThrow(/photo_part_marks_sheet_area_chk/);
    const m = await add({ w: 10, h: 20, ...sheet });
    const set = async (sql: string) => (await q(`UPDATE public.photo_part_marks SET ${sql} WHERE id = $1 RETURNING *`, [m.id]))[0];
    expect(Number((await set("status = '확인함'")).sheet_w)).toBe(3);
    expect(Number((await set("part_code = 'AAA111-00020', callout_no = '2', sheet_w = 5")).sheet_w)).toBe(5);
    expect(await set("part_code = 'AAA111-00030'")).toMatchObject({ sheet_x: null, sheet_h: null, w: "10.000" });
    await q("DELETE FROM public.photo_part_marks");
  });

  it("찍은 사람은 서버가 적고, 확인하면 확인한 사람이 남고, 다시 추정으로 돌리면 지워진다", async () => {
    await as(TECH);
    const m = await add({ created_by_name: "거짓", confirmed_by_name: "거짓" });
    expect(m).toMatchObject({ part_code: "AAA111-00010", created_by_name: "직원A", confirmed_by_name: null, status: "추정" });
    await as(SENIOR);
    const [ok] = await q("UPDATE public.photo_part_marks SET status = '확인함', created_by_name = '거짓' WHERE id = $1 RETURNING *", [m.id]);
    expect(ok).toMatchObject({ created_by_name: "직원A", confirmed_by_name: "직원B" });
    await as(TECH);
    // 자리만 옮기면 확인한 사람은 그대로, 다른 부품으로 바꾸면 바꾼 사람이 확인한 것이 된다
    const [moved] = await q("UPDATE public.photo_part_marks SET x = 50 WHERE id = $1 RETURNING *", [m.id]);
    expect(moved.confirmed_by_name).toBe("직원B");
    const [changed] = await q("UPDATE public.photo_part_marks SET part_code = 'AAA111-00020' WHERE id = $1 RETURNING *", [m.id]);
    expect(changed.confirmed_by_name).toBe("직원A");
    const [back] = await q("UPDATE public.photo_part_marks SET status = '추정' WHERE id = $1 RETURNING *", [m.id]);
    expect(back).toMatchObject({ confirmed_by_name: null, confirmed_at: null });
    await q("DELETE FROM public.photo_part_marks");
  });

  it("권한 없는 직원은 보기만 하고, 사진이 아닌 곳이나 도면이 아닌 것에는 못 잇는다", async () => {
    await as(TECH);
    const m = await add();
    await expect(add({ photo_id: SHEET })).rejects.toThrow("기계 사진에만");
    await expect(add({ diagram_id: PHOTO2 })).rejects.toThrow("부품 도면이 아니에요");
    await expect(add({ x: 101 })).rejects.toThrow();
    await as(READER);
    expect(await q("SELECT id FROM public.photo_part_marks")).toHaveLength(1);
    await expect(add()).rejects.toThrow(/row-level security/);
    expect(await q("UPDATE public.photo_part_marks SET note = '몰래' WHERE id = $1 RETURNING id", [m.id])).toHaveLength(0);
    expect(await q("DELETE FROM public.photo_part_marks RETURNING id")).toHaveLength(0);
    await as(null);
    expect(await q("SELECT id FROM public.photo_part_marks")).toHaveLength(0);
    await as(TECH);
    await q("DELETE FROM public.photo_part_marks");
  });

  it("사진별 개수와, 같은 책 부품 중 몇 가지를 맞췄는지 센다 (같은 번호는 한 번, 다른 기종 사진도 인정)", async () => {
    await as(TECH);
    await add(); await add({ x: 90 }); await add({ photo_id: PHOTO2, part_code: "AAA111-00030", status: "확인함", diagram_id: null });
    const [{ c }] = await q<{ c: Row }>("SELECT public.photo_mark_counts() c");
    expect(c).toEqual({ parts: 2, sure: 1, photos: { [PHOTO]: [2, 0], [PHOTO2]: [1, 1] } });
    const progress = async (d: string) => (await q<{ p: Row }>("SELECT public.photo_match_progress($1) p", [d]))[0].p;
    expect(await progress(SHEET)).toEqual({ total: 3, matched: 2, sure: 1 });
    expect(await progress(OTHER)).toEqual({ total: 1, matched: 1, sure: 0 });
    expect(await progress(PHOTO)).toEqual({ total: 0, matched: 0, sure: 0 });
    await q("DELETE FROM public.photo_part_marks");
  });

  it("고른 책 안에서만 부품을 찾고, 띄어쓰기·하이픈이 달라도 찾는다", async () => {
    await q("RESET ROLE");
    await q(`INSERT INTO public.diagram_hotspots (diagram_id, part_code, part_name) VALUES ('${SHEET}', 'BBB222-00010', '에어클리너 조합'), ('${SHEET2}', 'BBB222-00020', '엘리먼트, 에어 클리너'), ('${OTHER}', 'BBB222-00010', '에어클리너 조합')`);
    await as(TECH);
    const find = async (term: string, models = ["기종A"]) =>
      (await q<{ r: { id: string; n: number; codes: string[] }[] }>("SELECT public.search_book_parts($1, $2) r", [models, term]))[0].r.map((h) => [h.id, h.codes]).sort();
    const both = [[SHEET, ["BBB222-00010"]], [SHEET2, ["BBB222-00020"]]];
    expect(await find("에어 클리너")).toEqual(both);
    expect(await find("에어클리너")).toEqual(both);
    expect(await find("클리너 엘리먼트")).toEqual([both[1]]);
    expect(await find("bbb22200020")).toEqual([both[1]]);
    expect(await find("bbb222-00010 조합")).toEqual([both[0]]);
    expect(await find("에어클리너", ["기종A", "기종B"])).toHaveLength(3);
    expect(await find(" - % ")).toEqual([]);
    expect(await find("없는부품")).toEqual([]);
  });

  it("사진이나 도면을 휴지통에 넣었다가 되살리면 점과 찍은 사람·확인한 사람이 그대로 돌아온다", async () => {
    await as(TECH);
    const m = await add({ status: "확인함", note: "메모", w: 10, h: 20, sheet_x: 1, sheet_y: 2, sheet_w: 3, sheet_h: 4 });
    const now = async () => (await q("SELECT * FROM public.photo_part_marks WHERE id = $1", [m.id]))[0];
    await as(SENIOR);
    const trash = async (d: string) => (await q<{ t: string }>("SELECT public.trash_diagram($1) t", [d]))[0].t;
    const restore = (t: string) => q("SELECT public.restore_diagram($1)", [t]);
    // 사진
    const t1 = await trash(PHOTO);
    expect(await now()).toBeUndefined();
    await restore(t1);
    expect(await now()).toEqual(m);
    // 도면만: 점과 부품번호는 남고, 되살리면 다시 이어진다
    const t2 = await trash(SHEET);
    expect(await now()).toMatchObject({ diagram_id: null, part_code: "AAA111-00010", status: "확인함", confirmed_by_name: "직원A", sheet_x: m.sheet_x });
    await restore(t2);
    expect(await now()).toMatchObject({ diagram_id: SHEET, created_by_name: "직원A", confirmed_by_name: "직원A", sheet_w: m.sheet_w, w: m.w });
    // 둘 다: 도면이 아직 없으면 도면 없이 돌아오고, 도면을 되살리면 이어진다
    const [t3, t4] = [await trash(SHEET), await trash(PHOTO)];
    await restore(t4);
    expect(await now()).toMatchObject({ diagram_id: null, note: "메모" });
    await restore(t3);
    expect(await now()).toMatchObject({ diagram_id: SHEET });
    // 되살린 뒤에는 도장이 다시 찍힌다
    expect((await add({ created_by_name: "거짓" })).created_by_name).toBe("직원B");
    await q("DELETE FROM public.photo_part_marks");
  });
});
