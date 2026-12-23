/**
 * 도면에서 번호가 가리키는 부품 그림의 자리(네모) 찾기.
 * 번호 옆에서 시작하는 곧은 줄(지시선)을 끝까지 따라가고, 그 끝에 닿은 덩어리를 부품으로 본다.
 * 중심선처럼 가는 줄은 덩어리를 살짝 깎으면 사라지므로 이웃 부품과 떨어진다.
 * 자동으로 찾은 자리는 권하는 값일 뿐이고, 저장하기 전에 사람이 보고 고친다.
 *
 * 줄 굵기·부품 크기의 기준은 가로 2,400칸(PAGE_W)으로 그린 책 한 쪽에서 쟀다.
 * 얀마 YR8D 20장 440곳: 438곳에서 자리를 얻었고 그중 약 30곳은 줄 끝 둘레만(sure = false).
 * 여러 번호를 묶는 조합 번호는 묶인 부품들을 감싼다(grouped). 같은 책 266장에서 40곳이 달라졌고 눈으로 확인했다.
 */
import { unionBox, type Box } from "./photoMatch";

export const PAGE_W = 2400;

export type Picture = { data: Uint8ClampedArray; width: number; height: number };
/** sure = false: 부품의 끝을 몰라 줄 끝 둘레만 잡은 자리 */
export type PartArea = { area: Box; sure: boolean };
type Px = { x: number; y: number };
type Leader = { from: Px; tip: Px; dir: Px; thick: number; len: number };
type Rect = { x0: number; y0: number; x1: number; y1: number };

function inkOf({ data, width, height }: Picture): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let q = 0, k = 0; q < out.length; q++, k += 4) out[q] = data[k + 3] > 127 && data[k] * 0.3 + data[k + 1] * 0.59 + data[k + 2] * 0.11 < 150 ? 1 : 0;
  return out;
}

class Ink {
  constructor(readonly m: Uint8Array, readonly w: number, readonly h: number) {}
  at(x: number, y: number) { const X = Math.round(x), Y = Math.round(y); return X >= 0 && Y >= 0 && X < this.w && Y < this.h && this.m[Y * this.w + X] === 1; }
  /** (x, y)를 지나는 줄의 폭: d와 직각으로 잰 검은 칸의 가운데와 너비 */
  across(x: number, y: number, d: Px, reach: number): { mid: number; wide: number } | null {
    let near = Infinity;
    for (let k = 0; k <= 2; k++) { if (this.at(x - d.y * k, y + d.x * k)) { near = k; break; } if (this.at(x + d.y * k, y - d.x * k)) { near = -k; break; } }
    if (near === Infinity) return null;
    let a = near, b = near;
    while (b - near < reach && this.at(x - d.y * (b + 1), y + d.x * (b + 1))) b++;
    while (near - a < reach && this.at(x - d.y * (a - 1), y + d.x * (a - 1))) a--;
    return { mid: (a + b) / 2, wide: b - a + 1 };
  }
}

const AXIS = Math.sin((1.6 * Math.PI) / 180);
/** 가로·세로에 아주 가까우면 딱 맞춘다 (지시선은 거의 다 가로나 세로다) */
const snap = (d: Px): Px => (Math.abs(d.y) < AXIS ? { x: Math.sign(d.x), y: 0 } : Math.abs(d.x) < AXIS ? { x: 0, y: Math.sign(d.y) } : d);

