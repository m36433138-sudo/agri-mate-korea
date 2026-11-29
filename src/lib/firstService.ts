import type { VisitInput } from "@/lib/onsiteVisits";

/**
 * 50시간 A/S: 새 얀마 트랙터·콤바인은 판 뒤 첫 50시간 점검을 해 주고 YCMS(얀마 본사)에 등록하면
 * 필터·오일 값을 본사가 준다. 판 기계마다 받았는지, YCMS에 올렸는지 본다.
 */
export const FS_CLASSES = ["농업용트랙터", "콤바인"] as const;

export type FsRecord = {
  id: string; machine_id: string; done_on: string | null; hours: number | null; technician: string | null;
  ycms_done: boolean; ycms_done_on: string | null; skipped: boolean; skip_reason: string | null;
  onsite_visit_id: string | null; notes: string | null; updated_at: string;
};
export type FsCustomer = { id: string; name: string; phone: string | null; address: string | null; branch: string | null };
export type FsMachine = {
  id: string; model_name: string; serial_number: string | null; classification: string | null; machine_type: string | null;
  manufacturer: string | null; sale_date: string | null; customer_id: string | null; customers: FsCustomer | null;
};

export type FsStatus = "todo" | "scheduled" | "ycms" | "done" | "skip";
export const FS_STATUS_LABEL: Record<FsStatus, string> = {
  todo: "안 받음", scheduled: "출장 잡힘", ycms: "YCMS 등록 필요", done: "완료", skip: "해당없음",
};

/** 새 얀마 트랙터·콤바인이고 누구에게 언제 팔았는지 알 때만 대상 */
export function isFirstServiceTarget(m: Pick<FsMachine, "machine_type" | "classification" | "manufacturer" | "sale_date" | "customer_id">): boolean {
  return m.machine_type === "새기계" && (FS_CLASSES as readonly string[]).includes(m.classification ?? "")
    && !!m.sale_date && !!m.customer_id && (m.manufacturer ?? "얀마").trim() === "얀마";
}

export function fsStatus(rec: Pick<FsRecord, "skipped" | "done_on" | "ycms_done" | "onsite_visit_id"> | null | undefined): FsStatus {
  if (!rec) return "todo";
  if (rec.skipped) return "skip";
  if (rec.done_on) return rec.ycms_done ? "done" : "ycms";
  if (rec.onsite_visit_id) return "scheduled";
  return "todo";
}

export const daysSince = (date: string, today: string) => Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);

/** 판 지 60일이 넘도록 안 받은 기계는 먼저 연락 (한가한 여름·겨울에 출장) */
export const LATE_DAYS = 60;
export const isLate = (status: FsStatus, saleDate: string | null, today: string) => status === "todo" && !!saleDate && daysSince(saleDate, today) > LATE_DAYS;

export const machineKind = (classification: string | null) => (classification === "농업용트랙터" ? "트랙터" : classification ?? "기타");

/** 「출장 잡기」: 방문수리에 50시간 A/S로 넣을 내용 */
export function visitFor(m: FsMachine): VisitInput {
  const c = m.customers;
  return {
    status: "대기", category: "50시간 A/S", branch: c?.branch === "강진" ? "강진" : "장흥", priority: "한가할 때", requested: null,
    customer_name: c?.name ?? "고객", phone: c?.phone ?? null, address: c?.address ?? null, customer_id: m.customer_id,
    detail: ["50시간 A/S", m.sale_date && `판매 ${m.sale_date}`, m.serial_number && `제조번호 ${m.serial_number}`].filter(Boolean).join(" · "),
    machine: machineKind(m.classification), model: m.model_name, technician: null, scheduled_on: null, completed_on: null,
  };
}

/** 위에서부터: 늦은 것 → 안 받음 → 출장 잡힘 → YCMS 등록 필요 → 완료 → 해당없음, 같은 무리는 오래 판 순 */
const ORDER: Record<FsStatus, number> = { todo: 1, scheduled: 2, ycms: 3, done: 4, skip: 5 };
export function sortRows<T extends { status: FsStatus; late: boolean; sale_date: string | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Number(b.late) - Number(a.late) || ORDER[a.status] - ORDER[b.status] || (a.sale_date ?? "").localeCompare(b.sale_date ?? ""));
}
