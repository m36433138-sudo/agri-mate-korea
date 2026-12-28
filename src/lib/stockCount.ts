/**
 * 부품 재고 실사 (부품관리 「재고 실사」).
 * 세는 순서는 창고 위치 순서 그대로다: 열 → 앞 번호(칸) → 자리. 위치 읽기·순서는 partLocation.ts 것만 쓴다.
 * 부품 하나는 한 번만 센다: 위치가 두 곳이면 첫 위치에서 세고, 둘째 위치에는 「여기에도 있어요」로만 보인다.
 */
import { buildLocIndex, compareLocText, groupSpots, parseLoc, type LocEntry, type LocRow } from "./partLocation";

/** 열 이름 자리에 쓰는 두 묶음: 열로 못 읽는 위치, 위치를 안 적은 부품 */
export const OTHER_COL = "기타";
export const NONE_COL = "위치 없음";
export const MAX_LOC = 8;

export type CountPart = { code: string; name: string; qty: number; main: string | null; sub: string | null; alt: string | null };
export type PartRaw = [string, string, number, string | null, string | null, string | null];
export type CountEntry = {
  id: number; code: string; key: string; spot: string | null; system: number; counted: number;
  mainBefore: string | null; subBefore: string | null; mainAfter: string | null; subAfter: string | null;
  made: boolean; userId: string | null; who: string | null; at: string; memo: string | null; undone: boolean; name: string;
};
export type EntryRaw = [number, string, string, string | null, number, number, string | null, string | null, string | null, string | null, boolean, string | null, string | null, string, string | null, boolean, string];

export const tidyLoc = (v: string | null | undefined): string | null => (v ?? "").replace(/\s+/g, " ").trim() || null;
export const readPart = ([code, name, qty, main, sub, alt]: PartRaw): CountPart => ({ code, name: name ?? "", qty: qty ?? 0, main: tidyLoc(main), sub: tidyLoc(sub), alt: alt || null });
export const readEntry = (r: EntryRaw): CountEntry => ({
  id: r[0], code: r[1], key: r[2], spot: r[3], system: r[4], counted: r[5], mainBefore: r[6], subBefore: r[7], mainAfter: r[8], subAfter: r[9],
  made: r[10], userId: r[11], who: r[12], at: r[13], memo: r[14], undone: r[15], name: r[16],
});

export type CountPerson = { name: string; user_id: string | null; columns: string[] | null };
export type StockCount = {
  id: string; branch: "장흥" | "강진"; title: string; starts_on: string; ends_on: string; columns: string[] | null; people: CountPerson[]; status: "open" | "closed";
  total_parts: number | null; left_parts: number | null; left_columns: { col: string; left: number }[] | null; close_note: string | null; closed_at: string | null; closed_by_name: string | null;
  created_by_name: string | null; created_at: string; counted?: number;
};

/* ── 순서 ───────────────────────────────────────────── */

/** 그 위치의 열 이름 */
export function columnOf(raw: string | null | undefined): string {
  const loc = parseLoc(raw);
  return !loc ? NONE_COL : loc.col || OTHER_COL;
}
/** 같은 자리인지 견주는 값 (Q1-20 과 「Q1-20..」 은 같은 자리) */
export function spotKey(raw: string | null | undefined): string {
  const loc = parseLoc(raw);
  return !loc ? "" : loc.col ? [loc.col, ...loc.tokens].join("-") : (tidyLoc(raw) ?? "");
}
export const homeOf = (p: Pick<CountPart, "main" | "sub">): string | null => p.main ?? p.sub;

/** home: 여기서 센다 · also: 둘째 위치라 안내만 · moved: 세다가 다른 자리로 옮긴 부품 */
export type PlanItem = { code: string; role: "home" | "also" | "moved" };
export type PlanSpot = { key: string; name: string; items: PlanItem[] };
export type PlanBay = { key: string; name: string; range: string; spots: PlanSpot[]; codes: string[] };
export type PlanColumn = { key: string; bays: PlanBay[]; codes: string[] };

const ALSO = "\u0001", MOVED = "\u0002";
const itemOf = (code: string): PlanItem => (code[0] === ALSO ? { code: code.slice(1), role: "also" } : code[0] === MOVED ? { code: code.slice(1), role: "moved" } : { code, role: "home" });
const RANK = { home: 0, also: 1, moved: 2 };
/** 위치 없는 부품은 자리가 없으니 이름순으로 이만큼씩 끊는다 */
const NONE_STEP = 30;

