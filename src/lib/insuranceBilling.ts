/**
 * 보험수리 청구·입금 (bill_insurance_repair / record_insurance_payment).
 * 보험사 몫은 보험사 장부에, 자기부담금은 고객 장부에 청구할 때 한 번만 올라간다. 천년경영이나 수리이력에 이미 적은 건은 까닭만 남긴다.
 */
import type { InsuranceStatus } from "@/hooks/useInsurance";

export type BillingFields = {
  billed_on?: string | null; billed_insurer?: string | null; billed_insurer_amount?: number | null;
  billed_customer?: string | null; billed_customer_amount?: number | null; billed_parts?: unknown; billed_at?: string | null; billed_by_name?: string | null;
  no_ledger_reason?: string | null; paid_elsewhere?: boolean | null;
};
type Row = BillingFields & { status: InsuranceStatus; estimate_amount: number | null; claim_amount: number | null; deductible: number | null };

/** none 아직 안 정함 · billed 장부에 올림 · skipped 장부에 안 올리기로 함 */
export const billingState = (r: BillingFields | null | undefined): "none" | "billed" | "skipped" => (r?.billed_on ? "billed" : r?.no_ledger_reason ? "skipped" : "none");

const AFTER_BILL: InsuranceStatus[] = ["청구완료", "입금완료", "완료"];
export const isAfterBill = (s: InsuranceStatus) => AFTER_BILL.includes(s);
/** 진행상태 칸에서 바로 고를 수 있는지: 청구 뒤 단계는 청구를 정한 건만, 청구한 건은 앞 단계로 못 돌아간다 */
export function canPickStatus(r: Row | null | undefined, s: InsuranceStatus): boolean {
  if (r?.status === s) return true;
  if (billingState(r) === "billed") return s === "완료" ? r!.status === "입금완료" : false;
  return isAfterBill(s) ? billingState(r) === "skipped" : true;
}

/** 목록 카드의 「다음」 단추: 상태만 바꾸는 것과 청구·입금 창을 여는 것 */
export type NextStep = { label: string; act: "status" | "money"; status?: InsuranceStatus };
export function nextStep(r: Row): NextStep | null {
  const st = billingState(r);
  switch (r.status) {
    case "수리대기": return { label: "수리중으로 이동", act: "status", status: "수리중" };
    case "수리중": return { label: "수리완료로 이동", act: "status", status: "수리완료" };
    case "수리완료": return st === "skipped" ? { label: "청구완료로 이동", act: "status", status: "청구완료" } : { label: "청구하기", act: "money" };
    case "청구완료": return st === "skipped" ? { label: "입금완료로 이동", act: "status", status: "입금완료" } : { label: st === "billed" ? "받은 돈 적기" : "장부에 청구 올리기", act: "money" };
    case "입금완료": return { label: "완료로 이동", act: "status", status: "완료" };
    default: return null;
  }
}
/** 청구한 뒤 단계인데 장부에 올릴지 아직 안 정한 건 */
export const needsBilling = (r: Row) => isAfterBill(r.status) && billingState(r) === "none";

/* ── 청구하기 ───────────────────────────────────────────── */
export type BillPart = { key: string; part_code: string; part_name: string; qty: number; on: boolean };
export type BillForm = { mode: "post" | "skip"; date: string; insurer: string; customer: string; reason: string; useParts: boolean; branch: string; parts: BillPart[] };
export const SKIP_REASONS = ["천년경영에 이미 적었어요", "수리 이력으로 이미 청구했어요"];

const digits = (s: string) => s.replace(/[^\d]/g, "");
export const moneyOf = (s: string) => Number(digits(s)) || 0;

type EstLine = { item_type: string; part_code: string | null; part_name: string | null; quantity: number | string };
export function emptyBill(r: Row & { branch: string | null }, items: EstLine[], today: string): BillForm {
  const ded = r.deductible ?? 0;
  // 청구금액을 안 적어 뒀으면 견적에서 자기부담금을 뺀 값
  const claim = r.claim_amount ?? Math.max(0, (r.estimate_amount ?? 0) - ded);
  const parts = new Map<string, BillPart>();
  for (const it of items) {
    const code = it.part_code?.trim().toUpperCase();
    if (it.item_type !== "부품" || !code) continue;
    const had = parts.get(code);
    const qty = Math.round(Number(it.quantity) || 0);
    parts.set(code, had ? { ...had, qty: had.qty + qty } : { key: code, part_code: code, part_name: it.part_name ?? "", qty, on: true });
  }
  return { mode: "post", date: today, insurer: claim ? String(claim) : "", customer: ded ? String(ded) : "", reason: "", useParts: false, branch: r.branch ?? "장흥", parts: [...parts.values()] };
}

