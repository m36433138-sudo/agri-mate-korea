import { confirmAction } from "@/components/ui/confirmAction";
import { useState, useEffect, useCallback, useRef } from "react";
import { SheetRow } from "@/types/operations";
import { useRepairDrafts, RepairDraft, RepairDraftPart, draftState, type DraftState } from "@/hooks/useRepairDrafts";
import { supabase } from "@/integrations/supabase/client";
import { StaffPicker } from "@/components/StaffPicker";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { fetchPartPrices } from "@/lib/diagramInventory";
import PartCodeAutocomplete from "@/components/PartCodeAutocomplete";
import { Trash2, Save, Plus, Package, Wrench, ArrowRightCircle, GripVertical, CheckCircle2, AlertTriangle, RotateCcw, ShieldCheck, Camera } from "lucide-react";
import { PartPhotoDialog, type PhotoPartLine } from "./PartPhotoDialog";
import type { DraftPrefill } from "@/components/RepairInputModal";
import { leftoverText, partsForRepair, uncheckedCount } from "@/lib/draftParts";
import { cn } from "@/lib/utils";
import { sameName } from "@/lib/boardRepairMatch";
import { defaultPartInsurance, generalPartsForRepair, isSent, splitCost, unsentInsuranceParts, workKinds } from "@/lib/boardInsurance";
import { sendPartsToInsurance } from "./boardInsuranceData";
import { draftHasContent } from "@/lib/stockRepairs";
import { useBoardMachine } from "./StockMachineField";
import { StockRepairPanel } from "./StockRepairPanel";
import { useStockRepairs } from "./stockRepairData";

interface Props {
  open: boolean;
  onClose: () => void;
  row: SheetRow;
  onTransferToRepair?: (prefill: DraftPrefill) => void;
  /** 보험수리 · 일반 수리 창 열기 (보험수리 건 잇기·만들기) */
  onOpenInsurance?: () => void;
  /** 열자마자 「사진으로 부품 넣기」로 읽을 사진 (홈·내 업무에서 찍은 사진) */
  initialPhotos?: File[] | null;
}

const reorderList = <T,>(items: T[], fromIndex: number, toIndex: number) => {
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
};

