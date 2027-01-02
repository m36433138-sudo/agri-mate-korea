import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/callRpc";
import { functionErrorMessage } from "@/lib/functionError";
import { chunk, type BankTip, type ExpenseFact } from "@/lib/aiBooks";
import { moveMonth } from "@/lib/bankReconcile";
import { todayKst } from "@/lib/kstDate";

export const AI_KEY = ["ai-books"] as const;
export type AiState = { bank: Record<string, BankTip> | null; same: number; changed: number };
export const useAiState = () => useQuery({ queryKey: [...AI_KEY, "state"], staleTime: 15_000, queryFn: () => callRpc<AiState>("ai_books_state") });

/** 보는 기간: 지난달 첫날부터 오늘까지 */
export function expenseRange(today = todayKst()): [string, string] {
  return [`${moveMonth(today.slice(0, 7), -1)}-01`, today];
}
export const useAiExpenses = (enabled = true) => {
  const [from, to] = expenseRange();
  return useQuery({ queryKey: [...AI_KEY, "expenses", from, to], enabled, staleTime: 15_000, queryFn: async () => (await callRpc<ExpenseFact[]>("ai_books_expenses", { p_from: from, p_to: to })).map((r) => ({ ...r, amount: Number(r.amount), vat: Number(r.vat) })) });
};

export async function askAiBooks<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("ai-books", { body });
  if (error) throw new Error(await functionErrorMessage(error, "AI 경리가 답하지 못했어요. 잠시 뒤 다시 해 주세요."));
  return data as T;
}

/**
 * 아직 안 본 줄이 있으면 화면을 열 때 AI가 저절로 본다 (두 묶음씩). 한 번 본 줄은 서버가 적어 두어 다시 묻지 않는다.
 * 실패하면 멈추고 까닭을 보여 준다: 저절로 되풀이하지 않고 사람이 「다시 해 보기」를 누른다.
 */
export function useAiLook(ids: string[], size: number, ready: boolean, call: (ids: string[]) => Promise<unknown>) {
  const qc = useQueryClient(), busyRef = useRef(false);
  const [tried, setTried] = useState<ReadonlySet<string>>(new Set()), [left, setLeft] = useState(0), [error, setError] = useState<string | null>(null);
  const callRef = useRef(call); callRef.current = call;
  const run = useCallback(async (list: string[]) => {
    if (busyRef.current || !list.length) return;
    busyRef.current = true; setError(null); setLeft(list.length);
    const todo = chunk(list, size);
    let stop = false;
    const worker = async () => {
      for (let part = todo.shift(); part && !stop; part = todo.shift()) {
        const now = part;
        try { await callRef.current(now); setTried((s) => new Set([...s, ...now])); setLeft((n) => Math.max(0, n - now.length)); await qc.invalidateQueries({ queryKey: AI_KEY }); }
        catch (e) { stop = true; setError((e as Error).message); }
      }
    };
    await Promise.all([worker(), worker()]);
    busyRef.current = false; setLeft(0);
  }, [qc, size]);
  const key = ids.filter((i) => !tried.has(i)).join(",");
  useEffect(() => { if (ready && key && !error) void run(key.split(",")); }, [ready, key, error, run]);
  return { tried, left, error, retry: () => setError(null) };
}
