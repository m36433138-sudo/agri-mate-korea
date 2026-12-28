/** 출금 정리 창의 셈: 고른 종류와 칸 → 빠진 것, 저장할 자료. 한 출금을 여러 몫(piece)으로 나눌 수 있다 (DB: approve_bank_outflow_mix, 0143) */
import { defaultPeriod, OUT_LABEL, periodText, type BankTxRow, type OutflowKind, type OutflowSuggestion } from "./bankReconcile";

export interface OutPiece {
  kind: OutflowKind | null;
  /** 이 몫의 금액 (쉼표가 있어도 된다). 한 몫이면 출금액 그대로 */
  amount: string;
  vendorId?: string; paymentId?: string;
  expenseIds?: string[]; vendor?: string; category?: string; description?: string; vat?: string;
  cardId?: string;
  toAccountId?: string; pairTxId?: string;
  label?: string; period?: string; target?: { source: string; ref: string; title: string };
  loanId?: string; interest?: string; loanEvents?: { id: string; kind: string; amount: number }[];
  billId?: string; advanceId?: string; refundId?: string;
  note?: string;
}

const num = (s: string | null | undefined) => Number((s ?? "").replace(/[^0-9]/g, "")) || 0;
const fmt = (n: number) => n.toLocaleString("ko-KR");
type Tx = Pick<BankTxRow, "id" | "amount" | "counterparty" | "tx_date">;

/** 메모를 꼭 적어야 하는 종류 (세무사가 물어보는 돈) */
export const NEEDS_NOTE: Partial<Record<OutflowKind, string>> = { owner: "무엇 때문에 가져갔는지", deposit: "무슨 보증금인지", other: "무슨 돈인지" };
export const NOTE_IDEAS: Partial<Record<OutflowKind, string[]>> = {
  owner: ["대표님 개인 사용", "대표님이 넣었던 돈을 돌려드림", "대표님이 빌려 간 돈 (돌려받을 돈)"], deposit: ["사무실·창고 보증금", "입찰·계약 이행 보증금"],
};

export const emptyPiece = (tx: Tx, kind: OutflowKind | null = null, amount = tx.amount): OutPiece => ({
  kind, amount: amount > 0 ? fmt(amount) : "",
  ...(kind === "expense" ? { vendor: tx.counterparty ?? "", description: tx.counterparty ?? "" } : {}),
  ...(kind === "payroll" ? { period: defaultPeriod("payroll", tx.tx_date) } : {}),
});

/** 추천을 누르면 채워지는 몫 */
export function pieceOf(s: OutflowSuggestion, tx: Tx): OutPiece {
  return {
    ...emptyPiece(tx, s.kind), vendorId: s.vendorId, paymentId: s.paymentId, expenseIds: s.expenseIds, category: s.category, cardId: s.cardId, toAccountId: s.toAccountId, pairTxId: s.pairTxId,
    label: s.label, period: s.period ?? (s.kind === "payroll" ? defaultPeriod("payroll", tx.tx_date) : undefined), target: s.target, loanId: s.loanId, loanEvents: s.loanEvents,
    interest: s.interest == null ? undefined : fmt(s.interest) || "0", billId: s.billId, advanceId: s.advanceId, refundId: s.refundId,
  };
}

/** 이 몫에 빠진 것 (null 이면 다 적음) */
export function pieceProblem(p: OutPiece): string | null {
  if (!p.kind) return "무슨 돈인지 골라 주세요";
  if (p.kind !== "internal_transfer" && num(p.amount) <= 0) return "금액을 적어 주세요";
  switch (p.kind) {
    case "vendor": return p.paymentId || p.vendorId ? null : "거래처를 골라 주세요";
    case "expense":
      if (p.expenseIds?.length) return null;
      return !p.category ? "지출 분류를 골라 주세요" : num(p.vat) > 0 && num(p.vat) >= num(p.amount) ? "부가세를 확인해 주세요" : null;
    case "card_settlement": return p.cardId ? null : "어느 카드 대금인지 골라 주세요";
    case "internal_transfer": return p.toAccountId ? null : "어느 통장으로 옮겼는지 골라 주세요";
    case "tax": return p.label || p.target ? null : "무슨 세금·보험료인지 골라 주세요";
    case "loan":
      if (p.loanEvents?.length) return null;
      if (p.interest == null || p.interest === "") return "이자가 얼마인지 적어 주세요 (이자가 없으면 0)";
      return num(p.interest) > num(p.amount) ? "이자가 나간 돈보다 많아요" : null;
    case "bill": return p.billId || (p.note ?? "").trim() ? null : "어느 어음인지 고르거나 메모를 적어 주세요";
    case "advance": return p.advanceId || p.refundId ? null : "누구의 계약금을 돌려줬는지 골라 주세요";
    case "owner": case "deposit": case "other": return (p.note ?? "").trim().length >= 2 ? null : `${NEEDS_NOTE[p.kind]} 적어 주세요`;
    default: return null;
  }
}