export function billProblems(f: BillForm, r: { insurance_company_id: string | null; customer_id: string | null }, switchDate: string | null, today: string): string[] {
  if (f.mode === "skip") return f.reason.trim() ? [] : ["장부에 안 올리는 까닭을 적어 주세요"];
  const out: string[] = [];
  const ia = moneyOf(f.insurer), ca = moneyOf(f.customer);
  if (ia + ca <= 0) out.push("청구할 금액을 적어 주세요");
  if (ia > 0 && !r.insurance_company_id) out.push("보험사를 먼저 골라 저장해 주세요");
  if (ca > 0 && !r.customer_id) out.push("자기부담금을 적으려면 고객을 먼저 골라 저장해 주세요");
  if (!f.date) out.push("청구일을 넣어 주세요");
  else if (f.date > today) out.push("청구일이 오늘보다 뒤예요");
  else if (switchDate && f.date < switchDate) out.push(`장부 전환일(${switchDate}) 전 청구는 천년경영 기록이에요. 「장부에 안 올려요」를 골라 주세요`);
  if (f.useParts && !f.parts.some((p) => p.on && p.qty > 0)) out.push("재고에서 뺄 부품을 하나 이상 골라 주세요");
  return out;
}

export const billPayload = (f: BillForm, id: string) =>
  f.mode === "skip" ? { id, no_ledger: f.reason.trim() } : {
    id, billed_on: f.date, insurer_amount: moneyOf(f.insurer), customer_amount: moneyOf(f.customer),
    ...(f.useParts ? { parts: f.parts.filter((p) => p.on && p.qty > 0).map((p) => ({ branch: f.branch, part_code: p.part_code, qty: p.qty })) } : {}),
  };

/* ── 받은 돈 ─────────────────────────────────────────────── */
export type Share = { who: "insurer" | "customer"; customer_id: string; name: string | null; billed: number; received: number; discounted: number; left: number; balance: number | null };
export type InsurancePayment = { id: string; amount: number; paid_date: string; method: string | null; is_discount: boolean; name: string | null };
export type InsuranceState = {
  switch_date: string; shares: Share[]; payments: InsurancePayment[];
  /** 같은 기계로 장부에 이미 올라간 수리 (두 번 청구 막기) */
  repairs: { id: string; date: string; content: string | null; total: number }[];
};
export const SHARE_LABEL: Record<Share["who"], string> = { insurer: "보험사", customer: "고객 자기부담금" };
export const leftTotal = (s: InsuranceState | null | undefined) => (s?.shares ?? []).reduce((t, x) => t + Number(x.left), 0);

export type PayForm = { who: Share["who"]; amount: string; discount: string; date: string; method: string; bank: string };
export function payProblems(f: PayForm, share: Share | undefined, today: string): string[] {
  const out: string[] = [];
  const a = moneyOf(f.amount), d = moneyOf(f.discount);
  if (!share) return ["누구에게 받은 돈인지 골라 주세요"];
  if (a + d <= 0) out.push("받은 금액을 적어 주세요");
  else if (a + d > share.left) out.push(`남은 청구액 ${share.left.toLocaleString("ko-KR")}원보다 많아요`);
  if (a > 0 && !f.method) out.push("받은 방법을 골라 주세요");
  if (!f.date) out.push("받은 날을 넣어 주세요"); else if (f.date > today) out.push("받은 날이 오늘보다 뒤예요");
  return out;
}
export const payPayload = (f: PayForm, share: Share, id: string) => ({
  id, who: f.who, amount: moneyOf(f.amount), discount: moneyOf(f.discount), method: f.method || null, bank_account: f.method === "계좌이체" ? f.bank.trim() || null : null,
  paid_date: f.date, expect_left: share.left,
});
