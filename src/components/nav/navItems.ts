import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard, Tractor, Users, Wrench, Sparkles, WandSparkles, Package, ListChecks, UserCog, User, Home, LibraryBig, Settings,
  MessageSquare, ClipboardList, BarChart3, Clock, Truck, Briefcase, Building2, MapPin, Landmark, Store,
  FileSignature, FileText, FolderLock, BookOpen, ShieldCheck, Wallet, Map, AlertTriangle, Receipt, ShoppingCart, Cog, Smartphone, IdCard, Plane, History, Megaphone, Gauge, PackageOpen, Recycle, Trash2, BookOpenText, Calculator, CalendarDays, Signpost, Banknote, Lock, CalendarClock, HandCoins,
} from "lucide-react";

export type NavItem = { title: string; url: string; icon: LucideIcon; badge?: number; /** 휴대폰 아래 탭·즐겨찾기 칸에 쓰는 짧은 이름 */ short?: string };
/** 메뉴 한 줄. 비슷한 화면은 한 줄로 묶고, 화면 위 제목 탭(HubTitle)으로 오간다. */
export type NavHub = { id: string; title: string; icon: LucideIcon; tabs: NavItem[] };
/** items는 묶음 안의 화면을 모두 펼친 목록 (즐겨찾기 고르기·검색에 쓴다) */
export type NavGroup = { id: string; label: string; hubs: NavHub[]; items: NavItem[] };

type Access = {
  isAdmin: boolean; hasPermission: (key: string) => boolean; unreadMessages: number; unseenUpdates?: number;
  /** 공급가·원가표를 볼 수 있는 계정인지 (price_book_viewers, 관리자라도 따로 지정) */
  priceBook?: boolean;
  /** 급여 명단에 있는 계정인지 (payroll_viewers, 관리자라도 따로 지정) */
  payroll?: boolean;
};

/**
 * 직원 메뉴. 하는 일 기준으로 묶고, 함께 보는 화면은 한 메뉴(hub)로 합친다.
 * 권한 없는 화면은 빠지고, 화면이 하나만 남은 메뉴는 그 화면 이름으로 보인다. 주소·권한은 화면마다 그대로다.
 */
