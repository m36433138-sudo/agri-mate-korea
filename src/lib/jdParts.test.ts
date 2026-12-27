import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { JD6M, JD_LIDDED, jdMachine } from "./jd6m";
import { JD_REST, jdPartOf, jdParts, jdPartSheets, jdPlace, jdPlaceText, jdSecOf, jdSheetName, jdSheetPart } from "./jdParts";
import { JD_PAGES } from "./jdPages";
import { groupOfKey, JD_GROUPS, jd3dPath, jdBoard } from "./jdSections";
import { isInner, isLid, isOwn, isTwin, pieceOfMesh, unitOfMesh } from "./machine3d";
import { placePath } from "./models3d";

const sheet = (page: number, title: string, model_name = "6115M", catalog_edition: string | null = "PC4686") => ({ title: `p.${page} ${title} (${model_name})`, image_path: `pdf-import/1700000000000-${page}-abc.webp`, model_name, catalog_edition });
const first = (book: string, group: string) => { const w = JD_PAGES[book].split(" "); return Number(w[w.indexOf(group) - 1]); };
const partOf = (group: string, title: string) => jdSheetPart(sheet(1, title), group).key;

describe("존디어 부품", () => {
  it("묶음마다 부품이 있고 이름이 겹치지 않는다", () => {
    for (const g of JD_GROUPS.filter((x) => x.key !== "ov-index")) {
      const own = jdParts(g.key);
      expect(own.length, g.key).toBeGreaterThan(0);
      expect(new Set(own.map((p) => p.key)).size, g.key).toBe(own.length);
      expect(new Set(own.map((p) => p.name)).size, g.key).toBe(own.length);
      for (const p of own) expect(p.name && /^[a-z]+$/.test(p.key) && p.key !== JD_REST.key, `${g.key} ${p.key}`).toBe(true);
    }
    expect(jdParts("없는 묶음")).toEqual([]);
    expect(jdPartOf("ra-diff", "gear")?.name).toBe("디퍼 기어 · 링기어");
    expect(jdPartOf("ra-diff", "rest")).toBe(JD_REST);
    expect(jdPartOf("ra-diff", "없음")).toBeNull();
  });
  it("제목으로 부품을 가린다: 사양에 적힌 다른 부품 이름보다 앞의 이름이 먼저", () => {
    for (const [group, title, part] of [
      ["ra-diff", "Differential Assembly, W/ Hydraulic Lock, AutoPowr™ / IVT™", "gear"], ["ra-diff", "Differential Housing", "house"], ["ra-diff", "Wheel Speed Sensors, CommandQuad™", "sensor"],
      ["e-block", "4501 Balancer Shaft", "balancer"], ["e-block", "CRANKSHAFT / BEARINGS KIT", "crank"], ["ra-diff", "Zzz", JD_REST.key],
    ]) expect(partOf(group, title), title).toBe(part);
  });
  it("도면을 부품끼리 모으고 모르는 것은 맨 뒤에", () => {
    const list = [sheet(1, "Zzz"), sheet(2, "Differential Housing"), sheet(3, "Differential"), sheet(4, "Differential Case Housing")];
    expect(jdPartSheets("ra-diff", list).map((p) => [p.part.key, p.sheets.length])).toEqual([["house", 2], ["gear", 1], ["rest", 1]]);
  });
  it("글자 없는 책(5200~5500)은 쪽으로 부품과 이름을 안다", () => {
    const scan = (page: number) => sheet(page, "", "5200 / 5300 / 5400 / 5500", null);
    expect(jdSheetName(scan(65))).toMatch(/ 65쪽$/);
    expect(jdSheetName(sheet(65, "Differential"))).toBeNull();
    for (const [i, g] of JD_PAGES.PC2332.split(" ").entries()) if (i % 2 && g !== "e") expect(groupOfKey(g), g).toBeTruthy();
    // 표에 적은 부품이 그 묶음에 있는 것이다
    let known = 0;
    for (let p = 5; p <= 584; p++) { const sec = jdSecOf(scan(p)); if (sec?.includes("_")) { known++; expect(jdPartOf(...(sec.split("_") as [string, string])), `${p} ${sec}`).toBeTruthy(); } }
    expect(known).toBeGreaterThan(400);
  });
  it("부위 → 묶음 → 부품으로 들어간다", () => {
    const a = first("PC4686", "ra-diff"), b = first("PC4686", "ra-brake");
    const board = jdBoard([sheet(a, "Differential"), sheet(a + 1, "Differential Housing"), sheet(b, "Brake Disk")])!;
    expect(jdPlace(board, "ra-diff")).toMatchObject({ group: { key: "ra-diff" }, part: null, parts: [{ part: { key: "house" } }, { part: { key: "gear" } }] });
    expect(jdPlace(board, "ra-diff").sheets).toHaveLength(2);
    expect(jdPlace(board, "ra-diff_gear")).toMatchObject({ part: { key: "gear" } });
    expect(jdPlace(board, "ra-diff_gear").sheets).toHaveLength(1);
    expect(jdPlace(board, "ra-diff_lock").part).toBeNull();      // 이 책에 없는 부품
    expect(jdPlace(board, "ra-brake_disk").part).toBeNull();     // 부품이 하나뿐이면 고를 것이 없다
    expect(jdPlace(board, "ra")).toMatchObject({ group: null, part: null, parts: [], sheets: null });
  });
  it("도면에서 3D의 그 부품으로 간다", () => {
    const d = sheet(first("PC4686", "ra-diff"), "Differential Housing");
    expect(jdPlaceText(d)).toBe("뒤차축 · 브레이크 › 디퍼렌셜 › 디퍼 케이스");
    expect(placePath(d)).toBe("/diagrams/jd6m-3d?m=PC4686&a=ra&u=ra-diff&p=house");
    expect(jd3dPath(d, "ra-diff_rest")).toBe("/diagrams/jd6m-3d?m=PC4686&a=ra&u=ra-diff");
    expect(placePath(sheet(first("PC4686", "ra-diff"), "Zzz"))).toBe("/diagrams/jd6m-3d?m=PC4686&a=ra&u=ra-diff");
  });
});

