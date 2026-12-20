/**
 * 본기계 / 작업기 구분과 「달린 기계」(machines.kind, machines.mounted_on, migration 0099).
 *
 * - 본기계: 트랙터·콤바인·이앙기·관리기처럼 혼자 움직이는 기계. 작업기를 달 수 있다.
 * - 작업기: 로더·로타리·써레·살포기처럼 본기계에 다는 것. 분류(classification) 「기타」·살포기·측조시비기·베일러가 처음 값.
 * - 작업기는 주인이 같은 본기계에만 달린다 (재고는 재고 기계에, 손님 것은 그 손님 기계에). DB 트리거가 같은 규칙으로 막는다.
 */
import { isUnknownSerial } from "./machineValidation";

export type MachineKind = "본기계" | "작업기";
export const MACHINE_KINDS: MachineKind[] = ["본기계", "작업기"];

const UNIT_CLASSES = new Set(["기타", "약제살포기", "묘매트살포기", "측조시비기", "BALER"]);

/** DB machine_kind_for와 같은 규칙: 분류로 처음 구분을 정한다 (굴삭기는 본기계) */
export function machineKindFor(classification: string | null | undefined, model?: string | null): MachineKind {
  if ((model ?? "").includes("굴삭기")) return "본기계";
  return UNIT_CLASSES.has((classification ?? "").trim()) ? "작업기" : "본기계";
}

type KindLike = { kind?: string | null; classification?: string | null; model_name?: string | null };

/** 저장된 구분, 없으면 분류로 */
export function kindOf(m: KindLike): MachineKind {
  return m.kind === "본기계" || m.kind === "작업기" ? m.kind : machineKindFor(m.classification, m.model_name);
}

export type KindFilter = MachineKind | "전체";
export const matchesKind = (m: KindLike, f: KindFilter) => f === "전체" || kindOf(m) === f;

/** 제조번호를 아직 모르는 기계 (「미확인-…」로 저장됨) */
export const needsSerialCheck = (m: { serial_number?: string | null }) => isUnknownSerial(m.serial_number);

type OwnerLike = KindLike & { id?: string; customer_id: string | null; status: string | null };

/** 주인이 같은가: 손님이 같거나, 둘 다 손님 없이 상태가 같음(재고끼리) */
export function sameOwner(a: OwnerLike, b: OwnerLike): boolean {
  if ((a.customer_id ?? null) !== (b.customer_id ?? null)) return false;
  return a.customer_id != null || a.status === b.status;
}

/** 이 작업기를 이 기계에 달 수 없는 까닭 (달 수 있으면 null) — DB 트리거와 같은 순서·문구 */
export function mountProblem(host: OwnerLike, unit: OwnerLike): string | null {
  if (host.id && unit.id && host.id === unit.id) return "기계를 자기 자신에 달 수는 없어요";
  if (kindOf(unit) !== "작업기") return "작업기만 다른 기계에 달 수 있어요 (이 기계는 본기계예요)";
  if (kindOf(host) !== "본기계") return `${host.model_name ?? "이 기계"}은(는) 작업기라 다른 작업기를 달 수 없어요`;
  if (!sameOwner(host, unit)) return "주인이 같은 기계에만 달 수 있어요 (재고는 재고 기계에, 손님 것은 그 손님 기계에)";
  return null;
}

/* ── 묶음 판매: 달린 재고 작업기를 본기계와 같이 팔기 ─────────────────── */

export type PackageUnit = { id: string; model_name: string; serial_number: string | null; action: "sell" | "detach"; price: string };

const digits = (s: string) => s.replace(/[^\d]/g, "");
const num = (s: string) => Number(digits(s)) || 0;

/** 손님이 내는 전체 금액 = 본기계 판매가 + 같이 파는 작업기 값 */
export function packageTotal(hostPrice: string, units: PackageUnit[]): number {
  return num(hostPrice) + units.filter((u) => u.action === "sell").reduce((s, u) => s + num(u.price), 0);
}

