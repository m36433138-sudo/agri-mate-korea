import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard, Tractor, Users, Wrench, Sparkles, Package, ListChecks, UserCog, User, Home,
  MessageSquare, ClipboardList, BarChart3, Clock, Truck, Briefcase, Building2, MapPin, Landmark,
  FileText, BookOpen, ShieldCheck, Wallet, Map, AlertTriangle, Receipt, ShoppingCart, Cog, Smartphone, IdCard, Plane, History, Megaphone, Gauge, PackageOpen, Recycle, Trash2, Calculator, CalendarDays, Banknote, Lock,
} from "lucide-react";

export type NavItem = { title: string; url: string; icon: LucideIcon; badge?: number; /** 휴대폰 아래 탭에 쓰는 짧은 이름 */ short?: string };
export type NavGroup = { id: string; label: string; items: NavItem[] };

type Access = {
  isAdmin: boolean; hasPermission: (key: string) => boolean; unreadMessages: number; unseenUpdates?: number;
  /** 공급가·원가표를 볼 수 있는 계정인지 (price_book_viewers, 관리자라도 따로 지정) */
  priceBook?: boolean;
};

/** 직원 메뉴. 하는 일 기준으로 묶어 긴 목록 대신 접히는 묶음으로 보여 준다. 권한 없는 메뉴는 빠진다. */
export function staffNavGroups({ isAdmin, hasPermission: can, unreadMessages, unseenUpdates = 0, priceBook = false }: Access): NavGroup[] {
  const pick = (cond: boolean, item: NavItem) => (cond ? [item] : []);
  const groups: NavGroup[] = [
    {
      id: "home",
      label: "홈",
      items: [
        { title: "대시보드", url: "/", icon: LayoutDashboard, short: "홈" },
        { title: "내 업무", url: "/workspace", icon: Briefcase },
        { title: "내 휴가", url: "/leave", icon: Plane },
        { title: "회사 달력", url: "/calendar", icon: CalendarDays, short: "달력" },
        { title: "사내 메신저", url: "/messenger", icon: MessageSquare, badge: unreadMessages, short: "메신저" },
      ],
    },
    {
      id: "field",
      label: "수리 · 현장",
      items: [
        ...pick(can("view_operations"), { title: "작업현황판", url: "/dashboard/operations", icon: ClipboardList, short: "작업현황" }),
        ...pick(can("view_onsite"), { title: "방문수리", url: "/onsite-repairs", icon: Truck, short: "방문" }),
        ...pick(can("view_first_service"), { title: "50시간 A/S", url: "/first-service", icon: Gauge }),
        ...pick(can("view_repairs") || can("manage_repairs"), { title: "수리이력", url: "/repairs", icon: Wrench, short: "수리" }),
        ...pick(can("view_insurance"), { title: "보험수리", url: "/insurance-repairs", icon: ShieldCheck, short: "보험" }),
        ...pick(can("view_error_codes"), { title: "에러코드 기록", url: "/error-codes", icon: AlertTriangle, short: "에러코드" }),
        ...pick(can("view_repair_templates"), { title: "수리 템플릿", url: "/repair-templates", icon: ListChecks, short: "템플릿" }),
      ],
    },
    {
      id: "customers",
      label: "고객 · 기계",
      items: [
        ...pick(can("view_customers"), { title: "고객관리", url: "/customers", icon: Users, short: "고객" }),
        ...pick(can("view_machines"), { title: "기계관리", url: "/machines", icon: Tractor, short: "기계" }),
        ...pick(can("view_machines"), { title: "중고기계", url: "/used-machines", icon: Recycle, short: "중고" }),
        ...pick(can("view_attachments"), { title: "작업기 관리", url: "/attachments", icon: Cog, short: "작업기" }),
      ],
    },
    {
      id: "parts",
      label: "부품",
      items: [
        ...pick(can("view_parts"), { title: "부품관리", url: "/parts", icon: Package, short: "부품" }),
        ...pick(can("view_part_sales"), { title: "부품 판매", url: "/part-sales", icon: ShoppingCart, short: "판매" }),
        ...pick(can("view_diagrams"), { title: "부품 도면", url: "/diagrams", icon: Map, short: "도면" }),
      ],
    },
    {
      id: "money",
      label: "돈 · 경영",
      items: [
        ...pick(can("view_receivables"), { title: "미수금 관리", url: "/receivables", icon: Wallet, short: "미수금" }),
        ...pick(can("view_bank"), { title: "통장·자금", url: "/bank", icon: Banknote, short: "통장" }),
        ...pick(can("view_quotes"), { title: "견적서 관리", url: "/quotes", icon: FileText, short: "견적" }),
        ...pick(can("view_purchases") || can("manage_purchases"), { title: "매입 관리", url: "/purchases", icon: PackageOpen, short: "매입" }),
        ...pick(can("view_expenses"), { title: "지출 관리", url: "/expenses", icon: Receipt, short: "지출" }),
        ...pick(can("view_stats"), { title: "실적 현황", url: "/dashboard/stats", icon: BarChart3, short: "실적" }),
        ...pick(can("view_accounting"), { title: "세무·마감", url: "/accounting", icon: Calculator, short: "세무" }),
        ...pick(priceBook, { title: "공급가·원가표", url: "/price-book", icon: Lock, short: "원가표" }),
        ...pick(isAdmin, { title: "인사관리", url: "/hr", icon: IdCard }),
        ...pick(can("view_overtime"), { title: "초과근무 현황", url: "/dashboard/overtime", icon: Clock, short: "초과근무" }),
        ...pick(can("view_vendors"), { title: "업체관리", url: "/vendors", icon: Building2, short: "업체" }),
        ...pick(can("view_assets"), { title: "자산관리", url: "/assets", icon: Landmark, short: "자산" }),
      ],
    },
    {
      id: "tools",
      label: "도구 · 설정",
      items: [
        { title: "AI 어시스턴트", url: "/chat", icon: Sparkles, short: "AI" },
        { title: "업데이트 소식", url: "/updates", icon: Megaphone, badge: unseenUpdates, short: "소식" },
        { title: "앱·알림 설정", url: "/app-settings", icon: Smartphone, short: "설정" },
        { title: "휴지통", url: "/trash", icon: Trash2, short: "휴지통" },
        ...pick(can("view_knowledge"), { title: "지식베이스", url: "/knowledge", icon: BookOpen }),
        ...pick(isAdmin, { title: "위치 이력", url: "/location-history", icon: MapPin }),
        ...pick(isAdmin, { title: "변경 기록", url: "/audit", icon: History }),
        ...pick(isAdmin, { title: "AI 사용량", url: "/ai-usage", icon: Gauge }),
        ...pick(isAdmin, { title: "사용자 관리", url: "/users", icon: UserCog }),
      ],
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

export const customerNavItems: NavItem[] = [
  { title: "홈", url: "/", icon: Home },
  { title: "마이페이지", url: "/my-page", icon: User },
  { title: "AI 정비 상담", url: "/chat", icon: MessageSquare },
];

/** 주소가 이 메뉴에 해당하는지 (상세 페이지 /machines/123 도 기계관리로 본다) */
export function isActivePath(pathname: string, url: string) {
  if (url === "/" || url === "/my-page") return pathname === url;
  return pathname === url || pathname.startsWith(url + "/");
}
