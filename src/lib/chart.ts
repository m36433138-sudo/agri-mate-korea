/**
 * 계정과목표: 전표 직접 입력·장부·재무제표가 함께 쓰는 계정 번호와 분류 (0164).
 * 전산이 만든 전표는 계정을 열쇠(sales_goods, exp:유류비 …)로, 손으로 친 전표는 「acc:번호」로 적는다. 장부는 둘을 번호로 바꿔 한 계정으로 모은다.
 * 번호와 이름은 흔히 쓰는 더존 기본 번호로 적어 둔 것이고, 우리 회사 표는 세무사에게 받아 맞춘다(그 전까지 「세무사 확인 전」).
 */
import type { AccountMap } from "./douzoneExport";
import { ALL_ACCOUNTS, glKey } from "./glAccounts";

export type AccClass = "asset" | "liability" | "equity" | "income" | "expense";
/** 재무제표의 묶음. 순서가 곧 표의 순서 */
export type AccGroup =
  | "당좌자산" | "재고자산" | "투자자산" | "유형자산" | "무형자산" | "기타비유동자산" | "유동부채" | "비유동부채"
  | "자본금" | "자본잉여금" | "자본조정" | "기타포괄손익" | "이익잉여금" | "매출액" | "매출원가" | "판매비와관리비" | "영업외수익" | "영업외비용" | "법인세등";
export type ChartAccount = { code: string; name: string; cls: AccClass; group: AccGroup; /** 우리가 더한 계정 */ custom?: boolean; /** 번호로 짐작한 분류 */ guess?: boolean };
/** gl_accounts 표의 한 줄 */
export type CustomAccount = { code: string; name: string; grp: AccGroup | null; is_active: boolean };

const RANGES: [number, number, AccClass, AccGroup][] = [
  [101, 145, "asset", "당좌자산"], [146, 175, "asset", "재고자산"], [176, 194, "asset", "투자자산"], [195, 217, "asset", "유형자산"], [218, 230, "asset", "무형자산"], [231, 250, "asset", "기타비유동자산"],
  [251, 290, "liability", "유동부채"], [291, 330, "liability", "비유동부채"], [331, 340, "equity", "자본금"], [341, 350, "equity", "자본잉여금"], [351, 380, "equity", "이익잉여금"], [381, 391, "equity", "자본조정"], [392, 399, "equity", "기타포괄손익"],
  [401, 430, "income", "매출액"], [451, 470, "expense", "매출원가"], [501, 800, "expense", "매출원가"], [801, 900, "expense", "판매비와관리비"], [901, 950, "income", "영업외수익"], [951, 997, "expense", "영업외비용"], [998, 999, "expense", "법인세등"],
];
export const ACC_GROUPS = [...new Set(RANGES.map((r) => r[3]))];
export const classOfGroup = (g: AccGroup): AccClass => RANGES.find((r) => r[3] === g)![2];
/** 번호가 어느 묶음인지. 모르는 번호는 null (화면이 묶음을 묻는다) */
export function groupOfCode(code: string): AccGroup | null {
  const n = Number(code.slice(0, 3));
  return RANGES.find((r) => n >= r[0] && n <= r[1])?.[3] ?? null;
}

const STANDARD = `101 현금|102 당좌예금|103 보통예금|105 정기예금|107 단기매매증권|108 외상매출금|109 대손충당금|110 받을어음|111 대손충당금|114 단기대여금|116 미수수익|120 미수금|131 선급금|133 선급비용|134 가지급금|135 부가세대급금|136 선납세금|138 전도금|141 현금과부족|146 상품|153 원재료|162 저장품
|176 장기성예금|178 매도가능증권|179 장기대여금|201 토지|202 건물|203 감가상각누계액|204 구축물|205 감가상각누계액|206 기계장치|207 감가상각누계액|208 차량운반구|209 감가상각누계액|210 공구와기구|211 감가상각누계액|212 비품|213 감가상각누계액|214 건설중인자산|218 영업권|219 특허권|227 소프트웨어|232 임차보증금
|251 외상매입금|252 지급어음|253 미지급금|254 예수금|255 부가세예수금|256 당좌차월|257 가수금|259 선수금|260 단기차입금|261 미지급세금|262 미지급비용|263 선수수익|264 유동성장기부채|293 장기차입금|294 임대보증금|295 퇴직급여충당부채
|331 자본금|338 인출금|341 주식발행초과금|351 이익준비금|375 이월이익잉여금|376 이월결손금
|401 상품매출|402 매출환입및에누리|403 매출할인|412 서비스매출|451 상품매출원가
|801 임원급여|802 직원급여|803 상여금|805 잡급|806 퇴직급여|811 복리후생비|812 여비교통비|813 접대비|814 통신비|815 수도광열비|816 전력비|817 세금과공과금|818 감가상각비|819 지급임차료|820 수선비|821 보험료|822 차량유지비|824 운반비|825 교육훈련비|826 도서인쇄비|829 사무용품비|830 소모품비|831 지급수수료|833 광고선전비|835 대손상각비|837 건물관리비|848 잡비
|901 이자수익|903 배당금수익|904 임대료|906 단기매매증권평가이익|907 외환차익|914 유형자산처분이익|917 자산수증이익|919 보험차익|930 잡이익|951 이자비용|952 외환차손|953 기부금|956 매출채권처분손실|960 잡손실|961 재고자산감모손실|970 유형자산처분손실|998 법인세비용|999 소득세비용`;
/** 번호 구간과 묶음이 다른 것. 통장 전표의 대출 이자(931)는 지출의 이자(951)와 번호가 달라 세무사 확인 전까지 둘 다 둔다 */
const GROUP_FIX: Record<string, AccGroup> = { "931": "영업외비용" };
const groupFor = (code: string): AccGroup | null => GROUP_FIX[code] ?? groupOfCode(code);
export const STANDARD_CHART: ChartAccount[] = STANDARD.split("|").map((s) => s.trim()).filter(Boolean).map((s) => {
  const code = s.slice(0, s.indexOf(" ")), group = groupFor(code)!;
  return { code, name: s.slice(code.length + 1), group, cls: classOfGroup(group) };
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
