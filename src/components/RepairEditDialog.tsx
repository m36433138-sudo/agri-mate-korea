import { invalidateRepairViews } from "@/lib/serviceLinks";
import { useCallback, useEffect, useRef, useState } from "react";
import { StaffPicker } from "@/components/StaffPicker";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { PostingChecks } from "@/components/repairs/PostingBadges";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { UNSAVED_CONFIRM, useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import { COST_QUERY_KEYS } from "@/components/machines/costData";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, Search, Map as MapIcon, Camera, Gift, Lock } from "lucide-react";
import RepairPhotoPartsDialog from "@/components/repair/RepairPhotoPartsDialog";
import type { EstimateItem } from "@/lib/insuranceEstimate";
import EstimateDiagramPicker from "@/components/insurance/EstimateDiagramPicker";
import { fetchPartPrices } from "@/lib/diagramInventory";
import { mergeDiagramParts, rowsToPanelItems } from "@/lib/repairDiagramParts";
import LastModifiedInfo from "@/components/LastModifiedInfo";
import { formatPrice } from "@/lib/formatters";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BillCustomerPicker } from "@/components/customers/BillCustomerPicker";
import { useBillOptions } from "@/components/customers/sharedMachineData";
import { billCustomerForSave } from "@/lib/billCustomer";
import { samePartRows } from "@/lib/repairPartsDiff";
import { isClosedDate, krDate } from "@/lib/monthClose";
import { useCloseState } from "@/components/accounting/closeData";
import { StockRepairPlaces } from "@/components/operations/StockRepairPlaces";

type PartRow = {
  key: string;
  part_id: string; // uuid if from parts table, else empty for manual
  part_name: string;
  part_number: string;
  unit: string;
  quantity: number;
  unit_price: number;
  branch: "장흥" | "강진";
};

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  repair: any | null;
  /** 열면서 덧붙일 부품 (방문수리 라벨 사진에서 읽은 것). 저장 안 한 변경으로 잡혀 닫을 때 묻는다 */
  addParts?: { part_code: string; part_name: string; quantity: number; unit_price: number }[] | null;
  /** 새로 넣는 부품을 뺄 창고 (작업현황판 지점). 안 주면 장흥 */
  branch?: "장흥" | "강진";
};

