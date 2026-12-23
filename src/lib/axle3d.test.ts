import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AXLE_GROUPS, AXLE_PARTS, SHELLS, axlePath, codeOf, explodedOffsets, groupOf, labelPlan, meshPart, meshesOf, partOfKey, partOnSheet, partsOfGroup, placeLabels,
  type Bounds,
} from "./axle3d";

/** 모형 파일의 부품 이름 (GLB 머리말만 읽는다) */
const meshNames = (() => {
  const b = readFileSync("public/models/front-axle.glb");
  const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as { nodes: { name?: string; mesh?: number }[] };
  return new Set(doc.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name!));
})();
const box = (x: number, y: number, z: number, s = 10): Bounds => ({ min: [x - s, y - s, z - s], max: [x + s, y + s, z + s] });

describe("앞차축 3D 부품표", () => {
  it("모형에 있는 것과 부품표가 하나도 어긋나지 않는다", () => {
    const listed = new Set(AXLE_PARTS.flatMap((p) => meshesOf(p.key)));
    expect([...listed].filter((n) => !meshNames.has(n))).toEqual([]);
    expect([...meshNames].filter((n) => n !== "body" && !listed.has(n))).toEqual([]);
    expect(SHELLS.every((n) => meshNames.has(n))).toBe(true);
  });
  it("부품마다 묶음 안에 자리가 하나 있고, 흐리게 보이는 것은 다른 묶음의 부품이다", () => {
    for (const g of AXLE_GROUPS) {
      const placed = [...g.lines.flatMap((l) => l.order), ...Object.keys(g.with ?? {})];
      expect(new Set(placed).size).toBe(placed.length);
      const own = partsOfGroup(g.key).flatMap((p) => meshesOf(p.key));
      expect(own.filter((k) => !placed.includes(k))).toEqual([]);
      expect(placed.filter((k) => !own.includes(k)).sort()).toEqual([...g.ghost].sort());
      expect(g.ghost.every((k) => partOfKey(meshPart(k))?.group !== g.key)).toBe(true);
      for (const w of Object.values(g.with ?? {})) expect(placed).toContain(w.of);
    }
  });
  it("오른쪽 다리는 다른 부품번호를 쓰는 것만 바뀐다", () => {
    expect(codeOf(partOfKey("47-5")!, "L")).toBe("1C7100-21101-1");
    expect(codeOf(partOfKey("47-5")!, "R")).toBe("1C7100-21111-1");
    expect(codeOf(partOfKey("47-9")!, "R")).toBe("1C7230-21910");
    expect(AXLE_PARTS.filter((p) => p.right)).toHaveLength(3);
    expect(partOfKey("없는 것")).toBeNull();
  });
});

describe("분해", () => {
  it("한 줄로 순서대로, 정한 만큼 띄워 놓는다", () => {
    const g = groupOf("51")!, keys = g.lines[0].order;
    const boxes = Object.fromEntries(keys.map((k) => [k, box(0, 0, 0)]));
    const off = explodedOffsets(g, boxes);
    const z = keys.map((k) => off[k][2]);
    for (let i = 1; i < z.length; i++) expect(z[i - 1] - z[i]).toBeCloseTo(20 + g.lines[0].gap);
    expect(z[0] + z[z.length - 1]).toBeCloseTo(0);
  });
  it("볼트·핀은 붙어 있던 부품을 따라가며 조금 더 빠진다", () => {
    const g = groupOf("47")!;
    const boxes = Object.fromEntries([...g.lines[0].order, ...Object.keys(g.with!)].map((k, i) => [k, box(0, -i * 20, 0)]));
    const off = explodedOffsets(g, boxes);
    expect(off["47-24"][1] - off["47-5"][1]).toBe(46);
    expect(off["47-22"][2]).toBeGreaterThan(off["47-4"][2]);
  });
});

describe("번호표", () => {
  const view = { w: 360, h: 480, top: 52 };
  it("같은 쪽 번호는 겹치지 않고 한 줄로 서며, 단추 자리와 칸 밖으로 나가지 않는다", () => {
    const out = placeLabels(Array.from({ length: 12 }, (_, i) => ({ key: `${i}`, x: 180, y: 60 + i * 5, reach: 20, side: -1 as const })), view, "x");
    const ys = out.map((o) => o.ly).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(29);
    expect(ys[0]).toBeGreaterThanOrEqual(52);
    expect(ys[ys.length - 1]).toBeLessThanOrEqual(480);
    expect(new Set(out.map((o) => o.lx)).size).toBe(1);
  });
  it("위아래 번호가 가운데에서 만나면 서로 비킨다", () => {
    const out = placeLabels([{ key: "a", x: 100, y: 200, reach: 0, side: 1 }, { key: "b", x: 105, y: 252, reach: 0, side: -1 }], view, "y");
    const [a, b] = ["a", "b"].map((k) => out.find((o) => o.key === k)!);
    expect(Math.abs(a.ly - b.ly) >= 26 || Math.abs(a.lx - b.lx) >= 26).toBe(true);
  });
  it("모든 부품이 놓일 쪽을 가진다 (오른쪽 다리는 뒤집는다)", () => {
    for (const g of AXLE_GROUPS) for (const s of ["L", "R"] as const) {
      const plan = labelPlan(g, s);
      expect(partsOfGroup(g.key).filter((p) => !plan.sideOf[p.key])).toEqual([]);
    }
    expect(labelPlan(groupOf("47")!, "L").sideOf["47-3"]).toBe(-labelPlan(groupOf("47")!, "R").sideOf["47-3"]);
  });
});

describe("도면과 잇기", () => {
  it("같은 부품번호가 두 번 나오면 그림 번호로 가린다", () => {
    expect(partOnSheet("47", "L", { part_code: "26106-080252", callout_no: "22" })?.key).toBe("47-22");
    expect(partOnSheet("47", "L", { part_code: "26106-080252", callout_no: "23" })?.key).toBe("47-23");
  });
  it("오른쪽 도면에서는 오른쪽 번호로 찾고, 3-1 같은 새 번호는 3번 부품으로 본다", () => {
    expect(partOnSheet("47", "R", { part_code: "1C7100-21111-1", callout_no: "5" })?.key).toBe("47-5");
    expect(partOnSheet("51", "L", { part_code: "1C7500-23480", callout_no: "3-1" })?.key).toBe("51-3");
    expect(partOnSheet("51", "L", { part_code: "없는번호", callout_no: null })).toBeNull();
  });
  it("3D로 있는 도면만 주소를 준다", () => {
    expect(axlePath("YR8D", "47")).toBe("/diagrams/axle3d?side=L&g=47");
    expect(axlePath("YR8D", "48", "1C7100-21111-1")).toBe("/diagrams/axle3d?side=R&g=47&p=47-5");
    expect(axlePath("YR8D", "50", "1E8450-59060")).toBe("/diagrams/axle3d?side=L&g=50&p=50-8");
    expect(axlePath("YR8D", "52")).toBeNull();
    expect(axlePath("YR6D", "47")).toBeNull();
    expect(axlePath("YR8D", null)).toBeNull();
  });
});
