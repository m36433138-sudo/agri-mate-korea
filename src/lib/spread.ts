import type { Vec } from "./model3d";

/**
 * 기계 전체 3D의 「분해」: 한 덩어리로 붙어 있는 것을 보는 방향에서 서로 겹치지 않게 벌려, 손가락으로 하나씩 누를 수 있게 한다.
 * 부품책의 분해 그림처럼 보는 방향에 나란한 면 위에서만 옮기고, 원래 이웃하던 순서(앞뒤·위아래)는 되도록 지킨다.
 * three.js를 부르지 않는다: 점과 테두리만 다룬다.
 */
export type Pt = [number, number];
/** 볼록한 테두리 */
export type Shape = Pt[];
/** 한 덩어리로 옮길 것. 양옆에 하나씩 있는 것(바퀴)은 테두리가 둘이다 */
export type Loose = { key: string; shapes: Shape[] };
type Points = { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number };
type Index = { count: number; getX(i: number): number };

/** 26방향 (면 6 · 모서리 12 · 꼭짓점 8) */
const WAYS: Vec[] = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].flatMap((z): Vec[] => { const n = Math.hypot(x, y, z); return n ? [[x / n, y / n, z / n]] : []; })));
const BINS = 64;

/**
 * 모형 조각의 겉을 대신할 몇 개의 점 (방향마다 가장 바깥의 점). 좌우(z)로 떨어져 있으면 덩어리마다 따로.
 * at은 점을 제자리로 옮기는 4×4 행렬(열 먼저), room은 떨어져 있다고 볼 빈틈.
 */
export function rimsOf(p: Points, index: Index | null, at: ArrayLike<number>, room: number): Vec[][] {
  const xyz = new Float32Array(p.count * 3);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    for (let k = 0; k < 3; k++) xyz[i * 3 + k] = at[k] * x + at[4 + k] * y + at[8 + k] * z + at[12 + k];
    lo = Math.min(lo, xyz[i * 3 + 2]); hi = Math.max(hi, xyz[i * 3 + 2]);
  }
  // 면이 지나가는 자리를 칠해 보고, 빈칸이 길면 거기서 나눈다 (긴 축은 점이 양끝에만 있어서 점만 보면 안 된다)
  const step = (hi - lo) / BINS || 1, bin = (z: number) => Math.min(BINS - 1, Math.floor((z - lo) / step)), full = new Uint8Array(BINS), n = index?.count ?? p.count;
  for (let i = 0; i < n; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => bin(xyz[(index ? index.getX(i + k) : i + k) * 3 + 2]));
    full.fill(1, Math.min(a, b, c), Math.max(a, b, c) + 1);
  }
  const lump = new Uint8Array(BINS);
  let lumps = 0;
  for (let i = 0, empty = 0; i < BINS; i++) {
    if (!full[i]) { empty++; continue; }
    if (empty * step > room) lumps++;
    empty = 0;
    lump[i] = lumps;
  }
  const far = Array.from({ length: lumps + 1 }, () => WAYS.map(() => ({ d: -Infinity, i: 0 })));
  for (let i = 0; i < p.count; i++) {
    const x = xyz[i * 3], y = xyz[i * 3 + 1], z = xyz[i * 3 + 2], own = far[lump[bin(z)]];
    for (let w = 0; w < WAYS.length; w++) {
      const d = WAYS[w][0] * x + WAYS[w][1] * y + WAYS[w][2] * z;
      if (d > own[w].d) { own[w].d = d; own[w].i = i; }
    }
  }
  return far.map((own) => [...new Set(own.filter((f) => f.d > -Infinity).map((f) => f.i))].map((i): Vec => [xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2]])).filter((l) => l.length > 0);
}

/** 점들을 감싸는 볼록한 테두리 (시계 반대 방향) */
export function hullOf(points: readonly Pt[]): Shape {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const half = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const c of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(c);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}

type Box = [number, number, number, number];
const boxOf = (s: readonly Pt[]): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of s) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
};
export const sizeOf = (s: Shape): number => s.reduce((a, [x, y], i) => { const [u, v] = s[(i + 1) % s.length]; return a + x * v - u * y; }, 0) / 2;

