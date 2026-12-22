// 매입 부가세 구분 고치기·홈택스 매입 업체 맞추기 SQL(0118) 회귀 시험. 임시 Postgres(PGlite, 메모리)에서만 돌고 운영 DB에는 닿지 않는다.
// 준비와 실행 방법은 scripts/test-bank-sql.mjs 와 같다. 함수는 실제 마이그레이션 파일에서 잘라 쓰고, 표는 필요한 칸만 만든다. 값은 모두 지어낸 것.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(join(resolve(process.env.PGLITE_DIR ?? "/tmp/pglite"), "x.js"));
const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(req.resolve("@electric-sql/pglite")).href);
const sqlFile = (n) => readFileSync(join(here, "../drizzle/migrations", n), "utf8");
const cut = (file, from, to) => { const s = sqlFile(file), a = s.indexOf(from), b = to ? s.indexOf(to, a) : s.length; if (a < 0 || b < 0) throw new Error(`${file} 에서 ${from} 을 찾지 못했어요`); return s.slice(a, b); };

const db = await PGlite.create();
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [MANAGER, NOBODY] = [1, 2].map(U);
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE perms (uid uuid);
INSERT INTO perms VALUES ('${MANAGER}');
CREATE FUNCTION public.can_manage_purchases() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM perms WHERE uid = auth.uid()) $$;
CREATE FUNCTION public._can_manage_tax_invoices() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM perms WHERE uid = auth.uid()) $$;
CREATE FUNCTION public._tax_text(p text, p_max int) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT nullif(left(btrim(coalesce(p, '')), p_max), '') $$;
CREATE TABLE public.purchases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text DEFAULT 'parts', is_return boolean NOT NULL DEFAULT false, return_of uuid,
  part_receipt_id uuid, expense_group text, supply_amount bigint, vat_amount bigint, total_amount bigint NOT NULL, vat_mode text, updated_at timestamptz);
