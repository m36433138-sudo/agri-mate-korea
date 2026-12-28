import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { columnsText, pickRange } from "@/lib/stockCount";
import { cn } from "@/lib/utils";

/**
 * 열 고르기: 「A열부터 C열까지」를 한 번에, 또는 하나씩 눌러서.
 * 순서는 화면에 보이는 열 순서 그대로라 A 다음이 AA 여도 헷갈리지 않는다.
 */
export function ColumnPicker({ columns, value, onChange }: { columns: { key: string; sub?: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const order = columns.map((c) => c.key), on = new Set(value);
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const range = (a: string, b: string) => { setFrom(a); setTo(b); if (a && b) onChange(pickRange(order, a, b)); };
  const pick = (label: string, v: string, set: (v: string) => void) => (
    <Select value={v || undefined} onValueChange={set}>
      <SelectTrigger aria-label={label} className="h-11 min-w-0 flex-1 rounded-xl bg-card"><SelectValue placeholder={label} /></SelectTrigger>
      <SelectContent className="max-h-72">{order.map((c) => <SelectItem key={c} value={c} className="min-h-10">{c}</SelectItem>)}</SelectContent>
    </Select>
  );
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-1.5 text-sm">
        {pick("시작 열", from, (v) => range(v, to || v))}<span className="shrink-0">부터</span>
        {pick("끝 열", to, (v) => range(from || v, v))}<span className="shrink-0">까지</span>
      </div>
      <div className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto rounded-xl border bg-muted/30 p-2" role="group" aria-label="열 하나씩 고르기">
        {columns.map((c) => (
          <button key={c.key} type="button" aria-pressed={on.has(c.key)} onClick={() => onChange(order.filter((k) => (k === c.key ? !on.has(k) : on.has(k))))}
            className={cn("min-h-10 min-w-11 rounded-lg border px-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", on.has(c.key) ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground")}>
            {c.key}{c.sub && <span className="ml-1 text-[11px] font-normal opacity-80">{c.sub}</span>}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="min-w-0 truncate">{value.length ? <><b>{columnsText(value, order)}</b> · {value.length}개 열</> : <span className="text-muted-foreground">고른 열이 없어요</span>}</span>
        <span className="flex shrink-0 gap-1">
          <Button type="button" variant="ghost" size="sm" className="h-9" onClick={() => onChange(order)}>전체</Button>
          <Button type="button" variant="ghost" size="sm" className="h-9" disabled={!value.length} onClick={() => { setFrom(""); setTo(""); onChange([]); }}>비우기</Button>
        </span>
      </div>
    </div>
  );
}
