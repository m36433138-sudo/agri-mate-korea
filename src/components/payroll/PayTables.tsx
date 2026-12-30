/** 급여 화면의 표에 같이 쓰는 것: 다섯 단계 줄, 가려지는 금액 칸, 엑셀·인쇄 단추 (표 자체는 회계 장부와 같은 ledger/frame 의 BookTable) */
import { useContext, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Money } from "@/components/ledger/frame";
import { Button } from "@/components/ui/button";
import { paySteps } from "@/lib/payViews";
import type { PayMonth } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { HideWon } from "./PayParts";

/** 「금액 가리기」 중에 표에 보이는 글 */
export const HIDDEN = "●●●";
/** 표 안의 금액 한 칸: 「금액 가리기」를 켰으면 가린다. 모르는 값(null)은 0 이 아니라 unknown 글 */
export function Amt({ v, unknown, tone, className }: { v: number | null | undefined; unknown?: string; tone?: "minus" | "sign"; className?: string }) {
  const hide = useContext(HideWon);
  return hide ? <span className={cn("whitespace-nowrap text-muted-foreground", className)}>{HIDDEN}</span> : <Money v={v} unknown={unknown} tone={tone} className={className} />;
}
/** 가린 채로는 파일·종이로 내보내지 않는다 (옆 사람이 볼까 봐 가린 것이라, 내보내려면 먼저 「금액 보기」) */
export function blockedByHide(hide: boolean): boolean {
  if (hide) toast.error("금액을 가린 동안에는 엑셀과 인쇄를 할 수 없어요", { description: "⋯ 에서 「금액 보기」를 누른 다음 다시 해 주세요." });
  return hide;
}

/**
 * 한 달 월급의 순서: 근태 확정 → 급여대장 → 명세서 → 지급 → 납부. 끝난 단계는 ✓, 지금 할 단계는 굵게.
 * 누르면 그 일을 하는 탭으로 간다 (사업자와 달은 그대로).
 */
export function PayStrip({ m, company, month, here }: { m: PayMonth; company: string; month: string; here: "run" | "remits" }) {
  const [params, setParams] = useSearchParams();
  const go = (tab: string) => { const n = new URLSearchParams(params); n.set("tab", tab); n.set("company", company); n.set("month", month); n.delete("who"); setParams(n, { replace: true }); };
  const steps = paySteps(m);
  return (
    <nav aria-label="월급 순서">
      <ol className="flex items-stretch gap-1 rounded-2xl border bg-card p-1.5 md:rounded-xl">
        {steps.map((s, i) => {
          const tab = s.tab ?? "run", on = tab === here && (s.state === "now" || (here === "remits" && s.key === "remit"));
          return (
            <li key={s.key} className="flex min-w-0 flex-1 items-center">
              <button type="button" onClick={() => go(tab)} aria-current={s.state === "now" ? "step" : undefined} title={s.state === "done" ? `${s.label}: 끝남` : s.state === "now" ? `${s.label}: 지금 할 차례` : `${s.label}: 아직`}
                className={cn("flex min-h-11 w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-center hover:bg-foreground/[0.05] md:min-h-9 md:flex-row md:gap-1.5 md:rounded-[8px] md:px-2",
                  s.state === "now" && "bg-primary/10 text-primary", on && "ring-1 ring-primary/40", s.state === "todo" && "text-muted-foreground")}>
                <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold tabular-nums", s.state === "done" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : s.state === "now" ? "bg-primary text-primary-foreground" : "bg-foreground/[0.07]")}>
                  {s.state === "done" ? <Check className="h-3 w-3" aria-hidden /> : s.n}</span>
                <span className={cn("truncate text-xs md:text-[13px]", s.state === "now" ? "font-bold" : "font-medium")}>{s.label}</span>
                <span className="sr-only">{s.state === "done" ? "끝남" : s.state === "now" ? "지금 할 차례" : "아직"}</span>
              </button>
              {i < steps.length - 1 && <span aria-hidden className="mx-0.5 hidden h-px w-3 shrink-0 bg-border sm:block" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** 표 머리의 「엑셀」「인쇄」 (회계 장부의 조회 줄과 같은 모양) */
export function TableTools({ onExcel, onPrint, busy, children }: { onExcel?: () => void; onPrint?: () => void; busy?: boolean; children?: ReactNode }) {
  const btn = "h-11 gap-1.5 rounded-xl bg-card px-3 md:h-9 md:rounded-[8px] md:px-2.5 md:text-[13px]";
  return (
    <div className="flex shrink-0 items-center gap-2 print:hidden">
      {children}
      {onExcel && <Button type="button" variant="outline" className={btn} disabled={busy} onClick={onExcel} aria-label="엑셀" title="엑셀로 내려받기">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}<span className="max-md:sr-only">엑셀</span></Button>}
      {onPrint && <Button type="button" variant="outline" className={btn} disabled={busy} onClick={onPrint} aria-label="인쇄" title="인쇄"><Printer className="h-4 w-4" /><span className="max-md:sr-only">인쇄</span></Button>}
    </div>
  );
}
