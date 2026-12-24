import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import type { Diagram } from "@/hooks/useDiagrams";
import { brandOf, modelsOf } from "@/lib/diagramModelGroup";
import { photoBooks } from "@/lib/photoMatch";
import { createShrinker, type Shrinker } from "./photoShrink";
import { uploadPhotos } from "./photoUpload";

const MOST = 30;
const PARTS = ["엔진룸", "앞차축", "뒷차축", "식부부", "미션", "배선", "예취부", "탈곡부"];
/** view는 화면에 띄울 줄인 사진: 원본을 그대로 여러 장 띄우면 휴대폰이 느려진다. null이면 줄이는 중 */
type Pick = { id: number; file: File; view: Blob | null };
let lastId = 0;

function Preview({ view, name }: { view: Blob | null; name: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!view) return;
    const u = URL.createObjectURL(view);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [view]);
  const box = "aspect-square w-full rounded-lg border";
  return url ? <img src={url} alt={name} className={`${box} object-cover`} /> : <div role="img" aria-label={`${name} 준비 중`} className={`${box} animate-pulse bg-muted`} />;
}

/** 작업장에서 찍은 실물 사진을 기종별로 한꺼번에 올린다. 올리면 바로 도면과 맞추기로 이어진다 */
export default function PhotoUploadDialog({ open, onOpenChange, diagrams, defaultModel, onUploaded }: {
  open: boolean; onOpenChange: (v: boolean) => void; diagrams: Diagram[]; defaultModel?: string | null; onUploaded: (ids: string[]) => void;
}) {
  const [model, setModel] = useState("");
  const [part, setPart] = useState("");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [sent, setSent] = useState<ReadonlySet<File> | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const shrinker = useRef<Shrinker | null>(null);
  const saving = sent !== null;

  useEffect(() => {
    if (!open) return;
    setModel(defaultModel && defaultModel !== "전체" ? defaultModel : "");
    setPart("");
    setSent(null);
    setPicks([]);
    const own = createShrinker();
    shrinker.current = own;
    return () => { own.close(); if (shrinker.current === own) shrinker.current = null; };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const chips = useMemo(() => {
    const n = new Map<string, number>();
    for (const d of diagrams) for (const m of modelsOf(d.model_name)) if (m) n.set(m, (n.get(m) ?? 0) + (d.kind === "diagram" ? 1 : 0));
    return [...n.keys()].sort((a, b) => a.localeCompare(b, "ko", { numeric: true }));
  }, [diagrams]);
  const typed = model.trim();
  const books = useMemo(() => (typed ? photoBooks(diagrams, typed) : null), [diagrams, typed]);
  const shown = useMemo(() => {
    const q = typed.toUpperCase().replace(/\s/g, "");
    if (chips.includes(typed)) return [];
    const near = books?.chips ?? [];
    return [...new Set([...near, ...chips.filter((c) => q && c.toUpperCase().replace(/\s/g, "").includes(q))])].slice(0, 10);
  }, [chips, typed, books]);

  const add = (list: FileList | null) => {
    const files = [...(list ?? [])].filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (list?.length && !files.length) { toast.error("사진 파일만 올릴 수 있어요."); return; }
    const room = MOST - picks.length;
    if (files.length > room) toast.info(`한 번에 ${MOST}장까지예요. 나머지는 올린 뒤에 이어서 올려 주세요.`);
    const more = files.slice(0, Math.max(0, room)).map((file): Pick => ({ id: ++lastId, file, view: null }));
    setPicks((old) => [...old, ...more]);
    // 기종과 부분을 적는 동안 미리 줄여 둔다: 「올리기」를 누르면 보내기만 하면 된다
    const own = shrinker.current;
    for (const p of more) own?.get(p.file).then((s) => s.small, () => p.file).then((view) => {
      if (shrinker.current === own) setPicks((old) => old.map((x) => (x.id === p.id ? { ...x, view } : x)));
    });
  };
  const drop = (p: Pick) => { shrinker.current?.drop(p.file); setPicks((old) => old.filter((x) => x.id !== p.id)); };

  const guard = useUnsavedGuard({ open: open && !saving, snapshot: JSON.stringify([part, picks.map((p) => p.id)]), onClose: () => onOpenChange(false) });
  const blocked = [!typed && "기종을 골라 주세요 (예: YR8D)", !picks.length && "사진을 한 장 이상 골라 주세요"].filter(Boolean) as string[];

  const save = async () => {
    const own = shrinker.current;
    if (!own) return;
    setSent(new Set());
    const book = diagrams.find((d) => d.kind === "diagram" && modelsOf(d.model_name).includes(typed));
    const r = await uploadPhotos({ files: picks.map((p) => p.file), model: typed, part, manufacturer: brandOf(book?.manufacturer), diagrams, shrink: own.get },
      (file) => setSent((old) => new Set(old).add(file)));
    setSent(null);
    if (r.failed.length) {
      // 못 올린 사진만 남겨 두고 다시 누를 수 있게
      const left = new Set(r.failed.map((f) => f.file));
      setPicks((old) => old.filter((p) => left.has(p.file)));
      toast.error(`${r.failed.length}장을 올리지 못했어요`, { description: `${r.failed[0].reason}${r.ids.length ? ` · 나머지 ${r.ids.length}장은 올라갔어요.` : ""}` });
      if (r.ids.length) onUploaded([]);
      return;
    }
    toast.success(`사진 ${r.ids.length}장을 올렸어요`, { duration: 2000 });
    onUploaded(r.ids);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !saving) guard.requestClose(); }}>
      <DialogContent hideClose className={`sm:max-w-xl max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="사진 올리기" onClose={() => { if (!saving) guard.requestClose(); }} onSave={() => void save()} saving={saving} saveDisabled={blocked.length > 0} blockedReasons={blocked}
          saveLabel={picks.length ? `${picks.length}장 올리기` : "올리기"} />
        <div className={`flex-1 overflow-y-auto space-y-5 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs">뜯어 놓은 기계나 부품 사진을 기종별로 모아요. 올린 뒤 사진에서 부품을 누르면 도면의 어떤 부품인지 맞출 수 있어요.</DialogDescription>
          <div className="space-y-2">
            <Label htmlFor="photo-model">기종 *</Label>
            <Input id="photo-model" value={model} disabled={saving} onChange={(e) => setModel(e.target.value)} placeholder="예: YR8D, YH1150" autoComplete="off" />
            {shown.length > 0 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="기종 고르기">
                {shown.map((c) => <Button key={c} type="button" size="sm" variant="outline" disabled={saving} className="h-9 rounded-full" onClick={() => setModel(c)}>{c}</Button>)}
              </div>
            )}
            {typed && books && (books.exact
              ? <p className="text-xs text-emerald-700 dark:text-emerald-300">{typed} 부품책이 있어요. 바로 맞출 수 있어요.</p>
              : <p className="text-xs text-amber-700 dark:text-amber-300">{books.first ? `이 이름의 책은 없어요. 「${books.first}」 책으로 맞추려면 위에서 눌러 주세요.` : "이 기종 부품책이 아직 없어요. 사진은 올릴 수 있고, 도면은 다른 기종에서 골라야 해요."}</p>)}
          </div>
          <div className="space-y-2">
            <Label htmlFor="photo-part">어느 부분인가요 (선택)</Label>
            <Input id="photo-part" value={part} disabled={saving} onChange={(e) => setPart(e.target.value)} placeholder="예: 엔진룸" maxLength={30} autoComplete="off" />
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="부분 고르기">
              {PARTS.map((p) => <Button key={p} type="button" size="sm" variant={part === p ? "default" : "outline"} aria-pressed={part === p} disabled={saving} className="h-8 rounded-full px-3 text-xs" onClick={() => setPart(part === p ? "" : p)}>{p}</Button>)}
            </div>
          </div>
          <div className="space-y-2">
            <Label>사진 {picks.length > 0 && `${picks.length}장`}</Label>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="h-12 gap-1.5" disabled={saving} onClick={() => camera.current?.click()}><Camera className="h-5 w-5" /> 찍기</Button>
              <Button type="button" variant="outline" className="h-12 gap-1.5" disabled={saving} onClick={() => gallery.current?.click()}><ImagePlus className="h-5 w-5" /> 여러 장 고르기</Button>
            </div>
            <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
            <input ref={gallery} type="file" accept="image/*" multiple className="hidden" aria-label="사진 여러 장 고르기" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
            {picks.length > 0 && (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {picks.map((p, i) => (
                  <div key={p.id} className="relative">
                    <Preview view={p.view} name={`고른 사진 ${i + 1}`} />
                    {!saving && <button type="button" aria-label={`사진 ${i + 1} 빼기`} onClick={() => drop(p)} className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white"><X className="h-4 w-4" /></button>}
                    {sent?.has(p.file) && <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/50 text-xs font-semibold text-white">올림</span>}
                  </div>
                ))}
              </div>
            )}
            {sent && <p role="status" className="text-sm font-medium text-primary">{sent.size} / {picks.length}장 올렸어요. 끝날 때까지 이 창을 닫지 마세요.</p>}
            <p className="text-xs text-muted-foreground">부품 하나가 화면에 크게 나오게 찍으면 맞추기 쉬워요. 사람 얼굴이나 손님 이름은 안 나오게 해 주세요.</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
