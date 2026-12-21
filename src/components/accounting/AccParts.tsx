import type { ReactNode } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 세무·마감 화면에서 같이 쓰는 칸들 (숫자 타일·구역·안내·주의) */
export function Tile({ label, value, sub, valueTone }: { label: string; value: string; sub: string; valueTone?: string }) {
  return (
    <div className="rounded-2xl border bg-card px-3 py-2.5 min-w-0">
      <p className="text-xs text-muted-foreground break-words">{label}</p>
      {/* 금액은 말줄임표로 자르지 않는다: 휴대폰에서는 글자를 줄이고, 그래도 넘치면 다음 줄로 */}
      <p className={cn("text-base sm:text-xl leading-snug font-extrabold tabular-nums [overflow-wrap:anywhere]", valueTone)}>{value}</p>
      <p className="text-[11px] text-muted-foreground break-words">{sub}</p>
    </div>
  );
}

/** 불러오지 못한 것: 빈 결과로 보이지 않게 이유와 「다시 시도」를 같이 보여 준다 */
export function Retry({ children, busy, onRetry }: { children: ReactNode; busy: boolean; onRetry: () => void }) {
  return <div role="alert" className="space-y-2"><Warn>{children}</Warn><Button variant="outline" size="sm" className="h-10 rounded-xl" disabled={busy} onClick={onRetry}>{busy ? "불러오는 중..." : "다시 시도"}</Button></div>;
}

/** 긴 사업장 이름 칩: 화면보다 길면 줄을 바꾼다 */
export function CompanyName({ children }: { children: string }) {
  return <span className="block max-w-[calc(100vw-7rem)] sm:max-w-[20rem] py-1 text-left leading-snug break-words">{children}</span>;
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
