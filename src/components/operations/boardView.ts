import { workKinds } from "@/lib/boardInsurance";
import { OP_STATUS_ORDER } from "@/lib/operationStatus";
import { getStatus, type OperationStatus, type SheetRow } from "@/types/operations";

type BoardFilters = {
  branch: SheetRow["_branch"] | "전체";
  techFilter: string;
  insOnly: boolean;
};

/** 단계 버튼과 목록이 같은 작업을 가리키도록 지점·기사·보험 조건을 먼저 적용해요. */
export function boardView(rows: SheetRow[], { branch, techFilter, insOnly }: BoardFilters) {
  const stages = new Map(OP_STATUS_ORDER.map(status => [status, [] as SheetRow[]]));
  let insuranceCount = 0;
  for (const row of rows) {
    if (branch !== "전체" && row._branch !== branch) continue;
    if (techFilter !== "전체" && row.수리기사 !== techFilter) continue;
    const insurance = workKinds(row).insurance;
    if (insurance) insuranceCount++;
    if (insOnly && !insurance) continue;
    stages.get(getStatus(row))!.push(row);
  }
  const all = Array.from(stages.values()).flat();
  return {
    insuranceCount,
    rowsFor: (stage: OperationStatus | "전체") => stage === "전체" ? all : stages.get(stage)!,
  };
}
