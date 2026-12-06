import { describe, expect, it } from "vitest";
import { defaultFavorites, favoriteTabs, FAVORITES_MAX, moveFavorite, resolveFavorites, sameList, toggleFavorite } from "./navFavorites";

const all = [
  { url: "/", title: "대시보드" },
  { url: "/workspace", title: "내 업무" },
  { url: "/dashboard/operations", title: "작업현황판" },
  { url: "/repairs", title: "수리이력" },
  { url: "/error-codes", title: "에러코드 기록" },
  { url: "/customers", title: "고객관리" },
];

describe("navFavorites", () => {
  it("gives the technician team its five menus", () => {
    expect(defaultFavorites("기사팀", false)).toEqual(["/workspace", "/dashboard/operations", "/diagrams", "/repairs", "/error-codes"]);
    expect(defaultFavorites(" 사무 팀", false)[0]).toBe("/workspace");
    expect(defaultFavorites(null, true)).toContain("/purchases");
  });

  it("drops menus the person cannot open and keeps the saved order", () => {
    const fav = resolveFavorites(null, all, defaultFavorites("기사팀", false));
    expect(fav.map((f) => f.url)).toEqual(["/workspace", "/dashboard/operations", "/repairs", "/error-codes"]);
    const saved = resolveFavorites(["/customers", "/repairs", "/customers", "/nope"], all, []);
    expect(saved.map((f) => f.url)).toEqual(["/customers", "/repairs"]);
  });

  it("uses the saved list even when it is empty", () => {
    expect(resolveFavorites([], all, ["/repairs"])).toEqual([]);
  });

  it("puts home first in the phone tabs and at most four favorites after it", () => {
    const fav = resolveFavorites(["/", "/workspace", "/dashboard/operations", "/repairs", "/error-codes", "/customers"], all, []);
    const tabs = favoriteTabs(fav, all[0]);
    expect(tabs.map((t) => t.url)).toEqual(["/", "/workspace", "/dashboard/operations", "/repairs", "/error-codes"]);
  });

  it("toggles and reorders", () => {
    expect(toggleFavorite(["/a"], "/b")).toEqual(["/a", "/b"]);
    expect(toggleFavorite(["/a", "/b"], "/a")).toEqual(["/b"]);
    const full = Array.from({ length: FAVORITES_MAX }, (_, i) => `/${i}`);
    expect(toggleFavorite(full, "/x")).toBe(full);
    expect(moveFavorite(["/a", "/b", "/c"], 2, -1)).toEqual(["/a", "/c", "/b"]);
    expect(moveFavorite(["/a", "/b"], 0, -1)).toEqual(["/a", "/b"]);
    expect(sameList(["/a"], ["/a"])).toBe(true);
    expect(sameList(["/a"], ["/b"])).toBe(false);
  });
});
