import { dayWord, md, plusDays } from "@/lib/boardJob";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";

const chip = "min-h-10 rounded-xl border px-3 text-sm font-semibold transition-colors disabled:opacity-50";

/** 날짜 고르기: 가까운 날은 한 번에, 먼 날은 달력으로 */
export function DayPick({ value, onPick, label, days = [0, 1, 2, 3], disabled, clearLabel }: {
  value: string | null | undefined; onPick: (d: string | null) => void; label: string; days?: number[]; disabled?: boolean;
  /** 주면 「지우기」 단추가 생긴다 */
  clearLabel?: string;
}) {
  const today = todayKst(), list = days.map((n) => plusDays(today, n));
  const other = !!value && !list.includes(value);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {list.map((d) => (
        <button key={d} type="button" disabled={disabled} aria-pressed={value === d} onClick={() => { if (value !== d) onPick(d); }}
          className={cn(chip, value === d ? "border-primary bg-primary/10 text-primary" : "bg-card hover:border-primary/50")}>{dayWord(d, today)}</button>
      ))}
      <label className={cn(chip, "relative inline-flex cursor-pointer items-center", other ? "border-primary bg-primary/10 text-primary" : "bg-card", disabled && "opacity-50")}>
        {other ? md(value!) : "다른 날"}
        <input type="date" aria-label={`${label} 달력`} disabled={disabled} min={today} value={value ?? ""} onChange={(e) => { if (e.target.value && e.target.value !== value) onPick(e.target.value); }}
          onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* 달력을 못 여는 브라우저 */ } }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
      {clearLabel && value && <button type="button" disabled={disabled} onClick={() => onPick(null)} className="min-h-10 px-2 text-sm text-muted-foreground underline-offset-2 hover:underline">{clearLabel}</button>}
    </div>
  );
}
