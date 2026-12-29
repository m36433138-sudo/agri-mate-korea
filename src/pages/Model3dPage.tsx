import { Suspense, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Boxes, ChevronRight, Eye, FileImage, RotateCcw, Tractor, X } from "lucide-react";
import { viewer } from "@/components/model3d/viewerStyles";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { PageHeader, Segmented } from "@/components/page/PageParts";
import CartBar from "@/components/diagrams/CartBar";
import PartDetailSheet from "@/components/diagrams/PartDetailSheet";
import { ModelWait } from "@/components/model3d/CanvasState";
import { ModelCanvas } from "@/components/model3d/lazy3d";
import type { ModelHandle } from "@/components/model3d/ModelCanvas";
import { ModelSheet } from "@/components/model3d/ModelSheet";
import { useModelSheets } from "@/components/model3d/modelSheets";
import type { Hit, ModelView } from "@/components/model3d/ModelScene";
import { figLabel, sheetName } from "@/lib/diagramBook";
import { SIDE_NAME, codeOf, hrefOf, groupOf, groupsOn, noOf, onlySide, partOfKey, partsOfGroup, sideName, type Part3d, type Side } from "@/lib/model3d";
import { machineOf, unitOf, versionsOf } from "@/lib/machine3d";
import { MODELS_3D, detailsOf, model3dOf } from "@/lib/models3d";
import { cn } from "@/lib/utils";

/**
 * 이앙기 3D (시험): 전체 → 한쪽 → 묶음(분해) 순서로 들어가고, 고른 부품을 부품책 도면과 나란히 본다. 모형마다 주소가 다르다.
 * 모형 하나를 여러 모델이 같이 쓴다: 위에서 고른 모델(?m=)의 부품책으로 그림 번호와 부품번호가 바뀐다.
 * 보는 자리는 주소에 남긴다 (?side=L&g=50&p=50-5, 전체에서 고른 곳은 ?p=w-table): 휴대폰 뒤로가기는 한 단계 위로.
 */