/** 한 자리에서 한쪽으로 뻗은 곧은 줄을 끝까지 따라간다. 다른 줄에 닿으면 거기가 끝이고, 그 너머로 곧게 이어지면 엇갈린 것으로 보고 지나친다 */
function follow(ink: Ink, from: Px, dir: Px): Leader | null {
  let d = snap(dir), a = { ...from }, thick = 0, gap = 0;
  const widths: number[] = [];
  let len = 0, end = 0, hit = -1, clean = 0;
  for (let k = 1; k < 1500; k++) {
    const x = a.x + d.x * k, y = a.y + d.y * k;
    const c = ink.across(x, y, d, 10);
    if (!c || Math.abs(c.mid) > 2.6) { if (hit >= 0 || ++gap > 2) break; continue; }
    gap = 0;
    if (widths.length < 8) { if (c.wide > 6) return null; widths.push(c.wide); if (widths.length === 8) thick = [...widths].sort((p, q) => p - q)[4]; }
    if (thick && c.wide > thick + 2) {
      if (hit < 0) hit = end;
      clean = 0;
      if (k - hit > 13) break;
      continue;
    }
    // 처음 40칸은 방향을 다듬고, 그 뒤로는 곧게만 간다
    if (hit < 0 && k <= 40 && Math.abs(c.mid) > 0.4) {
      const px = x - d.y * c.mid, py = y + d.x * c.mid;
      if (k < 12) a = { x: a.x - d.y * c.mid * 0.5, y: a.y + d.x * c.mid * 0.5 };
      else { const n = Math.hypot(px - a.x, py - a.y); d = snap({ x: (px - a.x) / n, y: (py - a.y) / n }); }
    }
    if (hit >= 0) { if (++clean < 14) continue; hit = -1; }
    end = k;
    len = k;
  }
  if (hit >= 0) len = hit;
  if (len < 9) return null;
  return { from: a, tip: { x: a.x + d.x * len, y: a.y + d.y * len }, dir: d, thick: thick || 3, len };
}

/** 줄 끝이 부품에 닿지 않고 꺾여 이어지면 그 다음 토막 */
function bend(ink: Ink, l: Leader): Leader | null {
  let best: Leader | null = null;
  for (let deg = -80; deg <= 80; deg += 5) {
    if (Math.abs(deg) < 12) continue;
    const t = (deg * Math.PI) / 180, d = { x: l.dir.x * Math.cos(t) - l.dir.y * Math.sin(t), y: l.dir.x * Math.sin(t) + l.dir.y * Math.cos(t) };
    if (!ink.at(l.tip.x + d.x * 5, l.tip.y + d.y * 5) || !ink.at(l.tip.x + d.x * 10, l.tip.y + d.y * 10)) continue;
    const n = follow(ink, l.tip, d);
    if (n && Math.abs(n.thick - l.thick) <= 1 && n.len > (best?.len ?? 11)) best = n;
  }
  return best;
}

/** 줄 끝 둘레(반지름 9)에서 만나는 줄의 수. 지시선 자신과 꺾인 다음 토막뿐이면 2 */
function arms(ink: Ink, at: Px): number {
  let n = 0, was = false, first = false;
  for (let k = 0; k < 72; k++) {
    const t = (k / 72) * 2 * Math.PI, on = ink.at(at.x + Math.cos(t) * 9, at.y + Math.sin(t) * 9);
    if (k === 0) first = on;
    if (on && !was) n++;
    was = on;
  }
  return first && was && n > 1 ? n - 1 : n;
}

