import { distanceKm } from "@/lib/onsiteRoute";

/**
 * 출장 위치 공유를 켠 동안 위치를 얼마나 자주 저장할지.
 * 가만히 있으면 5분에 한 번, 움직이면(300m 넘게) 2분에 한 번까지만 저장한다.
 * 지도·「출장 중 위치」는 15분 안이면 초록(최근)으로 보여 주므로 5분이면 충분하다.
 */
export const LIVE_STILL_MS = 5 * 60_000;
export const LIVE_MOVE_MS = 2 * 60_000;
export const LIVE_MOVE_KM = 0.3;

export type LiveSaved = { at: number; lat: number; lng: number };

/** 새 위치를 지금 저장할지: 처음이면 저장, 5분 지났으면 저장, 2분 지났고 300m 넘게 움직였으면 저장 */
export function shouldSaveLive(prev: LiveSaved | null, here: { lat: number; lng: number }, now: number): boolean {
  if (!prev) return true;
  const gap = now - prev.at;
  if (gap >= LIVE_STILL_MS) return true;
  return gap >= LIVE_MOVE_MS && distanceKm(prev, here) >= LIVE_MOVE_KM;
}
