/**
 * 수리 이력 수정 창의 부품 줄이 저장된 것과 같은지.
 * 같으면 repair_parts 를 지우고 다시 넣지 않는다 — 재고 차감 기록·거래 원장 줄이 쓸데없이 다시 생기지 않고,
 * 마감한 기간의 수리도 내용·메모만 고칠 수 있다 (migration 0102).
 */
export type PartKeyRow = {
  part_id: string | null | undefined;
  quantity: number | string | null | undefined;
  unit_price: number | string | null | undefined;
  branch: string | null | undefined;
};

const keyOf = (r: PartKeyRow) =>
  [r.part_id || "", Number(r.quantity) || 0, Number(r.unit_price) || 0, r.branch === "강진" ? "강진" : "장흥"].join("|");

export function samePartRows(saved: PartKeyRow[] | null | undefined, edited: PartKeyRow[]): boolean {
  if (!saved) return false;
  // 아직 부품 목록에 없는 직접 입력 줄은 저장해야 한다
  if (edited.some((r) => !r.part_id)) return false;
  if (saved.length !== edited.length) return false;
  const count = new Map<string, number>();
  for (const r of saved) count.set(keyOf(r), (count.get(keyOf(r)) ?? 0) + 1);
  for (const r of edited) {
    const k = keyOf(r);
    const n = count.get(k) ?? 0;
    if (n === 0) return false;
    count.set(k, n - 1);
  }
  return true;
}
