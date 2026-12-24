/**
 * 모형의 모서리 선. three의 EdgesGeometry와 같은 규칙(두 면이 angle도 넘게 꺾인 곳과 끝이 열린 곳)인데,
 * 점을 글자로 바꿔 찾지 않고 숫자로 찾아 훨씬 빠르다: 부품이 많은 모형은 휴대폰에서 이 계산에 1초 넘게 걸렸다.
 */
type Points = { count: number; getX: (i: number) => number; getY: (i: number) => number; getZ: (i: number) => number };
type Index = { count: number; getX: (i: number) => number };

const GRID = 1e4, HALF = 2 ** 16, WIDE = 2 ** 17;

/** 선분의 양끝 점을 [x,y,z, x,y,z, …]로 */
export function edgeLines(p: Points, index: Index | null, angle: number): Float32Array {
  // 같은 자리의 점을 하나로
  const at = new Map<number, number>(), id = new Uint32Array(p.count), xyz = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    xyz[i * 3] = x; xyz[i * 3 + 1] = y; xyz[i * 3 + 2] = z;
    const key = ((Math.round(x * GRID) + HALF) * WIDE + Math.round(y * GRID) + HALF) * WIDE + Math.round(z * GRID) + HALF;
    const had = at.get(key);
    if (had === undefined) at.set(key, i);
    id[i] = had ?? i;
  }
  const n = Math.floor((index ? index.count : p.count) / 3), limit = Math.cos((angle * Math.PI) / 180);
  const normals = new Float32Array(n * 3), open = new Map<number, number>(), out: number[] = [], v = [0, 0, 0];
  const put = (a: number, b: number) => { out.push(xyz[a * 3], xyz[a * 3 + 1], xyz[a * 3 + 2], xyz[b * 3], xyz[b * 3 + 1], xyz[b * 3 + 2]); };
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) v[k] = index ? index.getX(t * 3 + k) : t * 3 + k;
    const [a, b, c] = v, ia = id[a], ib = id[b], ic = id[c];
    if (ia === ib || ib === ic || ic === ia) continue; // 넓이가 없는 면
    const ux = xyz[c * 3] - xyz[b * 3], uy = xyz[c * 3 + 1] - xyz[b * 3 + 1], uz = xyz[c * 3 + 2] - xyz[b * 3 + 2];
    const wx = xyz[a * 3] - xyz[b * 3], wy = xyz[a * 3 + 1] - xyz[b * 3 + 1], wz = xyz[a * 3 + 2] - xyz[b * 3 + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, len = Math.hypot(nx, ny, nz) || 1;
    normals[t * 3] = nx / len; normals[t * 3 + 1] = ny / len; normals[t * 3 + 2] = nz / len;
    for (let k = 0; k < 3; k++) {
      const from = v[k], to = v[(k + 1) % 3], f = id[from], g = id[to], back = g * p.count + f, other = open.get(back);
      if (other !== undefined && other >= 0) {
        const o = Math.floor(other / 3);
        if (normals[t * 3] * normals[o * 3] + normals[t * 3 + 1] * normals[o * 3 + 1] + normals[t * 3 + 2] * normals[o * 3 + 2] <= limit) put(from, to);
        open.set(back, -1); // 짝을 찾았다
      } else {
        const key = f * p.count + g;
        if (!open.has(key)) open.set(key, t * 3 + k);
      }
    }
  }
  for (const e of open.values()) {
    if (e < 0) continue;
    const t = Math.floor(e / 3) * 3, k = e % 3, get = (i: number) => (index ? index.getX(i) : i);
    put(get(t + k), get(t + ((k + 1) % 3)));
  }
  return new Float32Array(out);
}
