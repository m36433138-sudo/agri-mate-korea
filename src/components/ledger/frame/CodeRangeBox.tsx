import { useState } from "react";
import { ListFilter } from "lucide-react";
import type { Chart, ChartAccount } from "@/lib/chart";
import { cn } from "@/lib/utils";
import { CodeHelp } from "./CodeHelp";
import { codeRangeText, inCodeRange, parseCodeRange, type CodeRange } from "./codeRange";

export type CodeRangeBoxProps = {
  kind: "account" | "partner";
  chart?: Chart;
  /** 고른 구간. 없으면 null (모두) */
  value: CodeRange | null;
  onChange: (range: CodeRange | null) => void;
  label?: string;
  placeholder?: string;
  className?: string;
};
/** 구간 안의 계정 (장부를 읽을 열쇠는 chart.keysOf(a.code) 로) */
export const accountsInRange = (chart: Chart | undefined, range: CodeRange | null | undefined): ChartAccount[] => (chart ? chart.list.filter((a) => inCodeRange(a.code, range)) : []);

/**
 * 조회 조건의 코드 구간 칸: 「102~110」 을 치고 Enter, 또는 F2 나 오른쪽 단추로 코드도움 창을 열어 Shift 로 처음과 끝을 고른다.
 * 비우면 모두. 읽을 수 없는 글은 붉게 보이고 앞의 값을 둔다.
 */
export function CodeRangeBox({ kind, chart, value, onChange, label = kind === "account" ? "계정 구간" : "거래처 구간", placeholder = kind === "account" ? "계정 101~110" : "거래처 코드 구간", className }: CodeRangeBoxProps) {
  const [text, setText] = useState<string | null>(null), [help, setHelp] = useState(false);
  const bad = text !== null && text.trim() !== "" && !parseCodeRange(text);
  const settle = () => { if (text === null) return; if (!text.trim()) onChange(null); else { const r = parseCodeRange(text); if (r) onChange(r); else return; } setText(null); };
  return (
    <div className={cn("relative min-w-0 md:w-44", className)}>
      <input type="text" aria-label={label} aria-invalid={bad || undefined} autoComplete="off" inputMode="text" placeholder={placeholder} value={text ?? codeRangeText(value)}
        onChange={(e) => setText(e.target.value)} onBlur={settle} onDoubleClick={() => setHelp(true)}
        onKeyDown={(e) => { if (e.key === "F2") { e.preventDefault(); e.stopPropagation(); setHelp(true); } else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); settle(); } else if (e.key === "Escape" && text !== null) { e.preventDefault(); setText(null); } }}
        className={cn("h-11 w-full rounded-xl border bg-card pl-3 pr-10 text-base tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:rounded-[8px] md:pl-2.5 md:pr-8 md:text-[13px]", bad && "border-destructive")} />
      <button type="button" aria-label={`${label} 코드도움`} title="코드도움 (F2)" onClick={() => setHelp(true)} className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground md:h-7 md:w-7"><ListFilter className="h-3.5 w-3.5" /></button>
      {help && <CodeHelp kind={kind} chart={chart} open onOpenChange={(o) => { if (!o) setHelp(false); }} query={text ?? codeRangeText(value)} onRange={(r) => { onChange(r); setText(null); }} />}
    </div>
  );
}
