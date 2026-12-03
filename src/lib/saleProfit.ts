/**
 * 기계 판매 손익 (세금 관리용): 판매가 − (매입가 + 부품대금 + 공임 + 기타 비용) = 남는 돈.
 * 판매 한 건(machine_sales_history 'sale')마다 machine_sale_costs 한 줄. 매입가를 아직 안 넣은 판매는
 * DB가 준 purchase_hint(그 판매 전 마지막 중고 인수·보상가, 없으면 기계 매입가)로 「추정」해서 보여 준다.
 */

export type CostForm = { purchase: string; parts: string; labor: string; other: string; memo: string };

const raw = (s: string | null | undefined) => String(s ?? "").replace(/[^\d]/g, "");
const num = (s: string | null | undefined) => (raw(s) === "" ? null : Number(raw(s)));

export const emptyCostForm = (purchase?: number | null): CostForm => ({
  purchase: purchase ? String(Math.round(purchase)) : "", parts: "", labor: "", other: "", memo: "",
});

/** 저장된 손익 → 입력 칸 */
export function costFormFrom(c: { purchase_cost: number | null; parts_cost: number | null; labor_cost: number | null; other_cost: number | null; memo: string | null } | null | undefined, hint?: number | null): CostForm {
  if (!c) return emptyCostForm(hint);
  const s = (v: number | null) => (v ? String(Math.round(Number(v))) : "");
  return { purchase: c.purchase_cost != null ? String(Math.round(Number(c.purchase_cost))) : hint ? String(Math.round(hint)) : "", parts: s(c.parts_cost), labor: s(c.labor_cost), other: s(c.other_cost), memo: c.memo ?? "" };
}

/** 비용 합계 (빈 칸은 0) */
export const costTotal = (c: CostForm) => (num(c.purchase) ?? 0) + (num(c.parts) ?? 0) + (num(c.labor) ?? 0) + (num(c.other) ?? 0);

/** 하나라도 적었나 */
export const costsTouched = (c: CostForm) => [c.purchase, c.parts, c.labor, c.other].some((v) => raw(v) !== "") || !!c.memo.trim();

/** 판매가 − 비용 = 남는 돈, 이익률(판매가 대비) */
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
    other_cost: num(c.other) ?? 0,
    memo: c.memo.trim() || null,
  };
}

/** 퍼센트 (소수 한 자리) */
export const pct = (rate: number | null | undefined) => (rate == null ? "-" : `${(Math.round(rate * 1000) / 10).toLocaleString("ko-KR")}%`);

/* ── 판매 손익 표 ─────────────────────────────────────────────── */

/** machine_sale_profits 한 줄 */
export type ProfitRow = {
  history_id: string; machine_id: string; sale_date: string; sale_price: number | null;
  buyer_id: string | null; buyer_name: string | null;
  model_name: string | null; manufacturer: string | null; serial_number: string | null; machine_type: string | null; classification: string | null; entry_date: string | null;
  purchase_cost: number | null; purchase_hint: number | null; parts_cost: number; labor_cost: number; other_cost: number; memo: string | null;
  has_costs: boolean; costs_updated_at: string | null;
};

export type ProfitView = ProfitRow & {
  /** 계산에 쓴 매입가 (넣은 값, 없으면 추정) */
  purchase: number | null;
  /** 매입가를 안 넣어 추정값을 썼다 */
  estimated: boolean;
  cost: number;
  /** 매입가를 모르면 null (남는 돈을 셀 수 없다) */
  profit: number | null;
  rate: number | null;
};

const n = (v: unknown) => Number(v) || 0;

export function profitView(r: ProfitRow): ProfitView {
  const purchase = r.purchase_cost != null ? n(r.purchase_cost) : r.purchase_hint != null ? n(r.purchase_hint) : null;
  const cost = (purchase ?? 0) + n(r.parts_cost) + n(r.labor_cost) + n(r.other_cost);
  const price = n(r.sale_price);
  const profit = purchase == null ? null : price - cost;
  return { ...r, purchase, estimated: r.purchase_cost == null && purchase != null, cost, profit, rate: profit == null || price <= 0 ? null : profit / price };
}

export type ProfitTotals = {
  count: number; sales: number; purchase: number; parts: number; labor: number; other: number; cost: number;
  /** 매입가를 아는 판매만 */
  profit: number; profitSales: number; rate: number | null;
  /** 매입가 모름 · 추정 */
  missing: number; estimated: number;
};

export function profitTotals(rows: ProfitView[]): ProfitTotals {
  const t: ProfitTotals = { count: rows.length, sales: 0, purchase: 0, parts: 0, labor: 0, other: 0, cost: 0, profit: 0, profitSales: 0, rate: null, missing: 0, estimated: 0 };
  for (const r of rows) {
    t.sales += n(r.sale_price);
    t.purchase += r.purchase ?? 0;
    t.parts += n(r.parts_cost); t.labor += n(r.labor_cost); t.other += n(r.other_cost);
    t.cost += r.cost;
    if (r.profit == null) t.missing++;
    else { t.profit += r.profit; t.profitSales += n(r.sale_price); }
    if (r.estimated) t.estimated++;
  }
  t.rate = t.profitSales > 0 ? t.profit / t.profitSales : null;
  return t;
}

export type MachineKind = "all" | "used" | "new";
export const MACHINE_KIND_LABEL: Record<MachineKind, string> = { all: "전체", used: "중고", new: "새 기계" };
export const kindOf = (machineType: string | null | undefined): Exclude<MachineKind, "all"> => (machineType === "중고기계" ? "used" : "new");

export function filterProfits(rows: ProfitView[], kind: MachineKind, q: string): ProfitView[] {
  const t = q.trim().toLowerCase();
  return rows.filter((r) => (kind === "all" || kindOf(r.machine_type) === kind)
    && (!t || [r.model_name, r.manufacturer, r.serial_number, r.buyer_name, r.memo].some((v) => (v ?? "").toLowerCase().includes(t))));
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

/** 엑셀 한 줄 (제조번호 「미확인-…」은 비운다) */
export function profitSheetRows(rows: ProfitView[]) {
  return rows.map((r) => ({
    판매일: r.sale_date,
    구분: kindOf(r.machine_type) === "used" ? "중고" : "새 기계",
    제조사: r.manufacturer ?? "",
    모델: r.model_name ?? "",
    제조번호: r.serial_number && !r.serial_number.startsWith("미확인-") ? r.serial_number : "",
    구매자: r.buyer_name ?? "",
    판매가: n(r.sale_price),
    매입가: r.purchase ?? "",
    "매입가 추정": r.estimated ? "추정" : "",
    부품대금: n(r.parts_cost),
    공임: n(r.labor_cost),
    "기타 비용": n(r.other_cost),
    "비용 합계": r.cost,
    "남는 돈": r.profit ?? "",
    "이익률(%)": r.rate == null ? "" : Math.round(r.rate * 1000) / 10,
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
