import { describe, expect, it } from "vitest";
import { buildChart } from "./chart";
import { glAccountMap } from "./glAccounts";
import type { BookLine, ManualVoucher } from "./ledgerBooks";
import {
  afterAmount, amountSide, copyRow, dateOf, dayOf, dropRow, fillRow, findDups, gubunOfKey, habitRows, habitText, hasDiff, insertRow, isBlank, lastDay, linesOf, modeFor, newRow, newVoucher, nextCol, prevCell, rowsOf, setGubun,
  sheetDraftProblems, sheetOrder, sheetPayload, sheetSnap, sheetSubmitProblems, sheetTotals, sheetVoucher, VAT_LOCK, type Gubun, type SheetRow, type SheetVoucher,
} from "./entrySheet";

const chart = buildChart(glAccountMap([]), []);
const ctx = { chart, today: "2027-03-10", startOn: "2026-12-01", closedThrough: "2027-01-31" };
const R = (g: Gubun, code: string, amount: number, over: Partial<SheetRow> = {}) => newRow(g, { code, amount, ...over });
const V = (rows: SheetRow[], over: Partial<SheetVoucher> = {}): SheetVoucher => ({ ...newVoucher(5, { company_id: "co1", branch: "장흥" }), rows, ...over });
const L = (s: "D" | "C", code: string, a: number, over: Partial<BookLine> = {}): BookLine => ({ k: `acc:${code}`, s, a, ...over });
const can = { write: true, approve: false };

describe("구분", () => {
  it("1~6 과 차·대 글자를 읽는다", () => {
    expect([..."123456"].map(gubunOfKey)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(gubunOfKey("차")).toBe(3); expect(gubunOfKey("대")).toBe(4); expect(gubunOfKey("7")).toBeNull(); expect(gubunOfKey("a")).toBeNull();
  });
  it("금액은 출금·차변·결차가 차변 칸, 입금·대변·결대가 대변 칸", () => {
    expect(([1, 2, 3, 4, 5, 6] as Gubun[]).map(amountSide)).toEqual(["D", "C", "D", "C", "D", "C"]);
  });
});

describe("줄과 전표 줄", () => {
  it("출금은 현금 대변 줄이, 입금은 현금 차변 줄이 저절로 붙는다", () => {
    expect(linesOf([R(1, "813", 55000, { partner: " 식당차 ", memo: "점심" })])).toEqual([{ k: "acc:813", s: "D", a: 55000, p: "식당차", m: "점심" }, { k: "acc:101", s: "C", a: 55000, p: "식당차", m: "점심" }]);
    expect(linesOf([R(2, "901", 1200)]).map((l) => [l.k, l.s])).toEqual([["acc:901", "C"], ["acc:101", "D"]]);
  });
  it("빈 줄은 빼고, 결산 줄은 t: c 로 적는다", () => {
    const lines = linesOf([R(5, "818", 500000), newRow(3), R(6, "209", 500000)]);
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => l.t)).toEqual(["c", "c"]);
    expect(linesOf([R(3, "815", 1)])[0].t).toBeUndefined();
  });
  it("현금과 한 줄인 전표는 출금·입금 한 줄로 접는다", () => {
    const out = rowsOf([L("D", "813", 55000, { p: "식당차", m: "점심" }), L("C", "101", 55000)], chart);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ g: 1, code: "813", partner: "식당차", memo: "점심", amount: 55000 });
    expect(rowsOf([L("D", "101", 1200), L("C", "901", 1200)], chart)[0]).toMatchObject({ g: 2, code: "901" });
  });
  it("현금 줄에 따로 적은 거래처나 적요가 있으면 접지 않는다 (접었다 저장하면 덮인다)", () => {
    expect(rowsOf([L("D", "813", 5, { p: "식당차" }), L("C", "101", 5, { p: "직원A" })], chart).map((r) => [r.g, r.partner])).toEqual([[3, "식당차"], [4, "직원A"]]);
    expect(rowsOf([L("D", "813", 5), L("C", "101", 5, { m: "금고" })], chart).map((r) => r.memo)).toEqual(["", "금고"]);
    expect(rowsOf([L("D", "813", 5, { p: "식당차", m: "점심" }), L("C", "101", 5, { p: "식당차", m: "점심" })], chart)).toHaveLength(1);
  });
  it("접지 않는 것: 줄이 셋, 금액이 다름, 현금끼리, 현금이 없음, 결산 줄", () => {
    expect(rowsOf([L("D", "813", 1), L("D", "135", 1), L("C", "101", 2)], chart).map((r) => r.g)).toEqual([3, 3, 4]);
    expect(rowsOf([L("D", "813", 2), L("C", "101", 1)], chart).map((r) => r.g)).toEqual([3, 4]);
    expect(rowsOf([L("D", "101", 1), L("C", "101", 1)], chart).map((r) => r.g)).toEqual([3, 4]);
    expect(rowsOf([L("D", "815", 1), L("C", "262", 1)], chart).map((r) => r.g)).toEqual([3, 4]);
    expect(rowsOf([{ ...L("D", "818", 1), t: "c" } as BookLine, { ...L("C", "101", 1), t: "c" } as BookLine], chart).map((r) => r.g)).toEqual([5, 6]);
  });
  it("접었다 펴도 같은 전표다", () => {
    const lines = [L("D", "822", 66000, { m: "주유" }), L("C", "101", 66000, { m: "주유" })];
    expect(linesOf(rowsOf(lines, chart)).map((l) => [l.k, l.s, l.a])).toEqual(lines.map((l) => [l.k, l.s, l.a]));
  });
});

