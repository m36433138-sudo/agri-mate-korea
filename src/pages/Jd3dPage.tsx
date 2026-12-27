import { Suspense, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Box, ChevronRight, Layers, RotateCcw, Tag, Ungroup, X } from "lucide-react";
import { SheetGrid } from "@/components/diagrams/SheetGrid";
import { ModelWait } from "@/components/model3d/CanvasState";
import { MachineCanvas } from "@/components/model3d/lazy3d";
import type { MachineView } from "@/components/model3d/MachineScene";
import type { ModelHandle } from "@/components/model3d/ModelCanvas";
import { PictureBoard } from "@/components/model3d/PictureBoard";
import { FilterPick, PageHeader } from "@/components/page/PageParts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDiagrams, type Diagram } from "@/hooks/useDiagrams";
import { areaOf, unitOf } from "@/lib/machine3d";
import { jdMachine, JD6M } from "@/lib/jd6m";
import { groupOfKey, jdBoard, jdBooks } from "@/lib/jdSections";
import { jdPicture } from "@/lib/partPictures";
import { cn } from "@/lib/utils";

const NONE: Diagram[] = [];

/**
 * 존디어 트랙터 3D (시험): 6M 모양 한 대로 모든 존디어 책을 본다. 전체 → 부위 → 묶음을 누르면 그 묶음의 도면들이 작은 그림으로 나온다.
 * 얀마 3D(Machine3dPage)와 달리 그림 번호가 아니라 책의 쪽으로 나눈 묶음(jdSections.ts)을 쓴다. 보는 자리는 주소에 남긴다 (?m=책 번호&a=부위&u=묶음).
 */
