import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowLeft, ArrowRight, Check, ChevronDown, PackagePlus, PartyPopper, RotateCw, Search, Undo2, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/page/PageParts";
import type { CountStore, SaveItem } from "@/lib/countStore";
import { NONE_COL, columnOf, findParts, homeOf, leftOf, nextBay, nextColumn, spotNames, type CountPart, type PlanBay, type PlanColumn } from "@/lib/stockCount";
import { cn } from "@/lib/utils";
import { CountRow, type RowDo } from "./CountRow";
import { FixSheet } from "./FixSheet";
import { FoundSheet } from "./FoundSheet";
import { n } from "./countData";

/** 한 번에 그리는 줄 수 (더 내리면 이만큼씩 더) */
const STEP = 40;
/** 줄이 올라온 바로 뒤에 또 눌린 것은 두 번 눌린 것으로 보고 넘긴다 */
const GUARD = 350;
/** 이만큼 안에 센 사람이 있으면 「지금 세는 중」 */
const NEAR = 10 * 60_000;
export const colName = (key: string) => (/^[A-Z가-힣]{1,3}$/.test(key) && key !== "기타" ? `${key}열` : key);

/**
 * 창고에서 세는 화면 (화면 전체). 칸을 하나씩 펴고, 줄마다 「맞아요」.
 * 누르면 그 줄은 얇아지고 다음 줄이 같은 자리로 올라와서 엄지를 옮기지 않아도 된다.
 */
