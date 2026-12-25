/**
 * 실적 현황: 수리이력(repairs)·방문수리 완료(onsite_visits)·부품 판매(part_sales)·기계 판매(machines)와
 * 작업현황판 출고(operation_rows 완료 + 예전 시트 「완료된 항목」)를 한 기간·지점으로 모아 센다.
 * 화면은 이 함수들만 쓰고, 값은 모두 실제 기록에서 나온다.
 */
import { parseSheetDate, daysBetween, type SheetRow } from "@/types/operations";
import { isOtherMachine } from "@/lib/otherMachine";

export type StatsPeriod = "이번달" | "지난달" | "3개월" | "올해" | "작년";
export type StatsBranch = "전체" | "장흥" | "강진";
export const STATS_PERIODS: StatsPeriod[] = ["이번달", "지난달", "3개월", "올해", "작년"];
export const STATS_BRANCHES: StatsBranch[] = ["전체", "장흥", "강진"];

/** 두 날짜 모두 포함하는 YYYY-MM-DD 구간 */
export type DateRange = { from: string; to: string };

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const lastDay = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
const day = (y: number, m: number, d: number) => ymd(new Date(y, m, d));

/** 보는 기간과, 견줄 앞 기간(진행 중인 기간은 같은 날짜까지만) */
export function periodRanges(period: StatsPeriod, today: Date): { cur: DateRange; prev: DateRange; prevLabel: string } {
  const y = today.getFullYear(), m = today.getMonth(), d = today.getDate();
  switch (period) {
    case "이번달":
      return {
        cur: { from: day(y, m, 1), to: day(y, m, lastDay(y, m)) },
        prev: { from: day(y, m - 1, 1), to: day(y, m - 1, Math.min(d, lastDay(y, m - 1))) },
        prevLabel: "지난달 같은 기간",
      };
    case "지난달":
      return {
        cur: { from: day(y, m - 1, 1), to: day(y, m, 0) },
        prev: { from: day(y, m - 2, 1), to: day(y, m - 1, 0) },
        prevLabel: "그 전달",
      };
    case "3개월":
      return {
        cur: { from: day(y, m - 2, 1), to: day(y, m, lastDay(y, m)) },
        prev: { from: day(y, m - 5, 1), to: day(y, m - 2, 0) },
        prevLabel: "그 전 3개월",
      };
    case "올해":
      return {
        cur: { from: `${y}-01-01`, to: `${y}-12-31` },
        prev: { from: `${y - 1}-01-01`, to: ymd(new Date(y - 1, m, Math.min(d, lastDay(y - 1, m)))) },
        prevLabel: "작년 같은 기간",
      };
    case "작년":
      return {
        cur: { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
        prev: { from: `${y - 2}-01-01`, to: `${y - 2}-12-31` },
        prevLabel: "재작년",
      };
  }
}

export const inRange = (date: string | null | undefined, r: DateRange) => !!date && date.slice(0, 10) >= r.from && date.slice(0, 10) <= r.to;

/** 「2026. 12. 3」·「2026-12-03」·ISO 시각 → YYYY-MM-DD (못 읽으면 null) */
export function toYmd(v: string | null | undefined): string | null {
  if (!v || !v.trim()) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) {
    if (v.length <= 10) return v.slice(0, 10);
    const t = new Date(v);
    return isNaN(t.getTime()) ? v.slice(0, 10) : ymd(t);
  }
  const d = parseSheetDate(v);
  return d ? ymd(d) : null;
}

/** 「직원가, 직원나」「홍길동/김철수」「직원다 직원라」 → 사람 이름 목록 */
export const splitPeople = (raw: string | null | undefined) =>
  (raw ?? "").split(/[,/·&+×]+|\s+/).map((s) => s.trim()).filter(Boolean);

export const UNASSIGNED = "미배정";

// ── 입력 기록 (화면에서 DB 행을 이 모양으로 바꿔 넘긴다) ──
export type RepairRec = {
  id: string; date: string; technician: string | null; total: number; free: boolean; waived: number;
  machineId: string | null; model: string; classification: string | null; customer: string; content: string;
  /** 부품을 뺀 창고들 (지점을 정하는 첫 단서) */
  partBranches: (string | null)[];
};
export type OnsiteRec = {
  id: string; date: string | null; branch: string | null; technician: string | null;
  customer: string; machine: string; category: string | null; detail: string;
  /** 이 방문으로 남긴 수리 이력 (기사 합계에서 두 번 세지 않게) */
  repairId?: string | null;
};
export type PartSaleRec = { id: string; date: string; branch: string | null; total: number; buyer: string; items: number };
export type MachineSaleRec = {
  id: string; date: string; price: number; machineType: string | null; classification: string | null;
  model: string; salesperson: string | null; customer: string;
};
export type BoardRec = {
  key: string; date: string | null; branch: "장흥" | "강진"; technician: string; customer: string;
  machine: string; model: string; entry: string; done: string; days: number | null; requirements: string;
};

