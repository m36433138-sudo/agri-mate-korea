/**
 * 면의 넓이로 무게를 준 점 법선. 모형을 줄이면 접힌 가장자리의 법선이 옆의 넓은 판까지 끌고 가, 칠한 판 끝에 허연 얼룩이 비친다:
 * 넓은 판이 제 방향을 지키게 다시 셈한다. 원래 갈라 둔 모서리(같은 자리의 다른 법선)는 그대로 갈라져 있고, 색이 달라 갈라진 점은 한 점으로 본다.
 * 아주 가는 세모는 자리를 반올림한 오차 때문에 방향이 엉뚱하다: 둘레가 길고 넓이가 작을수록 원래 법선을 믿는다(grid: 자리의 눈금 크기).
 * pos·nor는 x, y, z가 이어진 숫자(간격 ps·ns, 첫 자리 po·no). 돌려주는 것은 점마다 x, y, z, 0 (−32767~32767)
 */
export function evenNormals(count: number, index: ArrayLike<number>, pos: ArrayLike<number>, ps: number, po: number, nor: ArrayLike<number>, ns: number, no: number, grid = 0): Int16Array {
  // 자리와 원래 법선이 같은 점은 하나로 묶는다
  let size = 16;
  while (size < count * 2) size *= 2;
  const table = new Int32Array(size).fill(-1), own = new Int32Array(count), sum = new Float64Array(count * 3), long = new Float64Array(count), bits = new Float32Array(6), as = new Int32Array(bits.buffer);
  for (let i = 0; i < count; i++) {
    const p = i * ps + po, n = i * ns + no;
    bits[0] = pos[p]; bits[1] = pos[p + 1]; bits[2] = pos[p + 2]; bits[3] = nor[n]; bits[4] = nor[n + 1]; bits[5] = nor[n + 2];
    let h = 0;
    for (let k = 0; k < 6; k++) h = Math.imul(h ^ as[k], 0x9e3779b1) ^ (h >>> 15);
    for (h = (h ^ (h >>> 13)) & (size - 1); ; h = (h + 1) & (size - 1)) {
      const j = table[h];
      if (j < 0) { table[h] = own[i] = i; break; }
      const q = j * ps + po, m = j * ns + no;
      if (pos[q] === pos[p] && pos[q + 1] === pos[p + 1] && pos[q + 2] === pos[p + 2] && nor[m] === nor[n] && nor[m + 1] === nor[n + 1] && nor[m + 2] === nor[n + 2]) { own[i] = j; break; }
    }
  }
  for (let t = 0; t + 2 < index.length; t += 3) {
    const ia = index[t], ib = index[t + 1], ic = index[t + 2], a = ia * ps + po, b = ib * ps + po, c = ic * ps + po;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const edge = Math.abs(ux) + Math.abs(uy) + Math.abs(uz) + Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
    for (const i of [ia, ib, ic]) { const j = own[i], k = j * 3; sum[k] += x; sum[k + 1] += y; sum[k + 2] += z; long[j] += edge; }
  }
  const out = new Int16Array(count * 4);
  for (let i = 0; i < count; i++) {
    const k = own[i] * 3, n = i * ns + no, was = Math.hypot(nor[n], nor[n + 1], nor[n + 2]) || 1;
    const keep = (long[own[i]] * grid * 40) / was;
    let x = sum[k] + nor[n] * keep, y = sum[k + 1] + nor[n + 1] * keep, z = sum[k + 2] + nor[n + 2] * keep, l = Math.hypot(x, y, z);
    // 셈할 면이 없거나, 뒤집혔거나, 원래와 아주 다르면(60도 넘게) 원래 것을 둔다
    if (!l || x * nor[n] + y * nor[n + 1] + z * nor[n + 2] < 0.5 * l * was) { x = nor[n]; y = nor[n + 1]; z = nor[n + 2]; l = was; }
    else {
      // 조금 다른 것(8도까지)은 원래 것이 더 매끈하다. 16도부터 새것을 쓴다
      const same = (x * nor[n] + y * nor[n + 1] + z * nor[n + 2]) / (l * was), k = Math.min(1, Math.max(0, (0.99 - same) / 0.029)), a = k / l, b = (1 - k) / was;
      x = x * a + nor[n] * b; y = y * a + nor[n + 1] * b; z = z * a + nor[n + 2] * b; l = Math.hypot(x, y, z);
    }
    out[i * 4] = Math.round((x / l) * 32767); out[i * 4 + 1] = Math.round((y / l) * 32767); out[i * 4 + 2] = Math.round((z / l) * 32767);
  }
  return out;
}
