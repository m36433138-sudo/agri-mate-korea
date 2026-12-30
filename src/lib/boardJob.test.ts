import { describe, expect, it } from "vitest";
import { dayPlan, dayWord, jobLine, jobSteps, partsWait, transitionHint } from "./boardJob";
import { isMobileNo, messageText, smsHref, suggestTold } from "./boardMessage";
import { dbToSheetRow, recordToSheetValues, sheetRowToDb } from "./operationRows";
import { onsiteDefaultsFromRow } from "./onsiteMove";
import type { SheetRow } from "@/types/operations";

const T = "2026-12-28"; // 월요일
const row = (p: Partial<SheetRow> = {}, status = "수리대기"): SheetRow => ({
  ...dbToSheetRow({ id: "r1", branch: "장흥", row_index: 5, customer_name: "고객가", machine: "이앙기", model: "YR6D", phone: "010-0000-0001", technician: "직원A", status_label: status }), ...p });
const note = (is_done: boolean, ordered_on: string | null = null, expected_on: string | null = null) => ({ is_done, ordered_on, expected_on });

describe("카드 한 줄", () => {
  it("급한 것부터 하나만", () => {
    const parts = [note(false, "2026-12-20", "2026-12-27")];
    expect(jobLine(row({ _promisedOn: "2026-12-26", _quoteAmount: 100 }), parts, T)).toMatchObject({ tone: "late", text: "약속한 날이 2일 지났어요", step: "plan" });
    expect(jobLine(row({ _promisedOn: "2026-12-29", _quoteAmount: 100 }), parts, T)).toMatchObject({ tone: "late", step: "parts", due: "내일까지" });
    expect(jobLine(row({ _quoteAmount: 100 }), [note(false)], T)).toMatchObject({ tone: "ask", step: "diag", due: null });
    expect(jobLine(row({ _quoteAmount: 100, _consent: "안 함" }), [], T).text).toBe("손님이 안 고치신대요");
    expect(jobLine(row({ _quoteAmount: 100, _consent: "동의" }), [note(false)], T).text).toBe("부품 1개 시켜야 해요");
    expect(jobLine(row(), [note(false, T, "2026-12-30"), note(false, T, "2026-12-29")], T).text).toBe("부품 2개 · 12/30(수) 와요");
    expect(jobLine(row({ _promisedOn: "2026-12-29" }), [note(false, T, "2026-12-30")], T)).toMatchObject({ tone: "ask", text: "부품이 약속한 날보다 늦게 와요" });
    expect(jobLine(row({ 수리기사: "" }), [], T).text).toBe("누가 할지 정해 주세요");
    expect(jobLine(row(), [note(true)], T).text).toBe("언제까지 할지 정해 주세요");
    expect(jobLine(row({ _promisedOn: "2026-12-30", _planOn: T }), [], T)).toMatchObject({ text: "오늘 고쳐요", due: "12/30(수)까지" });
  });
  it("수리가 끝나면 약속이 지났어도 확인 → 알리기 차례다", () => {
    const done = row({ _promisedOn: "2026-12-01" }, "수리완료");
    expect(jobLine(done, [], T)).toMatchObject({ step: "check", text: "나가기 전에 확인해 주세요" });
    const checked = { ...done, _prepChecks: [{ k: "a", label: "시운전", done_at: "x", done_by: "직원A" }] };
    expect(jobLine(checked, [], T).step).toBe("tell");
    expect(jobLine({ ...checked, _toldWhat: "다 됨", _toldAt: "2026-12-28T01:00:00Z" }, [], T)).toMatchObject({ tone: "good", text: "손님께 알렸어요 · 오늘" });
  });
  it("재고 기계·보험만 하는 일은 금액을 여쭤 보라고 하지 않는다", () => {
    expect(jobLine(row({ _machineId: "m", _quoteAmount: 100, _promisedOn: T }), [], T).step).toBe("plan");
    expect(jobLine(row({ _insuranceWork: true, _generalWork: false, _quoteAmount: 100, _promisedOn: T }), [], T).step).toBe("plan");
    expect(jobSteps(row({ _machineId: "m" }), [], T).map((s) => s.key)).toEqual(["machine", "plan", "diag", "parts"]);
    expect(jobSteps(row({ _machineId: "m", _buyerPhone: "010" }), [], T).map((s) => s.key)).toEqual(["machine", "plan", "diag", "parts", "tell"]);
    expect(jobSteps(row(), [], T)).toHaveLength(6);
  });
});

it("부품은 하나라도 날짜를 모르면 다 오는 날을 말하지 않는다", () => {
  expect(partsWait([note(false, T, "2026-12-30"), note(false, T)], T)).toMatchObject({ left: 2, toOrder: 0, readyOn: null });
  expect(partsWait([note(true, T, "2026-12-01")], T)).toMatchObject({ left: 0, came: 1, late: 0 });
  expect([dayWord("2026-12-27", T), dayWord("2027-01-01", T)]).toEqual(["어제", "1/1(금)"]);
});

