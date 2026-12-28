import { classLabel, monthKeysOf } from "@/lib/performanceStats";

/**
 * 기계 손익: 판매가 − (매입가 + 부품대금 + 공임 + 운송비 + 기타) = 손익.
 * - 부품대금·공임 = 재고 수리(재고일 때 그 기계에 적은 수리이력, repairs.stock_repair)의 부품·공임 + 수리이력 밖에 든 돈(직접 넣은 값).
 * - 판매 한 건(machine_sales_history 'sale')마다 machine_sale_costs 한 줄, history_id 없는 줄은 아직 안 판 재고의 원가 (판매 처리 때 그 판매로 옮겨 간다).
 * - 매입가를 안 넣은 판매는 DB가 준 purchase_hint(그 판매 전 마지막 중고 인수·보상가, 없으면 기계 매입가)로 「추정」해서 보여 준다.
 * - 앱 이전 판매(판매 처리 기록 없이 판매일만 있는 기계)도 판매 손익 표에 들어간다 (source 'imported').
 */

export type CostForm = { purchase: string; parts: string; labor: string; transport: string; other: string; memo: string };
/** 재고 수리에서 자동으로 들어오는 부품·공임 */
export type RepairSums = { parts: number; labor: number; count: number };
export const NO_REPAIRS: RepairSums = { parts: 0, labor: 0, count: 0 };

const raw = (s: string | null | undefined) => String(s ?? "").replace(/[^\d]/g, "");
const num = (s: string | null | undefined) => (raw(s) === "" ? null : Number(raw(s)));
const n = (v: unknown) => Number(v) || 0;

export const emptyCostForm = (purchase?: number | null): CostForm => ({
  purchase: purchase ? String(Math.round(purchase)) : "", parts: "", labor: "", transport: "", other: "", memo: "",
});

type SavedCosts = { purchase_cost: number | null; parts_cost: number | null; labor_cost: number | null; transport_cost?: number | null; other_cost: number | null; memo: string | null };

/** 저장된 손익 → 입력 칸 */
export function costFormFrom(c: SavedCosts | null | undefined, hint?: number | null): CostForm {
  if (!c) return emptyCostForm(hint);
  const s = (v: number | null | undefined) => (v ? String(Math.round(Number(v))) : "");
  return {
    purchase: c.purchase_cost != null ? String(Math.round(Number(c.purchase_cost))) : hint ? String(Math.round(hint)) : "",
    parts: s(c.parts_cost), labor: s(c.labor_cost), transport: s(c.transport_cost), other: s(c.other_cost), memo: c.memo ?? "",
  };
}

/** 원가 합계 (빈 칸은 0) = 매입가 + 부품대금 + 공임 + 운송비 + 기타, 재고 수리 부품·공임 포함 */
export const costTotal = (c: CostForm, repair: RepairSums = NO_REPAIRS) =>
  (num(c.purchase) ?? 0) + (num(c.parts) ?? 0) + (num(c.labor) ?? 0) + (num(c.transport) ?? 0) + (num(c.other) ?? 0) + repair.parts + repair.labor;

/** 원가 줄 (계산식 보여 주기용) */
export function costLines(c: CostForm, repair: RepairSums = NO_REPAIRS) {
  return {
    purchase: num(c.purchase),
    parts: repair.parts + (num(c.parts) ?? 0), partsRepair: repair.parts, partsExtra: num(c.parts) ?? 0,
    labor: repair.labor + (num(c.labor) ?? 0), laborRepair: repair.labor, laborExtra: num(c.labor) ?? 0,
    transport: num(c.transport) ?? 0, other: num(c.other) ?? 0,
  };
}

/** 하나라도 적었나 */
export const costsTouched = (c: CostForm) => [c.purchase, c.parts, c.labor, c.transport, c.other].some((v) => raw(v) !== "") || !!c.memo.trim();

/** 판매가 − 원가 = 손익, 이익률(판매가 대비) */
export function profitOf(price: number, cost: number) {
  const profit = price - cost;
  return { profit, rate: price > 0 ? profit / price : null };
}

