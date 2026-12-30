import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { WAIT_PICKS, WORK_KINDS, hoursOf, toggleWait, type WorkKind } from "@/lib/boardKind";
import { cn } from "@/lib/utils";

const pill = "min-h-11 rounded-xl border px-2 text-sm font-semibold transition-colors disabled:opacity-50";
const on = "border-primary bg-primary/10 text-primary", off = "border-border/70 bg-card text-muted-foreground hover:text-foreground";

/** 기계 사용시간 (숫자만) */
export function HoursInput({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  const n = hoursOf(value);
  return (
    <div className="flex items-center gap-2">
      <Input id={id} inputMode="numeric" value={n ? n.toLocaleString("ko-KR") : ""} onChange={(e) => onChange(String(hoursOf(e.target.value) ?? ""))}
        placeholder="계기판에 나온 시간" aria-label="기계 사용시간" className="h-11 text-base tabular-nums" />
      <span className="shrink-0 text-sm">시간</span>
    </div>
  );
}

/** 하는 일: 수리 / 새기계 세팅 / 분해수리 */
export function KindPick({ value, onPick, disabled }: { value: WorkKind; onPick: (k: WorkKind) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="하는 일" className="grid grid-cols-3 gap-1.5">
      {WORK_KINDS.map((k) => (
        <button key={k.key} type="button" role="radio" aria-checked={value === k.key} disabled={disabled} onClick={() => onPick(k.key)} className={cn(pill, value === k.key ? on : off)}>{k.label}</button>
      ))}
    </div>
  );
}

/** 기다리는 부품: 자주 늦는 것은 눌러서, 그 밖은 적어서 */
export function WaitField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const has = value.split(/[,·]/).map((x) => x.trim());
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {WAIT_PICKS.map((w) => <button key={w} type="button" aria-pressed={has.includes(w)} onClick={() => onChange(toggleWait(value, w))} className={cn(pill, "min-h-10 px-3", has.includes(w) ? on : off)}>{w}</button>)}
      </div>
      <div className="relative">
        <Input value={value} onChange={(e) => onChange(e.target.value)} maxLength={200} placeholder="다른 것은 여기에 적어요" aria-label="기다리는 부품" className="h-11 pr-11" />
        {value && <button type="button" onClick={() => onChange("")} aria-label="기다리는 부품 비우기" className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
      </div>
    </div>
  );
}
