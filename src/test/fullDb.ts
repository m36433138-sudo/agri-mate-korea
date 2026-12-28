/**
 * 운영과 같은 구조의 임시 데이터베이스 (자료는 없음). 새 마이그레이션을 진짜 표·함수·권한 위에서 시험한다.
 * 구조 묶음(.pgtmp/full)은 깃에 넣지 않으므로 없으면 시험을 건너뛴다. base.txt = 묶음에 이미 든 마지막 마이그레이션 번호.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DUMP = resolve(".pgtmp/full/full.tar.gz");
const LIB = resolve(".pgtmp/pg6/@electric-sql/pglite/dist");
const VEC = resolve(".pgtmp/pg6/@electric-sql/pglite-pgvector/dist/index.js");
export const hasFullDb = existsSync(DUMP) && existsSync(LIB);

export const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** 관리자, 권한을 골라 준 직원, 권한 없는 직원, 퇴사한 직원, 손님 계정 */
export const [ADMIN, CLERK, STAFF, GONE, GUEST] = [uid(1), uid(2), uid(3), uid(4), uid(5)];

export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type FullDb = {
  exec: (sql: string) => Promise<unknown>;
  /** 규칙(RLS) 없이 주인 권한으로 */
  q: (sql: string, params?: unknown[]) => Promise<Row[]>;
  /** 그 사람으로 로그인한 것처럼 (role: authenticated, 서버는 service_role 에 null) */
  as: (user: string | null, sql: string, params?: unknown[], role?: string) => Promise<Row[]>;
  /** 거절되어야 하는 일: 오류 글(힌트 포함), 거절되지 않으면 null */
  refused: (f: () => Promise<unknown>) => Promise<string | null>;
  grant: (user: string, ...permissions: string[]) => Promise<void>;
  close: () => Promise<void>;
};

/** 구조 묶음 + 그 뒤 번호의 마이그레이션 전부 + 직원 넷(관리자A, 직원B, 직원C, 퇴사D)과 손님 하나 */
export async function openFullDb(opts: { upTo?: number } = {}): Promise<FullDb> {
  const load = (p: string) => import(/* @vite-ignore */ pathToFileURL(p).href);
  const { PGlite } = await load(resolve(LIB, "index.js"));
  const extensions: Record<string, unknown> = {};
  for (const n of ["pgcrypto", "pg_trgm", "uuid_ossp"]) extensions[n] = (await load(resolve(LIB, `contrib/${n}.js`)))[n];
  extensions.vector = (await load(VEC)).vector;
  const db = new PGlite({ loadDataDir: new Blob([readFileSync(DUMP)]), extensions });
  await db.exec("SET search_path = public, extensions;");
  const base = Number(readFileSync(resolve(".pgtmp/full/base.txt"), "utf8"));
  const files = readdirSync("drizzle/migrations").filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  for (const f of files) {
    const n = Number(f.slice(0, 4));
    if (n <= base || n > (opts.upTo ?? 9999)) continue;
    try { await db.exec(readFileSync(`drizzle/migrations/${f}`, "utf8")); } catch (e) { throw new Error(`${f}: ${(e as Error).message}`); }
  }
  await db.exec("SET search_path = public, extensions;");
  const people: [string, string, string, boolean][] = [[ADMIN, "관리자A", "admin", true], [CLERK, "직원B", "employee", true], [STAFF, "직원C", "employee", true], [GONE, "퇴사D", "employee", false], [GUEST, "손님E", "customer", true]];
  for (const [id, name, role, active] of people) {
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, `${id.slice(-2)}@test.local`]);
    await db.query("INSERT INTO public.profiles (id, display_name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET display_name = excluded.display_name", [id, name]);
    await db.query("DELETE FROM public.user_roles WHERE user_id = $1", [id]);
    await db.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, $2::public.app_role)", [id, role]);
    if (role !== "customer") await db.query("INSERT INTO public.employees (name, user_id, is_active) VALUES ($1, $2, $3)", [name, id, active]);
  }
  const as: FullDb["as"] = async (user, sql, params = [], role = "authenticated") => {
    await db.exec(`SELECT set_config('app.uid', '${user ?? ""}', false), set_config('request.jwt.claims', '${JSON.stringify(user ? { sub: user, role } : { role })}', false); SET ROLE ${role};`);
    try { return (await db.query(sql, params)).rows as Row[]; } finally { await db.exec("RESET ROLE; SELECT set_config('app.uid', '', false), set_config('request.jwt.claims', '', false);"); }
  };
  return {
    exec: (sql) => db.exec(sql),
    q: async (sql, params = []) => (await db.query(sql, params)).rows as Row[],
    as,
    refused: async (f) => { try { await f(); return null; } catch (e) { const x = e as Error & { hint?: string }; return x.message + (x.hint ? ` [${x.hint}]` : ""); } },
    grant: async (user, ...permissions) => { for (const k of permissions) await db.query("INSERT INTO public.employee_permissions (employee_id, permission_key, is_allowed) VALUES ($1, $2, true) ON CONFLICT DO NOTHING", [user, k]); },
    close: () => db.close(),
  };
}
