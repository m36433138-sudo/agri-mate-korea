import { useMemo, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { DIAGRAM_BUCKET } from "@/hooks/useDiagrams";
import { formatBytes, inkBottom, isAlreadyExists, pageImageBlob, thumbBlob, thumbPath, type Rect } from "@/lib/diagramThumb";
import { DIAGRAM_BRANDS, canonicalModelName } from "@/lib/diagramModelGroup";
import { createDigitReader, findCallouts, calloutHotspots } from "@/lib/calloutOcr";
import {
  extractPageTable, diagnosePdf, drawingArea, figureLabel, importedLabels, importMinutes, leadTitle, pageDocId, contentBottom, planFigures, pageSlice, stackHotspot,
  YANMAR_CODE_RE, type PageText, type PageTable, type PdfPageReport, type PlanPage,
} from "@/lib/pdfDiagramExtract";
import { FileUp, Loader2, AlertTriangle, CheckCircle2 } from "lucide-react";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** 이전 이름 유지 (다른 화면에서 씀) */
export const PART_CODE_RE = YANMAR_CODE_RE;

/** 글자 위치를 화면 좌표(회전 반영)로: 90° 돌린 얀마 책도 상자가 제자리에 */
async function pageText(page: any): Promise<{ items: PageText[]; vw: number; vh: number }> {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items: PageText[] = [];
  for (const i of tc.items as any[]) {
    if (!("str" in i) || !i.str.trim()) continue;
    const m = pdfjs.Util.transform(vp.transform, i.transform);
    const h = Math.hypot(m[2], m[3]) || i.height || 6;
    items.push({ str: i.str, x: m[4], y: m[5] - h, w: i.width || i.str.length * h * 0.55, h });
  }
  return { items, vw: vp.width, vh: vp.height };
}

/** 얀마 책의 「Fig.12 연료탱크」 제목 (없으면 null) */
function figTitle(items: PageText[]): string | null {
  const figIdx = items.findIndex((i) => /^Fig\.?\s*\d+/i.test(i.str.trim()));
  return figIdx >= 0 ? [items[figIdx].str, items[figIdx + 1]?.str].filter(Boolean).join(" ").trim().slice(0, 120) : null;
}

type PageInfo = { vw: number; vh: number; table: PageTable; codes: number; title: string | null; bottom: number };

export default function PdfDiagramImportDialog({ open, onOpenChange, modelNames = [] }: { open: boolean; onOpenChange: (v: boolean) => void; modelNames?: (string | null)[] }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [model, setModel] = useState("");
  const [machineType, setMachineType] = useState("");
  const [maker, setMaker] = useState("얀마");
  const [loose, setLoose] = useState(false);
  const [keepImages, setKeepImages] = useState(true);
  const [ocr, setOcr] = useState(true);
  // 이미 있는 기종 이름 (쓰는 방식만 다른 같은 책이 따로 생기지 않게 추천)
  const existingModels = useMemo(() => [...new Set(modelNames.filter((m): m is string => !!m?.trim()))].sort(), [modelNames]);
  const modelName = canonicalModelName(model);
  const sameAs = existingModels.includes(modelName) && modelName !== model.trim()
    ? modelName
    : existingModels.find((m) => m !== model.trim() && canonicalModelName(m) === modelName);
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [report, setReport] = useState<ReturnType<typeof diagnosePdf> | null>(null);
  // 얀마가 아닌 책(존디어 등)은 타사 형식 번호가 읽히면 정상이다
  const shownReport = report?.kind === "format" && report.loosePages && maker !== "얀마"
    ? { kind: "ok" as const, message: `부품표 ${report.loosePages}쪽에서 ${maker} 부품번호를 읽어요.` }
    : report;
  const [progress, setProgress] = useState({ done: 0, total: 0, diagrams: 0, parts: 0, callouts: 0, note: "" });
  // 확인 단계에서 짐작한 등록 규모 (존디어처럼 그림 쪽과 부품표 쪽을 묶는 책은 묶음 수도)
  const [planInfo, setPlanInfo] = useState<{ figures: number; stacked: number; pages: number; total: number } | null>(null);

  const analyze = async (f: File) => {
    setAnalyzing(true);
    setReport(null);
    setPlanInfo(null);
    try {
      const pdf = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise;
      const pages: PdfPageReport[] = [];
      const plan: PlanPage[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const { items, vw, vh } = await pageText(page);
        const strs = items.map((i) => i.str.trim().toUpperCase());
        // 타사 형식은 실제로 읽히는 부품번호만 센다 (머리글 칸 밖 번호는 등록 때도 안 읽으므로)
        const table = extractPageTable(items, vw, vh, { loose: true });
        const codes = table.hotspots.filter((h) => !h.callout_no).length;
        pages.push({ page: n, textCount: items.length, yanmarCodes: strs.filter((s) => YANMAR_CODE_RE.test(s)).length, looseCodes: codes });
        plan.push({ n, codes, spots: table.hotspots.length, title: figTitle(items) ?? leadTitle(items, vw, vh), docId: pageDocId(items, vh), textCount: items.length });
        page.cleanup();
      }
      const r = diagnosePdf(pages);
      setReport(r);
      const figs = planFigures(plan, { keepImages });
      setPlanInfo({ figures: figs.length, stacked: figs.filter((x) => x.pages.length > 1).length, pages: figs.reduce((s, x) => s + x.pages.length, 0), total: pdf.numPages });
      if (r.kind === "format") setLoose(true);
      if (maker !== "얀마") setLoose(true);
    } catch (e: any) {
      setReport({ kind: "scan", message: `PDF를 열 수 없습니다: ${e.message}` });
    } finally {
      setAnalyzing(false);
    }
  };

  const run = async () => {
    if (!file || !modelName) return;
    const saveModel = sameAs ?? modelName;
    setBusy(true);
    let diagrams = 0, parts = 0, imageOnly = 0, callouts = 0, bytes = 0, skipped = 0;
    let reader: Awaited<ReturnType<typeof createDigitReader>> | null = null;
    try {
      const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      const base = file.name.replace(/\.pdf$/i, "");
      const useLoose = loose || maker !== "얀마";
      // 1) 글자만 먼저 다 읽고, 어떤 쪽을 (묶어서) 도면으로 올릴지 정한다
      const info = new Map<number, PageInfo>();
      const plan: PlanPage[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const { items, vw, vh } = await pageText(page);
        const table = extractPageTable(items, vw, vh, { loose: useLoose });
        const codes = table.hotspots.filter((h) => !h.callout_no).length;
        const title = figTitle(items) ?? leadTitle(items, vw, vh);
        info.set(n, { vw, vh, table, codes, title, bottom: contentBottom(items, vh) });
        plan.push({ n, codes, spots: table.hotspots.length, title, docId: pageDocId(items, vh), textCount: items.length });
        page.cleanup();
        if (n % 25 === 0) setProgress({ done: 0, total: 0, diagrams: 0, parts: 0, callouts: 0, note: `쪽 살펴보는 중 ${n}/${pdf.numPages}` });
      }
      const figures = planFigures(plan, { keepImages });
      // 중간에 끊긴 뒤 같은 파일을 다시 올리면: 이미 올린 쪽은 건너뛰고 이어서 올린다
      const notes: (string | null)[] = [];
      for (let from = 0; ; from += 1000) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- diagrams는 생성된 타입에 없다 (아래 insert와 같은 방식)
        const { data: prev, error: pErr } = await (supabase as any).from("diagrams").select("notes")
          .eq("model_name", saveModel).like("notes", `${file.name} %`).order("id").range(from, from + 999);
        if (pErr) throw pErr;
        notes.push(...(prev ?? []).map((r: { notes: string | null }) => r.notes));
        if (!prev || prev.length < 1000) break;
      }
      const already = importedLabels(notes, file.name);
      setProgress({ done: 0, total: figures.length, diagrams: 0, parts: 0, callouts: 0, note: "" });

      // 2) 도면마다 그림을 만들어(존디어처럼 그림 쪽 + 부품표 쪽이면 위아래로 이어 붙여) 올린다
      for (const [k, fig] of figures.entries()) {
        const label = figureLabel(fig.pages);
        if (already.has(label)) {
          skipped++;
          setProgress({ done: k + 1, total: figures.length, diagrams, parts, callouts, note: `이미 올린 ${skipped}장 건너뜀` });
          continue;
        }
        const W = 2400;
        const hotspots: Record<string, unknown>[] = [];
        const refs = new Map<string, string>();
        let canvas: HTMLCanvasElement;
        let offset = 0, textCallouts = 0, digitH = 0;
        let area: Rect | null = null;
        const segs: { n: number; p: PageInfo; s: number; y0: number; y1: number; px: number; slice: HTMLCanvasElement | null }[] = [];
        if (fig.pages.length === 1 && !fig.crop) {
          // 한 쪽 그대로 (얀마 등): 지금까지처럼 바로 그린다
          const n = fig.pages[0], p = info.get(n)!, s = W / p.vw;
          const page = await pdf.getPage(n);
          const vp = page.getViewport({ scale: s });
          canvas = document.createElement("canvas");
          canvas.width = Math.round(vp.width);
          canvas.height = Math.round(vp.height);
          await page.render({ canvasContext: canvas.getContext("2d")!, viewport: vp }).promise;
          page.cleanup();
          segs.push({ n, p, s, y0: 0, y1: p.vh, px: canvas.height, slice: null });
        } else {
          // 그림 쪽 + 부품표 쪽: 쪽마다 그린 뒤 아래쪽 쪽 번호와 빈 곳을 잘라 위아래로 잇는다
          for (const n of fig.pages) {
            const p = info.get(n)!, s = W / p.vw;
            const page = await pdf.getPage(n);
            const vp = page.getViewport({ scale: s });
            const tmp = document.createElement("canvas");
            tmp.width = Math.round(vp.width);
            tmp.height = Math.round(vp.height);
            await page.render({ canvasContext: tmp.getContext("2d", { willReadFrequently: true })!, viewport: vp }).promise;
            page.cleanup();
            const { y0, y1: y1Page } = pageSlice(p, fig.crop);
            let y1 = y1Page;
            const ink = inkBottom(tmp, Math.round(y0 * s), Math.round(y1 * s));
            if (ink >= 0) y1 = Math.min(y1, ink / s + p.vh * 0.015);
            const px = Math.max(1, Math.round((y1 - y0) * s));
            const slice = document.createElement("canvas");
            slice.width = W;
            slice.height = px;
            slice.getContext("2d")!.drawImage(tmp, 0, Math.round(y0 * s), tmp.width, px, 0, 0, W, px);
            tmp.width = tmp.height = 0;
            segs.push({ n, p, s, y0, y1, px, slice });
          }
          canvas = document.createElement("canvas");
          canvas.width = W;
          canvas.height = segs.reduce((t, g) => t + g.px, 0);
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          let at = 0;
          for (const g of segs) {
            ctx.drawImage(g.slice!, 0, at);
            at += g.px;
            g.slice!.width = g.slice!.height = 0;
          }
        }
        const stacked = segs.length > 1 || fig.crop;
        for (const g of segs) {
          const seg = { vh: g.p.vh * g.s, y0: g.y0 * g.s, offset };
          for (const h of g.p.table.hotspots) {
            // 잘라낸 아래쪽에 걸친 번호는 뺀다 (쪽 번호 띠 등)
            if (stacked && ((h.y as number) / 100) * g.p.vh > g.y1) continue;
            hotspots.push(stacked ? stackHotspot(h, seg, canvas.height) : h);
          }
          for (const [no, code] of g.p.table.refs) if (!refs.has(no)) refs.set(no, code);
          textCallouts += g.p.table.textCallouts;
          if (!digitH && g.p.codes > 0) digitH = g.p.table.textHeight * g.s * 0.95;
          // 그림이 있는 곳: 첫 쪽(그림 쪽)의 그림 부분
          if (!area) {
            const a = drawingArea(g.p.table, g.p.vw, g.p.vh);
            const top = Math.max(a.y0, g.y0), bottom = Math.min(a.y1, g.y1);
            if (bottom > top) area = { sx: a.x0 * g.s, sy: (top - g.y0) * g.s + offset, sw: (a.x1 - a.x0) * g.s, sh: (bottom - top) * g.s };
          }
          offset += g.px;
        }
        const hasTable = segs.some((g) => g.p.codes > 0);
        const first = fig.pages[0];
        // 그림 번호가 글자가 아니라 그림으로 박힌 쪽: OCR로 찾아 부품표 번호와 맞춘다 (notes='ocr-auto')
        if (ocr && hasTable && textCallouts === 0 && refs.size > 0 && area && digitH > 0) {
          try {
            setProgress((p) => ({ ...p, note: reader ? `${label}쪽 그림 번호 읽는 중…` : "글자 읽기 도구 준비 중…" }));
            reader ??= await createDigitReader();
            const found = await findCallouts(reader, canvas, {
              region: { x0: area.sx, y0: area.sy, x1: area.sx + area.sw, y1: area.sy + area.sh },
              digitH,
              valid: new Set(refs.keys()),
            });
            const spots = calloutHotspots(found, refs, canvas.width, canvas.height);
            hotspots.push(...spots);
            callouts += spots.length;
          } catch (e) {
            console.warn("그림 번호 OCR 실패, 부품표만 등록", e);
          }
        }
        const img = await pageImageBlob(canvas);
        // 목록용 작은 미리보기도 같이 만든다 (없으면 목록이 원본을 받아 잘라 보여 줘야 한다)
        const thumb = await thumbBlob(canvas, canvas.width, canvas.height, fig.crop ? area : null).catch(() => null);
        canvas.width = canvas.height = 0;
        const path = `pdf-import/${Date.now()}-${first}-${Math.random().toString(36).slice(2, 6)}.${img.ext}`;
        const { error: upErr } = await supabase.storage.from(DIAGRAM_BUCKET).upload(path, img.blob, { contentType: img.type });
        if (upErr) throw upErr;
        bytes += img.blob.size;
        if (thumb) {
          const { error: tErr } = await supabase.storage.from(DIAGRAM_BUCKET).upload(thumbPath(path), thumb, { contentType: "image/jpeg" });
          if (tErr && !isAlreadyExists(tErr)) console.warn("미리보기 저장 실패 (도면은 등록됨)", tErr);
        }
        const title = (fig.titlePage && info.get(fig.titlePage)?.title) || `${base} p.${first}`;
        const { data: d, error: dErr } = await (supabase as any).from("diagrams").insert({
          title: `${title} (${saveModel})`, model_name: saveModel, machine_type: machineType.trim() || null,
          manufacturer: maker, image_path: path, kind: "diagram", sort_order: first,
          notes: hasTable ? `${file.name} ${label}쪽 자동 등록` : `${file.name} ${label}쪽 · 글자 없는 쪽(스캔) — 번호는 영역 편집으로 지정`,
        }).select("id").single();
        if (dErr) { await supabase.storage.from(DIAGRAM_BUCKET).remove([path, thumbPath(path)]); throw dErr; }
        if (hasTable && hotspots.length) {
          const { error: hErr } = await (supabase as any).from("diagram_hotspots").insert(hotspots.map((h) => ({ ...h, diagram_id: d.id })));
          if (hErr) throw hErr;
          parts += hotspots.length;
        } else imageOnly++;
        diagrams++;
        setProgress({ done: k + 1, total: figures.length, diagrams, parts, callouts, note: "" });
      }
      toast({
        title: "PDF 도면 등록 완료",
        description: `「${saveModel}」 도면 ${diagrams}장, 부품 영역 ${parts}개${callouts ? ` (그림 번호 자동 표시 ${callouts}곳 포함)` : ""}${imageOnly ? ` · 글자 없는 쪽 ${imageOnly}장은 그림만` : ""} · 저장 ${formatBytes(bytes)}${skipped ? ` · 이미 올린 ${skipped}장은 건너뜀` : ""}`,
      });
      onOpenChange(false);
      setFile(null);
      setReport(null);
      setPlanInfo(null);
    } catch (e: any) {
      toast({ title: "PDF 등록 실패", description: `${e.message} (지금까지 도면 ${diagrams}장 등록됨)`, variant: "destructive" });
    } finally {
      await reader?.terminate().catch(() => {});
      setBusy(false);
      qc.invalidateQueries({ queryKey: ["diagrams"] });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>PDF 도면 자동 등록</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">부품표가 있는 쪽을 찾아 부품번호·부품명을 읽고, 그림 속 번호도 (글자가 아니면 OCR로) 찾아 눌러지게 등록합니다. 파일을 고르면 먼저 읽을 수 있는지 확인합니다.</p>
          <Input type="file" accept="application/pdf" disabled={busy} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f) analyze(f); }} />
          {analyzing && <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> PDF 확인 중…</p>}
          {shownReport && (
            <div className={`text-xs rounded-lg px-3 py-2 flex gap-2 ${shownReport.kind === "ok" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>
              {shownReport.kind === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
              <span>{shownReport.message}</span>
            </div>
          )}
          {planInfo && planInfo.figures > 0 && (
            <p className="text-xs text-muted-foreground">
              도면 {planInfo.figures}장으로 올려요{planInfo.stacked ? ` (그림 쪽과 다음 쪽 부품표를 한 장으로 이은 것 ${planInfo.stacked}장)` : ""} · 저장 공간 약 {formatBytes(planInfo.pages * 110 * 1024)} · 걸리는 시간 약 {importMinutes(planInfo.total, planInfo.figures, ocr)}분
              {planInfo.figures >= 100 && <span className="block mt-0.5">등록하는 동안 이 창을 닫지 마세요. 중간에 끊기면 같은 파일·같은 기종으로 다시 하면 올린 쪽은 건너뛰고 이어서 해요.</span>}
            </p>
          )}
          <div className="space-y-1">
            <Input placeholder="기종 (필수, 예: YT488, YH6140 / YH7140)" value={model} disabled={busy} list="pdf-import-models" onChange={(e) => setModel(e.target.value)} />
            <datalist id="pdf-import-models">{existingModels.map((m) => <option key={m} value={m} />)}</datalist>
            {model.trim() && (sameAs || modelName !== model.trim()) && (
              <p className="text-xs text-muted-foreground">
                「{sameAs ?? modelName}」{sameAs ? " (이미 있는 기종)" : ""}으로 등록돼요.
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">한 책이 여러 기종 공용이면 한 이름에 모두 적어요 (예: YH6140 / YH7140). 기종 버튼에는 각각 나옵니다.</p>
          </div>
          <Input placeholder="종류 (선택, 예: 트랙터·로타리)" value={machineType} disabled={busy} onChange={(e) => setMachineType(e.target.value)} />
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">제조사</p>
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="제조사">
              {DIAGRAM_BRANDS.map((b) => (
                <button key={b} type="button" role="radio" aria-checked={maker === b} disabled={busy} onClick={() => { setMaker(b); if (b !== "얀마") setLoose(true); }}
                  className={`text-xs px-2.5 py-1 rounded-full border ${maker === b ? "border-primary text-primary bg-primary/10" : "text-muted-foreground"}`}>{b}</button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={loose} disabled={busy} onCheckedChange={(v) => setLoose(!!v)} /> 타사 번호 형식도 읽기 (하이픈 없는 번호 등)</label>
          <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={ocr} disabled={busy} onCheckedChange={(v) => setOcr(!!v)} /><span>그림 번호 자동 찾기 (OCR)<span className="block text-[11px] text-muted-foreground">그림 번호가 글자가 아닌 책에서 숫자를 읽어 부품표와 맞춰요. 한 쪽에 1~3초 더 걸려요.</span></span></label>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={keepImages} disabled={busy} onCheckedChange={(v) => setKeepImages(!!v)} /> 글자 없는 쪽(스캔)도 그림으로 등록</label>
          {busy && (
            <div className="space-y-1">
              <Progress value={progress.total ? (progress.done / progress.total) * 100 : 0} />
              <p className="text-xs text-muted-foreground">{progress.total ? `${progress.done}/${progress.total}장` : "준비 중"} · 도면 {progress.diagrams}장 · 부품 영역 {progress.parts}개{progress.callouts ? ` · 그림 번호 ${progress.callouts}곳` : ""}{progress.note ? ` · ${progress.note}` : ""}</p>
            </div>
          )}
          <Button className="w-full gap-1.5" disabled={!file || !modelName || busy || analyzing} onClick={run}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} 읽어서 등록
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
