import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { BookOpen, ChevronLeft, ChevronRight, List } from "lucide-react";
import { useLibrary, useSignedPaths } from "@/components/knowledge/knowledgeData";
import { PictureBoard } from "@/components/model3d/PictureBoard";
import { RelatedSheets, type RelatedSheet } from "@/components/model3d/RelatedSheets";
import { FilterChips, SearchField, ShowMore } from "@/components/page/PageParts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { Diagram } from "@/hooks/useDiagrams";
import { useUserRole } from "@/hooks/useUserRole";
import { figLabel, sheetName } from "@/lib/diagramBook";
import { bookLink } from "@/lib/knowledge";
import { notePeek, noteViews } from "@/lib/noteText";
import { areaPicture } from "@/lib/partPictures";
import { NOTE_BOOKS, booksWith, docOfBook, findNotes, kindCounts, modelsIn, noteTitle, type NoteKind, type ServiceNote, type ShownNote } from "@/lib/serviceNotes";
import { areasOfNotes, boardMachine, byUnit, inArea, sheetIndex, sheetsOfNote } from "@/lib/servicePlaces";
import { cn } from "@/lib/utils";
import { PartButtons } from "./CodeParts";
import { NoteDetail } from "./NoteDetail";
import { PageCrop } from "./NotePicture";
import { Bits } from "./NoteText";
import { FoundLine, KindTag } from "./ServiceNotes";
import { useBookNotes, useFilledBooks, usePageFiles } from "./serviceNoteData";

const STEP = 40;
/** 이 탭은 배선을 보러 오는 곳이라 배선 · 유압이 먼저 */
const ORDER: NoteKind[] = ["배선", "유압", "점검", "주의", "조임", "분해"];
type Props = { book: string; onBook: (book: string) => void; diagrams: readonly Diagram[]; onOpen: (d: Diagram, code?: string) => void };

/** 목록과 내용을 나란히 놓을 만큼 넓은지 */
const WIDE = "(min-width: 1024px)";
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const m = window.matchMedia(WIDE), on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

/**
 * 「배선·정비」 탭: 모델 → 부위 그림 → 자료 → 책의 회로도와 표로 나눈 글.
 * 찾기(선 색, 선 번호, 이름)는 부위를 고르지 않아도 책 전체에서 찾는다. 넓은 화면은 목록 옆에 내용이, 휴대폰은 화면 가득 열린다.
 * 고른 부위(?na=)와 연 자료(?n=)는 주소에 남아 뒤로가기가 한 단계씩 올라가고, 도면을 보고 돌아와도 보던 자료 그대로다.
 */
export default function NoteBoard({ book, onBook, diagrams, onOpen }: Props) {
  const [, setParams] = useSearchParams();
  const change = (b: string) => {
    setParams((q) => { const next = new URLSearchParams(q); next.delete("na"); next.delete("n"); return next; }, { replace: true });
    onBook(b);
  };
  const { data: filled } = useFilledBooks();
  return (
    <div className="space-y-3">
      <FilterChips wrap label="기종" value={book} onChange={change} options={Object.entries(NOTE_BOOKS).filter(([key, b]) => !b.of && (filled ? filled.has(key) : key !== "yt470") || key === book).map(([value, b]) => ({ value, label: b.models }))} />
      <BookNotes key={book} book={book} diagrams={diagrams} onOpen={onOpen} />
    </div>
  );
}