describe("합계와 차액", () => {
  it("출금·입금은 양쪽에 세어 언제나 맞는다", () => {
    expect(sheetTotals([R(1, "813", 55000)])).toEqual({ dr: 55000, cr: 55000, diff: 0, balanced: true });
    expect(sheetTotals([R(3, "815", 180000), R(4, "262", 100000)])).toMatchObject({ diff: 80000, balanced: false });
    expect(sheetTotals([newRow(3)]).balanced).toBe(false);
  });
  it("차액전표: 빈 전표는 아니고 안 맞는 전표만", () => {
    expect(hasDiff(V([newRow(3)]))).toBe(false);
    expect(hasDiff(V([R(3, "815", 1)]))).toBe(true);
    expect(hasDiff(V([R(3, "815", 1), R(4, "262", 1)]))).toBe(false);
  });
  it("차액 채우기: 같은 갈래에서 구분을 바꿔서라도 메운다. 출금·입금은 그대로", () => {
    expect(fillRow([R(3, "815", 180000), newRow(4)], 1)[1]).toMatchObject({ g: 4, amount: 180000 });
    expect(fillRow([R(3, "815", 180000), newRow(3)], 1)[1]).toMatchObject({ g: 4, amount: 180000 });
    expect(fillRow([R(5, "818", 500), newRow(5)], 1)[1]).toMatchObject({ g: 6, amount: 500 });
    const cash = [R(1, "813", 0)]; expect(fillRow(cash, 0)).toBe(cash);
  });
});

describe("금액 칸에서 Enter", () => {
  it("출금·입금은 금액이 있으면 그 줄로 끝, 없으면 그 자리", () => {
    expect(afterAmount([R(1, "813", 55000)], 0).to).toBe("done");
    expect(afterAmount([R(2, "901", 0)], 0).to).toEqual({ row: 0, col: "amount" });
  });
  it("대체는 안 맞으면 모자란 쪽 구분으로 새 줄 (적요를 물려받는다), 맞으면 끝", () => {
    const a = afterAmount([R(3, "815", 180000, { memo: "전기요금" })], 0);
    expect(a.to).toEqual({ row: 1, col: "g" });
    expect(a.rows[1]).toMatchObject({ g: 4, memo: "전기요금", amount: 0 });
    expect(afterAmount([R(3, "815", 180000), R(4, "262", 180000)], 1).to).toBe("done");
  });
  it("빈 금액에서 Enter 는 차액을 채우고 끝낸다. 채울 것이 없으면 그 자리", () => {
    const a = afterAmount([R(3, "815", 180000), R(4, "262", 0)], 1);
    expect(a.rows[1].amount).toBe(180000); expect(a.to).toBe("done");
    expect(afterAmount([newRow(3)], 0).to).toEqual({ row: 0, col: "amount" });
  });
  it("결산 줄 다음 줄도 결산 구분이다", () => {
    expect(afterAmount([R(5, "818", 500)], 0).rows[1].g).toBe(6);
  });
  it("가운데 줄에서는 아랫줄로", () => {
    expect(afterAmount([R(3, "815", 100), R(3, "135", 10), R(4, "253", 0)], 0).to).toEqual({ row: 1, col: "g" });
  });
});

