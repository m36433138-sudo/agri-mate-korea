import { Check, ChevronRight, HelpCircle, ImageOff } from "lucide-react";
import { useDiagramThumbUrls, type Diagram } from "@/hooks/useDiagrams";
import { figLabel } from "@/lib/diagramBook";
import { cn } from "@/lib/utils";
import { badgeOf, boxOfMark, linkedSheets, markWho, type PhotoMark } from "@/lib/photoMatch";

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

/** 사진과 이어진 도면으로 바로 가기: 맞춘 부품이 실린 도면마다 한 장 */
export function LinkedSheets({ marks, sheetOf, onOpen }: { marks: PhotoMark[]; sheetOf: (id: string) => Diagram | undefined; onOpen: (d: Diagram) => void }) {
  const list = linkedSheets(marks).flatMap((s) => { const d = sheetOf(s.id); return d ? [{ ...s, d }] : []; });
  const thumbOf = useDiagramThumbUrls(list.map((s) => s.d.image_path));
  if (!list.length) return null;
  return (
    <nav aria-label="연관된 도면">
      <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">연관된 도면 {list.length}장</h3>
      <ul className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {list.map(({ d, parts }) => {
          const f = figLabel(d.title, d.model_name), url = thumbOf(d.image_path), name = `${f.no ? `Fig.${f.no} ` : ""}${f.name}`;
          return (
            <li key={d.id} className="shrink-0">
              <button type="button" onClick={() => onOpen(d)} aria-label={`${name} 도면 열기, 맞춘 부품 ${parts.map((p) => p.name).join(", ")}`}
                className="flex h-14 max-w-64 items-center gap-2.5 rounded-xl border bg-card py-1.5 pl-1.5 pr-2 text-left transition-colors hover:border-primary/60 hover:bg-primary/5">
                <span className="flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white">
                  {url ? <img src={url} alt="" className="h-full w-full object-contain" /> : <ImageOff className="h-4 w-4 text-slate-300" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{name}</span>
                  <span className="block truncate text-xs text-muted-foreground">맞춘 부품 {parts.length}개</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
