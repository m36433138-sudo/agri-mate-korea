import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { canonicalModelName, categoryOf } from "@/lib/diagramModelGroup";
import { formatBytes } from "@/lib/diagramThumb";
import { fetchAllRows } from "@/lib/pagination";
import { figureLabel, importMinutes, planFigures, type PlannedFigure } from "@/lib/pdfDiagramExtract";
import { bookModelName } from "@/lib/yanmarCatalog";
import { bookNoOf, fillPlan, pickBookMatch, plainModels, samplePages, sheetSource, type BookMatch, type FillItem, type FillPlan, type ListedBook, type NewSheet, type SavedSheet, type SavedSpot } from "@/lib/yanmarBooks";
import { openPdf, readBook, uploadFigures, type ReadBook, type UploadCount } from "./pdfBook";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- diagrams·diagram_books는 생성된 타입에 없다
const db = supabase as any;

type Entry = {
  file: File;
  no: string;
  state: "reading" | "ready" | "working" | "done" | "error";
  note: string;
  progress?: { done: number; total: number };
  book?: ReadBook;
  figures: PlannedFigure[];
  saved: SavedSheet[];
  /** 책 번호가 없는 도면이 있는 책 */
  unnumbered: boolean;
  plan: FillPlan | null;
  /** 표에 적힌 기종으로 만든 이름 */
  readName: string;
  name: string;
  rename: boolean;
  include: boolean;
  twin: boolean;
};

type Row = { id: string; title: string; model_name: string | null; notes: string | null; catalog_edition: string | null };
const SHEET_COLS = "id,title,model_name,notes,catalog_edition";

/** 이미 등록된 같은 책: 책 번호로 먼저 찾고, 없으면 같은 쪽에 같은 부품이 있는 책을 찾는다 */
async function findSaved(no: string, sheets: NewSheet[]): Promise<Row[]> {
  const base = () => db.from("diagrams").select(SHEET_COLS).eq("kind", "diagram").eq("manufacturer", "얀마").order("sort_order").order("id");
  /** 그 파일로 올렸는데 책 번호가 아직 없는 도면 */
  const fromFile = (file: string) => fetchAllRows<Row>((a, b) => base().is("catalog_edition", null).like("notes", `${file.replace(/[\\%_]/g, "\\$&")} %`).range(a, b));
  const rows = await fetchAllRows<Row>((a, b) => base().ilike("catalog_edition", `${no}%`).range(a, b));
  if (rows.length) {
    // 채우다 끊긴 책은 번호가 붙은 도면과 안 붙은 도면이 섞여 있다. 나머지를 빠진 쪽으로 보고 또 올리지 않게 같이 찾는다
    const files = [...new Set(rows.map(r => sheetSource(r.notes)?.file).filter((f): f is string => !!f))];
    for (const f of files) rows.push(...await fromFile(f));
    return rows;
  }
  const pages = samplePages(sheets.map(s => ({ label: s.label, codes: s.spots.filter(h => !h.callout_no).map(h => h.part_code) })));
  if (!pages.length) return rows;
  const { data, error } = await db.rpc("find_diagram_book", { p_pages: pages });
  if (error) throw new Error(error.message);
  const hit = pickBookMatch((data ?? []) as BookMatch[], pages.length);
  return hit ? (await fromFile(hit.file_name)).filter(r => r.model_name === hit.model_name) : rows;
}

async function withSpots(rows: Row[]): Promise<SavedSheet[]> {
  const spots = new Map<string, SavedSpot[]>();
  for (let i = 0; i < rows.length; i += 40) {
    const ids = rows.slice(i, i + 40).map(r => r.id);
    const found = await fetchAllRows<Omit<SavedSpot, "hasFit"> & { diagram_id: string; fit: string | null }>((a, b) => db.from("diagram_hotspots")
      .select("id,diagram_id,part_code,part_name,x,y,w,h,fit:fitment->>no").in("diagram_id", ids).is("callout_no", null).is("target_diagram_id", null).order("id").range(a, b));
    for (const s of found) spots.set(s.diagram_id, [...(spots.get(s.diagram_id) ?? []), { id: s.id, part_code: s.part_code, part_name: s.part_name, x: Number(s.x), y: Number(s.y), w: Number(s.w), h: Number(s.h), hasFit: s.fit !== null }]);
  }
  return rows.map(r => ({ id: r.id, title: r.title, model_name: r.model_name, catalog_edition: r.catalog_edition, label: sheetSource(r.notes)?.label ?? null, spots: spots.get(r.id) ?? [] }));
}

