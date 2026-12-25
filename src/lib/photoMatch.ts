import { modelsOf } from "./diagramModelGroup";
import { jdVariants } from "./partSearch";
import { seriesBooks } from "./repairDiagrams";

/** 실물 사진의 한 점 = 도면의 어느 부품. 부품번호로 이어 두어 같은 부품을 쓰는 다른 기종에서도 쓴다 */
export type MarkStatus = "추정" | "확인함";
export type PhotoMark = {
  id: string;
  photo_id: string;
  x: number;
  y: number;
  part_code: string;
  part_name: string | null;
  diagram_id: string | null;
  callout_no: string | null;
  status: MarkStatus;
  note: string | null;
  /** 맞춘 사람의 계정. 비어 있으면(null) AI가 사진을 보고 맞춰 넣은 것이다 */
  created_by?: string | null;
  created_by_name: string | null;
  confirmed_by_name: string | null;
  confirmed_at: string | null;
  created_at: string;
  /** 사진에서 부품이 차지하는 네모의 크기(%). (x, y)가 한가운데. 예전에 점만 찍은 것은 없다 */
  w?: number | null;
  h?: number | null;
  /** 도면에서 그 부품 그림의 네모 (왼쪽 위 + 크기, %) */
  sheet_x?: number | null;
  sheet_y?: number | null;
  sheet_w?: number | null;
  sheet_h?: number | null;
};
export type Point = { x: number; y: number };

// ───────── 확대·이동 (값은 px, s = 화면에 꼭 맞춘 크기의 몇 배) ─────────
export type View = { s: number; x: number; y: number };
export type Size = { w: number; h: number };
export const MAX_ZOOM = 12;

/** 그림 전체가 들어가는 크기 (ratio = 가로 ÷ 세로) */
export const fitSize = (box: Size, ratio: number): Size =>
  box.w / Math.max(1, box.h) > ratio ? { w: box.h * ratio, h: box.h } : { w: box.w, h: box.w / ratio };

/** 그림이 칸보다 작으면 가운데, 크면 빈 곳이 안 보이게 */
const side = (pos: number, room: number, len: number) => (len <= room ? (room - len) / 2 : Math.min(0, Math.max(room - len, pos)));
export function clampView(v: View, box: Size, fit: Size): View {
  const s = Math.min(MAX_ZOOM, Math.max(1, v.s));
  return { s, x: side(v.x, box.w, fit.w * s), y: side(v.y, box.h, fit.h * s) };
}

/** 칸 안의 한 점(px, py)을 그대로 두고 크기만 바꾼다 */
export function zoomAround(v: View, s: number, px: number, py: number, box: Size, fit: Size): View {
  const k = Math.min(MAX_ZOOM, Math.max(1, s)) / v.s;
  return clampView({ s: v.s * k, x: px - (px - v.x) * k, y: py - (py - v.y) * k }, box, fit);
}

/** 그림의 한 자리(%)를 칸 한가운데로 */
export const centerOn = (p: Point, s: number, box: Size, fit: Size): View =>
  clampView({ s, x: box.w / 2 - (p.x / 100) * fit.w * s, y: box.h / 2 - (p.y / 100) * fit.h * s }, box, fit);

/** 지금 칸 한가운데에 보이는 그림 자리(%) */
export const centerOf = (v: View, box: Size, fit: Size): Point =>
  ({ x: ((box.w / 2 - v.x) / (fit.w * v.s)) * 100, y: ((box.h / 2 - v.y) / (fit.h * v.s)) * 100 });

/** 여러 점이 한눈에 들어오는 배율 (너무 크게 당기지 않는다) */
export function zoomFor(points: Point[], most = 3): { at: Point; s: number } | null {
  if (!points.length) return null;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(x2 - x1, y2 - y1, 1);
  return { at: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, s: Math.max(1, Math.min(most, 60 / span)) };
}

// ───────── 누른 자리에서 찾기 ─────────
export type Box = { x: number; y: number; w: number; h: number };

