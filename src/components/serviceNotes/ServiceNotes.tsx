import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { BookOpen, ChevronDown, ClipboardList, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLibrary } from "@/components/knowledge/knowledgeData";
import { SearchField } from "@/components/page/PageParts";
import { useUserRole } from "@/hooks/useUserRole";
import { bookLink } from "@/lib/knowledge";
import { NOTE_BOOKS, bodyLines, bookName, docOfBook, findNotes, kindCounts, splitHits, notesFor, noteTitle, type NoteKind, type NoteSpot, type ShownNote } from "@/lib/serviceNotes";
import { cn } from "@/lib/utils";
import { useFixNote, useServiceNotes } from "./serviceNoteData";

const TONE: Record<NoteKind, string> = {
  주의: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  점검: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  유압: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  배선: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  조임: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  분해: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
};
const NOTHING: string[] = [];
/** 이보다 많으면 찾기 칸이 나온다 (배선 도면에는 수십 개가 붙는다) */
const MANY = 10;

type Props = NoteSpot & {
  /** 도면의 번호 (부품번호 → 그림 속 번호) */
  calloutOf?: ReadonlyMap<string, string>;
  title?: string;
  /** 처음에 보여 줄 줄 수 */
  first?: number;
  className?: string;
};

/**
 * 정비 자료: 이 도면·이 부품에서 배선, 유압, 주의할 점, 정상값을 바로 본다. 제목을 누르면 펼쳐진다.
 * 가까운 것(그 부품번호 → 부품 이름 → 그 도면 자리 → 그 부위)부터 나오고, 없으면 아무것도 그리지 않는다.
 * 많으면 선 색이나 선 번호로 찾는다.
 */
export default function ServiceNotes({ places = NOTHING, codes = NOTHING, models = NOTHING, name, calloutOf, title = "정비 자료", first = 5, className }: Props) {
  const { notes } = useServiceNotes(places, codes);
  const all = useMemo(() => notesFor(notes, { places, codes, models, name }), [notes, places, codes, models, name]);
  const kinds = kindCounts(all);
  const [kind, setKind] = useState<NoteKind | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [find, setFind] = useState("");
  if (!all.length) return null;
  const on = kinds.some((k) => k.kind === kind) ? kind : null;
  const picked = on ? all.filter((n) => n.kind === on) : all, finding = all.length >= MANY && !!find.trim();
  const list = finding ? findNotes(picked, find) : picked.map((note) => ({ note, line: null })), max = finding ? MANY : first;
  const shown = more ? list : list.slice(0, max);
  return (
    <section data-service-notes className={cn("scroll-mt-20 rounded-xl border bg-card", className)} aria-label={title}>
      <h3 className="flex flex-wrap items-center gap-x-2 px-3 pt-2.5 text-sm font-semibold">
        <ClipboardList className="h-4 w-4 text-primary" /> {title} {all.length}개
        <span className="text-xs font-normal text-muted-foreground">누르면 펼쳐져요</span>
      </h3>
      {all.length > first && kinds.length > 1 && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-2" role="group" aria-label="갈래">
          {kinds.map((k) => (
            <button key={k.kind} type="button" aria-pressed={on === k.kind} onClick={() => { setKind(on === k.kind ? null : k.kind); setMore(false); }}
              className={cn("h-9 rounded-full border px-3 text-[13px]", on === k.kind ? "border-primary bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:text-foreground")}>
              {k.kind}<span className="ml-1 text-xs tabular-nums opacity-70">{k.n}</span>
            </button>
          ))}
        </div>
      )}
      {all.length >= MANY && <SearchField className="mx-3 mt-2" value={find} onChange={(v) => { setFind(v); setMore(false); }} placeholder="선 색 · 선 번호 · 이름 (예: 빨강/흰)" />}
      {finding && !list.length && <p className="px-3 py-4 text-center text-sm text-muted-foreground">찾은 자료가 없어요. 선 색은 「빨강/흰」처럼 바탕색부터 적어 보세요.</p>}
      <ul className="mt-1 divide-y">
        {shown.map(({ note: n, line }) => <NoteRow key={n.id} n={n} line={line} find={find} no={n.code ? calloutOf?.get(n.code) : undefined} open={open === n.id} onToggle={() => setOpen(open === n.id ? null : n.id)} />)}
      </ul>
      {list.length > max && (
        <button type="button" className="h-11 w-full border-t text-sm font-medium text-primary" onClick={() => setMore((v) => !v)}>{more ? "접기" : `${list.length - max}개 더 보기`}</button>
      )}
    </section>
  );
}

