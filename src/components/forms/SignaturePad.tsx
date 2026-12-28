import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

/** 손가락·펜 서명칸. 어두운 화면에서도 흰 종이에 검은 글씨 */
export function SignaturePad({ onChange, disabled }: { onChange: (dataUrl: string | null) => void; disabled?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const ink = useRef(0);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = ref.current, ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.offsetWidth * ratio; c.height = c.offsetHeight * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#111827";
  }, []);

  const at = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 이미 뗀 손가락 */ }
    drawing.current = true; last.current = at(e);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = ref.current?.getContext("2d");
    if (!drawing.current || !ctx || !last.current) return;
    const p = at(e);
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ink.current += Math.hypot(p.x - last.current.x, p.y - last.current.y);
    last.current = p;
  };
  // 점 하나나 스친 자국은 서명으로 치지 않는다
  const up = () => { if (!drawing.current) return; drawing.current = false; last.current = null; onChange(ink.current > 60 ? ref.current?.toDataURL("image/png") ?? null : null); };
  const clear = () => {
    const c = ref.current, ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height); ink.current = 0; onChange(null);
  };
  return (
    <div className="space-y-1.5">
      <canvas ref={ref} role="img" aria-label="서명칸" className="h-48 w-full touch-none rounded-xl border bg-white" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>손가락이나 펜으로 이름을 적어 주세요</span>
        <Button type="button" size="sm" variant="ghost" className="h-9" onClick={clear} disabled={disabled}>지우고 다시</Button>
      </div>
    </div>
  );
}
