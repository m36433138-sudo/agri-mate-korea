import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtMoney, parseMoney } from "./format";

/** 얀마 정산 화면들이 같이 쓰는 작은 칸들 */

export function Money({ label, value, onChange, nullable, className }: { label: string; value: number | null; onChange: (n: number | null) => void; nullable?: boolean; className?: string }) {
  return (
    <div className={className}>
      <Label className="text-[11px] text-muted-foreground">{label}</Label>
      <Input aria-label={label} inputMode="numeric" autoComplete="off" className="h-10 text-right tabular-nums" placeholder={nullable ? "-" : "0"}
        value={value == null || (!nullable && value === 0) ? "" : fmtMoney(value)} onChange={(e) => { const n = parseMoney(e.target.value); onChange(nullable ? n : n ?? 0); }} />
    </div>
  );
}

export type ChipTone = "amber" | "muted" | "ok" | "rose" | "sky";
const CHIP: Record<ChipTone, string> = {
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300", ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", muted: "bg-muted text-muted-foreground",
  rose: "bg-rose-500/15 text-rose-700 dark:text-rose-300", sky: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
};
export function Chip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${CHIP[tone]}`}>{children}</span>;
}
