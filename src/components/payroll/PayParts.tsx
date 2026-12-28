import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronLeft, ChevronRight, Info } from "lucide-react";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Input } from "@/components/ui/input";
import { monthLabel, readWon, shiftMonth, won } from "@/lib/payroll";
import { cn } from "@/lib/utils";

/** 「금액 가리기」를 켰는지 */
export const HideWon = createContext(false);
export function Won({ n, className, sign }: { n: number | null | undefined; className?: string; sign?: (n: number) => string }) {
  const hide = useContext(HideWon);
  return <span className={cn("whitespace-nowrap tabular-nums", className)}>{hide ? "●●●" : sign ? sign(n ?? 0) : won(n ?? 0)}</span>;
}

export const Card = ({ children, className }: { children: ReactNode; className?: string }) => <section className={cn("min-w-0 rounded-3xl border border-border/70 bg-card p-4 card-shadow sm:p-5", className)}>{children}</section>;
export const Tile = ({ label, children, sub }: { label: string; children: ReactNode; sub?: ReactNode }) => (
  <div className="min-w-0 rounded-2xl bg-foreground/[0.04] px-3.5 py-3">
    <p className="text-[13px] text-muted-foreground">{label}</p><p className="mt-0.5 truncate text-lg font-bold tabular-nums sm:text-xl">{children}</p>{sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
  </div>
);
const TONE = { warn: "bg-amber-500/10 text-amber-900 dark:text-amber-200", info: "bg-foreground/[0.04] text-muted-foreground", bad: "bg-red-500/10 text-red-800 dark:text-red-200", good: "bg-emerald-500/10 text-emerald-800 dark:text-emerald-200" };
export function Note({ tone = "info", children, className }: { tone?: keyof typeof TONE; children: ReactNode; className?: string }) {
  const Icon = tone === "warn" || tone === "bad" ? AlertTriangle : Info;
  return <div className={cn("flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed [word-break:keep-all]", TONE[tone], className)}><Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><div className="min-w-0 flex-1">{children}</div></div>;
}
export const Go = ({ to, children }: { to: string; children: ReactNode }) => <Link to={to} className="whitespace-nowrap font-semibold underline underline-offset-4">{children}</Link>;
export const Chip = ({ children, tone = "gray" }: { children: ReactNode; tone?: "gray" | "blue" | "amber" | "green" | "red" }) => (
  <span className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold",
    { gray: "bg-foreground/[0.07] text-muted-foreground", blue: "bg-sky-500/15 text-sky-800 dark:text-sky-300", amber: "bg-amber-500/15 text-amber-800 dark:text-amber-300", green: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300", red: "bg-red-500/15 text-red-800 dark:text-red-300" }[tone])}>{children}</span>
);

export function MonthStep({ month, onChange, max }: { month: string; onChange: (m: string) => void; max?: string }) {
  const btn = "grid h-11 w-11 shrink-0 place-items-center rounded-xl hover:bg-foreground/[0.06] disabled:opacity-30";
  return (
    <div className="flex h-11 items-center rounded-xl border bg-card">
      <button type="button" className={btn} aria-label="앞 달" onClick={() => onChange(shiftMonth(month, -1))}><ChevronLeft className="h-5 w-5" /></button>
      <span className="min-w-[7.5rem] flex-1 text-center text-[15px] font-bold tabular-nums">{monthLabel(month)}</span>
      <button type="button" className={btn} aria-label="다음 달" disabled={!!max && month >= max} onClick={() => onChange(shiftMonth(month, 1))}><ChevronRight className="h-5 w-5" /></button>
    </div>
  );
}

/** 휴대폰 전체 화면 창. 도우미 버튼은 없다 (급여 화면은 도우미가 읽지 않는다) */
export function PayDialog({ title, hint, onClose, onSave, saving, blocked = [], saveLabel, wide, children }: {
  title: string; hint?: ReactNode; onClose: () => void; onSave?: () => void; saving?: boolean; blocked?: string[]; saveLabel?: string; wide?: boolean; children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !saving) onClose(); }}>
      <DialogContent hideClose data-help-private className={cn("flex max-h-[92vh] flex-col", wide ? "sm:max-w-3xl" : "sm:max-w-xl", formDialogContentClass)} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={title} help={false} onClose={onClose} onSave={onSave ?? onClose} saving={saving} saveDisabled={blocked.length > 0} blockedReasons={blocked} saveLabel={saveLabel ?? (onSave ? "저장" : "확인")} />
        <div className={cn("min-h-0 flex-1 space-y-4 overflow-y-auto pb-4", formDialogBodyClass)}>
          <DialogDescription className={hint ? "text-sm leading-relaxed [word-break:keep-all]" : "sr-only"}>{hint ?? title}</DialogDescription>
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}
/** 금액 칸: 쉼표를 붙여 보여 주고, 빈 칸은 null */
export function WonInput({ value, onChange, label, placeholder, className, disabled }: { value: number | null; onChange: (n: number | null) => void; label: string; placeholder?: string; className?: string; disabled?: boolean }) {
  return <Input inputMode="numeric" aria-label={label} disabled={disabled} placeholder={placeholder} value={value == null ? "" : value.toLocaleString("ko-KR")} onChange={(e) => onChange(readWon(e.target.value))} className={cn("h-11 rounded-xl text-right tabular-nums", className)} />;
}
export const Field = ({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) => (
  <label className="block min-w-0 text-sm font-medium"><span className="mb-1 block">{label}</span>{children}{hint && <span className="mt-1 block text-xs font-normal leading-relaxed text-muted-foreground [word-break:keep-all]">{hint}</span>}</label>
);
export const selectClass = "h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base sm:text-sm";
