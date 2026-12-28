import { createContext, useContext, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronRight } from "lucide-react";
import type { Versus } from "@/lib/management";
import { cn } from "@/lib/utils";

/**
 * 휴대폰에서는 칸을 접어 이름과 숫자 하나만 보이고(누르면 펼침, 이 기기에 기억), 넓은 화면에서는 다 펼친다.
 * jump: 맨 위 숫자·볼 것을 누르면 그 칸을 펼치고 그리로 간다
 */
const OPEN = "management.open";
const Sections = createContext<{ open: string[]; toggle: (id: string) => void; jump: (id: string) => void }>({ open: [], toggle: () => {}, jump: () => {} });
export function SectionsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem(OPEN) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } });
  const save = (next: string[]) => { setOpen(next); try { localStorage.setItem(OPEN, JSON.stringify(next)); } catch { /* 기억 못 해도 지금은 펼쳐진다 */ } };
  return (
    <Sections.Provider value={{
      open, toggle: (id) => save(open.includes(id) ? open.filter((x) => x !== id) : [...open, id]),
      jump: (id) => { setOpen((o) => (o.includes(id) ? o : [...o, id])); requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })); },
    }}>{children}</Sections.Provider>
  );
}
/** 「#칸」이면 그 칸을 펼치고, 아니면 그 화면으로 */
export function Go({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const { jump } = useContext(Sections);
  return to.startsWith("#") ? <button type="button" onClick={() => jump(to.slice(1))} className={cn("w-full text-left", className)}>{children}</button> : <Link to={to} className={className}>{children}</Link>;
}

export function Section({ id, title, brief, bad, to, linkLabel = "자세히", note, children }: { id: string; title: string; brief: string; bad?: boolean; to?: string; linkLabel?: string; note?: ReactNode; children: ReactNode }) {
  const { open, toggle } = useContext(Sections), on = open.includes(id);
  const link = to && <Link to={to} className="flex min-h-11 shrink-0 items-center gap-0.5 text-[13px] font-medium text-muted-foreground hover:text-foreground">{linkLabel} <ChevronRight className="h-4 w-4" /></Link>;
  return (
    <section id={id} aria-label={title} className="min-w-0 scroll-mt-20 rounded-3xl border border-border/70 bg-card px-4 card-shadow sm:px-5 lg:py-5">
      <h2 className="lg:hidden">
        <button type="button" aria-expanded={on} onClick={() => toggle(id)} className="flex min-h-[56px] w-full items-center gap-2 text-left">
          <span className="min-w-0 flex-1 text-[15px] font-semibold tracking-tight">{title}</span>
          <span className={cn("shrink-0 text-[15px] font-bold tabular-nums", bad && "text-red-700 dark:text-red-300")}>{brief}</span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", on && "rotate-180")} />
        </button>
      </h2>
      <div className="hidden min-h-8 items-center justify-between gap-2 lg:flex">
        <h2 className="text-[17px] font-bold tracking-tight">{title}</h2>
        {link && <span className="-my-2">{link}</span>}
      </div>
      <div className={cn("pb-3 lg:block lg:pb-0", !on && "hidden")}>
        {note && <p className="text-[13px] text-muted-foreground lg:mt-0.5">{note}</p>}
        <div className="lg:mt-2">{children}</div>
        {link && <div className="mt-1 flex justify-end lg:hidden">{link}</div>}
      </div>
    </section>
  );
}

/** 누르면 근거 화면으로 가는 숫자 칸 */
export function Tile({ label, value, sub, to, warn }: { label: string; value: string; sub?: ReactNode; to: string; warn?: boolean }) {
  return (
    <Go to={to} className="flex min-h-[92px] min-w-0 flex-col rounded-3xl border border-border/70 bg-card p-4 text-left card-shadow transition-colors hover:bg-muted/40">
      <span className="flex items-center justify-between gap-1 text-[13px] text-muted-foreground">{label}<ChevronRight className="h-3.5 w-3.5 shrink-0" /></span>
      <span className="mt-0.5 break-keep text-[19px] font-bold leading-tight tracking-tight sm:text-2xl">{value}</span>
      {sub && <span className={cn("mt-auto pt-1 text-xs leading-snug", warn ? "font-medium text-red-700 dark:text-red-300" : "text-muted-foreground")}>{sub}</span>}
    </Go>
  );
}

/** 이름 — 숫자 한 줄. to 가 있으면 누르면 그 화면으로 */
export function Row({ label, sub, value, to, tone }: { label: ReactNode; sub?: ReactNode; value: ReactNode; to?: string; tone?: "bad" }) {
  const cls = "flex min-h-12 items-center gap-3 px-1 py-1.5";
  const body = (
    <>
      <span className="min-w-0 flex-1"><span className="block truncate text-[15px]">{label}</span>{sub && <span className="block text-xs leading-snug text-muted-foreground">{sub}</span>}</span>
      <span className={cn("shrink-0 text-right text-[15px] font-semibold tabular-nums", tone === "bad" && "text-red-700 dark:text-red-300")}>{value}</span>
      {to && <ChevronRight className="-ml-1.5 h-4 w-4 shrink-0 text-muted-foreground" />}
    </>
  );
  return to ? <Link to={to} className={cn(cls, "hover:bg-foreground/[0.04]")}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** 자세한 것은 접어 둔다 */
export function Fold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 border-t pt-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-11 w-full items-center gap-1 text-left text-[13px] font-medium text-muted-foreground hover:text-foreground">
        {label}<ChevronDown className={cn("ml-auto h-4 w-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="pb-1">{children}</div>}
    </div>
  );
}

export function VersusText({ label, v, before }: { label: string; v: Versus; before: string }) {
  if (!v) return <span className="whitespace-nowrap">{label} 기록 없음</span>;
  const up = v.diff > 0;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      {label} {before}
      {v.diff !== 0 && v.pct != null && (
        <span className={cn("inline-flex items-center font-semibold", up ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400")}>
          {up ? <ArrowUpRight className="h-3 w-3" aria-label="늘어남" /> : <ArrowDownRight className="h-3 w-3" aria-label="줄어듦" />}{Math.abs(v.pct).toLocaleString("ko-KR")}%
        </span>
      )}
    </span>
  );
}
