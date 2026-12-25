import { describe, expect, it } from "vitest";
import { isMine, newlyAssigned } from "./assignments";
import { splitNames } from "@/hooks/useTechnicians";

describe("담당자 칸", () => {
  it("쉼표·가운뎃점·슬래시로 여러 명", () => {
    expect(splitNames("직원가, 직원나")).toEqual(["직원가", "직원나"]);
    expect(splitNames("직원가·직원마/직원다")).toEqual(["직원가", "직원마", "직원다"]);
    expect(splitNames("")).toEqual([]);
  });
  it("새로 들어온 사람만 알린다", () => {
    expect(newlyAssigned("직원가, 직원나", "직원가")).toEqual(["직원나"]);
    expect(newlyAssigned("직원가", "직원가")).toEqual([]);
    expect(newlyAssigned("대표가", null)).toEqual(["대표가"]);
  });
  it("내 이름이 정확히 들어 있을 때만 내 것", () => {
    expect(isMine("직원가, 직원나", "직원나")).toBe(true);
    expect(isMine("직원가", "김영")).toBe(false);
    expect(isMine("직원가", null)).toBe(false);
  });
});
