/** 어느 사업자 일인가: 업무 × 지점 표. 답을 정하는 순서(직접 → 계산서 → 통장·카드 → 규칙)는 SQL _company_of(0148)에 있다 */
export type Branch = "장흥" | "강진";
export const BRANCHES: Branch[] = ["장흥", "강진"];
export type Company = { id: string; name: string; entity_type: string | null };
export type CompanyRule = { scope: string; branch: Branch | null; company_id: string; valid_from: string; by: string | null };
export type RuleSuggest = { scope: string; branch: Branch; company_id: string; n: number; total: number; why: string };
export type RulesBoard = { companies: Company[]; rules: CompanyRule[]; suggest: RuleSuggest[]; closed_through: string | null };

/** more = 접어 두는 업무 */
export const SCOPES: { key: string; hint: string; more?: boolean }[] = [
  { key: "기계 판매", hint: "기계를 판 돈" },
  { key: "부품 판매", hint: "카운터 부품 판매" },
  { key: "수리", hint: "수리비와 수리 부품" },
  { key: "보험수리", hint: "보험사에 청구하는 수리" },
  { key: "매입", hint: "기계·부품을 사 온 것" },
  { key: "지출", hint: "기름값·사무용품 등" },
  { key: "현금", hint: "현금 출납부", more: true },
  { key: "급여", hint: "직원 월급", more: true },
  { key: "재고", hint: "창고에 있는 부품의 주인", more: true },
];
/** 처음부터 적용한다는 뜻의 날짜 */
export const FROM_START = "2000-01-01";

/** 그날의 규칙: 지점 것이 먼저, 없으면 모든 지점 (SQL _company_rule 과 같다) */
export function ruleOn(rules: CompanyRule[], scope: string, branch: Branch, on: string): CompanyRule | null {
  return rules.filter((r) => r.scope === scope && (r.branch === branch || r.branch === null) && r.valid_from <= on)
    .sort((a, b) => Number(b.branch !== null) - Number(a.branch !== null) || b.valid_from.localeCompare(a.valid_from))[0] ?? null;
}
/** 앞으로 바뀌기로 정해 둔 것 */
export const nextRule = (rules: CompanyRule[], scope: string, branch: Branch, on: string) =>
  rules.filter((r) => r.scope === scope && (r.branch === branch || r.branch === null) && r.valid_from > on).sort((a, b) => a.valid_from.localeCompare(b.valid_from))[0] ?? null;

export type Cell = { company: string | null; from: "rule" | "suggest" | "none"; why: string };
export const cellKey = (scope: string, branch: Branch) => `${scope}|${branch}`;
export function cellOf(b: RulesBoard, scope: string, branch: Branch, on: string): Cell {
  const r = ruleOn(b.rules, scope, branch, on);
  if (r) return { company: r.company_id, from: "rule", why: r.by ? `${r.by} 정함` : "정함" };
  const s = b.suggest.find((x) => x.scope === scope && x.branch === branch);
  return s ? { company: s.company_id, from: "suggest", why: `${s.why}${s.total > 1 ? ` ${s.total}건 중 ${s.n}건` : ""}` } : { company: null, from: "none", why: "" };
}
/** 저장할 칸: 지금 규칙과 다른 것만. from = 지금 규칙이 시작한 날(없으면 처음부터) */
export function rowsToSave(b: RulesBoard, picks: Record<string, string | null>, on: string) {
  return SCOPES.flatMap(({ key }) => BRANCHES.map((branch) => ({ scope: key, branch, company_id: picks[cellKey(key, branch)] ?? null, from: ruleOn(b.rules, key, branch, on)?.valid_from ?? FROM_START })))
    .filter((r) => (ruleOn(b.rules, r.scope, r.branch, on)?.company_id ?? null) !== r.company_id);
}

export type SplitGroup = { kind: "sale" | "mj" | "purchase" | "expense"; company_id: string | null; how: string; n: number; amount: number };
export type UnknownDeal = { origin: string; id: string; d: string; amount: number; title: string | null; party: string | null; branch: string | null; scope: string | null; guess?: string | null; company_id?: string };
export type SplitData = { has_rules: boolean; groups: SplitGroup[]; unknown_n: number; unknown: UnknownDeal[]; picked: UnknownDeal[] };
export type SplitRow = { id: string | null; name: string; sale: number; buy: number; spend: number; n: number };
/** 사업자마다 매출(천년경영 포함)·매입·지출. 마지막 줄은 모르는 것 */
export function splitRows(groups: SplitGroup[], companies: Company[]): SplitRow[] {
  const row = (id: string | null, name: string): SplitRow => {
    const g = groups.filter((x) => x.company_id === id);
    const sum = (...k: SplitGroup["kind"][]) => g.filter((x) => k.includes(x.kind)).reduce((s, x) => s + x.amount, 0);
    return { id, name, sale: sum("sale", "mj"), buy: sum("purchase"), spend: sum("expense"), n: g.reduce((s, x) => s + x.n, 0) };
  };
  const out = companies.map((c) => row(c.id, c.name)), unknown = row(null, "확인 필요");
  return unknown.n ? [...out, unknown] : out;
}
export const ORIGIN_LABEL: Record<string, string> = { repair: "수리", part_sale: "부품 판매", machine: "기계 판매", slip: "거래 입력", manual: "직접 입력", insurance: "보험수리", purchase: "매입", expense: "지출" };

/** from = 줄 쪽, to = 받을 쪽. 「통장 이체」는 from 이 이미 to 에게 보낸 돈이다 */
export type BetweenRow = { kind: "통장 이체" | "대신 받은 돈" | "대신 낸 돈" | "부품 이동"; d: string; from: string | null; to: string | null; amount: number; note: string; ref: string };
export type BetweenData = { rows: BetweenRow[]; has_stock_rule: boolean };
/** 두 사업자끼리 줄 돈을 서로 지워서 하나로: from 이 to 에게 amount 만큼 더 줘야 한다 */
export function betweenNet(rows: BetweenRow[]): { from: string; to: string; amount: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (!r.from || !r.to || r.from === r.to) continue;
    const [a, b] = [r.from, r.to].sort();
    const owe = (r.kind === "통장 이체" ? -1 : 1) * r.amount * (r.from === a ? 1 : -1);
    m.set(`${a}|${b}`, (m.get(`${a}|${b}`) ?? 0) + owe);
  }
  return [...m].filter(([, v]) => v !== 0).map(([k, v]) => { const [a, b] = k.split("|"); return v > 0 ? { from: a, to: b, amount: v } : { from: b, to: a, amount: -v }; }).sort((x, y) => y.amount - x.amount);
}
