import { asTaxType, TAX_TYPE_LABEL, TAX_TYPES, type TaxType } from "@/lib/taxType";

/**
 * 세무·마감 「부가세 집계」 (vat_summary RPC, migration 0101).
 * 매출: 장부 전환일 전은 천년경영 신천년, 뒤는 CSGM 장부(book 'app'). 과세 구분은 줄마다 (천년경영 줄은 부가세가 있으면 과세).
 * 매입: 매입관리 전표 (반품은 빼기). 지출: 매입 전표에 딸리지 않은 지출의 부가세 칸.
 * 매입세액은 세금계산서를 받았거나 카드로 산 매입만 넣는다(deduct). 계산서가 아직 없는 매입의 부가세는 따로 보여 준다(pendingVat).
 * 입금 할인은 매출에서 빼지 않고 참고로만 보여 준다 (원장 끝전 정리·조정이 섞여 있어서).
 */

export type VatSalesRow = { ym: string; src: "mj" | "app"; tax_type: string; n: number; supply: number; vat: number; total: number };
export type VatDiscountRow = { ym: string; src: "mj" | "app"; n: number; amount: number };
/** deduct = 계산서를 받았거나 카드로 산 것 (0145 전 서버는 안 보내므로 계산서 표시로 본다) */
export type VatPurchaseRow = { ym: string; invoice: boolean; deduct?: boolean; is_return: boolean; n: number; supply: number; vat: number; total: number; n_no_vat: number };
export const isDeductible = (r: Pick<VatPurchaseRow, "invoice" | "deduct">) => r.deduct ?? r.invoice;
export type VatExpenseRow = { ym: string; n: number; amount: number; vat: number; n_no_vat: number };
export type VatSummaryData = {
  switch_date: string;
  sales: VatSalesRow[];
  discounts: VatDiscountRow[];
  purchases: VatPurchaseRow[];
  expenses: VatExpenseRow[];
  customers: Record<string, number> | null;
};

export type Amt = { n: number; supply: number; vat: number; total: number };
const zero = (): Amt => ({ n: 0, supply: 0, vat: 0, total: 0 });
const num = (v: unknown) => Number(v) || 0;
function add(a: Amt, r: { n: number; supply: number; vat: number; total: number }, sign = 1) {
  a.n += num(r.n); a.supply += sign * num(r.supply); a.vat += sign * num(r.vat); a.total += sign * num(r.total);
}

/* ── 기간 ─────────────────────────────────────────────────────── */

export type VatPeriodKey = "h1" | "q1" | "q2" | "h2" | "q3" | "q4" | "year";
/** 칩 순서: 반기·한 해를 먼저 (휴대폰에서 지금 기가 첫 화면에 보이게), 예정·확정 분기는 뒤에 */
export const VAT_PERIODS: VatPeriodKey[] = ["h1", "h2", "year", "q1", "q2", "q3", "q4"];
export const VAT_PERIOD_LABEL: Record<VatPeriodKey, string> = {
  h1: "1기 (1~6월)", q1: "1기 예정 (1~3월)", q2: "1기 확정 (4~6월)",
  h2: "2기 (7~12월)", q3: "2기 예정 (7~9월)", q4: "2기 확정 (10~12월)", year: "한 해",
};
const PERIOD_MONTHS: Record<VatPeriodKey, [number, number]> = {
  h1: [1, 6], q1: [1, 3], q2: [4, 6], h2: [7, 12], q3: [7, 9], q4: [10, 12], year: [1, 12],
};
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function vatPeriodRange(year: number, key: VatPeriodKey): [string, string] {
  const [a, b] = PERIOD_MONTHS[key];
  return [`${year}-${pad(a)}-01`, `${year}-${pad(b)}-${pad(lastDay(year, b))}`];
}

/** 오늘이 속한 부가세 기 (1~6월 → 1기, 7~12월 → 2기) */
export function currentVatPeriod(today: string): { year: number; key: VatPeriodKey } {
  return { year: Number(today.slice(0, 4)), key: Number(today.slice(5, 7)) <= 6 ? "h1" : "h2" };
}

