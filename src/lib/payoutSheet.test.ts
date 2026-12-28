import { describe, expect, it } from "vitest";
import { isMyName, isPayoutTab, matchesPayout, onlyMine, parsePayoutRows, payoutAction, payoutState, sheetDate, signatureOf, type Person, type SheetIO, type Signature } from "./payoutSheet";
import { personalTabRefusal } from "../../supabase/functions/_shared/personalTabs";

const HEAD = ["기사 이름", "시작", "끝", "시간", "추가수당", "보너스", "총 금액", "지급 여부", "사인 여부"];
const SHEET = [
  ["2026년 10월 초과수당", "", "", "", "", "", "999,000"], HEAD,
  ["직원B", "2026. 9. 28", "10-25", "10.5", "₩105,000", "", "₩105,000", "FALSE", "FALSE"],
  ["직원C", "2026. 9. 28", "10-25", "20", "₩200,000", "10,000", "₩210,000", "TRUE", "TRUE"],
  ["총합", "", "", "", "", "", "₩315,000"],
];
const B: Person = { name: "직원B", branch: "강진", namesake: false };
const io = (tabs: Record<string, unknown[][]>) => {
  const writes: [string, unknown[][]][] = [];
  const sheet: SheetIO = {
    titles: async () => Object.keys(tabs),
    read: async (ranges) => ranges.map((r) => {
      const [, tab, a, b] = r.match(/^'(.+)'![A-Z](\d+):[A-Z](\d+)$/)!;
      return (tabs[tab.replace(/''/g, "'")] ?? []).slice(Number(a) - 1, Number(b)).map((x) => (r.includes("!A1:A") ? x.slice(0, 1) : x));
    }),
    write: async (range, values) => { writes.push([range, values]); },
  };
  return { sheet, writes };
};
const TABS = { 안내: [["급여 규정"]], "2026.09": [HEAD, ["직원C", "", "", "", "", "", "1"]], "2026.10": SHEET, 직원명부: [["직원B"]] };

describe("인사관리 시트 읽기", () => {
  it("머리글·합계·빈 줄을 빼고 날짜와 금액을 읽는다", () => {
    expect(isPayoutTab(SHEET)).toBe(true);
    expect(parsePayoutRows(SHEET)).toEqual([
      { rowIndex: 3, name: "직원B", periodStart: "2026.09.28", periodEnd: "2026.10.25", hours: 10.5, amount: 105000, bonus: null, total: 105000, paidChecked: false, signedChecked: false },
      { rowIndex: 4, name: "직원C", periodStart: "2026.09.28", periodEnd: "2026.10.25", hours: 20, amount: 200000, bonus: 10000, total: 210000, paidChecked: true, signedChecked: true },
    ]);
    expect(sheetDate("20261025")).toBe("2026.10.25");
    expect(sheetDate("다음 달")).toBe("다음 달");
  });
  it("본인 줄만 남기고 줄 번호는 그대로 둔다. 제목 줄의 합계도 지운다", () => {
    const mine = onlyMine(SHEET, B);
    expect(mine).toHaveLength(5);
    expect(JSON.stringify(mine)).not.toMatch(/직원C|210,000|999,000|315,000/);
    expect(parsePayoutRows(mine)).toMatchObject([{ rowIndex: 3, name: "직원B" }]);
    expect(onlyMine(SHEET, null).flat()).toEqual(HEAD);
  });
  it("이름: 띄어쓰기와 지점 꼬리표를 견디고, 같은 이름이 있으면 지점까지 적힌 줄만 내 것", () => {
    expect(isMyName("직원 B", B)).toBe(true);
    expect(isMyName("직원B(강진)", B)).toBe(true);
    expect(isMyName("직원B(장흥)", B)).toBe(false);
    expect(isMyName("직원B2", B)).toBe(false);
    expect(isMyName("직원B", { ...B, namesake: true })).toBe(false);
    expect(isMyName("직원B(강진)", { ...B, namesake: true })).toBe(true);
    expect(isMyName("", { name: "", branch: null, namesake: false })).toBe(false);
  });
});

