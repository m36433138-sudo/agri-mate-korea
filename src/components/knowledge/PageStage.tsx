import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { spreadAt, turnTo } from "@/lib/knowledge";
import type { ReaderSource } from "./knowledgeData";

const MAX_ZOOM = 5;
const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export type StageHandle = { turn: (dir: 1 | -1) => void; zoomBy: (f: number) => void };

/** 쪽 한 장. 그림이 오기 전에는 작은 그림을 흐리게 깔아 둔다 */
function PageFace({ source, n, side, original, onRatio }: { source: ReaderSource; n: number | null; side?: "left" | "right"; original?: boolean; onRatio?: (n: number, r: number) => void }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [thumb, setThumb] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (n == null) return;
    let gone = false;
    setUrl(undefined); setThumb(null); setReady(false); setBad(false);
    source.image(n, original).then((u) => !gone && setUrl(u), () => !gone && setBad(true));
    if (source.indexed) source.thumb(n).then((u) => !gone && setThumb(u), () => {});
    return () => { gone = true; };
  }, [source, n, original]);
  if (n == null) return null;
  const missing = url === null;
  return (
    <div className="relative h-full w-full overflow-hidden bg-white shadow-md">
      {thumb && !ready && <img src={thumb} alt="" draggable={false} className="absolute inset-0 h-full w-full object-contain blur-[2px]" />}
      {url && !bad && (
        <img
          src={url} alt={`${n}쪽`} draggable={false} decoding="async"
          onLoad={(e) => { setReady(true); onRatio?.(n, e.currentTarget.naturalWidth / e.currentTarget.naturalHeight); }}
          onError={() => setBad(true)}
          className="absolute inset-0 h-full w-full select-none object-contain"
        />
      )}
      {!ready && !missing && !bad && <Loader2 className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 animate-spin text-neutral-400" />}
      {(missing || bad) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center text-sm text-neutral-500">
          <ImageOff className="h-6 w-6" />{missing ? `${n}쪽은 아직 안 올라왔어요` : `${n}쪽 그림을 받지 못했어요`}
        </div>
      )}
      {side && <div className={cn("pointer-events-none absolute inset-y-0 w-[7%]", side === "left" ? "right-0 bg-gradient-to-l from-black/15 to-transparent" : "left-0 bg-gradient-to-r from-black/15 to-transparent")} />}
    </div>
  );
}

/**
 * 책 펼침 면. 한 쪽 보기는 손가락으로 밀어 넘기고, 두 쪽 보기는 종이처럼 넘어간다.
 * 두 손가락·두 번 누르기·Ctrl+휠로 키우고, 키운 뒤에는 끌어서 움직인다.
 */
