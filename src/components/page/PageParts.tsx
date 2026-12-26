import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { sectionOf, type SectionGroup } from "@/lib/sectionTabs";
import { HubTitle, pageTitleClass, useHubTabs } from "./HubTitle";
import { ScrollRow } from "./ScrollRow";

/**
 * 페이지 머리말: 큰 제목 + 한 줄 요약 + 오른쪽 버튼들.
 * 한 메뉴로 묶인 화면이면 제목 자리에 묶인 화면 이름들이 탭으로 나온다 (HubTitle).
 * 자리가 있으면 버튼이 제목 옆에, 없으면(휴대폰) 다음 줄을 꽉 채운다. 동그란 아이콘 버튼(w-11)은 늘어나지 않는다.
 */
export function PageHeader({ title, sub, actions, className }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; className?: string }) {
  const hub = useHubTabs();
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-4 gap-y-3", className)}>
      <div className="min-w-0 max-w-full grow-[999]">
        {hub ? <HubTitle {...hub} /> : <h1 className={pageTitleClass}>{title}</h1>}
        {/* 요약이 길어도 제목 줄 너비를 밀지 않게 (w-0 min-w-full) */}
        {sub && <p className="mt-1 w-0 min-w-full text-[13px] text-muted-foreground sm:text-sm">{sub}</p>}
      </div>
      {actions && <div className="flex min-w-0 max-w-full grow flex-wrap items-center gap-2 sm:grow-0 max-sm:[&>*:not(.w-11)]:grow">{actions}</div>}
    </div>
  );
}

const countPill = "ml-1.5 inline-block min-w-[18px] rounded-full bg-primary/15 px-1.5 text-center text-[11px] font-bold leading-[18px] tabular-nums text-primary";

/**
 * 목록 거르기: 넓은 화면은 알약 버튼 줄, 휴대폰은 한 칸짜리 고르기라 여러 개를 한 줄에 나란히 둔다.
 * 첫 값이 「안 거름」이고, 다른 값을 고르면 파랗게 보인다.
 */
export function FilterPick<T extends string>({
  value, onChange, options, label, className, many,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string; className?: string; /** 고를 것이 많아 넓은 화면에서도 목록으로 */ many?: boolean }) {
  return (
    <>
      {!many && <div className={cn("hidden md:block", className)}><Segmented<T> label={label} value={value} onChange={onChange} options={options} /></div>}
      <div className={cn("min-w-0", !many && "md:hidden")}>
        <Select value={value} onValueChange={(v) => onChange(v as T)}>
          <SelectTrigger aria-label={label} className={cn("h-11 w-full min-w-0 gap-1 rounded-xl bg-card px-3 text-[13px] font-medium [&>span]:truncate", value !== options[0]?.value && "border-primary text-primary")}><SelectValue /></SelectTrigger>
          <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value} className="min-h-10">{o.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </>
  );
}

/** 화면 안 구역 탭 (밑줄). 목록을 거르는 버튼(Segmented)과 모양이 달라 「다른 내용으로 바뀐다」는 걸 알 수 있다. */
export function SectionTabs<T extends string>({
  value, onChange, options, label, className,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[]; label: string; className?: string }) {
  return (
    <div className={cn("-mx-4 border-b px-4 sm:mx-0 sm:px-0", className)}>
      <ScrollRow activeKey={value} role="tablist" aria-label={label} className="gap-5 sm:gap-6">
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button key={o.value} type="button" role="tab" aria-selected={on} data-active={on} onClick={() => onChange(o.value)}
              className={cn(
                "relative h-11 shrink-0 whitespace-nowrap text-[15px] transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-[2.5px] after:rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                on ? "font-bold text-foreground after:bg-foreground" : "font-medium text-muted-foreground hover:text-foreground",
              )}>
              {o.label}{!!o.count && <span className={countPill}>{o.count}</span>}
            </button>
          );
        })}
      </ScrollRow>
    </div>
  );
}

