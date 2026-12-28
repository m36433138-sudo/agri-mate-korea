/** 내 근태: 내 도장을 보고, 다르면 「이 날 달라요」로 알린다 */
import { useState } from "react";
import { ChevronRight, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { sendPush } from "@/lib/appPush";
import { todayKst } from "@/lib/kstDate";
import { dayText, monthShort, shiftMonth } from "@/lib/payroll";
import { minText } from "@/lib/workRules";
import { DOW, myDays, readTimes, timesText, type MyDay } from "@/lib/workView";
import { cn } from "@/lib/utils";
import { Card, Chip, Field, Go, MonthStep, Note, PayDialog, Tile } from "./PayParts";
import { useCall, useMyWork } from "./payrollData";

export function MyWork() {
  const now = todayKst().slice(0, 7), [month, setMonth] = useState(now), { data: w, isLoading, error } = useMyWork(month), [open, setOpen] = useState<MyDay | null>(null);
  const days = w ? myDays(w).reverse() : [], look = days.filter((d) => d.look && d.date < w!.today).length, sum = w?.sum;
  return (
    <div className="space-y-4">
      <div className="sm:max-w-xs"><MonthStep month={month} onChange={setMonth} max={shiftMonth(now, 1)} /></div>
      {error ? <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card> : isLoading ? <Skeleton className="h-96 rounded-3xl" />
        : !w ? <Card><p className="text-[15px]">이 계정에 직원 정보가 이어져 있지 않아요. 관리자에게 이어 달라고 말해 주세요.</p></Card>
        : w.skip ? <Card><p className="text-[15px]">출퇴근 시간을 세지 않는 분이에요.</p></Card> : <>
          <Card className={cn(!w.confirmed && look > 0 && "border-primary/40")}>
            <h2 className="flex items-center gap-2 text-lg font-bold">{w.confirmed && <Lock className="h-5 w-5 shrink-0" />}{w.confirmed ? `${monthShort(month)} 근태가 확정됐어요` : look ? `살펴볼 날이 ${look}일 있어요` : "지금까지는 다 맞아 보여요"}</h2>
            <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground [word-break:keep-all]">{w.confirmed ? "이 시간으로 월급을 셈해요. 그래도 다른 날이 있으면 눌러서 알려 주세요." : "도장이 빠졌거나 시각이 다르면 그 날을 눌러 알려 주세요."}</p>
            <p className="mt-1 text-[13px] text-muted-foreground">계산 기간 {dayText(w.from)} ~ {dayText(w.to)}</p>
            {sum && <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3"><Tile label="일한 날">{sum.work_days}일</Tile><Tile label="일한 시간">{minText(sum.real_min)}</Tile><Tile label="연장">{minText(sum.ot_min)}</Tile>{sum.night_min > 0 && <Tile label="야간">{minText(sum.night_min)}</Tile>}{sum.hol_min + sum.hol_over_min > 0 && <Tile label="휴일">{minText(sum.hol_min + sum.hol_over_min)}</Tile>}{sum.absent_min > 0 && <Tile label="결근·무급">{minText(sum.absent_min)}</Tile>}</div>}
          </Card>
          <Card className="px-2 pb-2 sm:px-2"><ul>{days.map((d) => (
            <li key={d.date}><button type="button" onClick={() => setOpen(d)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-foreground/[0.04]">
              <span className="w-[5.6rem] shrink-0 whitespace-nowrap text-[15px] font-semibold tabular-nums">{dayText(d.date)} <span className={cn("text-sm", (d.holiday || d.dow === 0) && "text-red-600 dark:text-red-400", d.dow === 6 && !d.holiday && "text-sky-700 dark:text-sky-400")}>{DOW[d.dow]}</span></span>
              <span className="min-w-0 flex-1 text-sm leading-snug tabular-nums [word-break:keep-all]"><span className={cn(d.look ? "font-medium text-amber-700 dark:text-amber-300" : !d.text.includes("~") && "text-muted-foreground")}>{d.text}</span>{d.report && <span className="mt-0.5 block text-[13px]"><Chip tone={d.report.status === "보냄" ? "blue" : "green"}>{d.report.status === "보냄" ? "알렸어요" : d.report.status}</Chip>{d.report.note && <span className="ml-1 text-muted-foreground">{d.report.note}</span>}</span>}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></button></li>))}</ul>
            {!days.length && <p className="px-3 py-4 text-sm text-muted-foreground">아직 이 달이 시작되지 않았어요.</p>}</Card>
          <Note>휴가는 여기서 적지 않아요. <Go to="/leave">내 휴가</Go>에서 신청하면 저절로 이어져요.</Note></>}
      {open && w && <ReportDialog key={open.date} d={open} stamps={w.stamps[open.date] ?? []} name={w.name} confirmed={w.confirmed} month={month} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ReportDialog({ d, stamps, name, confirmed, month, onClose }: { d: MyDay; stamps: string[]; name: string; confirmed: boolean; month: string; onClose: () => void }) {
  const old = d.report?.status === "보냄" ? d.report : null, send = useCall<string>("report_work_day"), cancel = useCall("cancel_work_report");
  const clock = (n: number | null | undefined) => (n == null ? "" : `${String(Math.floor((n % 1440) / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`);
  const [i, setI] = useState(old ? clock(old.in) : stamps[0] ?? ""), [o, setO] = useState(old ? clock(old.out) : stamps.length > 1 ? stamps[stamps.length - 1] : ""), [next, setNext] = useState((old?.out ?? 0) >= 1440), [msg, setMsg] = useState(old?.message ?? "");
  const t = readTimes(i, o, next), bad = [!!(i || o) && !t && "출근과 퇴근을 둘 다 맞게 적거나, 둘 다 비워 주세요", msg.trim().length < 2 && "무엇이 다른지 적어 주세요"].filter(Boolean) as string[];
  const save = () => send.mutate({ p_date: d.date, p_message: msg.trim(), p_in: t?.in ?? null, p_out: t?.out ?? null }, { onSuccess: () => { void sendPush("general", { admins: true }, { title: "근태가 다르다고 알렸어요", body: `${name}님 ${dayText(d.date)}`, url: `/hr?tab=workclose&month=${month}`, tag: `work-report-${name}-${d.date}` }); toast.success("알렸어요", { description: "담당자가 보고 답을 보내요" }); onClose(); } });
  return (
    <PayDialog title={`${dayText(d.date)} ${DOW[d.dow]}`} onClose={onClose} onSave={save} saving={send.isPending} blocked={bad} saveLabel={old ? "고쳐서 다시 알리기" : "알리기"} hint={confirmed ? "이미 확정한 달이에요. 고칠 것이 맞으면 정정 명세서로 바로잡아요." : "담당자에게만 보여요."}>
      <p className="text-[15px]">지금 기록: <b className="tabular-nums">{d.text}</b>{stamps.length > 0 && <span className="block text-sm text-muted-foreground">찍힌 도장 {stamps.join(" · ")}</span>}</p>
      {d.report && d.report.status !== "보냄" && <Note tone="good">담당자: {d.report.status}{d.report.note && ` · ${d.report.note}`}</Note>}
      {old?.in != null && old.out != null && <Note>알린 시각 {timesText(old.in, old.out)}. 아직 답을 기다려요.</Note>}
      <div className="grid grid-cols-2 gap-3"><Field label="맞는 출근 시각"><Input type="time" value={i} onChange={(e) => setI(e.target.value)} className="h-12 rounded-xl text-base" /></Field><Field label="맞는 퇴근 시각"><Input type="time" value={o} onChange={(e) => setO(e.target.value)} className="h-12 rounded-xl text-base" /></Field></div>
      <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">자정을 넘겨 다음 날 퇴근했어요<Switch checked={next} onCheckedChange={setNext} /></label>
      <Field label="무엇이 다른가요"><Textarea rows={3} maxLength={300} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="예: 출장지에서 바로 퇴근해서 도장을 못 찍었어요" /></Field>
      {old && <Button variant="ghost" className="h-11 w-full rounded-xl text-muted-foreground" disabled={cancel.isPending} onClick={() => cancel.mutate({ p_id: old.id }, { onSuccess: () => { toast.success("알린 것을 지웠어요"); onClose(); } })}>알린 것 지우기</Button>}
    </PayDialog>
  );
}
