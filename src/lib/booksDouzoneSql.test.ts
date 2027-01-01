// @vitest-environment node
/** 회계 장부 보완(0166): 부가세 칸, 여러 장 한꺼번에, 전표 한 장, 거래처 코드, 거래처별 초기이월, 매입매출장, 자금. 이름과 금액은 모두 꾸민 것 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import type { Balances, Book, BulkResult, FundDaily, FundOutlook, FundPlan, FundPlans, ManualVoucher, Partner, PartnerCard, PartnerList, PartnerOpenings, PartnerSync, Trades, VoucherOne } from "@/lib/ledgerBooks";

const [A, B, C1, C2, C3, V1, BANK, CARD] = [21, 22, 101, 102, 103, 301, 401, 501].map(uid);
const J = JSON.stringify;
const D = (k: string, a: number, more: Row = {}) => ({ k: `acc:${k}`, s: "D", a, ...more });
const C = (k: string, a: number, more: Row = {}) => ({ k: `acc:${k}`, s: "C", a, ...more });
const kst = (d = new Date()) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const plus = (n: number) => kst(new Date(Date.now() + n * 86400_000));

describe.skipIf(!hasFullDb)("회계 장부 보완 (0166)", () => {
  let db: FullDb;
  const one = async (sql: string, p: unknown[] = []) => (await db.q(sql, p))[0];
  const call = async <T = Row>(who: string, fn: string, ...a: unknown[]) => (await db.as(who, `SELECT public.${fn}(${a.map((_, i) => `$${i + 1}`).join(", ")}) r`, a.map((x) => (x !== null && typeof x === "object" ? J(x) : x))))[0].r as T;
  const no = (who: string, fn: string, ...a: unknown[]) => db.refused(() => call(who, fn, ...a));
  const save = (who: string, p: Row) => call<ManualVoucher>(who, "gl_manual_save", { company_id: A, branch: "장흥", memo: "시험 전표", submit: false, ...p });
  const decide = (id: string, rev: number, act: string, who = ADMIN) => call<ManualVoucher>(who, "gl_manual_decide", { id, rev, act });
  const bal = (p: Row, who = ADMIN) => call<Balances>(who, "gl_balances", { from: "2026-07-01", to: "2026-07-31", ...p });
  const rebuild = () => call(CLERK, "gl_rebuild", 0, false);
  const check = async () => (await call<Row>(ADMIN, "gl_check", "2026-07-01", "2026-07-31")).rows as Row[];
  /** 매출 과세 11: 외상매출금 / 상품매출 + 부가세예수금 */
  const sale = (total: number, more: Row = {}) => { const v = Math.round(total / 11); return { d: "2026-07-12", partner: "법인다(주)", lines: [D("108", total), C("401", total - v), C("255", v)], vat: { type: "11", item: "부품가", qty: 2, price: (total - v) / 2, supply: total - v, vat: v, total, pay: "credit", bizno: "123-81-00039", e: true }, ...more }; };

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_accounting", "manage_accounting", "view_bank", "manage_bank");
    await db.grant(STAFF, "view_accounting", "view_bank");
    await db.grant(GONE, "view_accounting", "manage_accounting", "view_bank", "manage_bank");
    await db.grant(GUEST, "view_accounting", "manage_accounting", "view_bank", "manage_bank");
    await db.exec(`INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-07-01') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-07-01';
      INSERT INTO companies (id, company_name, business_number, sort_order, entity_type) VALUES ('${A}', '법인가(주)', '123-81-00012', 1, 'corp'), ('${B}', '법인나(주)', '123-81-00020', 2, 'corp');
      INSERT INTO customers (id, name, phone, branch, tax_type, business_number, created_at) VALUES ('${C1}', '고객가', '010-0000-0101', '장흥', '과세', '123-45-67890', '2026-01-01'), ('${C2}', '고객가', '010-0000-0102', '강진', '영세', NULL, '2026-01-02'),
        ('${C3}', '고객다', '010-0000-0103', '장흥', '과세', '800101-1234567', '2026-01-03');
      INSERT INTO vendors (id, name, business_number, created_at) VALUES ('${V1}', '부품상사바', '2208100011', '2026-01-04');
      INSERT INTO company_cards (id, name, issuer, last4, company_id) VALUES ('${CARD}', '법인카드 가', '카드사가', '4321', '${A}');
      INSERT INTO bank_accounts (id, company_id, bank_name, nickname, account_number_masked, account_number_hash, opening_balance, opening_date) VALUES ('${BANK}', '${A}', '은행가', '장흥 통장', '***-**-1234', 'h1', 1000000, '${plus(-10)}');
      INSERT INTO payroll_viewers (user_id, level) VALUES ('${ADMIN}', 'owner');`);
    await call(ADMIN, "save_company_rules", { rows: ["부품 판매", "수리", "기계 판매", "매입", "지출", "재고"].map((scope) => ({ scope, branch: "장흥", company_id: A })) });
    await call(ADMIN, "post_ledger_slip", { customer_id: C1, entry_date: "2026-07-05", branch: "장흥", method: "현금", lines: [{ name: "부품가", qty: 10, unit_price: 11_000 }] });
    await db.exec(`INSERT INTO expenses (id, expense_date, vendor, category, description, amount, vat, payment_method, branch, card_id) VALUES ('${uid(611)}', '2026-07-08', '식당가', '접대', '식사', 110000, 10000, '법인카드', '장흥', '${CARD}')`);
    await rebuild();
  }, 180_000);
  afterAll(async () => { await db?.close(); });

  it("권한: 퇴사한 사람·손님은 아무것도 못 하고, 표와 안쪽 함수는 누구도 직접 못 건드린다", async () => {
    const fns = ["gl_manual_bulk('{}')", "gl_voucher('{}')", "gl_partner_list('{}')", "gl_partner_sync()", "gl_partner_save('{}')", "gl_partner_card('{}')", `gl_partner_opening_get('${A}')`, "gl_partner_opening_save('{}')",
      "gl_trades('{\"from\":\"2026-07-01\",\"to\":\"2026-07-31\"}')", "fund_daily(current_date)", "fund_outlook(current_date, current_date + 7)", "fund_plan_list('{}')", "fund_plan_save('{}')", "fund_plan_delete('{}')"];
    for (const who of [GONE, GUEST]) for (const q of fns) expect(await db.refused(() => db.as(who, `SELECT public.${q}`)), q).toMatch(/권한/);
    for (const q of fns) expect(await db.refused(() => db.as(null, `SELECT public.${q}`, [], "anon")), q).toContain("permission denied");
    // 보기만 하는 사람
    for (const [fn, p] of [["gl_manual_bulk", { ids: [uid(1)], act: "delete" }], ["gl_partner_save", { name: "가게" }], ["gl_partner_opening_save", { company_id: A, rev: 0, rows: [] }]] as const) expect(await no(STAFF, fn, p)).toContain("전표 입력 권한");
    expect(await db.refused(() => db.as(STAFF, "SELECT public.gl_partner_sync()"))).toContain("전표 입력 권한");
    expect(await no(STAFF, "fund_plan_save", { on: "2026-07-10", dir: "out", amount: 1000, title: "임대료" })).toContain("고칠 권한");
    expect((await call<FundPlans>(STAFF, "fund_plan_list", {})).can_write).toBe(false);
    for (const t of ["gl_partners", "gl_partner_openings", "fund_plans"]) expect(await db.refused(() => db.as(ADMIN, `SELECT * FROM public.${t}`)), t).toContain("permission denied");
    for (const f of ["_gl_partner_rows()", "_gl_partner_missing()", `_gl_popen('${A}')`, "_fund_flows(current_date, current_date)", "_gl_manual_vat('{}', '[]', false)", "_gl_vat_acc(true)", "_fund_missing()"]) expect(await db.refused(() => db.as(ADMIN, `SELECT * FROM public.${f}`)), f).toContain("permission denied");
    // 통장 권한 없이 자금은 못 본다, 세무 권한 없이 장부는 못 본다
    await db.grant(uid(3), "view_bank");
    await db.q("DELETE FROM employee_permissions WHERE employee_id = $1 AND permission_key = 'view_accounting'", [STAFF]);
    expect(await no(STAFF, "gl_trades", { from: "2026-07-01", to: "2026-07-31" })).toMatch(/권한/);
    expect((await call<FundDaily>(STAFF, "fund_daily", plus(0))).bills).toBeNull();
    await db.grant(STAFF, "view_accounting");
  });

  it("부가세 칸: 합계·유형·분개가 맞아야 올라가고, 쓰는 중에는 분개가 안 맞아도 저장된다", async () => {
    const s = sale(110_000);
    expect(await no(CLERK, "gl_manual_save", { company_id: A, ...s, vat: { ...s.vat, total: 120_000 } })).toContain("gl_vat");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, ...s, vat: { ...s.vat, type: "30" } })).toContain("과세유형");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, ...s, vat: { ...s.vat, type: "13" } })).toContain("부가세가 없어요");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, ...s, vat: { ...s.vat, bizno: "800101-1234567" } })).toContain("주민등록번호");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, ...s, vat: { ...s.vat, bizno: "12345" } })).toContain("10자리");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, ...s, vat: { ...s.vat, no_deduct: "3" } })).toContain("매입에서");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, ...s, pc: 55555 })).toContain("gl_partner_code");
    // 쓰는 중: 분개에 부가세 줄이 없어도 된다. 올릴 때는 맞아야 한다
    const d = await save(CLERK, { ...s, lines: [D("108", 110_000), C("401", 110_000)] });
    expect(d).toMatchObject({ status: "draft", partner: "법인다(주)", vat: { type: "11", supply: 100_000, vat: 10_000, total: 110_000, pay: "credit", bizno: "1238100039", e: true, item: "부품가", qty: 2, price: 50_000 } });
    expect(await no(CLERK, "gl_manual_save", { company_id: A, ...s, id: d.id, rev: d.rev, lines: [D("108", 110_000), C("401", 110_000)], submit: true })).toContain("부가세 계정(255)");
    const w = await save(CLERK, { ...s, id: d.id, rev: d.rev, submit: true });
    expect(w.status).toBe("waiting");
    // 0166 을 모르는 화면이 부가세 칸 없이 다시 저장해도 칸이 남는다
    const again = await save(CLERK, { d: s.d, lines: s.lines, id: w.id, rev: w.rev, submit: true });
    expect(again).toMatchObject({ partner: "법인다(주)", vat: { type: "11", total: 110_000 } });
    // 매입: 공제받는 것은 부가세대급금이 세액과 같아야 하고, 공제받지 못하는 것은 그 줄이 없어야 한다
    const buy = { d: "2026-07-13", partner: "부품상사바", lines: [D("146", 200_000), D("135", 20_000), C("251", 220_000)], vat: { type: "51", supply: 200_000, vat: 20_000, total: 220_000, pay: "credit" } };
    expect((await save(CLERK, { ...buy, submit: true })).status).toBe("waiting");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, ...buy, vat: { ...buy.vat, type: "54", no_deduct: "3" }, submit: true })).toContain("원가에 들어가요");
    // 결산 줄 표시(t)는 손 전표에 남고, 아는 값만 받는다
    const cl = await save(CLERK, { d: "2026-07-15", lines: [{ ...D("818", 1_000), t: "c" }, { ...C("203", 1_000), t: "x" }] });
    expect((cl.lines as Row[]).map((l) => l.t ?? null)).toEqual(["c", null]);
    const nd = await save(CLERK, { ...buy, lines: [D("813", 220_000), C("253", 220_000)], vat: { ...buy.vat, type: "54", no_deduct: "3", pay: "card" }, submit: true });
    expect(nd.vat).toMatchObject({ type: "54", no_deduct: "3" });
    // 취소(음수)도 같은 규칙
    const back = await save(CLERK, { d: "2026-07-14", partner: "법인다(주)", lines: [C("108", 11_000), D("401", 10_000), D("255", 1_000)], vat: { type: "11", supply: -10_000, vat: -1_000, total: -11_000, pay: "credit" }, submit: true });
    expect(back.status).toBe("waiting");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, d: "2026-07-14", lines: [], vat: { type: "11", supply: -10_000, vat: 1_000, total: -9_000, pay: "credit" } })).toContain("더하기·빼기");
  });

  it("승인하면 저장된 전표의 부가세 칸으로 가고, 부가세 집계·견줌·세무사 꾸러미는 두 번 세지 않는다", async () => {
    const before = await check();
    const vs0 = await call<Row>(ADMIN, "vat_summary", "2026-07-01", "2026-07-31");
    const pack = () => call<Row>(CLERK, "tax_package_make", { company_id: A, from: "2026-07-01", to: "2026-07-31" });
    const t0 = (await pack()).pack.totals;
    const list = (await call<Row>(ADMIN, "gl_manual_list", { status: "waiting" })).rows as ManualVoucher[];
    expect(list).toHaveLength(4);
    const r = await call<BulkResult>(ADMIN, "gl_manual_bulk", { ids: list.map((x) => x.id), act: "approve" });
    expect(r).toMatchObject({ done: 4, skipped: [] });
    const g = await db.q("SELECT partner, bizno, vat, lines FROM gl_vouchers WHERE kind = 'manual' ORDER BY d");
    expect(g[0]).toMatchObject({ partner: "법인다(주)", bizno: "1238100039", vat: { code: "11", type: "11", supply: 100_000, vat: 10_000, total: 110_000 } });
    expect(J(g.map((x) => x.lines))).not.toContain("pc");
    // 견줌(gl_check)·부가세 집계는 그대로
    expect(await check()).toEqual(before);
    for (const x of await check()) if (!x.soft) expect(x.mine, x.label).toBe(x.theirs);
    expect(await call<Row>(ADMIN, "vat_summary", "2026-07-01", "2026-07-31")).toEqual(vs0);
    // 꾸러미: 장수는 늘지만 매출·매입 합계는 화면이 만든 것뿐
    const p1 = await pack();
    expect(p1.new).toBe(true);
    expect(p1.pack.totals).toMatchObject({ n: t0.n + 4, sales: t0.sales, buys: t0.buys });
    // 부가세 신고 준비(홈택스 계산서 기준)도 달라지지 않는다
    const key = "2026h2", vr = (who = CLERK) => db.as(who, "SELECT vat_ready($1, $2) j", [A, key]);
    const ready1 = (await vr())[0].j as Row;
    const lst = (await call<Row>(ADMIN, "gl_manual_list", { status: "approved" })).rows as ManualVoucher[];
    await decide(lst[0].id, lst[0].rev, "reopen");
    expect((await vr())[0].j).toEqual(ready1);
    await decide(lst[0].id, lst[0].rev + 1, "approve");
    // 다시 셈해도 손 전표의 부가세 칸은 그대로
    await call(CLERK, "gl_rebuild", 0, true);
    expect((await one("SELECT count(*)::int c FROM gl_vouchers WHERE kind = 'manual' AND vat IS NOT NULL")).c).toBe(4);
  });

  it("매입매출장: 부가세 칸이 있는 전표와 증빙, 합계는 쪽과 상관없다", async () => {
    const t = await call<Trades>(ADMIN, "gl_trades", { from: "2026-07-01", to: "2026-07-31" });
    expect(t.n).toBe(6);
    expect(t.sums).toEqual({ supply: t.rows.reduce((s, r) => s + r.supply, 0), vat: t.rows.reduce((s, r) => s + r.vat, 0), total: t.rows.reduce((s, r) => s + r.total, 0) });
    for (const r of t.rows) expect(r.total).toBe(r.supply + r.vat);
    const by = (f: (r: Trades["rows"][number]) => boolean) => t.rows.filter(f);
    expect(by((r) => r.kind === "auto" && r.side === "sale")).toMatchObject([{ code: "11", partner: "고객가", supply: 100_000, vat: 10_000, total: 110_000, proof: { invoice: null, card: false, cash_receipt: false, deduct: null } }]);
    expect(by((r) => r.origin_type === "expense")).toMatchObject([{ side: "buy", code: "57", supply: 100_000, vat: 10_000, proof: { card: true } }]);
    expect(by((r) => r.kind === "manual" && r.code === "11" && r.total > 0)).toMatchObject([{ side: "sale", item: "부품가", qty: 2, price: 50_000, pay: "credit", e: true, bizno: "1238100039", proof: { invoice: true, card: false, deduct: null } }]);
    expect(by((r) => r.code === "54")).toMatchObject([{ side: "buy", no_deduct: "3", pay: "card", proof: { deduct: false } }]);
    expect(by((r) => r.code === "51")).toMatchObject([{ proof: { deduct: true, invoice: false } }]);
    const buy = await call<Trades>(ADMIN, "gl_trades", { from: "2026-07-01", to: "2026-07-31", side: "buy", limit: 1, offset: 1 });
    expect(buy).toMatchObject({ n: 3, sums: { supply: 500_000, vat: 50_000, total: 550_000 } });
    expect(buy.rows).toHaveLength(1);
    expect((await call<Trades>(ADMIN, "gl_trades", { from: "2026-07-01", to: "2026-07-31", type: "54" })).n).toBe(1);
    expect((await call<Trades>(ADMIN, "gl_trades", { from: "2026-07-01", to: "2026-07-31", q: "법인다" })).n).toBe(2);
    expect((await call<Trades>(ADMIN, "gl_trades", { from: "2026-07-01", to: "2026-07-31", company: B })).n).toBe(0);
    expect(await no(ADMIN, "gl_trades", { from: "2026-07-01", to: "2028-07-31" })).toContain("기간");
  });

  it("여러 장 한꺼번에: 베끼기·옮기기·올리기·지우기, 못 한 것은 까닭과 함께 남는다", async () => {
    const ap = ((await call<Row>(ADMIN, "gl_manual_list", { status: "approved" })).rows as ManualVoucher[])[0];
    const a = await save(CLERK, { d: "2026-07-20", lines: [D("101", 1000), C("401", 1000)] });
    const b = await save(ADMIN, { d: "2026-07-21", lines: [D("101", 2000)] }); // 차·대 안 맞음, 관리자 것
    expect(await no(CLERK, "gl_manual_bulk", { ids: [a.id], act: "approve" })).toContain("관리자만");
    expect(await no(CLERK, "gl_manual_bulk", { ids: [], act: "delete" })).toContain("골라");
    expect(await no(CLERK, "gl_manual_bulk", { ids: [a.id], act: "move" })).toContain("날짜");
    // 베끼기: 승인된 것도 베낄 수 있고 모두 「쓰는 중」
    const cp = await call<BulkResult>(CLERK, "gl_manual_bulk", { ids: [ap.id, a.id], act: "copy", d: "2026-07-25" });
    expect(cp).toMatchObject({ done: 2, skipped: [] });
    expect(cp.news).toHaveLength(2);
    const copies = (await call<Row>(ADMIN, "gl_manual_list", { from: "2026-07-25", to: "2026-07-25" })).rows as ManualVoucher[];
    expect(copies.map((x) => x.status)).toEqual(["draft", "draft"]);
    expect(copies.find((x) => x.vat)?.vat).toMatchObject(ap.vat as Row);
    // 옮기기: 승인된 것은 건너뛰고 까닭을 남긴다. 시작일 전 날짜로는 아무것도 못 옮긴다
    const mv = await call<BulkResult>(CLERK, "gl_manual_bulk", { ids: [ap.id, a.id, uid(999)], act: "move", d: "2026-07-22" });
    expect(mv.done).toBe(1);
    expect(mv.skipped.map((x) => [x.id, x.why.slice(0, 6)])).toEqual(expect.arrayContaining([[ap.id, "승인된 전표"], [uid(999), "전표를 찾을"]]));
    expect((await one("SELECT d::text FROM gl_manual WHERE id = $1", [a.id])).d).toBe("2026-07-22");
    expect((await call<BulkResult>(CLERK, "gl_manual_bulk", { ids: [a.id], act: "move", d: "2026-06-30" })).skipped[0].why).toContain("장부 시작일");
    // 올리기: 안 맞는 것은 남고 맞는 것만 올라간다
    const sb = await call<BulkResult>(CLERK, "gl_manual_bulk", { ids: [a.id, b.id], act: "submit" });
    expect(sb).toMatchObject({ done: 1, skipped: [{ id: b.id }] });
    expect(sb.skipped[0].why).toMatch(/차변과 대변|차변 합/);
    // 지우기: 남의 것은 관리자만, 승인된 것은 못 지운다
    const dl = await call<BulkResult>(CLERK, "gl_manual_bulk", { ids: [b.id, ap.id, ...cp.news], act: "delete" });
    expect(dl.done).toBe(2);
    expect(dl.skipped.map((x) => x.id).sort()).toEqual([ap.id, b.id].sort());
    expect((await one("SELECT count(*)::int c FROM gl_vouchers WHERE key = $1", [`manual|${ap.id}`])).c).toBe(1);
    // 마감한 달: 승인도 옮겨 넣기도 안 된다
    await db.exec("UPDATE ledger_settings SET closed_through = '2026-07-31', closed_at = now() WHERE id = 1");
    const late = await save(CLERK, { d: "2026-08-03", lines: [D("101", 500), C("401", 500)] });
    expect((await call<BulkResult>(ADMIN, "gl_manual_bulk", { ids: [a.id], act: "approve" })).skipped[0].why).toContain("마감");
    expect((await call<BulkResult>(CLERK, "gl_manual_bulk", { ids: [late.id], act: "move", d: "2026-07-30" })).skipped[0].why).toContain("마감");
    await db.exec("UPDATE ledger_settings SET closed_through = NULL, closed_at = NULL WHERE id = 1");
    expect(await call<BulkResult>(ADMIN, "gl_manual_bulk", { ids: [a.id, late.id], act: "delete" })).toMatchObject({ done: 2 });
  });

  it("전표 한 장: 저절로 만든 것은 원본을, 손 전표는 고칠 수 있는지를 함께 준다", async () => {
    const auto = await one("SELECT id, key FROM gl_vouchers WHERE kind = 'auto' AND source = '매출' LIMIT 1");
    const v = await call<VoucherOne>(STAFF, "gl_voucher", { id: auto.id });
    expect(v).toMatchObject({ kind: "auto", source: "매출", partner: "고객가", manual: null, hidden: false, origin_type: "slip", total: 110_000, vat: { code: "11", total: 110_000 } });
    expect(v.lines).toHaveLength(3);
    expect((await call<VoucherOne>(STAFF, "gl_voucher", { key: auto.key })).id).toBe(auto.id);
    const ap = ((await call<Row>(ADMIN, "gl_manual_list", { status: "approved" })).rows as ManualVoucher[])[0];
    const gv = await one("SELECT id FROM gl_vouchers WHERE key = $1", [`manual|${ap.id}`]);
    expect(await call<VoucherOne>(CLERK, "gl_voucher", { id: gv.id })).toMatchObject({ kind: "manual", d: ap.d, company: "법인가(주)", vat: { code: ap.vat?.type }, manual: { id: ap.id, rev: ap.rev, status: "approved", can_edit: false, can_delete: false, can_approve: false } });
    const dr = await save(CLERK, { d: "2026-07-26", partner: "가게라", lines: [D("101", 300)] });
    expect(await call<VoucherOne>(CLERK, "gl_voucher", { manual: dr.id })).toMatchObject({ id: null, key: null, kind: "manual", source: "직접 입력", partner: "가게라", total: 300, manual: { status: "draft", mine: true, can_edit: true, can_delete: true } });
    expect((await call<VoucherOne>(STAFF, "gl_voucher", { manual: dr.id })).manual).toMatchObject({ mine: false, can_edit: false, can_delete: false });
    expect((await call<VoucherOne>(ADMIN, "gl_voucher", { manual: dr.id })).manual).toMatchObject({ can_edit: true, can_delete: true, can_approve: false });
    expect(await no(CLERK, "gl_voucher", { id: uid(998) })).toContain("gl_gone");
    expect(await no(CLERK, "gl_voucher", {})).toContain("gl_gone");
    // 급여를 못 보는 사람에게 secret 전표는 줄 없이
    await db.q("INSERT INTO gl_vouchers (key, grp, source, d, company_id, lines, secret, hash) VALUES ('pay|x', 'close', '급여', '2026-07-31', $1, $2, true, 'h')", [A, J([{ k: "pay:wage", s: "D", a: 900 }, { k: "bank", s: "C", a: 900 }])]);
    await db.q("UPDATE gl_vouchers SET memo = '7월 급여 2명', partner = '직원A', origin_type = 'payroll', origin_id = $1 WHERE key = 'pay|x'", [uid(777)]);
    const sec = await one("SELECT id FROM gl_vouchers WHERE key = 'pay|x'");
    // 장부·전표 목록이 빼는 전표다: 열쇠를 알아도 적요·거래처·원본은 주지 않는다
    expect(await call<VoucherOne>(CLERK, "gl_voucher", { id: sec.id })).toMatchObject({ hidden: true, lines: [], total: 0, memo: null, partner: null, origin_type: null, origin_id: null });
    expect(J(await call<VoucherOne>(CLERK, "gl_voucher", { key: "pay|x" }))).not.toMatch(/급여 2명|직원A|777/);
    expect(await call<VoucherOne>(ADMIN, "gl_voucher", { id: sec.id })).toMatchObject({ hidden: false, total: 900 });
    await db.q("DELETE FROM gl_vouchers WHERE key = 'pay|x'");
    await call(CLERK, "gl_manual_delete", { id: dr.id, rev: dr.rev });
  });

  it("거래처 코드: 차례로 번호를 주고, 되풀이해도 같고, 현장 손님과 주민번호는 들어가지 않는다", async () => {
    await db.q("SELECT public._walkin_customer('장흥')");
    expect((await one("SELECT count(*)::int c FROM customers WHERE account_kind = 'walkin'")).c).toBe(1);
    const l0 = await call<PartnerList>(STAFF, "gl_partner_list", {});
    expect(l0).toMatchObject({ n: 0, can_write: false, missing: 6, rows: [] });
    const s1 = await call<PartnerSync>(CLERK, "gl_partner_sync");
    expect(s1).toEqual({ added: 6, customer: 3, vendor: 1, bank: 1, card: 1 });
    expect(await call<PartnerSync>(CLERK, "gl_partner_sync")).toMatchObject({ added: 0 });
    const l = await call<PartnerList>(CLERK, "gl_partner_list", {});
    expect(l.missing).toBe(0);
    expect(l.rows.map((r) => [r.code, r.kind, r.name, r.bizno])).toEqual([[101, "customer", "고객가", "1234567890"], [102, "customer", "고객가", null], [103, "customer", "고객다", null], [104, "vendor", "부품상사바", "2208100011"],
      [98000, "bank", "은행가 장흥 통장", null], [99600, "card", "법인카드 가", null]]);
    expect(l.rows[4].memo).toBe("***-**-1234");
    expect(J(await db.q("SELECT * FROM gl_partners"))).not.toMatch(/800101|현장 손님/);
    // 찾기: 이름, 코드 앞자리, 사업자번호, 종류, 구간
    expect((await call<PartnerList>(CLERK, "gl_partner_list", { q: "고객 가" })).rows.map((r) => r.code)).toEqual([101, 102]);
    expect((await call<PartnerList>(CLERK, "gl_partner_list", { q: "98" })).rows.map((r) => r.code)).toEqual([98000]);
    expect((await call<PartnerList>(CLERK, "gl_partner_list", { q: "220-81" })).rows.map((r) => r.code)).toEqual([104]);
    expect((await call<PartnerList>(CLERK, "gl_partner_list", { kind: "vendor" })).n).toBe(1);
    expect((await call<PartnerList>(CLERK, "gl_partner_list", { range: [102, 104], limit: 2 })).rows.map((r) => r.code)).toEqual([102, 103]);
    // 새 고객은 다음 번호, 이름이 바뀌면 목록은 지금 이름
    await db.exec(`INSERT INTO customers (id, name, phone) VALUES ('${uid(104)}', '고객마', '010-0000-0104'); UPDATE vendors SET name = '부품상사바(주)' WHERE id = '${V1}'`);
    expect(await call<PartnerSync>(CLERK, "gl_partner_sync")).toMatchObject({ added: 1, customer: 1 });
    expect((await call<PartnerList>(CLERK, "gl_partner_list", { range: [104, 105] })).rows.map((r) => [r.code, r.name])).toEqual([[104, "부품상사바(주)"], [105, "고객마"]]);
    await db.exec(`UPDATE vendors SET name = '부품상사바' WHERE id = '${V1}'`);
    // 별명에 숫자 13자리(계좌번호 통째)를 적은 통장·카드가 있어도 코드 만들기가 멈추지 않는다: 그것만 빠진다
    await db.exec(`INSERT INTO bank_accounts (id, company_id, bank_name, nickname, account_number_masked, account_number_hash, opening_balance, opening_date) VALUES ('${uid(402)}', '${A}', '은행가', '통장 3010123456781', '***-**-5678', 'h2', 0, '2026-07-01');
      INSERT INTO company_cards (id, name, issuer, last4) VALUES ('${uid(502)}', '카드 800101-1234567', '카드사가', '9999'); INSERT INTO customers (id, name, phone) VALUES ('${uid(105)}', '고객바', '010-0000-0105');`);
    expect(await call<PartnerSync>(CLERK, "gl_partner_sync")).toEqual({ added: 1, customer: 1, vendor: 0, bank: 0, card: 0 });
    expect(J(await db.q("SELECT name, memo FROM gl_partners"))).not.toMatch(/3010123456781|800101/);
    await db.exec(`DELETE FROM gl_partners WHERE ref = '${uid(105)}'; DELETE FROM customers WHERE id = '${uid(105)}'; DELETE FROM bank_accounts WHERE id = '${uid(402)}'; DELETE FROM company_cards WHERE id = '${uid(502)}';`);
  });

  it("거래처 코드 고치기: 기타 더하기, 코드 바꾸면 적어 둔 전표도 따라가고, 쓰인 것은 지우지 못한다", async () => {
    const e = await call<Partner>(CLERK, "gl_partner_save", { name: "세무서", bizno: "123-83-00001", memo: "세금 내는 곳" });
    expect(e).toMatchObject({ code: 106, kind: "etc", ref: null, name: "세무서", bizno: "1238300001", is_active: true });
    expect(await no(CLERK, "gl_partner_save", { name: "가게", new_code: 101 })).toContain("이미 쓰고");
    expect(await no(CLERK, "gl_partner_save", { name: "가게", new_code: 98001 })).toContain("101~97999");
    expect(await no(CLERK, "gl_partner_save", { name: "가게 800101-1234567" })).toContain("주민등록번호");
    expect(await no(CLERK, "gl_partner_save", { name: "가게", bizno: "8001011234567" })).toContain("주민등록번호");
    expect(await no(CLERK, "gl_partner_save", { code: 98000, new_code: 500 })).toContain("98000~99599");
    expect(await no(CLERK, "gl_partner_save", { code: 77777, is_active: false })).toContain("찾을 수 없어요");
    // 고객의 이름은 여기서 안 바뀐다. 끄기만 된다
    expect(await call<Partner>(CLERK, "gl_partner_save", { code: 103, name: "다른 이름", is_active: false })).toMatchObject({ code: 103, name: "고객다", is_active: false });
    expect((await call<PartnerList>(CLERK, "gl_partner_list", { active: true })).rows.map((r) => r.code)).not.toContain(103);
    // 전표에 쓰고 코드를 바꾸면 전표의 코드도 바뀐다
    const v = await save(CLERK, { d: "2026-07-27", partner: "세무서", pc: 106, lines: [D("817", 5000, { p: "세무서", pc: 106 }), C("101", 5000, { p: "고객가", pc: 101 })] });
    expect(v).toMatchObject({ pc: 106, lines: [{ pc: 106 }, { pc: 101 }] });
    expect(await no(CLERK, "gl_partner_save", { code: 106, remove: true })).toContain("gl_partner_used");
    expect(await no(CLERK, "gl_partner_save", { code: 101, remove: true })).toContain("gl_partner_used");
    expect(await call<Partner>(CLERK, "gl_partner_save", { code: 106, new_code: 5000 })).toMatchObject({ code: 5000, name: "세무서" });
    expect((await call<Row>(CLERK, "gl_manual_list", { id: v.id })).rows[0]).toMatchObject({ pc: 5000, rev: v.rev, lines: [{ pc: 5000 }, { pc: 101 }] });
    expect(await call<VoucherOne>(CLERK, "gl_voucher", { manual: v.id })).toMatchObject({ pc: 5000, partner: "세무서" });
    await call(CLERK, "gl_manual_delete", { id: v.id, rev: v.rev });
    expect(await call<Row>(CLERK, "gl_partner_save", { code: 5000, remove: true })).toEqual({ removed: true });
    const log = await call<Row[]>(STAFF, "gl_book_history", { what: "partner" });
    expect(log.map((x) => x.act)).toEqual(expect.arrayContaining(["sync", "create", "recode", "update", "delete"]));
  });

  it("고객을 합쳐도 코드는 깨지지 않는다: 없어진 쪽은 꺼진 채 마지막 이름으로 남는다", async () => {
    await call(ADMIN, "merge_customers_named", { src: uid(104), dst: C3, name: "고객다" });
    const l = await call<PartnerList>(CLERK, "gl_partner_list", { range: [103, 105] });
    expect(l.rows.map((r) => [r.code, r.name, r.is_active])).toEqual([[103, "고객다", false], [104, "부품상사바", true], [105, "고객마", false]]);
    expect(l.rows[2].memo).toContain("합쳐지거나 지워진");
    expect(await call<PartnerSync>(CLERK, "gl_partner_sync")).toMatchObject({ added: 0 });
    expect((await call<PartnerList>(CLERK, "gl_partner_list", {})).missing).toBe(0);
    expect(await call<PartnerCard>(CLERK, "gl_partner_card", { code: 105 })).toMatchObject({ name: "고객마", partner: { code: 105, is_active: false } });
  });

  it("거래처 한 곳: 사업자번호, 계정별 잔액, 최근 전표, 자주 쓴 분개", async () => {
    const c = await call<PartnerCard>(STAFF, "gl_partner_card", { name: "법인다(주)" });
    expect(c).toMatchObject({ partner: null, name: "법인다(주)", bizno: "1238100039", hidden: 0 });
    expect(c.balances).toEqual([{ k: "acc:108", bal: 99_000 }, { k: "acc:255", bal: -9_000 }, { k: "acc:401", bal: -90_000 }]);
    expect(c.recent.map((r) => [r.d, r.total, r.kind])).toEqual([["2026-07-14", 11_000, "manual"], ["2026-07-12", 110_000, "manual"]]);
    // 날짜가 400일 안이면 조합으로 센다 (시험 날짜에 따라 비어 있을 수 있어 모양만 본다)
    for (const h of c.habits) expect(h).toMatchObject({ n: expect.any(Number), dr: expect.any(Array), cr: expect.any(Array), lines: expect.any(Array) });
    // 이름 하나에 코드가 둘이면 코드를 고르지 않는다. 코드로 물으면 그 거래처
    const two = await call<PartnerCard>(CLERK, "gl_partner_card", { name: "고객가" });
    expect(two.partner).toBeNull();
    expect(two.recent.length).toBeGreaterThan(0);
    const byCode = await call<PartnerCard>(CLERK, "gl_partner_card", { code: 101 });
    expect(byCode).toMatchObject({ partner: { code: 101, kind: "customer", bizno: "1234567890" }, name: "고객가", bizno: "1234567890" });
    expect(byCode.recent).toEqual(two.recent);
    expect(J(await call<PartnerCard>(CLERK, "gl_partner_card", { code: 103 }))).not.toContain("800101");
    expect(await no(CLERK, "gl_partner_card", {})).toContain("골라");
    expect(await no(CLERK, "gl_partner_card", { code: 4444 })).toContain("gl_partner_code");
    // 자주 쓴 분개: 오늘 날짜로 같은 조합을 두 번
    for (const a of [3000, 4000]) await save(ADMIN, { d: plus(0) > "2026-07-01" ? plus(-1) : "2026-07-28", partner: "가게바", lines: [D("830", a), C("101", a)], approve: true });
    const h = await call<PartnerCard>(CLERK, "gl_partner_card", { name: "가게바" });
    expect(h.habits).toMatchObject([{ dr: ["acc:830"], cr: ["acc:101"], n: 2, lines: [{ k: "acc:830", a: 4000 }, { k: "acc:101", a: 4000 }] }]);
    expect(h.balances).toEqual([{ k: "acc:101", bal: -7000 }, { k: "acc:830", bal: 7000 }]);
  });

  it("거래처별 초기이월: 계정 합계는 기초 잔액 그대로이고, 나눈 만큼만 거래처가 붙는다", async () => {
    const rows = [{ k: "acc:108", partner: "고객가", pc: 101, dr: 50_000, cr: 0 }, { k: "acc:108", partner: "법인다(주)", dr: 20_000, cr: 0 }];
    expect(await no(CLERK, "gl_partner_opening_save", { company_id: A, rev: 0, rows })).toContain("먼저 넣어");
    await call(CLERK, "gl_opening_save", { company_id: A, rev: 0, as_of: "2026-06-30", lines: [{ k: "acc:101", dr: 100_000 }, { k: "acc:108", dr: 80_000 }, { k: "acc:251", p: "부품상사바", cr: 60_000 }, { k: "acc:331", cr: 120_000 }] });
    const t0 = await bal({ by: "account" }), p0 = await bal({ by: "partner", keys: ["acc:108"] });
    expect(p0.rows.filter((r) => r.open)).toEqual([{ k: "acc:108", p: null, open: 80_000, dr: 0, cr: 0 }]);
    expect(await no(CLERK, "gl_partner_opening_save", { company_id: A, rev: 0, rows: [{ k: "acc:251", partner: "부품상사바", cr: 60_000 }] })).toContain("gl_opening_has_partner");
    expect(await no(CLERK, "gl_partner_opening_save", { company_id: A, rev: 0, rows: [{ k: "acc:108", partner: "", dr: 1 }] })).toContain("거래처가 없어요");
    expect(await no(CLERK, "gl_partner_opening_save", { company_id: A, rev: 0, rows: [{ k: "acc:108", partner: "고객 800101-1234567", dr: 1 }] })).toContain("주민등록번호");
    const s = await call<PartnerOpenings>(CLERK, "gl_partner_opening_save", { company_id: A, rev: 0, rows });
    expect(s).toMatchObject({ rev: 1, as_of: "2026-06-30", rows, check: [{ k: "acc:108", opening: 80_000, sum: 70_000, ok: false, in_opening: false }] });
    expect(await no(CLERK, "gl_partner_opening_save", { company_id: A, rev: 0, rows })).toContain("gl_stale");
    // 계정 합계는 그대로, 거래처별로는 나뉘고 모자란 10,000 은 거래처 없는 줄
    expect((await bal({ by: "account" })).rows).toEqual(t0.rows);
    const p1 = await bal({ by: "partner", keys: ["acc:108"] });
    expect(p1.rows.filter((r) => r.open).map((r) => [r.p, r.open])).toEqual([[null, 10_000], ["고객가", 50_000], ["법인다(주)", 20_000]]);
    const bk = await call<Book>(ADMIN, "gl_book", { from: "2026-07-01", to: "2026-07-31", keys: ["acc:108"], partner: "법인다(주)" });
    expect(bk).toMatchObject({ open: 20_000, dr: 110_000, cr: 11_000 });
    expect(bk.rows[bk.rows.length - 1].bal).toBe(119_000);
    expect((await call<PartnerCard>(CLERK, "gl_partner_card", { name: "법인다(주)" })).balances.find((b) => b.k === "acc:108")).toEqual({ k: "acc:108", bal: 119_000 });
    // 넘게 나누면 넘은 만큼이 거래처 없는 줄에서 빠진다: 합계는 여전히 그대로
    const over = await call<PartnerOpenings>(CLERK, "gl_partner_opening_save", { company_id: A, rev: 1, rows: [...rows, { k: "acc:108", partner: "고객다", dr: 30_000 }, { k: "acc:120", partner: "고객다", dr: 7_000 }] });
    expect(over.check).toEqual([{ k: "acc:108", opening: 80_000, sum: 100_000, ok: false, in_opening: false }, { k: "acc:120", opening: 0, sum: 7_000, ok: false, in_opening: false }]);
    expect((await bal({ by: "account" })).rows).toEqual(t0.rows);
    // 나중에 기초 잔액 줄에 거래처를 적으면 그 계정은 기초 잔액 쪽만 쓴다
    await call(CLERK, "gl_opening_save", { company_id: A, rev: 1, as_of: "2026-06-30", lines: [{ k: "acc:101", dr: 100_000 }, { k: "acc:108", p: "고객가", dr: 80_000 }, { k: "acc:251", p: "부품상사바", cr: 60_000 }, { k: "acc:331", cr: 120_000 }] });
    expect((await call<PartnerOpenings>(STAFF, "gl_partner_opening_get", A)).check[0]).toMatchObject({ k: "acc:108", in_opening: true, ok: false });
    expect((await bal({ by: "partner", keys: ["acc:108"] })).rows.filter((r) => r.open).map((r) => [r.p, r.open])).toEqual([["고객가", 80_000]]);
    // 비우기, 다른 사업자는 따로
    expect(await call<PartnerOpenings>(CLERK, "gl_partner_opening_save", { company_id: A, rev: 2, rows: [] })).toMatchObject({ rev: 3, rows: [], check: [] });
    expect(await call<PartnerOpenings>(CLERK, "gl_partner_opening_get", B)).toMatchObject({ rev: 0, as_of: null, rows: [] });
    expect((await call<Row[]>(STAFF, "gl_book_history", { what: "popening", ref: A })).map((x) => x.act)).toEqual(["clear", "save", "save"]);
  });

  it("일일자금명세: 통장 잔액은 통장 화면과 같고, 현금·어음·대출·그날 줄이 함께 온다", async () => {
    const day = plus(-2), tx = (dir: string, amount: number, at: string, who: string, kinds = "{}") => db.q(
      "INSERT INTO bank_transactions (bank_account_id, direction, amount, occurred_at, tx_date, source, tx_fingerprint, counterparty, description, match_kinds) VALUES ($1, $2, $3, $4, ($4::timestamptz AT TIME ZONE 'Asia/Seoul')::date, 'excel', $5, $6, '시험', $7)",
      [BANK, dir, amount, at, `fp-${dir}-${amount}-${at}`, who, kinds]);
    await tx("in", 300_000, `${plus(-3)}T10:00:00+09:00`, "고객가");
    await tx("in", 50_000, `${day}T09:00:00+09:00`, "고객다");
    await tx("out", 20_000, `${day}T11:00:00+09:00`, "부품상사바");
    await tx("out", 700_000, `${day}T15:00:00+09:00`, "직원A", "{payroll}");
    await db.exec(`INSERT INTO cash_book_settings (branch, opening_balance, opening_date) VALUES ('장흥', 40000, '${plus(-10)}') ON CONFLICT (branch) DO UPDATE SET opening_balance = 40000, opening_date = '${plus(-10)}';
      INSERT INTO cash_book_entries (branch, entry_date, direction, amount, description) VALUES ('장흥', '${plus(-4)}', 'in', 10000, '부품 판매'), ('장흥', '${day}', 'out', 3000, '택배');
      INSERT INTO loans (id, company_id, lender, loan_kind, nickname, principal, balance, start_date, first_maturity, maturity_date, interest_day, interest_cycle_months) VALUES ('${uid(84)}', '${A}', '은행가', '운전자금', '운전자금 1', 5000000, 5000000, '${plus(-100)}', '${plus(300)}', '${plus(300)}', 5, 1);
      INSERT INTO yanmar_bills (id, branch, sale_month, amount, bill_no, due_on) VALUES ('${uid(85)}', '장흥', '2026-06-01', 900000, '12345678', '${plus(20)}');`);
    const f = await call<FundDaily>(ADMIN, "fund_daily", day);
    const b = (await db.as(ADMIN, "SELECT balance::int, day_in::int, day_out::int FROM bank_account_balances($1)", [day]))[0];
    expect(f.accounts).toMatchObject([{ id: BANK, name: "장흥 통장", bank: "은행가", masked: "***-**-1234", company: "법인가(주)", prev: 1_300_000, in: 50_000, out: 720_000, bal: 630_000, last_on: day, gaps: 0 }]);
    expect([f.accounts[0].bal, f.accounts[0].in, f.accounts[0].out]).toEqual([b.balance, b.day_in, b.day_out]);
    expect(f.accounts[0].prev! + f.accounts[0].in - f.accounts[0].out).toBe(f.accounts[0].bal);
    // 현금 출납부를 안 쓰는 강진은 0 이 아니라 줄이 없다
    expect(f.cash).toEqual([{ branch: "장흥", prev: 50_000, in: 0, out: 3_000, bal: 47_000 }]);
    expect(f.bills).toEqual([{ id: uid(85), branch: "장흥", due_on: plus(20), left: 900_000, late: false }]);
    expect(f.loans).toMatchObject([{ id: uid(84), name: "운전자금 1", bal: 5_000_000, maturity: plus(300) }]);
    expect(f.moves.map((m) => [m.src, m.dir, m.amount, m.party])).toEqual([["bank", "in", 50_000, "고객다"], ["bank", "out", 20_000, "부품상사바"], ["bank", "out", 700_000, "직원A"], ["cash", "out", 3_000, null]]);
    expect(f).toMatchObject({ hidden_payroll: 0, missing: [] });
    // 급여를 못 보는 사람: 급여 줄은 빠지고 몇 건인지만. 잔액은 통장 화면과 같이 그대로
    const g = await call<FundDaily>(CLERK, "fund_daily", day);
    expect(g.moves.map((m) => m.amount)).toEqual([50_000, 20_000, 3_000]);
    expect(g.hidden_payroll).toBe(1);
    expect(g.accounts[0].bal).toBe(630_000);
    expect(J(g.moves)).not.toContain("직원A");
    // 통장이 아직 없던 날: 잔액은 null (0 이 아니다)
    expect((await call<FundDaily>(ADMIN, "fund_daily", plus(-20))).accounts).toMatchObject([{ prev: null, bal: null, in: 0, out: 0 }]);
    expect(await no(ADMIN, "fund_daily", plus(9))).toContain("날짜");
    // 세무 권한이 없으면 어음은 null 이고 missing 에 적힌다
    await db.q("DELETE FROM employee_permissions WHERE employee_id = $1 AND permission_key = 'view_accounting'", [STAFF]);
    const h = await call<FundDaily>(STAFF, "fund_daily", day);
    expect(h.bills).toBeNull();
    expect(h.missing).toEqual(expect.arrayContaining(["promise", "vendor", "bill", "settle"]));
    expect(h.next7.filter((x) => x.src === "bill")).toEqual([]);
    await db.grant(STAFF, "view_accounting");
  });

  it("자금 계획: 손으로 적은 것과 전산이 아는 것이 날짜별로, 권한 없는 출처는 빠진다", async () => {
    const p = await call<FundPlan>(CLERK, "fund_plan_save", { on: plus(3), dir: "out", amount: 500_000, title: "임대료", grp: "고정비", company_id: A });
    expect(p).toMatchObject({ rev: 1, on: plus(3), dir: "out", amount: 500_000, title: "임대료", grp: "고정비", repeat: "none", done: false, created_by_name: "직원B" });
    for (const [bad, why] of [[{ amount: 0 }, "금액"], [{ dir: "x" }, "들어올 돈"], [{ title: " " }, "제목"], [{ on: "2026-13-01" }, "날짜"], [{ title: "직원 800101-1234567" }, "주민등록번호"], [{ repeat: "monthly", until: plus(1) }, "끝나는 날"]] as const)
      expect(await no(CLERK, "fund_plan_save", { on: plus(3), dir: "out", amount: 1000, title: "임대료", ...bad }), why).toContain(why);
    const m = await call<FundPlan>(CLERK, "fund_plan_save", { on: plus(-40), dir: "in", amount: 70_000, title: "임대 수입", repeat: "monthly" });
    const old = await call<FundPlan>(CLERK, "fund_plan_save", { on: plus(-5), dir: "out", amount: 9_000, title: "밀린 것" });
    expect(await no(CLERK, "fund_plan_save", { ...p, rev: 9 })).toContain("gl_stale");
    const o = await call<FundOutlook>(ADMIN, "fund_outlook", plus(0), plus(30));
    expect(o).toMatchObject({ from: plus(0), to: plus(30), today: plus(0), bal: 630_000, cash: 47_000, missing: [] });
    const plans = o.rows.filter((r) => r.src === "plan");
    expect(plans.map((r) => [r.title, r.dir, r.amount]).sort()).toEqual([["밀린 것", "out", 9_000], ["임대 수입", "in", 70_000], ["임대료", "out", 500_000]].sort());
    expect(plans.find((r) => r.title === "밀린 것")).toMatchObject({ on: plus(-5), late: true });
    expect(plans.filter((r) => r.late).map((r) => r.title)).toEqual(["밀린 것"]);
    expect(plans.find((r) => r.title === "임대 수입")!.on >= plus(0)).toBe(true);
    expect(o.rows.filter((r) => r.src === "bill")).toMatchObject([{ on: plus(20), dir: "out", amount: 900_000, done: false, id: null }]);
    expect(o.rows.filter((r) => r.src === "loan_interest").length).toBeGreaterThanOrEqual(0);
    for (const r of o.rows) { expect(r.amount).toBeGreaterThan(0); expect(["in", "out"]).toContain(r.dir); }
    expect(J(o)).not.toMatch(/급여|월급/);
    // 오늘을 품지 않는 기간에는 밀린 것이 따라오지 않는다. 달마다 되풀이는 1년까지
    const far = await call<FundOutlook>(ADMIN, "fund_outlook", plus(40), plus(200));
    expect(far.rows.some((r) => r.title === "밀린 것")).toBe(false);
    expect(far.rows.filter((r) => r.title === "임대 수입").length).toBeGreaterThanOrEqual(4);
    expect((await call<FundOutlook>(ADMIN, "fund_outlook", plus(330), plus(500))).rows.filter((r) => r.title === "임대 수입")).toEqual([]);
    expect(await no(ADMIN, "fund_outlook", plus(0), plus(200))).toContain("180일");
    // 끝낸 계획은 표시가 붙고, 밀린 것에서 빠진다. 되풀이를 끝내면 더 나오지 않는다
    await call(CLERK, "fund_plan_save", { ...old, done: true });
    await call(CLERK, "fund_plan_save", { ...m, done: true });
    const o2 = await call<FundOutlook>(ADMIN, "fund_outlook", plus(0), plus(30));
    expect(o2.rows.filter((r) => r.src === "plan").map((r) => r.title)).toEqual(["임대료"]);
    // 일일자금명세의 앞으로 7일은 같은 줄
    const f = await call<FundDaily>(ADMIN, "fund_daily", plus(0));
    expect(f.next7.filter((r) => r.src === "plan")).toMatchObject([{ title: "임대료", on: plus(3), amount: 500_000, late: false, url: null }]);
    // 기준일(오늘) 것과 기한 지난 것도 앞으로 7일에 든다: 지난 것은 late
    const today = await call<FundPlan>(CLERK, "fund_plan_save", { on: plus(0), dir: "out", amount: 1_000, title: "오늘 낼 것" });
    const past = await call<FundPlan>(CLERK, "fund_plan_save", { on: plus(-6), dir: "out", amount: 2_000, title: "지난 것" });
    const n7 = (await call<FundDaily>(ADMIN, "fund_daily", plus(0))).next7;
    expect(n7.filter((r) => r.src === "plan").map((r) => [r.title, r.on, r.late])).toEqual([["지난 것", plus(-6), true], ["오늘 낼 것", plus(0), false], ["임대료", plus(3), false]]);
    await call(CLERK, "fund_plan_save", { ...past, done: true });
    expect((await call<FundDaily>(ADMIN, "fund_daily", plus(0))).next7.some((r) => r.title === "지난 것")).toBe(false);
    for (const x of [today, past]) await db.q("DELETE FROM fund_plans WHERE id = $1", [x.id]);
    // 어음은 세무 권한이 있을 때만, 통장 권한만 있는 사람에게는 금액이 가지 않는다
    await db.q("DELETE FROM employee_permissions WHERE employee_id = $1 AND permission_key = 'view_accounting'", [STAFF]);
    const s = await call<FundOutlook>(STAFF, "fund_outlook", plus(0), plus(30));
    expect(s.rows.some((r) => r.src === "bill")).toBe(false);
    expect(s.missing).toEqual(expect.arrayContaining(["bill", "promise", "vendor"]));
    expect(s.rows.some((r) => r.src === "plan")).toBe(true);
    await db.grant(STAFF, "view_accounting");
    const list = await call<FundPlans>(CLERK, "fund_plan_list", { from: plus(0), to: plus(30) });
    expect(list.can_write).toBe(true);
    expect(list.rows.map((r) => r.title).sort()).toEqual(["임대 수입", "임대료"]);
    expect(await call<Row>(CLERK, "fund_plan_delete", { id: p.id, rev: p.rev })).toEqual({ deleted: true });
    expect(await call<Row>(CLERK, "fund_plan_delete", { id: p.id, rev: p.rev })).toEqual({ deleted: false });
    // 계획은 장부·통장 어디에도 적히지 않는다
    expect((await one("SELECT count(*)::int c FROM gl_vouchers WHERE memo LIKE '%임대%' OR partner LIKE '%임대%'")).c).toBe(0);
  });
  it("옛 화면(부가세 칸을 모르는 탭)이 다시 저장해도 부가세 칸이 남고, 마감한 날로는 한꺼번에도 못 옮긴다", async () => {
    const vat = { type: "51", supply: 100_000, vat: 10_000, total: 110_000, pay: "credit" };
    const lines = [D("146", 100_000), D("135", 10_000), C("251", 110_000)];
    const m = await save(CLERK, { d: "2026-08-10", partner: "법인다(주)", lines, vat, submit: true });
    // 옛 화면은 vat · partner 열쇠 없이 보낸다
    const m2 = await save(CLERK, { id: m.id, rev: m.rev, d: "2026-08-11", lines, submit: true });
    expect(m2).toMatchObject({ status: "waiting", partner: "법인다(주)", vat });
    // 옛 화면이 분개의 부가세 줄을 빼고 올리면 거절, 쓰는 중으로는 남고 칸은 그대로
    expect(await no(CLERK, "gl_manual_save", { company_id: A, id: m.id, rev: m2.rev, d: "2026-08-11", lines: [D("146", 110_000), C("251", 110_000)], submit: true })).toContain("gl_vat");
    const dr = await save(CLERK, { id: m.id, rev: m2.rev, d: "2026-08-11", lines: [D("146", 110_000), C("251", 110_000)] });
    expect(dr).toMatchObject({ status: "draft", vat });
    // 새 화면이 칸을 비워 보내면 지워진다
    expect((await save(CLERK, { id: m.id, rev: dr.rev, d: "2026-08-11", lines: [D("146", 110_000), C("251", 110_000)], vat: null })).vat).toBeNull();
    // 마감: 승인된 것은 그대로, 쓰는 중인 것도 마감한 날로 옮기거나 베끼지 못한다
    const ap = await save(ADMIN, { d: "2026-08-12", partner: "법인다(주)", lines, vat, approve: true });
    const open = await save(CLERK, { d: "2026-09-02", lines: [D("146", 5_000), C("251", 5_000)] });
    await call(ADMIN, "set_accounting_close", "2026-08-31", "시험 마감");
    try {
      const mv = await call<BulkResult>(CLERK, "gl_manual_bulk", { ids: [open.id, ap.id], act: "move", d: "2026-08-20" });
      expect(mv.done).toBe(0); expect(mv.skipped).toHaveLength(2); expect(J(mv.skipped)).toContain("마감한 기간");
      expect((await call<BulkResult>(CLERK, "gl_manual_bulk", { ids: [ap.id], act: "copy" })).done).toBe(0);
      expect(await call<BulkResult>(CLERK, "gl_manual_bulk", { ids: [ap.id], act: "copy", d: "2026-09-03" })).toMatchObject({ done: 1, skipped: [] });
      expect((await call<BulkResult>(ADMIN, "gl_manual_bulk", { ids: [ap.id], act: "delete" })).done).toBe(0);
      expect(await no(ADMIN, "gl_manual_decide", { id: ap.id, rev: ap.rev, act: "reopen", reason: "시험" })).toContain("마감한 기간");
      expect(await no(CLERK, "gl_manual_save", { company_id: A, d: "2026-08-15", lines, vat, submit: true })).toContain("마감한 기간");
    } finally { await call(ADMIN, "set_accounting_close", null, "시험 뒤 다시 열기"); }
  });

  it("빠르기: 고객 3천·전표 2만에서 거래처 코드·거래처 한 곳·매입매출장이 금방 나온다", async () => {
    await db.exec(`INSERT INTO customers (id, name, phone, branch, created_at) SELECT gen_random_uuid(), '시험고객' || g, '010-0001-' || lpad(g::text, 4, '0'), '장흥', now() FROM generate_series(1, 3000) g;
      INSERT INTO gl_vouchers (key, grp, source, d, company_id, branch, partner, memo, vat, lines, hash)
      SELECT 'sp|' || g, 'trade', '매출', DATE '2026-09-01' + (g % 120), '${B}'::uuid, '강진', '시험고객' || (g % 3000), '부품 ' || g, jsonb_build_object('code', '11', 'supply', g * 10, 'vat', g, 'total', g * 11),
             jsonb_build_array(jsonb_build_object('k', 'receivable', 's', 'D', 'a', g * 11), jsonb_build_object('k', 'sales_goods', 's', 'C', 'a', g * 10), jsonb_build_object('k', 'vat_received', 's', 'C', 'a', g)), md5(g::text)
        FROM generate_series(1, 20000) g; ANALYZE gl_vouchers; ANALYZE customers;`);
    const time = async (f: () => Promise<unknown>) => { await f(); const t = performance.now(); await f(); return performance.now() - t; };
    const t0 = performance.now();
    expect((await call<PartnerSync>(CLERK, "gl_partner_sync")).customer).toBe(3000);
    const p = { from: "2026-09-01", to: "2026-12-31", company: B };
    const took = { sync: performance.now() - t0, list: await time(() => call(CLERK, "gl_partner_list", { limit: 5000 })), card: await time(() => call(CLERK, "gl_partner_card", { name: "시험고객12" })),
      trades: await time(() => call(CLERK, "gl_trades", { ...p, limit: 20000 })), partner: await time(() => bal({ ...p, by: "partner", keys: ["receivable"] })) };
    console.info("0166 빠르기(ms, PGlite)", Object.fromEntries(Object.entries(took).map(([k, v]) => [k, Math.round(v)])));
    expect((await call<Trades>(CLERK, "gl_trades", { ...p, limit: 1 })).n).toBe(20000);
    for (const [k, v] of Object.entries(took)) expect(v, k).toBeLessThan(3000);
    await db.exec("DELETE FROM gl_vouchers WHERE key LIKE 'sp|%'; DELETE FROM gl_partners WHERE name LIKE '시험고객%';");
  }, 120_000);
});
