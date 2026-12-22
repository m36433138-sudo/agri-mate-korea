/**
 * 얀마 월 판매정산서 (얀마농기코리아 → 대리점, 그달이 끝나고 열흘쯤 나온다)
 *
 * 정산서 한 장 = 그 달 얀마에서 사 온 기계·부품·유상수리의 공급가, 판매장려금, 현금결제 수수료,
 * 어음·현금으로 낼 때의 수금대상 금액, 그리고 정산 때 빼거나 더하는 항목(조기결제수수료·과입금·클레임·
 * 50시간비용·융자금/판매금융잔액 …).
 *
 * 앱의 다른 기록과 이렇게 이어진다:
 *  - 기계 줄 ↔ 기계관리의 그 기계(+ 있으면 0원으로 먼저 들어온 얀마 매입 전표)
 *    → 기계 매입가는 공급가(부가세 빼고: 농업인 판매는 영세율이라 손익은 공급가끼리 비교), 매입 전표 금액은 VAT포함(갚을 돈)
 *  - 부품매출 줄 ↔ 그 달 얀마 부품 명세서 매입 합계 → 차이로 빠진 명세서를 찾는다
 *  - 50시간비용 ↔ 50시간 A/S 명부(YCMS 등록)
 * 실제 금액은 데이터로만 들어간다. 이 파일과 테스트에는 지어낸 숫자만 쓴다.
 */
import type { PurchaseRow } from "@/lib/purchases";

export type SettlementKind = "machine" | "parts" | "repair" | "other";
export type Branch = "장흥" | "강진";
export const BRANCHES: Branch[] = ["장흥", "강진"];

export type Incentive = { name: string; amount: number; rate: number | null };
/** 정산 때 빼는 쪽(지급 대상, 정산서에 −로 적힘)과 더하는 쪽(수금 대상, +) */
export type Adjustment = { label: string; amount: number; side: "pay" | "collect" };

export type SettlementLine = {
  id?: string;
  line_no: number;
  kind: SettlementKind;
  label: string;
  qty: number | null;
  /** 형식 밑 (₩ …) 한 대 공급가 */
  unit_price: number | null;
  supply: number;
  vat_incl: number;
  incentives: Incentive[];
  cash_fee: number;
  /** 판매장려금 및 수수료: 어음결제시 / 현금결제시 */
  deduct_bill: number;
  deduct_cash: number;
  /** 수금대상금액: 어음결제시(만기일) / 현금결제시 — 「-」이면 null */
  due_bill: number | null;
  due_bill_on: string | null;
  due_cash: number | null;
  /** 정산서에 가끔 붙는 칸 (당좌미개설 등) 그대로 */
  extra: Record<string, number | null>;
  note: string | null;
};

export type Settlement = {
  id?: string;
  /** YYYY-MM-01 */
  settle_month: string;
  branch: Branch;
  carry_over: number;
  bill_cash_fee: number;
  e_bill_issue_on: string | null;
  cash_due_on: string | null;
  adjustments: Adjustment[];
  file_path: string | null;
  source: "manual" | "ai";
  note: string | null;
  lines: SettlementLine[];
  created_at?: string;
  updated_at?: string;
  /** 고칠 때마다 오르는 번호. 열어 둔 사이 다른 사람이 고쳤으면 저장이 거절된다 */
  rev?: number;
};

export const KIND_LABEL: Record<SettlementKind, string> = { machine: "기계", parts: "부품", repair: "유상수리", other: "그 밖" };

const num = (v: unknown): number => {
  if (v == null || v === "") return 0;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,\s원₩]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : 0;
};
const numOrNull = (v: unknown): number | null => (v == null || v === "" || v === "-" ? null : num(v));

export const won = (n: number | null | undefined) => (n == null ? "-" : `${Math.round(n).toLocaleString("ko-KR")}원`);
export const monthLabel = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월`;
export const monthKey = (d: string) => `${d.slice(0, 7)}-01`;

/** 「26.11.15」「(27.02.28)」「2026-11-15」 → 2026-11-15 */
export function parseShortDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.replace(/[()\s]/g, "");
  let m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{2})[-./](\d{1,2})[-./](\d{1,2})$/.exec(t);
  if (m) return `20${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  return null;
}

