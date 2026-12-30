/**
 * 작업현황판의 「하는 일」: 새 기계는 고치는 게 아니라 세팅하고, 중고는 다 뜯어서 고치기도 한다.
 * 단계는 여섯 개 그대로 두고, 보이는 말(세팅중 · 분해중)과 위쪽 묶음 버튼만 달라진다.
 */
import type { OperationStatus, SheetRow } from "@/types/operations";

export type WorkKind = "수리" | "세팅" | "분해수리";
export const WORK_KINDS: { key: WorkKind; label: string }[] = [
  { key: "수리", label: "수리" }, { key: "세팅", label: "새기계 세팅" }, { key: "분해수리", label: "분해수리" },
];

const NEW_STOCK = "재고 새 기계", USED_STOCK = "재고 중고";

/** 고르지 않았으면: 재고 새 기계는 세팅, 나머지는 수리 */
export function autoKind(customerName: string | null | undefined): WorkKind {
  return (customerName ?? "").trim() === NEW_STOCK ? "세팅" : "수리";
}
export const kindOf = (row: Pick<SheetRow, "_workKind" | "손님성명">): WorkKind => row._workKind ?? autoKind(row.손님성명);

const WORDS: Record<WorkKind, Partial<Record<OperationStatus, string>>> = {
  수리: {},
  세팅: { 수리대기: "세팅대기", 수리중: "세팅중", 수리완료: "세팅완료" },
  분해수리: { 수리대기: "분해대기", 수리중: "분해중" },
};
/** 줄에 보일 단계 말 */
export const stageWord = (status: OperationStatus, kind: WorkKind): string => WORDS[kind][status] ?? status;

/** 다음 단계 단추의 말 */
export function nextWord(label: string, kind: WorkKind): string {
  if (kind === "세팅") return label === "수리시작" ? "세팅시작" : label === "수리완료" ? "세팅완료" : label;
  if (kind === "분해수리") return label === "수리시작" ? "분해시작" : label;
  return label;
}

/** 기다리는 부품: 적어 둔 것, 없으면 시트에서 온 「부품대기」 */
export function waitingText(row: Pick<SheetRow, "_waitingFor" | "status_label">): string | null {
  const w = row._waitingFor?.trim();
  if (w) return w;
  return /부품\s*대기/.test(row.status_label ?? "") ? "" : null;
}
/** 신모델에 자주 늦게 오는 것 (한 번에 넣기) */
export const WAIT_PICKS = ["약제살포기", "묘매트", "시비기", "햇빛가리개"];
/** 고른 것을 글에 넣고 빼기 */
export function toggleWait(text: string, item: string): string {
  const list = text.split(/[,·]/).map((x) => x.trim()).filter(Boolean);
  return (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]).join(", ");
}

export type BoardGroup = "세팅" | "중고" | "대기";
export const BOARD_GROUPS: { key: BoardGroup; label: string }[] = [
  { key: "세팅", label: "새기계 세팅" }, { key: "중고", label: "중고기계" }, { key: "대기", label: "부품 대기" },
];
/** 위쪽 묶음 버튼에 들어가는 줄인지 (한 줄이 여러 묶음에 들어갈 수 있다). 조달에 안 온 부품이 있어도 부품 대기 */
export function inGroup(row: SheetRow, group: BoardGroup, partsLeft = 0): boolean {
  if (group === "세팅") return kindOf(row) === "세팅";
  if (group === "중고") return (row.손님성명 ?? "").trim() === USED_STOCK || kindOf(row) === "분해수리";
  return waitingText(row) !== null || partsLeft > 0;
}

/** 시간 칸에 친 글 → 저장할 값 (빈 칸은 지우기) */
export function hoursOf(text: string): number | null {
  const n = Number(text.replace(/\D/g, "").slice(0, 5));
  return n > 0 ? n : null;
}
export const hoursText = (h: number) => `${h.toLocaleString("ko-KR")}시간`;
