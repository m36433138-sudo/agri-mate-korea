import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callRpc } from "@/lib/callRpc";
import type { FlowBoardKind, FlowRun, FlowRunHead } from "@/lib/flows";

export const FLOW_KEY = ["flow"] as const;

/** 순서 하나. 정리하러 갔다가 돌아오면 숫자를 다시 센다 */
export function useFlowRun(id: string | undefined) {
  return useQuery({
    queryKey: [...FLOW_KEY, "run", id], enabled: !!id, staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true,
    queryFn: () => callRpc<FlowRun>("flow_refresh", { p_run: id }),
  });
}

export function useFlowBoard() {
  return useQuery({ queryKey: [...FLOW_KEY, "board"], staleTime: 0, refetchOnMount: "always", queryFn: () => callRpc<FlowBoardKind[]>("flow_board") });
}

/** 홈의 「하던 일」 한 줄 */
export function useMyFlows(enabled: boolean) {
  return useQuery({ queryKey: [...FLOW_KEY, "mine"], enabled, staleTime: 5 * 60_000, queryFn: () => callRpc<FlowRunHead[]>("my_flows") });
}

export function useFlowActions(id?: string) {
  const qc = useQueryClient();
  const put = (run: FlowRun) => { qc.setQueryData([...FLOW_KEY, "run", id], run); void qc.invalidateQueries({ queryKey: [...FLOW_KEY, "board"] }); void qc.invalidateQueries({ queryKey: [...FLOW_KEY, "mine"] }); };
  const reload = () => void qc.invalidateQueries({ queryKey: FLOW_KEY });
  return {
    reload,
    open: useMutation({
      mutationFn: (v: { flow: string; subject: string; title: string; company?: string | null; due?: string | null }) =>
        callRpc<string>("flow_open", { p_flow: v.flow, p_subject: v.subject, p_title: v.title, p_company: v.company ?? null, p_due: v.due ?? null }),
      onSuccess: reload,
    }),
    mark: useMutation({
      mutationFn: (v: { step: string; hash: string; mark?: "confirm" | "outside" | "skip"; note?: string; on?: string }) =>
        callRpc<FlowRun>("flow_mark", { p_run: id, p_step: v.step, p_hash: v.hash, p_mark: v.mark ?? "confirm", p_note: v.note ?? null, p_done_on: v.on ?? null }),
      onSuccess: put, onError: reload,
    }),
    undo: useMutation({ mutationFn: (v: { step: string; reason: string }) => callRpc<FlowRun>("flow_undo", { p_run: id, p_step: v.step, p_reason: v.reason }), onSuccess: put }),
    cancel: useMutation({ mutationFn: (reason: string) => callRpc<void>("flow_cancel", { p_run: id, p_reason: reason }), onSuccess: reload }),
  };
}
