import { getStatus, normalizeStatus, type OperationStatus, type SheetRow } from "@/types/operations";

/** 작업현황판 단계: 판 위 상태 카드·표·카드·수정 창이 모두 이 순서와 색을 쓴다 */
export const OP_STATUS_ORDER: OperationStatus[] = ["입고대기", "수리대기", "수리중", "수리완료", "출고대기", "보류"];

export const OP_STATUS_META: Record<OperationStatus, { label: string; color: string; rowBg: string; badge: string }> = {
  입고대기: { label: "입고대기", color: "#f97316", rowBg: "hsl(25 80% 50% / 0.06)", badge: "bg-orange-500/15 text-orange-700 dark:text-orange-400 ring-orange-500/30" },
  수리대기: { label: "수리대기", color: "#eab308", rowBg: "hsl(48 96% 50% / 0.05)", badge: "bg-yellow-500/15 text-yellow-700 dark:text-yellow-400 ring-yellow-500/30" },
  수리중: { label: "수리중", color: "#3b82f6", rowBg: "hsl(217 91% 58% / 0.06)", badge: "bg-blue-500/15 text-blue-700 dark:text-blue-400 ring-blue-500/30" },
  수리완료: { label: "수리완료", color: "#14b8a6", rowBg: "hsl(174 84% 40% / 0.06)", badge: "bg-teal-500/15 text-teal-700 dark:text-teal-400 ring-teal-500/30" },
  출고대기: { label: "출고대기", color: "#16a34a", rowBg: "hsl(142 71% 45% / 0.06)", badge: "bg-green-500/15 text-green-700 dark:text-green-400 ring-green-500/30" },
  보류: { label: "보류", color: "#6b7280", rowBg: "hsl(220 9% 46% / 0.05)", badge: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400 ring-zinc-500/30" },
};

export type StatusDates = { 입고일?: string; 수리시작일?: string; 수리완료일?: string; 출고일?: string };

/** 적힌 상태와 날짜로 판에서 보일 단계 (판의 getStatus와 같은 규칙) */
export function boardStatus(label: string | null | undefined, dates: StatusDates = {}): OperationStatus {
  return getStatus({ status_label: label ?? "", 입고일: dates.입고일 ?? "", 수리시작일: dates.수리시작일 ?? "", 수리완료일: dates.수리완료일 ?? "", 출고일: dates.출고일 ?? "" } as SheetRow);
}

/**
 * 판의 단계가 아닌 상태 글자(시트에서 온 「부품대기」「출장」「새기계」 같은 것). 판에서는 날짜로 단계를 정해 보여 주므로
 * 화면에 원래 글자를 따로 알려 준다. 「입고대기중」처럼 단계로 읽히는 글자는 해당 없음.
 */
export function oddStatusLabel(label: string | null | undefined): string | null {
  const t = (label ?? "").trim();
  if (!t || t === "완료") return null;
  return normalizeStatus(t) ? null : t;
}

/** 시트·원장과 같은 날짜 모양 (예: 2026. 12. 4) */
export function sheetDateToday(d: Date = new Date()): string {
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}`;
}
