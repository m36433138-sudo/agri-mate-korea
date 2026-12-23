import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Boxes, ChevronRight, Eye, FileImage, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { PageHeader, Segmented } from "@/components/page/PageParts";
import PartDetailSheet from "@/components/diagrams/PartDetailSheet";
import { AxleCanvas, type AxleHandle } from "@/components/model3d/AxleCanvas";
import { AxleSheet } from "@/components/model3d/AxleSheet";
import { useAxleSheets } from "@/components/model3d/axleSheets";
import type { AxleView } from "@/components/model3d/AxleScene";
import { AXLE_GROUPS, AXLE_MODEL, SIDE_NAME, codeOf, groupOf, partOfKey, partsOfGroup, type AxleGroup, type Side } from "@/lib/axle3d";
import { cn } from "@/lib/utils";

/**
 * 이앙기 앞차축 3D (시험): 전체 → 한쪽 다리 → 묶음(분해) 순서로 들어가고, 고른 부품을 부품책 도면과 나란히 본다.
 * 보는 자리는 주소에 남긴다 (?side=L&g=50&p=50-5): 휴대폰 뒤로가기는 한 단계 위로.
 */
export default function AxleModelPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const side = params.get("side") === "L" ? "L" : params.get("side") === "R" ? "R" : null;
  const spec = side ? groupOf(params.get("g")) : null, group = spec?.key ?? null;
  const part = side ? partOfKey(params.get("p")) : null;
  const [explode, setExplode] = useState(1);
  const [xray, setXray] = useState(false);
  const [detail, setDetail] = useState(false);
  const model = useRef<AxleHandle>(null), sheetAt = useRef<HTMLDivElement>(null);
  const { data: sheets, isLoading } = useAxleSheets();

  const go = (next: { side?: Side | null; group?: AxleGroup | null; part?: string | null }, replace = false) => {
    const q = new URLSearchParams(params);
    const put = (k: string, v: string | null | undefined) => { if (v === undefined) return; if (v) q.set(k, v); else q.delete(k); };
    put("side", next.side); put("g", next.group); put("p", next.part);
    setParams(q, { replace });
  };
  const openGroup = (g: AxleGroup | null, key?: string | null) => { setExplode(1); go({ group: g, part: key ?? null }); };
  const pick = (hit: { side: Side; key: string } | null) => {
    if (!side) { if (hit) go({ side: hit.side, group: null, part: null }); return; }
    if (hit || part) go({ part: hit && hit.key !== part?.key ? hit.key : null }, true);
  };
  const choose = (key: string) => { go({ part: key }, true); model.current?.focus(key); };
  const openDiagram = (id: string, code?: string) => navigate(`/diagrams?d=${id}${code ? `&p=${encodeURIComponent(code)}` : ""}`);

  const view = useMemo<AxleView>(() => ({ side, group, explode, xray, selected: part?.key ?? null }), [side, group, explode, xray, part?.key]);
  const fig = spec && side ? spec.fig[side] : null;
  const code = part && side ? codeOf(part, side) : null;
  const away = !!part && !!spec && part.group !== spec.key;
  const row = "flex min-h-[3.25rem] w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/60 active:bg-muted";

  return (
    <div className="space-y-4">
      <PageHeader title={<span className="flex items-center gap-2"><Button variant="ghost" size="icon" className="-ml-2 h-9 w-9" aria-label="부품 도면으로" onClick={() => navigate("/diagrams")}><ArrowLeft className="h-5 w-5" /></Button>이앙기 앞차축 3D <Badge variant="secondary">시험</Badge></span>}
        sub={!side ? "자세히 볼 쪽 다리를 누르세요." : "끌면 돌아가고, 두 손가락(마우스 휠)으로 키워요."} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-3 lg:sticky lg:top-20">
          <div className="relative overflow-hidden rounded-xl border bg-gradient-to-b from-slate-100 to-slate-300 dark:from-slate-600 dark:to-slate-800">
            <AxleCanvas className={cn("min-h-[20rem] lg:h-[58svh]", spec ? "h-[57svh]" : "h-[52svh]")} view={view} onPick={pick} handle={model}
              onSide={(s) => go({ side: s, group: null, part: null })} onGroup={(g) => openGroup(g)} />
            <nav aria-label="보는 자리" className="absolute left-2 top-2 flex max-w-[calc(100%-6.5rem)] flex-wrap items-center gap-0.5 rounded-lg bg-card/90 px-1 text-xs font-medium shadow-sm">
              <button type="button" disabled={!side} onClick={() => go({ side: null, group: null, part: null })} className={cn("h-9 rounded px-2", side ? "text-primary" : "font-bold")}>전체</button>
              {side && <><ChevronRight className="h-3 w-3 text-muted-foreground" /><button type="button" disabled={!spec} onClick={() => go({ group: null, part: null })} className={cn("h-9 rounded px-2", spec ? "text-primary" : "font-bold")}>{SIDE_NAME[side]} 다리</button></>}
              {spec && <><ChevronRight className="h-3 w-3 text-muted-foreground" /><span className="px-2 py-2 font-bold">{spec.name}</span></>}
            </nav>
            <div className="absolute right-2 top-2 flex gap-1.5">
              {side && !spec && <Button type="button" size="sm" variant={xray ? "default" : "secondary"} className="h-9 gap-1.5 shadow-sm" aria-pressed={xray} onClick={() => setXray((v) => !v)}><Eye className="h-4 w-4" /> 속 보기</Button>}
              <Button type="button" size="icon" variant="secondary" className="h-9 w-9 shadow-sm" aria-label="처음 각도로" title="처음 각도로" onClick={() => model.current?.home()}><RotateCcw className="h-4 w-4" /></Button>
            </div>
          </div>
          {side && (
            <div className="min-h-[6.75rem] rounded-xl border bg-card p-3" aria-live="polite">
              {part ? (
                <>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 min-w-[2.25rem] shrink-0 rounded-md bg-amber-400 px-1.5 py-1 text-center text-sm font-bold tabular-nums text-black">{part.no}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold leading-snug">{part.name}{part.right && ` (${SIDE_NAME[side]})`}</p>
                      <p className="truncate font-mono text-xs text-muted-foreground">{code} <span className="font-sans">· 한쪽에 {part.qty}개{away || !spec ? ` · Fig.${groupOf(part.group)!.fig[side]}` : ""}</span></p>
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
          {side && <Segmented<Side> label="다리" value={side} onChange={(s) => go({ side: s }, true)} options={[{ value: "L", label: "왼쪽 다리" }, { value: "R", label: "오른쪽 다리" }]} />}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {AXLE_MODEL} 부품책과 실물 사진을 보고 만든 시험 모형이에요. 베어링·시일·볼트는 규격대로, 주물과 축은 도면의 비율대로 그려서 실제 치수와 다를 수 있어요. 주문은 꼭 부품번호로 하세요.
          </p>
        </div>

        <div className="space-y-4">
          {!side && (
            <div className="grid grid-cols-2 gap-2">
              {(["L", "R"] as const).map((s) => <Button key={s} type="button" variant="outline" className="h-14 text-base" onClick={() => go({ side: s, group: null, part: null })}>{SIDE_NAME[s]} 다리</Button>)}
            </div>
          )}
          {side && (
            <section aria-label="볼 곳">
              <h2 className="mb-2 text-sm font-semibold">어디를 볼까요?</h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {AXLE_GROUPS.map((g) => (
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
                <AxleSheet key={fig} fig={fig} sheet={sheets?.get(fig) ?? null} loading={isLoading} group={spec.key} side={side} part={part} onPart={choose} onOpen={openDiagram} />
              </div>
              <section aria-label="부품 목록">
                <h2 className="mb-2 text-sm font-semibold">부품 {partsOfGroup(spec.key).length}가지</h2>
                <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                  {partsOfGroup(spec.key).map((p) => (
                    <li key={p.key}>
                      <button type="button" aria-pressed={p.key === part?.key} onClick={() => choose(p.key)} className={cn(row, p.key === part?.key && "bg-amber-400/20")}>
                        <span className="min-w-[2.5rem] shrink-0 rounded-md bg-primary/10 px-1.5 py-1 text-center text-sm font-bold tabular-nums text-primary">{p.no}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">{p.name}</span>
                          <span className="block font-mono text-xs text-muted-foreground">{codeOf(p, side)}</span>
                          {p.note && <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-400">{p.note}</span>}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">{p.qty}개</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </div>
      </div>

      <PartDetailSheet open={detail && !!part} onOpenChange={setDetail} partCode={code} partName={part?.name ?? null} modelName={AXLE_MODEL}
        currentDiagramId={fig ? sheets?.get(fig)?.id : undefined} onOpenDiagram={(id) => openDiagram(id, code ?? undefined)} />
    </div>
  );
}