/** 번호 상자 둘레에서 지시선이 시작하는 자리를 찾아 끝까지 따라간다 (꺾이면 이어서) */
function leaderOf(ink: Ink, b: Rect): Leader[] {
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, hw = (b.x1 - b.x0) / 2, hh = (b.y1 - b.y0) / 2;
  let best: Leader | null = null, top = -Infinity;
  for (const out of [2, 6, 11, 16]) {
    const x0 = Math.round(b.x0 - out), x1 = Math.round(b.x1 + out), y0 = Math.round(b.y0 - out), y1 = Math.round(b.y1 + out);
    const starts: Px[] = [];
    for (let x = x0; x <= x1; x++) { if (ink.at(x, y0)) starts.push({ x, y: y0 }); if (ink.at(x, y1)) starts.push({ x, y: y1 }); }
    for (let y = y0 + 1; y < y1; y++) { if (ink.at(x0, y)) starts.push({ x: x0, y }); if (ink.at(x1, y)) starts.push({ x: x1, y }); }
    for (const s of starts) {
      const away = (Math.atan2(s.y - cy, s.x - cx) * 180) / Math.PI;
      const tries = [0, 90, 180, 270].filter((q) => Math.abs(((q - away + 540) % 360) - 180) < 50);
      for (let k = -40; k <= 40; k += 4) tries.push(away + k);
      for (const deg of tries) {
        const t = (deg * Math.PI) / 180, d = { x: Math.cos(t), y: Math.sin(t) };
        if (!ink.at(s.x + d.x * 5, s.y + d.y * 5) || !ink.at(s.x + d.x * 9, s.y + d.y * 9)) continue;
        const l = follow(ink, s, d);
        if (!l) continue;
        // 거꾸로 이으면 번호 가운데 가까이를 지나야 그 번호의 줄이다
        const straight = l.dir.x === 0 || l.dir.y === 0;
        const miss = Math.abs((l.from.x - cx) * l.dir.y - (l.from.y - cy) * l.dir.x);
        if (miss > (straight ? 0.6 : 0.45) * Math.max(hw, hh)) continue;
        const score = Math.min(l.len, 60) + (straight ? 25 : 0) - out * 2 - miss * 2;
        if (score > top) { top = score; best = l; }
      }
    }
    if (best && top > 35) break;
  }
  const path: Leader[] = best ? [best] : [];
  while (path.length && path.length < 3 && arms(ink, path[path.length - 1].tip) === 2) {
    const n = bend(ink, path[path.length - 1]);
    if (!n) break;
    path.push(n);
  }
  return path;
}

/**
 * 검은 줄에 갇힌 곳까지 채운 덩어리 (바깥 흰 바탕의 반대).
 * big을 주면 그보다 넓은 빈 곳은 갇혀 있어도 바깥으로 본다: 따로 그린 그림의 테두리, 여러 부품을 두른 중심선 안쪽
 */
function solids(m: Uint8Array, W: number, r: Rect, big = Infinity): Uint8Array {
  const out = new Uint8Array(m.length); // 1 = 바깥
  const stack: number[] = [];
  const go = (x: number, y: number) => { const q = y * W + x; if (!m[q] && !out[q]) { out[q] = 1; stack.push(q); } };
  for (let x = r.x0; x < r.x1; x++) { go(x, r.y0); go(x, r.y1 - 1); }
  for (let y = r.y0; y < r.y1; y++) { go(r.x0, y); go(r.x1 - 1, y); }
  while (stack.length) {
    const q = stack.pop()!, x = q % W, y = (q - x) / W;
    if (x > r.x0) go(x - 1, y);
    if (x < r.x1 - 1) go(x + 1, y);
    if (y > r.y0) go(x, y - 1);
    if (y < r.y1 - 1) go(x, y + 1);
  }
  const s = new Uint8Array(m.length);
  if (big < Infinity) {
    const holes = new Uint8Array(m.length);
    for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) { const q = y * W + x; holes[q] = !m[q] && !out[q] ? 1 : 0; }
    const { of, blobs } = label(holes, W, r);
    for (let q = 0; q < s.length; q++) if (of[q] && blobs[of[q]].n > big) out[q] = 1;
  }
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) { const q = y * W + x; s[q] = out[q] ? 0 : 1; }
  return s;
}

/** 가장자리를 n칸 깎는다 */
function shave(s: Uint8Array, W: number, r: Rect, n: number): Uint8Array {
  const a = new Uint8Array(s.length), b = new Uint8Array(s.length);
  for (let y = r.y0; y < r.y1; y++) {
    let run = 0;
    for (let x = r.x0; x < r.x1; x++) { const q = y * W + x; run = s[q] ? run + 1 : 0; if (run > 2 * n) a[q - n] = 1; }
  }
  for (let x = r.x0; x < r.x1; x++) {
    let run = 0;
    for (let y = r.y0; y < r.y1; y++) { const q = y * W + x; run = a[q] ? run + 1 : 0; if (run > 2 * n) b[q - n * W] = 1; }
  }
  return b;
}

