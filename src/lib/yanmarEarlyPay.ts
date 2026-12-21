/**
 * 얀마 어음 · 조기결제 · 판매금융/융자금
 *
 * 정산서 금액을 어음으로 끊은 뒤, 만기 전에 미리 갚으면(조기결제) 얀마가 수수료를 돌려준다.
 * 미리 갚는 돈은 세 가지다: 판매금융(캐피탈이 얀마로 바로 보낸 고객 돈), 융자금(농협 융자가 얀마로 바로 간 돈), 현금(우리 통장에서 보낸 돈).
 * 얀마가 보내는 「조기결제 접수 양식」 엑셀 한 장 = 그 달에 미리 갚은 내역 (어음별 · 유형별 금액 · 개월 · 수수료 · 남은 금액으로 다시 끊은 수정어음).
 *
 * 앱의 다른 기록과 이렇게 이어진다:
 *  - 엑셀의 수수료 합계 ↔ 그 달 정산서 「조기결제수수료」
 *  - 판매금융·융자금으로 갚은 돈 + 정산서 「판매금융잔액·융자금잔액」 ↔ 고객 거래 원장에 「융자금·판매금융」으로 적은 입금
 *  - 남은 어음 ↔ 만기일 (어음 일정)
 * 실제 금액은 데이터로만 들어간다. 이 파일과 테스트에는 지어낸 숫자만 쓴다.
 */
import { branchOfDealer, type Branch, type Settlement } from "@/lib/yanmarSettlement";

export type EarlyMethod = "판매금융" | "융자금" | "현금" | "기타";
export const EARLY_METHODS: EarlyMethod[] = ["판매금융", "융자금", "현금", "기타"];
/** 고객 입금 방법 가운데 얀마로 바로 들어가는 돈 (우리 통장에는 안 들어온다) */
export const YANMAR_DIRECT_METHODS = ["융자금", "판매금융"] as const;
export const isYanmarDirect = (method: string | null | undefined) => (YANMAR_DIRECT_METHODS as readonly string[]).includes((method ?? "").trim());

export type EarlyPayment = {
  id?: string; statement_id?: string | null;
  method: EarlyMethod;
  /** 날짜가 적혀 있으면 날짜, 「8월」처럼 달만 적혀 있으면 paid_label */
  paid_on: string | null; paid_label: string | null;
  amount: number; months: number | null; rate: number | null; fee: number;
};
export type RevisedBill = { issued_on: string | null; amount: number; bill_no: string | null; due_on: string | null };

/** 엑셀에서 읽은 어음 한 장 */
export type ParsedBill = {
  dealer: string; branch: Branch;
  sale_month: string | null; items: string | null; amount: number; bill_no: string | null; bill_type: string | null;
  /** 만기일자(발행일) 칸 그대로 */
  nominal_due_on: string | null;
  /** 정상결제일(실결제일): 이 날까지 갚는다 */
  due_on: string | null;
  early_limit_on: string | null;
  payments: EarlyPayment[];
  revised: RevisedBill | null;
};
export type ParsedStatement = { sheet: string; bills: ParsedBill[]; otherDealerRows: number };

/** DB에 있는 어음 (+ 조기결제 줄) */
export type Bill = {
  id: string; branch: Branch; sale_month: string | null; items: string | null; amount: number; bill_no: string | null; bill_type: string | null;
  issued_on: string | null; due_on: string | null; nominal_due_on: string | null; early_limit_on: string | null;
  parent_bill_id: string | null; statement_id: string | null; settled_on: string | null; settled_note: string | null; note: string | null;
  payments: (EarlyPayment & { id: string })[];
};
export type EarlyStatement = { id: string; branch: Branch; statement_month: string; fee_total: number; source_file: string | null; note: string | null; created_at?: string };

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, "");
const toNum = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[,\s원₩]/g, "");
  if (!s || s === "-") return null;
  const pct = s.endsWith("%");
  const n = Number(pct ? s.slice(0, -1) : s);
  return Number.isFinite(n) ? (pct ? n / 100 : n) : null;
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** 엑셀 날짜 칸(일련번호·Date·글자) → YYYY-MM-DD */
export function excelDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : iso(new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())));
  if (typeof v === "number") return v > 20000 && v < 80000 ? iso(new Date(Math.round((Math.floor(v) - 25569) * 86_400_000))) : null;
  const m = /(\d{2,4})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})/.exec(String(v));
  if (!m) return null;
  const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
  const mm = Number(m[2]), dd = Number(m[3]);
  return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 ? `${y}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}` : null;
}

