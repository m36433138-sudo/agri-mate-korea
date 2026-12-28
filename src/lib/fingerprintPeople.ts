/** 지문 기록 줄(사람·지점·날짜)을 사람별 한 달 연장으로 묶는다: 인사관리 「지문 근태」와 「초과근무 현황」이 같이 쓴다 */
import { DEFAULT_FP_RULES, DOW, computeWeeks, hasAnyStamp, type FpDay, type FpFix, type FpRules, type FpWeek } from "./fingerprintAttendance";

export type FpRow = { employee_name: string; branch: string; work_date: string; stamps: string[] };
export type FpFixRow = FpFix & { employee_name: string; work_date: string };
export type FpPersonMonth = {
  name: string; branches: string[]; days: Map<string, string[]>;
  /** 이 기간에 도장을 한 번이라도 찍었는지 */ stamped: boolean;
  /** 이 기간에서 이 사람 기록이 올라온 마지막 날 */ until: string | null;
  weeks: FpWeek[]; total: number; overtime: number; evening: number;
  /** 도장이 하나뿐이라 확인할 날 · 관리자가 고친 날 */ checks: number; fixed: number;
};

export const shiftMonth = (ym: string, n: number) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
export const dowOf = (iso: string) => DOW[new Date(`${iso}T00:00:00Z`).getUTCDay()];
/** 도장이 하나뿐이라 한쪽을 기본 시각으로 채운 날 (고치기 전) */
export const needsCheck = (d: FpDay) => !d.fixed && !d.later && d.stamps.length > 0 && d.defaulted.length > 0;

// 규칙이 바뀌어(08:30 전 출근도 침) 예전에 저장한 스위치는 버리고 새로 시작했다
export const FP_RULES_KEY = "hr.fingerprint.rules.v2";
/** 관리자가 「지문 근태」에서 고른 계산 방식 (이 기기에만 저장된다) */
export function loadFpRules(): FpRules {
  try { return { ...DEFAULT_FP_RULES, ...JSON.parse(localStorage.getItem(FP_RULES_KEY) ?? "{}") }; } catch { return DEFAULT_FP_RULES; }
}

export function groupFixes(rows: FpFixRow[]): Map<string, Map<string, FpFix>> {
  const m = new Map<string, Map<string, FpFix>>();
  for (const f of rows) {
    const p = m.get(f.employee_name) ?? new Map<string, FpFix>();
    p.set(f.work_date, { in_at: f.in_at, out_at: f.out_at, note: f.note });
    m.set(f.employee_name, p);
  }
  return m;
}

/** 두 지점 기계에서 찍은 도장은 날짜마다 합친다. 마지막으로 올린 날 뒤는 아직 모르는 날이라 8시간으로 채우지 않는다 */
export function buildFpPeople(
  rows: FpRow[], fixes: Map<string, Map<string, FpFix>>, range: { from: string; to: string }, rules: FpRules = DEFAULT_FP_RULES, branch?: string,
): FpPersonMonth[] {
  const map = new Map<string, { branches: Set<string>; days: Map<string, string[]> }>();
  for (const r of rows) {
    if (branch && r.branch !== branch) continue;
    const p = map.get(r.employee_name) ?? { branches: new Set<string>(), days: new Map<string, string[]>() };
    p.branches.add(r.branch);
    p.days.set(r.work_date, [...new Set([...(p.days.get(r.work_date) ?? []), ...(r.stamps ?? [])])].sort());
    map.set(r.employee_name, p);
  }
  return [...map.entries()].map(([name, p]) => {
    const until = [...p.days.keys()].sort().pop();
    const weeks = computeWeeks(p.days, range.from, range.to, rules, undefined, until, fixes.get(name));
    const all = weeks.flatMap((w) => w.days);
    return {
      name, branches: [...p.branches].sort(), days: p.days, stamped: hasAnyStamp(p.days), until: until ?? null, weeks,
      total: weeks.reduce((s, w) => s + w.total, 0), overtime: weeks.reduce((s, w) => s + w.overtime, 0), evening: weeks.reduce((s, w) => s + w.evening, 0),
      checks: all.filter(needsCheck).length, fixed: all.filter((d) => d.fixed).length,
    };
  }).sort((a, b) => a.branches.join().localeCompare(b.branches.join()) || a.name.localeCompare(b.name));
}
