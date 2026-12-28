/**
 * 작업현황판 재고 기계 출고 준비: 출고 전 할 일(체크리스트) + 출고 손님.
 * 할 일은 operation_rows.prep_checks (DB 함수 set_prep_check / save_prep_items로만 바꾼다),
 * 출고 손님은 operation_rows.buyer_customer_id. 둘 다 앱 전용 (시트에는 안 적힘).
 */

export type PrepItem = { k: string; label: string; done_at: string | null; done_by: string | null };

/** DB에서 온 값을 안전하게 읽는다 (배열이 아니거나 이상한 항목은 버림) */
export function readPrepItems(v: unknown): PrepItem[] | null {
  if (!Array.isArray(v)) return null;
  return v
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as { k?: unknown }).k === "string")
    .map((x) => ({
      k: String(x.k),
      label: String(x.label ?? "").trim() || "(이름 없음)",
      done_at: typeof x.done_at === "string" && x.done_at ? x.done_at : null,
      done_by: typeof x.done_by === "string" && x.done_by.trim() ? x.done_by.trim() : null,
    }));
}

export type PrepProgress = { done: number; total: number; all: boolean; left: PrepItem[] };

export function prepProgress(items: PrepItem[] | null | undefined): PrepProgress {
  const list = items ?? [];
  const left = list.filter((i) => !i.done_at);
  return { done: list.length - left.length, total: list.length, all: list.length > 0 && left.length === 0, left };
}

/** 현황판 꼬리표 글자 */
export function prepChipLabel(items: PrepItem[] | null | undefined): string | null {
  const p = prepProgress(items);
  if (p.total === 0) return null;
  return p.all ? "출고 준비 끝" : `출고 준비 ${p.done}/${p.total}`;
}

/** 한 사람·시각 한 줄 (「김기사 · 12/16 14:05」) */
export function prepDoneLine(i: PrepItem): string {
  if (!i.done_at) return "";
  const d = new Date(i.done_at);
  const kst = new Date(d.getTime() + 9 * 3600_000);
  const md = `${kst.getUTCMonth() + 1}/${kst.getUTCDate()}`;
  const hm = `${String(kst.getUTCHours()).padStart(2, "0")}:${String(kst.getUTCMinutes()).padStart(2, "0")}`;
  return [i.done_by, `${md} ${hm}`].filter(Boolean).join(" · ");
}

/** 목록 고치기 → save_prep_items로 보낼 값. 빈 이름은 빼고, 같은 이름이 또 있으면 하나만 */
export function prepItemsPayload(items: { k?: string; label: string }[]): { k?: string; label: string }[] {
  const seen = new Set<string>();
  const out: { k?: string; label: string }[] = [];
  for (const i of items) {
    const label = i.label.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push(i.k ? { k: i.k, label } : { label });
  }
  return out.slice(0, 30);
}

/** 기본 목록 고르기: 중고기계면 중고 목록, 아니면 새 기계 목록 */
export const prepKindOf = (machineType: string | null | undefined): "new" | "used" => (machineType === "중고기계" ? "used" : "new");
export type PrepKind = "new" | "used" | "customer";
export const PREP_KIND_LABEL: Record<PrepKind, string> = { new: "새 기계", used: "중고", customer: "손님 기계" };

export type DeliveryMachine = { status: string | null; customer_name?: string | null } | null | undefined;

/** 출고 완료 전에 볼 것: 남은 할 일 · 출고 손님 · 판매 처리 상태 */
export function deliveryCheck(input: {
  items: PrepItem[] | null | undefined; buyerId: string | null | undefined; machine: DeliveryMachine; canSell: boolean;
}) {
  const p = prepProgress(input.items);
  const inStock = input.machine?.status === "재고중";
  const sold = !!input.machine && !inStock;
  return {
    left: p.left,
    needBuyer: inStock && !input.buyerId,
    /** 출고하면서 판매 처리도 할 수 있음 (재고중 + 권한 + 출고 손님) */
    canSellNow: inStock && input.canSell && !!input.buyerId,
    inStock,
    sold,
    soldTo: sold ? (input.machine?.customer_name ?? null) : null,
  };
}

/** 변경 기록 한 줄: 「출고 준비: 3/8 → 4/8 (시운전 함)」 */
export function prepLogLine(before: unknown, after: unknown): string {
  const a = readPrepItems(before) ?? [];
  const b = readPrepItems(after) ?? [];
  const pa = prepProgress(a);
  const pb = prepProgress(b);
  const wasDone = new Map(a.map((i) => [i.k, !!i.done_at]));
  const did = b.filter((i) => i.done_at && wasDone.get(i.k) === false).map((i) => i.label);
  const undid = b.filter((i) => !i.done_at && wasDone.get(i.k) === true).map((i) => i.label);
  const added = b.filter((i) => !wasDone.has(i.k)).map((i) => i.label);
  const kept = new Set(b.map((i) => i.k));
  const removed = a.filter((i) => !kept.has(i.k)).map((i) => i.label);
  const notes = [
    did.length ? `${did.join(", ")} 함` : "",
    undid.length ? `${undid.join(", ")} 안 한 걸로` : "",
    added.length ? `${added.join(", ")} 더함` : "",
    removed.length ? `${removed.join(", ")} 뺌` : "",
  ].filter(Boolean).join(" · ");
  const head = a.length === 0 && b.length > 0 ? `출고 준비 시작 (${pb.total}개)`
    : b.length === 0 ? "출고 준비 목록 비움"
    : `출고 준비: ${pa.done}/${pa.total} → ${pb.done}/${pb.total}`;
  return notes && a.length > 0 && b.length > 0 ? `${head} (${notes})` : head;
}
