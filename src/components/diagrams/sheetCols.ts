import { useCallback, useSyncExternalStore } from "react";

/** 도면 그림을 한 줄에 몇 개씩 볼지. 이 기기에 기억하고, 도면을 고르는 화면이 모두 같은 값을 쓴다. */
export const COLS_KEY = "diagram.cols";
const WIDE = 640;
type Saved = { phone?: number; wide?: number };

export const colsRange = (wide: boolean): [number, number] => (wide ? [2, 8] : [1, 4]);
/** 고르지 않았을 때: 작은 휴대폰은 2개, 조금 큰 휴대폰은 3개, 태블릿·PC는 4개 */
export const defaultCols = (width: number) => (width >= WIDE ? 4 : width >= 400 ? 3 : 2);

export function colsFor(raw: string | null, width: number): number {
  let saved: Saved = {};
  try { saved = (JSON.parse(raw ?? "{}") as Saved | null) ?? {}; } catch { /* 깨진 값은 처음 값으로 */ }
  const wide = width >= WIDE, n = wide ? saved.wide : saved.phone, [lo, hi] = colsRange(wide);
  return typeof n === "number" && Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : defaultCols(width);
}

let memory: string | null = null; // 저장이 막힌 브라우저에서도 이번에는 듣게
const read = () => { try { return localStorage.getItem(COLS_KEY) ?? memory; } catch { return memory; } };
const listeners = new Set<() => void>();
const watch = (f: () => void) => {
  listeners.add(f);
  window.addEventListener("resize", f); window.addEventListener("storage", f);
  return () => { listeners.delete(f); window.removeEventListener("resize", f); window.removeEventListener("storage", f); };
};

export function setSheetCols(n: number) {
  const wide = window.innerWidth >= WIDE, [lo, hi] = colsRange(wide);
  let saved: Saved = {};
  try { saved = (JSON.parse(read() ?? "{}") as Saved | null) ?? {}; } catch { /* 새로 적는다 */ }
  memory = JSON.stringify({ ...saved, [wide ? "wide" : "phone"]: Math.min(hi, Math.max(lo, n)) });
  try { localStorage.setItem(COLS_KEY, memory); } catch { /* 이번에만 */ }
  listeners.forEach((f) => f());
}

export function useSheetCols() {
  const cols = useSyncExternalStore(watch, useCallback(() => colsFor(read(), window.innerWidth), []));
  const wide = useSyncExternalStore(watch, () => window.innerWidth >= WIDE);
  const [min, max] = colsRange(wide);
  return { cols, min, max, wide, /** 휴대폰에서 그림이 클 때는 글씨도 크게 */ big: !wide && cols <= 2, style: { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } };
}
