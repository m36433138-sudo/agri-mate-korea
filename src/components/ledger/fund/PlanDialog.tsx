import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Note } from "@/components/accounting/AccParts";
import { Chip } from "@/components/bank/BankParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import { PLAN_GROUPS, addDays, emptyPlan, md, planAmount, planDates, planForm, planPayload, planProblems, type FundPlan, type PlanForm } from "@/lib/funds";
import { cn } from "@/lib/utils";
import { money } from "../frame";
import { usePlanDelete, usePlanSave } from "./fundData";

type Props = { plan: FundPlan | null; day: string; dir?: "in" | "out"; today: string; companies: { id: string; name: string }[]; canWrite: boolean; onClose: () => void };
/** 금액 칸: 쉼표를 찍고, 「+」를 누르면 000 이 붙는다 (천 원 단위로 빨리 적기) */
const typed = (s: string) => { const d = s.replace(/\+/g, "000").replace(/[^0-9]/g, "").slice(0, 11); return d ? Number(d).toLocaleString("ko-KR") : ""; };

/**
 * 자금계획 한 줄 적기·고치기: 들어올 돈인지 나갈 돈인지, 날짜, 무슨 돈인지, 금액, (매달 되풀이).
 * 여기 적는 것은 계획일 뿐이라 장부·통장·미수금 어디에도 들어가지 않는다. 실제로 오간 뒤에는 「끝냄」으로 예상에서 뺀다.
 */
