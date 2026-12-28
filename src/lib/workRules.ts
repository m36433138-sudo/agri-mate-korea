/**
 * 근태 확정 계산: 지문 도장·고친 시각·휴가·공휴일로 하루하루를 법 기준 시간으로 나눈다 (근로기준법 50·55·56조).
 *
 * - 휴일(주휴일·공휴일·노동절): 8시간까지 hol, 넘은 시간 hol_over
 * - 그 밖의 날: 하루 8시간 초과 ot, 주(월~일) 40시간 초과 중 하루 초과로 안 센 것 week_ot, 휴무일(토) 근무는 규칙에 따라 off_ot
 * - 야간(22:00~06:00)은 연장·휴일과 겹쳐도 따로 센다
 * - 유급휴가·쉰 공휴일은 월급에 이미 들어 있어 일한 시간(real)에 넣지 않는다 (주 52시간에도 안 센다)
 *
 * 서버(confirm_work_month, 0145)가 같은 관계식을 다시 맞춰 본다. 식을 바꾸면 둘을 같이 고친다.
 * 지금 회사가 쓰던 방식(주 40시간 초과만)은 fingerprintAttendance.ts 그대로 불러 옆에 나란히 보여 준다.
 */
import { computeWeeks, weekMonth, type FpFix } from "@/lib/fingerprintAttendance";
import { holidayName } from "@/lib/krHolidays";

export const WORK_ENGINE = "1";

export type WorkRule = {
  id?: string; valid_from: string; start_min: number; end_min: number; lunch_from: number; lunch_to: number; rest2_from: number | null; rest2_to: number | null;
  off_dow: number; off_kind: "휴무일" | "휴일"; off_all_ot: boolean; count_early: boolean; dawn_min: number; deduct_late: boolean; unpaid_leaves: string[];
  period_kind: "last_sunday" | "month_end"; monthly_hours: number; unchecked: string[];
};
export type WorkAnswer = { kind: "time" | "absent" | "off" | "leave"; in: number | null; out: number | null; lunch: boolean; note: string | null; by: string | null; at: string };
export type WorkLeave = { id: string; kind: string; from: string; to: string; status: string };
export type WorkReport = { id: string; date: string; in: number | null; out: number | null; message: string; status: "보냄" | "고쳤어요" | "그대로예요"; note: string | null };
export type WorkSource = {
  until: string | null; stamps: Record<string, string[]>; fixes: Record<string, { in: string; out: string; note: string | null; at: string }>;
  answers: Record<string, WorkAnswer>; leaves: WorkLeave[];
};
export type OffDay = { date: string; title: string; branch: string | null };
export type DayKindName = "근무일" | "휴무일" | "주휴일" | "공휴일" | "노동절" | "휴일";
export type DaySource = "지문" | "고침" | "답" | "휴가" | "없음";
/** 서버에 보내는 한 줄 (work_day_results 와 같은 이름) */
export type WorkDayRow = {
  work_date: string; day_kind: DayKindName; source: DaySource; in_min: number | null; out_min: number | null; leave_kind: string | null;
  real_min: number; paid_off_min: number; ot_min: number; week_ot_min: number; off_ot_min: number; night_min: number; hol_min: number; hol_over_min: number;
  /** 반차를 쓴 날 정해진 시간 밖에서 더 일한 시간: 하루 8시간이 안 돼 가산은 없지만 1배는 줘야 한다 */ extra_min: number;
  short_min: number; absent_min: number; note: string | null;
};
export type WorkDay = WorkDayRow & { stamps: string[]; holiday: string | null; /** 사람이 확인해야 하는 이유 (null = 문제 없음) */ check: string | null; checkKind: CheckKind | null };
export type CheckKind = "report" | "later" | "single" | "none" | "dawn" | "long" | "leave" | "offstamp" | "pending";
export type WorkSums = {
  work_days: number; real_min: number; paid_off_min: number; ot_min: number; night_min: number; hol_min: number; hol_over_min: number; extra_min: number; short_min: number; absent_min: number;
};
export type WorkMonth = { days: WorkDay[]; sums: WorkSums; legacyOt: number; over52: { from: string; to: string; real: number }[]; open: WorkDay[] };

