import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { JD6M, jdMachine } from "./jd6m";
import { JD_PAGES } from "./jdPages";
import { jdPlace } from "./jdParts";
import { engineGroup, groupOfKey, JD_GROUPS, JD_SECTIONS, jd3dPath, jdBoard, jdBooks, jdGroupOf, sectionOfKey } from "./jdSections";
import { areaOf, unitOfMesh } from "./machine3d";
import { placePath } from "./models3d";

const sheet = (page: number, title: string, model_name = "6115M", catalog_edition: string | null = "PC4686") => ({ title: `p.${page} ${title} (${model_name})`, image_path: `pdf-import/1700000000000-${page}-abc.webp`, model_name, catalog_edition });
const first = (book: string, group: string) => { const w = JD_PAGES[book].split(" "); return Number(w[w.indexOf(group) - 1]); };

describe("존디어 부위", () => {
  it("묶음마다 부위가 있고 이름이 겹치지 않는다", () => {
    expect(new Set(JD_GROUPS.map((g) => g.key)).size).toBe(JD_GROUPS.length);
    for (const s of JD_SECTIONS) expect(JD_GROUPS.some((g) => sectionOfKey(g.key) === s), s.key).toBe(true);
    for (const g of JD_GROUPS) expect(g.name && g.hint && sectionOfKey(g.key), g.key).toBeTruthy();
  });
  it("책마다 쪽 경계가 차례대로 있고 모르는 묶음을 적지 않았다", () => {
    for (const [no, text] of Object.entries(JD_PAGES)) {
      const w = text.split(" "), pages = w.filter((_, i) => i % 2 === 0).map(Number), groups = w.filter((_, i) => i % 2);
      expect(pages.every((p, i) => Number.isInteger(p) && (i === 0 || p > pages[i - 1])), no).toBe(true);
      for (const g of groups) expect(g === "e" || groupOfKey(g), `${no} ${g}`).toBeTruthy();
    }
  });
  it("도면의 쪽으로 묶음을 찾고, 엔진은 옵션 번호나 이름으로 나눈다", () => {
    const p = first("PC4686", "ra-diff");
    expect(jdGroupOf(sheet(p, "Differential Housing"))?.key).toBe("ra-diff");
    expect(jdGroupOf(sheet(p, "Differential Housing", "6115M", "PC99999"))).toBeNull();   // 아직 나누지 않은 책
    expect(jdGroupOf(sheet(p, "엔진 조합", "YR8D", "0CNP6-M04321"))).toBeNull();
    for (const [title, group] of [["5110 Cylinder Head", "e-head"], ["1910 Oil Pan", "e-oil"], ["16G3 Fuel Injection Pump", "e-fuel"], ["Turbocharger", "e-air"], ["CRANKSHAFT PULLEY", "e-block"], ["FUEL FILTER/WATER SEPARATOR GASKET KIT", "e-fuel"], ["Overhaul Gasket Kit", "e-kit"]])
      expect(engineGroup(`p.12 ${title} (6115M)`), title).toBe(group);
  });
  it("부위 → 묶음 → 도면으로 들어가고, 책에 없는 자리는 한 단계 위로 간다", () => {
    const a = first("PC4686", "ra-diff"), b = first("PC4686", "ra-brake"), c = first("PC4686", "ov");
    const board = jdBoard([sheet(a, "Differential"), sheet(b, "Brake Disk"), sheet(c, "Filter Overview")])!;
    expect(board.sections.map((s) => s.section.key)).toEqual(["ra", "ov"]);
    expect(jdPlace(board, null)).toMatchObject({ section: null, sheets: null });
    expect(jdPlace(board, "ra")).toMatchObject({ section: { key: "ra" }, group: null, sheets: null });
    expect(jdPlace(board, "ra-diff").sheets).toHaveLength(1);
    expect(jdPlace(board, "ov").group?.key).toBe("ov");           // 묶음이 하나뿐이면 바로 도면
    expect(jdPlace(board, "ra-hand")).toMatchObject({ section: { key: "ra" }, group: null });
    expect(jdPlace(board, "cb").section).toBeNull();
    expect(jdBoard([sheet(1, "x", "YR8D", "0CNP6-M04321")])).toBeNull();
  });
  it("같은 기종의 책이 두 권이면 책 번호로 가른다", () => {
    expect(jdBooks([sheet(1, "a", "6140M", "PC4689"), sheet(1, "a", "6140M", "PC14295 (MY20-)"), sheet(1, "a")]).map((b) => b.label).sort()).toEqual(["6115M", "6140M (PC14295)", "6140M (PC4689)"]);
  });
  it("도면에서 3D의 그 자리로 간다", () => {
    const d = sheet(first("PC4686", "ra-diff"), "Differential Housing");
    expect(placePath(d)).toBe("/diagrams/jd6m-3d?m=PC4686&a=ra&u=ra-diff&p=house");
    expect(jd3dPath(d, "ra")).toBe("/diagrams/jd6m-3d?m=PC4686&a=ra");
    expect(jd3dPath(undefined, null)).toBe("/diagrams/jd6m-3d");
  });
});

describe("존디어 3D", () => {
  const b = gunzipSync(readFileSync(`.${JD6M.file}`)), json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { nodes: { name?: string; mesh?: number }[] };
  const drawn = new Set(json.nodes.filter((n) => n.mesh !== undefined && n.name).map((n) => unitOfMesh(n.name!)));
  it("묶음마다 3D 조각이 있고, 모형에만 있는 조각은 없다", () => {
    expect([...drawn].sort()).toEqual(JD_GROUPS.map((g) => g.key).sort());
    expect(JD6M.units.map((u) => u.key)).toEqual(JD_GROUPS.map((g) => g.key));
    for (const a of JD6M.areas) expect(JD6M.units.some((u) => u.key === a.tag && u.area === a.key), a.key).toBe(true);
  });
  it("책에 없는 묶음은 빼되 기계의 몸통은 남는다", () => {
    const m = jdMachine(["e-head", "ra-diff"]);
    expect(m.areas.map((a) => a.key)).toEqual(["e", "ra"]);
    expect(m.units.some((u) => u.key === "ch-hood")).toBe(true);
    expect(m.units.some((u) => u.key === "fi-hitch")).toBe(false);
    for (const a of m.areas) expect(m.units.find((u) => u.key === a.tag)?.area).toBe(a.key);
    expect(areaOf(m, "cb")).toBeNull();
  });
});
