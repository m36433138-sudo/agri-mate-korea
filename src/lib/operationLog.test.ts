import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { canRestore, opChangeLines, opDayLabel, opLogKind, opLogTitle, restoredIds, type OpLogEntry } from "./operationLog";
import { boardStatus, oddStatusLabel, sheetDateToday } from "./operationStatus";
import { recordToSheetValues, sheetRowToDb } from "./operationRows";
import type { SheetRow } from "@/types/operations";

const E = (p: Partial<OpLogEntry>): OpLogEntry => ({
  id: 1, table_name: "operation_rows", row_id: "r1", action: "수정", changed: {}, user_id: "u1", at: "2026-12-04T04:00:00Z",
  customer_name: "손님 A", machine: "이앙기", model: "YR6D", branch: "장흥", status_label: "수리중", moved_to_onsite: false, row_alive: true, ...p,
});

describe("작업현황판 진행상태", () => {
  it("적힌 글자와 날짜로 판에서 보일 단계", () => {
    expect(boardStatus("수리대기")).toBe("수리대기");
    expect(boardStatus("입고대기중")).toBe("입고대기");
    expect(boardStatus("출고대기중")).toBe("출고대기");
    // 판의 단계가 아닌 글자는 날짜로 정한다 (날짜가 없으면 입고대기)
    expect(boardStatus("부품대기")).toBe("입고대기");
    expect(boardStatus("부품대기", { 입고일: "2026. 11. 2" })).toBe("수리대기");
    expect(boardStatus("", { 입고일: "2026. 11. 2", 수리시작일: "2026. 11. 3" })).toBe("수리중");
  });

  it("판의 단계가 아닌 글자만 따로 알려 준다", () => {
    expect(oddStatusLabel("부품대기")).toBe("부품대기");
    expect(oddStatusLabel(" 출장 ")).toBe("출장");
    expect(oddStatusLabel("입고대기중")).toBeNull();
    expect(oddStatusLabel("수리중")).toBeNull();
    expect(oddStatusLabel("완료")).toBeNull();
    expect(oddStatusLabel("")).toBeNull();
    expect(oddStatusLabel(null)).toBeNull();
  });

  it("오늘 날짜는 시트와 같은 모양", () => {
    expect(sheetDateToday(new Date(2026, 11, 4))).toBe("2026. 12. 4");
  });
});

describe("작업현황판 변경 기록", () => {
  it("무슨 일이었는지", () => {
    expect(opLogKind(E({ action: "등록" }))).toBe("등록");
    expect(opLogKind(E({ action: "삭제" }))).toBe("삭제");
    expect(opLogKind(E({ action: "삭제", moved_to_onsite: true }))).toBe("방문수리로 옮김");
    expect(opLogKind(E({ changed: { status_label: ["수리대기", "수리중"] } }))).toBe("진행상태");
    expect(opLogKind(E({ changed: { is_completed: [false, true], status_label: ["출고대기", "완료"] } }))).toBe("출고 완료");
    expect(opLogKind(E({ changed: { branch: ["장흥", "강진"], row_index: [5, 9] } }))).toBe("지점 이동");
    expect(opLogKind(E({ changed: { status_label: ["수리대기", "수리중"], technician: [null, "기사 A"] } }))).toBe("수정");
  });

  it("지웠다가 다시 넣은 등록은 「되살림」", () => {
    const list = [
      E({ id: 9, action: "등록", at: "2026-12-04T05:00:00Z" }),
      E({ id: 7, action: "삭제", at: "2026-12-04T04:30:00Z" }),
      E({ id: 3, action: "등록", at: "2026-12-01T01:00:00Z" }),
    ];
    const r = restoredIds(list);
    expect([...r]).toEqual([9]);
    expect(opLogKind(list[0], r)).toBe("되살림");
    expect(opLogKind(list[2], r)).toBe("등록");
  });

  it("수정 줄은 수정 창 이름으로 「칸: 전 → 후」, 내부 칸은 빼고 순서대로", () => {
    expect(opChangeLines(E({ changed: { technician: [null, "기사 A"], status_label: ["수리대기", "수리중"], row_index: [1, 2] } })))
      .toEqual(["진행상태: 수리대기 → 수리중", "수리기사: (빈칸) → 기사 A"]);
    expect(opChangeLines(E({ changed: { is_completed: [false, true], status_label: ["출고대기", "완료"] } })))
      .toEqual(["작업현황판에서 빠짐 (실적현황으로)"]);
    expect(opChangeLines(E({ changed: { branch: ["장흥", "강진"], row_index: [5, 9] } }))).toEqual(["지점: 장흥 → 강진"]);
  });

  it("등록·삭제 줄은 그때 적혀 있던 주요 칸", () => {
    expect(opChangeLines(E({ action: "삭제", changed: { id: "r1", customer_name: "손님 A", status_label: "부품대기", phone: "010-0000-0000", requirements: "사다리 교체", row_index: 2 } })))
      .toEqual(["진행상태: 부품대기", "전화: 010-0000-0000", "손님 요구사항: 사다리 교체"]);
  });

  it("제목·날짜 묶음·되살리기 가능", () => {
    expect(opLogTitle(E({}))).toBe("손님 A · 이앙기 YR6D");
    expect(opLogTitle(E({ customer_name: null, machine: null, model: null }))).toBe("(이름 없음)");
    const now = new Date(2026, 11, 4, 15, 0);
    expect(opDayLabel(new Date(2026, 11, 4, 9, 0).toISOString(), now)).toBe("오늘");
    expect(opDayLabel(new Date(2026, 11, 3, 9, 0).toISOString(), now)).toBe("어제");
    expect(opDayLabel(new Date(2026, 11, 1, 9, 0).toISOString(), now)).toBe("12월 1일 (화)");
    expect(canRestore(E({ action: "삭제", row_alive: false }))).toBe(true);
    expect(canRestore(E({ action: "삭제", row_alive: false, moved_to_onsite: true }))).toBe(false);
    expect(canRestore(E({ action: "삭제", row_alive: true }))).toBe(false);
    expect(canRestore(E({ action: "수정", row_alive: false }))).toBe(false);
  });
});

describe("시트 백업 값·가져오기", () => {
  it("시트 한 줄은 A~R열 18칸 (S/N 칸은 비움)", () => {
    const v = recordToSheetValues({ status_label: "수리중", customer_name: "손님 A", requirements: "사다리", entry_date: "2026. 12. 4", notes: "비고" });
    expect(v).toHaveLength(18);
    expect(v[0]).toBe("수리중");
    expect(v[1]).toBe("손님 A");
    expect(v[8]).toBe("사다리");
    expect(v[9]).toBe("");
    expect(v[10]).toBe("2026. 12. 4");
    expect(v[17]).toBe("비고");
  });

  it("시트에 입력자가 없으면 「구글시트」 (가져온 관리자가 올린 사람이 되지 않게)", () => {
    const row = { 손님성명: "손님 A", 입력자: "", _branch: "장흥", _rowIndex: 3 } as unknown as SheetRow;
    expect(sheetRowToDb(row).writer).toBe("구글시트");
    expect(sheetRowToDb({ ...row, 입력자: "직원 B" }).writer).toBe("직원 B");
  });
});
