/**
 * 계정과목표: 전표 직접 입력·장부·재무제표가 함께 쓰는 계정 번호와 분류 (0164).
 * 전산이 만든 전표는 계정을 열쇠(sales_goods, exp:유류비 …)로, 손으로 친 전표는 「acc:번호」로 적는다. 장부는 둘을 번호로 바꿔 한 계정으로 모은다.
 * 번호와 이름은 흔히 쓰는 더존 기본 번호로 적어 둔 것이고, 우리 회사 표는 세무사에게 받아 맞춘다(그 전까지 「세무사 확인 전」).
 */
import type { AccountMap } from "./douzoneExport";
import { classOfGroup, groupFor, STANDARD_NAMES, type AccClass, type AccGroup } from "./chartBase";
import { ALL_ACCOUNTS, glKey } from "./glAccounts";

export { ACC_GROUPS, classOfGroup, groupOfCode, type AccClass, type AccGroup } from "./chartBase";

export type ChartAccount = { code: string; name: string; cls: AccClass; group: AccGroup; /** 우리가 더한 계정 */ custom?: boolean; /** 번호로 짐작한 분류 */ guess?: boolean };
/** gl_accounts 표의 한 줄 */
export type CustomAccount = { code: string; name: string; grp: AccGroup | null; is_active: boolean };
export const STANDARD_CHART: ChartAccount[] = STANDARD_NAMES.map(([code, name]) => {
  const group = groupFor(code)!;
  return { code, name, group, cls: classOfGroup(group) };
});

export type Chart = {
  list: ChartAccount[];
  byCode: Map<string, ChartAccount>;
  /** 전표 줄의 열쇠 → 계정 번호 */
  codeOf: (key: string) => string;
  accountOf: (key: string) => ChartAccount;
  /** 그 번호로 모이는 모든 열쇠 (장부를 부를 때 p.keys 로 보낸다) */
  keysOf: (code: string) => string[];
};
/** 표준 + 전산 계정(관리자가 바꾼 번호 반영) + 더한 계정 */
export function buildChart(map: AccountMap, custom: CustomAccount[] = []): Chart {
  const byCode = new Map(STANDARD_CHART.map((a) => [a.code, a]));
  const keys = new Map<string, string[]>();
  for (const a of ALL_ACCOUNTS) {
    const m = map[a.key] ?? { code: a.code, name: a.name };
    keys.set(m.code, [...(keys.get(m.code) ?? []), a.key]);
    if (!byCode.has(m.code)) {
      const g = groupFor(m.code), group: AccGroup = g ?? (a.pl === "sales" ? "매출액" : a.pl === "cogs" ? "매출원가" : a.pl === "other_in" ? "영업외수익" : a.pl === "other_out" ? "영업외비용" : a.pl ? "판매비와관리비" : "당좌자산");
      byCode.set(m.code, { code: m.code, name: m.name, group, cls: classOfGroup(group), guess: !g });
    }
  }
  for (const c of custom) {
    const group = c.grp ?? groupFor(c.code);
    if (group) byCode.set(c.code, { code: c.code, name: c.name, group, cls: classOfGroup(group), custom: true });
  }
  const codeOf = (key: string) => (key.startsWith("acc:") ? key.slice(4) : map[glKey(key)]?.code ?? "");
  const accountOf = (key: string): ChartAccount => {
    const code = codeOf(key);
    return byCode.get(code) ?? { code, name: code ? `${code} (표에 없음)` : key, group: groupFor(code) ?? "당좌자산", cls: classOfGroup(groupFor(code) ?? "당좌자산"), guess: true };
  };
  const off = new Set(custom.filter((c) => !c.is_active).map((c) => c.code));
  return { list: [...byCode.values()].filter((a) => !off.has(a.code)).sort((a, b) => a.code.localeCompare(b.code)), byCode, codeOf, accountOf, keysOf: (code) => [`acc:${code}`, ...(keys.get(code) ?? [])] };
}
/** 잔액이 차변에 남는 계정인지 (자산·비용). 누계액·충당금도 차변 기준으로 셈하고 빼기로 보인다 */
export const isDebit = (cls: AccClass) => cls === "asset" || cls === "expense";
/** 번호·이름·초성 아닌 글자로 찾기. 번호가 맞는 것 먼저 */
export function findAccounts(chart: Chart, q: string, max = 30): ChartAccount[] {
  const t = q.replace(/\s/g, "").toLowerCase();
  if (!t) return chart.list.slice(0, max);
  const at = (a: ChartAccount) => (a.code === t ? 0 : a.code.startsWith(t) ? 1 : a.name.toLowerCase().startsWith(t) ? 2 : a.name.toLowerCase().includes(t) ? 3 : 9);
  return chart.list.map((a) => ({ a, n: at(a) })).filter((x) => x.n < 9).sort((x, y) => x.n - y.n || x.a.code.localeCompare(y.a.code)).slice(0, max).map((x) => x.a);
}
