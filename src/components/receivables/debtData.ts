import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callRpc } from "@/lib/callRpc";
import type { DebtDetail, DebtRow } from "@/lib/debtLimits";

export const useDebts = () => useQuery({ queryKey: ["debt", "list"], staleTime: 60_000, queryFn: () => callRpc<{ today: string; can: boolean; items: DebtRow[] }>("debt_list") });
export const useDebt = (id: string) => useQuery({ queryKey: ["debt", "one", id], queryFn: () => callRpc<DebtDetail>("debt_detail", { p_customer: id }) });
export function useDebtAction(name: "save_debt_event" | "delete_debt_event") {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (args: Record<string, unknown>) => callRpc(name, args), onSuccess: () => { for (const k of ["debt", "due"]) void qc.invalidateQueries({ queryKey: [k] }); } });
}
