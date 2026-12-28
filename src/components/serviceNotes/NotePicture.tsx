import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ImageOff, Loader2, Maximize2, X } from "lucide-react";
import { ZoomPane } from "@/components/diagrams/ZoomPane";
import { OriginalToggle } from "@/components/knowledge/OriginalToggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { bookLink } from "@/lib/knowledge";
import type { NoteView } from "@/lib/noteText";
import { cn } from "@/lib/utils";
import type { PageFile } from "./serviceNoteData";

type Shot = { view: NoteView; file: PageFile; url: string | undefined; /** 선명하게 다시 그린 쪽의 스캔한 원래 그림 */ scan?: string };
/** 그림에서 지금 짚은 곳: 몇 번째 그림의 어느 표시들 */
export type Lit = { view: number; at: number[] } | null;

/** 바로 세운 쪽의 너비 ÷ 높이 */
const upright = (s: Pick<Shot, "view" | "file">) => (s.view.r ? s.file.height / s.file.width : s.file.width / s.file.height);
const pct = (n: number) => `${n}%`;
/** 목록의 작은 그림 칸의 너비 ÷ 높이 */
const THUMB = 4.75 / 3.5;
const place = ([x, y, w, h]: readonly number[]): CSSProperties => ({ left: pct(x), top: pct(y), width: pct(w), height: pct(h) });

/** 짚은 자리: 형광펜으로 그은 것처럼 (글자가 비쳐 보인다) */
const Marks = ({ view, on }: { view: NoteView; on: readonly number[] }) => (
  <>
    {(view.s ?? []).map((s, i) => (
      <span key={i} aria-hidden style={place(s.b)}
        className={cn("pointer-events-none absolute rounded-[3px] mix-blend-multiply transition-colors", on.includes(i) ? "bg-amber-400/80 ring-2 ring-red-600" : "bg-yellow-300/60")} />
    ))}
  </>
);

/** 책 쪽에서 한 자리만 잘라 보이기. 옆으로 누운 쪽은 세워서 */
export function PageCrop({ shot, on = [], fit, onError }: { shot: Shot; on?: readonly number[]; /** 작은 칸을 꽉 채운다 (넘치는 데는 잘린다) */ fit?: boolean; onError?: () => void }) {
  const { view, file, url } = shot, [x, y, w, h] = view.b, wide = upright(shot), ratio = (w * wide) / h;
  // 그림이 뜨기 전에 형광펜만 떠 있으면 빈 종이처럼 보인다
  const [seen, setSeen] = useState<string>(), ready = !!url && seen === url;
  return (
    <span className={cn("relative block overflow-hidden bg-white", fit && ratio > THUMB ? "left-1/2 h-full w-auto -translate-x-1/2" : "w-full", fit && ratio <= THUMB && "top-1/2 -translate-y-1/2")} style={{ aspectRatio: `${ratio}` }}>
      <span className="absolute" style={{ width: pct(10000 / w), height: pct(10000 / h), left: pct((-100 * x) / w), top: pct((-100 * y) / h) }}>
        {url && <img src={url} alt="" loading="lazy" decoding="async" draggable={false} onLoad={() => setSeen(url)} onError={onError}
          className={cn("absolute max-w-none", view.r ? "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-90" : "inset-0 h-full w-full")}
          style={view.r ? { width: pct((100 * file.width) / file.height), height: pct((100 * file.height) / file.width) } : undefined} />}
        {ready && <Marks view={view} on={on} />}
      </span>
      {!ready && !fit && <Loader2 className="absolute inset-0 m-auto h-6 w-6 animate-spin text-slate-400" aria-label="그림 받는 중" />}
    </span>
  );
}

const nameOf = (v: NoteView, i: number, many: boolean) => v.n ?? (many ? `그림 ${i + 1}` : "책 그림");

/**
 * 자료에 딸린 책의 그림(회로도, 배선도, 부품 사진): 그 자리만 크게 보이고 선 번호에 형광펜이 칠해진다.
 * 누르면 화면 가득 열려 두 손가락으로 키워 본다. 그림이 여러 장이면 위의 이름으로 바꾼다.
 */
