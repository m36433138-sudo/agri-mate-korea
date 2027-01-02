import { useState } from "react";
import { Copy, Download, Ellipsis, FileText, ImageIcon, Loader2, Reply, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getChatFileUrl, type ChatMessage } from "@/hooks/useMessenger";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { ChatAvatar } from "./ChatAvatar";
import { fileSize, isPhoto, splitQuote, timeOf } from "./chat";

function Attachment({ message: m }: { message: ChatMessage }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState("");
  const image = isPhoto(m.mime_type);
  const open = async () => {
    if (!m.file_path || busy) return;
    setBusy(true);
    try {
      const url = await getChatFileUrl(m.file_path);
      if (!url) throw new Error();
      if (image) setPhoto(url);
      else window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      toast({ title: "파일을 열 수 없어요.", variant: "destructive" });
    } finally { setBusy(false); }
  };
  return <>
    <button className={cn("flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-current/20 p-2 text-left", m.content && "mt-2")} disabled={busy} onClick={open}>
      {image ? <ImageIcon className="size-5 shrink-0" /> : <FileText className="size-5 shrink-0" />}
      <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{m.file_name || "첨부파일"}</span>
        <span className="block text-xs opacity-80">{image ? "사진 보기" : "파일 열기"} {fileSize(m.file_size)}</span>
      </span>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4 shrink-0" />}
    </button>
    <Dialog open={!!photo} onOpenChange={(open) => { if (!open) setPhoto(""); }}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-3xl rounded-2xl p-4">
        <DialogHeader><DialogTitle className="truncate pr-8 text-left text-base">{m.file_name || "사진"}</DialogTitle></DialogHeader>
        {photo && <img src={photo} alt={m.file_name || "첨부 사진"} className="mx-auto max-h-[65dvh] rounded-xl object-contain" />}
        <a href={photo} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 py-2 text-sm font-semibold text-primary"><Download className="size-4" />원본 열기</a>
      </DialogContent>
    </Dialog>
  </>;
}

export function MessageBubble({ message: m, name, mine, grouped, highlighted, onReply, onDelete, pending }: {
  message: ChatMessage; name: string; mine: boolean; grouped: boolean; highlighted: boolean;
  onReply: () => void; onDelete: () => void; pending: boolean;
}) {
  const { toast } = useToast();
  const { quote, body } = splitQuote(m.content);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(m.content ?? "");
      toast({ title: "메시지를 복사했어요." });
    } catch { toast({ title: "복사할 수 없어요. 글을 길게 눌러 복사해 주세요." }); }
  };
  return <div id={"message-" + m.id} className={cn("group flex min-w-0 items-start gap-2 rounded-xl", mine && "flex-row-reverse", grouped ? "mt-1" : "mt-3")}>
    {!mine && (grouped ? <span className="w-8 shrink-0" /> : <ChatAvatar name={name} small />)}
    <div className={cn("flex min-w-0 max-w-[calc(100%-2.5rem)] flex-col", mine ? "items-end" : "items-start")}>
      {!mine && !grouped && <span className="mb-1.5 px-0.5 text-[13px] font-semibold">{name}</span>}
      <div className={cn("flex max-w-full min-w-0 items-center", mine && "flex-row-reverse")}>
        <div className={cn("min-w-0 max-w-[32rem] select-text [word-break:keep-all] whitespace-pre-wrap rounded-[18px] px-3.5 py-2.5 text-[15px] leading-[1.55] shadow-sm [overflow-wrap:anywhere]",
          mine ? "rounded-tr-md bg-primary text-primary-foreground" : "rounded-tl-md border bg-card",
          highlighted && "ring-2 ring-amber-500 ring-offset-2 ring-offset-background")}>
          {quote && <span className="mb-2 block border-l-2 border-current pl-2 text-[13px] opacity-85">{quote}</span>}
          {body}
          {m.file_path && <Attachment message={m} />}
        </div>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label="메시지 더 보기">
            <Ellipsis className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align={mine ? "end" : "start"} className="w-40 rounded-xl p-1.5">
            <DropdownMenuItem className="min-h-11 gap-2" disabled={pending} onSelect={onReply}><Reply className="size-4" />답장</DropdownMenuItem>
            {m.content && <DropdownMenuItem className="min-h-11 gap-2" onSelect={copy}><Copy className="size-4" />복사</DropdownMenuItem>}
            {mine && <DropdownMenuItem className="min-h-11 gap-2 text-destructive focus:text-destructive" onSelect={onDelete}><Trash2 className="size-4" />삭제</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <time dateTime={m.created_at} className="mt-1 px-1 text-[11px] tabular-nums text-muted-foreground">{timeOf(m.created_at)}</time>
    </div>
  </div>;
}
