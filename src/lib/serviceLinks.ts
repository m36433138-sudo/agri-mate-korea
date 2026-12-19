import type { QueryClient } from "@tanstack/react-query";

/** 기계 상세의 그 수리로 바로 가는 주소. 수리 ID로 찾고, 이름·순번으로 대신 찾지 않아요. */
export const machineRepairsPath = (machineId: string, repairId?: string) =>
  "/machines/" + machineId + (repairId ? "#repair-" + repairId : "#repairs");

/** #repair-<id>에서 수리 ID를 꺼내요. 다른 주소 조각이면 null. */
export const repairIdFromHash = (hash: string) => (hash.startsWith("#repair-") ? hash.slice(8) || null : null);

// 수리가 바뀌면(청구 고객이 바뀐 경우 포함) 앞뒤 고객의 수리 목록·원장·미수금이 모두 달라져요.
export const REPAIR_VIEW_KEYS = [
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
] as const;

export function invalidateRepairViews(qc: QueryClient) {
  for (const key of REPAIR_VIEW_KEYS) qc.invalidateQueries({ queryKey: [key] });
}

/** 주소 조각(#…)으로 찾아갈 수 있는 자리. 위 고정 머리글에 가리지 않게 여백을 둬요. */
export const serviceTarget = (id: string) => ({
  id,
  tabIndex: -1,
  "data-service-target": "",
  style: { scrollMarginTop: "calc(var(--sat, 0px) + 76px)" },
});