/** 한 창고의 부품 → 세는 순서. entries: 되돌리지 않은 센 기록 (옮긴 부품의 옛 자리를 남기는 데 쓴다) */
export function buildPlan(parts: Iterable<CountPart>, entries: Iterable<CountEntry> = [], scope: string[] | null = null): PlanColumn[] {
  const was = new Map<string, Set<string>>(), counted = new Set<string>();
  for (const e of entries) {
    counted.add(e.code);
    if (e.made || spotKey(e.mainBefore ?? e.subBefore) === spotKey(e.mainAfter ?? e.subAfter)) continue;
    const s = was.get(e.code) ?? new Set<string>();
    was.set(e.code, s.add(e.mainBefore ?? e.subBefore ?? ""));
  }
  const rows: LocRow[] = [], none: { item: PlanItem; name: string }[] = [];
  const put = (code: string, loc: string) => rows.push({ part_code: code, quantity: 0, location_main: loc, location_sub: null });
  for (const p of parts) {
    const home = homeOf(p), here = spotKey(home);
    if (home) put(p.code, home);
    // 위치도 수량도 없는 부품은 셀 것이 없다 (센 기록이 있으면 남긴다)
    else if (p.qty !== 0 || counted.has(p.code)) none.push({ item: { code: p.code, role: "home" }, name: p.name });
    if (p.main && p.sub && spotKey(p.sub) !== here) put(ALSO + p.code, p.sub);
    for (const old of was.get(p.code) ?? []) {
      if (spotKey(old) === here) continue;
      if (old) put(MOVED + p.code, old);
      else none.push({ item: { code: p.code, role: "moved" }, name: p.name });
    }
  }
  const index = buildLocIndex(rows);
  const bay = (col: string, key: string, name: string, range: string, entries: LocEntry[]): PlanBay => {
    const spots = groupSpots(entries).map((s) => ({
      key: s.key, name: s.name, items: s.entries.map((e) => itemOf(e.code)).sort((a, b) => RANK[a.role] - RANK[b.role] || (a.code < b.code ? -1 : 1)),
    }));
    return { key: `${col}|${key}`, name, range, spots, codes: spots.flatMap((s) => s.items.filter((i) => i.role === "home").map((i) => i.code)) };
  };
  const column = (key: string, bays: PlanBay[]): PlanColumn => ({ key, bays, codes: bays.flatMap((b) => b.codes) });
  const out = index.columns.map((c) => column(c.col, c.bays.map((b) =>
    bay(c.col, String(b.token ?? ""), b.name, b.from !== null && b.to !== null ? (b.from === b.to ? `${b.from}` : `${b.from}~${b.to}`) : "", b.entries))));
  if (index.other.length) out.push(column(OTHER_COL, [bay(OTHER_COL, "", OTHER_COL, "", index.other)]));
  if (none.length) {
    none.sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }) || (a.item.code < b.item.code ? -1 : 1));
    const bays: PlanBay[] = [];
    for (let i = 0; i < none.length; i += NONE_STEP) {
      const items = none.slice(i, i + NONE_STEP).map((x) => x.item);
      bays.push({ key: `${NONE_COL}|${i}`, name: none.length > NONE_STEP ? `${i + 1}~${i + items.length}번째` : NONE_COL, range: "", spots: [{ key: `${NONE_COL}|${i}`, name: "", items }], codes: items.filter((x) => x.role === "home").map((x) => x.code) });
    }
    out.push(column(NONE_COL, bays));
  }
  return scope ? out.filter((c) => scope.includes(c.key)) : out;
}

export const leftOf = (codes: string[], done: (code: string) => boolean): number => codes.reduce((n, c) => n + (done(c) ? 0 : 1), 0);

/** 다음에 셀 칸: 지금 칸 뒤에서 남은 첫 칸, 없으면 앞에서 건너뛴 칸. 다 셌으면 null */
export function nextBay(column: PlanColumn, from: string | null, done: (code: string) => boolean): PlanBay | null {
  const at = column.bays.findIndex((b) => b.key === from);
  return [...column.bays.slice(at + 1), ...column.bays.slice(0, Math.max(0, at + 1))].find((b) => leftOf(b.codes, done) > 0) ?? null;
}
/** 다음에 셀 열 (mine 이 있으면 내 열 안에서 먼저) */
export function nextColumn(plan: PlanColumn[], from: string | null, done: (code: string) => boolean, mine: string[] | null = null): PlanColumn | null {
  const at = plan.findIndex((c) => c.key === from);
  const order = [...plan.slice(at + 1), ...plan.slice(0, Math.max(0, at))].filter((c) => leftOf(c.codes, done) > 0);
  return (mine && order.find((c) => mine.includes(c.key))) ?? order[0] ?? null;
}

