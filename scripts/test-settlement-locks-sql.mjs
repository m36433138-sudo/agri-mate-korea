// 얀마 정산서·조기결제·세금계산서 연결 지키기 SQL(0120) 회귀 시험. 임시 Postgres(PGlite, 메모리)에서만 돌고 운영 DB에는 닿지 않는다.
// 준비와 실행 방법은 scripts/test-bank-sql.mjs 와 같다. 함수는 실제 마이그레이션 파일을 그대로 쓰고, 다른 표는 필요한 칸만 만든다. 값은 모두 지어낸 것.
// PGlite 는 접속이 하나라 「두 사람이 동시에」는 못 본다. 진짜 Postgres 로 볼 때는 SETUP_OUT=파일 로 준비 SQL 을 뽑아 psql 두 개로 겨룬다.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sqlFile = (n) => readFileSync(join(here, "../drizzle/migrations", n), "utf8");
const cut = (file, from, to) => { const s = sqlFile(file), a = s.indexOf(from), b = to ? s.indexOf(to, a) : s.length; if (a < 0 || b < 0) throw new Error(`${file} 에서 ${from} 을 찾지 못했어요`); return s.slice(a, b); };
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [MANAGER, NOBODY] = [1, 2].map(U);

const SETUP = `
SET check_function_bodies = off;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid, bucket_id text, name text);
CREATE TABLE perms (uid uuid);
INSERT INTO perms VALUES ('${MANAGER}');
CREATE FUNCTION public._can_view_accounting() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM perms WHERE uid = auth.uid()) $$;
CREATE FUNCTION public.can_manage_purchases() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM perms WHERE uid = auth.uid()) $$;
CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE FUNCTION public.audit_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
CREATE TABLE public.vendors (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, business_number text);
CREATE TABLE public.machines (id uuid PRIMARY KEY, model_name text, purchase_price integer);
CREATE TABLE public.purchases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purchase_date date DEFAULT '2026-11-10', vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL, vendor_name text, business_number text, branch text,
  payment_method text DEFAULT '외상', is_return boolean NOT NULL DEFAULT false, tax_invoice boolean NOT NULL DEFAULT false, owns_expenses boolean DEFAULT true, expense_group text,
  supply_amount bigint, vat_amount bigint, total_amount bigint, due_date date, memo text, updated_at timestamptz);
CREATE TABLE public.purchase_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purchase_id uuid REFERENCES public.purchases(id) ON DELETE CASCADE, item_kind text DEFAULT '기계', machine_id uuid, quantity numeric DEFAULT 1, unit_price bigint DEFAULT 0, amount bigint DEFAULT 0);
CREATE TABLE public.expenses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), expense_date date DEFAULT '2026-11-10', vendor text, business_number text, branch text, category text, receipt_group uuid, amount numeric, vat numeric);
CREATE TABLE public.tax_invoices (id uuid PRIMARY KEY, counterparty_id_type text, counterparty_biz_no text, counterparty_name text);
CREATE TABLE public.tax_invoice_links (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid, target_type text, target_id uuid, allocated_amount bigint, flagged_purchase boolean DEFAULT false);
CREATE TABLE public.finance_payments (id uuid);
${sqlFile("0113_yanmar_settlements.sql")}
${sqlFile("0115_yanmar_bills.sql")}
${cut("0107_bank_accounts_and_transactions.sql", "CREATE OR REPLACE FUNCTION public._bank_norm_name", "$$;")}$$;
${cut("0114_tax_invoices.sql", "CREATE OR REPLACE FUNCTION public._tax_biz_digits", "-- 종사업장번호")}
${cut("0114_tax_invoices.sql", "CREATE OR REPLACE FUNCTION public._tax_purchase_full", "-- 이어진 채로")}
${sqlFile("0120_settlement_concurrency.sql")}
CREATE TRIGGER trg_tax_linked_guard BEFORE UPDATE ON public.purchases FOR EACH ROW EXECUTE FUNCTION public.tax_linked_guard('purchase');
CREATE TRIGGER trg_tax_linked_guard BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.tax_linked_guard('expense');
SET check_function_bodies = on;
`;
if (process.env.SETUP_OUT) { writeFileSync(process.env.SETUP_OUT, SETUP); process.exit(0); }

const req = createRequire(join(resolve(process.env.PGLITE_DIR ?? "/tmp/pglite"), "x.js"));
const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(req.resolve("@electric-sql/pglite")).href);
const db = await PGlite.create();
await db.exec(SETUP);