describe("서버가 주는 것 (hr-overtime-sheet)", () => {
  const staff = { admin: false, me: B }, admin = { admin: true, me: null };
  it("직원: 내 이름이 있는 달만, 내 줄만", async () => {
    const { sheet } = io(TABS);
    expect((await payoutAction({ action: "listTabs" }, staff, sheet)).body).toEqual({ tabs: ["2026.10"] });
    const r = await payoutAction({ action: "readRows", tab: "2026.10", name: "직원C" }, staff, sheet);
    expect(JSON.stringify(r.body)).not.toMatch(/직원C|210,000/);
    expect((await payoutAction({ action: "readRows", tab: "안내" }, staff, sheet)).status).toBe(403);
    expect((await payoutAction({ action: "listTabs" }, { admin: false, me: null }, sheet)).status).toBe(403);
  });
  it("관리자: 초과수당 탭 모두, 줄 모두", async () => {
    const { sheet } = io(TABS);
    expect((await payoutAction({ action: "listTabs" }, admin, sheet)).body).toEqual({ tabs: ["2026.09", "2026.10"] });
    expect((await payoutAction({ action: "readRows", tab: "2026.10" }, admin, sheet)).body.values).toEqual(SHEET);
    expect((await payoutAction({ action: "listTabs" }, admin, io({ 가: [["x"]] }).sheet)).body).toEqual({ tabs: ["가"] });
  });
  it("직원은 내 줄의 사인 칸만 체크한다. 지급을 켜라고 해도 켜지지 않는다", async () => {
    const { sheet, writes } = io(TABS);
    expect(await payoutAction({ action: "markPaidAndSigned", tab: "2026.10", rowIndex: 3, name: "직원B", paid: true, signed: true }, staff, sheet)).toMatchObject({ status: 200, body: { done: ["signed"] } });
    expect(writes).toEqual([["'2026.10'!I3", [["TRUE"]]]]);
    expect((await payoutAction({ action: "markPaidAndSigned", tab: "2026.10", rowIndex: 4, signed: true }, staff, sheet)).status).toBe(403);
    expect(writes).toHaveLength(1);
  });
  it("줄이 밀렸으면 아무 칸도 건드리지 않는다", async () => {
    const { sheet, writes } = io(TABS);
    for (const rowIndex of [1, 2, 4, 5, 9]) expect((await payoutAction({ action: "markPaidAndSigned", tab: "2026.10", rowIndex, name: "직원B", signed: true }, admin, sheet)).status).toBe(409);
    expect(writes).toEqual([]);
  });
  it("관리자의 지급 체크는 사인 칸을 끄지 않는다", async () => {
    const { sheet, writes } = io(TABS);
    await payoutAction({ action: "markPaidAndSigned", tab: "2026.10", rowIndex: 3, name: "직원B", paid: true, signed: false }, admin, sheet);
    await payoutAction({ action: "markPaidAndSigned", tab: "2026.10", rowIndex: 3, name: "직원B", paid: false }, admin, sheet);
    expect(writes).toEqual([["'2026.10'!H3", [["TRUE"]]], ["'2026.10'!H3", [["FALSE"]]]]);
    expect((await payoutAction({ action: "지우기" }, admin, sheet)).status).toBe(400);
  });
});

describe("서명과 지급 상태", () => {
  const rows = parsePayoutRows(SHEET);
  const sig = (o: Partial<Signature> = {}): Signature => ({
    id: "a", row_index: 3, employee_name: "직원B", period_start: "2026.09.28", period_end: "2026.10.25", hours: 10.5, overtime_amount: 105000, bonus_amount: null, total_amount: 105000,
    signature_data: "x", signed_at: "2026-11-01T00:00:00Z", is_paid: false, paid_at: null, paid_by_name: null, paid_amount: null, ...o,
  });
  it("서명해도 지급은 아직이고, 관리자가 체크해야 지급이다", () => {
    expect(payoutState(rows[0], null)).toEqual({ sign: "none", pay: "none", paidChanged: false, sheetLag: [] });
    expect(payoutState(rows[0], sig())).toEqual({ sign: "signed", pay: "none", paidChanged: false, sheetLag: ["signed"] });
    expect(payoutState(rows[0], sig({ is_paid: true, paid_by_name: "관리자A", paid_amount: 105000 }))).toMatchObject({ sign: "signed", pay: "paid", paidChanged: false, sheetLag: ["signed", "paid"] });
  });
  it("예전에 서명과 함께 켜진 표시는 지급했다고 말하지 않는다", () => {
    expect(payoutState(rows[1], sig({ employee_name: "직원C", is_paid: true })).pay).toBe("old");
    expect(payoutState(rows[1], null)).toMatchObject({ sign: "sheet", pay: "sheet" });
  });
  it("서명·지급한 뒤 금액이 바뀌면 알린다", () => {
    const row = { ...rows[0], total: 120000, amount: 120000 };
    const st = payoutState(row, sig({ is_paid: true, paid_by_name: "관리자A", paid_amount: 105000 }));
    expect(st).toMatchObject({ sign: "changed", pay: "paid", paidChanged: true });
    expect(matchesPayout("changed", st)).toBe(true);
    expect(matchesPayout("unsigned", st)).toBe(false);
  });
  it("시트에 줄이 끼어들어 번호가 밀려도 이름과 기간으로 찾고, 남의 서명을 붙이지 않는다", () => {
    const moved = { ...rows[0], rowIndex: 4 };
    expect(signatureOf(moved, [sig(), sig({ id: "c", row_index: 4, employee_name: "직원C" })], [moved, rows[1]])?.id).toBe("a");
    expect(signatureOf(rows[1], [sig({ row_index: 4 })], rows)).toBeNull();
    expect(signatureOf({ ...rows[0], periodEnd: "2026.10.26" }, [sig()], rows)?.id).toBe("a");
  });
});

it("개인 출퇴근 탭은 본인과 관리자만, 업무 탭은 모두", () => {
  const people = [{ name: "직원B", user_id: "b" }, { name: "직원C", user_id: "c" }, { name: "직원E", user_id: null }];
  const staff = { userId: "b", admin: false };
  expect(personalTabRefusal("직원 B", people, staff)).toBeNull();
  expect(personalTabRefusal("직원C", people, staff)).toContain("본인과 관리자");
  expect(personalTabRefusal("직원E(강진)", people, staff)).toContain("본인과 관리자");
  expect(personalTabRefusal("직원C", people, { userId: "a", admin: true })).toBeNull();
  for (const t of ["장흥 작업현황", "출장", "직원B2"]) expect(personalTabRefusal(t, people, staff)).toBeNull();
});
