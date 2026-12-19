import type { QueryClient } from "@tanstack/react-query";
import type { Tables } from "@/integrations/supabase/types";

export type RepairPosting = Pick<
  Tables<"ledger_entries">,
  "id" | "customer_id" | "for_customer_id" | "entry_date" | "kind" | "item_name" | "total_amount" | "is_free"
>;

/** 기계가 넘어가도 과거 수리의 청구처는 바뀌지 않아요. 원장에 실제로 적힌 고객과 대표 장부를 구분해요. */
export function repairAccount(lines: RepairPosting[]) {
  if (!lines.length) return null;
  const accountId = lines[0].customer_id;
  const billedId = lines[0].for_customer_id || accountId;
  if (
    !accountId ||
    lines.some((line) => line.customer_id !== accountId || (line.for_customer_id || line.customer_id) !== billedId)
  ) {
    throw new Error("한 수리에 서로 다른 청구처가 있어요. 원장을 확인해 주세요.");
  }
  const amount = lines.reduce(
    (sum, line) => sum + (line.kind === "sale" && !line.is_free ? Number(line.total_amount) : 0),
    0,
  );
  return { accountId, billedId, amount };
}

export function accountLabel(value: number | undefined) {
  if (value == null) return { label: "장부", amount: "잔액 정보 없음" };
  return {
    label: value < 0 ? "선수금" : "미수금",
    amount: Math.abs(value).toLocaleString("ko-KR") + "원",
  };
}

export const machineRepairsPath = (machineId: string, repairId?: string) =>
  "/machines/" + machineId + (repairId ? "#repair-" + repairId : "#repairs");

export const receivablesPath = (customerId: string) => "/customers/" + customerId + "#receivables";

// 청구처가 바뀌면 이전 고객과 새 고객의 이력·원장·미수금이 모두 달라져요.
export function invalidateRepairViews(qc: QueryClient) {
  for (const key of [
    "all-repairs",
    "repairs",
    "repairs-recent",
    "customer-repairs",
    "dashboard-repair-counts",
    "dashboard-repair-trend",
    "finance",
    "customer-receivables",
    "customer-ledger",
    "customer-family",
    "customer-outstanding",
    "promises",
    "repair-posting",
  ])
    qc.invalidateQueries({ queryKey: [key] });
}

export const serviceTarget = (id: string) => ({
  id,
  tabIndex: -1,
  "data-service-target": "",
  style: { scrollMarginTop: "calc(var(--sat, 0px) + 76px)" },
});
