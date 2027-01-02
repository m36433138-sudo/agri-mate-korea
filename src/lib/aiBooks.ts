/** AI 경리 화면의 셈: AI가 적어 둔 답 → 출금 정리 몫(OutPiece). 저장은 전부터 있던 함수로만 한다 */
import { emptyPiece, pieceProblem, type OutPiece } from "./bankOutflow";
import { BATCH, defaultPeriod, normalizeParty, OUT_LABEL, suggestionReady, type BankTxRow, type OutflowCandidates, type OutflowKind, type OutflowSuggestion } from "./bankReconcile";
import { pieceOf } from "./bankOutflow";
import type { BankAnswer, BankTip, ExpenseFact } from "../../supabase/functions/_shared/aiBooks";
export * from "../../supabase/functions/_shared/aiBooks";

type Tx = Pick<BankTxRow, "id" | "amount" | "counterparty" | "tx_date" | "description" | "memo">;
const fmt = (n: number) => n.toLocaleString("ko-KR");

/** 답을 누르면 채워지는 몫. 모자란 칸이 있으면(pieceProblem) 화면이 정리 창을 열어 마저 묻는다 */
export function answerPiece(a: BankAnswer, tx: Tx): OutPiece {
  const base = emptyPiece(tx, a.kind as OutflowKind);
  switch (a.kind) {
    case "vendor": return { ...base, vendorId: a.vendorId };
    case "expense": return { ...base, category: a.category, description: a.note || base.description };
    case "tax": return { ...base, label: a.tax, period: defaultPeriod("tax", tx.tx_date, a.tax) };
    case "loan": return { ...base, loanId: a.loanId, note: a.note, ...(a.interest ? { interest: fmt(tx.amount) } : {}) };
    case "card_settlement": return { ...base, cardId: a.cardId };
    case "internal_transfer": return { ...base, toAccountId: a.accountId };
    default: return { ...base, ...(a.note ? { note: a.note } : {}) };
  }
}
/** 더 물을 것 없이 바로 저장되는 답인지. 대출은 어느 대출인지까지 알아야 한다 */
export const answerReady = (a: BankAnswer, tx: Tx) => !pieceProblem(answerPiece(a, tx)) && (a.kind !== "loan" || !!a.loanId) && (a.kind !== "bill");

export type Choice = { label: string; piece: OutPiece; ready: boolean };
export type Ask = { tx: BankTxRow; say: string; question: string; choices: Choice[]; /** AI가 본 줄 (아니면 전산 규칙) */ ai: boolean };
export type Sure = { tx: BankTxRow; piece: OutPiece; title: string; say: string; ai: boolean };
/** wait = AI가 아직 안 본 줄 */
export type Sorted = { sure: Sure[]; ask: Ask[]; wait: BankTxRow[] };

const PAY = /급여|월급|상여|봉급|임금|퇴직/;
/** 직원·대표 이름이나 월급 줄: AI에게 보내지 않고(서버도 뺀다) 전산이 직접 묻는다 */
export const isPrivate = (tx: Tx, cand?: Pick<OutflowCandidates, "staff" | "owner">) => !!cand?.staff || !!cand?.owner || PAY.test([tx.counterparty, tx.description, tx.memo].filter(Boolean).join(" "));
function askPrivate(tx: BankTxRow, owner: boolean): Ask {
  const c = (label: string, kind: OutflowKind, over: Partial<OutPiece> = {}): Choice => { const piece = { ...emptyPiece(tx, kind), ...over }; return { label, piece, ready: !pieceProblem(piece) }; };
  return {
    tx, ai: false, say: owner ? "대표님 이름으로 나간 돈이에요" : "직원에게 보냈거나 월급으로 적힌 돈이에요", question: "무엇 때문에 보냈나요?",
    choices: owner
      ? [c("대표님이 개인으로 썼어요", "owner", { note: "대표님 개인 사용" }), c("넣었던 돈을 돌려드렸어요", "owner", { note: "대표님이 넣었던 돈을 돌려드림" }), c("월급이에요", "payroll"), c("회사 일에 쓴 돈이에요", "expense")]
      : [c("월급이에요", "payroll"), c("먼저 쓴 돈을 돌려줬어요", "expense"), c("빌려준 돈이에요", "other")],
  };
}

