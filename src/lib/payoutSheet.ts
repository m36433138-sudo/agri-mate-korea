/**
 * 초과수당 확인 서명과 지급 (초과근무 현황 「수당 확인·서명」).
 * 시트 읽는 규칙은 서버 함수와 같은 파일을 쓰고, 여기서는 시트의 줄과 앱에 남은 서명을 맞춰 지금 상태를 정한다.
 */
export * from "../../supabase/functions/_shared/payoutSheet";
import { nameKey, type PayoutRow } from "../../supabase/functions/_shared/payoutSheet";

export type Signature = {
  id: string; row_index: number; employee_name: string; period_start: string | null; period_end: string | null;
  hours: number | null; overtime_amount: number | null; bonus_amount: number | null; total_amount: number | null;
  signature_data: string | null; signed_at: string | null;
  is_paid: boolean; paid_at: string | null; paid_by_name: string | null; paid_amount: number | null;
};

/** 시트의 줄에 맞는 앱 기록: 이름과 기간이 같은 것 → 같은 줄 번호의 같은 이름 → 이름이 양쪽에 하나뿐이면 그것 */
export function signatureOf(row: PayoutRow, sigs: Signature[], rows: PayoutRow[]): Signature | null {
  const same = sigs.filter((s) => nameKey(s.employee_name) === nameKey(row.name));
  return same.find((s) => (s.period_start ?? "") === row.periodStart && (s.period_end ?? "") === row.periodEnd)
    ?? same.find((s) => s.row_index === row.rowIndex)
    ?? (same.length === 1 && rows.filter((r) => nameKey(r.name) === nameKey(row.name)).length === 1 ? same[0] : null);
}

const eq = (a: number | string | null | undefined, b: number | null) => (a == null || a === "" ? b == null : b != null && Math.abs(Number(a) - b) < 0.005);
/** 서명할 때 본 값과 지금 시트 값이 같은지 */
export const sameAsSigned = (row: PayoutRow, s: Signature) =>
  eq(s.hours, row.hours) && eq(s.overtime_amount, row.amount) && eq(s.bonus_amount, row.bonus) && eq(s.total_amount, row.total)
  && (s.period_start ?? "") === row.periodStart && (s.period_end ?? "") === row.periodEnd;

/** 서명: 했음 / 서명한 뒤 금액이 바뀜 / 시트에만 표시가 있음(종이 서명 등) / 아직 */
export type SignState = "signed" | "changed" | "sheet" | "none";
/** 지급: 관리자가 체크함 / 예전 방식(서명하면 함께 켜졌던 표시) / 시트에만 체크 / 아직 */
export type PayState = "paid" | "old" | "sheet" | "none";
export type PayoutState = {
  sign: SignState; pay: PayState;
  /** 지급한 뒤 금액이 바뀜 */ paidChanged: boolean;
  /** 앱에는 있는데 시트 칸에 아직 안 옮긴 것 */ sheetLag: ("signed" | "paid")[];
};

export function payoutState(row: PayoutRow, s: Signature | null): PayoutState {
  const signedNow = !!s?.signed_at;
  const sign: SignState = signedNow ? (sameAsSigned(row, s!) ? "signed" : "changed") : row.signedChecked ? "sheet" : "none";
  // 누가 지급했는지 안 적힌 표시는 예전에 서명과 함께 저절로 켜진 것이라 「지급했다」고 말하지 않는다
  const pay: PayState = s?.is_paid ? (s.paid_by_name || s.paid_amount != null ? "paid" : "old") : row.paidChecked ? "sheet" : "none";
  const sheetLag: PayoutState["sheetLag"] = [];
  if (signedNow && !row.signedChecked) sheetLag.push("signed");
  if (pay === "paid" && !row.paidChecked) sheetLag.push("paid");
  return { sign, pay, paidChanged: pay === "paid" && s!.paid_amount != null && !eq(s!.paid_amount, row.total), sheetLag };
}

export type PayoutFilter = "all" | "unsigned" | "unpaid" | "changed";
export const matchesPayout = (f: PayoutFilter, st: PayoutState) =>
  f === "all" ? true : f === "unsigned" ? st.sign === "none" : f === "unpaid" ? st.pay === "none" : st.sign === "changed" || st.paidChanged;

export const wonText = (v: number | null) => (v == null || !Number.isFinite(v) ? "-" : `${Math.round(v).toLocaleString("ko-KR")}원`);
