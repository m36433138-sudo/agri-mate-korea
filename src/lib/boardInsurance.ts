/**
 * 작업현황판 ↔ 보험수리.
 * 한 작업에 보험수리(보험사 청구)와 일반 수리(손님 청구)가 같이 있을 수 있다 — 예: 예취부는 보험, 궤도는 일반.
 * 수리내역의 부품은 보험/일반으로 나눠, 일반만 수리이력(손님 청구)으로 넘기고 보험 부품은 보험 견적에 넣는다.
 */
import { nameCore, sameName } from "@/lib/boardRepairMatch";
import { partsForRepair, usedQty, type TakenPart } from "@/lib/draftParts";

export type WorkKinds = { insurance: boolean; general: boolean };

/** 작업 줄의 구분. 예전 줄(칸이 없던 때)은 일반 수리 */
export function workKinds(row: { _insuranceWork?: boolean; _generalWork?: boolean }): WorkKinds {
  const insurance = !!row._insuranceWork;
  return { insurance, general: insurance ? row._generalWork !== false : true };
}

/** 하나는 늘 켜져 있게: 둘 다 끄려 하면 그대로 둔다 */
export function toggleKind(k: WorkKinds, which: keyof WorkKinds): WorkKinds {
  const next = { ...k, [which]: !k[which] };
  return next.insurance || next.general ? next : k;
}

export const kindsLabel = (k: WorkKinds) =>
  k.insurance && k.general ? "보험수리 + 일반 수리" : k.insurance ? "보험수리만" : "일반 수리";

/** 요구사항·비고에 「보험」이 적혔는데 보험수리로 표시하지 않은 줄 (시트에서 온 줄 등) */
export function mentionsInsurance(...texts: (string | null | undefined)[]) {
  return texts.some((t) => !!t && /보\s*험/.test(t));
}

/** 「보험수리 ( 예취부 틀어짐 , 체인 ) 일반 수리 (궤도)」에서 보험 쪽 내용만. 못 나누면 전체 */
export function insuranceDescription(requirements: string | null | undefined): string {
  const text = (requirements ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const m = text.match(/보\s*험\s*(?:수\s*리)?\s*[(（[]([^)）\]]+)[)）\]]/u);
  const pick = m ? m[1] : text;
  return pick.replace(/\s+,/g, ",").replace(/,(?=\S)/g, ", ").replace(/\s+/g, " ").trim();
}

export type InsCand = {
  id: string;
  status: string;
  created_at?: string | null;
  customers?: { name?: string | null; phone?: string | null } | null;
  machines?: { model_name?: string | null } | null;
};

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/**
 * 이 작업에 이을 만한 보험수리 건: 아직 「완료」가 아니고 다른 작업과 안 이어진 것.
 * 같은 손님(이름 핵심이 같거나 전화 끝 8자리가 같음)을 먼저, 나머지는 따로.
 */
export function insuranceCandidates<T extends InsCand>(
  work: { customerName?: string | null; phone?: string | null },
  repairs: T[],
  linkedElsewhere: Set<string>,
): { mine: T[]; others: T[] } {
  const open = repairs.filter((r) => r.status !== "완료" && !linkedElsewhere.has(r.id));
  const tail = digits(work.phone).slice(-8);
  const isMine = (r: T) => {
    const n = r.customers?.name;
    if (n && work.customerName && nameCore(n) && sameName(n, work.customerName)) return true;
    const p = digits(r.customers?.phone).slice(-8);
    return tail.length === 8 && p === tail;
  };
  const newest = (a: T, b: T) => (b.created_at ?? "").localeCompare(a.created_at ?? "");
  return { mine: open.filter(isMine).sort(newest), others: open.filter((r) => !isMine(r)).sort(newest) };
}

export type KindPart = TakenPart & {
  id?: string;
  for_insurance?: boolean | null;
  sent_insurance_repair_id?: string | null;
};

export const isSent = (p: KindPart) => !!p.sent_insurance_repair_id;

/** 수리이력(손님 청구)으로 넘길 부품: 일반 부품의 들어간 수량만 */
export const generalPartsForRepair = (parts: KindPart[]) => partsForRepair(parts.filter((p) => !p.for_insurance));

/** 아직 보험 견적에 안 넣은 보험 부품 (안 쓴 것은 빼고) */
export const unsentInsuranceParts = <T extends KindPart>(parts: T[]) =>
  parts.filter((p) => p.for_insurance && !isSent(p) && usedQty(p) > 0);

export function splitCost(parts: KindPart[], laborCost: number) {
  let general = 0, insurance = 0;
  for (const p of parts) {
    const a = usedQty(p) * (Number(p.unit_price) || 0);
    if (p.for_insurance) insurance += a; else general += a;
  }
  return { generalParts: general, insuranceParts: insurance, customerTotal: general + (Number(laborCost) || 0) };
}

/** 새 부품의 기본 구분: 보험수리만 하는 작업이면 보험 */
export const defaultPartInsurance = (k: WorkKinds) => k.insurance && !k.general;

/** 작업현황판에서 보이는 보험수리 표시 */
export function insuranceTag(k: WorkKinds, linked: { status?: string | null } | null | undefined, linkId?: string | null) {
  if (!k.insurance) return null;
  if (linkId && linked) return { text: `보험 · ${linked.status ?? "-"}`, linked: true };
  if (linkId) return { text: "보험수리", linked: true };
  return { text: "보험 · 건 연결 전", linked: false };
}
