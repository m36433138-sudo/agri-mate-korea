import { useState, useEffect, useCallback } from "react";
import { SheetRow } from "@/types/operations";
import { useRepairDrafts, RepairDraft, RepairDraftPart } from "@/hooks/useRepairDrafts";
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
import PartCodeAutocomplete from "@/components/PartCodeAutocomplete";
import { Trash2, Save, Plus, Package, Wrench, ArrowRightCircle, GripVertical } from "lucide-react";
import type { DraftPrefill } from "@/components/RepairInputModal";
import { leftoverText, partsForRepair, uncheckedCount, usedQty } from "@/lib/draftParts";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onClose: () => void;
  row: SheetRow;
  onTransferToRepair?: (prefill: DraftPrefill) => void;
}

const reorderList = <T,>(items: T[], fromIndex: number, toIndex: number) => {
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
};

export function RepairDraftModal({ open, onClose, row, onTransferToRepair }: Props) {
  const { fetchDraftWithParts, upsertDraft, addDraftPart, removeDraftPart, setDraftPartUsed } = useRepairDrafts();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<RepairDraft | null>(null);
  const [parts, setParts] = useState<RepairDraftPart[]>([]);
  const [description, setDescription] = useState("");
  const [laborCost, setLaborCost] = useState(0);
  const [operatingHours, setOperatingHours] = useState<number | null>(null);
  const [technician, setTechnician] = useState(row.수리기사 || "");
  const [draggedPartIndex, setDraggedPartIndex] = useState<number | null>(null);

  const [newPartName, setNewPartName] = useState("");
  const [newPartCode, setNewPartCode] = useState("");
  const [newPartQty, setNewPartQty] = useState(1);
  const [newPartPrice, setNewPartPrice] = useState(0);

  const loadDraft = useCallback(async () => {
    setLoading(true);
    try {
      const existing = await fetchDraftWithParts(row._branch, row._rowIndex);
      if (existing) {
        setDraft(existing);
        setParts(existing.parts || []);
        setDescription(existing.description || "");
        setLaborCost(existing.labor_cost || 0);
        setOperatingHours(existing.operating_hours ?? null);
        setTechnician(existing.technician || row.수리기사 || "");
      } else {
        setDraft(null);
        setParts([]);
        setDescription("");
        setLaborCost(0);
        setOperatingHours(null);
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
    if (open) loadDraft();
  }, [open, loadDraft]);

  const handleSave = async () => {
    setSaving(true);
    try {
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
      });
      const updated = await fetchDraftWithParts(row._branch, row._rowIndex);
      if (updated) setParts(updated.parts || []);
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

  const handlePartSelect = (item: { part_code: string; part_name: string }) => {
    setNewPartCode(item.part_code);
    setNewPartName(item.part_name);
  };

  const handlePartDrop = (dropIndex: number) => {
    if (draggedPartIndex === null || draggedPartIndex === dropIndex) {
      setDraggedPartIndex(null);
      return;
    }

    setParts((prev) => reorderList(prev, draggedPartIndex, dropIndex));
    setDraggedPartIndex(null);
  };

  const partsCost = parts.reduce((sum, part) => sum + usedQty(part) * part.unit_price, 0); // 안 쓴 부품은 빼고
  const totalCost = partsCost + laborCost;

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wrench className="h-5 w-5" />
            수리 내역 — {row.손님성명}
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="py-8 text-center text-muted-foreground">불러오는 중...</div>
        ) : (
          <div className="space-y-4">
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
              <Label className="text-xs">수리 내역</Label>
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
                <p className="text-xs font-medium text-muted-foreground">부품 추가</p>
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
                <Label className="text-xs">총 비용</Label>
                <p className="text-lg font-bold text-primary">{totalCost.toLocaleString()}원</p>
                <p className="text-[10px] text-muted-foreground">부품비 {partsCost.toLocaleString()} + 공임 {laborCost.toLocaleString()}</p>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 flex-wrap">
          <Button variant="outline" onClick={onClose}>닫기</Button>
          {onTransferToRepair && draft && (
            <Button
              variant="secondary"
              onClick={() => {
                const prefill: DraftPrefill = {
                  technician,
                  repairContent: description,
                  laborCost,
                  operatingHours: operatingHours ?? undefined,
                  notes: `[작업현황판] ${row.손님성명} - ${row.기계} ${row.품목}`,
                  draftId: draft.id,
                  customerName: row.손님성명,
                  customerPhone: row.전화번호,
                  machineType: row.기계,
                  model: row.품목,
                  parts: partsForRepair(parts),
                  // 재고 기계 작업: 손님 없이 이 기계로 (재고 수리 — 청구 없음)
                  ...(row._machineId ? { machineId: row._machineId, sourceLabel: "작업현황판 재고" } : {}),
                };
                const unchecked = uncheckedCount(parts);
                if (unchecked > 0 && !confirm(`확인 안 한 부품 ${unchecked}개는 다 들어간 것으로 넘길까요?`)) return;
                const back = leftoverText(parts);
                onTransferToRepair(prefill);
                if (back) toast({ title: "안 쓴 부품은 창고에 다시 넣어 주세요", description: back });
                onClose();
              }}
              disabled={loading}
            >
              <ArrowRightCircle className="h-4 w-4 mr-1" />
              수리이력으로 전환
            </Button>
          )}
          <Button onClick={handleSave} disabled={saving || loading}>
            <Save className="h-4 w-4 mr-1" />
            {saving ? "저장 중..." : "임시 저장"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