const result = { pass: 0, failed: [] };
const ok = (name, cond, got) => { if (cond) result.pass++; else result.failed.push(`${name}: ${JSON.stringify(got)}`); };
const as = async (uid, sql, params = []) => {
  await db.exec(`SET ROLE authenticated; SELECT set_config('test.uid', '${uid ?? ""}', false);`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec("RESET ROLE;"); }
};
const fails = async (name, run, text, hint) => {
  try { await run(); ok(name, false, "에러가 나지 않았어요"); }
  catch (e) { ok(name, String(e.message).includes(text) && (!hint || e.hint === hint), [e.message, e.hint]); }
};
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const save = (p, uid = MANAGER) => as(uid, "SELECT public.save_yanmar_settlement($1::jsonb) id", [JSON.stringify(p)]).then((r) => r[0].id);
const attach = (id, path, uid = MANAGER) => as(uid, "SELECT public.attach_yanmar_settlement_file($1, $2)", [id, path]);
const apply = (line, ms, over = false) => as(MANAGER, "SELECT public.apply_yanmar_settlement_line($1, $2::uuid[], $3) r", [line, `{${ms.join(",")}}`, over]).then((r) => r[0].r);
const row = (id) => one("SELECT * FROM public.yanmar_settlements WHERE id = $1", [id]);

// ── 1) 정산서: 원본만 붙이기 · 다른 사람이 고친 것 덮어쓰지 않기
const line = (p) => ({ kind: "machine", label: "모델가", qty: 1, supply: 1000000, vat_incl: 1100000, due_bill_on: "2027-01-10", ...p });
const FILE = `2026/${U(900)}.pdf`, FILE2 = `2026/${U(901)}.pdf`;
const S = await save({ settle_month: "2026-11-01", branch: "장흥", carry_over: 100, cash_due_on: "2026-12-20", lines: [line({ qty: 2, supply: 2000000, vat_incl: 2200000 }), line({ label: "모델나" })] });
const lines = async (id = S) => (await db.query("SELECT id, line_no, kind, label, qty, supply, vat_incl, due_bill_on::text FROM public.yanmar_settlement_lines WHERE settlement_id = $1 ORDER BY line_no", [id])).rows.map((l) => ({ ...l, supply: Number(l.supply), vat_incl: Number(l.vat_incl) }));
let s = await row(S);
ok("새 정산서 rev 1", s.rev === 1 && s.file_path === null, s);
const opened = { id: S, settle_month: "2026-11-01", branch: "장흥", carry_over: 100, cash_due_on: "2026-12-20", rev: 1, lines: await lines() };
await save({ ...opened, carry_over: 500 });
s = await row(S);
ok("고치면 rev 가 오른다", s.rev === 2 && Number(s.carry_over) === 500, s);
await fails("옛 상태로 저장하면 거절", () => save({ ...opened, carry_over: 1 }), "다른 사람이 이 정산서를 고쳤어요", "settlement_changed");
await fails("rev 를 안 보내는 옛 화면", () => save({ ...opened, rev: null }), "새로고침", "settlement_changed");
s = await row(S);
ok("거절되면 그대로", Number(s.carry_over) === 500 && s.rev === 2, s);
await attach(S, FILE);
s = await row(S);
ok("원본만 붙는다", s.file_path === FILE && Number(s.carry_over) === 500 && s.rev === 2 && (await lines()).length === 2, s);
await save({ ...opened, rev: 2, carry_over: 700, file_path: null, lines: await lines() });
s = await row(S);
ok("원본을 붙인 뒤에도 열어 둔 창에서 저장되고 원본은 남는다", s.file_path === FILE && Number(s.carry_over) === 700 && s.rev === 3, s);
await fails("이미 붙은 원본은 덮지 않는다", () => attach(S, FILE2), "원본을 붙였어요", "settlement_changed");
await fails("권한 없음: 원본", () => attach(S, FILE2, NOBODY), "권한");
await fails("이상한 경로", () => attach(S, "../x.pdf"), "경로");
await fails("없는 정산서", () => attach(U(999), FILE2), "찾지 못했어요");
await fails("없는 정산서 고치기", () => save({ ...opened, id: U(999) }), "찾지 못했어요");

