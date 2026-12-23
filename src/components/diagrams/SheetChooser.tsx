import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import DiagramThumb from "@/components/diagrams/DiagramThumb";
import PartCodeAutocomplete from "@/components/PartCodeAutocomplete";
import { useDiagramThumbUrls, type Diagram } from "@/hooks/useDiagrams";
import { useBookPartSearch } from "@/components/diagrams/photoMarkData";
import { figLabel } from "@/lib/diagramBook";
import { modelsOf } from "@/lib/diagramModelGroup";
import { searchDiagrams } from "@/lib/diagramSearch";
import { bigBookFirst, type PhotoBooks } from "@/lib/photoMatch";

const PAGE = 24;

/** 도면 고르기: 사진 기종의 책에서 그림 이름·번호·부품번호로 찾는다 */
export function SheetChooser({ all, books, chip, onChip, recent, onPick, onDirect }: {
  all: Diagram[];
  books: PhotoBooks;
  chip: string | null;
  onChip: (c: string) => void;
  /** 이 사진에서 이미 쓴 도면·사진에 연결된 도면 */
  recent: Diagram[];
  onPick: (d: Diagram, code?: string) => void;
  /** 도면에 없는 부품을 번호로 바로 적을 때 */
  onDirect: (code: string, name: string | null) => void;
}) {
  const [term, setTerm] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [others, setOthers] = useState(false);
  const [find, setFind] = useState("");
  const [direct, setDirect] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const sheets = useMemo(() => all.filter((d) => d.kind === "diagram"), [all]);
  const models = useMemo(() => [...new Set(sheets.flatMap((d) => modelsOf(d.model_name)).filter(Boolean))], [sheets]);
  const book = useMemo(() => (chip ? bigBookFirst(sheets.filter((d) => modelsOf(d.model_name).includes(chip))) : []), [sheets, chip]);
  const names = useMemo(() => [...new Set(book.map((d) => d.model_name!))].sort(), [book]);
  const { hits, pending } = useBookPartSearch(names, term);
  const list = useMemo(() => searchDiagrams(book, term, hits, { kind: "diagram", model: "전체" }), [book, term, hits]);
  useEffect(() => { setShown(PAGE); }, [term, chip]);
  const paths = useMemo(() => [...recent, ...list.slice(0, shown).map((h) => h.diagram)].map((d) => d.image_path), [recent, list, shown]);
  const thumbOf = useDiagramThumbUrls(paths);
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = more.current;
    if (!el || shown >= list.length) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setShown((n) => n + PAGE); }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, list.length]);
  const chips = chip && !books.chips.includes(chip) ? [chip, ...books.chips] : books.chips;
  const typed = find.trim().toUpperCase().replace(/\s/g, "");

  const card = (d: Diagram, codes: string[] = []) => {
    const f = figLabel(d.title, d.model_name);
    return (
      <button key={d.id} type="button" onClick={() => onPick(d, codes.length === 1 ? codes[0] : undefined)} aria-label={`${d.title} 열기`}
        className="overflow-hidden rounded-xl border bg-card text-left transition-colors hover:border-primary">
        <DiagramThumb diagram={d} thumb={thumbOf(d.image_path)} />
        <span className="block p-1.5 text-xs leading-tight">
          {f.no && <span className="mr-1 font-bold tabular-nums">Fig.{f.no}</span>}<span className="line-clamp-2">{f.name || d.title}</span>
          {codes.length > 0 && <span className="block truncate text-[11px] text-primary">{codes[0]}{codes.length > 1 ? ` 외 ${codes.length - 1}` : ""}</span>}
        </span>
      </button>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b px-3 py-2">
        <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="부품책">
          {chips.map((c) => <Button key={c} type="button" size="sm" variant={c === chip ? "default" : "outline"} aria-pressed={c === chip} className="h-8 shrink-0 rounded-full px-3" onClick={() => onChip(c)}>{c}</Button>)}
          <Button type="button" size="sm" variant="ghost" className="h-8 shrink-0 rounded-full px-3 text-muted-foreground" aria-expanded={others} onClick={() => setOthers((v) => !v)}>{chips.length ? "다른 책" : "책 고르기"}</Button>
          <Button type="button" size="sm" variant="ghost" className="ml-auto h-8 shrink-0 rounded-full px-3 text-muted-foreground" aria-expanded={direct} onClick={() => setDirect((v) => !v)}>번호로 적기</Button>
        </div>
        {(others || !chips.length) && (
          <div className="space-y-1.5">
            <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="다른 기종 찾기 (예: YT5113)" aria-label="다른 기종 찾기" className="h-9" />
            {typed && <div className="flex flex-wrap gap-1.5">
              {models.filter((m) => m.toUpperCase().replace(/\s/g, "").includes(typed)).slice(0, 8).map((m) =>
                <Button key={m} type="button" size="sm" variant="outline" className="h-8 rounded-full px-3" onClick={() => { onChip(m); setOthers(false); setFind(""); }}>{m}</Button>)}
            </div>}
          </div>
        )}
        {direct && (
          <div className="space-y-2 rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">도면에 없는 부품은 번호로 적어 주세요.</p>
            <PartCodeAutocomplete branch={null} value={code} onValueChange={setCode} placeholder="부품번호 (예: 1A8060-00600)"
              onSelect={(it) => { setCode(it.part_code); setName(it.part_name ?? ""); }} />
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="부품 이름" aria-label="부품 이름" maxLength={100} />
            <Button type="button" className="w-full" disabled={code.trim().length < 3 || code.trim().length > 40} onClick={() => onDirect(code.trim(), name.trim() || null)}>이 번호로 하기</Button>
          </div>
        )}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={term} onChange={(e) => setTerm(e.target.value)} className="h-10 pl-9 pr-9" enterKeyHint="search" aria-label="도면 찾기"
            placeholder="부품 이름 · 그림 번호 · 부품번호" />
          {pending && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3">
        {!term.trim() && recent.length > 0 && (
          <section className="space-y-1.5">
            <h3 className="text-xs font-semibold text-muted-foreground">이 사진과 이어진 도면</h3>
            <div className="grid grid-cols-3 gap-2 xl:grid-cols-4">{recent.map((d) => card(d))}</div>
          </section>
        )}
        {chip && (
          <section className="space-y-1.5">
            <h3 className="text-xs font-semibold text-muted-foreground">{term.trim() ? `「${term.trim()}」 도면 ${list.length}장` : `${chip} 도면 ${list.length}장`}</h3>
            {list.length === 0
              ? <p className="py-6 text-center text-sm text-muted-foreground">{pending ? "찾는 중…" : "찾는 도면이 없어요. 부품 이름을 짧게 적어 보세요."}</p>
              : <div className="grid grid-cols-3 gap-2 xl:grid-cols-4">{list.slice(0, shown).map((h) => card(h.diagram, h.partCodes))}</div>}
            {shown < list.length && <div ref={more} className="h-8" aria-hidden />}
          </section>
        )}
      </div>
    </div>
  );
}