/** 한 점을 가운데로 하는 네모. 그림 밖으로 나가면 안으로 밀어 넣는다 */
export function boxAround(p: Point, w: number, h: number): Box {
  const [W, H] = [Math.min(100, w), Math.min(100, h)];
  return { x: Math.min(100 - W, Math.max(0, p.x - W / 2)), y: Math.min(100 - H, Math.max(0, p.y - H / 2)), w: W, h: H };
}
export const middleOf = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
export type Corner = "nw" | "ne" | "sw" | "se";
/** 한 모서리를 p로 끌었을 때의 네모 (맞은편 모서리는 그대로, min보다 작아지지 않게) */
export function pullCorner(b: Box, corner: Corner, p: Point, min: Size): Box {
  const right = b.x + b.w, bottom = b.y + b.h;
  const x = Math.min(100, Math.max(0, p.x)), y = Math.min(100, Math.max(0, p.y));
  const [x0, x1] = corner.endsWith("w") ? [Math.max(0, Math.min(x, right - min.w)), right] : [b.x, Math.min(100, Math.max(x, b.x + min.w))];
  const [y0, y1] = corner.startsWith("n") ? [Math.max(0, Math.min(y, bottom - min.h)), bottom] : [b.y, Math.min(100, Math.max(y, b.y + min.h))];
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** 네모들을 모두 감싸는 네모 */
export function unionBox(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
/** 네모가 칸의 fill만큼 차게 당겨 볼 때의 가운데와 배율 */
export const zoomInto = (area: Box, box: Size, fit: Size, fill = 0.62): { at: Point; s: number } => ({
  at: middleOf(area),
  s: Math.min(MAX_ZOOM, Math.max(1, Math.min((box.w * fill) / Math.max(0.01, (area.w / 100) * fit.w), (box.h * fill) / Math.max(0.01, (area.h / 100) * fit.h)))),
});

/** 점에 저장된 사진 네모 / 도면 네모 */
export const boxOfMark = (m: PhotoMark): Box | null => (m.w && m.h ? boxAround(m, m.w, m.h) : null);
export const sheetBoxOfMark = (m: PhotoMark): Box | null =>
  m.sheet_w && m.sheet_h && m.sheet_x != null && m.sheet_y != null ? { x: m.sheet_x, y: m.sheet_y, w: m.sheet_w, h: m.sheet_h } : null;
/** 번호표 자리: 네모가 있으면 부품을 가리지 않게 왼쪽 위 모서리 */
export const badgeOf = (m: PhotoMark): Point => boxOfMark(m) ?? { x: m.x, y: m.y };

/** 누른 자리의 상자: 안에 든 것 중 가장 작은 것, 없으면 손가락 너비(tol px) 안에서 가장 가까운 것 */
export function hitBox<T extends Box>(boxes: readonly T[], p: Point, shown: Size, tol = 18): T | null {
  let inside: T | null = null, near: T | null = null, best = tol;
  for (const b of boxes) {
    const [x, y, w, h] = [Number(b.x), Number(b.y), Number(b.w), Number(b.h)];
    const dx = (Math.max(x - p.x, 0, p.x - x - w) / 100) * shown.w, dy = (Math.max(y - p.y, 0, p.y - y - h) / 100) * shown.h;
    const d = Math.hypot(dx, dy);
    if (d === 0) { if (!inside || w * h < Number(inside.w) * Number(inside.h)) inside = b; }
    else if (d < best) { best = d; near = b; }
  }
  return inside ?? near;
}

/**
 * 도면에서 누른 자리의 상자: 번호 바로 위 → 번호 코앞 → 부품 그림 위(겹치면 작은 것) → 번호 근처.
 * 부품 그림은 넓어서, 번호 옆을 살짝 빗나간 손가락은 번호로 본다.
 */
export function hitPart<T extends Box & { id: string }>(spots: readonly T[], areas: ReadonlyMap<string, { area: Box }>, p: Point, shown: Size): T | null {
  const near = hitBox(spots, p, shown, 8);
  if (near) return near;
  const drawn = spots.flatMap((h) => { const a = areas.get(h.id); return a ? [{ ...a.area, spot: h }] : []; });
  return hitBox(drawn, p, shown, 0)?.spot ?? hitBox(spots, p, shown);
}

/** 누른 자리에서 가장 가까운 점 */
export function hitMark<T extends Point>(marks: readonly T[], p: Point, shown: Size, tol = 20): T | null {
  let best = tol, hit: T | null = null;
  for (const m of marks) {
    const d = Math.hypot(((Number(m.x) - p.x) / 100) * shown.w, ((Number(m.y) - p.y) / 100) * shown.h);
    if (d <= best) { best = d; hit = m; }
  }
  return hit;
}

// ───────── 도면 한 장의 부품 목록 ─────────
type Spot = Box & { id: string; part_code: string; part_name: string | null; callout_no?: string | null; target_diagram_id?: string | null; fitment?: { no: string } | null };
export type SheetPart = { key: string; no: string | null; code: string; name: string | null };

/** 부품표 순서대로 한 줄씩. 부품표가 없는 도면은 그림에 있는 부품번호로 만든다 */
export function sheetParts(spots: readonly Spot[]): SheetPart[] {
  const own = spots.filter((h) => !h.target_diagram_id && h.part_code.trim());
  const table = own.filter((h) => h.fitment).sort((a, b) => Number(a.y) - Number(b.y));
  const names = new Map<string, string>();
  for (const h of own) if (h.part_name && !names.has(h.part_code)) names.set(h.part_code, h.part_name);
  const out: SheetPart[] = [];
  const seen = new Set<string>();
  const add = (code: string, no: string | null) => {
    const key = `${no ?? ""}|${code}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key, no, code, name: names.get(code) ?? null });
  };
  for (const h of table) add(h.part_code, h.fitment!.no || null);
  if (!table.length) {
    const numOf = (h: Spot) => { const n = parseInt(h.callout_no ?? "", 10); return Number.isNaN(n) ? 9999 : n; };
    // 같은 번호의 그림 번호와 이름표가 따로 있으면 번호 있는 쪽 하나로
    for (const h of [...own].sort((a, b) => numOf(a) - numOf(b))) {
      if (!h.callout_no && out.some((r) => r.code === h.part_code)) continue;
      add(h.part_code, h.callout_no ?? null);
    }
  }
  return out;
}

/** 그림이나 부품표에서 누른 상자가 가리키는 줄 */
export const partOfSpot = (parts: readonly SheetPart[], h: Spot): SheetPart | null => {
  const no = h.fitment?.no ?? h.callout_no ?? null;
  return parts.find((r) => r.code === h.part_code && r.no === no) ?? parts.find((r) => r.code === h.part_code) ?? null;
};

/** 그 줄을 도면에서 보여 줄 상자들 (그림 번호 + 부품표 줄). 같은 번호가 있으면 그것만 */
export function spotsOfPart<T extends Spot>(spots: readonly T[], r: Pick<SheetPart, "code" | "no">): T[] {
  const all = spots.filter((h) => !h.target_diagram_id && h.part_code === r.code);
  const same = all.filter((h) => (h.fitment?.no ?? h.callout_no ?? null) === r.no);
  return same.length ? same : all;
}

// ───────── 사진에 맞는 책 ─────────
type Sheet = { kind: "photo" | "diagram"; model_name: string | null };
export type PhotoBooks = { chips: string[]; first: string | null; exact: boolean };

/** 사진 기종과 같은 책을 먼저, 그다음 같은 계열. 여러 기종을 함께 찍은 사진(「YR06 / YR08」)은 책이 여러 권일 수 있다 */
export function photoBooks(all: readonly Sheet[], photoModel: string | null): PhotoBooks {
  const have = new Set<string>();
  for (const d of all) if (d.kind === "diagram") for (const m of modelsOf(d.model_name)) if (m) have.add(m);
  const own = modelsOf(photoModel).filter((m) => have.has(m));
  const near = [...new Set((photoModel ?? "").split("/").map((m) => m.trim()).filter(Boolean).flatMap((m) => {
    const s = seriesBooks([...have], m);
    return [...(s.chip ? [s.chip] : []), ...s.near];
  }))].filter((m) => !own.includes(m));
  const chips = [...own, ...near];
  return { chips, first: chips[0] ?? null, exact: own.length > 0 };
}

/** 한 기종에 책이 여러 권이면(본체·엔진) 장수가 많은 책부터. 책 안의 순서는 그대로 */
export function bigBookFirst<T extends { catalog_edition?: string | null }>(sheets: readonly T[]): T[] {
  const books = new Map<string, T[]>();
  for (const d of sheets) {
    const k = d.catalog_edition ?? "";
    if (!books.has(k)) books.set(k, []);
    books.get(k)!.push(d);
  }
  return [...books.values()].sort((a, b) => b.length - a.length).flat();
}

/** 누른 자리를 감싸는 「도면으로 이동」 상자가 있으면 그 도면을 먼저 권한다 */
export function linkedSheet(spots: readonly Spot[], p: Point): string | null {
  const boxes = spots.filter((h) => h.target_diagram_id);
  return hitBox(boxes, p, { w: 1, h: 1 }, 0)?.target_diagram_id ?? null;
}

// ───────── 맞춘 사진을 도면·부품 상세에서 보기 ─────────
export type PhotoRef = { id: string; title: string; model_name: string | null; image_path: string };
export type PartPhotoRow = PhotoMark & { photo: PhotoRef | null };
/** 부품 하나가 찍힌 사진 한 장 (한 사진에 같은 부품이 여러 개면 점도 여러 개) */
export type PartPhoto = { photo: PhotoRef; marks: PhotoMark[]; sure: boolean };

/** 사진을 찾는 부품번호. 존디어는 「JD-」가 붙은 번호와 안 붙은 번호가 같은 부품이다 */
export const photoKey = (code: string): string => {
  const v = jdVariants(code);
  return v.length > 1 ? v[0].replace(/^JD-/, "") : v[0];
};

/** 부품번호마다 실물 사진: 확인한 사진 → 보고 있는 기종의 사진 → 새로 맞춘 순 */
export function partPhotos(rows: readonly PartPhotoRow[], model: string | null, skipPhoto?: string | null): Map<string, PartPhoto[]> {
  const here = new Set(modelsOf(model).filter(Boolean));
  const out = new Map<string, PartPhoto[]>();
  for (const { photo, ...mark } of rows) {
    if (!photo || photo.id === skipPhoto) continue;
    const key = photoKey(mark.part_code);
    const list = out.get(key) ?? out.set(key, []).get(key)!;
    const same = list.find((g) => g.photo.id === photo.id);
    if (same) same.marks.push(mark);
    else list.push({ photo, marks: [mark], sure: false });
  }
  const sure = (m: PhotoMark) => (m.status === "확인함" ? 1 : 0);
  const newest = (a: PhotoMark, b: PhotoMark) => b.created_at.localeCompare(a.created_at);
  const near = (g: PartPhoto) => (modelsOf(g.photo.model_name).some((m) => here.has(m)) ? 1 : 0);
  for (const list of out.values()) {
    for (const g of list) {
      g.marks.sort((a, b) => sure(b) - sure(a) || newest(a, b));
      g.sure = !!sure(g.marks[0]);
    }
    list.sort((a, b) => Number(b.sure) - Number(a.sure) || near(b) - near(a) || newest(a.marks[0], b.marks[0]));
  }
  return out;
}

/** 작은 칸에 부품 자리가 가운데 오게 당겨 보일 때, 칸에 대한 사진의 크기와 자리(%). 칸에 빈 곳이 생기지 않는다 */
export function cropBox(points: Point[], ratio: number, tile: Size = { w: 4, h: 3 }, most = 2.2) {
  const fit = fitSize(tile, ratio);
  const fill = Math.max(tile.w / fit.w, tile.h / fit.h);
  const z = zoomFor(points, most) ?? { at: { x: 50, y: 50 }, s: 1 };
  const v = centerOn(z.at, fill * z.s, tile, fit);
  return { left: (v.x / tile.w) * 100, top: (v.y / tile.h) * 100, width: ((fit.w * v.s) / tile.w) * 100, height: ((fit.h * v.s) / tile.h) * 100 };
}

/** 작은 칸에 네모 하나가 다 보이게 당긴다. 칸에 대한 그림의 크기와 자리(%). most = 그림을 칸 너비의 몇 배까지 키우나 */
export function cropTo(area: Box, ratio: number, tile: Size = { w: 4, h: 3 }, most = 5, fill = 0.74) {
  const fit = fitSize(tile, ratio);
  const s = Math.min(most * Math.max(tile.w / fit.w, tile.h / fit.h), Math.max(1, Math.min((tile.w * fill) / ((area.w / 100) * fit.w), (tile.h * fill) / ((area.h / 100) * fit.h))));
  const [W, H, at] = [fit.w * s, fit.h * s, middleOf(area)];
  return { left: (side(tile.w / 2 - (at.x / 100) * W, tile.w, W) / tile.w) * 100, top: (side(tile.h / 2 - (at.y / 100) * H, tile.h, H) / tile.h) * 100, width: (W / tile.w) * 100, height: (H / tile.h) * 100 };
}

// ───────── 이름·글 ─────────
/** 새로 올리는 사진 이름: 「YR8D 엔진룸 3」. 이미 있는 번호 다음부터 붙인다 */
export function photoTitles(model: string, part: string, taken: readonly (string | null)[], n: number): string[] {
  const base = `${model.trim()} ${part.trim() || "실물 사진"}`.trim();
  let last = 0;
  for (const t of taken) {
    if (t === base) last = Math.max(last, 1);
    const m = t?.startsWith(`${base} `) ? /^\d+$/.exec(t.slice(base.length + 1)) : null;
    if (m) last = Math.max(last, Number(m[0]));
  }
  return Array.from({ length: n }, (_, i) => `${base} ${last + i + 1}`);
}

const day = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
};
/** 「직원A 확인 · 12월 23일」 / 「직원A 추정 · 12월 23일」 / 「AI 추정 · 12월 23일」 */
export function markWho(m: Pick<PhotoMark, "status" | "created_by" | "created_by_name" | "confirmed_by_name" | "confirmed_at" | "created_at">): string {
  return m.status === "확인함"
    ? `${m.confirmed_by_name ?? "직원"} 확인${m.confirmed_at ? ` · ${day(m.confirmed_at)}` : ""}`
    : `${m.created_by_name ?? (m.created_by === null ? "AI" : "직원")} 추정 · ${day(m.created_at)}`;
}

/** 「부품 2,235가지 중 37가지 맞춤」 */
export const progressText = (p: { total: number; matched: number }): string =>
  p.total ? `부품 ${p.total.toLocaleString("ko-KR")}가지 중 ${p.matched.toLocaleString("ko-KR")}가지 맞춤` : "";

export type LinkedSheet = { id: string; parts: { no: string | null; name: string }[]; sure: boolean };

/** 사진에서 맞춘 부품들이 실린 도면 (맞춘 부품이 많은 도면부터, 같은 부품을 여러 번 표시했으면 한 번만 센다) */
export function linkedSheets(marks: readonly Pick<PhotoMark, "diagram_id" | "part_code" | "part_name" | "callout_no" | "status">[]): LinkedSheet[] {
  const by = new Map<string, LinkedSheet & { codes: Set<string> }>();
  for (const m of marks) {
    if (!m.diagram_id) continue;
    const s = by.get(m.diagram_id) ?? { id: m.diagram_id, parts: [], sure: false, codes: new Set<string>() };
    by.set(m.diagram_id, s);
    s.sure ||= m.status === "확인함";
    if (s.codes.has(m.part_code)) continue;
    s.codes.add(m.part_code);
    s.parts.push({ no: m.callout_no, name: m.part_name || m.part_code });
  }
  return [...by.values()].sort((a, b) => b.parts.length - a.parts.length).map(({ id, parts, sure }) => ({ id, parts, sure }));
}