export default function RepairEditDialog({ open, onOpenChange, repair, addParts, branch }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [repairDate, setRepairDate] = useState("");
  const [repairContent, setRepairContent] = useState("");
  const [technician, setTechnician] = useState("");
  const [laborCost, setLaborCost] = useState("");
  const [operatingHours, setOperatingHours] = useState("");
  const [notes, setNotes] = useState("");
  const [accountingPosted, setAccountingPosted] = useState(false);
  const [ydsPosted, setYdsPosted] = useState(false);
  const [isFree, setIsFree] = useState(false);
  const [freeReason, setFreeReason] = useState("");
  const [stockRepair, setStockRepair] = useState(false);
  // 수리비 청구 고객 (비면 기계 주인). 법인·가족처럼 계산만 따로 하는 고객으로 바꿀 수 있다
  const [billId, setBillId] = useState<string | null>(null);
  const bill = useBillOptions(repair?.machine_id ?? null, open && !!repair?.machine_id);

  const [partRows, setPartRows] = useState<PartRow[]>([]);
  const [defaultBranch, setDefaultBranch] = useState<"장흥" | "강진">(branch ?? "장흥");
  const [partSearch, setPartSearch] = useState("");
  const [partOpen, setPartOpen] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualNumber, setManualNumber] = useState("");
  const [manualQty, setManualQty] = useState("1");
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  // 기존 부품 목록을 다 불러온 뒤의 값을 "변경 없음" 기준으로 삼는다
  const [partsLoaded, setPartsLoaded] = useState(false);


  const { data: existingParts } = useQuery({
    queryKey: ["repair-parts-edit", repair?.id],
    enabled: open && !!repair?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("repair_parts")
        .select("id, part_id, quantity, unit_price, branch, parts(id, part_name, part_number, unit)")
        .eq("repair_id", repair!.id);
      if (error) throw error;
      return data || [];
    },
  });

  const { data: partSearchResults = [] } = useQuery({
    queryKey: ["parts-search-edit", partSearch],
    enabled: open && partSearch.length >= 2,
    queryFn: async () => {
      const like = `%${partSearch}%`;
      const { data, error } = await supabase
        .from("parts")
        .select("id, part_name, part_number, unit")
        .or(`part_name.ilike.${like},part_number.ilike.${like}`)
        .limit(15);
      if (error) throw error;
      return data || [];
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    if (open && repair) {
      setRepairDate(repair.repair_date || "");
      setRepairContent(repair.repair_content || "");
      setTechnician(repair.technician || "");
      setLaborCost(repair.labor_cost ? String(repair.labor_cost) : "");
      setOperatingHours(repair.operating_hours ? String(repair.operating_hours) : "");
      setNotes(repair.notes || "");
      setAccountingPosted(!!repair.accounting_posted);
      setYdsPosted(!!repair.yds_posted);
      setIsFree(!!repair.is_free_service);
      setFreeReason(repair.free_reason ?? "");
      setStockRepair(!!repair.stock_repair);
      setBillId(repair.bill_customer_id ?? null);
      setPartSearch("");
      setManualName("");
      setManualNumber("");
      setManualQty("1");
    }
    if (!open) setPartsLoaded(false);
  }, [open, repair]);

  useEffect(() => {
    // 다시 열 때도(캐시가 같아도) 저장된 부품 목록으로 되돌린다
    if (open && existingParts) {
      setPartRows(
        existingParts.map((rp: any) => ({
          key: rp.id,
          part_id: rp.part_id,
          part_name: rp.parts?.part_name || "",
          part_number: rp.parts?.part_number || "",
          unit: rp.parts?.unit || "개",
          quantity: rp.quantity ?? 1,
          unit_price: Number(rp.unit_price) || 0,
          branch: (rp.branch === "강진" ? "강진" : "장흥") as "장흥" | "강진",
        }))
      );
      setPartsLoaded(true);
    }
  }, [existingParts, open]);

  const addFromSearch = async (p: any) => {
    // 매출가는 inventory(부품관리)에서 최신 값을 조회
    let unitPrice = 0;
    if (p.part_number) {
      const { data: inv } = await supabase
        .from("inventory")
        .select("sales_price")
        .eq("part_code", p.part_number)
        .not("sales_price", "is", null)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      unitPrice = Number(inv?.sales_price) || 0;
      if (!unitPrice) {
        // 부품관리에 매출가가 없으면 얀마 공급가표 기준 매출가
        try { unitPrice = (await fetchPartPrices([p.part_number])).get(p.part_number)?.price ?? 0; } catch { /* 직접 입력 */ }
      }
    }
    setPartRows((prev) => {
      const idx = prev.findIndex((r) => r.part_id === p.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          quantity: next[idx].quantity + 1,
          unit_price: next[idx].unit_price || unitPrice,
        };
        return next;
      }
      return [
        ...prev,
        {
          key: `new-${crypto.randomUUID()}`,
          part_id: p.id,
          part_name: p.part_name,
          part_number: p.part_number || "",
          unit: p.unit || "개",
          quantity: 1,
          unit_price: unitPrice,
          branch: defaultBranch,
        },
      ];
    });
    setPartSearch("");
    setPartOpen(false);
  };

  const addManual = () => {
    if (!manualName.trim()) {
      toast({ title: "부품명을 입력하세요", variant: "destructive" });
      return;
    }
    setPartRows((prev) => [
      ...prev,
      {
        key: `manual-${crypto.randomUUID()}`,
        part_id: "",
        part_name: manualName.trim(),
        part_number: manualNumber.trim(),
        unit: "개",
        quantity: parseInt(manualQty) || 1,
        unit_price: 0,
        branch: defaultBranch,
      },
    ]);
    setManualName("");
    setManualNumber("");
    setManualQty("1");
  };

  const updateQty = (key: string, qty: number) => {
    setPartRows((prev) => prev.map((r) => (r.key === key ? { ...r, quantity: qty } : r)));
  };

  const updateUnitPrice = (key: string, price: number) => {
    setPartRows((prev) => prev.map((r) => (r.key === key ? { ...r, unit_price: price } : r)));
  };

  const updateBranch = (key: string, branch: "장흥" | "강진") => {
    setPartRows((prev) => prev.map((r) => (r.key === key ? { ...r, branch } : r)));
  };

  const removeRow = (key: string) => {
    setPartRows((prev) => prev.filter((r) => r.key !== key));
  };

  const laborCostNum = parseInt(laborCost) || 0;
  const addPickedParts = (picked: EstimateItem[]) =>
    setPartRows((prev) =>
      mergeDiagramParts(prev, picked, (it) => ({
        key: `diag-${it.key}`,
        part_id: "",
        part_name: it.part_name || it.part_code,
        part_number: it.part_code,
        unit: "개",
        quantity: it.quantity,
        unit_price: it.unit_price,
        branch: defaultBranch,
      })),
    );
  const partsSubtotal = partRows.reduce((sum, r) => sum + (Number(r.unit_price) || 0) * (Number(r.quantity) || 0), 0);
  const totalCost = laborCostNum + partsSubtotal;

  // 월마감: 마감한 날짜의 수리는 날짜·금액·부품·청구 고객을 못 바꾼다 (DB가 막음, 여기선 미리 알려 줌)
  const { data: closeState } = useCloseState(open);
  const closedRepair = !!repair && isClosedDate(repair.repair_date, closeState);
  const partsUnchanged = partsLoaded && samePartRows(existingParts, partRows);
  const moneyUnchanged = !!repair
    && repairDate === (repair.repair_date || "")
    && laborCostNum === (Number(repair.labor_cost) || 0)
    && isFree === !!repair.is_free_service
    && stockRepair === !!repair.stock_repair
    && (!("bill_customer_id" in repair) || billId === (repair.bill_customer_id ?? null))
    && partsUnchanged;
  const closedBlocked = closedRepair && !moneyUnchanged;

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!repair) return;
      const money = {
        repair_date: repairDate,
        labor_cost: laborCostNum,
        total_cost: isFree ? 0 : totalCost,
        is_free_service: isFree,
        waived_amount: isFree ? totalCost : 0,
        stock_repair: stockRepair,
        // 청구 고객을 모르는 화면에서 열었으면(값이 안 넘어옴) 그대로 둔다
        ...("bill_customer_id" in repair ? { bill_customer_id: stockRepair ? null : billCustomerForSave(billId, bill.owner?.id) } : {}),
      };
      const { error } = await supabase
        .from("repairs")
        .update({
          // 마감한 수리는 금액 칸을 아예 보내지 않는다 (예전 합계가 다시 계산한 값과 조금 달라도 내용·메모는 고쳐지게)
          ...(closedRepair && moneyUnchanged ? {} : money),
          repair_content: repairContent,
          technician: technician || null,
          free_reason: isFree ? freeReason.trim() || null : null,
          operating_hours: parseInt(operatingHours) || null,
          notes: notes || null,
          accounting_posted: accountingPosted,
          // YDS 값을 모르는 화면에서 열었으면(값이 안 넘어옴) 그대로 둔다
          ...("yds_posted" in repair ? { yds_posted: ydsPosted } : {}),
        } as never)
        .eq("id", repair.id);
      if (error) throw error;

      // 부품을 안 바꿨으면 지우고 다시 넣지 않는다 (재고 기록·원장 줄이 다시 생기지 않게)
      if (partsUnchanged) return;

      // Resolve parts: create rows in `parts` for manual entries
      const resolved: any[] = [];
      for (const row of partRows) {
        let partId = row.part_id;
        if (!partId) {
          // find or create by part_number if provided, else by name
          const query = supabase.from("parts").select("id").limit(1);
          const { data: existing } = row.part_number
            ? await query.eq("part_number", row.part_number).maybeSingle()
            : await query.eq("part_name", row.part_name).maybeSingle();

          if (existing) {
            partId = existing.id;
          } else {
            const { data: created, error: createError } = await supabase
              .from("parts")
              .insert({
                part_number: row.part_number || `MANUAL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                part_name: row.part_name,
                unit: row.unit || "개",
              })
              .select("id")
              .single();
            if (createError) throw createError;
            partId = created.id;
          }
        }
        resolved.push({
          repair_id: repair.id,
          part_id: partId,
          quantity: row.quantity || 1,
          unit_price: Number(row.unit_price) || 0,
          branch: row.branch || defaultBranch,
          notes: null,
          _partNumber: row.part_number,
        });
      }

      // Replace existing repair_parts
      const { error: delError } = await supabase.from("repair_parts").delete().eq("repair_id", repair.id);
      if (delError) throw delError;

      if (resolved.length > 0) {
        const insertPayload = resolved.map(({ _partNumber, ...rest }: any) => rest);
        const { error: insError } = await supabase.from("repair_parts").insert(insertPayload);
        if (insError) throw insError;

        // 재고 마이너스 확인
        const negatives: string[] = [];
        const seen = new Set<string>();
        for (const rp of resolved) {
          if (!rp._partNumber) continue;
          const key = `${rp._partNumber}::${rp.branch}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const { data: invRow } = await supabase
            .from("inventory")
            .select("part_code, part_name, quantity, branch")
            .eq("part_code", rp._partNumber)
            .eq("branch", rp.branch)
            .maybeSingle();
          if (invRow && Number(invRow.quantity) < 0) {
            negatives.push(`[${invRow.branch}] ${invRow.part_code} ${invRow.part_name} (${invRow.quantity})`);
          }
        }
        if (negatives.length > 0) {
          toast({
            title: "재고 수량을 확인해주세요",
            description: `다음 부품의 재고가 마이너스입니다:\n${negatives.join("\n")}`,
            variant: "destructive",
          });
        }
      }
    },
    onSuccess: () => {
      invalidateRepairViews(qc);
      qc.invalidateQueries({ queryKey: ["repair-parts-edit", repair?.id] });
      for (const k of COST_QUERY_KEYS) qc.invalidateQueries({ queryKey: [k] });
      toast({ title: "수정되었습니다." });
      onOpenChange(false);
    },
    onError: (e: any) => toast({ title: "수정 실패", description: e.message, variant: "destructive" }),
  });

  const valid = repairDate && repairContent;

  const snapshot = JSON.stringify({
    repairDate, repairContent, technician, laborCost, operatingHours, notes, accountingPosted, ydsPosted, isFree, freeReason, stockRepair, billId,
    parts: partRows.map((r) => [r.part_id, r.part_name, r.part_number, r.quantity, r.unit_price, r.branch]),
  });
  const closeNow = useCallback(() => onOpenChange(false), [onOpenChange]);
  const { requestClose, dirty } = useUnsavedGuard({ open, ready: partsLoaded, snapshot, onClose: closeNow });

  // 덧붙일 부품은 기존 부품을 다 불러온 뒤 한 번만 (가드가 기준값을 잡은 다음이라 저장 안 한 변경으로 보인다)
  const addedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!open) { addedFor.current = null; return; }
    if (!partsLoaded || !addParts?.length || !repair?.id || addedFor.current === repair.id) return;
    addedFor.current = repair.id;
    addPickedParts(addParts.map((p, i) => ({ key: `photo-${i}-${p.part_code}`, item_type: "부품" as const, ...p })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, partsLoaded, addParts, repair?.id]);

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : requestClose())}>
      <DialogContent
        hideClose
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => { e.preventDefault(); requestClose(); }}
        className={`sm:max-w-2xl max-h-[90vh] flex flex-col ${formDialogContentClass}`}
      >
        <FormDialogTopBar
          title="수리 이력 수정"
          onClose={requestClose}
          onSave={() => updateMutation.mutate()}
          saving={updateMutation.isPending}
          saveDisabled={!valid || closedBlocked}
          blockedReasons={[
            !repairDate && "수리일을 넣어 주세요",
            !repairContent && "수리 내용을 적어 주세요",
            closedBlocked && "마감한 기간의 수리라 날짜·금액·부품·청구 고객은 바꿀 수 없어요. 바꾼 칸을 되돌리거나 관리자에게 다시 열어 달라고 해 주세요",
          ].filter(Boolean) as string[]}
          extra={repair && (
            <LastModifiedInfo updatedBy={repair.updated_by} updatedAt={repair.updated_at} className="pt-1 text-center sm:text-left" />
          )}
        />

        <div className={`flex-1 min-h-0 overflow-y-auto space-y-4 pb-2 ${formDialogBodyClass}`}>
          {closedRepair && closeState?.closed_through && (
            <div role="note" className={`flex gap-2 rounded-xl px-3 py-2.5 text-sm ${closedBlocked ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-800 dark:text-amber-200"}`}>
              <Lock className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                {krDate(closeState.closed_through)}까지 마감한 기간의 수리예요. 날짜·금액·부품·청구 고객은 바꿀 수 없고, 내용·기사·가동시간·메모·기표 표시는 고칠 수 있어요.
                {closedBlocked && " 바꾼 날짜·금액·부품을 되돌려야 저장돼요."}
              </span>
            </div>
          )}
          {repair?.machines && (
            <div className="rounded-md border bg-muted/30 p-2 text-sm">
              <span className="font-medium">{repair.machines.model_name}</span>{" "}
              <span className="text-xs font-mono text-muted-foreground">{repair.machines.serial_number}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>수리일 *</Label>
              <Input type="date" value={repairDate} onChange={(e) => setRepairDate(e.target.value)} />
            </div>
            <div>
              <Label>담당 기사</Label>
              <StaffPicker value={technician} onChange={setTechnician} placeholder="선택하세요" />
            </div>
          </div>

          <div>
            <Label>수리 내용 *</Label>
            <Textarea value={repairContent} onChange={(e) => setRepairContent(e.target.value)} rows={3} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>공임비 (원)</Label>
              <Input type="number" value={laborCost} onChange={(e) => setLaborCost(e.target.value)} placeholder="0" />
            </div>
            <div>
              <Label>사용시간 (Hr)</Label>
              <Input type="number" value={operatingHours} onChange={(e) => setOperatingHours(e.target.value)} />
            </div>
          </div>

          <div>
            <Label>비고</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>

          <PostingChecks
            idPrefix="edit-accounting"
            mj={accountingPosted}
            yds={ydsPosted}
            onMj={setAccountingPosted}
            onYds={setYdsPosted}
            saved={repair}
          />

          <div className="rounded-lg border p-3 space-y-1">
            <div className="flex items-center gap-2">
              <Checkbox id="edit-stock" checked={stockRepair} onCheckedChange={(v) => setStockRepair(!!v)} />
              <Label htmlFor="edit-stock" className="cursor-pointer text-sm">재고 기계 수리 (손님 청구 없음)</Label>
            </div>
            <p className="text-xs text-muted-foreground">
              {stockRepair
                ? "거래 원장에 올리지 않고 이 기계 판매 손익의 부품대금·공임(원가)으로 넣어요. 팔기 전에 한 상품화 수리에 켜요."
                : "판매 전에 우리 재고로 한 수리였다면 켜세요. 켜면 손님 원장에서 빠지고 판매 손익 원가로 들어가요."}
            </p>
            {repair?.stock_repair && repair.machine_id && <StockRepairPlaces machineId={repair.machine_id} canLeave={() => !dirty || confirm(UNSAVED_CONFIRM)} />}
          </div>

          {!stockRepair && "bill_customer_id" in (repair ?? {}) && (
            <BillCustomerPicker className="mt-0" options={bill.options} value={billId ?? bill.owner?.id ?? null} onChange={setBillId} />
          )}

          <div className="rounded-lg border p-3 space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox id="edit-free" checked={isFree} onCheckedChange={(v) => setIsFree(!!v)} />
              <Label htmlFor="edit-free" className="cursor-pointer text-sm flex items-center gap-1"><Gift className="h-4 w-4 text-emerald-600" /> 무상(서비스) 처리</Label>
            </div>
            {stockRepair && <p className="text-xs text-muted-foreground">우리 재고 수리는 원래 손님 청구가 없어서 무상으로 바꾸지 않아도 돼요. 바꿔도 원가는 그대로 들어가요.</p>}
            {isFree && (
              <>
                <Input value={freeReason} onChange={(e) => setFreeReason(e.target.value)} className="h-9" placeholder="무상 사유 (예: 보증기간 내 불량, 단골 서비스)" />
                <p className="text-xs text-emerald-700 dark:text-emerald-400">청구 0원 · 무상 금액 {formatPrice(totalCost)}으로 기록해요. 이미 등록된 미수금은 미수금 관리에서 정리해 주세요.</p>
              </>
            )}
          </div>

          {/* Parts editor */}
          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">사용 부품</h3>
              <span className="text-xs text-muted-foreground">{partRows.length}개</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="w-full gap-2" onClick={() => setDiagramOpen(true)}>
                <MapIcon className="h-4 w-4 text-primary" /> 부품 도면 보면서 담기
              </Button>
              <Button type="button" variant="outline" className="w-full gap-2" onClick={() => setPhotoOpen(true)}>
                <Camera className="h-4 w-4 text-primary" /> 수리 사진으로 부품 찾기
              </Button>
            </div>
            <RepairPhotoPartsDialog
              open={photoOpen}
              onOpenChange={setPhotoOpen}
              machineModel={repair?.machines?.model_name ?? null}
              onAdd={addPickedParts}
            />
            <EstimateDiagramPicker
              open={diagramOpen}
              onOpenChange={setDiagramOpen}
              target="수리 부품"
              machineModel={repair?.machines?.model_name ?? null}
              items={rowsToPanelItems(partRows)}
              onAdd={addPickedParts}
              onUpdate={(key, patch) =>
                setPartRows((prev) => prev.map((r, i) => (String(i) === key && patch.quantity != null ? { ...r, quantity: patch.quantity } : r)))
              }
              onRemove={(key) => setPartRows((prev) => prev.filter((_, i) => String(i) !== key))}
            />

            {/* Search from parts */}
            <Popover open={partOpen} onOpenChange={setPartOpen}>
              <PopoverTrigger asChild>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="부품명/부품번호 검색 (2자 이상)..."
                    value={partSearch}
                    onChange={(e) => {
                      setPartSearch(e.target.value);
                      setPartOpen(e.target.value.length >= 2);
                    }}
                    className="pl-9"
                  />
                </div>
              </PopoverTrigger>
              {partSearch.length >= 2 && (
                <PopoverContent
                  className="p-0 w-[var(--radix-popover-trigger-width)]"
                  align="start"
                  onOpenAutoFocus={(e) => e.preventDefault()}
                >
                  <Command>
                    <CommandList>
                      <CommandEmpty>검색 결과 없음</CommandEmpty>
                      <CommandGroup>
                        {partSearchResults.map((p: any) => (
                          <CommandItem key={p.id} value={p.part_name} onSelect={() => addFromSearch(p)}>
                            <div className="flex-1">
                              {p.part_number && (
                                <span className="font-mono text-xs text-muted-foreground">[{p.part_number}]</span>
                              )}{" "}
                              <span className="font-medium">{p.part_name}</span>
                            </div>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              )}
            </Popover>

            {/* Manual add */}
            <div className="grid grid-cols-[1fr_64px_auto] gap-2 sm:grid-cols-[1fr_1fr_80px_auto]">
              <Input placeholder="부품명 (직접 입력)" value={manualName} onChange={(e) => setManualName(e.target.value)} className="col-span-3 sm:col-span-1" />
              <Input placeholder="부품번호 (선택)" value={manualNumber} onChange={(e) => setManualNumber(e.target.value)} />
              <Input type="number" min={1} value={manualQty} onChange={(e) => setManualQty(e.target.value)} />
              <Button type="button" variant="outline" size="sm" onClick={addManual}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>

            {/* Rows */}
            {partRows.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-end gap-2">
                  <span className="text-[11px] text-muted-foreground">기본 지점</span>
                  <div className="inline-flex rounded-md border overflow-hidden text-xs">
                    {(["장흥", "강진"] as const).map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          setDefaultBranch(b);
                          setPartRows((prev) => prev.map((r) => ({ ...r, branch: b })));
                        }}
                        className={`px-2 py-1 ${defaultBranch === b ? "bg-primary text-primary-foreground" : "bg-transparent"}`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
                {partRows.map((row) => {
                  const remove = (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => removeRow(row.key)}
                      aria-label="부품 빼기"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  );
                  return (
                    // 휴대폰: 1줄 부품명·번호, 2줄 지점·단가·수량·금액 (한 줄이면 이름이 사라지고 금액이 화면 밖으로 밀림)
                    <div key={row.key} className="rounded border bg-muted/20 px-2 py-1.5 text-sm sm:flex sm:items-center sm:gap-2">
                      <div className="flex items-start gap-2 sm:min-w-0 sm:flex-1">
                        <div className="min-w-0 flex-1">
                          <div className="break-words font-medium sm:line-clamp-2">{row.part_name}</div>
                          {row.part_number && (
                            <div className="break-all font-mono text-xs text-muted-foreground sm:truncate">{row.part_number}</div>
                          )}
                        </div>
                        <div className="sm:hidden">{remove}</div>
                      </div>
                      <div className="mt-1.5 flex items-center gap-1 sm:mt-0 sm:gap-2">
                        <select
                          value={row.branch}
                          onChange={(e) => updateBranch(row.key, e.target.value as "장흥" | "강진")}
                          className="h-8 shrink-0 rounded-md border bg-background px-1 text-xs"
                          aria-label="지점"
                        >
                          <option value="장흥">장흥</option>
                          <option value="강진">강진</option>
                        </select>
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          value={row.unit_price || ""}
                          onChange={(e) => updateUnitPrice(row.key, parseInt(e.target.value) || 0)}
                          className="h-8 min-w-0 flex-1 px-2 text-right sm:w-28 sm:flex-none sm:px-3"
                          placeholder="단가"
                          aria-label="단가"
                        />
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          value={row.quantity}
                          onChange={(e) => updateQty(row.key, parseInt(e.target.value) || 1)}
                          className="h-8 w-12 shrink-0 px-1 text-center sm:w-16 sm:px-3"
                          aria-label="수량"
                        />
                        <span className="min-w-[1rem] shrink-0 text-xs text-muted-foreground sm:w-6">{row.unit}</span>
                        <span className="ml-auto shrink-0 text-right text-xs font-medium tabular-nums sm:ml-0 sm:w-20">
                          {formatPrice((Number(row.unit_price) || 0) * (Number(row.quantity) || 0))}
                        </span>
                        <div className="hidden sm:block">{remove}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="pt-3 border-t">
          <div className="flex flex-col mr-auto text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <span>공임비 {formatPrice(laborCostNum)}</span>
              <span>부품 {formatPrice(partsSubtotal)}</span>
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span>총 비용:</span>
              {isFree ? (
                <span className="text-base font-bold text-emerald-600">0원 <span className="text-xs font-normal text-muted-foreground line-through">{formatPrice(totalCost)}</span> 무상</span>
              ) : (
                <span className="text-base font-bold text-foreground">{formatPrice(totalCost)}</span>
              )}
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
