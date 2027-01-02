import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { formatBytes } from "@/lib/diagramThumb";
import { DIAGRAM_BRANDS, canonicalModelName } from "@/lib/diagramModelGroup";
import { diagnosePdf, importedLabels, importMinutes, planFigures, type PlanPage } from "@/lib/pdfDiagramExtract";
import { bookNoOf } from "@/lib/yanmarBooks";
import { ModelUsagePanel } from "./ModelUsagePanel";
import { openPdf, readBook, readCover, uploadFigures, type ReadBook, type UploadCount } from "./pdfBook";
import YanmarBookQueue from "./YanmarBookQueue";
import { type ModelColumn } from "@/lib/yanmarCatalog";
import { sameEdition, serialInRange, seriesLabel, type Catalog } from "@/lib/diagramCatalog";
import { FileUp, Loader2, AlertTriangle, CheckCircle2 } from "lucide-react";

type Props = { open: boolean; onOpenChange: (v: boolean) => void; modelNames?: (string | null)[] };

/**
 * PDF 자동 등록. 표지에 얀마 책 번호(0CNP7-…)가 있는 파일은 여러 권을 한꺼번에 다루는 창(YanmarBookQueue)으로,
 * 그 밖의 책(존디어·번호 없는 책)은 한 권씩 확인하는 창으로 보낸다.
 */