export function CountRun({ store, version, plan, column, mine, canCount, jump, onColumn, onClose }: {
  store: CountStore; version: number; plan: PlanColumn[]; column: PlanColumn; /** 내가 맡은 열 */ mine: string[] | null; canCount: boolean; /** 이 부품부터 보이게 */ jump: string | null;
  onColumn: (key: string, code?: string) => void; onClose: () => void;
}) {
  const [bayKey, setBayKey] = useState<string | null>(() => (jump && column.bays.find((b) => b.codes.includes(jump))?.key) || (nextBay(column, null, store.done) ?? column.bays[0])?.key || null);
  const [onlyLeft, setOnlyLeft] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [hit, setHit] = useState<string | null>(jump);
  const [fix, setFix] = useState<{ part: CountPart; spot: string; what: "qty" | "loc" } | null>(null);
  const [found, setFound] = useState<string | null>(null);
  const [acts, setActs] = useState<{ key: string; text: string }[]>([]);
  const [undoing, setUndoing] = useState(false), [undone, setUndone] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null), last = useRef(0), hold = useRef<number | null>(null), here = useRef<string | null>(null);

  const left = leftOf(column.codes, store.done), total = column.codes.length;
  const spots = useMemo(() => spotNames(store.parts.values()), [store, store.shape]); // eslint-disable-line react-hooks/exhaustive-deps
  const failed = store.unsent.filter((s) => s.state === "failed"), refused = store.unsent.filter((s) => s.state === "refused");
  const waiting = store.unsent.reduce((k, s) => k + (s.state === "refused" ? 0 : s.items.length), 0);
  const asked = store.asked.entries().next().value as [string, { want: SaveItem; now: CountPart | null }] | undefined;

  /* 다 센 칸은 접고 저절로 다음 칸으로 */
  const bay = column.bays.find((b) => b.key === bayKey) ?? null;
  const bayLeft = bay ? leftOf(bay.codes, store.done) : 0;
  const was = useRef<{ key: string | null; left: number }>({ key: null, left: 0 });
  useEffect(() => {
    const before = was.current;
    was.current = { key: bayKey, left: bayLeft };
    if (!bay || before.key !== bayKey || before.left === 0 || bayLeft > 0) return;
    const next = nextBay(column, bayKey, store.done);
    const t = setTimeout(() => { hold.current = null; setHit(null); setBayKey(next?.key ?? null); if (next) requestAnimationFrame(() => toBay(next.key)); }, 450);
    return () => clearTimeout(t);
  }, [bayKey, bayLeft]); // eslint-disable-line react-hooks/exhaustive-deps

  const toBay = (key: string) => body.current?.querySelector(`[data-bay="${CSS.escape(key)}"]`)?.scrollIntoView({ block: "start" });
  /* 찾아온 부품이 보이게 */
  useEffect(() => {
    if (!hit) { if (bayKey) toBay(bayKey); return; }
    const t = setTimeout(() => body.current?.querySelector(`[data-code="${CSS.escape(hit)}"]`)?.scrollIntoView({ block: "center" }), 60);
    return () => clearTimeout(t);
  }, [hit, column.key]); // eslint-disable-line react-hooks/exhaustive-deps

  /* 방금 누른 단추가 있던 높이에 다음 줄의 단추를 맞춘다 */
  useLayoutEffect(() => {
    const y = hold.current, box = body.current;
    if (y === null || !box) return;
    hold.current = null;
    const next = [...box.querySelectorAll<HTMLElement>("[data-go]")].find((el) => el.getBoundingClientRect().top > y - 200);
    if (next) box.scrollTop += next.getBoundingClientRect().top - y;
  }, [version]);

  const quick = () => { const t = Date.now(); if (t - last.current < GUARD) return true; last.current = t; return false; };
  const put = useCallback((items: SaveItem[], text: string) => {
    const key = store.save(items);
    here.current = items[items.length - 1].spot;
    setActs((a) => [...a.slice(-29), { key, text }]);
  }, [store]);
  const act = useMemo<RowDo>(() => ({
    ok: (p, spot, el) => { if (quick()) return; hold.current = el?.getBoundingClientRect().top ?? null; put([store.okItem(p, spot)], `${p.code} · ${n(p.qty)}개 맞음`); },
    none: (p, spot, el) => { if (quick()) return; hold.current = el?.getBoundingClientRect().top ?? null; put([{ ...store.okItem(p, spot), qty: 0 }], `${p.code} · 없음 (0개)`); },
    fix: (p, spot, what) => { if (Date.now() - last.current >= GUARD) setFix({ part: p, spot, what }); },
    retry: store.retry,
    goto: (code) => goto(code),
  }), [store, put]); // eslint-disable-line react-hooks/exhaustive-deps
  const goto = (code: string) => {
    setQuery(null);
    const p = store.shown(code), col = plan.find((c) => c.codes.includes(code));
    if (!col) { setFound(p?.code ?? code); return; }
    if (col.key !== column.key) { onColumn(col.key, code); return; }
    setBayKey(col.bays.find((b) => b.codes.includes(code))!.key); setHit(null); requestAnimationFrame(() => setHit(code));
  };
  const spotOk = (all: CountPart[], spot: string) => { const items = all.slice(0, 300); if (!quick()) put(items.map((p) => store.okItem(p, spot)), `${spot || "이 묶음"} · ${n(items.length)}개 다 맞음`); };
  const done = (item: SaveItem) => {
    const p = store.shown(item.code), qty = p && item.qty === p.qty ? `${n(item.qty)}개` : p ? `${n(p.qty)} → ${n(item.qty)}개` : `새로 ${n(item.qty)}개`;
    put([item], `${item.code} · ${qty}${p && (item.main ?? "") !== (p.main ?? "") ? ` · ${item.main ?? "위치 지움"}` : ""}`);
    setFix(null); setFound(null);
  };
  const undo = async () => {
    const a = lastAct;
    if (!a || undoing) return;
    setUndoing(true);
    try { await store.undo(a.key); setActs((l) => l.filter((x) => x.key !== a.key)); setUndone(a.text); setTimeout(() => setUndone((t) => (t === a.text ? null : t)), 2500); }
    catch (e) { toast.error("되돌리지 못했어요", { description: (e as Error).message }); if ((e as { hint?: string }).hint === "count_moved") setActs((l) => l.filter((x) => x.key !== a.key)); }
    setUndoing(false);
  };
  const after = left === 0 ? nextColumn(plan, column.key, store.done, mine) : null;
  const hits = query && query.trim().length > 1 ? findParts(store.parts.values(), query, 20) : [];
  const lastAct = acts.filter((a) => !store.void.has(a.key)).pop();

  return (
    <DialogPrimitive.Root open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => { if (query !== null) { e.preventDefault(); setQuery(null); } }}
          className="fixed inset-0 z-50 flex flex-col bg-background outline-none">
          <header className="shrink-0 border-b bg-background px-2 pt-[var(--sat)]">
            <div className="mx-auto flex h-14 max-w-2xl items-center gap-1">
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="열 고르기로 돌아가기" onClick={() => (query !== null ? setQuery(null) : onClose())}><ArrowLeft className="h-6 w-6" /></Button>
              {query !== null ? <><DialogPrimitive.Title className="sr-only">품번으로 찾기</DialogPrimitive.Title><SearchField value={query} onChange={setQuery} placeholder="품번 뒷자리나 이름" className="mr-1 [&_input]:text-base" /></> : (
                <>
                  <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-xl font-bold tabular-nums">{colName(column.key)} <span className={cn("text-lg", left ? "text-primary" : "text-emerald-600 dark:text-emerald-400")}>· {left ? `${n(left)}개 남음` : "다 셌어요"}</span></DialogPrimitive.Title>
                  <Button variant="ghost" className={cn("h-11 shrink-0 rounded-xl px-2.5 text-sm", onlyLeft && "bg-primary/10 font-bold text-primary")} aria-pressed={onlyLeft} onClick={() => setOnlyLeft(!onlyLeft)}>안 센 것만</Button>
                  <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="품번으로 찾기" onClick={() => setQuery("")}><Search className="h-5 w-5" /></Button>
                </>
              )}
            </div>
            <div className="-mx-2 h-1 bg-foreground/[0.08]" role="progressbar" aria-label="이 열에서 센 부품" aria-valuemin={0} aria-valuemax={total} aria-valuenow={total - left}><div className="h-full bg-primary transition-[width]" style={{ width: `${total ? ((total - left) / total) * 100 : 100}%` }} /></div>
          </header>

          <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]">
            <div className="mx-auto max-w-2xl space-y-2 px-2 py-2 pb-[45vh]">
              {query !== null ? (
                <ul className="divide-y rounded-2xl border bg-card">
                  {hits.map((p) => { const c = store.latest.get(p.code); return (
                    <li key={p.code}><button type="button" className="flex min-h-14 w-full items-center gap-2 px-4 py-2 text-left" onClick={() => goto(p.code)}>
                      <span className="min-w-0 flex-1"><b className="block truncate text-base">{p.code}</b><span className="block truncate text-sm text-muted-foreground">{p.name}</span></span>
                      <span className="shrink-0 text-right text-sm"><b>{homeOf(p) ?? "위치 없음"}</b><span className="block text-muted-foreground">{n(p.qty)}개{c && " · 셌음"}</span></span>
                    </button></li>); })}
                  {hits.length === 0 && <li className="p-5 text-center text-sm text-muted-foreground">{(query ?? "").trim().length > 1 ? <>「{query}」는 이 창고 재고에 없어요.{canCount && <Button variant="outline" className="mt-3 h-11 w-full rounded-xl" onClick={() => { setFound(query); setQuery(null); }}>여기 있어요 · 넣기</Button>}</> : "두 글자부터 찾아요. 하이픈은 안 쳐도 돼요."}</li>}
                </ul>
              ) : (
                <>
                  {!canCount && <p className="rounded-2xl border bg-muted/40 p-3 text-sm text-muted-foreground">{store.info?.count.status === "closed" ? "마친 실사라 보기만 할 수 있어요." : "맡은 사람만 셀 수 있어요. 같이 세려면 계획의 「맡은 사람」에 넣어 달라고 해 주세요."}</p>}
                  {left === 0 && total > 0 && (
                    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center">
                      <PartyPopper className="mx-auto h-8 w-8 text-emerald-600 dark:text-emerald-400" />
                      <p className="mt-1 text-lg font-bold">{colName(column.key)} {n(total)}개를 다 셌어요</p>
                      {after ? <Button className="mt-3 h-14 w-full gap-1.5 rounded-2xl text-lg font-bold" onClick={() => onColumn(after.key)}>{colName(after.key)} 세기 · {n(leftOf(after.codes, store.done))}개<ArrowRight className="h-5 w-5" /></Button>
                        : <Button className="mt-3 h-14 w-full rounded-2xl text-lg font-bold" onClick={onClose}>모든 열을 다 셌어요</Button>}
                    </div>
                  )}
                  {column.bays.map((b) => (
                    <Bay key={b.key} bay={b} open={b.key === bayKey} store={store} version={version} onlyLeft={onlyLeft} canCount={canCount} hit={hit} act={act} onToggle={() => { setHit(null); setBayKey(b.key === bayKey ? null : b.key); }} onSpotOk={spotOk} />
                  ))}
                </>
              )}
            </div>
          </div>

          <footer className="shrink-0 border-t bg-background/95 px-3 pb-[max(0.5rem,var(--sab))] pt-2 backdrop-blur">
            <div className="mx-auto max-w-2xl space-y-2">
              {refused.map((s) => (
                <div key={s.key} role="alert" className="flex items-center gap-2 rounded-xl bg-destructive/10 p-2.5 text-sm"><span className="min-w-0 flex-1"><b>{s.items.length > 1 ? `${s.items[0].code} 등 ${s.items.length}개` : s.items[0].code}</b> 저장하지 못했어요. {s.problem}</span><Button size="sm" variant="outline" className="h-10 shrink-0" onClick={() => store.drop(s.key)}>알겠어요</Button></div>
              ))}
              {failed.length > 0 && (
                <div role="status" className="flex items-center gap-2 rounded-xl bg-amber-500/15 p-2.5 text-sm"><WifiOff className="h-5 w-5 shrink-0" /><span className="min-w-0 flex-1 leading-snug"><b>{n(waiting)}개</b>가 아직 저장 안 됐어요. 계속 세도 돼요, 이어지면 저절로 보내요.</span><Button size="sm" variant="outline" className="h-10 shrink-0 gap-1 bg-card" onClick={store.retry}><RotateCw className="h-4 w-4" />다시</Button></div>
              )}
              {asked && <Ask key={asked[0]} code={asked[0]} want={asked[1].want} now={asked[1].now} more={store.asked.size - 1}
                onNow={() => put([store.okItem(store.shown(asked[0])!, asked[1].want.spot)], `${asked[0]} · ${n(asked[1].now!.qty)}개 맞음`)}
                onWant={() => { const p = asked[1].now!, w = asked[1].want; put([{ ...w, create: undefined, seen: { q: p.qty, m: p.main, s: p.sub } }], `${asked[0]} · ${n(p.qty)} → ${n(w.qty)}개`); }}
                onSkip={() => store.answered(asked[0])} />}
              <div className="flex items-center gap-2">
                {undone !== null ? <p role="status" className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl bg-emerald-500/10 px-3 text-sm leading-tight"><Check className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={3} /><span className="min-w-0"><b className="block">되돌렸어요</b><span className="block truncate text-xs text-muted-foreground">{undone}</span></span></p> : lastAct ? (
                  <button type="button" disabled={undoing} onClick={() => void undo()} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl border bg-card px-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
                    <Undo2 className="h-5 w-5 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 text-sm leading-tight"><b className="block">되돌리기</b><span className="block truncate text-xs text-muted-foreground">{lastAct.text}</span></span>
                  </button>
                ) : <p className="min-w-0 flex-1 break-keep text-xs leading-snug text-muted-foreground">{canCount ? "맞으면 「맞아요」, 다르면 숫자나 위치를 누르세요." : ""}</p>}
                {canCount && <Button variant="outline" className="h-12 shrink-0 gap-1.5 rounded-xl px-3 font-semibold" onClick={() => setFound("")}><PackagePlus className="h-5 w-5" />목록에 없어요</Button>}
              </div>
            </div>
          </footer>

          {fix && <FixSheet part={fix.part} spot={fix.spot} start={fix.what} spots={spots} onClose={() => setFix(null)} onSave={done} />}
          {found !== null && <FoundSheet store={store} branch={store.info!.count.branch} start={found} spots={spots} spot={currentSpot(bay, here.current, store)} onClose={() => setFound(null)} onSave={done} />}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** 지금 서 있는 자리: 이 칸에서 마지막으로 센 자리, 없으면 처음 안 센 자리 */
