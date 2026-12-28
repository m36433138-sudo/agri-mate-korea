import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/callRpc";
import { functionErrorMessage } from "@/lib/functionError";
import { fetchAllRows } from "@/lib/pagination";
import type { FpFixRow, FpRow } from "@/lib/fingerprintPeople";
import { useMe } from "@/hooks/useMyAttendance";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { nameKey, parsePayoutRows, type PayoutRow, type Person, type Signature } from "@/lib/payoutSheet";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- fingerprint_*, overtime_* 새 열은 생성된 타입에 없다
const db = supabase as any;
type Range = { from: string; to: string };

/** 본인 지문 도장 (my_fingerprint, migration 0140): 서버가 계정으로 사람을 찾고, 같은 이름이 있으면 지점까지 본다 */
export type MyFingerprint = {
  state: "ok" | "branch_only" | "same_name" | "no_employee";
  name: string | null; branch: string | null;
  /** 지금까지 내 이름으로 찍힌 기록이 한 번이라도 있는지 */ ever: boolean;
  days: FpRow[]; fixes: FpFixRow[];
  /** 같은 이름이 있어 보여 주지 못한 「고친 시각」 수 */ fixes_hidden: number;
  /** 지점마다 지문 기록이 올라온 마지막 날 */ uploaded: Record<string, string>;
};
export const useMyFingerprint = (r: Range) => useQuery({
  queryKey: ["my-fingerprint", r.from, r.to],
  queryFn: () => callRpc<MyFingerprint>("my_fingerprint", { p_from: r.from, p_to: r.to }),
  staleTime: 60_000,
});

/** 관리자: 모두의 지문 기록 (인사관리 「지문 근태」와 같은 자료·같은 캐시) */
export function useAllFingerprint(r: Range, enabled: boolean) {
  const days = useQuery({
    queryKey: ["fingerprint-days", r.from, r.to], enabled,
    queryFn: () => fetchAllRows<FpRow>((a, b) => db.from("fingerprint_days").select("employee_name, branch, work_date, stamps")
      .gte("work_date", r.from).lte("work_date", r.to).order("work_date").order("id").range(a, b)),
  });
  const fixes = useQuery({
    queryKey: ["fingerprint-fixes", r.from, r.to], enabled,
    queryFn: () => fetchAllRows<FpFixRow>((a, b) => db.from("fingerprint_fixes").select("employee_name, work_date, in_at, out_at, note")
      .gte("work_date", r.from).lte("work_date", r.to).order("work_date").order("id").range(a, b)),
  });
  return { rows: days.data ?? [], fixes: fixes.data ?? [], isLoading: days.isLoading || fixes.isLoading, error: days.error ?? fixes.error, refetch: () => { void days.refetch(); void fixes.refetch(); } };
}

/** 구글 시트 「기계 입, 출고 현황」의 내 탭 주소. 옛 서버 함수는 이 요청을 몰라 주소가 없고, 그때는 버튼을 숨긴다 */
export const useSheetLink = () => useQuery({
  queryKey: ["sheet-tab-link"], staleTime: 30 * 60_000, retry: false,
  queryFn: async (): Promise<{ url: string | null; tab: string | null }> => {
    const { data, error } = await supabase.functions.invoke("google-sheets", { body: { action: "personTabLink" } });
    const url = !error && typeof data?.url === "string" && data.url.startsWith("https://docs.google.com/") ? (data.url as string) : null;
    return { url, tab: url && typeof data?.tab === "string" ? data.tab : null };
  },
});

// ── 수당 확인·서명 (인사관리 시트) ──
export async function invokePayout<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke("hr-overtime-sheet", { body });
  if (error) throw new Error(await functionErrorMessage(error, fallback));
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}
export const usePayoutTabs = () => useQuery({
  queryKey: ["hr-overtime-tabs"], staleTime: 10 * 60_000, retry: false,
  queryFn: async () => (await invokePayout<{ tabs?: string[] }>({ action: "listTabs" }, "인사관리 시트를 읽지 못했어요")).tabs ?? [],
});
export const usePayoutRows = (tab: string) => useQuery({
  queryKey: ["hr-overtime-rows", tab], enabled: !!tab, staleTime: 2 * 60_000, retry: false,
  queryFn: async (): Promise<PayoutRow[]> => parsePayoutRows((await invokePayout<{ values?: unknown[][] }>({ action: "readRows", tab }, "인사관리 시트를 읽지 못했어요")).values ?? []),
});
export const usePayoutSignatures = (tab: string) => useQuery({
  queryKey: ["hr-overtime-signatures", tab], enabled: !!tab, staleTime: 2 * 60_000,
  queryFn: async (): Promise<Signature[]> => {
    const { data, error } = await db.from("overtime_payout_signatures")
      .select("id, row_index, employee_name, period_start, period_end, hours, overtime_amount, bonus_amount, total_amount, signature_data, signed_at, is_paid, paid_at, paid_by_name, paid_amount")
      .eq("sheet_tab", tab);
    if (error) throw new Error(error.message);
    return data ?? [];
  },
});

/** 시트에서 내 줄을 가리는 데 쓰는 내 이름·지점 (마지막 판단은 서명할 때 서버가 한다) */
export function usePayoutMe(): { me: Person | null; isLoading: boolean } {
  const mine = useMe();
  const staff = useStaffDirectory();
  const m = mine.data;
  const same = (staff.data ?? []).filter((s) => m && nameKey(s.name) === nameKey(m.name));
  const branch = same.find((s) => s.user_id === m?.user_id)?.branch ?? null;
  return { me: m ? { name: m.name, branch, namesake: same.length > 1 } : null, isLoading: mine.isLoading || staff.isLoading };
}
