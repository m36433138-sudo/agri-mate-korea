/** 근무 규칙: 날짜부터 새로 적고, 노무사에게 물어본 것은 표시를 끈다 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { addDaysIso, computeWorkMonth, hhmm, minText, readClock, RULE_ITEMS, type WorkRule } from "@/lib/workRules";
import { dayText } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { Chip, Field, Note, PayDialog, selectClass } from "./PayParts";
import { useCall, type WorkMonthSource } from "./payrollData";
import type { PersonMonth } from "./WorkClose";

export function WorkRulesDialog({ s, list, onClose }: { s: WorkMonthSource; list: PersonMonth[]; onClose: () => void }) {
  const cur = s.rules[s.rules.length - 1], closed = s.closing?.status === "확정";
  const [r, setR] = useState<WorkRule>(cur), [from, setFrom] = useState(cur.valid_from), call = useCall("save_work_rule");
  const [times, setTimes] = useState({ start: hhmm(cur.start_min), end: hhmm(cur.end_min) });
  const set = (p: Partial<WorkRule>) => setR({ ...r, ...p });
  // 17:30~18:00 을 일한 시간으로 보면 얼마나 달라지는지
  const what = useMemo(() => {
    if (cur.rest2_from == null) return null;
    const rules = s.rules.map((x) => ({ ...x, rest2_from: null, rest2_to: null }));
    const more = list.filter((x) => !x.p.skip).map(({ p }) => computeWorkMonth(p, s.from, s.to, rules, s.off_days).sums.ot_min - computeWorkMonth(p, s.from, s.to, s.rules, s.off_days).sums.ot_min).filter((n) => n > 0);
    return { people: more.length, min: more.reduce((a, b) => a + b, 0) };
  }, [s, list, cur]);
  const start = readClock(times.start), end = readClock(times.end), bad = [start == null || end == null || end <= start ? "출근·퇴근 시각을 확인해 주세요" : "", !from ? "언제부터인지 넣어 주세요" : ""].filter(Boolean);
  const save = () => call.mutate({ p: { ...r, id: from === cur.valid_from ? r.id : null, valid_from: from, start_min: start, end_min: end } }, { onSuccess: () => { toast.success("근무 규칙을 저장했어요"); onClose(); } });
  const mark = (key: string) => {
    const ask = r.unchecked.includes(key);
    return <button type="button" disabled={!s.can} onClick={() => set({ unchecked: ask ? r.unchecked.filter((k) => k !== key) : [...r.unchecked, key] })}>{ask ? <Chip tone="amber">노무사 확인 전</Chip> : <Chip tone="green">확인함</Chip>}</button>;
  };
  const row = (key: string, body: React.ReactNode) => { const it = RULE_ITEMS.find((x) => x.key === key)!; return (
    <li key={key} className="space-y-2 px-4 py-3.5"><div className="flex items-start justify-between gap-2"><p className="min-w-0 text-[15px] font-semibold [word-break:keep-all]">{it.title}</p>{mark(key)}</div><p className="text-[13px] leading-relaxed text-muted-foreground [word-break:keep-all]">{it.why}</p>{body}</li>); };
  const two = <T extends string | boolean>(v: T, opts: [NoInfer<T>, string][], on: (v: NoInfer<T>) => void) => <div className="grid grid-cols-2 gap-1 rounded-xl bg-foreground/[0.06] p-1">{opts.map(([x, t]) => <button key={t} type="button" disabled={!s.can} aria-pressed={v === x} onClick={() => on(x)} className={cn("min-h-10 rounded-lg px-2 text-sm", v === x ? "bg-card font-semibold shadow-sm" : "text-muted-foreground")}>{t}</button>)}</div>;
  return (
    <PayDialog title="근무 규칙" onClose={onClose} onSave={s.can ? save : undefined} saving={call.isPending} blocked={s.can ? bad : []}
      hint="처음 값은 지금 회사가 하는 방식이에요. 법에 맞는지 노무사에게 한 번 물어보고 「확인함」으로 바꿔 주세요.">
      {closed && <Note>이 달은 이미 확정했어요. 바꾸려면 아래 「언제부터」를 {dayText(addDaysIso(s.to, 1))} 이후로 적어 주세요.</Note>}
      <Field label="언제부터 쓰는 규칙" hint="날짜를 바꾸면 새 규칙이 하나 더 생기고, 앞 날짜는 옛 규칙 그대로예요."><Input type="date" value={from} disabled={!s.can} onChange={(e) => setFrom(e.target.value)} className="h-11 rounded-xl" /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="출근 시각"><Input type="time" value={times.start} disabled={!s.can} onChange={(e) => setTimes({ ...times, start: e.target.value })} className="h-11 rounded-xl" /></Field><Field label="퇴근 시각"><Input type="time" value={times.end} disabled={!s.can} onChange={(e) => setTimes({ ...times, end: e.target.value })} className="h-11 rounded-xl" /></Field></div>
      <ul className="divide-y rounded-2xl border">
        {row("rest2", <>{two(r.rest2_from != null, [[true, "쉬는 시간 (안 셈)"], [false, "일한 시간"]], (v) => set(v ? { rest2_from: 1050, rest2_to: 1080 } : { rest2_from: null, rest2_to: null }))}{what && what.min > 0 && <Note tone="warn">이 달에 일한 시간으로 보면 {what.people}명의 연장이 모두 {minText(what.min)} 늘어요.</Note>}</>)}
        {row("off", <>{two(r.off_kind, [["휴무일", "휴무일"], ["휴일", "휴일"]], (v) => set({ off_kind: v }))}{r.off_kind === "휴무일" && <label className="flex min-h-11 items-center justify-between gap-3 text-sm">토요일은 주 40시간이 안 돼도 모두 연장으로 셈<Switch checked={r.off_all_ot} disabled={!s.can} onCheckedChange={(v) => set({ off_all_ot: v })} /></label>}</>)}
        {row("early", two(r.count_early, [[true, "일한 시간"], [false, "안 셈"]], (v) => set({ count_early: v })))}
        {row("late", two(r.deduct_late, [[false, "기록만"], [true, "월급에서 뺌"]], (v) => set({ deduct_late: v })))}
        {row("period", two(r.period_kind, [["last_sunday", "마지막 일요일"], ["month_end", "달의 마지막 날"]], (v) => set({ period_kind: v })))}
        {row("hours", <p className="text-[13px] text-muted-foreground">사람마다 다를 수 있어서 급여의 「직원 조건」에서 넣어요. 처음 값은 209시간이에요.</p>)}
        {row("lunch", null)}
        {row("dawn", <select value={r.dawn_min} disabled={!s.can} onChange={(e) => set({ dawn_min: Number(e.target.value) })} className={selectClass}>{[240, 300, 360].map((m) => <option key={m} value={m}>새벽 {m / 60}시 전 도장은 전날 퇴근</option>)}</select>)}
      </ul>
    </PayDialog>
  );
}