/** 「26년06월」「2026-06」 → 2026-06-01 */
export function saleMonthOf(v: unknown): string | null {
  const m = /(\d{2,4})\s*[년.\-/]\s*(\d{1,2})/.exec(String(v ?? ""));
  if (!m) return null;
  const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
  const mm = Number(m[2]);
  return mm >= 1 && mm <= 12 ? `${y}-${String(mm).padStart(2, "0")}-01` : null;
}

export function methodOf(v: unknown): EarlyMethod | null {
  const s = clean(v);
  if (!s) return null;
  if (/판매금융|캐피탈/.test(s)) return "판매금융";
  if (/융자/.test(s)) return "융자금";
  if (/현금|이체|입금/.test(s)) return "현금";
  return "기타";
}

type Cols = Record<"dealer" | "saleMonth" | "items" | "amountA" | "billNo" | "nominalDue" | "dueOn" | "limit" | "billType" | "method" | "paidOn" | "amountB" | "months" | "rate" | "fee"
  | "revIssued" | "revAmount" | "revBillNo" | "revDue" | "revRealDue", number>;

/** 머리글 줄에서 칸 위치 찾기 (같은 이름이 두 번 나오는 금액·어음번호·만기일자는 앞뒤 순서로 가른다) */
function headerCols(row: unknown[]): Cols | null {
  const h = row.map(clean);
  const first = (pred: (s: string) => boolean, from = 0) => { for (let i = from; i < h.length; i++) if (pred(h[i])) return i; return -1; };
  const c = {
    dealer: first((s) => s === "대리점"), saleMonth: first((s) => s === "매출월"), items: first((s) => s === "기종"), amountA: first((s) => s === "금액(A)"),
    billNo: first((s) => s === "어음번호"), nominalDue: first((s) => s.startsWith("만기일자(")), dueOn: first((s) => s.startsWith("정상결제일")),
    limit: first((s) => s.startsWith("조기결제제한")), billType: first((s) => s === "어음유형"), method: first((s) => s === "유형"), paidOn: first((s) => s === "일자"),
    amountB: first((s) => s === "금액(B)"), months: first((s) => s === "개월"), rate: first((s) => s.startsWith("율")),
    fee: -1, revIssued: first((s) => s === "발행일자"), revAmount: -1, revBillNo: -1, revDue: -1, revRealDue: first((s) => s === "실만기일"),
  };
  if (c.saleMonth < 0 || c.amountA < 0 || c.method < 0 || c.amountB < 0) return null;
  c.fee = first((s) => s === "금액", Math.max(c.rate, c.amountB) + 1);
  if (c.revIssued >= 0) {
    if (c.fee >= c.revIssued) c.fee = -1;
    c.revAmount = first((s) => s === "금액", c.revIssued + 1);
    c.revBillNo = first((s) => s === "어음번호", c.revIssued + 1);
    c.revDue = first((s) => s === "만기일자", c.revIssued + 1);
  }
  return c;
}

