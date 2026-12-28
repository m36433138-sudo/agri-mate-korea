import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Check, CircleAlert, CircleCheckBig, Info, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useUserRole } from "@/hooks/useUserRole";
import { savedView, type SavedInput, type SavedLine } from "@/lib/afterSave";
import { loadFacts } from "@/components/guide/afterSaveData";
import { savedOff, setSavedOff } from "@/lib/guideBus";
import { cn } from "@/lib/utils";

const TONE: Record<SavedLine["tone"], { icon: typeof Check; cls: string }> = {
  done: { icon: Check, cls: "text-emerald-600 dark:text-emerald-400" },
  todo: { icon: CircleAlert, cls: "text-amber-600 dark:text-amber-400" },
  note: { icon: Info, cls: "text-muted-foreground" },
};

/** 저장 뒤 「전산이 이렇게 처리했어요」: 방금 저장된 것을 다시 읽어 무엇이 바뀌었는지와 다음 할 일을 보여 준다 */
export default function AfterSaveDialog({ input, stamp, open, onOpenChange }: {
  input: SavedInput; stamp: number; open: boolean; onOpenChange: (v: boolean) => void;
}) {
  const navigate = useNavigate();
  const { hasPermission } = useUserRole();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["after-save", stamp],
    queryFn: () => loadFacts(input),
    staleTime: Infinity,
    retry: 1,
  });
  const view = data ? savedView(data, {
    money: hasPermission("manage_receivables"), purchases: hasPermission("manage_purchases"),
    parts: hasPermission("view_parts"), machines: hasPermission("add_machines") || hasPermission("edit_machines"),
  }) : null;
  const go = (to: string) => { onOpenChange(false); navigate(to); };
  const mute = () => { setSavedOff([...savedOff(), input.kind]); onOpenChange(false); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="flex items-start gap-3 px-5 pb-3 pr-12 pt-5">
          <CircleCheckBig className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <div className="min-w-0">
            <DialogTitle className="text-lg leading-snug">{view?.title ?? "저장했어요"}</DialogTitle>
            <DialogDescription className="mt-0.5">전산이 이렇게 처리했어요</DialogDescription>
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4">
          {isLoading && <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> 바뀐 내용을 확인하고 있어요</p>}
          {isError && <p className="py-2 text-sm text-muted-foreground">저장은 끝났어요. 바뀐 내용만 불러오지 못했으니 해당 화면에서 확인해 주세요.</p>}
          {view && (
            <ul className="space-y-2.5">
              {view.lines.map((l) => {
                const t = TONE[l.tone];
                return (
                  <li key={l.text} className="flex gap-2.5 text-[15px] leading-relaxed">
                    <t.icon className={cn("mt-1 h-4 w-4 shrink-0", t.cls)} aria-hidden />
                    <span className={cn("min-w-0 flex-1", l.tone === "note" && "text-sm text-muted-foreground")}>{l.text}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {view?.balance && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-2xl bg-muted/60 px-4 py-3">
              <span className="text-sm text-muted-foreground">{view.balance.amount < 0 ? `${view.balance.name}님이 더 낸 돈` : `지금 ${view.balance.name}님이 낼 돈`}</span>
              <b className="text-lg tabular-nums">{Math.abs(view.balance.amount).toLocaleString("ko-KR")}원</b>
            </div>
          )}
        </div>
        <div className="space-y-2 border-t px-5 pt-3 pb-[max(0.75rem,var(--sab,0px))]">
          {view && view.next.length > 0 && (
            <div className="grid gap-2">
              {view.next.map((a) => <Button key={a.to} variant="outline" className="h-11 w-full rounded-xl" onClick={() => go(a.to)}>{a.label}</Button>)}
            </div>
          )}
          <Button className="h-12 w-full rounded-xl text-base" onClick={() => onOpenChange(false)}>확인</Button>
          {view?.undo && <Button variant="ghost" className="h-10 w-full rounded-xl text-destructive hover:text-destructive" onClick={() => go(view.undo!.to)}>{view.undo.label}</Button>}
          <button type="button" onClick={mute} className="mx-auto block px-3 py-1 text-xs text-muted-foreground underline-offset-4 hover:underline">이 안내 다음부터 안 보기</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
