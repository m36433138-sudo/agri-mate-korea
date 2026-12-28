import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { callRpc } from "@/lib/callRpc";
import { CountStore, type LoadResult, type SaveResult, type UndoResult, type YanmarFile } from "@/lib/countStore";
import { buildPlan, readResult, type ResultRaw, type StockCount } from "@/lib/stockCount";
import { readYanmarRow, yanmarFiles, type YanmarRowRaw } from "@/lib/yanmarAdjust";

export const n = (v: number) => v.toLocaleString("ko-KR");
export const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
export const day = (d: string | null | undefined) => (d ? `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}` : "");
export const clock = (at: string) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });
export const dayTime = (at: string) => { const k = new Date(Date.parse(at) + 9 * 3600_000).toISOString(); return `${day(k.slice(0, 10))} ${k.slice(11, 16)}`; };

export type Board = { can_run: boolean; me: string | null; counts: StockCount[] };
export const useCountBoard = () => useQuery({ queryKey: ["stock-count", "board"], staleTime: 30_000, queryFn: () => callRpc<Board>("stock_count_board") });

/** 계획 만들기·고치기·마치기·다시 열기처럼 목록이 바뀌는 일 */
export function useCountAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, args }: { name: string; args: Record<string, unknown>; done?: string }) => callRpc<unknown>(name, args),
    onSuccess: (_d, v) => { if (v.done) toast.success(v.done); void qc.invalidateQueries({ queryKey: ["stock-count"] }); void qc.invalidateQueries({ queryKey: ["due"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
}

/** 저장이 이 안에 안 끝나면 끊긴 것으로 보고 다시 보낸다 (같은 값이라 두 번 적히지 않는다) */
const LIMIT = 20_000;
const inTime = <T,>(p: Promise<T>) => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error("답이 늦어요")), LIMIT))]);
const POLL = 15_000;
const local = () => { try { return window.localStorage; } catch { return null; } };

/** 실사 하나의 자료: 처음에 한 번 다 받고, 화면이 켜져 있는 동안 바뀐 것만 이어 받는다 */
export function useCountStore(id: string | null, who: string | null): CountStore | null {
  const qc = useQueryClient();
  const store = useMemo(() => (id && who ? new CountStore(id, {
    who, storage: local(),
    load: (since) => callRpc<LoadResult>("stock_count_load", { p_id: id, p_since: since }),
    save: (key, items) => inTime(callRpc<SaveResult>("stock_count_save", { p: { count_id: id, key, items } })),
    undo: (key) => inTime(callRpc<UndoResult>("stock_count_undo", { p_count: id, p_key: key })),
  }) : null), [id, who]);
  useEffect(() => {
    if (!store) return;
    store.open();
    void store.refresh();
    const again = () => { if (document.visibilityState === "visible") void store.refresh(); };
    const online = () => { store.retry(); again(); };
    const timer = setInterval(again, POLL);
    // 못 보낸 것이 있으면 창을 닫기 전에 묻는다
    const leave = (e: BeforeUnloadEvent) => { if (store.unsent.length) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("beforeunload", leave);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("beforeunload", leave);
      if (store.unsent.length) toast.warning(`아직 저장하지 못한 것이 ${store.unsent.length}개 있어요`, { description: "이 기기에 남겨 두었어요. 「재고 실사」를 다시 열면 이어서 저장해요." });
      store.close();
      // 부품현황 숫자도 새로
      for (const k of ["inventory-stats", "inventory-search", "stock-count"]) void qc.invalidateQueries({ queryKey: [k] });
    };
  }, [store, qc]);
  return store;
}
const none = () => () => undefined;
export function useStoreVersion(store: CountStore | null) {
  return useSyncExternalStore(store?.subscribe ?? none, useCallback(() => store?.snapshot() ?? 0, [store]));
}
/** 세는 순서 (자리가 바뀔 때만 다시 짠다) */
export function usePlan(store: CountStore | null) {
  const v = useStoreVersion(store);
  const shape = store?.shape ?? 0, scope = store?.info?.count.columns ?? null, ready = !!store?.info;
  const key = scope?.join("|") ?? null;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- shape·key 가 바뀔 때만
  const plan = useMemo(() => (store && ready ? buildPlan(store.parts.values(), store.kept(), scope) : []), [store, shape, key, ready]);
  return { plan, version: v };
}

export const useCountResult = (id: string | null, stamp: string | number) => useQuery({
  queryKey: ["stock-count", "result", id, stamp], enabled: !!id, staleTime: 15_000, placeholderData: (old) => old,
  queryFn: async () => { const r = await callRpc<{ cost: boolean; rows: ResultRaw[] }>("stock_count_result", { p_id: id }); return { cost: r.cost, rows: r.rows.map(readResult) }; },
});

/* ── 얀마 파일 ── */
export const useYanmarRows = (id: string, stamp: string | number, enabled: boolean) => useQuery({
  queryKey: ["stock-count", "yanmar-rows", id, stamp], enabled, staleTime: 10_000, placeholderData: (old) => old,
  queryFn: async () => (await callRpc<YanmarRowRaw[]>("yanmar_file_rows", { p_count: id })).map(readYanmarRow),
});
export type MadeFile = { file: YanmarFile & { branch: string }; rows: YanmarRowRaw[]; skipped?: string[] };
/** 서버가 남긴 줄로 엑셀을 만들어 내려받는다. 3,000줄이 넘으면 여러 개 */
export async function downloadYanmar(m: MadeFile): Promise<string[]> {
  const files = await yanmarFiles(m.rows.map(readYanmarRow), { warehouse: m.file.warehouse, branch: m.file.branch, label: m.file.label, date: m.file.made_on });
  for (const [i, f] of files.entries()) {
    if (i) await new Promise((ok) => setTimeout(ok, 400)); // 잇달아 받으면 브라우저가 뒤의 것을 버리기도 한다
    saveFile(new Blob([f.data as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), f.name);
  }
  return files.map((f) => f.name);
}
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
