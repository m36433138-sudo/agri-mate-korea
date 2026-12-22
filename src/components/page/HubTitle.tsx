import { createContext, useContext } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { ScrollRow } from "./ScrollRow";

export type HubTab = { title: string; url: string; badge?: number };
/** 지금 화면이 다른 화면과 한 메뉴로 묶여 있으면 그 화면들 (Layout이 넣는다). 상세 화면·혼자 쓰는 메뉴는 null */
export const HubTabsContext = createContext<{ title: string; tabs: HubTab[]; active: string } | null>(null);
export const useHubTabs = () => useContext(HubTabsContext);

export const pageTitleClass = "text-[22px] sm:text-[26px] leading-tight font-extrabold tracking-tight";

/** 제목이 곧 탭: 한 메뉴로 묶인 화면들의 이름을 나란히 놓고, 지금 화면만 진하게 보인다. */
export function HubTitle({ title, tabs, active }: { title: string; tabs: HubTab[]; active: string }) {
  return (
    <nav aria-label={`${title} 화면`} className="-mx-4 sm:mx-0">
      <ScrollRow activeKey={active} className="items-baseline gap-4 px-4 sm:gap-6 sm:px-0">
        {tabs.map((t) => (t.url === active ? (
          <h1 key={t.url} data-active="true" aria-current="page" className={cn(pageTitleClass, "shrink-0 whitespace-nowrap")}>{t.title}</h1>
        ) : (
          <Link key={t.url} to={t.url} className={cn(pageTitleClass, "shrink-0 whitespace-nowrap rounded-md text-muted-foreground/60 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
            {t.title}
            {!!t.badge && t.badge > 0 && <span className="ml-1 inline-block min-w-[18px] rounded-full bg-destructive px-1.5 text-center align-top text-[11px] font-bold leading-[18px] tracking-normal text-white">{t.badge > 99 ? "99+" : t.badge}</span>}
          </Link>
        )))}
      </ScrollRow>
    </nav>
  );
}