/** 모델 비교용: 영문·숫자만 대문자로 */
export const normModel = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** 줄 이름으로 종류를 나눈다: 부품매출·유상수리·외상매출금 같은 줄과 기계 형식 줄 */
export function lineKind(label: string, qty: number | null, unitPrice: number | null = null): SettlementKind {
  const l = label.replace(/\s/g, "");
  if (/부품매출|부품판매/.test(l)) return "parts";
  if (/유상수리/.test(l)) return "repair";
  if (/매출금|판촉물|정산금|장려금|클레임|이월|오일/.test(l)) return "other";
  // 한 개에 100만원이 안 되는 것(웨이트 같은 부속)은 기계관리에 이을 기계가 아니다
  if (unitPrice != null && unitPrice > 0 && unitPrice < 1_000_000) return "other";
  if (qty && qty > 0 && /^[A-Z0-9][A-Z0-9-]{2,}$/i.test(label.trim())) return "machine";
  return "other";
}

/** 정산서 계산이 맞는지: 공급가×1.1, 장려금 합, 수수료, 수금대상 (원 단위 끝전 2원까지는 봐준다) */
export function lineProblems(l: SettlementLine): string[] {
  const out: string[] = [];
  const near = (a: number, b: number) => Math.abs(a - b) <= 2;
  if (l.supply && !near(l.vat_incl, Math.round(l.supply * 1.1))) out.push("공급가×1.1이 VAT포함과 달라요");
  if (l.kind === "machine" && l.unit_price != null && l.qty && !near(l.unit_price * l.qty, l.supply)) out.push("한 대 값×대수가 공급가와 달라요");
  const inc = l.incentives.reduce((s, i) => s + i.amount, 0);
  if (l.incentives.length && !near(inc, l.deduct_bill)) out.push("장려금 합이 어음결제시 장려금과 달라요");
  if ((l.deduct_bill || l.cash_fee || l.deduct_cash) && !near(l.deduct_bill + l.cash_fee, l.deduct_cash)) out.push("어음 장려금 + 현금 수수료가 현금결제시 금액과 달라요");
  if (l.due_bill != null && !near(l.vat_incl - l.deduct_bill, l.due_bill)) out.push("어음 수금대상이 VAT포함 − 장려금과 달라요");
  if (l.due_cash != null && !near(l.vat_incl - l.deduct_cash, l.due_cash)) out.push("현금 수금대상이 VAT포함 − 장려금·수수료와 달라요");
  if (l.kind === "machine" && !l.qty) out.push("기계 줄에 대수가 없어요");
  return out;
}

export type SettlementTotals = {
  machines: number; supply: number; vat_incl: number; incentives: number; cash_fee: number;
  deduct_bill: number; deduct_cash: number; due_cash: number;
  /** 만기일별 어음 금액 (날짜 모르는 것은 "") */
  bills: { due_on: string; amount: number }[];
  /** 어음으로는 못 내고 현금으로만 받는 줄 (판촉물·외상매출금 등) */
  cash_only: number;
};

export function settlementTotals(lines: SettlementLine[]): SettlementTotals {
  const bills = new Map<string, number>();
  const t: SettlementTotals = { machines: 0, supply: 0, vat_incl: 0, incentives: 0, cash_fee: 0, deduct_bill: 0, deduct_cash: 0, due_cash: 0, bills: [], cash_only: 0 };
  for (const l of lines) {
    if (l.kind === "machine") t.machines += l.qty ?? 0;
    t.supply += l.supply;
    t.vat_incl += l.vat_incl;
    t.incentives += l.incentives.reduce((s, i) => s + i.amount, 0);
    t.cash_fee += l.cash_fee;
    t.deduct_bill += l.deduct_bill;
    t.deduct_cash += l.deduct_cash;
    t.due_cash += l.due_cash ?? 0;
    if (l.due_bill != null) bills.set(l.due_bill_on ?? "", (bills.get(l.due_bill_on ?? "") ?? 0) + l.due_bill);
    else if (l.due_cash != null) t.cash_only += l.due_cash;
  }
  t.bills = [...bills].map(([due_on, amount]) => ({ due_on, amount })).sort((a, b) => a.due_on.localeCompare(b.due_on));
  return t;
}

