import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/components/purchases/purchaseData";
import type { CashBranch, CashDirection, CashEntry } from "@/lib/cashBookSheet";
import { functionErrorMessage } from "@/lib/functionError";
import { fetchAllRows } from "@/lib/pagination";
import { BankError, bankRpc } from "./bankData";

const SELECT = "id, branch, entry_date, seq_no, direction, amount, category, description, counterparty, memo, sheet_balance, source, created_by_name, created_at";

export type CashSummary = {
  branch: CashBranch; opening_balance: number; opening_date: string | null; imported_at: string | null; imported_tab: string | null; imported_count: number;
  /** 지금 잔액 / 고른 기간 첫 거래 전 잔액 / 고른 기간 입금·출금 */
  balance: number; before_balance: number; period_in: number; period_out: number;
};
export function useCashSummary(from: string, to: string) {
  return useQuery({
    queryKey: ["cash-book", "summary", from, to], staleTime: 15_000,
    queryFn: async () => {
      const rows = (await bankRpc<CashSummary[]>("cash_book_summary", { p_from: from, p_to: to })) ?? [];
      const n = (v: unknown) => Number(v ?? 0);
      return rows.map((r) => ({
        ...r, opening_balance: n(r.opening_balance), imported_count: n(r.imported_count), balance: n(r.balance),
        before_balance: n(r.before_balance), period_in: n(r.period_in), period_out: n(r.period_out),
      }));
    },
  });
}

/** 기간의 현금 거래 (오래된 것부터: 시재를 더해 가려고) */
export function useCashEntries(from: string, to: string) {
  return useQuery({
    queryKey: ["cash-book", "entries", from, to], staleTime: 15_000,
    queryFn: async () => {
      const rows = await fetchAllRows<CashEntry>((a, b) => db.from("cash_book_entries").select(SELECT).gte("entry_date", from).lte("entry_date", to)
        .order("entry_date").order("seq_no").order("created_at").order("id").range(a, b));
      return rows.map((r) => ({ ...r, amount: Number(r.amount), sheet_balance: r.sheet_balance == null ? null : Number(r.sheet_balance) }));
    },
  });
}
export const invalidateCash = (qc: QueryClient) => qc.invalidateQueries({ queryKey: ["cash-book"] });

/** 이미 가져온 줄의 열쇠 (미리보기에서 새 줄과 있는 줄을 가른다) */
export function useCashSourceKeys(branch: CashBranch, enabled: boolean) {
  return useQuery({
    queryKey: ["cash-book", "keys", branch], enabled, staleTime: 0,
    queryFn: async () => new Set((await fetchAllRows<{ source_key: string }>((a, b) => db.from("cash_book_entries").select("source_key").eq("branch", branch)
      .not("source_key", "is", null).order("source_key").range(a, b))).map((r) => r.source_key)),
  });
}

export type CashEntryInput = {
  branch: CashBranch; entry_date: string; direction: CashDirection; amount: number; category: string | null; description: string; counterparty: string | null; memo: string | null;
};
export async function saveCashEntry(id: string | null, v: Partial<CashEntryInput>) {
  const t = db.from("cash_book_entries");
  const { data, error } = await (id ? t.update(v).eq("id", id) : t.insert(v)).select("id");
  if (error) throw new BankError(error);
  if (!data?.length) throw new Error("고칠 수 있는 권한이 없거나 이미 지워진 거래예요");
}
export async function deleteCashEntry(id: string) {
  const { data, error } = await db.from("cash_book_entries").delete().eq("id", id).select("id");
  if (error) throw new BankError(error);
  if (!data?.length) throw new Error("지울 수 있는 권한이 없거나 이미 지워진 거래예요");
}
export async function saveCashOpening(branch: CashBranch, exists: boolean, opening_date: string, opening_balance: number) {
  const t = db.from("cash_book_settings"), v = { opening_date, opening_balance };
  const { data, error } = await (exists ? t.update(v).eq("branch", branch) : t.insert({ branch, ...v })).select("branch");
  if (error) throw new BankError(error);
  if (!data?.length) throw new Error("기초 잔액은 관리자만 고칠 수 있어요");
}

/** 구글 시트 탭 읽기 (이미 있는 google-sheets 읽기 요청) */
export async function readSheetTab(tab: string): Promise<unknown[][]> {
  const { data, error } = await supabase.functions.invoke("google-sheets", { body: { tab } });
  const msg = error ? await functionErrorMessage(error, "시트를 읽지 못했어요") : typeof data?.error === "string" ? data.error : null;
  if (msg) throw new Error(msg);
  const values = (data?.values ?? []) as unknown[][];
  if (!values.length) throw new Error("탭이 비어 있어요");
  return values;
}

export type ImportResult = { total: number; inserted: number; skipped: number; opening_balance: number; opening_date: string; balance: number };