/** 시트 한 장 → 우리 대리점(장흥·강진) 어음과 조기결제 줄. 다른 대리점 줄은 읽지 않고 개수만 센다. 양식이 아니면 null */
export function parseEarlySheet(rows: unknown[][]): { bills: ParsedBill[]; otherDealerRows: number } | null {
  let at = -1, cols: Cols | null = null;
  for (let i = 0; i < Math.min(rows.length, 15) && !cols; i++) { cols = headerCols(rows[i] ?? []); if (cols) at = i; }
  if (!cols) return null;
  const cell = (r: unknown[], k: keyof Cols) => (cols![k] >= 0 ? r[cols![k]] : null);
  const bills: ParsedBill[] = [];
  let cur: ParsedBill | null = null, otherDealerRows = 0;
  for (const r of rows.slice(at + 1)) {
    if (!r) continue;
    const dealer = String(cell(r, "dealer") ?? "").trim();
    const amountA = toNum(cell(r, "amountA"));
    const method = methodOf(cell(r, "method"));
    const amountB = toNum(cell(r, "amountB"));
    if (!dealer) { cur = null; continue; }              // 합계 줄·빈 줄
    const branch = branchOfDealer(dealer);
    if (!branch) { cur = null; if (amountA || amountB) otherDealerRows++; continue; }
    if (amountA && amountA > 0) {
      const bn = cell(r, "billNo");
      cur = {
        dealer, branch, sale_month: saleMonthOf(cell(r, "saleMonth")), items: String(cell(r, "items") ?? "").trim() || null, amount: Math.round(amountA),
        bill_no: bn == null || bn === "" ? null : String(bn).trim(), bill_type: String(cell(r, "billType") ?? "").trim() || null,
        nominal_due_on: excelDate(cell(r, "nominalDue")), due_on: excelDate(cell(r, "dueOn")), early_limit_on: excelDate(cell(r, "limit")), payments: [], revised: null,
      };
      bills.push(cur);
    }
    if (!cur || cur.branch !== branch) continue;
    if (method && amountB && amountB > 0) {
      const p = cell(r, "paidOn");
      const paid_on = excelDate(p);
      const months = toNum(cell(r, "months"));
      cur.payments.push({
        method, paid_on, paid_label: paid_on ? null : String(p ?? "").trim().slice(0, 20) || null, amount: Math.round(amountB),
        months: months == null ? null : Math.round(months), rate: toNum(cell(r, "rate")), fee: Math.round(toNum(cell(r, "fee")) ?? 0),
      });
    }
    const revAmount = toNum(cell(r, "revAmount"));
    if (revAmount && revAmount > 0 && !cur.revised) {
      const rb = cell(r, "revBillNo");
      cur.revised = { issued_on: excelDate(cell(r, "revIssued")), amount: Math.round(revAmount), bill_no: rb == null || rb === "" ? null : String(rb).trim(),
        due_on: excelDate(cell(r, "revRealDue")) ?? excelDate(cell(r, "revDue")) };
    }
  }
  return { bills, otherDealerRows };
}

/** 통합 문서 → 우리 대리점 어음이 있는 첫 시트 */
export function parseEarlyWorkbook(sheets: { name: string; rows: unknown[][] }[]): ParsedStatement | null {
  let empty: ParsedStatement | null = null;
  for (const s of sheets) {
    const r = parseEarlySheet(s.rows);
    if (!r) continue;
    if (r.bills.length) return { sheet: s.name, ...r };
    empty ??= { sheet: s.name, ...r };
  }
  return empty;
}

/** 조기결제 내역이 몇 월 것인지: 갚은 날짜가 가장 많은 달 → 「8월」 같은 글자 → 파일 이름 */
export function guessStatementMonth(bills: ParsedBill[], fileName: string, today: string): string | null {
  const count = new Map<string, number>();
  const add = (k: string) => count.set(k, (count.get(k) ?? 0) + 1);
  const years: number[] = [];
  for (const b of bills) for (const p of b.payments) if (p.paid_on) { add(p.paid_on.slice(0, 7)); years.push(Number(p.paid_on.slice(0, 4))); }
  for (const b of bills) for (const d of [b.due_on, b.nominal_due_on, b.revised?.issued_on]) if (d) years.push(Number(d.slice(0, 4)));
  const year = years.length ? years[0] : Number(today.slice(0, 4));
  for (const b of bills) for (const p of b.payments) {
    const m = /^(\d{1,2})\s*월/.exec(p.paid_label ?? "");
    if (m) add(`${year}-${m[1].padStart(2, "0")}`);
  }
  const best = [...count].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0];
  if (best) return `${best}-01`;
  // 파일 이름: 「26년_08월_조기결제」「26.07.31._조기결제내역」
  const f = /(\d{2,4})[년.\-/_\s]+(\d{1,2})/.exec(fileName);
  if (!f) return null;
  const y = f[1].length === 2 ? 2000 + Number(f[1]) : Number(f[1]);
  const m = Number(f[2]);
  return y >= 2000 && y < 2100 && m >= 1 && m <= 12 ? `${y}-${String(m).padStart(2, "0")}-01` : null;
}

const paidSum = (payments: { amount: number }[]) => payments.reduce((s, p) => s + p.amount, 0);
export const feeSum = (bills: { payments: { fee: number }[] }[]) => bills.reduce((s, b) => s + b.payments.reduce((x, p) => x + p.fee, 0), 0);