export default function PdfDiagramImportDialog({ open, onOpenChange, modelNames = [] }: Props) {
  const [books, setBooks] = useState<File[]>([]);
  const [single, setSingle] = useState<File | null>(null);
  const [others, setOthers] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const reset = () => { setBooks([]); setSingle(null); setOthers([]); };
  const choose = async (files: File[]) => {
    if (!files.length) return;
    reset();
    setChecking(true);
    const yanmar: File[] = [], rest: File[] = [];
    for (const f of files) (bookNoOf(await readCover(f).catch(() => "")) ? yanmar : rest).push(f);
    setChecking(false);
    if (yanmar.length) { setBooks(yanmar); setOthers(rest.map(f => f.name)); }
    else { setSingle(rest[0]); setOthers(rest.slice(1).map(f => f.name)); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => { if (busy) return; if (!v) reset(); onOpenChange(v); }}>
      <DialogContent className={`${books.length ? "sm:max-w-2xl" : "sm:max-w-md"} max-h-[85dvh] overflow-y-auto overflow-x-hidden`}>
        <DialogHeader><DialogTitle>PDF 도면 자동 등록</DialogTitle></DialogHeader>
        <div className="space-y-3 min-w-0">
          <p className="text-xs text-muted-foreground">부품책 PDF를 고르면 부품번호·이름과 그림 번호를 읽어 눌러지는 도면으로 등록해요. 얀마 책은 여러 권을 한꺼번에 골라도 돼요. 표지의 책 번호로 구분해서, 이미 있는 책은 다시 올리지 않아요.</p>
          <Input type="file" accept="application/pdf" multiple aria-label="PDF 고르기" disabled={busy || checking}
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void choose(files); }} />
          {checking && <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> 표지를 확인하는 중…</p>}
          {others.length > 0 && <p className="text-xs rounded-lg bg-warning/10 text-warning px-3 py-2 break-words">
            {books.length ? "얀마 책 번호가 없는 파일이라 뺐어요. 이 파일은 한 권씩 골라 등록해 주세요" : "이런 책은 한 권씩 등록해요. 나머지는 끝난 뒤 다시 골라 주세요"}: {others.join(", ")}
          </p>}
          {books.length > 0 && <YanmarBookQueue key={books.map(f => f.name).join()} files={books} onBusy={setBusy}
            onSingle={(f) => { reset(); setSingle(f); }} onClose={() => { reset(); onOpenChange(false); }} />}
          {single && <SingleBookForm key={single.name + single.lastModified} file={single} modelNames={modelNames} onBusy={setBusy} onDone={() => { reset(); onOpenChange(false); }} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SingleBookForm({ file, modelNames, onBusy, onDone }: { file: File; modelNames: (string | null)[]; onBusy: (v: boolean) => void; onDone: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [model, setModel] = useState("");
  const [machineType, setMachineType] = useState("");
  const [maker, setMaker] = useState("얀마");
  const [edition, setEdition] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [columns, setColumns] = useState<ModelColumn[]>([]);
  const [samples, setSamples] = useState<ReadBook["changes"]>([]);
  const [sampleIndex, setSampleIndex] = useState(0);
  const sample = samples[sampleIndex];
  const catalog: Catalog = {
    catalog_edition: edition.trim() || null,
    serial_start: start.trim().toUpperCase() || null,
    serial_end: end.trim().toUpperCase() || null,
  };
  const invalidRange = !!(start.trim() || end.trim()) && !serialInRange(start, catalog);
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
  const [previewPages, setPreviewPages] = useState<PlanPage[]>([]);
  const planInfo = useMemo(() => {
    const figs = planFigures(previewPages, { keepImages });
    return {
      figures: figs.length,
      stacked: figs.filter(x => x.pages.length > 1).length,
      pages: figs.reduce((sum, x) => sum + x.pages.length, 0),
      total: previewPages.length,
    };
  }, [previewPages, keepImages]);

  // 표지로 존디어 책인 줄 모르는데 제조사를 존디어로 고르면, 그림 쪽 제목까지 다시 읽어 묶음을 정한다. 칸은 처음 한 번만 채운다
  const [deereCover, setDeereCover] = useState(false);
  const asDeere = maker === "존디어" && !deereCover;
  const prefilled = useRef(false);
  useEffect(() => {
    let alive = true;
    void (async () => {
      setAnalyzing(true);
      try {
        const pdf = await openPdf(file);
        // 타사 형식은 실제로 읽히는 부품번호만 센다 (머리글 칸 밖 번호는 등록 때도 안 읽으므로)
        const book = await readBook(pdf, { loose: true, jd: asDeere });
        await pdf.destroy();
        if (!alive) return;
        const fill = !prefilled.current;
        prefilled.current = true;
        const found = new Map(book.plan.flatMap(p => book.info.get(p.n)!.table.columns ?? []).map(c => [c.model, c]));
        let deere = asDeere;
        if (fill) setEdition(book.jd?.edition ?? book.edition);
        if (fill && found.size) {
          setColumns([...found.values()]);
          setSamples(book.changes);
          setModel([...found.keys()].join(" / "));
          if ([...found.keys()].every(m => /^(YT|EG)\d/.test(m))) setMachineType("트랙터");
        } else if (fill && book.jd) {
          // 존디어 표지: 파일 이름이 아니라 책에 적힌 기종·책 번호를 채운다
          deere = true;
          setDeereCover(true);
          setMaker("존디어");
          setModel(book.jd.models.join(" / "));
          setMachineType("트랙터");
        }
        const r = found.size
          ? { kind: "ok" as const, message: `얀마 모델별 수량표 ${book.plan.filter(p => p.yanmarTable).length}쪽을 찾았어요. 아직 등록되지 않았어요.` }
          : diagnosePdf(book.reports);
        setReport(r);
        setPreviewPages(book.plan);
        if (fill || asDeere) setLoose(!found.size && (deere || r.kind === "format"));
      } catch (e) {
        if (alive) setReport({ kind: "scan", message: `PDF를 열 수 없습니다: ${(e as Error).message}` });
      } finally {
        if (alive) setAnalyzing(false);
      }
    })();
    return () => { alive = false; };
  }, [file, asDeere]);

  const run = async () => {
    if (!modelName || invalidRange) return;
    if (columns.length && (maker !== "얀마" || modelName !== canonicalModelName(columns.map(c => c.model).join(" / "))) &&
        !(await confirmAction("입력한 제조사·기종이 PDF와 달라요. 수량은 PDF의 모델을 따라요. 그대로 등록할까요?"))) return;
    const saveModel = sameAs ?? modelName;
    setBusy(true);
    onBusy(true);
    const count: UploadCount = { diagrams: 0, parts: 0, imageOnly: 0, callouts: 0, bytes: 0, skipped: 0 };
    try {
      const pdf = await openPdf(file);
      // 1) 글자만 먼저 다 읽고, 어떤 쪽을 (묶어서) 도면으로 올릴지 정한다
      const book = await readBook(pdf, { loose: loose || maker !== "얀마", jd: maker === "존디어" },
        (n, total) => setProgress({ done: 0, total: 0, diagrams: 0, parts: 0, callouts: 0, note: `쪽 살펴보는 중 ${n}/${total}` }));
      const figures = planFigures(book.plan, { keepImages });
      // 중간에 끊긴 뒤 같은 파일을 다시 올리면: 이미 올린 쪽은 건너뛰고 이어서 올린다
      const notes: (string | null)[] = [];
      for (let from = 0; ; from += 1000) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- diagrams는 생성된 타입에 없다
        const { data: prev, error: pErr } = await (supabase as any).from("diagrams").select("notes,catalog_edition,serial_start,serial_end").eq("manufacturer", maker).eq("kind", "diagram")
          .eq("model_name", saveModel).like("notes", `${file.name} %`).order("id").range(from, from + 999);
        if (pErr) throw pErr;
        notes.push(...(prev ?? []).filter((d: Catalog) => sameEdition(d, catalog)).map((r: { notes: string | null }) => r.notes));
        if (!prev || prev.length < 1000) break;
      }
      await uploadFigures(pdf, book.info, figures, {
        fileName: file.name, model: saveModel, machineType: machineType.trim() || null, maker, catalog, ocr, already: importedLabels(notes, file.name),
        onProgress: (done, total, c, note) => setProgress({ done, total, diagrams: c.diagrams, parts: c.parts, callouts: c.callouts, note }),
      }, count);
      await pdf.destroy();
      toast({
        title: "PDF 도면 등록 완료",
        description: `「${saveModel}」 도면 ${count.diagrams}장, 부품 영역 ${count.parts}개${count.callouts ? ` (그림 번호 자동 표시 ${count.callouts}곳 포함)` : ""}${count.imageOnly ? ` · 글자 없는 쪽 ${count.imageOnly}장은 그림만` : ""} · 저장 ${formatBytes(count.bytes)}${count.skipped ? ` · 이미 올린 ${count.skipped}장은 건너뜀` : ""}`,
      });
      onDone();
    } catch (e) {
      toast({ title: "PDF 등록 실패", description: `${(e as Error).message} (지금까지 도면 ${count.diagrams}장 등록됨)`, variant: "destructive" });
    } finally {
      setBusy(false);
      onBusy(false);
      qc.invalidateQueries({ queryKey: ["diagrams"] });
    }
  };

  return (
    <>
      <p className="text-sm font-medium break-words">{file.name}</p>
      {analyzing && <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> PDF 확인 중…</p>}
      {shownReport && (
        <div className={`text-xs rounded-lg px-3 py-2 flex gap-2 ${shownReport.kind === "ok" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>
          {shownReport.kind === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
          <span>{shownReport.message}</span>
        </div>
      )}
      {planInfo.figures > 0 && (
        <p className="text-xs text-muted-foreground">
          도면 {planInfo.figures}장으로 올려요{planInfo.stacked ? ` (그림 쪽과 다음 쪽 부품표를 한 장으로 이은 것 ${planInfo.stacked}장)` : ""} · 저장 공간 약 {formatBytes(planInfo.pages * 110 * 1024)} · 걸리는 시간 약 {importMinutes(planInfo.total, planInfo.figures, ocr)}분
          {planInfo.figures >= 100 && <span className="block mt-0.5">등록하는 동안 이 창을 닫지 마세요. 중간에 끊기면 같은 파일·같은 기종으로 다시 하면 올린 쪽은 건너뛰고 이어서 해요.</span>}
        </p>
      )}
      {columns.length > 0 && (
        <div className="rounded-xl border bg-primary/5 p-3 text-xs space-y-1.5">
          <p className="font-semibold">얀마 공용 도면 · {seriesLabel(modelName) || "모델별 수량"}</p>
          <div className="flex flex-wrap gap-2">{columns.map(c => <span key={c.model}>({c.key}) {c.model}</span>)}</div>
          <p>변경 기호 {samples.length}건 · 수량과 생산 기준은 각 쪽의 모델 표를 따라요.</p>
          <p className="text-muted-foreground">판본과 기종을 확인한 뒤 등록해 주세요.</p>
          {sample && <details>
            <summary className="text-primary font-semibold py-1 cursor-pointer">변경 내역 미리보기</summary>
            <select aria-label="변경 부품" value={sampleIndex} onChange={e => setSampleIndex(Number(e.target.value))}
              className="w-full bg-background border rounded-lg p-2">
              {samples.map(({page, row}, i) => <option key={i} value={i}>{page}쪽 · {row.data.no}번 · {row.code} ({row.data.change})</option>)}
            </select>
            <ModelUsagePanel rows={sample.rows} code={sample.row.code} />
          </details>}
        </div>
      )}
      <div className="space-y-1">
        <Input placeholder="기종 (필수, 예: YT488, YH6140 / YH7140)" value={model} disabled={busy || analyzing} list="pdf-import-models" onChange={(e) => setModel(e.target.value)} />
        <datalist id="pdf-import-models">{existingModels.map((m) => <option key={m} value={m} />)}</datalist>
        {model.trim() && (sameAs || modelName !== model.trim()) && (
          <p className="text-xs text-muted-foreground">
            「{sameAs ?? modelName}」{sameAs ? " (이미 있는 기종)" : ""}으로 등록돼요.
          </p>
        )}
        <p className="text-[11px] text-muted-foreground">한 책이 여러 기종 공용이면 한 이름에 모두 적어요 (예: YH6140 / YH7140). 기종 버튼에는 각각 나옵니다.</p>
      </div>
      <label className="block text-xs space-y-1">도면집 판본 (선택)
        <Input placeholder="책 번호 · 발행 연월 등" maxLength={100} value={edition} onChange={e => setEdition(e.target.value)} disabled={busy || analyzing} />
        <span className="block text-muted-foreground">기종이 같아도 판본을 다르게 적으면 별도 책으로 나눠요. 발행일은 기계 생산일과 달라요.</span>
      </label>
      <Input placeholder="종류 (선택, 예: 트랙터·로타리)" value={machineType} disabled={busy || analyzing} onChange={(e) => setMachineType(e.target.value)} />
      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">제조사</p>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="제조사">
          {DIAGRAM_BRANDS.map((b) => (
            <button key={b} type="button" role="radio" aria-checked={maker === b} disabled={busy || analyzing} onClick={() => { setMaker(b); setLoose(b !== "얀마"); }}
              className={`text-xs px-2.5 py-1 rounded-full border ${maker === b ? "border-primary text-primary bg-primary/10" : "text-muted-foreground"}`}>{b}</button>
          ))}
        </div>
      </div>
      <div className="space-y-1 text-xs">
        <p>이 책 전체에 적용되는 제조번호 범위 (선택)</p>
        <div className="grid grid-cols-2 gap-2">
          <Input aria-label="시작 제조번호" placeholder="시작 번호" maxLength={40} value={start} disabled={busy || analyzing} onChange={e => setStart(e.target.value)} />
          <Input aria-label="끝 제조번호" placeholder="끝 번호" maxLength={40} value={end} disabled={busy || analyzing} onChange={e => setEnd(e.target.value)} />
        </div>
        {invalidRange ? <p className="text-destructive">같은 앞글자와 자릿수로 시작·끝 번호를 순서대로 적어 주세요.</p> :
          <p className="text-muted-foreground">제조번호로 책을 찾을 때 사용해요. 범위를 모르면 비워 두세요.</p>}
      </div>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={loose} disabled={busy || analyzing} onCheckedChange={(v) => setLoose(!!v)} /> 타사 번호 형식도 읽기 (하이픈 없는 번호 등)</label>
      <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={ocr} disabled={busy || analyzing} onCheckedChange={(v) => setOcr(!!v)} /><span>그림 번호 자동 찾기 (OCR)<span className="block text-[11px] text-muted-foreground">그림 번호가 글자가 아닌 책에서 숫자를 읽어 부품표와 맞춰요. 한 쪽에 1~3초 더 걸려요.</span></span></label>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={keepImages} disabled={busy || analyzing} onCheckedChange={(v) => setKeepImages(!!v)} /> 글자 없는 쪽(스캔)도 그림으로 등록</label>
      {busy && (
        <div className="space-y-1">
          <Progress value={progress.total ? (progress.done / progress.total) * 100 : 0} />
          <p className="text-xs text-muted-foreground">{progress.total ? `${progress.done}/${progress.total}장` : "준비 중"} · 도면 {progress.diagrams}장 · 부품 영역 {progress.parts}개{progress.callouts ? ` · 그림 번호 ${progress.callouts}곳` : ""}{progress.note ? ` · ${progress.note}` : ""}</p>
        </div>
      )}
      <Button className="w-full gap-1.5" disabled={!modelName || busy || analyzing || invalidRange || !planInfo.figures} onClick={run}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} 읽어서 등록
      </Button>
    </>
  );
}
