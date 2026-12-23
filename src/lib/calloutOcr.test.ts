import { describe, expect, it, vi } from "vitest";
import { calloutHotspots, findCallouts, findNumberBoxes, isClearRead, isLikelyLine, keepAscending, OCR_AUTO_NOTE, splitFixes, withOnes } from "./calloutOcr";

/** 흰 바탕에 검은 직사각형들을 그린 그림 */
function image(W: number, H: number, rects: [number, number, number, number][]) {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (const [x, y, w, h] of rects) {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      const k = (yy * W + xx) * 4;
      data[k] = data[k + 1] = data[k + 2] = 0;
    }
  }
  return { data, width: W, height: H };
}

describe("findNumberBoxes", () => {
  it("숫자 크기 덩어리를 가로로 묶고, 긴 선이나 큰 그림은 뺀다", () => {
    const img = image(400, 200, [
      [20, 20, 8, 18], [32, 20, 8, 18], // 「12」 두 글자
      [100, 100, 9, 18],                // 「5」 한 글자
      [150, 30, 200, 2],                // 긴 선
      [200, 80, 80, 80],                // 큰 그림
    ]);
    const boxes = findNumberBoxes(img, { x0: 0, y0: 0, x1: 400, y1: 200 }, 18);
    expect(boxes.map(({ x, y, w, h }) => [x, y, w, h])).toEqual([[20, 20, 20, 18], [100, 100, 9, 18]]);
  });

  it("투명한 바탕은 흰색으로 본다", () => {
    const img = image(60, 60, [[20, 20, 8, 18]]);
    for (let k = 3; k < img.data.length; k += 4) if (img.data[k - 1] === 255) img.data[k] = 0;
    for (let k = 0; k < img.data.length; k += 4) if (img.data[k + 3] === 0) img.data[k] = img.data[k + 1] = img.data[k + 2] = 0;
    expect(findNumberBoxes(img, { x0: 0, y0: 0, x1: 60, y1: 60 }, 18)).toHaveLength(1);
  });

  it("왼쪽에 글자가 붙어 있으면(「Fig 5」) 표시해 둔다", () => {
    const img = image(200, 60, [[20, 20, 8, 18], [32, 20, 4, 18], [40, 26, 8, 12], [70, 20, 9, 18]]);
    const boxes = findNumberBoxes(img, { x0: 0, y0: 0, x1: 200, y1: 60 }, 18);
    expect(boxes.find((b) => b.x === 70)?.leftText).toBe(true);
  });
});

/** 숫자 「1」: 막대 + 왼쪽 위 갈고리 (높이 18) */
const one = (x: number, y: number): [number, number, number, number][] => [[x + 3, y, 3, 18], [x, y + 3, 3, 2]];