/** 엑셀 한 줄 검산 (저장은 된다, 알려만 준다) */
export function parsedBillProblems(b: ParsedBill): string[] {
  const out: string[] = [];
  const paid = paidSum(b.payments);
  if (paid > b.amount) out.push("미리 갚은 돈이 어음 금액보다 많아요");
  if (b.revised && b.amount - paid !== b.revised.amount) out.push("남은 금액과 수정어음 금액이 달라요");
  if (!b.revised && paid < b.amount) out.push("남은 금액이 있는데 수정어음이 안 적혀 있어요");
  for (const p of b.payments) if (p.rate != null && Math.abs(Math.round(p.amount * p.rate) - p.fee) > 1) out.push(`${p.method} 수수료가 금액×율과 달라요`);
  if (!b.bill_no) out.push("어음번호가 없어요");
  return out;
}

/** 저장할 꾸러미 (save_yanmar_early_statement) */
export function earlyPayload(input: { branch: Branch; statement_month: string; source_file: string | null; bills: ParsedBill[]; replace: boolean }) {
  return {
    branch: input.branch, statement_month: input.statement_month, source_file: input.source_file, replace: input.replace,
    bills: input.bills.filter((b) => b.branch === input.branch).map((b) => ({
      bill_no: b.bill_no, sale_month: b.sale_month, items: b.items, amount: b.amount, bill_type: b.bill_type,
      nominal_due_on: b.nominal_due_on, due_on: b.due_on, early_limit_on: b.early_limit_on, payments: b.payments, revised: b.revised,
    })),
  };
}

// ---------------- 어음 상태 · 일정 ----------------

export type BillState = "settled" | "paid" | "replaced" | "open" | "overdue";
export const BILL_STATE_LABEL: Record<BillState, string> = { settled: "만기에 결제함", paid: "미리 다 갚음", replaced: "수정어음으로 바뀜", open: "남은 어음", overdue: "만기 지남 · 확인" };

export type BillView = { paid: number; replaced: number; remaining: number; state: BillState; daysLeft: number | null; children: Bill[] };

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/** 어음 한 장: 미리 갚은 돈, 수정어음으로 넘어간 돈, 아직 남은 돈과 상태 */
export function billView(bill: Bill, all: Bill[], today: string): BillView {
  const children = all.filter((b) => b.parent_bill_id === bill.id);
  const paid = paidSum(bill.payments);
  const replaced = paidSum(children);
  const remaining = bill.amount - paid - replaced;
  const daysLeft = bill.due_on ? dayDiff(bill.due_on, today) : null;
  const state: BillState = bill.settled_on ? "settled" : remaining <= 0 ? (replaced > 0 ? "replaced" : "paid") : daysLeft != null && daysLeft < 0 ? "overdue" : "open";
  return { paid, replaced, remaining: Math.max(0, remaining), state, daysLeft, children };
}

/** 아직 갚을 어음 (만기 지난 것 → 만기 가까운 것) */
export function openBills(bills: Bill[], today: string): { bill: Bill; view: BillView }[] {
  return bills.map((bill) => ({ bill, view: billView(bill, bills, today) }))
    .filter((x) => x.view.state === "open" || x.view.state === "overdue")
    .sort((a, b) => (a.bill.due_on ?? "9999").localeCompare(b.bill.due_on ?? "9999"));
}

/** 어음번호 끝 6자리만 (화면용) */
export const billNoTail = (no: string | null | undefined) => (no ? (no.length > 6 ? `…${no.slice(-6)}` : no) : "번호 없음");

// ---------------- 정산서와 견주기 ----------------

const isEarlyFee = (label: string) => /조기\s*결제/.test(label);

/** 조기결제 내역의 수수료 합계 ↔ 그 달·그 지점 정산서 「조기결제수수료」 */
export function feeCheck(st: Pick<EarlyStatement, "branch" | "statement_month" | "fee_total">, settlements: Settlement[]) {
  const s = settlements.find((x) => x.branch === st.branch && x.settle_month === st.statement_month);
  const adj = s?.adjustments.filter((a) => isEarlyFee(a.label)) ?? [];
  const settlementFee = adj.length ? Math.abs(adj.reduce((t, a) => t + a.amount, 0)) : null;
  return { hasSettlement: !!s, settlementFee, statementFee: st.fee_total, diff: settlementFee == null ? null : settlementFee - st.fee_total };
}

