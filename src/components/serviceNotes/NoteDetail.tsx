import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { BookOpen, Pencil } from "lucide-react";
import { useLibrary, useSignedPaths } from "@/components/knowledge/knowledgeData";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useUserRole } from "@/hooks/useUserRole";
import { bookLink, pickPicture } from "@/lib/knowledge";
import { noteBlocks, noteViews, spotsOf } from "@/lib/noteText";
import { bookName, docOfBook, noteTitle, type ShownNote } from "@/lib/serviceNotes";
import { cn } from "@/lib/utils";
import { NotePicture, type Lit } from "./NotePicture";
import { NoteText } from "./NoteText";
import { useFixNote, usePageFiles } from "./serviceNoteData";

/** 자료 하나를 펼친 모습: 책 그림(그 자리) → 표로 나눈 글 → 어느 책인지. 선 번호를 누르면 그림의 그 선에 표시가 옮겨 간다 */
export function NoteDetail({ n, className }: { n: ShownNote; className?: string }) {
  const canFix = useUserRole().hasPermission("manage_diagrams");
  const { data: docs } = useLibrary();
  const [editing, setEditing] = useState(false);
  const [wire, setWire] = useState<string | null>(null), [lit, setLit] = useState<Lit>(null);
  const doc = docOfBook(n.book, docs), page = n.page_label ? ` ${n.page_label.replace(/쪽$/, "")}쪽` : "";
  const views = useMemo(() => noteViews(n.views), [n.views]), blocks = useMemo(() => noteBlocks(n.body), [n.body]);
  const files = usePageFiles(doc?.id, views.map((v) => v.p));
  const own = views.flatMap((view) => { const file = files?.get(view.p); return file ? [{ view, file }] : []; });
  const { data: urls } = useSignedPaths(own.flatMap(({ file: f }) => (f.clean_path ? [f.clean_path, f.image_path] : [f.image_path])));
  const box = useRef<HTMLDivElement>(null);
  if (editing) return <NoteEdit n={n} onClose={() => setEditing(false)} />;
  const shown = own.map((s) => s.view);
  const wires = {
    on: wire, can: (no: string) => !!spotsOf(shown, no),
    pick: (no: string) => { const next = wire === no ? null : no; setWire(next); setLit(next ? spotsOf(shown, next) : null);
      // 글을 내려 읽다가 선을 누르면 그림이 화면 밖에 있을 수 있다
      if (next && (box.current?.getBoundingClientRect().bottom ?? 0) < 220) box.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
  };
  return (
    <div className={cn("space-y-3", className)}>
      {doc && own.length > 0 && <div ref={box} className="scroll-mt-20"><NotePicture title={noteTitle(n)} docId={doc.id} lit={lit} onView={() => { setWire(null); setLit(null); }} shots={own.map((s) => ({ ...s, url: urls && pickPicture(s.file, urls), scan: s.file.clean_path ? urls?.get(s.file.image_path) : undefined }))} /></div>}
      <NoteText blocks={blocks} wires={wires} />
      {n.from && <p className="text-xs text-amber-700 dark:text-amber-300">{n.from} 책의 내용이에요. 배치는 거의 같지만 압력·저항·번호 같은 값은 이 기계의 책으로 확인하세요.</p>}
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {doc && n.page_no
          ? <Link to={bookLink(doc.id, n.page_no)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 py-1 font-medium text-primary"><BookOpen className="h-3.5 w-3.5 shrink-0" /> {bookName(n.book)}{page} 보기</Link>
          : <span>{bookName(n.book)}{page}에서 옮겼어요</span>}
        {n.updated_by_name && <span>고친 사람 {n.updated_by_name}</span>}
        {canFix && <button type="button" onClick={() => setEditing(true)} className="inline-flex h-9 items-center gap-1 rounded-lg px-2 hover:bg-muted"><Pencil className="h-3 w-3" /> 고치기</button>}
      </p>
    </div>
  );
}

function NoteEdit({ n, onClose }: { n: ShownNote; onClose: () => void }) {
  const [title, setTitle] = useState(n.title), [body, setBody] = useState(n.body);
  const fix = useFixNote();
  const save = (set: { title?: string; body?: string; hidden_at?: string | null }, done: string, undo?: () => void) => fix.mutate({ id: n.id, ...set }, {
    onSuccess: () => { toast.success(done, undo && { duration: 10_000, action: { label: "되돌리기", onClick: undo } }); onClose(); },
    onError: (e) => toast.error("고치지 못했어요.", { description: e.message }),
  });
  return (
    <div className="space-y-2">
      <Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-label="제목" />
      <Textarea value={body} maxLength={4000} rows={7} onChange={(e) => setBody(e.target.value)} aria-label="내용" />
      <p className="text-xs text-muted-foreground">「※」로 시작하는 줄은 책에 없는, 우리가 덧붙인 말로 보여요.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="h-10" disabled={!title.trim() || fix.isPending || (title === n.title && body === n.body)} onClick={() => save({ title: title.trim(), body }, "고쳤어요")}>저장</Button>
        <Button size="sm" variant="ghost" className="h-10" onClick={onClose}>취소</Button>
        <Button size="sm" variant="ghost" className="ml-auto h-10 text-destructive" disabled={fix.isPending}
          onClick={() => save({ hidden_at: new Date().toISOString() }, "화면에서 뺐어요", () => fix.mutate({ id: n.id, hidden_at: null }))}>화면에서 빼기</Button>
      </div>
    </div>
  );
}
