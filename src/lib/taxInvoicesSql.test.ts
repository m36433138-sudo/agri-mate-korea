/**
 * 0113_tax_invoices.sql 을 임시 Postgres(PGlite)에서 실제로 돌려 보는 시험.
 * PGlite 는 앱 의존성이 아니라서, .pgtmp 폴더(git 제외)에 따로 받아 두었을 때만 돌고 없으면 건너뛴다:
 *   npm install --prefix .pgtmp --no-save @electric-sql/pglite@0.3.14
 *   npx vitest run src/lib/taxInvoicesSql.test.ts
 * 마감·권한·기록 함수는 실제 마이그레이션 파일에서 꺼내 쓰고, 표는 필요한 칸만 만든다. 값은 모두 지어낸 것.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const LIB = resolve(".pgtmp/node_modules/@electric-sql/pglite/dist/index.js");
const DIR = "drizzle/migrations";
const read = (n: string) => readFileSync(`${DIR}/${readdirSync(DIR).find((f) => f.startsWith(n))}`, "utf8");
/** 마이그레이션 파일에서 함수 하나를 그대로 꺼낸다 */
const fn = (file: string, name: string) => {
  const m = read(file).match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?AS (\\$\\w*\\$)[\\s\\S]*?\\1;?`));
  if (!m) throw new Error(`${file} 에 ${name} 이 없어요`);
  return m[0].replace(/;?$/, ";");
};

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ADMIN = id(1), STAFF = id(2), VIEWER = id(3), RESIGNED = id(4);
const CO_A = id(11), CO_B = id(12), CUST = id(21), CUST2 = id(22), VEND = id(31);
const num = (n: number) => `20261201${String(n).padStart(16, "0")}`;

const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
CREATE TABLE public.employees (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, name text, is_active boolean DEFAULT true);
CREATE TABLE public.employee_permissions (employee_id uuid, permission_key text, is_allowed boolean);
CREATE TYPE public.app_role AS ENUM ('admin', 'employee', 'customer');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = u AND role = r) AND (r = 'admin' OR NOT EXISTS (SELECT 1 FROM employees WHERE user_id = u AND NOT is_active)) $$;
CREATE FUNCTION public._actor_name(u uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT name FROM employees WHERE user_id = u $$;
CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TABLE public.audit_log (id bigserial, table_name text, row_id text, action text, changed jsonb, user_id uuid, at timestamptz DEFAULT now());
CREATE TABLE public.ledger_settings (id int PRIMARY KEY, switch_date date, closed_through date);
INSERT INTO public.ledger_settings VALUES (1, '2026-12-01', NULL);
CREATE FUNCTION public.ledger_switch_date() RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT switch_date FROM ledger_settings WHERE id = 1 $$;
CREATE TABLE public.companies (id uuid PRIMARY KEY, company_name text, business_number text);
CREATE TABLE public.customers (id uuid PRIMARY KEY, name text, business_number text, address text, email text, bill_to uuid);
CREATE TABLE public.vendors (id uuid PRIMARY KEY, name text, business_number text);
CREATE TABLE public.purchases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purchase_date date, vendor_id uuid, vendor_name text, business_number text, kind text DEFAULT 'parts', branch text,
  supply_amount bigint, vat_amount bigint, total_amount bigint, payment_method text DEFAULT '외상', card_id uuid, tax_invoice boolean NOT NULL DEFAULT false, is_return boolean NOT NULL DEFAULT false, return_of uuid, expense_group text, memo text);
CREATE TABLE public.expenses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), expense_date date, vendor text, business_number text, category text, description text, quantity numeric, unit_price numeric,
  amount numeric, vat numeric, payment_method text, card_id uuid, branch text, notes text, source text DEFAULT 'manual', receipt_group uuid, created_by uuid, bank_account_id uuid, bank_transaction_id uuid);
CREATE TABLE public.ledger_entries (id uuid DEFAULT gen_random_uuid(), customer_id uuid, book text, entry_date date, kind text, item_name text, supply_amount bigint, vat_amount bigint, total_amount bigint, tax_type text);
CREATE TABLE public.deleted_rows (tx bigint, table_name text, row_id text, data jsonb);
CREATE TABLE public.customer_merge_log (src_id uuid, dst_id uuid, moved jsonb);
CREATE FUNCTION public._trash_block_reason(p_tx bigint) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.merge_customers(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN INSERT INTO public.customer_merge_log VALUES (p_src, p_dst, '{"repairs.customer_id": 1}'); DELETE FROM public.customers WHERE id = p_src; RETURN '{"ok": true}'; END $$;
`;

describe.skipIf(!existsSync(LIB))("0113 세금계산서 SQL (임시 Postgres)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  const q = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows as T[];
  const one = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await q<T>(sql, args))[0];
  const as = (uid: string) => q("SELECT set_config('test.uid', $1, false)", [uid]);
  const inv = (n: number, o: Record<string, unknown> = {}) => ({
    company_id: CO_A, own_biz_no: "0000000001", doc_kind: "세금계산서", direction: "purchase", tax_type: "과세", nts_confirm_num: num(n), write_date: "2026-12-10", issue_date: "2026-12-10", purpose_type: "청구",
    counterparty_biz_no: "000-00-00031", counterparty_name: "업체A", supply_amount: 100000, vat_amount: 10000, total_amount: 110000, raw_summary: { 비고: "메모" }, items: [{ name: "품목", supply_amount: 100000, vat_amount: 10000 }], ...o,
  });
  const up = async (...rows: unknown[]) => (await one<{ r: Record<string, number> }>("SELECT public.upsert_hometax_invoices($1::jsonb) r", [JSON.stringify(rows)])).r;
  const invoice = (n: number) => one<{ id: string; reconcile_status: string; [k: string]: unknown }>("SELECT * FROM public.tax_invoices WHERE nts_confirm_num = $1", [num(n)]);
  const buy = async (total: number, o: { date?: string; ret?: boolean; flag?: boolean; biz?: string } = {}) => (await one<{ id: string }>(
    "INSERT INTO public.purchases (purchase_date, vendor_id, vendor_name, business_number, total_amount, is_return, tax_invoice) VALUES ($1, $2, '업체A', $3, $4, $5, $6) RETURNING id",
    [o.date ?? "2026-12-09", VEND, o.biz ?? "0000000031", total, !!o.ret, !!o.flag])).id;
  const link = (i: string, p: string) => q("SELECT public.link_tax_invoice_to_purchase($1, $2)", [i, p]);
  const linkOf = (i: string) => q<{ id: string; target_id: string; flagged_purchase: boolean }>("SELECT * FROM public.tax_invoice_links WHERE invoice_id = $1 ORDER BY created_at, id", [i]);
  const flag = async (p: string) => (await one<{ t: boolean }>("SELECT tax_invoice t FROM public.purchases WHERE id = $1", [p])).t;
  const close = (d: string | null) => q("UPDATE public.ledger_settings SET closed_through = $1", [d]);
  const expense = (i: string, o = {}) => one<{ id: string }>("SELECT public.create_expense_from_tax_invoice($1::jsonb) id", [JSON.stringify({ invoice_id: i, category: "통신비", ...o })]);

  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(LIB).href);
    db = new PGlite();
    await db.exec(BASE);
    for (const [f, n] of [["0097", "has_permission"], ["0101", "_can_view_accounting"], ["0082", "audit_row"], ["0102", "accounting_closed_through"], ["0102", "_is_closed_date"], ["0102", "_close_refuse"],
      ["0102", "purchases_close_guard"], ["0111", "expenses_close_guard"], ["0107", "_bank_norm_name"]]) await db.exec(fn(f, n));
    await db.exec(`CREATE TRIGGER zz_purchases_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.purchases FOR EACH ROW EXECUTE FUNCTION public.purchases_close_guard();
      CREATE TRIGGER zz_expenses_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.expenses_close_guard();
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;`);
    await db.exec(read("0113"));
    await db.exec(read("0113")); // 두 번 돌려도 같아야 한다
    await db.exec(`
      INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${STAFF}', 'employee'), ('${VIEWER}', 'employee'), ('${RESIGNED}', 'employee');
      INSERT INTO public.employees (user_id, name, is_active) VALUES ('${ADMIN}', '관리자', true), ('${STAFF}', '직원A', true), ('${VIEWER}', '직원B', true), ('${RESIGNED}', '직원C', false);
      INSERT INTO public.employee_permissions SELECT u::uuid, k, true FROM unnest(ARRAY['${STAFF}', '${RESIGNED}']) u, unnest(ARRAY['view_accounting', 'manage_purchases']) k;
      INSERT INTO public.employee_permissions VALUES ('${VIEWER}', 'view_accounting', true);
      INSERT INTO public.companies VALUES ('${CO_A}', '사업장A', '000-00-00001'), ('${CO_B}', '사업장B', '000-00-00002');
      INSERT INTO public.vendors VALUES ('${VEND}', '업체A', '000-00-00031');`);
  }, 60_000);

  beforeEach(async () => {
    await close(null);
    await as("");
    await db.exec(`DELETE FROM public.tax_invoices; DELETE FROM public.purchases; DELETE FROM public.expenses; DELETE FROM public.ledger_entries; DELETE FROM public.customers; DELETE FROM public.audit_log;
      INSERT INTO public.customers (id, name, business_number) VALUES ('${CUST}', '고객가', '000-00-00021'), ('${CUST2}', '고객나', NULL);`);
    await as(STAFF);
  });

  it("올려도 매입·지출은 생기지 않고, 다시 올려도 늘어나지 않는다 (연결은 그대로)", async () => {
    expect(await up(inv(1), inv(2, { supply_amount: -5000, vat_amount: -500, total_amount: -5500, is_modified: true }))).toEqual({ inserted: 2, duplicate: 0, internal: 0, conflict: 0, changed: 0 });
    expect(await one("SELECT (SELECT count(*)::int FROM public.purchases) p, (SELECT count(*)::int FROM public.expenses) e")).toEqual({ p: 0, e: 0 });
    const i = await invoice(1);
    expect(i).toMatchObject({ vendor_id: VEND, counterparty_biz_no: "0000000031", created_by_name: "직원A", reconcile_status: "unmatched" });
    await link(i.id, await buy(110000));
    expect(await up(inv(1, { nts_send_date: "2026-12-11", raw_summary: { 비고: "새 메모" } }), inv(3))).toMatchObject({ inserted: 1, duplicate: 1 });
    expect(await invoice(1)).toMatchObject({ reconcile_status: "matched", raw_summary: { 비고: "새 메모" } });
    expect(await linkOf(i.id)).toHaveLength(1);
    expect(await up(inv(1, { supply_amount: 200000, vat_amount: 20000, total_amount: 220000 }))).toMatchObject({ inserted: 0, duplicate: 1, changed: 1 });
    expect(Number((await invoice(1)).total_amount)).toBe(110000);
  });

  it("주민번호 13자리는 어느 칸에도 그대로 남지 않는다", async () => {
    const rrn = ["900101", "1234567"];
    await up(inv(1, { counterparty_biz_no: rrn.join("-"), counterparty_name: `고객가 ${rrn.join("-")}`, raw_summary: { 비고: `번호 ${rrn.join("")}` }, items: [{ name: `부품 ${rrn.join(" ")}`, note: "９００１０１－１２３４５６７" }] }),
      inv(2, { counterparty_biz_no: "900101-1******", counterparty_id_type: "biz_no" }), inv(3, { counterparty_biz_no: "900101*******" }));
    const all = JSON.stringify([await q("SELECT * FROM public.tax_invoices"), await q("SELECT * FROM public.tax_invoice_items"), await q("SELECT * FROM public.audit_log")]);
    expect(all).not.toMatch(/900101\D{0,3}1?234567/);
    expect(await invoice(1)).toMatchObject({ counterparty_id_type: "resident_masked", counterparty_biz_no: "900101-1******" });
    expect((await invoice(2)).counterparty_biz_no).toBe("900101-1******");
    expect((await invoice(3)).counterparty_biz_no).toBe("900101-*******");
    // 함수를 거치지 않고 넣어도 CHECK 가 막는다
    await expect(q("UPDATE public.tax_invoices SET counterparty_name = $1 WHERE nts_confirm_num = $2", [`고객 ${rrn.join("")}`, num(1)])).rejects.toThrow(/no_resident/);
  });

  it("주민번호를 숫자 칸·날짜·승인번호에 넣으면 막고, 오류 글에도 번호가 나오지 않는다", async () => {
    const d = ["900101", "1234567"].join("");
    const bad: Record<string, unknown>[] = [{ nts_confirm_num: d }, { write_date: d }, { issue_date: d }, { supply_amount: d }, { vat_amount: Number(d) }, { own_biz_no: d }, { company_id: d }, { direction: d }, { purpose_type: d }, { tax_type: d }, { is_modified: d },
      { items: [{ name: "품목", quantity: d }] }, { items: [{ name: "품목", unit_price: Number(d) }] }, { items: [{ name: "품목", supply_amount: d }] }, { items: [{ name: "품목", quantity: "1013234567" }] }, { items: [{ name: "품목", item_date: d }] }];
    for (const o of bad) {
      const e = await up(inv(1, o)).then(() => null, (x: Error) => x);
      expect(e, Object.keys(o)[0]).not.toBeNull();
      expect(e!.message).toMatch(/^1번째/);
      expect(e!.message).not.toContain("234567");
    }
    expect(await q("SELECT 1 FROM public.tax_invoices")).toHaveLength(0);
  });

  it("띄어 쓴 번호·이메일·비고·모르는 칸·직원 이름·제외 이유의 주민번호도 표와 변경 기록에 남지 않는다", async () => {
    const d = ["900101", "1234567"].join("");
    await up(inv(1, { counterparty_name: `고객 ${d.split("").join(" ")}`, counterparty_ceo: "900101/1234567", counterparty_email: `${d}@example.com`, raw_summary: { 비고: "900101.1234567", 파일: `매출_${d}.xls`, [d]: "값", 종류: { 안: d } } }));
    expect(Object.keys((await invoice(1)).raw_summary as object).sort()).toEqual(["비고", "종류"]);
    await q("UPDATE public.employees SET name = $1 WHERE user_id = $2", [`직원 ${d}`, STAFF]);
    try { await up(inv(2)); await link((await invoice(2)).id, await buy(110000)); } finally { await q("UPDATE public.employees SET name = '직원A' WHERE user_id = $1", [STAFF]); }
    await q("SELECT public.ignore_tax_invoice($1, $2)", [(await invoice(1)).id, `번호 ${d} 라서`]);
    const all = JSON.stringify([await q("SELECT * FROM public.tax_invoices"), await q("SELECT * FROM public.tax_invoice_items"), await q("SELECT * FROM public.tax_invoice_links"), await q("SELECT * FROM public.audit_log")]);
    expect(all).not.toMatch(/2 ?3 ?4 ?5 ?6 ?7/);
    // 함수를 거치지 않아도 CHECK 가 막는다
    await expect(q("UPDATE public.tax_invoices SET raw_summary = jsonb_build_object('파일', 'a')")).rejects.toThrow(/raw_keys/);
    await expect(q("UPDATE public.tax_invoices SET created_by_name = $1", [d])).rejects.toThrow(/no_resident/);
    await expect(q("UPDATE public.tax_invoices SET nts_confirm_num = $1", [d])).rejects.toThrow(/no_resident|nts_confirm_num/);
    await expect(q("UPDATE public.tax_invoices SET nts_confirm_num = '12345'")).rejects.toThrow(/nts_confirm_num/);
    await expect(q("UPDATE public.tax_invoice_links SET created_by_name = $1", [d])).rejects.toThrow(/no_resident/);
  });

  it("등록된 사업장 번호와 정확히 같을 때만 받는다", async () => {
    const setNo = (v: string | null) => q("UPDATE public.companies SET business_number = $1 WHERE id = $2", [v, CO_B]);
    await expect(up(inv(1, { own_biz_no: "0000000009" }))).rejects.toThrow("고른 사업장과 달라요");
    await expect(up(inv(1, { company_id: CO_B }))).rejects.toThrow("고른 사업장과 달라요");
    await expect(up(inv(1, { own_biz_no: null }))).rejects.toThrow("우리 사업자번호가 없어요");
    await expect(up(inv(1, { company_id: null }))).rejects.toThrow("사업장을 찾지 못했어요");
    await expect(up(inv(1, { company_id: id(99) }))).rejects.toThrow("사업장을 찾지 못했어요");
    await expect(up(inv(1), inv(2, { company_id: CO_B }))).rejects.toThrow("2번째");
    await setNo(null); // 번호를 안 적은 사업장에 아무 파일이나 넣을 수 없다
    try { await expect(up(inv(1, { company_id: CO_B, own_biz_no: "0000000009" }))).rejects.toThrow("고른 사업장과 달라요"); } finally { await setNo("000-00-00002"); }
    expect(await q("SELECT 1 FROM public.tax_invoices")).toHaveLength(0); // 한 줄이라도 틀리면 모두 넣지 않는다
  });

  it("번호가 같은 본점·지점은 종사업장번호까지 같아야 한다", async () => {
    await up(inv(9, { own_sub_no: "0007" })); // 번호를 혼자 쓰고 종사업장번호를 안 적은 곳은 받는다
    const set = (no: string, sub: string | null) => q("UPDATE public.companies SET business_number = $1, sub_business_no = $2 WHERE id = $3", [no, sub, CO_B]);
    await set("000-00-00001", "0001");
    try {
      for (const o of [{ company_id: CO_B }, { company_id: CO_B, own_sub_no: "0002" }, { own_sub_no: "0001" }]) await expect(up(inv(1, o))).rejects.toThrow("종사업장번호");
      expect(await up(inv(1, { company_id: CO_B, own_sub_no: "1" }), inv(2))).toMatchObject({ inserted: 2 });
    } finally { await set("000-00-00002", null); }
  });

  it("우리 사업장끼리: 어느 쪽을 먼저 올려도, 다시 올려도 매출·매입 딱 두 줄", async () => {
    const sale = inv(1, { direction: "sales", counterparty_biz_no: "0000000002", counterparty_name: "사업장B" });
    const bought = inv(1, { company_id: CO_B, own_biz_no: "0000000002", counterparty_biz_no: "0000000001", counterparty_name: "사업장A" });
    for (const [first, second] of [[sale, bought], [bought, sale]]) {
      await q("DELETE FROM public.tax_invoices");
      expect(await up(first)).toMatchObject({ inserted: 1, internal: 0 });
      expect(await up(second)).toMatchObject({ inserted: 1, internal: 1, duplicate: 0 });
      for (const again of [first, second]) expect(await up(again)).toMatchObject({ inserted: 0, duplicate: 1, internal: 0 });
      expect(await q("SELECT company_id, direction FROM public.tax_invoices ORDER BY direction")).toEqual([{ company_id: CO_B, direction: "purchase" }, { company_id: CO_A, direction: "sales" }]);
    }
    // 매입 쪽만 매입과 연결되고 매출 쪽은 그대로다
    await link((await one<{ id: string }>("SELECT id FROM public.tax_invoices WHERE direction = 'purchase'")).id, await buy(110000, { biz: "0000000001" }));
    expect(await q("SELECT direction, reconcile_status s FROM public.tax_invoices ORDER BY direction")).toEqual([{ direction: "purchase", s: "matched" }, { direction: "sales", s: "unmatched" }]);
  });

  it("같은 방향으로 다른 사업장에 이미 있으면 넣지 않는다", async () => {
    const b = { company_id: CO_B, own_biz_no: "0000000002" };
    await up(inv(1));
    expect(await up(inv(1, b), inv(2, b))).toMatchObject({ inserted: 1, conflict: 1 });
    expect(await q("SELECT 1 FROM public.tax_invoices WHERE nts_confirm_num = $1", [num(1)])).toHaveLength(1);
  });

  it("월합산 한 장을 매입 여러 건과, 풀면 켰던 표시만 되돌린다", async () => {
    await up(inv(1));
    const i = await invoice(1), a = await buy(60000), b = await buy(50000, { flag: true });
    await link(i.id, a);
    expect((await invoice(1)).reconcile_status).toBe("partial");
    await q("SELECT public.link_tax_invoice_to_purchases($1, $2::uuid[])", [i.id, [b]]);
    expect((await invoice(1)).reconcile_status).toBe("matched");
    expect([await flag(a), await flag(b)]).toEqual([true, true]);
    await expect(link(i.id, await buy(1000))).rejects.toThrow("모두 연결되어 있어요");
    await expect(q("UPDATE public.purchases SET tax_invoice = false WHERE id = $1", [a])).rejects.toThrow("연결을 먼저 풀어");
    for (const l of await linkOf(i.id)) await q("SELECT public.unlink_tax_invoice_link($1)", [l.id]);
    expect([await flag(a), await flag(b)]).toEqual([false, true]); // b 는 직원이 먼저 켜 둔 표시
    expect((await invoice(1)).reconcile_status).toBe("unmatched");
  });

  it("여러 건 중 하나라도 안 되면 모두 취소한다", async () => {
    await up(inv(1));
    const i = await invoice(1), a = await buy(60000);
    await expect(q("SELECT public.link_tax_invoice_to_purchases($1, $2::uuid[])", [i.id, [a, id(999)]])).rejects.toThrow("매입을 찾지 못했어요");
    expect(await linkOf(i.id)).toHaveLength(0);
    expect(await flag(a)).toBe(false);
  });

  const unlink = async (i: string) => q("SELECT public.unlink_tax_invoice_link($1)", [(await linkOf(i))[0].id]);

  it("계산서 받음: 일부 → 다 참 → 일부 해제 → 모두 해제", async () => {
    await up(inv(1), inv(2));
    const p = await buy(220000), a = await invoice(1), b = await invoice(2);
    await link(a.id, p);
    expect(await flag(p)).toBe(false); // 절반만 받았다
    await link(b.id, p);
    expect(await flag(p)).toBe(true);
    expect([(await linkOf(a.id))[0].flagged_purchase, (await linkOf(b.id))[0].flagged_purchase]).toEqual([true, true]);
    await expect(q("UPDATE public.purchases SET tax_invoice = false WHERE id = $1", [p])).rejects.toThrow("연결을 먼저 풀어");
    await expect(q("UPDATE public.purchases SET vat_amount = 5 WHERE id = $1", [p])).rejects.toThrow("연결을 먼저 풀어");
    await unlink(a.id); // 먼저 이은 쪽을 풀어도 꺼진다
    expect(await flag(p)).toBe(false);
    await link(a.id, p);
    expect(await flag(p)).toBe(true); // 다시 다 차면 다시 켠다
    await unlink(b.id); await unlink(a.id);
    expect(await flag(p)).toBe(false);
  });

  it("직원이 켠 표시는 모두 해제해도 남고, 일부만 연결된 동안은 직원이 끌 수 있다", async () => {
    await up(inv(1), inv(2));
    const p = await buy(220000, { flag: true }), a = await invoice(1), b = await invoice(2);
    await link(a.id, p); await link(b.id, p);
    for (const i of [a, b]) { await unlink(i.id); expect(await flag(p)).toBe(true); }
    await link(a.id, p);
    await q("UPDATE public.purchases SET tax_invoice = false WHERE id = $1", [p]);
    await q("UPDATE public.purchases SET tax_invoice = true WHERE id = $1", [p]);
    await link(b.id, p); // 일부 연결인 동안 직원이 켰으면 다 찬 뒤에도 직원 표시다
    await unlink(b.id);
    expect(await flag(p)).toBe(true);
  });

  it("지출 연결: 거래처가 다르거나 없으면 확인해야 하고, 나눠 연결하면 남은 금액만", async () => {
    await up(inv(1), inv(2), inv(3));
    const add = async (vendor: string | null, biz: string | null, amount = 110000) => (await one<{ id: string }>("INSERT INTO public.expenses (expense_date, vendor, business_number, category, amount) VALUES ('2026-12-10', $1, $2, '통신비', $3) RETURNING id", [vendor, biz, amount])).id;
    const go = async (n: number, e: string, force = false) => (await one<{ r: Record<string, unknown> }>("SELECT public.link_tax_invoice_to_expense($1, $2, $3) r", [(await invoice(n)).id, e, force])).r;
    for (const e of [await add("업체A", "0000000099"), await add("업체B", null), await add(null, null)]) await expect(go(1, e)).rejects.toMatchObject({ hint: "tax_party_mismatch" });
    expect(await linkOf((await invoice(1)).id)).toHaveLength(0);
    const other = await add("업체B", null, 165000);
    expect(await go(1, other, true)).toMatchObject({ allocated: 110000, status: "matched" });
    expect(await go(2, other, true)).toMatchObject({ allocated: 55000, status: "partial" });
    await expect(go(3, other, true)).rejects.toThrow("금액이 모두 연결되어 있어요");
    expect(await go(3, await add("다른 이름", "000-00-00031"))).toMatchObject({ status: "matched" }); // 번호가 같으면 이름은 보지 않는다
  });

  it("음수 수정세금계산서는 반품하고만, 사업자번호가 다르면 다시 묻는다", async () => {
    await up(inv(1, { supply_amount: -100000, vat_amount: -10000, total_amount: -110000, is_modified: true }), inv(2));
    const i = await invoice(1);
    await expect(link(i.id, await buy(110000))).rejects.toThrow("음수(수정)");
    await link(i.id, await buy(110000, { ret: true }));
    expect((await invoice(1)).reconcile_status).toBe("matched");
    const other = await buy(110000, { biz: "0000000099" });
    await expect(link((await invoice(2)).id, other)).rejects.toMatchObject({ hint: "tax_party_mismatch" });
    await q("SELECT public.link_tax_invoice_to_purchase($1, $2, NULL, true)", [(await invoice(2)).id, other]);
  });

  it("지출은 계산서 한 장에 한 번만, 풀면 만든 지출도 지운다", async () => {
    await up(inv(1));
    const i = await invoice(1);
    const e = (await expense(i.id)).id;
    expect(await one("SELECT amount::int a, vat::int v, source, vendor, expense_date::text d FROM public.expenses WHERE id = $1", [e])).toEqual({ a: 110000, v: 10000, source: "tax_invoice", vendor: "업체A", d: "2026-12-10" });
    await expect(expense(i.id, { force: true })).rejects.toThrow("이미 매입이나 지출과 연결된");
    // 함수의 확인을 지나쳐도 고유 색인이 막는다
    await expect(q("INSERT INTO public.tax_invoice_links (invoice_id, target_type, target_id, allocated_amount, created_expense) VALUES ($1, 'expense', gen_random_uuid(), 1, true)", [i.id])).rejects.toThrow(/one_expense/);
    await expect(q("UPDATE public.expenses SET amount = 1 WHERE id = $1", [e])).rejects.toThrow("연결을 먼저 풀어");
    await q("SELECT public.unlink_tax_invoice_link($1)", [(await linkOf(i.id))[0].id]);
    expect(await q("SELECT 1 FROM public.expenses")).toHaveLength(0);
    expect((await invoice(1)).reconcile_status).toBe("unmatched");
  });

  it("같은 매입·지출이 이미 있으면 지출로 또 넣지 않게 하고, 그 지출과 이을 수 있다", async () => {
    await up(inv(1), inv(2, { write_date: "2026-12-11" }));
    await buy(110000);
    await expect(expense((await invoice(1)).id)).rejects.toMatchObject({ hint: "tax_duplicate" });
    await q("DELETE FROM public.purchases");
    const e = (await one<{ id: string }>("INSERT INTO public.expenses (expense_date, vendor, category, amount) VALUES ('2026-12-10', '(주)업체A', '통신비', 110000) RETURNING id")).id;
    await expect(expense((await invoice(1)).id)).rejects.toMatchObject({ hint: "tax_duplicate" });
    await q("SELECT public.link_tax_invoice_to_expense($1, $2)", [(await invoice(1)).id, e]);
    await q("SELECT public.unlink_tax_invoice_link($1)", [(await linkOf((await invoice(1)).id))[0].id]);
    expect(await q("SELECT 1 FROM public.expenses")).toHaveLength(1); // 원래 있던 지출은 남는다
  });

  it("매입·지출을 지우면 연결도 정리된다", async () => {
    await up(inv(1), inv(2, { counterparty_name: "업체B", counterparty_biz_no: "0000000032" }));
    const p = await buy(110000);
    await link((await invoice(1)).id, p);
    const e = (await expense((await invoice(2)).id)).id;
    await q("DELETE FROM public.purchases WHERE id = $1", [p]);
    await q("DELETE FROM public.expenses WHERE id = $1", [e]);
    expect(await q("SELECT 1 FROM public.tax_invoice_links")).toHaveLength(0);
    expect([(await invoice(1)).reconcile_status, (await invoice(2)).reconcile_status]).toEqual(["unmatched", "unmatched"]);
  });

  it("마감: 계산서 작성일과 매입·지출 날짜 어느 쪽이 닫혀도 막는다", async () => {
    await up(inv(1, { write_date: "2026-12-05" }), inv(2, { write_date: "2026-12-20" }), inv(3, { write_date: "2026-12-05" }));
    const old = await buy(110000, { date: "2026-12-04" }), now = await buy(110000, { date: "2026-12-20" });
    const [c, o] = [await invoice(1), await invoice(2)];
    await link((await invoice(3)).id, now);
    await close("2026-12-10");
    await expect(link(c.id, now)).rejects.toMatchObject({ hint: "accounting_closed" }); // 계산서가 마감
    await expect(link(o.id, old)).rejects.toMatchObject({ hint: "accounting_closed" }); // 매입이 마감
    await expect(expense(c.id)).rejects.toMatchObject({ hint: "accounting_closed" });
    await expect(q("SELECT public.unlink_tax_invoice_link($1)", [(await linkOf((await invoice(3)).id))[0].id])).rejects.toMatchObject({ hint: "accounting_closed" });
    await expect(q("DELETE FROM public.purchases WHERE id = $1", [now])).rejects.toMatchObject({ hint: "accounting_closed" });
    await expect(q("SELECT public.ignore_tax_invoice($1, '중복 발급')", [c.id])).rejects.toMatchObject({ hint: "accounting_closed" });
    expect(await up(inv(1, { write_date: "2026-12-05" }), inv(4, { write_date: "2026-12-05" }))).toMatchObject({ inserted: 1, duplicate: 1 }); // 올리기는 된다
    await close(null);
    await link(o.id, old);
    await close("2026-12-10");
    await expect(q("SELECT public.unlink_tax_invoice_link($1)", [(await linkOf(o.id))[0].id])).rejects.toMatchObject({ hint: "accounting_closed" });
  });

  it("제외·제외 취소", async () => {
    await up(inv(1));
    const i = await invoice(1);
    await expect(q("SELECT public.ignore_tax_invoice($1, '')", [i.id])).rejects.toThrow("이유");
    await q("SELECT public.ignore_tax_invoice($1, '개인 용도')", [i.id]);
    await up(inv(1)); // 다시 올려도 제외 그대로
    expect((await invoice(1)).reconcile_status).toBe("ignored");
    await expect(link(i.id, await buy(110000))).rejects.toThrow("제외한");
    await q("SELECT public.unignore_tax_invoice($1)", [i.id]);
    expect(await invoice(1)).toMatchObject({ reconcile_status: "unmatched", ignore_reason: null });
  });

  it("권한: 조회만 있거나 퇴사하면 못 쓰고, 표에는 직접 못 쓴다", async () => {
    await up(inv(1));
    for (const u of [VIEWER, RESIGNED, ""]) { await as(u); await expect(up(inv(2))).rejects.toThrow("권한이 없어요"); }
    const seen = async (u: string) => { await as(u); await db.exec("SET ROLE authenticated"); try { return (await q("SELECT 1 FROM public.tax_invoices")).length; } finally { await db.exec("RESET ROLE"); } };
    expect([await seen(VIEWER), await seen(RESIGNED), await seen(ADMIN)]).toEqual([1, 0, 1]);
    await as(ADMIN); await db.exec("SET ROLE authenticated");
    try {
      await expect(q("DELETE FROM public.tax_invoices")).rejects.toThrow(/permission denied/);
      await expect(q("SELECT public._tax_invoice_refresh(gen_random_uuid())")).rejects.toThrow(/permission denied/);
      await expect(q("SELECT public.merge_customers($1, $2)", [CUST, CUST2])).rejects.toThrow(/permission denied/);
      expect(await up(inv(5))).toMatchObject({ inserted: 1 });
    } finally { await db.exec("RESET ROLE"); }
  });

  it("매출 비교: 과세 구분별로, 가족 계산서는 대표 장부로, 전환일 앞뒤 장부를 섞지 않는다", async () => {
    await q("UPDATE public.customers SET bill_to = $1 WHERE id = $2", [CUST, CUST2]);
    await db.exec(`INSERT INTO public.ledger_entries (customer_id, book, entry_date, kind, item_name, supply_amount, vat_amount, total_amount, tax_type) VALUES
      ('${CUST}', 'app', '2026-12-05', 'sale', '부품', 100000, 10000, 110000, '과세'), ('${CUST}', 'app', '2026-12-06', 'sale', '써레', 50000, 0, 50000, '영세'),
      ('${CUST}', 'new', '2026-12-06', 'sale', '비교용', 1, 0, 1, NULL), ('${CUST}', 'app', '2026-12-07', 'sale', '환불 지급(현금)', 999, 0, 999, '과세'), ('${CUST}', 'app', '2026-12-07', 'payment', '입금', 0, 0, 777, NULL);`);
    const s = { direction: "sales", counterparty_name: "고객가" };
    await up(inv(1, { ...s, counterparty_biz_no: "0000000021", supply_amount: 60000, vat_amount: 6000, total_amount: 66000 }), inv(2, { ...s, counterparty_biz_no: "900101-1******", supply_amount: 10000, vat_amount: 1000, total_amount: 11000 }));
    expect([(await invoice(1)).reconcile_status, (await invoice(2)).reconcile_status]).toEqual(["matched", "unmatched"]);
    await q("SELECT public.set_tax_invoice_customer($1, $2)", [(await invoice(2)).id, CUST2]);
    const { r } = await one<{ r: Record<string, unknown>[] }>("SELECT public.tax_sales_compare('2026-12-01', '2026-12-31') r");
    expect(r.map((x) => [x.customer, x.tax_type, x.ledger_total, x.invoice_total, x.invoice_n])).toEqual([["고객가", "영세", 50000, 0, 0], ["고객가", "과세", 110000, 77000, 2]]);
  });

  it("고객 합치기·휴지통과 맞물린다", async () => {
    await up(inv(1, { direction: "sales", counterparty_biz_no: "0000000021" }));
    await as(ADMIN);
    const { r } = await one<{ r: Record<string, unknown> }>("SELECT public.merge_customers($1, $2) r", [CUST, CUST2]);
    expect(r).toEqual({ ok: true, "tax_invoices.customer_id": 1 });
    expect(await invoice(1)).toMatchObject({ customer_id: CUST2, reconcile_status: "matched" });
    expect((await one<{ moved: unknown }>("SELECT moved FROM public.customer_merge_log")).moved).toEqual({ "repairs.customer_id": 1, "tax_invoices.customer_id": 1 });
    await q("INSERT INTO public.deleted_rows VALUES (7, 'expenses', 'x', '{\"source\": \"tax_invoice\"}'), (8, 'expenses', 'y', '{\"source\": \"manual\"}')");
    expect(await one("SELECT public._trash_block_reason(7) IS NOT NULL a, public._trash_block_reason(8) b")).toEqual({ a: true, b: null });
  });
});