/** 구역 탭 안에서 다시 고르는 칩 (둘째 줄) */
export function SubTabs<T extends string>({
  value, onChange, options, label, className,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[]; label: string; className?: string }) {
  return (
    <div className={cn("-mx-4 sm:mx-0", className)}>
      <ScrollRow activeKey={value} role="tablist" aria-label={label} className="gap-1.5 px-4 sm:px-0">
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button key={o.value} type="button" role="tab" aria-selected={on} data-active={on} onClick={() => onChange(o.value)}
              className={cn(
                "h-9 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "border-transparent bg-foreground text-background" : "bg-card text-muted-foreground hover:text-foreground",
              )}>
              {o.label}{!!o.count && <span className={cn("ml-1 text-xs font-bold tabular-nums", on ? "opacity-80" : "text-primary")}>{o.count}</span>}
            </button>
          );
        })}
      </ScrollRow>
    </div>
  );
}

/** 목록을 거르는 칩 줄 (종류·위치·기간처럼 개수가 많을 때). 휴대폰에서는 한 줄로 밀어 본다. */
export function FilterChips<T extends string>({
  value, onChange, options, label, className, lead, wrap,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[]; label: string; className?: string; lead?: ReactNode; /** 넓은 화면에서는 여러 줄로 다 보이게 */ wrap?: boolean }) {
  return (
    <div className={cn("-mx-4 sm:mx-0", className)}>
      <ScrollRow activeKey={value} role="group" aria-label={label} className={cn("items-center gap-1.5 px-4 sm:px-0", wrap && "md:flex-wrap")}>
        {lead}
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button key={o.value} type="button" aria-pressed={on} data-active={on} onClick={() => onChange(o.value)}
              className={cn(
                "h-9 shrink-0 whitespace-nowrap rounded-full border px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "border-primary bg-primary/10 font-semibold text-primary" : "bg-card text-muted-foreground hover:text-foreground",
              )}>
              {o.label}{o.count !== undefined && <span className="ml-1 text-xs tabular-nums opacity-70">{o.count.toLocaleString("ko-KR")}</span>}
            </button>
          );
        })}
      </ScrollRow>
    </div>
  );
}

/** 구역 탭 두 단: 큰 갈래는 밑줄 탭, 갈래 안에 둘 이상이면 아래에 칩으로 (목록은 src/lib/sectionTabs.ts) */
export function SectionNav({
  groups, value, onChange, label, counts = {}, className,
}: { groups: SectionGroup[]; value: string; onChange: (v: string) => void; label: string; counts?: Record<string, number>; className?: string }) {
  const current = sectionOf(groups, value);
  return (
    <div className={cn("space-y-3", className)}>
      <SectionTabs label={label} value={current.id}
        onChange={(id) => { const g = groups.find((x) => x.id === id); if (g && g !== current) onChange(g.tabs[0].value); }}
        options={groups.map((g) => ({ value: g.id, label: g.label, count: g.tabs.reduce((n, t) => n + (counts[t.value] ?? 0), 0) }))} />
      {current.tabs.length > 1 && (
        <SubTabs label={`${current.label} 안에서 고르기`} value={value} onChange={onChange} options={current.tabs.map((t) => ({ value: t.value, label: t.label, count: counts[t.value] }))} />
      )}
    </div>
  );
}

/** 큰 검색칸 (지우기 버튼 포함) */
export function SearchField({
  value, onChange, placeholder, className,
}: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={cn("relative flex-1", className)}>
      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="pl-10 pr-10 h-11 rounded-xl bg-card"
        autoComplete="off"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="검색어 지우기"
          className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:bg-foreground/[0.06]"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** 목록을 나눠 그릴 때 아래쪽 「더 보기」 */
export function ShowMore({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (total <= shown) return null;
  return (
    <Button variant="outline" className="w-full h-12 rounded-2xl bg-card" onClick={onMore}>
      더 보기 ({shown.toLocaleString("ko-KR")} / {total.toLocaleString("ko-KR")})
    </Button>
  );
}

/** 알약 모양 선택 버튼 묶음 */
export function Segmented<T extends string>({
  value, onChange, options, label, className,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string; className?: string }) {
  return (
    <div className={cn("flex w-fit items-center h-11 shrink-0 rounded-xl bg-foreground/[0.06] p-1", className)} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-9 px-3.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors",
            value === o.value ? "bg-card text-foreground shadow-sm dark:bg-foreground/[0.16]" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
