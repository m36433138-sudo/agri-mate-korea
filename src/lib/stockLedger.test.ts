import { describe, expect, it } from "vitest";
import {
  combineBranches, filterLedger, groupOf, hasMoves, isNoCost, kindLabel, ledgerRange, ledgerSheetRows, ledgerTotals,
  moveSheetRows, normalizeRow, sortLedger, startNotice, totalsSheetRows, type StockLedgerRow, type StockMove,
} from "./stockLedger";

const row = (p: Partial<StockLedgerRow>): StockLedgerRow => normalizeRow({ branch: "장흥", part_code: "A-1", part_name: "필터", ...p });

describe("ledgerRange", () => {
  it("달 하나 / 한 해", () => {
    expect(ledgerRange(2026, 12)).toEqual(["2026-12-01", "2026-12-31"]);
    expect(ledgerRange(2028, 2)).toEqual(["2028-02-01", "2028-02-29"]);
    expect(ledgerRange(2027, null)).toEqual(["2027-01-01", "2027-12-31"]);
  });
});

describe("startNotice", () => {
  it("기록 시작 전 기간은 알린다", () => {
    expect(startNotice(null, "2026-12-01", "2026-12-31")).toMatch(/아직/);
    expect(startNotice("2026-12-21", "2026-11-01", "2026-11-30")).toMatch(/비어 있어요/);
    expect(startNotice("2026-12-21", "2026-12-01", "2026-12-31")).toMatch(/기초로/);
    expect(startNotice("2026-12-21", "2027-01-01", "2027-01-31")).toBeNull();
    expect(startNotice("2026-12-21", "2026-12-21", "2026-12-31")).toBeNull();
  });
});

describe("groupOf / kindLabel", () => {
  it("DB _inv_group 과 같은 칸", () => {
    expect(groupOf("기초", "opening")).toBe("기초");
    expect(groupOf("입고", "update")).toBe("매입");
    expect(groupOf("매입 반품", "update")).toBe("매입");
    expect(groupOf("매입 반품 취소", "update")).toBe("매입");
    expect(groupOf("판매", "update")).toBe("출고");
    expect(groupOf("판매 취소", "update")).toBe("출고");
    expect(groupOf("수리", "update")).toBe("출고");
    expect(groupOf("거래 입력 반품", "update")).toBe("출고");
    expect(groupOf("거래 입력 취소", "update")).toBe("출고");
    expect(groupOf("창고 이동", "insert")).toBe("이동");
    expect(groupOf("조정", "update")).toBe("조정");
    expect(groupOf("되살림", "insert")).toBe("조정");
    expect(groupOf(null, "delete")).toBe("조정");
  });
  it("사유 없는 줄은 어떤 수정인지로", () => {
    expect(kindLabel(null, "update")).toBe("직접 수정");
    expect(kindLabel(null, "insert")).toBe("새 부품");
    expect(kindLabel(null, "delete")).toBe("부품 삭제");
    expect(kindLabel(null, "rekey")).toBe("번호·지점 변경");
    expect(kindLabel("수리", "update")).toBe("수리");
  });
});

describe("combineBranches", () => {
  it("두 지점을 더하고 이동은 지워지며 평균단가는 기말 금액 ÷ 수량", () => {
    const rows = [
      row({ branch: "장흥", open_qty: 10, open_amt: 10000, move_qty: -3, move_amt: -3000, close_qty: 7, close_amt: 7000, avg_cost: 1000 }),
      row({ branch: "강진", open_qty: 0, move_qty: 3, move_amt: 3000, in_qty: 2, in_amt: 2600, close_qty: 5, close_amt: 5600, avg_cost: 1120 }),
      row({ part_code: "B-2", part_name: null, close_qty: 1, close_amt: 0, avg_cost: null }),
      row({ part_code: "B-2", branch: "강진", part_name: "벨트", close_qty: 2, close_amt: 0, avg_cost: null }),
    ];
    const [a, b] = combineBranches(rows);
    expect(a).toMatchObject({ branch: "전체", part_code: "A-1", open_qty: 10, move_qty: 0, move_amt: 0, in_qty: 2, close_qty: 12, close_amt: 12600 });
    expect(a.avg_cost).toBe(1050);
    expect(b).toMatchObject({ part_code: "B-2", part_name: "벨트", close_qty: 3, avg_cost: null });
  });
});