/** 시작 열 ~ 끝 열: 화면에 보이는 순서 그대로 (A 다음은 AA 일 수 있어 글자로 셈하지 않는다) */
export function pickRange(order: string[], from: string, to: string): string[] {
  const a = order.indexOf(from), b = order.indexOf(to);
  return a < 0 || b < 0 ? [] : order.slice(Math.min(a, b), Math.max(a, b) + 1);
}
/** 고른 열을 사람이 읽는 글로: 「A~C, S」 */
export function columnsText(picked: string[] | null, order: string[]): string {
  if (!picked) return "전체 열";
  const known = order.filter((c) => picked.includes(c)), runs: string[][] = [];
  for (const c of known) {
    const last = runs[runs.length - 1];
    if (last && order.indexOf(c) === order.indexOf(last[last.length - 1]) + 1) last.push(c); else runs.push([c]);
  }
  const lost = picked.filter((c) => !order.includes(c));
  if (known.length > 1 && known.length === order.length) return "전체 열";
  return [...runs.map((r) => (r.length > 2 ? `${r[0]}~${r[r.length - 1]}` : r.join(", "))), ...lost].join(", ") || "고른 열 없음";
}

/* ── 사람·기간 ──────────────────────────────────────── */

export const defaultTitle = (today: string) => `${today.slice(0, 4)}년 ${Number(today.slice(5, 7)) <= 6 ? "상" : "하"}반기 재고 실사`;
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
export const daysBetween = (a: string, b: string) => dayNo(b) - dayNo(a);

export function periodState(c: Pick<StockCount, "starts_on" | "ends_on">, today: string): { text: string; tone: "soon" | "on" | "today" | "late"; late: number } {
  const start = daysBetween(today, c.starts_on), end = daysBetween(today, c.ends_on);
  if (start > 0) return { text: `${start}일 뒤 시작`, tone: "soon", late: 0 };
  if (end > 0) return { text: `${end}일 남음`, tone: "on", late: 0 };
  return end === 0 ? { text: "오늘까지", tone: "today", late: 0 } : { text: `${-end}일 지남`, tone: "late", late: -end };
}

export const SUGGEST_MONTHS = 6;
/** 진행 중인 실사가 없고, 마지막 실사가 끝난 지 6개월이 지났거나 한 번도 없으면 권한다. last: 마지막으로 끝난 날 */
export function suggestCount(counts: Pick<StockCount, "branch" | "status" | "closed_at">[], branch: string, today: string): { last: string | null } | null {
  const mine = counts.filter((c) => c.branch === branch);
  if (mine.some((c) => c.status === "open")) return null;
  const last = mine.map((c) => (c.closed_at ? new Date(Date.parse(c.closed_at) + 9 * 3600_000).toISOString().slice(0, 10) : "")).sort().pop() || null;
  if (!last) return { last: null };
  const [y, m, d] = last.split("-").map(Number);
  const due = new Date(Date.UTC(y, m - 1 + SUGGEST_MONTHS + 1, 0)); // 6개월 뒤 달의 마지막 날
  const on = new Date(Date.UTC(y, m - 1 + SUGGEST_MONTHS, Math.min(d, due.getUTCDate()))).toISOString().slice(0, 10);
  return today >= on ? { last } : null;
}

/** 내가 맡은 열. null = 정해진 열 없음(다 같이), undefined = 맡은 사람이 아님 */
export function myColumns(people: CountPerson[], me: string | null): string[] | null | undefined {
  const mine = people.filter((p) => p.user_id && p.user_id === me);
  if (!mine.length) return undefined;
  return mine.some((p) => !p.columns) ? null : [...new Set(mine.flatMap((p) => p.columns!))];
}
export const ownersOf = (people: CountPerson[], col: string): string[] => people.filter((p) => p.columns?.includes(col)).map((p) => p.name);

/* ── 찾기·위치 적기 ─────────────────────────────────── */

