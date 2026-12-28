
/** 세무 달력. 기한 계산은 SQL _tax_schedule(0144) 한 곳에 있고 여기에는 화면 글과 묶는 규칙만 둔다 */
export const TAX_STATES = ["할 일", "자료 보냄", "신고됨", "냄", "해당 없음"] as const;
export type TaxState = (typeof TAX_STATES)[number];
export type TaxItem = {
  id: string | null; company_id: string | null; rule_key: string; period_key: string; title: string; due_on: string; period_from: string | null; period_to: string | null;
  pay: boolean; note: string | null; sure: boolean; ask: "vat_prelim" | "withholding" | "sincere" | null; alt: boolean; state: TaxState; amount: number | null; done_on: string | null; memo: string | null;
  updated_at: string | null; updated_by_name: string | null; paid: number; hint: number | null;
};
export type TaxCompany = {
  id: string; name: string; entity_type: string | null; vat_prelim: "예정신고" | "예정고지" | "모름"; withholding: "매월" | "반기" | "모름"; sincere: boolean | null; flags: Record<string, boolean>; by: string | null; at: string | null;
};
export type TaxCalendarData = { can: boolean; items: TaxItem[]; companies: TaxCompany[] };

/** 회사마다 켜고 끌 수 있는 일 (on = 처음 값, who = 법인만/개인만) */
export const TAX_RULES: { key: string; label: string; when: string; on: boolean; who?: "corp" | "sole" }[] = [
  { key: "vat", label: "부가세 확정신고", when: "1월 · 7월 25일", on: true },
  { key: "vat_pre", label: "부가세 예정(신고 또는 고지서)", when: "4월 · 10월 25일", on: true },
  { key: "withholding", label: "원천세 · 지방소득세", when: "다음 달 10일", on: true },
  { key: "simple_wage", label: "근로 간이지급명세서", when: "다음 달 말일", on: true },
  { key: "wage_report", label: "연말정산 · 근로 지급명세서", when: "3월 10일", on: true },
  { key: "daily_report", label: "일용 · 외주 지급명세서", when: "다음 달 말일", on: false },
  { key: "other_report", label: "이자 · 배당 · 기타 지급명세서", when: "2월 말일", on: false },
  { key: "corp_tax", label: "법인세", when: "3월 31일", on: true, who: "corp" },
  { key: "corp_local", label: "법인지방소득세", when: "4월 30일", on: true, who: "corp" },
  { key: "corp_mid", label: "법인세 중간예납", when: "8월 31일", on: true, who: "corp" },
  { key: "sole_income", label: "종합소득세", when: "5월 31일", on: true, who: "sole" },
  { key: "sole_mid", label: "소득세 중간예납", when: "11월 30일", on: true, who: "sole" },
  { key: "resident_tax", label: "주민세 사업소분", when: "8월 31일", on: true },
];
export const rulesFor = (c: Pick<TaxCompany, "entity_type">) => TAX_RULES.filter((r) => !r.who || r.who === c.entity_type);
export const ruleIsOn = (c: Pick<TaxCompany, "flags">, key: string) => c.flags[key] ?? TAX_RULES.find((r) => r.key === key)?.on ?? true;
/** 기본과 다른 것만 저장 */
export const flagsToSave = (flags: Record<string, boolean>) => Object.fromEntries(Object.entries(flags).filter(([k, v]) => TAX_RULES.find((r) => r.key === k)?.on !== v));

export const isOpen = (i: Pick<TaxItem, "state" | "amount" | "paid">) => i.state === "할 일" || i.state === "자료 보냄" || (i.state === "신고됨" && (i.amount ?? 0) > i.paid);
/** 같은 날 같은 일은 사업자를 묶어 한 줄로 */
export type TaxGroup = { key: string; title: string; due_on: string; items: TaxItem[]; open: number };
export function groupItems(items: TaxItem[], order: string[] = []): TaxGroup[] {
  const m = new Map<string, TaxGroup>();
  for (const i of items) {
    const key = i.rule_key === "custom" ? `custom:${i.period_key}` : `${i.rule_key}:${i.due_on}:${i.title}`;
    const g = m.get(key) ?? { key, title: i.title, due_on: i.due_on, items: [], open: 0 };
    g.items.push(i); if (isOpen(i)) g.open += 1;
    m.set(key, g);
  }
  const at = (i: TaxItem) => (i.company_id ? order.indexOf(i.company_id) : -1);
  for (const g of m.values()) g.items.sort((a, b) => at(a) - at(b));
  return [...m.values()].sort((a, b) => a.due_on.localeCompare(b.due_on) || a.title.localeCompare(b.title));
}
export function byMonth(groups: TaxGroup[]): [string, TaxGroup[]][] {
  const m = new Map<string, TaxGroup[]>();
  for (const g of groups) m.set(g.due_on.slice(0, 7), [...(m.get(g.due_on.slice(0, 7)) ?? []), g]);
  return [...m];
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export function dueTone(due: string, today: string): { text: string; tone: "late" | "soon" | "later" } {
  const n = daysBetween(today, due);
  return n < 0 ? { text: `${-n}일 지남`, tone: "late" } : { text: n === 0 ? "오늘까지" : `${n}일 남음`, tone: n <= 14 ? "soon" : "later" };
}
/** 아직 「모름」이라 고르면 달력이 정리되는 것 */
export function questions(companies: TaxCompany[]): { company: TaxCompany; text: string }[] {
  return companies.flatMap((c) => [
    ...(c.entity_type === "corp" && c.vat_prelim === "모름" ? [{ company: c, text: "4월·10월 부가세를 직접 신고하나요, 고지서로 내나요?" }] : []),
    ...(c.withholding === "모름" && ruleIsOn(c, "withholding") ? [{ company: c, text: "원천세를 매달 내나요, 반기마다 내나요?" }] : []),
    ...(c.sincere === null ? [{ company: c, text: "성실신고 확인 대상인가요?" }] : []),
  ]);
}
