import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronRight, FileText } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, SectionNav } from "@/components/page/PageParts";
import { MyWork } from "@/components/payroll/MyWork";
import { Card, Chip, Note, PayDialog } from "@/components/payroll/PayParts";
import { useCall, useMyPayslip, useMyPayslips } from "@/components/payroll/payrollData";
import { PayslipView } from "@/components/payroll/PayslipView";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { atText, dayText, docTitle, monthLabel } from "@/lib/payroll";
import { MY_PAY_SECTIONS, validTab } from "@/lib/sectionTabs";

/** 내 급여: 직원 누구나 자기 명세서와 자기 근태만. 도우미는 이 화면을 읽지 못한다 */
export default function MyPayPage() {
  const [params, setParams] = useSearchParams(), tab = validTab(MY_PAY_SECTIONS, params.get("tab"));
  return (
    <div className="space-y-4" data-help-private>
      <PageHeader title="내 급여" sub="내 임금명세서와 출퇴근 기록이에요. 나만 볼 수 있어요" />
      <SectionNav label="내 급여 화면" groups={MY_PAY_SECTIONS} value={tab} onChange={(v) => setParams(v === "slips" ? {} : { tab: v }, { replace: true })} />
      {tab === "work" ? <MyWork /> : <Slips id={params.get("slip")} onOpen={(id) => setParams(id ? { slip: id } : {}, { replace: !id })} />}
    </div>
  );
}

function Slips({ id, onOpen }: { id: string | null; onOpen: (id: string | null) => void }) {
  const { data, isLoading, error } = useMyPayslips();
  return (
    <>
      {error ? <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card> : isLoading ? <Skeleton className="h-64 rounded-3xl" /> : !data?.length ? (
        <Card><div className="py-6 text-center"><FileText className="mx-auto h-9 w-9 text-muted-foreground" /><p className="mt-3 text-[17px] font-bold">아직 받은 명세서가 없어요</p><p className="mt-1 text-sm leading-relaxed text-muted-foreground [word-break:keep-all]">월급이 나오면 휴대폰 알림이 오고 여기에 쌓여요.</p></div></Card>
      ) : (
        <Card className="px-2 pb-2 sm:px-2"><ul>{data.map((s) => (
          <li key={s.id}><button type="button" onClick={() => onOpen(s.id)} className="flex min-h-16 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-foreground/[0.04]">
            <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 text-base font-semibold">{monthLabel(s.month)}{s.kind === "정정" && <Chip tone="amber">정정</Chip>}{!s.viewed && <Chip tone="blue">새 명세서</Chip>}{s.answered && <Chip tone="green">답이 왔어요</Chip>}</span><span className="mt-0.5 block text-[13px] text-muted-foreground">{s.company} · 월급날 {dayText(s.pay_date)}</span></span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></button></li>))}</ul></Card>
      )}
      {id && <SlipDialog id={id} onClose={() => onOpen(null)} onOpen={onOpen} />}
    </>
  );
}

function SlipDialog({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const { data: d, error } = useMyPayslip(id), ask = useCall("send_payslip_question"), [text, setText] = useState(""), [open, setOpen] = useState(false);
  const send = () => ask.mutate({ p_slip: id, p_question: text }, { onSuccess: () => { toast.success("급여 담당에게 보냈어요", { description: "답이 오면 알려 드려요" }); setText(""); setOpen(false); } });
  return (
    <PayDialog title={d ? docTitle(d) : "임금명세서"} onClose={onClose}>
      {error ? <p className="text-[15px]">{(error as Error).message}</p> : !d ? <Skeleton className="h-96 rounded-3xl" /> : <>
        {d.corrections.length > 0 && <Note tone="warn">이 명세서는 뒤에 고쳤어요. <button type="button" className="font-semibold underline underline-offset-4" onClick={() => onOpen(d.corrections[d.corrections.length - 1].id)}>고친 명세서 보기</button></Note>}
        <PayslipView d={d} />
        <section className="rounded-2xl border p-4">
          {d.question && <><p className="text-sm font-bold">물어본 것 <span className="font-normal text-muted-foreground">{atText(d.question_at)}</span></p><p className="mt-1 text-[15px] leading-relaxed">{d.question}</p>
            {d.answer ? <p className="mt-2 rounded-xl bg-foreground/[0.04] px-3 py-2 text-[15px] leading-relaxed"><b>{d.answered_by}</b> {d.answer}</p> : <p className="mt-1 text-sm text-muted-foreground">답을 기다리고 있어요.</p>}</>}
          {open ? <div className="mt-3 space-y-2"><Textarea rows={3} maxLength={500} value={text} autoFocus onChange={(e) => setText(e.target.value)} placeholder="예: 셋째 주 토요일에 일한 것이 빠진 것 같아요" /><Button className="h-12 w-full rounded-xl text-[15px] font-bold" disabled={text.trim().length < 2 || ask.isPending} onClick={send}>보내기</Button></div>
            : <button type="button" onClick={() => setOpen(true)} className="min-h-11 text-[15px] font-semibold text-primary">{d.question ? "하나 더 물어보기" : "이상한 것이 있으면 물어보기"}</button>}
        </section></>}
    </PayDialog>
  );
}
