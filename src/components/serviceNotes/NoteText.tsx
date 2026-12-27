import type { Bit, NoteBlock, NoteRow, Wire } from "@/lib/noteText";
import { WIRE_COLORS } from "@/lib/noteText";
import { cn } from "@/lib/utils";

/** 전선 한 토막 그림: 바탕색에 줄 색 */
export function WireSwatch({ base, stripe, className }: Pick<Wire, "base" | "stripe"> & { className?: string }) {
  return (
    <span aria-hidden className={cn("relative inline-block h-2.5 w-6 shrink-0 overflow-hidden rounded-full ring-1 ring-inset ring-black/25 dark:ring-white/35", className)} style={{ background: WIRE_COLORS[base] }}>
      {stripe && <span className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2" style={{ background: WIRE_COLORS[stripe] }} />}
    </span>
  );
}

type WirePick = { /** 그림에 짚여 있는 선인지 */ can: (no: string) => boolean; on: string | null; pick: (no: string) => void };

/** 전선: 색 그림 + 색 이름 + 선 번호. 회로도 그림에 짚여 있는 선은 누르면 그림에서 찾아 준다 */
function WireChip({ w, wires }: { w: Wire; wires?: WirePick }) {
  const can = !!w.no && !!wires?.can(w.no), on = can && wires!.on === w.no;
  const inner = (
    <>
      <WireSwatch base={w.base} stripe={w.stripe} />
      <span>{w.stripe ? `${w.base}/${w.stripe}` : w.base}</span>
      {w.no && <span className="font-mono text-[0.85em] font-semibold tracking-tight text-muted-foreground">{w.no}</span>}
    </>
  );
  const box = "mx-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 align-baseline text-[0.93em] leading-6";
  return can
    ? <button type="button" aria-pressed={on} title={`${w.no} 선을 그림에서 보기`} onClick={() => wires!.pick(w.no!)} className={cn(box, "bg-card hover:border-primary", on ? "border-amber-500 bg-amber-500/15 ring-1 ring-amber-500" : "border-primary/40")}>{inner}</button>
    : <span className={cn(box, "bg-card")}>{inner}</span>;
}

export function Bits({ bits, wires, flat }: { bits: readonly Bit[]; wires?: WirePick; /** 목록의 한 줄 미리보기: 전선을 글자처럼 가볍게 */ flat?: boolean }) {
  return (
    <>
      {bits.map((b, i) => b.t !== "wire" ? (b.t === "value" ? <b key={i} className="font-semibold tabular-nums">{b.text}</b> : <span key={i}>{b.text}</span>)
        : flat ? <span key={i} className="whitespace-nowrap"><WireSwatch base={b.base} stripe={b.stripe} className="mr-0.5 h-2 w-4" />{b.stripe ? `${b.base}/${b.stripe}` : b.base}</span>
        : <WireChip key={i} w={b} wires={wires} />)}
    </>
  );
}

const Row = ({ r, wires }: { r: NoteRow; wires?: WirePick }) => (
  <li className={cn("px-3 py-2", r.label && "sm:grid sm:grid-cols-[minmax(6.5rem,32%)_1fr] sm:gap-3")}>
    {r.label && <p className="font-semibold leading-6"><Bits bits={r.label} wires={wires} /></p>}
    {r.cells
      ? <dl className={cn("grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-5", r.label && "mt-1 sm:mt-0")}>{r.cells.map((c) => <div key={c.k} className="flex items-baseline justify-between gap-2 border-b border-dashed py-1 leading-6"><dt className="text-muted-foreground">{c.k}</dt><dd className="font-semibold tabular-nums">{c.v}</dd></div>)}</dl>
      : r.side
      ? <ol className={cn("flex flex-wrap gap-1.5", r.label && "mt-1 sm:mt-0")}>{r.parts.map((p, i) => <li key={i} className="rounded-md border bg-card px-2 leading-7"><Bits bits={p} wires={wires} /></li>)}</ol>
      : r.parts.length > 1
      ? <ul className={cn("space-y-1", r.label && "mt-1 border-l-2 border-border pl-2.5 sm:mt-0")}>{r.parts.map((p, i) => <li key={i} className="leading-6"><Bits bits={p} wires={wires} /></li>)}</ul>
      : <p className={cn("leading-6", r.label && "mt-0.5 sm:mt-0")}><Bits bits={r.parts[0]} wires={wires} /></p>}
  </li>
);

/** 정비 자료의 글: 「이름: 내용」은 표로, 순서는 번호로, 덧붙인 말은 따로 */
export function NoteText({ blocks, wires }: { blocks: readonly NoteBlock[]; wires?: WirePick }) {
  return (
    <div className="space-y-2.5 text-[15px] leading-relaxed [overflow-wrap:anywhere] sm:text-sm">
      {blocks.map((b, i) => b.t === "rows" ? (
        <ul key={i} className="divide-y overflow-hidden rounded-xl border bg-muted/25">{b.rows.map((r, j) => <Row key={j} r={r} wires={wires} />)}</ul>
      ) : b.t === "steps" ? (
        <ol key={i} className="space-y-2">
          {b.steps.map((s, j) => (
            <li key={j} className="flex gap-2.5"><span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold tabular-nums text-primary">{s.no}</span><p className="min-w-0 flex-1"><Bits bits={s.bits} wires={wires} /></p></li>
          ))}
        </ol>
      ) : b.t === "ours" ? (
        <p key={i} className="rounded-xl bg-amber-500/10 px-3 py-2"><b className="mr-1 font-semibold text-amber-700 dark:text-amber-300">덧붙임</b><Bits bits={b.bits} wires={wires} /></p>
      ) : <p key={i}><Bits bits={b.bits} wires={wires} /></p>)}
    </div>
  );
}
