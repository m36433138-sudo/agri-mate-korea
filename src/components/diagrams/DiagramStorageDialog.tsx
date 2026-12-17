import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HardDrive, ImagePlus, Loader2, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { DIAGRAM_BUCKET } from "@/hooks/useDiagrams";
import {
  chunks, formatBytes, isAlreadyExists, remainingText, thumbBlob, thumbPath, type StorageReport,
} from "@/lib/diagramThumb";

// 새 함수라 생성된 타입에 아직 없다
const rpc = supabase.rpc.bind(supabase) as unknown as (fn: string) => Promise<{ data: unknown; error: Error | null }>;
const WORKERS = 4;

type Run = { kind: "thumbs" | "orphans"; done: number; total: number; failed: number; startedAt: number };

/** 원본을 받아 작은 미리보기를 만들어 thumbs/에 올린다 */
async function makeThumb(path: string, url: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`원본 받기 실패 (${res.status})`);
  const bmp = await createImageBitmap(await res.blob());
  try {
    const blob = await thumbBlob(bmp, bmp.width, bmp.height);
    if (!blob) throw new Error("그림을 찾지 못했어요");
    const { error } = await supabase.storage.from(DIAGRAM_BUCKET).upload(thumbPath(path), blob, { contentType: "image/jpeg" });
    if (error && !isAlreadyExists(error)) throw error;
  } finally {
    bmp.close();
  }
}

