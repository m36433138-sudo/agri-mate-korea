import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, ImagePlus, Loader2, Square, X } from "lucide-react";
import { toast } from "sonner";
import { MAX_PHOTOS, shrinkPhoto } from "@/components/ask/askPhoto";
import type { AskPhoto } from "@/lib/askStore";
import { cn } from "@/lib/utils";

const button = "grid h-11 w-11 shrink-0 place-items-center rounded-full";

const touch = () => !!window.matchMedia?.("(pointer: coarse)").matches;

/**
 * 묻는 칸: 홈·/chat·옆 창이 같이 쓴다. 글(음성 자판 포함)과 사진 두 장까지.
 * 글자는 16px 이상이라 아이폰이 화면을 키우지 않고, 한글을 조합하는 중에는 엔터로 보내지 않는다.
 */
export function AskBox({ value, onChange, onSend, onStop, busy, disabled, placeholder = "무엇이든 물어보세요", autoFocus, className }: {
  value: string; onChange: (v: string) => void; onSend: (text: string, photos: AskPhoto[]) => void; onStop?: () => void;
  busy?: boolean; disabled?: boolean; placeholder?: string; /** 열릴 때 칸에 커서를 둔다 (휴대폰은 자판이 화면을 덮으므로 두지 않는다) */ autoFocus?: boolean; className?: string;
}) {
  const area = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<AskPhoto[]>([]);
  const [reading, setReading] = useState(false);
  const ready = !busy && !disabled && !reading && (!!value.trim() || photos.length > 0);

  const send = useCallback(() => {
    if (!ready) return;
    onSend(value.trim() || "이 사진 좀 봐 주세요", photos);
    setPhotos([]);
  }, [ready, value, photos, onSend]);
  const latest = useRef(send);
  latest.current = send;

  // 글이 늘면 칸도 는다 (여섯 줄쯤까지)
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [value]);
  useEffect(() => {
    if (!autoFocus || touch()) return;
    const el = area.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);
  // 휴대폰 자판의 「보내기」는 키보드 이벤트 대신 줄 바꿈 입력으로 온다
  useEffect(() => {
    const el = area.current;
    if (!el || !touch()) return;
    const onBefore = (e: InputEvent) => {
      if (e.inputType !== "insertLineBreak" && e.inputType !== "insertParagraph") return;
      e.preventDefault();
      // 자판을 먼저 내려 조합하던 글자를 끝맺는다 (보낸 뒤 끝 글자가 다시 적히지 않게)
      el.blur();
      setTimeout(() => latest.current(), 0);
    };
    el.addEventListener("beforeinput", onBefore as EventListener);
    return () => el.removeEventListener("beforeinput", onBefore as EventListener);
  }, []);

  const add = async (files: File[]) => {
    const list = files.filter((f) => f.type.startsWith("image/") || !f.type).slice(0, MAX_PHOTOS - photos.length);
    if (!list.length) { if (files.length) toast.error(photos.length >= MAX_PHOTOS ? `사진은 한 번에 ${MAX_PHOTOS}장까지 붙일 수 있어요` : "사진만 붙일 수 있어요"); return; }
    if (files.length > list.length) toast(`앞의 ${list.length}장만 붙였어요`, { description: `사진은 한 번에 ${MAX_PHOTOS}장까지예요` });
    setReading(true);
    try { const got = await Promise.all(list.map(shrinkPhoto)); setPhotos((p) => [...p, ...got].slice(0, MAX_PHOTOS)); }
    catch (e) { toast.error((e as Error).message); }
    finally { setReading(false); }
  };

  return (
    <div className={cn("rounded-[1.75rem] border border-input bg-background p-1.5 shadow-sm focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20", className)}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void add([...e.dataTransfer.files]); } }}>
      {(photos.length > 0 || reading) && (
        <div className="flex gap-2 px-2 pb-1 pt-1.5">
          {photos.map((p, i) => (
            <div key={i} className="relative">
              <img src={p.thumb} alt={`붙인 사진 ${i + 1}`} className="h-16 w-16 rounded-xl border object-cover" />
              <button type="button" aria-label={`사진 ${i + 1} 빼기`} onClick={() => setPhotos((l) => l.filter((_, k) => k !== i))}
                className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full border bg-background shadow"><X className="h-3.5 w-3.5" /></button>
            </div>
          ))}
          {reading && <span className="grid h-16 w-16 place-items-center rounded-xl border"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></span>}
        </div>
      )}
      <div className="flex items-end gap-1">
        <button type="button" aria-label="사진 붙이기" title="부품·명판·고장 화면 사진 붙이기" disabled={disabled || reading || photos.length >= MAX_PHOTOS} onClick={() => file.current?.click()}
          className={cn(button, "text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40")}><ImagePlus className="h-5 w-5" /></button>
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; void add(l); }} />
        <textarea ref={area} rows={1} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label="물어볼 말" enterKeyHint="send" maxLength={4000}
          className="max-h-[168px] min-h-[44px] min-w-0 flex-1 resize-none bg-transparent px-1 py-2.5 text-base leading-6 outline-none placeholder:text-muted-foreground"
          onPaste={(e) => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); void add(l); } }}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) { e.preventDefault(); send(); } }} />
        {busy && onStop ? (
          <button type="button" aria-label="멈추기" title="멈추기" onClick={onStop} className={cn(button, "bg-foreground text-background")}><Square className="h-4 w-4 fill-current" /></button>
        ) : (
          <button type="button" aria-label="보내기" onClick={send} disabled={!ready} className={cn(button, "bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40")}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowUp className="h-5 w-5" strokeWidth={2.5} />}
          </button>
        )}
      </div>
    </div>
  );
}
