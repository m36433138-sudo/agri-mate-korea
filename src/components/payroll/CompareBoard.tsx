/** 세무사 급여대장과 두 달 나란히 맞춰 보기. 처음 두 달이 다 맞으면 그때부터 전산 금액을 믿고 쓴다 */
import { useMemo, useState } from "react";
import { ChevronRight, ClipboardPaste } from "lucide-react";
import { toast } from "sonner";
import { BookTable, money, printBook, type BookCol } from "@/components/ledger/frame";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { COMPARE_ITEMS, compareFull, compareSlip, compareSummary, monthLabel, monthShort, oursOf, readCompareTable, shiftMonth, signed, type Amounts, type PayMonth, type Slip } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { Card, Chip, Field, Note, PayDialog, Won, WonInput } from "./PayParts";
import { forPaper } from "./paper";
import { Amt, TableTools } from "./PayTables";
import { useCall, usePayMonth } from "./payrollData";

export function CompareBoard({ m, company, month }: { m: PayMonth | undefined; company: string; month: string }) {
  const { data: before } = usePayMonth(company, shiftMonth(month, -1));
  const [open, setOpen] = useState<string | null>(null), [paste, setPaste] = useState(false), log = useCall("log_payroll_export");
  if (!m) return <Skeleton className="h-80 rounded-3xl" />;
  if (!m.run) return <Card><h2 className="text-lg font-bold">{monthLabel(month)}은 아직 계산하기 전이에요</h2><p className="mt-1 text-[15px] text-muted-foreground">급여대장에서 계산한 뒤에 세무사 금액과 맞춰 봐요.</p></Card>;
  const side = [...(before?.run ? [{ month: before.month, sum: compareSummary(before.slips) }] : []), { month, sum: compareSummary(m.slips) }], slip = m.slips.find((s) => s.id === open);
  const good = side.length === 2 && side.every((x) => x.sum.ok);
  const state = (s: Slip) => { const off = compareSlip(s).filter((x) => x.diff !== 0).length; return !s.compare ? "안 넣음" : off ? `다름 ${off}` : compareFull(s) ? "같음" : "합계 안 넣음"; };
  const theirs = (s: Slip) => s.compare?.amounts.net ?? null;   // 세무사 줄 돈을 안 적었으면 모름(null). 0 으로 치지 않는다
  const offText = (s: Slip) => compareSlip(s).filter((x) => x.diff !== 0).map((x) => `${x.label} ${x.diff > 0 ? "+" : ""}${money(x.diff)}`).join(", ");
  const cols: BookCol<Slip>[] = [
    { key: "name", head: "이름", grow: true, value: (s) => s.emp_name, cell: (s) => { const off = compareSlip(s).filter((x) => x.diff !== 0);
      return <span className="flex items-center gap-1.5 overflow-hidden"><span className="shrink-0 font-semibold">{s.emp_name}</span>{!s.compare ? <Chip>안 넣음</Chip> : off.length ? <Chip tone={s.compare.reason ? "gray" : "amber"}>다름 {off.length}</Chip> : compareFull(s) ? <Chip tone="green">같음</Chip> : <Chip>합계 안 넣음</Chip>}</span>; } },
    { key: "state", head: "맞춰 본 결과", width: "6rem", value: state },
    { key: "off", head: "다른 칸 (세무사 − 전산)", width: "15rem", value: offText, cell: (s) => <span className="text-muted-foreground" title={offText(s) || undefined}>{offText(s)}</span> },
    { key: "ours", head: "전산 줄 돈", num: true, width: "7rem", value: (s) => s.net },
    { key: "theirs", head: "세무사 줄 돈", num: true, width: "7rem", value: theirs, cell: (s) => <Amt v={theirs(s)} unknown="안 넣음" /> },
    { key: "diff", head: "차이", num: true, width: "6.5rem", value: (s) => (theirs(s) == null ? null : theirs(s)! - s.net), cell: (s) => <Amt v={theirs(s) == null ? null : theirs(s)! - s.net} tone="sign" /> },
    { key: "why", head: "까닭", width: "10rem", value: (s) => s.compare?.reason ?? "" },
  ];
  const shownCols = cols.filter((c) => c.key !== "state");
  const print = async () => {
    try { await log.mutateAsync({ p_run: m.run!.id, p_what: "세무사와 맞춰 보기 인쇄" }); } catch { return; }
    printBook({ title: "세무사 급여대장과 맞춰 보기", company: m.company?.name, period: monthLabel(month), sub: `${m.slips.length}명 가운데 ${compareSummary(m.slips).filled}명 넣음`, landscape: true, cols: forPaper(cols, 1.25, { state: "8.5rem" }), rows: m.slips,
      notes: ["「세무사 줄 돈」과 「차이」가 빈칸이면 세무사 금액을 아직 안 넣은 거예요.", "실제로 줄 돈(차인지급액)이나 지급·공제 합계까지 넣어야 「같음」이 돼요."] });
  };
  return (
    <div className="space-y-4">
      <Card>
        <h2 className="text-lg font-bold">{good ? "두 달이 모두 맞아요" : "세무사 급여대장과 맞춰 봐요"}</h2>
        <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground [word-break:keep-all]">{good ? "이제 전산 금액으로 월급을 줘도 돼요. 세무사에게도 그렇게 하겠다고 말해 주세요." : "처음 두 달은 세무사가 준 금액으로 월급을 주고, 전산 금액이 같은지만 봐요. 두 달 내리 맞으면 그때 바꿔요."}</p>
        <div className={cn("mt-3 grid gap-2.5", side.length === 2 && "grid-cols-2")}>{side.map((x) => (
          <div key={x.month} className="rounded-2xl bg-foreground/[0.04] px-3.5 py-3"><p className="text-[13px] text-muted-foreground">{monthShort(x.month)}</p>
            <p className="mt-0.5 text-lg font-bold">{!x.sum.filled ? "아직 안 넣음" : x.sum.diffs ? `다른 칸 ${x.sum.diffs}개` : x.sum.ok ? "모두 같음" : x.sum.filled < x.sum.people ? "넣는 중" : "합계가 빠짐"}</p><p className="text-xs text-muted-foreground">{x.sum.people}명 가운데 {x.sum.filled}명 넣음</p></div>))}</div>
        {side.some((x) => x.sum.filled > 0 && x.sum.full < x.sum.filled) && <Note className="mt-3">실제로 줄 돈(차인지급액)이나 지급·공제 합계까지 넣어야 「같음」이 돼요. 소득세만 옮겨 적은 것은 맞춰 본 것이 아니에요.</Note>}
        {m.can && <Button className="mt-4 h-12 w-full gap-2 rounded-2xl text-base font-bold sm:w-auto sm:px-6" onClick={() => setPaste(true)}><ClipboardPaste className="h-5 w-5" />세무사 엑셀 붙여 넣기</Button>}
      </Card>
      <section className="min-w-0 space-y-2" aria-label="사람마다">
        <div className="flex items-center gap-2"><h3 className="min-w-0 flex-1 text-[17px] font-bold">{monthShort(month)} 사람마다</h3><TableTools onPrint={() => void print()} busy={log.isPending} /></div>
        <BookTable<Slip> label="세무사와 맞춰 보기" cols={shownCols} rows={m.slips} rowKey={(s) => s.id} onOpen={(s) => setOpen(s.id)} current={open} maxHeight="none"
          renderCard={(s) => {
            const off = compareSlip(s).filter((x) => x.diff !== 0);
            return (<>
              <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">{s.emp_name}{!s.compare ? <Chip>안 넣음</Chip> : off.length ? <Chip tone={s.compare.reason ? "gray" : "amber"}>다름 {off.length}</Chip> : compareFull(s) ? <Chip tone="green">같음</Chip> : <Chip>합계 안 넣음</Chip>}</span>
                {off.length > 0 && <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{off.slice(0, 3).map((x, i) => <span key={x.key}>{i > 0 && ", "}{x.label} <Won n={x.diff} sign={signed} /></span>)}{off.length > 3 && ` 외 ${off.length - 3}`}</span>}
                {s.compare?.reason && <span className="mt-0.5 block text-[13px] text-muted-foreground">까닭: {s.compare.reason}</span>}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </>);
          }} />
      </section>
      {slip && <OneDialog key={slip.id} m={m} s={slip} onClose={() => setOpen(null)} />}
      {paste && <PasteDialog m={m} onClose={() => setPaste(false)} />}
    </div>
  );
}

