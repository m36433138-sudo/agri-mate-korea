import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { guidePicUrl, type GuidePic } from "@/lib/guidePics";
import { cn } from "@/lib/utils";

/** 사진 속 빨간 번호와 같은 모양 */
function Mark({ n }: { n: number }) {
  return <span className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#e11d2e] text-[13px] font-bold text-white tabular-nums">{n}</span>;
}

/** 옆으로 넘기는 줄. 넘기면 지금 몇 번째인지 알려 준다 */
function useSlides(count: number, start = 0) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(start);
  const onScroll = useCallback(() => {
    const el = box.current; if (!el?.clientWidth) return;
    setAt(Math.min(count - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth))));
  }, [count]);
  const go = useCallback((i: number, smooth = true) => {
    const el = box.current; if (!el || i < 0 || i >= count) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: smooth ? "smooth" : "auto" });
  }, [count]);
  return { box, at, onScroll, go };
}

/** 한 장: 그 장이 보이거나 바로 옆일 때만 내려받는다. 못 받으면 글만 남는다 */
function Slide({ pic, near, on, big, onOpen }: { pic: GuidePic; near: boolean; on?: boolean; big?: boolean; onOpen?: () => void }) {
  const [bad, setBad] = useState(false);
  const [asked, setAsked] = useState(near);
  useEffect(() => { if (near) setAsked(true); }, [near]);
  const img = asked && !bad && (
    <img src={guidePicUrl(pic.file)} alt={`${pic.title} 화면. ${pic.marks.map((m) => `${m.n}번 ${m.say}`).join(", ")}`} width={750} height={1000}
      decoding="async" draggable={false} onError={() => setBad(true)} className="h-full w-full object-contain" />
  );
  if (big) return <div className="mx-auto aspect-[3/4] w-full max-w-[min(100%,64dvh)] overflow-hidden rounded-xl bg-white/5">{img}</div>;
  return (
    <button type="button" onClick={onOpen} disabled={bad} tabIndex={on ? 0 : -1} aria-label={`${pic.title} 크게 보기`}
      className="relative mx-auto block aspect-[3/4] w-full max-w-[19rem] overflow-hidden rounded-2xl border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      {bad ? <span className="px-6 text-sm text-muted-foreground">사진을 못 받았어요. 아래 글을 보고 하세요.</span> : img}
      {!bad && <span className="absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white"><ZoomIn className="h-4 w-4" aria-hidden /></span>}
    </button>
  );
}

function Says({ pic, light }: { pic: GuidePic; light?: boolean }) {
  return (
    <ul className="space-y-2">
      {pic.marks.map((m) => (
        <li key={m.n} className={cn("flex gap-2.5 text-[15px] leading-relaxed", light && "text-white")}><Mark n={m.n} /><span className="min-w-0 flex-1">{m.say}</span></li>
      ))}
    </ul>
  );
}

/** 따라 하는 사진: 옆으로 넘기고, 누르면 크게 */
export default function GuidePictures({ pics }: { pics: GuidePic[] }) {
  const { box, at, onScroll, go } = useSlides(pics.length);
  const [big, setBig] = useState<number | null>(null);
  const arrow = "grid h-11 w-11 shrink-0 place-items-center rounded-full border bg-background text-foreground hover:bg-muted disabled:opacity-30";
  return (
    <div>
      {pics.length > 1 && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <button type="button" className={arrow} disabled={at === 0} onClick={() => go(at - 1)} aria-label="앞 사진"><ChevronLeft className="h-5 w-5" /></button>
          <p className="min-w-0 truncate text-center text-sm text-muted-foreground" aria-live="polite"><span className="font-semibold text-foreground tabular-nums">{at + 1}/{pics.length}</span> {pics[at]?.title}</p>
          <button type="button" className={arrow} disabled={at === pics.length - 1} onClick={() => go(at + 1)} aria-label="다음 사진"><ChevronRight className="h-5 w-5" /></button>
        </div>
      )}
      <div ref={box} onScroll={onScroll} role="group" aria-label="따라 하는 사진" className="flex items-start snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {pics.map((p, i) => (
          <div key={p.file} className="w-full shrink-0 snap-center snap-always space-y-3 px-0.5" aria-hidden={i !== at}>
            <Slide pic={p} near={Math.abs(i - at) <= 1} on={i === at} onOpen={() => setBig(i)} />
            <Says pic={p} />
          </div>
        ))}
      </div>
      {big != null && <BigPictures pics={pics} start={big} onClose={(i) => { setBig(null); go(i, false); }} />}
    </div>
  );
}

function BigPictures({ pics, start, onClose }: { pics: GuidePic[]; start: number; onClose: (at: number) => void }) {
  const { box, at, onScroll, go } = useSlides(pics.length, start);
  const arrow = "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25 disabled:opacity-30";
  return (
    <DialogPrimitive.Root open onOpenChange={(v) => { if (!v) onClose(at); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content aria-describedby={undefined} onOpenAutoFocus={(e) => { e.preventDefault(); go(start, false); }}
          onKeyDown={(e) => { if (e.key === "ArrowLeft") go(at - 1); if (e.key === "ArrowRight") go(at + 1); }} tabIndex={-1}
          className="fixed inset-0 z-[60] flex flex-col bg-neutral-950 pb-[var(--sab,0px)] pt-[var(--sat,0px)] text-white outline-none">
          <div className="flex items-center gap-2 px-3 py-2">
            <button type="button" className={arrow} disabled={at === 0} onClick={() => go(at - 1)} aria-label="앞 사진"><ChevronLeft className="h-5 w-5" /></button>
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-center text-sm font-medium"><span className="tabular-nums">{at + 1}/{pics.length}</span> {pics[at]?.title}</DialogPrimitive.Title>
            <button type="button" className={arrow} disabled={at === pics.length - 1} onClick={() => go(at + 1)} aria-label="다음 사진"><ChevronRight className="h-5 w-5" /></button>
            <DialogPrimitive.Close className={arrow} aria-label="닫기"><X className="h-5 w-5" /></DialogPrimitive.Close>
          </div>
          <div ref={box} onScroll={onScroll} className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {pics.map((p, i) => (
              <div key={p.file} className="h-full w-full shrink-0 snap-center snap-always space-y-3 overflow-y-auto px-3 pb-6" aria-hidden={i !== at}>
                <Slide pic={p} near={Math.abs(i - at) <= 1} big />
                <div className="mx-auto max-w-[64dvh]"><Says pic={p} light /></div>
              </div>
            ))}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
