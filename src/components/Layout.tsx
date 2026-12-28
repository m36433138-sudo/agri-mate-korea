import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { useLiveLocationRunner } from "@/hooks/useMyAttendance";
import { AppSidebar } from "@/components/AppSidebar";
import GlobalSearch from "@/components/GlobalSearch";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BottomTabBar } from "@/components/nav/BottomTabBar";
import { navPlace, type NavItem, type NavPlace } from "@/components/nav/navItems";
import { HubTabsContext } from "@/components/page/HubTitle";
import { useStaffNav } from "@/components/nav/useNavFavorites";
import { favoriteTabs } from "@/lib/navFavorites";
import { useUserRole } from "@/hooks/useUserRole";
import { useLocation, Link } from "react-router-dom";
import { useEffect, useMemo, useRef } from "react";
import { ChevronRight, CircleHelp } from "lucide-react";
import { HelpAssistant } from "@/components/help/HelpAssistant";
import { GuideHost } from "@/components/guide/GuideHost";
import { FlowBackBar } from "@/components/flow/FlowBackBar";
import { openHelp } from "@/lib/helpContext";
import { useMessengerNotifications } from "@/hooks/useMessengerNotifications";
import { useReceivablesAlert } from "@/hooks/useReceivablesAlert";
import { listenNativeTaps } from "@/lib/nativePush";

/** 머리말 왼쪽: 지금 화면이 어느 메뉴에 있는지. 상세 화면에서는 목록으로 돌아가는 링크가 된다. 이름은 메뉴(navItems)에서 가져온다. */
function Breadcrumb({ place, path }: { place: NavPlace | null; path: string }) {
  if (!place) return null;
  const { group, hub, item } = place;
  const detail = path !== item.url;
  const head = hub.title !== item.title ? hub.title : group.label;
  return (
    <div className="hidden lg:flex items-center gap-1.5 text-[13px] min-w-0 whitespace-nowrap text-muted-foreground">
      {detail ? (
        <>
          <Link to={item.url} className="-mx-1.5 truncate rounded-lg px-1.5 py-1 hover:bg-muted hover:text-foreground">{item.title}</Link>
          <ChevronRight className="h-3 w-3 shrink-0 opacity-50" />
          <span className="font-semibold text-foreground/90">상세</span>
        </>
      ) : (
        <>
          <span className="truncate">{head}</span>
          <ChevronRight className="h-3 w-3 shrink-0 opacity-50" />
          <span className="font-semibold text-foreground/90 truncate">{item.title}</span>
        </>
      )}
    </div>
  );
}

/** 메뉴를 누를 때마다 위쪽에 진행 막대가 지나가고 새 화면이 아래에서 올라오게 해 페이지가 바뀐 걸 바로 알 수 있게 한다 */
function RouteProgress({ path }: { path: string }) {
  return <div key={path} className="route-progress" aria-hidden />;
}

export default function Layout({ children }: { children: React.ReactNode }) {
  useMessengerNotifications();
  useReceivablesAlert();
  useLiveLocationRunner();
  // 안드로이드 앱: 알림을 누르면 그 화면으로
  useEffect(() => { listenNativeTaps(); }, []);
  const { isCustomer } = useUserRole();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const { groups, favorites } = useStaffNav();
  const path = location.pathname;
  const place = useMemo(() => navPlace(groups, path), [groups, path]);
  // 휴대폰 아래쪽 탭: 홈 + 내 즐겨찾기 앞의 4개 (즐겨찾기는 메뉴 맨 위 「고르기」에서 바꾼다)
  const tabs: NavItem[] = useMemo(() => (isCustomer ? [] : favoriteTabs(favorites, groups.flatMap((g) => g.items).find((it) => it.url === "/"))), [groups, favorites, isCustomer]);
  // 한 메뉴로 묶인 화면들은 제목 자리에 탭으로 (상세 화면에서는 제목만)
  const hubTabs = useMemo(() => (place && place.hub.tabs.length > 1 && place.item.url === path ? { title: place.hub.title, tabs: place.hub.tabs, active: path } : null), [place, path]);
  // 같은 메뉴 안에서 탭만 바꿀 때는 화면이 통째로 올라오지 않고 살짝 바뀐다
  const lastHub = useRef<string | null>(null);
  const sameHub = !!hubTabs && lastHub.current === place?.hub.id;
  useEffect(() => { lastHub.current = hubTabs ? place?.hub.id ?? null : null; }, [hubTabs, place]);
  useEffect(() => { document.title = place && place.item.url !== "/" ? `${place.item.title} · CSGM` : "CSGM"; }, [place]);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [location.pathname]);
  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full bg-background">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          {/* 헤더 */}
          <header className="flex items-center px-3 sm:px-5 gap-2 sm:gap-3 sticky top-0 z-30 glass-header relative" style={{ height: "calc(56px + var(--sat))", paddingTop: "var(--sat)" }}>
            <RouteProgress path={location.pathname} />
            {/* 휴대폰은 아래 탭의 「전체 메뉴」로 연다 (탭이 없는 고객 화면은 여기서) */}
            <SidebarTrigger className={`shrink-0 ${tabs.length ? "hidden md:inline-flex" : ""}`} />
            <div className="w-px h-5 bg-border shrink-0 hidden md:block" />
            <Link to="/" className="md:hidden shrink-0 w-9 h-9 rounded-lg bg-white border border-border/60 flex items-center justify-center" aria-label="대시보드">
              <img src="/brand/gwangmun-mark-96.png" alt="광문" width={43} height={24} className="h-6 w-auto" />
            </Link>
            <Breadcrumb place={place} path={path} />
            <div className="flex-1 hidden sm:block" />
            <GlobalSearch />
            {!isCustomer && (
              <button type="button" onClick={() => openHelp()} aria-label="도우미에게 묻기" title="잘 안 되는 게 있으면 물어보세요"
                className="shrink-0 h-9 rounded-lg px-2 md:px-3 flex items-center gap-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                <CircleHelp className="h-5 w-5" /><span className="hidden md:inline">도우미</span>
              </button>
            )}
            <ThemeToggle />
          </header>

          {/* 메인 콘텐츠 */}
          <main ref={mainRef} className="flex-1 overflow-auto">
            <div
              key={location.pathname}
              className={`max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 ${sameHub ? "page-swap" : "page-enter"} ${tabs.length ? "pb-24 md:pb-8" : ""}`}
            >
              {!isCustomer && <FlowBackBar />}
              <HubTabsContext.Provider value={hubTabs}>{children}</HubTabsContext.Provider>
            </div>
          </main>
          {tabs.length > 0 && <BottomTabBar items={tabs} activeUrl={place?.item.url} />}
          <HelpAssistant />
          {!isCustomer && <GuideHost />}
        </div>
      </div>
    </SidebarProvider>
  );
}