type Blob = Rect & { n: number };
function label(s: Uint8Array, W: number, r: Rect): { of: Int32Array; blobs: Blob[] } {
  const of = new Int32Array(s.length);
  const blobs: Blob[] = [{ x0: 0, y0: 0, x1: 0, y1: 0, n: 0 }];
  const stack: number[] = [];
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) {
    const q0 = y * W + x;
    if (!s[q0] || of[q0]) continue;
    const id = blobs.length, b: Blob = { x0: x, y0: y, x1: x, y1: y, n: 0 };
    blobs.push(b);
    of[q0] = id;
    stack.push(q0);
    while (stack.length) {
      const q = stack.pop()!, vx = q % W, vy = (q - vx) / W;
      b.n++;
      if (vx < b.x0) b.x0 = vx; if (vx > b.x1) b.x1 = vx;
      if (vy < b.y0) b.y0 = vy; if (vy > b.y1) b.y1 = vy;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = vx + dx, ny = vy + dy;
        if (nx < r.x0 || ny < r.y0 || nx >= r.x1 || ny >= r.y1) continue;
        const v = ny * W + nx;
        if (s[v] && !of[v]) { of[v] = id; stack.push(v); }
      }
    }
  }
  return { of, blobs };
}

/** 지시선 끝에서 가장 가까운 덩어리 (줄이 가던 쪽을 먼저 본다) */
function touching(of: Int32Array, W: number, H: number, l: Leader, reach: number): number {
  let best = 0, near = Infinity;
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    const x = Math.round(l.tip.x) + dx, y = Math.round(l.tip.y) + dy;
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const id = of[y * W + x];
    if (!id) continue;
    const ahead = dx * l.dir.x + dy * l.dir.y;
    const d = Math.hypot(dx, dy) + (ahead < -2 ? 8 : 0);
    if (d < near) { near = d; best = id; }
  }
  return near <= reach + 2 ? best : 0;
}

/** 줄 끝이 여러 부품을 묶는 긴 괄호선의 중간에 닿았는지: 양쪽으로 곧은 줄이 길게 뻗어 있다 */
function onBracket(ink: Ink, l: Leader): boolean {
  const long: Px[] = [];
  for (let deg = 0; deg < 360; deg += 3) {
    const t = (deg * Math.PI) / 180, d = { x: Math.cos(t), y: Math.sin(t) };
    if (d.x * l.dir.x + d.y * l.dir.y < -0.95) continue; // 지시선 자신
    const n = follow(ink, { x: l.tip.x + l.dir.x, y: l.tip.y + l.dir.y }, d);
    if (n && n.len >= 60) long.push(d);
  }
  return long.some((p) => long.some((q) => p.x * q.x + p.y * q.y < -0.96));
}

/**
 * 「연료탱크조합」처럼 여러 번호를 묶는 번호 → 묶인 번호들.
 * 묶음선은 한쪽에 묶는 번호 하나, 반대쪽에 묶인 번호 여럿을 달고 있다: 선이 번호의 어느 옆에 닿는지로 가른다.
 */
function grouped(m: Uint8Array, W: number, r: Rect, rects: readonly Rect[]): number[][] {
  const { of, blobs } = label(m, W, r);
  const near = new Map<number, { j: number; side: number }[]>();
  rects.forEach((q, j) => {
    const x0 = Math.round(q.x0), x1 = Math.round(q.x1), y0 = Math.round(q.y0), y1 = Math.round(q.y1), cx = (x0 + x1) >> 1, cy = (y0 + y1) >> 1;
    const see = (x: number, y: number) => (x >= r.x0 && y >= r.y0 && x < r.x1 && y < r.y1 ? of[y * W + x] : 0);
    // 번호 가운데 높이(폭)에서 바깥으로 조금 나간 자리만 본다: 가지는 번호 한가운데를 향한다
    for (let side = 0; side < 4; side++) {
      const ids = new Set<number>();
      for (let out = 1; out <= 12; out++) for (let k = -4; k <= 4; k++) {
        const id = side === 0 ? see(x0 - out, cy + k) : side === 1 ? see(x1 + out, cy + k) : side === 2 ? see(cx + k, y0 - out) : see(cx + k, y1 + out);
        if (id) ids.add(id);
      }
      for (const id of ids) near.set(id, [...(near.get(id) ?? []), { j, side }]);
    }
  });
  const kids: number[][] = rects.map(() => []);
  for (const [id, list] of near) {
    if (list.length < 3) continue;
    const b = blobs[id];
    if (b.n > (b.x1 - b.x0 + b.y1 - b.y0) * 20) continue; // 줄이 아니라 그림이 번호들 옆을 지나간다
    const most = [0, 1, 2, 3].map((v) => list.filter((e) => e.side === v).length), top = most.indexOf(Math.max(...most));
    // 묶인 번호의 지시선이 돌아와 같은 덩어리에 닿기도 한다(호스가 묶음선을 가로지를 때): 묶인 쪽에 있으면 묶인 번호다
    const rest = new Set(list.filter((e) => e.side === top).map((e) => e.j)), heads = new Set(list.map((e) => e.j).filter((j) => !rest.has(j)));
    if (heads.size === 1 && rest.size > 1) kids[[...heads][0]] = [...rest];
  }
  return kids;
}

