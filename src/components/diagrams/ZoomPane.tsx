import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ImageOff, Loader2, Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MAX_ZOOM, centerOf, centerOn, clampView, fitSize, zoomAround, zoomInto, type Box, type Point, type Size, type View } from "@/lib/photoMatch";

type Cam = { at: Point; s: number };
const WHOLE: Cam = { at: { x: 50, y: 50 }, s: 1 };
/** 한 자리를 가운데로(s가 없으면 지금 크기 그대로) / 네모가 칸에 꽉 차게 */
export type Focus = { key: string } & ({ at: Point; s?: number } | { area: Box; fill?: number });
/** 누른 방법: 칸 크기와, 손가락인지(마우스·펜이 아닌지) */
export type Tap = { pane: Size; finger: boolean };
/** 칸 높이(px)와 처음 보여 줄 자리: home의 너비가 칸에 꽉 차게, home의 위쪽부터 */
export type Frame = (ratio: number, width: number) => { height: number; home: Box };

/**
 * 사진·도면 한 장을 두 손가락(휴대폰)이나 휠(PC)로 키우고 끌어서 움직이는 칸.
 * 끌지 않고 누르면 onTap으로 그림 안의 자리(%)와 지금 보이는 크기(px)를 알려 준다.
 * 위에 얹는 표시(children)는 % 자리에 놓으면 되고, 확대해도 표시 크기는 그대로다.
 * frame을 주면 글이 있는 화면 속의 칸이 된다: 높이와 첫 화면을 정하고, 그림이 위아래로 더 움직일 데가 없으면 화면이 넘어간다.
 */
