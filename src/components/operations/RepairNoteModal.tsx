import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import PartCodeAutocomplete from "@/components/PartCodeAutocomplete";
import { useRepairNotes, RepairNote } from "@/hooks/useRepairNotes";
import { SheetRow } from "@/types/operations";
import { Plus, Trash2, CheckCircle2, Circle, Package, Map as MapIcon } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { StaffPicker } from "@/components/StaffPicker";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { useMe } from "@/hooks/useMyAttendance";
import { notifyProcure, procureNotice, rememberProcureTo, rememberedProcureTo } from "@/lib/procureNotify";
import {
  MAX_PROCURE_QTY, procureCode, procureFields, procureQty, readProcureNote, stockCells, type ProcureFields, type ProcureView,
} from "@/lib/procureParts";
import EstimateDiagramPicker from "@/components/insurance/EstimateDiagramPicker";
import type { EstimateItem } from "@/lib/insuranceEstimate";
import ProcurePartDialog from "./ProcurePartDialog";
import { NeedBadge, NoteStockLines, PartStockLine } from "./ProcureStock";
import { NoteOrder } from "./NoteOrder";
import { useProcureStock } from "./procureData";

interface Props {
  open: boolean;
  onClose: () => void;
  row: SheetRow;
}

export function RepairNoteModal({ open, onClose, row }: Props) {
  const { getNotesForRow, addNote, toggleDone, setOrder, deleteNote } = useRepairNotes();
  const [code, setCode] = useState("");
  const [qtyText, setQtyText] = useState("1");
  const [name, setName] = useState("");
  // 재고에서 골라 자동으로 채운 품명: 번호를 바꾸면 이것만 지우고 직접 적은 글은 둔다
  const [autoName, setAutoName] = useState("");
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
  const parsed = useMemo(() => new Map<string, ProcureView>(notes.map((n) => [n.id, readProcureNote(n, row.품목)])), [notes, row.품목]);
  const allCodes = useMemo(() => [...parsed.values()].flatMap((p) => p.items.map((i) => i.code)), [parsed]);
  const stock = useProcureStock(allCodes, open);
  const [lookup, setLookup] = useState<RepairNote | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  // 적는 중인 번호의 재고 미리보기 (타자가 멈추면 조회)
  const typedCode = procureCode(code);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  useEffect(() => {
    const next = typedCode && typedCode.replace(/-/g, "").length >= 5 ? typedCode : null;
    const t = setTimeout(() => setPreviewCode(next), 400);
    return () => clearTimeout(t);
  }, [typedCode]);
  const showPreview = previewCode != null && previewCode === typedCode;
  const preview = useProcureStock(showPreview ? [previewCode] : [], open);
  const qty = procureQty(qtyText);
  // 목록에서 고르지 않고 번호를 다 친 경우의 품명
  const stockName = showPreview ? stockCells(previewCode, preview.data ?? []).find((c) => c.exact && c.name)?.name ?? "" : "";

  const changeCode = (text: string) => {
    setCode(text);
    if (autoName && name === autoName) setName("");
    setAutoName("");
  };
  const pickPart = (item: { part_code: string; part_name: string }) => {
    setCode(item.part_code);
    if (!name.trim() || name === autoName) { setName(item.part_name ?? ""); setAutoName(item.part_name ?? ""); }
  };

  const addFields = async (list: ProcureFields[]) => {
    for (const fields of list) await addNote.mutateAsync({ branch: row._branch, rowIndex: row._rowIndex, fields });
    if (notifyTo) {
      const res = await notifyProcure(notifyTo, procureNotice({ branch: row._branch, rowIndex: row._rowIndex, customer: row.손님성명, machine: row.기계, model: row.품목 }, list.map((f) => f.content).join(", "), me?.name));
      if (res && !res.ok) toast({ title: "적었어요. 알림은 못 보냈어요", description: res.error, variant: "destructive" });
      else if (res) toast({ title: `${notifyTo}에게 알림을 보냈어요` });
    }
  };

  const canAdd = (!!code.trim() || !!name.trim()) && qty != null && !addNote.isPending;
  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!canAdd) return;
    const fields = procureFields({ part_code: code, part_name: name.trim() || stockName, quantity: qty });
    if (!fields) return;
    try {
      await addFields([fields]);
      setCode(""); setName(""); setAutoName(""); setQtyText("1");
    } catch (e: unknown) {
      toast({ title: "추가 실패", description: e instanceof Error ? e.message : "잠시 후 다시 해 주세요.", variant: "destructive" });
    }
  };

  // 도면에서 고른 부품도 같은 칸(번호·이름·수량)으로
  const addFromDiagram = (items: EstimateItem[]) => {
    const list = items.filter((i) => i.part_code.trim()).map((i) => procureFields(i)).filter((f): f is ProcureFields => f != null);
    if (!list.length) return;
    addFields(list).catch((e: unknown) => toast({ title: "추가 실패", description: e instanceof Error ? e.message : undefined, variant: "destructive" }));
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
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto p-4 sm:max-w-md sm:p-6">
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

        {/* 입력: 부품번호 · 필요 수량 / 부품명·메모 */}
        <form onSubmit={handleAdd} className="space-y-2">
          <div className="flex gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <Label htmlFor="procure-code" className="text-xs text-muted-foreground">부품번호 (선택)</Label>
              <PartCodeAutocomplete id="procure-code" branch={null} value={code} onValueChange={changeCode} onSelect={pickPart} placeholder="번호·이름 3자 이상" />
            </div>
            <div className="w-20 shrink-0 space-y-1">
              <Label htmlFor="procure-qty" className="text-xs text-muted-foreground">필요 수량</Label>
              <Input id="procure-qty" inputMode="numeric" autoComplete="off" value={qtyText} aria-invalid={qty == null}
                onChange={(e) => setQtyText(e.target.value.normalize("NFKC").slice(0, 8))}
                onFocus={(e) => e.target.select()} className="text-center font-semibold tabular-nums" />
            </div>
          </div>
          {qty == null && <p className="text-xs text-destructive">필요 수량은 1~{MAX_PROCURE_QTY.toLocaleString()} 사이 정수로 적어 주세요.</p>}
          {showPreview && (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1" aria-live="polite">
              <PartStockLine item={{ code: previewCode, qty }} rows={preview.data} loading={preview.isLoading} failed={preview.isError} />
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="procure-name" className="text-xs text-muted-foreground">부품명 / 메모</Label>
            <div className="flex gap-2">
              <Input id="procure-name" autoComplete="off" placeholder={stockName || "부품명, 필요사항 입력..."} value={name}
                onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1" />
              <Button type="submit" disabled={!canAdd} className="shrink-0 gap-1 px-3">
                <Plus className="h-4 w-4" /> 추가
              </Button>
            </div>
          </div>
        </form>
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
                <div className="min-w-0 flex-1">
                  <NoteBody view={parsed.get(note.id)} stock={stock} onLookup={() => setLookup(note)} />
                  <NoteOrder note={note} busy={setOrder.isPending} onArrived={() => void handleToggle(note)}
                    onSave={async (orderedOn, expectedOn) => {
                      try { await setOrder.mutateAsync({ id: note.id, orderedOn, expectedOn }); return true; }
                      catch { toast({ title: "저장하지 못했어요", description: "잠시 후 다시 해 주세요.", variant: "destructive" }); return false; }
                    }} />
                </div>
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
                <NoteBody view={parsed.get(note.id)} stock={stock} onLookup={() => setLookup(note)} done />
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
        <ProcurePartDialog open onOpenChange={(v) => { if (!v) setLookup(null); }} note={lookup.content} parsed={readProcureNote(lookup, row.품목)}
          model={row.품목 || null} machine={row.기계 || null} />
      )}
      {pickerOpen && <EstimateDiagramPicker open onOpenChange={setPickerOpen} machineModel={row.품목 || null} onAdd={addFromDiagram} target="조달" sidePanel={false} />}
    </Dialog>
  );
}

