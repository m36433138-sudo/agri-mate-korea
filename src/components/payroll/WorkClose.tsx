/** 근태 확정: 이상한 날만 사람이 답하고, 한 달을 잠근다. 금액은 없다 (급여 명단에 없는 관리자도 쓴다) */
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, ChevronRight, Clock, ListChecks, Loader2, Lock, Settings2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { ReasonDialog } from "@/components/flow/ReasonDialog";
import { bookExcel, bookSheet, BookTable, printBook, type BookCol } from "@/components/ledger/frame";
import { MoreMenu } from "@/components/page/MoreMenu";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useUserRole } from "@/hooks/useUserRole";
import { callRpc } from "@/lib/callRpc";
import { withBack } from "@/lib/flows";
import { atText, dayText, monthLabel, monthShort } from "@/lib/payroll";
import { DOW, dayLine, defaultWorkMonth, normalAnswer, timesText, type AnswerRow } from "@/lib/workView";
import { computeWorkMonth, dowOf, minText, toRows, WORK_ENGINE, type WorkDay, type WorkMonth, type WorkReport } from "@/lib/workRules";
import { cn } from "@/lib/utils";
import { DayDialog } from "./DayDialog";
import { Card, Chip, Field, Go, MonthStep, Note, PayDialog, selectClass, Tile } from "./PayParts";
import { pushTo, useBackRun, useCall, usePayMonths, usePayrollAccess, usePinned, useReloadPay, useWorkMonth, useWorkMonths, type WorkMonthSource, type WorkPerson } from "./payrollData";
import { forPaper } from "./paper";
import { TableTools } from "./PayTables";
import { WorkRulesDialog } from "./WorkRulesDialog";

export type PersonMonth = { p: WorkPerson; m: WorkMonth };
/** 확정한 달은 그때 저장한 것을, 아니면 지금 자료로 셈한 것을 보여 준다 */
export function monthOf(s: WorkMonthSource): PersonMonth[] {
  return s.people.filter((p) => !p.skip).map((p) => {
    const m = computeWorkMonth(p, s.from, s.to, s.rules, s.off_days);
    if (s.closing?.status !== "확정") return { p, m };
    const days: WorkDay[] = (s.saved ?? []).filter((d) => d.employee_id === p.id).map((d) => ({ ...d, stamps: p.stamps[d.work_date] ?? [], holiday: m.days.find((x) => x.work_date === d.work_date)?.holiday ?? null, check: null, checkKind: null }));
    const sum = s.sums?.find((x) => x.employee_id === p.id);
    return { p, m: { ...m, days, open: [], sums: sum ?? m.sums, legacyOt: sum?.legacy_ot_min ?? m.legacyOt } };
  });
}

export function WorkClose() {
  const [params, setParams] = useSearchParams();
  const months = useWorkMonths(), from = useBackRun(), wait = !!params.get("back") && !params.get("month") && !from.month && !months.data;
  const guess = usePinned("work", months.data ? defaultWorkMonth(months.data) : undefined), month = params.get("month") ?? from.month ?? guess;
  const set = (m: string) => { const n = new URLSearchParams(params); n.set("month", m); setParams(n, { replace: true }); };
  return (
    <div className="space-y-4">
      {month && <div className="sm:max-w-xs"><MonthStep month={month} onChange={set} /></div>}
      {month && !wait ? <Month key={month} month={month} /> : months.error ? <Card><p className="text-sm text-destructive">{(months.error as Error).message}</p></Card> : <Skeleton className="h-80 rounded-3xl" />}
    </div>
  );
}

type Open = { t: "day"; id: string; date: string } | { t: "person"; id: string } | { t: "rules" } | { t: "reopen" } | { t: "log" } | { t: "skips" } | { t: "reply"; id: string; r: WorkReport } | { t: "bulk"; rows: AnswerRow[]; name: string } | null;