/** 도면 위쪽의 「정비 자료 N개」: 누르면 그림 아래 자료로 내려간다 */
export function NotesJump({ places = NOTHING, codes = NOTHING, models = NOTHING }: NoteSpot) {
  const { notes } = useServiceNotes(places, codes);
  const n = useMemo(() => notesFor(notes, { places, codes, models }).length, [notes, places, codes, models]);
  if (!n) return null;
  return (
    <Button variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={(e) => (e.currentTarget.closest("[data-diagram]") ?? document).querySelector("[data-service-notes]")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
      <ClipboardList className="h-4 w-4" /> 정비 자료 {n}
    </Button>
  );
}

type RowProps = { n: ShownNote; /** 찾은 말이 있는 줄 */ line: string | null; find: string; no?: string; open: boolean; onToggle: () => void; /** 한 갈래만 보고 있어 갈래 이름표가 필요 없을 때 */ plain?: boolean; /** 펼쳤을 때 글 아래에 더 보일 것 */ children?: ReactNode };
export function NoteRow({ n, line, find, no, open, onToggle, plain, children }: RowProps) {
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-[2.75rem] w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/50">
        {!plain && <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold", TONE[n.kind])}>{n.kind}</span>}
        <span className="min-w-0 flex-1 text-sm font-medium leading-snug [overflow-wrap:anywhere]">
          {no && <span className="mr-1 tabular-nums text-primary">{no}번</span>}{noteTitle(n)}
          {n.from && <span className="ml-1.5 whitespace-nowrap text-[11px] font-normal text-muted-foreground">{n.from} 책 기준</span>}
          {line && !open && <span className="mt-0.5 block text-[13px] font-normal text-muted-foreground">{splitHits(line, find).map((w, i) => w.hit ? <b key={i} className="font-semibold text-foreground">{w.text}</b> : w.text)}</span>}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <><NoteBody n={n} />{children}</>}
    </li>
  );
}

function NoteBody({ n }: { n: ShownNote }) {
  const canFix = useUserRole().hasPermission("manage_diagrams");
  const { data: docs } = useLibrary();
  const [editing, setEditing] = useState(false);
  const doc = docOfBook(n.book, docs), page = n.page_label ? ` ${n.page_label.replace(/쪽$/, "")}쪽` : "", lines = bodyLines(n.body);
  if (editing) return <NoteEdit n={n} onClose={() => setEditing(false)} />;
  return (
    <div className="space-y-1.5 px-3 pb-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
      {lines.map((l, i) => l.ours
        ? <p key={i} className="rounded-lg bg-muted px-2.5 py-1.5 text-[13px]"><b className="font-semibold">덧붙임</b> {l.text}</p>
        : <p key={i} className={cn(l.text.startsWith("·") && "pl-3 -indent-2.5")}>{l.text}</p>)}
      {n.from && <p className="text-xs text-amber-700 dark:text-amber-300">{n.from} 책의 내용이에요. 배치는 거의 같지만 압력·저항·번호 같은 값은 이 기계의 책으로 확인하세요.</p>}
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {doc && n.page_no
          ? <Link to={bookLink(doc.id, n.page_no)} className="inline-flex h-8 items-center gap-1 rounded-lg border px-2 font-medium text-primary"><BookOpen className="h-3.5 w-3.5" /> {NOTE_BOOKS[n.book].name}{page} 보기</Link>
          : <span>{bookName(n.book)}{page}에서 옮겼어요</span>}
        {n.updated_by_name && <span>고친 사람 {n.updated_by_name}</span>}
        {canFix && <button type="button" onClick={() => setEditing(true)} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 hover:bg-muted"><Pencil className="h-3 w-3" /> 고치기</button>}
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
    <div className="space-y-2 px-3 pb-3">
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