describe("존디어 3D의 부품 조각", () => {
  const b = gunzipSync(readFileSync(`.${JD6M.file}`)), json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { nodes: { name?: string; mesh?: number }[] };
  const names = json.nodes.filter((n) => n.mesh !== undefined && n.name).map((n) => n.name!);
  it("부품마다 조각이 있고, 표에 없는 조각은 없다", () => {
    const drawn = new Set(names.map((n) => `${unitOfMesh(n)}_${pieceOfMesh(n)}`));
    const wanted = JD_GROUPS.flatMap((g) => jdParts(g.key).map((p) => `${g.key}_${p.key}`));
    expect([...drawn].sort()).toEqual([...wanted, "ov-index_book"].sort());
    // 짝만 있고 제 것이 없으면 묶음만 볼 때 안 보인다
    const shown = new Set(names.filter((n) => !isTwin(n)).map((n) => `${unitOfMesh(n)}_${pieceOfMesh(n)}`));
    expect(wanted.filter((w) => !shown.has(w))).toEqual([]);
  });
  it("덮개가 있는 묶음을 적어 두었다", () => {
    expect([...new Set(names.filter(isLid).map(unitOfMesh))].sort()).toEqual([...JD_LIDDED].sort());
    for (const n of names.filter(isInner)) expect(isLid(n) || isOwn(n), n).toBe(false);
  });
  it("이 책에 도면이 있는 부품만 이름표가 붙는다", () => {
    const m = jdMachine(["ra-diff"], { "ra-diff": { gear: "링기어" } });
    expect(m.units.find((u) => u.key === "ra-diff")?.labels).toEqual({ gear: "링기어" });
    expect(m.units.find((u) => u.key === "ch-hood")?.labels).toBeUndefined();
  });
});