it("단계를 넘길 때는 알려 주기만 한다", () => {
  expect(transitionHint(row({ _quoteAmount: 100 }), "수리중")?.step).toBe("diag");
  expect(transitionHint(row({ _quoteAmount: 100, _consent: "동의" }), "수리중")).toBeNull();
  expect(transitionHint(row(), "수리중")).toBeNull();
  expect(transitionHint(row(), "완료")?.step).toBe("check");
  expect(transitionHint(row({ _machineId: "m" }), "완료")).toBeNull();
});

it("하루 일감: 오늘에는 밀린 일과 고치는 중인 일도, 둘이 하는 일은 둘 다에게", () => {
  const rows = [row({ _id: "a", _planOn: "2026-12-26" }), row({ _id: "b", 수리기사: "직원A, 직원B", _planOn: "2026-12-29" }), row({ _id: "c", 수리기사: "" }, "수리중"), row({ _id: "d" }), row({ _id: "e", _planOn: T }, "수리완료")];
  const visits = [{ id: "v", technician: "직원B", scheduled_on: T, status: "예정" }, { id: "w", technician: "직원B", scheduled_on: T, status: "완료" }];
  const t = dayPlan(rows, visits, T, T);
  expect(t.groups.map((g) => [g.name, g.rows.map((r) => r._id), g.visits.map((v) => v.id)])).toEqual([["직원A", ["a"], []], ["직원B", [], ["v"]], ["", ["c"], []]]);
  expect(t.undated.map((r) => r._id)).toEqual(["d"]);
  expect(dayPlan(rows, visits, "2026-12-29", T).groups.map((g) => [g.name, g.rows.length, g.visits.length])).toEqual([["직원A", 1, 0], ["직원B", 1, 0]]);
});

describe("손님 문자 글", () => {
  it("적은 것만 글에 들어가고 우리끼리 쓰는 말은 안 들어간다", () => {
    const r = row({ _diagnosis: "연료 필터 막힘", _quoteAmount: 150000, _promisedOn: "2026-12-29", 비고: "비밀 메모" });
    const t = messageText("예상 금액", r, [], T);
    expect(t).toContain("안녕하세요, 고객가 고객님. 광문농기 장흥점입니다."); expect(t).toContain("150,000원 (부가세 포함)"); expect(t).not.toContain("비밀");
    expect(messageText("접수", r, [], T)).toContain("내일(12/29)까지 고쳐 놓을게요.");
    expect(messageText("약속 변경", row({ _promisedOn: "2026-12-20" }), [], T)).not.toContain("12/20");
    expect(messageText("부품", r, [note(false, T, "2026-12-29")], T)).toContain("내일(12/29)에 올 예정");
    expect(messageText("다 됨", row({ _machineId: "m", 손님성명: "재고 중고", _buyerName: "고객나" }), [], T)).toMatch(/고객나 고객님[\s\S]*나갈 준비/);
  });
  it("보낼 글을 먼저 골라 주고, 문자 앱 주소는 휴대폰 종류에 맞춘다", () => {
    expect([suggestTold(row(), [], false), suggestTold(row({ _quoteAmount: 1 }), [], false), suggestTold(row(), [note(false)], false), suggestTold(row(), [], true)]).toEqual(["접수", "예상 금액", "부품", "다 됨"]);
    expect(smsHref("010-0000-0001", "가 나", false)).toBe(`sms:01000000001?body=${encodeURIComponent("가 나")}`);
    expect(smsHref("010-0000-0001", "가", true)).toContain("&body=");
    expect([isMobileNo("010-0000-0001"), isMobileNo("061-000-0000"), isMobileNo(""), isMobileNo(undefined)]).toEqual([true, false, false, false]);
  });
});

it("더한 칸은 시트로 나가지 않고, 시트 가져오기도 건드리지 않는다. 방문수리로 옮길 때 진단은 따라간다", () => {
  const db = { id: "r1", branch: "장흥", row_index: 5, customer_name: "고객가", promised_on: "2026-12-29", plan_on: T, diagnosis: "진단글", quote_amount: 987654, quote_consent: "동의", told_what: "접수" };
  expect(recordToSheetValues(db as never)).toHaveLength(18);
  expect(recordToSheetValues(db as never).join("|")).not.toMatch(/진단글|987654|2026-12-29/);
  expect(Object.keys(sheetRowToDb(dbToSheetRow(db))).filter((k) => /promised|plan|diagnosis|quote|told/.test(k))).toEqual([]);
  expect(onsiteDefaultsFromRow(dbToSheetRow(db)).detail).toContain("진단: 진단글");
});
