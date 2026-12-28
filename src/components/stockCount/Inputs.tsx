import { useState } from "react";
import { Delete, Minus, Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { locProblem, suggestSpots, typeLoc } from "@/lib/stockCount";
import { cn } from "@/lib/utils";

const key = "flex h-[52px] items-center justify-center rounded-xl bg-foreground/[0.06] text-2xl font-semibold tabular-nums active:bg-foreground/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** 큰 숫자판. 첫 숫자를 누르면 원래 수를 지우고 새로 쓴다. fresh: 아직 안 누름 */
export function NumberPad({ value, fresh, onChange }: { value: number; fresh: boolean; onChange: (v: number) => void }) {
  const put = (d: number) => onChange(Math.min(99_999, (fresh ? 0 : value) * 10 + d));
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <button type="button" aria-label="하나 빼기" className={cn(key, "h-14 w-16")} disabled={value <= 0} onClick={() => onChange(Math.max(0, value - 1))}><Minus className="h-6 w-6" /></button>
        <p className="min-w-0 flex-1 text-center" aria-live="polite"><span className="text-[40px] font-bold leading-none tabular-nums">{value.toLocaleString("ko-KR")}</span><span className="ml-1 text-lg text-muted-foreground">개</span></p>
        <button type="button" aria-label="하나 더하기" className={cn(key, "h-14 w-16")} onClick={() => onChange(Math.min(99_999, Math.max(0, value) + 1))}><Plus className="h-6 w-6" /></button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => <button key={d} type="button" className={key} onClick={() => put(d)}>{d}</button>)}
        <button type="button" className={cn(key, "text-base font-bold text-destructive")} onClick={() => onChange(0)}>없어요</button>
        <button type="button" className={key} onClick={() => put(0)}>0</button>
        <button type="button" aria-label="한 글자 지우기" className={key} onClick={() => onChange(fresh ? 0 : Math.floor(value / 10))}><Delete className="h-6 w-6" /></button>
      </div>
    </div>
  );
}

/** 위치 적기: 이 창고에 있는 자리를 누르거나 직접 친다 (8자까지) */
export function LocInput({ value, onChange, spots, near, label, autoFocus, id }: { value: string; onChange: (v: string) => void; spots: string[]; /** 앞뒤 자리를 추천할 기준 */ near: string | null; label: string; autoFocus?: boolean; id: string }) {
  const problem = locProblem(value), tips = suggestSpots(spots, value === (near ?? "") ? "" : value, near);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="relative">
        <Input id={id} value={value} onChange={(e) => onChange(typeLoc(e.target.value))} autoFocus={autoFocus} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="예: Q1-4" aria-invalid={!!problem}
          className="h-14 rounded-xl pr-12 text-2xl font-bold placeholder:text-base placeholder:font-normal" />
        {value && <button type="button" aria-label="위치 지우기" onClick={() => onChange("")} className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground"><X className="h-5 w-5" /></button>}
      </div>
      {problem && <p className="text-sm font-medium text-destructive">{problem}</p>}
      {tips.length > 0 && <div className="flex flex-wrap gap-1.5">{tips.map((t) => <button key={t} type="button" onClick={() => onChange(t)} className="min-h-11 rounded-xl border bg-card px-3 text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t}</button>)}</div>}
    </div>
  );
}

/** 지금 서 있는 자리: 한 줄로 보이고, 다르면 「바꾸기」로 편다 */
export function HereLine({ value, onChange, spots, near, id }: { value: string; onChange: (v: string) => void; spots: string[]; near: string | null; id: string }) {
  const [open, setOpen] = useState(!value);
  if (open) return <LocInput id={id} label="어느 자리에 있어요?" value={value} onChange={onChange} spots={spots} near={near} autoFocus={!value} />;
  return (
    <div className="flex min-h-12 items-center gap-2 rounded-xl border px-3"><span className="text-sm text-muted-foreground">이 자리</span><b className="min-w-0 flex-1 truncate text-lg">{value}</b>
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 px-2 text-sm font-semibold text-primary underline underline-offset-4">바꾸기</button></div>
  );
}