/** 관리자: 미리보기가 빠진 도면을 채우고, 어느 도면에도 안 쓰이는 옛 파일을 지운다 */
export default function DiagramStorageDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [run, setRun] = useState<Run | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const stop = useRef(false);

  const report = useQuery<StorageReport>({
    queryKey: ["diagram-storage-report"],
    enabled: open,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await rpc("diagram_storage_report");
      if (error) throw error;
      return data as StorageReport;
    },
  });

  // 창을 닫으면 하던 일을 멈춘다
  useEffect(() => { if (!open) stop.current = true; }, [open]);

  const finish = async (message: string, failed: number) => {
    setRun(null);
    await report.refetch();
    qc.invalidateQueries({ queryKey: ["diagram-thumb-urls"] });
    if (failed) toast.warning(message, { description: `${failed}개는 못 했어요. 다시 누르면 남은 것만 해요.` });
    else toast.success(message);
  };

  const makeThumbs = async () => {
    const paths = report.data?.missing_thumbs ?? [];
    if (!paths.length) return;
    stop.current = false;
    let done = 0, failed = 0;
    const startedAt = Date.now();
    setRun({ kind: "thumbs", done, total: paths.length, failed, startedAt });
    for (const group of chunks(paths, 100)) {
      if (stop.current) break;
      const { data: signed, error } = await supabase.storage.from(DIAGRAM_BUCKET).createSignedUrls(group, 3600);
      if (error) { failed += group.length; done += group.length; setRun({ kind: "thumbs", done, total: paths.length, failed, startedAt }); continue; }
      const queue = group.map((p, i) => ({ path: p, url: signed?.[i]?.signedUrl ?? null }));
      const worker = async () => {
        for (let job = queue.shift(); job; job = queue.shift()) {
          if (stop.current) return;
          try {
            if (!job.url) throw new Error("원본이 없어요");
            await makeThumb(job.path, job.url);
          } catch (e) {
            failed++;
            console.warn("미리보기 만들기 실패", job.path, e);
          }
          done++;
          setRun({ kind: "thumbs", done, total: paths.length, failed, startedAt });
        }
      };
      await Promise.all(Array.from({ length: WORKERS }, worker));
    }
    await finish(stop.current ? `미리보기 ${done - failed}장 만들고 멈췄어요` : `미리보기 ${done - failed}장을 만들었어요`, failed);
  };

  const deleteOrphans = async () => {
    const names = report.data?.orphans ?? [];
    setConfirmDelete(false);
    if (!names.length) return;
    stop.current = false;
    let done = 0, failed = 0;
    const startedAt = Date.now();
    setRun({ kind: "orphans", done, total: names.length, failed, startedAt });
    for (const group of chunks(names, 100)) {
      if (stop.current) break;
      const { data, error } = await supabase.storage.from(DIAGRAM_BUCKET).remove(group);
      if (error) failed += group.length;
      else failed += Math.max(0, group.length - (data?.length ?? 0));
      done += group.length;
      setRun({ kind: "orphans", done, total: names.length, failed, startedAt });
    }
    await finish(`안 쓰는 파일 ${done - failed}개를 지웠어요`, failed);
  };

  const r = report.data;
  const busy = run !== null;
  const rate = run && run.done > 0 ? run.done / ((Date.now() - run.startedAt) / 1000) : undefined;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && busy) stop.current = true; onOpenChange(v); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><HardDrive className="h-5 w-5" /> 도면 저장 공간 정리</DialogTitle>
          <DialogDescription>
            {r ? <>도면 파일 {r.total_files.toLocaleString()}개 · {formatBytes(r.total_bytes)}</> : "저장 공간을 살펴보는 중이에요…"}
          </DialogDescription>
        </DialogHeader>

        {report.isLoading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> 살펴보는 중…</div>
        ) : report.isError ? (
          <p className="py-4 text-sm text-destructive">불러오지 못했어요: {(report.error as Error).message}</p>
        ) : r ? (
          <div className="space-y-4">
            <section className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">미리보기 없는 도면 {r.missing_thumbs.length.toLocaleString()}장</p>
                {r.missing_thumbs.length === 0 && <span className="text-xs text-emerald-600 dark:text-emerald-400">모두 있어요</span>}
              </div>
              <p className="text-xs text-muted-foreground">
                미리보기가 없으면 도면 목록이 원본(장당 수백 KB)을 받아서 잘라 보여 줘요. 그래서 휴대폰에서 느리고 데이터도 많이 써요.
                PC에서 한 번 만들어 두면 돼요. 끝날 때까지 이 창을 열어 두세요.
              </p>
              {run?.kind === "thumbs" ? (
                <RunProgress run={run} rate={rate} onStop={() => { stop.current = true; }} />
              ) : r.missing_thumbs.length > 0 ? (
                <Button className="gap-1.5" disabled={busy} onClick={makeThumbs}>
                  <ImagePlus className="h-4 w-4" /> 미리보기 만들기 ({remainingText(r.missing_thumbs.length)})
                </Button>
              ) : null}
            </section>

            <section className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">안 쓰는 파일 {r.orphans.length.toLocaleString()}개{r.orphans.length > 0 && ` · ${formatBytes(r.orphan_bytes)}`}</p>
                {r.orphans.length === 0 && <span className="text-xs text-emerald-600 dark:text-emerald-400">없어요</span>}
              </div>
              <p className="text-xs text-muted-foreground">
                지운 도면이나 다시 올린 도면의 옛 그림이에요. 어느 도면·휴지통에도 연결돼 있지 않아서 화면 어디에도 안 보여요. 오늘 올린 파일은 건드리지 않아요.
              </p>
              {run?.kind === "orphans" ? (
                <RunProgress run={run} rate={rate} onStop={() => { stop.current = true; }} />
              ) : r.orphans.length > 0 ? (
                confirmDelete ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-destructive">지우면 되돌릴 수 없어요. 지울까요?</span>
                    <Button variant="destructive" size="sm" className="gap-1.5" onClick={deleteOrphans}><Trash2 className="h-4 w-4" /> 네, 지울게요</Button>
                    <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>그만두기</Button>
                  </div>
                ) : (
                  <Button variant="outline" className="gap-1.5" disabled={busy} onClick={() => setConfirmDelete(true)}>
                    <Trash2 className="h-4 w-4" /> 안 쓰는 파일 지우기
                  </Button>
                )
              ) : null}
            </section>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function RunProgress({ run, rate, onStop }: { run: Run; rate?: number; onStop: () => void }) {
  const pct = run.total ? Math.round((run.done / run.total) * 100) : 0;
  return (
    <div className="space-y-2">
      <Progress value={pct} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {run.done.toLocaleString()} / {run.total.toLocaleString()} ({pct}%)
          {run.failed > 0 && <span className="text-destructive"> · 못 한 것 {run.failed}</span>}
          {run.kind === "thumbs" && <> · 남은 시간 {remainingText(run.total - run.done, rate)}</>}
        </span>
        <Button variant="outline" size="sm" className="h-7 gap-1" onClick={onStop}><Square className="h-3 w-3" /> 멈추기</Button>
      </div>
    </div>
  );
}