/** sell_machine(p).attachments — 달린 재고 작업기는 모두 「같이 팔기」나 「떼어 두기」 중 하나 */
export function packagePayload(units: PackageUnit[]) {
  return units.map((u) => (u.action === "sell" ? { machine_id: u.id, action: "sell", price: num(u.price) } : { machine_id: u.id, action: "detach" }));
}

/** 같이 파는 작업기 판매가를 안 적었으면 0원(본기계 값에 포함)으로 저장된다는 안내 */
export function packageNotes(units: PackageUnit[]): string[] {
  return units.filter((u) => u.action === "sell" && digits(u.price) === "").map((u) => `${u.model_name}은(는) 따로 값이 없어 본기계 값에 포함돼요`);
}

/* ── 판매 취소: 같이 판 작업기 ───────────────────────────────────── */

export type ReturnUnit = { machineId: string; model: string; price: number };
export type ReturnUnitAction = "back" | "keep";

/** 같이 반납하는 작업기 값 합계 (환불액 제안에 더한다) */
export function returnUnitsTotal(units: ReturnUnit[], picks: Record<string, ReturnUnitAction | undefined>): number {
  return units.filter((u) => (picks[u.machineId] ?? "back") === "back").reduce((s, u) => s + (u.price || 0), 0);
}

export function returnUnitsPayload(units: ReturnUnit[], picks: Record<string, ReturnUnitAction | undefined>) {
  return units.map((u) => ({ machine_id: u.machineId, action: picks[u.machineId] ?? "back" }));
}

/* ── 기계 합치기 ─────────────────────────────────────────────────── */

export type MergeCounts = Record<string, number>;
const COUNT_LABEL: Record<string, string> = {
  repairs: "수리 이력", repair_logs: "수리 기록(예전)", repair_history: "정비 기록", error_codes: "에러코드 기록",
  insurance_repairs: "보험수리", quotes: "견적서", documents: "서류", photos: "사진", attachments: "작업기(예전 방식)",
  units: "달린 작업기", sales_history: "판매·인수 기록", operation_rows: "작업현황판", part_orders: "부품 주문",
  purchase_items: "매입 줄", first_service: "50시간 A/S", used_listing: "중고 매물", cost_sheets: "원가표",
  chat_rooms: "대화방", tasks: "할 일",
};

/** 합칠 때 옮겨지는 것: 「수리 이력 3건 · 사진 5장」 (0건은 뺀다) */
export function mergeCountLines(c: MergeCounts | null | undefined): { label: string; n: number }[] {
  if (!c) return [];
  return Object.entries(COUNT_LABEL)
    .map(([k, label]) => ({ label, n: Number(c[k] ?? 0) }))
    .filter((x) => x.n > 0);
}

/** 어느 쪽을 남길지 처음 제안: 제조번호를 아는 쪽 → 주인이 있는 쪽 → 먼저 등록된 쪽 */
export function suggestKeep<T extends { id: string; serial_number: string | null; customer_id: string | null; created_at: string }>(a: T, b: T): { keep: T; drop: T } {
  const score = (m: T) => (needsSerialCheck(m) ? 0 : 4) + (m.customer_id ? 2 : 0);
  const sa = score(a), sb = score(b);
  if (sa !== sb) return sa > sb ? { keep: a, drop: b } : { keep: b, drop: a };
  return a.created_at <= b.created_at ? { keep: a, drop: b } : { keep: b, drop: a };
}

/**
 * 고객 기계 목록: 본기계에 달린 작업기는 그 본기계 줄 밑으로 접는다.
 * 달린 본기계가 같은 목록에 없으면(다른 사람 기계 등) 그대로 한 줄로 남긴다.
 */
export function splitMounted<T extends { id: string; mounted_on?: string | null }>(rows: T[]): { top: T[]; unitsOf: Map<string, T[]> } {
  const ids = new Set(rows.map((r) => r.id));
  const unitsOf = new Map<string, T[]>();
  const top: T[] = [];
  for (const r of rows) {
    const host = r.mounted_on ?? null;
    if (host && host !== r.id && ids.has(host)) unitsOf.set(host, [...(unitsOf.get(host) ?? []), r]);
    else top.push(r);
  }
  return { top, unitsOf };
}