const FEW = 12;
/** 테두리를 most개까지 묶는다: 묶어도 빈 곳이 거의 안 생기는 것은 모두, 그다음은 빈 곳이 덜 생기는 것부터 (밀어내는 계산이 가벼워지고 서로 맞물리지 않는다) */
export function lumpsOf(shapes: readonly Shape[], most: number): Shape[] {
  // 많으면 몇 개씩 먼저 묶는다: 짝마다 재 보므로 한꺼번에 하면 휴대폰에서 오래 걸린다
  if (shapes.length > FEW && most < FEW) return lumpsOf(Array.from({ length: Math.ceil(shapes.length / FEW) }, (_, i) => lumpsOf(shapes.slice(i * FEW, (i + 1) * FEW), most)).flat(), most);
  type Lump = { s: Shape; a: number };
  const out: (Lump | null)[] = shapes.filter((s) => s.length > 0).map((s) => ({ s, a: sizeOf(s) }));
  const join = (a: Lump, b: Lump) => { const s = hullOf([...a.s, ...b.s]), size = sizeOf(s); return { s, a: size, waste: size - a.a - b.a, free: size <= (a.a + b.a) * 1.08 }; };
  const pairs = new Map<number, ReturnType<typeof join>>(), n = out.length;
  const meet = (i: number) => out.forEach((o, j) => { if (o && j !== i) pairs.set(Math.min(i, j) * n + Math.max(i, j), join(out[i]!, o)); });
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.set(i * n + j, join(out[i]!, out[j]!));
  for (let left = n; left > 1; left--) {
    let best = -1, low = Infinity;
    for (const [id, p] of pairs) if (p.waste < low && (p.free || left > most)) { low = p.waste; best = id; }
    if (best < 0) break;
    const i = Math.floor(best / n), j = best % n, { s, a } = pairs.get(best)!;
    out[i] = { s, a };
    out[j] = null;
    for (const id of [...pairs.keys()]) if (Math.floor(id / n) === j || id % n === j) pairs.delete(id);
    meet(i);
  }
  return out.flatMap((o) => (o ? [o.s] : []));
}

/** b를 a에서 뗄 때 넘어야 할 선들 [nx, ny, 거리]: b를 옮긴 거리가 이 선 가운데 하나만 넘으면 겹치지 않는다 */
type Fence = Float64Array;
function fenceOf(a: Shape, b: Shape): Fence {
  const out: number[] = [];
  for (const [s, k] of [[a, 1], [b, -1]] as const) for (let i = 0; i < s.length; i++) {
    const [x0, y0] = s[i], [x1, y1] = s[(i + 1) % s.length], l = Math.hypot(x1 - x0, y1 - y0);
    if (l < 1e-9) continue;
    const nx = (k * (y1 - y0)) / l, ny = (k * (x0 - x1)) / l;
    let far = -Infinity, near = Infinity;
    for (const [x, y] of a) far = Math.max(far, nx * x + ny * y);
    for (const [x, y] of b) near = Math.min(near, nx * x + ny * y);
    out.push(nx, ny, far - near);
  }
  return Float64Array.from(out);
}
/** a는 그대로 두고 (dx, dy)만큼 옮겨 둔 b를 gap만큼 떼는 가장 짧은 길. 이미 떨어져 있으면 null */
function wayOut(f: Fence, dx: number, dy: number, gap: number): [number, number, number] | null {
  let best = Infinity, n = -1;
  for (let i = 0; i < f.length; i += 3) {
    const d = f[i + 2] + gap - f[i] * dx - f[i + 1] * dy;
    if (d <= 0) return null;
    if (d < best) { best = d; n = i; }
  }
  return n < 0 ? null : [f[n] * best, f[n + 1] * best, best];
}
export function partOf(a: Shape, b: Shape, gap: number): Pt | null {
  const w = wayOut(fenceOf(a, b), 0, 0, gap);
  return w && [w[0], w[1]];
}

/** 처음에 바깥으로 벌려 놓는 정도들. 넉넉히 벌렸다가 조이면 이웃하던 순서가 덜 바뀌고, 조금만 벌리면 더 촘촘하다 */
const STARTS = [0.2, 0.7, 1.2, 1.7, 2.5, 3.2, 4], LUMPS = 4, CALM = 140, STUCK = 200, MOST = 420;
/**
 * 겹치지 않게 벌린 자리: 가운데에서 바깥으로 벌려 놓고 겹친 것끼리 밀어내면서, 칸(aspect = 가로 ÷ 세로)에 크게 보이도록 넘치는 쪽을 조인다.
 * 시작을 몇 가지로 해 보고 가장 크게 보이는 것을 고른다. 돌려주는 값은 key마다 옮길 거리.
 */
