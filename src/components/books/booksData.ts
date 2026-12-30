import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/callRpc";
import type { AssetList } from "@/lib/fixedAssets";
import { glAccountMap, type GlVoucher } from "@/lib/glAccounts";
import type { GlSums } from "@/lib/profitLoss";
import type { TaxPack } from "@/lib/taxPackage";

/** 저장된 전표·손익·장부 자산·꾸러미는 모두 ["gl", …] 아래라 한 번에 다시 읽는다 */
export const GL_KEY = ["gl"] as const;
export type Rebuilt = { added: number; changed: number; removed: number; same: number; adjusts: number; skipped?: boolean };
export type GlStatus = { start_on: string; closed_through: string | null; frozen_through: string | null; ran_at: string | null; ran_by: string | null; n: number; last: string | null; companies: { id: string; name: string; type: string | null }[] };
export type GlListResult = { n: number; total: number; hidden: number; sources: { source: string; n: number; total: number }[]; flags: { label: string; n: number }[]; no_company: number; rows: GlVoucher[] };
export type GlCheck = { start_on: string; rows: { label: string; screen: string; mine: number; theirs: number; soft?: boolean }[]; reasons?: { sale_discount: number; returned: number; outside: number; adjusts: number } };

export const rebuildGl = (maxAge: number) => callRpc<Rebuilt>("gl_rebuild", { p_max_age_min: maxAge, p_all: false });
/**
 * 화면을 열면 전표를 지금 기록에 맞춘다 (10분 안에 했으면 건너뛴다). 끝나야 숫자를 읽는다.
 * 실패해도 저장돼 있던 전표는 볼 수 있게 ready 는 켜고 error 로 알린다.
 */
export function useFreshGl() {
  const qc = useQueryClient();
  const auto = useQuery({ queryKey: ["gl-fresh"], staleTime: 30_000, retry: false, queryFn: async () => { const r = await rebuildGl(10); if (!r.skipped) void qc.invalidateQueries({ queryKey: GL_KEY }); return r; } });
  const again = useMutation({ mutationFn: () => rebuildGl(0), onSuccess: (r) => { qc.setQueryData(["gl-fresh"], r); return qc.invalidateQueries({ queryKey: GL_KEY }); } });
  return { ready: !auto.isLoading, error: again.isPending || again.isSuccess ? null : (again.error ?? auto.error) as Error | null, busy: auto.isFetching || again.isPending, again };
}
const get = <T,>(name: string, args: Record<string, unknown>, enabled = true) => ({ queryKey: [...GL_KEY, name, args], enabled, staleTime: 60_000, queryFn: () => callRpc<T>(name, args) });
export const useGlStatus = (enabled = true) => useQuery(get<GlStatus>("gl_status", {}, enabled));
export const sumArgs = (from: string, to: string, company: string, branch: string) => ({ p_from: from, p_to: to, p_company: company || null, p_branch: branch || null });
export const useGlSums = (from: string, to: string, company: string, branch: string, enabled = true) => useQuery(get<GlSums>("gl_sums", sumArgs(from, to, company, branch), enabled));
export const useGlList = (p: Record<string, unknown>, enabled = true) => useQuery({ ...get<GlListResult>("gl_list", { p }, enabled), placeholderData: (o: GlListResult | undefined) => o });
export const useGlCheck = (from: string, to: string, enabled = true) => useQuery(get<GlCheck>("gl_check", { p_from: from, p_to: to }, enabled));
export const useAssetList = () => useQuery(get<AssetList>("fixed_asset_list", {}));
export const usePacks = () => useQuery(get<TaxPack[]>("tax_package_list", {}));

export async function fetchAccountMap() {
  const { data, error } = await supabase.from("accounting_account_map").select("key, code, name");
  if (error) throw new Error(error.message);
  // 우리가 더한 계정(0164). 아직 그 함수가 없는 서버에서도 화면이 열리게 실패는 넘긴다
  const custom = await callRpc<{ rows: { code: string; name: string; grp: string | null }[] }>("gl_account_list", {}).then((r) => r.rows, () => []);
  return glAccountMap(data, custom);
}
export const useAccounts = () => useQuery({ queryKey: [...GL_KEY, "accounts"], staleTime: 5 * 60_000, queryFn: fetchAccountMap });

/** 저장 RPC 하나. 끝나면 이 묶음의 숫자를 모두 다시 읽는다 (fresh: 전표도 다시 셈하게) */
export function useGlSave<A extends Record<string, unknown>, R = unknown>(name: string, fresh = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: A) => callRpc<R>(name, args),
    onSuccess: async () => { if (fresh) await rebuildGl(0).catch(() => undefined); },
    onSettled: () => void qc.invalidateQueries({ queryKey: GL_KEY }),
  });
}
/** 지난번에 보던 사업자·지점 (이 기기에만) */
const PICK = "gl.pick";
export const readPick = (): { company?: string; branch?: string } => { try { return JSON.parse(sessionStorage.getItem(PICK) ?? "{}"); } catch { return {}; } };
export function useKeepPick(company: string, branch: string) {
  useEffect(() => { try { sessionStorage.setItem(PICK, JSON.stringify({ company, branch })); } catch { /* 저장이 막혀도 그대로 */ } }, [company, branch]);
}
export const whenText = (t: string | null | undefined) => (t ? new Date(t).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }) : "아직");