const DAY = 1440;
export const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const dowOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const mondayOfIso = (iso: string) => addDaysIso(iso, -((dowOf(iso) + 6) % 7));
const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
const lap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
/** 1480 → "다음 날 00:40" */
export function clockText(min: number | null | undefined): string {
  if (min == null) return "";
  const t = min % DAY;
  return `${min >= DAY ? "다음 날 " : ""}${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}
/** 150 → "2시간 30분", 0 → "0분" */
export function minText(min: number): string {
  const h = Math.floor(Math.abs(min) / 60), m = Math.abs(min) % 60;
  return `${min < 0 ? "−" : ""}${h ? `${h}시간` : ""}${h && m ? " " : ""}${m || !h ? `${m}분` : ""}`;
}
export const ruleOf = (rules: WorkRule[], date: string): WorkRule => {
  let hit = rules[0];
  for (const r of rules) if (r.valid_from <= date) hit = r;
  return hit;
};
export function workDayKind(date: string, rule: WorkRule): { kind: DayKindName; holiday: string | null } {
  const holiday = holidayName(date), dow = dowOf(date);
  if (holiday && /^(노동절|근로자의 날)$/.test(holiday)) return { kind: "노동절", holiday };
  if (holiday) return { kind: "공휴일", holiday };
  if (dow === 0) return { kind: "주휴일", holiday: null };
  if (dow === rule.off_dow) return { kind: rule.off_kind === "휴일" ? "휴일" : "휴무일", holiday: null };
  return { kind: "근무일", holiday: null };
}
export const isHolidayKind = (k: DayKindName) => k === "주휴일" || k === "공휴일" || k === "노동절" || k === "휴일";
const HALF = /반차/;
export const leaveMinutes = (kind: string) => (HALF.test(kind) ? 240 : 480);

/** 출근~퇴근 사이에서 쉬는 시간을 뺀 실제 시간과, 그중 22:00~06:00 */
export function realMinutes(inMin: number, outMin: number, rule: WorkRule, workday: boolean, lunch: boolean): { real: number; night: number } {
  const from = workday && !rule.count_early ? Math.max(inMin, Math.min(rule.start_min, outMin)) : inMin;
  const rests: [number, number][] = [];
  if (lunch) rests.push([rule.lunch_from, rule.lunch_to]);
  // 17:30~18:00 쉬는 시간은 평일에만 (지금 회사가 하는 방식: 쉬는 날 근무는 점심만 뺀다)
  if (workday && rule.rest2_from != null && rule.rest2_to != null) rests.push([rule.rest2_from, rule.rest2_to]);
  let real = outMin - from, night = 0;
  for (const [a, b] of [[0, 360], [1320, 1800]] as const) night += lap(from, outMin, a, b);
  for (const [a, b] of rests) {
    real -= lap(from, outMin, a, b);
    for (const [c, d] of [[0, 360], [1320, 1800]] as const) night -= lap(Math.max(from, a), Math.min(outMin, b), c, d);
  }
  return { real: Math.max(0, Math.min(DAY, real)), night: Math.max(0, night) };
}

type Raw = { date: string; kind: DayKindName; holiday: string | null; rule: WorkRule; row: WorkDay };
const EMPTY = { real_min: 0, paid_off_min: 0, ot_min: 0, week_ot_min: 0, off_ot_min: 0, night_min: 0, hol_min: 0, hol_over_min: 0, extra_min: 0, short_min: 0, absent_min: 0 };

/** 도장을 그날 것과 전날 퇴근으로 나눈다. 새벽(규칙 시각 전) 도장은 전날 도장이 있으면 전날 퇴근으로 본다 */
function splitDawn(src: WorkSource, rules: WorkRule[], from: string, to: string) {
  const own = new Map<string, number[]>(), over = new Map<string, number>(), lone = new Set<string>();
  for (let d = from; d <= to; d = addDaysIso(d, 1)) own.set(d, (src.stamps[d] ?? []).map(toMin).sort((a, b) => a - b));
  for (let d = from; d <= to; d = addDaysIso(d, 1)) {
    const dawnMin = ruleOf(rules, d).dawn_min, list = own.get(d)!;
    const dawn = list.filter((m) => m < dawnMin);
    if (!dawn.length) continue;
    const prev = addDaysIso(d, -1), a = src.answers[prev];
    const prevIn = (own.get(prev) ?? []).length > 0 || !!src.fixes[prev] || a?.kind === "time";
    if (a?.kind === "time" && (a.out ?? 0) < DAY) { lone.add(d); continue; }
    if (!prevIn) { lone.add(d); continue; }
    over.set(prev, DAY + dawn[dawn.length - 1]);
    own.set(d, list.filter((m) => m >= dawnMin));
  }
  return { own, over, lone };
}

/** 한 사람의 하루. from~to 는 주 단위로 넉넉히 받는다 */
function oneDay(date: string, src: WorkSource, rules: WorkRule[], dawn: ReturnType<typeof splitDawn>, offDay: OffDay | undefined, report: WorkReport | undefined): Raw {
  const rule = ruleOf(rules, date), { kind, holiday } = workDayKind(date, rule), workday = kind === "근무일";
  const stamps = src.stamps[date] ?? [];
  const leaves = src.leaves.filter((l) => l.from <= date && date <= l.to);
  const leave = workday ? leaves.find((l) => l.status === "승인") : undefined, pending = workday ? leaves.find((l) => l.status === "신청") : undefined;
  const full = !!leave && !HALF.test(leave.kind);
  const answer = src.answers[date], fix = src.fixes[date];
  const useFix = !!fix && (!answer || Date.parse(fix.at) > Date.parse(answer.at));
  let inM: number | null = null, outM: number | null = null, source: DaySource = "없음", check: string | null = null, checkKind: CheckKind | null = null, note: string | null = null, lunch = true;
  let absent = false, companyOff = false;
  const ask = (k: CheckKind, why: string) => { if (!check) { check = why; checkKind = k; } };

  if (useFix) { inM = toMin(fix.in); outM = toMin(fix.out); source = "고침"; note = fix.note; }
  else if (answer) {
    source = "답"; note = answer.note; lunch = answer.lunch;
    if (answer.kind === "time") { inM = answer.in; outM = answer.out; }
    else if (answer.kind === "absent") absent = workday;
    else if (answer.kind === "off") companyOff = workday && !leave;
  } else {
    const t = dawn.own.get(date) ?? [], late = dawn.over.get(date) ?? null;
    const single = late == null && (t.length === 1 || (t.length > 1 && t[t.length - 1] - t[0] < 10));
    if (full && (t.length || late != null)) { source = "휴가"; ask("leave", `${leave!.kind}인데 도장이 있어요`); }
    else if (t.length && !single) { inM = t[0]; outM = late ?? t[t.length - 1]; source = "지문"; if (late != null) ask("dawn", `다음 날 ${clockText(late - DAY)} 도장을 이 날 퇴근으로 봤어요`); }
    else if (t.length) {
      source = "지문";
      if (!workday) ask("single", "쉬는 날 도장이 하나뿐이라 몇 시간 일했는지 몰라요");
      else if (t[0] < 720) { inM = t[0]; outM = Math.max(rule.end_min, t[0] + 1); ask("single", "퇴근 도장이 없어요"); }
      else { inM = Math.min(rule.start_min, t[0] - 1); outM = t[0]; ask("single", "출근 도장이 없어요"); }
      if (dawn.lone.has(date)) { inM = null; outM = null; ask("dawn", `새벽 ${stamps[0]} 도장이 누구 날인지 몰라요`); }
    } else if (leave) source = "휴가";
    else if (workday && offDay) { companyOff = true; note = offDay.title; }
    else if (src.until != null && date > src.until) ask("later", "지문 기록을 아직 안 올렸어요");
    else if (workday) ask(pending ? "pending" : "none", pending ? `${pending.kind} 신청이 아직 승인 전이에요` : "도장도 휴가도 없어요");
    if (dawn.lone.has(date) && t.length && !single) ask("dawn", `새벽 ${stamps[0]} 도장이 있어요`);
    if (pending) ask("pending", `${pending.kind} 신청이 아직 승인 전이에요`);
  }

  const row: WorkDay = { ...EMPTY, work_date: date, day_kind: kind, source, in_min: inM, out_min: outM, leave_kind: leave?.kind ?? null, note, stamps, holiday, check: null, checkKind: null };
  if (inM != null && outM != null) {
    const r = realMinutes(inM, outM, rule, workday, lunch);
    row.real_min = r.real; row.night_min = Math.min(r.night, r.real);
  }
  if (isHolidayKind(kind)) { row.hol_min = Math.min(row.real_min, 480); row.hol_over_min = Math.max(row.real_min - 480, 0); }
  else row.ot_min = Math.max(row.real_min - 480, 0);
  if (workday) {
    const done = Math.min(row.real_min, 480), unpaid = !!leave && rule.unpaid_leaves.includes(leave.kind), off = leave ? leaveMinutes(leave.kind) : companyOff ? 480 : 0;
    // 하루짜리 휴가인데 일했다고 답했으면 일한 만큼은 휴가가 아니다. 반차는 4시간 그대로
    if (leave && !unpaid) row.paid_off_min = full ? 480 - done : off;
    else if (companyOff) row.paid_off_min = 480;
    if (absent) row.absent_min = 480 - row.paid_off_min;
    else if (unpaid) row.absent_min = Math.max(0, Math.min(off, 480 - done));
    if (leave && !full && !unpaid && inM != null && outM != null) {
      const inside = realMinutes(Math.max(inM, rule.start_min), Math.max(Math.min(outM, rule.end_min), Math.max(inM, rule.start_min)), rule, true, lunch).real;
      row.extra_min = Math.max(0, Math.min(done + off - 480, row.real_min - inside));
    }
    // 반차는 오전 3시간 30분 / 오후 4시간 30분으로 나뉘는 일이 많아 30분 모자란 것은 지각·조퇴로 보지 않는다
    const gap = Math.max(0, 480 - done - row.paid_off_min - row.absent_min), short = leave && !full && gap <= 30 ? 0 : gap;
    row.short_min = short;
    if (rule.deduct_late) row.absent_min = Math.min(480, row.absent_min + short);
  }
  if (!answer && !useFix && workday && row.ot_min >= 240) ask("long", `연장이 ${minText(row.ot_min)}이에요`);
  if (report) { check = null; ask("report", `본인이 알렸어요: ${report.message}`); }
  row.check = check; row.checkKind = checkKind;
  return { date, kind, holiday, rule, row };
}

export const sumDays = (days: WorkDayRow[]): WorkSums => days.reduce((s, d) => ({
  work_days: s.work_days + (d.real_min > 0 ? 1 : 0), real_min: s.real_min + d.real_min, paid_off_min: s.paid_off_min + d.paid_off_min, ot_min: s.ot_min + d.ot_min + d.week_ot_min + d.off_ot_min,
  night_min: s.night_min + d.night_min, hol_min: s.hol_min + d.hol_min, hol_over_min: s.hol_over_min + d.hol_over_min, extra_min: s.extra_min + d.extra_min, short_min: s.short_min + d.short_min, absent_min: s.absent_min + d.absent_min,
}), { work_days: 0, real_min: 0, paid_off_min: 0, ot_min: 0, night_min: 0, hol_min: 0, hol_over_min: 0, extra_min: 0, short_min: 0, absent_min: 0 });

/** 가산율을 곱한 배수: 통상시급의 몇 시간 치를 더 줘야 하는지 */
export const payHours = (s: Pick<WorkSums, "ot_min" | "night_min" | "hol_min" | "hol_over_min" | "extra_min">) => (s.extra_min + s.ot_min * 1.5 + s.hol_min * 1.5 + s.hol_over_min * 2 + s.night_min * 0.5) / 60;

export type PersonInput = WorkSource & { join: string | null; resigned: string | null; branch: string | null; reports: WorkReport[] };

/** 한 사람의 한 달 */
export function computeWorkMonth(p: PersonInput, from: string, to: string, rules: WorkRule[], offDays: OffDay[] = []): WorkMonth {
  const lo = mondayOfIso(from), hi = addDaysIso(mondayOfIso(to), 6);
  const dawn = splitDawn(p, rules, lo, hi);
  const inJob = (d: string) => (!p.join || d >= p.join) && (!p.resigned || d <= p.resigned);
  const all: Raw[] = [];
  for (let d = lo; d <= hi; d = addDaysIso(d, 1)) {
    if (!inJob(d)) continue;
    const off = offDays.find((o) => o.date === d && (!o.branch || o.branch === p.branch));
    all.push(oneDay(d, p, rules, dawn, off, p.reports.find((r) => r.date === d && r.status === "보냄")));
  }
  // 주 40시간: 월요일부터 쌓아 가며 넘은 만큼만 그날 것으로 (달이 주 중간에 바뀌어도 두 번 세지 않는다)
  const over52: WorkMonth["over52"] = [];
  for (let mon = lo; mon <= hi; mon = addDaysIso(mon, 7)) {
    const week = all.filter((x) => x.date >= mon && x.date <= addDaysIso(mon, 6));
    let cum = 0, real = 0;
    for (const x of week) {
      real += x.row.real_min;
      if (isHolidayKind(x.kind)) continue;
      const reg = Math.min(x.row.real_min, 480), before = Math.max(cum - 2400, 0);
      cum += reg;
      x.row.week_ot_min = Math.max(cum - 2400, 0) - before;
      if (x.kind === "휴무일" && x.rule.off_all_ot) x.row.off_ot_min = reg - x.row.week_ot_min;
    }
    const sun = addDaysIso(mon, 6);
    if (real > 52 * 60 && sun >= from && sun <= to) over52.push({ from: mon, to: sun, real });
  }
  const days = all.filter((x) => x.date >= from && x.date <= to).map((x) => x.row);
  return { days, sums: sumDays(days), legacyOt: legacyOvertime(p, all.map((x) => x.row), from, to), over52, open: days.filter((d) => d.check) };
}

/** 지금까지 회사가 쓰던 방식(「지문 근태」: 평일 도장 없으면 8시간, 주 40시간 초과만)의 연장 */
export function legacyOvertime(p: WorkSource, rows: WorkDay[], from: string, to: string): number {
  const days = new Map(Object.entries(p.stamps));
  const fixes = new Map<string, FpFix>();
  for (const r of rows) {
    if ((r.source === "답" || r.source === "고침") && r.in_min != null && r.out_min != null) fixes.set(r.work_date, { in_at: hhmm(r.in_min), out_at: hhmm(Math.min(r.out_min, DAY - 1)) });
    else if (r.source === "답" && r.day_kind !== "근무일") days.set(r.work_date, []);
  }
  const month = to.slice(0, 7);
  return computeWeeks(days, from, to, undefined, { from, to }, undefined, fixes).filter((w) => weekMonth(w) === month && w.monday <= to).reduce((s, w) => s + w.overtime, 0);
}
export const hhmm = (min: number) => `${String(Math.floor((min % DAY) / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
/** "8:5", "0830", "08:30" → 분. 못 읽으면 null */
export function readClock(s: string): number | null {
  const m = s.trim().match(/^(\d{1,2}):?([0-5]\d)$/);
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[1]) <= 23 ? v : null;
}

/** 확정할 때 서버에 보내는 모양 */
export const toRows = (days: WorkDay[]): WorkDayRow[] => days.map(({ stamps: _s, holiday: _h, check: _c, checkKind: _k, ...r }) => r);

/** 규칙 이름과 아직 노무사에게 안 물어본 표시 */
export const RULE_ITEMS: { key: string; title: string; why: string }[] = [
  { key: "off", title: "토요일이 쉬는 날(휴무일)인지 휴일인지", why: "휴무일이면 일한 시간이 연장(1.5배), 휴일이면 8시간 넘은 시간이 2배예요." },
  { key: "rest2", title: "17:30~18:00 을 쉬는 시간으로 볼지", why: "쉬는 시간으로 정해져 있고 정말 쉬었을 때만 뺄 수 있어요. 일했으면 날마다 30분이 빠져요." },
  { key: "lunch", title: "점심 1시간을 늘 뺄지", why: "못 쉬고 일한 날은 빼면 안 돼요. 날마다 「점심 못 쉼」으로 고칠 수 있어요." },
  { key: "early", title: "08:30 전에 온 시간", why: "회사가 시켜서 일찍 왔으면 일한 시간이에요." },
  { key: "dawn", title: "자정을 넘긴 퇴근", why: "새벽 도장은 전날 퇴근으로 보고 날마다 확인을 받아요." },
  { key: "late", title: "지각·조퇴를 월급에서 뺄지", why: "처음에는 기록만 해요. 빼려면 취업규칙에 근거가 있어야 해요." },
  { key: "period", title: "한 달을 끊는 날", why: "지금은 매달 마지막 일요일에 끊어요. 규정과 명세서에 적으면 돼요." },
  { key: "hours", title: "한 달 기준 시간 209시간", why: "통상시급은 월급 ÷ 이 시간이에요. 토요일이 유급이면 달라져요." },
];