/** 창 전체에 빠진 것 */
export function outflowProblems(tx: Tx, pieces: OutPiece[]): string[] {
  const out = [...new Set(pieces.map(pieceProblem).filter((x): x is string => !!x))];
  if (pieces.length > 1) {
    if (pieces.some((p) => p.kind === "internal_transfer")) out.push("통장끼리 옮긴 돈은 다른 돈과 나눌 수 없어요");
    const d = tx.amount - pieces.reduce((s, p) => s + num(p.amount), 0);
    if (d) out.push(d > 0 ? `${fmt(d)}원이 남았어요` : `출금액보다 ${fmt(-d)}원 많아요`);
  }
  return out;
}

/** 몫 하나 → DB 줄 (대출은 원금·이자 두 줄이 된다) */
export function rowsOf(p: OutPiece, branch: string | null): Record<string, unknown>[] {
  const amount = num(p.amount), note = p.note?.trim() || null;
  switch (p.kind) {
    case "vendor": return [p.paymentId ? { kind: "vendor", payment_id: p.paymentId } : { kind: "vendor", vendor_id: p.vendorId, amount }];
    case "expense": return [p.expenseIds?.length ? { kind: "expense", expense_ids: p.expenseIds }
      : { kind: "expense", category: p.category, vendor: p.vendor?.trim() || null, description: p.description?.trim() || null, amount, vat: p.vat ? num(p.vat) : null, branch }];
    case "card_settlement": return [{ kind: "card_settlement", card_id: p.cardId, amount }];
    case "payroll": return [{ kind: "payroll", amount, period: p.period ?? null, ...(p.target ? { target_source: p.target.source, target_ref: p.target.ref } : {}) }];
    case "tax": return [{ kind: "tax", amount, label: p.label ?? null, period: p.period ?? null, ...(p.target ? { target_source: p.target.source, target_ref: p.target.ref } : {}) }];
    case "loan": {
      if (p.loanEvents?.length) return p.loanEvents.map((e) => ({ kind: e.kind === "이자" ? "loan_interest" : "loan_principal", loan_event_id: e.id, amount: e.amount }));
      const interest = num(p.interest), principal = amount - interest;
      return [...(principal > 0 ? [{ kind: "loan_principal", loan_id: p.loanId ?? null, amount: principal, note }] : []), ...(interest > 0 ? [{ kind: "loan_interest", loan_id: p.loanId ?? null, amount: interest, note }] : [])];
    }
    case "bill": return [{ kind: "bill", bill_id: p.billId ?? null, amount, note }];
    case "advance": return [{ kind: "advance", ...(p.refundId ? { refund_id: p.refundId } : { advance_id: p.advanceId }), amount, note }];
    case "owner": case "deposit": case "other": return [{ kind: p.kind, amount, note }];
    default: return [];
  }
}

/** 저장할 함수와 자료. 거래처만이면 예전 함수, 이체도 예전 함수, 나머지는 나눠 정리하는 함수 하나로 */
export function outflowCall(tx: Tx, pieces: OutPiece[], o: { note?: string; force?: boolean; branch?: string | null }): { rpc: string; args: { p: Record<string, unknown> } } {
  const base = { tx_id: tx.id, note: o.note?.trim() || null, force: !!o.force };
  const one = pieces.length === 1 ? pieces[0] : null;
  if (one?.kind === "internal_transfer") return { rpc: "approve_bank_outflow_transfer", args: { p: { ...base, pair_tx_id: one.pairTxId ?? null, to_account_id: one.toAccountId } } };
  if (pieces.every((p) => p.kind === "vendor") && (one || pieces.every((p) => !p.paymentId))) {
    return { rpc: "approve_bank_outflow_vendor", args: { p: one?.paymentId ? { ...base, existing_payment_ids: [one.paymentId] }
      : { ...base, allocations: pieces.map((p) => ({ vendor_id: p.vendorId, amount: num(p.amount) })) } } };
  }
  return { rpc: "approve_bank_outflow_mix", args: { p: { ...base, rows: pieces.flatMap((p) => rowsOf(p, o.branch ?? null)) } } };
}

/** 어디로 정리했는지 한 줄 (저장 뒤 안내) */
export function outflowText(pieces: OutPiece[], name: (p: OutPiece) => string | undefined): string {
  return pieces.map((p) => {
    if (!p.kind) return "";
    if (p.kind === "tax") return [p.label ?? p.target?.title ?? OUT_LABEL.tax, periodText(p.period)].filter(Boolean).join(" ");
    if (p.kind === "payroll") return ["월급", periodText(p.period)].filter(Boolean).join(" ");
    return [name(p), OUT_LABEL[p.kind]].filter(Boolean).join(" · ");
  }).filter(Boolean).join(" + ");
}