export function PlanDialog({ plan, day, dir, today, companies, canWrite, onClose }: Props) {
  const [f, setF] = useState<PlanForm>(() => (plan ? { ...planForm(plan), amount: plan.amount.toLocaleString("ko-KR") } : emptyPlan(day, dir)));
  const [sure, setSure] = useState(false);
  const save = usePlanSave(), remove = usePlanDelete();
  const guard = useUnsavedGuard({ open: true, snapshot: JSON.stringify(f), onClose });
  const set = (p: Partial<PlanForm>) => setF((x) => ({ ...x, ...p }));
  const problems = canWrite ? planProblems(f) : ["계획을 적을 권한이 없어요 (통장·자금 관리)"], amt = planAmount(f.amount);
  const next = f.repeat === "monthly" && /^\d{4}-\d{2}-\d{2}$/.test(f.on) ? planDates({ on: f.on, repeat: "monthly", until: f.until || null }, f.on, addDays(f.on, 365)) : [];
  const busy = save.isPending || remove.isPending;
  const run = () => save.mutate(planPayload(f), {
    onSuccess: () => { toast.success(plan ? "계획을 고쳤어요" : `${md(f.on)} ${f.dir === "in" ? "들어올 돈" : "나갈 돈"} ${money(amt)}원을 적었어요`, { description: "예상 잔액에 바로 들어가요. 장부나 통장에는 적히지 않아요." }); onClose(); },
    onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
  });
  const drop = () => plan && remove.mutate({ id: plan.id, rev: plan.rev }, { onSuccess: () => { toast.success("계획을 지웠어요"); onClose(); }, onError: (e: Error) => toast.error("지우지 못했어요", { description: e.message }) });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) guard.requestClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={plan ? "자금계획 고치기" : "자금계획 적기"} onClose={guard.requestClose} onSave={run} saving={save.isPending} saveDisabled={problems.length > 0 || busy} blockedReasons={problems} />
        <DialogDescription className="sr-only">앞으로 들어오거나 나갈 돈을 적어요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="구분">
            {([["out", "0. 지급 (나갈 돈)"], ["in", "1. 입금 (들어올 돈)"]] as const).map(([d, label]) => (
              <button key={d} type="button" aria-pressed={f.dir === d} disabled={!canWrite} onClick={() => set({ dir: d, grp: PLAN_GROUPS[d].includes(f.grp) ? f.grp : "" })}
                className={cn("min-h-11 rounded-xl border px-2 py-2 text-sm font-semibold disabled:opacity-50", f.dir === d ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground")}>{label}</button>
            ))}
          </div>
          <div className="space-y-1.5"><Label htmlFor="plan-on">일자</Label><Input id="plan-on" type="date" className="h-11" value={f.on} disabled={!canWrite} onChange={(e) => set({ on: e.target.value })} />
            {f.on && f.on < today && <p className="text-xs text-amber-700 dark:text-amber-300">지난 날짜예요. 나갈 돈이면 「기한 지남」으로 오늘에 얹혀 보여요.</p>}</div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">자금항목 (선택)</p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="자금항목">{PLAN_GROUPS[f.dir].map((g) => <Chip key={g} on={f.grp === g} disabled={!canWrite} onClick={() => set({ grp: f.grp === g ? "" : g })}>{g}</Chip>)}</div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="plan-title">적요 (무슨 돈인지)</Label><Input id="plan-title" className="h-11" maxLength={60} placeholder={f.dir === "out" ? "예: 창고 임차료, 부가세 납부" : "예: 보조금, 보험금"} value={f.title} disabled={!canWrite} onChange={(e) => set({ title: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="plan-amt">금액</Label>
            <Input id="plan-amt" inputMode="numeric" autoComplete="off" placeholder="0" className="h-12 text-right text-lg font-bold tabular-nums" value={f.amount} disabled={!canWrite} onChange={(e) => set({ amount: typed(e.target.value) })} />
            <p className="text-xs text-muted-foreground">「+」를 누르면 000 이 붙어요.</p></div>
          {companies.length > 1 && (
            <div className="space-y-1.5"><p className="text-sm font-medium">사업자 (선택)</p>
              <Select value={f.company_id || "all"} onValueChange={(x) => set({ company_id: x === "all" ? "" : x })} disabled={!canWrite}>
                <SelectTrigger aria-label="사업자" className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">정하지 않음</SelectItem>{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select></div>
          )}
          <div className="space-y-2 rounded-xl border p-3">
            <div className="flex items-center justify-between gap-3"><Label htmlFor="plan-rep" className="text-sm font-medium">매달 되풀이 (정기자금)</Label><Switch id="plan-rep" checked={f.repeat === "monthly"} disabled={!canWrite} onCheckedChange={(on) => set({ repeat: on ? "monthly" : "none" })} /></div>
            {f.repeat === "monthly" && <>
              <div className="space-y-1.5"><Label htmlFor="plan-until" className="text-xs text-muted-foreground">끝낼 날 (비우면 1년)</Label><Input id="plan-until" type="date" className="h-10" value={f.until} min={f.on} disabled={!canWrite} onChange={(e) => set({ until: e.target.value })} /></div>
              {next.length > 0 && <p className="text-xs text-muted-foreground">이렇게 잡혀요: {next.slice(0, 5).map(md).join(", ")}{next.length > 5 ? ` … 모두 ${next.length}번` : ""}. 그 달에 없는 날은 말일로 가요.</p>}
            </>}
          </div>
          <div className="space-y-1.5"><Label htmlFor="plan-memo">메모 (선택)</Label><Textarea id="plan-memo" rows={2} maxLength={200} value={f.memo} disabled={!canWrite} onChange={(e) => set({ memo: e.target.value })} /></div>
          {plan && <div className="flex items-center justify-between gap-3 rounded-xl border p-3"><div className="min-w-0"><Label htmlFor="plan-done" className="text-sm font-medium">끝냄</Label><p className="text-xs text-muted-foreground">실제로 오갔거나 없던 일이 됐으면 켜요. 예상 잔액에서 빠져요.{plan.repeat === "monthly" ? " 매달 되풀이하는 것은 남은 달이 모두 빠져요." : ""}</p></div><Switch id="plan-done" checked={f.done} disabled={!canWrite} onCheckedChange={(done) => set({ done })} /></div>}
          <Note>여기 적는 것은 계획이에요. 장부, 통장, 미수금 어디에도 들어가지 않고 「예상 잔액」에만 쓰여요. 입금 약속, 거래처 결제일, 어음, 대출 이자는 전산이 이미 알고 있으니 다시 적지 않아요(두 번 세요).</Note>
          {plan?.created_by_name && <p className="text-xs text-muted-foreground">적은 사람 {plan.created_by_name}</p>}
          {plan && canWrite && (sure ? (
            <div className="space-y-2 rounded-xl bg-muted/50 p-3 text-sm">
              <p>이 계획을 지울까요?{plan.repeat === "monthly" ? " 매달 되풀이하는 것이 모두 없어져요." : ""} 되살릴 수 없어요.</p>
              <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setSure(false)}>그만두기</Button><Button size="sm" variant="destructive" disabled={busy} onClick={drop}>지우기</Button></div>
            </div>
          ) : <Button variant="outline" className="text-destructive" onClick={() => setSure(true)}><Trash2 className="mr-1 h-4 w-4" />이 계획 지우기</Button>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