/** 다른 회사 기계 거래(타사기계)는 우리 판매가 아니다 */
export const isOwnSale = (machineType: string | null | undefined) => !isOtherMachine(machineType);

/** 작업현황판 완료 줄 → 실적 기록. 실적 날짜는 출고일 → 수리완료일 → 앱에서 마지막으로 고친 날 → 입고일 */
export function boardRecOf(r: SheetRow, i: number): BoardRec {
  const date = toYmd(r.출고일) ?? toYmd(r.수리완료일) ?? toYmd(r._updatedAt) ?? toYmd(r.입고일);
  return {
    key: r._id ?? `${r._branch}-${r._rowIndex}-${i}`,
    date, branch: r._branch, technician: r.수리기사 || "",
    customer: r.손님성명 || "", machine: r.기계 || "", model: r.품목 || "",
    entry: r.입고일 || "", done: r.수리완료일 || r.출고일 || "",
    days: daysBetween(r.입고일, r.수리완료일 || r.출고일), requirements: r.손님요구사항 || "",
  };
}

/** 수리이력의 지점: 부품을 가장 많이 뺀 창고 → 첫 담당 기사의 소속 지점 → 모름(null) */
export function repairBranch(r: Pick<RepairRec, "partBranches" | "technician">, techBranch: Map<string, string>): string | null {
  const counts = new Map<string, number>();
  for (const b of r.partBranches) if (b) counts.set(b, (counts.get(b) ?? 0) + 1);
  if (counts.size) return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  for (const name of splitPeople(r.technician)) {
    const b = techBranch.get(name);
    if (b) return b;
  }
  return null;
}

/** 지점이 정해진 기록만 지점 화면에 넣는다 (모르는 것은 「전체」에서만) */
export const branchOk = (branch: StatsBranch, recBranch: string | null | undefined) => branch === "전체" || recBranch === branch;

export type StatsData = {
  repairs: RepairRec[]; onsite: OnsiteRec[]; partSales: PartSaleRec[]; machineSales: MachineSaleRec[]; board: BoardRec[];
};

/** 기간·지점으로 거른 기록 */
export function filterData(data: StatsData, range: DateRange, branch: StatsBranch, techBranch: Map<string, string>): StatsData {
  return {
    repairs: data.repairs.filter((r) => inRange(r.date, range) && branchOk(branch, repairBranch(r, techBranch))),
    onsite: data.onsite.filter((r) => inRange(r.date, range) && branchOk(branch, r.branch)),
    partSales: data.partSales.filter((r) => inRange(r.date, range) && branchOk(branch, r.branch)),
    // 기계 판매에는 지점 기록이 없어 지점을 골라도 전체로 센다
    machineSales: data.machineSales.filter((r) => inRange(r.date, range) && isOwnSale(r.machineType)),
    board: data.board.filter((r) => inRange(r.date, range) && branchOk(branch, r.branch)),
  };
}

export type Summary = {
  repairs: { count: number; amount: number; free: number; waived: number };
  onsite: { count: number };
  partSales: { count: number; amount: number };
  machineSales: { count: number; amount: number; newCount: number; usedCount: number };
  board: { count: number };
};

export function summarize(d: StatsData): Summary {
  return {
    repairs: {
      count: d.repairs.length,
      amount: d.repairs.reduce((s, r) => s + (r.total || 0), 0),
      free: d.repairs.filter((r) => r.free).length,
      waived: d.repairs.reduce((s, r) => s + (r.free ? r.waived || 0 : 0), 0),
    },
    onsite: { count: d.onsite.length },
    partSales: { count: d.partSales.length, amount: d.partSales.reduce((s, r) => s + (r.total || 0), 0) },
    machineSales: {
      count: d.machineSales.length,
      amount: d.machineSales.reduce((s, r) => s + (r.price || 0), 0),
      newCount: d.machineSales.filter((r) => r.machineType === "새기계").length,
      usedCount: d.machineSales.filter((r) => r.machineType === "중고기계").length,
    },
    board: { count: d.board.length },
  };
}

/** 앞 기간과 견준 차이 (앞 기간이 0이면 %는 없음) */
export function compare(cur: number, prev: number): { diff: number; pct: number | null } {
  return { diff: cur - prev, pct: prev ? Math.round(((cur - prev) / prev) * 100) : null };
}

/** 기간 안의 달 (YYYY-MM, 오래된 달 먼저) */
export function monthKeysOf(r: DateRange): string[] {
  const out: string[] = [];
  let y = Number(r.from.slice(0, 4)), m = Number(r.from.slice(5, 7));
  const endY = Number(r.to.slice(0, 4)), endM = Number(r.to.slice(5, 7));
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${pad(m)}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}
export const monthLabel = (key: string) => `${Number(key.slice(5, 7))}월`;

