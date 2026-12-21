import { useQuery, type QueryClient } from "@tanstack/react-query";
import { db } from "@/components/purchases/purchaseData";
import {
  parseEarlyWorkbook, type Bill, type DirectPayment, type EarlyMethod, type EarlyStatement, type ParsedStatement,
} from "@/lib/yanmarEarlyPay";
import type { Branch } from "@/lib/yanmarSettlement";

/** 얀마 어음 · 조기결제 · 판매금융/융자금: 읽기·저장 (세무·마감 권한만 RLS로 보인다) */

/** 어음 적기 창의 값 */
export type BillDraft = { id?: string; branch: Branch; sale_month: string | null; items: string; amount: number; bill_no: string; issued_on: string | null; due_on: string | null; early_limit_on: string | null; note: string };
export const emptyBillDraft = (branch: Branch): BillDraft => ({ branch, sale_month: null, items: "", amount: 0, bill_no: "", issued_on: null, due_on: null, early_limit_on: null, note: "" });

const n = (v: unknown) => (v == null ? 0 : Number(v));
const nn = (v: unknown) => (v == null ? null : Number(v));

type PaymentRow = { id: string; statement_id: string | null; line_no: number; method: EarlyMethod; paid_on: string | null; paid_label: string | null; amount: number | string; months: number | null; rate: number | string | null; fee: number | string };
type BillRow = Omit<Bill, "payments" | "amount"> & { amount: number | string; yanmar_bill_payments: PaymentRow[] | null };

export function useBills(enabled = true) {
  return useQuery({
    queryKey: ["yanmar-bills"],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<Bill[]> => {
      const { data, error } = await db.from("yanmar_bills").select("*, yanmar_bill_payments(*)").order("due_on", { ascending: true, nullsFirst: false }).limit(2000);
      if (error) throw error;
      return ((data ?? []) as BillRow[]).map(({ yanmar_bill_payments, ...b }) => ({
        ...b, branch: b.branch as Branch, amount: n(b.amount),
        payments: (yanmar_bill_payments ?? []).slice().sort((x, y) => x.line_no - y.line_no)
          .map((p) => ({ id: p.id, statement_id: p.statement_id, method: p.method, paid_on: p.paid_on, paid_label: p.paid_label, amount: n(p.amount), months: p.months, rate: nn(p.rate), fee: n(p.fee) })),
      }));
    },
  });
}

export function useEarlyStatements(enabled = true) {
  return useQuery({
    queryKey: ["yanmar-early-statements"],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<EarlyStatement[]> => {
      const { data, error } = await db.from("yanmar_early_statements").select("id, branch, statement_month, fee_total, source_file, note, created_at").order("statement_month", { ascending: false });
      if (error) throw error;
      return ((data ?? []) as EarlyStatement[]).map((s) => ({ ...s, fee_total: n(s.fee_total) }));
    },
  });
}

/** 고객 거래 원장에 「융자금·판매금융」으로 적은 입금 (얀마로 바로 들어간 돈) */
export function useDirectPayments(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: ["yanmar-direct-payments", from, to],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<DirectPayment[]> => {
      const { data, error } = await db.rpc("yanmar_direct_payments", { p_from: from, p_to: to });
      if (error) throw error;
      return ((data ?? []) as DirectPayment[]).map((p) => ({ ...p, amount: n(p.amount) }));
    },
  });
}

export function invalidateBills(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["yanmar-bills"] });
  void qc.invalidateQueries({ queryKey: ["yanmar-early-statements"] });
}

type RpcError = { message?: string; hint?: string } | null;
const fail = (error: RpcError, fallback: string) => Object.assign(new Error(error?.message || fallback), { hint: error?.hint });

export async function saveEarlyStatement(payload: unknown): Promise<string> {
  const { data, error } = await db.rpc("save_yanmar_early_statement", { p: payload });
  if (error) throw fail(error, "저장하지 못했어요");
  return data as string;
}
export const isEarlyExists = (e: unknown) => (e as { hint?: string } | null)?.hint === "early_exists";

export async function deleteEarlyStatement(id: string) {
  const { error } = await db.rpc("delete_yanmar_early_statement", { p_id: id });
  if (error) throw fail(error, "지우지 못했어요");
}

export async function saveBill(payload: unknown): Promise<string> {
  const { data, error } = await db.rpc("save_yanmar_bill", { p: payload });
  if (error) throw fail(error, "저장하지 못했어요");
  return data as string;
}

export async function deleteBill(id: string) {
  const { error } = await db.rpc("delete_yanmar_bill", { p_id: id });
  if (error) throw fail(error, "지우지 못했어요");
}

export async function settleBill(id: string, on: string | null, note: string | null) {
  const { error } = await db.rpc("set_yanmar_bill_settled", { p_id: id, p_on: on, p_note: note });
  if (error) throw fail(error, "고치지 못했어요");
}

/** 조기결제 엑셀 → 우리 대리점 어음·조기결제 줄 (엑셀은 화면에서만 읽고 올리지 않는다: 다른 대리점 내용이 같이 들어 있을 수 있다) */
export async function readEarlyFile(file: File): Promise<ParsedStatement | null> {
  if (file.size > 10 * 1024 * 1024) throw new Error("10MB 이하 파일만 올릴 수 있어요");
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  return parseEarlyWorkbook(wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null }) as unknown[][] })));
}
