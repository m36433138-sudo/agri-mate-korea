import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, FileImage } from "lucide-react";
import { useLibrary } from "@/components/knowledge/knowledgeData";
import { FilterChips, FilterPick, SearchField, ShowMore } from "@/components/page/PageParts";
import { Skeleton } from "@/components/ui/skeleton";
import type { Diagram } from "@/hooks/useDiagrams";
import { useUserRole } from "@/hooks/useUserRole";
import { figLabel, sheetName } from "@/lib/diagramBook";
import { bookLink } from "@/lib/knowledge";
import { NOTE_BOOKS, booksWith, docOfBook, findNotes, kindCounts, modelsIn, type NoteKind, type ServiceNote, type ShownNote } from "@/lib/serviceNotes";
import { areasOfNotes, inArea, sheetIndex, sheetsOfNote } from "@/lib/servicePlaces";
import { PartButtons } from "./CodeParts";
import { NoteRow } from "./ServiceNotes";
import { useBookNotes } from "./serviceNoteData";

const STEP = 30, SHEETS = 4;
/** 이 탭은 배선을 보러 오는 곳이라 배선 · 유압이 먼저 */
const ORDER: NoteKind[] = ["배선", "유압", "점검", "주의", "조임", "분해"];
type Props = { book: string; onBook: (book: string) => void; diagrams: readonly Diagram[]; onOpen: (d: Diagram, code?: string) => void };

/**
 * 「배선·정비」 탭: 모델을 고르면 정비 책에서 옮긴 배선·유압·점검값을 한곳에서 찾는다.
 * 선 색, 선 번호, 부품 이름으로 찾고 부위로 좁힌다. 펼친 자료에서 그 자리의 부품 도면으로 바로 간다.
 */
export default function NoteBoard({ book, onBook, diagrams, onOpen }: Props) {
  return (
    <div className="space-y-3">
      <FilterChips wrap label="기종" value={book} onChange={onBook} options={Object.entries(NOTE_BOOKS).filter(([, b]) => !b.of).map(([value, b]) => ({ value, label: b.models }))} />
      <BookNotes key={book} book={book} diagrams={diagrams} onOpen={onOpen} />
    </div>
  );
}