/**
 * 번호마다 그 부품 그림의 네모. 지시선을 못 찾은 번호는 빠진다.
 * img = 부품표를 뺀 그림만, 자리는 모두 그 그림에 대한 %.
 * 이웃과 이어져 어디까지가 부품인지 모르면 줄 끝 둘레만 준다(sure = false).
 */
export function partAreas<K>(img: Picture, callouts: readonly { key: K; box: Box }[]): Map<K, PartArea> {
  const { width: W, height: H } = img;
  const r: Rect = { x0: 0, y0: 0, x1: W, y1: H };
  const m = inkOf(img);
  // 그림 아래 「비고」 칸은 가로로 긴 줄 밑에 있다. 거기 적힌 번호는 그림의 번호가 아니다
  for (let y = Math.round(H * 0.8); y < r.y1; y++) {
    let n = 0;
    for (let x = r.x0; x < r.x1; x++) n += m[y * W + x];
    if (n > (r.x1 - r.x0) * 0.6) { r.y1 = Math.max(r.y0 + 1, y - 2); break; }
  }
  const rects = callouts.map(({ box: b }) => ({ x0: (b.x / 100) * W, y0: (b.y / 100) * H, x1: ((b.x + b.w) / 100) * W, y1: ((b.y + b.h) / 100) * H }));
  const ink = new Ink(m, W, H);
  const leaders = rects.map((b) => ((b.y0 + b.y1) / 2 < r.y1 && (b.x0 + b.x1) / 2 < r.x1 ? leaderOf(ink, b) : []));
  const last = leaders.map((path) => path[path.length - 1]);
  const bracket = last.map((l) => !!l && onBracket(ink, l));
  const kids = grouped(m, W, r, rects);
  // 번호와 지시선을 지워야 부품끼리 이어 붙지 않는다
  const wipe = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.max(0, Math.round(y0)); y <= Math.min(H - 1, Math.round(y1)); y++)
      for (let x = Math.max(0, Math.round(x0)); x <= Math.min(W - 1, Math.round(x1)); x++) m[y * W + x] = 0;
  };
  for (const b of rects) wipe(b.x0 - 1, b.y0 - 1, b.x1 + 1, b.y1 + 1);
  for (const l of leaders.flat()) {
    const half = Math.ceil(l.thick / 2) + 1;
    for (let k = -6; k <= l.len - 2; k++) { const x = l.from.x + l.dir.x * k, y = l.from.y + l.dir.y * k; wipe(x - half, y - half, x + half, y + half); }
  }
  const CUT = 2;
  const cut = (big?: number) => {
    const { of, blobs } = label(shave(solids(m, W, r, big), W, r, CUT), W, r);
    return { blobs, at: last.map((l) => (l ? touching(of, W, H, l, 10) : 0)) };
  };
  const full = cut();
  // 서로 다른 줄이 한 덩어리에 닿으면 부품이 한데 묶인 것이라, 넓은 빈 곳을 터서 다시 나눈다
  const shared = full.at.map((id) => id > 0 && full.at.filter((v) => v === id).length > 1);
  const open = shared.some(Boolean) ? cut((r.x1 - r.x0) * (r.y1 - r.y0) * 0.012) : full;
  const lines = label(m, W, r);
  const wide = (b: Rect) => Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1;
  const grow = (b: Rect, n: number): Rect => ({ x0: b.x0 - n, y0: b.y0 - n, x1: b.x1 + n, y1: b.y1 + n });
  const boxes: ({ b: Rect; sure: boolean } | null)[] = callouts.map((_, i) => {
    const l = last[i];
    if (!l) return null;
    const k = touching(lines.of, W, H, l, 8);
    const use = shared[i] && open.at[i] ? open : full, id = use.at[i];
    const solid = id && use.blobs[id].n > 12 ? grow(use.blobs[id], CUT) : null, drawn = k ? lines.blobs[k] : null;
    let b: Rect | null = null, sure = true;
    if (bracket[i] && drawn && wide(drawn) > 216) b = drawn;
    else if (solid && !(wide(solid) < 22 && drawn && wide(drawn) < 120)) b = solid;
    else if (drawn && wide(drawn) < 216) b = drawn;
    if (!b || (b.x1 - b.x0 > (r.x1 - r.x0) * 0.45 && b.y1 - b.y0 > (r.y1 - r.y0) * 0.45)) {
      const half = 77, x = l.tip.x + l.dir.x * half * 0.8, y = l.tip.y + l.dir.y * half * 0.8;
      b = { x0: x - half, y0: y - half, x1: x + half, y1: y + half };
      sure = false;
    }
    return { b, sure };
  });
  // 묶는 번호는 묶인 부품들을 모두 감싼다 (묶음 안에 또 묶음이 있을 수 있다)
  const around = (i: number, seen: Set<number>): { b: Rect; sure: boolean } | null => {
    if (seen.has(i)) return null;
    seen.add(i);
    // 이미 부품 그림을 찾았으면 그대로 두고, 못 찾았거나 묶음선 자체(가늘고 긴 줄)를 잡았을 때만 묶인 것들을 본다
    const own = boxes[i], w = own ? own.b.x1 - own.b.x0 : 0, h = own ? own.b.y1 - own.b.y0 : 0;
    if (own?.sure && !(Math.min(w, h) < 30 && Math.max(w, h) > Math.min(w, h) * 5) && !(bracket[i] && kids[i].length >= 5)) return own;
    const parts = kids[i].flatMap((j) => around(j, seen) ?? []);
    if (parts.length < 2) return own;
    return { b: { x0: Math.min(...parts.map((p) => p.b.x0)), y0: Math.min(...parts.map((p) => p.b.y0)), x1: Math.max(...parts.map((p) => p.b.x1)), y1: Math.max(...parts.map((p) => p.b.y1)) }, sure: parts.every((p) => p.sure) };
  };
  const out = new Map<K, PartArea>();
  callouts.forEach(({ key }, i) => {
    const a = around(i, new Set());
    if (!a) return;
    const { b, sure } = a;
    // 아주 작은 부품도 네모가 눈에 띄게
    const pad = Math.max(3, (29 - wide(b)) / 2);
    const x0 = Math.max(0, b.x0 - pad), y0 = Math.max(0, b.y0 - pad), x1 = Math.min(W, b.x1 + pad), y1 = Math.min(H, b.y1 + pad);
    out.set(key, { area: { x: (x0 / W) * 100, y: (y0 / H) * 100, w: ((x1 - x0) / W) * 100, h: ((y1 - y0) / H) * 100 }, sure });
  });
  return out;
}