export function NotePicture({ shots, title, docId, lit, onView }: { shots: Shot[]; title: string; docId: string; lit: Lit; onView: (view: number) => void }) {
  const [open, setOpen] = useState(false), [bad, setBad] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  useEffect(() => { if (lit) setAt(lit.view); }, [lit]);
  const i = Math.min(at, shots.length - 1), shot = shots[i];
  if (!shot) return null;
  const go = (k: number) => { setAt(k); onView(k); }, on = lit?.view === i ? lit.at : [];
  return (
    <figure className="overflow-hidden rounded-xl border bg-card">
      <Names shots={shots} at={i} onPick={go} className="border-b px-2 py-1.5" />
      {bad === shot.url && bad ? <p className="flex h-32 flex-col items-center justify-center gap-1.5 text-sm text-muted-foreground"><ImageOff className="h-5 w-5" /> 그림을 받지 못했어요</p> : (
        <button type="button" onClick={() => setOpen(true)} aria-label={`${nameOf(shot.view, i, shots.length > 1)} 크게 보기`} className={cn("relative block w-full bg-white", !shot.url && "animate-pulse")}>
          {/* 세로로 긴 그림은 화면 높이를 넘지 않게 가운데에 */}
          <span className="mx-auto block" style={{ maxWidth: `calc(${(shot.view.b[2] * upright(shot)) / shot.view.b[3]} * min(62vh, 560px))` }}><PageCrop shot={shot} on={on} onError={() => setBad(shot.url ?? null)} /></span>
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-slate-900/75 px-2.5 py-1 text-xs font-medium text-white"><Maximize2 className="h-3.5 w-3.5" /> 크게</span>
        </button>
      )}
      {open && <PictureDialog shots={shots} at={i} onPick={go} on={on} title={title} docId={docId} onClose={() => setOpen(false)} />}
    </figure>
  );
}

function Names({ shots, at, onPick, className }: { shots: Shot[]; at: number; onPick: (i: number) => void; className?: string }) {
  if (shots.length < 2) return null;
  return (
    <div role="group" aria-label="그림 고르기" className={cn("flex gap-1 overflow-x-auto", className)}>
      {shots.map((s, k) => (
        <button key={k} type="button" aria-pressed={k === at} onClick={() => onPick(k)}
          className={cn("h-9 shrink-0 rounded-lg px-3 text-[13px]", k === at ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:text-foreground")}>{nameOf(s.view, k, true)}</button>
      ))}
    </div>
  );
}

function PictureDialog({ shots, at, onPick, on, title, docId, onClose }: { shots: Shot[]; at: number; onPick: (i: number) => void; on: readonly number[]; title: string; docId: string; onClose: () => void }) {
  const [original, setOriginal] = useState(false);
  const { view, file, scan } = shots[at], [x, y, w, h] = view.b, url = (original && scan) || shots[at].url;
  // 처음에는 자료의 그 자리를 당겨 보이고, 손으로 쪽 전체를 돌아다닐 수 있다
  const focus = { key: `${at}`, area: { x, y, w, h }, fill: 1 };
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent hideClose className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden p-0 pb-[var(--sab)] pt-[var(--sat)] sm:rounded-none">
        <header className="flex items-center gap-2 border-b px-3 py-2">
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-base">{title}</DialogTitle>
            <DialogDescription className="truncate text-xs">두 손가락으로 키우고 밀어서 볼 수 있어요</DialogDescription>
          </div>
          {scan && <OriginalToggle on={original} onChange={setOriginal} />}
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-full" aria-label="닫기" onClick={onClose}><X className="h-5 w-5" /></Button>
        </header>
        <Names shots={shots} at={at} onPick={onPick} className="border-b px-2 py-1.5" />
        <ZoomPane key={`${file.page_no}${view.r ?? ""}`} src={url} turn={view.r} alt={`${title} 그림`} focus={focus} className="min-h-0 flex-1 bg-slate-200 dark:bg-slate-900"><Marks view={view} on={on} /></ZoomPane>
        <footer className="border-t px-3 py-2">
          <Link to={bookLink(docId, file.page_no)} className="inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium text-primary"><BookOpen className="h-4 w-4" /> 책에서 앞뒤 쪽 보기</Link>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
