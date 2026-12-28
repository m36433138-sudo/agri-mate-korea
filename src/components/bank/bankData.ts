import { keepPreviousData, useQuery, type QueryClient } from "@tanstack/react-query";
import { db, invalidatePurchases } from "@/components/purchases/purchaseData";
import { fetchAllRows } from "@/lib/pagination";
import type { AllocKind, BankAccountRow, BankTxRow, NearRecord, OutflowCandidates, OutflowOptions } from "@/lib/bankReconcile";
import type { ExistingTx } from "@/lib/bankExcel";

export const TX_SELECT = "id, bank_account_id, direction, amount, occurred_at, tx_date, time_known, balance_after, counterparty, description, memo, source, match_status, match_type, match_kinds, pair_tx_id, to_account_id, inter_company, cross_company, card_id, note, decided_by_name, decided_at";
const normTx = (t: BankTxRow): BankTxRow => ({ ...t, amount: Number(t.amount), balance_after: t.balance_after == null ? null : Number(t.balance_after) });

export type DbError = { message: string; hint?: string | null };
/** DB가 돌려준 말과 힌트(bank_duplicate · accounting_closed)를 그대로 화면으로 */
export class BankError extends Error {
  hint: string | null;
  constructor(e: DbError) { super(e.message); this.hint = e.hint ?? null; }
}
export async function bankRpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new BankError(error);
  return data as T;
}

export function useBankAccounts() {
  return useQuery({
    queryKey: ["bank-accounts"],
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const rows = (await bankRpc<BankAccountRow[]>("bank_account_balances", { p_on: null })) ?? [];
      const n = (v: unknown) => Number(v ?? 0), nn = (v: unknown) => (v == null ? null : Number(v));
      return rows.map((r) => ({
        ...r, opening_balance: n(r.opening_balance), balance: n(r.balance), book_balance: n(r.book_balance), bank_balance: nn(r.bank_balance), diff: nn(r.diff),
        day_in: n(r.day_in), day_out: n(r.day_out), pending_in_amount: n(r.pending_in_amount), pending_out_amount: n(r.pending_out_amount),
      }));
    },
  });
}

/** 정리 전 출금 + 받은 쪽 줄을 아직 못 이은 이체 */
export function usePendingOutflows() {
  return useQuery({
    queryKey: ["bank-tx", "pending-out"],
    staleTime: 15_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const rows = await fetchAllRows<BankTxRow>((a, b) => db.from("bank_transactions").select(TX_SELECT).eq("direction", "out")
        .or("match_status.eq.pending,and(match_type.eq.internal_transfer,pair_tx_id.is.null)")
        .order("occurred_at", { ascending: false }).order("id").range(a, b));
      return rows.map(normTx);
    },
  });
}

export function useMonthTransactions(ym: string, accountIds: string[]) {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return useQuery({
    queryKey: ["bank-tx", "month", ym, accountIds.join(",")],
    enabled: accountIds.length > 0,
    staleTime: 15_000,
    queryFn: async () => {
      const rows = await fetchAllRows<BankTxRow>((a, b) => db.from("bank_transactions").select(TX_SELECT).in("bank_account_id", accountIds)
        .gte("tx_date", `${ym}-01`).lte("tx_date", last)
        .order("occurred_at", { ascending: false }).order("line_no", { ascending: false, nullsFirst: false }).order("id").range(a, b));
      return rows.map(normTx);
    },
  });
}

/** 급여를 볼 수 없는 사람에게 빠진 월급 줄 (이름·금액 없이 날짜와 통장만). 급여를 보는 사람에게는 늘 빈 목록 */
export type HiddenPayroll = { id: string; bank_account_id: string; tx_date: string; decided_by_name: string | null; mine: boolean };
export function useHiddenPayroll(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return useQuery({
    queryKey: ["bank-tx", "hidden-payroll", ym], staleTime: 15_000, retry: false,
    queryFn: async () => (await bankRpc<HiddenPayroll[]>("bank_hidden_payroll", { p_from: `${ym}-01`, p_to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) })) ?? [],
  });
}