/** AI가 못 정했거나 서버가 사람 이름이라 보내지 않은 줄 */
const askPlain = (tx: BankTxRow): Ask => ({
  tx, ai: false, say: "이름만으로는 무슨 돈인지 알 수 없어요", question: "무엇 때문에 보냈나요?",
  choices: [["기계나 부품을 산 값이에요", "vendor"], ["회사에서 쓴 비용이에요", "expense"], ["월급이에요", "payroll"]].map(([label, k]) => { const piece = emptyPiece(tx, k as OutflowKind); return { label, piece, ready: !pieceProblem(piece) }; }),
});

/**
 * 출금을 세 묶음으로: 거의 확실한 것(한꺼번에 「맞아요」) · 물어볼 것 · AI가 아직 안 본 것.
 * 전산 규칙(전에 정리한 대로, 이름과 금액이 같음)이 뚜렷하면 AI보다 먼저 믿는다.
 */
export function sortBank(txs: BankTxRow[], top: (t: BankTxRow) => OutflowSuggestion | undefined, tips: Record<string, BankTip | undefined>, cands: Record<string, OutflowCandidates | undefined>, tried: ReadonlySet<string> = new Set()): Sorted {
  const out: Sorted = { sure: [], ask: [], wait: [] };
  for (const tx of txs) {
    const s = top(tx), c = cands[tx.id], tip = tips[tx.id];
    if (s && s.score >= BATCH && suggestionReady(s)) { out.sure.push({ tx, piece: pieceOf(s, tx), title: s.title, say: s.reason, ai: false }); continue; }
    if (isPrivate(tx, c)) { out.ask.push(askPrivate(tx, !!c?.owner)); continue; }
    if (!tip?.answers?.length) { if (tip || tried.has(tx.id)) out.ask.push(askPlain(tx)); else out.wait.push(tx); continue; }
    const choices = tip.answers.map((a): Choice => ({ label: a.label, piece: answerPiece(a, tx), ready: answerReady(a, tx) }));
    // 같은 거래처·같은 금액 기록이 이미 있으면 확실하다고 묶지 않는다 (두 번 적히지 않게 사람이 본다)
    const twin = !!(c?.near ?? []).some((n) => n.same) || !!c?.expenses?.length || !!c?.payments?.length;
    if (tip.sure && choices[0].ready && !twin) out.sure.push({ tx, piece: choices[0].piece, title: choices[0].label, say: tip.say, ai: true });
    else out.ask.push({ tx, say: twin ? `${tip.say} · 비슷한 기록이 이미 있어요` : tip.say, question: tip.question ?? "이렇게 정리할까요?", choices, ai: true });
  }
  // 같은 곳에 보낸 돈끼리 이어서 묻는다
  const key = (t: BankTxRow) => normalizeParty(t.counterparty), first = new Map<string, number>();
  out.ask.forEach((a, i) => { const k = key(a.tx); if (!first.has(k)) first.set(k, i); });
  out.ask = out.ask.map((a, i) => ({ a, i })).sort((x, y) => first.get(key(x.a.tx))! - first.get(key(y.a.tx))! || x.i - y.i).map((x) => x.a);
  return out;
}
export const pieceTitle = (p: OutPiece) => (p.kind === "expense" ? `${p.category ?? "비용"} 비용` : p.kind === "tax" ? p.label ?? OUT_LABEL.tax : p.kind ? OUT_LABEL[p.kind] : "");