describe("totals / filter / sort", () => {
  const rows = [
    row({ part_code: "A-1", in_qty: 2, in_amt: 2000, out_qty: 1, out_amt: 900, close_qty: 5, close_amt: 4500, avg_cost: 900 }),
    row({ part_code: "B-2", part_name: "V벨트", close_qty: 3, close_amt: 0, avg_cost: null }),
    row({ part_code: "C-3", out_qty: 4, out_amt: 8000, close_qty: -1, close_amt: -2000, avg_cost: 2000 }),
    row({ part_code: "D-4", close_qty: 0, close_amt: 0, adj_qty: -2, adj_amt: -100, avg_cost: 50 }),
  ];
  it("합계와 단가 모름·마이너스 개수", () => {
    const t = ledgerTotals(rows);
    expect(t).toMatchObject({ parts: 4, in_amt: 2000, out_amt: 8900, close_amt: 2500, noCost: 1, negative: 1 });
  });
  it("보기별로 거르고 번호·이름은 하이픈·띄어쓰기 없이 찾는다", () => {
    expect(filterLedger(rows, "", "moved").map((r) => r.part_code)).toEqual(["A-1", "C-3", "D-4"]);
    expect(filterLedger(rows, "", "stock").map((r) => r.part_code)).toEqual(["A-1", "B-2", "C-3"]);
    expect(filterLedger(rows, "", "nocost").map((r) => r.part_code)).toEqual(["B-2"]);
    expect(filterLedger(rows, "", "negative").map((r) => r.part_code)).toEqual(["C-3"]);
    expect(filterLedger(rows, "c3", "all").map((r) => r.part_code)).toEqual(["C-3"]);
    expect(filterLedger(rows, "v 벨트", "all").map((r) => r.part_code)).toEqual(["B-2"]);
    expect(isNoCost(rows[3])).toBe(false);
    expect(hasMoves(rows[1])).toBe(false);
  });
  it("금액 큰 순 / 번호 순", () => {
    expect(sortLedger(rows, "out").map((r) => r.part_code)).toEqual(["C-3", "A-1", "B-2", "D-4"]);
    expect(sortLedger(rows, "close").map((r) => r.part_code)[0]).toBe("A-1");
    expect(sortLedger([...rows].reverse(), "code").map((r) => r.part_code)).toEqual(["A-1", "B-2", "C-3", "D-4"]);
  });
});

describe("엑셀 줄", () => {
  it("수불부·요약·줄별", () => {
    const r = row({ open_qty: 1, close_qty: 1, close_amt: 900, avg_cost: 900 });
    expect(ledgerSheetRows([r])[0]).toMatchObject({ 지점: "장흥", 부품번호: "A-1", 기초수량: 1, 기말금액: 900, 이동평균단가: 900 });
    const t = totalsSheetRows(ledgerTotals([r]), "2026-12-01", "2026-12-31", "전체");
    expect(t.find((x) => x.항목 === "기말 재고")).toMatchObject({ 수량: 1, 금액: 900 });
    const m: StockMove = {
      id: 1, at: "2026-12-21T01:00:00Z", move_date: "2026-12-21", branch: "강진", part_name: "필터", op: "update", kind: null, grp: "조정",
      reason: null, ref_type: null, ref_id: null, actor_name: "직원A", qty: 1, cost: 6870.21, amount: 6870, qty_after: 136, avg_after: 6870.21,
    };
    expect(moveSheetRows([m])[0]).toMatchObject({ 종류: "직접 수정", 칸: "조정", 수량: 1, 금액: 6870, 한사람: "직원A" });
  });
});
