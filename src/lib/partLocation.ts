/**
 * 부품 창고 위치 번호 읽기·순서.
 *
 * 창고에는 「Q1-4」처럼 적는다: 열 이름(Q, ST, JF…) + 앞 번호(1) - 뒤 번호(4).
 * 글자 순서로 늘어놓으면 Q1-4 다음에 Q10-1이 오므로 언제나 숫자로 견준다: Q1-4 → Q1-10 → Q2-1 → Q10-1.
 * 손으로 적은 값이라 「Q1-20..」 「JG 5-11」 「JH-5-17」 「Q5~3」 「B.K」 「Z열」 「V1-F」도 같은 틀로 읽는다. 적힌 값은 고치지 않는다.
 */

export type LocToken = number | string;
/** col: 열 이름 (영문자로 시작하지 않으면 ""), tokens: 뒤 번호들 (글자가 섞이면 글자 그대로) */
export type Loc = { col: string; tokens: LocToken[] };

const clean = (raw: string) => raw.normalize("NFKC").trim().toUpperCase();

export function parseLoc(raw: string | null | undefined): Loc | null {
  // 「Z열」 → Z, 「B.K」·「CAR IN」 → 글자끼리 붙이기
  const s = clean(raw ?? "").replace(/^([A-Z]+)\s*열/, "$1 ").trim();
  if (!s) return null;
  const m = s.replace(/([A-Z])[.\s]+(?=[A-Z])/g, "$1").match(/^([A-Z]+)(.*)$/);
  if (!m || /[가-힣]/.test(m[2])) return { col: "", tokens: [] };
  return { col: m[1], tokens: (m[2].match(/\d+|[A-Z]+/g) ?? []).map((t) => (/^\d/.test(t) ? Number(t) : t)) };
}

const compareToken = (a: LocToken | undefined, b: LocToken | undefined) => {
  if (a === b) return 0;
  // 번호를 안 적은 것(Q, Q1) → 숫자 → 글자(F, ROOF)
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  if (typeof a === "number") return typeof b === "number" ? a - b : -1;
  return typeof b === "number" ? 1 : a < b ? -1 : 1;
};

export function compareLoc(a: Loc, b: Loc): number {
  if (a.col !== b.col) return !a.col ? 1 : !b.col ? -1 : a.col < b.col ? -1 : 1;
  for (let i = 0; i < Math.max(a.tokens.length, b.tokens.length); i++) {
    const d = compareToken(a.tokens[i], b.tokens[i]);
    if (d) return d;
  }
  return 0;
}

/** 적힌 위치 문자열끼리 견주기. 안 적은 것은 맨 뒤 */
export function compareLocText(a: string, b: string): number {
  const x = parseLoc(a), y = parseLoc(b);
  if (!x || !y) return Number(!x) - Number(!y);
  return compareLoc(x, y) || a.localeCompare(b, "ko", { numeric: true });
}

const keyOf = (l: Loc, n = l.tokens.length) => [l.col, ...l.tokens.slice(0, n)].join("-");

export type LocRow = { part_code: string; quantity: number | null; location_main: string | null; location_sub: string | null };
/** 위치 하나에 놓인 부품 하나 (위치가 두 곳이면 두 줄) */
export type LocEntry = { code: string; qty: number; raw: string; loc: Loc; key: string };
/** 앞 번호 하나 (Q1). name: 창고에 적힌 모양 그대로 (Q1, X-1) */
export type LocBay = { token: LocToken | null; name: string; entries: LocEntry[]; from: number | null; to: number | null };
export type LocColumn = { col: string; entries: LocEntry[]; bays: LocBay[]; stocked: number };
export type LocIndex = { columns: LocColumn[]; other: LocEntry[]; none: number };

const push = <K,>(m: Map<K, LocEntry[]>, k: K, e: LocEntry) => { const l = m.get(k); if (l) l.push(e); else m.set(k, [e]); };

/** 가장 많이 적힌 모양 (같으면 먼저 나온 것) */
function mostWritten(list: string[]): string {
  const n = new Map<string, number>();
  for (const v of list) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}
const tidy = (raw: string) => clean(raw).replace(/[.\s]+$/, "");
const countCodes = (list: LocEntry[], stockedOnly = false) => new Set(list.filter((e) => !stockedOnly || e.qty > 0).map((e) => e.code)).size;
export const kinds = (list: LocEntry[]) => countCodes(list);
export const stockedKinds = (list: LocEntry[]) => countCodes(list, true);

