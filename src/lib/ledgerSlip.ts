/**
 * 거래 입력(LedgerSlipDialog) 계산.
 * 줄마다 더하기(파는 것) 또는 빼기(반납·반품·에누리·겹친 거래 취소)를 고른다.
 * 빼기 줄은 수량을 음수로 저장해 천년경영 반품 전표처럼 잔액에서 빠진다.
 * 합계가 음수일 때 그 자리에서 손님에게 돌려준 돈은 「환불 지급」 줄로 다시 더해진다 (기계 반납과 같다).
 */

/** 빼기 줄 이름 빨리 넣기 */
export const MINUS_QUICK = ["반납", "반품", "에누리", "겹친 거래 취소"] as const;
/** 더하기 줄 이름 빨리 넣기 (환불 지급 = 따로 손님에게 돌려준 돈) */
export const PLUS_QUICK = ["공임", "출장비", "운반비", "기타", "환불 지급"] as const;

export type SlipAmountLine = { qty: string; price: string; minus?: boolean };

const digits = (v: string) => Number(String(v ?? "").replace(/[^\d]/g, "")) || 0;

/** 한 줄 금액 (빼기 줄은 음수) */
export function slipLineAmount(l: SlipAmountLine): number {
  const amount = Math.round((Number(l.qty) || 0) * digits(l.price));
  return l.minus ? -amount : amount;
}

/** 저장할 수량 (빼기 줄은 음수) */
export const slipLineQty = (l: SlipAmountLine) => (l.minus ? -1 : 1) * (Number(l.qty) || 0);

export type SlipMoney = {
  /** 더하는 줄 합 */
  plus: number;
  /** 빼는 줄 합 (양수) */
  minus: number;
  /** 전표 합계 (음수면 잔액에서 빠짐) */
  total: number;
  /** 그 자리에서 받은 돈 (합계가 양수일 때만) */
  paid: number;
  /** 그 자리에서 돌려준 돈 (합계가 음수일 때만) */
  refund: number;
  /** 이 전표로 잔액(미수금)이 바뀌는 만큼 */
  balanceChange: number;
};

/** 합계·받은 돈·돌려준 돈 → 잔액이 얼마나 바뀌나 */
export function slipMoney(lines: SlipAmountLine[], paid: string, refund: string): SlipMoney {
  let plus = 0, minus = 0;
  for (const l of lines) {
    const a = slipLineAmount(l);
    if (a >= 0) plus += a; else minus -= a;
  }
  const total = plus - minus;
  const p = total > 0 ? Math.min(digits(paid), total) : 0;
  const r = total < 0 ? Math.min(digits(refund), -total) : 0;
  return { plus, minus, total, paid: p, refund: r, balanceChange: total - p + r };
}

/** 원 표시 (음수는 −) */
export const signedWon = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(Math.round(n)).toLocaleString("ko-KR")}원`;

/** 저장 뒤 한 줄 설명 */
export function slipResultText(m: SlipMoney): string {
  if (m.total >= 0) {
    const rest = m.total - m.paid;
    return rest > 0 ? `외상 ${signedWon(rest)}은 거래 원장 잔액에 더해졌어요.` : "모두 받은 거래예요.";
  }
  const off = -m.total - m.refund;
  if (off <= 0) return `손님에게 ${signedWon(m.refund)}을 돌려줬어요. 잔액은 그대로예요.`;
  return `잔액에서 ${signedWon(off)}이 빠졌어요.${m.refund ? ` (그 자리에서 ${signedWon(m.refund)} 돌려줌)` : ""}`;
}

/** 다른 화면에서 거래 입력을 미리 채워 열 때 (예: 겹친 거래 취소) */
export type SlipPreset = {
  lines: { name: string; spec?: string; qty?: number; price: number; minus?: boolean }[];
  memo?: string;
};