function OneDialog({ m, s, onClose }: { m: PayMonth; s: Slip; onClose: () => void }) {
  const call = useCall<number>("save_payroll_compare"), [a, setA] = useState<Record<string, number | null>>({ ...s.compare?.amounts }), [why, setWhy] = useState(s.compare?.reason ?? ""), ours = oursOf(s);
  const amounts = Object.fromEntries(Object.entries(a).filter(([, v]) => v != null)) as Amounts;
  return (
    <PayDialog title={`${s.emp_name} · ${monthShort(m.month)}`} hint="세무사가 준 금액을 적으면 옆에 차이가 나와요. 모르는 칸은 비워 두세요." onClose={onClose} saving={call.isPending}
      onSave={m.can ? () => call.mutate({ p_run: m.run!.id, p_rows: [{ employee_id: s.employee_id, amounts, reason: why }], p_fill_tax: false }, { onSuccess: () => { toast.success("저장했어요"); onClose(); } }) : undefined}>
      <ul className="divide-y rounded-2xl border">
        <li className="grid grid-cols-[4.6rem_1fr_1fr] items-center gap-2 px-3 py-2 text-xs font-semibold text-muted-foreground sm:grid-cols-[7rem_1fr_1fr]"><span>항목</span><span className="text-right">전산</span><span className="text-right">세무사</span></li>
        {COMPARE_ITEMS.map((c) => { const diff = a[c.key] == null ? 0 : a[c.key]! - ours[c.key]; return (
          <li key={c.key} className="grid grid-cols-[4.6rem_1fr_1fr] items-center gap-2 px-3 py-2 sm:grid-cols-[7rem_1fr_1fr]"><span className="text-sm font-medium [word-break:keep-all]">{c.label}</span><Won n={ours[c.key]} className="text-right text-sm" />
            <span><WonInput value={a[c.key] ?? null} onChange={(n) => setA({ ...a, [c.key]: n })} label={`${c.label} 세무사 금액`} disabled={!m.can} />{diff !== 0 && <Won n={diff} sign={signed} className="mt-0.5 block text-right text-xs font-semibold text-amber-700 dark:text-amber-300" />}</span></li>); })}
      </ul>
      <Field label="다른 까닭" hint="세무사에게 물어보고 적어 두면 다음 달에 다시 안 물어도 돼요."><Input value={why} maxLength={300} disabled={!m.can} onChange={(e) => setWhy(e.target.value)} className="h-11 rounded-xl" /></Field>
    </PayDialog>
  );
}