export type TechStat = {
  name: string; branch: string | null;
  repairs: number; repairAmount: number; onsite: number; board: number;
  /** 수리이력 + 방문수리 (수리 이력과 이은 방문수리는 한 번만, 작업현황판 출고는 수리이력과 겹칠 수 있어 따로) */
  total: number; together: number;
  months: number[]; topModels: [string, number][]; avgDays: string;
};

/** 담당 기사별: 같이 한 일은 각자 1건씩 센다. 금액은 사람 수로 나누지 않고 각자에게 그대로 보여 준다. */
export function techStats(d: StatsData, months: string[], techBranch: Map<string, string>): TechStat[] {
  type Acc = { repairs: number; amount: number; onsite: number; linked: number; board: number; together: number; months: Map<string, number>; models: Map<string, number>; days: number[] };
  const map = new Map<string, Acc>();
  const acc = (name: string) => {
    let a = map.get(name);
    if (!a) { a = { repairs: 0, amount: 0, onsite: 0, linked: 0, board: 0, together: 0, months: new Map(), models: new Map(), days: [] }; map.set(name, a); }
    return a;
  };
  const people = (raw: string | null | undefined) => { const p = splitPeople(raw); return p.length ? p : [UNASSIGNED]; };
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

  for (const r of d.repairs) {
    const names = people(r.technician);
    for (const n of names) {
      const a = acc(n);
      a.repairs += 1; a.amount += r.total || 0;
      if (names.length > 1) a.together += 1;
      bump(a.months, r.date.slice(0, 7));
      if (r.model) bump(a.models, r.model);
    }
  }
  const repairIds = new Set(d.repairs.map((r) => r.id));
  for (const r of d.onsite) {
    const names = people(r.technician);
    // 수리 이력과 이은 방문은 그 수리로 이미 셌다 → 방문수리 칸에는 보이되 합계·월·모델에는 한 번만
    const dup = !!r.repairId && repairIds.has(r.repairId);
    for (const n of names) {
      const a = acc(n);
      a.onsite += 1;
      if (dup) { a.linked += 1; continue; }
      if (names.length > 1) a.together += 1;
      if (r.date) bump(a.months, r.date.slice(0, 7));
      const model = r.machine.trim();
      if (model) bump(a.models, model);
    }
  }
  for (const r of d.board) {
    for (const n of people(r.technician)) {
      const a = acc(n);
      a.board += 1;
      if (r.days != null) a.days.push(r.days);
    }
  }
  return [...map.entries()]
    .map(([name, a]) => ({
      name,
      branch: name === UNASSIGNED ? null : techBranch.get(name) ?? null,
      repairs: a.repairs, repairAmount: a.amount, onsite: a.onsite, board: a.board,
      total: a.repairs + a.onsite - a.linked, together: a.together,
      months: months.map((k) => a.months.get(k) ?? 0),
      topModels: [...a.models.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3),
      avgDays: a.days.length ? (a.days.reduce((s, v) => s + v, 0) / a.days.length).toFixed(1) : "-",
    }))
    .sort((x, y) => Number(x.name === UNASSIGNED) - Number(y.name === UNASSIGNED) || y.total - x.total || y.board - x.board || x.name.localeCompare(y.name, "ko"));
}

export type MonthRow = {
  key: string; label: string;
  repairs: number; repairAmount: number; onsite: number;
  partSales: number; partAmount: number; machines: number; machineAmount: number; board: number;
};

/** 달마다 한 줄 */
export function monthlyRows(d: StatsData, months: string[]): MonthRow[] {
  const rows = new Map(months.map((k) => [k, { key: k, label: monthLabel(k), repairs: 0, repairAmount: 0, onsite: 0, partSales: 0, partAmount: 0, machines: 0, machineAmount: 0, board: 0 } as MonthRow]));
  const at = (date: string | null) => (date ? rows.get(date.slice(0, 7)) : undefined);
  for (const r of d.repairs) { const row = at(r.date); if (row) { row.repairs += 1; row.repairAmount += r.total || 0; } }
  for (const r of d.onsite) { const row = at(r.date); if (row) row.onsite += 1; }
  for (const r of d.partSales) { const row = at(r.date); if (row) { row.partSales += 1; row.partAmount += r.total || 0; } }
  for (const r of d.machineSales) { const row = at(r.date); if (row) { row.machines += 1; row.machineAmount += r.price || 0; } }
  for (const r of d.board) { const row = at(r.date); if (row) row.board += 1; }
  return months.map((k) => rows.get(k)!);
}

