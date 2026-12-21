import type { ReactNode } from "react";
import { ArrowLeftRight, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** 통장·자금에서 같이 쓰는 작은 칸들 */
export function CrossBadge() {
  return <Badge variant="outline" className="text-xs gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
    title="거래한 사업장과 돈이 오간 통장의 사업자가 달라요"><TriangleAlert className="h-3 w-3" />다른 사업자 통장</Badge>;
}
export function InterBadge({ inter }: { inter: boolean }) {
  return <Badge variant="outline" className={cn("text-xs gap-1", inter ? "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300" : "text-muted-foreground")}>
    <ArrowLeftRight className="h-3 w-3" />{inter ? "사업자간 이체" : "통장 간 이체"}</Badge>;
}

export function Chip({ on, onClick, children, disabled }: { on: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} disabled={disabled}
      className={cn("shrink-0 min-h-9 px-3 rounded-full border text-sm disabled:opacity-50", on ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>{children}</button>
  );
}

/** 쉼표가 찍히는 금액 칸 (빼기는 minus 를 켠 칸만: 마이너스 통장) */
export function MoneyInput({ value, onChange, label, className, placeholder = "0", minus, disabled }: {
  value: string; onChange: (v: string) => void; label: string; className?: string; placeholder?: string; minus?: boolean; disabled?: boolean;
}) {
  return (
    <Input disabled={disabled} inputMode={minus ? "text" : "numeric"} aria-label={label} placeholder={placeholder} value={value} autoComplete="off" className={cn("text-right tabular-nums", className)}
      onChange={(e) => {
        const neg = minus && e.target.value.trim().startsWith("-"), d = e.target.value.replace(/[^0-9]/g, "").slice(0, 13);
        onChange((neg ? "-" : "") + (d ? Number(d).toLocaleString("ko-KR") : ""));
      }} />
  );
}