/** 한 창고의 재고 줄 → 열 → 앞 번호 → 위치 순서로 정리 */
export function buildLocIndex(rows: LocRow[]): LocIndex {
  const byCol = new Map<string, LocEntry[]>();
  const other: LocEntry[] = [];
  let none = 0;
  for (const r of rows) {
    let found = false;
    const seen = new Set<string>();
    for (const raw of [r.location_main, r.location_sub]) {
      const loc = parseLoc(raw);
      if (!loc) continue;
      found = true;
      const entry: LocEntry = { code: r.part_code, qty: r.quantity ?? 0, raw: (raw ?? "").trim(), loc, key: loc.col ? keyOf(loc) : (raw ?? "").trim() };
      if (seen.has(entry.key)) continue;
      seen.add(entry.key);
      if (loc.col) push(byCol, loc.col, entry);
      else other.push(entry);
    }
    if (!found) none++;
  }
  const columns = [...byCol].map(([col, list]) => {
    const entries = list.sort((a, b) => compareLoc(a.loc, b.loc) || a.code.localeCompare(b.code));
    const byBay = new Map<string, LocEntry[]>();
    for (const e of entries) push(byBay, String(e.loc.tokens[0] ?? ""), e);
    const bays = [...byBay.values()].map((es): LocBay => {
      const token = es[0].loc.tokens[0] ?? null;
      const nums = es.map((e) => e.loc.tokens[1]).filter((t): t is number => typeof t === "number");
      const name = token === null ? "번호 없음" : mostWritten(es.map((e) => clean(e.raw).match(/^[A-Z.]+[\s-]*(?:\d+|[A-Z]+)/)?.[0].replace(/\s+/g, "") ?? "")) || keyOf(es[0].loc, 1);
      return { token, name, entries: es, from: nums.length ? Math.min(...nums) : null, to: nums.length ? Math.max(...nums) : null };
    });
    return { col, entries, bays, stocked: stockedKinds(entries) };
  }).sort((a, b) => (a.col < b.col ? -1 : 1));
  return { columns, other: other.sort((a, b) => a.raw.localeCompare(b.raw, "ko", { numeric: true })), none };
}

/** 같은 위치끼리 묶기 (순서 유지). name: 가장 많이 적힌 모양 */
export function groupSpots(entries: LocEntry[]): { key: string; name: string; entries: LocEntry[] }[] {
  const by = new Map<string, LocEntry[]>();
  for (const e of entries) push(by, e.key, e);
  return [...by].map(([key, list]) => ({ key, name: mostWritten(list.map((e) => tidy(e.raw))), entries: list }));
}

/** 앞 번호 범위 글: 「Q1 ~ Q33」 */
export function bayRange(c: LocColumn): string {
  const nums = c.bays.filter((b) => typeof b.token === "number");
  if (!nums.length) return "";
  return nums.length === 1 ? nums[0].name : `${nums[0].name} ~ ${nums[nums.length - 1].name}`;
}

/**
 * 검색칸에 친 글이 위치 모양인지: 「Q」 「q열」 「Q1」 「q1-4」 「JF 3 12」.
 * 품번(1X7230-51420, RE504836)이나 긴 낱말은 위치로 보지 않는다.
 */
export function parseLocQuery(text: string): (Loc & { explicit: boolean }) | null {
  const s = clean(text);
  const explicit = /열$/.test(s) || /^[A-Z]+\s*열/.test(s);
  const t = s.replace(/열/g, " ").trim();
  if (!/^[A-Z]{1,6}(?:[\s~_.-]*\d{1,3}(?!\d)(?:[\s~_.-]+(?:\d{1,3}(?!\d)|[A-Z]{1,5}(?![A-Z])))*|[\s~_]+F|-[A-Z]{1,5}(?![A-Z]))?[\s~_.-]*$/.test(t)) return null;
  const loc = parseLoc(t);
  return loc?.col ? { ...loc, explicit } : null;
}

export type LocHit =
  | { kind: "column"; column: LocColumn }
  | { kind: "bay"; column: LocColumn; bay: LocBay; /** 앞 번호는 있는데 그 뒤 번호에는 적힌 부품이 없다 */ missing: string | null }
  | { kind: "spot"; column: LocColumn; bay: LocBay; spot: LocEntry[]; name: string };

/** 이 창고에서 그 위치 찾기. 열이나 앞 번호가 없으면 null */
export function findLoc(index: LocIndex, q: Loc): LocHit | null {
  const column = index.columns.find((c) => c.col === q.col);
  if (!column) return null;
  if (!q.tokens.length) return { kind: "column", column };
  const bay = column.bays.find((b) => b.token === q.tokens[0]);
  if (!bay) return null;
  if (q.tokens.length === 1) return { kind: "bay", column, bay, missing: null };
  const spot = bay.entries.filter((e) => q.tokens.every((t, i) => e.loc.tokens[i] === t));
  const name = `${bay.name}-${q.tokens.slice(1).join("-")}`;
  return spot.length ? { kind: "spot", column, bay, spot, name } : { kind: "bay", column, bay, missing: name };
}

/** 검색칸에 넣을 글: 열은 「Q열」, 앞 번호는 「Q1」 */
export const columnQuery = (col: string) => `${col}열`;
export const bayQuery = (col: string, b: LocBay) => (typeof b.token === "number" ? `${col}${b.token}` : `${col}-${b.token}`);
