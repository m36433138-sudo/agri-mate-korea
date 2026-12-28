import { memo, useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, BarChart3, BookOpen, Briefcase, CalendarDays, ClipboardList, LibraryBig, Map as MapIcon, Package, Play, Signpost, Tractor, Truck, User, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { answerBlocks, type Block, type Inline, type Source } from "@/lib/ask";
import { openGuide } from "@/lib/guideBus";
import { isNativeApp } from "@/lib/nativeLocation";
import { cn } from "@/lib/utils";

const LOOK: Record<Source["kind"], LucideIcon> = {
  customer: User, machine: Tractor, repair: Wrench, part: Package, diagram: MapIcon, error: AlertTriangle, note: LibraryBig, book: BookOpen, board: ClipboardList,
  visits: Truck, calendar: CalendarDays, work: Briefcase, sales: BarChart3, receivables: Wallet, guide: Signpost, start: Play,
};
/** 근거 단추를 누르면: 화면을 옮긴다(옆 창은 닫는다). stay = 적던 창 위에 떠 있어 옮기지 않고 새 탭으로 */
export type RefOpen = { stay?: boolean; onLeave?: () => void };

function RefChip({ s, stay, onLeave }: { s: Source } & RefOpen) {
  const Icon = LOOK[s.kind] ?? BookOpen;
  const className = cn("mx-0.5 inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-left align-middle text-[13px] font-semibold leading-tight [text-indent:0]",
    s.kind === "start" ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90" : "border-primary/30 bg-primary/5 text-primary hover:bg-primary/15");
  const body = <><Icon className={cn("h-3.5 w-3.5 shrink-0", s.kind === "start" && "fill-current")} aria-hidden /><span className="min-w-0 max-w-[15rem] truncate">{s.label}</span></>;
  if (s.kind === "guide" && s.id && !stay) return <button type="button" className={className} onClick={() => openGuide(s.id!)}>{body}</button>;
  if (stay && isNativeApp()) return <button type="button" className={className} onClick={() => toast("적던 창을 먼저 저장하거나 닫아 주세요", { description: "지금 옮기면 적던 것이 사라져요. 닫은 뒤 다시 누르면 열려요." })}>{body}</button>;
  if (stay) return <a href={s.url} target="_blank" rel="noopener" title="새 탭에서 열려요 (적던 창은 그대로 있어요)" className={className}>{body}</a>;
  return <Link to={s.url} onClick={onLeave} className={className}>{body}</Link>;
}

const show = (line: Inline[], o: RefOpen): ReactNode => line.map((x, i) =>
  x.t === "ref" ? <RefChip key={i} s={x.source} {...o} />
    : x.t === "b" ? <b key={i} className="font-semibold">{x.s}</b>
    : x.t === "code" ? <code key={i} className="rounded bg-foreground/[0.07] px-1 py-0.5 font-mono text-[0.92em]">{x.s}</code>
    : <span key={i}>{x.s}</span>);

function BlockView({ b, o }: { b: Block; o: RefOpen }) {
  if ("line" in b) return <p className={b.t === "h" ? "pt-1 text-base font-bold" : undefined}>{show(b.line, o)}</p>;
  if (b.t === "table") return (
    <div className="-mx-1 overflow-x-auto rounded-xl border" tabIndex={0} role="region" aria-label="표">
      <table className="w-full border-collapse text-sm [overflow-wrap:normal]">
        <thead className="bg-muted/70 text-left text-[13px] text-muted-foreground"><tr>{b.head.map((c, i) => <th key={i} className="whitespace-nowrap px-3 py-2 font-semibold">{show(c, o)}</th>)}</tr></thead>
        <tbody>{b.rows.map((r, i) => <tr key={i} className="border-t">{r.map((c, j) => <td key={j} className={cn("px-3 py-2 align-top tabular-nums", j === 0 ? "whitespace-nowrap font-medium" : "min-w-[4.5rem]")}>{show(c, o)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
  let n = 0;
  return (
    <div role="list" className="space-y-1.5">
      {b.items.map((it, i) => {
        if (it.depth === 0 && it.n) n = it.n;
        return (
          <div key={i} role="listitem" className="flex gap-2" style={{ paddingLeft: it.depth * 18 }}>
            {it.n ? <span className="min-w-[1.4em] shrink-0 font-semibold tabular-nums text-primary">{it.depth === 0 ? n : it.n}.</span> : <span aria-hidden className="mt-[0.65em] h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/50" />}
            <span className="min-w-0 flex-1">{show(it.line, o)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** 답 글: 문단·목록·표와 누를 수 있는 근거 단추 */
export const AnswerText = memo(function AnswerText({ text, sources, live, stay, onLeave }: { text: string; sources: Source[]; live?: boolean } & RefOpen) {
  const blocks = useMemo(() => answerBlocks(text, sources, live), [text, sources, live]);
  return <div className="space-y-2.5 text-[15px] leading-relaxed [overflow-wrap:anywhere] [word-break:keep-all]">{blocks.map((b, i) => <BlockView key={i} b={b} o={{ stay, onLeave }} />)}</div>;
});
