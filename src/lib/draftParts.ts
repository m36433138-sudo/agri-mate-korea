/**
 * 작업현황판 「수리내역 기록」: 기사가 가져간 부품 중 수리에 실제로 들어간 수량(used_qty)을 체크한다.
 * null = 아직 확인 전(수리이력으로 넘길 땐 다 들어간 것으로 본다), 0 = 안 씀.
 */
export type TakenPart = { part_code: string | null; part_name: string; quantity: number; unit_price: number; used_qty?: number | null };

export const usedQty = (p: TakenPart) => (p.used_qty == null ? p.quantity : Math.max(0, Math.min(p.quantity, p.used_qty)));

/** 수리이력으로 넘길 부품: 들어간 수량만큼, 안 쓴 것은 뺀다 */
export function partsForRepair(parts: TakenPart[]) {
  return parts.filter((p) => usedQty(p) > 0).map((p) => ({ part_code: p.part_code || undefined, part_name: p.part_name, quantity: usedQty(p), unit_price: p.unit_price }));
}

/** 다시 창고에 넣어야 할 부품 (가져갔는데 안 쓴 수량) */
export function leftovers(parts: TakenPart[]) {
  return parts.filter((p) => p.used_qty != null && p.used_qty < p.quantity).map((p) => ({ part_code: p.part_code, part_name: p.part_name, quantity: p.quantity - Math.max(0, p.used_qty ?? 0) }));
}

export const uncheckedCount = (parts: TakenPart[]) => parts.filter((p) => p.used_qty == null).length;

export const leftoverText = (parts: TakenPart[]) => leftovers(parts).map((l) => `${l.part_name}${l.part_code ? `(${l.part_code})` : ""} ${l.quantity}개`).join(", ");
