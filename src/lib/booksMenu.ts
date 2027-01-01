/**
 * 회계 장부(/books)의 전체메뉴: 왼쪽 묶음, 오른쪽 메뉴 목록, 메뉴 찾기, 마이메뉴(별표, 이 기기에 기억), 열어 둔 화면 줄.
 * 장부 메뉴는 BOOKS_SECTIONS 그대로이고, 세무·마감·통장·급여의 화면은 「다른 화면」으로 함께 찾아간다 (그 화면을 볼 수 있을 때만).
 * 화면 그리기는 src/components/ledger/frame/BookMenu.tsx, 여기는 규칙만 (시험: booksMenu.test.ts)
 */
import { ACCOUNTING_SECTIONS, BANK_SECTIONS, BOOKS_SECTIONS, PAYROLL_SECTIONS, type SectionGroup } from "./sectionTabs";

export type BookMenuItem = {
  /** 장부 화면은 ?tab= 값(entry, trial …), 다른 화면은 「/accounting?tab=close」 같은 주소 */
  id: string;
  label: string;
  /** 묶음 이름 (찾기 결과와 마이메뉴에서 작은 글로) */
  group: string;
  /** 가는 주소. 장부 화면은 조회 조건을 지닌 채 가도록 화면이 pick.link(id) 를 쓴다 */
  to: string;
  /** /books 밖의 화면 */
  out?: boolean;
  /** 찾을 때 같이 보는 말 */
  also?: string;
};
export type BookMenuGroup = { id: string; label: string; items: BookMenuItem[]; out?: boolean };
/** 볼 수 있는 다른 화면 */
export type BookMenuCan = { accounting?: boolean; bank?: boolean; payroll?: boolean };

/** 제목 띠 아래의 한 줄 설명: 회계 말 옆의 쉬운 풀이 */
export const BOOK_SUBS: Record<string, string> = {
  entry: "전산이 만들지 않는 전표를 직접 쳐요", trade: "세금계산서처럼 부가세가 붙는 거래를 적어요", approve: "올라온 전표를 보고 승인하거나 돌려보내요", slips: "전표를 종이 양식으로 뽑아요",
  journal: "모든 전표를 날짜 차례로 봐요", day: "하루나 한 달 동안 계정마다 얼마가 움직였는지 봐요", general: "계정 하나가 달마다, 날마다 얼마씩 움직였는지 봐요", cash: "현금이 들고 난 것과 남은 돈을 봐요",
  account: "계정 하나에 들고 난 돈과 잔액을 줄마다 봐요", partner: "거래처마다 외상과 갚은 돈, 남은 잔액을 봐요", tradebook: "부가세가 붙은 매입과 매출을 유형별로 봐요",
  closing: "기말에 정리할 것을 적어 결산 전표를 만들어요", trial: "모든 계정의 합계와 잔액이 맞는지 봐요", bs: "그날 가진 것과 갚을 것을 봐요", is: "한 해 동안 번 돈과 쓴 돈을 정해진 양식으로 봐요", period: "달이나 분기마다 손익을 나란히 봐요",
  vatform: "부가세 신고서 칸마다 예상 금액을 봐요. 신고는 세무사나 홈택스에서 해요", taxsum: "거래처마다 세금계산서 장수와 금액을 봐요", cardsum: "카드와 현금영수증으로 산 것을 봐요", nodeduct: "공제받지 못하는 매입세액을 사유별로 봐요",
  fund: "오늘 통장과 현금이 얼마 들고 났는지 한 장으로 봐요", plan: "앞으로 들어올 돈과 나갈 돈을 날짜별로 봐요. 예상이에요", deposits: "예금, 적금, 대출, 어음이 얼마 남았는지 봐요",
  opening: "세무사가 준 시산표의 잔액을 넣어요. 나중에 채워도 돼요", popening: "거래처마다 넘어온 외상 잔액을 넣어요", partners: "거래처에 번호를 매겨요", chart: "계정 번호와 이름을 보고 우리 계정을 더해요",
};

const fromSections = (groups: SectionGroup[], url: string, label: string): BookMenuItem[] =>
  groups.flatMap((g) => g.tabs.map((t) => ({ id: `${url}?tab=${t.value}`, label: t.label, group: label, to: `${url}?tab=${t.value}`, out: true, also: [g.label, t.also].filter(Boolean).join(" ") })));

