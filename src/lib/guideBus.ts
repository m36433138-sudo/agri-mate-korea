/**
 * 업무 길잡이와 저장 뒤 결과 창을 어느 화면에서든 여는 아주 작은 통로 (창 자체는 처음 열 때 불러온다).
 * GuideHost(Layout)가 듣는다.
 */
import type { SavedInput, SavedKind } from "@/lib/afterSave";

export const GUIDE_EVENT = "agrimate:guide";
export function openGuide(id: string) {
  window.dispatchEvent(new CustomEvent<string>(GUIDE_EVENT, { detail: id }));
}

export const SAVED_EVENT = "agrimate:saved";
const OFF_KEY = "aftersave.off";

export function savedOff(): string[] {
  try { return (localStorage.getItem(OFF_KEY) ?? "").split(",").filter(Boolean); } catch { return []; }
}
export function setSavedOff(kinds: string[]) {
  try { if (kinds.length) localStorage.setItem(OFF_KEY, [...new Set(kinds)].join(",")); else localStorage.removeItem(OFF_KEY); } catch { /* 기억 못 하면 다음에 또 보인다 */ }
}
export const isSavedOff = (kind: SavedKind) => savedOff().includes(kind);

/** 저장이 끝난 뒤 「전산이 이렇게 처리했어요」를 연다. 꺼 두었거나 들을 곳이 없으면 false → 부르는 쪽이 예전처럼 짧게 알린다 */
let hosts = 0;
export function registerSavedHost() {
  hosts += 1;
  return () => { hosts -= 1; };
}
export function showAfterSave(input: SavedInput): boolean {
  if (!hosts || isSavedOff(input.kind)) return false;
  window.dispatchEvent(new CustomEvent<SavedInput>(SAVED_EVENT, { detail: input }));
  return true;
}