function BookNotes({ book, diagrams, onOpen }: Omit<Props, "onBook">) {
  const { notes, isLoading, isError } = useBookNotes(book);
  const [kind, setKind] = useState<NoteKind | "전체">("배선");
  const [area, setArea] = useState("전체"), [find, setFind] = useState("");
  const [open, setOpen] = useState<string | null>(null), [shown, setShown] = useState(STEP);
  const reset = () => { setOpen(null); setShown(STEP); };
  const areas = useMemo(() => areasOfNotes(book, notes), [book, notes]);
  const here = useMemo(() => {
    const own = area === "전체" ? notes : notes.filter((n) => inArea(book, n, area));
    return find.trim() ? findNotes(own, find) : own.map((note) => ({ note, line: null }));
  }, [notes, book, area, find]);
  const counts = kindCounts(here.map((x) => x.note)).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const list = kind === "전체" ? here : here.filter((x) => x.note.kind === kind);
  // 도면 찾기는 자료를 처음 펼칠 때 한 번만 센다 (도면이 수백 장)
  const opened = !!open;
  const index = useMemo(() => {
    const models = new Set(notes.flatMap((n) => n.models));
    return opened ? sheetIndex(diagrams.filter((d) => d.kind === "diagram" && modelsIn(d.model_name).some((m) => models.has(m)))) : null;
  }, [opened, notes, diagrams]);
  if (isLoading) return <div className="space-y-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>;
  if (isError) return <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">정비 자료를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>;
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-[1fr_14rem]">
        <SearchField value={find} onChange={(v) => { setFind(v); reset(); }} placeholder="선 색 · 선 번호 · 이름 (예: 빨강/흰)" />
        <FilterPick many label="부위" value={area} onChange={(v) => { setArea(v); reset(); }}
          options={[{ value: "전체", label: "모든 부위" }, ...areas.map(({ area: a, n }) => ({ value: a.key, label: `${a.name} ${n}` }))]} />
      </div>
      <FilterChips<NoteKind | "전체"> label="갈래" value={kind} onChange={(v) => { setKind(v); reset(); }}
        options={[{ value: "전체", label: "전체", count: here.length }, ...ORDER.filter((k) => k === kind || counts.some((c) => c.kind === k)).map((k) => ({ value: k, label: k, count: counts.find((c) => c.kind === k)?.n ?? 0 }))]} />
      {list.length ? (
        <ul className="divide-y rounded-xl border bg-card">
          {list.slice(0, shown).map(({ note, line }) => (
            <NoteRow key={note.id} n={asShown(note)} line={line} find={find} plain={kind !== "전체"} open={open === note.id} onToggle={() => setOpen(open === note.id ? null : note.id)}>
              <SheetLinks sheets={index ? sheetsOfNote(note, index) : []} codes={note.part_codes} onOpen={onOpen} />
              {note.part_codes.length > 0 && <PartButtons codes={note.part_codes} className="border-t bg-muted/30 px-3 py-3" />}
            </NoteRow>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border p-8 text-center text-sm text-muted-foreground">
          {find.trim() ? "찾은 자료가 없어요. 선 색은 「빨강/흰」처럼 바탕색부터 적어 보세요." : `이 부위에는 「${kind}」 자료가 없어요.`}
          {here.length > 0 && <button type="button" onClick={() => { setKind("전체"); reset(); }} className="mx-auto mt-3 block h-10 rounded-xl border bg-card px-4 font-medium text-primary">다른 갈래에서 {here.length}개 보기</button>}
        </div>
      )}
      <ShowMore shown={shown} total={list.length} onMore={() => setShown((n) => n + STEP)} />
      <BookLine book={book} />
    </>
  );
}
const asShown = (n: ServiceNote): ShownNote => ({ ...n, why: "unit", code: null, from: null });

/** 이 자료의 자리가 그려진 부품 도면들 */
function SheetLinks({ sheets, codes, onOpen }: { sheets: Diagram[]; codes: string[]; onOpen: Props["onOpen"] }) {
  // 같은 그림이 여러 쪽(계속)이면 첫 쪽만
  const list = [...new Map(sheets.map((d) => [`${d.model_name}|${figLabel(d.title, d.model_name).no ?? d.id}`, d] as const).reverse()).values()].reverse();
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3 pb-3" aria-label="부품 도면">
      {list.slice(0, all ? undefined : SHEETS).map((d) => (
        <button key={d.id} type="button" onClick={() => onOpen(d, codes.length === 1 ? codes[0] : undefined)} className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-left text-[13px] font-medium text-primary hover:bg-muted/50">
          <FileImage className="h-4 w-4 shrink-0" /> <span className="min-w-0 truncate">{figLabel(d.title, d.model_name).no && `Fig.${figLabel(d.title, d.model_name).no} `}{sheetName(d)}</span>
        </button>
      ))}
      {!all && list.length > SHEETS && <button type="button" onClick={() => setAll(true)} className="min-h-9 px-2 text-[13px] text-muted-foreground hover:text-foreground">도면 {list.length - SHEETS}장 더</button>}
    </div>
  );
}

/** 어느 책에서 옮겼는지. 책이 지식베이스에 있으면 원래 회로도 쪽을 볼 수 있다 */
function BookLine({ book }: { book: string }) {
  const { data: docs } = useLibrary(), canUpload = useUserRole().hasPermission("manage_knowledge");
  const books = booksWith(book), have = books.flatMap((b) => docOfBook(b, docs) ?? []);
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      얀마 {books.map((b) => `「${NOTE_BOOKS[b].name}」`).join(" · ")}의 배선도 · 회로도 · 점검표를 글로 옮긴 거예요. 색은 「바탕/줄」 차례예요.{" "}
      {have.map((doc) => <Link key={doc.id} to={bookLink(doc.id, 1)} className="mr-2 inline-flex items-center gap-1 font-medium text-primary"><BookOpen className="h-3.5 w-3.5" /> {have.length > 1 ? doc.title : "책"} 열기</Link>)}
      {!have.length && canUpload && docs && <>회로도 그림까지 보려면 이 책 PDF를 <Link to="/knowledge" className="font-medium text-primary underline-offset-2 hover:underline">지식베이스</Link>에 올려 주세요. 자료마다 「책 보기」 단추가 생겨요.</>}
    </p>
  );
}