export function ZoomPane({ src, failed, alt, focus, onTap, children, className, aim, keepSize, frame, turn }: {
  src: string | null | undefined;
  failed?: boolean;
  alt: string;
  /**
   * key가 바뀌면 그 자리를 당겨 보여 준다. area로 당긴 동안은 칸 크기가 바뀌어도(위아래로 나뉘기, 자판) 다시 맞추고,
   * 사람이 손으로 움직이면 그만둔다. focus가 없어지면 당기기 전에 보던 곳으로 돌아간다.
   */
  focus?: Focus | null;
  /** 누른 자리에 아무것도 없으면 false를 돌려준다: 그런 곳을 두 번 누르면 확대 */
  onTap?: (p: Point, shown: Size, tap: Tap) => void | boolean;
  children?: ReactNode;
  className?: string;
  /** 눌러서 점을 찍는 칸이면 십자 표시 */
  aim?: boolean;
  /** 칸 크기가 바뀌어도 그림은 보던 크기 그대로 (칸만 작은 창이 된다) */
  keepSize?: boolean;
  frame?: Frame;
  /** 옆으로 누운 그림을 시계 방향으로 세워 보인다. 자리(%)는 모두 세운 그림의 것 */
  turn?: 90;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Size>({ w: 0, h: 0 });
  const [ratio, setRatio] = useState(0);
  const [bad, setBad] = useState(false);
  const [cam, setCam] = useState<Cam>(focus && "at" in focus ? { at: focus.at, s: focus.s ?? 1 } : WHOLE);

  useLayoutEffect(() => {
    const e = el.current!;
    const read = () => setBox({ w: e.clientWidth, h: e.clientHeight });
    const ro = new ResizeObserver(read);
    ro.observe(e);
    read();
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setBad(false); }, [src]);

  const ready = ratio > 0 && box.w > 0 && box.h > 0;
  const fit = ready ? fitSize(box, ratio) : { w: 0, h: 0 };
  const focusKey = focus?.key, close = !!focus && "area" in focus;
  // 처음 보여 줄 자리: 사람이 움직이기 전까지는 칸 크기가 바뀌면 다시 맞춘다
  const framed = frame && ratio > 0 && box.w > 0 ? frame(ratio, box.w) : null;
  const home: Cam = framed && fit.w
    ? { at: { x: framed.home.x + framed.home.w / 2, y: framed.home.y }, s: Math.min(MAX_ZOOM, Math.max(1, box.w / ((framed.home.w / 100) * fit.w))) }
    : WHOLE;
  const touched = useRef(false);
  useLayoutEffect(() => { 
    if (!framed || !ready || touched.current || close) return;
    setCam(focus && "at" in focus ? { at: focus.at, s: focus.s ?? home.s } : home);
  }, [ready, box.w, box.h, home.s, home.at.x]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastW = useRef(0);
  useLayoutEffect(() => {
    const was = lastW.current;
    lastW.current = fit.w;
    if (keepSize && was && fit.w && was !== fit.w) setCam((c) => ({ ...c, s: Math.min(MAX_ZOOM, Math.max(1, (c.s * was) / fit.w)) }));
  }, [fit.w, keepSize]);
  /** 당기기 전에 보던 곳 (px = 그때 그림의 너비) */
  const before = useRef<{ at: Point; px: number } | null>(null);
  const holding = useRef(false);
  useLayoutEffect(() => {
    if (close && fit.w && !before.current) before.current = { at: cam.at, px: fit.w * cam.s };
    holding.current = close;
    if (focus && "at" in focus) setCam((c) => ({ at: focus.at, s: focus.s ?? c.s }));
    if (!focus && before.current) {
      const b = before.current;
      before.current = null;
      setCam({ at: b.at, s: fit.w ? Math.min(MAX_ZOOM, Math.max(1, b.px / fit.w)) : 1 });
    }
  }, [focusKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (ready && holding.current && focus && "area" in focus) setCam(zoomInto(focus.area, box, fit, focus.fill)); }, [focusKey, ready, box.w, box.h, ratio]); // eslint-disable-line react-hooks/exhaustive-deps
  const view: View = ready ? centerOn(cam.at, cam.s, box, fit) : { s: 1, x: 0, y: 0 };
  const now = useRef({ box, fit, view, ready });
  now.current = { box, fit, view, ready };
  // 한 번 그려지기 전에 손가락이 여러 번 움직여도 앞 움직임 위에 이어 간다
  const show = (v: View) => {
    const { box: b, fit: f } = now.current;
    now.current.view = v;
    holding.current = false;
    touched.current = true;
    setCam({ at: centerOf(v, b, f), s: v.s });
  };
  const zoomAt = (s: number, px: number, py: number) => {
    const { box: b, fit: f, view: v, ready: ok } = now.current;
    if (ok) show(zoomAround(v, s, px, py, b, f));
  };

  const pts = useRef(new Map<number, Point>());
  const drag = useRef<{ from: Point; view: View; moved: boolean; pinch: { d: number; s: number } | null } | null>(null);
  /** 끌지 않고 뗀 자리. 바로 화면을 바꾸면 뒤따라오는 click이 새로 생긴 칸(찾기 칸)을 누르므로 click 때 알린다 */
  const tapped = useRef<{ at: Point; shown: Size; finger: boolean; px: Point } | null>(null);
  const missed = useRef<{ px: Point; t: number } | null>(null);
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = el.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: React.PointerEvent) => {
    tapped.current = null;
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    el.current!.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, local(e));
    const [a, b] = [...pts.current.values()];
    drag.current = b
      ? { from: a, view: now.current.view, moved: true, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), s: now.current.view.s } }
      : { from: a, view: now.current.view, moved: false, pinch: null };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !pts.current.has(e.pointerId) || !now.current.ready) return;
    pts.current.set(e.pointerId, local(e));
    const [a, b] = [...pts.current.values()];
    if (d.pinch) {
      if (b) zoomAt((d.pinch.s * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, d.pinch.d), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    const dx = a.x - d.from.x, dy = a.y - d.from.y;
    if (!d.moved && Math.hypot(dx, dy) < 7) return;
    d.moved = true;
    show(clampView({ s: d.view.s, x: d.view.x + dx, y: d.view.y + dy }, now.current.box, now.current.fit));
  };
  const up = (e: React.PointerEvent) => {
    if (!pts.current.delete(e.pointerId)) return;
    const d = drag.current;
    if (!d || pts.current.size) return; // 두 손가락 중 하나만 뗐다: 남은 손가락으로 튀지 않게 끝까지 기다린다
    drag.current = null;
    const { fit: f, view: v, ready: ok } = now.current;
    if (d.moved || e.type === "pointercancel" || !ok || !onTap) return;
    const p = local(e), shown = { w: f.w * v.s, h: f.h * v.s };
    const at = { x: ((p.x - v.x) / shown.w) * 100, y: ((p.y - v.y) / shown.h) * 100 };
    if (at.x >= 0 && at.x <= 100 && at.y >= 0 && at.y <= 100) tapped.current = { at, shown, finger: e.pointerType === "touch", px: p };
  };
  const click = () => {
    const t = tapped.current;
    tapped.current = null;
    if (!t) return;
    if (onTap?.(t.at, t.shown, { pane: now.current.box, finger: t.finger }) !== false) { missed.current = null; return; }
    const last = missed.current;
    missed.current = { px: t.px, t: Date.now() };
    if (!last || Date.now() - last.t > 350 || Math.hypot(last.px.x - t.px.x, last.px.y - t.px.y) > 40) return;
    missed.current = null;
    if (now.current.view.s < home.s * 1.5) zoomAt(home.s * 2.5, t.px.x, t.px.y); else setCam(home);
  };
  const inPage = useRef(!!frame);
  inPage.current = !!frame;
  useEffect(() => {
    const e = el.current!;
    const wheel = (w: WheelEvent) => {
      if (inPage.current && !w.ctrlKey && !w.metaKey) {
        // 글이 있는 화면 속에서는 휠이 화면을 넘긴다. 그림이 위아래로 더 있으면 그림부터
        const { box: b, fit: f, view: v, ready: ok } = now.current;
        const next = ok && !w.shiftKey ? clampView({ ...v, y: v.y - w.deltaY * (w.deltaMode ? 30 : 1) }, b, f) : v;
        if (Math.abs(next.y - v.y) < 0.5) return;
        w.preventDefault();
        show(next);
        return;
      }
      w.preventDefault();
      const p = local(w);
      zoomAt(now.current.view.s * Math.exp(-w.deltaY * (w.ctrlKey ? 0.01 : 0.0018)), p.x, p.y);
    };
    // 두 손가락은 늘 그림을 키우는 것 (한 손가락으로 화면을 넘기게 둔 때에도)
    const pinch = (t: TouchEvent) => { if (t.touches.length > 1 && t.cancelable) t.preventDefault(); };
    e.addEventListener("wheel", wheel, { passive: false });
    e.addEventListener("touchmove", pinch, { passive: false });
    return () => { e.removeEventListener("wheel", wheel); e.removeEventListener("touchmove", pinch); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const step = (f: number) => zoomAt(now.current.view.s * f, box.w / 2, box.h / 2);
  /** 위아래로 움직일 데가 없으면 한 손가락 밀기는 화면 넘기기 */
  const stuck = !!frame && ready && fit.h * view.s <= box.h + 1;
  const away = ready && (Math.abs(view.s / home.s - 1) > 0.02 || (!!frame && Math.abs(centerOn(home.at, home.s, box, fit).x - view.x) > 8));

  return (
    <div ref={el} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={click}
      style={framed ? { height: framed.height } : undefined}
      className={cn("relative select-none overflow-hidden bg-muted/40", stuck ? "touch-pan-y" : "touch-none", frame && !framed && "min-h-[50svh]", aim ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing", className)}>
      {src && !bad && (
        <div className="absolute left-0 top-0 will-change-transform" style={ready ? { width: fit.w * view.s, height: fit.h * view.s, transform: `translate(${view.x}px, ${view.y}px)` } : { visibility: "hidden" }}>
          <img src={src} alt={alt} draggable={false} className={cn("pointer-events-none", turn ? "absolute left-1/2 top-1/2 max-w-none -translate-x-1/2 -translate-y-1/2 rotate-90" : "block h-full w-full")}
            style={turn ? { width: fit.h * view.s, height: fit.w * view.s } : undefined}
            onLoad={(e) => { const w = Math.max(1, e.currentTarget.naturalWidth), h = Math.max(1, e.currentTarget.naturalHeight); setRatio(turn ? h / w : w / h); }} onError={() => setBad(true)} />
          {ready && children}
        </div>
      )}
      {(bad || failed) ? (
        <p className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground"><ImageOff className="h-6 w-6" /> 그림을 받지 못했어요</p>
      ) : !ready && <Loader2 className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 animate-spin text-muted-foreground" />}
      <div className="absolute bottom-2 right-2 flex flex-col gap-1">
        <Button type="button" size="icon" variant="secondary" className="h-9 w-9 rounded-full shadow" aria-label="확대" onClick={() => step(1.6)}><ZoomIn className="h-4 w-4" /></Button>
        <Button type="button" size="icon" variant="secondary" className="h-9 w-9 rounded-full shadow" aria-label="축소" disabled={view.s <= 1.01} onClick={() => step(1 / 1.6)}><ZoomOut className="h-4 w-4" /></Button>
        {away && <Button type="button" size="icon" variant="secondary" className="h-9 w-9 rounded-full shadow" aria-label={frame ? "처음 크기로" : "전체 보기"} onClick={() => { holding.current = false; touched.current = false; setCam(home); }}><Maximize className="h-4 w-4" /></Button>}
      </div>
    </div>
  );
}
