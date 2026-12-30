/** 미수금이 아닌 입금의 제자리: 종류, 추천, 빠진 것, 저장할 자료 (DB: settle_bank_deposit · ignore_bank_deposit, 0146) */
import { normalizeParty, type PartyHabit } from "./bankReconcile";

export type InKind = "customer" | "advance" | "loan_in" | "insurance" | "card_payout" | "interest_income" | "subsidy" | "vendor_refund" | "owner" | "tax_refund" | "deposit" | "other";
export type InChoice = InKind | "existing" | "none";
export const IN_LABEL: Record<InChoice, string> = {
  customer: "미수금", existing: "이미 적은 입금", advance: "계약금·맡은 돈", loan_in: "대출금", card_payout: "카드사 입금", insurance: "보험금", interest_income: "예금 이자", subsidy: "보조금", vendor_refund: "거래처 환불",
  tax_refund: "세금 환급", owner: "대표가 넣음", deposit: "보증금 돌려받음", other: "그 밖", none: "장부에 안 넣음",
};

export interface InPiece {
  kind: InKind; amount: string;
  /** 미수금에 넣기 */
  allocations?: { finance_id: string; amount: number; discount?: number }[]; customerName?: string;
  /** 이미 적은 입금과 잇기 */
  paymentIds?: string[];
  customerId?: string; purpose?: string; machineId?: string; advanceId?: string;
  loanId?: string; more?: boolean;
  vendorId?: string; post?: boolean;
  fee?: string; note?: string;
}
export interface DepositOptions {
  can: { bank: boolean; loan: boolean };
  loans: { id: string; name: string; lender: string; start_date: string; principal: number }[];
  vendors: { id: string; name: string; balance: number }[];
  habits: PartyHabit[];
}
export interface DepositCandidates {
  payments: { ids: string[]; customer_id: string | null; customer: string | null; date: string; amount: number; method: string | null; account: string | null }[];
  advances: { id: string; customer_id: string; customer: string; date: string; amount: number; purpose: string }[];
  /** 적요에 「계약금」이 있을 때 이름이 같은 고객 */
  customers?: { id: string; name: string }[];
  /** 입금자가 우리 사업자의 대표 이름과 같다 */
  owner?: boolean;
  /** 우리 다른 통장에서 나온 돈으로 보일 때 그 통장 이름 */
  own?: string | null;
}
export interface InSuggestion { kind: InChoice; title: string; reason: string; ready: boolean; piece?: InPiece }

const num = (s: string | null | undefined) => Number((s ?? "").replace(/[^0-9]/g, "")) || 0;
const fmt = (n: number) => n.toLocaleString("ko-KR");
const day = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

export const IN_NEEDS_NOTE: Partial<Record<InKind, string>> = { owner: "무엇 때문에 넣었는지", deposit: "무슨 보증금인지", other: "무슨 돈인지" };
export const IN_NOTE_IDEAS: Partial<Record<InKind, string[]>> = { owner: ["대표님이 빌려준 돈 (돌려드릴 돈)", "대표님이 가져갔던 돈을 다시 넣음"], deposit: ["사무실·창고 보증금", "입찰·계약 이행 보증금"] };
export const IGNORE_IDEAS = ["천년경영에만 적는 입금", "잘못 들어와서 돌려준 돈", "은행 계좌 확인용 입금"];
export const PURPOSE_IDEAS = ["기계 계약금", "수리비 먼저 받음", "더 보낸 돈"];

/** 은행이 찍은 글자로 짐작하는 종류 (고객 이름이 맞는 추천이 있으면 화면은 그것을 먼저 보여 준다) */
const WORDS: [RegExp, InKind][] = [
  [/카드|비씨|체크.?정산|페이먼츠/, "card_payout"], [/세무서|국세|환급/, "tax_refund"], [/손해|보험|화재|생명|해상/, "insurance"], [/결산이자|예금이자|이자/, "interest_income"],
  [/군청|시청|도청|보조금|농림|농업기술|지원금/, "subsidy"], [/대출/, "loan_in"],
];