const bare = (v: string) => v.normalize("NFKC").toUpperCase().replace(/[\s_-]+/g, "");
export const cleanCode = (v: string) => v.normalize("NFKC").toUpperCase().replace(/\s+/g, "");
/** 품번(하이픈·빈칸 무시) 또는 이름의 모든 낱말로 찾기. 품번이 꼭 맞는 것 → 앞이 맞는 것 → 뒤가 맞는 것 순서 */
export function findParts(parts: Iterable<CountPart>, text: string, limit = 12): CountPart[] {
  const q = bare(text), words = text.normalize("NFKC").toUpperCase().split(/\s+/).filter(Boolean);
  if (q.length < 2) return [];
  const hits: { p: CountPart; rank: number }[] = [];
  for (const p of parts) {
    const c = bare(p.code);
    let rank = c === q ? 0 : c.startsWith(q) ? 1 : c.endsWith(q) ? 2 : c.includes(q) ? 3 : p.alt && bare(p.alt) === q ? 4 : -1;
    if (rank < 0 && words.every((w) => p.name.toUpperCase().includes(w))) rank = 5;
    if (rank >= 0) hits.push({ p, rank });
  }
  return hits.sort((a, b) => a.rank - b.rank || Number(b.p.qty > 0) - Number(a.p.qty > 0) || (a.p.code < b.p.code ? -1 : 1)).slice(0, limit).map((h) => h.p);
}

/** 이 창고에 적힌 자리 이름들 (순서대로, 같은 자리는 하나) */
export function spotNames(parts: Iterable<CountPart>): string[] {
  const by = new Map<string, string>();
  for (const p of parts) for (const v of [p.main, p.sub]) if (v && !by.has(spotKey(v))) by.set(spotKey(v), v);
  return [...by.values()].sort(compareLocText);
}
/** 위치 추천: 친 글이 있으면 그걸로 시작하는 자리, 없으면 지금 자리의 앞뒤 자리 */
export function suggestSpots(names: string[], typed: string, near: string | null, limit = 8): string[] {
  const q = bare(typed);
  if (q) return names.filter((n) => bare(n).startsWith(q) && bare(n) !== q).slice(0, limit);
  const at = near ? names.findIndex((n) => spotKey(n) === spotKey(near)) : -1;
  if (!near || at < 0) return [];
  // 가까운 자리부터 고르되 같은 열을 먼저, 보여 줄 때는 위치 순서로
  const far = (i: number) => Math.abs(i - at) + (columnOf(names[i]) === columnOf(near) ? 0 : names.length);
  return names.map((_, i) => i).filter((i) => i !== at).sort((a, b) => far(a) - far(b) || a - b).slice(0, limit).sort((a, b) => a - b).map((i) => names[i]);
}
export const typeLoc = (v: string) => v.normalize("NFKC").toUpperCase().replace(/\s+/g, " ").replace(/^ /, "");
export const locProblem = (v: string): string | null => (v.trim().length > MAX_LOC ? `위치는 ${MAX_LOC}자까지예요 (얀마 전산 규칙)` : null);

/** 읽는 소리의 받침: "" 없음, "ㄹ", "o" 그 밖 (숫자·영문은 읽는 소리로) */
function tail(v: string): "" | "ㄹ" | "o" {
  const c = v.slice(-1).toUpperCase(), k = /[가-힣]/.test(c) ? (c.charCodeAt(0) - 0xac00) % 28 : -1;
  if (k >= 0) return k === 0 ? "" : k === 8 ? "ㄹ" : "o";
  return /[178LR]/.test(c) ? "ㄹ" : /[036MN]/.test(c) ? "o" : "";
}
/** 「Q1-4로」 「S1-3으로」 */
export const ro = (v: string) => `${v}${tail(v) === "o" ? "으로" : "로"}`;
/** 「Q1-4예요」 「S1-3이에요」 */
export const ieyo = (v: string) => `${v}${tail(v) ? "이에요" : "예요"}`;

