import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, EdgesGeometry, PlaneGeometry, TorusGeometry } from "three";
import { describe, expect, it } from "vitest";
import { edgeLines } from "./meshEdges";

/** 방향과 차례가 달라도 같은 선분 모음인지 */
const sorted = (a: ArrayLike<number>) => {
  const out: string[] = [];
  for (let i = 0; i < a.length; i += 6) {
    const p = [0, 3].map((k) => [0, 1, 2].map((j) => (Math.round(a[i + k + j] * 1e4) || 0)).join(","));
    out.push(p.sort().join(" "));
  }
  return out.sort();
};
const same = (g: BufferGeometry, angle: number) => {
  const mine = edgeLines(g.getAttribute("position"), g.index, angle);
  expect(sorted(mine)).toEqual(sorted(new EdgesGeometry(g, angle).getAttribute("position").array));
  return mine.length / 6;
};

describe("모서리 선", () => {
  it("상자는 모서리 12개, 납작한 판은 둘레만 나온다", () => {
    expect(same(new BoxGeometry(1, 2, 3), 28)).toBe(12);
    expect(same(new PlaneGeometry(1, 1, 3, 3), 28)).toBe(12);
  });
  it("둥근 것도 three와 같은 선을 만든다", () => {
    for (const angle of [1, 28, 36, 60]) {
      same(new CylinderGeometry(0.02, 0.03, 0.1, 12), angle);
      same(new TorusGeometry(0.05, 0.01, 8, 24), angle);
    }
  });
  it("번호(index)가 없거나 넓이 없는 면이 섞여 있어도 같다", () => {
    same(new BoxGeometry(0.1, 0.1, 0.1).toNonIndexed(), 28);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0]), 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    expect(same(g, 28)).toBe(3);
  });
});
