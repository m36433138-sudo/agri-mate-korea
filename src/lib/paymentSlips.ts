/**
 * 입금전표: 한 번 받은 돈(입금 + 할인)은 여러 미수금에 나뉘어 들어가도 batch_id 하나로 묶인다.
 * 「입금 내역」은 그 묶음을 천년경영 입금 검색처럼 한 줄씩 보여 준다.
 */
export type PaymentRow = {
  id: string; amount: number; paid_date: string; method: string | null; notes: string | null;
  is_discount?: boolean | null; bank_account?: string | null; batch_id?: string | null;
  created_by?: string | null; created_at?: string | null;
  customer_id: string | null; customer_name: string | null;
};

export type PaymentSlip = {
  key: string; firstId: string; date: string; customer_id: string | null; customer_name: string | null;
  amount: number; discount: number; method: string | null; bank: string | null; note: string | null;
  created_by: string | null; created_at: string | null;
};

export function groupPaymentSlips(rows: PaymentRow[]): PaymentSlip[] {
  const by = new Map<string, PaymentSlip>();
  for (const r of rows) {
    const key = r.batch_id ?? r.id;
    const s = by.get(key) ?? {
      key, firstId: r.id, date: r.paid_date, customer_id: r.customer_id, customer_name: r.customer_name,
      amount: 0, discount: 0, method: null, bank: null, note: r.notes, created_by: r.created_by ?? null, created_at: r.created_at ?? null,
    };
    if (r.is_discount) s.discount += Number(r.amount);
    else {
      if (s.amount === 0) s.note = r.notes; // 할인 줄이 먼저 와도 비고는 받은 돈의 것
      s.amount += Number(r.amount);
      s.method = s.method ?? r.method;
      s.bank = s.bank ?? r.bank_account ?? null;
    }
    if (!s.method && r.is_discount) s.method = null;
    by.set(key, s);
  }
  return [...by.values()].map((s) => ({ ...s, method: s.method ?? (s.amount === 0 && s.discount > 0 ? "할인" : null) }))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created_at ?? "").localeCompare(a.created_at ?? ""));
}

export const slipTotals = (slips: PaymentSlip[]) => ({
  count: slips.length,
  amount: slips.reduce((t, s) => t + s.amount, 0),
  discount: slips.reduce((t, s) => t + s.discount, 0),
});

/** 끝전 할인: 남는 돈 중 만 원 아래(기본) 자리 */
export function roundingDiscount(owe: number, paid: number, unit = 10000): number {
  const rest = Math.max(0, owe - paid);
  return rest % unit;
}

/** 입금전표 합계와 남는 미수 (천년경영의 입금합계·현미수) */
export function slipSummary(before: number, amount: number, discount: number) {
  const total = Math.max(0, amount) + Math.max(0, discount);
  return { total, after: before - total, over: total > before };
}

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** 기간 빠른 고르기: 오늘·어제·이번 주(월요일부터)·이번 달 */
export function quickRanges(today: string): { label: string; from: string; to: string }[] {
  const t = new Date(`${today}T00:00:00Z`);
  const y = new Date(t); y.setUTCDate(t.getUTCDate() - 1);
  const mon = new Date(t); mon.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return [
    { label: "오늘", from: today, to: today },
    { label: "어제", from: iso(y), to: iso(y) },
    { label: "이번 주", from: iso(mon), to: today },
    { label: "이번 달", from: `${today.slice(0, 7)}-01`, to: today },
  ];
}
