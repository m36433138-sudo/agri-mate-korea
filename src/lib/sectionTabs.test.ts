import { describe, expect, it } from "vitest";
import { staffNavGroups } from "@/components/nav/navItems";
import * as T from "./sectionTabs";

const all = [T.PART_SECTIONS, T.PURCHASE_SECTIONS, T.RECEIVABLE_SECTIONS, T.HR_SECTIONS, T.BANK_SECTIONS, T.ACCOUNTING_SECTIONS, T.BOOKS_SECTIONS, T.ASSET_SECTIONS, T.USER_SECTIONS, T.WORK_SECTIONS];

describe("구역 탭 목록", () => {
  it("한 화면 안에서 탭 값이 겹치지 않는다 (주소 ?tab= 으로 쓰인다)", () => {
    for (const g of all) {
      const v = g.flatMap((x) => x.tabs.map((t) => t.value));
      expect(new Set(v).size).toBe(v.length);
      expect(g.every((x) => x.tabs.length > 0)).toBe(true);
    }
  });
  it("예전 부품관리 주소가 모두 그대로 열린다", () => {
    for (const t of ["inventory", "lookup", "receiving", "holds", "transfer", "codes", "procurement", "compare", "lowstock", "adjustment", "price"]) {
      expect(T.validTab(T.PART_SECTIONS, t)).toBe(t);
    }
  });
  it("모르는 값이나 빈 값이면 첫 탭", () => {
    expect(T.validTab(T.BANK_SECTIONS, "xx")).toBe("out");
    expect(T.validTab(T.PART_SECTIONS, null)).toBe("inventory");
  });
  it("권한이 없는 탭은 빠지고, 빈 갈래도 빠진다", () => {
    const g = T.withoutTabs(T.PURCHASE_SECTIONS, ["settle"]);
    expect(g.some((x) => x.tabs.some((t) => t.value === "settle"))).toBe(false);
    expect(g).toHaveLength(T.PURCHASE_SECTIONS.length - 1);
    expect(T.validTab(g, "settle")).toBe("list");
  });
  it("탭이 어느 갈래인지 찾는다", () => {
    expect(T.sectionOf(T.PART_SECTIONS, "holds").tabs.map((t) => t.value)).toContain("receiving");
  });
});

describe("메뉴 찾기", () => {
  const groups = staffNavGroups({ isAdmin: true, hasPermission: () => true, unreadMessages: 0 });
  const find = (q: string) => T.searchMenus(T.menuTargets(groups, true), q).map((t) => t.link);
  it("화면 안 탭 이름으로도 찾는다", () => {
    expect(find("부족")).toContain("/parts?tab=lowstock");
    expect(find("대출")).toContain("/bank?tab=loan");
    expect(find("월마감")).toContain("/accounting?tab=close");
  });
  it("띄어쓰기가 달라도 찾고, 빈 글자는 아무것도 안 나온다", () => {
    expect(find("부품판매")).toContain("/part-sales");
    expect(find(" ")).toEqual([]);
  });
  it("정산서 권한이 없으면 얀마 정산은 안 나온다", () => {
    expect(T.searchMenus(T.menuTargets(groups, false), "정산").some((t) => t.link.includes("settle"))).toBe(false);
  });
});