CREATE TABLE public.purchase_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purchase_id uuid, line_no int, item_kind text, quantity numeric, unit_price bigint, amount bigint, machine_id uuid);
CREATE TABLE public.machines (id uuid PRIMARY KEY, purchase_price bigint);
CREATE TABLE public.part_receipts (id uuid PRIMARY KEY, branch text, supply_amount bigint, vat_amount bigint, total_amount bigint);
CREATE TABLE public.part_receipt_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), receipt_id uuid, line_no int, part_code text, unit_price bigint, amount bigint, status text);
CREATE TABLE public.inventory (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch text, part_code text, purchase_price bigint);
CREATE TABLE public.expenses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), receipt_group uuid, amount numeric, quantity numeric, unit_price numeric, vat numeric);
CREATE TABLE public.yanmar_settlement_units (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purchase_item_id uuid);
CREATE TABLE public.vendors (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, business_number text, representative text, notes text);
CREATE TABLE public.tax_invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), direction text, vendor_id uuid, counterparty_id_type text, counterparty_biz_no text);
CREATE TABLE public.companies (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text, business_number text);
INSERT INTO public.companies (company_name, business_number) VALUES ('우리사업장', '000-00-00001');
`);
await db.exec(cut("0114_tax_invoices.sql", "CREATE OR REPLACE FUNCTION public._tax_biz_digits", "-- 종사업장번호"));
await db.exec(cut("0118_purchase_vat_mode.sql", "CREATE OR REPLACE FUNCTION public.set_purchase_vat_mode", "CREATE OR REPLACE FUNCTION public.accounting_export"));
await db.exec(cut("0118_purchase_vat_mode.sql", "-- ── 홈택스 매입 계산서 ↔ 업체관리"));
await db.exec(`GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;`);

const result = { pass: 0, failed: [] };
const ok = (name, cond, got) => { if (cond) result.pass++; else result.failed.push(`${name}: ${JSON.stringify(got)}`); };
const as = async (uid, sql, params = []) => {
  await db.exec(`SET ROLE authenticated; SELECT set_config('test.uid', '${uid ?? ""}', false);`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec("RESET ROLE;"); }
};
const fails = async (name, uid, sql, params, text) => {
  try { await as(uid, sql, params); ok(name, false, "에러가 나지 않았어요"); }
  catch (e) { ok(name, String(e.message).includes(text), e.message); }
};
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const revat = (id, mode, uid = MANAGER) => as(uid, "SELECT public.set_purchase_vat_mode($1, $2) r", [id, mode]).then((r) => r[0].r);

// ── 1) 업체A 부품 12개 50,000원: 부가세 포함으로 잘못 적힌 매입 (입고 끝, 지출 한 줄, 재고 매입가 50,000)
const P1 = U(101), R1 = U(201), G1 = U(301), M1 = U(401), M2 = U(402);
await db.exec(`
INSERT INTO public.part_receipts VALUES ('${R1}', '장흥', NULL, NULL, 600000);
INSERT INTO public.purchases (id, kind, part_receipt_id, expense_group, total_amount) VALUES ('${P1}', 'parts', '${R1}', '${G1}', 600000);
INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, quantity, unit_price, amount) VALUES ('${P1}', 1, '부품', 12, 50000, 600000);
INSERT INTO public.part_receipt_items (receipt_id, line_no, part_code, unit_price, amount, status) VALUES ('${R1}', 1, 'AB-100', 50000, 600000, 'received');
INSERT INTO public.inventory (branch, part_code, purchase_price) VALUES ('장흥', 'AB-100', 50000), ('강진', 'AB-100', 50000);
INSERT INTO public.expenses (receipt_group, amount, quantity, unit_price, vat) VALUES ('${G1}', 600000, 12, 50000, NULL);
`);
let r = await revat(P1, "별도");
ok("별도로: 합계", r.total === 660000 && r.supply === 600000 && r.vat === 60000 && r.old_mode === "포함" && r.expenses === 1, r);
let p = await one(`SELECT * FROM public.purchases WHERE id = $1`, [P1]);
ok("별도로: 매입 칸", p.vat_mode === "별도" && Number(p.total_amount) === 660000 && Number(p.supply_amount) === 600000 && Number(p.vat_amount) === 60000, p);
let it = await one(`SELECT unit_price, amount FROM public.purchase_items WHERE purchase_id = $1`, [P1]);
ok("별도로: 줄 단가 ×1.1", Number(it.unit_price) === 55000 && Number(it.amount) === 660000, it);
let ri = await one(`SELECT unit_price, amount FROM public.part_receipt_items WHERE receipt_id = $1`, [R1]);
ok("별도로: 입고 대기 줄", Number(ri.unit_price) === 55000 && Number(ri.amount) === 660000, ri);
let rc = await one(`SELECT * FROM public.part_receipts WHERE id = $1`, [R1]);
ok("별도로: 입고 대기 합계", Number(rc.total_amount) === 660000 && Number(rc.vat_amount) === 60000, rc);
let inv = await db.query(`SELECT branch, purchase_price FROM public.inventory ORDER BY branch`);
ok("별도로: 입고한 지점 재고 매입가만", inv.rows.find((x) => x.branch === "장흥").purchase_price == 55000 && inv.rows.find((x) => x.branch === "강진").purchase_price == 50000, inv.rows);
let ex = await one(`SELECT amount, vat, unit_price FROM public.expenses WHERE receipt_group = $1`, [G1]);
ok("별도로: 지출 줄", Number(ex.amount) === 660000 && Number(ex.vat) === 60000 && Number(ex.unit_price) === 55000, ex);

await fails("같은 구분은 거절", MANAGER, "SELECT public.set_purchase_vat_mode($1, '별도')", [P1], "이미");
await fails("권한 없음", NOBODY, "SELECT public.set_purchase_vat_mode($1, '포함')", [P1], "권한");
await fails("모르는 구분", MANAGER, "SELECT public.set_purchase_vat_mode($1, '반반')", [P1], "골라");

r = await revat(P1, "포함");
p = await one(`SELECT * FROM public.purchases WHERE id = $1`, [P1]);
it = await one(`SELECT unit_price, amount FROM public.purchase_items WHERE purchase_id = $1`, [P1]);
ex = await one(`SELECT amount, vat, unit_price FROM public.expenses WHERE receipt_group = $1`, [G1]);
ok("포함으로 되돌림", Number(p.total_amount) === 600000 && Number(p.supply_amount) === 545455 && Number(it.unit_price) === 50000 && Number(ex.amount) === 600000 && Number(ex.unit_price) === 50000, { p, it, ex });
inv = await one(`SELECT purchase_price FROM public.inventory WHERE branch = '장흥'`);
ok("포함으로: 재고 매입가 되돌림", Number(inv.purchase_price) === 50000, inv);

r = await revat(P1, "영세");
p = await one(`SELECT * FROM public.purchases WHERE id = $1`, [P1]);
ex = await one(`SELECT amount, vat FROM public.expenses WHERE receipt_group = $1`, [G1]);
ok("영세: 부가세 0, 합계 그대로", Number(p.total_amount) === 600000 && Number(p.vat_amount) === 0 && Number(p.supply_amount) === 600000 && Number(ex.vat) === 0, { p, ex });
r = await revat(P1, "면세");
ok("영세 → 면세", r.total === 600000 && r.vat === 0, r);

// ── 2) 지출이 두 줄이면 나눠서, 마지막 줄이 나머지
const P2 = U(102), G2 = U(302);
await db.exec(`
INSERT INTO public.purchases (id, kind, expense_group, total_amount) VALUES ('${P2}', 'other', '${G2}', 600000);
INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, quantity, unit_price, amount) VALUES ('${P2}', 1, '기타', 1, 350000, 350000), ('${P2}', 2, '기타', 1, 250000, 250000);
INSERT INTO public.expenses (receipt_group, amount, quantity, unit_price) VALUES ('${G2}', 350000, 1, 350000), ('${G2}', 250000, NULL, NULL);
`);
r = await revat(P2, "별도");
let exs = (await db.query(`SELECT amount, vat, unit_price FROM public.expenses WHERE receipt_group = $1 ORDER BY amount`, [G2])).rows;
ok("지출 두 줄 나눔", r.expenses === 2 && Number(exs[0].amount) === 275000 && Number(exs[1].amount) === 385000 && Number(exs[0].vat) === 25000 && Number(exs[1].vat) === 35000, exs);
ok("지출 두 줄: 단가 있는 줄만 단가도", Number(exs[1].unit_price) === 385000 && exs[0].unit_price === null, exs);

// ── 3) 지출 합계가 매입 합계와 다르면 지출은 그대로
const P3 = U(103), G3 = U(303);
await db.exec(`
INSERT INTO public.purchases (id, kind, expense_group, total_amount) VALUES ('${P3}', 'other', '${G3}', 100000);
INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, quantity, unit_price, amount) VALUES ('${P3}', 1, '기타', 1, 100000, 100000);
INSERT INTO public.expenses (receipt_group, amount) VALUES ('${G3}', 90000);
`);
r = await revat(P3, "별도");
ex = await one(`SELECT amount FROM public.expenses WHERE receipt_group = $1`, [G3]);
ok("다른 지출은 건드리지 않음", r.expenses === 0 && Number(ex.amount) === 90000 && r.total === 110000, { r, ex });

// ── 4) 기계 줄: 매입가를 누가 고치지 않은 기계만 따라간다
const P4 = U(104);
await db.exec(`
INSERT INTO public.machines VALUES ('${M1}', 22000000), ('${M2}', 19000000);
INSERT INTO public.purchases (id, kind, total_amount) VALUES ('${P4}', 'machine', 44000000);
INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, quantity, unit_price, amount, machine_id) VALUES ('${P4}', 1, '기계', 1, 22000000, 22000000, '${M1}'), ('${P4}', 2, '기계', 1, 22000000, 22000000, '${M2}');
`);
r = await revat(P4, "별도");
const ms = (await db.query(`SELECT id, purchase_price FROM public.machines ORDER BY id`)).rows;
ok("기계 매입가: 그대로인 것만", Number(ms[0].purchase_price) === 24200000 && Number(ms[1].purchase_price) === 19000000 && r.total === 48400000, ms);

// ── 5) 막는 것: 반품 전표, 반품이 붙은 매입, 얀마 정산서와 이어진 매입
const P5 = U(105), P6 = U(106), P7 = U(107);
await db.exec(`
INSERT INTO public.purchases (id, total_amount) VALUES ('${P5}', 50000);
INSERT INTO public.purchases (id, total_amount, is_return, return_of) VALUES ('${P6}', 10000, true, '${P5}');
INSERT INTO public.purchases (id, total_amount) VALUES ('${P7}', 30000);
INSERT INTO public.purchase_items (id, purchase_id, line_no, item_kind, quantity, unit_price, amount) VALUES ('${U(501)}', '${P7}', 1, '기계', 1, 30000, 30000);
INSERT INTO public.yanmar_settlement_units (purchase_item_id) VALUES ('${U(501)}');
`);
await fails("반품 전표", MANAGER, "SELECT public.set_purchase_vat_mode($1, '별도')", [P6], "반품 전표");
await fails("반품이 붙은 매입", MANAGER, "SELECT public.set_purchase_vat_mode($1, '별도')", [P5], "반품한 적");
await fails("얀마 정산서 매입", MANAGER, "SELECT public.set_purchase_vat_mode($1, '별도')", [P7], "정산서");
await fails("없는 매입", MANAGER, "SELECT public.set_purchase_vat_mode($1, '별도')", [U(999)], "찾지 못했어요");

// ── 6) 홈택스 매입 공급자 → 업체관리
const VA = U(601), VB = U(602), VC = U(603), VD = U(604), VE = U(605);
await db.exec(`
INSERT INTO public.vendors (id, name, business_number) VALUES ('${VA}', '업체A', '000-00-00031'), ('${VB}', '업체B', NULL), ('${VC}', '업체C', '000-00-00077'),
  ('${VD}', '업체D', '0000000088'), ('${VE}', '업체D지점', '000-00-00088');
