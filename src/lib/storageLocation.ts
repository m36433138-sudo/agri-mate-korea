/**
 * 재고 기계 보관 위치: 재고 기계가 지금 어디 서 있는지 (마켓에는 안 나간다).
 * 주로 쓰는 세 곳은 칩으로 고르고, 그 밖은 직접 적는다. 팔리면 DB가 지운다.
 */
export const STORAGE_LOCATIONS = ["장흥 얀마", "강진 축사", "강진 얀마"] as const;

/** 목록 필터에서 「위치 안 적음」 */
export const NO_LOCATION = "위치 안 적음";

const squash = (v: string) => v.replace(/\s+/g, "");

/** 저장할 모양: 앞뒤·겹친 칸을 정리하고, 띄어쓰기만 다른 주요 위치(「강진축사」)는 그 이름으로 맞춘다. 비면 null */
export function storageLocationForSave(v: string | null | undefined): string | null {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  const known = STORAGE_LOCATIONS.find((k) => squash(k) === squash(t));
  return (known ?? t).slice(0, 40);
}

/** 이 기계가 고른 필터에 맞나 ("" = 전체, NO_LOCATION = 안 적은 기계) */
export function matchesStorageLocation(loc: string | null | undefined, filter: string): boolean {
  if (!filter) return true;
  const saved = storageLocationForSave(loc);
  if (filter === NO_LOCATION) return !saved;
  return saved === filter;
}

/** 필터 칩: 주요 세 곳(0대여도) → 그 밖에 적힌 곳(많은 순) → 위치 안 적음(있을 때만) */
export function storageLocationCounts(locs: (string | null | undefined)[]): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  let none = 0;
  for (const l of locs) {
    const s = storageLocationForSave(l);
    if (!s) { none += 1; continue; }
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  const main = STORAGE_LOCATIONS.map((k) => ({ label: k as string, count: counts.get(k) ?? 0 }));
  const others = [...counts.entries()]
    .filter(([k]) => !(STORAGE_LOCATIONS as readonly string[]).includes(k))
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ko"));
  return [...main, ...others, ...(none ? [{ label: NO_LOCATION, count: none }] : [])];
}
