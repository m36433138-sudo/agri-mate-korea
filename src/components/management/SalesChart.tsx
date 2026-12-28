import { useState } from "react";
import { SALE_KINDS, type Overview, type SaleKind } from "@/lib/management";
import { cn } from "@/lib/utils";

/** 색은 늘 같은 것을 뜻한다: 기계 파랑, 수리 주황, 부품 청록 (색을 가려 못 보는 사람도 갈라 보이는지 확인한 값) */
const FILL: Record<SaleKind, string> = { machine: "fill-[#257de0] dark:fill-[#338ced]", repair: "fill-[#f47230] dark:fill-[#e76624]", part: "fill-[#00b894] dark:fill-[#00a888]" };
const DOT: Record<SaleKind, string> = { machine: "bg-[#257de0] dark:bg-[#338ced]", repair: "bg-[#f47230] dark:bg-[#e76624]", part: "bg-[#00b894] dark:bg-[#00a888]" };
const W = 340, H = 132, BASE = 112;

/** 열세 달 매출 막대. 누르거나 올리면 그 달 숫자가 위에 보인다 */
export function SalesChart({ months, won }: { months: NonNullable<Overview["sales"]>["months"]; won: (n: number) => string }) {
  const [at, setAt] = useState(months.length - 1);
  const sum = (m: (typeof months)[number]) => SALE_KINDS.reduce((n, k) => n + m[k.key], 0);
  const max = Math.max(...months.map(sum), 1), slot = W / months.length, bw = Math.min(18, slot - 6);
  const cur = months[Math.min(at, months.length - 1)];
  const label = (ym: string) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`;
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px]" aria-live="polite">
        <b className="text-[15px] tabular-nums">{won(sum(cur))}</b><span className="text-muted-foreground">{label(cur.ym)}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {SALE_KINDS.map((k) => <span key={k.key} className="inline-flex items-center gap-1.5"><span className={cn("h-2.5 w-2.5 rounded-[3px]", DOT[k.key])} />{k.label} <b className="font-semibold tabular-nums text-foreground">{won(cur[k.key])}</b></span>)}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full touch-pan-y" role="img" aria-label="달마다 매출 막대 그림. 숫자는 아래 표에 있어요">
        <line x1={0} x2={W} y1={BASE + 0.5} y2={BASE + 0.5} className="stroke-border" strokeWidth={1} />
        {months.map((m, i) => {
          const x = i * slot + (slot - bw) / 2;
          let y = BASE;
          const parts = SALE_KINDS.map((k) => ({ k: k.key, h: (m[k.key] / max) * (BASE - 8) })).filter((p) => p.h > 0);
          return (
            <g key={m.ym} onPointerEnter={() => setAt(i)} onClick={() => setAt(i)} className="cursor-pointer">
              <rect x={i * slot} y={0} width={slot} height={H} className={i === at ? "fill-foreground/[0.05]" : "fill-transparent"} rx={6} />
              {parts.map((p, n) => {
                const h = Math.max(p.h, 1.5), top = n === parts.length - 1, r = top ? Math.min(4, h) : 0, gap = n > 0 ? 1.5 : 0;
                y -= h;
                const y0 = y, y1 = y + h - gap;
                return <path key={p.k} className={FILL[p.k]} d={`M${x},${y1} V${y0 + r} Q${x},${y0} ${x + r},${y0} H${x + bw - r} Q${x + bw},${y0} ${x + bw},${y0 + r} V${y1} Z`} />;
              })}
              {(i % 3 === (months.length - 1) % 3) && <text x={i * slot + slot / 2} y={H - 6} textAnchor="middle" className="fill-muted-foreground text-[10px]">{Number(m.ym.slice(5))}월</text>}
            </g>
          );
        })}
      </svg>
      <details className="mt-1">
        <summary className="flex min-h-9 cursor-pointer items-center text-xs text-muted-foreground">표로 보기</summary>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs tabular-nums">
            <thead><tr className="text-muted-foreground"><th className="py-1 text-left font-medium">달</th>{SALE_KINDS.map((k) => <th key={k.key} className="font-medium">{k.label}</th>)}</tr></thead>
            <tbody>{[...months].reverse().map((m) => <tr key={m.ym} className="border-t"><td className="whitespace-nowrap py-1.5 text-left">{m.ym.slice(2).replace("-", ".")}</td>{SALE_KINDS.map((k) => <td key={k.key} className="whitespace-nowrap pl-2">{won(m[k.key])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