// ───────── 도면의 상자들과 잇기 ─────────
type Spot = Box & { id: string; part_code: string; callout_no?: string | null; target_diagram_id?: string | null; fitment?: unknown };
const num = (b: Box): Box => ({ x: Number(b.x), y: Number(b.y), w: Number(b.w), h: Number(b.h) });
/** 그림 위의 번호 (부품표 줄은 뺀다) */
export const calloutsOf = <T extends Spot>(spots: readonly T[]): T[] => spots.filter((h) => !h.target_diagram_id && !h.fitment && !!h.callout_no && h.part_code.trim() !== "");

/** 부품표를 뺀 그림 자리(%): 표가 오른쪽이면 그 왼쪽, 아래면 그 위 */
export function drawingOf(spots: readonly Spot[]): Box {
  const whole = { x: 0, y: 0, w: 100, h: 100 };
  const rows = spots.filter((h) => !h.target_diagram_id && (h.fitment || !h.callout_no));
  if (rows.length < 2) return whole;
  // 예전에 올린 책은 표에서 품번 칸만 상자로 잡아 두어, 왼쪽에 번호 칸이 더 있다
  const left = Math.min(...rows.map((h) => Number(h.x) - (h.fitment ? 0.3 : 5))), top = Math.min(...rows.map((h) => Number(h.y))) - 2;
  if (left > 35) return { ...whole, w: Math.min(100, left) };
  if (top > 20) return { ...whole, h: Math.min(100, top) };
  return whole;
}

