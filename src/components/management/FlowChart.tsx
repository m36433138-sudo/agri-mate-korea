import { useState, type PointerEvent } from "react";
import { dayLabel } from "@/lib/due";
import { FLOW_LABEL, type FlowRow, type FlowView } from "@/lib/management";

const W = 340, H = 140, TOP = 10, BASE = 116;

/** 앞으로 60일 통장 잔액 (예상). 돈이 드나드는 날마다 계단처럼 바뀐다. 누르거나 밀면 그날 잔액이 위에 보인다 */
export function FlowChart({ view, rows, today, won }: { view: FlowView; rows: FlowRow[]; today: string; won: (n: number) => string }) {
  const { points, low } = view;
  const [at, setAt] = useState<number | null>(null);
  const lowAt = points.findIndex((p) => p.on === low.on);
  const i = at ?? points.length - 1, p = points[i];
  const max = Math.max(...points.map((x) => x.balance), 0), min = Math.min(low.balance, 0), span = max - min || 1;
  const x = (n: number) => 6 + (n / (points.length - 1)) * (W - 12), y = (v: number) => TOP + ((max - v) / span) * (BASE - TOP);
  const line = points.map((q, n) => (n === 0 ? `M${x(0)},${y(q.balance)}` : `H${x(n)} V${y(q.balance)}`)).join(" ");
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(points.length - 1, Math.round((((e.clientX - r.left) / r.width) * W - 6) / (W - 12) * (points.length - 1)))));
  };
  const day = rows.filter((r) => r.kind !== "maturity" && (r.on < today ? today : r.on) === p.on);
  return (
    <div>
      <div className="min-h-[42px] text-[13px]" aria-live="polite">
        <span className="flex flex-wrap items-baseline gap-x-2"><b className="text-[15px] tabular-nums">{won(p.balance)}</b><span className="text-muted-foreground">{dayLabel(p.on, today)} 예상</span></span>
        <span className="block truncate text-xs text-muted-foreground">{day.length ? day.map((r) => `${FLOW_LABEL[r.kind]} ${r.amt > 0 ? "+" : "−"}${won(Math.abs(r.amt))}`).join(", ") : at == null ? "그림을 누르면 그날 잔액이 보여요" : "이날은 적힌 것이 없어요"}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full cursor-crosshair touch-pan-y" role="img" aria-label="앞으로 60일 통장 잔액 예상 그림. 숫자는 아래 목록에 있어요" onPointerMove={pick} onPointerDown={pick} onPointerLeave={(e) => { if (e.pointerType === "mouse") setAt(null); }}>
        <line x1={0} x2={W} y1={y(0) + 0.5} y2={y(0) + 0.5} className="stroke-border" strokeWidth={1} />
        <path d={`${line} V${y(0)} H${x(0)} Z`} className="fill-[#257de0]/10 dark:fill-[#338ced]/10" />
        <path d={line} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-[#257de0] dark:stroke-[#338ced]" />
        {at != null && <line x1={x(i)} x2={x(i)} y1={TOP - 6} y2={BASE} className="stroke-muted-foreground" strokeWidth={1} />}
        {low.balance < points[0].balance && at == null && lowAt < points.length - 6 && (
          <g><circle cx={x(lowAt)} cy={y(low.balance)} r={4} strokeWidth={2} className={low.balance < 0 ? "fill-[#dc3c3d] stroke-card" : "fill-[#257de0] stroke-card dark:fill-[#338ced]"} />
            <text x={Math.min(Math.max(x(lowAt), 44), W - 44)} y={Math.max(y(low.balance) - 8, 10)} textAnchor="middle" className="fill-foreground text-[10px] font-semibold">가장 적은 날 {won(low.balance)}</text></g>
        )}
        <circle cx={x(i)} cy={y(p.balance)} r={4} strokeWidth={2} className="fill-[#257de0] stroke-card dark:fill-[#338ced]" />
        {[0, 30, points.length - 1].map((n) => <text key={n} x={x(n)} y={H - 6} textAnchor={n === 0 ? "start" : n === points.length - 1 ? "end" : "middle"} className="fill-muted-foreground text-[10px]">{n === 0 ? "오늘" : `${n}일 뒤`}</text>)}
      </svg>
    </div>
  );
}
