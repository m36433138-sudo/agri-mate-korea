// @vitest-environment node
/** 주요장부끼리 합계가 맞는지 진짜 함수(gl_list · gl_balances · gl_book · gl_trades)로 본다. 이름과 금액은 모두 꾸민 것 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { byAccount, trialBalance } from "@/lib/bookViews";
import { buildChart } from "@/lib/chart";
import { glAccountMap, type GlVoucher } from "@/lib/glAccounts";
import { buildJournal, CASH, crossCheck, dayFoot, daySheet, generalLedger, journalTotal, movedOnly, tradeBook, tradeList } from "@/lib/journalViews";
import type { Balances, Book, ManualVoucher, Trades } from "@/lib/ledgerBooks";

const [A, B, C1] = [21, 22, 101].map(uid);
const J = JSON.stringify;
const D = (k: string, a: number, more: Row = {}) => ({ k: `acc:${k}`, s: "D", a, ...more });
const C = (k: string, a: number, more: Row = {}) => ({ k: `acc:${k}`, s: "C", a, ...more });
const chart = buildChart(glAccountMap([]));
const FROM = "2026-07-01", TO = "2026-09-30";

describe.skipIf(!hasFullDb)("주요장부끼리 합계 (분개장 = 시산표 = 총계정원장)", () => {
  let db: FullDb;
  const call = async <T = Row>(who: string, fn: string, ...a: unknown[]) => (await db.as(who, `SELECT public.${fn}(${a.map((_, i) => `$${i + 1}`).join(", ")}) r`, a.map((x) => (x !== null && typeof x === "object" ? J(x) : x))))[0].r as T;
  const list = async (p: Row = {}) => ((await call<{ n: number; rows: GlVoucher[] }>(ADMIN, "gl_list", { from: FROM, to: TO, limit: 20000, ...p })).rows);
  const bal = (p: Row) => call<Balances>(ADMIN, "gl_balances", { from: FROM, to: TO, ...p });
  const book = (p: Row) => call<Book>(ADMIN, "gl_book", { from: FROM, to: TO, limit: 20000, ...p });
  /** 손 전표를 적고 바로 승인 */
  const post = async (d: string, lines: Row[], more: Row = {}) => call<ManualVoucher>(ADMIN, "gl_manual_save", { company_id: A, branch: "장흥", memo: "시험 전표", d, lines, submit: true, approve: true, ...more });
  const sale = (d: string, total: number, partner: string) => { const v = Math.round(total / 11); return post(d, [D("108", total), C("401", total - v), C("255", v)], { partner, vat: { type: "11", item: "부품가", supply: total - v, vat: v, total, pay: "credit", bizno: "123-45-67890" } }); };

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_accounting", "manage_accounting");
    await db.exec(`INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-07-01') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-07-01';
      INSERT INTO companies (id, company_name, business_number, sort_order, entity_type) VALUES ('${A}', '법인가(주)', '123-81-00012', 1, 'corp'), ('${B}', '법인나(주)', '123-81-00020', 2, 'corp');
      INSERT INTO customers (id, name, phone, branch, tax_type) VALUES ('${C1}', '고객가', '010-0000-0101', '장흥', '과세');
      INSERT INTO payroll_viewers (user_id, level) VALUES ('${ADMIN}', 'owner');`);
    await call(ADMIN, "save_company_rules", { rows: ["부품 판매", "수리", "기계 판매", "매입", "지출", "재고"].map((scope) => ({ scope, branch: "장흥", company_id: A })) });
    // 화면이 저절로 만드는 전표: 현금으로 판 부품
    await call(ADMIN, "post_ledger_slip", { customer_id: C1, entry_date: "2026-07-05", branch: "장흥", method: "현금", lines: [{ name: "부품가", qty: 10, unit_price: 11_000 }] });
    await call(CLERK, "gl_rebuild", 0, false);
    // 손 전표: 현금 입금·출금, 대체, 현금이 섞인 대체, 매출 (석 달에 걸쳐)
    await post("2026-07-03", [D("101", 500_000), C("331", 500_000)], { memo: "자본금" });
    await post("2026-07-10", [D("811", 30_000), C("101", 30_000)], { memo: "점심" });
    await sale("2026-07-20", 550_000, "고객가");
    await post("2026-08-04", [D("103", 200_000), D("101", 50_000), C("108", 250_000)], { partner: "고객가", memo: "외상 받음" });
    await post("2026-08-15", [D("822", 40_000), D("831", 1_000), C("101", 41_000)], { memo: "주유와 수수료" });
    await sale("2026-09-02", 330_000, "고객나");
    await post("2026-09-20", [D("819", 100_000), C("253", 100_000)], { memo: "임차료", company_id: B });
  }, 180_000);
  afterAll(async () => { await db?.close(); });

  it("분개장 합 = 시산표의 기간 합 = 총계정원장의 달마다 합, 그리고 차변 = 대변", async () => {
    const j = buildJournal(chart, await list()), acc = await bal({ by: "account" }), month = await bal({ by: "month" });
    const c = crossCheck(chart, j, acc, month.rows), t = journalTotal(j);
    expect(j.length).toBeGreaterThanOrEqual(8);
    expect(t.bad).toBe(0);
    expect(c.badAccounts).toEqual([]);
    expect(c.ok).toBe(true);
    expect([c.trial.dr, c.trial.cr, c.general!.dr, c.general!.cr]).toEqual([t.dr, t.cr, t.dr, t.cr]);
    // 합계잔액시산표(화면의 셈)도 같은 합계이고 차·대가 맞는다. 장부를 시작한 달이라 기간 전 잔액은 없다
    const trial = trialBalance(chart, acc.rows);
    expect(trial.ok).toBe(true);
    expect(trial.total.drSum).toBe(t.dr);
  });

  it("계정마다: 총계정원장(월별·일별)의 합계 줄 = 시산표의 그 계정 줄 = 계정별원장의 합계", async () => {
    const acc = await bal({ by: "account" });
    for (const a of byAccount(chart, acc.rows)) {
      const m = generalLedger((await bal({ by: "month", keys: a.keys })).rows, a.cls, "month", FROM, TO).at(-1)!;
      const d = generalLedger((await bal({ by: "day", keys: a.keys })).rows, a.cls, "day", FROM, TO).at(-1)!;
      const b = await book({ keys: a.keys });
      expect([a.code, m.dr, m.cr, d.dr, d.cr, b.dr, b.cr]).toEqual([a.code, a.dr, a.cr, a.dr, a.cr, a.dr, a.cr]);
      expect(m.bal).toBe(d.bal);
    }
  });

  it("사업자나 기간을 좁혀도 맞는다", async () => {
    for (const p of [{ company: A }, { company: B }, { from: "2026-08-01", to: "2026-08-31" }, { from: "2026-07-10", to: "2026-09-02", company: A }] as Row[]) {
      const j = buildJournal(chart, await list(p)), c = crossCheck(chart, j, await bal({ by: "account", ...p }), (await bal({ by: "month", ...p })).rows);
      expect([J(p), c.ok, c.badAccounts]).toEqual([J(p), true, []]);
      expect(c.journal.dr).toBeGreaterThan(0);
    }
  });

  it("일월계표: 현금 칸의 합 = 현금출납장의 입금·출금, 합계 줄의 차변 = 대변, 금일잔고 = 현금출납장의 끝 잔액", async () => {
    const j = buildJournal(chart, await list()), cash = await book({ keys: chart.keysOf(CASH) }), s = daySheet(chart, j), f = dayFoot(s, cash.open);
    expect(s.ok).toBe(true);
    expect([s.cashIn, s.cashOut]).toEqual([cash.dr, cash.cr]);
    expect(f.ok).toBe(true);
    expect(f.now).toBe(cash.open + cash.dr - cash.cr);
    expect(f.now).toBe(cash.rows.at(-1)!.bal);
    // 현금이 섞인 대체 전표(보통예금 20만 + 현금 5만 / 외상매출금 25만)는 현금 5만만 현금 칸에
    const aug = daySheet(chart, j.filter((v) => v.d === "2026-08-04"));
    expect(aug.lines.find((l) => l.code === "108")).toMatchObject({ crCash: 50_000, crTr: 200_000 });
  });

  it("매입매출장: 매출의 공급가액·부가세 합 = 장부의 매출·부가세예수금, gl_trades 의 합과도 같다", async () => {
    const t = await call<Trades>(ADMIN, "gl_trades", { from: FROM, to: TO, side: "sale", limit: 20000 });
    const trades = t.rows.map((r) => ({ id: r.id, d: r.d, side: r.side, code: r.code, partner: r.partner, bizno: r.bizno, item: r.item, supply: r.supply, vat: r.vat, total: r.total, source: r.source })).sort((a, b) => a.d.localeCompare(b.d));
    const { rows, total } = tradeBook(tradeList(trades, "sale"));
    expect(total.n).toBe(t.n);
    expect([total.supply, total.vat, total.total]).toEqual([t.sums.supply, t.sums.vat, t.sums.total]);
    const acc = byAccount(chart, (await bal({ by: "account" })).rows);
    expect(total.vat).toBe(acc.find((a) => a.code === "255")!.cr);
    expect(total.supply).toBe(acc.find((a) => a.code === "401")!.cr);
    // 7월·8월·9월은 3분기: 달마다 월계, 9월 끝에 분기 누계와 맨 끝 누계
    expect(rows.filter((r) => r.kind === "month").length).toBeGreaterThanOrEqual(2);
    expect(rows.at(-1)).toMatchObject({ kind: "cum", supply: total.supply });
    expect(rows.filter((r) => r.kind === "quarter")).toHaveLength(1);
  });

  it("기초 잔액을 넣으면: 기준일까지의 전표는 세 장부에서 모두 빠지고 그래도 맞는다", async () => {
    await call(ADMIN, "gl_opening_save", { company_id: A, rev: 0, as_of: "2026-07-31", lines: [{ k: "acc:101", dr: 1_000_000, cr: 0 }, { k: "acc:331", dr: 0, cr: 1_000_000 }] });
    const j = buildJournal(chart, await list()), acc = await bal({ by: "account" }), month = await bal({ by: "month" });
    const c = crossCheck(chart, j, acc, month.rows);
    // 법인가의 7월 손 전표 셋(자본금, 점심, 매출)은 기초로 친다
    expect(c.asOpening).toBeGreaterThanOrEqual(3);
    expect([c.ok, c.badAccounts]).toEqual([true, []]);
    // 일월계표의 전일잔고는 기초 잔액, 금일잔고는 현금출납장의 끝 잔액
    const cash = await book({ keys: chart.keysOf(CASH) }), s = daySheet(chart, movedOnly(j, acc.openings)), f = dayFoot(s, cash.open);
    expect(cash.open).toBe(1_000_000);
    expect([s.cashIn, s.cashOut]).toEqual([cash.dr, cash.cr]);
    expect(f.now).toBe(1_000_000 + 50_000 - 41_000);
  });
});
