import { useEffect, useLayoutEffect, useState, useRef } from "react";
import { FileText, Loader2, Paperclip, Reply, Send, Smile, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { fileSize, isPhoto, type Draft } from "./chat";

const emojis = ["👍", "👌", "🙏", "👏", "🙌", "💪", "😊", "😂", "😅", "😮", "😢", "🤔", "✅", "📌", "⚠️", "🚜", "🔧", "❤️"];

function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!isPhoto(file.type)) return;
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return url && isPhoto(file.type) ? <img className="size-11 shrink-0 rounded-lg object-cover" src={url} alt="보낼 사진" /> : <FileText className="size-5 shrink-0" />;
}

export function Composer({ draft, quote, pending, onChange, onSend }: {
  draft: Draft; quote?: string; pending: boolean; onChange: (patch: Partial<Draft>) => void; onSend: (draft: Draft, quote?: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [draft.text]);
  useEffect(() => {
    if (!draft.reply) return;
    const id = requestAnimationFrame(() => field.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [draft.reply]);
  const insert = (emoji: string) => {
    const el = field.current;
    const start = el?.selectionStart ?? draft.text.length;
    const end = el?.selectionEnd ?? start;
    onChange({ text: draft.text.slice(0, start) + emoji + draft.text.slice(end) });
    setPicking(false);
    requestAnimationFrame(() => {
      el?.focus({ preventScroll: true });
      el?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };
  const disabled = pending || (!draft.text.trim() && !draft.file) || (!!draft.reply && !quote);
  const submit = () => { if (!disabled) onSend(draft, quote); };
  return <div className="shrink-0 space-y-2 border-t bg-card p-2 sm:p-3">
    {draft.reply && <div className="flex items-center gap-2 rounded-xl bg-primary/5 px-2.5 text-sm">
      <Reply className="size-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 truncate">{quote || "원문을 찾을 수 없어요. 답장을 취소해 주세요."}</span>
      <Button variant="ghost" size="icon" aria-label="답장 취소" disabled={pending} onClick={() => onChange({ reply: undefined })}><X /></Button>
    </div>}
    {draft.file && <div className="flex items-center gap-2 rounded-xl bg-muted p-2">
      <Preview file={draft.file} />
      <span className="min-w-0 flex-1 truncate text-sm">{draft.file.name} · {fileSize(draft.file.size)}</span>
      <Button variant="ghost" size="icon" aria-label="첨부 취소" disabled={pending} onClick={() => onChange({ file: null })}><X /></Button>
    </div>}
    <div className="flex items-end gap-1 sm:gap-2">
      <input type="file" hidden ref={fileInput} onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) onChange({ file });
        e.target.value = "";
      }} />
      <Button variant="ghost" size="icon" className="size-11 shrink-0 rounded-full text-muted-foreground [&_svg]:size-5" disabled={pending} onClick={() => fileInput.current?.click()} aria-label="파일 첨부"><Paperclip /></Button>
      <div className="flex min-w-0 flex-1 items-end rounded-[22px] bg-muted pl-4 focus-within:ring-2 focus-within:ring-primary/40">
        <textarea ref={field} rows={1} aria-label="메시지 입력" placeholder="메시지 입력" value={draft.text} readOnly={pending}
          className="max-h-[min(7rem,22dvh)] min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base leading-6 outline-none placeholder:text-muted-foreground"
          onChange={(e) => onChange({ text: e.target.value })}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!e.repeat) submit(); }
          }}
          onPaste={(e) => {
            const file = e.clipboardData.files[0];
            if (!pending && file && isPhoto(file.type)) { e.preventDefault(); onChange({ file }); }
          }} />
        <Popover open={picking} onOpenChange={setPicking}>
          <PopoverTrigger asChild><Button variant="ghost" size="icon" aria-label="이모지" disabled={pending} className="size-11 shrink-0 rounded-full text-muted-foreground [&_svg]:size-5"><Smile /></Button></PopoverTrigger>
          <PopoverContent align="end" side="top" className="grid w-[17.5rem] grid-cols-6 rounded-2xl p-2" onCloseAutoFocus={(e) => e.preventDefault()}>
            {emojis.map((emoji) => <button className="size-11 rounded-xl text-xl hover:bg-muted" key={emoji} onClick={() => insert(emoji)}>{emoji}</button>)}
          </PopoverContent>
        </Popover>
      </div>
      <Button size="icon" className="size-11 shrink-0 rounded-full [&_svg]:size-5" aria-label="메시지 보내기" disabled={disabled} onClick={submit}>
        {pending ? <Loader2 className="animate-spin" /> : <Send />}
      </Button>
    </div>
  </div>;
}