describe("빠진 1 채우기", () => {
  const shapeAt = (rects: [number, number, number, number][]) => findNumberBoxes(image(200, 100, rects), { x0: 0, y0: 0, x1: 200, y1: 100 }, 18)[0];
  it("글자 덩어리의 모양: 1은 갈고리가 있는 막대, 나란한 선이나 점선은 아니다", () => {
    expect(shapeAt([...one(20, 20), ...one(30, 20)]).shape).toBe("11");
    expect(shapeAt([[20, 20, 9, 18], ...one(33, 20)]).shape).toBe("01");
    expect(shapeAt([[20, 20, 4, 18], [30, 20, 4, 18]]).shape).toBe("||");
    expect(shapeAt([...one(20, 20), [30, 28, 8, 3], ...one(42, 20)]).shape).toBe("1-1");
  });
  it("괄호 안에 든 번호는 괄호를 떼고 안쪽만 본다", () => {
    const b = shapeAt([[20, 17, 5, 24], [29, 20, 9, 18], [42, 17, 5, 24]]);
    expect([b.x, b.y, b.w, b.h, b.shape]).toEqual([29, 20, 9, 18, "0"]);
  });
  it("11을 1로, 41을 4로 읽은 것을 되살린다", () => {
    expect(withOnes("11", "1")).toBe("11");
    expect(withOnes("11", "")).toBe("11");
    expect(withOnes("01", "4")).toBe("41");
    expect(withOnes("10", "2")).toBe("12");
    expect(withOnes("11-1", "1-1")).toBe("11-1");
    expect(withOnes("1-11", "1-1")).toBe("1-11");
  });
  it("7처럼 생긴 글자를 1로 읽은 것도 고친다", () => {
    const seven = (x: number, y: number): [number, number, number, number][] => [[x, y, 9, 2], ...Array.from({ length: 16 }, (_, k): [number, number, number, number] => [x + 6 - Math.round(k * 0.25), y + 2 + k, 2, 1])];
    expect(shapeAt(seven(20, 20)).shape).toBe("7");
    expect(shapeAt([[20, 20, 9, 18], ...seven(33, 20)]).shape).toBe("07");
    expect(withOnes("7", "1")).toBe("7");
    expect(withOnes("07", "21")).toBe("27");
    expect(withOnes("71", "7")).toBe("71");
    expect(withOnes("7", "7")).toBe("7");
    expect(withOnes("7", "17")).toBe("7"); // 옆의 선을 1로 읽은 것
    expect(withOnes("17", "17")).toBe("17");
    expect(withOnes("7", "27")).toBe("27"); // 앞 글자가 선에 닿아 빠졌을 수 있어 읽은 대로 둔다
  });
  it("맞게 읽은 것은 그대로, 덩어리보다 적게 읽은 것은 1이 빠진 게 아니면 믿지 않는다", () => {
    expect(withOnes("1", "1")).toBe("1");
    expect(withOnes("11", "11")).toBe("11");
    expect(withOnes("0", "44")).toBe("44"); // 붙어 있는 두 글자
    expect(withOnes("00", "4")).toBe("");
    expect(withOnes("||", "1")).toBe("");
    expect(withOnes("10", "1")).toBe(""); // 0을 놓친 것이지 1이 빠진 것이 아니다
    expect(withOnes(undefined, "1")).toBe("1");
  });
  it("둘레에 선이 많은 자리(볼트 구멍)는 아주 또렷할 때만 받는다", () => {
    expect(isClearRead({ ring: 0, shape: "0" }, "9", 55)).toBe(true);
    expect(isClearRead({ ring: 0.13, shape: "0" }, "8", 70)).toBe(false);
    expect(isClearRead({ ring: 0.24, shape: "0" }, "8", 80)).toBe(false);
    expect(isClearRead({ ring: 0.2, shape: "0" }, "5", 96)).toBe(true);
    expect(isClearRead({ ring: 0.05, shape: "11" }, "11", 0)).toBe(true);
    expect(isClearRead({ ring: 0.3, shape: "11" }, "11", 0)).toBe(false);
  });
  it("도면 제목·비고처럼 글자로 들어 있는 자리는 읽지 않는다", async () => {
    const img = image(200, 100, [...one(20, 20), ...one(30, 20), ...one(120, 70), ...one(130, 70)]);
    const g = { fillRect() {}, drawImage() {}, getImageData: () => img };
    const canvas = { width: 200, height: 100, getContext: () => g } as unknown as HTMLCanvasElement;
    const make = vi.spyOn(document, "createElement").mockImplementation(() => ({ width: 0, height: 0, getContext: () => g }) as unknown as HTMLElement);
    const reader = { recognize: async () => ({ data: { text: "1\n", confidence: 20 } }), setParameters: async () => {}, terminate: async () => {} };
    const run = (words?: { x: number; y: number; w: number; h: number }[]) => findCallouts(reader, canvas, { region: { x0: 0, y0: 0, x1: 200, y1: 100 }, digitH: 18, valid: new Set(["1", "11"]), words });
    expect((await run()).map((f) => [f.no, f.x])).toEqual([["11", 20], ["11", 120]]);
    expect((await run([{ x: 100, y: 65, w: 80, h: 25 }])).map((f) => f.x)).toEqual([20]);
    make.mockRestore();
  });
});