export function RepairDraftModal({ open, onClose, row, onTransferToRepair, onOpenInsurance, initialPhotos }: Props) {
  const { fetchDraftWithParts, upsertDraft, addDraftPart, removeDraftPart, setDraftPartUsed, setDraftPartKind, resetDraft, reopenDraft } = useRepairDrafts();
  // 이 작업에 보험수리·일반 수리가 들어 있는지 (작업현황판 「보험수리 · 일반 수리」에서 정함)
  const kinds = workKinds(row);
  const mixed = kinds.insurance && kinds.general;
  const insOnly = kinds.insurance && !kinds.general;
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<RepairDraft | null>(null);
  // 이 칸의 임시 수리 상태: 쓰는 중 / 이미 올림(연결됨·예전 기록) / 올린 수리이력이 지워짐 / 예전 다른 손님 작업
  const [state, setState] = useState<DraftState>({ kind: "none" });
  const [posted, setPosted] = useState<{ repair_date: string; total_cost: number | null; customer: string | null; machine: string | null } | null>(null);
  // 예전 다른 손님 작업이 남은 칸: 처음 저장할 때 비우고 새로 쓴다
  const [staleId, setStaleId] = useState<string | null>(null);
  const [staleName, setStaleName] = useState<string | null>(null);
  const [parts, setParts] = useState<RepairDraftPart[]>([]);
  const [description, setDescription] = useState("");
  const [laborCost, setLaborCost] = useState(0);
  const [operatingHours, setOperatingHours] = useState<number | null>(null);
  const [technician, setTechnician] = useState(row.수리기사 || "");
  const [draggedPartIndex, setDraggedPartIndex] = useState<number | null>(null);
  // 재고 기계 작업: 어느 화면에서 적었든 이 기계에 올라간 수리를 위에 같이 보여 준다
  const { repairs: stockRepairs, isLoading: stockLoading } = useStockRepairs(open && row._machineId ? [row._machineId] : []);
  const machineRepairs = row._machineId ? stockRepairs.get(row._machineId) ?? [] : [];
  const { data: machine } = useBoardMachine(open ? row._machineId : null);
  // 올라간 수리가 있으면 적던 내용이 있을 때만 아래 적는 칸을 펼친다
  const [writing, setWriting] = useState(false);

  const [newPartName, setNewPartName] = useState("");
  const [newPartCode, setNewPartCode] = useState("");
  const [newPartQty, setNewPartQty] = useState(1);
  const [newPartPrice, setNewPartPrice] = useState(0);
  const partPick = useRef("");
  // 새 부품을 보험으로 적을지 (보험+일반 작업에서만 고른다)
  const [newPartIns, setNewPartIns] = useState(false);
  const [sending, setSending] = useState(false);
  // 사진으로 부품 넣기
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoFiles, setPhotoFiles] = useState<File[] | null>(null);

  const loadDraft = useCallback(async () => {
    setLoading(true);
    try {
      const found = await fetchDraftWithParts(row._branch, row._rowIndex);
      const st = draftState(found, row.손님성명);
      setState(st);
      setPosted(null);
      setStaleId(st.kind === "stale" && found ? found.id : null);
      setStaleName(st.kind === "stale" && found ? found.customer_name : null);
      if (st.kind === "converted") {
        const { data: r } = await (supabase as any).from("repairs")
          .select("repair_date, total_cost, machines(model_name, serial_number, customers(name))")
          .eq("id", st.repairId).maybeSingle();
        if (r) setPosted({
          repair_date: r.repair_date, total_cost: r.total_cost,
          customer: r.machines?.customers?.name ?? null,
          machine: r.machines ? `${r.machines.model_name ?? ""} (${r.machines.serial_number ?? ""})` : null,
        });
      }
      const existing = st.kind === "stale" ? null : found;
      setWriting(draftHasContent(existing));
      if (existing) {
        setDraft(existing);
        setParts(existing.parts || []);
        setDescription(existing.description || "");
        setLaborCost(existing.labor_cost || 0);
        setOperatingHours(existing.operating_hours ?? row._hours ?? null);
        setTechnician(existing.technician || row.수리기사 || "");
      } else {
        setDraft(null);
        setParts([]);
        setDescription("");
        setLaborCost(0);
        setOperatingHours(row._hours ?? null);
        setTechnician(row.수리기사 || "");
      }
      setDraggedPartIndex(null);
    } catch {
      toast({ title: "불러오기 실패", variant: "destructive" });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row._branch, row._rowIndex, row.수리기사]);

  useEffect(() => {
    if (open) { loadDraft(); setNewPartIns(defaultPartInsurance(workKinds(row))); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loadDraft]);

  const rowFields = () => ({
    customer_name: row.손님성명,
    machine_type: row.기계,
    model: row.품목,
    technician,
  });

  /** 예전 다른 손님 작업이 남은 칸이면 먼저 비운다 (그 부품이 새 작업에 섞이지 않게) */
  const clearStale = async () => {
    if (!staleId) return;
    const fresh = await resetDraft.mutateAsync({ id: staleId, ...rowFields() });
    setStaleId(null);
    setDraft(fresh);
    setParts([]);
    setState({ kind: "open" });
  };

  /** 같은 칸에 새 작업으로 다시 쓰기 (이미 올린 수리이력은 그대로 둔다) */
  const startFresh = async () => {
    if (!draft) return;
    if ((state.kind === "converted" || state.kind === "legacy") && !(await confirmAction("이미 수리이력으로 올린 작업이에요.\n같은 수리를 또 올리면 손님에게 두 번 청구돼요.\n정말 다른 새 작업일 때만 「확인」을 눌러 주세요."))) return;
    try {
      const fresh = await resetDraft.mutateAsync({ id: draft.id, ...rowFields() });
      setDraft(fresh);
      setParts([]);
      setDescription("");
      setLaborCost(0);
      setOperatingHours(null);
      setPosted(null);
      setState({ kind: "open" });
    } catch (err: any) {
      toast({ title: "새로 적기를 못 했어요", description: err.message, variant: "destructive" });
    }
  };

  /** 올렸던 수리이력이 지워진 임시 수리를 부품째 다시 연다 */
  const reopen = async () => {
    if (!draft) return;
    try {
      await reopenDraft.mutateAsync(draft.id);
      setDraft({ ...draft, is_finalized: false });
      setState({ kind: "open" });
    } catch (err: any) {
      toast({ title: "다시 열지 못했어요", description: err.message, variant: "destructive" });
    }
  };

  const locked = state.kind === "converted" || state.kind === "legacy" || state.kind === "orphaned";

  // 찍어 온 사진이 있으면 불러온 뒤 바로 「사진으로 부품 넣기」를 연다
  useEffect(() => {
    if (!open || loading || !initialPhotos?.length || photoFiles === initialPhotos) return;
    setPhotoFiles(initialPhotos);
    if (locked) toast({ title: "이미 수리이력으로 올린 작업이에요", description: "부품은 수리이력에서 고치거나, 「다른 새 작업으로 다시 적기」 뒤에 넣어 주세요.", variant: "destructive" });
    else setPhotoOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loading, initialPhotos, locked]);

  /** 임시 수리가 없으면 만든다 (예전 다른 손님 작업이 남은 칸은 먼저 비운다) */
  const ensureDraft = async (): Promise<string> => {
    await clearStale();
    if (draft?.id && staleId == null) return draft.id;
    const result = await upsertDraft.mutateAsync({
      branch: row._branch,
      row_index: row._rowIndex,
      customer_name: row.손님성명,
      machine_type: row.기계,
      model: row.품목,
      technician,
      description,
      labor_cost: laborCost,
      operating_hours: operatingHours,
    });
    setDraft(result as RepairDraft);
    return result.id;
  };

  /** 사진으로 읽은 부품을 한꺼번에 넣는다 */
  const handleAddPhotoParts = async (list: PhotoPartLine[]) => {
    if (locked) throw new Error("이미 수리이력으로 올린 작업이에요");
    const draftId = await ensureDraft();
    for (const p of list) {
      await addDraftPart.mutateAsync({ draft_id: draftId, ...p, for_insurance: insOnly ? true : mixed ? newPartIns : false });
    }
    const updated = await fetchDraftWithParts(row._branch, row._rowIndex);
    if (updated) setParts(updated.parts || []);
    toast({ title: `부품 ${list.length}개를 넣었어요`, description: "수리가 끝나면 들어간 수량을 체크해 주세요." });
  };

  const handleSave = async () => {
    if (locked) return;
    setSaving(true);
    try {
      await clearStale();
      const result = await upsertDraft.mutateAsync({
        branch: row._branch,
        row_index: row._rowIndex,
        customer_name: row.손님성명,
        machine_type: row.기계,
        model: row.품목,
        technician,
        description,
        labor_cost: laborCost,
        operating_hours: operatingHours,
      });
      setDraft((prev) => (prev ? { ...prev, ...result } : result as RepairDraft));
      toast({ title: "임시 저장 완료" });
    } catch (err: any) {
      toast({ title: "저장 실패", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleAddPart = async () => {
    if (!newPartName.trim()) {
      toast({ title: "부품명을 입력하세요", variant: "destructive" });
      return;
    }

    if (locked) return;
    try { await clearStale(); } catch (err: any) {
      toast({ title: "부품 추가 실패", description: err.message, variant: "destructive" });
      return;
    }
    let draftId = draft?.id;
    if (!draftId) {
      const result = await upsertDraft.mutateAsync({
        branch: row._branch,
        row_index: row._rowIndex,
        customer_name: row.손님성명,
        machine_type: row.기계,
        model: row.품목,
        technician,
        description,
        labor_cost: laborCost,
        operating_hours: operatingHours,
      });
      draftId = result.id;
      setDraft(result as RepairDraft);
    }

    try {
      await addDraftPart.mutateAsync({
        draft_id: draftId,
        part_code: newPartCode || undefined,
        part_name: newPartName,
        quantity: newPartQty,
        unit_price: newPartPrice,
        for_insurance: insOnly ? true : mixed ? newPartIns : false,
      });
      const updated = await fetchDraftWithParts(row._branch, row._rowIndex);
      if (updated) setParts(updated.parts || []);
      partPick.current = "";
      setNewPartName("");
      setNewPartCode("");
      setNewPartQty(1);
      setNewPartPrice(0);
      toast({ title: "부품 추가됨" });
    } catch (err: any) {
      toast({ title: "부품 추가 실패", description: err.message, variant: "destructive" });
    }
  };

  const handleRemovePart = async (id: string) => {
    try {
      await removeDraftPart.mutateAsync(id);
      setParts((prev) => prev.filter((part) => part.id !== id));
    } catch {
      toast({ title: "삭제 실패", variant: "destructive" });
    }
  };

  /** 가져간 부품 중 수리에 들어간 수량 체크 (null = 확인 전) */
  const markUsed = async (part: RepairDraftPart, used_qty: number | null) => {
    setParts((prev) => prev.map((x) => (x.id === part.id ? { ...x, used_qty } : x)));
    try {
      await setDraftPartUsed.mutateAsync({ id: part.id, used_qty });
    } catch (err: any) {
      setParts((prev) => prev.map((x) => (x.id === part.id ? { ...x, used_qty: part.used_qty ?? null } : x)));
      toast({ title: "체크를 저장하지 못했어요", description: err.message, variant: "destructive" });
    }
  };

  /** 부품을 보험/일반으로 */
  const markKind = async (part: RepairDraftPart, for_insurance: boolean) => {
    if (!!part.for_insurance === for_insurance) return;
    setParts((prev) => prev.map((x) => (x.id === part.id ? { ...x, for_insurance } : x)));
    try {
      await setDraftPartKind.mutateAsync({ id: part.id, for_insurance });
    } catch (err: any) {
      setParts((prev) => prev.map((x) => (x.id === part.id ? { ...x, for_insurance: part.for_insurance } : x)));
      toast({ title: "보험/일반을 바꾸지 못했어요", description: err.message, variant: "destructive" });
    }
  };

  /** 보험 부품을 이어 둔 보험수리 견적에 넣는다 (한 번만, 같은 부품번호가 이미 있으면 건너뜀) */
  const sendToInsurance = async () => {
    const unsent = unsentInsuranceParts(parts);
    if (!unsent.length) return;
    if (!row._insuranceRepairId) {
      toast({ title: "먼저 보험수리 건을 이어 주세요", description: "이 작업과 이을 보험수리 건을 고르거나 새로 만든 뒤 넣을 수 있어요." });
      onOpenInsurance?.();
      return;
    }
    if (!(await confirmAction(`보험 부품 ${unsent.length}개를 보험수리 견적에 넣을까요?\n(견적에 같은 부품번호가 이미 있으면 수량을 늘리지 않고 건너뛰어요)`))) return;
    setSending(true);
    try {
      const r = await sendPartsToInsurance(row._insuranceRepairId, unsent);
      const updated = await fetchDraftWithParts(row._branch, row._rowIndex);
      if (updated) setParts(updated.parts || []);
      toast({
        title: r.added ? `보험 견적에 ${r.added}개 넣었어요` : "새로 넣은 부품은 없어요",
        description: [r.already ? `이미 견적에 있던 ${r.already}개는 건너뜀` : "", "보험수리 화면에서 단가·수량을 확인해 주세요"].filter(Boolean).join(" · "),
      });
    } catch (err: any) {
      toast({ title: "보험 견적에 넣지 못했어요", description: err.message, variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const handlePartSelect = (item: { part_code: string; part_name: string }) => {
    setNewPartCode(item.part_code);
    setNewPartName(item.part_name);
    // 손님께 받을 값을 채워 둔다 (수리 등록 창과 같은 값). 그사이 직접 적었거나 다른 부품을 골랐으면 두고, 못 읽으면 비워 둔다
    partPick.current = item.part_code;
    void fetchPartPrices([item.part_code])
      .then((m) => { const price = m.get(item.part_code)?.price; if (price && partPick.current === item.part_code) setNewPartPrice((v) => v || price); })
      .catch(() => {});
  };

  const handlePartDrop = (dropIndex: number) => {
    if (draggedPartIndex === null || draggedPartIndex === dropIndex) {
      setDraggedPartIndex(null);
      return;
    }

    setParts((prev) => reorderList(prev, draggedPartIndex, dropIndex));
    setDraggedPartIndex(null);
  };

  // 보험이 들어 있는 작업이면 손님 청구는 일반 부품 + 공임만 (보험을 끈 작업은 모든 부품이 일반)
  const cost = splitCost(kinds.insurance ? parts : parts.map((p) => ({ ...p, for_insurance: false })), laborCost);
  const partsCost = cost.generalParts; // 안 쓴 부품은 빼고
  const totalCost = cost.customerTotal;
  const unsentIns = kinds.insurance ? unsentInsuranceParts(parts) : [];

  /** 보험이 들어 있는 작업 안내 */
  const insuranceBanner = kinds.insurance && (
    <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 text-xs space-y-1.5">
      <p className="font-semibold text-sky-800 dark:text-sky-200 flex items-center gap-1.5 text-sm">
        <ShieldCheck className="h-4 w-4" />{mixed ? "보험수리 + 일반 수리 작업이에요" : "보험수리만 하는 작업이에요"}
      </p>
      <p className="text-sky-900/80 dark:text-sky-100/80">
        {mixed
          ? "부품마다 「일반」「보험」을 골라 주세요. 수리이력(손님 청구)에는 일반 부품과 공임만 넘어가고, 보험 부품은 보험수리 견적에 넣어요. 공임 칸에는 손님에게 받을 공임만 적어요."
          : "손님 청구(수리이력)로는 넘기지 않아요. 가져간 부품을 적고 「보험 견적에 넣기」를 누르면 이어 둔 보험수리 견적에 들어가요."}
      </p>
      {onOpenInsurance && (
        <Button size="sm" variant="outline" className="h-8 gap-1 bg-card" onClick={onOpenInsurance}>
          <ShieldCheck className="h-3.5 w-3.5" />{row._insuranceRepairId ? "보험수리 건 보기" : "보험수리 건 잇기·만들기"}
        </Button>
      )}
    </div>
  );

  /** 이 기계에 올라간 수리 (재고 기계 작업). 있으면 적는 칸은 접어 둔다 */
  const recorded = machineRepairs.length > 0;
  /** 이미 올린 것과 다른 수리를 이 기계에 하나 더: 적던 내용 없이 수리 등록 창을 연다 */
  const addAnother = onTransferToRepair && row._machineId ? () => {
    onTransferToRepair({ technician, operatingHours: operatingHours ?? undefined, machineId: row._machineId, branch: row._branch, sourceLabel: "작업현황판 재고" });
    onClose();
  } : undefined;
  const panel = recorded && (
    <StockRepairPanel row={row} repairs={machineRepairs} draft={state.kind === "stale" ? null : draft} parts={parts} technician={technician} hours={operatingHours}
      used={machine?.machine_type === "중고기계"} onChanged={() => void loadDraft()} onAdd={addAnother} />
  );
  // 확인한 수리가 이 기계 기록에 있으면 「이미 올렸어요」 안내 대신 기록을 바로 보여 준다
  const linkedHere = state.kind === "converted" && machineRepairs.some((r) => r.id === state.repairId);
  const folded = recorded && !writing && (state.kind === "none" || state.kind === "open");

  return (
    <>
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-left">
            <Wrench className="h-5 w-5 shrink-0" />
            수리 내역 — {row.손님성명}
          </DialogTitle>
          {row._machineId && <p className="text-left text-sm text-muted-foreground">{[row.기계, row.품목, row.제조번호].filter(Boolean).join(" · ")}</p>}
        </DialogHeader>

        {!loading && panel}
        {!loading && row._machineId && !recorded && !stockLoading && !locked && (
          <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">이 기계에 올라간 수리 기록은 아직 없어요. 여기 적고 「수리이력으로 전환」을 누르거나, 수리이력·중고기계에서 바로 적어도 이 창에 같이 보여요.</p>
        )}

        {loading || (row._machineId && stockLoading) ? (
          <div className="py-8 text-center text-muted-foreground">불러오는 중...</div>
        ) : linkedHere ? (unsentIns.length > 0 && insuranceBanner) : folded ? (
          <button type="button" onClick={() => setWriting(true)} className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed text-sm text-muted-foreground hover:text-foreground">
            <Package className="h-4 w-4" />가져간 부품·메모 적어 두기
          </button>
        ) : state.kind === "converted" || state.kind === "legacy" ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm space-y-1">
              <p className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />이미 수리이력으로 올렸어요
              </p>
              {state.kind === "legacy" ? (
                <p className="text-xs">예전에 올린 작업이라 연결된 수리이력 번호는 남아 있지 않아요. 삭제된 것이 아니니 같은 수리를 다시 올리지 마세요.</p>
              ) : posted ? (
                <p className="text-xs">
                  {posted.repair_date} · {posted.customer ?? "재고 기계"} · {posted.machine ?? "-"} · {(posted.total_cost ?? 0).toLocaleString()}원
                </p>
              ) : <p className="text-xs text-muted-foreground">올린 수리이력을 불러오지 못했어요.</p>}
              <p className="text-xs text-muted-foreground">
                같은 작업을 또 올리면 손님에게 두 번 청구돼요. 고칠 게 있으면 수리이력에서 그 수리를 고쳐 주세요.
              </p>
            </div>
            {posted?.customer && row.손님성명 && !sameName(posted.customer, row.손님성명) && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-1">
                <p className="font-semibold flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" />다른 고객에게 올라갔어요</p>
                <p>올린 수리이력의 고객은 「{posted.customer}」인데, 작업현황판 손님은 「{row.손님성명}」이에요. 수리이력에서 그 수리를 지우면 이 임시 수리를 다시 열어 맞는 고객으로 올릴 수 있어요.</p>
              </div>
            )}
            {unsentIns.length > 0 && insuranceBanner}
            <Button variant="outline" size="sm" className="gap-1" onClick={() => void startFresh()} disabled={resetDraft.isPending}>
              <Plus className="h-3.5 w-3.5" />다른 새 작업으로 다시 적기
            </Button>
          </div>
        ) : state.kind === "orphaned" ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm space-y-1">
              <p className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4" />올렸던 수리이력이 지워졌어요
              </p>
              <p className="text-xs">
                이 임시 수리({parts.length ? `부품 ${parts.length}개` : "부품 없음"}{laborCost ? ` · 공임 ${laborCost.toLocaleString()}원` : ""})를 다시 열어 고친 뒤 올리거나, 새 작업으로 비울 수 있어요.
              </p>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Button size="sm" className="gap-1" onClick={() => void reopen()} disabled={reopenDraft.isPending}>
                <RotateCcw className="h-3.5 w-3.5" />다시 열기
              </Button>
              <Button size="sm" variant="outline" onClick={() => void startFresh()} disabled={resetDraft.isPending}>새 작업으로 비우기</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {recorded && <p className="border-t pt-3 text-sm font-bold">현황판에 적어 둔 내용 <span className="font-normal text-muted-foreground">(아직 수리이력에 안 올림)</span></p>}
            {insuranceBanner}
            {state.kind === "stale" && (
              <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                이 칸에 예전 작업{staleName ? `(${staleName})` : ""}의 임시 수리가 남아 있었어요. 새 작업으로 비우고 적어요.
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">기계</Label>
                <p className="text-sm font-medium">{row.기계} {row.품목}</p>
              </div>
              <div>
                <Label className="text-xs">수리기사</Label>
                <StaffPicker multiple value={technician} onChange={setTechnician} placeholder="기사 선택" className="h-9" />
              </div>
              <div>
                <Label className="text-xs">사용시간 (Hr)</Label>
                <Input
                  type="number"
                  value={operatingHours ?? ""}
                  onChange={(e) => setOperatingHours(e.target.value ? Number(e.target.value) : null)}
                  placeholder="예: 1500"
                  className="h-9"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">수리 내역</Label>
                {row._diagnosis && !description.trim() && (
                  <button type="button" className="min-h-9 text-xs font-semibold text-primary" onClick={() => setDescription(row._diagnosis!)}>진단에 적은 말 가져오기</button>
                )}
              </div>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="수리 내용을 기록하세요..."
              />
            </div>

            <Separator />

            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <Label className="text-xs font-semibold flex items-center gap-1.5">
                  <Package className="h-3.5 w-3.5" /> 가져간 부품
                </Label>
                {parts.length > 0 && (
                  <span className="text-[11px] text-muted-foreground">핸들을 드래그해서 순서를 바꿀 수 있습니다</span>
                )}
              </div>

              {parts.length > 0 && (
                <div className="space-y-1.5 mb-3 max-h-[220px] overflow-y-auto">
                  {parts.map((part, index) => (
                    <div
                      key={part.id}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={() => handlePartDrop(index)}
                      className={`flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-sm ${
                        draggedPartIndex === index ? "bg-accent/60 border-primary/30" : "bg-muted/40"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                      <div
                        draggable
                        onDragStart={() => setDraggedPartIndex(index)}
                        onDragEnd={() => setDraggedPartIndex(null)}
                        className="shrink-0 cursor-grab rounded-md p-1 text-muted-foreground hover:bg-accent active:cursor-grabbing"
                        title="드래그하여 순서 변경"
                      >
                        <GripVertical className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        {part.part_code && (
                          <span className="font-mono text-xs text-muted-foreground">[{part.part_code}] </span>
                        )}
                        <span className="font-medium">{part.part_name}</span>
                      </div>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {part.quantity}개 × {part.unit_price.toLocaleString()}원
                      </span>
                      <button onClick={() => handleRemovePart(part.id)} className="p-1 hover:bg-destructive/10 rounded">
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </button>
                      </div>
                      <div className="flex items-center gap-1.5 pl-7 flex-wrap">
                        <span className="text-[11px] text-muted-foreground mr-0.5">수리에</span>
                        {([["들어감", part.quantity], ["안 씀", 0]] as const).map(([label, q]) => {
                          const on = part.used_qty != null && (q === 0 ? part.used_qty === 0 : part.used_qty > 0);
                          return (
                            <button key={label} type="button" onClick={() => markUsed(part, on ? null : q)}
                              className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold border",
                                on ? (q === 0 ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40") : "text-muted-foreground")}>
                              {label}
                            </button>
                          );
                        })}
                        {part.quantity > 1 && part.used_qty != null && part.used_qty > 0 && (
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Input type="number" min={1} max={part.quantity} value={part.used_qty}
                              onChange={(e) => { const v = Math.max(1, Math.min(part.quantity, Number(e.target.value) || 1)); markUsed(part, v); }}
                              className="h-7 w-14 text-xs px-1.5" aria-label="들어간 수량" />/ {part.quantity}개
                          </span>
                        )}
                        {part.used_qty == null && <span className="text-[11px] text-muted-foreground">확인 전</span>}
                      </div>
                      {kinds.insurance && (
                        <div className="flex items-center gap-1.5 pl-7 flex-wrap">
                          {isSent(part) ? (
                            <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-sky-500/15 text-sky-800 dark:text-sky-200">
                              <ShieldCheck className="h-3 w-3" />보험 견적에 넣음
                            </span>
                          ) : (<>
                            <span className="text-[11px] text-muted-foreground mr-0.5">청구</span>
                            {([[false, "일반 (손님)"], [true, "보험"]] as const).map(([ins, label]) => {
                              const on = !!part.for_insurance === ins;
                              return (
                                <button key={label} type="button" onClick={() => void markKind(part, ins)} aria-pressed={on}
                                  className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold border",
                                    on ? (ins ? "bg-sky-500/15 text-sky-800 dark:text-sky-200 border-sky-500/40" : "bg-primary/10 text-primary border-primary/40") : "text-muted-foreground")}>
                                  {label}
                                </button>
                              );
                            })}
                          </>)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {parts.length > 0 && (
                <p className="text-[11px] text-muted-foreground mb-3 -mt-1">
                  수리가 끝나면 들어간 것은 「들어감」, 안 쓴 것은 「안 씀」으로 체크하세요. 수리이력에는 들어간 수량만 넘어가요.
                  {uncheckedCount(parts) > 0 && <> · 확인 전 {uncheckedCount(parts)}개</>}
                  {leftoverText(parts) && <span className="block text-amber-700 dark:text-amber-300 font-medium">다시 넣을 부품: {leftoverText(parts)}</span>}
                </p>
              )}

              <div className="border rounded-lg p-3 space-y-2 bg-muted/20">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-medium text-muted-foreground">부품 추가</p>
                  <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={locked} onClick={() => { setPhotoFiles(null); setPhotoOpen(true); }}>
                    <Camera className="h-3.5 w-3.5" /> 사진으로 넣기
                  </Button>
                  {mixed && (
                    <div className="flex items-center gap-1" role="radiogroup" aria-label="새 부품 청구">
                      {([[false, "일반 (손님)"], [true, "보험"]] as const).map(([ins, label]) => (
                        <button key={label} type="button" role="radio" aria-checked={newPartIns === ins} onClick={() => setNewPartIns(ins)}
                          className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold border",
                            newPartIns === ins ? (ins ? "bg-sky-500/15 text-sky-800 dark:text-sky-200 border-sky-500/40" : "bg-primary/10 text-primary border-primary/40") : "text-muted-foreground")}>
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                  {insOnly && <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">보험 부품으로 적혀요</span>}
                </div>
                <PartCodeAutocomplete
                  branch={row._branch}
                  onSelect={handlePartSelect}
                  placeholder="부품 검색 (3자리 이상)..."
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Input
                      value={newPartCode}
                      onChange={(e) => setNewPartCode(e.target.value)}
                      placeholder="부품코드"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Input
                      value={newPartName}
                      onChange={(e) => setNewPartName(e.target.value)}
                      placeholder="부품명 *"
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Input
                      type="number"
                      value={newPartQty}
                      onChange={(e) => setNewPartQty(Number(e.target.value) || 1)}
                      placeholder="수량"
                      className="h-8 text-xs"
                      min={1}
                    />
                  </div>
                  <div>
                    <Input
                      type="number"
                      value={newPartPrice || ""}
                      onChange={(e) => setNewPartPrice(Number(e.target.value) || 0)}
                      placeholder="단가"
                      className="h-8 text-xs"
                    />
                  </div>
                  <Button size="sm" variant="outline" onClick={handleAddPart} className="h-8 text-xs">
                    <Plus className="h-3.5 w-3.5 mr-1" /> 추가
                  </Button>
                </div>
              </div>
            </div>

            <Separator />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">공임비</Label>
                <Input
                  type="number"
                  value={laborCost || ""}
                  onChange={(e) => setLaborCost(Number(e.target.value) || 0)}
                  placeholder="공임비 (원)"
                />
              </div>
              <div className="flex flex-col justify-end">
                <Label className="text-xs">{kinds.insurance ? (insOnly ? "손님 청구 없음" : "손님 청구 (일반 수리)") : "총 비용"}</Label>
                <p className="text-lg font-bold text-primary">{insOnly ? "-" : `${totalCost.toLocaleString()}원`}</p>
                {!insOnly && <p className="text-[10px] text-muted-foreground">{kinds.insurance ? "일반 부품" : "부품비"} {partsCost.toLocaleString()} + 공임 {laborCost.toLocaleString()}</p>}
                {kinds.insurance && <p className="text-[10px] text-sky-700 dark:text-sky-300">보험 부품 {cost.insuranceParts.toLocaleString()}원 (보험 견적으로)</p>}
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 flex-wrap">
          <Button variant="outline" onClick={onClose}>닫기</Button>
          {kinds.insurance && unsentIns.length > 0 && draft && (
            <Button variant="outline" className="border-sky-500/50 text-sky-800 dark:text-sky-200" onClick={() => void sendToInsurance()} disabled={loading || sending}>
              <ShieldCheck className="h-4 w-4 mr-1" />
              {sending ? "넣는 중..." : `보험 견적에 넣기 (${unsentIns.length})`}
            </Button>
          )}
          {/* 방금 처음 저장한 내역은 state 가 아직 none 이다: 창을 닫았다 열지 않아도 바로 넘길 수 있게 */}
          {onTransferToRepair && draft && (state.kind === "open" || state.kind === "none") && kinds.general && !folded && (
            <Button
              variant="secondary"
              onClick={async () => {
                const prefill: DraftPrefill = {
                  technician,
                  repairContent: description,
                  laborCost,
                  operatingHours: operatingHours ?? undefined,
                  notes: `[작업현황판] ${row.손님성명} - ${row.기계} ${row.품목}${mixed ? " · 일반 수리분 (보험수리는 따로)" : ""}`,
                  draftId: draft.id,
                  customerName: row.손님성명,
                  customerPhone: row.전화번호,
                  machineType: row.기계,
                  model: row.품목,
                  serial: row.제조번호 || undefined,
                  // 보험이 들어 있는 작업은 일반 부품만 (보험 부품은 보험 견적으로)
                  parts: kinds.insurance ? generalPartsForRepair(parts) : partsForRepair(parts),
                  // 재고 기계 작업: 손님 없이 이 기계로 (재고 수리 — 청구 없음)
                  ...(row._machineId ? { machineId: row._machineId, sourceLabel: "작업현황판 재고" } : {}),
                  branch: row._branch,
                };
                if (recorded && !(await confirmAction(`이 기계에는 이미 올라간 수리가 있어요.\n같은 수리면 취소하고 위에서 「맞아요, 확인했어요」를 눌러 주세요.\n\n다른 수리로 하나 더 올릴까요?`))) return;
                const unchecked = uncheckedCount(parts);
                if (unchecked > 0 && !(await confirmAction(`확인 안 한 부품 ${unchecked}개는 다 들어간 것으로 넘길까요?`))) return;
                const back = leftoverText(parts);
                onTransferToRepair(prefill);
                if (back) toast({ title: "안 쓴 부품은 창고에 다시 넣어 주세요", description: back });
                onClose();
              }}
              disabled={loading}
            >
              <ArrowRightCircle className="h-4 w-4 mr-1" />
              {mixed ? "일반 수리만 수리이력으로" : recorded ? "다른 수리로 올리기" : "수리이력으로 전환"}
            </Button>
          )}
          {!locked && !folded && <Button onClick={handleSave} disabled={saving || loading}>
            <Save className="h-4 w-4 mr-1" />
            {saving ? "저장 중..." : "임시 저장"}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <PartPhotoDialog
      open={photoOpen}
      onOpenChange={setPhotoOpen}
      initialFiles={photoFiles}
      existingCodes={parts.map((p) => p.part_code).filter((c): c is string => !!c)}
      onAdd={handleAddPhotoParts}
      target={`${row.손님성명 || "손님"} · ${[row.기계, row.품목].filter(Boolean).join(" ")} 수리내역에 넣어요`}
    />
    </>
  );
}