describe("구분 바꾸기와 줄 고치기", () => {
  it("출금·입금은 다른 줄이 비어 있을 때만: 빈 줄은 버린다", () => {
    const one = setGubun([R(3, "813", 100), newRow(4)], 0, 1);
    expect(one).toHaveLength(1); expect(one![0].g).toBe(1);
    expect(setGubun([R(3, "815", 100), newRow(4)], 1, 1)).toBeNull();
    expect(setGubun([R(1, "813", 100)], 0, 3)![0].g).toBe(3);
  });
  it("줄 넣기·복사는 출금·입금 전표에서는 안 된다", () => {
    const cash = [R(1, "813", 100)];
    expect(insertRow(cash, 0)).toBe(cash); expect(copyRow(cash, 0)).toBe(cash);
    expect(insertRow([R(3, "815", 100)], 0)[1].g).toBe(4);
    expect(copyRow([R(3, "815", 100)], 0)).toHaveLength(2);
  });
  it("마지막 한 줄은 비우기만 한다", () => {
    expect(dropRow([R(3, "815", 100)], 0)).toHaveLength(1);
    expect(dropRow([R(3, "815", 100)], 0)[0].code).toBe("");
    expect(dropRow([R(3, "815", 100), R(4, "262", 100)], 0)).toHaveLength(1);
  });
  it("칸 차례: 일 → 구분 → 계정 → 거래처 → 적요 → 금액. 둘째 줄부터는 일 칸이 없다", () => {
    expect(["day", "g", "code", "partner", "memo"].map((c) => nextCol(c as never))).toEqual(["g", "code", "partner", "memo", "amount"]);
    expect(prevCell(0, "g")).toEqual({ row: 0, col: "day" });
    expect(prevCell(1, "g")).toEqual({ row: 0, col: "amount" });
    expect(prevCell(0, "day")).toEqual({ row: 0, col: "day" });
  });
});

describe("날짜", () => {
  it("그 달에 있는 날만", () => {
    expect(lastDay("2027-02")).toBe(28); expect(lastDay("2028-02")).toBe(29);
    expect(dayOf("31", "2027-01")).toBe(31); expect(dayOf("31", "2027-04")).toBeNull(); expect(dayOf("0", "2027-01")).toBeNull(); expect(dayOf("a", "2027-01")).toBeNull(); expect(dayOf(" 7 ", "2027-01")).toBe(7);
    expect(dateOf("2027-03", 5)).toBe("2027-03-05");
  });
});

describe("문제와 저장", () => {
  it("쓰는 중: 날짜만 맞으면 안 맞는 전표도 저장된다", () => {
    expect(sheetDraftProblems(V([R(3, "815", 100)]), "2027-03", ctx)).toEqual([]);
    expect(sheetDraftProblems(V([R(3, "815", 100)], { day: 0 }), "2027-03", ctx)[0]).toMatchObject({ row: 0, col: "day" });
    expect(sheetDraftProblems(V([R(3, "815", 100)]), "2027-01", ctx)[0].text).toContain("마감");
    expect(sheetDraftProblems(V([R(3, "99999", 100)]), "2027-03", ctx)[0]).toMatchObject({ row: 0, col: "code" });
  });
  it("올리기: 계정·금액·차대", () => {
    expect(sheetSubmitProblems(V([R(1, "813", 55000)]), "2027-03", ctx)).toEqual([]);
    expect(sheetSubmitProblems(V([R(3, "815", 100), R(4, "262", 100)]), "2027-03", ctx)).toEqual([]);
    expect(sheetSubmitProblems(V([R(3, "815", 100), R(4, "262", 60)]), "2027-03", ctx).map((p) => p.text)).toEqual(["대변이 40원 모자라요"]);
    expect(sheetSubmitProblems(V([R(3, "815", 100)]), "2027-03", ctx)[0].text).toContain("한 줄씩");
    expect(sheetSubmitProblems(V([R(1, "101", 100)]), "2027-03", ctx)[0].text).toContain("상대 계정");
    expect(sheetSubmitProblems(V([R(1, "", 100)]), "2027-03", ctx)[0]).toMatchObject({ row: 0, col: "code" });
  });
  it("저절로 저장할 때: 맞으면 고른 방식, 아니면 쓰는 중. 기다리던 전표는 그대로 기다린다", () => {
    const ok = V([R(1, "813", 55000)]), open = V([R(3, "815", 100)]);
    expect(modeFor(ok, "2027-03", ctx, "submit", can)).toBe("submit");
    expect(modeFor(ok, "2027-03", ctx, "approve", can)).toBe("submit");
    expect(modeFor(ok, "2027-03", ctx, "approve", { write: true, approve: true })).toBe("approve");
    expect(modeFor(open, "2027-03", ctx, "submit", can)).toBe("draft");
    expect(modeFor({ ...ok, status: "waiting" }, "2027-03", ctx, "draft", can)).toBe("submit");
  });
  it("보낼 모양: 새 전표는 client_key, 고칠 때는 id 와 rev", () => {
    const p = sheetPayload(V([R(1, "813", 55000)]), "2027-03", "submit", "k1");
    expect(p).toMatchObject({ client_key: "k1", d: "2027-03-05", company_id: "co1", branch: "장흥", submit: true });
    expect(p.lines).toHaveLength(2); expect(p.approve).toBeUndefined();
    expect(sheetPayload(V([R(1, "813", 1)], { id: "v1", rev: 4 }), "2027-03", "draft", "k1")).toMatchObject({ id: "v1", rev: 4, submit: false });
  });
  it("고쳤는지는 빈 줄과 줄 id 를 빼고 견준다", () => {
    const a = V([R(3, "815", 100)]), b = { ...a, rows: [{ ...a.rows[0], id: "다른 id" }, newRow(4)] };
    expect(sheetSnap(a)).toBe(sheetSnap(b));
    expect(sheetSnap(a)).not.toBe(sheetSnap({ ...a, day: 6 }));
    expect(sheetSnap(a)).not.toBe(sheetSnap({ ...a, memo: "전표 전체 적요만 고침" }));
  });
});

