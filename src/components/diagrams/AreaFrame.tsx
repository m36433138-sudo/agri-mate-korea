import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { cropTo, pullCorner, type Box, type Corner } from "@/lib/photoMatch";

const CORNERS: { at: Corner; name: string; cls: string }[] = [
  { at: "nw", name: "왼쪽 위", cls: "-left-2.5 -top-2.5 cursor-nwse-resize before:-left-6 before:-top-6 before:bottom-0 before:right-0" },
  { at: "ne", name: "오른쪽 위", cls: "-right-2.5 -top-2.5 cursor-nesw-resize before:-right-6 before:-top-6 before:bottom-0 before:left-0" },
  { at: "sw", name: "왼쪽 아래", cls: "-bottom-2.5 -left-2.5 cursor-nesw-resize before:-bottom-6 before:-left-6 before:right-0 before:top-0" },
  { at: "se", name: "오른쪽 아래", cls: "-bottom-2.5 -right-2.5 cursor-nwse-resize before:-bottom-6 before:-right-6 before:left-0 before:top-0" },
];
const SMALLEST = 26; // px
const pct = (b: Box) => ({ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` });

/** 부품이 차지하는 네모. 둘레를 어둡게 해 그 부품만 도드라지고, onChange가 있으면 네 모서리를 끌어 크기를 맞춘다 (ZoomPane 바로 안에 둔다) */
export function AreaFrame({ box, onChange, dim = true, tone = "border-primary", what, children }: {
  box: Box; onChange?: (b: Box) => void; dim?: boolean; tone?: string; what: string; children?: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const held = useRef<{ dx: number; dy: number } | null>(null);
  const page = () => el.current!.parentElement!.getBoundingClientRect();
  const least = (r: DOMRect) => ({ w: (SMALLEST / r.width) * 100, h: (SMALLEST / r.height) * 100 });
  const down = (e: PointerEvent<HTMLButtonElement>, c: Corner) => {
    const r = el.current!.getBoundingClientRect();
    held.current = { dx: e.clientX - (c.endsWith("w") ? r.left : r.right), dy: e.clientY - (c.startsWith("n") ? r.top : r.bottom) };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent, c: Corner) => {
    if (!held.current) return;
    const r = page();
    onChange!(pullCorner(box, c, { x: ((e.clientX - held.current.dx - r.left) / r.width) * 100, y: ((e.clientY - held.current.dy - r.top) / r.height) * 100 }, least(r)));
  };
  const key = (e: KeyboardEvent, c: Corner) => {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [0, 0];
    if (!dx && !dy) return;
    e.preventDefault();
    const r = page();
    onChange!(pullCorner(box, c, { x: (c.endsWith("w") ? box.x : box.x + box.w) + (dx * 600) / r.width, y: (c.startsWith("n") ? box.y : box.y + box.h) + (dy * 600) / r.height }, least(r)));
  };
  const drop = () => { held.current = null; };
  return (
    <div ref={el} className={cn("pointer-events-none absolute z-20 rounded-md border-[3px]", tone)} style={{ ...pct(box), boxShadow: `0 0 0 1.5px #fff${dim ? ", 0 0 0 5000px rgb(0 0 0 / 0.42)" : ""}` }}>
      {children}
      {onChange && CORNERS.map((c) => (
        <button key={c.at} type="button" aria-label={`${what} 네모 ${c.name} 모서리 (끌거나 화살표로 크기 맞추기)`} onPointerDown={(e) => down(e, c.at)} onPointerMove={(e) => move(e, c.at)} onPointerUp={drop} onPointerCancel={drop} onKeyDown={(e) => key(e, c.at)}
          className={cn("pointer-events-auto absolute h-4 w-4 touch-none rounded-full border-[3px] border-white bg-primary shadow-md outline-none before:absolute before:content-[''] focus-visible:ring-4 focus-visible:ring-primary/60", c.cls)} />
      ))}
    </div>
  );
}

/** 그림에서 네모 하나만 당겨 보여 주는 작은 칸 (area가 없으면 전체) */
export function AreaCrop({ url, area, frame, most, className, tile }: { url: string | null | undefined; area: Box | null; frame?: string; most?: number; className?: string; tile: { w: number; h: number } }) {
  const [ratio, setRatio] = useState(0);
  const at = ratio ? cropTo(area ?? { x: 0, y: 0, w: 100, h: 100 }, ratio, tile, most) : null;
  return (
    <span className={cn("relative block overflow-hidden", className)} style={{ aspectRatio: `${tile.w} / ${tile.h}` }}>
      <span className="absolute" style={at ? { left: `${at.left}%`, top: `${at.top}%`, width: `${at.width}%`, height: `${at.height}%` } : { inset: 0, opacity: 0 }}>
        {url && <img src={url} alt="" loading="lazy" draggable={false} className="block h-full w-full max-w-none" onLoad={(e) => setRatio(e.currentTarget.naturalWidth / Math.max(1, e.currentTarget.naturalHeight))} />}
        {frame && area && <span className={cn("absolute rounded border-2", frame)} style={{ ...pct(area), boxShadow: "0 0 0 1px #fff" }} />}
      </span>
    </span>
  );
}
