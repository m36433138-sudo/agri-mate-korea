import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { bankRpc, invalidateBank, type BankError } from "@/components/bank/bankData";
import { db } from "@/components/purchases/purchaseData";
import type { Allocation } from "@/lib/depositMatch";
import { inRowsOf, type DepositCandidates, type DepositOptions, type InPiece } from "@/lib/bankInflow";

export interface BankDeposit {
  id: string;
  source: "sms" | "paste" | "excel" | "api";
  /** 등록한 회사 통장 (0107부터, 모르면 비어 있음) */
  bank_account_id?: string | null;
  bank_transaction_id?: string | null;
  note?: string | null;
  bank: string;
  depositor_name: string | null;
  amount: number;
  deposited_at: string;
  balance: number | null;
  raw_text: string;
  /** other = 미수금이 아닌 몫이 있는 입금 (계약금·대출금·보험금 …) */
  status: "pending" | "approved" | "ignored" | "other";
  customer_id: string | null;
  allocations: { finance_id: string; amount: number; payment_id?: string; existing?: boolean; /** 같이 깎아 준 돈 (0165) */ discount?: boolean }[];
  /** 미수금이 아닌 몫 (0146) */
  others?: { kind: string; amount: number; note?: string; label?: string; fee?: number; created?: boolean }[] | null;
  unallocated_amount: number;
  decided_at: string | null;
  created_at: string;
  customers?: { id: string; name: string } | null;
}

/** 장부 전환일 전이라 DB가 저절로 「처리됨」에 둔 입금 (0111 _bank_pre_note 와 같은 말) */
export const PRE_NOTE = "장부 전환일 전 입금";

export function useDeposits(status: "pending" | "done") {
  return useQuery({
    queryKey: ["bank-deposits", status],
    refetchInterval: status === "pending" ? 30_000 : false,
    queryFn: async () => {
      let q = (supabase as any).from("bank_deposits").select("*, customers(id, name)").order("deposited_at", { ascending: false });
      q = status === "pending" ? q.eq("status", "pending").limit(200) : q.neq("status", "pending").limit(50);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as BankDeposit[];
    },
  });
}

/** 입금 정리에 쓰는 준비물 (거래처·대출·지난번 정리) */
export function useDepositOptions(enabled: boolean) {
  return useQuery({ queryKey: ["bank-deposits", "options"], enabled, staleTime: 60_000, retry: false, queryFn: () => bankRpc<DepositOptions>("bank_deposit_options") });
}
/** 같은 금액을 이미 적어 둔 입금·계약금 (통장과 아직 안 이어진 것) */
export function useDepositCandidates(ids: string[]) {
  return useQuery({
    queryKey: ["bank-deposits", "candidates", ids.join(",")], enabled: ids.length > 0, staleTime: 15_000, retry: false, placeholderData: (p: Record<string, DepositCandidates> | undefined) => p,
    queryFn: async () => {
      const out: Record<string, DepositCandidates> = {};
      for (let i = 0; i < ids.length; i += 100) Object.assign(out, await bankRpc("bank_deposit_candidates", { p_ids: ids.slice(i, i + 100) }));
      return out;
    },
  });
}
export type RecordedPayment = { ids: string[]; date: string; amount: number; method: string | null; account: string | null };
export function useDepositPayments(depositId: string, customerId: string | undefined) {
  return useQuery({
    queryKey: ["bank-deposits", "payments", depositId, customerId], enabled: !!customerId,
    queryFn: async () => (await bankRpc<RecordedPayment[]>("bank_deposit_payments_of", { p_deposit: depositId, p_customer: customerId })) ?? [],
  });
}

