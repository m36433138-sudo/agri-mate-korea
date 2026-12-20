import type { ReactNode } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

/** 세무·마감 화면에서 같이 쓰는 칸들 (숫자 타일·구역·안내·주의) */
export function Tile({ label, value, sub, valueTone }: { label: string; value: string; sub: string; valueTone?: string }) {
  return (
    <div className="rounded-2xl border bg-card px-3 py-2.5 min-w-0">
      <p className="text-xs text-muted-foreground truncate">{label}</p>
      <p className={cn("text-lg sm:text-xl font-extrabold tabular-nums truncate", valueTone)}>{value}</p>
      <p className="text-[11px] text-muted-foreground line-clamp-2">{sub}</p>
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-3xl border bg-card p-4 space-y-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="flex gap-1.5 text-xs text-muted-foreground"><Info className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span>{children}</span></p>;
}
export function Warn({ children }: { children: ReactNode }) {
  return <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-300 rounded-xl bg-amber-500/10 px-2.5 py-2"><AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span>{children}</span></p>;
}
