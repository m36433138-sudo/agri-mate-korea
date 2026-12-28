import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronLeft, ChevronRight, Info, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Retry } from "@/components/accounting/AccParts";
import { addMonth, type PlNote } from "@/lib/profitLoss";
import { cn } from "@/lib/utils";
import { whenText, type useFreshGl } from "./booksData";

export const won = (n: number | null | undefined) => `${Math.round(n ?? 0).toLocaleString("ko-KR")}원`;
export const signed = (n: number) => `${n < 0 ? "−" : ""}${won(Math.abs(n))}`;
export const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

/** 값이 정해진 고르기 한 칸 ("" 도 고를 수 있다) */
export function Pick({ label, value, onChange, options, className }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string }) {
  return (
    <Select value={value || "all"} onValueChange={(v) => onChange(v === "all" ? "" : v)}>
      <SelectTrigger className={cn("h-11 min-w-0 rounded-xl bg-card text-left [&>span]:truncate", className)} aria-label={label}><SelectValue placeholder={label} /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value || "all"}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
export const companyOptions = (list: { id: string; name: string }[], none = true) => [{ value: "", label: "모든 사업자" }, ...list.map((c) => ({ value: c.id, label: c.name })), ...(none ? [{ value: "none", label: "모르는 것" }] : [])];

export function MonthNav({ ym, set, max }: { ym: string; set: (v: string) => void; max: string }) {
  return (
    <div className="flex h-11 items-center rounded-xl border bg-card">
      <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="앞 달" onClick={() => set(addMonth(ym, -1))}><ChevronLeft className="h-4 w-4" /></Button>
      <span className="min-w-[6.5rem] flex-1 text-center font-bold tabular-nums">{ym.slice(0, 4)}년 {Number(ym.slice(5, 7))}월</span>
      <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="다음 달" disabled={ym >= max} onClick={() => set(addMonth(ym, 1))}><ChevronRight className="h-4 w-4" /></Button>
    </div>
  );
}
/** 언제 맞춘 숫자인지와 「다시 셈하기」 */
export function FreshLine({ fresh, ranAt }: { fresh: ReturnType<typeof useFreshGl>; ranAt?: string | null }) {
  return (
    <div className="space-y-2">
      {fresh.error && <Retry busy={fresh.busy} onRetry={() => fresh.again.mutate()}>전표를 다시 셈하지 못해 예전 숫자를 보여 드려요. {fresh.error.message}</Retry>}
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{fresh.busy ? "지금 기록에 맞추고 있어요" : `${whenText(ranAt)}에 맞춘 숫자예요`}</span>
        <Button variant="ghost" size="sm" className="h-10 gap-1.5 rounded-xl text-xs" disabled={fresh.busy} onClick={() => fresh.again.mutate()}><RefreshCw className={cn("h-3.5 w-3.5", fresh.busy && "animate-spin")} />다시 셈하기</Button>
      </div>
    </div>
  );
}
export function Notes({ list }: { list: PlNote[] }) {
  return (
    <ul className="space-y-1.5">{list.map((n) => {
      const Icon = n.tone === "warn" ? AlertTriangle : Info;
      const body: ReactNode = <><Icon className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 [word-break:keep-all]">{n.text}</span>{n.to && <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 opacity-60" />}</>;
      const c = cn("flex min-h-10 items-start gap-2 rounded-xl px-3 py-2.5 text-[13px]", n.tone === "warn" ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : "bg-muted/60 text-muted-foreground");
      return <li key={n.key}>{n.to ? <Link to={n.to} className={cn(c, "hover:underline")}>{body}</Link> : <p className={c}>{body}</p>}</li>;
    })}</ul>
  );
}
