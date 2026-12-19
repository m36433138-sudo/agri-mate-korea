/**
 * 출장 위치 공유: 출근과 상관없이 「출장 위치 공유」를 켠 동안만 내 위치를 동료 지도에 보낸다.
 * 켤 때 얼마 동안 공유할지 고르고(2시간·4시간·저녁 7시까지), 그 시각이 되면 저절로 꺼진다.
 * 공유를 켠 기기가 위치를 보내고, staff_live_locations.share_until 이 지난 줄은 지도에 안 보인다.
 */
const KST = 9 * 3600_000;
const HOUR = 3600_000;

/** 「저녁 7시까지」 */
export const TRIP_EVENING = "19:00";
/** 「저녁 7시까지」를 보여 주려면 적어도 이만큼 남아 있어야 한다 */
const EVENING_MIN_LEFT = 30 * 60_000;

const kstDay = (t: number) => new Date(t + KST).toISOString().slice(0, 10);

/** now 가 든 날(한국 시각)의 HH:MM 시각 (ms) */
export function kstAt(now: number, hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return Date.parse(`${kstDay(now)}T00:00:00Z`) - KST + (h * 60 + m) * 60_000;
}

/** 한국 시각 HH:MM */
export const kstHM = (t: number) => new Date(t + KST).toISOString().slice(11, 16);

export type TripChoiceKey = "2h" | "4h" | "evening";
export type TripChoice = { key: TripChoiceKey; label: string; until: number };

/** 켤 때 고르는 시간: 2시간 · 4시간 · 저녁 7시까지 (저녁 7시가 30분도 안 남았으면 뺀다) */
export function tripChoices(now: number): TripChoice[] {
  const list: TripChoice[] = [
    { key: "2h", label: "2시간", until: now + 2 * HOUR },
    { key: "4h", label: "4시간", until: now + 4 * HOUR },
  ];
  const evening = kstAt(now, TRIP_EVENING);
  if (evening - now >= EVENING_MIN_LEFT) list.push({ key: "evening", label: "저녁 7시까지", until: evening });
  return list;
}

/** 「15:20까지」, 날을 넘기면 「내일 01:20까지」 */
export function untilText(until: number, now: number): string {
  return `${kstDay(until) !== kstDay(now) ? "내일 " : ""}${kstHM(until)}까지`;
}

/** 이 기기에 남겨 둔 출장 (localStorage 글자 → 끝나는 시각 ms). 깨졌으면 null */
export function parseTrip(raw: string | null): number | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { until?: unknown };
    return typeof v?.until === "number" && Number.isFinite(v.until) ? v.until : null;
  } catch {
    return null;
  }
}

export type LiveRow = { sharing: boolean | null; share_until: string | null } | null | undefined;

/** 서버 줄로 본 지금 공유 중인 출장의 끝 시각 (다른 기기에서 켠 공유를 보여 줄 때). 없거나 지났으면 null */
export function serverTripUntil(row: LiveRow, now: number): number | null {
  if (!row?.sharing || !row.share_until) return null;
  const t = Date.parse(row.share_until);
  return Number.isFinite(t) && t > now ? t : null;
}