export function staffNavGroups({ isAdmin, hasPermission: can, unreadMessages, unseenUpdates = 0, priceBook = false, payroll = false }: Access): NavGroup[] {
  const pick = (cond: boolean, item: NavItem) => (cond ? [item] : []);
  const hub = (id: string, title: string, icon: LucideIcon, ...tabs: NavItem[][]): NavHub[] => {
    const list = tabs.flat();
    if (list.length === 0) return [];
    if (list.length === 1) return [{ id, title: list[0].title, icon: list[0].icon, tabs: list }];
    return [{ id, title, icon, tabs: list }];
  };
  const one = (item: NavItem) => hub(item.url, item.title, item.icon, [item]);
  const group = (id: string, label: string, ...hubs: NavHub[][]): NavGroup => {
    const list = hubs.flat();
    return { id, label, hubs: list, items: list.flatMap((h) => h.tabs) };
  };

  const groups: NavGroup[] = [
    group("home", "홈",
      one({ title: "대시보드", url: "/", icon: LayoutDashboard, short: "홈" }),
      hub("guide", "업무 길잡이", Signpost,
        [{ title: "업무 길잡이", url: "/guide", icon: Signpost, short: "길잡이" }],
        [{ title: "순서대로 하기", url: "/flow", icon: ListChecks, short: "순서" }]),
      hub("ask", "물어보기", Sparkles,
        [{ title: "물어보기", url: "/chat", icon: Sparkles, short: "물어보기" }],
        pick(can("view_knowledge"), { title: "지식베이스", url: "/knowledge", icon: BookOpen, short: "지식" })),
      one({ title: "내 업무", url: "/workspace", icon: Briefcase }),
      hub("schedule", "달력·휴가", CalendarDays,
        [{ title: "회사 달력", url: "/calendar", icon: CalendarDays, short: "달력" }],
        [{ title: "다가오는 기한", url: "/due", icon: CalendarClock, short: "기한" }],
        [{ title: "내 휴가", url: "/leave", icon: Plane, short: "휴가" }],
        [{ title: "내 급여", url: "/my-pay", icon: HandCoins, short: "급여" }],
        [{ title: "내 서류", url: "/my-docs", icon: FileSignature, short: "내 서류" }]),
      one({ title: "사내 메신저", url: "/messenger", icon: MessageSquare, badge: unreadMessages, short: "메신저" }),
    ),
    group("field", "수리 · 현장",
      hub("board", "작업현황판", ClipboardList,
        pick(can("view_operations"), { title: "작업현황판", url: "/dashboard/operations", icon: ClipboardList, short: "작업현황" })),
      hub("onsite", "방문수리", Truck,
        pick(can("view_onsite"), { title: "방문수리", url: "/onsite-repairs", icon: Truck, short: "방문" }),
        pick(can("view_first_service"), { title: "50시간 A/S", url: "/first-service", icon: Gauge, short: "50시간" })),
      hub("repairs", "수리이력", Wrench,
        pick(can("view_repairs") || can("manage_repairs"), { title: "수리이력", url: "/repairs", icon: Wrench, short: "수리" }),
        pick(can("view_insurance"), { title: "보험수리", url: "/insurance-repairs", icon: ShieldCheck, short: "보험" })),
      hub("manuals", "정비 자료", LibraryBig,
        pick(can("view_error_codes"), { title: "에러코드", url: "/error-codes", icon: AlertTriangle, short: "에러코드" }),
        pick(can("view_repair_templates"), { title: "수리 템플릿", url: "/repair-templates", icon: ListChecks, short: "템플릿" })),
    ),
    group("customers", "고객 · 기계 · 부품",
      hub("customers", "고객관리", Users,
        pick(can("view_customers"), { title: "고객관리", url: "/customers", icon: Users, short: "고객" })),
      hub("machines", "기계관리", Tractor,
        pick(can("view_machines"), { title: "기계관리", url: "/machines", icon: Tractor, short: "기계" }),
        pick(can("view_machines"), { title: "중고기계", url: "/used-machines", icon: Recycle, short: "중고" }),
        pick(can("view_attachments"), { title: "작업기 관리", url: "/attachments", icon: Cog, short: "작업기" })),
      hub("parts", "부품관리", Package,
        pick(can("view_parts"), { title: "부품관리", url: "/parts", icon: Package, short: "부품" }),
        pick(can("view_part_sales"), { title: "부품 판매", url: "/part-sales", icon: ShoppingCart, short: "판매" }),
        pick(can("view_diagrams"), { title: "부품 도면", url: "/diagrams", icon: Map, short: "도면" })),
    ),
    group("money", "돈 · 경영",
      hub("receivables", "미수금 관리", Wallet,
        pick(can("view_receivables"), { title: "미수금 관리", url: "/receivables", icon: Wallet, short: "미수금" })),
      hub("quotes", "견적서 관리", FileText,
        pick(can("view_quotes"), { title: "견적서 관리", url: "/quotes", icon: FileText, short: "견적" }),
        pick(can("manage_quotes"), { title: "제품 카탈로그", url: "/quotes/products", icon: Store, short: "카탈로그" })),
      hub("purchases", "매입·지출", PackageOpen,
        pick(can("view_purchases") || can("manage_purchases"), { title: "매입 관리", url: "/purchases", icon: PackageOpen, short: "매입" }),
        pick(can("view_expenses"), { title: "지출 관리", url: "/expenses", icon: Receipt, short: "지출" }),
        pick(can("view_vendors"), { title: "업체관리", url: "/vendors", icon: Building2, short: "업체" })),
      hub("bank", "통장·자금", Banknote,
        pick(can("view_bank"), { title: "통장·자금", url: "/bank", icon: Banknote, short: "통장" })),
      hub("ai-books", "AI 경리", WandSparkles,
        pick(can("manage_bank") || can("manage_expenses") || can("manage_accounting"), { title: "AI 경리", url: "/ai-books", icon: WandSparkles, short: "AI 경리" })),
      hub("accounting", "세무·마감", Calculator,
        pick(can("view_accounting"), { title: "세무·마감", url: "/accounting", icon: Calculator, short: "세무" }),
        pick(can("view_accounting"), { title: "회계 장부", url: "/books", icon: BookOpenText, short: "회계" })),
      hub("stats", "실적·원가", BarChart3,
        pick(can("view_management"), { title: "경영 현황", url: "/management", icon: Gauge, short: "경영" }),
        pick(can("view_stats"), { title: "실적 현황", url: "/dashboard/stats", icon: BarChart3, short: "실적" }),
        pick(priceBook, { title: "공급가·원가표", url: "/price-book", icon: Lock, short: "원가표" })),
      hub("company", "회사 관리", Landmark,
        pick(isAdmin, { title: "인사관리", url: "/hr", icon: IdCard, short: "인사" }),
        [{ title: "문서함", url: "/documents", icon: FolderLock, short: "문서" }],
        pick(payroll, { title: "급여", url: "/payroll", icon: HandCoins, short: "급여대장" }),
        pick(can("view_overtime"), { title: "초과근무", url: "/dashboard/overtime", icon: Clock, short: "초과근무" }),
        pick(can("view_assets"), { title: "자산관리", url: "/assets", icon: Landmark, short: "자산" }),
        pick(isAdmin, { title: "사업자 관리", url: "/quotes/companies", icon: Building2, short: "사업자" })),
    ),
    group("tools", "도구 · 설정",
      hub("settings", "설정·소식", Settings,
        [{ title: "앱·알림 설정", url: "/app-settings", icon: Smartphone, short: "설정" }],
        [{ title: "업데이트 소식", url: "/updates", icon: Megaphone, badge: unseenUpdates, short: "소식" }],
        [{ title: "휴지통", url: "/trash", icon: Trash2, short: "휴지통" }]),
      hub("admin", "관리자", UserCog,
        pick(isAdmin, { title: "사용자 관리", url: "/users", icon: UserCog, short: "사용자" }),
        pick(isAdmin, { title: "변경 기록", url: "/audit", icon: History, short: "기록" }),
        pick(isAdmin, { title: "위치 이력", url: "/location-history", icon: MapPin, short: "위치" }),
        pick(isAdmin, { title: "AI 사용량", url: "/ai-usage", icon: Gauge, short: "AI 사용량" }),
        pick(isAdmin, { title: "개인정보 정리", url: "/privacy", icon: ShieldCheck, short: "개인정보" })),
    ),
  ];
  return groups.filter((g) => g.hubs.length > 0);
}

