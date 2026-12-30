/** 조회 조건(사업자·지점·기간)의 셈. 화면 없이 시험할 수 있게 순수 함수만 둔다 */
export type PeriodKind = "month" | "last" | "quarter" | "year" | "custom";
export const PERIOD_LABEL: Record<PeriodKind, string> = { month: "이번 달", last: "지난달", quarter: "이번 분기", year: "올해", custom: "직접" };
export const PERIOD_KINDS = Object.keys(PERIOD_LABEL) as PeriodKind[];
/** 지점 고르기. ""= 모두, none = 지점이 없는 것(공통) */
export const BRANCH_OPTIONS = [{ value: "", label: "두 지점 모두" }, { value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }, { value: "none", label: "공통" }];
/** 한 번에 볼 수 있는 가장 긴 기간 (gl_balances·gl_book 과 같다) */
export const MAX_DAYS = 400;

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
const parts = (d: string) => [Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8, 10))] as const;
export const isDate = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(...parts(s)) === s;
export const addDays = (d: string, n: number) => { const [y, m, dd] = parts(d); return ymd(y, m, dd + n); };
export const daysBetween = (a: string, b: string) => Math.round((Date.UTC(...shift(parts(b))) - Date.UTC(...shift(parts(a)))) / 86_400_000);
function shift(p: readonly [number, number, number]): [number, number, number] { return [p[0], p[1] - 1, p[2]]; }
const monthEnd = (y: number, m: number) => ymd(y, m + 1, 0);

/** 그 종류의 기간. 이번 달·이번 분기·올해는 오늘까지가 아니라 끝날까지 (미리 적은 전표도 보이게) */
export function periodRange(kind: Exclude<PeriodKind, "custom">, today: string): [string, string] {
  const [y, m] = parts(today);
  if (kind === "month") return [ymd(y, m, 1), monthEnd(y, m)];
  if (kind === "last") return [ymd(y, m - 1, 1), monthEnd(y, m - 1)];
  if (kind === "quarter") { const q = Math.floor((m - 1) / 3) * 3 + 1; return [ymd(y, q, 1), monthEnd(y, q + 2)]; }
  return [`${y}-01-01`, `${y}-12-31`];
}
/** 날짜 둘이 어느 종류와 같은지. 같은 것이 없으면 직접 */
export function periodKind(from: string, to: string, today: string): PeriodKind {
  for (const k of ["month", "last", "quarter", "year"] as const) { const [f, t] = periodRange(k, today); if (f === from && t === to) return k; }
  return "custom";
}
const wholeMonths = (from: string, to: string): number | null => {
  const [fy, fm, fd] = parts(from), [ty, tm] = parts(to);
  return fd === 1 && to === monthEnd(ty, tm) ? (ty - fy) * 12 + tm - fm + 1 : null;
};
/** 앞 기간·다음 기간: 달 단위로 딱 맞으면 그만큼의 달을, 아니면 날수만큼 옮긴다 */
export function shiftPeriod(from: string, to: string, n: number): [string, string] {
  const months = wholeMonths(from, to);
  if (months) { const [fy, fm] = parts(from); return [ymd(fy, fm + months * n, 1), monthEnd(fy, fm + months * n + months - 1)]; }
  const len = daysBetween(from, to) + 1;
  return [addDays(from, len * n), addDays(to, len * n)];
}
/** 지난해 같은 기간 (재무제표의 견줄 열) */
export function lastYear(from: string, to: string): [string, string] {
  const [fy, fm, fd] = parts(from), [ty, tm, td] = parts(to);
  const end = to === monthEnd(ty, tm) ? monthEnd(ty - 1, tm) : ymd(ty - 1, tm, td);
  return [ymd(fy - 1, fm, fd), end];
}
/** 뒤집힌 날짜는 바로잡고, 너무 긴 기간은 끝을 당긴다 */
export function fixRange(from: string, to: string): [string, string] {
  if (from > to) [from, to] = [to, from];
  return daysBetween(from, to) >= MAX_DAYS ? [from, addDays(from, MAX_DAYS - 1)] : [from, to];
}
const dot = (d: string) => `${d.slice(0, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}`;
/** 「2026년 12월」 「2026년 4분기」 「2026.12.01 ~ 12.15」 처럼 사람이 읽는 기간 */
export function periodText(from: string, to: string): string {
  const [fy, fm] = parts(from), months = wholeMonths(from, to);
  if (from === to) return dot(from);
  if (months === 1) return `${fy}년 ${fm}월`;
  if (months === 3 && fm % 3 === 1) return `${fy}년 ${(fm + 2) / 3}분기`;
  if (months === 12 && fm === 1) return `${fy}년`;
  return `${dot(from)} ~ ${from.slice(0, 4) === to.slice(0, 4) ? dot(to).slice(5) : dot(to)}`;
}

export type PickState = { company: string; branch: string; from: string; to: string };
export type KeptPick = { company?: string; branch?: string; kind?: PeriodKind; from?: string; to?: string };
/** 주소의 값 → 조건. 주소에 없으면 지난번 것(kept), 그것도 없으면 처음 기간 */
export function readPickParams(params: URLSearchParams, kept: KeptPick, today: string, first: Exclude<PeriodKind, "custom"> = "month"): PickState {
  const f = params.get("from"), t = params.get("to");
  let range: [string, string];
  if (isDate(f) && isDate(t)) range = fixRange(f, t);
  else if (kept.kind && kept.kind !== "custom") range = periodRange(kept.kind, today);
  else if (isDate(kept.from) && isDate(kept.to)) range = fixRange(kept.from, kept.to);
  else range = periodRange(first, today);
  const br = params.get("br") ?? kept.branch ?? "";
  return { company: params.get("co") ?? kept.company ?? "", branch: BRANCH_OPTIONS.some((b) => b.value === br) ? br : "", from: range[0], to: range[1] };
}
/** 조건을 주소에 적는다. 이번 달이면 날짜를 적지 않아 주소가 짧다 (그때는 지난번 조건에 「이번 달」이 남아 있다) */
export function writePickParams(params: URLSearchParams, s: PickState, today: string): URLSearchParams {
  const n = new URLSearchParams(params), [f, t] = periodRange("month", today);
  const put = (k: string, v: string, skip: boolean) => { if (skip) n.delete(k); else n.set(k, v); };
  put("co", s.company, !s.company); put("br", s.branch, !s.branch);
  const same = s.from === f && s.to === t;
  put("from", s.from, same); put("to", s.to, same);
  return n;
}
export const PICK_PARAMS = ["co", "br", "from", "to"] as const;
/** 탭을 바꿀 때 주소에 남길 것: 조회 조건만 남기고 그 화면만의 값(계정·찾는 말 …)은 버린다 */
export function tabParams(prev: URLSearchParams, tab: string, firstTab: string, extra: Record<string, string | null | undefined> = {}): URLSearchParams {
  const n = new URLSearchParams();
  if (tab !== firstTab) n.set("tab", tab);
  for (const k of PICK_PARAMS) { const v = prev.get(k); if (v) n.set(k, v); }
  for (const [k, v] of Object.entries(extra)) if (v) n.set(k, v);
  return n;
}
