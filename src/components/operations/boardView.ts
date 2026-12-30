import { BOARD_GROUPS, inGroup, type BoardGroup } from "@/lib/boardKind";
import { workKinds } from "@/lib/boardInsurance";
import { OP_STATUS_ORDER } from "@/lib/operationStatus";
import { getStatus, type OperationStatus, type SheetRow } from "@/types/operations";

type BoardFilters = {
  branch: SheetRow["_branch"] | "전체";
  techFilter: string;
  insOnly: boolean;
  /** 새기계 세팅 / 중고기계 / 부품 대기만 보기 */
  group?: BoardGroup | null;
  /** 조달에서 아직 안 온 부품 수 */
  partsLeft?: (row: SheetRow) => number;
};

/** 단계 버튼과 목록이 같은 작업을 가리키도록 지점·기사·보험 조건을 먼저 적용해요. */
export function boardView(rows: SheetRow[], { branch, techFilter, insOnly, group = null, partsLeft = () => 0 }: BoardFilters) {
  const stages = new Map(OP_STATUS_ORDER.map(status => [status, [] as SheetRow[]]));
  const groupCount: Record<BoardGroup, number> = { 세팅: 0, 중고: 0, 대기: 0 };
  let insuranceCount = 0;
  for (const row of rows) {
    if (branch !== "전체" && row._branch !== branch) continue;
    if (techFilter !== "전체" && row.수리기사 !== techFilter) continue;
    const insurance = workKinds(row).insurance;
    if (insurance) insuranceCount++;
    if (insOnly && !insurance) continue;
    const mine = BOARD_GROUPS.filter((g) => inGroup(row, g.key, partsLeft(row))).map((g) => g.key);
    for (const g of mine) groupCount[g]++;
    if (group && !mine.includes(group)) continue;
    stages.get(getStatus(row))!.push(row);
  }
  const all = Array.from(stages.values()).flat();
  return {
    insuranceCount,
    groupCount,
    rowsFor: (stage: OperationStatus | "전체") => stage === "전체" ? all : stages.get(stage)!,
  };
}
