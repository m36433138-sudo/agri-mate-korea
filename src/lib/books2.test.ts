/** 월 손익 묶기 · 장부 자산 · 세무사 꾸러미 내용 · 한글 이름 zip. 이름과 금액은 모두 꾸민 것 */
import { describe, expect, it } from "vitest";
import { ACCOUNT_DEFAULTS } from "./douzoneExport";
import { ALL_ACCOUNTS, glAccountMap, glKey, isSure, plGroup, toVouchers, type GlVoucher } from "./glAccounts";
import { assetPayload, assetProblems, emptyAsset, preview, schedule, type FixedAsset } from "./fixedAssets";
import { addMonth, buildPl, diffText, monthsOf, plIncomplete, plNotes, plRange, plSheetRows, trialRows, type GlSums } from "./profitLoss";
import { assetSheet, buildPackFiles, packName, paySheet, vatKeysIn, type PackInput, type PayTotal, type TaxPack } from "./taxPackage";
import { makeZip } from "./zip";

const accounts = glAccountMap([{ key: "exp:접대", code: "8130", name: "접대비(판)" }]);
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const row = (ym: string, k: string, dr: number, cr: number) => ({ ym, grp: "trade", k, dr, cr });
const sums = (x: Partial<GlSums> = {}): GlSums => ({
  from: "2026-08-01", to: "2026-08-31", start_on: "2026-07-01", ran_at: null,
  rows: [row("2026-08", "sales_machine", 0, 1000), row("2026-08", "sales_goods", 100, 400), row("2026-08", "sales_discount", 50, 0), row("2026-08", "cogs:machine", 700, 0), row("2026-08", "cogs", 100, 0), row("2026-08", "pay:wage", 200, 0),
    row("2026-08", "exp:접대", 30, 0), row("2026-08", "exp:없는분류", 20, 0), row("2026-08", "exp:부품 매입", 999, 0), row("2026-08", "bank:interest_income", 0, 5), row("2026-08", "bank:loan_interest", 7, 0), row("2026-08", "receivable", 1400, 0), row("2026-08", "bank", 0, 2206)],
  unknown: { machines: 0, parts: 0, machine_price: 0, no_company: { all: 0, n: 0, sales: 0 }, no_branch: 0, pay_hidden: 0, pay_months: ["2026-08"], asset_months: ["2026-08"], adjusts: 0, parts_from: "2026-07-01", bank_pending: 0, loose: 0 }, ...x,
});

