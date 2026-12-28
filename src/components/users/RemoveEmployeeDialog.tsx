import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { callRpc } from "@/lib/callRpc";

type Target = { id: string; name: string; is_active?: boolean | null };

/**
 * 직원 지우기: 근태·휴가·서명·계정이 이어진 직원은 지우지 못하고 「퇴사 처리」로만 간다.
 * 지울 수 있는지는 서버가 정한다 (employee_delete_check, 트리거 employees_keep_guard, migration 0139).
 */
export default function RemoveEmployeeDialog({ target, busy, onClose, onResign, onDelete }: {
  target: Target; busy: boolean; onClose: () => void; onResign: () => void; onDelete: () => void;
}) {
  const q = useQuery({
    queryKey: ["employee-delete-check", target.id], gcTime: 0, staleTime: 0, retry: false,
    queryFn: () => callRpc<{ ok: boolean; reasons: string[] }>("employee_delete_check", { p_id: target.id }),
  });
  const active = target.is_active !== false;
  const blocked = !!q.error || (q.data && !q.data.ok);
  return (
    <AlertDialog open onOpenChange={(v) => { if (!v && !busy) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{q.isLoading ? "기록이 있는지 보고 있어요" : blocked ? `${target.name} 님은 지울 수 없어요` : `${target.name} 님을 지울까요?`}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" />
                : q.error ? <p>기록이 있는지 확인하지 못했어요 ({(q.error as Error).message}). 잠시 뒤 다시 해 주세요.</p>
                : blocked ? (
                  <>
                    <p>남아 있는 기록이 같이 없어지기 때문이에요.</p>
                    <ul className="list-disc space-y-0.5 pl-5 text-left text-foreground">{q.data!.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                    <p>{active ? "그만둔 직원이면 「퇴사 처리」를 눌러 주세요. 기록은 그대로 남고, 계정으로 회사 자료를 볼 수 없게 돼요." : "이미 퇴사 처리돼 있어서 회사 자료를 볼 수 없어요. 이대로 두면 돼요."}</p>
                  </>
                ) : <p>근태·휴가·서명 같은 기록이 없어요. 잘못 등록한 직원일 때만 지워 주세요. 지우면 되돌릴 수 없어요.</p>}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{blocked && !active ? "닫기" : "취소"}</AlertDialogCancel>
          {!q.isLoading && !q.error && (blocked
            ? active && <Button disabled={busy} onClick={onResign}>{busy ? "처리 중…" : "퇴사 처리"}</Button>
            : <Button variant="destructive" disabled={busy} onClick={onDelete}>{busy ? "지우는 중…" : "지우기"}</Button>)}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
