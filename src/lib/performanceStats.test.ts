import { describe, it, expect } from "vitest";
import {
  periodRanges, toYmd, splitPeople, repairBranch, filterData, summarize, techStats, monthKeysOf,
  monthlyRows, salesByClass, salesBySalesperson, boardRecOf, manwon, compare, UNASSIGNED,
  type StatsData, type RepairRec,
} from "./performanceStats";
import type { SheetRow } from "@/types/operations";

const today = new Date(2026, 11, 7); // 2026-12-07

const repair = (p: Partial<RepairRec>): RepairRec => ({
  id: p.id ?? "r", date: "2026-12-03", technician: "기사A", total: 100000, free: false, waived: 0,
  machineId: null, model: "YT5113", classification: "농업용트랙터", customer: "고객1", content: "엔진오일", partBranches: [], ...p,
});

const techBranch = new Map([["기사A", "장흥"], ["기사B", "강진"]]);

const data: StatsData = {
  repairs: [
    repair({ id: "r1", partBranches: ["강진", "강진", "장흥"] }),               // 부품 창고가 강진
    repair({ id: "r2", technician: "기사A, 기사B", total: 50000 }),              // 부품 없음 → 첫 기사 소속(장흥)
    repair({ id: "r3", technician: null, total: 0, free: true, waived: 30000 }), // 지점 모름
    repair({ id: "r4", date: "2026-11-20", total: 70000 }),
  ],
  onsite: [
    { id: "o1", date: "2026-12-04", branch: "강진", technician: "기사B", customer: "고객2", machine: "콤바인", category: null, detail: "" },
    { id: "o2", date: null, branch: "강진", technician: "기사B", customer: "고객3", machine: "", category: null, detail: "" },
  ],
  partSales: [
    { id: "p1", date: "2026-12-02", branch: "장흥", total: 120000, buyer: "고객1", items: 2 },
    { id: "p2", date: "2026-12-05", branch: "강진", total: 80000, buyer: "고객4", items: 1 },
  ],
  machineSales: [
    { id: "m1", date: "2026-12-01", price: 30000000, machineType: "새기계", classification: "농업용트랙터", model: "YT5113", salesperson: null, customer: "고객5" },
    { id: "m2", date: "2026-12-02", price: 8000000, machineType: "중고기계", classification: "이앙기", model: "YR6D", salesperson: "영업1", customer: "고객6" },
    { id: "m3", date: "2026-12-02", price: 0, machineType: "타사기계", classification: "농업용트랙터", model: "X", salesperson: null, customer: "고객7" },
  ],
  board: [
    { key: "b1", date: "2026-12-06", branch: "장흥", technician: "기사A", customer: "고객8", machine: "트랙터", model: "YT", entry: "2026. 12. 1", done: "2026. 12. 4", days: 3, requirements: "" },
  ],
};

describe("periodRanges", () => {
  it("이번달은 지난달 같은 날짜까지와 견준다", () => {
    expect(periodRanges("이번달", today)).toEqual({
      cur: { from: "2026-12-01", to: "2026-12-31" }, prev: { from: "2026-11-01", to: "2026-11-07" }, prevLabel: "지난달 같은 기간",
    });
  });
  it("지난달·3개월·올해·작년", () => {
    expect(periodRanges("지난달", today).cur).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(periodRanges("지난달", today).prev).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(periodRanges("3개월", today).cur).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodRanges("3개월", today).prev).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(periodRanges("올해", today).prev).toEqual({ from: "2025-01-01", to: "2025-12-07" });
    expect(periodRanges("작년", today).cur).toEqual({ from: "2025-01-01", to: "2025-12-31" });
  });
  it("1월의 지난달은 작년 12월", () => {
    const jan = new Date(2027, 0, 31);
    expect(periodRanges("지난달", jan).cur).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodRanges("이번달", jan).prev).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("3월 31일의 지난달 같은 기간은 2월 말까지", () => {
    expect(periodRanges("이번달", new Date(2027, 2, 31)).prev).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });
});

describe("helpers", () => {
  it("toYmd reads sheet, ISO and plain dates", () => {
    expect(toYmd("2026. 11. 9")).toBe("2026-11-09");
    expect(toYmd("2026-12-03")).toBe("2026-12-03");
    expect(toYmd("")).toBeNull();
    expect(toYmd("모름")).toBeNull();
  });
  it("splitPeople", () => {
    expect(splitPeople("김영일, 마성수")).toEqual(["김영일", "마성수"]);
    expect(splitPeople("홍길동/김철수")).toEqual(["홍길동", "김철수"]);
    expect(splitPeople("유호상 이동진")).toEqual(["유호상", "이동진"]);
    expect(splitPeople(null)).toEqual([]);
  });
  it("repairBranch: 부품 창고 → 기사 소속 → 모름", () => {
    expect(repairBranch(data.repairs[0], techBranch)).toBe("강진");
    expect(repairBranch(data.repairs[1], techBranch)).toBe("장흥");
    expect(repairBranch(data.repairs[2], techBranch)).toBeNull();
  });
  it("manwon / compare", () => {
    expect(manwon(1234_5678)).toBe("1,235만원");
    expect(manwon(2_7316_7500_0)).toBe("27억 3,168만원");
    expect(manwon(3_0000_0000)).toBe("3억원");
    expect(compare(12, 10)).toEqual({ diff: 2, pct: 20 });
    expect(compare(3, 0)).toEqual({ diff: 3, pct: null });
  });
});

