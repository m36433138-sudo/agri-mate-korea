import { useState } from "react";
import { RefreshCw, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MjReconcileDialog } from "@/components/receivables/MjReconcileDialog";
import { useMjSyncState } from "@/components/receivables/receivableData";
import { cn } from "@/lib/utils";

/** 미수금 관리 맨 위: 천년경영 원장 기준일과 앱 미수금을 언제 맞췄는지, 새 원장이 있으면 맞추기 */
export function MjSyncBanner({ canManage }: { canManage: boolean }) {
  const { data } = useMjSyncState();
  const [open, setOpen] = useState(false);
  if (!data?.asOf) return null;
  const { last, asOf } = data;
  const stale = !last || last.as_of < asOf;
  const when = last ? new Date(last.synced_at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : null;
  return (
    <div className={cn("rounded-2xl border px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm",
      stale ? "border-amber-500/40 bg-amber-500/10" : "border-border/70 bg-card")}>
      <Scale className={cn("h-4 w-4 shrink-0", stale ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")} />
      <p className="flex-1 min-w-[12rem]">
        {!last ? <><b>천년경영 미수가 아직 앱 미수금에 안 들어왔어요.</b> 맞추면 손님마다 천년경영 잔액이 미수금으로 들어와요.</>
          : stale ? <><b>새 원장({asOf})이 있어요.</b> 미수금은 {last.as_of} 원장 기준이에요 — 맞춰 주세요.</>
          : <>천년경영 원장 <b>{asOf}</b> 기준으로 맞춰져 있어요 <span className="text-muted-foreground">· {when}{last.synced_by_name ? ` ${last.synced_by_name}` : ""}</span></>}
      </p>
      {canManage && (
        <Button size="sm" variant={stale ? "default" : "outline"} className="gap-1.5 rounded-full" onClick={() => setOpen(true)}>
          <RefreshCw className="h-3.5 w-3.5" />{stale ? "천년경영 미수와 맞추기" : "다시 맞추기"}
        </Button>
      )}
      {canManage && <MjReconcileDialog open={open} onOpenChange={setOpen} />}
    </div>
  );
}
