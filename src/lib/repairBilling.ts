/** free = 무상(서비스): 청구하지 않고 원래 금액은 waived_amount로 남긴다 */
export type RepairPaymentMode = "paid" | "unpaid" | "partial" | "free";

export interface RepairReceivablePlan {
  amount: number;
  paidAmount: number;
  isPaid: boolean;
  dueDate: string;
}

/** 수리 저장 시 미수금으로 남길 금액 계산. 남을 금액이 없으면 null. */
export function planRepairReceivable(
  total: number,
  mode: RepairPaymentMode,
  partialPaid: number,
  repairDate: string,
  dueDays = 30,
): RepairReceivablePlan | null {
  const amount = Math.max(0, Math.round(total));
  if (amount <= 0 || mode === "paid" || mode === "free") return null;
  const paid = mode === "partial" ? Math.min(Math.max(0, Math.round(partialPaid)), amount) : 0;
  if (paid >= amount) return null;
  const d = new Date(`${repairDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dueDays);
  return { amount, paidAmount: paid, isPaid: false, dueDate: d.toISOString().slice(0, 10) };
}

/** 수리 등록의 결제 기본값: 외상(미수). 완납·일부 입금은 직원이 고르고 저장 전에 한 번 더 확인한다 */
export const DEFAULT_REPAIR_PAYMENT: RepairPaymentMode = "unpaid";

/** 결제 버튼 순서 — 기본값(외상)을 맨 앞에 */
export const REPAIR_PAYMENT_OPTIONS: readonly (readonly [RepairPaymentMode, string])[] = [
  ["unpaid", "외상(미수)"], ["paid", "완납"], ["partial", "일부 입금"], ["free", "무상(서비스)"],
];

export type RepairPaymentCheck = { kind: "paid" | "partial"; total: number; paid: number; rest: number };

/**
 * 저장 전에 「정말 받았어요?」를 물어야 하는 결제면 받은 돈·남는 외상을 돌려준다.
 * 외상·무상·0원 수리는 묻지 않는다. 일부 입금이 총액 이상이면 완납으로 본다.
 */
export function repairPaymentCheck(total: number, mode: RepairPaymentMode, partialPaid: number): RepairPaymentCheck | null {
  const amount = Math.max(0, Math.round(total));
  if (amount <= 0 || mode === "unpaid" || mode === "free") return null;
  const paid = mode === "paid" ? amount : Math.min(Math.max(0, Math.round(partialPaid || 0)), amount);
  if (paid <= 0) return null;
  return { kind: paid >= amount ? "paid" : "partial", total: amount, paid, rest: amount - paid };
}

/** 일부 입금인데 받은 돈을 안 적었으면 저장을 막는 이유 */
export function repairPaymentProblem(total: number, mode: RepairPaymentMode, partialPaid: number): string | null {
  if (mode !== "partial" || Math.round(total) <= 0) return null;
  if (!(Math.round(partialPaid || 0) > 0)) return "일부 입금이면 받은 금액을 적어 주세요 (아직 안 받았으면 「외상(미수)」)";
  return null;
}
