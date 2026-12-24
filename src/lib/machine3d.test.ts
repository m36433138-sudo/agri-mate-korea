import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { AREAS, AROUND, MACHINES, YR6D, YR8D, areaOf, inMachineBook, machinePath, placeChips, placesOf, seeThrough, unitOf, unitOfFig, unitOfMesh, unitsOf, type Machine } from "./machine3d";
import { MENU_3D, MODELS_3D, SHOWN_3D, detailsOf, modelPath, placePath } from "./models3d";

/** 모형 파일의 조각 이름 (GLB 머리말만 읽는다) */
const meshes = (m: Machine) => {
  const b = gunzipSync(readFileSync(`.${m.file}`));
  const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as { nodes: { name?: string; mesh?: number }[] };
  return doc.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name!);
};
const sorted = (a: Iterable<string>) => [...a].sort();

describe.each(MACHINES.map((m) => [m.model, m] as const))("이앙기 전체 부위표 %s", (_, m) => {
  const { figs: last, rows } = { YR8D: { figs: 246, rows: 4 }, YR6D: { figs: 229, rows: 3 } }[m.model]!;
  it("모형의 조각과 묶음이 하나도 어긋나지 않는다", () => {
    expect(sorted(new Set(meshes(m).map(unitOfMesh)))).toEqual(sorted(m.units.map((u) => u.key)));
    expect(meshes(m).filter((n) => unitOfMesh(n) === "rotor")).toHaveLength(rows);
  });
  it("부품책의 그림은 모두 한 곳에만 있다", () => {
    const figs = [...m.units.flatMap((u) => u.figs), ...m.others.flatMap((o) => o.figs)].map(Number).sort((a, b) => a - b);
    expect(figs).toEqual(Array.from({ length: last }, (_, i) => i + 1));
  });
  it("묶음마다 부위가 있고, 부위의 이름표는 그 부위의 묶음을 가리킨다", () => {
    expect(new Set(m.units.map((u) => u.key)).size).toBe(m.units.length);
    expect(m.units.filter((u) => !areaOf(u.area))).toEqual([]);
    for (const a of AREAS) expect(unitOf(m, a.tag)?.area).toBe(a.key);
    expect(AREAS.filter((a) => !unitsOf(m, a.key).length)).toEqual([]);
    expect([...AROUND, ...AREAS.flatMap((a) => a.around ?? []), ...Object.keys(detailsOf(m))].filter((k) => !unitOf(m, k))).toEqual([]);
  });
  it("자세한 모형의 도면은 그 모형으로 가는 묶음에 있다 (바퀴는 앞바퀴, 구동축 양 끝은 미션·뒤차축·P.T.O. 케이스 묶음)", () => {
    const details = detailsOf(m), more: Record<string, string[]> = { [details.front.id]: ["fwheel"], [details.rshaft.id]: ["mission", "rear", "pto"] };
    const own = MODELS_3D.filter((x) => x.model === m.model);
    expect(sorted(new Set(Object.values(details).map((x) => x.id)))).toEqual(sorted(own.map((x) => x.id)));
    for (const x of own) {
      const keys = [...Object.keys(details).filter((k) => details[k] === x), ...(more[x.id] ?? [])];
      for (const f of x.groups.flatMap((g) => Object.values(g.fig)).filter(Boolean)) expect(keys).toContain(unitOfFig(m, f)?.key);
    }
  });
});

describe("이앙기 전체 보기", () => {
  it("같은 것이 여럿이면 하나로 본다", () => expect(unitOfMesh("rotor-3")).toBe("rotor"));
  it("「3D로 찾기」에는 기종마다 기계 한 대가 먼저 나온다. ⋯ 메뉴에서는 자세한 모형을 한 벌만 보인다", () => {
    expect(SHOWN_3D.map((m) => m.id)).toEqual(["yr8d", "axle", "planting", "shafts", "yr6d", "axle6", "planting6", "shafts6"]);
    expect(MENU_3D.map((m) => m.id)).toEqual(["yr8d", "yr6d", "axle", "planting", "shafts"]);
  });
  it("가려진 것을 고르면 나머지를 흐리게 한다. 덮개를 벗겨 보고 있을 때는 그대로 둔다", () => {
    expect(seeThrough(YR8D, false, "mission")).toBe(true);
    expect(seeThrough(YR8D, true, "mission")).toBe(false);
    expect(seeThrough(YR8D, false, "fwheel")).toBe(false);
    expect(seeThrough(YR8D, false, null)).toBe(false);
  });
});

