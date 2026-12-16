/**
 * 작업현황판에 재고(중고·새) 기계 올리기: 손님 대신 우리 재고 기계를 고치는 작업.
 * 줄에는 machine_id(앱 전용)가 붙고, 수리이력으로 넘기면 손님 없이 그 기계의 재고 수리로 저장된다 (청구 없음, 원가에 들어감).
 */
import { isUnknownSerial } from "@/lib/machineValidation";
import { storageLocationForSave } from "@/lib/storageLocation";

export type BoardStockMachine = {
  id: string;
  model_name: string | null;
  serial_number: string | null;
  machine_type: string | null;
  classification: string | null;
  manufacturer?: string | null;
  storage_location?: string | null;
  key_number?: string | null;
  status?: string | null;
};

/** 작업현황판 「기계」 칸의 네 가지 (시트와 같은 글자) */
export const BOARD_MACHINE_TYPES = ["농업용 트랙터", "콤바인", "이앙기", "기타"] as const;

/** 기계관리의 기종 → 작업현황판 「기계」 칸 */
export function boardMachineType(classification: string | null | undefined): string {
  const c = (classification ?? "").replace(/\s+/g, "");
  if (c.includes("트랙터")) return "농업용 트랙터";
  if (c.includes("콤바인")) return "콤바인";
  if (c.includes("이앙기")) return "이앙기";
  return "기타";
}

/** 손님 이름 칸에 들어갈 말: 「재고 중고」 / 「재고 새 기계」 (기계가 같으면 늘 같은 글자 — DB가 이름이 바뀐 줄의 기계 연결을 끊기 때문) */
export function stockRowName(machineType: string | null | undefined): string {
  return machineType === "중고기계" ? "재고 중고" : "재고 새 기계";
}

/** 제조번호: 「미확인-…」은 비운다 */
export function knownSerial(serial: string | null | undefined): string {
  return serial && !isUnknownSerial(serial) ? serial : "";
}

/** 재고 기계를 고르면 채울 칸들 (위치는 이미 적은 게 있으면 그대로 둔다) */
export function stockRowFields(m: BoardStockMachine, currentLocation = "") {
  return {
    name: stockRowName(m.machine_type),
    machine: boardMachineType(m.classification),
    model: (m.model_name ?? "").trim(),
    serial_number: knownSerial(m.serial_number),
    location: currentLocation.trim() || storageLocationForSave(m.storage_location) || "",
    phone: "",
    address: "",
  };
}

/** 고르는 목록 한 줄의 설명 */
export function stockMachineLine(m: BoardStockMachine): string {
  return [
    m.manufacturer,
    m.classification === "농업용트랙터" ? "트랙터" : m.classification,
    knownSerial(m.serial_number) || null,
    m.key_number ? `키 ${m.key_number}` : null,
  ].filter(Boolean).join(" · ");
}

/** 수리이력 창에 보일 기계 이름 */
export function stockMachineLabel(m: Pick<BoardStockMachine, "model_name" | "serial_number">): string {
  const serial = knownSerial(m.serial_number);
  return `${m.model_name || "모델 없음"}${serial ? ` (${serial})` : ""} · 재고`;
}

/** 중고 먼저, 그다음 입고가 늦은 순(서버가 정렬해 온 순서 유지) */
export function sortStockMachines<T extends BoardStockMachine>(list: T[]): T[] {
  return list
    .map((m, i) => ({ m, i }))
    .sort((a, b) => Number(b.m.machine_type === "중고기계") - Number(a.m.machine_type === "중고기계") || a.i - b.i)
    .map((x) => x.m);
}

/** 중고 매물(used_listings)에 적힌 전 주인. 이어진 고객(prev_owner)이 있으면 그 이름·전화가 먼저 */
export type PrevOwnerListing = {
  machine_id: string;
  prev_owner_name: string | null;
  prev_owner_phone: string | null;
  prev_owner?: { name: string | null; phone: string | null } | null;
};
export type PrevOwner = { name: string; phone: string | null };

const clean = (s: string | null | undefined) => (s ?? "").trim();

/** 재고 중고의 전 주인 (이름이 없으면 없음) */
export function prevOwnerOf(l: PrevOwnerListing): PrevOwner | null {
  const name = clean(l.prev_owner?.name) || clean(l.prev_owner_name);
  if (!name) return null;
  const phone = clean(l.prev_owner?.phone) || clean(l.prev_owner_phone);
  return { name, phone: phone || null };
}

/** 기계 id → 전 주인 */
export function prevOwnerMap(listings: PrevOwnerListing[]): Map<string, PrevOwner> {
  const out = new Map<string, PrevOwner>();
  for (const l of listings) {
    const o = prevOwnerOf(l);
    if (o) out.set(l.machine_id, o);
  }
  return out;
}
