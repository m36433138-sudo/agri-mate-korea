/** 못 받은 돈 정리 (0155): 목록 거르기, 다음에 할 일, 보낼 글. 시효 날짜는 DB(_receivable_limits)가 어림한다. */
import { dayDiff } from "@/lib/companyCalendar";
import { addMonths } from "@/lib/promises";
import { wonText } from "@/lib/paperHtml";

export type DebtRow = {
  id: string; name: string; phone: string | null; owed: number; proof_until: string | null; weak: number; unknown: number; over: number; oldest: string | null;
  contact: string | null; mail: string | null; court: string | null; promise: string | null;
};
export type DebtClaim = { debtor_id: string; claim_key: string | null; claim_on: string | null; title: string; open_amount: number; years: number; book_until: string | null; proof_until: string | null };
export type DebtEventKind = "연락" | "일부 변제" | "잔액 확인서" | "서명한 약속" | "내용증명" | "지급명령 신청" | "소송" | "가압류" | "확정";
export type DebtEvent = { id: string; customer_id: string; kind: DebtEventKind; on_date: string; promised_on: string | null; proof: string; claim_keys: string[] | null; amount: number | null; ref_no: string | null; note: string | null; by: string | null };
export type DebtPerson = { id: string; name: string; phone: string | null; address: string | null };
export type DebtDetail = {
  today: string; can: boolean; owed: number; claims: DebtClaim[]; customer: DebtPerson; people: DebtPerson[]; events: DebtEvent[];
  promises: { id: string; on: string; amount: number; note: string | null }[]; payments: { on: string; amount: number; method: string | null; bank: boolean }[];
};

export type DebtFilter = "all" | "soon" | "half" | "unknown" | "over";
export const DEBT_FILTERS: { value: DebtFilter; label: string }[] = [
  { value: "all", label: "모두" }, { value: "soon", label: "급해요" }, { value: "half", label: "180일 안" }, { value: "unknown", label: "언제 것인지 모름" }, { value: "over", label: "지난 것 같음" },
];
export function inDebtFilter(r: DebtRow, f: DebtFilter, today: string): boolean {
  const left = r.proof_until ? dayDiff(today, r.proof_until) : null;
  if (f === "soon") return r.weak > 0 || (left !== null && left <= 90);
  if (f === "half") return left !== null && left <= 180;
  return f === "unknown" ? r.unknown > 0 : f === "over" ? r.over > 0 : true;
}

const dot = (d: string) => d.replace(/-/g, ".");
/** 줄 하나의 시효를 한마디로 */
export function limitView(c: DebtClaim, today: string): { text: string; tone: "over" | "weak" | "soon" | "ok" | "unknown" } {
  if (!c.book_until || !c.proof_until) return { text: "거래한 날을 몰라 셀 수 없어요", tone: "unknown" };
  if (c.book_until < today) return { text: `${dot(c.book_until)}에 지난 것 같아요`, tone: "over" };
  if (c.proof_until < today) return { text: "증거로는 지났고, 우리 장부의 입금까지 치면 남았어요", tone: "weak" };
  const n = dayDiff(today, c.proof_until);
  return { text: `${dot(c.proof_until)}까지${n <= 180 ? ` · ${n}일 남음` : ""}`, tone: n <= 90 ? "soon" : "ok" };
}
export const isOver = (c: DebtClaim, today: string) => !!c.book_until && c.book_until < today;
export const claimId = (c: DebtClaim) => c.claim_key ?? `이월:${c.debtor_id}`;
/** 글과 종이에 처음 골라 두는 것: 지난 것 같은 거래는 뺀다 */
export const freshClaims = (list: DebtClaim[], today: string) => list.filter((c) => !isOver(c, today));
export const sumOpen = (list: DebtClaim[]) => list.reduce((a, c) => a + c.open_amount, 0);