const moved = (a: string | null, b: string | null) => (a ?? "") !== (b ?? "");
type Did = Pick<CountEntry, "system" | "counted" | "mainBefore" | "mainAfter" | "subBefore" | "subAfter" | "made">;
/** 세면서 고친 것인지 (수량·위치·새 부품) */
export const isChange = (e: Did) => e.made || e.system !== e.counted || moved(e.mainBefore, e.mainAfter) || moved(e.subBefore, e.subAfter);
/** 줄 하나에 한 일: 맞음 / 5 → 3개 / S3-2 → Q1-4 */
export function entryText(e: Did): string {
  if (e.made) return `새로 넣음 ${e.counted}개`;
  const out = [e.system !== e.counted && `${e.system} → ${e.counted}개`, moved(e.mainBefore, e.mainAfter) && `${e.mainBefore ?? "위치 없음"} → ${e.mainAfter ?? "위치 없음"}`,
    moved(e.subBefore, e.subAfter) && `둘째 위치 ${e.subAfter ?? "지움"}`].filter(Boolean);
  return out.length ? out.join(" · ") : `${e.counted}개 맞음`;
}

/* ── 결과 ───────────────────────────────────────────── */

export type ResultRaw = [string, string, string | null, number, number, number, string | null, string | null, string | null, string | null, boolean, string | null, string, string | null, number, number | null];
export type ResultRow = {
  code: string; name: string; spot: string | null; system: number; counted: number; delta: number; from: string | null; to: string | null; subFrom: string | null; subTo: string | null;
  made: boolean; who: string | null; at: string; memo: string | null; price: number; cost: number | null; moved: boolean;
};
export const readResult = (r: ResultRaw): ResultRow => ({
  code: r[0], name: r[1], spot: r[2], system: r[3], counted: r[4], delta: r[5], from: r[6], to: r[7], subFrom: r[8], subTo: r[9], made: r[10], who: r[11], at: r[12], memo: r[13], price: r[14], cost: r[15],
  moved: !r[10] && ((r[6] ?? "") !== (r[7] ?? "") || (r[8] ?? "") !== (r[9] ?? "")),
});
export type ResultSum = { same: number; qty: number; moved: number; made: number; up: number; down: number; upAmount: number; downAmount: number; upCost: number; downCost: number; noCost: number };
export function sumResult(rows: ResultRow[]): ResultSum {
  const s: ResultSum = { same: 0, qty: 0, moved: 0, made: 0, up: 0, down: 0, upAmount: 0, downAmount: 0, upCost: 0, downCost: 0, noCost: 0 };
  for (const r of rows) {
    if (r.made) s.made++; else if (r.delta) s.qty++;
    if (r.moved) s.moved++;
    if (!r.made && !r.delta && !r.moved) s.same++;
    if (!r.delta) continue;
    const n = Math.abs(r.delta), side = r.delta > 0 ? "up" : "down";
    s[side] += n; s[`${side}Amount`] += n * r.price; s[`${side}Cost`] += n * (r.cost ?? 0);
    if (r.cost == null) s.noCost++;
  }
  return s;
}
/** 고친 것 (수량·위치·새 부품) */
export const isFixed = (r: ResultRow) => r.made || r.delta !== 0 || r.moved;
/** 많이 틀린 것부터: 금액이 큰 순, 같으면 개수 */
export const worstFirst = (rows: ResultRow[]) => rows.filter(isFixed).sort((a, b) => Math.abs(b.delta) * b.price - Math.abs(a.delta) * a.price || Math.abs(b.delta) - Math.abs(a.delta) || (a.code < b.code ? -1 : 1));
export const resultKind = (r: ResultRow) => [r.made && "새로 찾음", r.delta !== 0 && !r.made && "수량 다름", r.moved && "위치 다름"].filter(Boolean).join(" · ") || "맞음";

/** 엑셀 표 (머리글 포함). cost: 원가를 볼 수 있을 때만 */
export function resultSheet(rows: ResultRow[], uncounted: CountPart[], cost: boolean): (string | number | null)[][] {
  const when = (at: string) => new Date(Date.parse(at) + 9 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  const head = ["결과", "품번", "부품명", "센 자리", "전산 수량", "센 수량", "차이", "위치(전)", "위치(뒤)", "판매가", "차이 금액(판매가)", ...(cost ? ["원가", "차이 금액(원가)"] : []), "센 사람", "센 때", "메모"];
  return [head,
    ...rows.map((r) => [resultKind(r), r.code, r.name, r.spot, r.system, r.counted, r.delta, r.from, r.to, r.price, r.delta * r.price, ...(cost ? [r.cost, r.cost == null ? null : r.delta * r.cost] : []), r.who, when(r.at), r.memo]),
    ...uncounted.map((p) => ["안 셈", p.code, p.name, homeOf(p), p.qty, null, null, p.main, p.main, null, null, ...(cost ? [null, null] : []), null, null, null]),
  ];
}
