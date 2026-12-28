import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { cn } from "@/lib/utils";
import { placeChips, splitChips, unitOf, unitsOf, type Machine } from "@/lib/machine3d";
import { CanvasState, type LoadState } from "./CanvasState";
import { whenPainted } from "./engine";
import { MachineScene, type MachineView } from "./MachineScene";
import type { ModelHandle } from "./ModelCanvas";
import { TOP } from "./Stage";

type Tag = { id: string; text: string; title: string; unit: string; go: () => void };

/** 기계 전체 3D 칸: 전체에서는 부위 이름표, 부위 안에서는 묶음 이름표를 위아래에 놓는다. 묶음만 벌려 볼 때는 부품 이름표가 부품마다 붙는다 (조립한 모습에서는 부품이 겹쳐 이름표를 달지 않는다) */
export function MachineCanvas({ machine, view, names, note, onPick, onArea, handle, className }: {
  machine: Machine;
  view: MachineView;
  /** 이름표를 보일지 */
  names: boolean;
  /** 고른 조각 위에 적을 이름 (그림 번호와 도면 이름) */
  note?: string | null;
  /** piece는 3D에서 누른 조각 (묶음 이름표를 누르면 없다) */
  onPick: (unit: string | null, piece?: string | null) => void;
  onArea: (area: string) => void;
  handle: Ref<ModelHandle>;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null), scene = useRef<MachineScene | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [tries, setTries] = useState(0);
  const lastLost = useRef(0);
  const now = useRef({ view, onPick, onArea });
  now.current = { view, onPick, onArea };

  const alone = view.alone ? unitOf(machine, view.selected) : null;
  const tags = useMemo<Tag[]>(() => (alone
    ? (view.apart ? Object.entries(alone.labels ?? {}) : []).map(([key, name]) => ({ id: key, text: name, title: `${name} 도면 보기`, unit: alone.key, go: () => now.current.onPick(alone.key, key) }))
    : view.area
    ? unitsOf(machine, view.area).map((u) => ({ id: u.key, text: u.name, title: `${u.name} 도면 보기`, unit: u.key, go: () => now.current.onPick(u.key) }))
    : machine.areas.filter((a) => !a.extra || view.apart || a.key === view.on).map((a) => ({ id: a.key, text: a.name, title: `${a.name} 부위만 보기`, unit: a.tag, go: () => now.current.onArea(a.key) }))), [machine, view.area, view.apart, view.on, alone]);

  const chips = useRef(new Map<string, HTMLButtonElement>()), rods = useRef(new Map<string, SVGLineElement>());
  /** 이름표를 위에 둘지 아래에 둘지: 돌리는 동안 오르내리지 않게, 보는 부위가 바뀔 때만 정한다 */
  const up = useRef<{ of: Tag[]; keys: Set<string> } | null>(null);
  const layout = useRef(() => {}), noteTag = useRef<HTMLParagraphElement>(null);
  layout.current = () => {
    const s = scene.current;
    if (!s) return;
    const own = noteTag.current, at = own && view.selected ? s.spot(view.selected) : null;
    if (own) {
      own.style.visibility = at?.shown && !s.moving ? "visible" : "hidden";
      if (at) { const w = own.offsetWidth / 2 + 4; own.style.transform = `translate(${Math.min(s.box.w - w, Math.max(w, at.x))}px, ${Math.max(TOP + 14, at.y - 30)}px) translate(-50%, -50%)`; }
    }
    if (view.apart) {
      // 분해하면 이름표가 부품 바로 밑에 붙는다: 선으로 이을 것이 없다
      for (const t of tags) {
        const b = chips.current.get(t.id), l = rods.current.get(t.id), c = names && !s.moving ? s.tagSpot(t.id) : null;
        if (l) l.style.visibility = "hidden";
        if (b) b.style.visibility = c ? "visible" : "hidden";
        if (b && c) b.style.transform = `translate(${c.x}px, ${c.y}px) translate(-50%, -50%)`;
      }
      return;
    }
    const all = tags.flatMap((t) => { const p = s.spot(t.unit), b = chips.current.get(t.id); return p && b ? [{ key: t.id, x: p.x, y: p.y, w: b.offsetWidth }] : []; });
    if (!s.moving && all.length && up.current?.of !== tags) up.current = { of: tags, keys: splitChips(all, { ...s.box, top: TOP }) };
    const hide = !names || s.moving || up.current?.of !== tags;
    const placed = new Map(hide ? [] : placeChips(all.map((i) => ({ ...i, up: up.current!.keys.has(i.key) })), { ...s.box, top: TOP }).map((c) => [c.key, c]));
    for (const t of tags) {
      const b = chips.current.get(t.id), l = rods.current.get(t.id), c = placed.get(t.id);
      if (b) {
        b.style.visibility = c ? "visible" : "hidden";
        if (c) b.style.transform = `translate(${c.lx}px, ${c.ly}px) translate(-50%, -50%)`;
      }
      if (l) {
        l.style.visibility = c ? "visible" : "hidden";
        if (c) for (const [k, v] of [["x1", c.lx], ["y1", c.ly], ["x2", c.x], ["y2", c.y]] as const) l.setAttribute(k, String(v));
      }
    }
  };

  useEffect(() => {
    setState("loading");
    let made: MachineScene | null = null, off = false;
    // 다른 앱을 보고 오면 휴대폰이 3D를 거둬 가기도 한다: 한 번은 저절로 다시 그리고, 바로 또 그러면 단추를 보인다
    const lost = () => { if (Date.now() - lastLost.current > 10_000) { lastLost.current = Date.now(); setTries((n) => n + 1); } else setState("failed"); };
    const stop = whenPainted(() => {
      try {
        made = new MachineScene(host.current!, machine, { pick: (u, p) => now.current.onPick(u, p), frame: () => layout.current(), lost });
      } catch {
        setState("unable");
        return;
      }
      const s = scene.current = made;
      s.show(now.current.view, false);
      s.load().then(() => { if (!off) setState("ready"); }, (e) => { console.error(e); if (!off) setState("failed"); });
    });
    return () => { off = true; stop(); scene.current = null; made?.dispose(); };
  }, [machine, tries]);
  useEffect(() => { scene.current?.show(view); }, [view]);
  useEffect(() => { scene.current?.draw(); }, [tags, state, names, note]);
  useImperativeHandle(handle, () => ({ home: () => scene.current?.home(), focus: (k, piece) => scene.current?.focus(k, piece) }), []);

  const chosen = alone ? view.piece : view.area ? view.selected : null;
  return (
    <div className={cn("relative select-none overflow-hidden", className)} role="group" aria-label={`${machine.label} ${machine.title} 3D 모형`}>
      <div ref={host} className="absolute inset-0" />
      {state === "ready" && (
        <>
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
            {tags.map((t) => <line key={t.id} ref={(e) => { if (e) rods.current.set(t.id, e); else rods.current.delete(t.id); }} style={{ visibility: "hidden" }}
              className={chosen === t.id ? "stroke-amber-500" : "stroke-foreground/40"} strokeWidth={chosen === t.id ? 2 : 1} />)}
          </svg>
          {tags.map((t) => (
            <button key={t.id} type="button" title={t.title} aria-label={t.title} aria-pressed={view.area ? chosen === t.id : undefined} onClick={t.go} style={{ visibility: "hidden" }}
              ref={(e) => { if (e) chips.current.set(t.id, e); else chips.current.delete(t.id); }}
              className={cn("absolute left-0 top-0 whitespace-nowrap text-[11px] font-bold shadow-sm ring-1", view.apart ? "rounded-lg px-1.5 py-1" : "h-8 rounded-full px-1.5 min-[430px]:px-2.5 min-[430px]:text-xs",
                chosen === t.id ? "z-10 bg-amber-400 text-black ring-amber-500" : view.area ? "bg-card text-primary ring-primary/50" : "bg-card/90 text-foreground ring-foreground/15")}>
              {view.apart ? t.text.split(" · ").map((x) => <span key={x} className="block leading-[14px]">{x}</span>) : t.text}
            </button>
          ))}
          {note && <p ref={noteTag} style={{ visibility: "hidden" }} className="pointer-events-none absolute left-0 top-0 z-20 max-w-[80%] truncate rounded-md bg-foreground/85 px-2 py-1 text-xs font-semibold text-background shadow">{note}</p>}
        </>
      )}
      <CanvasState state={state} file={view.area ? undefined : machine.file} onRetry={() => setTries((n) => n + 1)} />
    </div>
  );
}