/** sell_machine p.costs · set_machine_sale_costs에 넘기는 값 (아무것도 안 적었으면 null) */
export function costsPayload(c: CostForm) {
  if (!costsTouched(c)) return null;
  return {
    purchase_cost: num(c.purchase),
    parts_cost: num(c.parts) ?? 0,
    labor_cost: num(c.labor) ?? 0,
    transport_cost: num(c.transport) ?? 0,
    other_cost: num(c.other) ?? 0,
    memo: c.memo.trim() || null,
  };
}

/** 퍼센트 (소수 한 자리) */
export const pct = (rate: number | null | undefined) => (rate == null ? "-" : `${(Math.round(rate * 1000) / 10).toLocaleString("ko-KR")}%`);

/* ── 재고 수리 → 어느 판매의 원가인가 ───────────────────────────── */

export type StockRepair = { id: string; repair_date: string; created_at?: string; repair_content: string | null; labor_cost: number | null; repair_parts?: { quantity: number | null; unit_price: number | null }[] | null };

/** 수리 한 건의 원가: 부품 = 수량 × 단가 (무상으로 적었어도 원가), 공임 */
export const repairCost = (r: StockRepair) => ({
  parts: Math.round((r.repair_parts ?? []).reduce((s, p) => s + n(p.quantity) * n(p.unit_price), 0)),
  labor: n(r.labor_cost),
});

export function sumRepairs(list: StockRepair[]): RepairSums {
  return list.reduce((s, r) => { const c = repairCost(r); return { parts: s.parts + c.parts, labor: s.labor + c.labor, count: s.count + 1 }; }, { ...NO_REPAIRS });
}

/** 팔았다가 같은 날 다시 들여온 기계: 들여온 뒤에 적은 수리는 그 판매 것이 아니라 지금 재고의 수리다 */
const cameBack = (history: HistoryEvent[], sale: HistoryEvent, r: Pick<StockRepair, "repair_date" | "created_at">) =>
  !!r.created_at && history.some((t) => t.event_type === "trade_in" && t.created_at > sale.created_at && t.event_date <= r.repair_date && t.created_at < r.created_at!);

/**
 * 재고 수리가 들어가는 판매: 수리일과 같거나 뒤인 가장 이른, 취소 안 된 판매 (없으면 null = 아직 안 판 재고의 원가).
 * DB의 _stock_repair_sale(기계, 수리일, 적은 때)과 같은 규칙. history는 그 기계의 판매 이력 전체 (인수·반납까지).
 */
export function stockRepairSale<T extends HistoryEvent>(history: T[], r: Pick<StockRepair, "repair_date" | "created_at">): T | null {
  return activeSales(history).filter((s) => s.event_date >= r.repair_date && !cameBack(history, s, r))
    .sort((a, b) => a.event_date.localeCompare(b.event_date) || a.created_at.localeCompare(b.created_at))[0] ?? null;
}

/** 판매(또는 null = 재고)마다 재고 수리 묶기 */
export function groupStockRepairs<R extends StockRepair, T extends HistoryEvent>(history: T[], repairs: R[]): Map<string | null, R[]> {
  const out = new Map<string | null, R[]>();
  for (const r of repairs) {
    const key = stockRepairSale(history, r)?.id ?? null;
    out.set(key, [...(out.get(key) ?? []), r]);
  }
  for (const list of out.values()) list.sort((a, b) => a.repair_date.localeCompare(b.repair_date));
  return out;
}

/* ── 판매 손익 표 ─────────────────────────────────────────────── */

/** machine_sale_profits 한 줄 */
export type ProfitRow = {
  /** 앱 이전 판매는 null (손익을 넣으면 그때 판매 기록이 생긴다) */
  history_id: string | null; machine_id: string; sale_date: string; sale_price: number | null;
  buyer_id: string | null; buyer_name: string | null;
  model_name: string | null; manufacturer: string | null; serial_number: string | null; machine_type: string | null; classification: string | null; entry_date: string | null;
  purchase_cost: number | null; purchase_hint: number | null; parts_cost: number; labor_cost: number; transport_cost?: number; other_cost: number; memo: string | null;
  has_costs: boolean; costs_updated_at: string | null;
  repair_parts?: number; repair_labor?: number; repair_count?: number;
  source?: "app" | "imported";
};

