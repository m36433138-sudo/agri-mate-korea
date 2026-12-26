// 통장·자금 SQL(0107 + 0110 + 0111 + 0132) 회귀 시험. 내 컴퓨터의 임시 Postgres(PGlite, 메모리)에서만 돌고 운영 DB에는 닿지 않는다.
//   npm install --prefix /tmp/pglite @electric-sql/pglite@0.6.3
//   npx vitest run src/lib/bankSql.test.ts     (또는 node scripts/test-bank-sql.mjs)
// PGlite 를 다른 곳에 깔았으면 PGLITE_DIR 로 알려 준다. 깔지 않았으면 vitest 는 이 시험만 건너뛴다.
// 다른 기능의 표는 필요한 칸만 흉내 낸 것이고, 월마감 지킴이는 0102 파일에서 그대로 가져온다.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { maskAccountNumbers } from "../supabase/functions/_shared/depositSms.ts";

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(join(resolve(process.env.PGLITE_DIR ?? "/tmp/pglite"), "x.js"));
const load = (id) => import(/* @vite-ignore */ pathToFileURL(req.resolve(id)).href);
const { PGlite } = await load("@electric-sql/pglite");
const { pgcrypto } = await load("@electric-sql/pglite/contrib/pgcrypto");
const sqlFile = (n) => readFileSync(join(here, "../drizzle/migrations", n), "utf8");

const db = await PGlite.create({ extensions: { pgcrypto } });
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ADMIN, MANAGER, VIEWER, RECV, RESIGNED, NOBODY] = [1, 2, 3, 4, 5, 6].map(U);
const [CORP, SOLE, VA, VB, CUST, FIN] = [11, 12, 21, 22, 31, 41].map(U);

await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA vault; CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto SCHEMA extensions;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE vault.secrets (id uuid DEFAULT gen_random_uuid(), name text, secret text);
CREATE VIEW vault.decrypted_secrets AS SELECT name, secret AS decrypted_secret FROM vault.secrets;
CREATE FUNCTION vault.create_secret(s text, n text, d text) RETURNS uuid LANGUAGE sql AS $$ INSERT INTO vault.secrets (name, secret) VALUES (n, s) RETURNING id $$;
CREATE TYPE app_role AS ENUM ('admin', 'employee');
CREATE TABLE perms (uid uuid, key text);
CREATE TABLE resigned (uid uuid);
CREATE FUNCTION has_role(u uuid, r app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM perms WHERE uid = u AND key = r::text) $$;
CREATE FUNCTION has_permission(u uuid, k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM perms WHERE uid = u AND key IN (k, 'admin')) AND NOT EXISTS (SELECT 1 FROM resigned WHERE uid = u) $$;
CREATE FUNCTION is_staff(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION can_view_purchases() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION can_manage_purchases() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION _can_manage_receivables() RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$ SELECT auth.uid() IS NOT NULL AND has_permission(auth.uid(), 'manage_receivables') $$;
CREATE FUNCTION _actor_name(u uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT '직원A'::text $$;
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE FUNCTION audit_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
CREATE TABLE ledger_settings (id int PRIMARY KEY, switch_date date NOT NULL, closed_through date);
INSERT INTO ledger_settings VALUES (1, '2026-12-01', NULL);
CREATE FUNCTION ledger_switch_date() RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT switch_date FROM ledger_settings WHERE id = 1 $$;
CREATE TABLE companies (id uuid PRIMARY KEY, company_name text, sort_order int DEFAULT 0);
CREATE TABLE customers (id uuid PRIMARY KEY, name text);
CREATE TABLE vendors (id uuid PRIMARY KEY, name text);
CREATE TABLE company_cards (id uuid PRIMARY KEY, name text, issuer text, last4 text, is_active boolean DEFAULT true);
CREATE TABLE vendor_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vendor_id uuid NOT NULL REFERENCES vendors(id), paid_date date NOT NULL, amount bigint NOT NULL, method text, bank_account text, notes text, created_by uuid);
CREATE TABLE expenses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), expense_date date NOT NULL, vendor text, category text, description text, quantity numeric, unit_price numeric, amount numeric NOT NULL, vat numeric,
  payment_method text, card_id uuid, branch text, notes text, source text, receipt_group uuid, created_by uuid);