export function suggestInflow(d: { amount: number; depositor_name: string | null; raw_text?: string | null }, opts: DepositOptions | undefined, cand: DepositCandidates | undefined): InSuggestion[] {
  const out: InSuggestion[] = [], name = normalizeParty(d.depositor_name), amount = fmt(d.amount);
  for (const p of cand?.payments ?? []) {
    out.push({ kind: "existing", ready: true, title: `${p.customer ?? "고객"}님 입금을 이미 적어 뒀어요`, reason: `${day(p.date)} ${p.method ?? "입금"} ${fmt(p.amount)}원`, piece: { kind: "customer", amount, paymentIds: p.ids, customerId: p.customer_id ?? undefined, customerName: p.customer ?? undefined } });
  }
  for (const a of cand?.advances ?? []) {
    out.push({ kind: "existing", ready: true, title: `${a.customer}님 계약금을 이미 적어 뒀어요`, reason: `${day(a.date)} ${a.purpose} ${fmt(a.amount)}원`, piece: { kind: "advance", amount, advanceId: a.id, customerId: a.customer_id, customerName: a.customer } });
  }
  const push = (kind: InKind, reason: string, x: Partial<InPiece> = {}) => {
    if (out.some((s) => s.kind === kind)) return;
    const piece: InPiece = { kind, amount, ...x };
    out.push({ kind, title: IN_LABEL[kind], reason, piece, ready: !inPieceProblem(piece) });
  };
  if (name.length >= 2) {
    for (const h of (opts?.habits ?? []).filter((h) => h.n === name)) {
      if (h.kind in IN_LABEL && h.kind !== "customer" && h.kind !== "advance") push(h.kind as InKind, `전에 ${h.hits}번 이렇게 정리했어요`, { vendorId: h.kind === "vendor_refund" ? h.ref ?? undefined : undefined, loanId: h.kind === "loan_in" ? h.ref ?? undefined : undefined });
    }
    const v = opts?.vendors.find((x) => normalizeParty(x.name) === name);
    if (v) push("vendor_refund", `거래처 「${v.name}」 이름이에요`, { vendorId: v.id });
  }
  const memo = d.raw_text ?? "", deal = /계약금|예약금|선수금|착수금/.exec(memo)?.[0];
  if (deal) {
    const only = cand?.customers?.length === 1 ? cand.customers[0] : undefined;
    push("advance", `적요에 「${deal}」이 있어요${only ? ` · ${only.name}님 돈으로 맡아 둬요` : " · 누구 돈인지 골라 주세요"}`, { purpose: "기계 계약금", customerId: only?.id, customerName: only?.name });
  }
  if (cand?.owner) push("owner", "대표님 이름으로 들어온 돈이에요 · 무엇 때문인지만 골라 주세요");
  // 이름을 먼저 보고, 없으면 은행이 같이 찍은 적요를 본다
  for (const text of [d.depositor_name ?? "", memo]) {
    const hit = WORDS.find(([re]) => re.test(text));
    if (hit) { push(hit[1], `「${hit[0].exec(text)![0]}」 표시가 있어요`); break; }
  }
  return out;
}

export function inPieceProblem(p: InPiece): string | null {
  if (p.paymentIds?.length) return null;
  if (num(p.amount) <= 0) return "금액을 적어 주세요";
  switch (p.kind) {
    case "customer": {
      if (!p.allocations?.length) return "어느 고객의 미수금인지 골라 주세요";
      const over = num(p.amount) - p.allocations.reduce((s, a) => s + a.amount, 0);
      return over > 0 ? `미수금보다 ${fmt(over)}원 많아요. 나머지는 다른 돈으로 나눠 주세요` : null;
    }
    case "advance": return p.advanceId ? null : !p.customerId ? "어느 고객이 맡긴 돈인지 골라 주세요" : (p.purpose ?? "").trim() ? null : "무엇을 위한 돈인지 적어 주세요 (예: 이앙기 계약금)";
    case "vendor_refund": return p.vendorId ? null : "어느 거래처가 돌려준 돈인지 골라 주세요";
    case "owner": case "deposit": case "other": return (p.note ?? "").trim().length >= 2 ? null : `${IN_NEEDS_NOTE[p.kind]} 적어 주세요`;
    default: return null;
  }
}

export function inflowProblems(total: number, pieces: InPiece[]): string[] {
  const out = [...new Set(pieces.map(inPieceProblem).filter((x): x is string => !!x))];
  const d = total - pieces.reduce((s, p) => s + num(p.amount), 0);
  if (d && (pieces.length > 1 || pieces.some((p) => p.paymentIds))) out.push(d > 0 ? `${fmt(d)}원이 남았어요. 남은 돈은 무엇인지 골라 주세요` : `입금액보다 ${fmt(-d)}원 많아요`);
  return out;
}

export function inRowsOf(p: InPiece): Record<string, unknown>[] {
  const amount = num(p.amount), note = p.note?.trim() || null;
  if (p.paymentIds?.length) return [{ kind: "customer", payment_ids: p.paymentIds }];
  switch (p.kind) {
    case "customer": return (p.allocations ?? []).map((a) => ({ kind: "customer", finance_id: a.finance_id, amount: a.amount, ...(a.discount ? { discount: a.discount } : {}) }));
    case "advance": return [p.advanceId ? { kind: "advance", advance_id: p.advanceId, amount } : { kind: "advance", customer_id: p.customerId, amount, purpose: p.purpose?.trim(), machine_id: p.machineId ?? null, note }];
    case "loan_in": return [{ kind: "loan_in", loan_id: p.loanId ?? null, more: !!p.loanId && !!p.more, amount, note }];
    case "vendor_refund": return [{ kind: "vendor_refund", vendor_id: p.vendorId, post: !!p.post, amount, note }];
    case "card_payout": return [{ kind: "card_payout", amount, fee: num(p.fee), note }];
    default: return [{ kind: p.kind, amount, note }];
  }
}