export type ProfitView = ProfitRow & {
  key: string;
  /** 계산에 쓴 매입가 (넣은 값, 없으면 추정) */
  purchase: number | null;
  /** 매입가를 안 넣어 추정값을 썼다 */
  estimated: boolean;
  /** 판매가 (모르면 null) */
  price: number | null;
  /** 부품대금·공임 = 재고 수리 + 직접 넣은 값 */
  parts: number; labor: number; transport: number; other: number;
  repair: RepairSums;
  cost: number;
  /** 매입가나 판매가를 모르면 null (손익을 셀 수 없다) */
  profit: number | null;
  rate: number | null;
};

export function profitView(r: ProfitRow): ProfitView {
  const purchase = r.purchase_cost != null ? n(r.purchase_cost) : r.purchase_hint != null ? n(r.purchase_hint) : null;
  const repair = { parts: n(r.repair_parts), labor: n(r.repair_labor), count: n(r.repair_count) };
  const parts = repair.parts + n(r.parts_cost), labor = repair.labor + n(r.labor_cost), transport = n(r.transport_cost), other = n(r.other_cost);
  const cost = (purchase ?? 0) + parts + labor + transport + other;
  const price = n(r.sale_price) > 0 ? n(r.sale_price) : null;
  const profit = purchase == null || price == null ? null : price - cost;
  return {
    ...r, key: r.history_id ?? `m:${r.machine_id}:${r.sale_date}`,
    purchase, estimated: r.purchase_cost == null && purchase != null, price, parts, labor, transport, other, repair, cost,
    profit, rate: profit == null || !price ? null : profit / price,
  };
}

export type ProfitTotals = {
  count: number;
  /** 판매가를 아는 판매의 합 */
  sales: number; priced: number;
  purchase: number; parts: number; labor: number; transport: number; other: number; cost: number;
  /** 매입가·판매가를 다 아는 판매만 */
  profit: number; profitCount: number; profitSales: number; profitCost: number; rate: number | null;
  /** 매입가 모름 · 판매가 모름 · 추정 · 앱 이전 */
  missing: number; noPrice: number; estimated: number; imported: number;
  /** 손익을 셀 수 없는 판매 (매입가나 판매가를 모름) */
  unknown: number;
};

export function profitTotals(rows: ProfitView[]): ProfitTotals {
  const t: ProfitTotals = {
    count: rows.length, sales: 0, priced: 0, purchase: 0, parts: 0, labor: 0, transport: 0, other: 0, cost: 0,
    profit: 0, profitCount: 0, profitSales: 0, profitCost: 0, rate: null, missing: 0, noPrice: 0, estimated: 0, imported: 0, unknown: 0,
  };
  for (const r of rows) {
    if (r.price != null) { t.sales += r.price; t.priced++; } else t.noPrice++;
    t.purchase += r.purchase ?? 0;
    t.parts += r.parts; t.labor += r.labor; t.transport += r.transport; t.other += r.other;
    t.cost += r.cost;
    if (r.purchase == null) t.missing++;
    if (r.profit != null) { t.profit += r.profit; t.profitCount++; t.profitSales += r.price ?? 0; t.profitCost += r.cost; } else t.unknown++;
    if (r.estimated) t.estimated++;
    if (r.source === "imported") t.imported++;
  }
  t.rate = t.profitSales > 0 ? t.profit / t.profitSales : null;
  return t;
}

export type MachineKind = "all" | "used" | "new";
export const MACHINE_KIND_LABEL: Record<MachineKind, string> = { all: "전체", used: "중고", new: "새 기계" };
export const kindOf = (machineType: string | null | undefined): Exclude<MachineKind, "all"> => (machineType === "중고기계" ? "used" : "new");

