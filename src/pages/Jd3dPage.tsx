import { Suspense, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Box, ChevronRight, Layers, RotateCcw, Tag, Ungroup, X } from "lucide-react";
import CartBar from "@/components/diagrams/CartBar";
import { SheetGrid } from "@/components/diagrams/SheetGrid";
import { ModelWait } from "@/components/model3d/CanvasState";
import { MachineCanvas } from "@/components/model3d/lazy3d";
import type { MachineView } from "@/components/model3d/MachineScene";
import type { ModelHandle } from "@/components/model3d/ModelCanvas";
import { PictureBoard } from "@/components/model3d/PictureBoard";
import { FilterChips, FilterPick, PageHeader } from "@/components/page/PageParts";
import { Badge } from "@/components/ui/badge";
import { DetailButton } from "@/components/model3d/DetailButton";
import { viewer } from "@/components/model3d/viewerStyles";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDiagrams, type Diagram } from "@/hooks/useDiagrams";
import { areaOf, unitOf } from "@/lib/machine3d";
import { jdMachine, JD_LIDDED, JD6M } from "@/lib/jd6m";
import { JD_REST, jdPartSheets } from "@/lib/jdParts";
import { groupOfKey, jdBoard, jdBooks } from "@/lib/jdSections";
import { jdPartPicture, jdPicture } from "@/lib/partPictures";
import { cn } from "@/lib/utils";

const NONE: Diagram[] = [];

/**
 * 존디어 트랙터 3D (시험): 6M 모양 한 대로 모든 존디어 책을 본다. 전체 → 부위(뒤차축) → 묶음(디퍼렌셜) → 부품(링기어)으로 들어가고, 부품을 누르면 그 부품의 도면들만 나온다.
 * 얀마 3D(Machine3dPage)와 달리 그림 번호가 아니라 책의 쪽으로 나눈 묶음(jdSections.ts)과 제목으로 가린 부품(jdParts.ts)을 쓴다.
 * 보는 자리는 주소에 남긴다 (?m=책 번호&a=부위&u=묶음&p=부품). 묶음만 볼 때는 분해한 모습이 먼저 나온다 (x=0이면 조립한 모습).
 */