/** 정산 때 빼고 더하는 것의 합 (정산서에 적힌 부호 그대로: 지급 대상은 −, 수금 대상은 +) */
export const adjustmentsNet = (a: Adjustment[]) => a.reduce((s, x) => s + x.amount, 0);
export const adjustmentsPay = (a: Adjustment[]) => a.filter((x) => x.side === "pay").reduce((s, x) => s + x.amount, 0);

/** 현금으로 낼 때 실제로 보낼 돈 = 현금 수금대상 + 전월 이월 + 공제·가산 */
export function cashToPay(s: Pick<Settlement, "lines" | "adjustments" | "carry_over">): number {
  return settlementTotals(s.lines).due_cash + s.carry_over + adjustmentsNet(s.adjustments);
}

// ---------------- 기계와 잇기 ----------------

/** 정산서 기계 줄과 이은 기계 (yanmar_settlement_units) */
export type SettlementUnit = {
  id: string; line_id: string; machine_id: string; purchase_item_id: string | null;
  unit_supply: number; unit_total: number; price_set: boolean; item_set: boolean;
};

/** 이을 후보로 보여 줄 기계 (+ 있으면 그 기계를 만든 얀마 매입) */
export type CandidateMachine = {
  id: string; model_name: string; serial_number: string | null; status: string | null; machine_type: string | null;
  manufacturer: string | null; entry_date: string | null; sale_date: string | null; purchase_price: number | null;
  customer_name: string | null;
  purchase: { item_id: string; amount: number; purchase_date: string; branch: string | null; payment: string | null } | null;
};

export type MachineCandidate = CandidateMachine & {
  /** 3 모델 같음 · 2 앞부분 같음(-PH 같은 꼬리 빠짐) · 1 뒷부분 같음(YNK- 같은 머리 빠짐) */
  score: number;
  /** 매입가가 비었거나 0·1원 */
  unpriced: boolean;
  /** 이은 정산서 줄 (없으면 null) */
  linkedLine: string | null;
  /** 정산 달과 같은 지점의 매입 전표 */
  sameBranch: boolean;
};

export function modelScore(settlementLabel: string, model: string): number {
  const a = normModel(settlementLabel);
  const b = normModel(model);
  if (!a || !b) return 0;
  if (a === b) return 3;
  if (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a))) return 2;
  if (Math.min(a.length, b.length) >= 4 && (a.endsWith(b) || b.endsWith(a))) return 1;
  return 0;
}

export const isYanmarVendor = (vendor: string | null | undefined) => /얀마|yanmar/i.test(vendor ?? "");
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const monthEnd = (m: string) => { const [y, mm] = m.split("-").map(Number); return new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10); };

/** 정산 달 기계 후보를 찾을 입고일 범위: 석 달 전 ~ 다음 달 끝 (기계를 판 날에 등록한 경우가 많다) */
export function candidateWindow(month: string) {
  return { from: addDays(month, -92), to: addDays(monthEnd(month), 45) };
}

/**
 * 정산서 기계 줄에 이을 기계: 이 줄에 이미 이은 것 → 모델이 더 비슷한 것 → 같은 지점 매입 → 매입가가 빈 것 → 정산 달에 가까운 것.
 * 다른 줄에 이은 기계는 빼고, 입고일이 범위 밖이면 이 줄에 이은 것만 남긴다.
 */
export function machineCandidates(line: SettlementLine, month: string, branch: Branch, machines: CandidateMachine[], units: SettlementUnit[]): MachineCandidate[] {
  const { from, to } = candidateWindow(month);
  const linkOf = new Map(units.map((u) => [u.machine_id, u.line_id]));
  const mid = Date.parse(`${month}T00:00:00Z`) + 15 * 86_400_000;
  const out: MachineCandidate[] = [];
  for (const m of machines) {
    const linked = linkOf.get(m.id) ?? null;
    if (linked && linked !== line.id) continue;
    const day = m.entry_date ?? m.purchase?.purchase_date ?? m.sale_date;
    const inWindow = !!day && day >= from && day <= to;
    if (linked !== line.id && !inWindow) continue;
    const score = modelScore(line.label, m.model_name);
    if (!score && linked !== line.id) continue;
    out.push({
      ...m, score, linkedLine: linked,
      unpriced: (m.purchase_price ?? 0) <= 1,
      sameBranch: !!m.purchase && (m.purchase.branch ?? "장흥") === branch,
    });
  }
  const mine = (c: MachineCandidate) => (c.linkedLine === line.id ? 1 : 0);
  const dist = (c: MachineCandidate) => Math.abs(Date.parse(`${c.entry_date ?? c.sale_date ?? month}T00:00:00Z`) - mid);
  return out.sort((a, b) => mine(b) - mine(a) || b.score - a.score || Number(b.sameBranch) - Number(a.sameBranch)
    || Number(b.unpriced) - Number(a.unpriced) || dist(a) - dist(b));
}

