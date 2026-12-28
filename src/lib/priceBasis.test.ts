import { describe, expect, it } from "vitest";
import { priceBasisNote } from "./priceBasis";

describe("매입가 기준 표시", () => {
  it("공급가 · 부가세 포함 · 모름을 구별하고, 매입가가 없으면 아무 말도 안 한다", () => {
    expect(priceBasisNote(10_000, "공급가")).toBe("부가세 뺀 값");
    expect(priceBasisNote("11000", "포함")).toBe("부가세 넣은 값");
    expect(priceBasisNote(11_000, null)).toBe("부가세 기준 모름");
    expect(priceBasisNote(0, "포함")).toBeNull();
    expect(priceBasisNote(1, null)).toBeNull();
    expect(priceBasisNote(null, null)).toBeNull();
  });
});