describe("filter + summarize", () => {
  const dec = { from: "2026-12-01", to: "2026-12-31" };
  it("전체: 지점 모르는 수리와 다른 회사 기계는 빼지 않고/뺀다", () => {
    const s = summarize(filterData(data, dec, "전체", techBranch));
    expect(s.repairs).toEqual({ count: 3, amount: 150000, free: 1, waived: 30000 });
    expect(s.onsite.count).toBe(1); // 날짜 없는 방문수리는 기간에 안 넣는다
    expect(s.partSales).toEqual({ count: 2, amount: 200000 });
    expect(s.machineSales).toEqual({ count: 2, amount: 38000000, newCount: 1, usedCount: 1 });
    expect(s.board.count).toBe(1);
  });
  it("강진: 강진 창고 부품을 쓴 수리, 강진 방문·판매만 (기계 판매는 지점 구분 없음)", () => {
    const s = summarize(filterData(data, dec, "강진", techBranch));
    expect(s.repairs.count).toBe(1);
    expect(s.onsite.count).toBe(1);
    expect(s.partSales.amount).toBe(80000);
    expect(s.machineSales.count).toBe(2);
    expect(s.board.count).toBe(0);
  });
});

describe("techStats", () => {
  it("같이 한 일은 각자 1건, 담당 없는 일은 미배정 (맨 끝)", () => {
    const dec = { from: "2026-12-01", to: "2026-12-31" };
    const months = monthKeysOf(dec);
    const list = techStats(filterData(data, dec, "전체", techBranch), months, techBranch);
    expect(list.map((t) => t.name)).toEqual(["기사A", "기사B", UNASSIGNED]);
    const a = list[0];
    expect(a).toMatchObject({ branch: "장흥", repairs: 2, repairAmount: 150000, onsite: 0, board: 1, total: 2, together: 1, avgDays: "3.0" });
    expect(a.months).toEqual([2]);
    const b = list[1];
    expect(b).toMatchObject({ branch: "강진", repairs: 1, onsite: 1, total: 2, together: 1, board: 0, avgDays: "-" });
  });

  it("수리 이력과 이은 방문수리는 합계에 한 번만", () => {
    const dec = { from: "2026-12-01", to: "2026-12-31" };
    const linked: StatsData = {
      ...data,
      repairs: [repair({ id: "rx", technician: "기사B" })],
      onsite: [{ id: "o9", date: "2026-12-03", branch: "강진", technician: "기사B", customer: "고객2", machine: "콤바인", category: null, detail: "", repairId: "rx" }],
    };
    const b = techStats(filterData(linked, dec, "전체", techBranch), monthKeysOf(dec), techBranch).find((t) => t.name === "기사B")!;
    expect(b).toMatchObject({ repairs: 1, onsite: 1, total: 1 });
    expect(b.months).toEqual([1]);
  });
});

describe("monthly + sales groups", () => {
  it("monthKeysOf spans years", () => {
    expect(monthKeysOf({ from: "2026-11-01", to: "2027-02-28" })).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
  it("monthlyRows", () => {
    const r = { from: "2026-11-01", to: "2026-12-31" };
    const rows = monthlyRows(filterData(data, r, "전체", techBranch), monthKeysOf(r));
    expect(rows[0]).toMatchObject({ key: "2026-11", repairs: 1, repairAmount: 70000 });
    expect(rows[1]).toMatchObject({ key: "2026-12", repairs: 3, onsite: 1, partSales: 2, partAmount: 200000, machines: 2, board: 1 });
  });
  it("salesByClass / salesBySalesperson", () => {
    const own = data.machineSales.filter((m) => m.machineType !== "타사기계");
    expect(salesByClass(own).map((g) => [g.label, g.count])).toEqual([["트랙터", 1], ["이앙기", 1]]);
    expect(salesBySalesperson(own)).toEqual([{ label: "영업1", count: 1, amount: 8000000, newCount: 0, usedCount: 1 }]);
  });
});

describe("boardRecOf", () => {
  const row = (p: Partial<SheetRow>): SheetRow => ({
    status_label: "완료", 손님성명: "고객", 기계: "트랙터", 품목: "YT", 전화번호: "", 주소: "", 위치: "", 수리기사: "기사A",
    손님요구사항: "", 제조번호: "", 입고일: "", 수리시작일: "", 수리완료일: "", 수리관료일: "", 출고일: "", 연락여부: "", 연락사항: "",
    전체완료: "TRUE", 비고: "", 입력자: "", _branch: "장흥", _rowIndex: 3, _doneCol: "P", ...p,
  });
  it("완료일은 출고일 → 수리완료일 → 마지막 수정 → 입고일", () => {
    expect(boardRecOf(row({ 출고일: "2026. 12. 5", 수리완료일: "2026. 12. 4", 입고일: "2026. 12. 1" }), 0).date).toBe("2026-12-05");
    expect(boardRecOf(row({ 수리완료일: "2026. 12. 4", 입고일: "2026. 12. 1" }), 0)).toMatchObject({ date: "2026-12-04", days: 3 });
    expect(boardRecOf(row({ 입고일: "2026. 10. 29", _updatedAt: "2026-11-20" }), 0).date).toBe("2026-11-20");
    expect(boardRecOf(row({ 입고일: "2026. 10. 29" }), 0).date).toBe("2026-10-29");
    expect(boardRecOf(row({}), 0).date).toBeNull();
  });
});
