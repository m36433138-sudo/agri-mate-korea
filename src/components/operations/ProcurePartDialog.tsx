import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronDown, ChevronRight, Map as MapIcon, Search, Warehouse } from "lucide-react";
import { useDiagrams, type Diagram } from "@/hooks/useDiagrams";
import DiagramViewer from "@/components/diagrams/DiagramViewer";
import { CatalogInfo } from "@/components/diagrams/CatalogTools";
import { modelsOf } from "@/lib/diagramModelGroup";
import { bookMatchesMachine, machineModelChip, rankRepairDiagrams, type RepairDiagramCandidate } from "@/lib/repairDiagrams";
import { jdVariants } from "@/lib/partSearch";
import { nameCandidates, normalizeNote, parseProcureNote, stockCells, type StockRow } from "@/lib/procureParts";
import { useProcureDiagramHits, useProcureNameHits, useProcureStock } from "./procureData";
import { StockChips } from "./ProcureStock";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** 조달 메모 글 */
  note: string;
  /** 작업현황판 줄의 기종(품목)과 기계 종류 */
  model: string | null;
  machine?: string | null;
};

type Viewing = { diagram: Diagram; part: string | null; checked: string[] };

/** 조달 메모의 부품을 그 줄 기종의 도면에서 찾고, 두 창고의 위치·재고를 보여 준다 */
export default function ProcurePartDialog({ open, onOpenChange, note, model, machine }: Props) {
  const parsed = useMemo(() => parseProcureNote(note, model), [note, model]);
  const codes = parsed.items.map((i) => i.code);
  const { diagrams, isLoading: diagramsLoading } = useDiagrams();
  const byId = useMemo(() => new Map(diagrams.map((d) => [d.id, d])), [diagrams]);
  const sheets = useMemo(() => diagrams.filter((d) => d.kind === "diagram"), [diagrams]);
  const bookChip = useMemo(() => machineModelChip([...new Set(sheets.flatMap((d) => modelsOf(d.model_name)))], model), [sheets, model]);
  const [viewing, setViewing] = useState<Viewing | null>(null);

  const close = (v: boolean) => { if (!v) setViewing(null); onOpenChange(v); };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-none w-screen h-[100dvh] sm:rounded-none p-0 pt-[var(--sat)] pb-[var(--sab)] gap-0 flex flex-col overflow-hidden">
        <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-5">
          <DialogHeader className="mx-auto w-full max-w-3xl space-y-1 pr-10 text-left">
            <DialogTitle className="flex items-center gap-2"><MapIcon className="h-5 w-5 text-primary" /> 조달 부품 도면·위치</DialogTitle>
            <DialogDescription className="text-sm text-foreground/80 break-words">「{normalizeNote(note)}」</DialogDescription>
            <p className="text-xs text-muted-foreground">
              {[machine, model].filter(Boolean).join(" ") || "기종 모름"}
              {diagramsLoading ? "" : bookChip ? ` → 도면 책 「${bookChip}」` : model ? " → 이 기종 도면 책이 없어요 (다른 기종 도면만 보여요)" : ""}
            </p>
          </DialogHeader>

          {viewing ? (
            <div className="pt-3">
              <DiagramViewer
                key={viewing.diagram.id}
                diagram={viewing.diagram}
                onBack={() => setViewing(null)}
                allDiagrams={diagrams}
                onOpenDiagram={(d) => setViewing({ diagram: d, part: null, checked: [] })}
                onNavigate={(d) => setViewing({ diagram: d, part: null, checked: [] })}
                initialPartCode={viewing.part}
                checkedCodes={viewing.checked}
              />
            </div>
          ) : codes.length ? (
            <CodeResults
              items={parsed.items}
              byId={byId}
              model={model}
              loadingDiagrams={diagramsLoading}
              onOpen={(id, part, checked) => { const d = byId.get(id); if (d) setViewing({ diagram: d, part, checked }); }}
            />
          ) : (
            <NameResults
              words={parsed.words}
              sheets={sheets}
              byId={byId}
              model={model}
              loadingDiagrams={diagramsLoading}
              onOpen={(id, part) => { const d = byId.get(id); if (d) setViewing({ diagram: d, part, checked: [part] }); }}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CodeResults({ items, byId, model, loadingDiagrams, onOpen }: {
  items: { code: string; qty: number | null }[];
  byId: Map<string, Diagram>;
  model: string | null;
  loadingDiagrams: boolean;
  onOpen: (diagramId: string, part: string, checked: string[]) => void;
}) {
  const codes = items.map((i) => i.code);
  const stock = useProcureStock(codes);
  const hits = useProcureDiagramHits(codes);
  return (
    <div className="mx-auto max-w-3xl space-y-3 pt-3">
      {items.map((it) => {
        const variants = jdVariants(it.code);
        const mine = (hits.data ?? []).filter((h) => variants.includes(h.part_code.trim().toUpperCase()));
        const ranked = rankRepairDiagrams(mine, byId, model);
        const name = (stock.data ?? []).find((r) => variants.includes(r.part_code.trim().toUpperCase()))?.part_name
          ?? mine.find((h) => h.part_name)?.part_name ?? null;
        return (
          <section key={it.code} className="rounded-xl border p-3 space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-mono text-base font-bold">{it.code}</span>
              {it.qty != null && <span className="text-sm text-muted-foreground">×{it.qty}</span>}
              {name && <span className="text-sm min-w-0 break-words">{name}</span>}
            </div>
            <div>
              <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground"><Warehouse className="h-3.5 w-3.5" /> 창고 위치·재고</p>
              {stock.isLoading ? <Skeleton className="h-7 w-48" /> : stock.isError ? (
                <p className="text-xs text-destructive">재고를 못 불러왔어요.</p>
              ) : <StockChips cells={stockCells(it.code, (stock.data ?? []) as StockRow[])} />}
            </div>
            <DiagramList ranked={ranked} byId={byId} loading={hits.isLoading || loadingDiagrams} failed={hits.isError}
              onOpen={(id, matched) => onOpen(id, matched.find((c) => variants.includes(c.toUpperCase())) ?? it.code, matched)} />
          </section>
        );
      })}
    </div>
  );
}

function DiagramList({ ranked, byId, loading, failed, onOpen }: {
  ranked: RepairDiagramCandidate[];
  byId: Map<string, Diagram>;
  loading: boolean;
  failed: boolean;
  onOpen: (diagramId: string, matched: string[]) => void;
}) {
  const [showOther, setShowOther] = useState(false);
  const same = ranked.filter((r) => r.sameModel);
  const other = ranked.filter((r) => !r.sameModel);
  const row = (r: RepairDiagramCandidate) => (
    <li key={r.diagramId}>
      <button type="button" onClick={() => onOpen(r.diagramId, r.codes)}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-muted/50">
        <div className="min-w-0 flex-1">
          {byId.has(r.diagramId) && <CatalogInfo book={byId.get(r.diagramId)!} />}
          <p className="text-sm font-medium break-words">{r.title}</p>
          <p className="text-xs text-muted-foreground break-words">{r.model}</p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
  return (
    <div>
      <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground"><MapIcon className="h-3.5 w-3.5" /> 부품 도면</p>
      {loading ? <Skeleton className="h-12 w-full" /> : failed ? (
        <p className="text-xs text-destructive">도면을 못 불러왔어요.</p>
      ) : !ranked.length ? (
        <p className="text-xs text-muted-foreground">등록된 도면에서 이 번호를 못 찾았어요.</p>
      ) : (
        <>
          {same.length > 0 ? (
            <ul className="divide-y rounded-lg border">{same.slice(0, 12).map(row)}</ul>
          ) : (
            <p className="text-xs text-muted-foreground">이 기종 도면에는 없어요.</p>
          )}
          {other.length > 0 && (
            <div className="mt-1.5">
              <button type="button" onClick={() => setShowOther((v) => !v)} aria-expanded={showOther}
                className="inline-flex items-center gap-1 rounded-md px-1 py-1 text-xs text-muted-foreground hover:text-foreground">
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showOther ? "rotate-180" : ""}`} />
                다른 기종 도면 {other.length}장 {same.length === 0 && !showOther ? "보기" : ""}
              </button>
              {showOther && <ul className="mt-1 divide-y rounded-lg border bg-muted/20">{other.slice(0, 30).map(row)}</ul>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function NameResults({ words, sheets, byId, model, loadingDiagrams, onOpen }: {
  words: string[];
  sheets: Diagram[];
  byId: Map<string, Diagram>;
  model: string | null;
  loadingDiagrams: boolean;
  onOpen: (diagramId: string, part: string) => void;
}) {
  const [word, setWord] = useState(words[0] ?? "");
  const [typed, setTyped] = useState("");
  const allowed = useMemo(() => new Set(sheets.filter((d) => bookMatchesMachine(d.model_name, model)).map((d) => d.id)), [sheets, model]);
  const hits = useProcureNameHits(word, allowed);
  const candidates = useMemo(() => nameCandidates(hits.data ?? [], byId, model), [hits.data, byId, model]);
  const stock = useProcureStock(candidates.map((c) => c.code));

  if (!loadingDiagrams && !allowed.size) {
    return <p className="mx-auto max-w-3xl pt-4 text-sm text-muted-foreground">이 줄의 기종({model || "모름"})에 맞는 도면 책이 없어서 이름으로는 찾을 수 없어요. 부품번호를 적어 주면 다른 기종 도면에서도 찾아요.</p>;
  }
  return (
    <div className="mx-auto max-w-3xl space-y-3 pt-3">
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">부품번호가 없어서 이 기종 도면의 부품 이름에서 찾아요.</p>
        <div className="flex flex-wrap gap-1.5">
          {words.map((w) => (
            <Button key={w} size="sm" variant={w === word ? "default" : "outline"} className="h-8" onClick={() => setWord(w)} aria-pressed={w === word}>{w}</Button>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim().length >= 2) setWord(typed.trim()); }}>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="다른 이름으로 찾기 (예: 벨트)" className="h-9" />
          <Button type="submit" size="sm" variant="secondary" className="h-9 shrink-0" disabled={typed.trim().length < 2}><Search className="h-4 w-4" /></Button>
        </form>
      </div>
      {!word ? null : loadingDiagrams || hits.isLoading ? (
        <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
      ) : hits.isError ? (
        <p className="text-sm text-destructive">도면을 못 불러왔어요. 잠시 후 다시 열어 주세요.</p>
      ) : !candidates.length ? (
        <p className="text-sm text-muted-foreground">이 기종 도면에서 「{word}」가 들어간 부품을 못 찾았어요.</p>
      ) : (
        <ul className="space-y-2">
          {candidates.map((c) => (
            <li key={c.code} className="rounded-xl border p-3 space-y-1.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-mono text-sm font-bold">{c.code}</span>
                <span className="text-sm break-words">{c.name}</span>
              </div>
              {stock.isLoading ? <Skeleton className="h-6 w-40" /> : <StockChips cells={stockCells(c.code, (stock.data ?? []) as StockRow[])} />}
              <div className="flex flex-wrap gap-1.5">
                {c.diagrams.slice(0, 4).map((d) => (
                  <button key={d.id} type="button" onClick={() => onOpen(d.id, c.code)}
                    className="inline-flex max-w-full items-center gap-1 rounded-lg bg-primary/10 px-2.5 py-1.5 text-left text-xs font-medium text-primary">
                    <MapIcon className="h-3.5 w-3.5 shrink-0" /><span className="break-words">{d.title}</span>
                  </button>
                ))}
                {c.diagrams.length > 4 && <span className="self-center text-xs text-muted-foreground">외 {c.diagrams.length - 4}장</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