/** 지출: 같은 영수증에서 같은 것을 묻는 줄은 한 장으로 */
export type ExpenseAsk = { key: string; rows: ExpenseFact[]; tip: NonNullable<ExpenseFact["tip"]> };
export function sortExpenses(rows: ExpenseFact[]): { ask: ExpenseAsk[]; wait: ExpenseFact[]; fine: number; /** AI도 답을 못 낸 줄 */ unsure: number } {
  const ask = new Map<string, ExpenseAsk>(), wait: ExpenseFact[] = [];
  let fine = 0, unsure = 0;
  for (const r of rows) {
    if (r.how) { fine++; continue; }
    if (!r.tip) { wait.push(r); continue; }
    if (r.tip.fine) { fine++; continue; }
    if (!r.tip.answers?.length) { unsure++; continue; }
    const key = [r.group ?? r.id, r.category, r.tip.question ?? "", JSON.stringify(r.tip.answers)].join("|"), had = ask.get(key);
    if (had) had.rows.push(r); else ask.set(key, { key, rows: [r], tip: r.tip });
  }
  return { ask: [...ask.values()], wait, fine, unsure };
}
/** 답을 누르면 무엇이 바뀌는지 한 줄 */
export function expenseChange(r: ExpenseFact, a: { category?: string; ok?: boolean }): string {
  return [a.category ? `분류 ${r.category} → ${a.category}` : "", a.ok === undefined ? "" : a.ok ? "부가세 돌려받음" : "부가세 못 돌려받음"].filter(Boolean).join(" · ") || "지금 적힌 그대로";
}
export const chunk = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
/** 「AI 말대로」 비율: 스무 번은 골라 봐야 보여 준다 */
export const trust = (same: number, changed: number): number | null => (same + changed >= 20 ? Math.round((same / (same + changed)) * 100) : null);

/* ── 이달 점검 (AI 없이 센 것) ───────────────────────────── */
export type MonthCheck = { key: string; title: string; why: string; button: string; to: string };
export type MonthFacts = {
  today: string;
  /** 통장마다 마지막 거래일 (없으면 null) */
  banks: { name: string; last: string | null }[];
  /** 홈택스에서 올린 계산서의 마지막 날짜. 볼 권한이 없으면 undefined */
  invoice?: string | null;
  /** 아직 승인 안 한 전표 */
  waiting?: number; draft?: number;
  checks: { key: string; label: string; hint: string; to: string; n: number }[];
};
const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** 자료가 들어와 있는지부터, 그다음 빠진 것. 순서대로 하면 된다 */
export function monthChecks(f: MonthFacts): MonthCheck[] {
  const out: MonthCheck[] = [];
  for (const b of f.banks) {
    if (b.last && days(b.last, f.today) <= 7) continue;
    out.push({ key: `bank|${b.name}`, title: `${b.name} 거래를 올려 주세요`, why: b.last ? `${md(b.last)}까지만 들어와 있어요. 그 뒤 거래는 전산이 몰라요.` : "아직 거래가 하나도 없어요.", button: "NH 엑셀 올리기", to: "/bank" });
  }
  // 지난달 계산서는 10일까지 발급되므로 11일부터 챙긴다
  if (f.invoice !== undefined && Number(f.today.slice(8, 10)) >= 11) {
    const prev = new Date(Date.parse(`${f.today.slice(0, 7)}-01`) - 86_400_000).toISOString().slice(0, 10);
    if (!f.invoice || f.invoice < `${prev.slice(0, 7)}-25`) out.push({ key: "invoice", title: `${Number(prev.slice(5, 7))}월 계산서를 올려 주세요`, why: f.invoice ? `홈택스 계산서가 ${md(f.invoice)} 것까지만 있어요.` : "홈택스 계산서가 아직 없어요.", button: "홈택스 엑셀 올리기", to: "/accounting?tab=invoice" });
  }
  for (const c of f.checks) if (c.n > 0) out.push({ key: c.key, title: `${c.label} ${c.n.toLocaleString("ko-KR")}건`, why: `${c.hint}.`, button: "보러 가기", to: c.to });
  if (f.waiting) out.push({ key: "waiting", title: `승인을 기다리는 전표 ${f.waiting}장`, why: "관리자가 승인해야 장부에 들어가요.", button: "승인하러 가기", to: "/books?tab=approve" });
  if (f.draft) out.push({ key: "draft", title: `쓰다 만 전표 ${f.draft}장`, why: "마저 적어 올리거나 지워 주세요.", button: "보러 가기", to: "/books?tab=approve" });
  return out;
}