// ── 2) 한 줄에 이을 수 있는 기계 수 · 3) 매입 합계
const M = [101, 102, 103, 104].map(U), V = U(31), G = U(41), P = U(51);
await db.exec(`
INSERT INTO public.vendors VALUES ('${V}', '얀마농기코리아', '111-11-11111');
INSERT INTO public.machines VALUES ${M.map((m, i) => `('${m}', '모델${i}', ${i === 3 ? 777 : "NULL"})`).join(",")};
INSERT INTO public.purchases (id, vendor_id, vendor_name, branch, expense_group, total_amount, supply_amount, vat_amount) VALUES ('${P}', '${V}', '얀마농기코리아', '장흥', '${G}', 0, 0, 0);
INSERT INTO public.purchase_items (purchase_id, machine_id) VALUES ('${P}', '${M[0]}'), ('${P}', '${M[1]}'), ('${P}', '${M[2]}');
INSERT INTO public.expenses (receipt_group, amount, vat) VALUES ('${G}', 0, 0);`);
let [L1, L2] = await lines();
await apply(L1.id, [M[0]]);
let p = await one("SELECT * FROM public.purchases WHERE id = $1", [P]);
ok("한 대: 매입 합계·결제 예정일", Number(p.total_amount) === 1100000 && Number(p.supply_amount) === 1000000, p);
await apply(L1.id, [M[1]]);
await apply(L2.id, [M[2]]);
p = await one("SELECT * FROM public.purchases WHERE id = $1", [P]);
const e = await one("SELECT * FROM public.expenses WHERE receipt_group = $1", [G]);
ok("세 대: 매입 합계 = 품목 합 = 지출", Number(p.total_amount) === 3300000 && Number(p.vat_amount) === 300000 && Number(e.amount) === 3300000 && Number(e.vat) === 300000, [p, e]);
await fails("대수보다 많이는 못 잇는다", () => apply(L1.id, [M[3]]), "2대인데");
await fails("이은 뒤 대수 줄이기", async () => save({ ...opened, rev: 3, lines: (await lines()).map((l) => (l.id === L1.id ? { ...l, qty: 1 } : l)) }), "기계 2대를 이미 이어 뒀어요");
await fails("이은 뒤 종류 바꾸기", async () => save({ ...opened, rev: 3, lines: (await lines()).map((l) => (l.id === L2.id ? { ...l, kind: "other" } : l)) }), "기계 1대를 이미 이어 뒀어요");
ok("거절된 저장은 남지 않는다", (await row(S)).rev === 3 && (await lines())[0].qty === 2, await lines());
await as(MANAGER, "SELECT public.unlink_yanmar_settlement_unit($1)", [M[1]]);
p = await one("SELECT * FROM public.purchases WHERE id = $1", [P]);
ok("연결을 풀면 합계도 되돌아온다", Number(p.total_amount) === 2200000, p);
await save({ ...opened, rev: 3, lines: (await lines()).map((l) => (l.id === L1.id ? { ...l, qty: 1 } : l)) });
ok("푼 뒤에는 대수를 줄일 수 있다", (await lines())[0].qty === 1 && (await row(S)).rev === 4, await lines());

// ── 4) 조기결제 내역: 다시 올리면 결제 줄은 한 벌만
const early = (over = {}) => ({ branch: "장흥", statement_month: "2026-11-01", bills: [{ amount: 1000, bill_no: "AB1234", payments: [{ method: "현금", amount: 400, fee: 3 }, { method: "융자금", amount: 200, fee: 2 }], revised: { amount: 400, bill_no: "AB1235" } }], ...over });
const saveEarly = (x) => as(MANAGER, "SELECT public.save_yanmar_early_statement($1::jsonb) id", [JSON.stringify(x)]).then((r) => r[0].id);
const E1 = await saveEarly(early());
await fails("같은 달을 그냥 또 올리기", () => saveEarly(early()), "이미 있어요", "early_exists");
ok("바꿔 올리면 같은 내역", (await saveEarly(early({ replace: true }))) === E1, E1);
const cnt = async () => one("SELECT (SELECT count(*)::int FROM public.yanmar_bill_payments) pay, (SELECT count(*)::int FROM public.yanmar_bills) bills, (SELECT fee_total::int FROM public.yanmar_early_statements) fee");
let c = await cnt();
ok("결제 줄·어음은 한 벌", c.pay === 2 && c.bills === 2 && c.fee === 5, c);
await fails("조기결제가 붙은 어음은 못 지운다", async () => as(MANAGER, "SELECT public.delete_yanmar_bill($1)", [(await one("SELECT id FROM public.yanmar_bills WHERE bill_no = 'AB1234'")).id]), "조기결제 내역이 붙은");
await as(MANAGER, "SELECT public.delete_yanmar_early_statement($1)", [E1]);
c = await cnt();
ok("내역을 지우면 같이 정리", c.pay === 0 && c.bills === 0, c);
await fails("두 번 지우기", () => as(MANAGER, "SELECT public.delete_yanmar_early_statement($1)", [E1]), "이미 지운");

