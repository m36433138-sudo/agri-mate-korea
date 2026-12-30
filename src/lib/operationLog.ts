import { formatValue, type AuditEntry } from "@/lib/audit";
import { prepLogLine } from "@/lib/boardPrep";

/** 작업현황판 변경 기록 한 줄 (operation_log RPC: 그 작업의 손님·기계와 방문수리로 옮긴 삭제인지가 붙어 온다) */
export type OpLogEntry = AuditEntry & {
  customer_name: string | null; machine: string | null; model: string | null; branch: string | null; status_label: string | null;
  moved_to_onsite: boolean; row_alive: boolean;
};

export type OpLogKind = "등록" | "되살림" | "수정" | "진행상태" | "출고 완료" | "지점 이동" | "삭제" | "방문수리로 옮김";

export const OP_KIND_STYLE: Record<OpLogKind, string> = {
  등록: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  되살림: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  수정: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  진행상태: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  "출고 완료": "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  "지점 이동": "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  삭제: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  "방문수리로 옮김": "bg-violet-500/15 text-violet-700 dark:text-violet-300",
};

/** 작업현황판 칸 이름 (수정 창에 보이는 이름과 같게) */
const OP_FIELD: Record<string, string> = {
  status_label: "진행상태", customer_name: "손님", machine: "기계", model: "품목", phone: "전화", address: "주소", location: "위치",
  technician: "수리기사", requirements: "손님 요구사항", serial_number: "S/N", entry_date: "입고일", repair_start_date: "수리시작일",
  repair_done_date: "수리완료일", dispatch_date: "출고일", contacted: "연락여부", contact_note: "연락사항/견적", notes: "비고",
  writer: "입력자", is_completed: "출고 완료", branch: "지점", priority: "우선순위",
  insurance_work: "보험수리", general_work: "일반 수리", insurance_repair_id: "보험수리 건", machine_id: "재고 기계", prep_checks: "출고 준비", buyer_customer_id: "출고 손님",
  promised_on: "약속한 날", plan_on: "하는 날", diagnosis: "진단", quote_amount: "예상 금액", quote_consent: "손님 답", quote_consent_how: "답 받은 방법", told_what: "손님께 알림",
  machine_hours: "사용시간", work_kind: "하는 일", waiting_for: "기다리는 부품",
};
/** 기록에 보이지 않게 할 칸 (내부 번호) */
const OP_HIDDEN = new Set(["id", "row_index", "source_tab", "created_by", "updated_by", "updated_at", "created_at", "quote_consent_at", "quote_consent_by", "told_at", "told_by"]);
/** 등록·삭제 줄에 보여 줄 칸 (손님·기계는 제목에 따로) */
const OP_SUMMARY = ["status_label", "phone", "technician", "requirements", "entry_date", "notes"];

export const opFieldLabel = (k: string) => OP_FIELD[k] ?? k;

/** 등록 뒤 같은 작업이 그 전에 지워진 적이 있으면 되살린 것 (목록은 최근 것부터) */
export function restoredIds(entries: Pick<AuditEntry, "id" | "row_id" | "action" | "at">[]): Set<number> {
  const out = new Set<number>();
  for (const e of entries) {
    if (e.action !== "등록" || !e.row_id) continue;
    if (entries.some((d) => d.action === "삭제" && d.row_id === e.row_id && d.at <= e.at && d.id < e.id)) out.add(e.id);
  }
  return out;
}

/** 기록 한 줄이 무슨 일이었는지 */
export function opLogKind(e: Pick<OpLogEntry, "action" | "changed" | "moved_to_onsite" | "id">, restored?: Set<number>): OpLogKind {
  if (e.action === "삭제") return e.moved_to_onsite ? "방문수리로 옮김" : "삭제";
  if (e.action === "등록") return restored?.has(e.id) ? "되살림" : "등록";
  const c = (e.changed ?? {}) as Record<string, unknown>;
  const after = (k: string) => (Array.isArray(c[k]) ? (c[k] as unknown[])[1] : undefined);
  if (after("is_completed") === true) return "출고 완료";
  if ("branch" in c) return "지점 이동";
  const keys = Object.keys(c).filter((k) => !OP_HIDDEN.has(k));
  if (keys.length === 1 && keys[0] === "status_label") return "진행상태";
  return "수정";
}

const short = (v: unknown, n = 40) => {
  const s = formatValue(v);
  return s.length > n ? `${s.slice(0, n)}…` : s;
};

/** 사람이 읽는 줄: 수정은 「칸: 전 → 후」, 등록·삭제는 그때 적혀 있던 주요 칸 */
export function opChangeLines(e: Pick<AuditEntry, "action" | "changed">): string[] {
  const c = (e.changed ?? {}) as Record<string, unknown>;
  if (e.action === "수정") {
    const order = Object.keys(OP_FIELD);
    return Object.keys(c)
      .filter((k) => !OP_HIDDEN.has(k) && !(k === "status_label" && "is_completed" in c && Array.isArray(c[k]) && (c[k] as unknown[])[1] === "완료"))
      .sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
      .map((k) => {
        const [a, b] = Array.isArray(c[k]) ? (c[k] as unknown[]) : [undefined, c[k]];
        if (k === "is_completed") return b === true ? "작업현황판에서 빠짐 (실적현황으로)" : "다시 작업현황판에";
        if (k === "insurance_work" || k === "general_work") return `${opFieldLabel(k)}: ${b === true ? "켬" : "끔"}`;
        if (k === "insurance_repair_id") return b ? "보험수리 건과 이음" : "보험수리 건 연결 끊음";
        if (k === "machine_id") return b ? "재고 기계 이음" : "재고 기계 연결 끊음";
        if (k === "prep_checks") return prepLogLine(a, b);
        if (k === "buyer_customer_id") return !b ? "출고 손님 지움" : a ? "출고 손님 바꿈" : "출고 손님 정함";
        return `${opFieldLabel(k)}: ${short(a)} → ${short(b)}`;
      });
  }
  return OP_SUMMARY.filter((k) => c[k] !== undefined && c[k] !== null && c[k] !== "").map((k) => `${opFieldLabel(k)}: ${short(c[k], k === "requirements" ? 60 : 40)}`);
}

/** 제목: 손님 · 기계 품목 */
export function opLogTitle(e: Pick<OpLogEntry, "customer_name" | "machine" | "model">): string {
  const m = [e.machine, e.model].filter(Boolean).join(" ");
  return [e.customer_name || "(이름 없음)", m].filter(Boolean).join(" · ");
}

/** 날짜 묶음 이름: 오늘 · 어제 · 12월 2일 (화) */
export function opDayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const key = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (key(d) === key(now)) return "오늘";
  if (key(d) === key(y)) return "어제";
  const wd = "일월화수목금토"[d.getDay()];
  return `${d.getFullYear() !== now.getFullYear() ? `${d.getFullYear()}년 ` : ""}${d.getMonth() + 1}월 ${d.getDate()}일 (${wd})`;
}

export const opTime = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
export const opWhen = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 되살릴 수 있는 삭제인지 (방문수리로 옮긴 것·이미 되살린 것은 안 됨) */
export const canRestore = (e: Pick<OpLogEntry, "action" | "moved_to_onsite" | "row_alive">) => e.action === "삭제" && !e.moved_to_onsite && !e.row_alive;
