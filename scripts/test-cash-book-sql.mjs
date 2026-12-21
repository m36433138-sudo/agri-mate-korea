// 현금 출납부 SQL(0115) 회귀 시험. 내 컴퓨터의 임시 Postgres(PGlite, 메모리)에서만 돌고 운영 DB에는 닿지 않는다.
// 준비와 실행 방법은 scripts/test-bank-sql.mjs 와 같다. 권한(0107)·가리기(0111)·월마감(0102) 함수는 실제 파일에서 잘라 쓴다.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(join(resolve(process.env.PGLITE_DIR ?? "/tmp/pglite"), "x.js"));
const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(req.resolve("@electric-sql/pglite")).href);
const sqlFile = (n) => readFileSync(join(here, "../drizzle/migrations", n), "utf8");
const cut = (file, from, to) => { const s = sqlFile(file), a = s.indexOf(from), b = s.indexOf(to, a); if (a < 0 || b < 0) throw new Error(`${file} 에서 ${from} 을 찾지 못했어요`); return s.slice(a, b); };

const db = await PGlite.create();
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ADMIN, MANAGER, VIEWER, RESIGNED, NOBODY] = [1, 2, 3, 4, 5].map(U);
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TYPE app_role AS ENUM ('admin', 'employee');
CREATE TABLE perms (uid uuid, key text); CREATE TABLE resigned (uid uuid);
CREATE FUNCTION has_role(u uuid, r app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM perms WHERE uid = u AND key = r::text) $$;
CREATE FUNCTION has_permission(u uuid, k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM perms WHERE uid = u AND key IN (k, 'admin')) AND NOT EXISTS (SELECT 1 FROM resigned WHERE uid = u) $$;
CREATE FUNCTION _actor_name(u uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT '직원A'::text $$;
CREATE TABLE audit_log (id bigserial PRIMARY KEY, table_name text NOT NULL, row_id text, action text NOT NULL, changed jsonb, user_id uuid);
CREATE TABLE ledger_settings (id int PRIMARY KEY, switch_date date NOT NULL, closed_through date);
INSERT INTO ledger_settings VALUES (1, '2026-12-01', NULL);
INSERT INTO perms VALUES ('${ADMIN}', 'admin'), ('${MANAGER}', 'manage_bank'), ('${VIEWER}', 'view_bank'), ('${RESIGNED}', 'manage_bank');
INSERT INTO resigned VALUES ('${RESIGNED}');
`);
await db.exec(cut("0040_audit_log.sql", "CREATE OR REPLACE FUNCTION public.audit_row()", "$function$;") + "$function$;");
await db.exec(cut("0102_month_close.sql", "CREATE OR REPLACE FUNCTION public.accounting_closed_through()", "CREATE OR REPLACE FUNCTION public._close_merging()"));
await db.exec(cut("0107_bank_accounts_and_transactions.sql", "CREATE OR REPLACE FUNCTION public._can_view_bank()", "-- ── 3)"));
await db.exec(cut("0111_bank_review_fixes.sql", "CREATE OR REPLACE FUNCTION public._bank_hide_digits", "-- 통장에 보여 주는 가린 번호도"));
await db.exec("REVOKE ALL ON FUNCTION public._bank_hide_digits(text), public._bank_mask_text(text) FROM PUBLIC, anon, authenticated");
await db.exec(sqlFile("0115_cash_book.sql"));
await db.exec(sqlFile("0115_cash_book.sql")); // 두 번 돌려도 같다

const one = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const as = (uid) => db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
let pass = 0; const failed = [];
const ok = (name, cond, got) => { if (cond) pass++; else { failed.push(name); console.error("  ✗", name, got === undefined ? "" : JSON.stringify(got)); } };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
const refuses = async (name, re, fn) => {
  await db.exec("SAVEPOINT s");
  try { await fn(); ok(name, false, "막지 않았어요"); } catch (e) { ok(name, re.test(e.message), e.message); }
  await db.exec("ROLLBACK TO s; RELEASE s");
};
/** 화면처럼 로그인한 사람(authenticated)으로 돈다 */
const scenario = async (name, fn) => {
  await db.exec("BEGIN"); await as(ADMIN); await db.exec("SET LOCAL ROLE authenticated");
  try { await fn(); } catch (e) { failed.push(name); console.error("  ✗", name, "—", e.message); } finally { await db.exec("ROLLBACK"); await as(null); }
};
const close = async (d) => { await db.exec("RESET ROLE"); await db.query("UPDATE ledger_settings SET closed_through = $1", [d]); await db.exec("SET LOCAL ROLE authenticated"); };
const row = (o = {}) => { const r = { entry_date: "2026-12-05", direction: "in", amount: 1000, category: null, description: "판매", counterparty: "고객가", memo: null, sheet_balance: null, ...o }; return { source_key: `sheet|장흥|${r.entry_date}|${r.direction}|${r.amount}|${r.description}|1`, ...r }; };
const imp = (rows, o = {}) => one("SELECT import_cash_book_entries($1, $2, $3, $4, $5::jsonb)", [o.branch ?? "장흥", o.tab ?? "현금출납부(장흥)", o.opening ?? 10000, o.date === undefined ? "2026-12-01" : o.date, JSON.stringify(rows)]);
const add = (o = {}) => { const r = { branch: "장흥", entry_date: "2026-12-10", direction: "out", amount: 300, description: "점심", ...o }, k = Object.keys(r); return one(`INSERT INTO cash_book_entries (${k}) VALUES (${k.map((_, i) => `$${i + 1}`)}) RETURNING id`, Object.values(r)); };
const n = (q = "cash_book_entries") => one(`SELECT count(*)::int FROM ${q}`);
const sum = async (branch = "장흥", from = "2026-12-01", to = "2026-12-31") => { const r = (await db.query("SELECT * FROM cash_book_summary($1, $2) WHERE branch = $3", [from, to, branch])).rows[0]; return r && [r.balance, r.before_balance, r.period_in, r.period_out].map(Number); };

await scenario("가져오기", async () => {
  const rows = [row({ seq_no: 1, sheet_balance: 11000 }), row({ direction: "out", amount: 400, description: "식대", seq_no: 2 })];
  const r = await imp(rows);
  eq("넣은 수·잔액", [r.total, r.inserted, r.skipped, r.opening_balance, r.opening_date, r.balance], [2, 2, 0, 10000, "2026-12-01", 10600]);
  eq("요약", await sum(), [10600, 10000, 1000, 400]);
  eq("기간 앞 잔액", await sum("장흥", "2026-12-06", "2026-12-31"), [10600, 10600, 0, 0]);
  eq("강진은 그대로", await sum("강진"), [0, 0, 0, 0]);
  eq("출처·적은 사람", Object.values((await db.query("SELECT source, created_by_name, created_by, sheet_balance::int FROM cash_book_entries WHERE seq_no = 1")).rows[0]), ["sheet_import", "직원A", ADMIN, 11000]);
  eq("가져온 기록", Object.values((await db.query("SELECT imported_tab, imported_count, imported_at IS NOT NULL FROM cash_book_settings")).rows[0]), ["현금출납부(장흥)", 2, true]);
  const again = await imp([...rows, row({ amount: 7, description: "새 줄" })], { opening: 99999 });
  eq("다시 가져오면 새 줄만", [again.inserted, again.skipped, again.balance, again.opening_balance, await n()], [1, 2, 10607, 10000, 3]);
  eq("같은 파일 안의 같은 열쇠도 한 번", (await imp([row({ amount: 8 }), row({ amount: 8 })])).inserted, 1);
  eq("더 이른 탭은 기초 잔액을 바꾼다", (await imp([row({ entry_date: "2026-11-02" })], { opening: 9000, date: "2026-11-01" })).opening_balance, 9000);
  eq("늦은 탭은 그대로", (await imp([row({ entry_date: "2026-12-20", amount: 5 })], { opening: 1, date: "2026-12-20" })).opening_date, "2026-11-01");
  eq("엑셀 출처", [(await imp([row({ amount: 9, source: "excel_import" })])).inserted, await one("SELECT source FROM cash_book_entries WHERE amount = 9")], [1, "excel_import"]);
  // 가리지 않은 번호가 그대로 와도(옛 화면) 구분·열쇠까지 가려서 남긴다
  const acct = row({ amount: 11, description: "송금 301-0000-1111-22", category: "이체 301-0000-1111-22" });
  eq("번호가 든 줄", (await imp([acct])).inserted, 1);
  eq("구분·적요·열쇠의 계좌번호를 가린다", Object.values((await db.query("SELECT category, description, source_key FROM cash_book_entries WHERE amount = 11")).rows[0]),
    ["이체 301-****-1111-22", "송금 301-****-1111-22", "sheet|장흥|2026-12-05|in|11|송금 301-****-1111-22|1"]);
  eq("가린 열쇠로도 같은 줄은 한 번", [(await imp([acct])).inserted, (await imp([{ ...acct, source_key: acct.source_key.replace("0000", "****") }])).inserted], [0, 0]);
  eq("번호 없는 열쇠는 그대로", await one("SELECT source_key FROM cash_book_entries WHERE amount = 9"), "sheet|장흥|2026-12-05|in|9|판매|1");
});
await scenario("가져오기 막기", async () => {
  await refuses("지점이 다른 열쇠", /지점이 맞지 않아요/, () => imp([row()], { branch: "강진" }));
  await refuses("기초 날짜보다 이른 줄", /부터예요/, () => imp([row({ entry_date: "2026-11-30" })]));
  await refuses("빈 목록", /가져올 줄이 없어요/, () => imp([]));
  await refuses("0원", /check constraint/, () => imp([row({ amount: 0 })]));
  eq("하나라도 틀리면 아무것도 안 들어간다", [await n(), await n("cash_book_settings")], [0, 0]);
  eq("기초 날짜가 없으면 첫 줄 날짜", (await imp([row()], { date: null })).opening_date, "2026-12-05");
  for (const [who, u] of [["정리", MANAGER], ["조회", VIEWER], ["퇴사", RESIGNED], ["없음", NOBODY]]) { await as(u); await refuses(`${who}: 가져오기는 관리자만`, /관리자만/, () => imp([row()])); }
  await as(ADMIN); await db.exec("SET LOCAL ROLE anon");
  await refuses("로그인 안 함", /permission denied/, () => imp([row()]));
});
await scenario("가져오기 뒤에 앱에서 적은 줄은 앱 줄", async () => {
  await imp([row()]); await add({ source: "sheet_import", source_key: "x", sheet_balance: 1 });
  eq("출처를 속일 수 없다", Object.values((await db.query("SELECT source, source_key, sheet_balance FROM cash_book_entries WHERE description = '점심'")).rows[0]), ["app", null, null]);
});
await scenario("월마감", async () => {
  await close("2026-12-10");
  eq("처음 가져올 때는 마감한 날짜도 들어간다", (await imp([row()])).inserted, 1);
  eq("다시 가져올 때 이미 있는 줄은 막지 않는다", (await imp([row(), row({ entry_date: "2026-12-15" })])).inserted, 1);
  await refuses("다시 가져올 때 마감한 날짜의 새 줄", /마감한 기간/, () => imp([row({ amount: 77 })]));
  await refuses("마감한 날짜에 적기", /12월 10일은 마감한 기간/, () => add());
  const id = await one("SELECT id FROM cash_book_entries WHERE entry_date = '2026-12-05'"), late = await add({ entry_date: "2026-12-11" });
  await refuses("금액 고치기", /마감한 기간/, () => db.query("UPDATE cash_book_entries SET amount = 1 WHERE id = $1", [id]));
  await refuses("지우기", /마감한 기간/, () => db.query("DELETE FROM cash_book_entries WHERE id = $1", [id]));
  await refuses("마감한 날로 옮기기", /마감한 기간/, () => db.query("UPDATE cash_book_entries SET entry_date = '2026-12-09' WHERE id = $1", [late]));
  await refuses("순서 고치기", /마감한 기간/, () => db.query("UPDATE cash_book_entries SET seq_no = seq_no + 5 WHERE id = $1", [id]));
  await refuses("구분 고치기", /마감한 기간/, () => db.query("UPDATE cash_book_entries SET category = '식대' WHERE id = $1", [id]));
  const seq = await one("SELECT seq_no FROM cash_book_entries WHERE id = $1", [id]);
  await db.query("UPDATE cash_book_entries SET memo = '확인', description = '부품 판매', counterparty = '고객나' WHERE id = $1", [id]);
  eq("적요·거래처·비고는 되고 순서는 그대로", Object.values((await db.query("SELECT memo, counterparty, seq_no FROM cash_book_entries WHERE id = $1", [id])).rows[0]), ["확인", "고객나", seq]);
  await db.query("UPDATE cash_book_entries SET seq_no = 7 WHERE id = $1", [late]);
  eq("열린 날의 순서는 고칠 수 있다", await one("SELECT seq_no FROM cash_book_entries WHERE id = $1", [late]), 7);
  await refuses("기초 잔액", /마감한 기간/, () => db.query("UPDATE cash_book_settings SET opening_balance = 1"));
  await db.query("INSERT INTO cash_book_settings (branch, opening_date, opening_balance) VALUES ('강진', '2026-12-11', 500)");
  eq("마감 뒤에 시작하는 지점은 된다", await sum("강진"), [500, 500, 0, 0]);
  await close(null);
  await db.query("DELETE FROM cash_book_entries WHERE id = $1", [id]);
  eq("열면 지울 수 있다", await n(), 2);
});
await scenario("앱에서 적기", async () => {
  await db.query("INSERT INTO cash_book_settings (branch, opening_date, opening_balance, imported_at, imported_count) VALUES ('장흥', '2026-12-01', 1000, now(), 5)");
  eq("가져온 기록은 화면에서 못 적는다", await one("SELECT imported_at IS NULL AND imported_count = 0 FROM cash_book_settings"), true);
  await as(MANAGER);
  const a = await add({ description: "  송금 301-0000-1111-22 ", counterparty: " ", created_by_name: "다른 사람" }), b = await add();
  eq("다듬기·가리기·적은 사람", Object.values((await db.query("SELECT description, counterparty, created_by_name, seq_no FROM cash_book_entries WHERE id = $1", [a])).rows[0]), ["송금 301-****-1111-22", null, "직원A", 1]);
  eq("그날 마지막 순서", await one("SELECT seq_no FROM cash_book_entries WHERE id = $1", [b]), 2);
  await db.query("UPDATE cash_book_entries SET entry_date = '2026-12-11', source = 'sheet_import', created_by_name = 'x' WHERE id = $1", [b]);
  eq("날짜를 옮기면 그날 끝, 출처는 그대로", Object.values((await db.query("SELECT seq_no, source, created_by_name FROM cash_book_entries WHERE id = $1", [b])).rows[0]), [1, "app", "직원A"]);
  const c = await add({ category: " 이체 301-0000-1111-22 " });
  eq("구분의 계좌번호도 가린다", await one("SELECT category FROM cash_book_entries WHERE id = $1", [c]), "이체 301-****-1111-22");
  await db.query("UPDATE cash_book_entries SET memo = '메모', category = '송금 301-0000-1111-22' WHERE id = $1", [a]);
  eq("고칠 때도 가리고 순서는 그대로", Object.values((await db.query("SELECT category, seq_no FROM cash_book_entries WHERE id = $1", [a])).rows[0]), ["송금 301-****-1111-22", 1]);
  await db.query("UPDATE cash_book_entries SET branch = '강진' WHERE id = $1", [c]);
  eq("지점을 옮기면 그 지점 그날 끝", Object.values((await db.query("SELECT branch, seq_no FROM cash_book_entries WHERE id = $1", [c])).rows[0]), ["강진", 1]);
  eq("지점 잠금은 한 열쇠", await one("SELECT count(DISTINCT objid)::int FROM pg_locks WHERE locktype = 'advisory'"), 2);
  await refuses("기초 날짜 전", /부터예요/, () => add({ entry_date: "2026-11-30" }));
  await refuses("빈 적요", /check constraint/, () => add({ description: "  " }));
  eq("정리 권한은 기초 잔액을 못 바꾼다", (await db.query("UPDATE cash_book_settings SET opening_balance = 1 RETURNING branch")).rows.length, 0);
  await refuses("정리 권한은 기초 잔액을 못 넣는다", /row-level security/, () => db.query("INSERT INTO cash_book_settings (branch) VALUES ('강진')"));
  await as(ADMIN);
  await refuses("적은 거래보다 늦은 기초 날짜", /이미 적은 현금 거래/, () => db.query("UPDATE cash_book_settings SET opening_date = '2026-12-11'"));
  await db.exec("RESET ROLE");
  eq("변경 기록이 남는다", await one("SELECT string_agg(DISTINCT table_name || ' ' || action, ', ') FROM audit_log WHERE table_name LIKE 'cash%'"), "cash_book_entries 등록, cash_book_entries 수정, cash_book_settings 등록");
});
await scenario("권한", async () => {
  await imp([row()]); const id = await one("SELECT id FROM cash_book_entries");
  await as(VIEWER);
  eq("조회: 보인다", [await n(), (await sum())[0]], [1, 11000]);
  await refuses("조회: 적기", /row-level security/, () => add());
  for (const [who, u] of [["퇴사", RESIGNED], ["없음", NOBODY]]) {
    await as(u);
    eq(`${who}: 안 보인다`, [await n(), await n("cash_book_settings"), (await sum()) ?? null], [0, 0, null]);
    await refuses(`${who}: 적기`, /row-level security/, () => add());
  }
  for (const u of [VIEWER, RESIGNED, NOBODY]) { await as(u); await db.query("DELETE FROM cash_book_entries WHERE id = $1", [id]); await db.query("UPDATE cash_book_entries SET amount = 1 WHERE id = $1", [id]); }
  await as(ADMIN);
  eq("권한 없이 고치거나 지우면 그대로", await one("SELECT amount::int FROM cash_book_entries WHERE id = $1", [id]), 1000);
  await db.exec("SET LOCAL ROLE anon");
  await refuses("로그인 안 함", /permission denied/, () => n());
});

await db.close();
console.log(failed.length ? `실패 ${failed.length}건 (통과 ${pass}): ${failed.join(" / ")}` : `현금 출납부 SQL 모두 통과 ${pass}건`);
if (failed.length) process.exitCode = 1;
export const result = { pass, failed };