/** 한 대 값: 공급가(부가세 빼고, 기계 매입가로) · VAT포함(매입 전표 금액으로) */
export const unitSupplyOf = (l: SettlementLine) => (l.qty ? Math.round(l.supply / l.qty) : 0);
export const unitTotalOf = (l: SettlementLine) => (l.qty ? Math.round(l.vat_incl / l.qty) : 0);
/** 한 대에 붙은 판매장려금 (어음 공제 기준) */
export const unitIncentiveOf = (l: SettlementLine) => (l.qty ? Math.round(l.deduct_bill / l.qty) : 0);

/** 그 달 얀마 부품 명세서 매입 합계(공급가, 반품은 뺌)와 정산서 「부품매출」 비교 */
export function partsCompare(line: SettlementLine | undefined, month: string, branch: Branch, purchases: PurchaseRow[]) {
  const end = monthEnd(month);
  const rows = purchases.filter((p) => isYanmarVendor(p.vendor_name) && p.kind === "parts" && p.purchase_date >= month && p.purchase_date <= end
    && (p.branch ?? "장흥") === branch);
  const supplyOf = (p: PurchaseRow) => Number(p.supply_amount ?? Math.round(Number(p.total_amount) / 1.1)) || 0;
  const statements = rows.reduce((s, p) => s + (p.is_return ? -1 : 1) * supplyOf(p), 0);
  const settlement = line?.supply ?? 0;
  return { settlement, statements, diff: settlement - statements, count: rows.length, rows };
}

/** 카드에 띄울 확인할 것 */
export function settlementFlags(s: Settlement, purchases: PurchaseRow[], units: SettlementUnit[]) {
  const wrongLines = s.lines.filter((l) => lineProblems(l).length).length;
  let unlinked = 0;
  for (const l of s.lines.filter((x) => x.kind === "machine")) {
    const linked = l.id ? units.filter((u) => u.line_id === l.id).length : 0;
    unlinked += Math.max(0, (l.qty ?? 0) - linked);
  }
  const parts = s.lines.find((l) => l.kind === "parts");
  const pc = parts ? partsCompare(parts, s.settle_month, s.branch, purchases) : null;
  return { wrongLines, unlinked, partsDiff: pc && pc.count ? pc.diff : null, partsNoStatements: !!pc && !pc.count && pc.settlement > 0 };
}

// ---------------- AI 판독 결과 → 편집할 정산서 ----------------

export type AiSettlementRead = {
  is_settlement: boolean;
  month: string | null;
  dealer: string | null;
  carry_over: number | null;
  bill_cash_fee: number | null;
  e_bill_issue_on: string | null;
  cash_due_on: string | null;
  adjustments: { label: string; amount: number; side: "pay" | "collect" }[];
  lines: {
    label: string; unit_price: number | null; qty: number | null; supply: number; vat_incl: number;
    incentives: { name: string; amount: number; rate: number | null }[];
    cash_fee: number | null; deduct_bill: number | null; deduct_cash: number | null;
    due_bill: number | null; due_bill_on: string | null; due_cash: number | null;
    extra: { name: string; amount: number | null }[]; note: string | null;
  }[];
};

export function branchOfDealer(dealer: string | null | undefined): Branch | null {
  if (!dealer) return null;
  if (/강진/.test(dealer)) return "강진";
  if (/장흥/.test(dealer)) return "장흥";
  return null;
}