function BookNotes({ book, diagrams, onOpen }: Omit<Props, "onBook">) {
  const { notes, isLoading, isError } = useBookNotes(book);
  const [params, setParams] = useSearchParams(), wide = useWide(), navigate = useNavigate();
  /** 목록에서 연 자료면 닫을 때 뒤로 한 번 (뒤로가기를 두 번 눌러야 하는 일이 없게) */
  const fromList = !!(useLocation().state as { list?: boolean } | null)?.list;
  const [find, setFind] = useState(""), [kind, setKind] = useState<NoteKind | "전체">("전체"), [shown, setShown] = useState(STEP);
  const areas = useMemo(() => areasOfNotes(book, notes), [book, notes]);
  const area = areas.find((a) => a.area.key === params.get("na"))?.area ?? null, looking = !!find.trim();
  const go = (set: { na?: string | null; n?: string | null }, replace = false, list = false) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(set)) if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace, state: { direct: false, list } });
  };
  const reset = () => setShown(STEP);
  // 부위를 바꾸면 갈래는 처음부터
  const areaKey = area?.key ?? null, top = useRef<HTMLDivElement>(null), lastArea = useRef(areaKey);
  useEffect(() => {
    if (lastArea.current === areaKey) return;
    lastArea.current = areaKey;
    setKind("전체"); reset();
    if (top.current && top.current.getBoundingClientRect().top < 60) top.current.scrollIntoView({ block: "start" });
  }, [areaKey]);

  const here = useMemo(() => {
    const own = area && !looking ? notes.filter((n) => inArea(book, n, area.key)) : notes;
    return looking ? findNotes(own, find) : own.map((note) => ({ note, line: null }));
  }, [notes, book, area, looking, find]);
  const kinds = kindCounts(here.map((x) => x.note)).map((k) => k.kind).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const on = kind !== "전체" && kinds.includes(kind) ? kind : "전체";
  /** 보이는 차례 그대로의 자료: 부위 안에서는 묶음(퓨즈, 릴레이 …)마다 모아서, 찾을 때는 잘 맞는 것부터 */
  const groups = useMemo(() => {
    const list = on === "전체" ? here : here.filter((x) => x.note.kind === on);
    if (looking || !area) return [{ name: null as string | null, list }];
    const rank = (x: { note: ServiceNote }) => ORDER.indexOf(x.note.kind) * 1e6 + x.note.sort;
    return byUnit(book, area.key, list, (x) => x.note.places).map((g) => ({ name: g.name as string | null, list: [...g.items].sort((a, b) => rank(a) - rank(b)) }));
  }, [here, on, looking, area, book]);
  const list = useMemo(() => groups.flatMap((g) => g.list), [groups]);
  const board = !area && !looking;

  const asked = params.get("n"), sheetOpen = !!params.get("d");
  const picked = asked ? notes.find((n) => n.id === asked) ?? null : null;
  const current = picked ?? (wide && !board ? list[0]?.note ?? null : null);
  const index = useSheetIndex(!!current, notes, diagrams);
  const thumbs = usePageThumbs(book, board ? [] : list.slice(0, shown).map((x) => x.note));

  if (isLoading) return <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="aspect-[4/3.6] rounded-xl" />)}</div>;
  if (isError) return <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">정비 자료를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>;

  const machine = boardMachine(book), at = current ? list.findIndex((x) => x.note.id === current.id) : -1;
  const step = (by: number) => { const n = list[at + by]?.note; return at >= 0 && n ? () => go({ n: n.id }, true, fromList) : undefined; };
  const detail = current && (
    <>
      <NoteDetail key={current.id} n={asShown(current)} />
      <Sheets sheets={index ? sheetsOfNote(current, index) : []} codes={current.part_codes} onOpen={onOpen} />
      {current.part_codes.length > 0 && <PartButtons key={`p-${current.id}`} codes={current.part_codes} className="border-t pt-3" />}
    </>
  );
  let left = shown;
  return (
    <>
      <SearchField value={find} onChange={(v) => { setFind(v); reset(); }} placeholder="선 색 · 선 번호 · 이름 (예: 빨강/흰)" />
      <div ref={top} className="scroll-mt-20 space-y-3">
        {board ? (
          <section aria-label="부위로 찾기" className="space-y-2">
            <h2 className="text-sm font-semibold">어디를 고치세요?</h2>
            <PictureBoard label="부위" className="sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7" onPick={(k) => go({ na: k, n: null })}
              items={areas.map(({ area: a }) => ({ key: a.key, name: a.name, hint: a.hint, picture: areaPicture(machine.file, a.key) }))} />
          </section>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
              {!looking && area && (
                <nav aria-label="보는 부위" className="-ml-1.5 mr-2 flex min-w-0 items-center">
                  <button type="button" onClick={() => go({ na: null, n: null })} className="flex h-9 items-center gap-0.5 rounded px-1.5 text-sm font-medium text-primary"><ChevronLeft className="h-4 w-4" /> 부위</button>
                  <h2 className="truncate px-1 text-base font-semibold">{area.name}</h2>
                </nav>
              )}
              {kinds.length > 1 && <FilterChips<NoteKind | "전체"> label="갈래" value={on} onChange={(v) => { setKind(v); reset(); }} options={[{ value: "전체", label: "전체" }, ...kinds.map((k) => ({ value: k, label: k }))]} />}
            </div>
            {list.length ? (
              <div className="lg:grid lg:grid-cols-[minmax(19rem,24rem)_minmax(0,1fr)] lg:items-start lg:gap-4">
                <div className="min-w-0 space-y-3 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:pr-1">
                  {groups.map((g) => {
                    const rows = g.list.slice(0, Math.max(0, left));
                    left -= g.list.length;
                    return rows.length > 0 && (
                      <section key={g.name ?? "all"} aria-label={g.name ?? "찾은 자료"}>
                        {g.name && <h3 className="mb-1 px-1 text-[13px] font-semibold text-muted-foreground">{g.name}</h3>}
                        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                          {rows.map(({ note, line }) => (
                            <Row key={note.id} n={note} line={line} find={find} tag={on === "전체"} thumb={thumbs(note)} on={wide && current?.id === note.id} onOpen={() => go({ n: note.id }, wide, !wide)} />
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                  <ShowMore shown={shown} total={list.length} onMore={() => setShown((n) => n + STEP)} />
                </div>
                {wide && current && (
                  <article aria-label={noteTitle(current)} className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
                    <header className="flex items-start gap-2"><KindTag kind={current.kind} className="mt-1" /><h3 className="min-w-0 flex-1 text-lg font-semibold leading-snug">{noteTitle(current)}</h3></header>
                    {detail}
                  </article>
                )}
              </div>
            ) : <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">찾은 자료가 없어요. 선 색은 「빨강/흰」처럼 바탕색부터 적어 보세요.</p>}
          </>
        )}
      </div>
      <BookLine book={book} />
      {!wide && picked && !sheetOpen && (
        <NoteDialog n={picked} onClose={() => (fromList ? navigate(-1) : go({ n: null }, true))} prev={step(-1)} next={step(1)}>{detail}</NoteDialog>
      )}
    </>
  );
}
const asShown = (n: ServiceNote): ShownNote => ({ ...n, why: "unit", code: null, from: null });

type Thumb = { view: ReturnType<typeof noteViews>[number]; file: NonNullable<ReturnType<typeof usePageFiles>> extends Map<number, infer F> ? F : never; url: string | undefined } | null;
function Row({ n, line, find, tag, thumb, on, onOpen }: { n: ServiceNote; line: string | null; find: string; tag: boolean; thumb: Thumb; on: boolean; onOpen: () => void }) {
  const peek = useMemo(() => notePeek(n.body), [n.body]);
  return (
    <li>
      <button type="button" aria-pressed={on} onClick={onOpen} className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50", on && "bg-primary/10 hover:bg-primary/10")}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{tag && <KindTag kind={n.kind} className="mr-1.5 align-[1px]" />}{noteTitle(n)}</span>
          {line ? <FoundLine line={line} find={find} /> : <span className="mt-0.5 line-clamp-1 text-[13px] text-muted-foreground"><Bits bits={peek} flat /></span>}
        </span>
        {thumb && <span className="h-14 w-[4.75rem] shrink-0 overflow-hidden rounded-lg border bg-white"><PageCrop shot={thumb} fit /></span>}
      </button>
    </li>
  );
}

/** 휴대폰: 자료 하나를 화면 가득. 아래 단추로 앞뒤 자료로 넘긴다 */
function NoteDialog({ n, onClose, prev, next, children }: { n: ServiceNote; onClose: () => void; prev?: () => void; next?: () => void; children: React.ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [n.id]);
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent hideClose onOpenAutoFocus={(e) => e.preventDefault()} className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden p-0 pb-[var(--sab)] pt-[var(--sat)] sm:rounded-none">
        <header className="flex items-start gap-1 border-b py-1.5 pl-1 pr-3">
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-full" aria-label="목록으로" onClick={onClose}><ChevronLeft className="h-6 w-6" /></Button>
          <div className="min-w-0 flex-1 py-1.5">
            <DialogTitle className="text-base leading-snug [overflow-wrap:anywhere]"><KindTag kind={n.kind} className="mr-1.5 align-[2px]" />{noteTitle(n)}</DialogTitle>
            <DialogDescription className="sr-only">정비 자료</DialogDescription>
          </div>
        </header>
        <div ref={body} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">{children}</div>
        <footer className="grid grid-cols-[1fr_auto_1fr] gap-2 border-t px-3 py-2">
          <Button type="button" variant="outline" className="h-11 gap-1" disabled={!prev} onClick={prev}><ChevronLeft className="h-4 w-4" /> 이전</Button>
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label="목록" onClick={onClose}><List className="h-5 w-5" /></Button>
          <Button type="button" variant="outline" className="h-11 gap-1" disabled={!next} onClick={next}>다음 <ChevronRight className="h-4 w-4" /></Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

/** 목록에 보일 작은 그림: 그 자료의 첫 그림을 작은 쪽 그림에서 자른다 */
function usePageThumbs(book: string, notes: readonly ServiceNote[]): (n: ServiceNote) => Thumb {
  const { data: docs } = useLibrary();
  const first = useMemo(() => new Map(notes.flatMap((n) => { const view = noteViews(n.views)[0]; return view ? [[n.id, view] as const] : []; })), [notes]);
  const [main, extra] = [booksWith(book)[0], booksWith(book)[1]];
  const pages = (b: string | undefined) => notes.filter((n) => n.book === b).flatMap((n) => first.get(n.id)?.p ?? []);
  const a = usePageFiles(docOfBook(main, docs)?.id, pages(main)), b = usePageFiles(extra ? docOfBook(extra, docs)?.id : undefined, pages(extra));
  const fileOf = (n: ServiceNote) => { const v = first.get(n.id); return v ? (n.book === main ? a : b)?.get(v.p) : undefined; };
  const { data: urls } = useSignedPaths([...new Set(notes.flatMap((n) => fileOf(n)?.thumb_path ?? []))]);
  return (n) => { const view = first.get(n.id), file = fileOf(n); return view && file?.thumb_path ? { view, file, url: urls?.get(file.thumb_path) } : null; };
}

/** 자리 → 부품 도면. 자료를 처음 펼칠 때 한 번만 센다 (도면이 수백 장) */
function useSheetIndex(on: boolean, notes: readonly ServiceNote[], diagrams: readonly Diagram[]) {
  return useMemo(() => {
    if (!on) return null;
    const models = new Set(notes.flatMap((n) => n.models));
    return sheetIndex(diagrams.filter((d) => d.kind === "diagram" && modelsIn(d.model_name).some((m) => models.has(m))));
  }, [on, notes, diagrams]);
}

/** 이 자료의 자리가 그려진 부품 도면들 (작은 그림으로) */
function Sheets({ sheets, codes, onOpen }: { sheets: Diagram[]; codes: string[]; onOpen: Props["onOpen"] }) {
  // 같은 그림이 여러 쪽(계속)이면 첫 쪽만
  const list = [...new Map(sheets.map((d) => [`${d.model_name}|${figLabel(d.title, d.model_name).no ?? d.id}`, d] as const).reverse()).values()].reverse();
  const items = list.map((d): RelatedSheet => ({ key: d.id, no: figLabel(d.title, d.model_name).no ?? "", name: sheetName(d), sheet: d, open: () => onOpen(d, codes.length === 1 ? codes[0] : undefined) }));
  return <RelatedSheets title="부품 도면" items={items} />;
}

/** 어느 책에서 옮겼는지. 책이 지식베이스에 있으면 원래 회로도 쪽을 볼 수 있다 */
function BookLine({ book }: { book: string }) {
  const { data: docs } = useLibrary(), canUpload = useUserRole().hasPermission("manage_knowledge");
  const books = booksWith(book), have = books.flatMap((b) => docOfBook(b, docs) ?? []);
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      얀마 {books.map((b) => `「${NOTE_BOOKS[b].name}」`).join(" · ")}에서 옮긴 거예요. 선 색은 「바탕/줄」, 옆의 글자는 배선도의 선 번호예요.{" "}
      {have.map((doc) => <Link key={doc.id} to={bookLink(doc.id, 1)} className="mr-2 inline-flex items-center gap-1 font-medium text-primary"><BookOpen className="h-3.5 w-3.5" /> {have.length > 1 ? doc.title : "책"} 열기</Link>)}
      {!have.length && canUpload && docs && <>회로도 그림까지 보려면 이 책 PDF를 <Link to="/knowledge" className="font-medium text-primary underline-offset-2 hover:underline">지식베이스</Link>에 올려 주세요.</>}
    </p>
  );
}