/** 정산서 쪽에서 볼 때: 그 달 조기결제 내역과 수수료 차이 */
export function earlyOfSettlement(s: Settlement, statements: EarlyStatement[], bills: Bill[]) {
  const adj = s.adjustments.filter((a) => isEarlyFee(a.label));
  const settlementFee = adj.length ? Math.abs(adj.reduce((t, a) => t + a.amount, 0)) : null;
  const st = statements.find((x) => x.branch === s.branch && x.statement_month === s.settle_month) ?? null;
  const payments = st ? bills.flatMap((b) => b.payments.filter((p) => p.statement_id === st.id).map((p) => ({ ...p, bill: b }))) : [];
  return { settlementFee, statement: st, payments, diff: st && settlementFee != null ? settlementFee - st.fee_total : null };
}

// ---------------- 판매금융 · 융자금: 얀마 쪽 ↔ 고객 입금 ----------------

export type DirectPayment = { paid_date: string; method: string; amount: number; customer_id: string | null; customer_name: string | null };
type Pair = { sales: number; loan: number };
export type FinanceMonth = {
  month: string;
  /** 얀마: 조기결제에 쓴 것 */ used: Pair;
  /** 얀마: 정산서에 잔액으로 남아 그 달 낼 돈에서 빠진 것 */ left: Pair;
  yanmar: number;
  /** 우리: 고객 거래 원장에 융자금·판매금융으로 적은 입금 */ ours: Pair;
  oursTotal: number;
  /** 그 달 정산서나 조기결제 내역이 아직 없다 (얀마 쪽 숫자를 모른다) */
  waiting: boolean;
  /** 우리 − 얀마. 장부 전환일 전 달(고객 입금이 천년경영에 있다)과 얀마 자료가 아직 없는 달은 비교하지 않는다 (null) */
  diff: number | null;
};

const pair = (): Pair => ({ sales: 0, loan: 0 });
const keyOf = (method: string): keyof Pair | null => (/판매금융/.test(method) ? "sales" : /융자/.test(method) ? "loan" : null);

/**
 * 달마다: 얀마가 받은 판매금융·융자금(조기결제에 쓴 것 + 정산서 잔액)과 우리가 고객 입금으로 적은 것.
 * switchDate(장부 전환일) 전 달은 얀마 쪽만 보여 준다.
 */
export function financeMonthly(input: { bills: Bill[]; statements: EarlyStatement[]; settlements: Settlement[]; payments: DirectPayment[]; switchDate: string | null }): FinanceMonth[] {
  const rows = new Map<string, FinanceMonth>();
  const at = (month: string) => {
    let r = rows.get(month);
    if (!r) { r = { month, used: pair(), left: pair(), yanmar: 0, ours: pair(), oursTotal: 0, waiting: false, diff: null }; rows.set(month, r); }
    return r;
  };
  const monthOf = new Map(input.statements.map((s) => [s.id, s.statement_month]));
  for (const b of input.bills) for (const p of b.payments) {
    const k = keyOf(p.method);
    const month = (p.statement_id && monthOf.get(p.statement_id)) || (p.paid_on ? `${p.paid_on.slice(0, 7)}-01` : null);
    if (k && month) at(month).used[k] += p.amount;
  }
  for (const s of input.settlements) for (const a of s.adjustments) {
    if (!/잔액/.test(a.label)) continue;
    const k = keyOf(a.label);
    if (k) at(s.settle_month).left[k] += -a.amount;   // 지급 대상(−로 적힘) = 우리 몫으로 쌓인 돈
  }
  for (const p of input.payments) {
    const k = keyOf(p.method);
    if (k) at(`${p.paid_date.slice(0, 7)}-01`).ours[k] += p.amount;
  }
  const switchMonth = input.switchDate ? `${input.switchDate.slice(0, 7)}-01` : null;
  const known = new Set([...input.statements.map((x) => x.statement_month), ...input.settlements.map((x) => x.settle_month)]);
  return [...rows.values()].map((r) => {
    const yanmar = r.used.sales + r.used.loan + r.left.sales + r.left.loan;
    const oursTotal = r.ours.sales + r.ours.loan;
    const waiting = !known.has(r.month);
    return { ...r, yanmar, oursTotal, waiting, diff: !waiting && switchMonth && r.month >= switchMonth ? oursTotal - yanmar : null };
  }).sort((a, b) => b.month.localeCompare(a.month));
}

/** 비교하는 달들의 차이 합 (우리 − 얀마) */
export const financeGap = (rows: FinanceMonth[]) => rows.reduce((s, r) => s + (r.diff ?? 0), 0);