/** 쪽 전체의 % → 그림 자리 안의 %, 그 반대 */
export const intoBox = (b: Box, f: Box): Box => ({ x: ((b.x - f.x) / f.w) * 100, y: ((b.y - f.y) / f.h) * 100, w: (b.w / f.w) * 100, h: (b.h / f.h) * 100 });
export const outOfBox = (b: Box, f: Box): Box => ({ x: f.x + (b.x * f.w) / 100, y: f.y + (b.y * f.h) / 100, w: (b.w * f.w) / 100, h: (b.h * f.h) / 100 });

/** 그림 자리와 그 안의 번호 (자리는 그림에 대한 %) */
export function drawnCallouts(spots: readonly Spot[]): { drawing: Box; callouts: { key: string; box: Box }[] } {
  const drawing = drawingOf(spots);
  const callouts = calloutsOf(spots).map((h) => ({ key: h.id, box: intoBox(num(h), drawing) }))
    .filter(({ box: b }) => b.x + b.w / 2 > 0 && b.x + b.w / 2 < 100 && b.y + b.h / 2 > 0 && b.y + b.h / 2 < 100);
  return { drawing, callouts };
}

/** 그림에서 찾은 자리를 쪽 전체의 %로 */
export function spotAreas(spots: readonly Spot[], found: Iterable<readonly [string, PartArea]>): Map<string, PartArea> {
  const f = drawingOf(spots);
  return new Map([...found].map(([id, a]) => [id, { ...a, area: outOfBox(a.area, f) }]));
}

/**
 * 고른 부품의 그림 자리: 누른 번호의 것, 아니면 같은 줄의 번호들 중 확실한 것부터.
 * 「3-1」처럼 바뀐 부품은 그림이 따로 없는 때가 많아, 못 찾으면 3번 그림을 준다(base = "3").
 */
export function areaOfPart(spots: readonly Spot[], areas: ReadonlyMap<string, PartArea>, part: { code: string; no: string | null; spot?: string | null }): (PartArea & { base?: string }) | null {
  const callouts = calloutsOf(spots);
  const best = (list: Spot[]) => { const own = list.flatMap((h) => areas.get(h.id) ?? []); return own.find((a) => a.sure) ?? own[0] ?? null; };
  const tapped = part.spot ? areas.get(part.spot) : undefined;
  if (tapped) return tapped;
  const code = callouts.filter((h) => h.part_code === part.code), same = code.filter((h) => h.callout_no === part.no);
  const own = best(same.length ? same : code);
  if (own?.sure) return own;
  const base = /^(\d+)-\d+$/.exec(part.no ?? "")?.[1], from = base ? best(callouts.filter((h) => h.callout_no === base)) : null;
  return from?.sure ? { ...from, base } : own;
}

/** 도면을 처음 열 때 보여 줄 자리: 번호와 부품 그림이 다 들어오는 네모 (부품표와 빈 여백은 뺀다) */
export function drawnBox(spots: readonly Spot[], areas: ReadonlyMap<string, PartArea>): Box | null {
  return unionBox(calloutsOf(spots).flatMap((h) => { const a = areas.get(h.id); return a ? [num(h), a.area] : []; }));
}
