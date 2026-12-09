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

/** 다른 화면에서 거래 입력을 미리 채워 열 때 (예: 겹친 거래 취소, 부품 반납) */
export type SlipPreset = {
  /** code가 있으면 창고 부품: 빼기 줄이면 저장할 때 그 창고 재고로 되돌아간다 */
  lines: { name: string; spec?: string; qty?: number; price: number; minus?: boolean; code?: string }[];
  memo?: string;
  /** 부품을 되돌릴 창고 */
  branch?: "장흥" | "강진";
};

/** 손님이 산 부품 한 줄 (원장의 부품 판매·수리·거래 입력 줄) */
export type BoughtPart = {
  key: string; date: string; origin: string; originId: string | null;
  code: string; name: string; qty: number; price: number; branch: "장흥" | "강진" | null;
};

/**
 * 반납할 수 있는 수량: 이미 반납(같은 부품번호의 빼기 줄)한 수량은 최근에 산 줄부터 지운다.
 * 돌려줄 게 남은 줄만, 최근 것부터.
 */
export function returnableParts(bought: BoughtPart[], returned: { code: string; qty: number }[]): (BoughtPart & { left: number })[] {
  const back = new Map<string, number>();
  for (const r of returned) back.set(r.code, (back.get(r.code) ?? 0) + Math.abs(r.qty));
  return [...bought]
    .sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key))
    .map((b) => {
      const have = back.get(b.code) ?? 0;
      const used = Math.min(have, b.qty);
      back.set(b.code, have - used);
      return { ...b, left: b.qty - used };
    })
    .filter((b) => b.left > 0);
}

/** 고른 부품으로 거래 입력(빼기 줄) 채우기. 창고가 섞이면 가장 많이 고른 창고로 */
export function returnPreset(picked: { part: BoughtPart; qty: number }[], today: string): SlipPreset {
  const rows = picked.filter((p) => p.qty > 0);
  const count = new Map<string, number>();
  for (const p of rows) if (p.part.branch) count.set(p.part.branch, (count.get(p.part.branch) ?? 0) + p.qty);
  const branch = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] as "장흥" | "강진" | undefined;
  const days = [...new Set(rows.map((p) => p.part.date))].sort().map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`);
  return {
    lines: rows.map((p) => ({ name: p.part.name, qty: p.qty, price: p.part.price, minus: true, code: p.part.code })),
    memo: `${days.join("·")}에 산 부품 반납${today ? ` (${Number(today.slice(5, 7))}/${Number(today.slice(8, 10))} 받음)` : ""}`,
    branch,
  };
}