/** 전체메뉴의 묶음과 메뉴. 장부 묶음은 BOOKS_SECTIONS 차례 그대로, 그 뒤에 볼 수 있는 다른 화면 */
export function booksMenu(can: BookMenuCan = {}): BookMenuGroup[] {
  const own: BookMenuGroup[] = BOOKS_SECTIONS.map((g) => ({ id: g.id, label: g.label, items: g.tabs.map((t) => ({ id: t.value, label: t.label, group: g.label, to: `/books?tab=${t.value}`, also: t.also })) }));
  const out: BookMenuGroup[] = [
    ...(can.accounting ? [{ id: "out-accounting", label: "세무·마감", out: true, items: fromSections(ACCOUNTING_SECTIONS, "/accounting", "세무·마감") }] : []),
    ...(can.bank ? [{ id: "out-bank", label: "통장·자금", out: true, items: fromSections(BANK_SECTIONS, "/bank", "통장·자금") }] : []),
    ...(can.payroll ? [{ id: "out-payroll", label: "급여", out: true, items: fromSections(PAYROLL_SECTIONS, "/payroll", "급여") }] : []),
  ];
  return [...own, ...out];
}
export const menuItems = (groups: BookMenuGroup[]) => groups.flatMap((g) => g.items);
export const menuItem = (groups: BookMenuGroup[], id: string) => menuItems(groups).find((i) => i.id === id);
/** 장부 화면의 이름 (제목 띠, 열어 둔 화면 줄) */
export const tabLabel = (tab: string) => BOOKS_SECTIONS.flatMap((g) => g.tabs).find((t) => t.value === tab)?.label ?? tab;
export const tabGroup = (tab: string) => BOOKS_SECTIONS.find((g) => g.tabs.some((t) => t.value === tab))?.label ?? "";

const norm = (s: string) => s.toLowerCase().replace(/[\s·.\-/()]+/g, "");
/** 메뉴 찾기: 이름이 그 말로 시작하는 것, 이름에 든 것, 다른 말에 든 것 차례. 빈 말이면 빈 목록 */
export function findMenu(groups: BookMenuGroup[], query: string, max = 12): BookMenuItem[] {
  const q = norm(query);
  if (!q) return [];
  const rank = (i: BookMenuItem) => { const l = norm(i.label); return l.startsWith(q) ? 0 : l.includes(q) ? 1 : norm(`${i.group} ${i.also ?? ""}`).includes(q) ? 2 : 9; };
  return menuItems(groups).map((i, n) => ({ i, n, r: rank(i) })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r || a.n - b.n).slice(0, max).map((x) => x.i);
}

// ───────── 마이메뉴 (별표한 메뉴, 이 기기의 localStorage) ─────────
export const MY_MENU_KEY = "books.mymenu";
/** 아직 고르지 않은 사람의 마이메뉴: 가장 자주 여는 화면 */
export const MY_MENU_FIRST = ["entry", "trade", "account", "partner", "trial", "fund"];
/** 저장된 글 → 메뉴 id 목록. 없거나 깨졌으면 기본 */
export function readMyMenu(raw: string | null | undefined): string[] {
  if (!raw) return MY_MENU_FIRST;
  try { const v: unknown = JSON.parse(raw); return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : MY_MENU_FIRST; } catch { return MY_MENU_FIRST; }
}
/** 별표 켜고 끄기 (켜면 맨 뒤에) */
export const toggleMyMenu = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
/** 마이메뉴에서 지금 볼 수 있는 것만, 고른 차례대로 */
export const myMenuItems = (groups: BookMenuGroup[], list: string[]) => list.map((id) => menuItem(groups, id)).filter((i): i is BookMenuItem => !!i);

// ───────── 열어 둔 화면 줄 (이 창의 sessionStorage, 장부 화면만) ─────────
export const OPEN_TABS_KEY = "books.open";
export const OPEN_TABS_MAX = 8;
const isTab = (v: string) => BOOKS_SECTIONS.some((g) => g.tabs.some((t) => t.value === v));
export function readOpenTabs(raw: string | null | undefined): string[] {
  try { const v: unknown = JSON.parse(raw ?? "[]"); return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && isTab(x)))].slice(0, OPEN_TABS_MAX) : []; } catch { return []; }
}
/** 화면을 열었다: 이미 있으면 자리 그대로, 없으면 맨 뒤에. 넘치면 지금 화면이 아닌 가장 오래된 것부터 닫는다 */
export function openTab(list: string[], tab: string): string[] {
  if (!isTab(tab) || list.includes(tab)) return list;
  const next = [...list, tab];
  return next.length > OPEN_TABS_MAX ? next.slice(next.length - OPEN_TABS_MAX) : next;
}
/** 이름표의 × : 닫고, 닫은 것이 지금 화면이면 옆(오른쪽, 없으면 왼쪽) 화면으로. 마지막 하나는 닫지 않는다 */
export function closeTab(list: string[], tab: string, current: string): { list: string[]; go: string | null } {
  const at = list.indexOf(tab);
  if (at < 0 || list.length <= 1) return { list, go: null };
  const next = list.filter((x) => x !== tab);
  return { list: next, go: tab === current ? next[Math.min(at, next.length - 1)] : null };
}
