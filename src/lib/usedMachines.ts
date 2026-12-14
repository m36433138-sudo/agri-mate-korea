/**
 * 중고기계 매물: 변환 규칙은 market-feed 함수와 같은 파일(supabase/functions/_shared/marketMap.ts)을 쓴다.
 * 여기는 화면에서만 쓰는 계산 (재고 일수, 상태별 묶음, 검색).
 */
export * from "../../supabase/functions/_shared/marketMap";
import type { UsedListing, UsedStatus } from "../../supabase/functions/_shared/marketMap";

export type FuelCardStatus = "pending" | "done" | "na";
export const FUEL_CARD_LABEL: Record<FuelCardStatus, string> = { pending: "면세유 정리 전", done: "면세유 정리 완료", na: "면세유 해당 없음" };

export type UsedRow = UsedListing & {
  /** 전 주인 (내부용 — 마켓에 안 나감) */
  prev_owner_customer_id?: string | null; prev_owner_name?: string | null; prev_owner_phone?: string | null; fuel_card_status?: FuelCardStatus;
  machines: {
    id: string; model_name: string | null; manufacturer: string | null; classification: string | null; serial_number: string | null;
    status: string | null; entry_date: string | null; purchase_price: number | null; sale_price: number | null; sale_date: string | null; notes: string | null;
    /** 재고 기계 보관 위치 (내부용 — 마켓에 안 나감) */
    storage_location?: string | null;
    customers?: { name: string } | null;
  } | null;
};

export const USED_STATUS_ORDER: UsedStatus[] = ["preparing", "listed", "reserved", "sold", "hidden"];
export const USED_STATUS_TONE: Record<UsedStatus, string> = {
  preparing: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  listed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  reserved: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  sold: "bg-muted text-muted-foreground",
  hidden: "bg-muted text-muted-foreground",
};

/** 입고 뒤 며칠 (판매됐으면 판매일까지) */
export function daysInStock(entry: string | null | undefined, until: string | null | undefined, today: string): number | null {
  if (!entry) return null;
  const end = until || today;
  return Math.max(0, Math.round((Date.parse(`${end.slice(0, 10)}T00:00:00Z`) - Date.parse(`${entry}T00:00:00Z`)) / 86_400_000));
}

/** 이 매물을 찾는 말 (모델·제조사·제조번호·제목·지역·전 주인·보관 위치) */
export function usedMatches(r: UsedRow, q: string): boolean {
  const t = q.trim().toLowerCase().replace(/\s+/g, "");
  if (!t) return true;
  return [r.title, r.machines?.model_name, r.machines?.manufacturer, r.machines?.serial_number, r.region, r.public_id, r.prev_owner_name, r.machines?.storage_location]
    .some((v) => (v ?? "").toLowerCase().replace(/\s+/g, "").includes(t));
}

/** 요약: 상태별 대수, 마켓에 보이는 대수, 재고 매입가 합, 판매 희망가 합 */
export function usedSummary(rows: UsedRow[], now = Date.now()) {
  const by = Object.fromEntries(USED_STATUS_ORDER.map((s) => [s, 0])) as Record<UsedStatus, number>;
  let onMarket = 0, stockCost = 0, asking = 0, pricedCost = 0, priced = 0;
  for (const r of rows) {
    by[r.status] += 1;
    if (r.publish_market && (r.status === "listed" || r.status === "reserved")) onMarket += 1;
    if (r.status !== "sold" && r.machines?.status === "재고중") {
      const cost = Number(r.machines?.purchase_price ?? 0);
      stockCost += cost;
      if (r.asking_price) { asking += Number(r.asking_price); pricedCost += cost; priced += 1; }
    }
  }
  void now;
  // 예상 차익은 가격을 넣은 매물끼리만 견준다
  return { by, onMarket, stockCost, asking, priced, margin: asking - pricedCost, inStock: by.preparing + by.listed + by.reserved };
}
