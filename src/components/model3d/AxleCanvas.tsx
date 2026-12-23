import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { AXLE_GROUPS, SIDE_NAME, codeOf, groupOf, labelPlan, partsOfGroup, placeLabels, type AxleGroup, type LabelIn, type Side, type Vec } from "@/lib/axle3d";
import { AxleScene, TOP, type AxleView } from "./AxleScene";

export type AxleHandle = { home: () => void; focus: (key: string) => void };
type Tag = { id: string; text: string; title: string; mesh: string; side: Side; tip?: Vec; no: boolean; go: () => void };

/** 3D 칸: 모형을 그리고, 그 위에 번호표(분해했을 때)나 묶음 이름표를 놓는다 */
export function AxleCanvas({ view, onPick, onSide, onGroup, handle, className }: {
  view: AxleView;
  onPick: (hit: { side: Side; key: string } | null) => void;
  onSide: (s: Side) => void;
  onGroup: (g: AxleGroup) => void;
  handle: Ref<AxleHandle>;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null), scene = useRef<AxleScene | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "unable" | "failed">("loading");
  const [tries, setTries] = useState(0);
  const now = useRef({ view, onPick });
  now.current = { view, onPick };

  const spec = groupOf(view.group);
  const tags = useMemo<Tag[]>(() => {
    if (!view.side) return (["L", "R"] as const).map((s) => ({ id: s, text: `${SIDE_NAME[s]} 다리`, title: `${SIDE_NAME[s]} 다리 자세히 보기`, mesh: "47-5", side: s, tip: [0, 330, 0], no: false, go: () => onSide(s) }));
    const side = view.side;
    if (!spec) return AXLE_GROUPS.filter((g) => g.key !== "63").map((g) => ({ id: g.key, text: g.name, title: `${g.name} 분해해서 보기`, mesh: "47-2", side, tip: g.tip, no: false, go: () => onGroup(g.key) }));
    return partsOfGroup(spec.key).map((p) => ({
      id: p.key, text: p.no, title: `${p.no}번 ${p.name} ${codeOf(p, side)}`, mesh: p.key, side, no: true, go: () => now.current.onPick({ side, key: p.key }),
      tip: p.tip && side === "R" && spec.key === "47" ? [-p.tip[0], p.tip[1], p.tip[2]] : p.tip,
    }));
  }, [view.side, spec]); // eslint-disable-line react-hooks/exhaustive-deps
  // 다리 전체에서는 묶음 이름표를 양옆으로 뺀다 (안쪽 = 기어케이스 쪽)
  const plan = useMemo(() => {
    if (!view.side) return null;
    if (spec) return labelPlan(spec, view.side);
    const out = view.side === "L" ? 1 : -1;
    return { across: "x" as const, sideOf: { "47": out, "50": out, "49": -out, "51": -out } as Record<string, 1 | -1> };
  }, [spec, view.side]);

  const chips = useRef(new Map<string, HTMLButtonElement>()), rods = useRef(new Map<string, SVGLineElement>());
  const layout = useRef(() => {});
  layout.current = () => {
    const s = scene.current;
    if (!s) return;
    const hide = !!plan && ((!!spec && view.explode < 0.45) || s.moving);
    const at = new Map(tags.map((t) => [t.id, s.spot(t.mesh, t.side, t.tip)] as const));
    const placed = plan && !hide
      ? new Map(placeLabels(tags.flatMap((t): LabelIn[] => {
          const p = at.get(t.id);
          return p?.shown ? [{ key: t.id, x: p.x, y: p.y, side: plan.sideOf[t.id] ?? -1, reach: !spec ? s.box.w * 0.2 : Math.min(130, (plan.across === "x" ? p.reachX : p.reachY) * 0.8) }] : [];
        }), { ...s.box, top: TOP }, plan.across, spec ? 26 : 36).map((l) => [l.key, l]))
      : null;
    for (const t of tags) {
      const b = chips.current.get(t.id), l = rods.current.get(t.id), p = at.get(t.id), to = placed?.get(t.id);
      const x = to ? to.lx : p?.x, y = to ? to.ly : p?.y;
      const on = !hide && !!p?.shown && x !== undefined;
      if (b) {
        b.style.visibility = on ? "visible" : "hidden";
        if (on) b.style.transform = `translate(${Math.min(Math.max(x!, b.offsetWidth / 2 + 4), s.box.w - b.offsetWidth / 2 - 4)}px, ${y}px) translate(-50%, -50%)`;
      }
      if (l) {
        l.style.visibility = on && to ? "visible" : "hidden";
        if (on && to) {
          const reach = !spec ? { x: 0, y: 0 } : plan!.across === "x" ? { x: to.side * to.reach, y: 0 } : { x: 0, y: to.side * to.reach };
          l.setAttribute("x1", String(to.lx)); l.setAttribute("y1", String(to.ly));
          l.setAttribute("x2", String(to.x + reach.x)); l.setAttribute("y2", String(to.y + reach.y));
        }
      }
    }
  };

  useEffect(() => {
    setState("loading");
    let s: AxleScene;
    try {
      s = new AxleScene(host.current!, { pick: (h) => now.current.onPick(h), frame: () => layout.current() });
    } catch {
      setState("unable");
      return;
    }
    scene.current = s;
    s.show(now.current.view, false);
    let off = false;
    s.load("/models/front-axle.glb?v=1").then(() => { if (!off) setState("ready"); }, (e) => { console.error(e); if (!off) setState("failed"); });
    return () => { off = true; scene.current = null; s.dispose(); };
  }, [tries]);
  useEffect(() => { scene.current?.show(view); }, [view]);
  useEffect(() => { scene.current?.draw(); }, [tags, state]);
  useImperativeHandle(handle, () => ({ home: () => scene.current?.home(), focus: (k) => scene.current?.focus(k) }), []);

  return (
    <div className={cn("relative select-none overflow-hidden", className)} role="group" aria-label="앞차축 3D 모형">
      <div ref={host} className="absolute inset-0" />
      {state === "ready" && (
        <>
          {plan && <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
            {tags.map((t) => <line key={t.id} ref={(e) => { if (e) rods.current.set(t.id, e); else rods.current.delete(t.id); }} style={{ visibility: "hidden" }}
              className={cn(view.selected === t.id ? "stroke-amber-500" : "stroke-foreground/45")} strokeWidth={view.selected === t.id ? 2 : 1} />)}
          </svg>}
          {tags.map((t) => (
            <button key={t.id} type="button" title={t.title} aria-label={t.title} onClick={t.go} style={{ visibility: "hidden" }}
              ref={(e) => { if (e) chips.current.set(t.id, e); else chips.current.delete(t.id); }}
              className={cn("absolute left-0 top-0 whitespace-nowrap rounded-full font-bold shadow-sm ring-1",
                t.no ? "h-[26px] min-w-[26px] px-1.5 text-[13px] tabular-nums" : "h-9 px-3.5 text-[13px]",
                view.selected === t.id ? "z-10 bg-amber-400 text-black ring-amber-500" : t.no ? "bg-card text-primary ring-primary/50" : "bg-primary/90 text-primary-foreground ring-primary")}>
              {t.text}
            </button>
          ))}
        </>
      )}
      {state === "loading" && <p className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /> 모형을 받고 있어요</p>}
      {state === "unable" && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">이 기기나 브라우저에서는 3D를 그릴 수 없어요. 아래 도면은 그대로 볼 수 있어요.</p>}
      {state === "failed" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          모형을 받지 못했어요
          <button type="button" className="h-10 rounded-lg border bg-card px-4 font-medium text-foreground" onClick={() => setTries((n) => n + 1)}>다시 받기</button>
        </div>
      )}
    </div>
  );
}