export function useDepositActions() {
  const qc = useQueryClient();
  const refresh = () => {
    invalidateBank(qc);
    ["bank-deposits", "finance", "customer-receivables", "customer-ledger", "bank-learned"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  };
  const fail = (title: string) => (e: Error) => { toast.error(title, { description: e.message }); };
  const revert = useMutation({
    mutationFn: (id: string) => bankRpc("revert_bank_deposit", { _deposit_id: id }),
    onSuccess: () => { sent.current.clear(); refresh(); toast.success("다시 확인 대기로 돌렸어요", { description: "새로 만들었던 기록은 지우고, 이어 둔 기록은 짝만 끊었어요" }); },
    onError: fail("되돌리지 못했어요"),
  });
  const done = (id: string, title: string, description?: string) => { refresh(); toast.success(title, { description, action: { label: "되돌리기", onClick: () => revert.mutate(id) } }); };
  // 승인 단추를 빠르게 두 번 눌러도 한 번만 보낸다. 두 번째가 가면 돈은 그대로인데 「승인하지 못했어요」가 함께 뜬다
  const sent = useRef(new Set<string>());
  type Approval = { id: string; allocations: Allocation[]; name: string; discount?: number };
  const approval = useMutation({
    mutationFn: ({ id, allocations }: Approval) => bankRpc("approve_bank_deposit", { _deposit_id: id, _allocations: allocations }),
    onSuccess: (_d, v) => done(v.id, `${v.name} 미수금에 입금 처리했어요${v.discount ? ` · 할인 ${v.discount.toLocaleString("ko-KR")}원` : ""}`),
    onError: (e: Error, v) => { sent.current.delete(v.id); fail("승인하지 못했어요")(e); },
  });
  const approve = { isPending: approval.isPending, mutate: (v: Approval) => { if (sent.current.has(v.id)) return; sent.current.add(v.id); approval.mutate(v); } };
  /** 미수금이 아닌 돈, 이미 적은 입금 잇기, 나눈 입금. 못 했을 때 무엇을 보여 줄지는 부르는 쪽이 정한다 */
  const settle = useMutation<unknown, BankError, { id: string; pieces: InPiece[]; text: string; note?: string; force?: boolean }>({
    mutationFn: (v) => bankRpc("settle_bank_deposit", { p: { deposit_id: v.id, note: v.note?.trim() || null, force: !!v.force, rows: v.pieces.flatMap(inRowsOf) } }),
    onSuccess: (_d, v) => done(v.id, "입금을 정리했어요", v.text),
  });
  const ignore = useMutation<unknown, BankError, { id: string; note: string }>({
    mutationFn: (v) => bankRpc("ignore_bank_deposit", { p_deposit: v.id, p_note: v.note.trim() }),
    onSuccess: (_d, v) => done(v.id, "장부에 안 넣는 입금으로 넘겼어요", v.note),
  });
  /** 장부 전환일 전 입금 여러 건을 「처리됨」으로 (적힌 메모가 있으면 그대로 둔다) */
  const clearPre = useMutation({
    mutationFn: async (rows: BankDeposit[]) => {
      const { data: auth } = await supabase.auth.getUser();
      const patchDone = { status: "ignored", decided_by: auth.user?.id, decided_at: new Date().toISOString() };
      for (const [list, patch] of [[rows.filter((r) => (r.note ?? "").trim().length < 2), { ...patchDone, note: PRE_NOTE }], [rows.filter((r) => (r.note ?? "").trim().length >= 2), patchDone]] as const) {
        for (let i = 0; i < list.length; i += 100) {
          const { error } = await db.from("bank_deposits").update(patch).in("id", list.slice(i, i + 100).map((r) => r.id)).eq("status", "pending");
          if (error) throw error;
        }
      }
    },
    onSuccess: (_d, v) => { refresh(); toast.success(`전환일 전 입금 ${v.length}건을 정리했어요`, { description: "「처리됨」에서 볼 수 있어요." }); },
    onError: (e: Error) => { refresh(); toast.error("정리하지 못했어요", { description: e.message }); },
  });
  return { approve, settle, ignore, revert, clearPre };
}

export const fmtDepositTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
