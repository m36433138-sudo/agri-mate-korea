import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { callRpc } from "@/lib/callRpc";
import { AUDIENCE_LABEL, dayLabel, entityLabel, ruleGroups, ruleWhen, type DueRule } from "@/lib/due";
import { cn } from "@/lib/utils";
import { invalidateDue, useDueRules } from "./dueData";

/** 되풀이되는 회사 기한을 켜고 끈다 (관리자). 누르는 즉시 바뀐다 */
export function DueRulesDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { data: rules = [], isLoading, error } = useDueRules(true);
  const set = useMutation({
    mutationFn: (v: { rule: DueRule; on: boolean; audience?: string }) => callRpc<DueRule[]>("set_due_rule", { p_key: v.rule.key, p_on: v.on, p_audience: v.audience ?? null }),
    onSuccess: (list, v) => {
      qc.setQueryData(["due", "rules"], list);
      void invalidateDue(qc);
      if (!v.audience) toast.success(v.on ? `켰어요 · ${v.rule.title}` : `껐어요 · ${v.rule.title}`);
    },
    onError: (e: Error) => toast.error("바꾸지 못했어요", { description: e.message }),
  });
  const g = ruleGroups(rules);
  const row = (r: DueRule) => (
    <li key={r.key} className="border-b py-2.5 last:border-0">
      <label className="flex min-h-11 items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold leading-snug">{r.title}</span>
          <span className="block text-[13px] text-muted-foreground">{[r.area, ruleWhen(r), entityLabel(r.entity), r.on && r.next_on && `다음 ${dayLabel(r.next_on)}`].filter(Boolean).join(" · ")}</span>
        </span>
        <Switch checked={r.on} disabled={set.isPending} onCheckedChange={(v) => set.mutate({ rule: r, on: v })} aria-label={`${r.title} 켜기`} />
      </label>
      {r.hint && <p className="text-[13px] text-muted-foreground">{r.hint}</p>}
      <div className="flex min-h-10 items-center gap-3 text-xs text-muted-foreground">
        {r.source_url && <a href={r.source_url} target="_blank" rel="noreferrer" title={r.checked_on ? `${r.checked_on} 확인` : undefined} className="inline-flex min-h-10 items-center gap-1 underline underline-offset-2">근거 보기 <ExternalLink className="h-3 w-3" /></a>}
        {r.on && (
          <Select value={r.audience} onValueChange={(v) => set.mutate({ rule: r, on: true, audience: v })}>
            <SelectTrigger aria-label="누가 볼지" className="ml-auto h-9 w-auto gap-1 rounded-full px-3 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(AUDIENCE_LABEL).map(([v, l]) => <SelectItem key={v} value={v} className="min-h-10">{l}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </div>
    </li>
  );
  const part = (title: string, desc: string, list: DueRule[], hot = false) => list.length > 0 && (
    <section className={cn(hot && "rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3 pt-3")}>
      <h3 className="text-[15px] font-bold">{title}</h3>
      <p className="text-[13px] text-muted-foreground">{desc}</p>
      <ul>{list.map(row)}</ul>
    </section>
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "flex max-h-[92vh] flex-col overflow-hidden sm:max-w-lg")} onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="flex items-center gap-2 border-b pb-3 max-sm:pt-[max(0.5rem,var(--sat))]">
          <DialogTitle className="min-w-0 flex-1 text-lg">회사 기한 고르기</DialogTitle>
          <Button variant="outline" className="h-11" onClick={onClose}>닫기</Button>
        </div>
        <div className={cn(formDialogBodyClass, "flex-1 space-y-6 overflow-y-auto overflow-x-hidden pb-6")}>
          <DialogDescription>해마다 돌아오는 신고·납부와 교육이에요. 켜 두면 때가 되면 목록과 아침 알림에 나와요. 날짜가 쉬는 날이면 다음 영업일로 바꿔 보여 줘요. 우리 회사에 해당되는지는 세무사·노무사에게 확인해 주세요.</DialogDescription>
          {isLoading ? <Skeleton className="h-64 rounded-2xl" /> : error ? <p className="text-sm text-destructive">{(error as Error).message}</p> : (
            <>
              {part("먼저 골라 주세요", "우리 회사에 맞는 것 하나만 켜면 돼요.", g.pick, true)}
              {part("켜 둔 것", "필요 없으면 끄세요. 끝낸 기록은 남아요.", g.on)}
              {part("꺼 둔 것", "해당되면 켜세요.", g.off)}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
