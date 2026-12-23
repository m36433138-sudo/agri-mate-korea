import { useState } from "react";
import { Camera, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ZoomPane } from "@/components/diagrams/ZoomPane";
import { StatusChip } from "@/components/diagrams/PhotoMarks";
import { isBundledDiagramImage, useDiagramImageUrl, useDiagramThumbUrls } from "@/hooks/useDiagrams";
import { boxOfMark, cropBox, cropTo, markWho, unionBox, zoomFor, type PartPhoto, type PhotoMark } from "@/lib/photoMatch";
import { cn } from "@/lib/utils";

/** 부품 자리를 가리지 않는 네모, 점만 찍어 둔 것은 동그라미 (확인함 = 초록, 추정 = 노랑) */
function Rings({ marks, className }: { marks: PhotoMark[]; className: string }) {
  return (
    <>
      {marks.map((m) => {
        const b = boxOfMark(m);
        return <span key={m.id} className={cn("pointer-events-none absolute border-[3px] shadow-[0_0_0_1.5px_#fff,inset_0_0_0_1.5px_#fff]", b ? "rounded-md" : cn("-translate-x-1/2 -translate-y-1/2 rounded-full", className),
          m.status === "확인함" ? "border-emerald-500" : "border-amber-400")} style={b ? { left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` } : { left: `${m.x}%`, top: `${m.y}%` }} />;
      })}
    </>
  );
}

/** 사진에서 그 부품 둘레만 당겨 보여 주는 4:3 칸 */
function PhotoCrop({ of, thumb }: { of: PartPhoto; thumb: string | null | undefined }) {
  const [bad, setBad] = useState(false);
  const [ratio, setRatio] = useState(0);
  const small = bad || isBundledDiagramImage(of.photo.image_path) ? null : thumb;
  const { data: full } = useDiagramImageUrl(small === null ? of.photo.image_path : null);
  const url = small || full;
  const area = boxOfMark(of.marks[0]);
  const at = ratio ? (area ? cropTo(area, ratio) : cropBox(of.marks, ratio)) : null;
  return (
    <span className="relative block aspect-[4/3] w-full overflow-hidden rounded-lg bg-muted">
      <span className="absolute" style={at ? { left: `${at.left}%`, top: `${at.top}%`, width: `${at.width}%`, height: `${at.height}%` } : { inset: 0, opacity: 0 }}>
        {url && <img src={url} alt="" loading="lazy" draggable={false} className="block h-full w-full max-w-none"
          onLoad={(e) => setRatio(e.currentTarget.naturalWidth / Math.max(1, e.currentTarget.naturalHeight))} onError={() => { if (small) setBad(true); }} />}
        {at && <Rings marks={of.marks} className="h-9 w-9" />}
      </span>
    </span>
  );
}

export type PhotoTile = { key: string; of: PartPhoto; no?: string | null; label: string; extra?: string | null };

/** 실물 사진을 옆으로 넘겨 보는 줄 */
export function PartPhotoStrip({ tiles, onPick, className }: { tiles: PhotoTile[]; onPick: (key: string) => void; className?: string }) {
  const thumbOf = useDiagramThumbUrls([...new Set(tiles.map((t) => t.of.photo.image_path))].filter((p) => !isBundledDiagramImage(p)));
  return (
    <ul className={cn("flex gap-2.5 overflow-x-auto overscroll-x-contain pb-1.5", className)}>
      {tiles.map((t) => (
        <li key={t.key} className="w-36 shrink-0">
          <button type="button" onClick={() => onPick(t.key)} className="block w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`${t.no ? `${t.no}번 ` : ""}${t.label} 실물 사진 크게 보기 (${t.of.sure ? "확인함" : "추정"})`}>
            <PhotoCrop of={t.of} thumb={thumbOf(t.of.photo.image_path)} />
            <span className="mt-1.5 block truncate text-xs font-medium">{t.no && <b className="mr-1 tabular-nums text-primary">{t.no}</b>}{t.label}</span>
            <span className="mt-1 flex items-center gap-1.5"><StatusChip status={t.of.sure ? "확인함" : "추정"} />{t.extra && <span className="truncate text-[11px] text-muted-foreground">{t.extra}</span>}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** 도면 목록의 「사진」 표시 */
export const PhotoBadge = ({ sure }: { sure: boolean }) => (
  <span className={cn("inline-flex shrink-0 items-center gap-1 self-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
    sure ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-amber-500/15 text-amber-700 dark:text-amber-300")}><Camera className="h-3 w-3" /> 사진{sure ? "" : " · 추정"}</span>
);

/** 실물 사진 한 장을 크게: 그 부품 자리를 당겨 보여 주고, 같은 부품의 다른 사진으로 넘긴다 */
export function PartPhotoDialog({ part, photos, start, onClose, onOpenPhoto, action }: {
  part: { code: string; name: string | null; no?: string | null };
  photos: PartPhoto[];
  /** 먼저 보여 줄 사진 */
  start?: string | null;
  onClose: () => void;
  /** 이 사진에 맞춰 둔 다른 부품까지 보러 가기 */
  onOpenPhoto?: (photoId: string) => void;
  action?: { label: string; run: () => void };
}) {
  const [at, setAt] = useState(() => Math.max(0, photos.findIndex((p) => p.photo.id === start)));
  const now = photos[Math.min(at, photos.length - 1)];
  const { data: url, isError } = useDiagramImageUrl(now?.photo.image_path ?? null);
  if (!now) return null;
  const mark = now.marks[0];
  const boxes = now.marks.map(boxOfMark), area = boxes.every((b) => b) ? unionBox(boxes.map((b) => b!)) : null;
  const near = area ? { area } : zoomFor(now.marks, 2);
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent hideClose onOpenAutoFocus={(e) => e.preventDefault()}
        className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden p-0 pb-[var(--sab)] pt-[var(--sat)] sm:h-[90dvh] sm:max-w-4xl sm:pb-0 sm:pt-0">
        <header className="flex items-center gap-1 border-b px-2 py-1.5">
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="실물 사진 닫기" onClick={onClose}><X className="h-5 w-5" /></Button>
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-base">{part.name || part.code}</DialogTitle>
            <DialogDescription className="truncate text-xs">{part.no && `${part.no}번 · `}<span className="font-mono">{part.code}</span></DialogDescription>
          </div>
          {photos.length > 1 && (
            <div className="flex shrink-0 items-center">
              <Button type="button" variant="ghost" size="icon" className="h-11 w-10" aria-label="이전 사진" disabled={at <= 0} onClick={() => setAt(at - 1)}><ChevronLeft className="h-5 w-5" /></Button>
              <span className="min-w-8 text-center text-xs tabular-nums text-muted-foreground">{at + 1}/{photos.length}</span>
              <Button type="button" variant="ghost" size="icon" className="h-11 w-10" aria-label="다음 사진" disabled={at >= photos.length - 1} onClick={() => setAt(at + 1)}><ChevronRight className="h-5 w-5" /></Button>
            </div>
          )}
        </header>
        <ZoomPane key={now.photo.id} src={url} failed={isError} alt={now.photo.title} className="min-h-0 flex-1" focus={near && { key: now.photo.id, ...near }}>
          <Rings marks={now.marks} className="h-14 w-14" />
        </ZoomPane>
        <footer className="space-y-2.5 border-t bg-card px-3 py-3">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{now.photo.title}</p>
              <p className="truncate text-xs text-muted-foreground">{markWho(mark)}</p>
              {mark.note && <p className="text-xs text-muted-foreground">메모 · {mark.note}</p>}
            </div>
            <StatusChip status={mark.status} />
          </div>
          {!now.sure && <p className="text-xs text-amber-700 dark:text-amber-300">아직 짐작으로 맞춘 사진이에요. 부품번호를 꼭 확인하세요.</p>}
          {(onOpenPhoto || action) && (
            <div className="flex gap-2">
              {onOpenPhoto && <Button type="button" variant="outline" className="h-11 flex-1 sm:flex-none" onClick={() => onOpenPhoto(now.photo.id)}>사진 속 다른 부품</Button>}
              {action && <Button type="button" className="h-11 flex-1 sm:flex-none" onClick={action.run}>{action.label}</Button>}
            </div>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
