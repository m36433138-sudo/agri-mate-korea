import type { ReactNode } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Retry } from "@/components/accounting/AccParts";
import { cn } from "@/lib/utils";

/** AI가 묻는 한 장: 무슨 거래인지 → 왜 묻는지 → 누를 답. 첫 번째 답이 AI가 권하는 것 */
export function AskCard({ title, amount, sub, say, question, ai = true, busy, choices, children, onPick, onKeep, onOther, onLater }: {
  title: string; amount: string; sub: string; say: string; question: string | null; ai?: boolean; busy: boolean; choices: { label: string; hint?: string }[]; children?: ReactNode;
  onPick: (i: number) => void; /** 지금 적힌 그대로 두기 */ onKeep?: () => void; onOther?: () => void; onLater: () => void;
}) {
  return (
    <li className="space-y-3 rounded-3xl border bg-card p-4">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="min-w-0 break-words text-[15px] font-semibold">{title}</p>
          <p className="ml-auto shrink-0 text-lg font-extrabold tabular-nums">{amount}</p>
        </div>
        <p className="break-words text-xs text-muted-foreground">{sub}</p>
      </div>
      {children}
      <div className="space-y-1 rounded-2xl bg-muted/50 px-3.5 py-3">
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">{ai && <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />}<span className="min-w-0 break-words">{say}</span></p>
        <p className="text-[15px] font-semibold [word-break:keep-all]">{question ?? "이렇게 고칠까요?"}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {choices.map((c, i) => (
          <Button key={c.label} type="button" variant={i === 0 && ai ? "default" : "outline"} disabled={busy} onClick={() => onPick(i)} className="h-auto min-h-11 max-w-full flex-col items-start gap-0 whitespace-normal rounded-xl px-4 py-2 text-left">
            <span>{c.label}</span>{c.hint && <span className={cn("text-xs font-normal", i === 0 && ai ? "opacity-80" : "text-muted-foreground")}>{c.hint}</span>}
          </Button>
        ))}
        {onKeep && <Button type="button" variant="outline" disabled={busy} onClick={onKeep} className="h-11 rounded-xl">그대로 둘게요</Button>}
        {onOther && <Button type="button" variant="outline" disabled={busy} onClick={onOther} className="h-11 rounded-xl">다른 거예요</Button>}
        <Button type="button" variant="ghost" disabled={busy} onClick={onLater} className="h-11 rounded-xl text-muted-foreground">나중에</Button>
      </div>
    </li>
  );
}

/** AI가 보고 있는 동안, 또는 못 봤을 때 */
export function LookLine({ left, error, onRetry }: { left: number; error: string | null; onRetry: () => void }) {
  if (error) return <Retry busy={false} onRetry={onRetry}>{error}</Retry>;
  if (!left) return null;
  return <p role="status" className="flex items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm"><Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />AI가 {left.toLocaleString("ko-KR")}건을 보고 있어요. 다른 일을 하셔도 돼요.</p>;
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground [word-break:keep-all]">{children}</p>;