export function fromAiRead(r: AiSettlementRead, fallbackBranch: Branch): Settlement {
  const month = /^(\d{4})-(\d{1,2})/.exec(r.month ?? "");
  const lines: SettlementLine[] = (r.lines ?? []).map((l, i) => {
    const qty = l.qty == null ? null : Math.round(l.qty);
    const label = (l.label ?? "").trim() || `줄 ${i + 1}`;
    return {
      line_no: i + 1, kind: lineKind(label, qty, numOrNull(l.unit_price)), label: label.slice(0, 80), qty: qty || null, unit_price: numOrNull(l.unit_price),
      supply: num(l.supply), vat_incl: num(l.vat_incl),
      incentives: (l.incentives ?? []).filter((x) => x && num(x.amount)).map((x) => ({ name: (x.name ?? "").trim() || "장려금", amount: num(x.amount), rate: x.rate == null ? null : Number(x.rate) })),
      cash_fee: num(l.cash_fee), deduct_bill: num(l.deduct_bill), deduct_cash: num(l.deduct_cash),
      due_bill: numOrNull(l.due_bill), due_bill_on: parseShortDate(l.due_bill_on), due_cash: numOrNull(l.due_cash),
      extra: Object.fromEntries((l.extra ?? []).filter((x) => x?.name).map((x) => [x.name.trim(), numOrNull(x.amount)])),
      note: l.note?.trim() || null,
    };
  });
  return {
    settle_month: month ? `${month[1]}-${month[2].padStart(2, "0")}-01` : "",
    branch: branchOfDealer(r.dealer) ?? fallbackBranch,
    carry_over: num(r.carry_over), bill_cash_fee: num(r.bill_cash_fee),
    e_bill_issue_on: parseShortDate(r.e_bill_issue_on), cash_due_on: parseShortDate(r.cash_due_on),
    adjustments: (r.adjustments ?? []).filter((a) => a?.label && num(a.amount)).map((a) => {
      const side = a.side === "collect" ? "collect" : "pay";
      const amount = Math.abs(num(a.amount)) * (side === "pay" ? -1 : 1);
      return { label: a.label.trim().slice(0, 40), amount, side };
    }),
    file_path: null, source: "ai", note: null, lines,
  };
}

/** 저장 전에 막을 것 */
export function settlementProblems(s: Settlement): string[] {
  const out: string[] = [];
  if (!/^\d{4}-\d{2}-01$/.test(s.settle_month)) out.push("정산 달을 골라 주세요");
  if (!s.lines.length) out.push("줄이 하나도 없어요");
  s.lines.forEach((l, i) => { if (!l.label.trim()) out.push(`${i + 1}번째 줄 이름이 비었어요`); });
  return out;
}

export function settlementPayload(s: Settlement) {
  return {
    id: s.id ?? null, settle_month: s.settle_month, branch: s.branch, carry_over: s.carry_over, bill_cash_fee: s.bill_cash_fee,
    e_bill_issue_on: s.e_bill_issue_on, cash_due_on: s.cash_due_on, adjustments: s.adjustments, file_path: s.file_path,
    source: s.source, note: s.note, rev: s.rev ?? null,
    lines: s.lines.map((l, i) => ({ ...l, line_no: i + 1, label: l.label.trim() })),
  };
}

/** DB 줄 → 화면 (bigint가 글자로 올 수 있다) */
export function normalizeSettlement(row: Record<string, unknown>): Settlement {
  const lines = ((row.yanmar_settlement_lines as Record<string, unknown>[] | null) ?? []).map((l) => ({
    id: String(l.id), line_no: Number(l.line_no), kind: l.kind as SettlementKind, label: String(l.label ?? ""),
    qty: l.qty == null ? null : Number(l.qty), unit_price: numOrNull(l.unit_price), supply: num(l.supply), vat_incl: num(l.vat_incl),
    incentives: ((l.incentives as Incentive[] | null) ?? []).map((x) => ({ name: x.name, amount: num(x.amount), rate: x.rate == null ? null : Number(x.rate) })),
    cash_fee: num(l.cash_fee), deduct_bill: num(l.deduct_bill), deduct_cash: num(l.deduct_cash),
    due_bill: numOrNull(l.due_bill), due_bill_on: (l.due_bill_on as string | null) ?? null, due_cash: numOrNull(l.due_cash),
    extra: (l.extra as Record<string, number | null> | null) ?? {}, note: (l.note as string | null) ?? null,
  })).sort((a, b) => a.line_no - b.line_no);
  return {
    id: String(row.id), settle_month: String(row.settle_month), branch: row.branch as Branch, carry_over: num(row.carry_over),
    bill_cash_fee: num(row.bill_cash_fee), e_bill_issue_on: (row.e_bill_issue_on as string | null) ?? null, cash_due_on: (row.cash_due_on as string | null) ?? null,
    adjustments: ((row.adjustments as Adjustment[] | null) ?? []).map((a) => ({ label: a.label, amount: num(a.amount), side: a.side === "collect" ? "collect" : "pay" })),
    file_path: (row.file_path as string | null) ?? null, source: row.source === "ai" ? "ai" : "manual", note: (row.note as string | null) ?? null,
    lines, created_at: row.created_at as string | undefined, updated_at: row.updated_at as string | undefined,
    rev: row.rev == null ? undefined : Number(row.rev),
  };
}

