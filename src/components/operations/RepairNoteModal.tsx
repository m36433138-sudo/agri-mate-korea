import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRepairNotes, RepairNote } from "@/hooks/useRepairNotes";
import { SheetRow } from "@/types/operations";
import { Plus, Trash2, CheckCircle2, Circle, Package, Map as MapIcon } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { StaffPicker } from "@/components/StaffPicker";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { useMe } from "@/hooks/useMyAttendance";
import { notifyProcure, procureNotice, rememberProcureTo, rememberedProcureTo } from "@/lib/procureNotify";
import { parseProcureNote, procureNoteText, type ProcureNote } from "@/lib/procureParts";
import EstimateDiagramPicker from "@/components/insurance/EstimateDiagramPicker";
import type { EstimateItem } from "@/lib/insuranceEstimate";
import ProcurePartDialog from "./ProcurePartDialog";
import { NoteStockLines } from "./ProcureStock";
import { useProcureStock } from "./procureData";

interface Props {
  open: boolean;
  onClose: () => void;
  row: SheetRow;
}

export function RepairNoteModal({ open, onClose, row }: Props) {
  const { getNotesForRow, addNote, toggleDone, deleteNote } = useRepairNotes();
  const [input, setInput] = useState("");
  const { toast } = useToast();
  const { data: staff } = useStaffDirectory();
  const { data: me } = useMe();
  // 적으면 알림이 가는 사람: 처음엔 사무팀, 바꾸면 이 기기에 기억
  const [notifyTo, setNotifyTo] = useState<string | null>(null);
  useEffect(() => { if (notifyTo == null && staff) setNotifyTo(rememberedProcureTo(staff)); }, [staff, notifyTo]);

  const notes = getNotesForRow(row._branch, row._rowIndex);
  const pending = notes.filter(n => !n.is_done);
  const done = notes.filter(n => n.is_done);

  // 메모마다 부품번호·수량(또는 이름 낱말)을 읽어 두 창고 재고를 한 번에 확인
  const parsed = useMemo(() => new Map<string, ProcureNote>(notes.map((n) => [n.id, parseProcureNote(n.content, row.품목)])), [notes, row.품목]);
  const allCodes = useMemo(() => [...parsed.values()].flatMap((p) => p.items.map((i) => i.code)), [parsed]);
  const stock = useProcureStock(allCodes, open);
  const [lookup, setLookup] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const addContents = async (contents: string[]) => {
    for (const content of contents) await addNote.mutateAsync({ branch: row._branch, rowIndex: row._rowIndex, content });
    if (notifyTo) {
      const res = await notifyProcure(notifyTo, procureNotice({ branch: row._branch, rowIndex: row._rowIndex, customer: row.손님성명, machine: row.기계, model: row.품목 }, contents.join(", "), me?.name));
      if (res && !res.ok) toast({ title: "적었어요. 알림은 못 보냈어요", description: res.error, variant: "destructive" });
      else if (res) toast({ title: `${notifyTo}에게 알림을 보냈어요` });
    }
  };

  const handleAdd = async () => {
    const content = input.trim();
    if (!content) return;
    try {
      await addContents([content]);
      setInput("");
    } catch (e: unknown) {
      toast({ title: "추가 실패", description: e instanceof Error ? e.message : "잠시 후 다시 해 주세요.", variant: "destructive" });
    }
  };

  // 도면에서 고른 부품 → 「번호 이름 ×수량」 메모로
  const addFromDiagram = (items: EstimateItem[]) => {
    const contents = items.filter((i) => i.part_code.trim()).map(procureNoteText);
    if (!contents.length) return;
    addContents(contents).catch((e: unknown) => toast({ title: "추가 실패", description: e instanceof Error ? e.message : undefined, variant: "destructive" }));
  };

  const handleToggle = async (note: RepairNote) => {
    try {
      await toggleDone.mutateAsync({ id: note.id, isDone: !note.is_done });
    } catch {
      toast({ title: "변경 실패", variant: "destructive" });
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteNote.mutateAsync(id);
    } catch {
      toast({ title: "삭제 실패", variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Package className="h-4 w-4 text-orange-500" />
            조달/필요사항
          </DialogTitle>
          <p className="text-sm text-muted-foreground">
            {row.손님성명} · {row.기계} {row.품목} · {row._branch}
          </p>
        </DialogHeader>

        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">적으면 알림 받을 사람</p>
          <StaffPicker pushHint multiple value={notifyTo ?? ""} onChange={(v) => { setNotifyTo(v); rememberProcureTo(v); }} placeholder="알림 안 보냄" className="h-9" />
        </div>

        {/* 입력 */}
        <div className="flex gap-2">
          <Input
            placeholder="부품명, 필요사항 입력..."
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleAdd()}
            className="flex-1"
          />
          <Button onClick={handleAdd} disabled={!input.trim() || addNote.isPending} size="sm">
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <Button type="button" variant="outline" size="sm" className="h-9 w-full justify-center gap-1.5" onClick={() => setPickerOpen(true)}>
          <MapIcon className="h-4 w-4 text-primary" />
          <span className="truncate">{row.품목 ? `${row.품목} 도면에서 골라 넣기` : "부품 도면에서 골라 넣기"}</span>
        </Button>

        {/* 미완료 목록 */}
        {pending.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              조달 필요 ({pending.length})
            </p>
            {pending.map(note => (
              <div key={note.id} className="flex items-start gap-2 rounded-lg bg-orange-50 dark:bg-orange-500/15 border border-orange-100 dark:border-orange-500/30 px-3 py-2">
                <button onClick={() => handleToggle(note)} className="shrink-0 mt-0.5 text-muted-foreground hover:text-green-600 transition-colors">
                  <Circle className="h-4 w-4" />
                </button>
                <NoteBody text={note.content} parsed={parsed.get(note.id)} stock={stock} onLookup={() => setLookup(note.content)} />
                <button onClick={() => handleDelete(note.id)} className="shrink-0 self-start mt-0.5 text-muted-foreground/50 hover:text-destructive transition-colors">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* 완료 목록 */}
        {done.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              조달 완료 ({done.length})
            </p>
            {done.map(note => (
              <div key={note.id} className="flex items-start gap-2 rounded-lg bg-muted/40 px-3 py-2">
                <button onClick={() => handleToggle(note)} className="shrink-0 mt-0.5 text-green-600 hover:text-muted-foreground transition-colors">
                  <CheckCircle2 className="h-4 w-4" />
                </button>
                <NoteBody text={note.content} parsed={parsed.get(note.id)} stock={stock} onLookup={() => setLookup(note.content)} done />
                <button onClick={() => handleDelete(note.id)} className="shrink-0 self-start mt-0.5 text-muted-foreground/50 hover:text-destructive transition-colors">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {notes.length === 0 && (
          <p className="text-center text-sm text-muted-foreground py-4">
            등록된 조달사항이 없습니다.
          </p>
        )}
      </DialogContent>
      {lookup != null && (
        <ProcurePartDialog open onOpenChange={(v) => { if (!v) setLookup(null); }} note={lookup} model={row.품목 || null} machine={row.기계 || null} />
      )}
      {pickerOpen && <EstimateDiagramPicker open onOpenChange={setPickerOpen} machineModel={row.품목 || null} onAdd={addFromDiagram} target="조달" sidePanel={false} />}
    </Dialog>
  );
}

/** 메모 글 + 번호별 두 창고 재고 + 「도면·위치」 */
function NoteBody({ text, parsed, stock, onLookup, done = false }: {
  text: string;
  parsed: ProcureNote | undefined;
  stock: ReturnType<typeof useProcureStock>;
  onLookup: () => void;
  done?: boolean;
}) {
  const items = parsed?.items ?? [];
  const canLook = items.length > 0 || (parsed?.words.length ?? 0) > 0;
  return (
    <div className="min-w-0 flex-1">
      <p className={`text-sm break-words ${done ? "text-muted-foreground line-through" : ""}`}>{text}</p>
      {!done && <NoteStockLines items={items} rows={stock.data} loading={stock.isLoading} />}
      {canLook && (
        <button type="button" onClick={onLookup}
          className="mt-1 inline-flex items-center gap-1 rounded-md py-0.5 text-xs font-medium text-primary hover:underline">
          <MapIcon className="h-3.5 w-3.5" /> {items.length ? "도면·위치 보기" : "이 기종 도면에서 찾기"}
        </button>
      )}
    </div>
  );
}
