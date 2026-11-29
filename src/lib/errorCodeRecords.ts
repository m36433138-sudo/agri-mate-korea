import type { ErrorCodeLogRow } from "@/components/errorCodes/types";

/** 에러코드 기록 보기용: 수리 이력에서 가져온 것과 바로 적은 것을 같은 모양으로 */
export const SELECT_ERROR_RECORDS =
  "*, repairs(id, repair_date, technician, repair_content, machines(id, model_name, serial_number, customer_id, customers(name))), machine:machines(id, model_name, serial_number, customer_id, customers(name))";

type R = Pick<ErrorCodeLogRow, "repairs" | "machine" | "model_name" | "occurred_on" | "technician" | "created_at">;

export const recordMachine = (r: R) => r.repairs?.machines ?? r.machine ?? null;
/** 언제: 수리일 → 발생일 → 적은 날 */
export const recordDate = (r: R) => r.repairs?.repair_date ?? r.occurred_on ?? r.created_at.slice(0, 10);
/** 누가: 기록에 적은 담당 → 수리 담당 */
export const recordTech = (r: R) => r.technician || r.repairs?.technician || null;
/** 기계 글: 등록된 기계 → 직접 적은 기종 */
export function recordMachineText(r: R): string | null {
  const m = recordMachine(r);
  if (m) return [m.model_name, m.serial_number].filter(Boolean).join(" ");
  return r.model_name?.trim() || null;
}

type RepairPart = { quantity: number | null; parts: { part_number: string | null; part_name: string | null } | null };
/** 수리에 쓴 부품 → 「1A1000-40000 엔진오일 필터 ×2, …」 */
export function partsText(parts: RepairPart[]): string {
  return parts
    .filter((p) => p.parts?.part_number || p.parts?.part_name)
    .map((p) => `${[p.parts?.part_number, p.parts?.part_name].filter(Boolean).join(" ")}${p.quantity && p.quantity !== 1 ? ` ×${p.quantity}` : ""}`)
    .join(", ");
}
