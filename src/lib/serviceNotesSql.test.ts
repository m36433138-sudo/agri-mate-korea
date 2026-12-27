/** 0133_service_notes.sql 과 0134_service_note_views.sql 을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const LIB = resolve(".pgtmp/node_modules/@electric-sql/pglite/dist/index.js");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [TECH, SENIOR, CUSTOMER] = [id(91), id(93), id(94)]; // 직원A, 도면 담당, 직원이 아닌 계정
const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
CREATE FUNCTION public.is_staff(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u IN ('${TECH}', '${SENIOR}') $$;
CREATE FUNCTION public.can_manage_diagrams() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() = '${SENIOR}' $$;
CREATE FUNCTION public._actor_name(u uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT CASE u WHEN '${TECH}' THEN '직원A' WHEN '${SENIOR}' THEN '직원C' END $$;
CREATE TABLE public.audit_log (table_name text, action text);
CREATE FUNCTION public.audit_row() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN INSERT INTO public.audit_log VALUES (TG_TABLE_NAME, TG_OP); RETURN NULL; END $$;
CREATE TABLE public.error_code_catalog (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), series text, code text);
INSERT INTO public.error_code_catalog (series, code) VALUES ('기종가', '84 04610.**');`;

describe.skipIf(!existsSync(LIB))("0133 · 0134 정비 자료 SQL (임시 Postgres)", () => {
  type Row = Record<string, unknown>;
  let q: <T = Row>(sql: string, p?: unknown[]) => Promise<T[]>;
  const as = async (uid: string | null) => {
    await q("RESET ROLE");
    await q("SELECT set_config('app.uid', $1, false)", [uid ?? ""]);
    if (uid) await q("SET ROLE authenticated");
  };
  let n = 0;
  const add = async (over: Row = {}) => {
    const m: Row = { source_key: `a:${++n}`, book: "a", page_label: "1-1", page_no: 3, kind: "배선", title: " 커플러 물 ", body: "\n볼트를 먼저 풀어요\n", part_codes: [" aaa111-00010 ", "AAA111-00010", "", "bbb"], ...over };
    const k = Object.keys(m);
    return (await q(`INSERT INTO public.service_notes (${k}) VALUES (${k.map((_, i) => `$${i + 1}`)}) RETURNING *`, Object.values(m)))[0];
  };
  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(LIB).href);
    const db = new PGlite();
    await db.exec(BASE);
    for (const f of ["0133_service_notes", "0134_service_note_views"]) await db.exec(readFileSync(`drizzle/migrations/${f}.sql`, "utf8"));
    q = async (sql, p) => (await db.query(sql, p)).rows;
  });

  it("번호는 대문자로 한 번씩, 앞뒤 빈칸은 뗀다", async () => {
    await as(null);
    expect(await add()).toMatchObject({ title: "커플러 물", body: "볼트를 먼저 풀어요", part_codes: ["AAA111-00010", "BBB"], hidden_at: null });
    expect(await add({ part_codes: [], places: ["harness"] })).toMatchObject({ part_codes: [], places: ["harness"] });
  });

  it("어디에도 붙지 않은 것, 없는 갈래, 같은 자료 두 번은 막는다", async () => {
    await as(null);
    await expect(add({ part_codes: [" "] })).rejects.toThrow(/check/i);
    await expect(add({ kind: "기타" })).rejects.toThrow(/check/i);
    await expect(add({ source_key: "a:1" })).rejects.toThrow(/unique|duplicate/i);
  });

  it("도면 담당만 고치고, 어느 책의 몇 쪽인지는 못 바꾼다", async () => {
    await as(null);
    const { id: one } = await add();
    await as(TECH);
    expect(await q("UPDATE public.service_notes SET body = '고침' WHERE id = $1 RETURNING id", [one])).toEqual([]);
    await expect(add()).rejects.toThrow(/permission denied/);
    await as(SENIOR);
    const [b] = await q("UPDATE public.service_notes SET body = '고침', page_no = 99, book = 'z', source_key = 'z', hidden_at = now() WHERE id = $1 RETURNING *", [one]);
    expect(b).toMatchObject({ body: "고침", page_no: 3, book: "a", updated_by_name: "직원C" });
    expect(b.hidden_at).not.toBeNull();
    await as(null);
    expect(await q("SELECT table_name, action FROM public.audit_log")).toEqual([{ table_name: "service_notes", action: "UPDATE" }]);
  });

  it("보여 줄 그림 자리는 목록으로만 적고, 글을 고쳐도 그대로 남는다", async () => {
    await as(null);
    const views = [{ p: 3, n: "회로도", b: [10, 20, 30, 40], s: [{ t: "J24", b: [12, 22, 3, 1] }] }];
    const { id: one } = await add({ views: JSON.stringify(views) });
    for (const bad of ["{}", "[]", "3", JSON.stringify(Array(9).fill(views[0])), JSON.stringify([{ p: 3, n: "가".repeat(12000) }])]) await expect(add({ views: bad })).rejects.toThrow(/service_notes_views_check/);
    await as(SENIOR);
    expect((await q("UPDATE public.service_notes SET body = '고침', views = NULL WHERE id = $1 RETURNING body, views", [one]))[0]).toEqual({ body: "고침", views });
    await as(null);
    expect((await q("UPDATE public.service_notes SET views = NULL WHERE id = $1 RETURNING views, updated_by_name", [one]))[0]).toEqual({ views: null, updated_by_name: "직원C" });
  });

  it("직원만 본다", async () => {
    await as(CUSTOMER);
    expect(await q("SELECT id FROM public.service_notes")).toEqual([]);
    await as(TECH);
    expect((await q("SELECT id FROM public.service_notes")).length).toBeGreaterThan(0);
  });

  it("에러코드에 부품번호 칸이 생기고 비어 있다", async () => {
    await as(null);
    expect(await q("SELECT part_codes FROM public.error_code_catalog")).toEqual([{ part_codes: [] }]);
  });
});
