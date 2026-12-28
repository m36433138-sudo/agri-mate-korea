// @vitest-environment node
/**
 * 0156 한 번에 저장 — 수리 말고 나머지.
 * 화면이 전에 보내던 요청을 하나씩 보낸 데이터베이스와 새 함수로 저장한 데이터베이스가 같은지 견주고,
 * 뒤 단계가 거절될 때 앞 단계가 남지 않는지, 두 번 눌러도 한 번인지 본다.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GUEST, hasFullDb, openFullDb, STAFF, uid, type FullDb, type Row } from "@/test/fullDb";

const [CUST, M1, PART_A, COMP, PROMISE, TPL, VENDOR] = [uid(101), uid(201), uid(301), uid(302), uid(303), uid(304), uid(305)];
const GROUP = uid(306);
const NO = uid(999); // 없는 번호
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

async function setup() {
  const db = await openFullDb();
  await db.exec(`
    INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-03-01') ON CONFLICT (id) DO UPDATE SET switch_date = excluded.switch_date;
    INSERT INTO customers (id, name, phone, tax_type) VALUES ('${CUST}', '고객가', '010-0000-0001', '과세');
    INSERT INTO machines (id, model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, customer_id, sale_date)
      VALUES ('${M1}', 'YT490', 'S-1', '얀마', '농업용트랙터', '새기계', '판매완료', '2026-01-02', 5000000, '${CUST}', '2026-01-03');
    INSERT INTO parts (id, part_number, part_name) VALUES ('${PART_A}', 'AAA-1', '부품가');
    INSERT INTO inventory (id, branch, part_code, part_name, quantity, purchase_price, sales_price) VALUES ('${uid(311)}', '장흥', 'AAA-1', '부품가', 10, 10000, 15000), ('${uid(312)}', '장흥', 'BBB-1', '부품나', 4, 5000, 9000);
    INSERT INTO companies (id, company_name) VALUES ('${COMP}', '법인가(주)');
    INSERT INTO vendors (id, name) VALUES ('${VENDOR}', '거래처가');
    INSERT INTO repair_templates (id, template_name) VALUES ('${TPL}', '오일 교환'); INSERT INTO repair_template_items (template_id, part_id, quantity) VALUES ('${TPL}', '${PART_A}', 1);`);
  await db.grant(CLERK, "manage_part_sales", "view_part_sales", "manage_expenses", "view_expenses", "manage_purchases", "view_purchases", "manage_onsite", "view_onsite", "add_machines", "edit_machines", "manage_receivables", "manage_first_service", "view_first_service");
  await db.as(CLERK, "INSERT INTO receivable_promises (id, customer_id, promised_on, amount, note) VALUES ($1, $2, '2026-05-01', 100000, '전화함')", [PROMISE, CUST]);
  await db.exec("DELETE FROM audit_log");
  return db;
}
const TABLES = ["inventory", "inventory_adjustments", "inventory_moves", "part_sales", "part_sale_items", "ledger_entries", "finance_records", "finance_payments", "expenses", "purchases", "purchase_items",
  "part_receipts", "part_receipt_items", "vendors", "quotes", "quote_items", "part_orders", "part_order_items", "part_holds", "part_hold_items", "receivable_promises", "repair_templates", "repair_template_items",
  "machines", "used_listings", "onsite_visits", "machine_50h_services", "user_roles", "employee_permissions", "audit_log"];
async function dump(db: FullDb) {
  const out: Record<string, string[]> = {};
  for (const t of TABLES) {
    out[t] = (await db.q(`SELECT (to_jsonb(x) - ARRAY['id', 'tx', 'row_id', 'source_key', 'search_vec', 'public_id'])::text j FROM public.${t} x`)).map((r) => (r.j as string)
      .replace(UUID, (u) => (u.startsWith("00000000") ? u : "«id»")).replace(/"public_id": "\w+"/, "").replace(/\d{4}-\d\d-\d\dT[\d:.]+(\+00:00|Z)?/g, "«t»")).sort();
  }
  return out;
}
const put = (t: string, r: Row) => [`INSERT INTO public.${t} (${Object.keys(r).join(", ")}) VALUES (${Object.keys(r).map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`, Object.values(r)] as const;

describe.skipIf(!hasFullDb)("한 번에 저장: 전과 같은 결과, 반만 남지 않음", () => {
  let old: FullDb, now: FullDb;
  beforeAll(async () => { old = await setup(); now = await setup(); }, 240_000);
  afterAll(async () => { await old?.close(); await now?.close(); });
  const run = (sql: string, p: readonly unknown[] = [], who = CLERK) => old.as(who, sql, [...p]);
  const call = async (fn: string, p: Row, who = CLERK) => (await now.as(who, `SELECT public.${fn}($1) r`, [p]))[0].r as Row;
  const equal = async () => { const [a, b] = [await dump(old), await dump(now)]; for (const t of TABLES) expect({ [t]: b[t] }).toEqual({ [t]: a[t] }); };
  /** 거절되고 아무것도 안 바뀐다 */
  const nothing = async (f: () => Promise<unknown>) => { const before = await dump(now); const said = await now.refused(f); expect(await dump(now)).toEqual(before); return said; };
  /** 같은 열쇠로 다시: 같은 답, 아무것도 안 바뀐다 */
  const twice = async (fn: string, p: Row) => { const q = { ...p, client_key: crypto.randomUUID() }; const a = await call(fn, q); const before = await dump(now); expect(await call(fn, q)).toEqual({ ...a, replayed: true }); expect(await dump(now)).toEqual(before); return a; };

  it("부품 판매", async () => {
    const sale = { sale_date: "2026-04-10", branch: "장흥", customer_id: CUST, discount: 1000, payment_mode: "partial", paid_amount: 10000, payment_method: "현금" };
    const items = [{ part_code: "AAA-1", part_name: "부품가", quantity: 2, unit_price: 15000 }, { part_code: "ZZZ-9", part_name: "없는 것", quantity: 1, unit_price: 5000 }];
    await run("SELECT public.create_part_sale($1, $2)", [sale, JSON.stringify(items)]);
    expect((await twice("save_part_sale", { sale, items })).missing).toEqual([{ branch: "장흥", part_code: "ZZZ-9" }]);
    await equal();
  });
  it("재고 조정: 하나", async () => {
    await run("UPDATE public.inventory SET quantity = 7 WHERE id = $1", [uid(312)]);
    await run(...put("inventory_adjustments", { branch: "장흥", part_code: "BBB-1", part_name: "부품나", previous_qty: 4, new_qty: 7, adjustment_qty: 3, reason: "파손" }));
    await twice("adjust_stock", { id: uid(312), seen: 4, quantity: 7, reason: "파손" });
    await equal();
    expect(await nothing(() => call("adjust_stock", { id: uid(312), seen: 4, quantity: 9 }))).toMatch(/4개에서 7개로 바뀌었어요.*stock_changed/);
  });
  it("재고 조정: 엑셀 (새 부품 포함, 안 바뀐 줄은 이력 없음)", async () => {
    const row = (part_code: string, part_name: string, quantity: number) => ({ part_code, part_name, quantity, location_main: "Q1-1", location_sub: null, purchase_price: 100, sales_price: 200 });
    const rows = [row("AAA-1", "부품가", 3), row("BBB-1", "부품나", 7), row("CCC-1", "부품다", 5)];
    await run(`INSERT INTO public.inventory (branch, part_code, part_name, quantity, location_main, location_sub, purchase_price, sales_price)
      SELECT '장흥', part_code, part_name, quantity, location_main, location_sub, purchase_price, sales_price FROM jsonb_to_recordset($1) AS x(part_code text, part_name text, quantity int, location_main text, location_sub text, purchase_price int, sales_price int)
      ON CONFLICT (branch, part_code) DO UPDATE SET part_name = excluded.part_name, quantity = excluded.quantity, location_main = excluded.location_main, location_sub = excluded.location_sub, purchase_price = excluded.purchase_price, sales_price = excluded.sales_price`, [JSON.stringify(rows)]);
    await run(`INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason) VALUES ('장흥', 'AAA-1', '부품가', 8, 3, -5, '실사'), ('장흥', 'CCC-1', '부품다', 0, 5, 5, '실사')`);
    await twice("adjust_stock", { branch: "장흥", reason: "실사", rows });
    await equal();
    expect(await nothing(() => call("adjust_stock", { branch: "장흥", rows: [rows[0], rows[0]] }))).toContain("두 번 있어요: AAA-1");
  });
  it("영수증 지출 + 매입 전표: 매입이 거절되면 지출도 안 남는다", async () => {
    const e = { expense_date: "2026-04-11", vendor: "거래처가", business_number: null, payment_method: null, category: "부품 매입", description: "볼트 ABC-1", quantity: 2, unit_price: 5000, amount: 10000, vat: 909, source: "ai", receipt_path: "a/b.jpg", receipt_group: GROUP, card_id: null, used_by: "직원B" };
    const rows = [e, { ...e, category: "식대", description: "점심", amount: 9000, quantity: null, unit_price: null, vat: null, guests: null }];
    const purchase = { kind: "parts", source: "statement", vendor_name: "거래처가", purchase_date: "2026-04-11", branch: "장흥", supply_amount: 9091, vat_amount: 909, total_amount: 10000, vat_mode: "포함", payment_method: "외상", expense_group: GROUP,
      file_path: "a/b.jpg", items: [{ item_kind: "부품", part_code: "ABC-1", name: "볼트", quantity: 2, unit_price: 5000, amount: 10000 }] };
    await run(`INSERT INTO public.expenses (${Object.keys(e).join(", ")}) SELECT ${Object.keys(e).join(", ")} FROM jsonb_populate_recordset(NULL::public.expenses, $1)`, [JSON.stringify(rows)]);
    await run("SELECT public.create_purchase($1)", [purchase]);
    expect((await twice("save_receipt_expenses", { rows, purchase })).count).toBe(2);
    await equal();
    expect(await nothing(() => call("save_receipt_expenses", { rows, purchase: { ...purchase, items: [{ item_kind: "부품", name: "번호 없음", quantity: 1, unit_price: 1, amount: 1 }] } }))).toContain("부품번호가 없어요");
    await now.grant(STAFF, "manage_expenses");
    expect(await nothing(() => call("save_receipt_expenses", { rows, purchase }, STAFF))).toContain("no_purchase");
    await now.exec(`DELETE FROM employee_permissions WHERE employee_id = '${STAFF}'; DELETE FROM audit_log WHERE table_name = 'employee_permissions'`);
  });
  it("기계 견적서: 등록·수정, 제품 줄이 거절되면 원래 줄이 남는다", async () => {
    const quote = { quote_number: "Q-1", quote_date: "2026-04-10", company_id: COMP, customer_id: CUST, customer_name: "고객가", customer_phone: "", customer_address: "", trade_in_amount: 0, memo: "", signature_data: null, assignee: null, subtotal: 100, discount_total: 0, total_amount: 100 };
    const item = { product_id: null, product_name: "트랙터", spec: "1식", quantity: 1, unit_price: 100, discount_rate: 0, line_total: 100 };
    const [q] = await run(...put("quotes", { ...quote, customer_ssn: null, created_by: CLERK }));
    await run(...put("quote_items", { quote_id: q.id, ...item, sort_order: 0 }));
    const { id } = await twice("save_machine_quote", { id: null, quote, items: [item] });
    await equal();
    await run("UPDATE public.quotes SET memo = '고침', customer_ssn = NULL WHERE id = $1", [q.id]);
    await run("DELETE FROM public.quote_items WHERE quote_id = $1", [q.id]);
    for (const n of [0, 1]) await run(...put("quote_items", { quote_id: q.id, ...item, sort_order: n }));
    await call("save_machine_quote", { id, quote: { ...quote, memo: "고침" }, items: [item, item] });
    await equal();
    expect(await nothing(() => call("save_machine_quote", { id, quote, items: [{ ...item, product_id: NO }] }))).toContain("foreign key");
    expect(await nothing(() => call("save_machine_quote", { id, quote, items: [item] }, STAFF))).toContain("고칠 권한이 없어요");
  });
  it("조달 주문", async () => {
    const order = { customer_id: CUST, customer_name: "고객가", customer_phone: null, branch: "장흥", order_date: "2026-04-10", requester: null, status: "주문접수", notes: null };
    const item = { part_code: "AAA-1", part_name: "부품가", quantity: 2, unit_price: null, notes: null };
    const [o] = await run(...put("part_orders", order)); await run(...put("part_order_items", { order_id: o.id, ...item }));
    const { id } = await twice("save_part_order", { id: null, order, items: [item] });
    await equal();
    expect(await nothing(() => call("save_part_order", { id, order, items: [{ ...item, part_name: null }] }))).toContain("null value");
  });
  it("빼놓은 부품, 입금 약속 미루기, 수리 템플릿", async () => {
    const hold = { branch: "장흥", purpose: "수리", customer_id: CUST, customer_name: "고객가", assignee: null, spot: null, photo_paths: ["holds/a.jpg"] };
    const item = { part_code: "AAA-1", part_name: "부품가", quantity: 1 };
    const [h] = await run(...put("part_holds", hold)); await run(...put("part_hold_items", { hold_id: h.id, ...item }));
    await twice("save_part_hold", { ...hold, items: [item] });
    expect(await nothing(() => call("save_part_hold", { ...hold, items: [{ ...item, quantity: 0 }] }))).toContain("check constraint");

    await run("UPDATE public.receivable_promises SET status = 'moved' WHERE id = $1", [PROMISE]);
    await run(...put("receivable_promises", { customer_id: CUST, promised_on: "2026-05-20", amount: 60000, note: "전화함 · 05-01에서 미룸" }));
    expect(await nothing(() => call("move_promise", { id: PROMISE, to: "2026-05-20", amount: null }))).toContain("null value");
    await twice("move_promise", { id: PROMISE, to: "2026-05-20", amount: 60000 });
    expect(await nothing(() => call("move_promise", { id: PROMISE, to: "2026-05-21", amount: 60000 }))).toContain("이미 미뤘거나");

    const template = { template_name: "오일 교환", description: "봄", machine_types: ["트랙터"], models: ["YT490"], category: null };
    await run("UPDATE public.repair_templates SET description = '봄', machine_types = '{트랙터}', models = '{YT490}', updated_at = now() WHERE id = $1", [TPL]);
    await run("DELETE FROM public.repair_template_items WHERE template_id = $1", [TPL]);
    await run(...put("repair_template_items", { template_id: TPL, part_id: PART_A, quantity: 3, notes: null }));
    await twice("save_repair_template", { id: TPL, template, items: [{ part_id: PART_A, quantity: 3, notes: null }] });
    expect(await nothing(() => call("save_repair_template", { id: TPL, template, items: [{ part_id: NO, quantity: 1 }] }))).toContain("foreign key");
    await equal();
  });
  it("중고 입고: 기계와 전 주인", async () => {
    const machine = { model_name: "YT470", serial_number: "U-1", manufacturer: "얀마", classification: "농업용트랙터", entry_date: "2026-04-10", purchase_price: 1000, notes: null, storage_location: "장흥 얀마" };
    const [m] = await run(...put("machines", { ...machine, machine_type: "중고기계", status: "재고중" }));
    await run("UPDATE public.used_listings SET prev_owner_name = '고객나', prev_owner_phone = NULL WHERE machine_id = $1", [m.id]);
    await twice("add_used_machine", { machine, prev_owner_name: "고객나", prev_owner_phone: null });
    await equal();
    expect(await nothing(() => call("add_used_machine", { machine }))).toContain("duplicate key");
  });
  it("50시간 출장: 방문 건과 기록, 두 번 잡히지 않는다", async () => {
    const visit = { status: "대기", category: "50시간 A/S", branch: "장흥", priority: "한가할 때", customer_name: "고객가", customer_id: CUST, detail: "50시간 A/S", machine: "트랙터", model: "YT490" };
    const [v] = await run(...put("onsite_visits", { ...visit, created_by: CLERK, updated_by: CLERK }));
    await run(...put("machine_50h_services", { machine_id: M1, onsite_visit_id: v.id }));
    expect((await twice("book_first_service", { machine_id: M1, visit })).visit).toMatchObject({ customer_name: "고객가", status: "대기" });
    await equal();
    expect(await nothing(() => call("book_first_service", { machine_id: M1, visit }))).toContain("already_booked");
    expect(await nothing(() => call("book_first_service", { machine_id: M1, visit }, STAFF))).toMatch(/row-level|already/);
  });
  it("역할 바꾸기: 관리자만, 내 관리자 역할은 못 내린다", async () => {
    await run("DELETE FROM public.user_roles WHERE user_id = $1", [GUEST], ADMIN);
    await run(...put("user_roles", { user_id: GUEST, role: "employee" }), ADMIN);
    for (const k of ["view_parts", "view_repairs"]) await run(...put("employee_permissions", { employee_id: GUEST, permission_key: k, is_allowed: false }), ADMIN);
    const set = (who: string, u: string, r: string) => now.as(who, "SELECT public.set_user_role($1, $2, $3)", [u, r, ["view_parts", "view_repairs"]]);
    await set(ADMIN, GUEST, "employee"); await set(ADMIN, GUEST, "employee");
    await equal();
    expect(await nothing(() => set(CLERK, GUEST, "admin"))).toContain("관리자만");
    expect(await nothing(() => set(ADMIN, ADMIN, "employee"))).toContain("스스로 내릴 수 없어요");
    // 전에는: 옛 역할을 지운 뒤 넣기가 거절되면 관리자 역할이 사라졌다
    await run("DELETE FROM public.user_roles WHERE user_id = $1", [ADMIN], ADMIN);
    expect(await old.refused(() => run(...put("user_roles", { user_id: ADMIN, role: "employee" }), ADMIN))).toContain("row-level security");
  });
  it("30일 지난 열쇠는 다음 저장 때 지워지고, 로그인 안 한 사람은 못 부른다", async () => {
    await now.exec(`UPDATE save_keys SET created_at = now() - interval '31 days'`);
    await call("adjust_stock", { client_key: crypto.randomUUID(), id: uid(312), seen: 7, quantity: 8 });
    expect(await now.q("SELECT kind FROM save_keys")).toEqual([{ kind: "stock" }]);
    expect(await now.refused(() => now.as(null as unknown as string, "SELECT public.adjust_stock('{}')", [], "anon"))).toContain("permission denied");
    expect(await nothing(() => call("save_part_order", { client_key: crypto.randomUUID(), order: {}, items: [] }, GUEST).catch((e) => { throw e; }))).toBeTruthy();
  });
});
