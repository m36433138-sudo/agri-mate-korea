import { describe, expect, it } from "vitest";
import { BOOK_SUBS, MY_MENU_FIRST, OPEN_TABS_MAX, booksMenu, closeTab, findMenu, menuItems, myMenuItems, openTab, readMyMenu, readOpenTabs, tabGroup, tabLabel, toggleMyMenu } from "./booksMenu";
import { BOOKS_SECTIONS, validTab } from "./sectionTabs";

const tabs = BOOKS_SECTIONS.flatMap((g) => g.tabs.map((t) => t.value));

describe("회계 장부 메뉴", () => {
  it("있던 ?tab= 값은 그대로이고 새 화면이 더해졌다. 값은 겹치지 않는다", () => {
    for (const old of ["entry", "approve", "account", "partner", "day", "trial", "bs", "is", "opening", "chart"]) expect(tabs).toContain(old);
    expect(new Set(tabs).size).toBe(tabs.length);
    expect(tabs).toHaveLength(27);
    expect(validTab(BOOKS_SECTIONS, null)).toBe("entry");
    expect(BOOKS_SECTIONS.map((g) => g.label)).toEqual(["전표", "주요장부", "결산", "부가세", "자금", "기초정보"]);
  });
  it("화면마다 한 줄 설명이 있다", () => {
    for (const t of tabs) expect(BOOK_SUBS[t], t).toBeTruthy();
    expect(Object.keys(BOOK_SUBS).sort()).toEqual([...tabs].sort());
  });
  it("전체메뉴: 장부 묶음 뒤에 볼 수 있는 다른 화면만 붙는다", () => {
    expect(booksMenu().map((g) => g.label)).toEqual(["전표", "주요장부", "결산", "부가세", "자금", "기초정보"]);
    const all = booksMenu({ accounting: true, bank: true, payroll: true });
    expect(all.slice(6).map((g) => g.label)).toEqual(["세무·마감", "통장·자금", "급여"]);
    expect(all.slice(6).every((g) => g.out && g.items.every((i) => i.out && i.to.startsWith("/") && !i.to.startsWith("/books")))).toBe(true);
    expect(booksMenu({ bank: true }).slice(6).map((g) => g.label)).toEqual(["통장·자금"]);
    const ids = menuItems(all).map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(tabLabel("trial")).toBe("합계잔액시산표");
    expect(tabGroup("trial")).toBe("결산");
  });
  it("메뉴 찾기: 이름 앞부분, 이름 속, 다른 말 차례. 띄어쓰기는 보지 않는다", () => {
    const g = booksMenu({ accounting: true, bank: true });
    expect(findMenu(g, "")).toEqual([]);
    expect(findMenu(g, "시산")[0].id).toBe("trial");
    expect(findMenu(g, "일반 전표")[0].id).toBe("entry");
    expect(findMenu(g, "대차대조표").map((i) => i.id)).toEqual(["bs"]);
    expect(findMenu(g, "원장").map((i) => i.id)).toEqual(["general", "account", "partner"]);
    expect(findMenu(g, "월마감")[0].to).toBe("/accounting?tab=close");
    expect(findMenu(booksMenu(), "월마감")).toEqual([]);
    expect(findMenu(g, "없는말")).toEqual([]);
  });
  it("마이메뉴: 고른 적이 없으면 기본, 별을 켜면 뒤에 붙고 끄면 빠진다. 못 보는 메뉴는 보이지 않는다", () => {
    expect(readMyMenu(null)).toEqual(MY_MENU_FIRST);
    expect(readMyMenu("깨진 글")).toEqual(MY_MENU_FIRST);
    expect(readMyMenu("[]")).toEqual([]);
    expect(readMyMenu('["trial","trial",3,"bs"]')).toEqual(["trial", "bs"]);
    expect(toggleMyMenu(["trial"], "bs")).toEqual(["trial", "bs"]);
    expect(toggleMyMenu(["trial", "bs"], "trial")).toEqual(["bs"]);
    expect(myMenuItems(booksMenu(), ["/bank?tab=tx", "bs", "없음"]).map((i) => i.label)).toEqual(["재무상태표"]);
    expect(myMenuItems(booksMenu({ bank: true }), ["/bank?tab=tx", "bs"]).map((i) => i.label)).toEqual(["거래 내역", "재무상태표"]);
  });
  it("열어 둔 화면: 연 차례대로 쌓이고, 넘치면 오래된 것부터 닫힌다", () => {
    expect(readOpenTabs('["entry","없는탭","trial","entry"]')).toEqual(["entry", "trial"]);
    expect(readOpenTabs("깨진 글")).toEqual([]);
    expect(openTab(["entry"], "trial")).toEqual(["entry", "trial"]);
    expect(openTab(["entry", "trial"], "entry")).toEqual(["entry", "trial"]);
    expect(openTab(["entry"], "없는탭")).toEqual(["entry"]);
    const many = tabs.slice(0, OPEN_TABS_MAX);
    expect(openTab(many, tabs[OPEN_TABS_MAX])).toEqual([...many.slice(1), tabs[OPEN_TABS_MAX]]);
  });
  it("이름표 닫기: 지금 화면을 닫으면 옆 화면으로, 다른 화면은 그냥 닫는다. 마지막 하나는 남는다", () => {
    expect(closeTab(["entry", "trial", "bs"], "trial", "trial")).toEqual({ list: ["entry", "bs"], go: "bs" });
    expect(closeTab(["entry", "trial", "bs"], "bs", "bs")).toEqual({ list: ["entry", "trial"], go: "trial" });
    expect(closeTab(["entry", "trial", "bs"], "entry", "bs")).toEqual({ list: ["trial", "bs"], go: null });
    expect(closeTab(["entry"], "entry", "entry")).toEqual({ list: ["entry"], go: null });
  });
});