export function spreadOut(items: readonly Loose[], gap: number, aspect: number, starts: readonly number[] = STARTS): Map<string, Pt> {
  const own = items.map(({ key, shapes: lumps }) => {
    const b = boxOf(lumps.flat());
    return { key, hull: hullOf(lumps.flat()), lumps, boxes: lumps.map(boxOf), box: b, mid: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] as Pt, size: Math.max(gap * gap, (b[2] - b[0]) * (b[3] - b[1])) };
  });
  if (own.length < 2) return new Map(own.map((i) => [i.key, [0, 0]]));
  const fences = new Map<number, Fence>(), wide = Math.max(...own.map((i) => i.lumps.length)), n = own.length;
  const fence = (i: number, j: number, p: number, q: number) => {
    const id = ((i * n + j) * wide + p) * wide + q;
    let f = fences.get(id);
    if (!f) fences.set(id, f = fenceOf(own[i].lumps[p], own[j].lumps[q]));
    return f;
  };
  const locks = new Map<number, Fence>();
  const apart = (a: Box, b: Box, dx: number, dy: number) => a[2] + gap <= b[0] + dx || b[2] + dx + gap <= a[0] || a[3] + gap <= b[1] + dy || b[3] + dy + gap <= a[1];
  const all = own.reduce((a, i) => a + i.size, 0), mid = [0, 1].map((k) => own.reduce((a, i) => a + i.mid[k] * i.size, 0) / all);
  let best: { x: Float64Array; y: Float64Array; fit: number } | null = null;
  for (const start of starts) {
    const x = Float64Array.from(own, (i) => (i.mid[0] - mid[0]) * start), y = Float64Array.from(own, (i) => (i.mid[1] - mid[1]) * start);
    const span = () => {
      let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity];
      own.forEach(({ box }, i) => { a = Math.min(a, box[0] + x[i]); b = Math.min(b, box[1] + y[i]); c = Math.max(c, box[2] + x[i]); d = Math.max(d, box[3] + y[i]); });
      return [c - a, d - b];
    };
    let clash = 1;
    for (let round = 0; round < MOST && (clash || round < CALM); round++) {
      if (round < CALM) {
        const [w, h] = span(), at = w / h > aspect ? x : y, k = at === x ? 0 : 1, pull = 0.15 * (1 - round / CALM) ** 2;
        own.forEach((i, m) => { at[m] -= (i.mid[k] + at[m] - mid[k]) * pull; });
      }
      clash = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = own[i], b = own[j], dx = x[j] - x[i], dy = y[j] - y[i];
        if (apart(a.box, b.box, dx, dy)) continue;
        let push: [number, number, number] | null = null;
        for (let p = 0; p < a.lumps.length; p++) for (let q = 0; q < b.lumps.length; q++) {
          if (apart(a.boxes[p], b.boxes[q], dx, dy)) continue;
          const w = wayOut(fence(i, j, p, q), dx, dy, gap);
          if (w && (!push || w[2] > push[2])) push = w;
        }
        if (!push) continue;
        clash++;
        if (round > STUCK) {
          // 서로 맞물려 빠지지 않는 것은 겉을 통째로 감싼 테두리로 떼어 놓는다
          let f = locks.get(i * n + j);
          if (!f) locks.set(i * n + j, f = fenceOf(a.hull, b.hull));
          push = wayOut(f, dx, dy, gap) ?? push;
        }
        const w = b.size / (a.size + b.size); // 큰 것은 덜 움직인다
        x[i] -= push[0] * w * 1.02; y[i] -= push[1] * w * 1.02;
        x[j] += push[0] * (1 - w) * 1.02; y[j] += push[1] * (1 - w) * 1.02;
      }
    }
    // 크게 보이는 것과 원래 놓인 방향(앞뒤·위아래)이 그대로인 것을 같이 본다
    let same = 0, pairs = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const u = own[j].mid[0] - own[i].mid[0], v = own[j].mid[1] - own[i].mid[1], l = Math.hypot(u, v), u2 = u + x[j] - x[i], v2 = v + y[j] - y[i];
      if (l < gap) continue;
      same += (l * (u * u2 + v * v2)) / (l * Math.hypot(u2, v2) || 1); pairs += l;
    }
    const [w, h] = span(), fit = (Math.min(aspect / w, 1 / h) * (1 + (pairs ? same / pairs : 0))) / (1 + clash);
    if (!best || fit > best.fit) best = { x, y, fit };
  }
  return new Map(own.map((i, m) => [i.key, [best!.x[m], best!.y[m]]]));
}

