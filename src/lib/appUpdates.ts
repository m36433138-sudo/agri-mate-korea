import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { db } from "@/components/partReceipts/receiptData";

export type AppUpdate = { id: string; kind: "추가" | "개선" | "수정" | "삭제"; area: string | null; title: string; body: string | null; published_on: string; created_at: string };
export const UPDATE_KINDS: AppUpdate["kind"][] = ["추가", "개선", "수정", "삭제"];

export function useAppUpdates() {
  return useQuery({
    queryKey: ["app-updates"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("app_updates").select("*").order("published_on", { ascending: false }).order("created_at", { ascending: false }).limit(300);
      if (error) throw new Error(error.message);
      return (data ?? []) as AppUpdate[];
    },
  });
}

// 이 기기에서 마지막으로 본 시각 (새 소식 숫자용)
const KEY = "appUpdates.seenAt";
const listeners = new Set<() => void>();
const readSeen = () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };
export function markUpdatesSeen() {
  try { localStorage.setItem(KEY, new Date().toISOString()); } catch { /* 기억 못 해도 화면은 보인다 */ }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** 아직 안 본 업데이트 수 (처음 쓰는 기기는 최근 7일 것만 새 소식으로) */
export function useUnseenUpdates(): number {
  const seen = useSyncExternalStore(subscribe, readSeen, () => "");
  const { data = [] } = useAppUpdates();
  const since = seen || new Date(Date.now() - 7 * 86400_000).toISOString();
  return data.filter((u) => u.created_at > since).length;
}
