import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { callRpc } from "@/lib/callRpc";
import { HOME_LOOK, dayLabel, type DueFeedRow, type DueItem, type DueList, type DueRule } from "@/lib/due";

/** 홈 카드: 내가 볼 수 있는 기한만 (날짜 순) */
export const useDueFeed = (enabled: boolean) =>
  useQuery({ queryKey: ["due", "feed"], enabled, staleTime: 60_000, queryFn: () => callRpc<DueFeedRow[]>("due_feed", { p_days: HOME_LOOK }) });
/** 전체 목록 (한 해 남짓). all = 관리자가 다른 사람 것까지 */
export const useDueList = (all: boolean, enabled = true) =>
  useQuery({ queryKey: ["due", "list", all], enabled, staleTime: 60_000, queryFn: () => callRpc<DueList>("due_list", { p_days: 400, p_all: all }) });
export const useDueRules = (enabled: boolean) => useQuery({ queryKey: ["due", "rules"], enabled, staleTime: 60_000, queryFn: () => callRpc<DueRule[]>("due_rules_list") });
export const invalidateDue = (qc: QueryClient) => qc.invalidateQueries({ queryKey: ["due"] });

type Saved = DueItem & { next_on?: string | null };
const fail = (e: Error) => toast.error("못 했어요", { description: e.message });

/** 끝냄·해당 없음·되돌리기·미루기. 누른 뒤에는 토스트에서 바로 되돌릴 수 있다 */
export function useDueActions(onDone?: () => void) {
  const qc = useQueryClient();
  const undoStatus = (id: string) => callRpc<Saved>("set_due_status", { p_id: id, p_status: "todo" }).then(() => { invalidateDue(qc); toast.success("되돌렸어요"); }).catch(fail);
  const status = useMutation({
    mutationFn: (v: { item: DueItem; to: "done" | "skip" | "todo"; note?: string; on?: string }) =>
      callRpc<Saved>("set_due_status", { p_id: v.item.id, p_status: v.to, p_note: v.note || null, p_on: v.on || null }),
    onSuccess: (r, v) => {
      invalidateDue(qc);
      if (v.to === "todo") toast.success("되돌렸어요");
      else toast.success(v.to === "done" ? `끝냈어요 · ${v.item.title}` : `해당 없음으로 뺐어요 · ${v.item.title}`, {
        description: r.next_on ? `다음 차례는 ${dayLabel(r.next_on)}이에요` : undefined, duration: 8000,
        action: { label: "되돌리기", onClick: () => { void undoStatus(v.item.id); } },
      });
      onDone?.();
    },
    onError: fail,
  });
  const move = useMutation({
    mutationFn: (v: { item: DueItem; to: string; why?: string }) => callRpc<Saved>("move_due_item", { p_id: v.item.id, p_to: v.to, p_why: v.why || null }),
    onSuccess: (r, v) => {
      invalidateDue(qc);
      toast.success(`${dayLabel(r.due_on)}로 미뤘어요`, {
        duration: 8000,
        action: { label: "되돌리기", onClick: () => { callRpc("move_due_item", { p_id: v.item.id, p_to: v.item.due_on }).then(() => { void invalidateDue(qc); toast.success("되돌렸어요"); }).catch(fail); } },
      });
      onDone?.();
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (item: DueItem) => callRpc<null>("delete_due_item", { p_id: item.id }),
    onSuccess: (_r, item) => {
      invalidateDue(qc);
      toast.success("지웠어요", {
        duration: 8000,
        action: { label: "되살리기", onClick: () => { callRpc("save_due_item", { p: { ...item, repeat: item.repeat ?? null } }).then(() => { void invalidateDue(qc); toast.success("되살렸어요"); }).catch(fail); } },
      });
      onDone?.();
    },
    onError: fail,
  });
  return { status, move, remove, busy: status.isPending || move.isPending || remove.isPending };
}
