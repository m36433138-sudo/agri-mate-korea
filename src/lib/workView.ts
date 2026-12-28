/** 근태 화면에 보여 줄 말과 답의 모양 (순수 함수) */
import { todayKst } from "@/lib/kstDate";
import { addDaysIso, clockText, dowOf, minText, readClock, ruleOf, type WorkDay, type WorkDayRow, type WorkReport, type WorkRule, type WorkSource } from "@/lib/workRules";
import { holidayName } from "@/lib/krHolidays";
import { shiftMonth } from "@/lib/payroll";

export const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export type AnswerRow = { employee_id: string; date: string; kind: "time" | "absent" | "off" | "leave"; in: number | null; out: number | null; lunch: boolean; leave_kind: string | null; note: string | null };

/** 처음 열 달: 아직 확정하지 않은 가장 이른 지난달, 다 했으면 이번 달 */
export function defaultWorkMonth(list: { month: string; status: string }[] | undefined, today = todayKst()): string {
  const now = today.slice(0, 7), prev = shiftMonth(now, -1);
  return list?.some((x) => x.month === prev && x.status === "확정") ? now : prev;
}
export const timesText = (i: number | null, o: number | null) => (i == null || o == null ? "" : `${clockText(i)} ~ ${clockText(o)}`);
/** 도장이 빠진 평일을 정해진 시각으로: 찍힌 쪽은 그대로 두고 빠진 쪽만 채운다 */
export function normalAnswer(employee: string, d: WorkDay, rules: WorkRule[]): AnswerRow {
  const r = ruleOf(rules, d.work_date);
  return { employee_id: employee, date: d.work_date, kind: "time", in: d.in_min ?? r.start_min, out: d.out_min ?? r.end_min, lunch: true, leave_kind: null, note: d.stamps.length ? "빠진 도장은 평소 시각으로" : "도장 없음, 평소대로" };
}
/** 하루를 한 줄로 */
export function dayLine(d: WorkDayRow & { holiday?: string | null }): string {
  const more = [d.ot_min + d.week_ot_min + d.off_ot_min && `연장 ${minText(d.ot_min + d.week_ot_min + d.off_ot_min)}`, d.night_min && `야간 ${minText(d.night_min)}`, d.hol_min + d.hol_over_min && `휴일 ${minText(d.hol_min + d.hol_over_min)}`, d.absent_min && `빠진 시간 ${minText(d.absent_min)}`].filter(Boolean).join(" · ");
  const t = timesText(d.in_min, d.out_min), rest = d.holiday ?? (d.day_kind === "근무일" ? "" : d.day_kind === "휴무일" ? "쉬는 날" : d.day_kind);
  const what = t ? [d.leave_kind, t].filter(Boolean).join(" · ") : d.leave_kind ?? (d.absent_min ? "결근" : d.day_kind === "근무일" ? (d.paid_off_min ? d.note ?? "회사가 쉰 날" : "기록 없음") : rest);
  return [t && rest && d.day_kind !== "근무일" ? rest : null, what, more].filter(Boolean).join(" · ");
}
/** 시각 칸 두 개 → 분. 퇴근이 출근보다 이르면 다음 날로 본다 */
export function readTimes(i: string, o: string, nextDay: boolean): { in: number; out: number } | null {
  const a = readClock(i), b = readClock(o);
  if (a == null || b == null) return null;
  const out = nextDay ? b + 1440 : b;
  return out > a && out <= 2160 ? { in: a, out } : null;
}
export type MyDay = { date: string; dow: number; holiday: string | null; text: string; /** 비었거나 도장이 하나라 살펴볼 날 */ look: boolean; leave: string | null; report: WorkReport | null };
/** 본인 화면의 하루하루. 확정 전에는 찍힌 시각만, 확정한 달은 셈한 결과를 보여 준다 (규칙과 금액은 보내지 않는다) */
export function myDays(w: Pick<WorkSource, "stamps" | "fixes" | "answers" | "leaves"> & { from: string; to: string; today: string; join: string | null; reports: WorkReport[]; days: WorkDayRow[] }): MyDay[] {
  const out: MyDay[] = [];
  for (let d = w.from; d <= w.to && d <= w.today; d = addDaysIso(d, 1)) {
    if (w.join && d < w.join) continue;
    const dow = dowOf(d), holiday = holidayName(d), work = dow !== 0 && dow !== 6 && !holiday, done = w.days.find((x) => x.work_date === d), fix = w.fixes[d], a = w.answers[d], st = w.stamps[d] ?? [];
    const leave = w.leaves.find((l) => l.from <= d && d <= l.to && l.status === "승인")?.kind ?? null, report = w.reports.filter((r) => r.date === d).at(-1) ?? null;
    const text = done ? dayLine({ ...done, holiday }) : a ? (a.kind === "time" ? timesText(a.in, a.out) : a.kind === "absent" ? "결근" : a.kind === "leave" ? leave ?? "휴가" : "쉰 날") : fix ? `${fix.in} ~ ${fix.out}`
      : st.length > 1 ? `${st[0]} ~ ${st[st.length - 1]}` : st.length === 1 ? `${st[0]} 하나만 찍힘` : leave ? leave : work ? "도장 없음" : holiday ?? (dow === 0 ? "일요일" : "토요일");
    out.push({ date: d, dow, holiday, leave, report, look: !done && !a && !fix && !leave && report?.status !== "보냄" && ((work && st.length < 2) || st.length === 1), text });
  }
  return out;
}
