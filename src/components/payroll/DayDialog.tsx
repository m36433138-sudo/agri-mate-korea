/** 하루를 답하는 창: 일했어요(시각) · 휴가 · 결근 · 회사가 쉰 날 */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { LEAVE_KINDS } from "@/lib/hr";
import { dayText } from "@/lib/payroll";
import { DOW, readTimes, timesText, type AnswerRow } from "@/lib/workView";
import { dowOf, hhmm, minText, realMinutes, ruleOf, type WorkDay } from "@/lib/workRules";
import { cn } from "@/lib/utils";
import { Field, Note, PayDialog, selectClass } from "./PayParts";
import { pushTo, useCall, type WorkMonthSource, type WorkPerson } from "./payrollData";

export function DayDialog({ s, p, d, onClose }: { s: WorkMonthSource; p: WorkPerson; d: WorkDay; onClose: () => void }) {
  const rule = ruleOf(s.rules, d.work_date), old = p.answers[d.work_date], report = p.reports.find((r) => r.date === d.work_date && r.status === "보냄");
  const workday = d.day_kind === "근무일", leave = p.leaves.find((l) => l.from <= d.work_date && d.work_date <= l.to && l.status !== "반려" && l.status !== "취소");
  const first = report?.in != null && report.out != null ? { in: report.in, out: report.out } : { in: d.in_min ?? rule.start_min, out: d.out_min ?? Math.max(rule.end_min, (d.in_min ?? 0) + 1) };
  const [kind, setKind] = useState<AnswerRow["kind"]>(old?.kind ?? (d.checkKind === "leave" ? "off" : !workday && !d.real_min && !report ? "off" : "time"));
  const [i, setI] = useState(hhmm(first.in)), [o, setO] = useState(hhmm(first.out)), [next, setNext] = useState(first.out >= 1440), [lunch, setLunch] = useState(old?.lunch ?? true);
  const [leaveKind, setLeaveKind] = useState<string>("연차"), [note, setNote] = useState(old?.note ?? "");
  const save = useCall<number>("save_work_answers"), clear = useCall("clear_work_answer"), reply = useCall<string>("answer_work_report");
  const t = readTimes(i, o, next), r = t && realMinutes(t.in, t.out, rule, workday, lunch);
  const bad = kind === "time" && !t ? ["출근과 퇴근 시각을 확인해 주세요. 자정을 넘겼으면 「다음 날 퇴근」을 켜 주세요"] : [];
  const tell = (id: string, fixed: boolean) => reply.mutate({ p_id: id, p_fixed: fixed, p_note: note.trim() || null }, { onSuccess: (name) => { void pushTo([name], "알려 준 근태에 답이 왔어요", `${dayText(d.work_date)} 근태를 확인했어요`, "/my-pay?tab=work", `work-${id}`); toast.success("본인에게 답을 보냈어요"); onClose(); } });
  const submit = () => {
    const row: AnswerRow = { employee_id: p.id, date: d.work_date, kind, in: kind === "time" ? t!.in : null, out: kind === "time" ? t!.out : null, lunch, leave_kind: kind === "leave" ? leaveKind : null, note: note.trim() || null };
    save.mutate({ p: [row] }, { onSuccess: () => { if (report) tell(report.id, true); else { toast.success(`${dayText(d.work_date)}을 답했어요`); onClose(); } } });
  };
  const choices: { v: AnswerRow["kind"]; t: string }[] = workday
    ? [{ v: "time", t: "일했어요" }, ...(leave ? [{ v: "off" as const, t: `${leave.kind} 맞아요` }] : [{ v: "leave" as const, t: "휴가예요" }]), { v: "absent", t: "결근이에요" }, ...(leave ? [] : [{ v: "off" as const, t: "회사가 쉰 날" }])]
    : [{ v: "time", t: "일했어요" }, { v: "off", t: "일 안 했어요" }];
  return (
    <PayDialog title={`${p.name} · ${dayText(d.work_date)} ${DOW[dowOf(d.work_date)]}`} onClose={onClose} onSave={s.can ? submit : undefined} saving={save.isPending || reply.isPending} blocked={s.can ? bad : []} saveLabel={report ? "고치고 답하기" : "저장"}>
      {report ? <Note tone="info"><b>본인이 알렸어요</b><br />{report.message}{report.in != null && report.out != null && <><br /><span className="tabular-nums">{timesText(report.in, report.out)}</span></>}</Note> : d.check && <Note tone="warn">{d.check}</Note>}
      <p className="text-sm text-muted-foreground">도장 {d.stamps.length ? <b className="tabular-nums text-foreground">{d.stamps.join(" · ")}</b> : "없음"}{d.holiday && ` · ${d.holiday}`}{old && ` · ${old.by ?? ""} 답함`}</p>
      <div className="grid grid-cols-2 gap-2">{choices.map((c) => <button key={c.v + c.t} type="button" aria-pressed={kind === c.v} onClick={() => setKind(c.v)} className={cn("min-h-12 rounded-2xl border px-3 text-[15px] font-semibold", kind === c.v && "border-primary bg-primary/[0.08] text-primary")}>{c.t}</button>)}</div>
      {kind === "time" && (
        <div className="space-y-3 rounded-2xl border p-4">
          <div className="grid grid-cols-2 gap-3"><Field label="출근"><Input type="time" value={i} onChange={(e) => setI(e.target.value)} className="h-12 rounded-xl text-base" /></Field><Field label="퇴근"><Input type="time" value={o} onChange={(e) => setO(e.target.value)} className="h-12 rounded-xl text-base" /></Field></div>
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">다음 날 퇴근 (자정 넘김)<Switch checked={next} onCheckedChange={setNext} /></label>
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">점심을 못 쉬고 일했어요<Switch checked={!lunch} onCheckedChange={(v) => setLunch(!v)} /></label>
          {r && <p className="text-sm text-muted-foreground">일한 시간 <b className="text-foreground">{minText(r.real)}</b>{r.night > 0 && ` · 그중 밤 10시 뒤 ${minText(r.night)}`}</p>}
        </div>
      )}
      {kind === "leave" && <Field label="어떤 휴가예요" hint="휴가 기록에도 승인된 것으로 같이 들어가고, 연차면 남은 날에서 빠져요."><select value={leaveKind} onChange={(e) => setLeaveKind(e.target.value)} className={selectClass}>{LEAVE_KINDS.map((k) => <option key={k}>{k}</option>)}</select></Field>}
      {kind === "absent" && <Note tone="warn">결근한 시간은 월급에서 빠져요. 유급 휴가면 「휴가예요」를 골라 주세요.</Note>}
      <Field label={report ? "본인에게 보낼 말 (안 적어도 돼요)" : "메모 (안 적어도 돼요)"}><Textarea rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {report && s.can && <Button variant="outline" className="h-11 w-full rounded-xl" disabled={reply.isPending} onClick={() => tell(report.id, false)}>안 고치고 그대로 두기</Button>}
      {old && s.can && <Button variant="ghost" className="h-11 w-full rounded-xl text-muted-foreground" disabled={clear.isPending} onClick={() => clear.mutate({ p_employee: p.id, p_date: d.work_date }, { onSuccess: () => { toast.success("답을 지우고 도장대로 되돌렸어요"); onClose(); } })}>답 지우기 (도장대로)</Button>}
    </PayDialog>
  );
}
