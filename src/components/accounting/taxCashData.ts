import { useQuery } from "@tanstack/react-query";
import { useUserRole } from "@/hooks/useUserRole";
import { cashWindow, matchCash, type CashRaw } from "@/lib/taxCash";
import { taxRpc } from "./taxInvoiceData";

/** 그해 통장 거래마다 계산서가 있는지. 세무와 통장을 둘 다 볼 수 있는 사람만 (아니면 부르지 않는다) */
export function useTaxCash(year: number, wanted = true) {
  const { isAdmin, hasPermission } = useUserRole();
  const allowed = isAdmin || (hasPermission("view_accounting") && (hasPermission("view_bank") || hasPermission("manage_bank")));
  const [from, to] = cashWindow(year);
  const q = useQuery({
    queryKey: ["tax-cash", from], enabled: allowed && wanted, staleTime: 60_000,
    queryFn: async () => { const raw = await taxRpc<CashRaw | null>("tax_cash_match", { p_from: from, p_to: to }); return raw ? matchCash(raw) : null; },
  });
  return { ...q, allowed };
}