export function filterProfits<T extends { machine_type: string | null; model_name: string | null; manufacturer: string | null; serial_number: string | null; memo: string | null; buyer_name?: string | null }>(rows: T[], kind: MachineKind, q: string): T[] {
  const t = q.trim().toLowerCase();
  return rows.filter((r) => (kind === "all" || kindOf(r.machine_type) === kind)
    && (!t || [r.model_name, r.manufacturer, r.serial_number, r.buyer_name, r.memo].some((v) => (v ?? "").toLowerCase().includes(t))));
}

/* ── 모아 보기: 월별 · 중고/새 기계 · 기종 ─────────────────────────── */

export type GroupRow = { key: string; label: string; count: number; sales: number; priced: number; cost: number; profit: number; profitCount: number; profitSales: number; rate: number | null };

function group(rows: ProfitView[], keyOf: (r: ProfitView) => string, labelOf: (k: string) => string, keys?: string[]): GroupRow[] {
  const map = new Map<string, GroupRow>();
  const get = (k: string) => {
    let g = map.get(k);
    if (!g) { g = { key: k, label: labelOf(k), count: 0, sales: 0, priced: 0, cost: 0, profit: 0, profitCount: 0, profitSales: 0, rate: null }; map.set(k, g); }
    return g;
  };
  for (const k of keys ?? []) get(k);
  for (const r of rows) {
    const g = get(keyOf(r));
    g.count++;
    if (r.price != null) { g.sales += r.price; g.priced++; }
    if (r.profit != null) { g.profit += r.profit; g.cost += r.cost; g.profitCount++; g.profitSales += r.price ?? 0; }
  }
  const out = [...map.values()];
  for (const g of out) g.rate = g.profitSales > 0 ? g.profit / g.profitSales : null;
  return out;
}

/** 달마다 (기간 안의 달은 판매가 없어도 넣는다, 오늘 이후 달은 뺀다) */
export function monthlyProfit(rows: ProfitView[], from: string, to: string, today: string): GroupRow[] {
  const end = to < today ? to : today;
  const keys = from <= end ? monthKeysOf({ from, to: end }) : [];
  return group(rows, (r) => r.sale_date.slice(0, 7), (k) => `${k.slice(0, 4)}년 ${Number(k.slice(5, 7))}월`, keys).sort((a, b) => a.key.localeCompare(b.key));
}

export function profitByKind(rows: ProfitView[]): GroupRow[] {
  return group(rows, (r) => kindOf(r.machine_type), (k) => MACHINE_KIND_LABEL[k as MachineKind]).sort((a, b) => b.sales - a.sales);
}

export function profitByClass(rows: ProfitView[]): GroupRow[] {
  return group(rows, (r) => classLabel(r.classification), (k) => k).sort((a, b) => b.sales - a.sales || b.count - a.count);
}

/* ── 아직 안 판 재고의 원가 ─────────────────────────────────────── */

/** machine_stock_costs 한 줄 */
export type StockRow = {
  machine_id: string; model_name: string | null; manufacturer: string | null; serial_number: string | null; machine_type: string | null; classification: string | null; entry_date: string | null;
  purchase_cost: number | null; purchase_hint: number | null; parts_cost: number; labor_cost: number; transport_cost: number; other_cost: number; memo: string | null;
  has_costs: boolean; costs_updated_at: string | null; repair_parts: number; repair_labor: number; repair_count: number;
  asking_price: number | null; listing_status: string | null;
};

export type StockView = StockRow & {
  purchase: number | null; estimated: boolean; repair: RepairSums;
  parts: number; labor: number; transport: number; other: number; cost: number;
  /** 판매 희망가 − 원가 (매입가·희망가를 알 때) */
  expected: number | null;
};

