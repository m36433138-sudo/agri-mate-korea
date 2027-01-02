import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, FileText, ImagePlus, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/diagramThumb";
import { BOOK_BUCKET, READ_KRW, bookTitle, etaText, rangesText, sameSource, type BookDoc, type OldGroup } from "@/lib/knowledge";
import type { PageSupplier } from "@/lib/knowledgePdf";
import { LIBRARY_KEY } from "./knowledgeData";

const MAX_FILE = 1024 ** 3;
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";

type Job = {
  key: string; title: string; name: string; size: number; mime: string | null; madeFrom?: string[];
  open: () => Promise<PageSupplier & { missing?: number[] }>;
  /** 이미 올렸거나 올리다 만 책 */
  prev: BookDoc | null;
  state: "wait" | "open" | "up" | "done" | "error" | "stopped" | "skip";
  done: number; total: number; read: number; eta: string | null; error?: string; note?: string;
};
const blank = { state: "wait" as const, done: 0, total: 0, read: 0, eta: null };

function fileJobs(files: File[], docs: BookDoc[]): { jobs: Job[]; refused: string[] } {
  const refused: string[] = [];
  const jobs: Job[] = [];
  const add = (j: Pick<Job, "key" | "title" | "name" | "size" | "mime" | "open">) => {
    const prev = sameSource(docs, j.name, j.size);
    jobs.push({ ...blank, ...j, prev, title: prev?.title ?? j.title, state: prev?.status === "ready" ? "skip" : "wait" });
  };
  const images = files.filter((f) => f.type.startsWith("image/")).sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }));
  for (const f of files) {
    if (f.type.startsWith("image/")) continue;
    if (f.type !== "application/pdf" && !/\.pdf$/i.test(f.name)) { refused.push(`${f.name}: PDF나 사진만 올릴 수 있어요`); continue; }
    if (f.size > MAX_FILE) { refused.push(`${f.name}: 1GB가 넘어요`); continue; }
    add({ key: `${f.name}:${f.size}`, title: bookTitle(f.name), name: f.name, size: f.size, mime: "application/pdf", open: async () => (await import("@/lib/knowledgePdf")).openPdf(f) });
  }
  if (images.length) {
    const size = images.reduce((s, f) => s + f.size, 0);
    const name = images.length === 1 ? images[0].name : `${images[0].name} 외 ${images.length - 1}장`;
    add({ key: `img:${name}:${size}`, title: bookTitle(images[0].name), name, size, mime: "image/jpeg", open: async () => (await import("@/lib/knowledgePdf")).openImages(images) });
  }
  return { jobs, refused };
}

function oldJobs(groups: OldGroup[], docs: BookDoc[]): Job[] {
  return groups.map((g) => {
    const name = `old:${[...g.ids].sort().join(",")}`, size = g.parts.reduce((s, p) => s + p.size, 0);
    return {
      ...blank, key: name, title: g.title, name, size, mime: "application/pdf", madeFrom: g.ids, prev: sameSource(docs, name, size),
      open: async () => {
        const blobs: Blob[] = [];
        for (const p of g.parts) {
          const { data, error } = await supabase.storage.from(BOOK_BUCKET).download(p.path);
          if (error || !data) throw new Error("예전 파일을 받지 못했어요. 잠시 뒤 다시 해 주세요.");
          blobs.push(data);
        }
        return (await import("@/lib/knowledgePdf")).openParts(g.parts.map((p, i) => ({ from: p.from, blob: blobs[i], image: !!p.mime?.startsWith("image/") })));
      },
    };
  });
}

/**
 * 책 올리기. 파일을 쪽마다 그림으로 나눠 올려서 큰 PDF도 올라가고, 끊기면 같은 파일을 다시 골라 이어 올린다.
 * groups 를 주면 예전에 올린 파일을 책으로 바꾼다.
 */
