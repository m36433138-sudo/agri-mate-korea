import type { SheetRow } from "@/types/operations";

/**
 * 작업현황판 한 줄 → 방문수리 입력 칸 기본값.
 * 기계를 들이지 않고 현장에서 고치기로 했을 때 쓴다. 요구사항·위치·아직 안 끝난 조달 메모·비고를 요청 내용 한 칸에 모은다.
 */
export type OnsiteDefaults = {
  category: string; branch: string; customer_name: string; phone: string; address: string; detail: string;
  machine: string; model: string; serial: string; technician: string; customer_id: string | null;
};

const t = (v: string | null | undefined) => (v ?? "").trim();

export function onsiteDefaultsFromRow(row: SheetRow, pendingNotes: string[] = []): OnsiteDefaults {
  const address = t(row.주소) || t(row.위치);
  const detail = [
    t(row.손님요구사항),
    t(row._diagnosis) ? `진단: ${t(row._diagnosis)}` : "",
    t(row.주소) && t(row.위치) && t(row.위치) !== t(row.주소) ? `위치: ${t(row.위치)}` : "",
    pendingNotes.map(t).filter(Boolean).length ? `필요 부품: ${pendingNotes.map(t).filter(Boolean).join(", ")}` : "",
    t(row.비고) ? `비고: ${t(row.비고)}` : "",
  ].filter(Boolean).join(" · ");
  return {
    category: "출장",
    branch: row._branch,
    customer_name: t(row.손님성명),
    phone: t(row.전화번호),
    address,
    detail,
    machine: t(row.기계),
    model: t(row.품목),
    serial: t(row.제조번호),
    technician: t(row.수리기사),
    customer_id: null,
  };
}

/** 기계를 아직 안 들였거나 손대기 전인 작업만 옮긴다 (수리 중인 기계는 이미 가게에 있다) */
export const canMoveToOnsite = (status: string) => status === "입고대기" || status === "수리대기" || status === "보류";

/** 전화번호 비교용 숫자만 */
export const phoneDigits = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "");

/** 같은 전화번호 고객이 딱 한 명이면 그 고객과 잇는다 */
export function pickCustomerByPhone<T extends { id: string; phone: string | null }>(phone: string, candidates: T[]): T | null {
  const d = phoneDigits(phone);
  if (d.length < 9) return null;
  const hits = candidates.filter((c) => phoneDigits(c.phone) === d);
  return hits.length === 1 ? hits[0] : null;
}