export default function Model3dPage({ id }: { id: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const m = model3dOf(id, params.get("m")), versions = versionsOf(m, MODELS_3D);
  const side = params.get("side") === "L" ? "L" : params.get("side") === "R" ? "R" : null;
  // 한쪽에만 있는 묶음과 부품은 그쪽을 볼 때만
  const here = (g: string | null | undefined) => { const s = side ? groupOf(m, g) : null; return s?.fig[side!] ? s : null; };
  const spec = here(params.get("g")), group = spec?.key ?? null;
  const asked = partOfKey(m, params.get("p")), part = here(asked?.group) ? asked : null;
  const zone = side ? null : m.whole.zones?.find((z) => z.key === params.get("p")) ?? null;
  const [explode, setExplode] = useState(1);
  const [xray, setXray] = useState(false);
  const [detail, setDetail] = useState(false);
  const canvas = useRef<ModelHandle>(null), sheetAt = useRef<HTMLDivElement>(null);
  const { data, isLoading } = useModelSheets(m.model), sheets = data?.figs;

  const go = (next: { side?: Side | null; group?: string | null; part?: string | null }, replace = false) => {
    const q = new URLSearchParams(params);
    const put = (k: string, v: string | null | undefined) => { if (v === undefined) return; if (v) q.set(k, v); else q.delete(k); };
    put("side", next.side); put("g", next.group); put("p", next.part);
    setParams(q, { replace });
  };
  // 도면 안의 번호가 같아서 모델을 바꿔도 보던 부품이 그대로다
  const change = (v: string) => { const q = new URLSearchParams(params); if (v !== versions[0].model) q.set("m", v); else q.delete("m"); setParams(q, { replace: true }); };
  const openGroup = (g: string | null, key?: string | null) => { setExplode(1); go({ group: g, part: key ?? null }); };
  const openPart = (p: Part3d) => { setExplode(1); go({ side: onlySide(groupOf(m, p.group)) ?? side ?? "L", group: p.group, part: p.key }); };
  const pick = (hit: Hit | null) => {
    if (!hit) { if (part || zone) go({ part: null }, true); return; }
    if ("zone" in hit) { go({ part: hit.zone !== zone?.key ? hit.zone : null }, true); return; }
    if (!side) go({ side: hit.side, group: null, part: null });
    else go({ part: hit.key !== part?.key ? hit.key : null }, true);
  };
  // 도면 한 장을 여러 묶음으로 나눈 것은 다른 묶음의 번호를 누르면 그 묶음으로 바꾼다
  const choose = (p: Part3d) => { if (p.group !== group) { openGroup(p.group, p.key); return; } go({ part: p.key }, true); canvas.current?.focus(p.key); };
  const openDiagram = (id: string, code?: string) => navigate(`/diagrams?d=${id}${code ? `&p=${encodeURIComponent(code)}` : ""}`);

  const view = useMemo<ModelView>(() => ({ side, group, explode, xray, selected: part?.key ?? zone?.key ?? null }), [side, group, explode, xray, part?.key, zone?.key]);
  const fig = spec && side ? spec.fig[side] : null;
  const code = part && side ? codeOf(part, side) : null;
  const away = !!part && !!spec && part.group !== spec.key;
  const per = part ? groupOf(m, part.group)!.per : "";
  const zoneSheets = zone ? zone.figs.flatMap((f) => sheets?.get(f)?.slice(0, 1) ?? []) : [];
  const machine = machineOf(m.model)!, homes = Object.keys(detailsOf(machine)).filter((k) => detailsOf(machine)[k].id === m.id), home = unitOf(machine, side === "R" ? homes[homes.length - 1] : homes[0]);
  // 바로 찾기 목록: 전체에서는 모두, 한쪽에서는 그쪽 것만
  const quick = (m.whole.quick?.keys ?? []).flatMap((k) => {
    const p = partOfKey(m, k)!, g = groupOf(m, p.group)!, at = onlySide(g) ?? side ?? "L";
    return side && at !== side ? [] : [{ p, g, at }];
  });
  const size = cn("min-h-[20rem] lg:h-[58svh]", spec ? "h-[57svh]" : "h-[52svh]");
  const row = "flex min-h-[3.25rem] w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/60 active:bg-muted";

  return (
    <div className="space-y-2.5 sm:space-y-3">
      <PageHeader title={<span className="flex items-center gap-2 max-sm:text-lg"><Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-xl border bg-card shadow-sm" aria-label="부품 도면으로" onClick={() => navigate("/diagrams")}><ArrowLeft className="h-5 w-5" /></Button>{m.title} 3D <Badge variant="secondary" className="shrink-0 border-primary/20 bg-primary/10 text-primary">{m.model} 시험</Badge></span>}
        sub={!side ? m.whole.hint : "끌면 돌아가고, 두 손가락(마우스 휠)으로 키워요."} />

      {versions.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Segmented label="모델" value={m.model} onChange={change} options={versions.map((v) => ({ value: v.model, label: v.model }))} />
          <p className="text-xs text-muted-foreground">{m.model} 부품책으로 봐요</p>
        </div>
      )}

      <div className={viewer.grid}>
        <div className="space-y-3 lg:sticky lg:top-20">
          <div className={viewer.surface}>
            <Suspense fallback={<div className={cn("relative", size)}><ModelWait file={side ? undefined : m.file} /></div>}>
              <ModelCanvas key={m.id} model={m} className={size} view={view} onPick={pick} handle={canvas}
                onSide={(s) => go({ side: s, group: null, part: null })} onGroup={(g) => openGroup(g)} onPart={(k) => openPart(partOfKey(m, k)!)} />
            </Suspense>
            <div className={viewer.toolbar}>
              <nav aria-label="보는 자리" className={viewer.path}>
                {home && <><button type="button" title="이앙기 전체에서 보기" aria-label="이앙기 전체에서 보기" onClick={() => navigate(hrefOf(machine, { a: home.area, u: home.key }))} className="flex h-9 items-center gap-1.5 rounded px-2 text-primary"><Tractor className="h-4 w-4" /><span className="hidden sm:inline">이앙기</span></button><ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" /></>}
                <button type="button" disabled={!side} onClick={() => go({ side: null, group: null, part: null })} className={cn("h-9 shrink-0 rounded px-2", side ? "text-primary" : "font-bold")}>전체</button>
                {side && <><ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" /><button type="button" disabled={!spec} onClick={() => go({ group: null, part: null })} className={cn("h-9 min-w-0 truncate rounded px-1.5", spec ? "text-primary" : "font-bold")}>{spec ? <><span className="sm:hidden">{SIDE_NAME[side]}</span><span className="hidden sm:inline">{sideName(m, side)}</span></> : sideName(m, side)}</button></>}
                {spec && <><ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" /><span className="min-w-0 truncate px-1.5 py-2 font-bold">{spec.name}</span></>}
              </nav>
              <div className={viewer.tools}>
                {side && !spec && <Button type="button" size="sm" variant={xray ? "default" : "ghost"} className="h-9 gap-1.5 rounded-lg" aria-pressed={xray} onClick={() => setXray((v) => !v)}><Eye className="h-4 w-4" /><span className="sr-only min-[380px]:not-sr-only">속 보기</span></Button>}
                <Button type="button" size="icon" variant="ghost" className="h-9 w-9 rounded-lg" aria-label="처음 각도로" title="처음 각도로" onClick={() => canvas.current?.home()}><RotateCcw className="h-4 w-4" /></Button>
              </div>
            </div>
          </div>
          {zone && (
            <div className="rounded-xl border border-primary/30 bg-card p-3 shadow-sm" aria-live="polite">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{zone.name}</p><p className="text-xs text-muted-foreground">{zone.hint} · 여기는 아직 도면으로 봐요.</p></div>
                <Button type="button" variant="ghost" size="icon" className="-mr-1 -mt-1 h-9 w-9 shrink-0" aria-label="고른 것 풀기" onClick={() => go({ part: null }, true)}><X className="h-4 w-4" /></Button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {zoneSheets.map((d) => <Button key={d.id} type="button" size="sm" variant="outline" className="h-10 justify-start gap-1.5" onClick={() => openDiagram(d.id)}><FileImage className="h-4 w-4 shrink-0" /><span className="truncate">Fig.{figLabel(d.title, d.model_name).no} {sheetName(d)}</span></Button>)}
                {!zoneSheets.length && <p className="text-xs text-muted-foreground">{isLoading ? "도면을 찾는 중이에요…" : "등록된 도면을 찾지 못했어요."}</p>}
              </div>
            </div>
          )}
          {side && (
            <div className="min-h-[6.75rem] rounded-xl border border-primary/30 bg-card p-3 shadow-sm" aria-live="polite">
              {part ? (
                <>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 min-w-[2.25rem] shrink-0 rounded-md bg-amber-400 px-1.5 py-1 text-center text-sm font-bold tabular-nums text-black">{noOf(part, side)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold leading-snug">{part.name}{part.right?.code && ` (${SIDE_NAME[side]})`}</p>
                      <p className="truncate font-mono text-xs text-muted-foreground">{code} <span className="font-sans">{part.qty != null && ` · ${per} ${part.qty}개`}{(away || !spec) && ` · Fig.${groupOf(m, part.group)!.fig[side]}`}</span></p>
                    </div>
                    <Button type="button" variant="ghost" size="icon" className="-mr-1 -mt-1 h-9 w-9 shrink-0" aria-label="고른 것 풀기" onClick={() => go({ part: null }, true)}><X className="h-4 w-4" /></Button>
                  </div>
                  {part.note && <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">{part.note}</p>}
                  <div className="mt-2 flex gap-2">
                    <Button type="button" size="sm" className="h-10 flex-1" onClick={() => setDetail(true)}>재고 · 위치 · 사진</Button>
                    {!spec || away
                      ? <Button type="button" size="sm" variant="outline" className="h-10 flex-1 gap-1.5" onClick={() => openGroup(part.group, part.key)}><Boxes className="h-4 w-4" /> 분해해서 보기</Button>
                      : <Button type="button" size="sm" variant="outline" className="h-10 flex-1 gap-1.5 lg:hidden" onClick={() => sheetAt.current?.scrollIntoView({ behavior: "smooth", block: "start" })}><FileImage className="h-4 w-4" /> 도면에서 보기</Button>}
                  </div>
                </>
              ) : (
                <p className="flex h-[5.25rem] items-center justify-center px-4 text-center text-sm text-muted-foreground">{spec ? "번호나 부품을 누르면 이름, 부품번호, 재고가 여기에 나와요" : "이름표를 누르면 그 부분을 하나씩 떼어 놓고 보여 줘요. 부품을 바로 눌러도 돼요."}</p>
              )}
            </div>
          )}
          {spec && (
            <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3">
              <button type="button" className="h-8 shrink-0 text-sm font-medium" onClick={() => setExplode(0)}>조립</button>
              <Slider aria-label="분해 정도" min={0} max={1} step={0.01} value={[explode]} onValueChange={([v]) => setExplode(v)} />
              <button type="button" className="h-8 shrink-0 text-sm font-medium" onClick={() => setExplode(1)}>분해</button>
            </div>
          )}
          {side && !spec?.shared && <Segmented<Side> label="쪽" value={side} onChange={(s) => go(onlySide(m.groups[0]) ? { side: s, group: null, part: null } : { side: s }, true)} options={[{ value: "L", label: sideName(m, "L") }, { value: "R", label: sideName(m, "R") }]} />}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {m.model} {m.about} 주문은 꼭 부품번호로 하세요.
          </p>
        </div>

        <div className="space-y-4">
          {!side && (
            <div className="grid grid-cols-2 gap-2">
              {(["L", "R"] as const).map((s) => <Button key={s} type="button" variant="outline" className="h-14 text-base" onClick={() => go({ side: s, group: null, part: null })}>{sideName(m, s)}</Button>)}
            </div>
          )}
          {!spec && !!quick.length && (
            <section aria-label={m.whole.quick!.title}>
              <h2 className="mb-2 text-sm font-semibold">{m.whole.quick!.title}</h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {quick.map(({ p, g, at }) => (
                  <li key={p.key}>
                    <button type="button" onClick={() => openPart(p)} className={row}>
                      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{SIDE_NAME[at]} · {g.name}</span><span className="block truncate text-xs text-muted-foreground"><span className="font-mono">{codeOf(p, at)}</span> · {p.name}</span></span>
                      <span className="shrink-0 text-xs text-muted-foreground">Fig.{g.fig[at]} {noOf(p, at)}번</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!side && !!m.whole.zones?.length && (
            <section aria-label="도면으로 볼 곳">
              <h2 className="mb-2 text-sm font-semibold">그 밖의 부분은 도면으로</h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {m.whole.zones.map((z) => (
                  <li key={z.key}>
                    <button type="button" aria-pressed={z.key === zone?.key} onClick={() => pick({ zone: z.key })} className={cn(row, z.key === zone?.key && "bg-amber-400/20")}>
                      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{z.name}</span><span className="block truncate text-xs text-muted-foreground">{z.hint}</span></span>
                      <span className="shrink-0 text-xs text-muted-foreground">Fig.{z.figs[0]}{z.figs.length > 1 && ` 외 ${z.figs.length - 1}장`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {side && (
            <section aria-label="볼 곳">
              <h2 className="mb-2 text-sm font-semibold">어디를 볼까요?</h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {groupsOn(m, side).map((g) => (
                  <li key={g.key}>
                    <button type="button" aria-current={g.key === group || undefined} onClick={() => g.key !== group && openGroup(g.key)} className={cn(row, g.key === group && "bg-primary/10")}>
                      <span className="min-w-0 flex-1"><span className={cn("block text-sm font-semibold", g.key === group && "text-primary")}>{g.name}</span><span className="block truncate text-xs text-muted-foreground">{g.hint}</span></span>
                      <span className="shrink-0 text-xs text-muted-foreground">Fig.{g.fig[side]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {spec && side && fig && (
            <>
              <div ref={sheetAt} className="scroll-mt-20">
                <ModelSheet key={fig} model={m} fig={fig} sheets={sheets?.get(fig) ?? []} loading={isLoading} group={spec.key} side={side} part={part} onPart={choose} onOpen={openDiagram} />
              </div>
              <section aria-label="부품 목록">
                <h2 className="mb-2 text-sm font-semibold">부품 {partsOfGroup(m, spec.key).length}가지 <span className="font-normal text-muted-foreground">· 개수는 {spec.per}</span></h2>
                <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                  {partsOfGroup(m, spec.key).map((p) => (
                    <li key={p.key}>
                      <button type="button" aria-pressed={p.key === part?.key} onClick={() => choose(p)} className={cn(row, p.key === part?.key && "bg-amber-400/20")}>
                        <span className="min-w-[2.5rem] shrink-0 rounded-md bg-primary/10 px-1.5 py-1 text-center text-sm font-bold tabular-nums text-primary">{noOf(p, side)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">{p.name}</span>
                          <span className="block font-mono text-xs text-muted-foreground">{codeOf(p, side)}</span>
                          {p.note && <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-400">{p.note}</span>}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">{p.qty != null && `${p.qty}개`}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </div>
      </div>

      <CartBar />
      <PartDetailSheet open={detail && !!part} onOpenChange={setDetail} partCode={code} partName={part?.name ?? null} modelName={m.model}
        currentDiagramId={fig ? sheets?.get(fig)?.[0]?.id : undefined} onOpenDiagram={(id) => openDiagram(id, code ?? undefined)} />
    </div>
  );
}
