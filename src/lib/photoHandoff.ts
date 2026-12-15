/**
 * 홈 「사진으로 등록」에서 고른 파일을 다른 화면으로 넘긴다 (메모리에만 — 새로고침하면 사라진다).
 * 받는 화면은 열릴 때 takeHandoff로 한 번만 꺼내 쓴다. 1분이 지난 파일은 버린다.
 */
export type HandoffKind = "purchase";

let pending: { kind: HandoffKind; files: File[]; at: number } | null = null;

export function handOff(kind: HandoffKind, files: File[]) {
  pending = { kind, files, at: Date.now() };
}

export function takeHandoff(kind: HandoffKind, now = Date.now()): File[] | null {
  if (!pending || pending.kind !== kind) return null;
  const { files, at } = pending;
  pending = null;
  return now - at > 60_000 ? null : files;
}