// ── 5) 세금계산서와 이은 매입·지출의 거래처
const V2 = U(32), V3 = U(33), V4 = U(34), PL = U(61), PN = U(62), PF = U(63), EX = U(71), EN = U(72), I1 = U(81), I2 = U(82);
await db.exec(`
INSERT INTO public.vendors VALUES ('${V2}', '업체나', '222-22-22222'), ('${V3}', '업체가(지점)', '333-33-33333'), ('${V4}', '업체가', '3333333333');
INSERT INTO public.purchases (id, vendor_id, vendor_name, branch, total_amount) VALUES ('${PL}', '${V4}', '업체가', '장흥', 1000), ('${PF}', '${V2}', '업체나', '장흥', 1000);
INSERT INTO public.purchases (id, vendor_name, total_amount) VALUES ('${PN}', '(주)업체다', 1000);
INSERT INTO public.expenses (id, vendor, business_number, branch, amount, category) VALUES ('${EX}', '업체라', '444-44-44444', '강진', 500, '전기'), ('${EN}', '업체마', NULL, NULL, 500, '통신');
INSERT INTO public.tax_invoices VALUES ('${I1}', 'biz_no', '3333333333', '업체가'), ('${I2}', 'biz_no', '5555555555', '업체다');
INSERT INTO public.tax_invoice_links (invoice_id, target_type, target_id, allocated_amount) VALUES
  ('${I1}', 'purchase', '${PL}', 1000), ('${I2}', 'purchase', '${PN}', 1000), ('${I1}', 'expense', '${EX}', 500), ('${I2}', 'expense', '${EN}', 500);`);
const upd = (t, id, set) => db.query(`UPDATE public.${t} SET ${set} WHERE id = $1`, [id]);
const LINKED = "세금계산서와 연결된 기록";
await fails("이은 매입: 다른 업체로", () => upd("purchases", PL, `vendor_id = '${V2}', vendor_name = '업체나'`), LINKED);
await fails("이은 매입: 사업자번호 바꾸기", () => upd("purchases", PL, "business_number = '222-22-22222'"), LINKED);
await fails("이은 매입: 지점 바꾸기", () => upd("purchases", PL, "branch = '강진'"), LINKED);
await fails("이은 매입: 번호 없는 업체 이름 바꾸기", () => upd("purchases", PN, "vendor_name = '업체바'"), LINKED);
await fails("이은 매입: 계산서와 다른 번호 채우기", () => upd("purchases", PN, "business_number = '222-22-22222'"), LINKED);
await fails("이은 매입: 금액은 전처럼 막힘", () => upd("purchases", PL, "total_amount = 2000"), LINKED);
await fails("이은 지출: 거래처 번호", () => upd("expenses", EX, "business_number = NULL"), LINKED);
await fails("이은 지출: 지점", () => upd("expenses", EX, "branch = '장흥'"), LINKED);
await fails("이은 지출: 번호 없는 거래처 이름", () => upd("expenses", EN, "vendor = '업체사'"), LINKED);
const allowed = async (name, run) => { try { await run(); ok(name, true); } catch (err) { ok(name, false, err.message); } };
await allowed("메모·결제 방법은 고칠 수 있다", () => upd("purchases", PL, "memo = '메모', payment_method = '카드'"));
await allowed("같은 사업자번호 업체로 합치기", () => upd("purchases", PL, `vendor_id = '${V3}', vendor_name = '업체가(지점)'`));
await allowed("계산서와 같은 번호 채우기", () => upd("purchases", PN, "business_number = '555-55-55555', branch = '장흥'"));
await allowed("(주)·띄어쓰기 정리", () => upd("expenses", EN, "vendor = '업체 마', category = '전화'"));
await allowed("지출: 빈 지점·계산서와 같은 번호 채우기", () => upd("expenses", EN, "branch = '장흥', business_number = '5555555555'"));
await allowed("이은 매입의 업체를 업체관리에서 지우기", () => db.query("DELETE FROM public.vendors WHERE id = $1", [V3]));
ok("업체를 지우면 빈칸, 이름은 남는다", await one("SELECT vendor_id, vendor_name FROM public.purchases WHERE id = $1", [PL]).then((x) => x.vendor_id === null && x.vendor_name === "업체가(지점)"));
await allowed("안 이은 매입은 거래처를 바꿀 수 있다", () => upd("purchases", PF, `vendor_id = '${V4}', vendor_name = '업체가', branch = '강진'`));

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  console.log(`${result.pass} 통과, ${result.failed.length} 실패`);
  for (const f of result.failed) console.log(" -", f);
  if (result.failed.length) process.exitCode = 1;
}
export { result };