export const PageStage = forwardRef<StageHandle, {
  source: ReaderSource; page: number; double: boolean; /** 선명하게 다시 그린 쪽도 스캔한 그대로 보기 */ original?: boolean; onPage: (n: number) => void; onZoom?: (z: number) => void;
}>(function PageStage({ source, page, double, original, onPage, onZoom }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const leaf = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [ratios, setRatios] = useState<Record<number, number>>({});
  const [flip, setFlip] = useState<{ dir: 1 | -1; to: number } | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const view = useRef({ s: 1, x: 0, y: 0 });
  const slide = useRef<Animation | null>(null);
  const count = source.count;

  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const apply = useCallback((s: number, x: number, y: number) => {
    const el = box.current!;
    const k = clamp(s, 1, MAX_ZOOM);
    const mx = ((k - 1) * el.clientWidth) / 2, my = ((k - 1) * el.clientHeight) / 2;
    view.current = k <= 1.01 ? { s: 1, x: 0, y: 0 } : { s: k, x: clamp(x, -mx, mx), y: clamp(y, -my, my) };
    const v = view.current;
    if (inner.current) inner.current.style.transform = v.s === 1 ? "" : `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
    setZoomed(v.s > 1);
    onZoom?.(v.s);
  }, [onZoom]);
  /** 화면의 한 점(cx, cy)을 그대로 두고 크기만 바꾼다 */
  const zoomAt = useCallback((s: number, cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    const px = cx - r.left - r.width / 2, py = cy - r.top - r.height / 2;
    const v = view.current, k = clamp(s, 1, MAX_ZOOM);
    apply(k, px - ((px - v.x) * k) / v.s, py - ((py - v.y) * k) / v.s);
  }, [apply]);
  useEffect(() => { apply(1, 0, 0); }, [page, double, apply]);

  const ratioOf = (n: number | null) => {
    if (n == null) return null;
    const s = source.size(n);
    return s ? s.w / s.h : ratios[n] ?? null;
  };
  const noteRatio = useCallback((n: number, r: number) => setRatios((m) => (m[n] ? m : { ...m, [n]: r })), []);
  const [left, right] = spreadAt(page, count, double);
  const pad = size.w < 640 ? 8 : 24;
  const fit = (w: number, h: number, r: number) => (w / h > r ? { width: h * r, height: h } : { width: w, height: w / r });
  const pageBox = fit(Math.max(10, (size.w - pad * 2) / 2), Math.max(10, size.h - pad * 2), source.ratio);

  const turn = useCallback((dir: 1 | -1) => {
    // 넘어가는 중에 또 누르면 기다리게 하지 않고 바로 다음으로 간다
    if (flip) { const next = turnTo(flip.to, count, double, dir); setFlip(null); onPage(next ?? flip.to); return; }
    const to = turnTo(page, count, double, dir);
    if (to == null) return;
    if (calm() || view.current.s > 1) { onPage(to); return; }
    if (double) { setFlip({ dir, to }); return; }
    const el = track.current;
    if (!el || slide.current) { slide.current?.cancel(); slide.current = null; onPage(to); return; }
    const from = getComputedStyle(el).transform;
    const a = el.animate([{ transform: from === "none" ? "translateX(0)" : from }, { transform: `translateX(${-dir * size.w}px)` }], { duration: 220, easing: "ease-out", fill: "forwards" });
    slide.current = a;
    a.onfinish = () => { slide.current = null; el.style.transform = ""; onPage(to); requestAnimationFrame(() => a.cancel()); };
  }, [flip, page, count, double, onPage, size.w]);
  useImperativeHandle(ref, () => ({ turn, zoomBy: (f) => { const v = view.current; apply(v.s * f, v.x * f, v.y * f); } }), [turn, apply]);

  useLayoutEffect(() => {
    if (!flip || !leaf.current) return;
    const end = flip.dir === 1 ? -180 : 180;
    const a = leaf.current.animate([{ transform: "rotateY(0deg)" }, { transform: `rotateY(${end}deg)` }], { duration: 520, easing: "cubic-bezier(.45,.05,.35,1)", fill: "forwards" });
    a.onfinish = () => { setFlip(null); onPage(flip.to); };
    return () => { a.onfinish = null; };
  }, [flip, onPage]);

  // ── 손가락·마우스 ──
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; t: number; moved: boolean; pinch: { d: number; s: number } | null } | null>(null);
  const tap = useRef<{ t: number; x: number; y: number }>({ t: 0, x: 0, y: 0 });
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    box.current!.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const v = view.current;
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      drag.current = { x: 0, y: 0, vx: v.x, vy: v.y, t: e.timeStamp, moved: true, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), s: v.s } };
      if (track.current) track.current.style.transform = "";
    } else drag.current = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y, t: e.timeStamp, moved: false, pinch: null };
  };
  const move = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId) || !drag.current) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = drag.current;
    if (d.pinch) {
      if (pts.current.size < 2) return;
      const [a, b] = [...pts.current.values()];
      zoomAt((d.pinch.s * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, d.pinch.d), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > 6) d.moved = true;
    if (view.current.s > 1) { apply(view.current.s, d.vx + dx, d.vy + dy); return; }
    if (!double && track.current && d.moved && !slide.current) {
      const edge = turnTo(page, count, double, dx < 0 ? 1 : -1) == null;
      track.current.style.transform = `translateX(${edge ? dx * 0.25 : dx}px)`;
    }
  };
  const up = (e: React.PointerEvent) => {
    if (!pts.current.delete(e.pointerId)) return;
    const d = drag.current;
    if (!d || pts.current.size) return;
    drag.current = null;
    if (d.pinch) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y, ms = Math.max(1, e.timeStamp - d.t);
    if (!d.moved) {
      if (e.type === "pointercancel") return;
      const t = tap.current;
      if (e.timeStamp - t.t < 320 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 30) {
        tap.current = { t: 0, x: 0, y: 0 };
        if (view.current.s > 1) apply(1, 0, 0); else zoomAt(2.5, e.clientX, e.clientY);
      } else tap.current = { t: e.timeStamp, x: e.clientX, y: e.clientY };
      return;
    }
    if (view.current.s > 1) return;
    const swipe = Math.abs(dx) > Math.abs(dy) && (Math.abs(dx) > size.w * 0.22 || (Math.abs(dx) > 30 && Math.abs(dx) / ms > 0.35));
    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    if (swipe && e.type !== "pointercancel" && turnTo(page, count, double, dir) != null) turn(dir);
    else if (track.current && !slide.current) {
      const el = track.current, from = el.style.transform;
      el.style.transform = "";
      if (from) el.animate([{ transform: from }, { transform: "translateX(0)" }], { duration: 160, easing: "ease-out" });
    }
  };
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      const v = view.current;
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomAt(v.s * Math.exp(-e.deltaY * 0.004), e.clientX, e.clientY); }
      else if (v.s > 1) { e.preventDefault(); apply(v.s, v.x - e.deltaX, v.y - e.deltaY); }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomAt, apply]);

  // 앞뒤 쪽 그림을 미리 받아 넘길 때 비지 않게 한다
  useEffect(() => {
    let gone = false;
    const t = setTimeout(() => {
      for (const dir of [1, -1] as const) {
        const p = turnTo(page, count, double, dir);
        if (p) for (const n of spreadAt(p, count, double)) if (n) source.image(n, original).then((u) => { if (!gone && u) new Image().src = u; }, () => {});
      }
    }, 150);
    return () => { gone = true; clearTimeout(t); };
  }, [source, page, count, double, original]);

  const target = flip ? spreadAt(flip.to, count, true) : null;
  const under = flip && target ? (flip.dir === 1 ? [left, target[1]] : [target[0], right]) : [left, right];
  const settled = target ?? [left, right];
  // 표지·마지막 쪽처럼 한쪽만 있으면 가운데로 옮긴다
  const shift = double ? (settled[0] == null ? -pageBox.width / 2 : settled[1] == null ? pageBox.width / 2 : 0) : 0;
  const face = "absolute inset-0 [backface-visibility:hidden] [-webkit-backface-visibility:hidden]";

  return (
    <div
      ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      className={cn("relative h-full w-full touch-none select-none overflow-hidden", zoomed && "cursor-grab active:cursor-grabbing")}
    >
      <div ref={inner} className="absolute inset-0 will-change-transform">
        {size.w > 0 && double && (
          <div className="absolute left-1/2 top-1/2 [perspective:2400px]" style={{ width: pageBox.width * 2, height: pageBox.height, marginLeft: -pageBox.width, marginTop: -pageBox.height / 2, transform: `translateX(${shift}px)`, transition: calm() ? undefined : "transform .5s ease" }}>
            <div className="absolute inset-y-0 left-0 w-1/2"><PageFace key={`l${under[0]}`} source={source} original={original} n={under[0]} side="left" onRatio={noteRatio} /></div>
            <div className="absolute inset-y-0 right-0 w-1/2"><PageFace key={`r${under[1]}`} source={source} original={original} n={under[1]} side="right" onRatio={noteRatio} /></div>
            {flip && target && (
              <div ref={leaf} className={cn("absolute inset-y-0 z-10 w-1/2 [transform-style:preserve-3d]", flip.dir === 1 ? "right-0 origin-left" : "left-0 origin-right")}>
                <div className={face}><PageFace source={source} original={original} n={flip.dir === 1 ? right : left} side={flip.dir === 1 ? "right" : "left"} /></div>
                <div className={face} style={{ transform: "rotateY(180deg)" }}><PageFace source={source} original={original} n={flip.dir === 1 ? target[0] : target[1]} side={flip.dir === 1 ? "left" : "right"} /></div>
              </div>
            )}
          </div>
        )}
        {size.w > 0 && !double && (
          <div ref={track} className="absolute inset-0">
            {[page - 1, page, page + 1].filter((n) => n >= 1 && n <= count).map((n) => {
              const b = fit(size.w - pad * 2, size.h - pad * 2, ratioOf(n) ?? source.ratio);
              return (
                <div key={n} className="absolute inset-0 flex items-center justify-center" style={{ transform: `translateX(${(n - page) * 100}%)` }} aria-hidden={n !== page}>
                  <div style={b}><PageFace source={source} original={original} n={n} onRatio={noteRatio} /></div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {!zoomed && ([-1, 1] as const).map((dir) => turnTo(page, count, double, dir) != null && (
        <button
          key={dir} type="button" onClick={() => turn(dir)} aria-label={dir === 1 ? "다음 쪽" : "이전 쪽"}
          className={cn("absolute inset-y-0 z-20 hidden w-16 items-center justify-center text-foreground/50 transition-colors hover:text-foreground sm:flex", dir === 1 ? "right-0" : "left-0")}
        >
          <span className="rounded-full bg-background/80 p-2 shadow">{dir === 1 ? <ChevronRight className="h-6 w-6" /> : <ChevronLeft className="h-6 w-6" />}</span>
        </button>
      ))}
    </div>
  );
});