function currentSpot(bay: PlanBay | null, last: string | null, store: CountStore): string | null {
  if (!bay || bay.key.startsWith(NONE_COL)) return last && columnOf(last) !== NONE_COL ? last : null;
  if (last && bay.spots.some((s) => s.name === last)) return last;
  return (bay.spots.find((s) => s.items.some((i) => i.role === "home" && !store.done(i.code))) ?? bay.spots[bay.spots.length - 1])?.name || null;
}

/** 그 사이 재고가 바뀐 것: 다시 묻는다 */
function Ask({ code, want, now, more, onNow, onWant, onSkip }: { code: string; want: SaveItem; now: CountPart | null; more: number; onNow: () => void; onWant: () => void; onSkip: () => void }) {
  const moved = now && (now.main ?? "") !== (want.seen.m ?? "");
  const same = !!now && now.qty === want.qty;
  return (
    <div role="alert" className="space-y-2 rounded-xl border-2 border-amber-500/50 bg-amber-500/10 p-3">
      <p className="text-[15px] leading-snug"><b>{code}</b>{more > 0 && <span className="text-xs text-muted-foreground"> 말고 {more}개 더</span>}<br />
        {!now ? "그 사이 재고 목록에서 지워졌어요." : want.create ? <>그 사이 다른 사람이 넣었어요. 지금 {now.qty}개예요.</> : <>{now.qty !== want.seen.q && <>방금 <b>{want.seen.q}개 → {now.qty}개</b>로 바뀌었어요 (팔렸거나 들어왔어요). </>}{moved && <>위치가 <b>{want.seen.m ?? "없음"} → {now.main ?? "없음"}</b>로 바뀌었어요. </>}다시 봐 주세요.</>}</p>
      <div className="flex gap-2">
        {!now ? <Button className="h-12 flex-1 rounded-xl" onClick={onSkip}>알겠어요</Button> : <>
          <Button className="h-12 min-w-0 flex-1 rounded-xl text-base font-bold" onClick={onNow}>지금 {n(Math.max(0, now.qty))}개 맞아요</Button>
          {(!same || moved) && <Button variant="outline" className="h-12 min-w-0 flex-1 rounded-xl bg-card text-base font-bold" onClick={onWant}>{same ? "내가 적은 위치로" : `${n(want.qty)}개로 고치기`}</Button>}
        </>}
      </div>
    </div>
  );
}

