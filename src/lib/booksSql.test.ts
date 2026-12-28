/** 0145: 장부 숫자 바로잡기 — 현장 손님, 구매자 잇기, 보험수리 청구, 반품 부가세, 단가 기준, 마감 잠금. 자료는 모두 꾸며 낸 것 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GUEST, hasFullDb, openFullDb, STAFF, uid, type FullDb, type Row } from "@/test/fullDb";

const [CUST, CUST2, HEAD, MEMBER] = [uid(101), uid(102), uid(103), uid(104)];
const num = (v: unknown) => Number(v ?? 0);

async function setup() {
  const db = await openFullDb();
  await db.exec(`
    INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-03-01') ON CONFLICT (id) DO UPDATE SET switch_date = excluded.switch_date;
    INSERT INTO customers (id, name, phone, tax_type) VALUES
      ('${CUST}', '고객가', '010-0000-0001', '과세'), ('${CUST2}', '고객나', '010-0000-0002', '영세'),
      ('${HEAD}', '고객다', '010-0000-0003', '과세'), ('${MEMBER}', '고객라', '010-0000-0004', '과세');
    INSERT INTO inventory (branch, part_code, part_name, quantity, purchase_price, sales_price) VALUES
      ('장흥', 'AAA-1', '부품가', 10, 10000, 15000), ('강진', 'AAA-1', '부품가', 5, 10000, 15000), ('장흥', 'BBB-1', '부품나', 10, 5000, 9000);`);
  await db.grant(CLERK, "manage_part_sales", "view_part_sales", "manage_receivables", "view_finance", "add_machines", "edit_machines", "manage_insurance", "view_insurance",
    "manage_purchases", "view_purchases", "view_accounting", "manage_repairs", "edit_repairs", "view_repairs", "edit_customers", "manage_bank", "view_bank");
  const one = async (sql: string, p: unknown[] = []) => (await db.q(sql, p))[0];
  const call = async (user: string, fn: string, p: unknown) => (await db.as(user, `SELECT ${fn}($1) AS r`, [p]))[0].r;
  const lines = (origin: string, id: string) => db.q(`SELECT l.kind, l.item_name, l.total_amount::int AS t, l.paid_amount::int AS p, c.name, c.account_kind, l.entry_date::text AS d
      FROM ledger_entries l JOIN customers c ON c.id = l.customer_id WHERE l.origin_type = $1 AND l.origin_id = $2 ORDER BY l.source_key`, [origin, id]);
  const balance = async (id: string) => num((await one("SELECT coalesce(sum(amount - paid_amount), 0) AS b FROM finance_records WHERE customer_id = $1 AND source_type = 'ledger'", [id])).b);
  const walkin = async (branch = "장흥") => (await one("SELECT id FROM customers WHERE account_kind = 'walkin' AND account_branch = $1", [branch]))?.id as string | undefined;
  const vat = async (from = "2026-03-01", to = "2026-12-31") => {
    const r = (await db.as(CLERK, "SELECT vat_summary($1, $2) AS r", [from, to]))[0].r as Record<string, Row[]>;
    const s = (rows: Row[], k: string) => rows.reduce((a, x) => a + num(x[k]), 0);
    return { sales: s(r.sales, "total"), salesVat: s(r.sales, "vat"), purchases: r.purchases, expenses: r.expenses, customers: r.customers as unknown as Record<string, number> };
  };
  const close = (d: string | null) => db.exec(`UPDATE ledger_settings SET closed_through = ${d ? `'${d}'` : "NULL"}, closed_at = ${d ? "now()" : "NULL"} WHERE id = 1`);
  const stock = async (branch: string, code: string) => num((await one("SELECT quantity FROM inventory WHERE branch = $1 AND part_code = $2", [branch, code])).quantity);
  const machine = async (n: number, model: string, extra = "") => {
    await db.exec(`INSERT INTO machines (id, model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price)
      VALUES ('${uid(n)}', '${model}', 'S-${n}', '얀마', '농업용트랙터', '새기계', '재고중', '2026-03-02', 5000000); ${extra}`);
    return uid(n);
  };
  return { db, one, call, lines, balance, walkin, vat, close, stock, machine };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

const partSale = (x: Partial<Record<string, unknown>> = {}) => ({ sale_date: "2026-04-10", branch: "장흥", payment_mode: "paid", payment_method: "카드", buyer_name: "지나가던 분", ...x });
const ITEM = [{ part_code: "AAA-1", part_name: "부품가", quantity: 2, unit_price: 11000 }];
const sell = (user: string, c: Ctx, s = partSale()) => c.db.as(user, "SELECT create_part_sale($1, $2) AS id", [s, JSON.stringify(ITEM)]).then((r) => r[0].id as string);

describe.skipIf(!hasFullDb)("0145 고객 없는 부품 판매", () => {
  let c: Ctx, id: string;
  beforeAll(async () => { c = await setup(); }, 60_000);
  afterAll(() => c?.db.close());

  it("지점 현장 손님 계정에 매출과 받은 돈이 같이 올라가 잔액은 0원", async () => {
    id = await sell(CLERK, c);
    expect(await c.lines("part_sale", id)).toEqual([expect.objectContaining({ kind: "sale", t: 22000, account_kind: "walkin", name: "현장 손님 (장흥)" })]);
    const w = (await c.walkin())!;
    expect(await c.balance(w)).toBe(0);
    expect(await c.vat()).toMatchObject({ sales: 22000, salesVat: 2000 });
    expect((await c.one("SELECT count(*)::int n FROM finance_payments WHERE origin_id = $1", [id])).n).toBe(1);
    // 부가세 집계의 고객 수에는 안 세고, 세무사 자료에는 카드로 받은 돈으로 나간다
    expect(Object.values((await c.vat()).customers).reduce((a, b) => a + b, 0)).toBe(4);
    const ex = (await c.db.as(CLERK, "SELECT accounting_export('2026-04-01', '2026-04-30') AS r"))[0].r;
    expect(ex.receipts).toEqual([expect.objectContaining({ customer: "현장 손님 (장흥)", method: "카드", amount: 22000 })]);
  });

  it("현장 손님 계정은 직원·관리자 누구에게도 고객으로 안 보이고 지우거나 바꿀 수 없다", async () => {
    const w = (await c.walkin())!;
    for (const u of [ADMIN, CLERK, STAFF]) expect(await c.db.as(u, "SELECT id FROM customers WHERE id = $1", [w])).toEqual([]);
    expect(await c.db.as(CLERK, "SELECT * FROM global_search('현장 손님')").catch(() => [])).toEqual([]);
    expect(await c.db.refused(() => c.db.q("DELETE FROM customers WHERE id = $1", [w]))).toContain("지우거나 합칠 수 없어요");
    expect(await c.db.refused(() => c.db.q("UPDATE customers SET name = '바꿈' WHERE id = $1", [w]))).toContain("바꿀 수 없어요");
    for (const [a, b] of [[w, CUST], [CUST, w]]) expect(await c.db.refused(() => c.db.as(ADMIN, "SELECT merge_customers_named($1)", [{ src: a, dst: b, name: "합침" }]))).toContain("현장 손님");
    expect(await c.db.refused(() => c.db.q("INSERT INTO customers (name, phone, account_kind, account_branch) VALUES ('가짜', '', 'walkin', '강진')"))).toContain("앱이 만들어요");
    expect(await c.db.refused(() => c.db.as(CLERK, "SELECT _walkin_customer('장흥')"))).toContain("permission denied");
    const pay = (await c.one("SELECT id FROM finance_payments WHERE origin_id = $1", [id])).id;
    expect(await c.db.refused(() => c.db.as(CLERK, "SELECT delete_customer_payment($1)", [pay]))).toContain("그 자리에 받은 돈");
  });

  it("외상은 여전히 고객이 있어야 하고, 전환일 전 판매는 장부에 안 올린다", async () => {
    expect(await c.db.refused(() => sell(CLERK, c, partSale({ payment_mode: "unpaid" })))).toContain("등록된 고객");
    const old = await sell(CLERK, c, partSale({ sale_date: "2026-02-10" }));
    expect(await c.lines("part_sale", old)).toEqual([]);
    expect((await c.one("SELECT walkin FROM part_sales WHERE id = $1", [old])).walkin).toBe(false);
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id: old, to: "walkin" }))).toContain("전환일");
  });

  it("나중에 고객을 이으면 판매와 받은 돈이 같이 옮겨 가고, 되돌리면 처음과 같다", async () => {
    const w = (await c.walkin())!;
    expect(await c.db.refused(() => c.call(STAFF, "assign_sale_buyer", { kind: "part_sale", id, customer_id: CUST }))).toContain("권한");
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, customer_id: w }))).toContain("고객에서 골라");
    const dry = await c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, customer_id: CUST, dry: true });
    expect(dry).toMatchObject({ dry: true, customer: "고객가", before: 0, after: 0, posted: true });
    expect((await c.one("SELECT customer_id FROM part_sales WHERE id = $1", [id])).customer_id).toBeNull();
    const r = await c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, customer_id: CUST });
    expect((await c.lines("part_sale", id))[0]).toMatchObject({ name: "고객가", t: 22000 });
    expect([await c.balance(CUST), await c.balance(w)]).toEqual([0, 0]);
    expect((await c.one("SELECT f.customer_id FROM finance_payments p JOIN finance_records f ON f.id = p.finance_id WHERE p.origin_id = $1", [id])).customer_id).toBe(CUST);
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, customer_id: CUST }))).toContain("이미 고객이");
    await c.db.as(CLERK, "SELECT undo_ledger_move($1)", [r.move_id]);
    expect((await c.one("SELECT customer_id, walkin FROM part_sales WHERE id = $1", [id]))).toEqual({ customer_id: null, walkin: true });
    expect((await c.lines("part_sale", id))[0]).toMatchObject({ account_kind: "walkin" });
    expect([await c.balance(CUST), await c.balance(w)]).toEqual([0, 0]);
  });

  it("미수 함께인 고객을 이으면 대표 장부에 올라가고 되돌아온다", async () => {
    await c.db.as(CLERK, "SELECT set_customer_bill_to($1, $2)", [MEMBER, HEAD]);
    const r = await c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, customer_id: MEMBER });
    expect((await c.lines("part_sale", id))[0]).toMatchObject({ name: "고객다" });
    expect([await c.balance(HEAD), await c.balance(MEMBER)]).toEqual([0, 0]);
    await c.db.as(CLERK, "SELECT undo_ledger_move($1)", [r.move_id]);
    expect(await c.one("SELECT customer_id, walkin FROM part_sales WHERE id = $1", [id])).toEqual({ customer_id: null, walkin: true });
    expect([await c.balance(HEAD), await c.balance((await c.walkin())!)]).toEqual([0, 0]);
  });

  it("장부에서 빼기 → 장부 밖 목록 → 다시 현장 손님으로", async () => {
    await c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, to: "none" });
    expect(await c.lines("part_sale", id)).toEqual([]);
    const o = (await c.db.as(CLERK, "SELECT outside_sales('2026-04-01', '2026-04-30') AS r"))[0].r;
    expect(o.rows).toEqual([expect.objectContaining({ kind: "part_sale", id, state: "outside", amount: 22000, buyer: "지나가던 분" })]);
    const pv = (await c.db.as(CLERK, "SELECT accounting_close_preview('2026-04-30') AS r"))[0].r;
    expect(pv.checks.outside_ledger).toBe(1);
    expect(await c.db.refused(() => c.db.as(STAFF, "SELECT outside_sales()"))).toContain("권한");
    expect(await c.db.refused(() => c.db.as(GUEST, "SELECT outside_sales()"))).toContain("권한");
    await c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, to: "walkin" });
    expect(await c.balance((await c.walkin())!)).toBe(0);
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, to: "walkin" }))).toContain("이미 현장 손님");
  });

  it("마감한 달은 막고, 판매를 지우면 재고·장부가 처음으로", async () => {
    await c.close("2026-04-30");
    expect(await c.db.refused(() => sell(CLERK, c))).toContain("[accounting_closed]");
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, customer_id: CUST }))).toContain("[accounting_closed]");
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "part_sale", id, to: "none" }))).toContain("[accounting_closed]");
    await c.close(null);
    const before = await c.stock("장흥", "AAA-1");
    await c.db.as(CLERK, "DELETE FROM part_sales WHERE id = $1", [id]);
    expect(await c.stock("장흥", "AAA-1")).toBe(before + 2);
    expect(await c.balance((await c.walkin())!)).toBe(0);
    expect((await c.one("SELECT count(*)::int n FROM ledger_entries WHERE book = 'app'")).n).toBe(0);
  });
});

describe.skipIf(!hasFullDb)("0145 구매자를 모르는 기계 판매", () => {
  let c: Ctx;
  const sale = (id: string, x: Record<string, unknown> = {}) => ({ machine_id: id, buyer: { mode: "unknown", name: "이름 모름" }, sale_price: 11_000_000, sale_date: "2026-04-10", ...x });
  const TRADE = { mode: "new", model_name: "YR4D", serial_number: "T-1", manufacturer: "얀마", price: 3_300_000, classification: "이앙기" };
  beforeAll(async () => { c = await setup(); }, 60_000);
  afterAll(() => c?.db.close());

  it("예전 화면(walkin 없이)은 전처럼 장부 밖에 남고 목록에 뜬다", async () => {
    const m = await c.machine(201, "YT490A");
    const r = await c.call(CLERK, "sell_machine", sale(m));
    expect(await c.lines("machine", r.sale_history_id)).toEqual([]);
    const o = (await c.db.as(CLERK, "SELECT outside_sales() AS r"))[0].r.rows;
    expect(o).toEqual([expect.objectContaining({ kind: "machine", id: r.sale_history_id, state: "outside", amount: 11_000_000, machine_id: m })]);
    // 있던 것을 현장 손님으로 넣기 (대표가 고른다)
    await c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, to: "walkin", branch: "강진", method: "계좌이체" });
    const w = (await c.walkin("강진"))!;
    expect(await c.lines("machine", r.sale_history_id)).toEqual([
      expect.objectContaining({ kind: "sale", t: 11_000_000, name: "현장 손님 (강진)" }), expect.objectContaining({ kind: "payment", p: 11_000_000, item_name: "입금(계좌이체) · 그 자리에서 받은 돈" })]);
    expect(await c.balance(w)).toBe(0);
    const ex = (await c.db.as(CLERK, "SELECT accounting_export('2026-04-01', '2026-04-30') AS r"))[0].r;
    expect(ex.receipts.map((x: Row) => [x.method, x.amount])).toEqual([["계좌이체", 11_000_000]]);
    // 잘못 넣었으면 뺀다
    await c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, to: "none" });
    expect(await c.lines("machine", r.sale_history_id)).toEqual([]);
    expect(await c.balance(w)).toBe(0);
  });

  it("중고를 받은 판매: 받은 돈 = 판매가 − 보상가, 잔액 0", async () => {
    const m = await c.machine(202, "YT5113A");
    const r = await c.call(CLERK, "sell_machine", sale(m, { trade_in: TRADE, walkin: { branch: "장흥", method: "현금" } }));
    const w = (await c.walkin())!;
    expect(await c.balance(w)).toBe(0);
    expect(await c.one("SELECT walkin_branch, onspot_paid::int AS p, onspot_method FROM machine_sales_history WHERE id = $1", [r.sale_history_id])).toEqual({ walkin_branch: "장흥", p: 7_700_000, onspot_method: "현금" });
    expect((await c.vat()).sales).toBe(11_000_000);

    // 구매자를 알게 됨 → 기계·보상 중고·받은 돈이 한꺼번에 옮겨 가고, 되돌리면 그대로
    expect(await c.db.refused(() => c.call(STAFF, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, customer_id: CUST }))).toContain("권한");
    const dry = await c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, customer_id: CUST, dry: true });
    expect(dry).toMatchObject({ dry: true, before: 0, after: 0 });
    const snap = () => c.db.q(`SELECT h.event_type, h.from_customer_id, h.to_customer_id, h.walkin_branch, h.onspot_paid, m.customer_id, u.prev_owner_customer_id, u.prev_owner_name
        FROM machine_sales_history h JOIN machines m ON m.id = h.machine_id LEFT JOIN used_listings u ON u.machine_id = m.id WHERE h.id = $1 OR h.related_machine_id = $2 ORDER BY h.event_type`, [r.sale_history_id, m]);
    const first = await snap();
    const mv = await c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, customer_id: CUST });
    expect(await c.one("SELECT customer_id FROM machines WHERE id = $1", [m])).toEqual({ customer_id: CUST });
    expect(await c.one("SELECT prev_owner_name FROM used_listings WHERE machine_id = $1", [r.trade_in_machine_id])).toEqual({ prev_owner_name: "고객가" });
    expect((await c.lines("machine", r.sale_history_id)).map((x) => x.name)).toEqual(["고객가", "고객가"]);
    expect([await c.balance(CUST), await c.balance(w)]).toEqual([0, 0]);
    expect((await c.vat()).sales).toBe(11_000_000);
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, customer_id: CUST2 }))).toContain("이미 고객이");
    await c.db.as(CLERK, "SELECT undo_ledger_move($1)", [mv.move_id]);
    expect(await snap()).toEqual(first);
    expect([await c.balance(CUST), await c.balance(w)]).toEqual([0, 0]);

    // 반납: 돈이 딱 맞아야 하고, 중고까지 돌려주면 매출·부가세 0
    const back = { machine_id: m, return_date: "2026-04-12", reason: "손님 사정", refund_method: "계좌이체", trade_ins: [{ machine_id: r.trade_in_machine_id, action: "back" }] };
    expect(await c.db.refused(() => c.call(CLERK, "cancel_machine_sale", { ...back, refund_amount: 7_000_000 }))).toContain("7,700,000원이어야");
    await c.call(CLERK, "cancel_machine_sale", { ...back, refund_amount: 7_000_000, deduction: 700_000 });
    expect(await c.balance(w)).toBe(0);
    expect((await c.vat()).sales).toBe(700_000);
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, customer_id: CUST }))).toContain("이미 반납");
  });

  it("같이 판 작업기도 한 번에, 장부 밖이던 외상 판매를 고객에게 이으면 미수가 생긴다", async () => {
    const m = await c.machine(203, "YR8D");
    await c.machine(204, "FT08", `UPDATE machines SET kind = '작업기', classification = '측조시비기', mounted_on = '${uid(203)}' WHERE id = '${uid(204)}';`);
    const r = await c.call(CLERK, "sell_machine", sale(m, { attachments: [{ machine_id: uid(204), action: "sell", price: 1_100_000 }], walkin: { branch: "장흥", method: "현금" } }));
    expect(await c.balance((await c.walkin())!)).toBe(0);
    expect(num((await c.one("SELECT onspot_paid FROM machine_sales_history WHERE id = $1", [r.sale_history_id])).onspot_paid)).toBe(12_100_000);
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, customer_id: CUST, paid: false }))).toContain("장부에서 빼기");
    await c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, to: "none" });
    const mv = await c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, customer_id: CUST, paid: false });
    expect(mv).toMatchObject({ posted: true, before: 0, after: 12_100_000 });
    expect(await c.db.q("SELECT customer_id, mounted_on FROM machines WHERE id = $1", [uid(204)])).toEqual([{ customer_id: CUST, mounted_on: m }]);
    await c.db.as(CLERK, "SELECT undo_ledger_move($1)", [mv.move_id]);
    expect(await c.balance(CUST)).toBe(0);
    expect(await c.db.q("SELECT customer_id, mounted_on FROM machines WHERE id = $1", [uid(204)])).toEqual([{ customer_id: null, mounted_on: m }]);
  });

  it("보상가가 더 크면 거절, 마감한 달 거절, 잘못 판 것 취소하면 장부도 비워진다", async () => {
    const m = await c.machine(205, "YT357");
    expect(await c.db.refused(() => c.call(CLERK, "sell_machine", sale(m, { sale_price: 1_000_000, trade_in: { ...TRADE, serial_number: "T-9" }, walkin: { branch: "장흥" } })))).toContain("보상가가 판매가보다 커서");
    const r = await c.call(CLERK, "sell_machine", sale(m, { walkin: { branch: "장흥", method: "현금" } }));
    await c.close("2026-04-30");
    expect(await c.db.refused(() => c.call(CLERK, "assign_sale_buyer", { kind: "machine", id: r.sale_history_id, customer_id: CUST }))).toContain("[accounting_closed]");
    await c.close(null);
    const before = (await c.vat()).sales;
    const x = await c.call(CLERK, "cancel_sale_mistake", { machine_id: m });
    expect((await c.vat()).sales).toBe(before - 11_000_000);
    await c.db.as(CLERK, "SELECT undo_ledger_delete($1)", [x.delete_id]);
    expect((await c.vat()).sales).toBe(before);
    expect(await c.balance((await c.walkin())!)).toBe(0);
  });

  it("장부를 통째로 다시 만들어도 같다", async () => {
    const q = "SELECT source_key, customer_id, kind, total_amount, paid_amount, item_name FROM ledger_entries WHERE book = 'app' AND origin_type <> 'slip' ORDER BY source_key";
    const a = await c.db.q(q);
    await c.db.q("SELECT _ledger_rebuild()");
    expect(await c.db.q(q)).toEqual(a);
    expect(a.length).toBeGreaterThan(5);
  });
});

describe.skipIf(!hasFullDb)("0145 보험수리 청구와 입금", () => {
  let c: Ctx, id: string;
  const NEW = uid(501);
  const row = { customer_id: CUST, insurance_company_id: uid(601), branch: "장흥", status: "수리완료", description: "앞차축 파손", estimate_amount: 1_100_000, repair_done_at: "2026-04-03" };
  const items = [{ item_type: "부품", part_code: "AAA-1", part_name: "부품가", quantity: 2, unit_price: 50_000 }, { item_type: "공임", part_name: "공임", quantity: 1, unit_price: 1_000_000 }];
  beforeAll(async () => {
    c = await setup();
    await c.db.exec(`INSERT INTO insurance_companies (id, name, phone) VALUES ('${uid(601)}', '보험사가', '02-000-0000');`);
  }, 60_000);
  afterAll(() => c?.db.close());
  const state = async () => (await c.db.as(CLERK, "SELECT insurance_billing_state($1) AS r", [id]))[0].r;

  it("건과 견적 줄이 한 번에 저장되고, 견적이 틀리면 건도 안 남는다 (두 번 눌러도 한 건)", async () => {
    expect(await c.db.refused(() => c.call(CLERK, "save_insurance_repair", { new_id: NEW, row, items: [{ item_type: "이상한것", part_name: "x", quantity: 1, unit_price: 1 }] }))).not.toBeNull();
    expect((await c.one("SELECT count(*)::int n FROM insurance_repairs")).n).toBe(0);
    id = await c.call(CLERK, "save_insurance_repair", { new_id: NEW, row, items });
    expect(await c.call(CLERK, "save_insurance_repair", { new_id: NEW, row, items })).toBe(id);
    expect((await c.one("SELECT count(*)::int n FROM insurance_repairs")).n).toBe(1);
    expect((await c.one("SELECT count(*)::int n FROM insurance_estimate_items WHERE insurance_repair_id = $1", [id])).n).toBe(2);
    expect(await c.db.refused(() => c.call(GUEST, "save_insurance_repair", { row, items }))).not.toBeNull();
  });

  it("청구하면 보험사 몫·자기부담금이 각자 장부에 한 번만 올라가고 고른 부품은 재고에서 빠진다", async () => {
    const bill = { id, billed_on: "2026-04-05", insurer_amount: 1_000_000, customer_amount: 100_000, parts: [{ branch: "장흥", part_code: "AAA-1", qty: 2 }] };
    expect(await c.db.refused(() => c.call(STAFF, "bill_insurance_repair", bill))).toContain("권한");
    expect(await c.db.refused(() => c.call(CLERK, "bill_insurance_repair", { ...bill, billed_on: "2026-02-05" }))).toContain("전환일");
    expect(await c.db.refused(() => c.call(CLERK, "bill_insurance_repair", { ...bill, parts: [{ branch: "장흥", part_code: "AAA-1", qty: 99 }] }))).toContain("재고가 10개뿐");
    expect(await c.lines("insurance", id)).toEqual([]);
    await c.call(CLERK, "bill_insurance_repair", bill);
    expect(await c.lines("insurance", id)).toEqual([
      expect.objectContaining({ name: "보험사가", t: 1_000_000, d: "2026-04-05" }), expect.objectContaining({ name: "고객가", t: 100_000 })]);
    expect(await c.stock("장흥", "AAA-1")).toBe(8);
    expect((await c.one("SELECT kind, _inv_group(kind, op) AS g FROM inventory_moves ORDER BY id DESC LIMIT 1"))).toEqual({ kind: "보험수리", g: "출고" });
    expect((await c.vat()).sales).toBe(1_100_000);
    expect(await c.one("SELECT status, claim_amount, deductible, claimed_at::text AS d FROM insurance_repairs WHERE id = $1", [id])).toEqual({ status: "청구완료", claim_amount: 1_000_000, deductible: 100_000, d: "2026-04-05" });
    expect(await c.db.refused(() => c.call(CLERK, "bill_insurance_repair", bill))).toContain("이미 청구");
  });

  it("청구한 뒤에는 지우기·금액 고치기·앞 단계로 되돌리기가 막히고, 다시 저장해도 장부 쪽 값은 그대로", async () => {
    expect(await c.db.refused(() => c.db.as(CLERK, "DELETE FROM insurance_repairs WHERE id = $1", [id]))).toContain("청구 취소");
    expect(await c.db.refused(() => c.db.as(CLERK, "UPDATE insurance_repairs SET billed_insurer_amount = 1 WHERE id = $1", [id]))).toContain("청구 취소");
    expect(await c.db.refused(() => c.db.as(CLERK, "UPDATE insurance_repairs SET status = '수리중' WHERE id = $1", [id]))).toContain("청구 취소");
    await c.call(CLERK, "save_insurance_repair", { id, row: { ...row, status: "청구완료", claim_amount: 5, paid_amount: 5, notes: "메모" }, items });
    expect(await c.one("SELECT claim_amount, paid_amount, notes FROM insurance_repairs WHERE id = $1", [id])).toEqual({ claim_amount: 1_000_000, paid_amount: null, notes: "메모" });
  });

  it("보험금이 깎여 들어오면 할인으로, 다 받으면 입금완료, 지우면 처음으로", async () => {
    expect((await state()).shares.map((s: Row) => [s.who, s.left])).toEqual([["insurer", 1_000_000], ["customer", 100_000]]);
    expect(await c.db.refused(() => c.call(STAFF, "record_insurance_payment", { id, who: "insurer", amount: 1 }))).toContain("권한");
    const p = { id, who: "insurer", amount: 950_000, discount: 50_000, method: "계좌이체", paid_date: "2026-04-20", expect_left: 1_000_000 };
    await c.call(CLERK, "record_insurance_payment", p);
    expect(await c.db.refused(() => c.call(CLERK, "record_insurance_payment", p))).toContain("[insurance_changed]");
    const ins = (await c.one("SELECT ledger_customer_id AS i FROM insurance_companies")).i as string;
    expect([await c.balance(ins), await c.balance(CUST)]).toEqual([0, 100_000]);
    expect(await c.one("SELECT status, paid_amount FROM insurance_repairs WHERE id = $1", [id])).toEqual({ status: "청구완료", paid_amount: 950_000 });
    await c.call(CLERK, "record_insurance_payment", { id, who: "customer", amount: 100_000, method: "현금", paid_date: "2026-04-21" });
    expect(await c.one("SELECT status, paid_amount, paid_at::text AS d FROM insurance_repairs WHERE id = $1", [id])).toEqual({ status: "입금완료", paid_amount: 1_050_000, d: "2026-04-21" });
    // 보험사가 낸 돈에 고객 이름표가 붙지 않는다
    expect(await c.db.q("SELECT for_customer_id FROM ledger_entries WHERE origin_type = 'payment'")).toEqual([{ for_customer_id: null }, { for_customer_id: null }, { for_customer_id: null }]);
    expect(await c.db.refused(() => c.db.as(CLERK, "SELECT unbill_insurance_repair($1)", [id]))).toContain("받은 돈을 먼저");
    for (const x of (await state()).payments as Row[]) await c.db.as(CLERK, "SELECT delete_insurance_payment($1)", [x.id]).catch(() => null);
    expect(await c.one("SELECT status, paid_amount, paid_at FROM insurance_repairs WHERE id = $1", [id])).toEqual({ status: "청구완료", paid_amount: null, paid_at: null });
    expect([await c.balance(ins), await c.balance(CUST)]).toEqual([1_000_000, 100_000]);
  });

  it("가족 함께 청구로 바꿔도 보험사가 낸 돈은 보험사 장부에 남는다", async () => {
    await c.call(CLERK, "record_insurance_payment", { id, who: "insurer", amount: 400_000, paid_date: "2026-04-22" });
    await c.db.as(CLERK, "SELECT set_customer_bill_to($1, $2)", [CUST, HEAD]);
    const ins = (await c.one("SELECT ledger_customer_id AS i FROM insurance_companies")).i as string;
    expect([await c.balance(ins), await c.balance(CUST), await c.balance(HEAD)]).toEqual([600_000, 0, 100_000]);
    await c.db.as(CLERK, "SELECT set_customer_bill_to($1, NULL)", [CUST]);
    expect([await c.balance(ins), await c.balance(CUST), await c.balance(HEAD)]).toEqual([600_000, 100_000, 0]);
    // 다 받은 건은 미수 함께를 켜고 꺼도 「입금완료」 그대로
    await c.call(CLERK, "record_insurance_payment", { id, who: "insurer", amount: 600_000, paid_date: "2026-04-22" });
    await c.call(CLERK, "record_insurance_payment", { id, who: "customer", amount: 100_000, paid_date: "2026-04-22" });
    for (const head of [HEAD, null]) {
      await c.db.as(CLERK, "SELECT set_customer_bill_to($1, $2)", [CUST, head]);
      expect([await c.balance(ins), await c.balance(CUST), await c.balance(HEAD)]).toEqual([0, 0, 0]);
      expect((await c.one("SELECT status FROM insurance_repairs WHERE id = $1", [id])).status).toBe("입금완료");
    }
    for (const x of (await state()).payments as Row[]) await c.db.as(CLERK, "SELECT delete_insurance_payment($1)", [x.id]);
  });

  it("돈을 입금 확인으로 이미 적었으면 표시만, 합치기도 따라가고, 청구 취소는 재고까지 처음으로", async () => {
    await c.call(CLERK, "record_insurance_payment", { id, already: true, paid_date: "2026-04-25" });
    expect(await c.one("SELECT status, paid_elsewhere FROM insurance_repairs WHERE id = $1", [id])).toEqual({ status: "입금완료", paid_elsewhere: true });
    expect((await c.one("SELECT count(*)::int n FROM finance_payments")).n).toBe(0);
    await c.call(CLERK, "record_insurance_payment", { id, already: false });
    await c.db.exec(`INSERT INTO customers (id, name, phone) VALUES ('${uid(109)}', '보험사가(주)', '02-1')`);
    const ins = (await c.one("SELECT ledger_customer_id AS i FROM insurance_companies")).i as string;
    await c.db.as(ADMIN, "SELECT merge_customers_named($1)", [{ src: ins, dst: uid(109), name: "보험사가(주)" }]);
    expect(await c.one("SELECT billed_insurer FROM insurance_repairs WHERE id = $1", [id])).toEqual({ billed_insurer: uid(109) });
    expect(await c.balance(uid(109))).toBe(1_000_000);
    await c.close("2026-04-30");
    expect(await c.db.refused(() => c.db.as(CLERK, "SELECT unbill_insurance_repair($1)", [id]))).toContain("[accounting_closed]");
    await c.close(null);
    await c.db.as(CLERK, "SELECT unbill_insurance_repair($1)", [id]);
    expect(await c.lines("insurance", id)).toEqual([]);
    expect(await c.stock("장흥", "AAA-1")).toBe(10);
    expect([await c.balance(uid(109)), await c.balance(CUST)]).toEqual([0, 0]);
    expect((await c.vat()).sales).toBe(0);
    await c.close("2026-04-30");
    expect(await c.db.refused(() => c.call(CLERK, "bill_insurance_repair", { id, billed_on: "2026-04-05", insurer_amount: 1 }))).toContain("[accounting_closed]");
    await c.close(null);
  });

  it("청구완료인데 장부에 없는 건은 목록에 뜨고, 까닭을 적으면 빠진다", async () => {
    await c.db.exec(`UPDATE insurance_repairs SET status = '청구완료', claimed_at = '2026-04-05', claim_amount = 1000000 WHERE id = '${id}'`);
    const rows = async () => ((await c.db.as(CLERK, "SELECT outside_sales() AS r"))[0].r.rows as Row[]).filter((x) => x.kind === "insurance");
    expect(await rows()).toEqual([expect.objectContaining({ id, amount: 1_100_000, state: "outside" })]); // 보험사 + 자기부담금
    await c.call(CLERK, "bill_insurance_repair", { id, no_ledger: "수리 이력으로 청구함" });
    expect(await rows()).toEqual([]);
    expect(await c.lines("insurance", id)).toEqual([]);
  });
});

describe.skipIf(!hasFullDb)("0145 숫자 바로잡기", () => {
  let c: Ctx;
  beforeAll(async () => { c = await setup(); }, 60_000);
  afterAll(() => c?.db.close());

  it("A-1·A-2 보상 중고까지 돌려준 반납: 매출·부가세 0, 고객 잔액 0, 환불 방법이 자료에 남는다", async () => {
    const m = await c.machine(201, "YT490A");
    const r = await c.call(CLERK, "sell_machine", { machine_id: m, buyer: { mode: "existing", customer_id: CUST }, sale_price: 11_000_000, sale_date: "2026-04-10",
      trade_in: { mode: "new", model_name: "YR4D", serial_number: "T-1", manufacturer: "얀마", price: 3_300_000, classification: "이앙기" } });
    await c.db.as(CLERK, "SELECT record_customer_payment($1)", [{ customer_id: CUST, amount: 7_700_000, method: "계좌이체", paid_date: "2026-04-11" }]);
    const back = { machine_id: m, return_date: "2026-04-12", reason: "사정", refund_amount: 7_700_000, trade_ins: [{ machine_id: r.trade_in_machine_id, action: "back" }] };
    expect(await c.db.refused(() => c.call(CLERK, "cancel_machine_sale", { ...back, refund_method: "외상" }))).toContain("환불 방법");
    await c.call(CLERK, "cancel_machine_sale", { ...back, refund_method: "계좌이체" });
    expect(await c.vat()).toMatchObject({ sales: 0, salesVat: 0 });
    expect(await c.balance(CUST)).toBe(0);
    const ex = (await c.db.as(CLERK, "SELECT accounting_export('2026-04-01', '2026-04-30') AS r"))[0].r;
    expect(ex.sales.filter((x: Row) => x.refund)).toEqual([expect.objectContaining({ refund_method: "계좌이체", total: 7_700_000 })]);
    expect(ex.receipts.filter((x: Row) => x.method === "대물").map((x: Row) => x.amount)).toEqual([3_300_000, -3_300_000]);
  });

  const buy = (x: Record<string, unknown> = {}) => c.call(CLERK, "create_purchase", { kind: "parts", vendor_name: "업체가", purchase_date: "2026-05-02", branch: "장흥", payment_method: "외상",
    vat_mode: "포함", supply_amount: 50_000, vat_amount: 5_000, items: [{ item_kind: "부품", part_code: "CCC-1", name: "부품다", quantity: 5, unit_price: 11_000, amount: 55_000 }], ...x });
  const receive = async (purchase: string) => {
    const rid = (await c.one("SELECT part_receipt_id AS r FROM purchases WHERE id = $1", [purchase])).r;
    const its = await c.db.q("SELECT id FROM part_receipt_items WHERE receipt_id = $1", [rid]);
    await c.db.as(CLERK, "SELECT receive_part_receipt($1, $2)", [rid, JSON.stringify(its)]);
  };
  const back = (purchase: string, unit: number, qty = 1) => c.call(CLERK, "create_purchase_return", { return_of: purchase, purchase_date: "2026-05-03", payment_method: "외상", items: [{ item_kind: "부품", part_code: "CCC-1", quantity: qty, unit_price: unit }] });

  it("A-3 입고 대기, A-4 반품 부가세는 원래 매입의 구분을 따른다", async () => {
    const p = await buy();
    expect((await c.db.as(CLERK, "SELECT accounting_close_preview('2026-05-31') AS r"))[0].r.checks.receipts_waiting).toBe(1);
    await receive(p);
    expect((await c.db.as(CLERK, "SELECT accounting_close_preview('2026-05-31') AS r"))[0].r.checks.receipts_waiting).toBe(0);
    const r = await back(p, 11_000);
    expect(await c.one("SELECT supply_amount::int s, vat_amount::int v, total_amount::int t, vat_mode m FROM purchases WHERE id = $1", [r])).toEqual({ s: 10_000, v: 1_000, t: 11_000, m: "포함" });
    expect(await c.one("SELECT amount::int a, vat::int v FROM expenses WHERE receipt_group::text = (SELECT expense_group FROM purchases WHERE id = $1)", [r])).toEqual({ a: -11_000, v: -1_000 });
    // 계산서를 안 받은 매입은 공제가 아니고, 받으면 반품까지 같이 공제에서 계산한다
    expect((await c.vat()).purchases.map((x) => [x.is_return, x.deduct, num(x.vat)])).toEqual([[false, false, 5000], [true, false, 1000]]);
    await c.db.exec(`UPDATE purchases SET tax_invoice = true WHERE id = '${p}'`);
    expect((await c.vat()).purchases.map((x) => [x.is_return, x.deduct, num(x.vat)]).sort()).toEqual([[false, true, 5000], [true, true, 1000]]);
  });

  it("A-4 부가세가 안 적힌 예전 매입의 반품은 부가세를 지어내지 않는다", async () => {
    const p = await buy({ vat_mode: null });
    await c.db.exec(`UPDATE purchases SET vat_amount = NULL, supply_amount = NULL, vat_mode = NULL WHERE id = '${p}'`);
    await receive(p);
    const r = await back(p, 11_000);
    expect(await c.one("SELECT supply_amount s, vat_amount v, total_amount::int t FROM purchases WHERE id = $1", [r])).toEqual({ s: null, v: null, t: 11_000 });
    await c.db.as(CLERK, "SELECT delete_purchase($1)", [r]); await c.db.exec(`DELETE FROM purchases WHERE id = '${p}'`).catch(() => null);
  });

  it("A-4 얀마 명세서(줄이 공급가) 반품은 부가세를 더해 외상에서 빠지고, 영세 매입 반품은 부가세 0", async () => {
    const p = await buy({ source: "yanmar", vendor_name: "얀마농기코리아", vat_mode: null, total_amount: 55_000, items: [{ item_kind: "부품", part_code: "CCC-1", name: "부품다", quantity: 5, unit_price: 10_000, amount: 50_000 }] });
    await receive(p);
    const r = await back(p, 10_000, 5);
    expect(await c.one("SELECT supply_amount::int s, vat_amount::int v, total_amount::int t FROM purchases WHERE id = $1", [r])).toEqual({ s: 50_000, v: 5_000, t: 55_000 });
    const z = await buy({ vat_mode: "영세", supply_amount: 55_000, vat_amount: 0 });
    await receive(z);
    expect(await c.one("SELECT supply_amount::int s, vat_amount::int v, total_amount::int t FROM purchases WHERE id = $1", [await back(z, 11_000)])).toEqual({ s: 11_000, v: 0, t: 11_000 });
  });

  it("A-5 들어오는 매입가에 기준이 붙고, 손으로 고치면 기준 모름", async () => {
    const basis = async (b = "장흥") => (await c.one("SELECT purchase_price::int p, price_basis b FROM inventory WHERE branch = $1 AND part_code = 'CCC-1'", [b]));
    expect(await basis()).toEqual({ p: 11_000, b: "공급가" }); // 마지막이 영세 매입
    const y = await buy({ source: "yanmar", vendor_name: "얀마농기코리아", vat_mode: null, doc_number: "Y-2", total_amount: 11_000, supply_amount: 10_000, vat_amount: 1_000, items: [{ item_kind: "부품", part_code: "CCC-1", name: "부품다", quantity: 1, unit_price: 10_000, amount: 10_000 }] });
    await receive(y);
    expect(await basis()).toEqual({ p: 10_000, b: "공급가" });
    const g = await buy({ purchase_date: "2026-05-05" });
    await receive(g);
    expect(await basis()).toEqual({ p: 11_000, b: "포함" });
    await c.db.as(CLERK, "SELECT transfer_parts('장흥', '강진', $1)", [JSON.stringify([{ part_code: "CCC-1", quantity: 1 }])]);
    expect(await basis("강진")).toEqual({ p: 11_000, b: "포함" });
    await c.db.as(CLERK, "SELECT set_purchase_vat_mode($1, '면세')", [g]);
    expect(await basis()).toEqual({ p: 11_000, b: "공급가" });
    await c.db.exec("UPDATE inventory SET purchase_price = 12000 WHERE branch = '장흥' AND part_code = 'CCC-1'");
    expect(await basis()).toEqual({ p: 12_000, b: null });
    await c.db.exec("UPDATE inventory SET quantity = quantity + 1 WHERE branch = '강진' AND part_code = 'CCC-1'");
    expect((await basis("강진")).b).toBe("포함");
    const led = await c.db.as(CLERK, "SELECT branch, part_code, basis FROM inventory_ledger('2026-01-01', '2027-12-31') WHERE part_code IN ('CCC-1', 'AAA-1') ORDER BY 2, 1");
    expect(led).toEqual([{ branch: "강진", part_code: "AAA-1", basis: null }, { branch: "장흥", part_code: "AAA-1", basis: null }, { branch: "강진", part_code: "CCC-1", basis: "포함" }, { branch: "장흥", part_code: "CCC-1", basis: null }]);
    const mc = await buy({ kind: "machine", items: [{ item_kind: "기계", model: "KR5500", quantity: 1, amount: 55_000, manufacturer: "대호", classification: "기타" }] });
    expect(await c.one("SELECT m.price_basis b FROM purchase_items i JOIN machines m ON m.id = i.machine_id WHERE i.purchase_id = $1", [mc])).toEqual({ b: "포함" });
  });

  it("A-8 재고 기계 수리에 쓴 부품은 출고(매출원가)가 아니라 기계로, 표시를 바꾸면 따라간다", async () => {
    const m = await c.machine(210, "YT357");
    await c.db.exec("INSERT INTO parts (id, part_number, part_name) VALUES ('" + uid(701) + "', 'BBB-1', '부품나') ON CONFLICT DO NOTHING;");
    await c.db.exec(`INSERT INTO repairs (id, machine_id, repair_date, repair_content, total_cost) VALUES ('${uid(711)}', '${m}', '2026-05-10', '상품화', 18000);
      INSERT INTO repair_parts (repair_id, part_id, quantity, unit_price, branch) VALUES ('${uid(711)}', '${uid(701)}', 2, 9000, '장흥');`);
    const led = async () => (await c.db.as(CLERK, "SELECT out_qty, out_amt::int, mach_qty, mach_amt::int, reval_amt::int, open_amt::int + in_amt::int - out_amt::int - mach_amt::int + move_amt::int + adj_amt::int + reval_amt::int - close_amt::int AS diff FROM inventory_ledger('2026-01-01', '2027-12-31') WHERE part_code = 'BBB-1'"))[0];
    expect(await led()).toEqual({ out_qty: 0, out_amt: 0, mach_qty: 2, mach_amt: 10_000, reval_amt: 0, diff: 0 });
    await c.db.exec(`UPDATE repairs SET stock_repair = false WHERE id = '${uid(711)}'`);
    expect(await led()).toMatchObject({ out_qty: 2, out_amt: 10_000, mach_qty: 0 });
    await c.db.exec(`UPDATE repairs SET stock_repair = true WHERE id = '${uid(711)}'; DELETE FROM repairs WHERE id = '${uid(711)}'`);
    expect(await led()).toMatchObject({ out_qty: 0, mach_qty: 0, mach_amt: 0, diff: 0 });
  });

  it("A-7 마감한 달의 대출 기록·얀마 정산서·조기결제 내역은 못 고친다 (메모와 마감 뒤 처음 올리는 정산서는 된다)", async () => {
    const line = (supply: number, id?: string) => ({ id, kind: "parts", label: "부품매출", supply, vat_incl: Math.round(supply * 1.1) });
    const sheet = (x: Record<string, unknown>) => c.call(CLERK, "save_yanmar_settlement", { settle_month: "2026-04-01", branch: "장흥", lines: [line(100_000)], ...x });
    const id = await sheet({});
    const early = (x: Record<string, unknown> = {}) => c.call(CLERK, "save_yanmar_early_statement", { branch: "장흥", statement_month: "2026-04-01", fee_total: 100,
      bills: [{ bill_no: "BILL-0001", amount: 1000, due_on: "2026-09-30", payments: [{ method: "현금", paid_on: "2026-04-10", amount: 1000, months: 1, rate: 0.001, fee: 1 }] }], ...x });
    await early();
    await c.db.exec(`INSERT INTO companies (id, company_name, business_number) VALUES ('${uid(801)}', '법인가(주)', '000-00-00000') ON CONFLICT DO NOTHING;`);
    const loan = await c.call(CLERK, "save_loan", { company_id: uid(801), lender: "은행가", loan_kind: "운전자금", nickname: "가", principal: 1_000_000, start_date: "2026-02-02", first_maturity: "2027-02-02", repayment_type: "일시상환", interest_day: 2, interest_cycle_months: 1, base_rate: 3, spread: 1, applied_rate: 4 });
    const loanId = (typeof loan === "string" ? loan : loan.id) as string;
    await c.call(CLERK, "add_loan_event", { loan_id: loanId, kind: "이자", event_date: "2026-04-02", amount: 3000 });
    const ev = (await c.one("SELECT id FROM loan_events WHERE kind = '이자'")).id;
    await c.close("2026-04-30");
    expect(await c.db.refused(() => c.call(CLERK, "add_loan_event", { loan_id: loanId, kind: "이자", event_date: "2026-04-03", amount: 3000 }))).toContain("[accounting_closed]");
    expect(await c.db.refused(() => c.db.as(CLERK, "SELECT delete_loan_event($1)", [ev]))).toContain("[accounting_closed]");
    await c.call(CLERK, "add_loan_event", { loan_id: loanId, kind: "이자", event_date: "2026-05-02", amount: 3000 });
    const lid = (await c.one("SELECT id FROM yanmar_settlement_lines WHERE settlement_id = $1", [id])).id;
    expect(await c.db.refused(() => sheet({ id, rev: 1, lines: [line(200_000, lid)] }))).toContain("[accounting_closed]");
    expect(await c.db.refused(() => c.db.as(CLERK, "SELECT delete_yanmar_settlement($1)", [id]))).toContain("[accounting_closed]");
    await sheet({ id, rev: 1, note: "메모", lines: [line(100_000, lid)] });
    expect(await c.db.refused(() => early({ replace: true, fee_total: 200 }))).toContain("[accounting_closed]");
    const later = await sheet({ branch: "강진" });
    await sheet({ id: later, branch: "강진", rev: 1, lines: [line(300_000, (await c.one("SELECT id FROM yanmar_settlement_lines WHERE settlement_id = $1", [later])).id)] });
    await c.close(null);
    await sheet({ id, rev: 2, lines: [line(200_000, lid)] });
  });
});

describe.skipIf(!hasFullDb)("0145 수리 거래명세서의 결제 상태 (repair_settlement)", () => {
  let c: Ctx;
  const REP = uid(721), OLD = uid(722), STOCK = uid(723), FAM = uid(724);
  const st = async (id: string, user = STAFF) => (await c.db.as(user, "SELECT repair_settlement($1) AS r", [id]))[0].r;
  beforeAll(async () => {
    c = await setup();
    const m = await c.machine(301, "YT1"), s = await c.machine(302, "YT2"), f = await c.machine(303, "YT3");
    await c.db.exec(`
      UPDATE machines SET status = '판매완료', customer_id = '${CUST}' WHERE id = '${m}';
      UPDATE machines SET status = '판매완료', customer_id = '${MEMBER}' WHERE id = '${f}';`);
    await c.db.as(CLERK, "SELECT set_customer_bill_to($1, $2)", [MEMBER, HEAD]);
    await c.db.exec(`INSERT INTO repairs (id, machine_id, repair_date, repair_content, total_cost) VALUES
      ('${REP}', '${m}', '2026-04-10', '유압 호스', 140000), ('${OLD}', '${m}', '2026-02-10', '예전 수리', 50000),
      ('${STOCK}', '${s}', '2026-04-11', '상품화', 30000), ('${FAM}', '${f}', '2026-04-12', '가족 수리', 90000);`);
  }, 60_000);
  afterAll(() => c?.db.close());

  it("외상 → 일부 입금 → 입금전표로 마저 갚음, 다른 거래의 외상과 섞여도 이 수리 것만", async () => {
    expect(await st(REP)).toEqual({ state: "posted", charged: 140000, paid: 0, discount: 0, owed: 140000 });
    await c.call(CLERK, "record_sale_payment", { origin_type: "repair", origin_id: REP, amount: 40000 });
    expect(await st(REP)).toMatchObject({ paid: 40000, owed: 100000 });
    await c.call(CLERK, "record_customer_payment", { customer_id: CUST, amount: 90000, discount: 10000, method: "현금", paid_date: "2026-04-20" });
    expect(await st(REP)).toMatchObject({ charged: 140000, paid: 40000, owed: 0 });
  });
  it("전환일 전 수리 · 재고 기계 수리 · 가족 대표에게 함께 청구하는 수리", async () => {
    expect(await st(OLD)).toEqual({ state: "before" });
    expect(await st(STOCK)).toEqual({ state: "stock" });
    expect(await st(FAM)).toMatchObject({ state: "posted", charged: 90000, owed: 90000 });
    expect(await c.balance(HEAD)).toBe(90000);
  });
  it("직원이 아니면 거절", async () => { expect(await c.db.refused(() => st(REP, GUEST))).toContain("직원만"); });
});
