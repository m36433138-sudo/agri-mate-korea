import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { cn } from "@/lib/utils";
import { codeOf, groupOf, groupsOn, labelPlan, noOf, onlySide, partOfKey, partsOfGroup, placeLabels, sideName, type LabelIn, type Model3d, type Side, type Vec } from "@/lib/model3d";
import { CanvasState, type LoadState } from "./CanvasState";
import { whenPainted } from "./engine";
import { ModelScene, type Hit, type ModelView } from "./ModelScene";
import { TOP } from "./Stage";

export type ModelHandle = { home: () => void; focus: (key: string, piece?: string | null) => void };
type Tag = { id: string; text: string; title: string; mesh: string; side: Side; tip?: Vec; kind: "no" | "go" | "zone" | "mark"; go: () => void };

/** 3D 칸: 모형을 그리고, 그 위에 번호표(분해했을 때)나 묶음 이름표를 놓는다 */
export function ModelCanvas({ model, view, onPick, onSide, onGroup, onPart, handle, className }: {
  model: Model3d;
  view: ModelView;
  onPick: (hit: Hit | null) => void;
  onSide: (s: Side) => void;
  onGroup: (g: string) => void;
  /** 색을 칠해 둔 부품의 이름표를 눌렀다 */
  onPart: (key: string) => void;
  handle: Ref<ModelHandle>;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null), scene = useRef<ModelScene | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [tries, setTries] = useState(0);
  const lastLost = useRef(0);
  const now = useRef({ view, onPick });
  now.current = { view, onPick };

  const spec = groupOf(model, view.group);
  const tags = useMemo<Tag[]>(() => {
    // 색을 칠해 둔 부품(시일): 그쪽 것만
    const marks = (model.whole.marks ?? []).flatMap((k): Tag[] => {
      const g = groupOf(model, partOfKey(model, k.key)?.group), at = onlySide(g) ?? "L";
      return !spec && !view.selected && (!view.side || view.side === at) ? [{ id: k.key, text: k.text, title: `${g?.name} ${k.text} 자세히 보기`, mesh: k.key, side: at, kind: "mark", go: () => onPart(k.key) }] : [];
    });
    if (!view.side) {
      // 한쪽으로 들어가는 이름표 둘(여러 조면 왼쪽 끝과 오른쪽 끝)과, 고른 곳의 이름만 놓는다. 나머지는 아래 목록에 있다
      const { tag, units, zones } = model.whole, [x, y, z] = tag.tip, right = tag.right, zone = zones?.find((k) => k.key === view.selected);
      return [
        ...(["L", "R"] as const).map((s): Tag => ({
          id: s, text: sideName(model, s), title: `${sideName(model, s)} 자세히 보기`, mesh: units ? "unit" : s === "R" && right ? right.mesh : tag.mesh, side: s, kind: "go", go: () => onSide(s),
          tip: units ? (s === "L" ? [x, y, z] : [x, y, -z]) : s === "R" && right ? right.tip : tag.tip,
        })),
        ...marks,
        ...(zone ? [{ id: zone.key, text: zone.name, title: `${zone.name} 고른 것 풀기`, mesh: zone.key, side: "L", tip: zone.tip, kind: "zone", go: () => now.current.onPick({ zone: zone.key }) } as Tag] : []),
      ];
    }
    const side = view.side;
    if (!spec) return [...marks, ...groupsOn(model, side).flatMap((g): Tag[] => (g.tag ? [{ id: g.key, text: g.name, title: `${g.name} 분해해서 보기`, mesh: partsOfGroup(model, g.key)[0].key, side, tip: g.shared && side === "R" ? [g.tag.tip[0], g.tag.tip[1], -g.tag.tip[2]] : g.tag.tip, kind: "go", go: () => onGroup(g.key) }] : []))];
    return partsOfGroup(model, spec.key).map((p) => ({
      id: p.key, text: noOf(p, side), title: `${noOf(p, side)}번 ${p.name} ${codeOf(p, side)}`, mesh: p.key, side, kind: "no", go: () => now.current.onPick({ side, key: p.key }),
      tip: p.tip && side === "R" && spec.tipBack ? [-p.tip[0], p.tip[1], p.tip[2]] : p.tip,
    }));
  }, [model, view.side, spec, view.side ? !!view.selected : view.selected]); // eslint-disable-line react-hooks/exhaustive-deps
  // 한쪽 전체에서는 묶음 이름표를 양옆으로 뺀다
  const plan = useMemo(() => {
    const { across: beside, marks = [] } = model.whole;
    if (!view.side) return beside ? { across: beside, sideOf: Object.fromEntries(tags.map((t) => [t.id, (t.side === "L" ? -1 : 1) as 1 | -1])) } : null;
    if (spec) return labelPlan(spec, view.side);
    const across = model.sideAcross ?? "x", out = view.side === "L" || across === "y" ? 1 : -1;
    return { across, sideOf: Object.fromEntries([...model.groups.flatMap((g) => (g.tag ? [[g.key, (g.tag.side * out) as 1 | -1]] : [])), ...marks.map((k) => [k.key, k.side])]) as Record<string, 1 | -1> };
  }, [model, spec, view.side, tags]);
  const names = view.side ? [] : model.whole.names ?? [];

  const chips = useRef(new Map<string, HTMLButtonElement>()), words = useRef(new Map<string, HTMLSpanElement>()), rods = useRef(new Map<string, SVGLineElement>());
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
    for (const n of names) {
      const b = words.current.get(n.text), p = model.whole.ghost && !s.moving ? s.spot(model.whole.ghost, "L", n.tip) : null;
      if (!b) continue;
      b.style.visibility = p?.shown ? "visible" : "hidden";
      if (p?.shown) b.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
    }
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
    let made: ModelScene | null = null, off = false;
    // 다른 앱을 보고 오면 휴대폰이 3D를 거둬 가기도 한다: 한 번은 저절로 다시 그리고, 바로 또 그러면 단추를 보인다
    const lost = () => { if (Date.now() - lastLost.current > 10_000) { lastLost.current = Date.now(); setTries((n) => n + 1); } else setState("failed"); };
    const stop = whenPainted(() => {
      try {
        made = new ModelScene(host.current!, model, { pick: (h) => now.current.onPick(h), frame: () => layout.current(), lost });
      } catch {
        setState("unable");
        return;
      }
      const s = scene.current = made;
      s.show(now.current.view, false);
      s.load().then(() => { if (!off) setState("ready"); }, (e) => { console.error(e); if (!off) setState("failed"); });
    });
    return () => { off = true; stop(); scene.current = null; made?.dispose(); };
  }, [model, tries]);
  useEffect(() => { scene.current?.show(view); }, [view]);
  useEffect(() => { scene.current?.draw(); }, [tags, state]);
  useImperativeHandle(handle, () => ({ home: () => scene.current?.home(), focus: (k) => scene.current?.focus(k) }), []);

  return (
    <div className={cn("relative select-none overflow-hidden", className)} role="group" aria-label={`${model.short} 3D 모형`}>
      <div ref={host} className="absolute inset-0" />
      {state === "ready" && (
        <>
          {plan && <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
            {tags.map((t) => <line key={t.id} ref={(e) => { if (e) rods.current.set(t.id, e); else rods.current.delete(t.id); }} style={{ visibility: "hidden" }}
              className={cn(view.selected === t.id ? "stroke-amber-500" : "stroke-foreground/45")} strokeWidth={view.selected === t.id ? 2 : 1} />)}
          </svg>}
          {names.map((n) => (
            <span key={n.text} ref={(e) => { if (e) words.current.set(n.text, e); else words.current.delete(n.text); }} style={{ visibility: "hidden" }}
              className="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded bg-card/70 px-1 text-[11px] font-semibold text-foreground/80">{n.text}</span>
          ))}
          {tags.map((t) => (
            <button key={t.id} type="button" title={t.title} aria-label={t.title} onClick={t.go} style={{ visibility: "hidden" }}
              ref={(e) => { if (e) chips.current.set(t.id, e); else chips.current.delete(t.id); }}
              className={cn("absolute left-0 top-0 whitespace-nowrap rounded-full font-bold shadow-sm ring-1",
                t.kind === "no" ? "h-[26px] min-w-[26px] px-1.5 text-[13px] tabular-nums" : t.kind === "zone" || t.kind === "mark" ? "h-8 px-2.5 text-xs" : "h-9 px-3.5 text-[13px]",
                view.selected === t.id || t.kind === "mark" ? "z-10 bg-amber-400 text-black ring-amber-500" : t.kind === "go" ? "bg-primary/90 text-primary-foreground ring-primary" : "bg-card text-primary ring-primary/50")}>
              {t.text}
            </button>
          ))}
        </>
      )}
      <CanvasState state={state} file={view.side ? undefined : model.file} onRetry={() => setTries((n) => n + 1)} />
    </div>
  );
}
