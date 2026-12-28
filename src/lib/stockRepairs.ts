/**
 * 재고(중고·새) 기계 수리를 한곳에: 작업현황판 줄은 기계(machine_id)로 이어져 있으므로,
 * 어느 화면(작업현황판·수리이력·중고기계·기계 상세)에서 적었든 그 기계의 재고 수리를 같이 보여 준다.
 * 수리가 끝나면 「이 작업의 수리가 맞는지」 한 번 확인하고 잇는다 (DB confirm_board_repair).
 */
import type { PrepItem } from "@/lib/boardPrep";
import { usedQty, type TakenPart } from "@/lib/draftParts";
import { normCode } from "@/lib/partCodes";
import type { OperationStatus } from "@/types/operations";

export type BoardRepair = {
  id: string; repair_date: string; created_at?: string; repair_content: string | null; technician?: string | null;
  labor_cost: number | null; total_cost?: number | null; operating_hours?: number | null;
  repair_parts?: { quantity: number | null; unit_price: number | null; parts?: { part_name: string | null; part_number: string | null } | null }[] | null;
};
/** 현황판에 적어 두던 임시 수리 (아직 수리이력에 안 올린 내용) */
export type BoardDraft = {
  repair_id?: string | null; is_finalized?: boolean | null; description?: string | null; labor_cost?: number | null; operating_hours?: number | null; technician?: string | null;
  parts?: TakenPart[] | null; part_count?: number | null;
};

const text = (s: string | null | undefined) => (s ?? "").trim();

/** 임시 수리에 올릴 만한 내용이 있는지 (기사·사용시간만 적은 것은 내용으로 안 친다) */
export const draftHasContent = (d: BoardDraft | null | undefined): boolean =>
  !!d && !d.repair_id && !d.is_finalized && (!!text(d.description) || Number(d.labor_cost) > 0 || (d.parts?.length ?? d.part_count ?? 0) > 0);

export type RepairLinkState =
  /** 올린 수리도, 적어 둔 내용도 없음 */
  | "none"
  /** 현황판에만 적어 둠 (수리이력에는 아직) */
  | "draft"
  /** 수리이력에 있는데 이 작업의 수리로 확인하기 전 */
  | "found"
  /** 확인함 */
  | "linked";

export function repairLinkState(repairs: BoardRepair[], draft: BoardDraft | null | undefined): RepairLinkState {
  if (draft?.repair_id) return "linked";
  if (repairs.length) return "found";
  return draftHasContent(draft) ? "draft" : "none";
}

/** 확인할 수리: 이어 둔 것, 없으면 가장 나중에 한 것 */
export function repairToConfirm<R extends BoardRepair>(repairs: R[], linkedId?: string | null): R | null {
  return repairs.find((r) => r.id === linkedId) ?? [...repairs].sort((a, b) => b.repair_date.localeCompare(a.repair_date) || (b.created_at ?? "").localeCompare(a.created_at ?? ""))[0] ?? null;
}

/** 수리가 끝난 단계인지 (이때부터 「수리 기록 확인」을 묻는다) */
export const repairDone = (status: OperationStatus): boolean => status === "수리완료" || status === "출고대기";

/** 현황판 꼬리표: 중고는 수리가 끝났는데 확인 전이면 「수리 기록 확인」, 아니면 올라간 건수. 볼 게 없으면 null */
export function repairChip(o: { state: RepairLinkState; count: number; status: OperationStatus; used: boolean }): { label: string; ask: boolean } | null {
  if (repairDone(o.status) && o.state !== "linked" && (o.used || o.state !== "none")) return { label: "수리 기록 확인", ask: true };
  if (o.count > 0) return { label: `수리 ${o.count}건`, ask: false };
  return null;
}

export type RepairFill = { technician: string | null; hours: number | null };
/** 수리이력에 비어 있는데 현황판에는 적혀 있는 것 (담당 기사 · 사용시간) */
export function repairFill(r: BoardRepair, board: { technician?: string | null; hours?: number | null }): RepairFill {
  return {
    technician: !text(r.technician) && text(board.technician) ? text(board.technician) : null,
    hours: !Number(r.operating_hours) && Number(board.hours) > 0 ? Number(board.hours) : null,
  };
}

/** 현황판에 적어 둔(쓴) 부품 가운데 수리이력에 없는 것. 번호가 있으면 번호로, 없으면 이름으로 견준다 */
export function missingDraftParts(parts: TakenPart[], r: BoardRepair): TakenPart[] {
  const codes = new Set<string>(), names = new Set<string>();
  for (const p of r.repair_parts ?? []) {
    if (p.parts?.part_number) codes.add(normCode(p.parts.part_number));
    if (p.parts?.part_name) names.add(p.parts.part_name.replace(/\s+/g, ""));
  }
  return parts.filter((p) => usedQty(p) > 0 && !(p.part_code ? codes.has(normCode(p.part_code)) : names.has(p.part_name.replace(/\s+/g, ""))));
}

/** 확인하면서 같이 체크할 출고 전 할 일: 아직 안 한 「점검·정비」 */
export const repairPrepItem = (items: PrepItem[] | null | undefined): PrepItem | null =>
  items?.find((i) => !i.done_at && /정비|수리/.test(i.label)) ?? null;

/** 수리 합계 (부품 수량 × 단가 + 공임) */
export function repairSum(r: BoardRepair): { parts: number; labor: number; total: number; count: number } {
  const parts = Math.round((r.repair_parts ?? []).reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.unit_price) || 0), 0)), labor = Number(r.labor_cost) || 0;
  return { parts, labor, total: parts + labor, count: r.repair_parts?.length ?? 0 };
}
export const repairsTotal = (list: BoardRepair[]): number => list.reduce((s, r) => s + repairSum(r).total, 0);