export const EMPTY_OPTIONS: OutflowOptions = { vendors: [], cards: [], aliases: [], rules: [], loans: [], habits: [] };
export function useOutflowOptions() {
  return useQuery({
    queryKey: ["bank-options"], staleTime: 60_000,
    queryFn: async () => ({ ...EMPTY_OPTIONS, ...(await bankRpc<OutflowOptions>("bank_outflow_options")) }),
  });
}

export function useOutflowCandidates(ids: string[]) {
  return useQuery({
    queryKey: ["bank-candidates", ids.join(",")], enabled: ids.length > 0, staleTime: 15_000,
    // 한 건 정리할 때마다 줄이 바뀌어도 나머지 줄의 추천이 깜빡이지 않게
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const out: Record<string, OutflowCandidates> = {};
      for (let i = 0; i < ids.length; i += 200) Object.assign(out, await bankRpc("bank_outflow_candidates", { p_ids: ids.slice(i, i + 200) }));
      return out;
    },
  });
}

/** 이 출금과 이을 수 있는 것들: 낼 월급·세금, 남은 어음, 맡아 둔 계약금, 손으로 적은 환불·대출 기록 */
export interface OutflowTargets {
  targets: { source: string; ref: string; kind: "payroll" | "tax"; title: string; due_on: string | null; same: boolean; amount: number | null }[];
  bills: { id: string; branch: string; due_on: string; same: boolean; left: number | null }[];
  advances: { id: string; customer: string; left: number; purpose: string; on: string }[];
  refunds: { id: string; customer: string; amount: number; on: string; same: boolean }[];
  loan_events: { id: string; loan_id: string; kind: string; amount: number; date: string }[];
}
export function useOutflowTargets(txId: string, enabled: boolean) {
  return useQuery({ queryKey: ["bank-candidates", "targets", txId], enabled, staleTime: 15_000, queryFn: () => bankRpc<OutflowTargets>("bank_outflow_targets", { p_tx: txId }) });
}
/** 새 지출을 만들기 전에: 앞뒤 한 달 안의 같은 거래처 매입·지출 */
export function useNearRecords(txId: string, name: string, amount: number, enabled: boolean) {
  const key = name.trim();
  return useQuery({
    queryKey: ["bank-candidates", "near", txId, key, amount], enabled: enabled && key.length >= 2 && amount > 0, staleTime: 15_000,
    queryFn: async () => (await bankRpc<NearRecord[]>("bank_near_records", { p_tx: txId, p_name: key, p_amount: amount })) ?? [],
  });
}

/** 고객·거래처가 거래한 사업자들 (다른 사업자 통장 배지). 0107을 적용하기 전이면 조용히 비운다 */
export function usePartyCompanies(kind: "customer" | "vendor", ids: string[]) {
  const key = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["bank-party-companies", kind, key.join(",")], enabled: key.length > 0, staleTime: 300_000, retry: false,
    queryFn: async () => {
      const out = new Map<string, string[]>();
      for (let i = 0; i < key.length; i += 200) {
        const rows = await bankRpc<{ party_id: string; company_ids: string[] }[]>("bank_party_companies", { p_kind: kind, p_ids: key.slice(i, i + 200) });
        for (const r of rows ?? []) out.set(r.party_id, r.company_ids ?? []);
      }
      return out;
    },
  });
}

export type BankAccountLabel = { id: string; nickname: string; company_id: string; company_name: string };
export function useBankAccountLabels() {
  return useQuery({
    queryKey: ["bank-account-labels"], staleTime: 300_000, retry: false,
    queryFn: async () => new Map(((await bankRpc<BankAccountLabel[]>("bank_account_labels")) ?? []).map((a) => [a.id, a])),
  });
}

