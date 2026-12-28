import { describe, expect, it } from "vitest";
import { NAME_COLORS, nameColor, nameColors } from "./nameColor";

describe("이름에서 색 계산", () => {
  it("같은 이름은 띄어쓰기와 상관없이 늘 같은 색, 이름이 없으면 회색", () => {
    expect(nameColor("직원A")).toBe(nameColor("직원 A"));
    expect(NAME_COLORS).toContain(nameColor("직원B"));
    for (const v of ["", " ", null, undefined]) expect(nameColor(v)).toBe("#6b7280");
  });
  it("한 화면의 사람들은 색이 겹치지 않고, 순서가 달라도 같은 색", () => {
    const names = Array.from({ length: NAME_COLORS.length }, (_, i) => `직원${i}`);
    const a = nameColors(names), b = nameColors([...names].reverse());
    expect(new Set(a.values()).size).toBe(NAME_COLORS.length);
    expect([...a].sort()).toEqual([...b].sort());
    expect(nameColors([...names, "직원99"]).size).toBe(NAME_COLORS.length + 1);
  });
});