export const customerNavItems: NavItem[] = [
  { title: "홈", url: "/", icon: Home },
  { title: "마이페이지", url: "/my-page", icon: User },
];

/** 주소가 이 메뉴에 해당하는지 (상세 페이지 /machines/123 도 기계관리로 본다) */
export function isActivePath(pathname: string, url: string) {
  if (url === "/" || url === "/my-page") return pathname === url;
  return pathname === url || pathname.startsWith(url + "/");
}

export type NavPlace = { group: NavGroup; hub: NavHub; item: NavItem };

/** 지금 주소가 어느 메뉴·화면인지. 겹치는 주소(/quotes 와 /quotes/companies)는 더 긴 쪽으로 본다. */
export function navPlace(groups: NavGroup[], pathname: string): NavPlace | null {
  let best: NavPlace | null = null;
  for (const group of groups) for (const hub of group.hubs) for (const item of hub.tabs) {
    if (isActivePath(pathname, item.url) && (!best || item.url.length > best.item.url.length)) best = { group, hub, item };
  }
  return best;
}

/** 메뉴 줄 오른쪽에 흐리게 보일 함께 든 화면 이름 (메뉴 이름에 이미 있는 것은 빼고) */
export function hubHint(hub: NavHub): string {
  if (hub.tabs.length < 2) return "";
  const names = hub.tabs.map((t) => t.short ?? t.title).filter((s) => !hub.title.includes(s));
  return names.length > 2 ? `${names.slice(0, 2).join("·")} 외` : names.join("·");
}

export const hubBadge = (hub: NavHub) => hub.tabs.reduce((n, t) => n + (t.badge ?? 0), 0);