export function BookUploadDialog({ docs, groups, files, userId, onClose, onBook }: {
  docs: BookDoc[]; groups?: OldGroup[]; files?: File[]; userId: string | null; onClose: () => void; onBook: (id: string) => void;
}) {
  const qc = useQueryClient();
  const first = useRef(groups ? { jobs: oldJobs(groups, docs), refused: [] as string[] } : fileJobs(files ?? [], docs));
  const [jobs, setJobs] = useState<Job[]>(first.current.jobs);
  const [running, setRunning] = useState(false);
  const [over, setOver] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const patch = (key: string, p: Partial<Job>) => setJobs((l) => l.map((j) => (j.key === key ? { ...j, ...p } : j)));

  useEffect(() => { first.current.refused.forEach((m) => toast.error(m)); }, []);
  useEffect(() => () => stop.current?.abort(), []);
  // 올리는 동안 창을 닫으면 물어보고, 휴대폰 화면이 꺼지지 않게 한다
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    let lock: { release: () => Promise<void> } | null = null;
    let gone = false;
    const hold = () => { if (document.visibilityState === "visible") (navigator as any).wakeLock?.request("screen").then((l: any) => { if (gone) void l.release(); else lock = l; }, () => {}); };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => { gone = true; window.removeEventListener("beforeunload", warn); document.removeEventListener("visibilitychange", hold); void lock?.release().catch(() => {}); };
  }, [running]);

  const add = (list: FileList | File[] | null) => {
    if (!list?.length) return;
    const r = fileJobs([...list], docs);
    r.refused.forEach((m) => toast.error(m));
    setJobs((l) => [...l, ...r.jobs.filter((j) => !l.some((x) => x.key === j.key))]);
  };

  const start = async () => {
    const ctrl = new AbortController();
    stop.current = ctrl;
    setRunning(true);
    const { createBook, uploadPages, StoppedError } = await import("@/lib/knowledgeUpload");
    for (const job of jobs.filter((j) => j.state !== "done" && j.state !== "skip")) {
      if (ctrl.signal.aborted) break;
      let supplier: (PageSupplier & { missing?: number[] }) | null = null;
      patch(job.key, { state: "open", error: undefined });
      try {
        supplier = await job.open();
        const note = supplier.missing?.length ? `${rangesText(supplier.missing)}은 예전 파일에도 없어요` : undefined;
        let id = job.prev?.id;
        if (job.prev && job.prev.page_count !== supplier.count) throw new Error("이름은 같지만 쪽수가 다른 파일이에요. 파일 이름을 바꿔 다시 골라 주세요.");
        if (!id) {
          id = await createBook({ title: job.title.trim() || "이름 없는 책", sourceName: job.name, size: job.size, mime: job.mime, userId, madeFrom: job.madeFrom }, supplier);
          const prev = { id, page_count: supplier.count, title: job.title, status: "uploading" } as BookDoc;
          job.prev = prev;
          patch(job.key, { prev });
        }
        const began = Date.now();
        let base = -1;
        const read = await uploadPages(id, supplier, (t) => {
          if (base < 0) base = t.done;
          patch(job.key, { state: "up", note, done: t.done, total: t.total, read: t.read, eta: etaText(t.done - base, t.total - base, Date.now() - began) });
        }, ctrl.signal);
        patch(job.key, { state: "done", read });
        onBook(id);
      } catch (e) {
        const stopped = e instanceof StoppedError || ctrl.signal.aborted;
        patch(job.key, stopped ? { state: "stopped" } : { state: "error", error: e instanceof Error ? e.message : "올리지 못했어요." });
      } finally {
        await supplier?.close().catch(() => {});
        void qc.invalidateQueries({ queryKey: LIBRARY_KEY });
      }
    }
    setRunning(false);
  };

  const left = jobs.filter((j) => j.state !== "done" && j.state !== "skip");
  const finished = jobs.length > 0 && left.length === 0;
  const resume = left.some((j) => j.state === "stopped" || j.state === "error" || j.prev);
  const close = async () => {
    if (running && !(await confirmAction("올리는 중이에요. 여기서 멈출까요? 나중에 같은 파일을 고르면 이어서 올려요."))) return;
    stop.current?.abort();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent hideClose className={`sm:max-w-xl max-h-[90vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()} aria-describedby={undefined}>
        <FormDialogTopBar title={groups ? "예전 파일을 책으로 바꾸기" : "책 올리기"} onClose={close} onSave={finished ? onClose : start} saveDisabled={!jobs.length || running}
          blockedReasons={jobs.length ? undefined : ["올릴 PDF나 사진"]} saveLabel={running ? "올리는 중" : finished ? "다 됐어요" : resume ? "이어서 올리기" : groups ? "바꾸기" : "올리기"} />
        <div className={cn("min-h-0 flex-1 space-y-3 overflow-y-auto", formDialogBodyClass)}>
          {!groups && !running && !finished && (
            <button type="button" onClick={() => picker.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
              className={cn("flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors hover:border-primary/60", over && "border-primary bg-primary/5")}>
              <Upload className="h-6 w-6 text-primary" />
              <span className="font-semibold">{jobs.length ? "파일 더 고르기" : "PDF나 사진 고르기"}</span>
              <span className="text-sm text-muted-foreground">PDF는 한 권에 1GB까지, 사진은 여러 장을 한 권으로 묶어요</span>
            </button>
          )}
          <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />

          {jobs.map((j) => (
            <div key={j.key} className="rounded-2xl border p-3">
              <div className="flex items-start gap-3">
                <span className="mt-1 text-muted-foreground">
                  {j.state === "done" ? <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" /> : j.state === "error" ? <AlertCircle className="h-5 w-5 text-destructive" />
                    : j.state === "open" || j.state === "up" ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : j.mime?.startsWith("image/") ? <ImagePlus className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  {j.state === "wait" && !j.prev && !running
                    ? <Input value={j.title} maxLength={200} onChange={(e) => patch(j.key, { title: e.target.value })} aria-label="책 이름" className="h-10" />
                    : <p className="break-words font-semibold">{j.title}</p>}
                  <p className="text-sm text-muted-foreground">
                    {j.state === "skip" ? "이미 올린 책이에요. 건너뛸게요."
                      : j.state === "open" ? (groups ? "예전 파일을 받고 있어요" : "파일을 여는 중이에요")
                      : j.state === "up" ? <span className="tabular-nums">{j.done} / {j.total}쪽{j.eta && ` · ${j.eta}`}</span>
                      : j.state === "done" ? <>{j.total}쪽 다 올렸어요{j.read > 0 && ` · 글자가 없는 ${j.read}쪽은 AI가 읽어요 (약 ${Math.max(10, Math.ceil((j.read * READ_KRW) / 10) * 10).toLocaleString("ko-KR")}원)`}</>
                      : j.state === "stopped" ? `${j.done}쪽까지 올렸어요. 이어서 올릴 수 있어요.`
                      : <>{formatBytes(j.size)}{j.prev && ` · 지난번에 ${j.prev.pages_up}쪽까지 올렸어요. 이어서 올려요.`}</>}
                  </p>
                  {j.note && <p className="text-sm text-amber-700 dark:text-amber-400">{j.note}</p>}
                  {j.error && <p className="text-sm text-destructive">{j.error}{j.done > 0 && ` ${j.done}쪽까지는 올라가 있어요.`}</p>}
                  {j.state === "up" && <Progress value={(j.done / Math.max(1, j.total)) * 100} className="h-2" />}
                </div>
                {!running && (j.state === "wait" || j.state === "skip") && <Button variant="ghost" size="sm" className="h-9 shrink-0 text-muted-foreground" onClick={() => setJobs((l) => l.filter((x) => x.key !== j.key))}>빼기</Button>}
              </div>
            </div>
          ))}
          {running && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted/60 p-3 text-sm">
              <span className="text-muted-foreground">다 올라갈 때까지 이 화면을 켜 두세요.</span>
              <Button variant="outline" size="sm" className="h-9 shrink-0" onClick={() => stop.current?.abort()}>멈추기</Button>
            </div>
          )}
          {groups && !running && !finished && <p className="text-sm text-muted-foreground">나눠 올린 파일은 한 권으로 합치고, 겹친 쪽은 한 번만 넣어요. 예전 파일은 지우지 않아요.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
