/**
 * 급여 화면의 표와 단계 줄에 쓰는 모양 (금액 계산은 SQL, 규칙은 payroll.ts 그대로. 여기는 보여 줄 줄만 만든다).
 * 금액은 어디에도 적어 두지 않는다: 받은 값을 그대로 나눠 담을 뿐이다.
 */
import { amountsOf, dayText, nextStep, type PayMonth, type PayStep, type Remit, type Slip } from "./payroll";

/** 한 달 월급의 다섯 단계. 화면 위에 늘 같은 순서로 보인다 */
export type PayStripKey = "work" | "run" | "slip" | "pay" | "remit";
export type PayStripStep = { key: PayStripKey; n: number; label: string; state: "done" | "now" | "todo"; /** 누르면 갈 탭 (없으면 이 화면에서 한다) */ tab?: "work" | "remits" };
const STRIP: { key: PayStripKey; label: string; tab?: "work" | "remits" }[] = [
  { key: "work", label: "근태 확정", tab: "work" }, { key: "run", label: "급여대장" }, { key: "slip", label: "명세서" }, { key: "pay", label: "지급" }, { key: "remit", label: "납부", tab: "remits" },
];
/** 지금 할 일(nextStep)이 다섯 단계 가운데 몇 번째인지. 다 끝났으면 5 */
const AT: Record<PayStep, number> = { settings: 0, work: 0, prepare: 1, stale: 1, blocks: 1, confirm: 1, issue: 2, pay: 3, remit: 4, done: 5 };
export function paySteps(m: PayMonth): PayStripStep[] {
  const at = AT[nextStep(m)];
  return STRIP.map((s, i) => ({ ...s, n: i + 1, state: i < at ? "done" : i === at ? "now" : "todo" }));
}

/** 급여대장 표의 한 줄: 공제를 4대 보험, 세금, 그 밖으로 나눈다 (셋을 더하면 공제 합계) */
export type RunRow = { insure: number; tax: number; etc: number };
const INSURE = ["np", "hi", "ltc", "ei"], TAX = ["itax", "ltax"];
export function runRow(s: Pick<Slip, "lines" | "deducted">): RunRow {
  const a = amountsOf({ lines: s.lines.filter((l) => l.side === "공제") }), sum = (keys: string[]) => keys.reduce((n, k) => n + (a[k] ?? 0), 0);
  const insure = sum(INSURE), tax = sum(TAX);
  return { insure, tax, etc: s.deducted - insure - tax };
}
/** 급여대장 합계줄 (사람 줄을 더한 것. 지급·공제·줄 돈은 서버가 준 급여 합계를 쓴다) */
export function runFoot(slips: Pick<Slip, "lines" | "deducted">[]): RunRow {
  return slips.map(runRow).reduce((t, r) => ({ insure: t.insure + r.insure, tax: t.tax + r.tax, etc: t.etc + r.etc }), { insure: 0, tax: 0, etc: 0 });
}
/** 명세서·이체가 어디까지 됐는지 한마디 (표의 「상태」 칸, 인쇄에도 같은 글) */
export function slipState(s: Pick<Slip, "issued_at" | "issued_how" | "first_viewed_at" | "paid" | "net">): string {
  if (!s.issued_at) return "";
  const seen = s.first_viewed_at || s.issued_how === "종이" ? "받음" : "안 봄";
  return !s.paid && s.net > 0 ? `${seen} · 이체 전` : s.paid ? `${seen} · 보냄` : seen;
}

/** 세금·보험 한 줄: 낼 돈(고지서 금액이 있으면 그것), 우리 계산과의 차이(고지서가 없으면 null = 모름) */
export const remitOurs = (r: Pick<Remit, "employee_part" | "company_part">) => r.employee_part + r.company_part;
export const remitAmount = (r: Pick<Remit, "billed" | "employee_part" | "company_part">) => r.billed ?? remitOurs(r);
export const remitDiff = (r: Pick<Remit, "billed" | "employee_part" | "company_part">): number | null => (r.billed == null ? null : r.billed - remitOurs(r));
export const daysUntil = (d: string, today: string) => Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
export type RemitState = { text: string; tone: "green" | "red" | "amber" | "gray" };
export function remitState(r: Pick<Remit, "paid_on" | "due_on">, today: string): RemitState {
  if (r.paid_on) return { text: `${dayText(r.paid_on)} 냄`, tone: "green" };
  const d = daysUntil(r.due_on, today);
  return { text: d < 0 ? `${-d}일 지남` : d === 0 ? "오늘까지" : `${dayText(r.due_on)}까지`, tone: d < 0 ? "red" : d <= 7 ? "amber" : "gray" };
}
/** 어디에 내는지 */
export const REMIT_TO: Record<string, string> = { 소득세: "홈택스", 지방소득세: "위택스", 국민연금: "공단 고지서", 건강보험: "공단 고지서", 고용보험: "공단 고지서", 산재보험: "공단 고지서" };
export function remitFoot(list: Remit[]): { employee: number; company: number; amount: number; left: number } {
  return list.reduce((t, r) => ({ employee: t.employee + r.employee_part, company: t.company + r.company_part, amount: t.amount + remitAmount(r), left: t.left + (r.paid_on ? 0 : remitAmount(r)) }), { employee: 0, company: 0, amount: 0, left: 0 });
}
