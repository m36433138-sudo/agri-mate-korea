/**
 * 메뉴 즐겨찾기: 사람마다 자주 쓰는 메뉴를 위에 모아 둔다.
 * 고른 적이 없으면 팀 기본값을 쓴다 (권한 없는 메뉴는 빠진다).
 */
export type FavItem = { url: string; title: string };

export const FAVORITES_MAX = 12;
/** 휴대폰 아래 탭에 홈 다음으로 올라가는 즐겨찾기 수 */
export const TAB_FAVORITES = 4;

const TECH = ["/workspace", "/dashboard/operations", "/diagrams", "/repairs", "/error-codes"];
const OFFICE = ["/workspace", "/customers", "/receivables", "/part-sales", "/quotes"];
const ADMIN = ["/dashboard/operations", "/customers", "/receivables", "/purchases", "/dashboard/stats"];

/** 팀 기본 즐겨찾기 (기사팀 / 사무팀 / 그 밖의 관리자 / 그 밖의 직원) */
export function defaultFavorites(team: string | null | undefined, isAdmin: boolean): string[] {
  const t = (team ?? "").replace(/\s+/g, "");
  if (t.includes("기사") || t.includes("정비") || t.includes("현장")) return TECH;
  if (t.includes("사무") || t.includes("경리") || t.includes("영업")) return OFFICE;
  return isAdmin ? ADMIN : ["/workspace", "/dashboard/operations", "/repairs", "/customers"];
}

/**
 * 실제로 보여 줄 즐겨찾기: 저장한 목록(없으면 팀 기본값) 순서대로, 지금 권한으로 열 수 있는 메뉴만, 중복 없이.
 */
export function resolveFavorites<T extends FavItem>(saved: string[] | null | undefined, all: T[], fallback: string[]): T[] {
  const byUrl = new Map(all.map((it) => [it.url, it]));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const url of saved ?? fallback) {
    const it = byUrl.get(url);
    if (!it || seen.has(url)) continue;
    seen.add(url);
    out.push(it);
    if (out.length >= FAVORITES_MAX) break;
  }
  return out;
}

/** 휴대폰 아래 탭: 홈 + 즐겨찾기 앞의 4개 (홈이 즐겨찾기에 있어도 한 번만) */
export function favoriteTabs<T extends FavItem>(favorites: T[], home: T | undefined): T[] {
  const rest = favorites.filter((it) => it.url !== "/").slice(0, TAB_FAVORITES);
  return home ? [home, ...rest] : rest;
}

/** 목록에서 하나 넣기/빼기 (넣을 때는 맨 뒤, 최대 개수 넘으면 그대로) */
export function toggleFavorite(list: string[], url: string): string[] {
  if (list.includes(url)) return list.filter((u) => u !== url);
  if (list.length >= FAVORITES_MAX) return list;
  return [...list, url];
}

/** 순서 바꾸기: i번째를 위(-1)·아래(+1)로 */
export function moveFavorite(list: string[], i: number, dir: -1 | 1): string[] {
  const j = i + dir;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** 저장한 목록이 팀 기본값과 같은지 (같으면 「팀 기본」으로 보여 준다) */
export function sameList(a: string[], b: string[]) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