describe("월 손익", () => {
  it("판 돈 − 물건 값 − 월급 − 비용 = 번 돈. 부품 매입 지출은 재고라 비용이 아니다", () => {
    const p = buildPl(sums(), accounts);
    expect([p.sales, p.gross, p.net]).toEqual([1250, 450, 198]);
    expect(p.blocks.cost.lines.map((l) => [l.label, l.amount, l.sure])).toEqual([["접대", 30, true], ["기타", 20, isSure("exp:기타")]]);
    expect(p.blocks.cost.lines[0]).toMatchObject({ code: "8130", account: "접대비(판)" });
  });
  it("장부 시작 전은 원가를 다 모르니 남은 돈을 0이 아니라 모름으로", () => {
    const p = buildPl(sums({ start_on: "2026-12-01" }), accounts);
    expect(p).toMatchObject({ mj: true, sales: 1250, gross: null, net: null });
    expect(plSheetRows(sums({ start_on: "2026-12-01" }), accounts).at(-1)).toMatchObject({ 항목: "번 돈", 합계: "모름" });
  });
  it("부품을 팔았는데 원가 기록이 시작되기 전이면 물건 값을 0원으로 치지 않는다", () => {
    const u = { ...sums().unknown, parts_from: "2026-09-10" }, rows = [row("2026-08", "sales_goods", 0, 300)];
    expect(buildPl(sums({ unknown: u, rows }), accounts)).toMatchObject({ noCost: true, sales: 300, gross: null, net: null });
    expect(buildPl(sums({ unknown: u, rows: [row("2026-08", "sales_labor", 0, 300)] }), accounts)).toMatchObject({ noCost: false, net: 300 });
    expect(plNotes(sums({ from: "2026-01-01", unknown: { ...u, machines: 1 } }), "2026-09-20", { company: false, branch: false }).map((n) => n.key)).toEqual(["machines", "parts_from", "pay", "mj"]); // 시작일이 가운데 든 기간: 월급은 7월부터만 묻는다
  });
  it("엑셀에서도 모르는 원가와 없는 월급은 0이 아니다", () => {
    const u = { ...sums().unknown, parts_from: "2026-09-10" }, x = plSheetRows(sums({ from: "2026-08-01", to: "2026-09-30", unknown: u, rows: [row("2026-08", "sales_goods", 0, 300), row("2026-09", "sales_goods", 0, 100), row("2026-09", "cogs", 40, 0)] }), accounts);
    const at = (n: string) => x.find((r) => r.항목 === n)!;
    expect(at("물건 값")).toMatchObject({ "2026.08": "모름", "2026.09": 40 }); expect(at("월급·보험")).toMatchObject({ 합계: "없음" });
  });
  it("모르는 것을 말해 주고, 빠진 것이 있으면 온전하지 않다고 한다", () => {
    const ok = plNotes(sums(), "2026-10-01", { company: false, branch: false });
    expect(ok).toEqual([]);
    const u = { ...sums().unknown, machines: 2, pay_months: [], asset_months: [], no_company: { all: 3, n: 3, sales: 9 } };
    const all = plNotes(sums({ unknown: u }), "2026-10-01", { company: false, branch: false });
    expect(all.map((n) => n.key)).toEqual(["machines", "pay", "asset"]); expect(plIncomplete(all)).toBe(true); expect(all[0].text).toContain("2대");
    expect(plNotes(sums({ unknown: u }), "2026-10-01", { company: true, branch: false }).map((n) => n.key)).toEqual(["machines", "no_company", "pay_company", "asset"]);
    expect(plNotes(sums({ unknown: u }), "2026-08-15", { company: false, branch: false }).some((n) => n.key === "pay")).toBe(false); // 아직 안 끝난 달은 묻지 않는다
  });
  it("엑셀의 달 칸을 더하면 합계 칸이고, 손익표 전체가 시산표와 맞는다", () => {
    const s = sums({ from: "2026-07-01", rows: [...sums().rows, row("2026-07", "sales_goods", 0, 300), row("2026-07", "receivable", 300, 0)] }), rows = plSheetRows(s, accounts);
    for (const r of rows) expect(Number(r["2026.07"]) + Number(r["2026.08"]), String(r.항목)).toBe(r.합계);
    const t = trialRows(s, accounts); expect(t.reduce((n, r) => n + r.dr - r.cr, 0)).toBe(s.rows.reduce((n, r) => n + r.dr - r.cr, 0));
  });
  it("기간과 견줌 말", () => {
    expect(plRange("2028-02", "month")).toEqual(["2028-02-01", "2028-02-29"]); expect(plRange("2026-08", "ytd")).toEqual(["2026-01-01", "2026-08-31"]);
    expect(addMonth("2026-01", -1)).toBe("2025-12"); expect(monthsOf("2025-11-01", "2026-02-28")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(diffText(150, 100, won)).toEqual({ text: "50원 늘었어요 (+50%)", up: true }); expect(diffText(-50, 100, won)?.text).toBe("150원 줄었어요"); expect(diffText(null, 1, won)).toBeNull(); expect(diffText(5, 5, won)).toMatchObject({ text: "그대로", up: null });
  });
});

describe("계정", () => {
  it("열쇠가 겹치지 않고, 결산 전표 계정은 원가 말고 모두 세무사 확인 전", () => {
    expect(new Set(ALL_ACCOUNTS.map((a) => a.key)).size).toBe(ALL_ACCOUNTS.length); expect(ALL_ACCOUNTS.length).toBeGreaterThan(ACCOUNT_DEFAULTS.length);
    for (const k of ["pay:wage", "asset:dep", "bank:owner_out", "bank:loan_interest"]) expect(isSure(k), k).toBe(false);
    expect(isSure("pay:wage", true)).toBe(true); expect(glKey("exp:이상한것")).toBe("exp:기타"); expect(plGroup("vat_paid")).toBeNull(); expect(ALL_ACCOUNTS.every((a) => a.key.length <= 40)).toBe(true);
  });
});

describe("장부 자산", () => {
  const f = emptyAsset({ name: "트럭", acquired_on: "2026-07-15", cost: "24,000,000", method: "정액", life_years: "5" });
  it("적다 만 것을 알려 주고, 미리보기는 남는 값 1,000원까지", () => {
    expect(assetProblems(emptyAsset())).toHaveLength(3); expect(assetProblems({ ...f, life_years: "" })).toEqual(["몇 해로 나눌지 1~60 사이로 적어 주세요"]); expect(assetProblems({ ...f, method: "정률" })[0]).toContain("상각률");
    expect(assetProblems({ ...f, category: "토지", life_years: "" })).toEqual([]); expect(assetProblems({ ...f, disposed_on: "2026-01-01" })).toEqual(["판 날이 산 날보다 빨라요"]);
    expect(preview(f, "2026-08-20")).toMatchObject({ first: { amount: 400_000 }, last: { m: "2031-06-01", accumulated: 23_999_000 }, now: 800_000, left: 23_200_000 });
    expect(assetPayload({ ...f, method: "정률", rate: "45.1" })).toMatchObject({ rate: 0.451, cost: 24_000_000, life_years: 5 });
  });
  it("값이 1,000원보다 작거나 이미 다 나눴으면 더 나누지 않는다", () => {
    expect(schedule({ acquired_on: "2026-01-01", cost: 900, method: "정액", life_years: 1 }, "2030-01-01")).toEqual([]);
    expect(schedule({ acquired_on: "2020-01-01", cost: 5_000_000, method: "정액", life_years: 5, opening_accumulated: 4_999_000, opening_on: "2025-12-31" }, "2030-01-01")).toEqual([]);
  });
});

const pack = (x: Partial<TaxPack> = {}): TaxPack => ({ id: "p", company_id: "a", company: "법인가(주)", period_from: "2026-07-01", period_to: "2026-12-31", version: 2, totals: { n: 2, sales: 1100, buys: 0, flagged: 1 }, notes: [{ q: "영수증 900101-1234567", a: null, by: "직원B", on: "2026-12-01" }], made_by_name: "직원B", made_at: "2027-01-02T00:00:00Z", sent_on: null, sent_how: null, sent_by_name: null, ...x });
const v = (x: Partial<GlVoucher>): GlVoucher => ({ id: "1", key: "k", kind: "auto", grp: "trade", source: "매출", origin_type: null, origin_id: null, d: "2026-08-01", company_id: "a", branch: null, partner: "고객가", bizno: null, memo: "부품", vat: { code: "11", supply: 1000, vat: 100, total: 1100 }, flags: [], lines: [{ k: "receivable", s: "D", a: 1100 }, { k: "sales_goods", s: "C", a: 1000 }, { k: "vat_received", s: "C", a: 100 }], frozen: false, for_month: null, total: 1100, updated_at: "", detail: null, ...x });
const pay = (x: Partial<PayTotal>): PayTotal => ({ company_id: "a", branch: "장흥", pay_month: "2026-08-01", pay_date: "2026-09-10", headcount: 3, gross: 100, nontax: 10, income_tax: 5, local_tax: 1, emp_insurance: 9, co_insurance: 9, other_deduct: 0, net: 85, ...x });
const input = (x: Partial<PackInput> = {}): PackInput => ({ pack: pack(), changed: null, today: "2027-01-02", closedThrough: "2026-12-31", startOn: "2026-07-01", vouchers: [v({})], hidden: 0, accounts, sums: sums(), vat: [], assets: [], pay: [], stock: [], stockNote: null, ...x });

describe("세무사 꾸러미", () => {
  it("신고 기간이 통째로 들어 있을 때만 그 부가세 자료를 넣는다", () => {
    expect(vatKeysIn("2026-07-01", "2026-12-31")).toEqual(["2026h2"]); expect(vatKeysIn("2026-01-01", "2026-12-31")).toEqual(["2026h1", "2026h2"]); expect(vatKeysIn("2026-10-01", "2026-12-31")).toEqual(["2026q4"]); expect(vatKeysIn("2026-08-01", "2026-08-31")).toEqual([]);
  });
  it("급여는 이름 없는 합계로, 지점은 합치고, 다섯 명보다 적으면 볼 수 없는 사람 묶음에는 금액이 없다", () => {
    const rows = [pay({}), pay({ branch: "강진", headcount: 1 }), pay({ company_id: "b" }), pay({ pay_month: "2026-05-01" })];
    expect(paySheet(rows, "a", "2026-07-01", "2026-12-31", false)).toMatchObject([{ 귀속월: "2026-08", 사람수: 4, 지급합계: 200, 실지급: 170 }]);
    const less = paySheet(rows, "a", "2026-07-01", "2026-12-31", true); expect(less).toHaveLength(1); expect(JSON.stringify(less)).not.toMatch(/200|170/);
  });
  it("파일 차례와 안내, 차변 = 대변, 금액 모르는 전표는 따로, 주민번호는 어디서도 가린다", () => {
    const files = buildPackFiles(input({ vouchers: [v({ partner: "고객가 900101-1234567" }), v({ key: "m", source: "기계 원가", lines: [], vat: null, flags: ["기계 원가 모름"], total: 0 }), v({ key: "z", kind: "adjust", source: "정정", vat: null, for_month: "2026-07-01", lines: [{ k: "cogs:machine", s: "D", a: 5 }, { k: "inventory", s: "C", a: 5 }], detail: [{ source: "기계 원가", d: "2026-07-03", partner: null, was: 0, now: 5, why: "금액이 바뀜" }] })], stock: [{ name: "장흥 합계", rows: [] }], vat: [{ label: "2026년 2기", sheets: [{ name: "안내", rows: [] }] }] }));
    expect(files.map((f) => f.path)).toEqual(["01_안내.xlsx", "02_전표.xlsx", "03_부가세_2026년2기.xlsx", "04_손익.xlsx", "05_장부자산.xlsx", "06_급여합계.xlsx", "07_재고.xlsx"]);
    const text = JSON.stringify(files); expect(text).not.toContain("1234567"); expect(text).toContain("900101-1******"); expect(text).toContain("맞음 (1,105원)");
    const sheet = (f: number, n: string) => files[f].sheets.find((s) => s.name === n)!.rows;
    expect(sheet(1, "금액 모름")).toHaveLength(1); expect(sheet(1, "매입매출")).toHaveLength(1); expect(sheet(1, "정정")).toMatchObject([{ 어느달것: "2026-07", 전: 0, 후: 5 }]);
    expect(sheet(0, "확인할 것")).toMatchObject([{ 확인할것: "기계 원가 모름", 건수: 1 }]); expect(sheet(0, "들어 있는 파일").length).toBe(6);
    expect(files.every((f) => f.sheets.every((s) => s.name.length <= 31))).toBe(true); expect(packName(pack({ company: "법인/가" }))).toBe("세무사꾸러미_법인가_2026-07_2026-12_2.zip");
  });
  it("장부 자산은 그 사업자 것만, 이 기간 몫과 남은 값", () => {
    const a = { id: "x", company_id: "a", name: "트럭", category: "차량", acquired_on: "2026-07-01", cost: 6_001_000, method: "정액", life_years: 5, rate: null, confirmed: false, opening_accumulated: 0, opening_on: null, disposed_on: null, disposed_amount: null, branch: null } as unknown as FixedAsset;
    expect(assetSheet([a, { ...a, company_id: "b" }], "a", "2026-08-01", "2026-09-30")).toMatchObject([{ 이기간상각: 200_032, 상각누계: 300_048, 남은값: 6_001_000 - 300_048, 비고: "내용연수·방법 세무사 확인 전" }]);
  });
  it("저장된 전표의 번호는 날마다 1부터, 모르는 지출 분류는 기타", () => {
    const out = toVouchers([v({ key: "b", source: "지출", vat: null, lines: [{ k: "exp:없는것", s: "D", a: 1 }, { k: "cash", s: "C", a: 1 }] }), v({ key: "a" }), v({ key: "c", d: "2026-08-02" })], accounts);
    expect(out.map((x) => [x.date, x.no, x.source])).toEqual([["2026-08-01", 1, "매출"], ["2026-08-01", 2, "지출"], ["2026-08-02", 1, "매출"]]); expect(out[1].lines[0].key).toBe("exp:기타");
  });
});

describe("zip", () => {
  it("한글 이름은 UTF-8 표시를 켜고, 영문 이름은 예전 그대로다", async () => {
    const date = new Date(2026, 0, 1), ko = await makeZip([{ path: "가.xlsx", data: new Uint8Array([1, 2]) }], { store: true, date }), en = await makeZip([{ path: "a.txt", text: "hi" }], { store: true, date });
    const flag = (b: Uint8Array) => new DataView(b.buffer).getUint16(6, true);
    expect(flag(ko)).toBe(0x0800); expect(flag(en)).toBe(0); expect(new TextDecoder().decode(ko.slice(30, 38))).toBe("가.xlsx"); expect([...ko.slice(38, 40)]).toEqual([1, 2]);
  });
});