describe("isLikelyLine", () => {
  it("흰 곳에 혼자 선 「1」은 번호, 둘레에 선이 지나가는 「1」(점선 조각)은 아니다", () => {
    const img = image(300, 120, [
      [20, 20, 4, 18],                  // 혼자 선 1
      [120, 20, 4, 18], [100, 44, 50, 3], // 바로 밑으로 선이 지나가는 막대 (점선 조각)
      [200, 20, 9, 18], [190, 44, 40, 3], // 「5」처럼 넓은 글자는 그대로 둔다
    ]);
    const boxes = findNumberBoxes(img, { x0: 0, y0: 0, x1: 300, y1: 120 }, 18);
    const at = (x: number) => boxes.find((b) => b.x === x)!;
    expect(at(20).ring).toBe(0);
    expect(isLikelyLine(at(20), "1")).toBe(false);
    expect(isLikelyLine(at(120), "1")).toBe(true);
    expect(isLikelyLine(at(200), "5")).toBe(false);
  });
  it("위아래로 같은 조각이 이어지는 「1」은 점선 토막이다", () => {
    const img = image(200, 200, [
      [20, 20, 4, 18], [20, 90, 4, 18],    // 「1」 두 개가 멀리 떨어져 있으면 번호
      [120, 20, 4, 18], [120, 46, 4, 18], [120, 72, 4, 18], // 점선
    ]);
    const boxes = findNumberBoxes(img, { x0: 0, y0: 0, x1: 200, y1: 200 }, 18);
    const at = (x: number, y: number) => boxes.find((b) => b.x === x && b.y === y)!;
    expect(isLikelyLine(at(20, 20), "1")).toBe(false);
    expect(isLikelyLine(at(20, 90), "1")).toBe(false);
    expect(isLikelyLine(at(120, 46), "1")).toBe(true);
    expect(isLikelyLine(at(120, 20), "1")).toBe(true);
  });
});

describe("keepAscending", () => {
  const row = (y: number, no: string, x = 500) => ({ row: { x, y, w: 40, h: 10 }, no });
  it("부품표 순서에 안 맞는 번호(잘못 읽은 줄)는 버린다", () => {
    const kept = keepAscending([row(10, "1"), row(20, "2"), row(30, "71"), row(40, "3"), row(50, "3-1"), row(60, "4")]);
    expect(kept.map((k) => k.no)).toEqual(["1", "2", "3", "3-1", "4"]);
  });
  it("칸이 둘이면 칸마다 따로 본다", () => {
    const kept = keepAscending([row(10, "1"), row(20, "2"), row(10, "20", 900), row(20, "21", 900)]);
    expect(kept.map((k) => k.no).sort()).toEqual(["1", "2", "20", "21"]);
  });
});

describe("calloutHotspots", () => {
  const refs = new Map([["5", "1J5247-21200"], ["9", "1J5247-22100"]]);
  it("부품표에 있는 번호만 동그란 영역으로, ocr-auto 표시를 단다", () => {
    const spots = calloutHotspots([{ no: "5", x: 100, y: 100, w: 10, h: 18 }, { no: "77", x: 10, y: 10, w: 10, h: 18 }], refs, 1000, 500);
    expect(spots).toHaveLength(1);
    expect(spots[0]).toMatchObject({ part_code: "1J5247-21200", callout_no: "5", notes: OCR_AUTO_NOTE });
    expect(spots[0].w).toBeGreaterThan(0);
  });
  it("같은 자리에 같은 번호가 이미 있으면 다시 만들지 않는다", () => {
    const existing = [{ callout_no: "9", x: 9.5, y: 19, w: 3, h: 6 }];
    expect(calloutHotspots([{ no: "9", x: 100, y: 100, w: 10, h: 18 }], refs, 1000, 500, existing)).toHaveLength(0);
  });
  it("같은 자리의 자동 번호가 틀렸으면 새로 달지 않고 고친다 (손으로 단 것은 그대로)", () => {
    const spot = { part_code: "B", part_name: null, callout_no: "11", notes: OCR_AUTO_NOTE, x: 10, y: 10, w: 2, h: 2 };
    const old = { id: "a", part_code: "A", callout_no: "1", notes: OCR_AUTO_NOTE, x: 10.1, y: 10.1, w: 2, h: 2 };
    expect(splitFixes([spot], [old])).toEqual({ spots: [], fixes: [{ id: "a", callout_no: "11", part_code: "B" }] });
    expect(splitFixes([spot], [{ ...old, notes: null }])).toEqual({ spots: [spot], fixes: [] });
    expect(splitFixes([spot], [{ ...old, x: 40 }])).toEqual({ spots: [spot], fixes: [] });
  });
});
