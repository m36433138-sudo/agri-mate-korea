import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Box, Boxes, Check, ChevronRight, Flame, Layers, Loader2, RotateCcw, Tag, Ungroup, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DetailButton } from "@/components/model3d/DetailButton";
import { viewer } from "@/components/model3d/viewerStyles";
import { Button } from "@/components/ui/button";
import { FilterPick, PageHeader, SearchField, Segmented } from "@/components/page/PageParts";
import CartBar from "@/components/diagrams/CartBar";
import CommonParts from "@/components/diagrams/CommonParts";
import { cart, useCart } from "@/lib/partOrderCart";
import PartDetailSheet from "@/components/diagrams/PartDetailSheet";
import { useBookPartSearch } from "@/components/diagrams/photoMarkData";
import { BookSheet } from "@/components/model3d/BookSheet";
import { ModelWait } from "@/components/model3d/CanvasState";
import { MachineCanvas, warm3d } from "@/components/model3d/lazy3d";
import type { MachineView } from "@/components/model3d/MachineScene";
import type { ModelHandle } from "@/components/model3d/ModelCanvas";
import { useModelSheets } from "@/components/model3d/modelSheets";
import type { Diagram } from "@/hooks/useDiagrams";
import { ALL_MACHINES, areaOf, closeUpOf, figName, figText, inMachineBook, machinePath, nearOf, otherOf, pieceOfFig, placesOf, leadOf, shareOf, sheetModelsOf, specOf, titleIn, unitOf, unitOfFig, unitsOf, versionsOf, wholeOf, type PartFound } from "@/lib/machine3d";
import { PictureBoard } from "@/components/model3d/PictureBoard";
import { areaPicture } from "@/lib/partPictures";
import { RelatedSheets, type RelatedSheet } from "@/components/model3d/RelatedSheets";
import { hrefOf } from "@/lib/model3d";
import { closerPath, detailsOf } from "@/lib/models3d";
import { placesOfFigs } from "@/lib/servicePlaces";
import ServiceNotes from "@/components/serviceNotes/ServiceNotes";
import { cn } from "@/lib/utils";

const NO_SHEETS: Diagram[] = [];

/**
 * 기계 전체 3D (시험: 이앙기 YR8D · YR6D 한 대, 콤바인 YH6115 · YH6140 한 대와 그 예취부가 같이 쓴다): 전체 → 부위 → 묶음을 고르면 그 자리의 부품책 도면이 나온다. 앞차축·식부부는 하나씩 떼어 보는 모형으로 이어진다.
 * 이앙기는 여러 모델(YR8D · YR8DA · YR8DAG · YR08)을 한 화면에서 본다: 위에서 고른 모델의 부품책으로 그림 번호와 도면이 바뀌고, 신모델(YR08 · YR06)은 모형도 바뀐다.
 * 콤바인도 YH6115 · YH6140 · YH5101 · YH570 · YH470을 같은 자리에서 고른다: 배치가 같고 그림 번호와 줄 수, 크기, 겉 커버, 예취부 T자가 다르다. 전체에서 예취부를 고르면 예취부 3D로 이어진다.
 * 따로 사서 다는 것(로더, 살포기, 캐노피)은 전체에서 눌러 기계에 단 모습으로 본다 (?on=부위). 신모델 이앙기의 살포기는 처음부터 단 모습이고, 누르면 뗀다 (?on=no).
 * 보는 자리는 주소에 남긴다 (?m=모델&a=부위&u=묶음&f=그림 번호&p=부품번호): 휴대폰 뒤로가기는 한 단계 위로.
 */
