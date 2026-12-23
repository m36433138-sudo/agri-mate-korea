/** 0072 + 0124 AI 하루 한도 SQL을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const LIB = resolve(".pgtmp/node_modules/@electric-sql/pglite/dist/index.js");
const A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b", ADMIN = "00000000-0000-4000-8000-0000000000ff";
const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION public.has_role(u uuid, r text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}' AND r = 'admin' $$;
CREATE FUNCTION public.is_staff(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u IS NOT NULL $$;
CREATE TABLE public.employees (user_id uuid, name text, created_at timestamptz DEFAULT now());
CREATE TABLE public.customers (user_id uuid, name text);`;
const PHOTO = "find-part-by-photo";

describe.skipIf(!existsSync(LIB))("AI 하루 한도 SQL (임시 Postgres)", () => {
  let q: <T = Record<string, unknown>>(sql: string, p?: unknown[]) => Promise<T[]>;
  const claim = async (u: string, f: string) => (await q<{ r: { ok: boolean; id?: string; message?: string } }>("SELECT public.ai_claim($1, $2) AS r", [u, f]))[0].r;
  const finish = (id: string, status = "ok", cost = 0.1) => q("SELECT public.ai_finish($1, $2, 1, 1, 0, 0, $3, 'm', NULL)", [id, status, cost]);
  const left = async (u: string, f = PHOTO) => {
    await q("SELECT set_config('app.uid', $1, false)", [u]);
    return (await q<{ r: unknown }>("SELECT public.ai_feature_today($1) AS r", [f]))[0].r;
  };
  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(LIB).href);
    const db = new PGlite();
    await db.exec(BASE);
    await db.exec(readFileSync("drizzle/migrations/0072_ai_daily_limit.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0124_ai_feature_limit.sql", "utf8"));
    q = async (sql, p) => (await db.query(sql, p)).rows;
  });
  beforeEach(async () => { await q("DELETE FROM public.ai_usage"); await q("UPDATE public.ai_settings SET per_user_daily = 50, daily_budget_krw = 5000, feature_daily = '{\"find-part-by-photo\": 3}'"); });

  it("사진으로 부품 찾기는 한 사람 하루 3번 (관리자도, 사람마다 따로)", async () => {
    for (const u of [A, ADMIN]) {
      for (let i = 0; i < 3; i++) { const r = await claim(u, PHOTO); expect(r.ok).toBe(true); await finish(r.id!); }
      const no = await claim(u, PHOTO);
      expect(no.ok).toBe(false);
      expect(no.message).toContain("하루 3번");
      expect(await left(u)).toEqual({ used: 3, limit: 3, left: 0 });
    }
    expect((await claim(B, PHOTO)).ok).toBe(true);
    // 다른 기능은 그대로 쓴다
    expect((await claim(A, "read-receipt")).ok).toBe(true);
    expect(await left(A, "read-receipt")).toEqual({ used: 1, limit: null, left: null });
  });
  it("동시에 여러 장을 보내도 3번을 넘지 않고, 실패한 것·끊긴 것은 세지 않는다", async () => {
    const rs = [await claim(A, PHOTO), await claim(A, PHOTO), await claim(A, PHOTO), await claim(A, PHOTO)];
    expect(rs.map((r) => r.ok)).toEqual([true, true, true, false]);
    await finish(rs[0].id!, "error");
    expect(await left(A)).toMatchObject({ used: 2, left: 1 });
    await q("UPDATE public.ai_usage SET created_at = now() - interval '11 minutes' WHERE id = $1", [rs[1].id]);
    expect(await left(A)).toMatchObject({ used: 1, left: 2 });
  });
  it("어제 쓴 것은 세지 않고, 횟수를 바꾸거나 없앨 수 있다", async () => {
    const r = await claim(A, PHOTO); await finish(r.id!);
    await q("UPDATE public.ai_usage SET day = day - 1");
    expect(await left(A)).toMatchObject({ used: 0, left: 3 });
    await q("UPDATE public.ai_settings SET feature_daily = '{\"find-part-by-photo\": 0}'");
    expect((await claim(A, PHOTO)).ok).toBe(false);
    await q("UPDATE public.ai_settings SET feature_daily = '{}'");
    for (let i = 0; i < 5; i++) expect((await claim(A, PHOTO)).ok).toBe(true);
    for (const bad of ['{"x": -1}', '{"x": "3"}', '{"x": 1.5}', "[]", '{"x": null}']) await expect(q("UPDATE public.ai_settings SET feature_daily = $1::jsonb", [bad])).rejects.toThrow();
  });
  it("전체 횟수·회사 금액 한도는 예전 그대로", async () => {
    await q("UPDATE public.ai_settings SET per_user_daily = 1");
    await claim(A, "chat");
    expect((await claim(A, "chat")).message).toContain("1번 다 썼어요");
    await claim(ADMIN, "chat");
    const r = await claim(ADMIN, "chat");
    expect(r.ok).toBe(true);
    await finish(r.id!, "ok", 10);
    expect((await claim(B, "chat")).message).toContain("회사 전체");
  });
  it("직원은 남의 한도를 못 보고 한도 함수를 직접 부르지 못한다", async () => {
    await q("SET ROLE authenticated");
    try {
      expect(await left(B)).toEqual({ used: 0, limit: 3, left: 3 });
      await expect(claim(A, PHOTO)).rejects.toThrow(/permission denied/);
      await expect(q("SELECT public._ai_feature_used($1, $2)", [A, PHOTO])).rejects.toThrow(/permission denied/);
    } finally { await q("RESET ROLE"); }
  });
});
