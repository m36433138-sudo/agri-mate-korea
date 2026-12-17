import { describe, expect, it } from "vitest";
import { chunks, formatBytes, illustrationRect, inkBox, isAlreadyExists, lastInkRow, remainingText, thumbPath } from "./diagramThumb";

function rgba(w: number, h: number, dark: [number, number][]) {
  const a = new Uint8ClampedArray(w * h * 4).fill(255);
  for (const [x, y] of dark) {
    const i = (y * w + x) * 4;
    a[i] = a[i + 1] = a[i + 2] = 20;
  }
  return a;
}

describe("illustrationRect", () => {
  it("가로 쪽은 왼쪽 그림 부분만", () => {
    expect(illustrationRect(2400, 1700)).toEqual({ sx: 36, sy: 102, sw: 1164, sh: 1428 });
  });
  it("세로 쪽·정사각형은 null (쪽 전체를 쓴다)", () => {
    expect(illustrationRect(1700, 2400)).toBeNull();
    expect(illustrationRect(1000, 1000)).toBeNull();
  });
});

describe("inkBox", () => {
  it("어두운 점을 모두 감싼다", () => {
    expect(inkBox(rgba(10, 8, [[2, 3], [7, 1], [4, 6]]), 10, 8)).toEqual({ left: 2, top: 1, right: 7, bottom: 6 });
  });
  it("흰 쪽이나 점 하나뿐이면 null", () => {
    expect(inkBox(rgba(10, 8, []), 10, 8)).toBeNull();
    expect(inkBox(rgba(10, 8, [[3, 3]]), 10, 8)).toBeNull();
  });
  it("연한 회색은 그림으로 보지 않는다", () => {
    const a = rgba(4, 4, []);
    a.fill(200);
    expect(inkBox(a, 4, 4)).toBeNull();
  });
});

describe("lastInkRow", () => {
  it("아래에서부터 어두운 점이 있는 마지막 줄", () => {
    expect(lastInkRow(rgba(10, 8, [[2, 1], [9, 5]]), 10, 8)).toBe(5);
    expect(lastInkRow(rgba(10, 8, [[0, 7]]), 10, 8)).toBe(7);
  });
  it("다 흰색이거나 연한 회색이면 -1", () => {
    expect(lastInkRow(rgba(10, 8, []), 10, 8)).toBe(-1);
    const a = rgba(4, 4, []);
    a.fill(200);
    expect(lastInkRow(a, 4, 4)).toBe(-1);
  });
});

describe("helpers", () => {
  it("thumbPath", () => expect(thumbPath("pdf-import/1-2.jpg")).toBe("thumbs/pdf-import/1-2.jpg"));
  it("isAlreadyExists", () => {
    expect(isAlreadyExists({ statusCode: "409", message: "x" })).toBe(true);
    expect(isAlreadyExists({ message: "The resource already exists" })).toBe(true);
    expect(isAlreadyExists({ statusCode: 403, message: "new row violates row-level security policy" })).toBe(false);
    expect(isAlreadyExists(null)).toBe(false);
  });
  it("formatBytes", () => {
    expect(formatBytes(0)).toBe("0MB");
    expect(formatBytes(3_589_000_000)).toBe("3.3GB");
    expect(formatBytes(177_600_000)).toBe("169MB");
    expect(formatBytes(28_000)).toBe("27KB");
  });
  it("remainingText", () => {
    expect(remainingText(0)).toBe("곧 끝나요");
    expect(remainingText(3715)).toBe("약 25분");
    expect(remainingText(3715, 5)).toBe("약 13분");
    expect(remainingText(10, 5)).toBe("1분 안쪽");
  });
  it("chunks", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 3)).toEqual([]);
  });
});
