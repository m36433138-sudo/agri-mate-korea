/**
 * 견적서 관리의 부품 견적서: 줄 모양은 보험 견적서(EstimateItem)와 같고, quote_part_items 에 저장한다.
 * 저장은 save_parts_quote RPC 한 번 (머리 + 줄 전체, 합계는 서버가 다시 계산).
 */
import { estimateTotals, newKey, type EstimateItem, type EstimateItemType } from "./insuranceEstimate";

export type PartLineRow = {
  id?: string;
  sort_order?: number | null;
  item_type: string | null;
  part_code: string | null;
  part_name: string | null;
  quantity: number | string | null;
  unit_price: number | string | null;
  diagram_id?: string | null;
  diagram_title?: string | null;
  notes?: string | null;
};

const TYPES: EstimateItemType[] = ["부품", "공임", "기타"];

/** DB 줄 → 편집 줄 (순서대로) */
export function itemsFromRows(rows: PartLineRow[]): EstimateItem[] {
  return [...rows]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((r) => ({
      key: r.id ?? newKey(),
      item_type: (TYPES.includes(r.item_type as EstimateItemType) ? r.item_type : "부품") as EstimateItemType,
      part_code: r.part_code ?? "",
      part_name: r.part_name ?? "",
      quantity: Number(r.quantity) || 1,
      unit_price: Math.round(Number(r.unit_price) || 0),
      diagram_id: r.diagram_id ?? null,
      diagram_title: r.diagram_title ?? null,
      notes: r.notes ?? null,
    }));
}

/** 저장할 줄: 아무것도 안 적은 빈 줄은 뺀다 */
export function itemsPayload(items: EstimateItem[]) {
  return items
    .filter((i) => i.part_name.trim() || i.part_code.trim() || Number(i.unit_price) > 0)
    .map((i) => ({
      item_type: i.item_type,
      part_code: i.part_code.trim().toUpperCase(),
      part_name: i.part_name.trim(),
      quantity: Number(i.quantity) || 1,
      unit_price: Math.round(Number(i.unit_price) || 0),
      diagram_id: i.diagram_id ?? null,
      diagram_title: i.diagram_title ?? null,
      notes: i.notes ?? null,
    }));
}

/** 부품·공임·기타 합계, 할인(합계를 넘지 않게), 최종 금액 */
export function partsQuoteTotals(items: EstimateItem[], discount: number) {
  const t = estimateTotals(items);
  const d = Math.min(Math.max(0, Math.round(Number(discount) || 0)), t.total);
  return { ...t, discount: d, net: t.total - d };
}

/** 끝전 할인: 1,000원 아래를 뗀다 (128,450원 → 450원) */
export const oddAmount = (total: number, unit = 1000) => (total > unit ? Math.round(total) % unit : 0);

/** 견적서 열 주소: 부품 견적서는 따로 */
export const quotePath = (q: { id: string; quote_type?: string | null }) =>
  q.quote_type === "parts" ? `/quotes/parts/${q.id}` : `/quotes/${q.id}`;

/** 고객 기계 칩 글자: 「YT5113A · TJB14104」 (제조번호 미확인은 뺀다) */
export const machineChipLabel = (m: { model_name: string; serial_number?: string | null }) =>
  [m.model_name, m.serial_number && !m.serial_number.startsWith("미확인-") ? m.serial_number : null].filter(Boolean).join(" · ");
