/** 월급날 순서의 창: 저장하는 것은 급여대장과 같은 창을 그대로 쓴다. 금액은 이 창 안에서만 보인다 */
import { useState } from "react";
import { Calculator, ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmPayDialog, IssueDialog, TransferDialog } from "@/components/payroll/PayActions";
import { Won } from "@/components/payroll/PayParts";
import { useCall, usePayMonth } from "@/components/payroll/payrollData";
import { SlipDialog } from "@/components/payroll/SlipDialog";
import { TaxDialog } from "@/components/payroll/TaxDialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { changesOf, monthShort, nextStep, signed, type PayMonth } from "@/lib/payroll";
import type { FlowPartProps, FlowParts } from "./index";

const withMonth = (Dialog: (p: { m: PayMonth; onClose: () => void; onDone: () => void }) => JSX.Element) => function PaydayAction({ run, onDone, onClose }: FlowPartProps) {
  const { data: m } = usePayMonth(run.company ?? undefined, run.subject);
  return m?.run ? <Dialog m={m} onClose={onClose} onDone={onDone} /> : null;
};

/** 달라진 사람만 앞에. 누르면 그 사람의 항목을 보고 고친다 */
function Lines({ run, onDone }: FlowPartProps) {
  const { data: m, error } = usePayMonth(run.company ?? undefined, run.subject);
  const [open, setOpen] = useState<string | null>(null), [tax, setTax] = useState(false);
  const prepare = useCall<string>("prepare_payroll");
  if (error) return <p className="text-sm text-destructive">{(error as Error).message}</p>;
  if (!m) return <Skeleton className="h-24 rounded-xl" />;
  const step = nextStep(m), list = m.slips.filter((s) => s.changed), current = m.slips.find((s) => s.id === open), noTax = m.run?.status === "작성중" && m.checks.some((c) => c.key === "itax");
  const calc = () => prepare.mutate({ p_company: run.company, p_month: run.subject, p_pay_date: null, p_basis: null }, { onSuccess: () => { toast.success("계산했어요"); onDone(); } });
  return (
    <div className="space-y-2">
      {m.can && (step === "prepare" || step === "stale") && <Button variant="outline" className="h-12 w-full gap-2 rounded-xl text-[15px] font-bold" disabled={prepare.isPending} onClick={calc}>{prepare.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Calculator className="h-5 w-5" />}{step === "prepare" ? "계산하기" : "다시 계산"}</Button>}
      {m.can && noTax && <Button variant="outline" className="h-12 w-full rounded-xl text-[15px] font-bold" onClick={() => setTax(true)}>소득세 넣기</Button>}
      {m.run && !list.length && <p className="text-sm text-muted-foreground">지난달과 달라진 사람이 없어요.</p>}
      {list.length > 0 && <ul className="divide-y rounded-2xl border">{list.map((s) => {
        const diff = changesOf(s);
        return (
          <li key={s.id}><button type="button" onClick={() => setOpen(s.id)} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left hover:bg-foreground/[0.04]">
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{s.emp_name}</span>
              <span className="block text-[13px] leading-snug text-muted-foreground">{diff == null ? (m.prev_month ? "새로 들어감" : "처음 계산") : <>{diff.slice(0, 2).map((d, i) => <span key={d.name}>{i > 0 && ", "}{d.name} <Won n={d.diff} sign={signed} /></span>)}{diff.length > 2 && ` 외 ${diff.length - 2}`}</>}</span></span>
            <span className="shrink-0 text-right text-[15px] font-bold"><Won n={s.net} />{s.prev_net != null && s.prev_net !== s.net && <span className="block text-xs font-medium text-muted-foreground">{monthShort(m.prev_month!)}보다 <Won n={s.net - s.prev_net} sign={signed} /></span>}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button></li>
        );
      })}</ul>}
      {tax && <TaxDialog m={m} onClose={() => { setTax(false); onDone(); }} />}
      {current && <SlipDialog key={current.id} m={m} slip={current} onClose={() => { setOpen(null); onDone(); }} />}
    </div>
  );
}

export default {
  action: { confirm: withMonth(ConfirmPayDialog), issue: withMonth(IssueDialog), pay: withMonth(TransferDialog) },
  detail: { lines: Lines },
} satisfies FlowParts;