/** 엑셀 미리보기: 그 기간에 이미 있는 줄 (문자와 5분까지 맞추려고 하루씩 넓게) */
export async function fetchExistingTx(accountId: string, from: string, to: string): Promise<ExistingTx[]> {
  const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
  return fetchAllRows<ExistingTx>((a, b) => db.from("bank_transactions")
    .select("id, direction, amount, occurred_at, tx_date, time_known, balance_after, counterparty, source, tx_fingerprint")
    .eq("bank_account_id", accountId).gte("tx_date", shift(from, -1)).lte("tx_date", shift(to, 1)).order("occurred_at").order("id").range(a, b));
}

export type SyncRun = { id: string; bank_account_id: string; file_name: string | null; from_date: string | null; to_date: string | null; inserted: number; merged: number; duplicate: number; created_by_name: string | null; created_at: string };
export function useSyncRuns(accountId: string | null) {
  return useQuery({
    queryKey: ["bank-runs", accountId], enabled: !!accountId,
    queryFn: async () => {
      const { data, error } = await db.from("bank_sync_runs").select("id, bank_account_id, file_name, from_date, to_date, inserted, merged, duplicate, created_by_name, created_at")
        .eq("bank_account_id", accountId).order("created_at", { ascending: false }).limit(3);
      if (error) throw new BankError(error);
      return (data ?? []) as SyncRun[];
    },
  });
}

export type TxAllocation = {
  id: string; kind: AllocKind; amount: number; created_record: boolean; cross_company: boolean; label: string | null; period: string | null; note: string | null; fee: number;
  customer_id: string | null; vendor_id: string | null; customers: { name: string } | null; vendors: { name: string } | null; company_cards: { name: string } | null;
  loans: { nickname: string | null; lender: string } | null; yanmar_bills: { branch: string; due_on: string } | null; expenses: { category: string | null; vendor: string | null } | null;
};
export function useTxAllocations(txId: string | null) {
  return useQuery({
    queryKey: ["bank-allocations", txId], enabled: !!txId,
    queryFn: async () => {
      const { data, error } = await db.from("bank_tx_allocations")
        .select("id, kind, amount, created_record, cross_company, label, period, note, fee, customer_id, vendor_id, customers(name), vendors(name), company_cards(name), loans(nickname, lender), yanmar_bills(branch, due_on), expense_id").eq("transaction_id", txId).order("created_at");
      if (error) throw new BankError(error);
      const rows = (data ?? []) as (Omit<TxAllocation, "expenses"> & { expense_id: string | null })[], ids = rows.map((r) => r.expense_id).filter(Boolean);
      // expense_id 에는 외래 키가 없어 따로 읽는다 (지출을 볼 권한이 없으면 이름만 빠진다)
      const { data: ex } = ids.length ? await db.from("expenses").select("id, category, vendor").in("id", ids) : { data: [] };
      const of = new Map(((ex ?? []) as { id: string; category: string | null; vendor: string | null }[]).map((e) => [e.id, e]));
      return rows.map(({ expense_id, ...r }) => ({ ...r, expenses: expense_id ? of.get(expense_id) ?? null : null })) as TxAllocation[];
    },
  });
}

export function invalidateBank(qc: QueryClient) {
  for (const k of ["bank-accounts", "bank-tx", "bank-options", "bank-candidates", "bank-runs", "bank-allocations", "bank-deposits", "bank-account-labels", "bank-party-companies", "bank-aliases", "tax-cash", "accounting-close-preview", "loans", "yanmar-bills", "customer-advances", "flow"]) {
    qc.invalidateQueries({ queryKey: [k] });
  }
  invalidatePurchases(qc);
}

/** 「1,234원」 → 1234 */
export const digits = (s: string) => Number(s.replace(/[^0-9]/g, "")) || 0;

export const fmtTxTime = (t: Pick<BankTxRow, "occurred_at" | "time_known">) =>
  new Date(t.occurred_at).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul", month: "numeric", day: "numeric", ...(t.time_known ? { hour: "2-digit", minute: "2-digit", hour12: false } as const : {}),
  });
