import { useMemo, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/page/PageParts";
import { useWhoName } from "@/components/audit/ChangeHistory";
import { useToast } from "@/hooks/use-toast";
import { db } from "@/components/partReceipts/receiptData";
import { restoreDeletedRow } from "@/lib/operationRows";
import {
  OP_KIND_STYLE, canRestore, opChangeLines, opDayLabel, opLogKind, opLogTitle, opTime, restoredIds, type OpLogEntry,
} from "@/lib/operationLog";
import { cn } from "@/lib/utils";
import { RotateCcw, Truck } from "lucide-react";

type ActionFilter = "all" | "등록" | "수정" | "삭제";
const PAGE = 100;

/** 작업현황판 변경 기록 (최근 것부터, 더 보기로 이어서) */
function useOperationLog(action: ActionFilter, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ["operation-log", action],
    enabled,
    staleTime: 10_000,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await db.rpc("operation_log", { p_before: pageParam, p_limit: PAGE, p_action: action === "all" ? null : action });
      if (error) throw new Error(error.message);
      return (data ?? []) as OpLogEntry[];
    },
    getNextPageParam: (last) => (last.length < PAGE ? undefined : last[last.length - 1].at),
  });
}

function BranchTag({ branch }: { branch: string | null }) {
  if (!branch) return null;
  return (
    <span className={cn(
      "text-[11px] font-bold px-2 py-0.5 rounded-full ring-1 ring-inset",
      branch === "장흥"
        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 ring-emerald-500/30"
        : "bg-violet-500/15 text-violet-700 dark:text-violet-400 ring-violet-500/30",
    )}>{branch}</span>
  );
}

/**
 * 작업현황판 「변경 기록」: 누가 올리고(등록) 고치고(수정·진행상태·지점 이동·출고 완료) 지웠는지(삭제·방문수리로 옮김).
 * 지운 작업은 「되살리기」로 같은 작업을 다시 넣는다 (방문수리로 옮긴 것은 방문수리 화면에서).
 */
export function OperationLogDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [action, setAction] = useState<ActionFilter>("all");
  const [restoring, setRestoring] = useState<number | null>(null);
  const who = useWhoName();
  const qc = useQueryClient();
  const { toast } = useToast();
  const q = useOperationLog(action, open);
  const entries = useMemo(() => (q.data?.pages ?? []).flat(), [q.data]);
  const restored = useMemo(() => restoredIds(entries), [entries]);

  const days = useMemo(() => {
    const out: { label: string; items: OpLogEntry[] }[] = [];
    for (const e of entries) {
      const label = opDayLabel(e.at);
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(e);
      else out.push({ label, items: [e] });
    }
    return out;
  }, [entries]);

  const restore = async (e: OpLogEntry) => {
    setRestoring(e.id);
    try {
      await restoreDeletedRow(e);
      toast({ title: `${e.customer_name ?? "작업"}님 작업을 되살렸어요`, description: "작업현황판에 다시 들어갔어요." });
      qc.invalidateQueries({ queryKey: ["operation-log"] });
      qc.invalidateQueries({ queryKey: ["audit-row"] });
      qc.invalidateQueries({ queryKey: ["sheets", "장흥"] });
      qc.invalidateQueries({ queryKey: ["sheets", "강진"] });
      qc.invalidateQueries({ queryKey: ["repair-notes"] });
    } catch (err) {
      toast({ title: "되살리지 못했어요", description: (err as Error).message, variant: "destructive" });
    } finally {
      setRestoring(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>작업현황판 변경 기록</DialogTitle>
          <DialogDescription>누가 올리고·고치고·지웠는지 최근 것부터 보여요. 지운 작업은 「되살리기」로 다시 넣을 수 있어요.</DialogDescription>
        </DialogHeader>

        <Segmented<ActionFilter>
          label="종류"
          value={action}
          onChange={setAction}
          options={[{ value: "all", label: "전체" }, { value: "등록", label: "올림" }, { value: "수정", label: "고침" }, { value: "삭제", label: "지움·옮김" }]}
        />

        {q.isLoading ? (
          <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
        ) : q.error ? (
          <p className="text-sm text-destructive rounded-2xl border border-destructive/40 p-4">기록을 불러오지 못했어요: {(q.error as Error).message}</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground rounded-2xl border border-dashed p-6 text-center">기록이 없어요.</p>
        ) : (
          <div className="space-y-4">
            {days.map((d) => (
              <section key={d.label}>
                <h3 className="text-xs font-semibold text-muted-foreground mb-1.5">{d.label}</h3>
                <ul className="rounded-2xl border border-border/70 bg-card divide-y divide-border/60">
                  {d.items.map((e) => {
                    const kind = opLogKind(e, restored);
                    const lines = opChangeLines(e);
                    return (
                      <li key={e.id} className="px-3.5 py-3 text-sm space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", OP_KIND_STYLE[kind])}>{kind}</span>
                          <b>{who(e.user_id)}</b>
                          <span className="text-xs text-muted-foreground tabular-nums">{opTime(e.at)}</span>
                          <span className="ml-auto"><BranchTag branch={e.branch} /></span>
                        </div>
                        <p className="font-semibold break-words">{opLogTitle(e)}</p>
                        {lines.length > 0 && (
                          <ul className="text-xs text-muted-foreground space-y-0.5">
                            {lines.slice(0, 8).map((l, i) => <li key={i} className="break-words">{l}</li>)}
                            {lines.length > 8 && <li>…외 {lines.length - 8}칸</li>}
                          </ul>
                        )}
                        {kind === "방문수리로 옮김" && (
                          <a href="/onsite-repairs" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                            <Truck className="h-3.5 w-3.5" />방문수리에서 보기
                          </a>
                        )}
                        {e.action === "삭제" && !e.moved_to_onsite && e.row_alive && (
                          <p className="text-xs text-emerald-700 dark:text-emerald-400">되살린 작업이에요.</p>
                        )}
                        {canRestore(e) && (
                          <Button size="sm" variant="outline" className="h-9 rounded-full" disabled={restoring !== null} onClick={() => void restore(e)}>
                            <RotateCcw className="h-3.5 w-3.5 mr-1" />{restoring === e.id ? "되살리는 중…" : "되살리기"}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {q.hasNextPage && (
              <div className="text-center">
                <Button variant="ghost" size="sm" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
                  {q.isFetchingNextPage ? "불러오는 중…" : "더 보기"}
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
