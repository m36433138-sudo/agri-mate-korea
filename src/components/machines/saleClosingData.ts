import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { callRpc } from "@/lib/callRpc";
import type { Filing, FilingRule, SaleClosing } from "@/lib/saleClosing";

export const useSaleClosing = (historyId: string | null | undefined, enabled = true) =>
  useQuery({ queryKey: ["sale-closing", historyId], enabled: enabled && !!historyId, queryFn: () => callRpc<SaleClosing>("sale_closing", { p_history: historyId }) });
export const useFilings = (enabled = true) =>
  useQuery({ queryKey: ["machine-filings"], enabled, staleTime: 60_000, queryFn: () => callRpc<{ rules: FilingRule[]; items: Filing[] }>("machine_filing_list") });

export function invalidateSaleClosing(qc: QueryClient) {
  for (const k of ["sale-closing", "machine-filings", "used-listings", "used-listing", "flow", "due"]) void qc.invalidateQueries({ queryKey: [k] });
}
/** 마무리 한 칸 저장 (두 번 눌러도 같은 값으로 덮일 뿐이다) */
export function useClosingAction<T = unknown>(name: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (args: Record<string, unknown>) => callRpc<T>(name, args), onSuccess: () => invalidateSaleClosing(qc) });
}