describe("도면 → 3D 자리", () => {
  const d = (no: number, edition: string | null = "0CNP6-M04321KO · Aug., 2026", model = "YR8D") => ({ title: `Fig.${no}. 이름 (${model})`, model_name: model, catalog_edition: edition });
  const d6 = (no: number, edition: string | null = "0CNP6-M04331KO · Aug., 2026") => d(no, edition, "YR6D");
  it("자세한 모형이 있으면 그 부품으로, 없으면 기계 전체의 그 부위로 간다", () => {
    expect(placePath(d(50), "1E8450-59060")).toBe("/diagrams/axle3d?side=L&g=50&p=50-8");
    expect(placePath(d(8), "1C7100-04351")).toBe("/diagrams/yr8d3d?a=lift&u=liftcyl&f=8&p=1C7100-04351");
    expect(placePath(d(20))).toBe("/diagrams/yr8d3d?a=engine&u=belt&f=20");
    expect(placePath(d(214))).toBe("/diagrams/yr8d3d?a=planting&u=rotor&f=214");
  });
  it("YR6D 도면은 YR6D 이앙기로 간다: 같은 그림 번호라도 책이 다르면 다른 곳이다", () => {
    expect(placePath(d6(49), "1E8450-59060")).toBe("/diagrams/yr6d-axle3d?side=L&g=50&p=50-8");
    expect(placePath(d6(50))).toBe("/diagrams/yr6d-axle3d?side=L&g=51");
    expect(placePath(d6(72))).toBe("/diagrams/yr6d3d?a=body&u=panel&f=72");
    expect(placePath(d(72))).toBe("/diagrams/yr8d3d?a=body&u=bonnet&f=72");
    expect(placePath(d6(76))).toBe("/diagrams/yr6d3d?a=deck&u=sidestep&f=76");
  });
  it("명판·키트처럼 자리가 없는 도면과 다른 책의 도면은 보내지 않는다", () => {
    expect(placePath(d(173))).toBeNull();
    expect(placePath(d6(165))).toBeNull();
    expect(placePath(d6(8, "0CNP6-M04321KO"))).toBeNull();
    expect(placePath(d(8, "0CNP7-M04590", "YR60D"))).toBeNull();
    expect(machinePath(YR8D, null)).toBeNull();
  });
  it("그림 번호가 겹치는 옛 엔진 책은 소음기(4번)가 아니라 엔진으로 간다", () => {
    expect(inMachineBook(YR8D, d(4, null))).toBe(false);
    expect(placePath({ title: "Fig 4 . (YR8D)", model_name: "YR8D", catalog_edition: null })).toBe("/diagrams/yr8d3d?a=engine&u=engine");
    expect(placePath({ title: "Fig 4 . (YR6D)", model_name: "YR6D", catalog_edition: null })).toBe("/diagrams/yr6d3d?a=engine&u=engine");
  });
  it("YR6D에서 번호가 다른 부품은 YR6D 번호로 찾는다", () => {
    expect(modelPath("YR6D", "53", "1C7130-23150-2")).toBe("/diagrams/yr6d-shafts3d?side=L&g=54&p=54-1");
    expect(modelPath("YR6D", "66", "1C7230-27500")).toBe("/diagrams/yr6d-shafts3d?side=R&g=67&p=67-2");
    expect(modelPath("YR6D", "66", "1C7240-27500")).toBe("/diagrams/yr6d-shafts3d?side=R&g=67");
  });
});

describe("부품 찾기 결과", () => {
  it("두 쪽으로 나뉜 그림은 하나로 모으고, 부위 순서대로, 자리가 없는 도면은 뒤에 놓는다", () => {
    const hits = [
      { fig: "174", codes: ["가"], n: 1 }, { fig: "102", codes: ["나"], n: 1 }, { fig: "102", codes: ["나", "다"], n: 2 }, { fig: "72", codes: ["라"], n: 1 }, { fig: null, codes: ["마"], n: 1 },
    ];
    expect(placesOf(YR8D, hits).map((p) => [p.unit?.key ?? null, p.fig, p.codes, p.n])).toEqual([["bonnet", "72", ["라"], 1], ["rotor", "102", ["나", "다"], 3], [null, "174", ["가"], 1]]);
    expect(placesOf(YR6D, hits).map((p) => p.unit?.key)).toEqual(["panel", "beam", "fhoses"]);
  });
});

describe("부위 이름표 자리", () => {
  const view = { w: 358, h: 440, top: 52 };
  const chips = placeChips(AREAS.map((a, i) => ({ key: a.key, x: 20 + i * 26, y: 200, w: 60 + (i % 4) * 14, up: i % 2 === 0 })), view);
  it("좁은 휴대폰에서도 서로 겹치지 않고 칸 안에 있다", () => {
    expect(chips).toHaveLength(AREAS.length);
    for (const c of chips) {
      expect(c.lx - c.w / 2).toBeGreaterThanOrEqual(0);
      expect(c.lx + c.w / 2).toBeLessThanOrEqual(view.w);
      expect(c.ly).toBeGreaterThan(view.top);
      expect(c.ly).toBeLessThan(view.h);
      for (const o of chips) if (o !== c && o.ly === c.ly) expect(Math.abs(o.lx - c.lx)).toBeGreaterThanOrEqual((o.w + c.w) / 2);
    }
  });
  it("가운데는 기계를 보이게 비워 둔다", () => {
    expect(chips.filter((c) => c.ly > view.top + 120 && c.ly < view.h - 120)).toEqual([]);
  });
});