const sameName = (a: string | null, b: string) => canonicalModelName(a) === canonicalModelName(b);
const savedName = (e: Entry) => (e.saved.find(s => e.readName && !sameName(s.model_name, e.readName)) ?? e.saved[0])?.model_name ?? "";
const fills = (p: FillPlan | null) => !!p && p.names + p.quantities + p.moved + p.added + p.titles > 0;
const toUpload = (e: Entry) => e.saved.length ? e.plan?.missing.length ?? 0 : e.figures.length;
const canRename = (e: Entry) => !!e.saved.length && !!e.readName && !sameName(savedName(e), e.readName);
const needsFill = (e: Entry) => !!e.saved.length && (e.unnumbered || fills(e.plan) || e.rename);
const hasWork = (e: Entry) => e.state === "ready" && !e.twin && (toUpload(e) > 0 || needsFill(e));
const minutes = (e: Entry) => toUpload(e) ? importMinutes(0, toUpload(e), true) : 1;

function badge(e: Entry): { text: string; tone: string } {
  if (e.twin) return { text: "같은 책을 또 골랐어요", tone: "bg-muted text-muted-foreground" };
  if (!e.saved.length) return { text: "새 책", tone: "bg-sky-500/15 text-sky-700 dark:text-sky-300" };
  if (toUpload(e)) return { text: "이어 올리기", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300" };
  if (e.unnumbered || fills(e.plan)) return { text: "등록된 책 · 빈칸 채우기", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300" };
  return { text: "이미 등록됨", tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" };
}

function describe(e: Entry): string {
  const up = toUpload(e);
  if (!e.saved.length) return `도면 ${up}장 · 약 ${minutes(e)}분 · 저장 공간 약 ${formatBytes(up * 110 * 1024)}`;
  const p = e.plan!;
  const parts = [
    e.unnumbered && "책 번호",
    p.titles > 0 && `도면 이름 ${p.titles}장`,
    p.names > 0 && `부품 이름 ${p.names.toLocaleString()}줄`,
    p.quantities > 0 && `기종별 수량 ${p.quantities.toLocaleString()}줄`,
    p.moved > 0 && `자리 어긋난 줄 ${p.moved}곳`,
    p.added > 0 && `빠진 줄 ${p.added}개`,
  ].filter(Boolean).join(", ");
  return [
    `「${savedName(e)}」(으)로 ${e.saved.length}장 등록돼 있어요.`,
    parts && `그림은 그대로 두고 ${parts}만 채워요.`,
    up > 0 && `빠진 도면 ${up}장을 이어서 올려요 (약 ${minutes(e)}분).`,
  ].filter(Boolean).join(" ");
}

/** 표지에 책 번호가 있는 얀마 부품책 여러 권: 새 책은 올리고, 이미 있는 책은 빈칸만 채운다 */
export default function YanmarBookQueue({ files, onBusy, onSingle, onClose }: {
  files: File[]; onBusy: (v: boolean) => void; onSingle: (f: File) => void; onClose: () => void;
}) {
  const qc = useQueryClient();
  const [entries, setEntries] = useState<Entry[]>(() => files.map(file => ({
    file, no: "", state: "reading", note: "차례를 기다리는 중…", figures: [], saved: [], unnumbered: false, plan: null, readName: "", name: "", rename: false, include: false, twin: false,
  })));
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);
  const patch = (i: number, p: Partial<Entry>) => setEntries(all => all.map((e, k) => k === i ? { ...e, ...p } : e));

  const inspect = async (file: File, listed: Map<string, string[]>, onNote: (s: string) => void): Promise<Partial<Entry> & { no: string }> => {
    const pdf = await openPdf(file);
    try {
      const book = await readBook(pdf, { loose: false, jd: false }, (n, t) => onNote(`읽는 중 ${n}/${t}쪽`));
      const no = bookNoOf(book.edition)!;
      onNote("등록된 도면과 비교하는 중…");
      const figures = planFigures(book.plan, { keepImages: true });
      const sheets: NewSheet[] = figures.map(f => {
        const page = book.info.get(f.pages[0])!;
        return { label: figureLabel(f.pages), title: page.title ?? "", spots: page.table.hotspots };
      });
      const columns = book.plan.map(p => book.info.get(p.n)!.table.columns);
      const readName = bookModelName(columns) || plainModels(listed.get(no) ?? []).join(" / ");
      const saved = await withSpots(await findSaved(no, sheets));
      const unnumbered = saved.some(s => !s.catalog_edition);
      const base = { no, book, figures, saved, unnumbered, readName, name: readName, plan: saved.length ? fillPlan(sheets, saved) : null };
      return { ...base, state: "ready", note: "", include: hasWork({ ...base, state: "ready", twin: false } as Entry) };
    } finally {
      await pdf.destroy();
    }
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      const { data } = await db.from("diagram_books").select("book_no,models");
      const listed = new Map(((data ?? []) as ListedBook[]).map(b => [b.book_no, b.models]));
      const seen = new Set<string>();
      for (const [i, file] of files.entries()) {
        if (!alive) return;
        try {
          const found = await inspect(file, listed, note => alive && patch(i, { note }));
          const twin = seen.has(found.no);
          seen.add(found.no);
          if (alive) patch(i, { ...found, twin, include: !!found.include && !twin });
        } catch (e) {
          if (alive) patch(i, { state: "error", note: `읽지 못했어요: ${(e as Error).message}` });
        }
      }
    })();
    return () => { alive = false; };
    // 파일이 바뀌면 이 창을 새로 만든다(key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fill = async (i: number, e: Entry, edition: string) => {
    const want = e.rename ? e.readName : null;
    const sheets: NewSheet[] = e.figures.map(f => {
      const page = e.book!.info.get(f.pages[0])!;
      return { label: figureLabel(f.pages), title: page.title ?? "", spots: page.table.hotspots };
    });
    const plan = fillPlan(sheets, e.saved, want);
    const items = plan.items.filter(x => e.unnumbered || want || x.title || x.spots.length || x.add.length);
    let done = 0;
    while (done < items.length && !stop.current) {
      const chunk: FillItem[] = [];
      for (let rows = 0; done + chunk.length < items.length && chunk.length < 40 && rows < 600;) {
        const x = items[done + chunk.length];
        chunk.push(x);
        rows += x.spots.length + x.add.length;
      }
      const { error } = await db.rpc("fill_diagram_book", { p_items: chunk, p_edition: edition, p_model: want });
      if (error) throw new Error(error.message);
      done += chunk.length;
      patch(i, { note: `빈칸 채우는 중 ${done}/${items.length}장`, progress: { done, total: items.length } });
    }
    return done;
  };

  const run = async () => {
    setBusy(true);
    onBusy(true);
    stop.current = false;
    for (const [i, e] of entries.entries()) {
      if (stop.current) break;
      if (!e.include || !hasWork(e)) continue;
      const count: UploadCount = { diagrams: 0, parts: 0, imageOnly: 0, callouts: 0, bytes: 0, skipped: 0 };
      let filled = 0;
      patch(i, { state: "working", note: "시작하는 중…" });
      try {
        // 같은 책을 다른 달에 다시 받으면 표지 연월이 달라진다. 이미 달린 판본 글자를 그대로 써야 한 책으로 묶인다
        const edition = e.saved.find(s => s.catalog_edition)?.catalog_edition ?? e.book!.edition;
        if (needsFill(e)) filled = await fill(i, e, edition);
        const missing = e.saved.length ? new Set(e.plan!.missing) : null;
        const figures = e.figures.filter(f => !missing || missing.has(figureLabel(f.pages)));
        const model = e.saved.length ? (e.rename ? e.readName : savedName(e)) : canonicalModelName(e.name);
        if (figures.length && !stop.current) {
          const pdf = await openPdf(e.file);
          const type = categoryOf(model);
          await uploadFigures(pdf, e.book!.info, figures, {
            fileName: `${e.no}.pdf`, model, machineType: type === "부속장치" ? null : type, maker: "얀마", ocr: true, already: new Set(),
            catalog: { catalog_edition: edition, serial_start: null, serial_end: null }, stopped: () => stop.current,
            onProgress: (done, total, _c, note) => patch(i, { note: `도면 올리는 중 ${done}/${total}장${note ? ` · ${note}` : ""}`, progress: { done, total } }),
          }, count);
          await pdf.destroy();
        }
        // 목록에 없던 책 번호는 읽은 기종과 함께 적어 둔다 (이미 있으면 그대로)
        const models = [...new Set(e.book!.plan.flatMap(p => e.book!.info.get(p.n)!.table.columns ?? []).map(c => c.model))].slice(0, 40);
        await db.from("diagram_books").upsert({ book_no: e.no, models }, { onConflict: "book_no", ignoreDuplicates: true });
        const result = [filled && `${filled}장 채움`, count.diagrams && `새 도면 ${count.diagrams}장 올림`].filter(Boolean).join(" · ");
        patch(i, stop.current ? { state: "error", note: `멈췄어요 (${result || "아직 바뀐 것 없음"}). 같은 파일을 다시 고르면 이어서 해요.` } : { state: "done", note: `끝났어요: ${result}`, progress: undefined });
      } catch (err) {
        patch(i, { state: "error", note: `${(err as Error).message} (채운 도면 ${filled}장, 올린 도면 ${count.diagrams}장). 같은 파일을 다시 고르면 이어서 해요.` });
      }
    }
    setBusy(false);
    onBusy(false);
    void qc.invalidateQueries({ queryKey: ["diagrams"] });
    void qc.invalidateQueries({ queryKey: ["diagram-hotspots"] });
    void qc.invalidateQueries({ queryKey: ["diagram-shelf"] });
  };

  const picked = useMemo(() => entries.filter(e => e.include && hasWork(e)), [entries]);
  const reading = entries.some(e => e.state === "reading");
  const nameless = picked.some(e => !e.saved.length && !canonicalModelName(e.name));
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {entries.map((e, i) => {
          const b = badge(e);
          return (
            <li key={i} className="rounded-xl border bg-card p-3 space-y-1.5 text-sm">
              <div className="flex items-start gap-2">
                {e.state === "ready" && hasWork(e) && <Checkbox className="mt-1" checked={e.include} disabled={busy} aria-label={`${e.no} 처리하기`} onCheckedChange={v => patch(i, { include: !!v })} />}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold tabular-nums">{e.no || e.file.name}
                    {e.state !== "reading" && e.no && <span className={`ml-2 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${b.tone}`}>{b.text}</span>}</p>
                  {e.no && <p className="text-[11px] text-muted-foreground truncate">{e.file.name}</p>}
                </div>
              </div>
              {e.state === "ready" && !e.twin && <>
                {!e.saved.length && <label className="block text-xs">기종 이름
                  <Input className="mt-1" value={e.name} disabled={busy} maxLength={100} placeholder="예: YR6DA" onChange={x => patch(i, { name: x.target.value })} /></label>}
                <p className="text-xs text-muted-foreground leading-relaxed">{describe(e)}</p>
                {canRename(e) && <label className="flex items-start gap-2 rounded-lg bg-amber-500/10 p-2 text-xs">
                  <Checkbox className="mt-0.5" checked={e.rename} disabled={busy} onCheckedChange={v => patch(i, { rename: !!v, include: true })} />
                  <span>기종 이름을 「{savedName(e)}」에서 <strong>「{e.readName}」</strong>(으)로 고치기<span className="block text-muted-foreground">책 속 표에는 {e.readName}(으)로 적혀 있어요.</span></span>
                </label>}
                {!e.saved.length && !e.book?.plan.some(p => p.yanmarTable) && <p className="text-xs text-amber-700 dark:text-amber-300">기종별 수량표가 없는 책이라 부품번호와 이름만 읽어요.{" "}
                  <button type="button" className="underline" disabled={busy} onClick={() => onSingle(e.file)}>자세히 확인하고 등록</button></p>}
              </>}
              {e.note && <p className={`flex items-start gap-1.5 text-xs ${e.state === "error" ? "text-destructive" : e.state === "done" ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"}`}>
                {e.state === "error" ? <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" /> : e.state === "done" ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" /> : <Loader2 className="h-3.5 w-3.5 shrink-0 mt-0.5 animate-spin" />}
                <span className="min-w-0 break-words">{e.note}</span>
              </p>}
              {e.state === "working" && e.progress && <Progress className="h-1.5" value={(e.progress.done / e.progress.total) * 100} />}
            </li>
          );
        })}
      </ul>
      {picked.some(e => toUpload(e) >= 50) && <p className="text-xs text-muted-foreground">올리는 동안 이 창을 닫거나 다른 화면으로 가지 마세요. 끊겨도 같은 파일을 다시 고르면 올린 도면은 건너뛰고 이어서 해요.</p>}
      {busy
        ? <Button variant="outline" className="w-full" onClick={() => { stop.current = true; }}>멈추기 (하던 도면까지만)</Button>
        : picked.length > 0 || reading
          ? <Button className="w-full gap-1.5" disabled={reading || nameless} onClick={run}>{reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
              {reading ? "책을 읽는 중…" : `${picked.length}권 처리하기 · 약 ${picked.reduce((s, e) => s + minutes(e), 0)}분`}</Button>
          : <Button variant="outline" className="w-full" onClick={onClose}>닫기</Button>}
    </div>
  );
}
