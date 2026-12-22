import { useEffect, useRef, useState } from "react";
import { LogOut, ChevronDown, Pencil, Star } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { cn } from "@/lib/utils";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  SidebarHeader,
  useSidebar,
} from "@/components/ui/sidebar";
import { customerNavItems, hubBadge, hubHint, isActivePath, navPlace, type NavGroup, type NavHub, type NavItem } from "@/components/nav/navItems";
import { useStaffNav } from "@/components/nav/useNavFavorites";
import { NavFavoritesDialog } from "@/components/nav/NavFavoritesDialog";

// v3: 메뉴를 묶어 짧아졌으니 처음엔 다 펼친다. 접은 묶음만 기기에 기억한다.
const CLOSED_KEY = "agrimate-nav-closed-v1";

function readClosedGroups(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(CLOSED_KEY) || "{}");
  } catch {
    return {};
  }
}

export function AppSidebar() {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = !isMobile && state === "collapsed";
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { role, isCustomer, profile } = useUserRole();
  const nav = useStaffNav();
  const [editFav, setEditFav] = useState(false);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
  };

  // 직원: 맨 위에 즐겨찾기 칸(늘 보임), 그 아래 하는 일별 묶음
  const groups: NavGroup[] = isCustomer
    ? [{ id: "customer", label: "메뉴", items: customerNavItems, hubs: customerNavItems.map((it) => ({ id: it.url, title: it.title, icon: it.icon, tabs: [it] })) }]
    : nav.groups;
  const place = navPlace(groups, pathname);

  const [closed, setClosed] = useState<Record<string, boolean>>(readClosedGroups);
  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem(CLOSED_KEY, JSON.stringify(next)); } catch { /* 저장 못 해도 화면은 동작 */ }
      return next;
    });

  // 핸드폰에서는 메뉴를 고르면 서랍을 닫아 바뀐 화면이 바로 보이게 한다
  const pick = () => { if (isMobile) setOpenMobile(false); };

  // 지금 보는 화면의 메뉴 줄이 목록 밖에 있으면 보이는 곳까지만 옮긴다
  const listRef = useRef<HTMLDivElement>(null);
  const activeHub = place?.hub.id;
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-hub-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [activeHub]);

  return (
    <Sidebar collapsible="icon" variant="floating" className="p-3 pr-0">
      <SidebarHeader className="px-4 pt-5 pb-3">
        <LogoHeader collapsed={collapsed} />
      </SidebarHeader>
      <SidebarContent className="gap-0 px-2" ref={listRef}>
        {!isCustomer && <Favorites items={nav.favorites} pathname={pathname} collapsed={collapsed} onPick={pick} onEdit={() => setEditFav(true)} />}
        {groups.map((g, i) => (
          <NavSection
            key={g.id}
            group={g}
            activeHub={activeHub}
            collapsed={collapsed}
            // 지금 보는 화면이 든 묶음은 접혀 있어도 펼쳐 보인다
            open={!closed[g.id] || g.hubs.some((h) => h.id === activeHub)}
            plain={isCustomer || i === 0}
            onToggle={() => toggle(g.id)}
            onPick={pick}
          />
        ))}
        {!isCustomer && <NavFavoritesDialog open={editFav} onOpenChange={setEditFav} />}
      </SidebarContent>
      <SidebarFooter className="p-3">
        <FooterMenu collapsed={collapsed} profile={profile} role={role} onLogout={handleLogout} />
      </SidebarFooter>
    </Sidebar>
  );
}

function LogoHeader({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={cn("flex items-center", collapsed && "justify-center")}>
      {/* 광문 로고. 어두운 화면에서는 흰 바탕 위에 올려 원래 색을 지킨다 */}
      {collapsed ? (
        <span className="w-9 h-9 rounded-xl shrink-0 flex items-center justify-center bg-white shadow-sm">
          <img src="/brand/gwangmun-mark-96.png" alt="광문" width={43} height={24} className="h-6 w-auto" />
        </span>
      ) : (
        <span className="dark:bg-white dark:rounded-xl dark:px-2.5 dark:py-1.5 block">
          <img src="/brand/gwangmun-logo.png" alt="GWANGMUN 광문농기계" className="h-9 w-auto max-w-full" />
        </span>
      )}
    </div>
  );
}

