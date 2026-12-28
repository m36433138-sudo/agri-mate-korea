/** 저장되는 전표·월 손익(0157), 장부 자산·세무사 꾸러미(0158). 이름과 금액은 모두 꾸민 것 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { bankVouchers, joinVouchers, normalizeFlow, splitAdvanceReceipts, withBankAccounts } from "@/lib/bankVouchers";
import { accountTotals, buildVouchers, normalizeExport, resolveAccounts, summarizeVouchers, type Voucher } from "@/lib/douzoneExport";
import { ALL_ACCOUNTS, glKey } from "@/lib/glAccounts";

const [A, B, C1, C2, V1, ACC, ACC2, M1, M2, M3, CARD] = [21, 22, 101, 102, 301, 401, 402, 201, 202, 203, 501].map(uid);
const J = JSON.stringify;

describe.skipIf(!hasFullDb)("저장되는 전표와 월 손익 (0157·0158)", () => {
  let db: FullDb, n = 700;
  const one = async (sql: string, p: unknown[] = []) => (await db.q(sql, p))[0];
  const call = async (who: string, fn: string, ...a: unknown[]) => (await db.as(who, `SELECT public.${fn}(${a.map((_, i) => `$${i + 1}`).join(", ")}) r`, a.map((x) => (x !== null && typeof x === "object" ? J(x) : x))))[0].r;
  const rebuild = (all = false) => call(CLERK, "gl_rebuild", 0, all) as Promise<Row>;
  const slip = (customer: string, lines: Row[], on: string, extra: Row = {}) => call(ADMIN, "post_ledger_slip", { customer_id: customer, entry_date: on, branch: "장흥", method: "현금", lines, ...extra });
  const tx = async (dir: "in" | "out", amount: number, on: string, party: string, acc = ACC) => {
    const id = uid(++n);
    await db.exec(`SELECT set_config('app.bank_ingest', 'on', false);
      INSERT INTO bank_transactions (id, bank_account_id, direction, amount, occurred_at, tx_date, counterparty, source, tx_fingerprint) VALUES ('${id}', '${acc}', '${dir}', ${amount}, '${on} 10:00+09', '${on}', '${party}', 'excel', 'f${id}');`);
    let dep: string | null = null;
    if (dir === "in") {
      dep = uid(++n);
      await db.exec(`INSERT INTO bank_deposits (id, source, bank, depositor_name, amount, deposited_at, raw_text, dedupe_key, bank_account_id, bank_transaction_id) VALUES ('${dep}', 'excel', '농협', '${party}', ${amount}, '${on} 10:00+09', '입금', 'd${dep}', '${acc}', '${id}');`);
    }
    await db.exec("SELECT set_config('app.bank_ingest', '', false);");
    return { id, dep };
  };
  const mix = (id: string, rows: Row[]) => call(ADMIN, "approve_bank_outflow_mix", { tx_id: id, rows, force: true });
  const settle = (dep: string | null, rows: Row[]) => call(ADMIN, "settle_bank_deposit", { deposit_id: dep, rows, force: true });
  const accounts = withBankAccounts(resolveAccounts([]), []);
  /** 지금 「세무사 자료」 화면이 만드는 전표 */
  const screen = async (from: string, to: string, who = ADMIN): Promise<Voucher[]> => {
    const { data, used } = splitAdvanceReceipts(normalizeExport(await call(who, "accounting_export", from, to)));
    return joinVouchers(buildVouchers(data, accounts), bankVouchers(normalizeFlow(await call(who, "bank_flow_export", from, to)), used, accounts));
  };
  const flat = (d: string, source: string, lines: Row[], flags: string[], total: unknown) => `${d} ${source} ${lines.map((l) => `${glKey(l.k ?? l.key)}${(l.s ?? (l.side === "차변" ? "D" : "C"))}${l.a ?? l.amount}`).sort().join(" ")} [${[...flags].sort()}] ${total ?? "-"}`;
  const list = async (p: Row, who = ADMIN) => (await call(who, "gl_list", { limit: 20000, ...p })) as Row;
  const signed = (rows: Row[]) => { const m: Record<string, number> = {}; for (const r of rows) for (const l of r.lines as Row[]) m[l.k] = (m[l.k] ?? 0) + (l.s === "D" ? l.a : -l.a); return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 0).sort()); };

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_accounting", "manage_purchases", "view_bank", "manage_bank");
    await db.grant(STAFF, "view_stats", "manage_purchases");
    await db.exec(`INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-07-01') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-07-01';
      UPDATE employees SET branch = '장흥';
      INSERT INTO companies (id, company_name, business_number, sort_order, entity_type) VALUES ('${A}', '법인가(주)', '123-81-00012', 1, 'corp'), ('${B}', '법인나(주)', '123-81-00020', 2, 'corp');
      INSERT INTO customers (id, name, phone, branch, tax_type) VALUES ('${C1}', '고객가', '010-0000-0101', '장흥', '과세'), ('${C2}', '고객나', '010-0000-0102', '강진', '영세');
      INSERT INTO vendors (id, name) VALUES ('${V1}', '부품상사바');
      INSERT INTO company_cards (id, name, issuer, last4, company_id) VALUES ('${CARD}', '법인카드1', '카드사', '0000', '${A}');
      INSERT INTO bank_accounts (id, company_id, branch, nickname, bank_code, bank_name, account_number_masked, account_number_hash, opening_balance, opening_date) VALUES
        ('${ACC}', '${A}', '장흥', '장흥 통장', '0011', '농협은행', '000-****-0001', 'h1', 0, '2026-01-01'), ('${ACC2}', '${B}', '강진', '강진 통장', '0011', '농협은행', '000-****-0002', 'h2', 0, '2026-01-01');
      INSERT INTO machines (id, model_name, manufacturer, serial_number, machine_type, entry_date, status, purchase_price, salesperson) VALUES
        ('${M1}', 'YT490', '얀마', 'S-1', '새기계', '2026-06-01', '재고중', 40000000, '직원B'), ('${M2}', 'VP60', '얀마', 'S-2', '중고기계', '2026-06-01', '재고중', NULL, '직원B'), ('${M3}', 'YH470', '얀마', 'S-3', '새기계', '2026-06-01', '재고중', 30000000, '직원B');
      INSERT INTO inventory (id, part_code, part_name, branch, quantity, purchase_price, sales_price) VALUES ('${uid(351)}', 'AAA-1', '볼트', '장흥', 100, 1000, 2200), ('${uid(352)}', 'BBB-1', '벨트', '장흥', 10, 0, 5500);
      INSERT INTO payroll_viewers (user_id, level) VALUES ('${ADMIN}', 'owner');
      -- 천년경영 줄(시작일 전)
      INSERT INTO ledger_entries (book, legacy_customer_code, customer_id, entry_date, kind, item_name, quantity, unit_price, supply_amount, vat_amount, total_amount, paid_amount, source_key) VALUES
        ('new', 'V1', '${C1}', '2026-06-10', 'sale', '예취날', 1, 1100000, 1000000, 100000, 1100000, 0, 'b2-1'), ('new', 'V1', '${C1}', '2026-06-10', 'sale', '공임', 1, 220000, 200000, 20000, 220000, 0, 'b2-2'),
        ('new', 'V1', '${C1}', '2026-06-20', 'payment', '입금(현금)', NULL, 0, 0, 0, 0, 500000, 'b2-3');`);
    await call(ADMIN, "save_company_rules", { rows: ["부품 판매", "수리", "기계 판매", "매입", "지출", "재고"].flatMap((scope) => [{ scope, branch: "장흥", company_id: A }, { scope, branch: "강진", company_id: B }]) });
    // 7월: 과세 부품+공임, 영세 부품, 반납(−), 기계 판매 셋(원가표 / 매입가 / 모름), 매입·반품, 지출, 거래처 출금, 통장
    await slip(C1, [{ name: "부품가", qty: 10, unit_price: 11_000, part_code: "AAA-1" }, { name: "공임", qty: 1, unit_price: 55_000 }], "2026-07-05", { paid: 65_000 });
    await slip(C2, [{ name: "부품나", qty: 2, unit_price: 50_000 }], "2026-07-06");
    await slip(C1, [{ name: "반품", qty: -1, unit_price: 11_000 }], "2026-07-07", { refund: 11_000 });
    const sell = (m: string, price: number, on: string, costs?: Row) => call(ADMIN, "sell_machine", { machine_id: m, buyer: { mode: "existing", customer_id: C2 }, sale_price: price, sale_date: on, ...(costs ? { costs } : {}) });
    await sell(M1, 50_000_000, "2026-07-10", { purchase_cost: 41_000_000 }); await sell(M2, 5_000_000, "2026-07-11"); await sell(M3, 33_000_000, "2026-08-11");
    await db.exec(`INSERT INTO purchases (id, purchase_date, vendor_id, vendor_name, kind, source, branch, supply_amount, vat_amount, total_amount, payment_method, tax_invoice, is_return) VALUES
        ('${uid(601)}', '2026-07-03', '${V1}', '부품상사바', 'parts', 'manual', '장흥', 1000000, 100000, 1100000, '외상', true, false), ('${uid(602)}', '2026-07-09', '${V1}', '부품상사바', 'parts', 'manual', '장흥', 100000, 10000, 110000, '외상', true, true),
        ('${uid(603)}', '2026-08-02', '${V1}', '부품상사바', 'parts', 'manual', '강진', 300000, NULL, 300000, '카드', false, false);
      INSERT INTO expenses (id, expense_date, vendor, category, description, amount, vat, payment_method, branch, card_id) VALUES ('${uid(611)}', '2026-07-08', '식당가', '접대', '식사', 110000, 10000, '법인카드', '장흥', '${CARD}'),
        ('${uid(612)}', '2026-07-09', '문구가', '소모품', '종이', 22000, 2000, '현금', '강진', NULL), ('${uid(613)}', '2026-07-12', '가게가', '기타', '환불', -5500, -500, NULL, NULL, NULL);
      INSERT INTO vendor_payments (id, vendor_id, paid_date, amount, method, bank_account_id) VALUES ('${uid(621)}', '${V1}', '2026-07-30', 500000, '계좌이체', '${ACC}');`);
    await mix((await tx("out", 110_000, "2026-07-20", "카드사")).id, [{ kind: "card_settlement", card_id: CARD, amount: 110_000 }]);
    await mix((await tx("out", 330_000, "2026-07-25", "국세청")).id, [{ kind: "tax", label: "부가세", amount: 300_000 }, { kind: "owner", note: "대표 개인", amount: 30_000 }]);
    await mix((await tx("out", 2_000_000, "2026-07-10", "직원C")).id, [{ kind: "payroll", amount: 2_000_000, period: "2026-06" }]);
    await settle((await tx("in", 1_500, "2026-07-28", "예금이자")).dep, [{ kind: "interest_income", amount: 1_500 }]);
    await settle((await tx("in", 97_000, "2026-07-29", "카드사")).dep, [{ kind: "card_payout", amount: 97_000, fee: 3_000 }]);
    await call(ADMIN, "add_customer_advance", { customer_id: C1, received_on: "2026-07-15", amount: 300_000, method: "현금", purpose: "기계 계약" });
    const adv = (await one("SELECT id FROM customer_advances LIMIT 1")).id;
    await call(ADMIN, "use_customer_advance", { advance_id: adv, amount: 100_000, on: "2026-07-16" });
    await call(ADMIN, "record_customer_payment", { customer_id: C2, amount: 90_000, discount: 10_000, method: "카드", paid_date: "2026-07-17" });
  }, 240_000);
  afterAll(async () => { await db?.close(); });

  it("전표 셈이 지금 「세무사 자료」 화면과 줄마다 같다 (천년경영 기간 포함)", async () => {
    for (const [f, t] of [["2026-06-01", "2026-06-30"], ["2026-07-01", "2026-08-31"]]) {
      const mine = (await db.q("SELECT d::text, source, flags, lines, vat FROM _gl_draft($1, $2) WHERE grp = 'trade'", [f, t])).map((r) => flat(r.d, r.source, r.lines, r.flags, r.vat && `${r.vat.code}/${r.vat.supply}/${r.vat.vat}/${r.vat.total}`)).sort();
      const theirs = (await screen(f, t)).map((v) => flat(v.date, v.source, v.lines, v.flags, v.vat && `${v.vat.code}/${v.vat.supply}/${v.vat.vat}/${v.vat.total}`)).sort();
      expect(theirs.length).toBeGreaterThan(2);
      expect(mine).toEqual(theirs);
    }
  });

  it("다시 셈하면 저장되고, 두 번 돌리면 모두 그대로. 화면들과 합계가 같다", async () => {
    const r = await rebuild();
    expect(r.added).toBeGreaterThan(20); expect(r).toMatchObject({ changed: 0, removed: 0, adjusts: 0 });
    expect(await rebuild()).toEqual({ added: 0, changed: 0, removed: 0, same: r.added, adjusts: 0 });
    expect(await call(CLERK, "gl_rebuild", 10, false)).toMatchObject({ skipped: true });
    const c = await call(ADMIN, "gl_check", "2026-07-01", "2026-08-31") as Row;
    for (const x of c.rows as Row[]) if (!x.soft) expect(x.mine, x.label).toBe(x.theirs);
    const shop = (c.rows as Row[]).find((x) => x.soft)!; expect(shop.mine).toBe(shop.theirs); expect(shop.mine).toBe(88_000_000);
    // 세무사 자료 화면의 계정별 합계와도 같다
    const totals = accountTotals(await screen("2026-07-01", "2026-08-31")); const sum = summarizeVouchers(await screen("2026-07-01", "2026-08-31"));
    const mine = await list({ from: "2026-07-01", to: "2026-08-31", group: "trade" });
    expect(mine.total).toBe(totals.reduce((s, x) => s + x.debit, 0)); expect(sum.unbalanced).toBe(0); expect(mine.n).toBe(sum.vouchers);
  });

  it("쓰는 계정은 모두 화면이 아는 이름이고, 차변 ≠ 대변은 표가 거절한다", async () => {
    const keys = (await db.q("SELECT DISTINCT x->>'k' k FROM gl_vouchers, jsonb_array_elements(lines) x")).map((r) => r.k as string);
    for (const k of keys) expect(ALL_ACCOUNTS.some((a) => a.key === glKey(k)), k).toBe(true);
    expect(await db.refused(() => db.q(`INSERT INTO gl_vouchers (key, grp, source, d, lines, hash) VALUES ('x', 'trade', '매출', '2026-07-01', '[{"k":"cash","s":"D","a":100},{"k":"bank","s":"C","a":99}]', 'h')`))).toContain("gl_vouchers_balanced");
    expect(await db.refused(() => db.q(`UPDATE gl_vouchers SET lines = '[{"k":"cash","s":"D","a":100}]'`))).toContain("gl_vouchers_balanced");
  });

  it("권한 없는 직원은 못 보고, 표에는 관리자도 직접 손대지 못한다", async () => {
    for (const q of ["gl_rebuild()", "gl_status()", "gl_list('{}')", "gl_sums('2026-07-01','2026-07-31')", "gl_check('2026-07-01','2026-07-31')", "fixed_asset_list()", "tax_package_list()", "tax_package_make('{}')", "save_fixed_asset('{}')"]) expect(await db.refused(() => db.as(STAFF, `SELECT public.${q}`)), q).toMatch(/권한/);
    for (const t of ["gl_vouchers", "gl_state", "fixed_assets", "tax_packages"]) expect(await db.refused(() => db.as(ADMIN, `SELECT * FROM public.${t}`))).toContain("permission denied");
    expect(await db.refused(() => db.as(ADMIN, "SELECT public._gl_sync(false)"))).toContain("permission denied");
  });

  it("원가: 원가표 41,000,000 + 매입가 30,000,000, 모르는 기계 한 대는 0원이 아니라 「모름」", async () => {
    const s = await call(ADMIN, "gl_sums", "2026-07-01", "2026-08-31", null, null) as Row;
    const net = (k: string) => (s.rows as Row[]).filter((r) => r.k === k).reduce((x, r) => x + r.dr - r.cr, 0);
    expect(net("cogs:machine")).toBe(71_000_000); expect(s.unknown).toMatchObject({ machines: 1, machine_price: 2, loose: 1 }); // 「부품나」는 창고 번호 없이 적었다
    expect(s.unknown.no_company.all).toBeGreaterThanOrEqual(s.unknown.no_company.n);
    expect((await call(ADMIN, "gl_sums", "2026-07-01", "2026-08-31", A, null) as Row).unknown.loose).toBe(0); expect((await call(ADMIN, "gl_sums", "2026-07-01", "2026-08-31", "none", null) as Row).unknown.loose).toBe(1); // 창고가 없어 지점도 사업자도 모른다
    expect(net("exp:접대")).toBe(110_000); // 공제 안 되는 부가세 10,000원은 비용으로 옮긴다
    // 사업자·지점으로 나눠 더하면 전체와 같다
    let sum = 0; for (const co of [A, B, "none"]) sum += ((await call(ADMIN, "gl_sums", "2026-07-01", "2026-08-31", co, null)) as Row).rows.reduce((x: number, r: Row) => x + r.dr, 0);
    expect(sum).toBe((s.rows as Row[]).reduce((x, r) => x + r.dr, 0));
    // 시작일 전 달은 그 자리에서 셈한다
    const old = await call(ADMIN, "gl_sums", "2026-06-01", "2026-06-30", null, null) as Row;
    expect((old.rows as Row[]).find((r) => r.k === "sales_goods")).toMatchObject({ cr: 1_000_000 }); expect((old.rows as Row[]).find((r) => r.k === "sales_labor")).toMatchObject({ cr: 200_000 });
  });

  it("부품 원가는 재고 수불부의 출고와 같다", async () => {
    const m = (await one("SELECT date_trunc('month', max(move_date))::date::text a, (date_trunc('month', max(move_date)) + interval '1 month - 1 day')::date::text b FROM inventory_moves"));
    const out = Number((await db.as(ADMIN, "SELECT coalesce(sum(out_amt), 0) v FROM inventory_ledger($1, $2)", [m.a, m.b]))[0].v);
    const mine = signed((await list({ from: m.a, to: m.b, source: "부품 원가" })).rows);
    expect(mine.cogs ?? 0).toBe(out); expect(out).toBeGreaterThan(0);
  });

  it("몇 사람 안 되는 급여는 급여를 보는 사람만 보고, 개인 이름은 어디에도 없다", async () => {
    const run = (await one("INSERT INTO payroll_runs (company_id, pay_month, pay_date, status) VALUES ($1, '2026-08', '2026-09-10', '확정') RETURNING id", [A])).id;
    await db.q("INSERT INTO payroll_slips (run_id, employee_id, emp_name, emp_no, branch, gross, tax_free, deducted, net) SELECT $1, id, name, '00', '장흥', 3000000, 200000, 300000, 2700000 FROM (SELECT id, name FROM employees ORDER BY id LIMIT 2) e", [run]);
    await db.q("INSERT INTO payroll_slip_lines (slip_id, item_code, seq, side, name, calc_amount, amount, tax_free_amount, manual, filled, sort) SELECT s.id, t.c, 1, t.side, t.c, t.a, t.a, 0, false, false, 1 FROM payroll_slips s, (VALUES ('itax', '공제', 100000), ('np', '공제', 200000), ('np_co', '회사부담', 200000)) t(c, side, a) WHERE s.run_id = $1", [run]);
    await rebuild();
    const mine = (await list({ from: "2026-08-01", to: "2026-08-31", source: "급여" })).rows as Row[], t = (await db.as(ADMIN, "SELECT sum(gross)::bigint g, sum(net)::bigint n FROM payroll_totals('2026-09-01', '2026-09-30')"))[0];
    expect(signed(mine)).toEqual({ "pay:wage": Number(t.g), "pay:insurance": 400_000, "bank:withholding": -200_000, "bank:insurance": -800_000, "bank:payroll": -Number(t.n) });
    const c = await list({ from: "2026-07-01", to: "2026-08-31" }, CLERK);
    expect(c.hidden).toBe(2); expect(J(c)).not.toMatch(/"급여"|5400000|직원C|2000000/);
    const s = await call(CLERK, "gl_sums", "2026-08-01", "2026-08-31", null, null) as Row;
    expect(s.rows.some((r: Row) => String(r.k).startsWith("pay:"))).toBe(false); expect(s.unknown).toMatchObject({ pay_hidden: 1, pay_months: ["2026-08"] });
    expect(J(await list({ from: "2026-07-01", to: "2026-08-31" }))).not.toMatch(/직원[A-Z]|퇴사D/);
  });

  it("원본 금액을 고치면 그 전표만 바뀌고, 지우면 없어진다", async () => {
    await db.q("UPDATE expenses SET amount = 33000, vat = 3000 WHERE id = $1", [uid(612)]);
    expect(await rebuild()).toMatchObject({ added: 0, changed: 1, removed: 0 });
    await db.q("DELETE FROM expenses WHERE id = $1", [uid(612)]);
    expect(await rebuild()).toMatchObject({ added: 0, changed: 0, removed: 1 });
  });

  it("마감한 달은 그대로 두고 달라진 만큼만 정정 전표로. 다시 열면 처음과 같다", async () => {
    const live = async () => signed(await db.q("SELECT lines FROM _gl_draft('2026-07-01', '2999-12-31')")), stored = async () => signed(await db.q("SELECT lines FROM gl_vouchers"));
    const july = () => db.q("SELECT key, d::text, company_id, lines FROM gl_vouchers WHERE kind = 'auto' AND d <= '2026-07-31' ORDER BY key");
    await call(ADMIN, "set_accounting_close", "2026-07-31", null); await rebuild();
    const before = await july(), all = await stored(); expect(before.length).toBeGreaterThan(15); expect((await one("SELECT count(*)::int c FROM gl_vouchers WHERE frozen")).c).toBe(before.length);
    // 마감한 뒤에 기계 원가를 알게 됐다
    await db.q("UPDATE machines SET purchase_price = 3500000 WHERE id = $1", [M2]);
    expect(await rebuild()).toMatchObject({ adjusts: 1 });
    expect(await july()).toEqual(before);
    let adj = await db.q("SELECT d::text, for_month::text m, lines, detail FROM gl_vouchers WHERE kind = 'adjust'");
    expect(adj).toHaveLength(1); expect(adj[0]).toMatchObject({ d: "2026-08-01", m: "2026-07-01", lines: [{ k: "cogs:machine", s: "D", a: 3_500_000 }, { k: "inventory", s: "C", a: 3_500_000 }], detail: [{ source: "기계 원가", was: 0, now: 3_500_000, why: "금액이 바뀜" }] });
    expect(await rebuild()).toMatchObject({ added: 0, changed: 0, removed: 0, adjusts: 1 });
    expect(await stored()).toEqual(await live());
    // 정정이 든 8월까지 마감하고 다시 바뀌면 9월에 차이만
    await call(ADMIN, "set_accounting_close", "2026-08-31", null); await rebuild();
    await db.q("UPDATE machines SET purchase_price = 3600000 WHERE id = $1", [M2]); await rebuild();
    adj = await db.q("SELECT d::text, lines, frozen FROM gl_vouchers WHERE kind = 'adjust' ORDER BY d");
    expect(adj.map((x) => [x.d, x.lines[0].a, x.frozen])).toEqual([["2026-08-01", 3_500_000, true], ["2026-09-01", 100_000, false]]);
    expect(await stored()).toEqual(await live());
    // 사업자만 바뀌면 합계는 같고 두 사업자에 한 장씩
    await db.q("INSERT INTO company_picks (origin, ref_id, company_id) VALUES ('expense', $1, $2)", [uid(611), B]); await rebuild();
    adj = await db.q("SELECT company_id, lines FROM gl_vouchers WHERE kind = 'adjust' AND NOT frozen AND company_id = $1", [B]);
    expect(signed(adj)).toEqual({ "exp:접대": 110_000, accrued: -110_000 }); expect(await stored()).toEqual(await live());
    await db.q("DELETE FROM company_picks WHERE ref_id = $1", [uid(611)]); await db.q("UPDATE machines SET purchase_price = NULL WHERE id = $1", [M2]);
    await call(ADMIN, "set_accounting_close", null, "다시 열기"); await rebuild();
    expect((await one("SELECT count(*)::int c FROM gl_vouchers WHERE kind = 'adjust' OR frozen")).c).toBe(0);
    expect(await stored()).toEqual(all); expect(await july()).toEqual(before);
  });

  it("고객을 합쳐도 계정 합계가 그대로라 정정이 생기지 않는다", async () => {
    await call(ADMIN, "set_accounting_close", "2026-08-31", null); await rebuild();
    await call(ADMIN, "merge_customers_named", { src: C2, dst: C1, name: "고객가" });
    expect(await rebuild()).toMatchObject({ adjusts: 0 });
    await call(ADMIN, "set_accounting_close", null, "다시 열기"); await rebuild();
  });

  const asset = { name: "정비 트럭", category: "차량", acquired_on: "2026-07-15", cost: 24_000_000, method: "정액", life_years: 5, company_id: A, branch: "장흥" };
  it("감가상각: 24,000,000원 5년 정액이면 달마다 400,000원, 예순 달 뒤 1,000원만 남는다", async () => {
    const id = await call(CLERK, "save_fixed_asset", { ...asset, new_id: uid(801) });
    expect(await call(CLERK, "save_fixed_asset", { ...asset, new_id: uid(801) })).toBe(id); // 두 번 눌러도 하나
    const s = await db.q("SELECT m::text, amount::int, accumulated::int FROM _fa_schedule($1, '2040-01-01')", [id]);
    expect(s).toHaveLength(60); expect(s[0]).toEqual({ m: "2026-07-01", amount: 400_000, accumulated: 400_000 }); expect(s[59]).toEqual({ m: "2031-06-01", amount: 399_000, accumulated: 23_999_000 });
    await rebuild();
    expect(signed((await list({ from: "2026-07-01", to: "2026-08-31", source: "감가상각" })).rows)).toEqual({ "asset:dep": 800_000, "asset:acc:차량": -800_000 });
    expect((await list({ from: "2026-07-01", to: "2026-07-31", source: "감가상각" })).rows[0].flags).toEqual(["내용연수 세무사 확인 전"]);
    // 팔면 그달까지, 빼면 없어지고, 되살리면 그대로
    await call(CLERK, "save_fixed_asset", { ...asset, id, disposed_on: "2026-08-20", disposed_amount: 20_000_000 });
    expect(await db.q("SELECT m FROM _fa_schedule($1, '2040-01-01')", [id])).toHaveLength(2);
    await call(CLERK, "drop_fixed_asset", id, false); await rebuild(); expect((await list({ from: "2026-07-01", to: "2026-08-31", source: "감가상각" })).n).toBe(0);
    await call(CLERK, "drop_fixed_asset", id, true); await rebuild(); expect((await list({ from: "2026-07-01", to: "2026-08-31", source: "감가상각" })).n).toBe(2);
    expect(await db.refused(() => call(CLERK, "save_fixed_asset", { ...asset, id, rev: "2020-01-01T00:00:00Z" }))).toContain("asset_changed");
  });
  it("감가상각: 정률은 해마다 남은 값에 상각률을 곱하고, 토지는 상각하지 않는다. 이미 상각한 돈부터 잇는다", async () => {
    expect(await db.refused(() => call(CLERK, "save_fixed_asset", { ...asset, method: "정률" }))).toContain("상각률");
    const r = await call(CLERK, "save_fixed_asset", { ...asset, name: "리프트", category: "기계장치", method: "정률", rate: 0.5, acquired_on: "2026-07-01", cost: 12_000_000 });
    const s = await db.q("SELECT m::text, amount::int FROM _fa_schedule($1, '2027-02-28')", [r]);
    expect(s.map((x) => x.amount)).toEqual([500_000, 500_000, 500_000, 500_000, 500_000, 500_000, 375_000, 375_000]);
    const o = await call(CLERK, "save_fixed_asset", { ...asset, name: "예전 트럭", acquired_on: "2022-01-01", opening_accumulated: 20_000_000, opening_on: "2026-07-31" });
    expect((await db.q("SELECT m::text, amount::int FROM _fa_schedule($1, '2040-01-01')", [o])).map((x) => [x.m, x.amount]).slice(0, 2)).toEqual([["2026-08-01", 400_000], ["2026-09-01", 400_000]]);
    const land = await call(CLERK, "save_fixed_asset", { ...asset, name: "창고 터", category: "토지", method: "정액" });
    expect(await db.q("SELECT * FROM _fa_schedule($1, '2040-01-01')", [land])).toEqual([]);
    for (const x of [r, o, land]) await call(CLERK, "drop_fixed_asset", x, false);
  });
  it("화면의 상각 계산(schedule)이 서버와 같다", async () => {
    const { schedule } = await import("@/lib/fixedAssets");
    for (const p of [asset, { ...asset, method: "정률", rate: 0.313, cost: 9_999_999 }, { ...asset, cost: 7_777_777, life_years: 4, opening_accumulated: 3_000_000, opening_on: "2026-10-31" }, { ...asset, disposed_on: "2027-02-01" }]) {
      const id = await call(CLERK, "save_fixed_asset", { ...p, name: "견주기" });
      const s = await db.q("SELECT m::text, amount::int, accumulated::int FROM _fa_schedule($1, '2033-12-31')", [id]);
      expect(schedule(p as never, "2033-12-31")).toEqual(s); await call(CLERK, "drop_fixed_asset", id, false);
    }
  });

  it("세무사 꾸러미: 그 사업자 것만, 그대로면 번호가 안 늘고, 보낸 뒤 바뀐 것만 알려 준다", async () => {
    const make = (who = CLERK) => call(who, "tax_package_make", { company_id: A, from: "2026-07-01", to: "2026-07-31" }) as Promise<Row>;
    const a = await make(), b = await make(); expect(a).toMatchObject({ new: true, changed: null, pack: { version: 1 } }); expect(b).toMatchObject({ new: false, pack: { id: a.pack.id, version: 1 } });
    expect(J(a)).not.toContain("snapshot");
    const today = (await one("SELECT (now() AT TIME ZONE 'Asia/Seoul')::date::text d")).d;
    expect(await db.refused(() => call(CLERK, "tax_package_sent", { id: a.pack.id, on: "2099-01-01" }))).toContain("오늘까지");
    expect(await call(CLERK, "tax_package_sent", { id: a.pack.id, on: today, how: "메일" })).toMatchObject({ sent_on: today, sent_how: "메일", sent_by_name: "직원B" });
    await db.q("UPDATE expenses SET amount = 220000, vat = 20000 WHERE id = $1", [uid(611)]);
    const c = await make(); expect(c).toMatchObject({ new: true, pack: { version: 2 }, changed: { version: 1, n: 2 } });
    expect((c.changed.rows as Row[]).find((r) => r.source === "지출")).toMatchObject({ what: "바뀜", was: 110_000, now: 220_000, partner: "식당가" });
    expect((await list({ from: "2026-07-01", to: "2026-07-31", company: A })).rows.every((r: Row) => r.company_id === A)).toBe(true);
    // 물음과 답, 주민번호는 거절, 되돌리기
    await call(CLERK, "tax_package_note", { id: c.pack.id, q: "식당 영수증이 있나요?" }); await call(CLERK, "tax_package_note", { id: c.pack.id, q: "식당 영수증이 있나요?" });
    expect((await call(CLERK, "tax_package_note", { id: c.pack.id, i: 0, q: "식당 영수증이 있나요?", a: "보냈어요" })).notes).toMatchObject([{ a: "보냈어요" }]);
    expect(await db.refused(() => call(CLERK, "tax_package_note", { id: c.pack.id, q: "900101-1234567 확인" }))).toContain("주민등록번호");
    // 다시 받은 묶음에도 물음과 답이 따라간다
    await db.q("UPDATE expenses SET amount = 330000, vat = 30000 WHERE id = $1", [uid(611)]); const d2 = await make(); expect(d2.pack).toMatchObject({ version: 3, notes: [{ q: "식당 영수증이 있나요?", a: "보냈어요" }] });
    await db.q("UPDATE expenses SET amount = 220000, vat = 20000 WHERE id = $1", [uid(611)]); await rebuild();
    expect(await call(CLERK, "tax_package_sent", { id: a.pack.id, on: null })).toMatchObject({ sent_on: null, sent_how: null });
    expect(await db.refused(() => call(CLERK, "tax_package_make", { company_id: A, from: "2026-05-01", to: "2026-05-31" }))).toContain("시작하기 전");
  });

  it("마이그레이션을 다시 돌려도 그대로다", async () => {
    const { readFileSync } = await import("node:fs");
    const before = (await one("SELECT count(*)::int c FROM gl_vouchers")).c;
    for (const f of ["0157_books_vouchers", "0158_assets_tax_pack"]) await db.exec(readFileSync(`drizzle/migrations/${f}.sql`, "utf8"));
    await db.exec("SET search_path = public, extensions"); expect((await one("SELECT count(*)::int c FROM gl_vouchers")).c).toBe(before);
    expect(await rebuild()).toMatchObject({ added: 0, changed: 0, removed: 0 });
  });
});