export function stockView(r: StockRow): StockView {
  const purchase = r.purchase_cost != null ? n(r.purchase_cost) : r.purchase_hint != null ? n(r.purchase_hint) : null;
  const repair = { parts: n(r.repair_parts), labor: n(r.repair_labor), count: n(r.repair_count) };
  const parts = repair.parts + n(r.parts_cost), labor = repair.labor + n(r.labor_cost), transport = n(r.transport_cost), other = n(r.other_cost);
  const cost = (purchase ?? 0) + parts + labor + transport + other;
  const asking = n(r.asking_price);
  return { ...r, purchase, estimated: r.purchase_cost == null && purchase != null, repair, parts, labor, transport, other, cost, expected: purchase != null && asking > 0 ? asking - cost : null };
}

/** 기계 한 대의 재고 원가 줄 (열린 원가표 + 재고 수리 + 기계 매입가 + 매물 판매 가격) — stockView로 원가·예상 손익을 낸다 */
export function stockRowOf(
  m: { id: string; model_name?: string | null; manufacturer?: string | null; serial_number?: string | null; machine_type?: string | null; classification?: string | null; entry_date?: string | null; purchase_price?: number | null },
  sheet: SavedCosts | null | undefined, repair: RepairSums, asking: number | null | undefined,
): StockRow {
  return {
    machine_id: m.id, model_name: m.model_name ?? null, manufacturer: m.manufacturer ?? null, serial_number: m.serial_number ?? null,
    machine_type: m.machine_type ?? null, classification: m.classification ?? null, entry_date: m.entry_date ?? null,
    purchase_cost: sheet?.purchase_cost != null ? n(sheet.purchase_cost) : null, purchase_hint: m.purchase_price != null ? n(m.purchase_price) : null,
    parts_cost: n(sheet?.parts_cost), labor_cost: n(sheet?.labor_cost), transport_cost: n(sheet?.transport_cost), other_cost: n(sheet?.other_cost),
    memo: sheet?.memo ?? null, has_costs: !!sheet, costs_updated_at: null,
    repair_parts: repair.parts, repair_labor: repair.labor, repair_count: repair.count, asking_price: asking ? n(asking) : null, listing_status: null,
  };
}

export type StockTotals = { count: number; cost: number; missing: number; asking: number; askingCount: number; expected: number; expectedCount: number; repairs: number };

export function stockTotals(rows: StockView[]): StockTotals {
  const t: StockTotals = { count: rows.length, cost: 0, missing: 0, asking: 0, askingCount: 0, expected: 0, expectedCount: 0, repairs: 0 };
  for (const r of rows) {
    t.cost += r.cost;
    if (r.purchase == null) t.missing++;
    if (n(r.asking_price) > 0) { t.asking += n(r.asking_price); t.askingCount++; }
    if (r.expected != null) { t.expected += r.expected; t.expectedCount++; }
    t.repairs += r.repair.parts + r.repair.labor;
  }
  return t;
}

/* ── 기간 (부가세 1기·2기, 해, 달) ───────────────────────────────── */

export type PeriodKey = "year" | "h1" | "h2" | "lastYear" | "lastH2" | "month" | "lastMonth";
export const PERIOD_LABEL: Record<PeriodKey, string> = {
  year: "올해", h1: "올해 1기 (1~6월)", h2: "올해 2기 (7~12월)", lastYear: "지난해", lastH2: "지난해 2기", month: "이번 달", lastMonth: "지난달",
};

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;

/** today(YYYY-MM-DD) 기준 기간 [from, to] (to 포함) */
export function periodRange(key: PeriodKey, today: string): [string, string] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  switch (key) {
    case "year": return [`${y}-01-01`, `${y}-12-31`];
    case "h1": return [`${y}-01-01`, `${y}-06-30`];
    case "h2": return [`${y}-07-01`, `${y}-12-31`];
    case "lastYear": return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    case "lastH2": return [`${y - 1}-07-01`, `${y - 1}-12-31`];
    case "month": return [`${ym(y, m)}-01`, `${ym(y, m)}-${lastDay(y, m)}`];
    case "lastMonth": {
      const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
      return [`${ym(py, pm)}-01`, `${ym(py, pm)}-${lastDay(py, pm)}`];
    }
  }
}

/* ── 엑셀 ─────────────────────────────────────────────────────── */

const serialOf = (s: string | null) => (s && !s.startsWith("미확인-") ? s : "");

