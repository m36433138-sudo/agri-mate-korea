import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardPaste, FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { modelsWithoutBook, parseYanmarList, shelfRows, unnumberedBooks, type ListedBook, type MachineCount, type ShelfCount, type ShelfRow } from "@/lib/yanmarBooks";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- diagram_books는 생성된 타입에 없다
const db = supabase as any;

/** 얀마 책 목록: 책 번호마다 등록됐는지, 우리 기계가 몇 대인지. 없는 책은 기계가 많은 순으로 먼저 */
export default function YanmarShelfDialog({ open, onOpenChange, chips, canManage, onImport }: {
  open: boolean; onOpenChange: (v: boolean) => void; /** 등록된 기종 버튼들 */ chips: string[]; canManage: boolean; onImport?: () => void;
}) {
  const qc = useQueryClient();
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ["diagram-shelf"], enabled: open, staleTime: 60_000,
    queryFn: async () => {
      const [books, shelf] = await Promise.all([db.from("diagram_books").select("book_no,models").order("book_no"), db.rpc("diagram_book_shelf")]);
      if (books.error || shelf.error) throw books.error ?? shelf.error;
      return { books: books.data as ListedBook[], shelf: shelf.data.shelf as ShelfCount[], machines: shelf.data.machines as MachineCount[] };
    },
  });
  const rows = useMemo(() => data ? shelfRows(data.books, data.shelf, data.machines) : [], [data]);
  const unknown = useMemo(() => data ? modelsWithoutBook(data.machines, chips, rows) : [], [data, chips, rows]);
  const loose = useMemo(() => data ? unnumberedBooks(data.shelf) : [], [data]);
  const missing = rows.filter(r => !r.sheets && !r.foreign);
  const wanted = missing.filter(r => r.machines > 0);
  const rest = [...missing.filter(r => !r.machines), ...rows.filter(r => !r.sheets && r.foreign)];
  const have = rows.filter(r => r.sheets);

  const parsed = useMemo(() => parseYanmarList(text), [text]);
  const changes = useMemo(() => {
    const now = new Map((data?.books ?? []).map(b => [b.book_no, b.models]));
    return parsed.map(p => ({ book_no: p.book_no, fresh: !now.has(p.book_no), models: [...new Set([...(now.get(p.book_no) ?? []), ...p.models])].slice(0, 40), grown: p.models.some(m => !now.get(p.book_no)?.includes(m)) }))
      .filter(c => c.fresh || c.grown);
  }, [parsed, data]);
  const save = async () => {
    setSaving(true);
    const { error: e } = await db.from("diagram_books").upsert(changes.map(({ book_no, models }) => ({ book_no, models, updated_at: new Date().toISOString() })), { onConflict: "book_no" });
    setSaving(false);
    if (e) { toast.error(`저장하지 못했어요: ${e.message}`); return; }
    toast.success(`책 번호 ${changes.length}개를 적었어요`);
    setText(""); setPasting(false);
    void qc.invalidateQueries({ queryKey: ["diagram-shelf"] });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85dvh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>얀마 책 목록</DialogTitle>
          <DialogDescription>얀마 부품책은 책 번호(0CNP…)로 구분해요. 기종 이름이 비슷해도 번호가 다르면 다른 책이에요.</DialogDescription>
        </DialogHeader>
        {canManage && <div className="flex flex-wrap gap-2">
          {onImport && <Button size="sm" className="gap-1.5" onClick={onImport}><FileUp className="h-4 w-4" /> PDF 올리기</Button>}
          <Button size="sm" variant="outline" className="gap-1.5" aria-expanded={pasting} onClick={() => setPasting(v => !v)}><ClipboardPaste className="h-4 w-4" /> 얀마 목록 붙여넣기</Button>
        </div>}
        {pasting && <div className="rounded-xl border p-3 space-y-2">
          <p className="text-xs text-muted-foreground">얀마 부품 검색 화면에서 기종과 번호가 나온 목록을 그대로 복사해 붙여 넣어 주세요. 책 번호와 기종만 골라 적어요.</p>
          <Textarea rows={5} value={text} onChange={e => setText(e.target.value)} aria-label="얀마 목록" placeholder={"YR6DA,D-KR(*)\nYR6DA-KR(*)\n0CNP7-M00490"} />
          {text.trim() && <p className="text-xs">{parsed.length ? `책 번호 ${parsed.length}개를 찾았어요 · 새 번호 ${changes.filter(c => c.fresh).length}개, 기종이 더해지는 책 ${changes.filter(c => !c.fresh).length}개` : "책 번호(0CNP…)를 찾지 못했어요."}</p>}
          <Button size="sm" disabled={!changes.length || saving} onClick={save}>{saving && <Loader2 className="h-4 w-4 animate-spin mr-1" />}목록에 적기</Button>
        </div>}

        {isLoading ? <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
          : error ? <p className="text-sm text-destructive">목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>
          : <>
            <Group title="받아야 할 책" hint="우리 기계가 있는데 아직 등록되지 않은 책이에요." empty="번호를 아는 책은 모두 등록돼 있어요." rows={wanted} />
            <Chips title="책 번호를 모르는 기종" hint="맞는 도면이 없는 우리 얀마 기계예요. 얀마에서 기종으로 검색한 목록을 붙여 넣으면 번호가 채워져요."
              items={unknown.map(m => ({ name: m.model, count: `${m.n}대` }))} />
            <Group title="등록된 책" hint="" empty="책 번호가 적힌 책이 아직 없어요. PDF를 올리면 번호를 읽어 채워요." rows={have} />
            <Chips title="책 번호 없이 등록된 책" hint="얀마에서 받은 PDF를 「PDF 자동 등록」에서 다시 고르면, 도면은 그대로 두고 책 번호와 부품 이름·기종별 수량을 채워요."
              items={loose.map(m => ({ name: m.name, count: `${m.n}장` }))} />
            {rest.length > 0 && <Group title="그 밖의 책" hint="우리 기계가 없거나 다른 나라용이에요." empty="" rows={rest} />}
          </>}
      </DialogContent>
    </Dialog>
  );
}