/** 벌려 놓을 조각 하나: group끼리는 모아 둔다 */
export type Part = Loose & { group: string };
/** 칸의 크기(px)와 묶음마다 붙일 이름표의 너비와 높이(px) */
export type Room = { w: number; h: number; tags?: ReadonlyMap<string, Pt> };
/** 조각마다 옮길 거리(to)와 이름표의 자리(tag: 가운데와 너비·높이의 절반) */
export type Spread = { to: Map<string, Pt>; tag: Map<string, { at: Pt; half: Pt }> };
/** 조각 사이와 묶음 사이의 틈 (조각들의 넓이에 견주어) */
const GAP = { part: 0.025, group: 0.035 };
/** 같은 묶음끼리 먼저 벌리고, 그 묶음들을 조금 더 넓게 벌린다. 이름표는 묶음 바로 아래에 붙여 같이 움직인다 */
export function explode(parts: readonly Part[], room: Room): Spread {
  const groups = new Map<string, Part[]>(), to = new Map<string, Pt>(parts.map((p) => [p.key, [0, 0]])), tag: Spread["tag"] = new Map(), aspect = room.w / room.h;
  for (const p of parts) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
  const size = Math.sqrt(parts.reduce((a, p) => a + p.shapes.reduce((s, x) => s + sizeOf(x), 0), 0));
  for (const l of groups.values()) for (const [k, v] of spreadOut(l.map((p) => ({ key: p.key, shapes: lumpsOf(p.shapes, LUMPS) })), size * GAP.part, aspect)) to.set(k, v);
  const shift = ([dx, dy]: Pt) => ([x, y]: Pt): Pt => [x + dx, y + dy];
  const lumps = new Map([...groups].map(([g, l]) => [g, lumpsOf(l.flatMap((p) => p.shapes.map((s) => s.map(shift(to.get(p.key)!)))), LUMPS)]));
  const lay = (px: number, starts?: number[]) => {
    const items = [...lumps].map(([key, shapes]): Loose => {
      const [wide, high] = (room.tags?.get(key) ?? [0, 0]).map((v) => v * px), b = boxOf(shapes.flat()), x = (b[0] + b[2]) / 2;
      if (!wide) return { key, shapes };
      // 이름표 밑이 비스듬한 부품이면 그만큼 올려 붙인다
      const low = Math.min(...shapes.flatMap((s) => lowest(s, x - wide / 2, x + wide / 2))), h = high / 2, y = (low === Infinity ? b[1] : low) - h;
      tag.set(key, { at: [x, y], half: [wide / 2, h] });
      return { key, shapes: [...shapes, [[x - wide / 2, y - h], [x + wide / 2, y - h], [x + wide / 2, y + h], [x - wide / 2, y + h]]] };
    });
    const by = spreadOut(items, size * GAP.group, aspect, starts), all = boxOf(items.flatMap((i) => i.shapes.flat().map(shift(by.get(i.key)!))));
    return { by, px: Math.max((all[2] - all[0]) / room.w, (all[3] - all[1]) / room.h) };
  };
  // 이름표가 차지할 크기는 다 벌려 봐야 알 수 있어서 한 번 놓아 보고 다시 놓는다
  let { px } = lay((size * 1.8) / Math.sqrt(room.w * room.h), [2.5]);
  if (room.tags) for (let i = 0; i < 2; i++) ({ px } = lay(px, [2.5]));
  const out = lay(px);
  for (const [g, by] of out.by) {
    for (const p of groups.get(g)!) to.set(p.key, shift(by)(to.get(p.key)!));
    const t = tag.get(g);
    if (t) t.at = shift(by)(t.at);
  }
  return { to, tag };
}
/** 테두리가 x0~x1 사이에서 가장 낮은 곳 */
function lowest(s: Shape, x0: number, x1: number): number[] {
  const out: number[] = [];
  s.forEach(([ax, ay], i) => {
    const [bx, by] = s[(i + 1) % s.length];
    if (ax >= x0 && ax <= x1) out.push(ay);
    for (const x of [x0, x1]) if ((ax - x) * (bx - x) < 0) out.push(ay + ((by - ay) * (x - ax)) / (bx - ax));
  });
  return out;
}
