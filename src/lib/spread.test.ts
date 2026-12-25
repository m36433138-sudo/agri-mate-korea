import { describe, expect, it } from "vitest";
import { explode, hullOf, lumpsOf, partOf, rimsOf, sizeOf, spreadOut, type Part, type Pt, type Shape } from "./spread";

const box = (x: number, y: number, w: number, h = w): Shape => hullOf([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const by = (s: Shape, [dx, dy]: Pt): Shape => s.map(([x, y]) => [x + dx, y + dy]);
const points = (list: number[][]) => ({ count: list.length, getX: (i: number) => list[i][0], getY: (i: number) => list[i][1], getZ: (i: number) => list[i][2] });
const HERE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** 상자 하나의 점과 면 */
const cube = (z0: number, z1: number, x = 1) => [[0, 0, z0], [x, 0, z0], [x, 1, z0], [0, 1, z0], [0, 0, z1], [x, 0, z1], [x, 1, z1], [0, 1, z1]];
const FACES = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6];
const index = (...from: number[]) => { const l = from.flatMap((f) => FACES.map((i) => i + f)); return { count: l.length, getX: (i: number) => l[i] }; };

describe("겉을 대신하는 점", () => {
  it("양옆에 하나씩 있는 바퀴는 두 덩어리로 나눈다", () => {
    const rims = rimsOf(points([...cube(-1, -0.8), ...cube(0.8, 1)]), index(0, 8), HERE, 0.12);
    expect(rims).toHaveLength(2);
    expect(rims.map((r) => r.every((v) => v[2] < 0))).toEqual([true, false]);
  });
  it("끝에만 점이 있는 긴 축은 나누지 않는다", () => {
    const rims = rimsOf(points(cube(-1, 1, 0.05)), index(0), HERE, 0.12);
    expect(rims).toHaveLength(1);
    expect(rims[0]).toHaveLength(8);
  });
  it("행렬로 옮긴 자리의 점을 준다", () => {
    const at = [...HERE];
    at[12] = 5;
    expect(Math.min(...rimsOf(points(cube(0, 1)), index(0), at, 0.12)[0].map((v) => v[0]))).toBe(5);
  });
});

describe("테두리", () => {
  it("점을 감싸고 안쪽 점은 뺀다", () => {
    const h = hullOf([[0, 0], [2, 0], [2, 2], [0, 2], [1, 1]]);
    expect(h).toHaveLength(4);
    expect(sizeOf(h)).toBe(4);
  });
  it("붙어 있는 것은 하나로, 멀리 있는 것은 개수를 넘을 때만 묶는다", () => {
    expect(lumpsOf([box(0, 0, 1), box(1, 0, 1)], 4)).toHaveLength(1);
    expect(lumpsOf([box(0, 0, 1), box(9, 0, 1)], 4)).toHaveLength(2);
    const row = Array.from({ length: 40 }, (_, i) => box(i * 3, 0, 1));
    expect(lumpsOf(row, 4).length).toBeLessThanOrEqual(4);
  });
  it("겹친 만큼과 틈을 더해 가장 짧은 쪽으로 민다", () => {
    const [x, y] = partOf(box(0, 0, 10, 2), box(4, 1.5, 2), 0.25)!;
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(0.75);
    expect(partOf(box(0, 0, 1), box(3, 0, 1), 0.5)).toBeNull();
  });
});

describe("벌려 놓기", () => {
  const apart = (list: { key: string; shapes: Shape[] }[], to: Map<string, Pt>, gap: number) => {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++)
      for (const a of list[i].shapes) for (const b of list[j].shapes) {
        const w = partOf(by(a, to.get(list[i].key)!), by(b, to.get(list[j].key)!), gap);
        expect(w && Math.hypot(...w) > 1e-6 ? `${list[i].key}×${list[j].key}` : null).toBeNull();
      }
  };
  it("한자리에 포개진 것도 틈을 두고 다 떨어진다", () => {
    const list = Array.from({ length: 14 }, (_, i) => ({ key: `p${i}`, shapes: [box(i * 0.05, (i % 3) * 0.05, 1 + (i % 4) * 0.4, 1)] }));
    apart(list, spreadOut(list, 0.1, 1.2), 0.1);
  });
  it("틀이 다른 것을 둘러싸고 있어도 빠져나온다", () => {
    const frame = { key: "틀", shapes: [box(0, 0, 10, 1), box(0, 9, 10, 1), box(0, 0, 1, 10), box(9, 0, 1, 10)] };
    const list = [frame, { key: "엔진", shapes: [box(4, 4, 2)] }, { key: "미션", shapes: [box(2, 5, 9, 2)] }];
    apart(list, spreadOut(list, 0.2, 1), 0.2);
  });
  it("이웃하던 순서를 지킨다: 왼쪽 것은 왼쪽에, 위의 것은 위에", () => {
    const list = [{ key: "앞", shapes: [box(-3, 0, 2)] }, { key: "뒤", shapes: [box(3, 0, 2)] }, { key: "위", shapes: [box(0, 3, 2)] }, { key: "아래", shapes: [box(0, -3, 2)] }];
    const to = spreadOut(list, 0.5, 1), at = (k: string, i: 0 | 1) => list.find((l) => l.key === k)!.shapes[0][0][i] + to.get(k)![i];
    expect(at("앞", 0)).toBeLessThan(at("뒤", 0));
    expect(at("아래", 1)).toBeLessThan(at("위", 1));
  });
  it("하나뿐이면 제자리에 둔다", () => expect(spreadOut([{ key: "a", shapes: [box(5, 5, 1)] }], 1, 1).get("a")).toEqual([0, 0]));

  const parts: Part[] = ["엔진", "미션", "프레임"].flatMap((group, g) => Array.from({ length: 5 }, (_, i) => ({ key: `${group} ${i}`, group, shapes: [box(g * 0.5 + i * 0.1, i * 0.1, 1, 0.6)] })));
  const room = { w: 340, h: 400, tags: new Map<string, Pt>([["엔진", [60, 24]], ["미션", [60, 24]], ["프레임", [70, 38]]]) };
  it("조각도 이름표도 서로 가리지 않는다", () => {
    const { to, tag } = explode(parts, room);
    const tags = [...tag].map(([key, t]) => ({ key: `이름표 ${key}`, shapes: [box(t.at[0] - t.half[0], t.at[1] - t.half[1], t.half[0] * 2, t.half[1] * 2)] }));
    expect(tags).toHaveLength(3);
    apart([...parts, ...tags], new Map([...to, ...tags.map((t): [string, Pt] => [t.key, [0, 0]])]), 0);
  });
  it("같은 묶음의 조각끼리 모여 있다", () => {
    const { to } = explode(parts, room), mid = (p: Part): Pt => { const s = by(p.shapes[0], to.get(p.key)!); return [s.reduce((a, v) => a + v[0], 0) / s.length, s.reduce((a, v) => a + v[1], 0) / s.length]; };
    const center = (g: string) => { const l = parts.filter((p) => p.group === g).map(mid); return [0, 1].map((k) => l.reduce((a, v) => a + v[k], 0) / l.length); };
    for (const p of parts) {
      const far = (g: string) => { const c = center(g), m = mid(p); return Math.hypot(m[0] - c[0], m[1] - c[1]); };
      const own = far(p.group);
      expect(["엔진", "미션", "프레임"].filter((g) => g !== p.group && far(g) < own * 0.6)).toEqual([]);
    }
  });
  it("이름표가 없어도 되고, 같은 것을 넣으면 늘 같은 자리다", () => {
    expect(explode(parts, { w: 340, h: 400 }).tag.size).toBe(0);
    expect([...explode(parts, room).to]).toEqual([...explode(parts, room).to]);
  });
});
