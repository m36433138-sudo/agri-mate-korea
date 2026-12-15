import { describe, expect, it } from "vitest";
import { addLabelRead, chosenParts } from "./photoParts";

describe("부품 사진 여러 장 합치기", () => {
  it("찾은 번호는 고르고, 못 찾은 번호는 안 고른 채 보여 준다", () => {
    const l = addLabelRead([], {
      codes: ["1A8060-00600", "99999-0"],
      matches: [{ read: "1A8060-00600", part_code: "1A8060-00600", part_name: "필터", source: "재고" }],
    });
    expect(l.map((p) => [p.code, p.checked, p.known])).toEqual([["1A8060-00600", true, true], ["99999-0", false, false]]);
  });
  it("라벨 하나에 후보가 여럿이면 읽은 번호와 같은 것만 고른다", () => {
    const l = addLabelRead([], {
      codes: ["129107-44590"],
      matches: [
        { read: "129107-44590", part_code: "129107-44590-YNK", part_name: "필터(YNK)", source: "재고" },
        { read: "129107-44590", part_code: "129107-44590", part_name: "필터", source: "도면" },
      ],
    });
    expect(l.find((p) => p.code === "129107-44590")?.checked).toBe(true);
    expect(l.find((p) => p.code === "129107-44590-YNK")).toMatchObject({ checked: false, alt: true });
  });
  it("같은 부품을 두 장 찍으면 사진 수만 늘고 수량·선택은 그대로", () => {
    const r = { codes: ["1A8060-00600"], matches: [{ read: "1A8060-00600", part_code: "1A8060-00600", part_name: "필터", source: "재고" }] };
    let l = addLabelRead([], r);
    l = l.map((p) => ({ ...p, qty: 3 }));
    l = addLabelRead(l, r);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ photos: 2, qty: 3, checked: true });
  });
  it("이미 넣은 부품은 고르지 않는다", () => {
    const l = addLabelRead([], { codes: ["1A8060-00600"], matches: [{ read: "1A8060-00600", part_code: "1A8060-00600", part_name: "필터", source: "재고" }] }, ["1a8060 00600"]);
    expect(l[0]).toMatchObject({ already: true, checked: false });
  });
  it("넣을 줄: 이름 없으면 번호, 단가는 찾은 값", () => {
    const l = addLabelRead([], { codes: ["X-1"], matches: [] }).map((p) => ({ ...p, checked: true }));
    expect(chosenParts(l, new Map([["X-1", 5000]]))).toEqual([{ part_code: "X-1", part_name: "X-1", quantity: 1, unit_price: 5000 }]);
  });
});