/** from~to 사이의 달 (YYYY-MM) */
export function monthsBetween(from: string, to: string): string[] {
  if (!from || !to || from > to) return [];
  const out: string[] = [];
  let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  const ey = Number(to.slice(0, 4)), em = Number(to.slice(5, 7));
  while ((y < ey || (y === ey && m <= em)) && out.length < 60) {
    out.push(`${y}-${pad(m)}`);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/* ── 모으기 ───────────────────────────────────────────────────── */

export type VatSummary = {
  sales: Record<TaxType, Amt>;
  salesAll: Amt;
  salesBySrc: { mj: Amt; app: Amt };
  discounts: { mj: number; app: number; n: number };
  /** deduct 계산서·카드로 산 매입, pending 아직 계산서가 없는 매입 (둘 다 반품 빼기 전), returns 반품 전체 */
  purchases: { deduct: Amt; pending: Amt; returns: Amt; net: Amt; nNoVat: number };
  expenses: { n: number; amount: number; vat: number; nNoVat: number };
  /** 매출세액 (과세 매출의 부가세) */
  outputVat: number;
  /** 매입세액: 계산서·카드로 산 매입 − 그 반품 + 지출 부가세 */
  inputVat: number;
  /** 아직 계산서가 없어 매입세액에 안 넣은 부가세 (그 반품은 뺌) */
  pendingVat: number;
  /** 예상 납부세액 = 매출세액 − 매입세액 (음수면 환급) */
  payable: number;
  customers: Record<TaxType, number>;
};

export function summarize(d: VatSummaryData | null | undefined): VatSummary {
  const sales = { 과세: zero(), 영세: zero(), 면세: zero() } as Record<TaxType, Amt>;
  const salesAll = zero();
  const salesBySrc = { mj: zero(), app: zero() };
  for (const r of d?.sales ?? []) {
    add(sales[asTaxType(r.tax_type)], r);
    add(salesAll, r);
    add(salesBySrc[r.src === "app" ? "app" : "mj"], r);
  }
  const discounts = { mj: 0, app: 0, n: 0 };
  for (const r of d?.discounts ?? []) { discounts[r.src === "app" ? "app" : "mj"] += num(r.amount); discounts.n += num(r.n); }

  const deduct = zero(), pending = zero(), returns = zero(), net = zero();
  let nNoVat = 0, deductVat = 0, pendingVat = 0;
  for (const r of d?.purchases ?? []) {
    nNoVat += num(r.n_no_vat);
    const v = (r.is_return ? -1 : 1) * num(r.vat);
    if (isDeductible(r)) deductVat += v; else pendingVat += v;
    if (r.is_return) { add(returns, r); add(net, { ...r, n: 0 }, -1); continue; }
    add(isDeductible(r) ? deduct : pending, r);
    add(net, r);
  }
  net.n = deduct.n + pending.n;

  const expenses = { n: 0, amount: 0, vat: 0, nNoVat: 0 };
  for (const r of d?.expenses ?? []) {
    expenses.n += num(r.n); expenses.amount += num(r.amount); expenses.vat += num(r.vat); expenses.nNoVat += num(r.n_no_vat);
  }

  const outputVat = sales.과세.vat;
  const inputVat = deductVat + expenses.vat;
  const customers = { 과세: 0, 영세: 0, 면세: 0 } as Record<TaxType, number>;
  for (const [k, v] of Object.entries(d?.customers ?? {})) customers[asTaxType(k)] += num(v);

  return {
    sales, salesAll, salesBySrc, discounts,
    purchases: { deduct, pending, returns, net, nNoVat },
    expenses, outputVat, inputVat, pendingVat, payable: outputVat - inputVat, customers,
  };
}

export type VatMonth = {
  ym: string;
  salesSupply: number; salesVat: number; zeroSales: number; exemptSales: number;
  /** purchaseVat 는 공제되는 것(계산서·카드)만, pendingVat 는 아직 계산서가 없는 것 */
  purchaseSupply: number; purchaseVat: number; pendingVat: number; expenseVat: number; payable: number;
};

/** 달마다 한 줄 (기간 안 모든 달, 기록 없는 달은 0) */
export function vatMonthly(d: VatSummaryData | null | undefined, from: string, to: string): VatMonth[] {
  const map = new Map<string, VatMonth>();
  for (const ym of monthsBetween(from, to)) {
    map.set(ym, { ym, salesSupply: 0, salesVat: 0, zeroSales: 0, exemptSales: 0, purchaseSupply: 0, purchaseVat: 0, pendingVat: 0, expenseVat: 0, payable: 0 });
  }
  const at = (ym: string) => map.get(ym);
  for (const r of d?.sales ?? []) {
    const m = at(r.ym); if (!m) continue;
    const t = asTaxType(r.tax_type);
    if (t === "과세") { m.salesSupply += num(r.supply); m.salesVat += num(r.vat); }
    else if (t === "영세") m.zeroSales += num(r.total);
    else m.exemptSales += num(r.total);
  }
  for (const r of d?.purchases ?? []) {
    const m = at(r.ym); if (!m) continue;
    const sign = r.is_return ? -1 : 1;
    m.purchaseSupply += sign * num(r.supply);
    if (isDeductible(r)) m.purchaseVat += sign * num(r.vat); else m.pendingVat += sign * num(r.vat);
  }
  for (const r of d?.expenses ?? []) { const m = at(r.ym); if (m) m.expenseVat += num(r.vat); }
  for (const m of map.values()) m.payable = m.salesVat - m.purchaseVat - m.expenseVat;
  return [...map.values()];
}

/* ── 엑셀 ─────────────────────────────────────────────────────── */

export function summarySheetRows(s: VatSummary) {
  const row = (구분: string, a: Amt, 메모 = "") => ({ 구분, 건수: a.n, 공급가액: a.supply, 세액: a.vat, 합계: a.total, 메모 });
  return [
    ...TAX_TYPES.map((t) => row(`매출 ${TAX_TYPE_LABEL[t]}`, s.sales[t])),
    row("매출 합계", s.salesAll, `천년경영 ${s.salesBySrc.mj.total} · CSGM ${s.salesBySrc.app.total}`),
    row("매입 (계산서 받음·카드)", s.purchases.deduct),
    row("매입 (아직 계산서가 없는 것)", s.purchases.pending, s.purchases.nNoVat ? `부가세 안 적힌 전표 ${s.purchases.nNoVat}건` : ""),
    row("매입 반품 (빼기)", s.purchases.returns),
    { 구분: "지출 (매입 전표 밖)", 건수: s.expenses.n, 공급가액: s.expenses.amount - s.expenses.vat, 세액: s.expenses.vat, 합계: s.expenses.amount, 메모: s.expenses.nNoVat ? `부가세 안 적힌 지출 ${s.expenses.nNoVat}건` : "" },
    { 구분: "입금 할인 (참고)", 건수: s.discounts.n, 공급가액: "", 세액: "", 합계: s.discounts.mj + s.discounts.app, 메모: "매출에서 빼지 않음" },
    { 구분: "매출세액", 건수: "", 공급가액: "", 세액: s.outputVat, 합계: "", 메모: "" },
    { 구분: "매입세액", 건수: "", 공급가액: "", 세액: s.inputVat, 합계: "", 메모: "계산서 받음·카드 매입 − 그 반품 + 지출 부가세" },
    { 구분: "아직 계산서가 없는 부가세", 건수: "", 공급가액: "", 세액: s.pendingVat, 합계: "", 메모: "매입세액에 안 넣음" },
    { 구분: "예상 납부세액", 건수: "", 공급가액: "", 세액: s.payable, 합계: "", 메모: "세무사 확인 전 참고값" },
  ];
}

export function monthlySheetRows(rows: VatMonth[]) {
  return rows.map((m) => ({
    달: m.ym, "과세 매출 공급가": m.salesSupply, 매출세액: m.salesVat, "영세율 매출": m.zeroSales, "면세 매출": m.exemptSales,
    "매입 공급가": m.purchaseSupply, "매입 부가세 (계산서·카드)": m.purchaseVat, "아직 계산서 없는 부가세": m.pendingVat, "지출 부가세": m.expenseVat, "예상 납부세액": m.payable,
  }));
}
