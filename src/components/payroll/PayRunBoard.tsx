/** 급여대장: 한 달 한 회사. 맨 위는 다섯 단계 줄, 그 아래 지금 할 일 하나, 아래 표는 지난달과 달라진 사람부터 */
import { useContext, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Banknote, BookLock, Calculator, ChevronRight, Eye, EyeOff, FileText, ListChecks, Loader2, Printer, RotateCcw, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { ReasonDialog } from "@/components/flow/ReasonDialog";
import { BookTable, money, printBook, type BookCol } from "@/components/ledger/frame";
import { MoreMenu } from "@/components/page/MoreMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { atText, changesOf, dayText, ledgerRows, monthLabel, monthShort, nextStep, signed, totalRows, type OtBasis, type PayMonth, type Slip } from "@/lib/payroll";
import { runFoot, runRow, slipState } from "@/lib/payViews";
import { cn } from "@/lib/utils";
import { ConfirmPayDialog, IssueDialog, TransferDialog } from "./PayActions";
import { Card, Chip, Field, HideWon, Note, PayDialog, Tile, Won } from "./PayParts";
import { forPaper } from "./paper";
import { Amt, blockedByHide, HIDDEN, PayStrip, TableTools } from "./PayTables";
import { saveXlsx, useCall, useHide } from "./payrollData";
import { CheckNote, SlipDialog } from "./SlipDialog";
import { TaxDialog } from "./TaxDialog";

type Open = "confirm" | "issue" | "pay" | "basis" | "reopen" | "recall" | "unpay" | "log" | "tax" | null;

export function PayRunBoard({ m, company, month }: { m: PayMonth | undefined; company: string; month: string }) {
  const [, setParams] = useSearchParams();
  const [open, setOpen] = useState<Open>(null), [slip, setSlip] = useState<string | null>(null), [hide, toggleHide] = useHide();
  const prepare = useCall<string>("prepare_payroll"), log = useCall("log_payroll_export"), last = useCall("edit_payroll"), undo = { reopen: useCall("reopen_payroll"), recall: useCall("recall_payslips"), unpay: useCall("unmark_payroll_paid") };
  if (!m) return <Skeleton className="h-96 rounded-3xl" />;
  const go = (tab: string, extra: Record<string, string> = {}) => setParams({ tab, company, month, ...extra });
  const step = nextStep(m), run = m.run, blocks = m.checks.filter((c) => c.level === "block"), taxes = blocks.filter((c) => c.key === "itax"), others = blocks.filter((c) => c.key !== "itax"), warns = m.checks.filter((c) => c.level === "warn");
  const calc = () => prepare.mutate({ p_company: company, p_month: month, p_pay_date: null, p_basis: null }, { onSuccess: () => toast.success("계산했어요", { description: "지난달과 달라진 사람부터 봐 주세요" }) });
  // 내려받기·인쇄는 먼저 기록을 남기고(payroll_log), 기록이 안 되면 내보내지 않는다. 금액을 가린 동안에는 막는다
  const excel = async () => { if (blockedByHide(hide)) return; try { await log.mutateAsync({ p_run: run!.id, p_what: "사람별 임금대장" }); } catch { return; } await saveXlsx(`임금대장_${m.company!.name}_${month}.xlsx`, { 임금대장: ledgerRows(m), 합계: totalRows(m) }); };
  const print = async () => {
    if (blockedByHide(hide)) return;
    try { await log.mutateAsync({ p_run: run!.id, p_what: "사람별 임금대장 인쇄" }); } catch { return; }
    printBook({ title: `${monthLabel(month)} 임금대장`, company: m.company?.name, period: `월급날 ${dayText(run!.pay_date)}`, sub: `${run!.status === "확정" ? "확정" : "작성 중 (확정 전)"} · ${m.slips.length}명`, landscape: true,
      cols: forPaper(paperCols(m)), rows: m.slips, notes: [`근태 ${dayText(m.work.from)}~${dayText(m.work.to)}`, `회사 부담 보험 ${money(run!.company_cost)}원은 이 표에 없어요. 항목마다의 금액은 엑셀(사람별 임금대장)에 있어요.`, "급여 담당만 뽑을 수 있고, 뽑은 사람과 시각이 기록에 남아요."] });
  };
  const no = m.no_terms.map((x) => x.name).join(", ");
  const now: Record<typeof step, { t: string; d: string; b: string; f: () => void }> = {
    settings: { t: "월급날을 먼저 정해요", d: "시작하는 달과 월급날을 한 번만 넣으면 돼요.", b: "정하러 가기", f: () => go("rates") },
    work: { t: `${monthShort(month)} 근태가 아직 확정 전이에요`, d: "하루하루 시간을 확정해야 수당을 셈할 수 있어요.", b: "근태 확정하러 가기", f: () => go("work") },
    prepare: { t: "계산할 준비가 됐어요", d: no ? `${no}님은 급여 조건이 비어 있어서 빠져요. 먼저 넣어도 되고, 나중에 다시 계산해도 돼요.` : "근태와 급여 조건으로 한 번에 셈해요.", b: "계산하기", f: calc },
    stale: { t: "그 사이 바뀐 것이 있어요", d: "근태·조건·요율이나 직원 정보가 바뀌었어요. 고쳐 둔 금액과 소득세는 그대로 남아요.", b: "다시 계산", f: calc },
    blocks: !others.length ? { t: "소득세를 넣을 차례예요", d: `세무사가 준 ${taxes.length}명의 소득세만 넣으면 돼요. 지방소득세는 그 10%로 저절로 들어가요.`, b: "소득세 넣기", f: () => setOpen("tax") }
      : { t: `확정하기 전에 볼 것 ${others.length + (taxes.length ? 1 : 0)}가지`, d: "아래 빨간 줄을 하나씩 풀면 확정할 수 있어요.", b: taxes.length ? "소득세 넣기" : "금액 확정하기", f: () => (taxes.length ? setOpen("tax") : void toast.error(others[0].text)) },
    confirm: { t: "금액을 확정할 수 있어요", d: "달라진 사람만 한 번 더 보고 눌러 주세요.", b: "금액 확정하기", f: () => setOpen("confirm") },
    issue: { t: "명세서를 보낼 차례예요", d: `${m.slips.filter((s) => !s.issued_at).length}명이 아직 못 받았어요. 알림에는 금액이 안 들어가요.`, b: "명세서 보내기", f: () => setOpen("issue") },
    pay: m.slips.every((s) => s.paid || s.net <= 0) ? { t: "정정 차액을 보낼 차례예요", d: "은행에서 보내고 표시만 해 주세요.", b: "이체하기", f: () => setOpen("pay") } : { t: "이체할 차례예요", d: `월급날은 ${dayText(run?.pay_date)}이에요. 은행에서 보내고 표시만 해 주세요.`, b: "이체하기", f: () => setOpen("pay") },
    remit: { t: "세금·보험이 남았어요", d: "합계 자료를 세무사에게 넘기고, 낸 뒤에 표시해 주세요.", b: "세금·보험 보기", f: () => go("remits") },
    done: { t: `${monthShort(month)} 월급을 다 끝냈어요`, d: "고칠 것이 생기면 사람을 눌러 정정 명세서를 보내요.", b: "", f: () => undefined },
  };
  const n = now[step], changed = m.slips.filter((s) => s.changed), same = m.slips.filter((s) => !s.changed), current = m.slips.find((s) => s.id === slip);
  const law = m.slips.reduce((a, s) => a + s.law_pay, 0), old = m.slips.reduce((a, s) => a + s.old_pay, 0), noTax = m.slips.some((s) => s.lines.some((l) => l.item_code === "itax" && !l.filled));
  return (
    <HideWon.Provider value={hide}>
      <div className="space-y-4">
        <PayStrip m={m} company={company} month={month} here="run" />
        <Card className={cn(step !== "done" && "border-primary/40")}>
          <h2 className="text-lg font-bold sm:text-xl">{n.t}</h2><p className="mt-1 text-[15px] leading-relaxed text-muted-foreground [word-break:keep-all]">{n.d}</p>
          {step === "blocks" && others.length > 0 && <div className="mt-3 space-y-2">{others.map((c) => <CheckNote key={c.key + c.text} c={c} />)}{taxes.length > 0 && <CheckNote c={{ ...taxes[0], text: `소득세를 아직 안 넣은 사람이 ${taxes.length}명 있어요` }} />}</div>}
          {n.b && (m.can || step === "remit" ? <Button className={cn("mt-4 h-[52px] w-full rounded-2xl text-base font-bold sm:w-auto sm:min-w-64", step === "blocks" && !taxes.length && "opacity-50")} aria-disabled={step === "blocks" && !taxes.length} disabled={prepare.isPending} onClick={n.f}>{prepare.isPending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : step === "prepare" || step === "stale" ? <Calculator className="mr-2 h-5 w-5" /> : null}{n.b}</Button> : <p className="mt-3 text-sm text-muted-foreground">볼 수만 있어요.</p>)}
        </Card>

        {run && (
          <Card>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0"><h2 className="text-[17px] font-bold">{monthLabel(month)} 급여 {run.status === "확정" ? <Chip tone="green">확정</Chip> : <Chip tone="amber">작성 중</Chip>}</h2>
                <p className="mt-0.5 text-[13px] text-muted-foreground">월급날 {dayText(run.pay_date)} · 근태 {dayText(m.work.from)}~{dayText(m.work.to)}{run.confirmed_at && ` · ${run.confirmed_by_name} ${atText(run.confirmed_at)} 확정`}</p></div>
              <MoreMenu actions={[
                { label: hide ? "금액 보기" : "금액 가리기", icon: hide ? Eye : EyeOff, onSelect: toggleHide },
                { label: "사람별 임금대장 엑셀", icon: FileText, onSelect: () => void excel() },
                { label: "사람별 임금대장 인쇄", icon: Printer, onSelect: () => void print() },
                m.can && run.status === "작성중" && { label: "월급날·수당 방식 바꾸기", icon: Banknote, onSelect: () => setOpen("basis") },
                m.can && run.status === "작성중" && { label: "다시 계산", icon: Calculator, onSelect: calc },
                m.can && run.status === "확정" && !m.slips.some((s) => s.issued_at) && { label: "확정 풀기", icon: Undo2, onSelect: () => setOpen("reopen") },
                m.can && m.slips.some((s) => s.issued_at) && { label: "명세서 거두기", icon: Undo2, onSelect: () => setOpen("recall") },
                m.can && m.slips.some((s) => s.paid) && { label: "이체 표시 풀기", icon: RotateCcw, onSelect: () => setOpen("unpay") },
                { label: "누가 언제 했는지", icon: ListChecks, onSelect: () => setOpen("log") },
              ]} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <Tile label="줄 돈" sub={`${m.slips.length}명`}><Won n={run.net} /></Tile><Tile label="지급 합계"><Won n={run.gross} /></Tile><Tile label="공제 합계"><Won n={run.deducted} /></Tile><Tile label="회사 부담 보험"><Won n={run.company_cost} /></Tile>
            </div>
            {(law > 0 || old > 0) && (
              <button type="button" onClick={() => setOpen("basis")} className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-foreground/[0.04] px-3.5 py-3 text-left hover:bg-foreground/[0.07]">
                <span className="min-w-0 flex-1 text-sm"><span className="block font-semibold">연장·휴일 수당은 「{run.basis === "법" ? "법 기준" : run.basis === "큰 쪽" ? "사람마다 큰 쪽" : "지금 방식"}」으로 줘요</span><span className="mt-0.5 block text-muted-foreground">법 기준 <Won n={law} /> · 지금 방식 <Won n={old} /></span></span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            )}
          </Card>
        )}
        {run?.status === "작성중" && warns.length > 0 && <details className="rounded-3xl border bg-card px-4 py-3 sm:px-5"><summary className="min-h-8 cursor-pointer text-[15px] font-semibold leading-8">알고 넘어갈 것 {warns.length}가지</summary><div className="mt-2 space-y-2 pb-1">{warns.map((c) => <CheckNote key={c.key + c.text} c={c} />)}</div></details>}
        {run?.status === "작성중" && noTax && m.prev_month && m.can && <Button variant="outline" className="h-11 w-full rounded-xl sm:w-auto" disabled={last.isPending} onClick={() => last.mutate({ p_run: run.id, p_rev: run.rev, p: { op: "itax_last" } }, { onSuccess: () => toast.success("과세 금액이 그대로인 사람만 지난달 소득세를 넣었어요") })}>월급이 그대로인 사람은 {monthShort(m.prev_month)} 소득세로 채우기</Button>}

        {run && m.slips.length > 0 && <People m={m} current={slip} onOpen={setSlip} tools={<TableTools onExcel={() => void excel()} onPrint={() => void print()} busy={log.isPending} />} groups={[
          { title: m.prev_month ? `${monthShort(m.prev_month)}과 달라진 사람` : "처음 계산한 사람", list: changed },
          { title: `${m.prev_month ? monthShort(m.prev_month) : "지난달"}과 같은 사람`, list: same },
        ]} />}
      </div>
      {current && <SlipDialog key={current.id} m={m} slip={current} onClose={() => setSlip(null)} />}
      {open === "tax" && <TaxDialog m={m} onClose={() => setOpen(null)} />}
      {open === "confirm" && <ConfirmPayDialog m={m} onClose={() => setOpen(null)} onDone={() => setOpen(null)} />}
      {open === "issue" && <IssueDialog m={m} onClose={() => setOpen(null)} onDone={() => setOpen(null)} />}
      {open === "pay" && <TransferDialog m={m} onClose={() => setOpen(null)} onDone={() => setOpen(null)} />}
      {open === "basis" && <BasisDialog m={m} law={law} old={old} onClose={() => setOpen(null)} />}
      {open === "log" && <PayDialog title="누가 언제 했는지" onClose={() => setOpen(null)}><ul className="divide-y rounded-2xl border">{m.log.map((g, i) => <li key={i} className="px-3.5 py-2.5 text-sm"><span className="font-semibold">{g.action}</span> <span className="text-muted-foreground">{g.who} · {atText(g.at)}</span>{g.note && <span className="block text-muted-foreground">{g.note}</span>}</li>)}</ul></PayDialog>}
      {open === "reopen" && <ReasonDialog title="금액 확정을 풀까요?" hint="다시 고칠 수 있게 돼요. 푼 사람과 이유가 기록에 남아요." label="푸는 이유" button="확정 풀기" busy={undo.reopen.isPending} onClose={() => setOpen(null)} onSubmit={(r) => undo.reopen.mutate({ p_run: run!.id, p_reason: r }, { onSuccess: () => { toast.success("확정을 풀었어요"); setOpen(null); } })} />}
      {open === "recall" && <ReasonDialog title="보낸 명세서를 거둘까요?" hint="아직 아무도 안 봤을 때만 돼요. 거두면 확정도 풀 수 있어요." label="거두는 이유" button="거두기" busy={undo.recall.isPending} onClose={() => setOpen(null)} onSubmit={(r) => undo.recall.mutate({ p_run: run!.id, p_reason: r }, { onSuccess: () => { toast.success("명세서를 거뒀어요"); setOpen(null); } })} />}
      {open === "unpay" && <ReasonDialog title="이체 표시를 풀까요?" hint="「보냈어요」 표시만 지워요. 은행에서 보낸 돈은 그대로예요." label="푸는 이유" button="표시 풀기" busy={undo.unpay.isPending} onClose={() => setOpen(null)} onSubmit={(r) => undo.unpay.mutate({ p_run: run!.id, p_slips: null, p_reason: r }, { onSuccess: () => { toast.success("이체 표시를 풀었어요"); setOpen(null); } })} />}
    </HideWon.Provider>
  );
}

type Line = { head: string; n: number } | Slip;
const isHead = (r: Line): r is { head: string; n: number } => "head" in r;
/** 사람 줄에서만 값을 꺼낸다 (묶음 머리 줄은 빈칸) */
const of = <T,>(f: (s: Slip) => T) => (r: Line): T | null => (isHead(r) ? null : f(r));

/** 종이에 찍는 임금대장: 한 줄에 한 사람, 공제를 4대 보험·세금·그 밖으로 나눈다 (가로) */
function paperCols(m: PayMonth): BookCol<Slip>[] {
  const run = m.run!, foot = runFoot(m.slips);
  return [
    { key: "name", head: "이름", grow: true, value: (s) => s.emp_name },
    { key: "branch", head: "지점", width: "3.75rem", value: (s) => s.branch ?? "" },
    { key: "job", head: "하는 일", width: "5rem", value: (s) => s.job ?? "" },
    { key: "days", head: "일한 날", width: "5rem", align: "right", value: (s) => (s.work_days ? `${s.work_days}일` : "-") },
    { key: "gross", head: "지급 합계", num: true, value: (s) => s.gross, foot: run.gross },
    { key: "insure", head: "4대 보험", num: true, value: (s) => runRow(s).insure, foot: foot.insure },
    { key: "tax", head: "소득세·지방세", num: true, value: (s) => runRow(s).tax, foot: foot.tax },
    { key: "etc", head: "그 밖의 공제", num: true, value: (s) => runRow(s).etc, foot: foot.etc },
    { key: "cut", head: "공제 합계", num: true, value: (s) => s.deducted, foot: run.deducted },
    { key: "net", head: "줄 돈", num: true, value: (s) => s.net, foot: run.net },
  ];
}

/** 사람 표: 지난달과 달라진 사람이 위, 같은 사람이 아래. 줄을 누르면 그 사람의 명세서 */
function People({ groups, m, current, onOpen, tools }: { groups: { title: string; list: Slip[] }[]; m: PayMonth; current: string | null; onOpen: (id: string) => void; tools: React.ReactNode }) {
  const hide = useContext(HideWon), run = m.run!;
  const rows = useMemo<Line[]>(() => groups.filter((g) => g.list.length).flatMap((g) => [{ head: g.title, n: g.list.length }, ...g.list]), [groups]);
  const chips = (s: Slip) => {
    const bad = m.checks.filter((c) => c.employee_id === s.employee_id && c.level === "block");
    return <>
      {bad.length > 0 && <Chip tone="red">{bad[0].key === "itax" ? "소득세 넣기" : `볼 것 ${bad.length}`}</Chip>}
      {s.question && !s.answer && <Chip tone="blue">물어봄</Chip>}
      {s.issued_at && (s.first_viewed_at || s.issued_how === "종이" ? <Chip tone="green">받음</Chip> : <Chip>안 봄</Chip>)}
      {s.issued_at && !s.paid && s.net > 0 && <Chip tone="amber">이체 전</Chip>}
    </>;
  };
  const note = (s: Slip) => {
    const diff = changesOf(s);
    return diff == null ? [s.branch, s.job, m.prev_month ? "새로 들어감" : null].filter(Boolean).join(" · ")
      : diff.length ? <>{diff.slice(0, 2).map((d, i) => <span key={d.name}>{i > 0 && ", "}{d.name} <Won n={d.diff} sign={signed} /></span>)}{diff.length > 2 && ` 외 ${diff.length - 2}`}</> : [s.branch, s.job].filter(Boolean).join(" · ");
  };
  const amt = (key: string, head: string, f: (s: Slip) => number, foot: number, strong?: boolean): BookCol<Line> => ({ key, head, num: true, width: "7rem", value: of(f), foot: hide ? HIDDEN : foot, cell: (r) => (isHead(r) ? null : <Amt v={f(r)} className={strong ? "font-bold" : undefined} />) });
  const cols: BookCol<Line>[] = [
    { key: "name", head: "이름", grow: true, value: (r) => (isHead(r) ? `${r.head} ${r.n}명` : r.emp_name),
      cell: (r) => (isHead(r) ? <>{r.head} <span className="font-semibold text-muted-foreground">{r.n}명</span></> : <span className="flex items-center gap-1.5 overflow-hidden"><span className="shrink-0 font-semibold">{r.emp_name}</span>{chips(r)}</span>) },
    { key: "note", head: "달라진 것 · 지점", width: "15rem", value: of((s) => slipState(s)), cell: (r) => (isHead(r) ? null : <span className="text-muted-foreground">{note(r)}</span>), noPrint: true },
    amt("gross", "지급 합계", (s) => s.gross, run.gross), amt("cut", "공제 합계", (s) => s.deducted, run.deducted), amt("net", "줄 돈", (s) => s.net, run.net, true),
  ];
  return (
    <section className="min-w-0 space-y-2" aria-label="사람별 급여">
      <div className="flex items-center gap-2"><h2 className="min-w-0 flex-1 text-[17px] font-bold">사람별 급여 <span className="text-sm font-semibold text-muted-foreground">{m.slips.length}명</span></h2>{tools}</div>
      <BookTable<Line> label="급여대장" cols={cols} rows={rows} rowKey={(r) => (isHead(r) ? `head:${r.head}` : r.id)} kind={(r) => (isHead(r) ? "group" : undefined)} onOpen={(r) => { if (!isHead(r)) onOpen(r.id); }} current={current}
        footLabel={`합계 ${m.slips.length}명`} maxHeight="none"
        renderCard={(r) => (isHead(r) ? <span className="min-w-0 flex-1 font-bold">{r.head} <span className="text-sm font-semibold text-muted-foreground">{r.n}명</span></span> : (
          <>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5"><span className="text-[15px] font-semibold">{r.emp_name}</span>{chips(r)}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{note(r)}</span>
            </span>
            <Won n={r.net} className="shrink-0 text-[15px] font-bold" /><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </>
        ))} />
    </section>
  );
}

const BASIS: { v: OtBasis; t: string; d: string }[] = [
  { v: "법", t: "법 기준", d: "하루 8시간·주 40시간을 넘은 시간 1.5배, 밤 0.5배 더, 휴일은 1.5배(8시간 넘으면 2배)" },
  { v: "큰 쪽", t: "사람마다 큰 쪽", d: "법 기준과 지금 방식 가운데 많은 금액. 아무도 지금보다 덜 받지 않아요" },
  { v: "지금 방식", t: "지금 방식", d: "주 40시간 넘은 시간 × 직원마다 정한 시급. 법 기준보다 적으면 나머지를 더 줘야 할 수 있어요" },
];
function BasisDialog({ m, law, old, onClose }: { m: PayMonth; law: number; old: number; onClose: () => void }) {
  const run = m.run!, edit = m.can && run.status === "작성중";
  const [b, setB] = useState<OtBasis>(run.basis), [on, setOn] = useState(run.pay_date);
  const call = useCall("prepare_payroll"), best = m.slips.reduce((a, s) => a + Math.max(s.law_pay, s.old_pay), 0), sums: Record<OtBasis, number> = { 법: law, "지금 방식": old, "큰 쪽": best };
  const less = m.slips.filter((s) => s.old_pay < s.law_pay);
  return (
    <PayDialog title="월급날·수당 방식" onClose={onClose} saving={call.isPending} saveLabel={edit ? "바꾸고 다시 계산" : undefined} hint="이 달에만 바뀌어요. 늘 쓰는 방식은 「요율·설정」에서 정해요."
      onSave={edit ? () => call.mutate({ p_company: run.company_id, p_month: run.pay_month, p_pay_date: on, p_basis: b }, { onSuccess: () => { toast.success("다시 계산했어요"); onClose(); } }) : undefined}>
      {edit && <Field label="월급날"><Input type="date" value={on} onChange={(e) => setOn(e.target.value)} className="h-11 rounded-xl" /></Field>}
      <div className="space-y-2">{BASIS.map((x) => (
        <button key={x.v} type="button" disabled={!edit} aria-pressed={b === x.v} onClick={() => setB(x.v)} className={cn("w-full rounded-2xl border px-4 py-3 text-left", b === x.v && "border-primary bg-primary/[0.06]")}>
          <span className="flex items-baseline justify-between gap-2"><span className="font-bold">{x.t}</span><Won n={sums[x.v]} className="font-bold" /></span><span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground [word-break:keep-all]">{x.d}</span></button>))}</div>
      {less.length > 0 && <Note tone="warn">지금 방식이 법 기준보다 적은 사람: {less.map((s) => s.emp_name).join(", ")}</Note>}
      <ul className="divide-y rounded-2xl border text-sm">
        <li className="grid grid-cols-[1fr_auto_auto] gap-3 px-3.5 py-2 text-xs font-semibold text-muted-foreground"><span>이름</span><span className="w-24 text-right">법 기준</span><span className="w-24 text-right">지금 방식</span></li>
        {m.slips.filter((s) => s.law_pay || s.old_pay).map((s) => <li key={s.id} className="grid grid-cols-[1fr_auto_auto] gap-3 px-3.5 py-2.5"><span className="truncate font-medium">{s.emp_name}</span><Won n={s.law_pay} className={cn("w-24 text-right", s.law_pay > s.old_pay && "font-bold")} /><Won n={s.old_pay} className={cn("w-24 text-right", s.old_pay > s.law_pay && "font-bold")} /></li>)}
      </ul>
      <p className="flex gap-2 text-xs leading-relaxed text-muted-foreground"><BookLock className="mt-0.5 h-3.5 w-3.5 shrink-0" />어느 쪽으로 줄지는 회사가 정하고, 노무사에게 한 번 확인받아 주세요.</p>
    </PayDialog>
  );
}
