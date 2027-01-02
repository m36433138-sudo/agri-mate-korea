import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { boardSummary, flowView, peopleLoad, type Overview } from "@/lib/management";
import { filterData, periodRanges, summarize, techStats, type StatsData } from "@/lib/performanceStats";
import { stockTotals, stockView, type StockRow } from "@/lib/saleProfit";
import { vendorBalance } from "@/lib/purchases";
import { outstandingOf } from "@/types/workspace";
import { isYanmarHq } from "@/lib/partReceipts";
import { todayKst } from "@/lib/kstDate";
import { addDays } from "@/lib/due";
import { isKrHoliday } from "@/lib/krHolidays";

/** 경영 현황의 숫자가 이미 있는 화면의 셈과 똑같은지 견준다 (0142) */
const today = todayKst(), plus = (n: number) => addDays(today, n);
const [ty, tm, td] = today.split("-").map(Number);
const at = (monthsAgo: number, day: number) => { const d = new Date(Date.UTC(ty, tm - 1 - monthsAgo, 1)); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), Math.min(day, last))).toISOString().slice(0, 10); };
const ALL = ["view_management", "view_stats", "view_receivables", "view_purchases", "view_accounting", "view_bank", "view_expenses", "view_operations", "view_onsite"];

describe.skipIf(!hasFullDb)("경영 현황 (0142)", () => {
  let db: FullDb;
  const view = async (u: string) => (await db.as(u, "SELECT management_overview() o"))[0].o as Overview;

  beforeAll(async () => {
    db = await openFullDb();
    await db.q("DELETE FROM ledger_settings");
    await db.q("INSERT INTO ledger_settings (id, switch_date) VALUES (1, $1)", [at(3, 1)]);
    await db.exec(`INSERT INTO customers (id, name, phone) VALUES ('${uid(11)}', '고객가', ''), ('${uid(12)}', '고객나', ''), ('${uid(13)}', '고객다', '')`);
    const M = (id: number, type: string, status: string, x: Row = {}) => db.q("INSERT INTO machines (id, model_name, serial_number, classification, machine_type, status, customer_id, sale_date, sale_price, purchase_price, entry_date, mounted_on) VALUES ($1, 'YT5113A', $2, '농업용트랙터', $3, $4, $5, $6, $7, $8, $9, $10)",
      [uid(id), `S-${id}`, type, status, x.customer ?? null, x.sold ?? null, x.price ?? null, x.cost ?? null, x.entry ?? at(4, 3), x.on ?? null]);
    await M(21, "새기계", "판매완료", { customer: uid(11), sold: at(0, 1), price: 50_000_000, cost: 40_000_000 });
    await M(22, "중고기계", "판매완료", { customer: uid(12), sold: at(1, 1), price: 12_000_000 });
    await M(23, "중고기계", "판매완료", { customer: uid(12), sold: at(12, 1), price: 9_000_000 });
    await M(24, "타사기계", "판매완료", { customer: uid(12), sold: at(0, 1), price: 1_000_000 }); // 우리 판매가 아니다
    await M(25, "중고기계", "재고중", { cost: 7_000_000 }); await M(26, "새기계", "재고중"); await M(27, "새기계", "재고중", { cost: 30_000_000, entry: at(20, 1) });
    if (td < 28) await M(28, "새기계", "판매완료", { customer: uid(13), sold: at(1, 28), price: 5_000_000 }); // 지난달이지만 오늘 날짜 뒤 → 견주지 않는다
    const R = (id: number, machine: number, on: string, total: number, tech: string, stock = false) => db.q("INSERT INTO repairs (id, machine_id, repair_date, repair_content, technician, total_cost, labor_cost, stock_repair) VALUES ($1, $2, $3, '수리', $4, $5, $5, $6)", [uid(id), uid(machine), on, tech, total, stock]);
    await R(31, 21, at(0, 1), 300_000, "직원C"); await R(32, 22, at(0, 1), 200_000, "직원B, 직원C"); await R(33, 22, at(1, 1), 150_000, "직원C"); await R(34, 25, at(0, 1), 90_000, "직원B", true); await R(35, 23, at(12, 1), 80_000, "직원B");
    const S = (id: number, on: string, total: number) => db.q("INSERT INTO part_sales (id, sale_date, branch, customer_id, subtotal, total_amount) VALUES ($1, $2, '장흥', $3, $4, $4)", [uid(id), on, uid(11), total]);
    await S(41, at(0, 1), 44_000); await S(42, at(1, 1), 22_000);
    await db.exec(`INSERT INTO onsite_visits (id, customer_name, status, technician, scheduled_on, completed_on, repair_id, no_repair_reason) VALUES
      ('${uid(51)}', '고객가', '완료', '직원C', '${at(0, 1)}', '${at(0, 1)}', '${uid(31)}', NULL), ('${uid(52)}', '고객나', '완료', '직원C', '${at(0, 1)}', '${at(0, 1)}', NULL, NULL),
      ('${uid(53)}', '고객나', '완료', '직원B', '${at(0, 1)}', NULL, NULL, '점검만 함'), ('${uid(54)}', '고객다', '대기', '직원B', '${plus(-2)}', NULL, NULL, NULL), ('${uid(55)}', '고객다', '보류', NULL, NULL, NULL, NULL, NULL)`);
    await db.exec(`INSERT INTO vendors (id, name, opening_balance) VALUES ('${uid(61)}', '부품상사바', 100000), ('${uid(62)}', '얀마농기코리아(주)', 0), ('${uid(63)}', '유류가', 0)`);
    const P = (id: number, vendor: number, total: number, method: string, due: string | null) => db.q("INSERT INTO purchases (id, vendor_id, vendor_name, kind, purchase_date, payment_method, total_amount, supply_amount, vat_amount, due_date, expense_group) VALUES ($1, $2, '업체', 'parts', $3, $4, $5, $5, 0, $6, $7)", [uid(id), uid(vendor), at(0, 1), method, total, due, uid(id + 500)]);
    await P(71, 61, 500_000, "외상", plus(10)); await P(72, 61, 70_000, "외상", plus(-3)); await P(73, 62, 9_000_000, "외상", plus(5)); await P(74, 63, 40_000, "카드", null); await P(75, 63, 60_000, "외상", null);
    await db.q("INSERT INTO vendor_payments (vendor_id, paid_date, amount, method) VALUES ($1, $2, 100000, '계좌이체')", [uid(61), at(0, 1)]);
    await db.exec(`INSERT INTO operation_rows (branch, source_tab, row_index, customer_name, machine, model, technician, status_label, entry_date, repair_done_date, is_completed) VALUES
      ('장흥', 'active', 10, '고객가', '트랙터', 'YT5113A', '직원C', '수리중', '${plus(-30).replace(/-(0?)(\d+)/g, ". $2")}', NULL, false), ('강진', 'active', 11, '고객나', '이앙기', 'YR8D', '직원B, 직원C', '입고대기중', '${plus(-3)}', NULL, false),
      ('강진', 'active', 12, '고객다', '콤바인', 'YH6115', '직원B', '부품대기', '${plus(-50)}', '${plus(-20)}', false), ('강진', 'active', 13, '고객다', '콤바인', 'YH6115', '직원B', '완료', '${plus(-50)}', NULL, true)`);
    await db.exec(`INSERT INTO inventory (part_code, part_name, branch, quantity, purchase_price) VALUES ('1A0000-00010', '필터', '장흥', 4, 5000), ('1A0000-00020', '벨트', '강진', 2, NULL)`);
    await db.grant(CLERK, ...ALL);
    await db.grant(STAFF, "view_management", "view_operations");
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("권한이 없으면 못 열고, 열어도 칸마다 그 화면 권한이 있어야 보인다", async () => {
    await db.grant(GONE, ...ALL);
    expect(await db.refused(() => view(GONE))).toContain("볼 권한");
    const s = await view(STAFF);
    expect(s.sales).toBeNull(); expect(s.stock).toEqual({ machines: null, parts: null }); expect(s.flow).toEqual([]);
    for (const k of ["receivable", "payable", "yanmar", "bank", "loans", "cards", "visits", "close", "done_by", "payroll"]) expect(s, k).not.toHaveProperty(k);
    expect(s.board).toHaveLength(3);
    const c = await view(CLERK);
    for (const k of ["receivable", "payable", "yanmar", "bank", "loans", "cards", "visits", "close", "done_by"]) expect(c, k).toHaveProperty(k);
  });

  it("매출과 사람별 끝낸 일은 실적 현황(performanceStats)과 같다", async () => {
    const o = await view(CLERK), { cur, prev } = periodRanges("이번달", new Date(ty, tm - 1, td));
    const data: StatsData = {
      repairs: (await db.q("SELECT id, repair_date::text d, technician t, CASE WHEN stock_repair THEN 0 ELSE total_cost END::int c FROM repairs")).map((r) => ({ id: r.id, date: r.d, technician: r.t, total: r.c, free: false, waived: 0, machineId: null, model: "", classification: null, customer: "", content: "", partBranches: [] })),
      onsite: (await db.q("SELECT id, technician t, coalesce(completed_on, scheduled_on)::text d, repair_id r FROM onsite_visits WHERE status = '완료'")).map((r) => ({ id: r.id, date: r.d, branch: null, technician: r.t, customer: "", machine: "", category: null, detail: "", repairId: r.r })),
      partSales: (await db.q("SELECT id, sale_date::text d, total_amount::int a FROM part_sales")).map((r) => ({ id: r.id, date: r.d, branch: null, total: r.a, buyer: "", items: 0 })),
      machineSales: (await db.q("SELECT id, sale_date::text d, sale_price::int p, machine_type t FROM machines WHERE sale_date IS NOT NULL AND (mounted_on IS NULL OR sale_price > 0)")).map((r) => ({ id: r.id, date: r.d, price: r.p, machineType: r.t, classification: null, model: "", salesperson: null, customer: "" })),
      board: [],
    };
    const pick = (x: ReturnType<typeof summarize>) => ({ repair: { n: x.repairs.count, amt: x.repairs.amount }, part: { n: x.partSales.count, amt: x.partSales.amount }, machine: { n: x.machineSales.count, amt: x.machineSales.amount } });
    const curD = filterData(data, cur, "전체", new Map());
    expect(o.sales!.cur).toEqual({ from: cur.from, to: cur.to, ...pick(summarize(curD)) });
    expect(o.sales!.prev).toEqual({ from: prev.from, to: prev.to, ...pick(summarize(filterData(data, prev, "전체", new Map()))) });
    expect(o.sales!.cur.machine).toEqual({ n: 1, amt: 50_000_000 });
    expect(o.sales!.year.machine).toEqual({ n: 1, amt: 9_000_000 });
    expect(o.sales!.months).toHaveLength(13);
    expect(o.sales!.months[12]).toEqual({ ym: today.slice(0, 7), machine: 50_000_000, repair: 500_000, part: 44_000 });
    const done = Object.fromEntries(peopleLoad(o).filter((p) => p.done).map((p) => [p.name, p.done]));
    expect(done).toEqual(Object.fromEntries(techStats(curD, [], new Map()).filter((t) => t.total).map((t) => [t.name, t.total])));
    expect(done).toEqual({ 직원B: 3, 직원C: 3 });
  });

  it("미수금은 미수금 관리와 같다", async () => {
    const o = await view(CLERK), rows = await db.q("SELECT amount::int, paid_amount::int, is_paid, due_date::text FROM finance_records WHERE record_type = 'receivable' AND NOT is_paid");
    const open = rows.filter((f) => outstandingOf(f as never) > 0);
    expect(o.receivable).toMatchObject({ total: open.reduce((s, f) => s + outstandingOf(f as never), 0), n: open.length });
    expect(o.receivable!.total).toBeGreaterThan(600_000); // 수리비 세 건이 원장에 올라가 있다
    await db.q("UPDATE finance_records SET due_date = $1 WHERE customer_id = $2 AND record_type = 'receivable'", [plus(-1), uid(12)]);
    expect((await view(CLERK)).receivable).toMatchObject({ overdue_n: 1 });
  });

  it("줄 돈은 매입 관리의 셈과 같고, 얀마 본사는 두 번 세지 않는다", async () => {
    const o = await view(CLERK);
    const vendors = await db.q("SELECT id, name, opening_balance::int, opening_date::text FROM vendors"), purchases = await db.q("SELECT id, vendor_id, purchase_date::text, payment_method, total_amount::int, is_return FROM purchases"), pays = await db.q("SELECT vendor_id, paid_date::text, amount::int FROM vendor_payments");
    const bal = vendors.map((v) => ({ v, b: vendorBalance(v as never, purchases as never, pays as never).balance })).filter((x) => x.b > 0);
    expect(o.payable!.total).toBe(bal.filter((x) => !isYanmarHq(x.v.name)).reduce((s, x) => s + x.b, 0));
    expect(o.payable!.hq).toBe(9_000_000);
    expect(o.payable).toMatchObject({ late_n: 1, late: 70_000, nodate_n: 1, nodate: 60_000 });
    expect(o.flow.filter((f) => f.kind === "vendor").map((f) => f.amt).sort()).toEqual([-500_000, -70_000]);
  });

  it("재고 금액은 손익·매출의 재고 원가, 재고 수불부 기말과 같다", async () => {
    const o = await view(ADMIN);
    const rows = (await db.as(ADMIN, "SELECT * FROM machine_stock_costs()")) as unknown as StockRow[], t = stockTotals(rows.map(stockView));
    expect(o.stock.machines).toEqual({ n: t.count, amt: t.cost, missing: t.missing, old: 1 });
    expect(t.cost).toBe(37_090_000); // 상품화 수리 9만원까지
    const led = await db.as(ADMIN, "SELECT * FROM inventory_ledger($1, $1)", [today]);
    expect(o.stock.parts).toEqual({ n: 2, amt: led.reduce((s, r) => s + Number(r.close_amt), 0), missing: 1 });
    expect(o.stock.parts!.amt).toBe(20_000);
  });

  it("통장 흐름은 약속·외상·어음·정산서·이자를 날짜대로 센다", async () => {
    await db.exec(`INSERT INTO companies (id, company_name, entity_type) VALUES ('${uid(81)}', '법인가(주)', 'corp');
      INSERT INTO bank_accounts (id, company_id, bank_name, nickname, account_number_masked, account_number_hash, opening_balance, opening_date) VALUES ('${uid(82)}', '${uid(81)}', '농협', '장흥 통장', '***-1234', 'h', 10000000, '${plus(-30)}');
      INSERT INTO receivable_promises (customer_id, promised_on, amount, made_on) VALUES ('${uid(11)}', '${plus(20)}', 5000000, '${plus(-1)}'), ('${uid(12)}', '${plus(-2)}', 300000, '${plus(-9)}');
      INSERT INTO yanmar_bills (branch, sale_month, amount, bill_no, due_on) VALUES ('장흥', '${at(2, 1)}', 8000000, '00020001', '${plus(40)}');
      INSERT INTO yanmar_settlements (id, settle_month, branch, carry_over, cash_due_on, adjustments) VALUES ('${uid(83)}', '${at(1, 1)}', '강진', 100000, '${plus(15)}', '[{"label":"과입금","amount":-50000,"side":"pay"}]');
      INSERT INTO yanmar_settlement_lines (settlement_id, line_no, kind, label, qty, supply, vat_incl, due_cash) VALUES ('${uid(83)}', 1, 'parts', '부품매출', 1, 1000000, 1100000, 1100000);
      INSERT INTO loans (id, company_id, lender, loan_kind, principal, balance, start_date, first_maturity, maturity_date, interest_day, interest_cycle_months) VALUES ('${uid(84)}', '${uid(81)}', '농협', '운전자금', 60000000, 60000000, '${at(12, 5)}', '${plus(50)}', '${plus(50)}', 5, 1);
      INSERT INTO loan_events (loan_id, kind, event_date, applied_rate) VALUES ('${uid(84)}', '금리변경', '${at(12, 5)}', 4.8);`);
    const o = await view(CLERK);
    expect(o.bank).toMatchObject({ balance: 10_000_000, n: 1 });
    expect(o.yanmar).toMatchObject({ bills: 8_000_000, cash: [{ branch: "강진", on: plus(15), amt: 1_150_000 }] });
    const interest = o.flow.filter((f) => f.kind === "interest");
    expect(interest.length).toBeGreaterThanOrEqual(1); expect(interest.every((f) => f.amt === -240_000)).toBe(true);
    const v = flowView(o.bank!.balance, o.flow, o.today);
    expect(v.maturities).toHaveLength(1);
    const in30 = interest.filter((f) => f.on <= plus(30)).length;
    expect(v.sums[0]).toEqual({ days: 30, in: 5_000_000, out: 570_000 + 1_150_000 + 240_000 * in30, end: 10_000_000 + 5_000_000 - 570_000 - 1_150_000 - 240_000 * in30 });
    expect(v.sums[1].end).toBe(v.sums[0].end - 8_000_000 - 240_000 * (interest.length - in30));
    expect(o.receivable!.promise).toMatchObject({ late_n: 1, late_amt: 300_000 });
    // 어음을 적으면 그 달 정산서 현금은 어음으로 낼 수 없는 줄만 남는다
    await db.exec(`UPDATE yanmar_settlement_lines SET due_bill = 1000000, due_bill_on = '${plus(90)}' WHERE settlement_id = '${uid(83)}'; INSERT INTO yanmar_bills (branch, sale_month, amount, bill_no, due_on) VALUES ('강진', '${at(1, 1)}', 1000000, '00020002', '${plus(90)}')`);
    expect((await view(CLERK)).yanmar!.cash).toEqual([{ branch: "강진", month: at(1, 1), on: plus(15), amt: 50_000 }]);
  });

  it("작업현황판 단계와 오래 머문 일을 판과 같은 규칙으로 가른다", async () => {
    const o = await view(CLERK), b = boardSummary(o.board!, o.today);
    expect(Object.fromEntries(b.stages.filter((s) => s.n).map((s) => [s.stage, s.n]))).toEqual({ 입고대기: 1, 수리중: 1, 출고대기: 1 });
    expect(b.stale.map((s) => [s.row.name, s.days])).toEqual([["고객가", 30], ["고객다", 20]]);
    expect(o.visits).toMatchObject({ need: 1 });
    expect(peopleLoad(o).find((p) => p.name === "직원C")).toMatchObject({ board: 2, visits: 0 });
    expect(peopleLoad(o).find((p) => p.name === "직원B")).toMatchObject({ board: 1, visits: 1 });
  });

  it("오늘 휴가는 승인된 것만 이름으로 보인다 (주말과 공휴일은 뺀다)", async () => {
    await db.exec(`INSERT INTO leave_requests (employee_id, kind, start_date, end_date, days, status)
      SELECT id, '연차', '${plus(-1)}'::date, '${plus(1)}'::date, 3, CASE name WHEN '직원C' THEN '승인' ELSE '신청' END FROM employees WHERE name IN ('직원B', '직원C')`);
    expect((await view(CLERK)).off_today).toEqual(isKrHoliday(today) || [0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay()) ? [] : ["직원C"]);
  });

  it("막힌 것은 월마감 화면과 같은 수, 원가표는 읽지 않는다", async () => {
    const o = await view(CLERK), p = (await db.as(CLERK, "SELECT accounting_close_preview($1) p", [plus(-1)]))[0].p;
    expect(o.close!.checks).toEqual(p.checks);
    for (const f of ["management_overview", "_mg_sales", "_mg_flow"]) expect((await db.q("SELECT pg_get_functiondef(oid) d FROM pg_proc WHERE proname = $1", [f]))[0].d).not.toMatch(/FROM public\.(machine_price_book|payroll_items|employee_private)/);
  });

  it("월급은 다섯 명이 넘는 달의 합계만, 관리자에게만 보인다", async () => {
    // 급여(0149)는 있지만 확정한 달이 없으면 비어 있다
    expect((await view(ADMIN)).payroll).toBeNull();
    const make = (n: number) => db.exec(`CREATE OR REPLACE FUNCTION payroll_totals(p_from date, p_to date) RETURNS TABLE (payroll_run_id uuid, company_id uuid, branch text, pay_month date, pay_date date, headcount int, gross bigint, nontax bigint, income_tax bigint, local_tax bigint, emp_insurance bigint, co_insurance bigint, other_deduct bigint, net bigint, confirmed_at timestamptz)
      LANGUAGE sql AS $$ SELECT NULL::uuid, NULL::uuid, '장흥', date_trunc('month', p_to)::date, p_to, ${n}, 10000000::bigint, 0::bigint, 0::bigint, 0::bigint, 0::bigint, 900000::bigint, 0::bigint, 0::bigint, now() $$`);
    await make(4);
    expect((await view(ADMIN)).payroll).toBeNull();
    await make(5);
    expect((await view(ADMIN)).payroll).toMatchObject({ people: 5, amt: 10_900_000 });
    expect(await view(CLERK)).not.toHaveProperty("payroll");
    await db.exec("DROP FUNCTION payroll_totals(date, date)");
  });
});