describe("읽어 온 전표", () => {
  const m = (over: Partial<ManualVoucher> = {}): ManualVoucher => ({ id: "v1", rev: 2, no: 7, d: "2027-03-09", company_id: "co1", branch: null, memo: null, total: 100, status: "draft", reason: null, created_by: "u1", created_by_name: "직원A", created_at: "", updated_at: "", decided_by_name: null, decided_at: null, closed: false, mine: true,
    lines: [L("D", "815", 100), L("C", "262", 100)], ...over });
  it("승인된 전표, 마감한 전표, 부가세 칸이 있는 전표는 이 표에서 못 고친다", () => {
    expect(sheetVoucher(m(), chart, can)).toMatchObject({ key: "v1", day: 9, no: 7, lock: null });
    expect(sheetVoucher(m({ status: "approved" }), chart, can).lock).toContain("승인");
    expect(sheetVoucher(m({ closed: true }), chart, can).lock).toContain("마감");
    expect(sheetVoucher(m({ vat: { type: "51", supply: 100, vat: 10, total: 110, pay: "credit" } }), chart, can).lock).toBe(VAT_LOCK);
    expect(sheetVoucher(m({ lines: [] }), chart, can).rows).toHaveLength(1);
  });
  it("차례: 읽어 온 것은 날짜·번호 순, 이번에 적은 것은 적은 차례대로 맨 아래", () => {
    const list = [{ key: "a", day: 9, no: 3 }, { key: "b", day: 2, no: 5 }, { key: "c", day: 2, no: 1 }, { key: "d", day: 1, no: 9 }];
    expect(sheetOrder(list, []).map((v) => v.key)).toEqual(["d", "c", "b", "a"]);
    expect(sheetOrder(list, ["a", "d"]).map((v) => v.key)).toEqual(["c", "b", "a", "d"]);
  });
  it("통째로 빈 전표", () => { expect(isBlank(V([newRow(3), newRow(4)]))).toBe(true); expect(isBlank(V([R(3, "", 0, { memo: "x" })]))).toBe(false); });
});

describe("중복전표 찾기", () => {
  const list = [V([R(1, "813", 55000, { partner: "식당차" })], { key: "a", day: 3 }), V([R(1, "813", 55000, { partner: "식당차" })], { key: "b", day: 3 }), V([R(1, "813", 55000)], { key: "c", day: 4 }), V([R(3, "815", 55000), R(4, "262", 55000)], { key: "d", day: 3 })];
  it("고른 항목이 모두 같은 줄을 묶는다", () => {
    const g = findDups(list, { day: true, code: true, partner: false, amount: true }, chart);
    expect(g).toHaveLength(1); expect(g[0].items.map((i) => i.key)).toEqual(["a", "b"]);
    expect(findDups(list, { day: false, code: true, partner: false, amount: true })[0].items.map((i) => i.key)).toEqual(["a", "b", "c"]);
    expect(findDups(list, { day: true, code: false, partner: true, amount: false })[0].items).toHaveLength(2);
  });
  it("한 전표 안의 두 줄은 중복이 아니고, 아무것도 안 고르면 찾지 않는다", () => {
    expect(findDups([list[3]], { day: true, code: false, partner: false, amount: true })).toEqual([]);
    expect(findDups(list, { day: false, code: false, partner: false, amount: false })).toEqual([]);
  });
});

describe("자동분개 추천", () => {
  it("지난 분개의 계정과 구분만 채우고 금액은 비운다", () => {
    const rows = habitRows([L("D", "813", 88000), L("D", "135", 8800), L("C", "253", 96800, { p: "식당차" })], chart, "식당차", "점심");
    expect(rows.map((r) => [r.g, r.code, r.amount, r.partner, r.memo])).toEqual([[3, "813", 0, "식당차", "점심"], [3, "135", 0, "식당차", "점심"], [4, "253", 0, "식당차", "점심"]]);
    expect(habitRows([L("D", "822", 1), L("C", "101", 1)], chart, "주유소사")[0]).toMatchObject({ g: 1, code: "822", amount: 0 });
  });
  it("추천 글", () => { expect(habitText({ dr: ["acc:813"], cr: ["acc:253"] }, chart)).toBe("차 813 접대비 / 대 253 미지급금"); });
});