/** 판매 손익 한 줄씩 (제조번호 「미확인-…」은 비운다) */
export function profitSheetRows(rows: ProfitView[]) {
  return rows.map((r) => ({
    판매일: r.sale_date,
    구분: kindOf(r.machine_type) === "used" ? "중고" : "새 기계",
    기종: classLabel(r.classification),
    기록: r.source === "imported" ? "앱 이전" : "판매 처리",
    제조사: r.manufacturer ?? "",
    모델: r.model_name ?? "",
    제조번호: serialOf(r.serial_number),
    구매자: r.buyer_name ?? "",
    판매가: r.price ?? "",
    매입가: r.purchase ?? "",
    "매입가 추정": r.estimated ? "추정" : "",
    "부품대금(수리이력)": r.repair.parts,
    "부품대금(그 밖)": n(r.parts_cost),
    "공임(수리이력)": r.repair.labor,
    "공임(그 밖)": n(r.labor_cost),
    운송비: r.transport,
    "기타 비용": r.other,
    "원가 합계": r.cost,
    손익: r.profit ?? "",
    "이익률(%)": r.rate == null ? "" : Math.round(r.rate * 1000) / 10,
    메모: r.memo ?? "",
  }));
}

export function groupSheetRows(rows: GroupRow[], head: string) {
  return rows.map((g) => ({
    [head]: g.label, 대수: g.count, 매출: g.sales, "판매가 모름": g.count - g.priced,
    "손익 셀 수 있는 대수": g.profitCount, 원가: g.cost, 손익: g.profit, "이익률(%)": g.rate == null ? "" : Math.round(g.rate * 1000) / 10,
  }));
}

export function stockSheetRows(rows: StockView[]) {
  return rows.map((r) => ({
    구분: kindOf(r.machine_type) === "used" ? "중고" : "새 기계",
    기종: classLabel(r.classification),
    제조사: r.manufacturer ?? "",
    모델: r.model_name ?? "",
    제조번호: serialOf(r.serial_number),
    입고일: r.entry_date ?? "",
    매입가: r.purchase ?? "",
    "매입가 추정": r.estimated ? "추정" : "",
    "부품대금(수리이력)": r.repair.parts,
    "부품대금(그 밖)": n(r.parts_cost),
    "공임(수리이력)": r.repair.labor,
    "공임(그 밖)": n(r.labor_cost),
    운송비: r.transport,
    "기타 비용": r.other,
    "원가 합계": r.cost,
    "판매 희망가": r.asking_price ?? "",
    "예상 손익": r.expected ?? "",
    메모: r.memo ?? "",
  }));
}

/* ── 기계 상세: 판매마다 손익 ──────────────────────────────────── */

export type HistoryEvent = { id: string; event_type: string; event_date: string; created_at: string; price: number | null };

const after = (h: HistoryEvent[], e: HistoryEvent, types: string[]) =>
  h.filter((x) => x.created_at > e.created_at && types.includes(x.event_type)).sort((a, b) => a.created_at.localeCompare(b.created_at));

/** 취소(반납)되지 않은 판매 (최근 것 먼저) */
export function activeSales<T extends HistoryEvent>(history: T[]): T[] {
  return history.filter((e) => e.event_type === "sale" && after(history, e, ["sale", "return", "trade_in"])[0]?.event_type !== "return")
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** 매입가를 안 넣은 판매의 추정 매입가: 그 판매 전 마지막 중고 인수·보상가, 그 뒤 일이 없으면 기계 매입가 (DB와 같은 규칙) */
export function purchaseHintFor(history: HistoryEvent[], saleId: string, machinePurchase: number | null | undefined): number | null {
  const sale = history.find((e) => e.id === saleId);
  if (!sale) return null;
  const trade = history.filter((e) => e.event_type === "trade_in" && e.created_at < sale.created_at && n(e.price) > 0)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (trade) return n(trade.price);
  return after(history, sale, ["sale", "trade_in"]).length === 0 && n(machinePurchase) > 0 ? n(machinePurchase) : null;
}
