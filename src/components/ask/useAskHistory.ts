import { useEffect } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/callRpc";
import { useAsk } from "@/lib/askStore";
import type { ChatRow } from "@/lib/ask";

const PAGE = 30;
/** 대화가 생기거나 끝날 때마다 목록을 새로 읽는다 */
function useFresh() {
  const { stamp } = useAsk(), qc = useQueryClient();
  useEffect(() => { if (stamp) void qc.invalidateQueries({ queryKey: ["ask", "history"] }); }, [stamp, qc]);
}

/** 내 지난 대화 (제목이나 글에서 찾기) */
export function useAskHistory(q: string, enabled = true) {
  useFresh();
  return useInfiniteQuery({
    queryKey: ["ask", "history", "list", q], enabled, initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => callRpc<ChatRow[]>("ask_history", { p_q: q, p_before: pageParam, p_limit: PAGE }),
    getNextPageParam: (last) => (last.length < PAGE ? undefined : last.at(-1)!.last_at),
  });
}

/** 홈에 보일 최근 몇 줄 */
export function useRecentChats(n: number, enabled: boolean) {
  useFresh();
  return useQuery({ queryKey: ["ask", "history", "recent", n], enabled, retry: false, queryFn: () => callRpc<ChatRow[]>("ask_history", { p_q: "", p_before: null, p_limit: n }) });
}

export async function renameChat(id: string, title: string) {
  const { error } = await supabase.from("ai_chats" as never).update({ title } as never).eq("id", id);
  if (error) throw new Error("이름을 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.");
}
export async function deleteChat(id: string) {
  const { data, error } = await supabase.from("ai_chats" as never).delete().eq("id", id).select("id");
  if (error || !(data as unknown[] | null)?.length) throw new Error("지우지 못했어요. 잠시 뒤 다시 해 주세요.");
}