function Group({ title, hint, empty, rows }: { title: string; hint: string; empty: string; rows: ShelfRow[] }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold">{title} <span className="text-muted-foreground font-normal">{rows.length}</span></h3>
      {hint && rows.length > 0 && <p className="text-xs text-muted-foreground">{hint}</p>}
      {rows.length === 0 ? <p className="text-xs text-muted-foreground rounded-xl border p-3">{empty}</p>
        : <ul className="divide-y rounded-xl border bg-card">
          {rows.map(r => <li key={r.book_no} className="flex items-start gap-3 px-3 py-2.5 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-semibold break-words">{r.models.join(" · ") || "기종 모름"}</p>
              <p className="text-xs text-muted-foreground tabular-nums">{r.book_no}{r.unnumbered > 0 ? ` · 같은 이름 도면 ${r.unnumbered}장이 번호 없이 있어요` : ""}{r.name && r.name !== r.models.join(" / ") ? ` · 「${r.name}」(으)로 등록` : ""}</p>
            </div>
            <div className="shrink-0 text-right text-xs">
              {r.sheets > 0 ? <p className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />도면 {r.sheets}장</p>
                : r.foreign ? <p className="text-muted-foreground">다른 나라용</p> : <p className="font-medium text-amber-700 dark:text-amber-300">{r.unnumbered > 0 ? "확인 필요" : "없음"}</p>}
              {r.machines > 0 && <p className="text-muted-foreground" title={r.machineModels.join(", ")}>우리 기계 {r.machines}대</p>}
            </div>
          </li>)}
        </ul>}
    </section>
  );
}

function Chips({ title, hint, items }: { title: string; hint: string; items: { name: string; count: string }[] }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold">{title} <span className="text-muted-foreground font-normal">{items.length}</span></h3>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <div className="flex flex-wrap gap-1.5">
        {(all ? items : items.slice(0, 16)).map(m => <span key={m.name} className="rounded-lg border px-2 py-1 text-xs">{m.name} <span className="text-muted-foreground">{m.count}</span></span>)}
        {items.length > 16 && <button type="button" className="min-h-8 px-2 text-xs text-primary underline" onClick={() => setAll(v => !v)}>{all ? "줄이기" : `${items.length - 16}개 더 보기`}</button>}
      </div>
    </section>
  );
}
