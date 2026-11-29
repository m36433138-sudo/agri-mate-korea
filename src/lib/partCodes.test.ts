import { describe, expect, it } from "vitest";
import { isRevisionCallout, linkChain, patternCandidates, sameName, splitVariant, variantCodes } from "./partCodes";

describe("품번 가족", () => {
  it("YNK·사제(-GM) 꼬리를 뗀다", () => {
    expect(splitVariant("1A0750-40670-YNK")).toEqual({ base: "1A0750-40670", variant: "YNK" });
    expect(splitVariant("1a0750-40670-gm")).toEqual({ base: "1A0750-40670", variant: "사제" });
    expect(splitVariant("1A0750-40670")).toEqual({ base: "1A0750-40670", variant: "정품" });
    expect(variantCodes("1A0750-40670-YNK")).toEqual(["1A0750-40670", "1A0750-40670-YNK", "1A0750-40670-GM"]);
  });
  it("설계 변경 후보: 첫 마디 ±1·2, 끝자리 0~9", () => {
    const c = patternCandidates("25666-060000");
    expect(c).toContain("25667-060000");
    expect(c).toContain("25665-060000");
    expect(c).toContain("25666-060001");
    expect(c).not.toContain("25666-060000");
    expect(patternCandidates("23000-060000")).toContain("23001-060000");
  });
  it("이름이 같은 부품", () => {
    expect(sameName("클램프호스 , 60", "클램프호스, 60")).toBe(true);
    expect(sameName("브라켓보조탱크 (", "브라켓보조탱크")).toBe(true);
    expect(sameName("볼트", "너트")).toBe(false);
  });
  it("설계 변경 사슬", () => {
    const links = [{ old_code: "A-1", new_code: "A-2", kind: "설계변경", source: "도면" }, { old_code: "A-2", new_code: "A-3", kind: "설계변경", source: "수동" }];
    expect(linkChain("A-2", links)).toEqual({ newer: ["A-3"], older: ["A-1"] });
    expect(linkChain("A-1-GM", links).newer).toEqual(["A-2", "A-3"]);
  });
  it("도면 4 → 4-1 은 설계 변경품", () => {
    const nos = new Set(["4", "4-1", "5-1"]);
    expect(isRevisionCallout("4-1", nos)).toBe(true);
    expect(isRevisionCallout("5-1", nos)).toBe(false);
  });
});