export default function Jd3dPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { diagrams, isLoading } = useDiagrams();
  const books = useMemo(() => jdBooks(diagrams), [diagrams]);
  const book = books.find((b) => b.no === params.get("m")) ?? books[0];
  const board = useMemo(() => (book ? jdBoard(book.sheets) : null), [book]);
  // 이 책에 없는 것(앞작업기, 무단변속 …)은 그리지 않는다. 목록을 받기 전에는 기계 한 대를 그대로
  const machine = useMemo(() => (board ? jdMachine(board.sections.flatMap((s) => s.groups.map((g) => g.group.key))) : JD6M), [board]);
  const unit = unitOf(machine, params.get("u")), area = params.get("a") ? areaOf(machine, unit?.area ?? params.get("a")) : null;
  const [bare, setBare] = useState(false), [names, setNames] = useState(true);
  const apart = params.get("x") === "1";
  const canvas = useRef<ModelHandle>(null);

  const go = (next: { m?: string | null; a?: string | null; u?: string | null; x?: string | null }, replace = false) => {
    const q = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v); else q.delete(k);
    setParams(q, { replace });
  };
  const enter = (a: string) => go({ a, u: unit?.area === a ? unit.key : null });
  const pick = (key: string | null) => {
    if (apart && !area) { const to = unitOf(machine, key); if (to) enter(to.area); return; }
    const same = key === (unit?.key ?? null);
    if (!(same && area)) go({ u: same ? null : key }, true);
  };
  const view = useMemo<MachineView>(() => ({ area: area?.key ?? null, selected: unit?.key ?? null, piece: null, bare, apart }), [area?.key, unit?.key, bare, apart]);
  const own = board?.sections.find((s) => s.section.key === area?.key)?.groups ?? [];
  const sheets = board?.sections.flatMap((s) => s.groups).find((g) => g.group.key === unit?.key)?.sheets ?? NONE;
  const size = cn("min-h-[20rem] lg:h-[62svh]", apart && !area ? "h-[60svh]" : "h-[52svh]");
  const covered = !area || ["ch", "cb", "dt"].includes(area.key);
  const back = () => { const q = new URLSearchParams(); const at = unit?.key ?? area?.key; if (at) q.set("sec", at); navigate(`/diagrams${q.size ? `?${q}` : ""}`); };

  return (
    <div className="space-y-4">
      <PageHeader title={<span className="flex items-center gap-2"><Button variant="ghost" size="icon" className="-ml-2 h-9 w-9" aria-label="부품 도면으로" onClick={back}><ArrowLeft className="h-5 w-5" /></Button>트랙터 3D <Badge variant="secondary" className="shrink-0">존디어 시험</Badge></span>}
        sub={area ? "이름표나 부품을 누르면 그 자리의 도면이 나와요." : apart ? "벌어진 부위를 누르면 그 부위만 다시 분해돼요." : "이름표를 누르면 그 부위만 보여 줘요."} />

      {books.length > 1 && book && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <FilterPick label="기종" className="min-w-[9.5rem]" many value={book.no} onChange={(m) => go({ m }, true)} options={books.map((b) => ({ value: b.no, label: b.label }))} />
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">모양은 6M 기준이고, 도면은 고른 기종의 책이에요</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-3 lg:sticky lg:top-20">
          <div className="relative overflow-hidden rounded-xl border bg-gradient-to-b from-slate-100 to-slate-300 dark:from-slate-600 dark:to-slate-800">
            {isLoading && !board ? <div className={cn("relative", size)}><ModelWait file={area ? undefined : JD6M.file} /></div> : (
              <Suspense fallback={<div className={cn("relative", size)}><ModelWait file={area ? undefined : JD6M.file} /></div>}>
                <MachineCanvas machine={machine} className={size} view={view} names={names} onPick={pick} onArea={enter} handle={canvas} note={null} />
              </Suspense>
            )}
            <nav aria-label="보는 자리" className="absolute left-2 top-2 flex items-center gap-0.5 rounded-lg bg-card/90 px-1 text-xs font-medium shadow-sm">
              <button type="button" disabled={!area} onClick={() => go({ a: null })} className={cn("h-9 rounded px-2", area ? "text-primary" : "font-bold")}>전체</button>
              {area && <><ChevronRight className="h-3 w-3 text-muted-foreground" /><span className="px-2 py-2 font-bold">{area.name}</span></>}
            </nav>
            <div className="absolute right-2 top-2 flex gap-1.5">
              {covered && !apart && <Button type="button" size="sm" variant={bare ? "default" : "secondary"} className="h-9 gap-1.5 px-2.5 shadow-sm" aria-pressed={bare} aria-label="덮개 벗기기" onClick={() => setBare((v) => !v)}><Layers className="h-4 w-4" /> <span className={cn(area && "hidden sm:inline")}>덮개 벗기기</span></Button>}
              <Button type="button" size="icon" variant={names ? "secondary" : "default"} className="h-9 w-9 shadow-sm" aria-pressed={!names} aria-label={names ? "이름표 숨기기" : "이름표 보이기"} title={names ? "이름표 숨기기" : "이름표 보이기"} onClick={() => setNames((v) => !v)}><Tag className="h-4 w-4" /></Button>
              <Button type="button" size="icon" variant="secondary" className="h-9 w-9 shadow-sm" aria-label="처음 각도로" title="처음 각도로" onClick={() => canvas.current?.home()}><RotateCcw className="h-4 w-4" /></Button>
            </div>
            <div className="relative grid grid-cols-2 border-t bg-card" role="group" aria-label="보는 모습">
              {([[false, "조립한 모습", Box], [true, "분해한 모습", Ungroup]] as const).map(([on, text, Icon]) => (
                <button key={text} type="button" aria-pressed={apart === on} onClick={() => go({ x: on ? "1" : null }, true)}
                  className={cn("flex h-11 items-center justify-center gap-1.5 text-sm font-semibold", apart === on ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
                  <Icon className="h-4 w-4" /> {text}
                </button>
              ))}
            </div>
          </div>
          {unit && (
            <div className="flex items-start gap-2 rounded-xl border bg-card p-3" aria-live="polite">
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{unit.name}</p><p className="text-xs text-muted-foreground">{groupOfKey(unit.key)?.hint}</p></div>
              {!area && <Button type="button" size="sm" variant="outline" className="h-9 shrink-0" onClick={() => enter(unit.area)}>이 부위만 보기</Button>}
              <Button type="button" variant="ghost" size="icon" className="-mr-1 h-9 w-9 shrink-0" aria-label="고른 것 풀기" onClick={() => go({ u: null }, true)}><X className="h-4 w-4" /></Button>
            </div>
          )}
        </div>

        <div className="space-y-4">
          {isLoading && !board ? <div className="grid grid-cols-3 gap-2">{[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="aspect-square rounded-xl" />)}</div>
            : !board ? <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">등록된 존디어 도면이 없어요.</p>
            : unit ? (
              <section aria-label={`${unit.name} 도면`}>
                <h2 className="mb-2 text-sm font-semibold">{unit.name} 도면</h2>
                {sheets.length ? <SheetGrid of={`${book?.no}|${unit.key}`} sheets={sheets} onOpen={(d) => navigate(`/diagrams?d=${d.id}`)} className="xl:grid-cols-4" />
                  : <p className="rounded-xl border bg-card px-3 py-4 text-sm text-muted-foreground">이 책에는 이 자리로 나눈 도면이 없어요.</p>}
              </section>
            ) : area ? (
              <section aria-label={area.name}>
                <h2 className="mb-2 text-sm font-semibold">{area.name}</h2>
                <PictureBoard label={area.name} onPick={(k) => { pick(k); canvas.current?.focus(k); }} items={own.map(({ group: g }) => ({ key: g.key, name: g.name, hint: g.hint, picture: jdPicture(g.key) }))} />
              </section>
            ) : (
              <section aria-label="볼 곳">
                <h2 className="mb-2 text-sm font-semibold">어디를 볼까요?</h2>
                <PictureBoard label="부위" onPick={enter} items={board.sections.map(({ section: s }) => ({ key: s.key, code: s.code, name: s.name, hint: s.hint, picture: jdPicture(s.key) }))} />
              </section>
            )}
          <p className="text-xs leading-relaxed text-muted-foreground">6M의 겉모습과 부품책의 묶음을 보고 비율대로 그린 모형이에요. 기종마다 생김새가 조금씩 다르고 실제 크기와도 달라요. 주문은 꼭 부품번호로 하세요.</p>
        </div>
      </div>
    </div>
  );
}