/** 즐겨찾기: 그림 + 짧은 이름 칸. 메뉴 줄과 모양이 달라 같은 이름이 두 번 나와도 헷갈리지 않는다. */
function Favorites({ items, pathname, collapsed, onPick, onEdit }: { items: NavItem[]; pathname: string; collapsed: boolean; onPick: () => void; onEdit: () => void }) {
  if (collapsed) {
    return items.length === 0 ? null : (
      <SidebarGroup className="py-0.5 mb-1 border-b border-sidebar-border pb-1.5">
        <SidebarMenu className="gap-0.5">{items.map((it) => <IconRow key={it.url} title={it.title} url={it.url} icon={it.icon} badge={it.badge} active={isActivePath(pathname, it.url)} onPick={onPick} />)}</SidebarMenu>
      </SidebarGroup>
    );
  }
  return (
    <SidebarGroup className="px-1 pt-0 pb-3">
      <div className="flex items-center justify-between px-2 pb-1.5 text-[12px] font-semibold text-muted-foreground">
        <span className="inline-flex items-center gap-1"><Star className="h-3 w-3 fill-amber-400 text-amber-500" />즐겨찾기</span>
        <button type="button" onClick={onEdit} aria-label="즐겨찾기 고르기"
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium hover:bg-foreground/[0.06] hover:text-sidebar-foreground">
          <Pencil className="h-3 w-3" />고르기
        </button>
      </div>
      {items.length === 0 ? (
        <button type="button" onClick={onEdit} className="flex w-full items-center gap-2 rounded-xl border border-dashed border-sidebar-border px-3 py-3 text-[13px] text-muted-foreground hover:bg-foreground/[0.04]">
          <Star className="h-4 w-4" />자주 쓰는 메뉴 고르기
        </button>
      ) : (
        <ul className={cn("grid gap-1", items.length === 5 ? "grid-cols-5" : "grid-cols-4")}>
          {items.map((it) => {
            const on = isActivePath(pathname, it.url);
            return (
              <li key={it.url}>
                <Link to={it.url} onClick={onPick} title={it.title} aria-current={on ? "page" : undefined}
                  className={cn("relative flex h-[58px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition-colors",
                    on ? "bg-primary/10 text-primary" : "bg-foreground/[0.04] text-sidebar-foreground/80 hover:bg-foreground/[0.08] hover:text-sidebar-foreground")}>
                  <it.icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
                  <span className={cn("max-w-full truncate leading-none", items.length === 5 ? "text-[10px] tracking-tighter" : "px-0.5")}>{it.short ?? it.title}</span>
                  {!!it.badge && it.badge > 0 && <Badge n={it.badge} className="absolute right-1 top-1 h-4 min-w-[16px] px-1 text-[10px]" />}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </SidebarGroup>
  );
}

function Badge({ n, className }: { n: number; className?: string }) {
  return <span className={cn("flex h-5 min-w-[20px] items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold text-white", className)}>{n > 99 ? "99+" : n}</span>;
}

function NavSection({ group, activeHub, collapsed, open, plain, onToggle, onPick }: {
  group: NavGroup; activeHub?: string; collapsed: boolean; open: boolean; plain: boolean; onToggle: () => void; onPick: () => void;
}) {
  if (collapsed) {
    return (
      <SidebarGroup className={cn("py-0.5", !plain && "border-t border-sidebar-border mt-1 pt-1.5")}>
        <SidebarMenu className="gap-0.5">
          {group.hubs.map((h) => <IconRow key={h.id} title={h.title} url={h.tabs[0].url} icon={h.icon} badge={hubBadge(h)} active={h.id === activeHub} onPick={onPick} />)}
        </SidebarMenu>
      </SidebarGroup>
    );
  }
  return (
    <SidebarGroup className="px-1 py-0 pb-2">
      {!plain && (
        <button type="button" onClick={onToggle} aria-expanded={open}
          className="flex w-full items-center justify-between rounded-lg px-2 pb-1 pt-2 text-[12px] font-semibold text-muted-foreground transition-colors hover:text-sidebar-foreground">
          {group.label}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !open && "-rotate-90")} />
        </button>
      )}
      {open && (
        <SidebarGroupContent>
          <SidebarMenu className="gap-px">
            {group.hubs.map((h) => <HubRow key={h.id} hub={h} active={h.id === activeHub} onPick={onPick} />)}
          </SidebarMenu>
        </SidebarGroupContent>
      )}
    </SidebarGroup>
  );
}

/** 메뉴 한 줄: 이름 + (묶인 화면이 있으면) 오른쪽에 흐린 이름들 + 숫자 */
function HubRow({ hub, active, onPick }: { hub: NavHub; active: boolean; onPick: () => void }) {
  const badge = hubBadge(hub);
  const hint = hubHint(hub);
  return (
    <SidebarMenuItem>
      <Link to={hub.tabs[0].url} onClick={onPick} aria-current={active ? "page" : undefined} data-hub-active={active || undefined}
        title={hub.tabs.length > 1 ? hub.tabs.map((t) => t.title).join(" · ") : undefined}
        className={cn("flex h-11 items-center gap-2.5 rounded-xl px-2.5 transition-colors md:h-9",
          active ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground" : "text-sidebar-foreground/85 hover:bg-foreground/[0.05] hover:text-sidebar-foreground")}>
        <hub.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.2 : 1.8} />
        <span className="shrink-0 text-[14px] leading-none">{hub.title}</span>
        {hint && <span className={cn("min-w-0 flex-1 truncate text-right text-[11px] font-normal leading-none", active ? "opacity-60" : "text-muted-foreground/80")}>{hint}</span>}
        {badge > 0 && <Badge n={badge} className={hint ? "" : "ml-auto"} />}
      </Link>
    </SidebarMenuItem>
  );
}

/** 메뉴를 접었을 때: 그림만, 이름은 말풍선으로 */
function IconRow({ title, url, icon: Icon, badge = 0, active, onPick }: { title: string; url: string; icon: NavItem["icon"]; badge?: number; active: boolean; onPick: () => void }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip={title} className="h-9 group-data-[collapsible=icon]:!size-8">
        <Link to={url} onClick={onPick} aria-label={title} aria-current={active ? "page" : undefined} data-hub-active={active || undefined}
          className={cn("relative flex items-center justify-center rounded-xl", active && "bg-sidebar-accent text-sidebar-accent-foreground")}>
          <Icon className="!h-[18px] !w-[18px]" strokeWidth={active ? 2.2 : 1.8} />
          {badge > 0 && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-destructive" />}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function FooterMenu({ collapsed, profile, role, onLogout }: {
  collapsed: boolean;
  profile: any;
  role: string | null;
  onLogout: () => void;
}) {
  const roleLabel = role === "admin" ? "관리자" : role === "employee" ? "직원" : "고객";
  if (collapsed) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton onClick={onLogout} tooltip="로그아웃" className="h-10">
            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-sidebar-border px-2.5 py-2">
      <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
        <span className="text-sm font-bold text-primary">{profile?.display_name?.[0] ?? "?"}</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-sidebar-foreground truncate leading-tight">{profile?.display_name ?? "-"}</p>
        <p className="text-[11px] text-muted-foreground leading-tight">{roleLabel}</p>
      </div>
      <button
        type="button"
        onClick={onLogout}
        title="로그아웃"
        aria-label="로그아웃"
        className="h-8 w-8 shrink-0 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors"
      >
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  );
}
