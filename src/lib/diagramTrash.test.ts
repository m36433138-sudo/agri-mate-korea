import { describe, expect, it } from "vitest";
import { deletedAgo, filterTrash, storagePathsToRemove, trashDetail } from "./diagramTrash";

describe("trashDetail", () => {
  it("lists what comes back with the diagram", () => {
    expect(trashDetail({ hotspots: [1, 2, 3], inbound: [1], estimate_items: ["a"] })).toBe("부품 상자 3개 · 다른 도면 연결 1개 · 견적 1줄");
    expect(trashDetail({ hotspots: [], inbound: null, estimate_items: [] })).toBe("부품 상자 없음");
  });
});

describe("filterTrash", () => {
  const rows = [
    { title: "예취부 341", model_name: "YH7140", deleted_by_name: "김영일" },
    { title: "엔진 커버", model_name: "YT5113", deleted_by_name: "마성수" },
  ];
  it("matches title, model and who deleted it, ignoring spaces and case", () => {
    expect(filterTrash(rows, "yh 7140")).toHaveLength(1);
    expect(filterTrash(rows, "마성수")[0].title).toBe("엔진 커버");
    expect(filterTrash(rows, "예취")).toHaveLength(1);
    expect(filterTrash(rows, "  ")).toHaveLength(2);
  });
});

describe("storagePathsToRemove", () => {
  it("removes the image and its thumb, never bundled photos", () => {
    expect(storagePathsToRemove("123-abc.jpg")).toEqual(["123-abc.jpg", "thumbs/123-abc.jpg"]);
    expect(storagePathsToRemove("/diagram-photos/yr06/1.jpg")).toEqual([]);
    expect(storagePathsToRemove(null)).toEqual([]);
  });
});

describe("deletedAgo", () => {
  const now = new Date("2026-11-30T05:00:00Z"); // 한국 14:00
  it("counts days in Korean time", () => {
    expect(deletedAgo("2026-11-30T03:05:00Z", now)).toBe("오늘 12:05");
    expect(deletedAgo("2026-11-29T14:59:00Z", now)).toBe("어제"); // 한국 11/29 23:59
    expect(deletedAgo("2026-11-29T15:01:00Z", now)).toBe("오늘 00:01");
    expect(deletedAgo("2026-11-25T05:00:00Z", now)).toBe("5일 전");
    expect(deletedAgo("2026-10-02T05:00:00Z", now)).toBe("2026-10-02");
  });
});