export default function Machine3dPage({ id }: { id: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const versions = versionsOf({ id }, ALL_MACHINES), base = versions[0], machine = versions.find((v) => (v.m ?? v.model) === params.get("m")) ?? base;
  const details = detailsOf(machine), book = useMemo(() => sheetModelsOf(machine), [machine]), whole = wholeOf(machine);
  const unit = unitOf(machine, params.get("u"));
  // 부위 안을 볼 때는 고른 묶음이 든 부위로 (묶음을 다른 부위로 옮기기 전에 남긴 주소도 열리게)
  const area = params.get("a") ? areaOf(machine, unit?.area ?? params.get("a")) : null;
  const [bare, setBare] = useState(false);
  const apart = params.get("x") === "1", keep = { x: apart ? "1" : null };
  // 따로 사서 다는 부위: 조립한 전체에서 켜면 기계에 단 모습으로 나온다
  const addons = machine.areas.filter((a) => a.extra), asksOn = params.get("on"), on = addons.find((a) => (asksOn ? a.key === asksOn : a.fitted))?.key ?? null;
  const [names, setNames] = useState(true);
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [detail, setDetail] = useState(false);
  const canvas = useRef<ModelHandle>(null);
  const { data, isLoading } = useModelSheets(machine.model, machine);
  const { hits, pending } = useBookPartSearch(book, term);

  const go = (next: { a?: string | null; u?: string | null; f?: string | null; p?: string | null; x?: string | null; on?: string | null }, replace = false) => {
    const q = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v); else q.delete(k);
    setParams(q, { replace });
  };
  // 모델을 바꿔도 보던 자리는 그대로, 도면만 그 모델 책의 것으로
  const choose = (v: string) => { const q = new URLSearchParams(params); for (const k of ["m", "f", "p"]) q.delete(k); if (v !== base.model) q.set("m", v); setParams(q, { replace: true }); };
  const enter = (key: string) => go({ a: key, u: unit?.area === key ? unit.key : null, ...(unit?.area === key ? {} : { f: null, p: null }) });
  const asked = params.get("f");
  // 3D에서 누른 조각이 한 도면의 것이면 그 도면으로, 이름표를 누르면 묶음 전체로. 같은 것을 또 누르면 푼다 (부위 안에서는 그대로)
  const pick = (key: string | null, piece?: string | null) => {
    // 분해해서 전체를 볼 때는 부위가 한 덩어리다: 누르면 그 부위로 들어가 다시 벌어진다
    if (apart && !area) { const to = unitOf(machine, key); if (to) enter(to.area); return; }
    const next = unitOf(machine, key), f = (piece && next?.pieces?.[piece]?.[0]) || null, same = key === (unit?.key ?? null) && f === asked;
    if (same && area) return;
    go({ u: same ? null : key, f: same ? null : f, p: same ? null : leadOf(next, f) }, true);
  };
  const openDiagram = (id: string, code?: string) => navigate(`/diagrams?d=${id}${code ? `&p=${encodeURIComponent(code)}` : ""}`);

  // 그 묶음의 도면들: 등록된 것만, 엔진은 옛 엔진 책까지
  const own = useMemo(() => {
    const out = new Map<string, Diagram[]>();
    for (const f of unit?.figs ?? []) { const s = data?.figs.get(f); if (s) out.set(f, s); }
    if (unit?.key === "engine") data?.loose.forEach((d, i) => out.set(`e${i + 1}`, [d]));
    return out;
  }, [unit, data]);
  const fig = asked && own.has(asked) ? asked : own.keys().next().value ?? null;
  const code = params.get("p");
  // 정비 자료: 묶음을 고르면 그 묶음 전체, 도면까지 고르면 그 도면 자리의 것 먼저
  const notePlace = useMemo(() => placesOfFigs(machine, asked && unit?.figs.includes(asked) ? [asked] : unit?.figs ?? []), [machine, asked, unit]);
  const labelOf = (f: string) => (f.startsWith("e") ? `엔진 책 ${f.slice(1)}` : figName(f));
  const sheetTitle = (d: Diagram) => titleIn(machine, d);
  const nameOf = (f: string) => { const d = own.get(f)?.[0]; return d && !f.startsWith("e") ? sheetTitle(d) : ""; };
  /** 한 사양(7조, G형, 따로 다는 시비기)에만 쓰는 도면이면 그 사양 */
  const spec = specOf(machine, fig);
  const shared = useMemo(() => shareOf(machine, unit, fig), [machine, unit, fig]);
  const finer = unit && closerPath(machine, unit, fig, code);
  const close = closeUpOf(machine, unit?.area ?? area?.key);
  // 이 부위에 하나씩 떼어 보는 모형이 있으면 묶음을 고르기 전에도 바로 간다
  const near = area && !unit ? unitsOf(machine, area.key).map((u) => details[u.key]).find(Boolean) ?? closeUpOf(machine, area.key) : null;
  const nearer = near && hrefOf(near, keep), next = finer || nearer;
  useEffect(() => { if (next) warm3d(next); }, [next]);

  const places = useMemo<PartFound[]>(() => {
    if (!hits.size || !data) return [];
    const by = new Map([...data.figs].flatMap(([f, ds]) => ds.filter((d) => inMachineBook(machine, d)).map((d) => [d.id, f] as const)));
    return placesOf(machine, [...hits].map(([id, h]) => ({ fig: by.get(id) ?? null, codes: h.codes, n: h.count })));
  }, [machine, hits, data]);
  const show = (p: PartFound) => {
    const one = p.codes.length === 1 && p.n === 1 ? p.codes[0] : null;
    const other = !p.unit && machinePath(machine, p.fig, one);   // 6조에서 7조 부품을 찾았으면 7조 모형으로
    if (other) { setTerm(""); navigate(other); return; }
    if (!p.unit) { const d = data?.figs.get(p.fig)?.[0]; if (d) openDiagram(d.id, one ?? undefined); return; }
    setTerm("");
    go({ a: p.unit.area, u: p.unit.key, f: p.fig, p: one });
  };

  const piece = pieceOfFig(unit, asked);
  const view = useMemo<MachineView>(() => ({ area: area?.key ?? null, selected: unit?.key ?? null, piece, bare, apart, on }), [area?.key, unit?.key, piece, bare, apart, on]);
  // 같이 볼 도면: 이 자리의 것 먼저, 그다음 3D에서 붙어 있는 부품의 것
  const same: RelatedSheet[] = unit ? [...own].map(([f, [sheet]]) => ({ key: f, sheet, no: f.startsWith("e") ? labelOf(f) : figText(f), name: nameOf(f), spec: specOf(machine, f)?.name, on: f === fig, open: () => go({ f, p: leadOf(unit, f) }, true) })) : [];
  const beside: RelatedSheet[] = nearOf(machine, unit, piece).flatMap(({ unit: u, fig: f }) => {
    const sheet = data?.figs.get(f)?.[0];
    return sheet ? [{ key: `${u.key}-${f}`, sheet, no: figText(f), name: sheetTitle(sheet), place: u.name, spec: specOf(machine, f)?.name, open: () => { go({ a: area ? u.area : null, u: u.key, f, p: leadOf(u, f) }, true); } }] : [];
  });
  // 이 부위에 덮개와 그 속의 것이 같이 있을 때만
  // 자주 나가는 부품: 이 기계의 책들에서, 부위 안에서는 그 부위 것만
  const items = useCart(), [common, setCommon] = useState(false);
  const at = useMemo(() => new Map([...(data?.figs ?? [])].flatMap(([f, ds]) => ds.map((d) => [d.id, { f, d }] as const))), [data]);
  const inArea = area ? unitsOf(machine, area.key) : null, covered = !inArea || (inArea.some((u) => u.cover) && inArea.some((u) => !u.cover));
  const size = cn("min-h-[20rem] lg:h-[62svh]", apart && !area ? "h-[60svh]" : "h-[52svh]");   // 전체를 분해하면 아래에 띄울 것이 없으니 칸을 더 크게
  const row = "flex min-h-[3.25rem] w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/60 active:bg-muted";
  const searching = term.trim().length > 0;

  return (
    <div className="space-y-2.5 sm:space-y-3">
      <PageHeader title={<span className="flex items-center gap-2"><Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-xl border bg-card shadow-sm" aria-label="부품 도면으로" onClick={() => navigate("/diagrams")}><ArrowLeft className="h-5 w-5" /></Button>{machine.title} 3D <Badge variant="secondary" className="shrink-0 border-primary/20 bg-primary/10 text-primary">{machine.label} 시험</Badge></span>}
        sub={area ? "이름표나 부품을 누르면 그 자리의 도면이 나와요." : apart ? "벌어진 부위를 누르면 그 부위만 다시 분해돼요." : "이름표를 누르면 그 부위만 보여 줘요."} />

      <div className={cn("grid gap-2", versions.length > 1 && "lg:grid-cols-[minmax(0,1fr)_34%] lg:items-center lg:gap-4")}>
        {versions.length > 1 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {/* 모델이 많으면 휴대폰에서는 고르는 칸 하나로: 옆으로 밀면 고른 것이 안 보인다 */}
            {versions.length > 4
              ? <FilterPick label="모델" className="min-w-[9.5rem]" many={versions.length > 7} value={machine.m ?? machine.model} onChange={choose} options={versions.map((v) => ({ value: v.m ?? v.model, label: <>{v.label}<span className={cn(versions.length <= 7 && "md:hidden")}>{v.size && ` · ${v.size}`}</span></> }))} />
              : <Segmented label="모델" value={machine.m ?? machine.model} onChange={choose} options={versions.map((v) => ({ value: v.m ?? v.model, label: v.label }))} />}
            {whole && <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => navigate(hrefOf(whole, keep))}><Boxes className="h-4 w-4" /> {whole.short} 보기</Button>}
            <p className="text-xs text-muted-foreground">{machine.size && <b className={cn("font-semibold text-foreground", versions.length > 4 && "hidden", versions.length <= 7 && "md:inline")}>{machine.size} · </b>}{machine.model.split(" / ").join(" · ")} 부품책으로 봐요{machine.look ? ` · ${machine.look}` : ""}{machine.areas.length > base.areas.length ? " · 자율주행 장치 포함" : ""}</p>
          </div>
        )}

        <div className="relative z-20">
          <SearchField value={term} onChange={setTerm} placeholder="부품 이름이나 번호로 자리 찾기" />
          {searching && (
            <div className="absolute inset-x-0 top-12 max-h-[55svh] overflow-y-auto rounded-xl border bg-popover shadow-lg" role="listbox" aria-label="찾은 자리">
              {places.map((p) => (
                <button key={`${p.unit?.key}-${p.fig}`} type="button" role="option" aria-selected={false} onClick={() => show(p)} className={cn(row, "border-b last:border-b-0")}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{p.unit ? `${areaOf(machine, p.unit.area)!.name} › ${p.unit.name}` : otherOf(machine, p.fig) ? `${otherOf(machine, p.fig)!.size} ${otherOf(machine, p.fig)!.label} › ${unitOfFig(otherOf(machine, p.fig)!, p.fig, p.codes)!.name}` : machine.only && !machine.others.some((o) => o.figs.includes(p.fig)) ? `${machine.only} 밖의 도면` : "자리가 없는 도면"}</span>
                    <span className="block truncate text-xs text-muted-foreground">{figName(p.fig)} {specOf(machine, p.fig) && <b className="font-semibold text-foreground">{specOf(machine, p.fig)!.name} </b>}{sheetTitle(data!.figs.get(p.fig)![0])} · <span className="font-mono">{p.codes[0]}</span>{p.n > 1 && ` 외 ${p.n - 1}개`}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
              {!places.length && <p className="flex items-center justify-center gap-2 p-5 text-sm text-muted-foreground">{pending || isLoading ? <><Loader2 className="h-4 w-4 animate-spin" /> 찾고 있어요</> : term.trim().length < 2 ? "두 글자부터 찾아요" : "이 책에서 찾지 못했어요. 이름을 짧게 적거나 번호로 찾아 보세요."}</p>}
            </div>
          )}
        </div>
      </div>

      <div className={viewer.grid}>
        <div className="space-y-3 lg:sticky lg:top-20">
          <div className={viewer.surface}>
            <Suspense fallback={<div className={cn("relative", size)}><ModelWait file={area ? undefined : machine.file} /></div>}>
              <MachineCanvas machine={machine} className={size} view={view} names={names} onPick={pick} onArea={enter} handle={canvas} note={area && piece && fig ? [figName(fig), nameOf(fig)].filter(Boolean).join(" ") : null} />
            </Suspense>
            <div className={viewer.toolbar}>
              <nav aria-label="보는 자리" className={viewer.path}>
                <button type="button" disabled={!area} onClick={() => go({ a: null })} className={cn("h-9 shrink-0 rounded px-2", area ? "text-primary" : "font-bold")}>전체</button>
                {area && <><ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" /><span className="min-w-0 truncate px-1.5 py-2 font-bold">{area.name}</span></>}
              </nav>
              <div className={viewer.tools}>
                {covered && !apart && <Button type="button" size="sm" variant={bare ? "default" : "ghost"} className="h-9 gap-1.5 px-2.5 rounded-lg" aria-pressed={bare} aria-label="덮개 벗기기" title="덮개 벗기기" onClick={() => setBare((v) => !v)}><Layers className="h-4 w-4" /> <span className={cn(area && "hidden sm:inline")}>덮개 벗기기</span></Button>}
                <Button type="button" size="icon" variant={names ? "ghost" : "default"} className="h-9 w-9 rounded-lg" aria-pressed={!names} aria-label={names ? "이름표 숨기기" : "이름표 보이기"} title={names ? "이름표 숨기기" : "이름표 보이기"} onClick={() => setNames((v) => !v)}><Tag className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-9 w-9 rounded-lg" aria-label="처음 각도로" title="처음 각도로" onClick={() => canvas.current?.home()}><RotateCcw className="h-4 w-4" /></Button>
              </div>
            </div>
            <div className="relative grid grid-cols-2 gap-1 border-t bg-card p-1.5" role="group" aria-label="보는 모습">
              {([[false, "조립한 모습", Box], [true, "분해한 모습", Ungroup]] as const).map(([on, text, Icon]) => (
                <button key={text} type="button" aria-pressed={apart === on} onClick={() => go({ x: on ? "1" : null }, true)}
                  className={viewer.mode}>
                  <Icon className="h-4 w-4" /> {text}
                </button>
              ))}
            </div>
            {addons.length > 0 && !area && !apart && (
              <div className="relative flex flex-wrap items-center gap-1.5 border-t bg-card px-3 py-2" role="group" aria-label="따로 다는 것">
                <span className="mr-0.5 text-xs text-muted-foreground">달아 보기</span>
                {addons.map((a) => (
                  <Button key={a.key} type="button" size="sm" variant={on === a.key ? "default" : "outline"} className="h-9 gap-1.5 rounded-full px-3" aria-pressed={on === a.key} title={a.hint} onClick={() => go({ on: on !== a.key ? a.key : a.fitted ? "no" : null }, true)}>
                    {on === a.key && <Check className="h-4 w-4" />}{a.name}
                  </Button>
                ))}
              </div>
            )}
          </div>
          {unit && (
            <div className="rounded-xl border border-primary/30 bg-card p-3 shadow-sm" aria-live="polite">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{unit.name}</p><p className="text-xs text-muted-foreground">{unit.hint}</p></div>
                <Button type="button" variant="ghost" size="icon" className="-mr-1 -mt-1 h-9 w-9 shrink-0" aria-label="고른 것 풀기" onClick={() => go({ u: null, f: null, p: null }, true)}><X className="h-4 w-4" /></Button>
              </div>
              {(finer || !area) && <div className="mt-2 flex gap-2">
                {!area && <Button type="button" size="sm" variant="outline" className="h-10 flex-1" onClick={() => enter(unit.area)}>이 부위만 보기</Button>}
                {finer && <Button type="button" size="sm" className="h-10 flex-1 gap-1.5" onClick={() => navigate(finer)}><Boxes className="h-4 w-4" /> {close ? `자세한 ${close.only} 3D` : "하나씩 떼어 보기"}</Button>}
              </div>}
              {(same.length > 1 || beside.length > 0) && <div className="mt-2.5 space-y-2.5">
                <RelatedSheets title="이 자리의 도면" items={same} />
                <RelatedSheets title="붙어 있는 부품의 도면" items={beside} />
              </div>}
            </div>
          )}
          {unit?.key === "lateral" && <DetailButton kind="lateral" />}
          {unit?.key === "rdivider" && machine.model === "YH6140 / YH7140" && <DetailButton kind="divider" />}
        </div>

        <div className="space-y-4">
          {spec && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">{spec.note}</p>}
          {unit ? (
            !unit.figs.length ? <p className="rounded-xl border bg-card px-3 py-4 text-sm text-muted-foreground">{machine.unlisted}</p> :
            <BookSheet key={fig ?? "none"} label={labelOf(fig ?? unit.figs[0])} name={fig ? nameOf(fig) : ""} sheets={(fig && own.get(fig)) || NO_SHEETS} loading={isLoading} missing="등록된 도면을 찾지 못했어요"
              code={code} own={shared && { name: unit.name, codes: shared }} onOpen={openDiagram}
              onSpot={(h, name) => { setPicked(name); go({ f: fig, p: h.part_code }, true); setDetail(true); }} />
          ) : (
            <section aria-label="볼 곳">
              <h2 className="mb-2 text-sm font-semibold">{area ? area.name : "어디를 볼까요?"}</h2>
              {area?.extra && <Button type="button" variant="outline" className="mb-2 h-11 w-full gap-1.5" onClick={() => go({ a: null, u: null, f: null, p: null, x: null, on: area.key })}><Box className="h-4 w-4" /> 기계에 단 모습 보기</Button>}
              {near && <Button type="button" className="mb-2 h-11 w-full gap-1.5" onClick={() => navigate(nearer!)}><Boxes className="h-4 w-4" /> {close ? `자세한 ${close.only} 3D로 보기` : `${near.short} 하나씩 떼어 보기`}</Button>}
              {area ? <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {unitsOf(machine, area.key).map((u) => (
                  <li key={u.key}>
                    <button type="button" onClick={() => { pick(u.key); canvas.current?.focus(u.key); }} className={row}>
                      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{u.name}</span><span className="block truncate text-xs text-muted-foreground">{u.hint}</span></span>
                      <span className="shrink-0 text-xs text-muted-foreground">{u.figs.length ? figName(u.figs[0]) : "도면 없음"}{u.figs.length > 1 && ` 외 ${u.figs.length - 1}장`}</span>
                    </button>
                  </li>
                ))}
              </ul> : <PictureBoard label="부위" onPick={enter} items={machine.areas.map((a) => ({ key: a.key, name: a.name, hint: a.hint, picture: areaPicture(machine.file, a.key) }))} />}
              <Button type="button" variant={common ? "default" : "outline"} className="mt-3 h-12 w-full gap-1.5" aria-expanded={common} onClick={() => setCommon((v) => !v)}><Flame className="h-4 w-4" /> {area ? `${area.name}에서 ` : ""}자주 나가는 부품</Button>
              {common && <div className="mt-2.5"><CommonParts models={book} first={10} openLabel="3D 자리" sheetOf={(id) => at.get(id)?.d} only={area ? (p) => unitOfFig(machine, at.get(p.diagram_id)?.f, [p.code])?.area === area.key : undefined}
                have={(c) => items.find((x) => x.partCode === c)?.qty ?? 0} onAdd={(p, c) => cart.add({ partCode: c, partName: p.name || p.book_name || "", qty: 1, model: machine.label })}
                onOpen={(p) => { const f = at.get(p.diagram_id)?.f; if (f) { show({ unit: unitOfFig(machine, f, [p.code]), fig: f, codes: [p.code], n: 1 }); window.scrollTo({ top: 0, behavior: "smooth" }); } else openDiagram(p.diagram_id, p.code); }}
                empty={<p className="rounded-xl border p-5 text-center text-sm text-muted-foreground">이 부위에서 나간 기록이 아직 없어요.</p>} /></div>}
              {!area && machine.others.length > 0 && (
                <details className="mt-3 rounded-xl border bg-card text-sm">
                  <summary className="cursor-pointer px-3 py-3 font-medium">자리가 없는 도면 ({machine.rest})</summary>
                  <div className="space-y-3 px-3 pb-3">
                    {machine.others.map((o) => (
                      <div key={o.name}>
                        <p className="mb-1.5 text-xs text-muted-foreground">{o.name}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {o.figs.flatMap((f) => data?.figs.get(f)?.slice(0, 1).map((d) => ({ f, d })) ?? []).map(({ f, d }) => <button key={d.id} type="button" className="h-9 max-w-full truncate rounded-lg border px-2.5 text-xs font-medium hover:bg-muted" onClick={() => openDiagram(d.id)}>{figText(f)} {sheetTitle(d)}</button>)}
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </section>
          )}
          {unit && <ServiceNotes key={`${machine.label}-${unit.key}`} {...notePlace} codes={code ? [code] : undefined} title={`${unit.name} 정비 자료`} />}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {machine.label} {machine.basis ?? "부품책과 실제 기계 사진, 카탈로그를"} 보고 비율대로 그린 모형이에요. 어디에 무엇이 있는지 보는 용도라 실제 크기와는 달라요. 주문은 꼭 부품번호로 하세요.
          </p>
        </div>
      </div>

      <CartBar />
      <PartDetailSheet open={detail && !!code} onOpenChange={setDetail} partCode={code} partName={picked} modelName={machine.model} notePlace={notePlace}
        currentDiagramId={fig ? own.get(fig)?.[0]?.id : undefined} onOpenDiagram={(id) => openDiagram(id, code ?? undefined)} />
    </div>
  );
}