/** 칸 하나: 접힌 머리줄, 펴면 자리마다 부품 */
const Bay = memo(function Bay({ bay, open, store, version, onlyLeft, canCount, hit, act, onToggle, onSpotOk }: {
  bay: PlanBay; open: boolean; store: CountStore; version: number; onlyLeft: boolean; canCount: boolean; hit: string | null; act: RowDo; onToggle: () => void; onSpotOk: (items: CountPart[], spot: string) => void;
}) {
  void version; // 센 것이 늘면 다시 그린다
  const [shown, setShown] = useState(STEP);
  const more = useRef<HTMLDivElement>(null);
  const all = bay.spots.reduce((k, s) => k + s.items.length, 0);
  const at = hit && open ? bay.spots.flatMap((s) => s.items).findIndex((i) => i.role === "home" && i.code === hit) : -1;
  const limit = Math.max(shown, at + STEP);
  useEffect(() => {
    const el = more.current;
    if (!open || !el) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setShown((s) => s + STEP); }, { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, [open, limit]);
  const left = leftOf(bay.codes, store.done), total = bay.codes.length, me = store.info?.me;
  // 다른 사람이 조금 전에 센 칸이면 알려 준다
  let other: { who: string; at: number } | null = null;
  for (const c of bay.codes) { const e = store.latest.get(c); if (e && e.userId !== me && (!other || Date.parse(e.at) > other.at)) other = { who: e.who ?? "다른 사람", at: Date.parse(e.at) }; }
  const ago = other ? Date.now() - other.at : 0;
  let room = limit;
  return (
    <section data-bay={bay.key} className={cn("scroll-mt-2 overflow-hidden rounded-2xl border bg-card", !left && total > 0 && !open && "opacity-70")}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-14 w-full items-center gap-2.5 px-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="min-w-0 flex-1"><span className="text-lg font-bold">{bay.name}</span>{bay.range && <span className="ml-1.5 text-sm text-muted-foreground">{bay.range}번</span>}
          {other && ago < NEAR && <span className="block truncate text-xs font-semibold text-sky-700 dark:text-sky-300">{other.who} · {ago < 60_000 ? "방금" : `${Math.floor(ago / 60_000)}분 전`} 셌어요</span>}</span>
        {left ? <span className="shrink-0 text-sm tabular-nums"><b className="text-base">{n(left)}</b><span className="text-muted-foreground">개 남음</span></span>
          : total ? <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-emerald-700 dark:text-emerald-300"><Check className="h-4 w-4" strokeWidth={3} />{n(total)}개</span> : null}
        <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t">
          {bay.spots.map((s) => {
            if (room <= 0) return null;
            const items = (onlyLeft ? s.items.filter((i) => i.role === "home" && !store.done(i.code)) : s.items).slice(0, room);
            room -= items.length;
            if (!items.length) return null;
            const todo = s.items.filter((i) => i.role === "home" && !store.done(i.code)).map((i) => store.shown(i.code)!).filter((p) => p && p.qty >= 0);
            return (
              <div key={s.key} className="border-b last:border-0">
                {/* 부품이 하나뿐인 자리는 줄의 위치 표시로 충분하다 */}
                {s.name && s.items.length > 1 && (
                  <div className="flex min-h-12 items-center gap-2 border-b bg-muted/60 px-4 py-1">
                    <span className="min-w-0 flex-1 truncate text-base font-bold">{s.name}</span>
                    {canCount && todo.length > 1 && <Button variant="outline" size="sm" className="h-10 shrink-0 gap-1 rounded-lg bg-card font-semibold" onClick={() => onSpotOk(todo, s.name)}><Check className="h-4 w-4" />이 자리 {n(todo.length)}개 다 맞아요</Button>}
                  </div>
                )}
                <ul>
                  {items.map((i) => {
                    const p = store.shown(i.code);
                    if (!p) return null;
                    const e = store.latest.get(i.code), home = i.role === "home";
                    return <CountRow key={`${i.role}${i.code}`} part={p} role={i.role} spot={s.name} entry={home ? e : undefined} pending={home ? store.pending(i.code)?.state : undefined} mine={e?.userId === me}
                      hold={store.info?.holds[i.code] ?? 0} wait={store.info?.waits[i.code] ?? 0} canCount={canCount} hit={home && hit === i.code} act={act} />;
                  })}
                </ul>
              </div>
            );
          })}
          {all > limit && <div ref={more} className="h-10" />}
          {onlyLeft && left === 0 && <p className="px-4 py-4 text-center text-sm text-muted-foreground">이 칸은 다 셌어요</p>}
        </div>
      )}
    </section>
  );
});
