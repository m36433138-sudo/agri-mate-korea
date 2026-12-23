import { Check, HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { badgeOf, boxOfMark, markWho, type PhotoMark } from "@/lib/photoMatch";

const tone = (m: Pick<PhotoMark, "status">) => (m.status === "확인함" ? "bg-emerald-600 text-white" : "bg-amber-400 text-black");

/**
 * 사진 위의 번호표와 부품 네모. 네모가 있으면 번호표는 부품을 가리지 않게 모서리에 붙는다.
 * onPick이 없으면 누르기는 바깥(확대 칸)에서 처리한다. numbers = 번호를 매기는 목록(일부만 보일 때)
 */
export function MarkDots({ marks, numbers = marks, selected, faded, onPick }: { marks: PhotoMark[]; numbers?: PhotoMark[]; selected?: string | null; faded?: boolean; onPick?: (m: PhotoMark) => void }) {
  return (
    <>
      {marks.map((m) => {
        const b = boxOfMark(m), on = selected === m.id;
        return b && (
          <span key={`area-${m.id}`} className={cn("pointer-events-none absolute rounded-md border-2 shadow-[0_0_0_1px_#fff,inset_0_0_0_1px_#fff]", m.status === "확인함" ? "border-emerald-600" : "border-amber-400",
            on ? "z-10 border-[3px] ring-4 ring-primary/70" : faded ? "opacity-30" : "opacity-80")} style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }} />
        );
      })}
      {marks.map((m) => {
        const i = numbers.indexOf(m), at = badgeOf(m);
        const on = selected === m.id;
        const cls = cn("absolute z-10 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold tabular-nums shadow-md",
          tone(m), on && "z-20 ring-4 ring-primary/70", faded && !on && "opacity-50");
        const style = { left: `${at.x}%`, top: `${at.y}%` };
        return onPick
          ? <button key={m.id} type="button" className={cn(cls, "before:absolute before:-inset-2.5 before:content-['']")} style={style} onClick={(e) => { e.stopPropagation(); onPick(m); }}
              aria-label={`${i + 1}번 ${m.part_name ?? ""} ${m.part_code} ${m.status}`}>{i + 1}</button>
          : <span key={m.id} className={cn(cls, "pointer-events-none")} style={style}>{i + 1}</span>;
      })}
    </>
  );
}

export function StatusChip({ status }: { status: PhotoMark["status"] }) {
  return status === "확인함"
    ? <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"><Check className="h-3 w-3" /> 확인함</span>
    : <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300"><HelpCircle className="h-3 w-3" /> 추정</span>;
}

/** 사진에서 맞춘 부품 목록 (번호 = 사진 위의 점) */
export function MarkList({ marks, selected, onPick, className }: { marks: PhotoMark[]; selected?: string | null; onPick: (m: PhotoMark) => void; className?: string }) {
  return (
    <ul className={cn("divide-y divide-border/60", className)}>
      {marks.map((m, i) => (
        <li key={m.id}>
          <button type="button" onClick={() => onPick(m)} aria-pressed={selected === m.id}
            className={cn("flex w-full items-center gap-2.5 px-1 py-2.5 text-left transition-colors hover:bg-muted/60", selected === m.id && "bg-primary/10")}>
            <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums", tone(m))}>{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{m.part_name || m.part_code}</span>
              <span className="block truncate text-xs text-muted-foreground"><span className="font-mono">{m.part_code}</span> · {markWho(m)}</span>
              {m.note && <span className="block truncate text-xs text-muted-foreground">메모 · {m.note}</span>}
            </span>
            <StatusChip status={m.status} />
          </button>
        </li>
      ))}
    </ul>
  );
}