/** 부품번호 · 부품명/메모 · 필요 수량 + 번호별 두 창고 재고(모자라면 발주 필요) + 「도면·위치」 */
function NoteBody({ view, stock, onLookup, done = false }: {
  view: ProcureView | undefined;
  stock: ReturnType<typeof useProcureStock>;
  onLookup: () => void;
  done?: boolean;
}) {
  if (!view) return null;
  const { code, text, qty, items, words } = view;
  return (
    <div className="min-w-0 flex-1">
      <div className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 ${done ? "text-muted-foreground line-through opacity-70" : ""}`}>
        {code && <span className="break-all rounded-md border bg-background px-1.5 py-0.5 font-mono text-xs font-semibold">{code}</span>}
        {text && <span className="min-w-0 break-words text-sm">{text}</span>}
        {qty != null && <NeedBadge qty={qty} />}
      </div>
      {!done && <NoteStockLines items={items} rows={stock.data} loading={stock.isLoading} failed={stock.isError} freeText={!code} />}
      {(items.length > 0 || words.length > 0) && (
        <button type="button" onClick={onLookup}
          className="mt-1 inline-flex items-center gap-1 rounded-md py-0.5 text-xs font-medium text-primary hover:underline">
          <MapIcon className="h-3.5 w-3.5" /> {items.length ? "도면·위치 보기" : "이 기종 도면에서 찾기"}
        </button>
      )}
    </div>
  );
}
