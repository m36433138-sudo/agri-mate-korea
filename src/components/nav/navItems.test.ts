import { describe, expect, it } from "vitest";
import { hubHint, navPlace, staffNavGroups } from "./navItems";

const admin = staffNavGroups({ isAdmin: true, hasPermission: () => true, unreadMessages: 3 });
const only = (...keys: string[]) => staffNavGroups({ isAdmin: false, hasPermission: (k: string) => keys.includes(k), unreadMessages: 0 });

describe("메뉴 묶음", () => {
  it("같은 주소가 두 번 나오지 않고, 줄 수는 화면 수보다 훨씬 적다", () => {
    const urls = admin.flatMap((g) => g.items).map((i) => i.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(admin.flatMap((g) => g.hubs).length).toBeLessThanOrEqual(22);
    expect(urls.length).toBeGreaterThan(35);
  });
  it("볼 수 있는 화면이 하나뿐이면 묶음 이름 대신 그 화면 이름이 나온다", () => {
    const hubs = only("view_part_sales", "view_stats").flatMap((g) => g.hubs);
    expect(hubs.find((h) => h.tabs[0].url === "/part-sales")?.title).toBe("부품 판매");
    expect(hubs.find((h) => h.tabs[0].url === "/dashboard/stats")?.title).toBe("실적 현황");
  });
  it("원가표는 지정한 계정에게만 보인다 (관리자라도)", () => {
    expect(admin.flatMap((g) => g.items).some((i) => i.url === "/price-book")).toBe(false);
    const viewer = staffNavGroups({ isAdmin: true, hasPermission: () => true, unreadMessages: 0, priceBook: true });
    expect(viewer.flatMap((g) => g.items).some((i) => i.url === "/price-book")).toBe(true);
  });
  it("상세 화면도 제 메뉴를 찾고, 겹치는 주소는 긴 쪽으로 간다", () => {
    expect(navPlace(admin, "/machines/abc")?.item.url).toBe("/machines");
    expect(navPlace(admin, "/quotes/new")?.item.url).toBe("/quotes");
    expect(navPlace(admin, "/quotes/companies")?.hub.title).toBe("회사 관리");
    expect(navPlace(admin, "/quotes/products")?.item.title).toBe("제품 카탈로그");
    expect(navPlace(admin, "/")?.item.url).toBe("/");
    expect(navPlace(admin, "/no-such")).toBeNull();
  });
  it("줄 오른쪽 안내는 메뉴 이름에 없는 화면만 두 개까지", () => {
    const hub = (t: string) => admin.flatMap((g) => g.hubs).find((h) => h.title === t)!;
    expect(hubHint(hub("방문수리"))).toBe("50시간");
    expect(hubHint(hub("정비 자료"))).toBe("에러코드·템플릿 외");
    expect(hubHint(hub("고객관리"))).toBe("");
  });
});