export type DebtStep = "look" | "contact" | "paper" | "plan" | "mail" | "court";
const COURT: DebtEventKind[] = ["지급명령 신청", "소송", "확정"];
/** 내용증명을 보냈으면 6개월 안에 법원에 내야 한다 (민법 174조) */
export function courtDue(events: DebtEvent[]): string | null {
  const mail = events.filter((e) => e.kind === "내용증명").map((e) => e.on_date).sort().at(-1);
  return mail && !events.some((e) => COURT.includes(e.kind) && e.on_date >= mail) ? addMonths(mail, 6) : null;
}
/** 지금 하면 좋은 일 하나 */
export function nextDebtStep(d: DebtDetail): { step: DebtStep; why: string } {
  const last = (k: DebtEventKind[]) => d.events.filter((e) => k.includes(e.kind)).map((e) => e.on_date).sort().at(-1);
  const due = courtDue(d.events), paper = last(["잔액 확인서", "서명한 약속"]), contact = last(["연락"]);
  if (!freshClaims(d.claims, d.today).length) return { step: "look", why: "남은 거래가 모두 시효가 지난 것 같아요. 연락하기 전에 변호사와 상의해 주세요." };
  if (due) return { step: "court", why: `내용증명 효력을 살리려면 ${dot(due)}까지 법원에 내야 해요.` };
  if (last(COURT)) return { step: "court", why: "법원에 낸 일이 있어요. 결과가 나오면 적어 주세요." };
  if (d.promises.some((p) => p.on >= d.today)) return paper ? { step: "plan", why: "약속한 날이 남아 있어요. 그날까지 기다려요." } : { step: "paper", why: "약속은 받았지만 서명한 종이가 없어요." };
  if (!contact || dayDiff(contact, d.today) > 30) return { step: "contact", why: contact ? "마지막 연락이 한 달 넘었어요." : "아직 연락한 기록이 없어요." };
  if (!paper) return { step: "paper", why: "서명한 확인서가 있으면 시효를 그날부터 다시 셀 수 있어요." };
  if (d.promises.length) return { step: "mail", why: "약속한 날이 지났어요. 더 미루면 내용증명을 생각해 볼 때예요." };
  return { step: "plan", why: "언제 얼마씩 낼지 날짜를 받아 두세요." };
}

/** 밤 9시부터 아침 8시까지는 연락하지 않는다 */
export const isQuietHour = (now = new Date()) => { const h = (now.getUTCHours() + 9) % 24; return h >= 21 || h < 8; };

export type SmsTone = "soft" | "again" | "late";
export const SMS_TONES: { value: SmsTone; label: string }[] = [{ value: "soft", label: "처음 알리기" }, { value: "again", label: "한 번 더" }, { value: "late", label: "약속일 지남" }];
/** 문자에 넣을 글. 겁주는 말, 가족 이야기, 지난 빚은 넣지 않는다 */
export function smsText(tone: SmsTone, v: { name: string; amount: number; today: string; company: string; promised?: string | null }): string {
  const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`, head = `안녕하세요, ${v.name}님. ${v.company}입니다.`;
  if (tone === "late") return `${head}\n${v.promised ? `${md(v.promised)}에 주시기로 하신 ` : "주시기로 하신 "}대금이 아직 확인되지 않아 연락드립니다. 남은 금액은 ${wonText(v.amount)}입니다. 벌써 보내셨다면 알려 주세요. 언제 가능하신지 답 주시면 고맙겠습니다.`;
  if (tone === "again") return `${head}\n지난번에 말씀드린 대금 ${wonText(v.amount)}이 아직 남아 있습니다(${md(v.today)} 기준). 한 번에 어려우시면 나눠 내실 수 있게 상의드리겠습니다. 편하실 때 연락 부탁드립니다.`;
  return `${head}\n${md(v.today)} 기준으로 남은 대금이 ${wonText(v.amount)}입니다. 저희 기록과 다르면 말씀해 주세요. 편하신 날에 보내 주시면 고맙겠습니다.`;
}