function Month({ month }: { month: string }) {
  const [params] = useSearchParams();
  const { data: s, error } = useWorkMonth(month);
  const [open, setOpen] = useState<Open>(null);
  const confirm = useCall<{ already: boolean }>("confirm_work_month"), reopen = useCall("reopen_work_month"), answer = useCall<number>("save_work_answers");
  const { userId } = useUserRole(), { data: pay } = usePayMonths(!!usePayrollAccess(userId).data), reload = useReloadPay();
  const list = useMemo(() => (s ? monthOf(s) : []), [s]);
  if (error) return <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card>;
  if (!s) return <Skeleton className="h-96 rounded-3xl" />;

  const closed = s.closing?.status === "확정", early = s.to >= s.today, ask = list.filter((x) => x.m.open.length), total = ask.reduce((n, x) => n + x.m.open.length, 0);
  const late = closed ? list.flatMap(({ p }) => p.reports.filter((r) => r.status === "보냄").map((r) => ({ p, r }))) : [];   // 확정한 뒤에 본인이 알린 것
  const later = ask.flatMap((x) => x.m.open).filter((d) => d.checkKind === "later").length;
  const back = params.get("back"), flow = params.get("backTitle");
  const save = () => confirm.mutate({ p: { month, engine: WORK_ENGINE, rules: s.rules, people: list.map(({ p, m }) => ({ id: p.id, hash: p.hash, legacy_ot_min: m.legacyOt, over52: m.over52.length, days: toRows(m.days) })) } },
    { onSuccess: () => { toast.success(`${monthShort(month)} 근태를 확정했어요`); void calc(); } });
  // 급여 담당이 확정했으면 급여도 이어서 계산해 둔다 (작성 중인 초안일 뿐이라 언제든 다시 계산된다). 안 되면 급여대장이 까닭을 말해 준다
  const calc = async () => {
    const firms = (pay?.level === "edit" || pay?.level === "owner" ? pay.companies : []).filter((c) => c.first_month && c.first_month <= month && !pay!.runs.some((r) => r.company_id === c.id && r.month === month && r.status === "확정"));
    if (!firms.length) return;
    const done = await Promise.allSettled(firms.map((c) => callRpc("prepare_payroll", { p_company: c.id, p_month: month, p_pay_date: null, p_basis: null })));
    if (done.some((x) => x.status === "fulfilled")) toast.success("급여도 계산해 뒀어요", { description: "급여대장에서 확인해 주세요" });
    void reload();
  };
  const bulk = (rows: AnswerRow[], done?: () => void) => answer.mutate({ p: rows }, { onSuccess: (n) => { toast.success(`${n}일을 답했어요`); done?.(); } });
  const cur = open && "id" in open ? list.find((x) => x.p.id === open.id) : undefined;
  const head = closed ? { t: `${monthShort(month)} 근태를 확정했어요`, d: `${s.closing!.by} · ${atText(s.closing!.at)}` }
    : s.unknown.length ? { t: `지문 이름 ${s.unknown.length}개가 누구인지 몰라요`, d: "한 번만 골라 두면 다음 달부터는 저절로 이어져요." }
      : total ? { t: `확인할 날이 ${total}일 있어요`, d: later === total ? "지문 기록을 올리면 저절로 채워져요." : "나머지 날은 전산이 다 셈해 뒀어요. 이 날들만 답해 주세요." }
        : early ? { t: `${dayText(s.to)}까지 지나면 확정할 수 있어요`, d: "지금까지는 확인할 날이 없어요." } : { t: "이 달을 확정할 수 있어요", d: "확정하면 시간이 잠기고 급여 계산으로 넘어가요." };

  // 사람마다 한 달 표: 화면·엑셀·인쇄가 같은 열 (시간만 있고 금액은 없다)
  const t = (min: number) => (min ? minText(min) : "-");
  const cols: BookCol<PersonMonth>[] = [
    { key: "name", head: "이름", grow: true, value: ({ p }) => p.name, cell: ({ p, m }) => <span className="flex items-center gap-1.5 overflow-hidden"><span className="shrink-0 font-semibold">{p.name}</span>{m.open.length > 0 ? <Chip tone="amber">확인 {m.open.length}</Chip> : <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-label="확인할 것 없음" />}{m.over52.length > 0 && <Chip tone="red">주 52시간 넘음 {m.over52.length}주</Chip>}</span> },
    { key: "team", head: "팀", width: "4.5rem", value: ({ p }) => p.team ?? "" },
    { key: "days", head: "일한 날", width: "4.25rem", align: "right", value: ({ m }) => `${m.sums.work_days}일` },
    { key: "real", head: "일한 시간", width: "6.5rem", align: "right", value: ({ m }) => t(m.sums.real_min) },
    { key: "ot", head: "연장", width: "5.75rem", align: "right", value: ({ m }) => t(m.sums.ot_min) },
    { key: "night", head: "야간", width: "5.25rem", align: "right", value: ({ m }) => t(m.sums.night_min) },
    { key: "hol", head: "휴일", width: "5.25rem", align: "right", value: ({ m }) => t(m.sums.hol_min + m.sums.hol_over_min) },
    { key: "absent", head: "결근·무급", width: "5.75rem", align: "right", value: ({ m }) => t(m.sums.absent_min) },
    { key: "old", head: "지금 방식 연장", width: "6.75rem", align: "right", value: ({ m }) => t(m.legacyOt) },
    { key: "check", head: "확인할 날", width: "4.75rem", align: "right", value: ({ m }) => (m.open.length ? `${m.open.length}일` : "-"), cell: ({ m }) => (m.open.length ? <span className="font-semibold text-amber-700 dark:text-amber-300">{m.open.length}일</span> : <span className="text-muted-foreground">-</span>) },
    { key: "over", head: "주 52시간 넘음", width: "6.5rem", align: "right", value: ({ m }) => (m.over52.length ? `${m.over52.length}주` : "-"), cell: ({ m }) => (m.over52.length ? <span className="font-semibold text-red-700 dark:text-red-300">{m.over52.length}주</span> : <span className="text-muted-foreground">-</span>) },
  ];
  const shownCols = cols.filter((c) => c.key !== "check" && c.key !== "over");   // 이 둘은 화면에서는 이름 옆 표시로 보인다
  const period = `${dayText(s.from)} ~ ${dayText(s.to)}`, stateText = closed ? `확정 (${s.closing!.by} · ${atText(s.closing!.at)})` : "확정 전 (지금 자료로 셈한 것)";
  const excel = () => bookExcel(`근태_${month}`, [bookSheet("사람마다 한 달", { cols, rows: list }, { title: `${monthLabel(month)} 근태`, period: `계산 기간 ${period} · ${stateText}` })]);
  const print = () => printBook({ title: `${monthLabel(month)} 근태`, period: `계산 기간 ${period}`, sub: `${stateText} · ${list.length}명`, cols: forPaper(cols, 1.25, { real: "9.5rem", ot: "8.5rem", night: "7rem", hol: "7rem", absent: "7.5rem", old: "9.5rem", check: "6.5rem", over: "9.75rem" }), rows: list, landscape: true,
    notes: ["연장·야간·휴일은 근무 규칙(법 기준)으로 나눈 시간이고, 「지금 방식 연장」은 주 40시간 넘은 시간만 센 예전 방식이에요.", "지각·조퇴로 모자란 시간은 기록만 하고 월급에서 빼지 않아요.", ...(total ? [`아직 확인할 날이 ${total}일 있어요. 확정하면 숫자가 달라질 수 있어요.`] : [])] });

  return (
    <div className="space-y-4">
      <Card className={cn(!closed && "border-primary/40")}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1"><h2 className="flex items-center gap-2 text-lg font-bold sm:text-xl">{closed && <Lock className="h-5 w-5 shrink-0" />}{head.t}</h2><p className="mt-1 text-[15px] text-muted-foreground [word-break:keep-all]">{head.d}</p>
            <p className="mt-1 text-[13px] text-muted-foreground">계산 기간 {dayText(s.from)}({DOW[dowOf(s.from)]}) ~ {dayText(s.to)}({DOW[dowOf(s.to)]}) · {list.length}명</p></div>
          <MoreMenu actions={[{ label: "근무 규칙", icon: Settings2, onSelect: () => setOpen({ t: "rules" }) }, { label: "근태를 안 보는 사람", icon: ListChecks, onSelect: () => setOpen({ t: "skips" }) }, { label: "누가 언제 했는지", icon: Clock, onSelect: () => setOpen({ t: "log" }) },
            closed && s.can && { label: "확정 풀기", icon: Undo2, disabled: !!s.closing!.locked, onSelect: () => setOpen({ t: "reopen" }) }]} />
        </div>
        {!closed && !s.unknown.length && !total && !early && s.can && <Button className="mt-4 h-[52px] w-full rounded-2xl text-base font-bold sm:w-auto sm:min-w-64" disabled={confirm.isPending || !list.length} onClick={save}>{confirm.isPending && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}{monthShort(month)} 근태 확정</Button>}
        {closed && s.closing!.locked && <p className="mt-2 text-[13px] text-muted-foreground">{s.closing!.locked}</p>}
      </Card>

      {!closed && s.unknown.length > 0 && <Unknown s={s} />}
      {!closed && later > 0 && <Note tone="warn">지문 기록이 아직 덜 올라왔어요{Object.keys(s.uploads).length ? ` (${Object.entries(s.uploads).map(([b, d]) => `${b} ${dayText(d)}까지`).join(", ")})` : ""}. <Go to={back ? withBack("/hr?tab=fingerprint", { id: back, title: flow ?? "" }) : "/hr?tab=fingerprint"}>지문 기록 올리기</Go></Note>}

      {late.length > 0 && <Card className="px-2 pb-2 sm:px-2"><h3 className="px-3 pb-1 text-[17px] font-bold">확정한 뒤에 알린 것 <span className="text-sm font-semibold text-muted-foreground">{late.length}건</span></h3>
        <ul>{late.map(({ p, r }) => <li key={r.id}><button type="button" onClick={() => setOpen({ t: "reply", id: p.id, r })} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-foreground/[0.04]"><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{p.name} · {dayText(r.date)}</span><span className="block text-[13px] leading-snug text-muted-foreground">{timesText(r.in, r.out)} {r.message}</span></span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></button></li>)}</ul></Card>}

      {ask.map(({ p, m }) => {
        const days = m.open.filter((d) => d.checkKind !== "later"), easy = days.filter((d) => d.checkKind === "none" || (d.checkKind === "single" && d.day_kind === "근무일"));
        return days.length > 0 && (
          <Card key={p.id} className="px-2 pb-2 sm:px-2">
            <h3 className="flex items-center gap-2 px-3 pb-1 text-[17px] font-bold">{p.name}<span className="text-sm font-semibold text-muted-foreground">{days.length}일</span></h3>
            <ul>{days.map((d) => (
              <li key={d.work_date}><button type="button" onClick={() => setOpen({ t: "day", id: p.id, date: d.work_date })} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-foreground/[0.04]">
                <span className="w-[5.6rem] shrink-0 whitespace-nowrap text-[15px] font-semibold tabular-nums">{dayText(d.work_date)} <span className={cn("text-sm", (d.holiday || dowOf(d.work_date) === 0) && "text-red-600 dark:text-red-400")}>{DOW[dowOf(d.work_date)]}</span></span>
                <span className="min-w-0 flex-1 text-sm leading-snug [word-break:keep-all]"><span className={cn(d.checkKind === "report" && "font-semibold text-primary")}>{d.check}</span>{d.stamps.length > 0 && <span className="block text-[13px] tabular-nums text-muted-foreground">도장 {d.stamps.join(" · ")}</span>}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></button></li>
            ))}</ul>
            {s.can && easy.length > 1 && <Button variant="outline" className="mx-3 mb-2 mt-1 h-11 rounded-xl" onClick={() => setOpen({ t: "bulk", name: p.name, rows: easy.map((d) => normalAnswer(p.id, d, s.rules)) })}>도장이 빠진 {easy.length}일을 모두 평소대로</Button>}
          </Card>
        );
      })}

      <section className="min-w-0 space-y-2" aria-label="사람마다 한 달">
        <div className="flex items-center gap-2"><h3 className="min-w-0 flex-1 text-[17px] font-bold">사람마다 한 달 <span className="text-sm font-semibold text-muted-foreground">{list.length}명</span></h3>
          {list.length > 0 && <TableTools onExcel={() => void excel()} onPrint={print} />}</div>
        <BookTable<PersonMonth> label="사람마다 한 달 근태" cols={shownCols} rows={list} rowKey={({ p }) => p.id} onOpen={({ p }) => setOpen({ t: "person", id: p.id })} current={open && "id" in open ? open.id : null} maxHeight="none" empty="이 달에 볼 직원이 없어요."
          renderCard={({ p, m }) => (<>
            <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">{p.name}{m.open.length > 0 ? <Chip tone="amber">확인 {m.open.length}</Chip> : <Check className="h-4 w-4 text-emerald-600" aria-label="확인할 것 없음" />}{m.over52.length > 0 && <Chip tone="red">주 52시간 넘음 {m.over52.length}주</Chip>}</span>
              <span className="mt-0.5 block text-[13px] text-muted-foreground">{sumText(m)}</span></span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </>)} />
      </section>

      {cur && open?.t === "day" && <DayDialog s={s} p={cur.p} d={cur.m.days.find((d) => d.work_date === open.date)!} onClose={() => setOpen(null)} />}
      {cur && open?.t === "reply" && <ReplyDialog name={cur.p.name} r={open.r} can={s.can} onClose={() => setOpen(null)} />}
      {cur && open?.t === "person" && <PersonDialog s={s} x={cur} closed={closed} onClose={() => setOpen(null)} onDay={(date) => setOpen({ t: "day", id: cur.p.id, date })} />}
      {open?.t === "rules" && <WorkRulesDialog s={s} list={list} onClose={() => setOpen(null)} />}
      {open?.t === "skips" && <SkipDialog s={s} onClose={() => setOpen(null)} />}
      {open?.t === "log" && <PayDialog title="누가 언제 했는지" onClose={() => setOpen(null)}><ul className="divide-y rounded-2xl border">{s.log.map((g, i) => <li key={i} className="px-3.5 py-2.5 text-sm"><span className="font-semibold">{g.action}</span> <span className="text-muted-foreground">{g.who} · {atText(g.at)}</span>{g.note && <span className="block text-muted-foreground">{g.note}</span>}</li>)}{!s.log.length && <li className="px-3.5 py-3 text-sm text-muted-foreground">아직 기록이 없어요.</li>}</ul></PayDialog>}
      {open?.t === "reopen" && <ReasonDialog title={`${monthShort(month)} 근태 확정을 풀까요?`} hint="다시 고칠 수 있게 돼요. 급여를 이미 계산했으면 다시 계산해야 해요." label="푸는 이유" button="확정 풀기" busy={reopen.isPending} onClose={() => setOpen(null)} onSubmit={(r) => reopen.mutate({ p_month: month, p_reason: r }, { onSuccess: () => { toast.success("확정을 풀었어요"); setOpen(null); } })} />}
      <AlertDialog open={open?.t === "bulk"} onOpenChange={(v) => !v && setOpen(null)}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{open?.t === "bulk" && `${open.name}님 ${open.rows.length}일을 평소대로 할까요?`}</AlertDialogTitle><AlertDialogDescription>도장이 빠진 날을 정해진 출근·퇴근 시각에 일한 것으로 적어요. 안 나온 날이 섞여 있으면 그 날은 따로 답해 주세요.</AlertDialogDescription></AlertDialogHeader>
          {open?.t === "bulk" && <ul className="max-h-52 space-y-1 overflow-y-auto text-sm">{open.rows.map((r) => <li key={r.date} className="tabular-nums">{dayText(r.date)} {DOW[dowOf(r.date)]} · {timesText(r.in, r.out)}</li>)}</ul>}
          <AlertDialogFooter><AlertDialogCancel>그만두기</AlertDialogCancel><AlertDialogAction disabled={answer.isPending} onClick={() => open?.t === "bulk" && bulk(open.rows, () => setOpen(null))}>네, 평소대로</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
export const sumText = ({ sums: x }: Pick<WorkMonth, "sums">) => [`${x.work_days}일`, x.ot_min && `연장 ${minText(x.ot_min)}`, x.night_min && `야간 ${minText(x.night_min)}`, x.hol_min + x.hol_over_min && `휴일 ${minText(x.hol_min + x.hol_over_min)}`, x.absent_min && `결근·무급 ${minText(x.absent_min)}`].filter(Boolean).join(" · ");

/** 확정한 달에 온 알림: 시간은 잠겨 있으니 답만 하고, 고칠 것이 맞으면 확정을 풀거나 정정 명세서로 간다 */
function ReplyDialog({ name, r, can, onClose }: { name: string; r: WorkReport; can: boolean; onClose: () => void }) {
  const reply = useCall<string>("answer_work_report"), [note, setNote] = useState("");
  const send = (fixed: boolean) => reply.mutate({ p_id: r.id, p_fixed: fixed, p_note: note.trim() || null }, { onSuccess: (who) => { void pushTo([who], "알려 준 근태에 답이 왔어요", `${dayText(r.date)} 근태를 확인했어요`, "/my-pay?tab=work", `work-${r.id}`); toast.success("본인에게 답을 보냈어요"); onClose(); } });
  return (
    <PayDialog title={`${name} · ${dayText(r.date)}`} onClose={onClose} hint="이 달은 시간이 잠겨 있어요. 고칠 것이 맞으면 명세서를 보내기 전에는 확정을 풀어 고치고, 보낸 뒤에는 급여대장에서 정정 명세서를 보내 주세요.">
      <Note tone="info">{r.message}{r.in != null && r.out != null && <><br /><b className="tabular-nums">{timesText(r.in, r.out)}</b></>}</Note>
      {can && <><Field label="본인에게 보낼 말"><Textarea rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-2"><Button variant="outline" className="h-12 rounded-xl" disabled={reply.isPending} onClick={() => send(false)}>그대로 둘게요</Button><Button className="h-12 rounded-xl" disabled={reply.isPending} onClick={() => send(true)}>고쳤어요</Button></div></>}
    </PayDialog>
  );
}

function Unknown({ s }: { s: WorkMonthSource }) {
  const call = useCall("set_fingerprint_name");
  return (
    <Card><ul className="space-y-3">{s.unknown.map((u) => (
      <li key={u.branch + u.fp_name} className="grid gap-1.5 sm:grid-cols-[1fr_16rem] sm:items-center"><span className="text-[15px] font-semibold">「{u.fp_name}」 <span className="text-sm font-normal text-muted-foreground">{u.branch} · {u.days}일</span></span>
        <select className={selectClass} value="" disabled={!s.can || call.isPending} aria-label={`${u.fp_name} 직원`} onChange={(e) => { const v = e.target.value; if (v) call.mutate({ p_name: u.fp_name, p_branch: u.branch, p_employee: v === "x" ? null : v, p_ignore: v === "x" }); }}>
          <option value="">누구예요?</option>{s.names.map((n) => <option key={n.id} value={n.id}>{n.name}{n.active ? "" : " (퇴사)"}</option>)}<option value="x">직원이 아니에요 (빼기)</option></select></li>
    ))}</ul></Card>
  );
}

function PersonDialog({ s, x: { p, m }, closed, onClose, onDay }: { s: WorkMonthSource; x: PersonMonth; closed: boolean; onClose: () => void; onDay: (d: string) => void }) {
  const t = m.sums;
  return (
    <PayDialog title={`${p.name} · ${monthShort(s.month)} 근태`} onClose={onClose}>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"><Tile label="일한 날">{t.work_days}일</Tile><Tile label="일한 시간">{minText(t.real_min)}</Tile><Tile label="연장">{minText(t.ot_min)}</Tile><Tile label="야간">{minText(t.night_min)}</Tile><Tile label="휴일">{minText(t.hol_min + t.hol_over_min)}</Tile><Tile label="결근·무급">{minText(t.absent_min)}</Tile></div>
      <Note>지금까지 쓰던 방식(주 40시간 넘은 시간만)으로는 연장이 {minText(m.legacyOt)}이에요. 두 방식의 금액은 급여대장에서 나란히 볼 수 있어요.</Note>
      {m.over52.map((w) => <Note key={w.from} tone="bad">{dayText(w.from)}~{dayText(w.to)} 한 주에 {minText(w.real)} 일했어요. 주 52시간을 넘었어요.</Note>)}
      {t.short_min > 0 && <Note>지각·조퇴로 모자란 시간 {minText(t.short_min)}은 기록만 하고 월급에서 빼지 않아요.</Note>}
      <ul className="divide-y rounded-2xl border">{m.days.map((d) => (
        <li key={d.work_date}><button type="button" disabled={closed || !s.can || d.work_date > s.today} onClick={() => onDay(d.work_date)} className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left enabled:hover:bg-foreground/[0.04]">
          <span className="w-20 shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums">{dayText(d.work_date).replace("월 ", ".").replace("일", "")} <span className={cn((d.holiday || dowOf(d.work_date) === 0) && "text-red-600 dark:text-red-400", dowOf(d.work_date) === 6 && !d.holiday && "text-sky-700 dark:text-sky-400")}>{DOW[dowOf(d.work_date)]}</span></span>
          <span className="min-w-0 flex-1 text-sm leading-snug">{dayLine(d)}{d.check && <span className="block text-[13px] font-medium text-amber-700 dark:text-amber-300">{d.check}</span>}</span>
          {!closed && s.can && d.work_date <= s.today && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}</button></li>
      ))}</ul>
    </PayDialog>
  );
}

function SkipDialog({ s, onClose }: { s: WorkMonthSource; onClose: () => void }) {
  const call = useCall("set_work_skip"), [who, setWho] = useState<WorkPerson | null>(null);
  return (
    <PayDialog title="근태를 안 보는 사람" onClose={onClose} hint="대표나 임원처럼 출퇴근 시간을 안 세는 사람이에요. 급여는 기본급과 수당만으로 셈해요.">
      <ul className="divide-y rounded-2xl border">{s.people.map((p) => (
        <li key={p.id} className="flex min-h-14 items-center gap-3 px-3.5 py-2"><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{p.name}</span>{p.skip && <span className="block text-[13px] text-muted-foreground">{p.skip}</span>}</span>
          {s.can && <Button variant="outline" className="h-10 rounded-xl" disabled={call.isPending} onClick={() => (p.skip ? call.mutate({ p_employee: p.id, p_reason: "" }) : setWho(p))}>{p.skip ? "다시 보기" : "안 보기"}</Button>}</li>
      ))}</ul>
      {who && <ReasonDialog title={`${who.name}님 근태를 안 볼까요?`} hint="지문이 없어도 확인을 묻지 않아요. 언제든 다시 볼 수 있어요." label="이유" button="안 보기" busy={call.isPending} onClose={() => setWho(null)} onSubmit={(r) => call.mutate({ p_employee: who.id, p_reason: r }, { onSuccess: () => setWho(null) })} />}
    </PayDialog>
  );
}
