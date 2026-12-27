import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JD_GROUPS, JD_SECTIONS } from "./jdSections";
import { ALL_MACHINES } from "./machine3d";
import { jdParts } from "./jdParts";
import { areaPicture, jdPartKeys, jdPartPicture, jdPicture, PART_SHEETS } from "./partPictures";

/** webp(손실) 크기 */
const sizeOf = (f: string) => { const b = readFileSync(f), k = b.toString("latin1", 12, 16); return k === "VP8X" ? [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)] : [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; };

describe("부위 그림", () => {
  it("모든 3D의 모든 부위에 그림이 있다", () => {
    for (const m of ALL_MACHINES) for (const a of m.areas) expect(areaPicture(m.file, a.key), `${m.id} ${m.model} ${a.key}`).not.toBeNull();
    for (const s of JD_SECTIONS) expect(jdPicture(s.key), s.key).not.toBeNull();
    for (const g of JD_GROUPS) expect(jdPicture(g.key), g.key).not.toBeNull();
  });
  it("한 장에 6칸씩, 적어 둔 부위 수만큼 들어 있다", () => {
    for (const [name, keys] of Object.entries(PART_SHEETS)) expect(sizeOf(`src/assets/models/parts/${name}.webp`), name).toEqual([6 * 224, Math.ceil(keys.length / 6) * 168]);
  });
  it("존디어 부품은 부위마다 한 장에 6칸씩 있다", () => {
    for (const s of JD_SECTIONS) expect(sizeOf(`src/assets/models/parts/jd6m-p-${s.key}.webp`), s.key).toEqual([6 * 192, Math.ceil(jdPartKeys(s.key).length / 6) * 144]);
    for (const g of JD_GROUPS) for (const p of jdParts(g.key)) expect(jdPartPicture(g.key, p.key)?.src, `${g.key} ${p.key}`).toContain(`jd6m-p-${g.section}`);
    expect(jdPartPicture("ra-diff", "rest")).toEqual(jdPicture("ra-diff"));
  });
  it("칸의 자리를 왼쪽 위부터 센다", () => {
    expect(jdPicture(JD_SECTIONS[0].key)).toMatchObject({ size: "600% 300%", at: "0% 0%" });
    expect(jdPicture(JD_SECTIONS[7].key)).toMatchObject({ at: "20% 50%" });
  });
});