function PasteDialog({ m, onClose }: { m: PayMonth; onClose: () => void }) {
  const [text, setText] = useState(""), draft = m.run!.status === "작성중", [tax, setTax] = useState(draft), call = useCall<number>("save_payroll_compare");
  const r = useMemo(() => (text.trim() ? readCompareTable(text, m.slips.map((s) => ({ id: s.employee_id, name: s.emp_name }))) : null), [text, m.slips]);
  const hasTax = r?.rows.some((x) => x.amounts.itax != null);
  return (
    <PayDialog wide title="세무사 엑셀 붙여 넣기" onClose={onClose} saving={call.isPending} saveLabel={r?.rows.length ? `${r.rows.length}명 넣기` : "넣기"} blocked={!r ? ["세무사 급여대장을 붙여 넣어 주세요"] : r.error ? [r.error] : !r.rows.length ? ["이름이 맞는 사람이 없어요"] : []}
      hint="세무사가 준 급여대장 엑셀을 열고, 항목 이름이 있는 줄부터 사람 줄까지 끌어서 복사(Ctrl+C)한 다음 아래에 붙여 넣어(Ctrl+V) 주세요."
      onSave={() => call.mutate({ p_run: m.run!.id, p_rows: r!.rows.map((x) => ({ employee_id: x.employee_id, amounts: x.amounts, reason: m.slips.find((s) => s.employee_id === x.employee_id)?.compare?.reason ?? null })), p_fill_tax: draft && tax && !!hasTax }, { onSuccess: (n) => { toast.success(`${n}명 금액을 넣었어요`); onClose(); } })}>
      <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} aria-label="복사한 표" placeholder="여기에 붙여 넣어 주세요" className="rounded-xl font-mono text-xs" />
      {r?.error && <Note tone="bad">{r.error}</Note>}
      {!!r?.rows.length && <>
        <p className="text-sm text-muted-foreground">찾은 칸: {r.columns.join(", ")}</p>
        <ul className="divide-y rounded-2xl border">{r.rows.map((x) => <li key={x.employee_id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"><span className="font-semibold">{x.name}</span><span className="text-right text-muted-foreground">{x.amounts.itax != null && <>소득세 <Won n={x.amounts.itax} /></>}{x.amounts.net != null && <span className="block">줄 돈 <Won n={x.amounts.net} /></span>}</span></li>)}</ul>
      </>}
      {!!r?.unknown.length && <Note tone="warn">이름을 못 찾은 줄: {r.unknown.join(", ")}. 이 줄은 넣지 않아요.</Note>}
      {draft && hasTax && <label className="flex min-h-12 items-center gap-3 rounded-2xl border px-3.5 text-[15px] font-medium"><Checkbox checked={tax} onCheckedChange={(v) => setTax(v === true)} />세무사 소득세를 우리 급여에도 넣기</label>}
    </PayDialog>
  );
}