export const emptyLine = (n: number, kind: SettlementKind = "machine"): SettlementLine => ({
  line_no: n, kind, label: "", qty: kind === "machine" ? 1 : null, unit_price: null, supply: 0, vat_incl: 0, incentives: [], cash_fee: 0,
  deduct_bill: 0, deduct_cash: 0, due_bill: null, due_bill_on: null, due_cash: null, extra: {}, note: null,
});

export const emptySettlement = (month: string, branch: Branch): Settlement => ({
  settle_month: month, branch, carry_over: 0, bill_cash_fee: 0, e_bill_issue_on: null, cash_due_on: null, adjustments: [],
  file_path: null, source: "manual", note: null, lines: [emptyLine(1)],
});

/** 한 줄 숫자를 고친 뒤 VAT포함·수금대상을 다시 맞춘다 (직접 고친 칸을 덮지 않게 비어 있거나 계산과 같던 칸만) */
export function recalcLine(prev: SettlementLine, next: SettlementLine): SettlementLine {
  const out = { ...next };
  const was = (field: number | null, calc: number) => field == null || field === 0 || Math.abs(field - calc) <= 2;
  if (next.supply !== prev.supply && was(prev.vat_incl, Math.round(prev.supply * 1.1))) out.vat_incl = Math.round(next.supply * 1.1);
  const inc = out.incentives.reduce((s, i) => s + i.amount, 0);
  const prevInc = prev.incentives.reduce((s, i) => s + i.amount, 0);
  if (out.incentives.length && was(prev.deduct_bill, prevInc)) out.deduct_bill = inc;
  if (was(prev.deduct_cash, prev.deduct_bill + prev.cash_fee)) out.deduct_cash = out.deduct_bill + out.cash_fee;
  if (prev.due_bill != null && was(prev.due_bill, prev.vat_incl - prev.deduct_bill)) out.due_bill = out.vat_incl - out.deduct_bill;
  if (prev.due_cash != null && was(prev.due_cash, prev.vat_incl - prev.deduct_cash)) out.due_cash = out.vat_incl - out.deduct_cash;
  return out;
}

// ---------------- AI에 보낼 그림 크기 ----------------

/**
 * 정산서 그림을 AI가 줄이지 않고 읽는 크기로: 긴 변 2576px, (가로/28 올림)×(세로/28 올림) ≤ 4784 칸.
 * 작은 그림은 키우지 않는다.
 */
export function fitForAi(w: number, h: number, maxEdge = 2576, maxCells = 4784): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 0, h: 0 };
  let s = Math.min(1, maxEdge / Math.max(w, h));
  const cells = (k: number) => Math.ceil((w * k) / 28) * Math.ceil((h * k) / 28);
  while (s > 0.05 && cells(s) > maxCells) s *= 0.98;
  return { w: Math.max(1, Math.floor(w * s)), h: Math.max(1, Math.floor(h * s)) };
}

/** 정산서 그림을 [쪽 전체, 왼쪽, 오른쪽]으로 자를 범위 (가운데를 조금 겹친다) */
export function halves(w: number, overlap = 0.04): { x: number; width: number }[] {
  const mid = Math.round(w / 2);
  const o = Math.round(w * overlap);
  return [{ x: 0, width: w }, { x: 0, width: Math.min(w, mid + o) }, { x: Math.max(0, mid - o), width: w - Math.max(0, mid - o) }];
}
