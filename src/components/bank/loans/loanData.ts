import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";
import type { LoanEvent, LoanRow } from "@/lib/loans";

// 생성된 타입에 아직 없는 표(loans·loan_events)라 다른 통장 화면처럼 느슨한 클라이언트로 읽는다 (홈 배너도 쓰므로 무거운 모듈은 들이지 않음)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const n = (v: unknown) => Number(v ?? 0);
const nn = (v: unknown) => (v == null ? null : Number(v));
const normLoan = (l: LoanRow): LoanRow => ({ ...l, principal: n(l.principal), balance: n(l.balance) });
const normEvent = (e: LoanEvent): LoanEvent => ({ ...e, amount: nn(e.amount), base_rate: nn(e.base_rate), spread: nn(e.spread), applied_rate: nn(e.applied_rate) });

export const LOANS_KEY = ["loans"] as const;

/** 대출과 그 기록 전부 (관리자 또는 통장·자금 조회 — RLS) */
export function useLoans(enabled = true) {
  return useQuery({
    queryKey: LOANS_KEY,
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const [loans, events] = await Promise.all([
        fetchAllRows<LoanRow>((a, b) => db.from("loans").select("*").order("maturity_date").order("id").range(a, b)),
        fetchAllRows<LoanEvent>((a, b) => db.from("loan_events").select("*").order("event_date").order("created_at").order("id").range(a, b)),
      ]);
      return { loans: loans.map(normLoan), events: events.map(normEvent) };
    },
  });
}

export const invalidateLoans = (qc: QueryClient) => {
  void qc.invalidateQueries({ queryKey: ["due"] }); // 홈 「이번 주에 할 일」과 기한 목록의 만기·이자 줄도
  return qc.invalidateQueries({ queryKey: LOANS_KEY });
};

/** 사업자 목록 (통장 설정과 같은 키) */
export function useCompanyNames() {
  return useQuery({
    queryKey: ["companies-for-bank"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("companies").select("id, company_name").order("sort_order");
      if (error) throw new Error(error.message);
      return (data ?? []) as { id: string; company_name: string }[];
    },
  });
}

export async function loanRpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