export default function Jd3dPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { diagrams, isLoading } = useDiagrams();
  const books = useMemo(() => jdBooks(diagrams), [diagrams]);
  const book = books.find((b) => b.no === params.get("m")) ?? books[0];
  const board = useMemo(() => (book ? jdBoard(book.sheets) : null), [book]);
  // 이 책에 없는 것(앞작업기, 무단변속 …)은 그리지 않는다. 목록을 받기 전에는 기계 한 대를 그대로
  const groups = useMemo(() => new Map(board?.sections.flatMap((s) => s.groups).map((g) => [g.group.key, { sheets: g.sheets, parts: jdPartSheets(g.group.key, g.sheets) }])), [board]);
  const machine = useMemo(() => (groups.size ? jdMachine([...groups.keys()], Object.fromEntries([...groups].map(([k, g]) => [k, Object.fromEntries(g.parts.filter((p) => p.part !== JD_REST).map((p) => [p.part.key, p.part.name]))]))) : JD6M), [groups]);
  const unit = unitOf(machine, params.get("u")), area = params.get("a") ? areaOf(machine, unit?.area ?? params.get("a")) : null;
  const [bare, setBare] = useState(false), [names, setNames] = useState(true);
  // 묶음 하나만 보는 자리: 나눌 부품이 둘은 있어야 한다
  const own = unit ? groups.get(unit.key) : undefined, alone = !!area && !!unit && Object.keys(unit.labels ?? {}).length > 1;
  const part = alone ? own?.parts.find((p) => p.part.key === params.get("p")) ?? null : null;
  const apart = alone ? params.get("x") !== "0" : params.get("x") === "1";
  const canvas = useRef<ModelHandle>(null);

  const go = (next: { m?: string | null; a?: string | null; u?: string | null; p?: string | null; x?: string | null }, replace = false) => {
    const q = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v); else q.delete(k);
    setParams(q, { replace });
  };
  const enter = (a: string) => go({ a, u: null, p: null, x: apart && !area ? "1" : null });
  const pick = (key: string | null, piece?: string | null) => {
    if (alone) {
      // 이 책에 도면이 없는 부품은 고를 것이 없다
      const to = key === unit!.key && piece && unit!.labels![piece] ? piece : null;
      if (to || part) go({ p: to === part?.part.key ? null : to }, true);
      return;
    }
    const to = unitOf(machine, key);
    if (apart && !area) { if (to) enter(to.area); return; }
    // 부위 안에서 묶음을 누르면 그 묶음으로 들어간다
    if (area) { if (to && to.key !== unit?.key) go({ u: to.key, p: null, x: null }); else if (unit) go({ u: null }, true); return; }
    go({ u: to && to.key !== unit?.key ? to.key : null }, true);
  };
  const view = useMemo<MachineView>(() => ({ area: area?.key ?? null, selected: unit?.key ?? null, piece: part?.part.key ?? null, bare, apart, alone }), [area?.key, unit?.key, part?.part.key, bare, apart, alone]);
  const inArea = board?.sections.find((s) => s.section.key === area?.key)?.groups ?? [];
  const sheets = part?.sheets ?? own?.sheets ?? NONE;
  const size = cn("min-h-[20rem] lg:h-[62svh]", apart && !area ? "h-[60svh]" : "h-[52svh]");
  const covered = alone ? JD_LIDDED.has(unit!.key) : !area || ["ch", "cb", "dt"].includes(area.key);
  const back = () => { const q = new URLSearchParams(); const at = part ? `${unit!.key}_${part.part.key}` : unit?.key ?? area?.key; if (at) q.set("sec", at); navigate(`/diagrams${q.size ? `?${q}` : ""}`); };

  return (
    <div className="space-y-2.5 sm:space-y-3">
      <PageHeader title={<span className="flex items-center gap-2"><Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-xl border bg-card shadow-sm" aria-label="부품 도면으로" onClick={back}><ArrowLeft className="h-5 w-5" /></Button>트랙터 3D <Badge variant="secondary" className="shrink-0 border-primary/20 bg-primary/10 text-primary">존디어 시험</Badge></span>}
        sub={alone ? "부품을 누르면 그 부품의 도면만 나와요." : area ? "이름표나 부품을 누르면 그 묶음이 부품으로 벌어져요." : apart ? "벌어진 부위를 누르면 그 부위만 다시 분해돼요." : "이름표를 누르면 그 부위만 보여 줘요."} />

      {books.length > 1 && book && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <FilterPick label="기종" className="min-w-[9.5rem]" many value={book.no} onChange={(m) => go({ m }, true)} options={books.map((b) => ({ value: b.no, label: b.label }))} />
          <p className="min-w-0 flex-1 break-keep text-xs text-muted-foreground">모양은 6M 기준이고, 도면은 고른 기종의 책이에요</p>
        </div>
      )}

      <div className={viewer.grid}>
        <div className="space-y-3 lg:sticky lg:top-20">
          <div className={viewer.surface}>
            {isLoading && !board ? <div className={cn("relative", size)}><ModelWait file={area ? undefined : JD6M.file} /></div> : (
              <Suspense fallback={<div className={cn("relative", size)}><ModelWait file={area ? undefined : JD6M.file} /></div>}>
                <MachineCanvas machine={machine} className={size} view={view} names={names} onPick={pick} onArea={enter} handle={canvas} note={alone && !apart ? part?.part.name ?? null : null} />
              </Suspense>
            )}
            <div className={viewer.toolbar}>
              <nav aria-label="보는 자리" className={viewer.path}>
                <button type="button" disabled={!area} onClick={() => go({ a: null, u: null, p: null, x: null })} className={cn("h-9 shrink-0 rounded px-2", area ? "text-primary" : "font-bold")}>전체</button>
                {area && <><ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" /><button type="button" disabled={!alone} onClick={() => go({ u: null, p: null, x: null })} className={cn("h-9 min-w-0 truncate rounded px-1.5", alone ? "text-primary" : "font-bold")}>{area.name}</button></>}
                {alone && <><ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" /><span className="min-w-0 truncate px-1.5 py-2 font-bold">{unit!.name}</span></>}
              </nav>
              <div className={viewer.tools}>
                {covered && !apart && <Button type="button" size="sm" variant={bare ? "default" : "ghost"} className="h-9 gap-1.5 px-2.5 rounded-lg" aria-pressed={bare} aria-label="덮개 벗기기" title="덮개 벗기기" onClick={() => setBare((v) => !v)}><Layers className="h-4 w-4" /> <span className={cn(area && "hidden sm:inline")}>덮개 벗기기</span></Button>}
                <Button type="button" size="icon" variant={names ? "ghost" : "default"} className="h-9 w-9 rounded-lg" aria-pressed={!names} aria-label={names ? "이름표 숨기기" : "이름표 보이기"} title={names ? "이름표 숨기기" : "이름표 보이기"} onClick={() => setNames((v) => !v)}><Tag className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-9 w-9 rounded-lg" aria-label="처음 각도로" title="처음 각도로" onClick={() => canvas.current?.home()}><RotateCcw className="h-4 w-4" /></Button>
              </div>
            </div>
            <div className="relative grid grid-cols-2 gap-1 border-t bg-card p-1.5" role="group" aria-label="보는 모습">
              {([[false, "조립한 모습", Box], [true, "분해한 모습", Ungroup]] as const).map(([on, text, Icon]) => (
                <button key={text} type="button" aria-pressed={apart === on} onClick={() => go({ x: alone ? (on ? null : "0") : on ? "1" : null }, true)}
                  className={viewer.mode}>
                  <Icon className="h-4 w-4" /> {text}
                </button>
              ))}
            </div>
          </div>
          {unit && (
            <div className="flex items-start gap-2 rounded-xl border border-primary/30 bg-card p-3 shadow-sm" aria-live="polite">
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{part?.part.name ?? unit.name}</p><p className="text-xs text-muted-foreground">{part ? `${area!.name} › ${unit.name}` : groupOfKey(unit.key)?.hint}</p></div>
              {!area && <Button type="button" size="sm" variant="outline" className="h-9 shrink-0" onClick={() => go({ a: unit.area, u: unit.key, p: null, x: null })}>{Object.keys(unit.labels ?? {}).length > 1 ? "부품 나눠 보기" : "이 부위만 보기"}</Button>}
              {(!alone || part) && <Button type="button" variant="ghost" size="icon" className="-mr-1 h-9 w-9 shrink-0" aria-label="고른 것 풀기" onClick={() => go(part ? { p: null } : { u: null }, true)}><X className="h-4 w-4" /></Button>}
            </div>
          )}
          {unit?.key === "ea-air" && (!part || part.part.key === "cleaner") && own?.parts.some(p => p.part.key === "cleaner") && <DetailButton kind="cleaner" />}
        </div>

        <div className="space-y-4">
          {isLoading && !board ? <div className="grid grid-cols-3 gap-2">{[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="aspect-square rounded-xl" />)}</div>
            : !board ? <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">등록된 존디어 도면이 없어요.</p>
            : unit ? (
              <section aria-label={`${unit.name} 도면`}>
                {alone && !part && (
                  <div className="mb-4">
                    <h2 className="mb-2 text-sm font-semibold">{unit.name} 부품</h2>
                    <PictureBoard label={`${unit.name} 부품`} className="xl:grid-cols-4" onPick={(p) => go({ p }, true)} items={own!.parts.map(({ part: p }) => ({ key: p.key, name: p.name, picture: jdPartPicture(unit.key, p.key) }))} />
                  </div>
                )}
                {part && <FilterChips label={unit.name} className="mb-3" value={part.part.key} onChange={(p) => go({ p }, true)} options={own!.parts.map(({ part: p }) => ({ value: p.key, label: p.name }))} />}
                <h2 className="mb-2 text-sm font-semibold">{part ? (part.part === JD_REST ? `${unit.name} 그 밖의` : part.part.name) : unit.name} 도면{alone && !part && " 모두"}</h2>
                {sheets.length ? <SheetGrid of={`${book?.no}|${unit.key}|${part?.part.key ?? ""}`} sheets={sheets} onOpen={(d) => navigate(`/diagrams?d=${d.id}`)} className="xl:grid-cols-4" />
                  : <p className="rounded-xl border bg-card px-3 py-4 text-sm text-muted-foreground">이 책에는 이 자리로 나눈 도면이 없어요.</p>}
              </section>
            ) : area ? (
              <section aria-label={area.name}>
                <h2 className="mb-2 text-sm font-semibold">{area.name}</h2>
                <PictureBoard label={area.name} onPick={(k) => pick(k)} items={inArea.map(({ group: g }) => ({ key: g.key, name: g.name, hint: g.hint, picture: jdPicture(g.key) }))} />
              </section>
            ) : (
              <section aria-label="볼 곳">
                <h2 className="mb-2 text-sm font-semibold">어디를 볼까요?</h2>
                <PictureBoard label="부위" onPick={enter} items={board.sections.map(({ section: s }) => ({ key: s.key, code: s.code, name: s.name, hint: s.hint, picture: jdPicture(s.key) }))} />
              </section>
            )}
          <p className="break-keep text-xs leading-relaxed text-muted-foreground">6M의 겉모습, 부품책의 묶음 · 부품 이름, 공개된 부품 사진을 보고 비율대로 그린 모형이에요. 기종마다 생김새가 조금씩 다르고 실제 크기와도 달라요. 주문은 꼭 부품번호로 하세요.</p>
        </div>
      </div>
      <CartBar />
    </div>
  );
}