INSERT INTO public.tax_invoices (direction, counterparty_id_type, counterparty_biz_no) VALUES
  ('purchase', 'biz_no', '0000000031'), ('purchase', 'biz_no', '0000000032'), ('purchase', 'biz_no', '0000000033'),
  ('sales', 'biz_no', '0000000032'), ('purchase', 'biz_no', '0000000088'), ('purchase', 'biz_no', '0000000034');
`);
const sync = (rows, uid = MANAGER) => as(uid, "SELECT public.sync_tax_vendors($1::jsonb) r", [JSON.stringify(rows)]).then((x) => x[0].r);
r = await sync([
  { biz_no: "0000000032", name: "(주)업체B", ceo: "대표가", vendor_id: VB },
  { biz_no: "000-00-00033", name: "새업체", ceo: null },
  { biz_no: "0000000031", name: "업체A(주)" },
]);
ok("맞추기 결과", r.filled === 1 && r.created === 1 && r.skipped === 1 && r.linked === 3, r);
let vb = await one(`SELECT business_number, representative FROM public.vendors WHERE id = $1`, [VB]);
ok("번호 채움 + 대표자", vb.business_number === "000-00-00032" && vb.representative === "대표가", vb);
let nv = await one(`SELECT name, business_number, notes FROM public.vendors WHERE business_number = '000-00-00033'`);
ok("새 업체 등록", nv?.name === "새업체" && /홈택스/.test(nv.notes), nv);
let links = (await db.query(`SELECT direction, counterparty_biz_no no, vendor_id FROM public.tax_invoices ORDER BY direction, counterparty_biz_no`)).rows;
ok("매입 계산서만 이어짐", links.find((x) => x.direction === "sales").vendor_id === null && links.find((x) => x.no === "0000000031").vendor_id === VA && links.find((x) => x.no === "0000000032" && x.direction === "purchase").vendor_id === VB, links);
ok("같은 번호 업체가 둘이면 잇지 않음", links.find((x) => x.no === "0000000088").vendor_id === null, links);

await db.exec(`UPDATE public.vendors SET business_number = '000-00-00034' WHERE id = '${VC}'`);
const t34 = await one(`SELECT vendor_id FROM public.tax_invoices WHERE counterparty_biz_no = '0000000034'`);
ok("업체관리에서 번호를 고치면 계산서가 이어짐", t34.vendor_id === VC, t34);

const own = await sync([{ biz_no: "0000000001", name: "우리사업장" }]);
ok("우리 사업장은 업체관리에 만들지 않는다", own.created === 0 && own.skipped === 1 && (await one("SELECT count(*)::int n FROM public.vendors WHERE name = '우리사업장'")).n === 0, own);
await fails("다른 번호가 적힌 업체에 채우기", MANAGER, "SELECT public.sync_tax_vendors($1::jsonb)", [JSON.stringify([{ biz_no: "0000000035", name: "x", vendor_id: VA }])], "이미 다른 사업자번호");
await fails("10자리가 아닌 번호", MANAGER, "SELECT public.sync_tax_vendors($1::jsonb)", [JSON.stringify([{ biz_no: "12345", name: "x" }])], "10자리");
await fails("상호 없이 새 업체", MANAGER, "SELECT public.sync_tax_vendors($1::jsonb)", [JSON.stringify([{ biz_no: "0000000036", name: " " }])], "상호");
await fails("권한 없음", NOBODY, "SELECT public.sync_tax_vendors($1::jsonb)", [JSON.stringify([])], "권한");
await fails("500곳 넘게", MANAGER, "SELECT public.sync_tax_vendors($1::jsonb)", [JSON.stringify(Array.from({ length: 501 }, () => ({ biz_no: "0000000037", name: "x" })))], "500곳");
await fails("배열이 아님", MANAGER, "SELECT public.sync_tax_vendors($1::jsonb)", [JSON.stringify({})], "맞출 업체가 없어요");
const n37 = await one(`SELECT count(*)::int n FROM public.vendors WHERE business_number = '000-00-00037'`);
ok("거절되면 하나도 안 생김", n37.n === 0, n37);
await fails("내부 잇기 함수는 직원이 못 부름", MANAGER, "SELECT public._link_tax_invoice_vendors(NULL)", [], "permission denied");

export { result };
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  console.log(`통과 ${result.pass}, 실패 ${result.failed.length}`);
  for (const f of result.failed) console.log("  ✗", f);
  process.exit(result.failed.length ? 1 : 0);
}