export const classLabel = (c: string | null | undefined) => (!c ? "기타" : c === "농업용트랙터" ? "트랙터" : c);

export type GroupStat = { label: string; count: number; amount: number; newCount: number; usedCount: number };

/** 기계 판매를 기종별로 (대수 많은 순) */
export function salesByClass(list: MachineSaleRec[]): GroupStat[] {
  const map = new Map<string, GroupStat>();
  for (const s of list) {
    const label = classLabel(s.classification);
    const g = map.get(label) ?? { label, count: 0, amount: 0, newCount: 0, usedCount: 0 };
    g.count += 1; g.amount += s.price || 0;
    if (s.machineType === "새기계") g.newCount += 1;
    if (s.machineType === "중고기계") g.usedCount += 1;
    map.set(label, g);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.amount - a.amount);
}

/** 영업담당이 적힌 판매만 사람별로 (적힌 게 없으면 빈 목록) */
export function salesBySalesperson(list: MachineSaleRec[]): GroupStat[] {
  const map = new Map<string, GroupStat>();
  for (const s of list) {
    const label = s.salesperson?.trim();
    if (!label) continue;
    const g = map.get(label) ?? { label, count: 0, amount: 0, newCount: 0, usedCount: 0 };
    g.count += 1; g.amount += s.price || 0;
    if (s.machineType === "새기계") g.newCount += 1;
    if (s.machineType === "중고기계") g.usedCount += 1;
    map.set(label, g);
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

/** 부품 판매를 지점별로 */
export function partSalesByBranch(list: PartSaleRec[]): { branch: string; count: number; amount: number }[] {
  const map = new Map<string, { branch: string; count: number; amount: number }>();
  for (const s of list) {
    const b = s.branch || "지점 없음";
    const g = map.get(b) ?? { branch: b, count: 0, amount: 0 };
    g.count += 1; g.amount += s.total || 0;
    map.set(b, g);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount);
}

/** 만원 단위 (1억 이상은 억 단위까지) */
export function manwon(won: number): string {
  const man = Math.round(won / 10000);
  if (Math.abs(man) >= 10000) {
    const eok = Math.trunc(man / 10000), rest = Math.abs(man % 10000);
    return rest ? `${eok}억 ${rest.toLocaleString("ko-KR")}만원` : `${eok}억원`;
  }
  return `${man.toLocaleString("ko-KR")}만원`;
}

/** 엑셀로 받기: 시트 이름 → 2차원 배열 */
export function statsSheets(d: StatsData, techs: TechStat[], months: MonthRow[], techBranch: Map<string, string>): Record<string, (string | number)[][]> {
  return {
    월별: [
      ["월", "수리 건", "수리 금액", "방문수리 완료", "부품 판매 건", "부품 판매 금액", "기계 판매 대", "기계 판매 금액", "작업현황판 출고"],
      ...months.map((m) => [m.key, m.repairs, m.repairAmount, m.onsite, m.partSales, m.partAmount, m.machines, m.machineAmount, m.board]),
    ],
    기사별: [
      ["기사", "소속", "수리이력 건", "수리 금액", "방문수리 완료", "합계(수리+방문)", "같이 한 일", "작업현황판 출고", "평균 수리일"],
      ...techs.map((t) => [t.name, t.branch ?? "", t.repairs, t.repairAmount, t.onsite, t.total, t.together, t.board, t.avgDays]),
    ],
    수리이력: [
      ["수리일", "지점", "기사", "고객", "모델", "내용", "금액", "무상"],
      ...d.repairs.map((r) => [r.date, repairBranch(r, techBranch) ?? "", r.technician ?? "", r.customer, r.model, r.content, r.total, r.free ? "무상" : ""]),
    ],
    방문수리: [
      ["완료일", "지점", "기사", "고객", "기계", "분류", "내용"],
      ...d.onsite.map((r) => [r.date ?? "", r.branch ?? "", r.technician ?? "", r.customer, r.machine, r.category ?? "", r.detail]),
    ],
    부품판매: [
      ["판매일", "지점", "구매자", "품목 수", "금액"],
      ...d.partSales.map((r) => [r.date, r.branch ?? "", r.buyer, r.items, r.total]),
    ],
    기계판매: [
      ["판매일", "모델", "기종", "구분", "고객", "판매가", "영업담당"],
      ...d.machineSales.map((r) => [r.date, r.model, classLabel(r.classification), r.machineType ?? "", r.customer, r.price, r.salesperson ?? ""]),
    ],
    작업현황판출고: [
      ["완료일", "지점", "기사", "고객", "기계", "모델", "입고일", "수리완료·출고일", "수리 기간(일)"],
      ...d.board.map((r) => [r.date ?? "", r.branch, r.technician, r.customer, r.machine, r.model, r.entry, r.done, r.days ?? ""]),
    ],
  };
}
