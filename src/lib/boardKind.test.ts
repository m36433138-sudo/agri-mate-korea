import { expect, it } from "vitest";
import { boardView } from "@/components/operations/boardView";
import type { SheetRow } from "@/types/operations";
import { hoursOf, kindOf, nextWord, stageWord, toggleWait, waitingText } from "./boardKind";
import { jobLine, transitionHint } from "./boardJob";
import { recordToSheetValues, sheetRowToDb, dbToSheetRow } from "./operationRows";

const row = (o: Record<string, unknown> = {}) => dbToSheetRow({ id: "r", branch: "강진", row_index: 5, customer_name: "고객가", status_label: "수리중", technician: "직원A", ...o });

it("재고 새 기계는 저절로 세팅, 고르면 고른 대로", () => {
  expect([kindOf(row({ customer_name: "재고 새 기계" })), kindOf(row({ customer_name: "재고 중고" })), kindOf(row({ customer_name: "재고 새 기계", work_kind: "수리" }))]).toEqual(["세팅", "수리", "수리"]);
  expect([stageWord("수리중", "세팅"), stageWord("수리중", "분해수리"), stageWord("출고대기", "세팅"), stageWord("수리중", "수리")]).toEqual(["세팅중", "분해중", "출고대기", "수리중"]);
  expect([nextWord("수리시작", "세팅"), nextWord("수리완료", "분해수리"), nextWord("입고완료", "세팅")]).toEqual(["세팅시작", "수리완료", "입고완료"]);
});
it("묶음 수는 묶음을 골라도 그대로고, 단계 버튼은 고른 묶음만 센다", () => {
  const rows = [row({ customer_name: "재고 새 기계", waiting_for: "묘매트" }), row({ customer_name: "재고 중고", status_label: "수리대기" }), row({ work_kind: "분해수리" }), row({ status_label: "부품대기" }), row({ row_index: 9 })];
  const view = (group: "중고" | null) => boardView(rows, { branch: "전체", techFilter: "전체", insOnly: false, group, partsLeft: (r: SheetRow) => (r._rowIndex === 9 ? 1 : 0) });
  expect(view(null).groupCount).toEqual({ 세팅: 1, 중고: 2, 대기: 3 });
  expect(view("중고").groupCount).toEqual(view(null).groupCount);
  expect(view("중고").rowsFor("전체")).toHaveLength(2);
  expect(view("중고").rowsFor("수리중")).toHaveLength(1);
});
it("기다리는 부품이 카드 한 줄에 보이고, 출고로 넘길 때 알려 준다", () => {
  expect(jobLine(row({ waiting_for: "약제살포기, 묘매트" }), []).text).toBe("부품 대기 · 약제살포기, 묘매트");
  expect(jobLine(row({ customer_name: "재고 새 기계", machine_id: "m", status_label: "수리완료", waiting_for: "묘매트" }), [])).toMatchObject({ step: "parts", tone: "wait" });
  expect(transitionHint(row({ waiting_for: "묘매트", machine_id: "m" }), "출고대기")?.text).toContain("묘매트");
  expect([waitingText(row()), waitingText(row({ status_label: "부품대기" }))]).toEqual([null, ""]);
  expect(toggleWait(toggleWait("거울", "묘매트"), "거울")).toBe("묘매트");
});
it("시간은 숫자만, 새 칸은 시트로 안 나간다", () => {
  expect([hoursOf("1,506시간"), hoursOf(""), hoursOf("0")]).toEqual([1506, null, null]);
  const db = { customer_name: "고객가", machine_hours: 60606, work_kind: "분해수리", waiting_for: "묘매트" };
  expect(recordToSheetValues(db as never).join("|")).not.toMatch(/60606|분해수리|묘매트/);
  expect(Object.keys(sheetRowToDb(row(db))).filter((k) => /machine_hours|work_kind|waiting/.test(k))).toEqual([]);
});
