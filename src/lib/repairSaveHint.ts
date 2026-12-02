/**
 * 수리 이력 추가에서 저장 버튼이 안 눌리는 이유를 사람 말로 (빠진 칸만, 고칠 순서대로).
 * 화면 아래 안내, 흐린 저장 버튼을 눌렀을 때 알림, 도우미에게 넘기는 화면 상태에 같이 쓴다.
 */
export type RepairSaveState = {
  customerId: string;
  machineId: string;
  /** 기계 검색칸에 적어 둔 글자 (목록에서 누르지 않으면 고른 게 아니다) */
  machineSearch: string;
  /** 고른 고객에게 등록된 기계 수 */
  customerMachineCount: number;
  /** 검색이 끝났을 때 찾은 기계 수 (검색 중이면 null) */
  machineResultCount?: number | null;
  repairDate: string;
  repairContent: string;
};

export function repairSaveProblems(s: RepairSaveState): string[] {
  const out: string[] = [];
  if (!s.machineId) {
    const q = s.machineSearch.trim();
    if (!s.customerId) out.push("고객을 먼저 고르고, 그 고객의 기계를 골라 주세요");
    else if (q && s.machineResultCount === 0) out.push(`이 고객에게 「${q}」 기계가 없어요. 「이 고객에게 기계 등록」으로 먼저 등록해 주세요`);
    else if (q) out.push(`기계 검색칸에 「${q}」만 적혀 있어요. 아래 목록에서 기계를 눌러야 골라져요`);
    else if (s.customerMachineCount === 0) out.push("이 고객에게 등록된 기계가 없어요. 「이 고객에게 기계 등록」으로 먼저 등록해 주세요");
    else out.push("이 고객의 기계 중 하나를 눌러 골라 주세요");
  }
  if (!s.repairDate) out.push("수리일을 넣어 주세요");
  if (!s.repairContent.trim()) out.push("수리 내용을 적어 주세요");
  return out;
}