CREATE TABLE purchases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vendor_id uuid, purchase_date date, total_amount bigint, payment_method text, is_return boolean DEFAULT false, branch text);
CREATE TABLE part_sales (customer_id uuid, branch text, sale_date date);
CREATE TABLE machines (id uuid PRIMARY KEY, customer_id uuid);
CREATE TABLE repairs (id uuid PRIMARY KEY, machine_id uuid, bill_customer_id uuid, repair_date date);
CREATE TABLE repair_parts (repair_id uuid, branch text);
CREATE TABLE quotes (customer_id uuid, company_id uuid, quote_date date);
CREATE TABLE finance_records (id uuid PRIMARY KEY, customer_id uuid, amount bigint, paid_amount bigint DEFAULT 0, is_paid boolean DEFAULT false);
CREATE TABLE finance_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), finance_id uuid, amount bigint, paid_date date, method text, notes text, created_by uuid, bank_account text);
CREATE TABLE deposit_sms_inbox (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), result text NOT NULL CHECK (result IN ('saved','duplicate','not_deposit','unauthorized','empty','test','error')), raw_text text, content_type text, body_keys text, deposit_id uuid);
CREATE TABLE deleted_rows (tx bigint, table_name text, row_id text, data jsonb);
CREATE TABLE customer_merge_log (src_id uuid, dst_id uuid, moved jsonb);
CREATE FUNCTION vendor_balances() RETURNS TABLE (vendor_id uuid, balance bigint) LANGUAGE sql STABLE AS $$ SELECT id, 0::bigint FROM vendors $$;
CREATE FUNCTION _merge_customers_core(a uuid, b uuid, c text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION accounting_close_preview(p date) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{"checks":{},"from":"2026-12-01","to":"2026-12-31"}'::jsonb $$;
`);
// 실제 0020 의 입금 표와 0102 의 마감 함수
await db.exec(sqlFile("0020_create_bank_deposits.sql"));
const m102 = sqlFile("0102_month_close.sql");
const cut = (from, to) => m102.slice(m102.indexOf(from), m102.indexOf(to));
await db.exec(cut("CREATE OR REPLACE FUNCTION public.accounting_closed_through()", "CREATE OR REPLACE FUNCTION public._close_merging()"));
await db.exec(cut("CREATE OR REPLACE FUNCTION public.expenses_close_guard()", "FOR EACH ROW EXECUTE FUNCTION public.vendor_payments_close_guard();") + "FOR EACH ROW EXECUTE FUNCTION public.vendor_payments_close_guard();");
await db.exec(sqlFile("0107_bank_accounts_and_transactions.sql"));
await db.exec(sqlFile("0110_bank_gap_same_day.sql"));
await db.exec(sqlFile("0111_bank_review_fixes.sql"));
await db.exec(sqlFile("0111_bank_review_fixes.sql")); // 두 번 돌려도 같다
await db.exec(sqlFile("0132_excluded_bank_accounts.sql"));
await db.exec(sqlFile("0132_excluded_bank_accounts.sql")); // 두 번 돌려도 같다
await db.exec(`
INSERT INTO perms VALUES ('${ADMIN}', 'admin'), ('${MANAGER}', 'manage_bank'), ('${VIEWER}', 'view_bank'), ('${RECV}', 'manage_receivables'), ('${RESIGNED}', 'manage_bank');
INSERT INTO resigned VALUES ('${RESIGNED}');
INSERT INTO companies (id, company_name) VALUES ('${CORP}', '법인가(주)'), ('${SOLE}', '사업장나');
INSERT INTO vendors VALUES ('${VA}', '업체A'), ('${VB}', '업체B');
INSERT INTO customers VALUES ('${CUST}', '고객가');
INSERT INTO finance_records VALUES ('${FIN}', '${CUST}', 100000000);
GRANT ALL ON finance_records, finance_payments, customers TO authenticated;
`);

// ── 도우미 ──
const one = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const as = (uid) => db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
let pass = 0; const failed = [];
const ok = (name, cond, got) => { if (cond) pass++; else { failed.push(name); console.error("  ✗", name, got === undefined ? "" : JSON.stringify(got)); } };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
/** 막혀야 하는 일. 막힌 뒤에도 이어서 시험하도록 savepoint 로 감싼다 */
const refuses = async (name, re, fn) => {
  await db.exec("SAVEPOINT s");
  try { await fn(); ok(name, false, "막지 않았어요"); } catch (e) { ok(name, re.test(e.message), e.message); }
  await db.exec("ROLLBACK TO s; RELEASE s");
};
const scenario = async (name, fn) => {
  await db.exec("BEGIN"); await as(ADMIN);
  try { await fn(); } catch (e) { failed.push(name); console.error("  ✗", name, "—", e.message); } finally { await db.exec("ROLLBACK"); await as(null); }
};
const account = async (o = {}) => one("SELECT save_bank_account($1::jsonb)", [JSON.stringify({ company_id: CORP, nickname: "통장가", account_number: "3010000111122", opening_date: "2026-11-01", opening_balance: 1000000, ...o })]);
const accountB = (o = {}) => account({ company_id: SOLE, nickname: "통장나", account_number: "3010000222233", ...o });
const HINT_A = "301-****-1111-22", HINT_B = "301-****-2222-33";
const sms = async (o = {}) => { // 문자는 서버가 넣는다 (로그인 없음)
  const uid = await one("SELECT current_setting('test.uid', true)"); await as(null);
  const r = { direction: "in", amount: 50000, occurred_at: "2026-12-10T10:00:00+09:00", balance_after: null, counterparty: "고객가", account_hint: HINT_A, bank: "농협", deposit_source: "sms", ...o };
  r.dedupe_key ??= `${r.bank}|${r.occurred_at}|${r.amount}|${r.counterparty}|${r.balance_after ?? ""}`;
  r.raw_text ??= `농협 입금${r.amount}원 ${r.account_hint} ${r.counterparty}`;
  const x = await one("SELECT record_bank_sms($1::jsonb)", [JSON.stringify(r)]); await as(uid); return x;
};
const row = (o = {}) => ({ direction: "in", amount: 50000, occurred_at: "2026-12-10T10:01:30+09:00", time_known: true, balance_after: 1050000, counterparty: "고객가", line_no: 1, seq: 1, ...o });
const excel = (acc, rows) => one("SELECT upsert_bank_transactions($1, $2::jsonb, '시험.xls', 'excel')", [acc, JSON.stringify(rows)]);
const n = (q, p) => one(`SELECT count(*)::int FROM ${q}`, p);
const close = (d) => db.query("UPDATE ledger_settings SET closed_through = $1", [d]);
const outTx = async (acc, o = {}) => { await excel(acc, [row({ direction: "out", amount: 70000, balance_after: 930000, counterparty: "업체A", ...o })]); return one("SELECT id FROM bank_transactions WHERE direction = 'out' AND match_status = 'pending'"); };
const rpc = (name, p) => db.query(`SELECT ${name}($1::jsonb)`, [JSON.stringify(p)]);

// ── 필수 1: 통장이 다르면 다른 입금 ──
await scenario("1 중복 열쇠", async () => {
  const a = await account(), b = await accountB();
  eq("1 첫 통장 입금", (await sms()).result, "inserted");
  eq("1 다른 통장의 같은 시각·금액·이름", (await sms({ account_hint: HINT_B })).result, "inserted");
  eq("1 같은 문자를 다시 받으면 중복", (await sms()).result, "duplicate");
  eq("1 입금 두 건", await n("bank_deposits"), 2);
  eq("1 통장마다 한 줄", [await n("bank_transactions WHERE bank_account_id = $1", [a]), await n("bank_transactions WHERE bank_account_id = $1", [b])], [1, 1]);
  ok("1 열쇠에 통장", (await one("SELECT dedupe_key FROM bank_deposits WHERE bank_account_id = $1", [a])).includes(a));
});
await scenario("1 예전 입금 호환", async () => {
  const plain = "농협|2026-12-10T10:00:00+09:00|50000|고객가|";
  const old = await one("INSERT INTO bank_deposits (bank, depositor_name, amount, deposited_at, raw_text, dedupe_key) VALUES ('농협', '고객가', 50000, '2026-12-10T10:00:00+09:00', $1, $2) RETURNING id", [`농협 입금50,000원 ${HINT_A} 고객가`, plain]);
  const b = await accountB(), a = await account();
  eq("1 다른 통장 문자는 예전 입금과 별개", (await sms({ account_hint: HINT_B })).result, "inserted");
  const again = await sms();
  eq("1 같은 통장 문자는 예전 입금과 같은 것", [again.result, again.deposit_id], ["duplicate", old]);
  eq("1 예전 입금에도 통장 줄을 만들어 잇는다", await one("SELECT t.bank_account_id FROM bank_deposits d JOIN bank_transactions t ON t.id = d.bank_transaction_id WHERE d.id = $1", [old]), a);
  eq("1 입금은 두 건", await n("bank_deposits"), 2);
  ok("1 통장 B 도 이어짐", await n("bank_transactions WHERE bank_account_id = $1", [b]) === 1);
});
await scenario("1 날짜만 있는 원문", async () => {
  await db.query("INSERT INTO bank_deposits (bank, depositor_name, amount, deposited_at, raw_text, dedupe_key) VALUES ('농협', '고객가', 50000, '2026-12-10T10:00:00+09:00', '2026-12-10 입금 50,000원 고객가', 'k')");
  await account(); const r = await sms({ dedupe_key: "k" });
  eq("1 날짜를 계좌번호로 보지 않는다", r.result, "duplicate");
});

// ── 필수 2: 마감한 날짜의 기록은 잇지도 끊지도 못한다 ──
await scenario("2 마감 연결", async () => {
  const a = await account(); await as(MANAGER);
  const t = await outTx(a, { occurred_at: "2026-12-10T10:00:00+09:00" });
  const pay = await one("INSERT INTO vendor_payments (vendor_id, paid_date, amount) VALUES ($1, '2026-12-05', 70000) RETURNING id", [VA]);
  const exp = await one("INSERT INTO expenses (expense_date, amount, category, payment_method) VALUES ('2026-12-05', 70000, '기타', '계좌이체') RETURNING id");
  await close("2026-12-07");
  await refuses("2 마감한 지급과 잇기", /12월 5일은 마감한 기간/, () => rpc("approve_bank_outflow_vendor", { tx_id: t, existing_payment_ids: [pay] }));
  await refuses("2 마감한 지출과 잇기", /12월 5일은 마감한 기간/, () => rpc("approve_bank_outflow_expense", { tx_id: t, existing_expense_ids: [exp] }));
  await refuses("2 트리거: 지급의 통장 연결", /마감한 기간/, async () => { await db.exec("SET LOCAL app.bank_match = 'on'"); await db.query("UPDATE vendor_payments SET bank_transaction_id = $1 WHERE id = $2", [t, pay]); });
  await refuses("2 트리거: 지출의 통장 연결", /마감한 기간/, async () => { await db.exec("SET LOCAL app.bank_match = 'on'"); await db.query("UPDATE expenses SET bank_account_id = $1 WHERE id = $2", [a, exp]); });
  await close(null);
  await rpc("approve_bank_outflow_vendor", { tx_id: t, existing_payment_ids: [pay] });
  await close("2026-12-07");
  await refuses("2 마감한 지급 연결 풀기", /12월 5일은 마감한 기간/, () => db.query("SELECT revert_bank_outflow($1)", [t]));
  await close(null);
  await db.query("SELECT revert_bank_outflow($1)", [t]);
  eq("2 열린 기간이면 연결만 풀린다", await one("SELECT bank_transaction_id FROM vendor_payments WHERE id = $1", [pay]), null);
  await rpc("approve_bank_outflow_expense", { tx_id: t, existing_expense_ids: [exp] });
  await close("2026-12-07");
  await refuses("2 마감한 지출 연결 풀기", /12월 5일은 마감한 기간/, () => db.query("SELECT revert_bank_outflow($1)", [t]));
  await close("2026-12-10");
  const t2 = await outTx(a, { occurred_at: "2026-12-10T15:00:00+09:00", amount: 1000, balance_after: 929000 });
  await refuses("2 마감한 날의 출금 새로 정리", /마감한 기간/, () => rpc("approve_bank_outflow_vendor", { tx_id: t2, allocations: [{ vendor_id: VA, amount: 1000 }] }));
});

// ── 필수 3: 날짜가 같을 때만 저절로 합친다 ──
await scenario("3 같은 날 합치기", async () => {
  const a = await account(); await sms();
  const r = await excel(a, [row()]);
  eq("3 5분 안이면 합침", [r.merged, r.inserted], [1, 0]);
  eq("3 입금 확인의 시각도 은행 자료로", await one("SELECT to_char(deposited_at AT TIME ZONE 'Asia/Seoul', 'MM-DD HH24:MI:SS') FROM bank_deposits"), "12-10 10:01:30");
  const again = await excel(a, [row()]);
  eq("3 같은 파일을 다시 올리면 그대로", [again.duplicate, await n("bank_transactions"), await n("bank_deposits")], [1, 1, 1]);
});
await scenario("3 자정 앞뒤", async () => {
  const a = await account(); await sms({ occurred_at: "2026-12-31T23:59:00+09:00", direction: "in" });
  const r = await excel(a, [row({ occurred_at: "2027-01-01T00:01:00+09:00" })]);
  eq("3 날짜가 다르면 따로", [r.merged, r.inserted, await n("bank_transactions")], [0, 1, 2]);
  ok("3 새 줄과 새 입금에 확인 안내", /같은 거래인지/.test(await one("SELECT note FROM bank_transactions WHERE source = 'excel'")) && /같은 거래인지/.test(await one("SELECT note FROM bank_deposits WHERE source = 'excel'")));
});
await scenario("3 사람이 고르면 날짜까지 함께", async () => {
  const a = await account(); const s = await sms({ occurred_at: "2026-12-31T23:59:00+09:00" });
  const r = await excel(a, [row({ occurred_at: "2027-01-01T00:01:00+09:00", merge_with: s.tx_id })]);
  eq("3 고르면 합침", [r.merged, await n("bank_transactions"), await n("bank_deposits")], [1, 1, 1]);
  eq("3 원장과 입금의 날짜가 같다", await one("SELECT (d.deposited_at AT TIME ZONE 'Asia/Seoul')::date = t.tx_date AND t.tx_date = '2027-01-01' FROM bank_deposits d JOIN bank_transactions t ON t.id = d.bank_transaction_id"), true);
  await db.exec("SET LOCAL ROLE authenticated");
  await as(ADMIN); await db.query("SELECT approve_bank_deposit($1, $2::jsonb)", [s.deposit_id, JSON.stringify([{ finance_id: FIN, amount: 50000 }])]);
  await db.exec("RESET ROLE");
  eq("3 입금 승인은 바뀐 날짜로", await one("SELECT paid_date::text || '/' || bank_account FROM finance_payments"), "2027-01-01/통장가");
  eq("3 원장도 정리됨", await one("SELECT match_type FROM bank_transactions"), "customer");
});
await scenario("3 전환일을 넘는 합치기", async () => {
  const a = await account();
  const before = await sms({ occurred_at: "2026-11-30T23:58:00+09:00" });
  eq("3 전환일 전 문자", [before.pre_switch, await one("SELECT status || '/' || note FROM bank_deposits")], [true, "ignored/장부 전환일 전 입금"]);
  await excel(a, [row({ occurred_at: "2026-12-01T00:01:00+09:00", merge_with: before.tx_id })]);
  eq("3 전 → 후: 둘 다 확인 대기", [await one("SELECT match_status || '/' || coalesce(match_type, '-') FROM bank_transactions"), await one("SELECT status || '/' || coalesce(note, '-') FROM bank_deposits")], ["pending/-", "pending/-"]);
});
await scenario("3 전환일 뒤 → 전", async () => {
  const a = await account(); const s = await sms({ occurred_at: "2026-12-01T00:01:00+09:00" });
  await excel(a, [row({ occurred_at: "2026-11-30T23:58:00+09:00", merge_with: s.tx_id })]);
  eq("3 후 → 전: 둘 다 전환일 전", [await one("SELECT match_status || '/' || match_type FROM bank_transactions"), await one("SELECT status || '/' || note FROM bank_deposits")], ["ignored/pre_switch", "ignored/장부 전환일 전 입금"]);
});
await scenario("3 이미 승인한 입금", async () => {
  const a = await account(); const s = await sms({ occurred_at: "2026-12-31T23:59:00+09:00" });
  await db.query("SELECT approve_bank_deposit($1, $2::jsonb)", [s.deposit_id, JSON.stringify([{ finance_id: FIN, amount: 50000 }])]);
  await excel(a, [row({ occurred_at: "2027-01-01T00:01:00+09:00", merge_with: s.tx_id })]);
  eq("3 승인한 것은 날짜를 바꾸지 않는다", await one("SELECT t.tx_date::text || '/' || (d.deposited_at AT TIME ZONE 'Asia/Seoul')::date::text || '/' || d.status FROM bank_deposits d JOIN bank_transactions t ON t.id = d.bank_transaction_id"), "2026-12-31/2026-12-31/approved");
});

// ── 필수 4: 계좌번호 가리기 ──
await scenario("4 계좌번호", async () => {
  await account(); await sms({ raw_text: "농협 입금50,000원 12/10 10:00 301-0000-1111-22 고객가", counterparty: "고객가" });
  const kept = JSON.stringify([(await db.query("SELECT raw_text FROM bank_deposits")).rows, (await db.query("SELECT raw_text FROM bank_transactions")).rows]);
  ok("4 원장·입금 원문", !/0000-1111/.test(kept) && kept.includes("301-****-1111-22"), kept);
  await as(null);
  await db.exec(`INSERT INTO bank_deposits (bank, amount, deposited_at, raw_text, dedupe_key) VALUES ('은행', 1, '2026-12-10', '입금 1원 계좌 30199998888777', 'x1');
    INSERT INTO deposit_sms_inbox (result, raw_text) VALUES ('saved', '301-0000-1111-22 입금'), ('no_account', '출금 1원 333-4444-5555-66')`);
  ok("4 바로 넣은 입금", !/30199998888777/.test(await one("SELECT raw_text FROM bank_deposits WHERE dedupe_key = 'x1'")));
  eq("4 받은 기록: 가림 / 모르는 통장 출금은 내용 없음", (await db.query("SELECT raw_text FROM deposit_sms_inbox ORDER BY result DESC")).rows.map((r) => r.raw_text), ["301-****-1111-22 입금", null]);
});
for (const s of ["농협 입금610,000원\n12/20 11:26 301-****-0000-31 고객가 잔액128,549,964원", "301-0000-1111-22", "계좌 3010000111122 입금", "잔액 1285499640원", "잔액: 1285499640", "입금 1285499640원 고객가",
  "2026-12-10 10:00 고객가", "20261210", "302 0000 1111 22 고객가", "123-45-67890 고객가", "333.4444.5555.66", "보낸사람 : 15882100(은행)", "301–0000–1111–22", "출금 1원 110-123-456789 업체A", "12345678901234567890", "", "이름만"]) {
  eq(`4 TS=SQL ${JSON.stringify(s).slice(0, 24)}`, await one("SELECT _bank_mask_text($1)", [s]), maskAccountNumbers(s));
}

// ── 필수 5: 이어진 지급 ──
await scenario("5 이어진 지급", async () => {
  const a = await account(), b = await accountB(); const t = await outTx(a);
  await rpc("approve_bank_outflow_vendor", { tx_id: t, allocations: [{ vendor_id: VA, amount: 70000 }] });
  const id = await one("SELECT id FROM vendor_payments");
  await refuses("5 거래처 바꾸기", /거래처·통장을 고칠 수 없어요/, () => db.query("UPDATE vendor_payments SET vendor_id = $1 WHERE id = $2", [VB, id]));
  await refuses("5 통장 바꾸기", /거래처·통장을 고칠 수 없어요/, () => db.query("UPDATE vendor_payments SET bank_account_id = $1 WHERE id = $2", [b, id]));
  await refuses("5 금액 바꾸기", /금액·날짜를 고칠 수 없어요/, () => db.query("UPDATE vendor_payments SET amount = 1 WHERE id = $1", [id]));
  await refuses("5 바로 지우기", /먼저 되돌려/, () => db.query("DELETE FROM vendor_payments WHERE id = $1", [id]));
  await db.query("UPDATE vendor_payments SET notes = '메모' WHERE id = $1", [id]);
  eq("5 메모는 고칠 수 있다", await one("SELECT notes FROM vendor_payments"), "메모");
  await db.query("SELECT revert_bank_outflow($1)", [t]);
  eq("5 되돌리면 만든 기록이 지워진다", await n("vendor_payments"), 0);
});

// ── 필수 6: 이체 짝 ──
await scenario("6 이체 짝", async () => {
  const a = await account(), b = await accountB(), c = await account({ nickname: "통장다", account_number: "3010000333344" });
  const t = await outTx(a);
  await rpc("approve_bank_outflow_transfer", { tx_id: t, to_account_id: b });
  await excel(b, [row({ amount: 70000, balance_after: 1070000 })]); await excel(c, [row({ amount: 70000, balance_after: 1070000 })]);
  const inB = await one("SELECT id FROM bank_transactions WHERE bank_account_id = $1", [b]), inC = await one("SELECT id FROM bank_transactions WHERE bank_account_id = $1", [c]);
  await refuses("6 다른 통장의 입금과 잇기", /들어온 통장이 달라요/, () => rpc("approve_bank_outflow_transfer", { tx_id: t, pair_tx_id: inC }));
  await refuses("6 받는 통장을 바꿔 잇기", /먼저 되돌려/, () => rpc("approve_bank_outflow_transfer", { tx_id: t, pair_tx_id: inC, to_account_id: c }));
  await rpc("approve_bank_outflow_transfer", { tx_id: t, pair_tx_id: inB });
  eq("6 맞는 입금은 이어진다", await one("SELECT to_account_id = $2 AND pair_tx_id = $3 AND inter_company FROM bank_transactions WHERE id = $1", [t, b, inB]), true);
  await db.query("SELECT revert_bank_outflow($1)", [t]);
  await refuses("6 처음 정리할 때도 어긋나면", /들어온 통장이 달라요/, () => rpc("approve_bank_outflow_transfer", { tx_id: t, pair_tx_id: inC, to_account_id: b }));
  await rpc("approve_bank_outflow_transfer", { tx_id: t, pair_tx_id: inC });
  eq("6 되돌린 뒤에는 바꿀 수 있다", await one("SELECT to_account_id = $2 FROM bank_transactions WHERE id = $1", [t, c]), true);
});

// ── 필수 7: 통장 설정 ──
await scenario("7 통장 설정", async () => {
  const a = await account();
  const save = (o) => account({ id: a, account_number: null, ...o });
  await save({ company_id: SOLE }); await save({});
  eq("7 거래가 없으면 사업자를 바꿀 수 있다", await one("SELECT company_id FROM bank_accounts"), CORP);
  await outTx(a);
  await refuses("7 거래가 있으면 사업자를 못 바꾼다", /사업자를 바꿀 수 없어요/, () => save({ company_id: SOLE }));
  await save({ opening_balance: 2000000 });
  eq("7 마감 전에는 기초 잔액을 고칠 수 있다", Number(await one("SELECT opening_balance FROM bank_accounts")), 2000000);
  await close("2026-12-05");
  await refuses("7 마감 뒤 기초 잔액", /마감한 기간/, () => save({ opening_balance: 1 }));
  await refuses("7 마감 뒤 기준일", /마감한 기간/, () => save({ opening_balance: 2000000, opening_date: "2026-10-01" }));
  await save({ opening_balance: 2000000, nickname: "새 이름" });
  eq("7 이름은 고칠 수 있다", await one("SELECT nickname FROM bank_accounts"), "새 이름");
  const late = await accountB({ opening_date: "2026-12-08" });
  await accountB({ id: late, account_number: null, opening_date: "2026-12-09", opening_balance: 5 });
  eq("7 마감 뒤에 시작한 통장은 고칠 수 있다", await one("SELECT opening_date::text FROM bank_accounts WHERE id = $1", [late]), "2026-12-09");
  await refuses("7 그 통장도 마감한 날로 당기지는 못한다", /마감한 기간/, () => accountB({ id: late, account_number: null, opening_date: "2026-12-03", opening_balance: 5 }));
});
await scenario("7 받는 통장으로만 쓰인 통장", async () => {
  const a = await account(), b = await accountB(); await rpc("approve_bank_outflow_transfer", { tx_id: await outTx(a), to_account_id: b });
  await refuses("7 이체 받은 통장의 사업자", /사업자를 바꿀 수 없어요/, () => accountB({ id: b, account_number: null, company_id: CORP }));
});

// ── 권장: 후보가 여럿 / 전환일 전 / 재업로드 / 역순 / 권한 ──
await scenario("후보 여럿", async () => {
  const a = await account(); const s1 = await sms(); await sms({ occurred_at: "2026-12-10T10:03:00+09:00" });
  const r = await excel(a, [row()]);
  eq("후보가 둘이면 넣지 않고 알린다", [r.ambiguous, r.inserted, r.merged, await n("bank_transactions"), await one("SELECT ambiguous FROM bank_sync_runs")], [1, 0, 0, 2, 1]);
  const picked = await excel(a, [row({ merge_with: s1.tx_id }), row({ occurred_at: "2026-12-10T10:03:20+09:00", balance_after: 1100000, line_no: 2 })]);
  eq("하나를 고르면 남은 하나는 저절로", [picked.merged, await n("bank_transactions")], [2, 2]);
  const d = await excel(a, [row({ occurred_at: "2026-12-10T10:02:00+09:00", balance_after: 1150000, line_no: 3, distinct: true })]);
  eq("「다른 거래」는 새 줄로", [d.inserted, await n("bank_transactions"), await n("bank_deposits")], [1, 3, 3]);
  await refuses("다른 금액 문자와 합치기", /합칠 수 없어요/, () => excel(a, [row({ amount: 1, merge_with: s1.tx_id })]));
});
await scenario("잔액이 맞는 문자가 하나", async () => {
  const a = await account(); await sms({ balance_after: 1050000 }); await sms({ occurred_at: "2026-12-10T10:03:00+09:00" });
  eq("잔액까지 같은 문자를 고른다", (await excel(a, [row()])).merged, 1);
  eq("잔액이 있던 줄과 합쳤다", await one("SELECT source FROM bank_transactions WHERE balance_after = 1050000"), "excel");
});
await scenario("전환일 전", async () => {
  const a = await account(); await sms({ occurred_at: "2026-11-20T10:00:00+09:00", balance_after: 1050000 });
  eq("전환일 전 문자는 대기에 쌓이지 않는다", await n("bank_deposits WHERE status = 'pending'"), 0);
  await as(null);
  await db.exec("INSERT INTO bank_deposits (bank, amount, deposited_at, raw_text, dedupe_key) VALUES ('은행', 1, '2026-11-20', '입금', 'x2')");
  eq("모르는 통장의 전환일 전 입금도", await one("SELECT status FROM bank_deposits WHERE dedupe_key = 'x2'"), "ignored");
  await refuses("전환일 뒤 입금을 사람 없이 처리", /직원이 확인해야/, async () => { await db.exec("INSERT INTO bank_deposits (bank, amount, deposited_at, raw_text, dedupe_key, status, note) VALUES ('은행', 1, '2026-12-20', '입금', 'x3', 'ignored', '장부 전환일 전 입금')"); });
  await as(ADMIN);
  eq("잔액에는 들어간다", Number(await one("SELECT balance FROM bank_account_balances(NULL) WHERE id = $1", [a])), 1050000);
});
await scenario("동일 분 반복과 부분 재업로드", async () => {
  const a = await account(); const two = [row({ balance_after: null }), row({ balance_after: null, seq: 2, line_no: 2 })];
  await excel(a, two); eq("같은 분 같은 금액 두 줄", await n("bank_transactions"), 2);
  eq("한 줄만 든 파일은 중복", (await excel(a, [two[0]])).duplicate, 1);
  eq("줄이 늘지 않는다", [await n("bank_transactions"), await n("bank_deposits")], [2, 2]);
  eq("같은 분 문자가 뒤늦게 와도 늘지 않는다", [(await sms()).result, await n("bank_transactions")], ["duplicate", 2]);
});
await scenario("시각이 같은 줄의 잔액", async () => {
  const a = await account(); const at = "2026-12-10T10:00:00+09:00";
  await excel(a, [row({ occurred_at: at, balance_after: 1070000, amount: 20000, line_no: 2 }), row({ occurred_at: at, balance_after: 1050000, line_no: 1 })]);
  eq("넣은 순서와 관계없이 줄 순서로", Object.values((await db.query("SELECT balance::int, diff::int, gap_count FROM bank_account_balances(NULL)")).rows[0]), [1070000, 0, 0]);
});
await scenario("권한", async () => {
  const a = await account(); const t = await outTx(a);
  const label = (u) => as(u).then(() => one("SELECT _bank_account_label($1)", [a]));
  await db.exec("SET LOCAL ROLE authenticated");
  eq("통장 이름: 관리자·정리·조회·미수금 / 권한 없음·퇴사", [await label(ADMIN), await label(MANAGER), await label(VIEWER), await label(RECV), await label(NOBODY), await label(RESIGNED)], ["통장가", "통장가", "통장가", "통장가", null, null]);
  for (const [who, u] of [["조회 전용", VIEWER], ["퇴사자", RESIGNED], ["권한 없음", NOBODY], ["미수금만", RECV]]) {
    await as(u);
    await refuses(`${who}: 출금 정리`, /권한이 없어요/, () => rpc("approve_bank_outflow_vendor", { tx_id: t, allocations: [{ vendor_id: VA, amount: 70000 }] }));
    await refuses(`${who}: 엑셀`, /권한이 없어요/, () => excel(a, [row()]));
    await refuses(`${who}: 되돌리기`, /권한이 없어요/, () => db.query("SELECT revert_bank_outflow($1)", [t]));
  }
  await as(MANAGER);
  await refuses("통장 설정은 관리자만", /관리자만/, () => account({ id: a, account_number: null }));
  await refuses("표에 바로 쓰기", /permission denied/, () => db.query("UPDATE bank_transactions SET note = 'x'"));
  await refuses("속 함수 부르기", /permission denied/, () => db.query("SELECT _bank_ingest_row($1, '{}'::jsonb, 'excel', NULL)", [a]));
  await rpc("approve_bank_outflow_vendor", { tx_id: t, allocations: [{ vendor_id: VA, amount: 70000 }] });
  eq("정리 권한이면 된다", await one("SELECT match_type FROM bank_transactions WHERE id = $1", [t]), "vendor");
  await db.exec("SET LOCAL ROLE anon");
  await refuses("로그인하지 않으면 통장 이름도", /permission denied/, () => db.query("SELECT _bank_account_label($1)", [a]));
});

// ── 받지 않을 통장 (0132) ──
await scenario("받지 않을 통장", async () => {
  const mine = "302-****-3333-44", add = (v) => one("SELECT add_excluded_bank_account($1)", [v]);
  const log = async (result, text) => { await as(null); const r = (await db.query("INSERT INTO deposit_sms_inbox (result, raw_text) VALUES ($1, $2) RETURNING result, raw_text", [result, text])).rows[0]; await as(ADMIN); return [r.result, r.raw_text]; };
  await account();
  eq("빼기 전에는 모르는 통장", (await sms({ account_hint: mine })).result, "no_account");
  await db.query("INSERT INTO bank_deposits (bank, depositor_name, amount, deposited_at, raw_text, dedupe_key) VALUES ('농협', '고객가', 1000, '2026-12-10T10:00:00+09:00', $1, 'k1'), ('농협', '고객나', 2000, '2026-12-10T10:00:00+09:00', '농협 입금2,000원 301-****-9999-88 고객나', 'k2')", [`농협 입금1,000원 ${mine} 고객가`]);
  await db.query("INSERT INTO deposit_sms_inbox (result, raw_text) VALUES ('saved', $1)", [`농협 입금1,000원 ${mine} 고객가 잔액5,000원`]);
  eq("문자를 통째로 붙여넣어도 번호만", await add(`농협 입금1,000원\n12/20 11:26 302-0000-3333-44 고객가 잔액5,000원`), mine);
  eq("입금도 출금도 받지 않는다", [(await sms({ account_hint: mine })).result, (await sms({ account_hint: mine, direction: "out" })).result], ["excluded", "excluded"]);
  eq("회사 통장은 그대로", (await sms()).result, "inserted");
  eq("모르는 다른 통장도 그대로", (await sms({ account_hint: "301-****-9999-88" })).result, "no_account");
  eq("기다리던 입금만 처리됨으로", (await db.query("SELECT status FROM bank_deposits WHERE dedupe_key IN ('k1', 'k2') ORDER BY dedupe_key")).rows.map((r) => r.status), ["ignored", "pending"]);
  eq("남아 있던 기록 내용도 비운다", (await db.query("SELECT result, raw_text FROM deposit_sms_inbox")).rows.map((r) => [r.result, r.raw_text]), [["excluded", null]]);
  eq("새 기록도 결과만 남는다", await log("duplicate", `농협 출금1,000원\n12/20 11:26 ${mine} 고객가 잔액5,000원`), ["excluded", null]);
  eq("회사 통장 기록은 남는다", await log("duplicate", `농협 입금1,000원 ${HINT_A} 고객가`), ["duplicate", `농협 입금1,000원 ${HINT_A} 고객가`]);
  eq("인증번호는 가린다", await log("not_deposit", "[농협] 인증번호 123456 을 입력하세요"), ["not_deposit", "[농협] 인증번호 ****** 을 입력하세요"]);
  eq("앱 시험 글은 그대로", await log("not_deposit", "test message"), ["not_deposit", "test message"]);
  await refuses("같은 통장 두 번", /이미 넣은/, () => add(mine));
  await refuses("회사 통장은 뺄 수 없다", /회사 통장으로 등록/, () => add(HINT_A));
  await refuses("끝자리만은 안 된다", /그대로 적어/, () => add("3333-44"));
  await refuses("전체 번호는 저장되지 않는다", /check constraint/, () => db.query("INSERT INTO bank_excluded_accounts (account_number_masked) VALUES ('302-0000-3333-44')"));
  await db.exec("SET LOCAL ROLE authenticated");
  eq("관리자는 본다", await n("bank_excluded_accounts"), 1);
  await refuses("표에 바로 쓰기", /permission denied/, () => db.query("DELETE FROM bank_excluded_accounts"));
  await as(MANAGER);
  eq("다른 직원에게는 안 보인다", await n("bank_excluded_accounts"), 0);
  await refuses("넣기는 관리자만", /관리자만/, () => add("302-****-5555-66"));
  await refuses("빼기도 관리자만", /관리자만/, () => db.query("SELECT remove_excluded_bank_account(gen_random_uuid())"));
  await as(ADMIN);
  await db.query("SELECT remove_excluded_bank_account((SELECT id FROM bank_excluded_accounts))");
  await db.exec("RESET ROLE");
  eq("목록에서 빼면 예전처럼", (await sms({ account_hint: mine, amount: 7 })).result, "no_account");
});

await db.close();
console.log(failed.length ? `실패 ${failed.length}건 (통과 ${pass}): ${failed.join(" / ")}` : `통장·자금 SQL 모두 통과 ${pass}건`);
if (failed.length) process.exitCode = 1;
export const result = { pass, failed };
