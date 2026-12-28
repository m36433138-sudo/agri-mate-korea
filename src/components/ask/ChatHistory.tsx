import { useDeferredValue, useState } from "react";
import { MessageSquareText, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchField } from "@/components/page/PageParts";
import { deleteChat, renameChat, useAskHistory } from "@/components/ask/useAskHistory";
import { historyGroups, type ChatRow } from "@/lib/ask";
import { chatDeleted, chatRenamed } from "@/lib/askStore";
import { cn } from "@/lib/utils";

/** 찾은 글 한 줄: 근거 번호와 표·굵게 표시를 뺀다 */
const snippet = (t: string) => t.replace(/\[자료[^\]]*\]?|\*\*|\|?(?:\s*:?-{3,}:?\s*\|)+|\|/g, " ").replace(/\s+/g, " ").trim();

/** 내 지난 대화: 날짜별 목록, 찾기, 이름 바꾸기, 지우기 */
export function ChatHistory({ active, onOpen, onDeleted }: { active: string | null; onOpen: (id: string) => void; onDeleted: (id: string) => void }) {
  const [q, setQ] = useState(""), find = useDeferredValue(q.trim());
  const { data, isLoading, error, hasNextPage, fetchNextPage, isFetchingNextPage } = useAskHistory(find);
  const [rename, setRename] = useState<ChatRow | null>(null), [remove, setRemove] = useState<ChatRow | null>(null);
  const rows = data?.pages.flat() ?? [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-3 pb-2"><SearchField value={q} onChange={setQ} placeholder="지난 대화에서 찾기" /></div>
      <nav aria-label="지난 대화" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {error ? <p className="px-2 py-6 text-center text-sm text-muted-foreground">지난 대화를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>
          : isLoading ? <div className="space-y-2 px-1">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>
          : !rows.length ? <p className="px-2 py-6 text-center text-sm text-muted-foreground">{find ? `「${find}」 이 들어 있는 대화가 없어요.` : "아직 물어본 것이 없어요."}</p>
          : historyGroups(rows).map((g) => (
            <section key={g.label} aria-label={g.label} className="mb-2">
              <h3 className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">{g.label}</h3>
              {g.rows.map((c) => (
                <div key={c.id} className={cn("flex items-center rounded-xl", active === c.id ? "bg-primary/10" : "hover:bg-muted")}>
                  <button type="button" onClick={() => onOpen(c.id)} aria-current={active === c.id || undefined} className="min-h-12 min-w-0 flex-1 px-2.5 py-1.5 text-left">
                    <span className={cn("block truncate text-sm font-medium", active === c.id && "text-primary")}>{c.title}</span>
                    {find && c.snippet && c.snippet !== c.title && <span className="block truncate text-xs text-muted-foreground">{snippet(c.snippet)}</span>}
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-xl text-muted-foreground" aria-label={`「${c.title}」 더 보기`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem className="min-h-10" onSelect={() => setRename(c)}><Pencil className="mr-2 h-4 w-4 text-muted-foreground" />이름 바꾸기</DropdownMenuItem>
                      <DropdownMenuItem className="min-h-10 text-destructive focus:text-destructive" onSelect={() => setRemove(c)}><Trash2 className="mr-2 h-4 w-4" />지우기</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              ))}
            </section>
          ))}
        {hasNextPage && <Button variant="outline" className="mt-1 h-11 w-full rounded-xl" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>더 보기</Button>}
      </nav>
      <p className="flex items-start gap-1.5 border-t px-4 py-2.5 text-xs text-muted-foreground"><MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0" />물어본 말과 답은 관리자도 볼 수 있어요. 지우면 관리자에게도 안 보여요.</p>
      {rename && <RenameDialog chat={rename} onClose={() => setRename(null)} />}
      <AlertDialog open={!!remove} onOpenChange={(v) => { if (!v) setRemove(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이 대화를 지울까요?</AlertDialogTitle>
            <AlertDialogDescription>「{remove?.title}」 대화의 질문과 답이 모두 지워지고 되돌릴 수 없어요. 전산 자료는 그대로예요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>그대로 두기</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { const c = remove!; void deleteChat(c.id).then(() => { chatDeleted(c.id); onDeleted(c.id); toast.success("대화를 지웠어요"); }).catch((e) => toast.error((e as Error).message)); }}>지우기</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function RenameDialog({ chat, onClose }: { chat: ChatRow; onClose: () => void }) {
  const [title, setTitle] = useState(chat.title), [saving, setSaving] = useState(false);
  const save = async () => {
    const t = title.trim();
    if (!t || saving) return;
    setSaving(true);
    try { await renameChat(chat.id, t); chatRenamed(chat.id, t); onClose(); } catch (e) { toast.error((e as Error).message); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogTitle>대화 이름 바꾸기</DialogTitle>
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-4">
          <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} aria-label="대화 이름" className="h-12 text-base" autoFocus />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>취소</Button>
            <Button type="submit" className="h-11" disabled={!title.trim() || saving}>{saving ? "바꾸는 중…" : "이름 바꾸기"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
