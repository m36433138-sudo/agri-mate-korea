/**
 * 관계 고객(개인·법인, 가족) 사이 기계 같이 보기 + 수리 청구 고객 (migration 0090).
 * 기계는 등록된 고객 한 곳에 두고, 법인처럼 계산만 따로 하는 경우 수리비만 관계 고객 장부(repairs.bill_customer_id)로 보낸다.
 * 비어 있으면 지금처럼 기계 주인에게 청구한다.
 */
import type { FamilyRelation } from "./customerFamily";

export type BillOption = {
  id: string;
  name: string;
  /** 「기계 주인」 또는 기계 주인에게 그 고객이 무엇인지 (법인, 아버지…) */
  label: string;
  owner: boolean;
};

/** 청구할 수 있는 고객: 기계 주인 + 주인과 관계로 이어진 고객 (같은 사람은 한 번만) */
export function billOptions(owner: { id: string; name: string } | null | undefined, relations: FamilyRelation[]): BillOption[] {
  if (!owner?.id) return [];
  const out: BillOption[] = [{ id: owner.id, name: owner.name, label: "기계 주인", owner: true }];
  for (const r of relations) {
    if (!r.other_id || out.some((o) => o.id === r.other_id)) continue;
    out.push({ id: r.other_id, name: r.other_name, label: r.other_role?.trim() || "관계", owner: false });
  }
  return out;
}

/** 처음 고를 청구 고객: 직원이 고른 고객이 후보에 있으면 그 고객, 아니면 기계 주인 */
export function defaultBillId(options: BillOption[], preferred?: string | null): string | null {
  if (options.length === 0) return null;
  if (preferred && options.some((o) => o.id === preferred)) return preferred;
  return options[0].id;
}

/** 저장할 값: 기계 주인이면 비운다 (DB 트리거도 같은 규칙) */
export function billCustomerForSave(billId: string | null | undefined, ownerId: string | null | undefined): string | null {
  return billId && billId !== ownerId ? billId : null;
}

/** 청구 고객 이름 (기계 주인이 아니면). 목록·명세서에서 「청구: …」로 보여 준다 */
export function billNameOf(r: { bill_customer_id?: string | null; bill?: { name?: string | null } | null }): string | null {
  return r.bill_customer_id ? r.bill?.name?.trim() || "다른 고객" : null;
}

export type OwnedMachine = { id: string; customer_id: string | null };
export type SharedGroup<T extends OwnedMachine> = { ownerId: string; ownerName: string; role: string; machines: T[] };

/** 관계 고객 기계를 주인별로 묶는다 (관계 순서대로, 기계 없는 고객은 뺀다) */
export function sharedMachineGroups<T extends OwnedMachine>(machines: T[], relations: FamilyRelation[]): SharedGroup<T>[] {
  const seen = new Set<string>();
  const out: SharedGroup<T>[] = [];
  for (const r of relations) {
    if (seen.has(r.other_id)) continue;
    seen.add(r.other_id);
    const ms = machines.filter((m) => m.customer_id === r.other_id);
    if (ms.length) out.push({ ownerId: r.other_id, ownerName: r.other_name, role: r.other_role?.trim() || "관계", machines: ms });
  }
  return out;
}

/** 고객 상세 「전체 수리 이력」: 내 기계 수리 + 다른 기계지만 나에게 청구된 수리 (같은 수리는 한 번) */
export function mergeCustomerRepairs<T extends { id: string; repair_date: string }>(own: T[], billedHere: T[]): T[] {
  const map = new Map<string, T>();
  for (const r of [...own, ...billedHere]) if (!map.has(r.id)) map.set(r.id, r);
  return [...map.values()].sort((a, b) => b.repair_date.localeCompare(a.repair_date));
}
