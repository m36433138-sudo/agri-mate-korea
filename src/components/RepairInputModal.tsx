import { showAfterSave } from "@/lib/guideBus";
import { invalidateRepairViews } from "@/lib/serviceLinks";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { OtherMachineBadge, OtherMachineNote } from "@/components/StatusBadge";
import { isOtherMachine } from "@/lib/otherMachine";
import { ErrorCodePicker, type PickedErrorCode } from "@/components/errorCodes/ErrorCodePicker";
import { type RepairPaymentMode, DEFAULT_REPAIR_PAYMENT, REPAIR_PAYMENT_OPTIONS, repairPaymentCheck, repairPaymentProblem } from "@/lib/repairBilling";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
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
import { SelectedCustomerCard } from "@/components/SelectedCustomerCard";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import {
  boardCustomerSuggestions, boardMismatch, nameCore, pickBoardCustomer, pickBoardMachine,
  type BoardWork, type CustomerCand,
} from "@/lib/boardRepairMatch";
import { phoneLikePattern } from "@/lib/onsiteRepair";
import { lookupBoardCustomers } from "@/components/operations/boardInsuranceData";
import { useToast } from "@/hooks/use-toast";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Plus, Trash2, Search, ListChecks, X, GripVertical, CheckCircle2, Map as MapIcon, Camera, Gift, BellRing, AlertTriangle } from "lucide-react";
import RepairPhotoPartsDialog from "@/components/repair/RepairPhotoPartsDialog";
import type { EstimateItem } from "@/lib/insuranceEstimate";
import EstimateDiagramPicker from "@/components/insurance/EstimateDiagramPicker";
import { fetchPartPrices } from "@/lib/diagramInventory";
import { mergeDiagramParts, modelFromMachineLabel, rowsToPanelItems } from "@/lib/repairDiagramParts";
import { useDiagramModelOptions, useMachineProducts } from "@/components/machines/modelData";
import { matchesTemplate, seriesOptions, templateFit, typeOfModel } from "@/lib/repairTemplates";
import { formatPrice } from "@/lib/formatters";
import { ScrollArea } from "@/components/ui/scroll-area";
import { notifyRepairSaved, rememberNotifyTo, rememberedNotifyTo, repairNotice } from "@/lib/repairNotify";
import { partsText } from "@/lib/errorCodeRecords";
import { StaffPicker } from "@/components/StaffPicker";
import { AddMachineForCustomerDialog } from "@/components/machines/AddMachineForCustomerDialog";
import { useUserRole } from "@/hooks/useUserRole";
import { repairSaveProblems } from "@/lib/repairSaveHint";
import { useHelpForm } from "@/lib/helpContext";
import { COST_QUERY_KEYS } from "@/components/machines/costData";
import { useMachineBoardWork, useStockRepairs } from "@/components/operations/stockRepairData";
import { partsForRepair } from "@/lib/draftParts";
import { draftHasContent, repairSum } from "@/lib/stockRepairs";
import { BillCustomerPicker } from "@/components/customers/BillCustomerPicker";
import { useBillOptions, useRelatedMachines } from "@/components/customers/sharedMachineData";
import { billCustomerForSave, defaultBillId } from "@/lib/billCustomer";
import { todayKst } from "@/lib/kstDate";

type PartRow = {
  part_id: string;
  part_name: string;
  part_number: string;
  unit: string;
  quantity: number;
  unit_price: number;
  branch: "장흥" | "강진";
  fromTemplate?: string;
};

export type DraftPrefill = {
  technician?: string;
  repairContent?: string;
  laborCost?: number;
  notes?: string;
  draftId?: string;
  operatingHours?: number;
  customerName?: string;
  customerPhone?: string;
  machineType?: string;
  model?: string;
  /** 작업에 적힌 제조번호 (있으면 그 손님 기계 중 제조번호가 같은 것을 고른다) */
  serial?: string;
  parts?: { part_code?: string; part_name: string; quantity: number; unit_price: number }[];
  /** 어디서 넘어왔는지 (안내 칸 제목: 작업표 / 방문수리) */
  sourceLabel?: string;
  /** 미리 고를 고객·기계 (방문수리처럼 고객을 이미 아는 경우) */
  customerId?: string;
  machineId?: string;
  /** 수리일 (기본 오늘) */
  repairDate?: string;
  /** 부품을 뺄 창고 (작업현황판 지점) */
  branch?: "장흥" | "강진";
};


const PRINT_AFTER_KEY = "repair.printStatementAfterSave";

/** 작업현황판 기계를 어떻게 골랐는지 */
const MACHINE_PICK_TEXT: Record<string, string> = {
  제조번호: "제조번호가 같은 기계",
  모델: "모델이 맞는 기계",
  기종: "같은 기종 기계(한 대뿐)",
  "한 대": "이 고객의 하나뿐인 기계",
};

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  machineId?: string;
  machineName?: string;
  draftPrefill?: DraftPrefill | null;
  onDraftFinalized?: (draftId: string) => void;
  /** 「저장 후 거래명세서」를 켜고 저장했을 때 새 수리 id */
  onSaved?: (repairId: string) => void;
  /** 저장할 때마다 새 수리 id (방문수리 연결 등) */
  onCreated?: (repairId: string) => void;
};

const reorderList = <T,>(items: T[], fromIndex: number, toIndex: number) => {
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
};

export default function RepairInputModal({ open, onOpenChange, machineId, machineName, draftPrefill, onDraftFinalized, onSaved, onCreated }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const scrollRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);
  const startY = useRef(0);
  const startScroll = useRef(0);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, button, [draggable='true'], select, [role='combobox']")) return;
    const el = scrollRef.current;
    if (!el) return;
    isDragging.current = true;
    startY.current = e.clientY;
    startScroll.current = el.scrollTop;
    el.style.cursor = "grabbing";
    el.style.userSelect = "none";
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging.current || !scrollRef.current) return;
    const dy = e.clientY - startY.current;
    scrollRef.current.scrollTop = startScroll.current - dy;
  }, []);

  const handleMouseUp = useCallback(() => {
    isDragging.current = false;
    const el = scrollRef.current;
    if (el) {
      el.style.cursor = "grab";
      el.style.userSelect = "";
    }
  }, []);

  const [repairDate, setRepairDate] = useState(todayKst());
  const [repairContent, setRepairContent] = useState("");
  // 이 수리에서 본 에러코드 (매뉴얼에서 고르거나 직접 입력) — 저장할 때 에러코드 기록에 함께 남긴다
  const [errorCodes, setErrorCodes] = useState<PickedErrorCode[]>([]);
  const [codesResolved, setCodesResolved] = useState(true);
  const [technician, setTechnician] = useState("");
  const [laborCost, setLaborCost] = useState("");
  const [operatingHours, setOperatingHours] = useState("");
  const [notes, setNotes] = useState("");
  const [accountingPosted, setAccountingPosted] = useState(false);
  const [ydsPosted, setYdsPosted] = useState(false);
  const [paymentMode, setPaymentMode] = useState<RepairPaymentMode>(DEFAULT_REPAIR_PAYMENT);
  // 완납·일부 입금은 저장 전에 「정말 받았어요?」를 한 번 더 묻는다
  const [payConfirmOpen, setPayConfirmOpen] = useState(false);
  const [partialPaid, setPartialPaid] = useState("");
  const [freeReason, setFreeReason] = useState("");
  const [notifyTo, setNotifyTo] = useState(rememberedNotifyTo);
  const [printAfter, setPrintAfter] = useState(() => { try { return localStorage.getItem(PRINT_AFTER_KEY) === "1"; } catch { return false; } });


  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  // 미리 골라 준 고객 (방문수리에서 열 때) — 사람이 바꾼 게 아니라서 「저장 안 한 변경」으로 치지 않는다
  const [autoCustomerId, setAutoCustomerId] = useState<string>("");
  const [selectedCustomerName, setSelectedCustomerName] = useState<string>("");
  const [selectedCustomerPhone, setSelectedCustomerPhone] = useState<string | null>(null);
  const [selectedCustomerAddress, setSelectedCustomerAddress] = useState<string | null>(null);
  // 「고객 변경」으로 검색을 다시 열었을 때만 검색칸에 바로 커서를 준다
  const [customerSearchFocus, setCustomerSearchFocus] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerResults, setCustomerResults] = useState<any[]>([]);
  const [customerMachines, setCustomerMachines] = useState<any[]>([]);
  // 작업현황판·방문수리에서 넘어왔을 때: 무엇을 어떻게 미리 골랐는지, 못 골랐으면 후보
  const [boardPick, setBoardPick] = useState<{ customer?: string; machine?: string } | null>(null);
  const [boardSuggest, setBoardSuggest] = useState<CustomerCand[]>([]);
  // 고른 고객·기계가 작업과 다를 때 「이대로 저장」을 눌렀는지
  const [mismatchOk, setMismatchOk] = useState(false);
  const [selectedMachineMeta, setSelectedMachineMeta] = useState<{ model_name: string | null; serial_number: string | null; classification: string | null } | null>(null);

  const [machineSearch, setMachineSearch] = useState("");
  const [selectedMachineId, setSelectedMachineId] = useState(machineId || "");
  // 재고(우리) 기계 수리: 손님 청구 없이 그 기계 판매 손익의 부품·공임으로 들어간다 (DB가 저장할 때 표시)
  const { data: pickedMachine } = useQuery({
    queryKey: ["machine-stock-state", selectedMachineId],
    enabled: open && !!selectedMachineId,
    queryFn: async () => {
      const { data } = await supabase.from("machines").select("status, machine_type").eq("id", selectedMachineId).maybeSingle();
      return data as { status: string | null; machine_type: string | null } | null;
    },
  });
  const stockMachine = pickedMachine?.status === "재고중";
  // 재고 기계가 작업현황판에도 올라 있으면: 적어 둔 내용을 불러오고, 이미 올라간 수리를 알려 준다 (두 번 올리지 않게)
  const { data: boardWork0 } = useMachineBoardWork(selectedMachineId, open && stockMachine);
  const { repairs: stockRepairMap } = useStockRepairs(open && stockMachine && selectedMachineId ? [selectedMachineId] : []);
  const stockBefore = stockRepairMap.get(selectedMachineId) ?? [];
  const [boardDraftId, setBoardDraftId] = useState<string | null>(null);
  const otherMachine = isOtherMachine(pickedMachine?.machine_type);
  // 관계 고객(법인·가족) 기계도 같이 보고 고른다 — 기계는 주인에게 두고 계산만 따로 하는 경우가 많다
  const related = useRelatedMachines(open && !machineId ? selectedCustomerId || null : null);
  const relatedMachines = related.machines;
  const relatedOwnerName = useMemo(
    () => new Map(related.relations.map((r) => [r.other_id, `${r.other_name} (${r.other_role || "관계"})`])),
    [related.relations],
  );
  // 수리비 청구: 기계 주인 또는 주인과 이어진 고객. 고른 고객이 후보면 그 고객이 처음 값
  const bill = useBillOptions(selectedMachineId, open && !!selectedMachineId);
  const [billId, setBillId] = useState<string | null>(null);
  const billKey = `${open}|${selectedMachineId}|${bill.options.map((o) => o.id).join(",")}`;
  const billKeyRef = useRef("");
  useEffect(() => {
    if (billKeyRef.current === billKey) return;
    billKeyRef.current = billKey;
    setBillId(defaultBillId(bill.options, selectedCustomerId || null));
  }, [billKey, bill.options, selectedCustomerId]);
  const billOption = bill.options.find((o) => o.id === billId) ?? null;
  const billPicker = !stockMachine && bill.options.length > 1
    ? <BillCustomerPicker options={bill.options} value={billId} onChange={setBillId} />
    : null;
  const [selectedMachineName, setSelectedMachineName] = useState(machineName || "");
  const [machineResults, setMachineResults] = useState<any[]>([]);
  // 검색이 끝난 글자 (결과 0건 안내를 검색 도중에 띄우지 않으려고)
  const [machineSearchDone, setMachineSearchDone] = useState("");
  const [addMachineOpen, setAddMachineOpen] = useState(false);
  const { hasPermission } = useUserRole();
  const canAddMachine = hasPermission("add_machines");

  const [partRows, setPartRows] = useState<PartRow[]>([]);
  const [defaultBranch, setDefaultBranch] = useState<"장흥" | "강진">("장흥");
  const [partSearch, setPartSearch] = useState("");
  const [partResults, setPartResults] = useState<any[]>([]);
  const [draggedPartIndex, setDraggedPartIndex] = useState<number | null>(null);
  const [customPartName, setCustomPartName] = useState("");
  const [customPartNumber, setCustomPartNumber] = useState("");
  const [customPartQty, setCustomPartQty] = useState("1");
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);

  const addCustomPart = () => {
    const name = customPartName.trim();
    if (!name) {
      toast({ title: "부품명을 입력해주세요.", variant: "destructive" });
      return;
    }
    const qty = Math.max(1, parseInt(customPartQty) || 1);
    const num = customPartNumber.trim();
    setPartRows((prev) => [
      ...prev,
      {
        part_id: `custom-${Date.now()}-${prev.length}`,
        part_name: name,
        part_number: num,
        unit: "개",
        quantity: qty,
        unit_price: 0,
        branch: defaultBranch,
      },
    ]);
    setCustomPartName("");
    setCustomPartNumber("");
    setCustomPartQty("1");
  };

  const [appliedTemplates, setAppliedTemplates] = useState<{ id: string; name: string }[]>([]);
  const [tplQuery, setTplQuery] = useState("");
  const [showOtherTpl, setShowOtherTpl] = useState(false);
  const diagramModelOpts = useDiagramModelOptions(open);
  const machineProducts = useMachineProducts(open);
  const tplSeries = useMemo(() => seriesOptions(diagramModelOpts, machineProducts), [diagramModelOpts, machineProducts]);

  const { data: templates } = useQuery({
    queryKey: ["repair-templates-for-modal"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("repair_templates")
        .select("*, repair_template_items(*, parts(id, part_name, part_number, unit))")
        .order("template_name");
      if (error) throw error;
      return data;
    },
  });
  // 고른 기계에 맞는 템플릿부터: 모델이 맞음 → 기종 공통 → 아무 기계나, 안 맞는 건 접어 둔다
  const tplMachineModel = modelFromMachineLabel(selectedMachineName);
  const rankedTemplates = useMemo(() => (templates ?? [])
    .map((t) => ({ t, fit: templateFit(t, tplMachineModel, tplSeries) }))
    .filter(({ t }) => matchesTemplate(t, tplQuery, tplSeries))
    .sort((a, b) => b.fit - a.fit || a.t.template_name.localeCompare(b.t.template_name, "ko")),
  [templates, tplMachineModel, tplSeries, tplQuery]);
  const tplOthers = rankedTemplates.filter((x) => x.fit === 0).length;
  const tplVisible = rankedTemplates.filter((x) => x.fit > 0 || showOtherTpl || tplQuery.trim());

  const searchCustomers = async (q: string) => {
    setCustomerSearch(q);
    if (!q.trim()) {
      setCustomerResults([]);
      return;
    }
    const like = `%${q}%`;
    const { data } = await supabase
      .from("customers")
      .select("id, name, phone, address")
      .or(`name.ilike.${like},phone.ilike.${like}`)
      .order("name")
      .limit(10);
    setCustomerResults(data || []);
  };

  const pickCustomer = async (c: any) => {
    setSelectedCustomerId(c.id);
    setSelectedCustomerName(c.name);
    setSelectedCustomerPhone(c.phone || null);
    setSelectedCustomerAddress(c.address || null);
    setCustomerSearchFocus(false);
    setCustomerSearch("");
    setCustomerResults([]);
    const { data } = await supabase
      .from("machines")
      .select("id, model_name, serial_number, machine_type, classification")
      .eq("customer_id", c.id)
      .order("model_name");
    setCustomerMachines(data || []);
    return (data || []) as { id: string; model_name: string | null; serial_number: string | null; machine_type: string | null; classification: string | null }[];
  };

  const clearCustomer = () => {
    setSelectedCustomerId("");
    setSelectedCustomerName("");
    setSelectedCustomerPhone(null);
    setSelectedCustomerAddress(null);
    setCustomerMachines([]);
    setSelectedMachineId("");
    setSelectedMachineName("");
    setSelectedMachineMeta(null);
    setMachineSearch("");
    setMachineResults([]);
  };

  const searchMachines = async (q: string) => {
    setMachineSearch(q);
    if (!q.trim()) {
      setMachineResults([]);
      return;
    }
    const like = `%${q}%`;
    let query = supabase
      .from("machines")
      .select("id, model_name, serial_number, machine_type, classification, customer_id")
      .or(`model_name.ilike.${like},serial_number.ilike.${like},machine_type.ilike.${like}`)
      .limit(8);
    if (selectedCustomerId) {
      query = supabase
        .from("machines")
        .select("id, model_name, serial_number, machine_type, classification, customer_id")
        .in("customer_id", [selectedCustomerId, ...related.relatedIds])
        .or(`model_name.ilike.${like},serial_number.ilike.${like},machine_type.ilike.${like}`)
        .limit(8);
    }
    const { data } = await query;
    setMachineResults(data || []);
    setMachineSearchDone(q);
  };

  const pickMachine = (m: any) => {
    setSelectedMachineId(m.id);
    setSelectedMachineName(`${m.model_name} (${m.serial_number})`);
    setSelectedMachineMeta({ model_name: m.model_name ?? null, serial_number: m.serial_number ?? null, classification: m.classification ?? null });
    setMachineSearch("");
    setMachineResults([]);
  };

  useEffect(() => {
    let cancelled = false;

    if (open) {
      setRepairDate(draftPrefill?.repairDate || todayKst());
      setRepairContent(draftPrefill?.repairContent || "");
      setErrorCodes([]);
      setCodesResolved(true);
      setTechnician(draftPrefill?.technician || "");
      setLaborCost(draftPrefill?.laborCost ? String(draftPrefill.laborCost) : "");
      setOperatingHours(draftPrefill?.operatingHours ? String(draftPrefill.operatingHours) : "");
      setNotes(draftPrefill?.notes || "");
      setBoardDraftId(null);
      if (draftPrefill?.branch) setDefaultBranch(draftPrefill.branch);
      setPartRows(
        draftPrefill?.parts?.length
          ? draftPrefill.parts.map((p, i) => ({
              part_id: p.part_code || `draft-${i}`,
              part_name: p.part_name,
              part_number: p.part_code || "",
              unit: "개",
              quantity: p.quantity,
              unit_price: p.unit_price || 0,
              branch: draftPrefill.branch ?? defaultBranch,
            }))
          : [],
      );
      setPartSearch("");
      setMachineSearch("");
      setSelectedMachineId(machineId || "");
      setSelectedMachineName(machineName || "");
      setSelectedMachineMeta(null);
      setBoardPick(null);
      setBoardSuggest([]);
      setMismatchOk(false);
      setMachineResults([]);
      setAppliedTemplates([]);
      setDraggedPartIndex(null);
      setAccountingPosted(false);
      setYdsPosted(false);
      setPaymentMode(DEFAULT_REPAIR_PAYMENT);
      setPayConfirmOpen(false);
      setPartialPaid("");
      setFreeReason("");
      setSelectedCustomerId("");
      setAutoCustomerId("");
      setSelectedCustomerName("");
      setSelectedCustomerPhone(null);
      setSelectedCustomerAddress(null);
      setCustomerSearchFocus(false);
      setCustomerSearch("");
      setCustomerResults([]);
      setCustomerMachines([]);

      // 고객(·기계)을 이미 아는 경우: 그 고객을 고르고, 기계도 알면 그 기계까지
      const preselect = async () => {
        if (machineId || !draftPrefill?.customerId) return false;
        const { data: c } = await supabase.from("customers").select("id, name, phone, address").eq("id", draftPrefill.customerId).maybeSingle();
        if (cancelled || !c) return false;
        setAutoCustomerId(c.id);
        await pickCustomer(c);
        if (cancelled) return true;
        setMachineSearch("");
        if (draftPrefill.machineId) {
          const { data: m } = await supabase.from("machines").select("id, model_name, serial_number, classification").eq("id", draftPrefill.machineId).maybeSingle();
          if (!cancelled && m) pickMachine(m);
        }
        return true;
      };

      // 작업현황판 손님: 이름+전화번호가 맞는 고객 한 명일 때만 고르고, 기계는 그 고객 기계 중에서만 고른다.
      // 확실하지 않으면 비워 두고 후보만 보여 준다 (다른 손님 기계를 자동으로 고르지 않는다).
      const resolveBoardCustomer = async () => {
        if (machineId || !draftPrefill) return;
        const work: BoardWork = {
          customerName: draftPrefill.customerName, phone: draftPrefill.customerPhone,
          machineType: draftPrefill.machineType, model: draftPrefill.model, serial: draftPrefill.serial,
        };
        if (!nameCore(work.customerName) && !phoneLikePattern(work.phone)) return;
        const cands = await lookupBoardCustomers(work);
        if (cancelled) return;
        const hit = pickBoardCustomer(work, cands);
        if (!hit) {
          setBoardPick({});
          setBoardSuggest(boardCustomerSuggestions(work, cands));
          return;
        }
        setAutoCustomerId(hit.customer.id);
        const machines = await pickCustomer(hit.customer);
        if (cancelled) return;
        const m = pickBoardMachine(work, machines);
        if (m) pickMachine(m.machine);
        setBoardPick({ customer: hit.how, machine: m?.how });
      };

      void preselect().then((done) => { if (!done && !cancelled) void resolveBoardCustomer(); });
    }

    return () => {
      cancelled = true;
    };
  }, [open, machineId, machineName, draftPrefill]);

  const searchParts = async (q: string) => {
    setPartSearch(q);
    if (!q.trim()) {
      setPartResults([]);
      return;
    }

    const like = `%${q}%`;
    const { data } = await supabase
      .from("inventory")
      .select("id, part_code, part_name, quantity, branch, sales_price")
      .or(`part_code.ilike.${like},part_name.ilike.${like}`)
      .order("part_code")
      .limit(15);

    setPartResults(data || []);
  };

  const addPart = async (inv: any) => {
    // 매출가는 부품코드 기준으로 최신 값을 조회 (지점 무관, 동일 코드는 트리거로 동기화됨)
    let unitPrice = Number(inv.sales_price) || 0;
    if (!unitPrice && inv.part_code) {
      const { data: latest } = await supabase
        .from("inventory")
        .select("sales_price")
        .eq("part_code", inv.part_code)
        .not("sales_price", "is", null)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      unitPrice = Number(latest?.sales_price) || 0;
      if (!unitPrice) {
        // 부품관리에 매출가가 없으면 얀마 공급가표 기준 매출가
        try { unitPrice = (await fetchPartPrices([inv.part_code])).get(inv.part_code)?.price ?? 0; } catch { /* 직접 입력 */ }
      }
    }

    // Find or create a matching record in the parts table (needed for FK)
    const { data: existing } = await supabase
      .from("parts")
      .select("id, part_name, part_number, unit")
      .eq("part_number", inv.part_code)
      .maybeSingle();

    let partRecord: { id: string; part_name: string; part_number: string; unit: string };
    if (existing) {
      partRecord = { id: existing.id, part_name: existing.part_name, part_number: existing.part_number, unit: existing.unit || "개" };
    } else {
      const { data: created, error } = await supabase
        .from("parts")
        .insert({ part_name: inv.part_name, part_number: inv.part_code })
        .select("id, part_name, part_number, unit")
        .single();
      if (error || !created) {
        toast({ title: "부품 등록 오류", description: error?.message, variant: "destructive" });
        return;
      }
      partRecord = { id: created.id, part_name: created.part_name, part_number: created.part_number, unit: created.unit || "개" };
    }

    const existingIndex = partRows.findIndex((row) => row.part_id === partRecord.id && !row.fromTemplate);

    if (existingIndex >= 0) {
      setPartRows((prev) =>
        prev.map((row, index) =>
          index === existingIndex
            ? { ...row, quantity: row.quantity + 1, unit_price: row.unit_price || unitPrice }
            : row,
        ),
      );
    } else {
      setPartRows((prev) => [
        ...prev,
        {
          part_id: partRecord.id,
          part_name: partRecord.part_name,
          part_number: partRecord.part_number,
          unit: partRecord.unit,
          quantity: 1,
          unit_price: unitPrice,
          branch: (inv.branch === "장흥" || inv.branch === "강진") ? inv.branch : defaultBranch,
        },
      ]);
    }

    setPartSearch("");
    setPartResults([]);
  };

  const applyTemplate = (template: any) => {
    if (appliedTemplates.some((item) => item.id === template.id)) return;

    const items: PartRow[] = (template.repair_template_items || []).map((item: any) => ({
      part_id: item.parts?.id || item.part_id,
      part_name: item.parts?.part_name || "",
      part_number: item.parts?.part_number || "",
      unit: item.parts?.unit || "개",
      quantity: item.quantity,
      unit_price: 0,
      branch: defaultBranch,
      fromTemplate: template.id,
    }));

    setPartRows((prev) => {
      const merged = [...prev];

      for (const item of items) {
        const existingIndex = merged.findIndex((row) => row.part_id === item.part_id);
        if (existingIndex >= 0) {
          merged[existingIndex] = {
            ...merged[existingIndex],
            quantity: merged[existingIndex].quantity + item.quantity,
          };
        } else {
          merged.push(item);
        }
      }

      return merged;
    });

    setAppliedTemplates((prev) => [...prev, { id: template.id, name: template.template_name }]);
  };

  const removeTemplate = (templateId: string) => {
    setPartRows((prev) => prev.filter((row) => row.fromTemplate !== templateId));
    setAppliedTemplates((prev) => prev.filter((template) => template.id !== templateId));
  };

  const updatePartRow = (index: number, field: keyof PartRow, value: any) => {
    setPartRows((prev) => prev.map((row, rowIndex) => (rowIndex === index ? { ...row, [field]: value } : row)));
  };

  const removePartRow = (index: number) => {
    setPartRows((prev) => prev.filter((_, rowIndex) => rowIndex !== index));
  };

  const handlePartDrop = (dropIndex: number) => {
    if (draggedPartIndex === null || draggedPartIndex === dropIndex) {
      setDraggedPartIndex(null);
      return;
    }

    setPartRows((prev) => reorderList(prev, draggedPartIndex, dropIndex));
    setDraggedPartIndex(null);
  };

  const laborCostNum = parseInt(laborCost) || 0;
  const addPickedParts = (picked: EstimateItem[]) =>
    setPartRows((prev) =>
      mergeDiagramParts(prev, picked, (it) => ({
        part_id: `custom-diag-${it.key}`,
        part_name: it.part_name || it.part_code,
        part_number: it.part_code,
        unit: "개",
        quantity: it.quantity,
        unit_price: it.unit_price,
        branch: defaultBranch,
      })),
    );
  const boardDraft = !draftPrefill?.draftId && stockMachine && draftHasContent(boardWork0?.draft) ? boardWork0!.draft! : null;
  /** 작업현황판에 적어 둔 내용을 이 창으로: 빈칸만 채우고 부품을 더한다. 저장하면 그 작업과 이어진다 */
  const loadBoardDraft = () => {
    if (!boardDraft || !boardWork0) return;
    const where = boardWork0.row._branch;
    setTechnician((v) => v || boardDraft.technician || boardWork0.row.수리기사 || "");
    setRepairContent((v) => (v.trim() ? v : boardDraft.description ?? ""));
    setLaborCost((v) => v || (boardDraft.labor_cost ? String(boardDraft.labor_cost) : ""));
    setOperatingHours((v) => v || (boardDraft.operating_hours ? String(boardDraft.operating_hours) : ""));
    setDefaultBranch(where);
    setPartRows((prev) => [...prev, ...partsForRepair((boardDraft.parts ?? []).filter((x) => !x.for_insurance)).map((x, i) => ({
      part_id: x.part_code || `draft-${i}`, part_name: x.part_name, part_number: x.part_code || "", unit: "개", quantity: x.quantity, unit_price: x.unit_price || 0, branch: where,
    }))]);
    setBoardDraftId(boardDraft.id);
  };
  const partsSubtotal = partRows.reduce((sum, r) => sum + (Number(r.unit_price) || 0) * (Number(r.quantity) || 0), 0);
  const totalCost = laborCostNum + partsSubtotal;
  const isFree = paymentMode === "free";

  const saveMutation = useMutation({
    mutationFn: async () => {
      // 작업현황판 임시 수리를 이미 수리이력으로 올렸으면 또 올리지 않는다 (같은 작업 두 번 청구 막기)
      const draftId = draftPrefill?.draftId ?? boardDraftId;
      if (draftId) {
        const { data: d } = await (supabase as any).from("operation_repair_drafts").select("repair_id, is_finalized").eq("id", draftId).maybeSingle();
        if (d?.repair_id) {
          const { data: prev } = await supabase.from("repairs").select("repair_date").eq("id", d.repair_id).maybeSingle();
          if (prev) throw new Error(`이 작업은 이미 ${prev.repair_date} 수리이력으로 올렸어요. 같은 수리를 두 번 올리지 않게 막았어요. 고칠 게 있으면 수리이력에서 그 수리를 고쳐 주세요.`);
        }
        // repair_id를 남기기 전의 예전 전환도 막는다 (삭제된 연결 작업은 「다시 열기」 후 is_finalized=false가 된다)
        if (d?.is_finalized) throw new Error("이미 수리이력으로 올린 작업이에요. 같은 수리를 두 번 올리지 않게 막았어요. 고칠 게 있으면 수리이력에서 고쳐 주세요.");
      }
      const { data, error } = await supabase
        .from("repairs")
        .insert({
          machine_id: selectedMachineId,
          repair_date: repairDate,
          repair_content: repairContent,
          technician: technician || null,
          labor_cost: parseInt(laborCost) || 0,
          total_cost: isFree ? 0 : totalCost,
          is_free_service: isFree,
          free_reason: isFree ? freeReason.trim() || null : null,
          waived_amount: isFree ? totalCost : 0,
          notes: notes || null,
          operating_hours: parseInt(operatingHours) || null,
          accounting_posted: accountingPosted,
          yds_posted: ydsPosted,
          // 기계 주인이 아닌 관계 고객(법인 등)에게 청구할 때만 적는다
          bill_customer_id: stockMachine ? null : billCustomerForSave(billId, bill.owner?.id),
        })
        .select("id")
        .single();

      if (error) throw error;

      if (draftId) {
        // 이 임시 수리 → 이 수리이력: 다시 열려 또 올라가지 않게 잇는다
        const { error: linkErr } = await (supabase as any).from("operation_repair_drafts")
          .update({ repair_id: data.id, is_finalized: true, updated_at: new Date().toISOString() })
          .eq("id", draftId);
        if (linkErr) toast({ title: "수리는 저장됐지만 작업현황판 임시 수리와 잇지 못했어요", description: linkErr.message, variant: "destructive" });
      }

      if (errorCodes.length > 0) {
        const { error: codeErr } = await supabase.from("repair_error_codes" as any).insert(errorCodes.map((c) => ({
          repair_id: data.id,
          error_code: c.code,
          symptom: c.entry?.part ?? null,
          action_taken: repairContent.trim().slice(0, 500) || null,
          parts_used: partsText(partRows.map((p) => ({ quantity: p.quantity, parts: { part_number: p.part_number || null, part_name: p.part_name || null } }))) || null,
          technician: technician || null,
          is_resolved: codesResolved,
          resolved_at: codesResolved ? repairDate : null,
          notes: null,
          photo_paths: [],
        })) as any);
        if (codeErr) toast({ title: "수리는 저장됐지만 에러코드 기록에 실패했어요", description: codeErr.message, variant: "destructive" });
      }

      if (partRows.length > 0) {
        const resolvedParts: any[] = [];

        for (const row of partRows) {
          let partId = row.part_id;
          const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(partId);

          if (!isUuid) {
            const { data: existing } = await supabase
              .from("parts")
              .select("id")
              .eq("part_number", row.part_number || partId)
              .maybeSingle();

            if (existing) {
              partId = existing.id;
            } else {
              const { data: created, error: createError } = await supabase
                .from("parts")
                .insert({
                  part_number: row.part_number || partId,
                  part_name: row.part_name,
                  unit: row.unit || "개",
                })
                .select("id")
                .single();

              if (createError) throw createError;
              partId = created.id;
            }
          }

          resolvedParts.push({
            repair_id: data.id,
            part_id: partId,
            quantity: row.quantity,
            unit_price: Number(row.unit_price) || 0,
            branch: row.branch || defaultBranch,
            notes: null,
            _partNumber: row.part_number,
          } as any);
        }

        const insertPayload = resolvedParts.map(({ _partNumber, ...rest }: any) => rest);
        const { error: partsError } = await supabase.from("repair_parts").insert(insertPayload);
        if (partsError) throw partsError;

        // 재고 차감 후 마이너스 확인
        const negatives: string[] = [];
        const uniqueKeys = new Set<string>();
        for (const rp of resolvedParts) {
          if (!rp._partNumber) continue;
          const key = `${rp._partNumber}::${rp.branch}`;
          if (uniqueKeys.has(key)) continue;
          uniqueKeys.add(key);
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
      // 거래 원장: 수리를 저장하는 순간 DB가 부품·공임 줄을 고객 거래 원장에 적었다 (장부 전환일부터, 고객 있는 기계만).
      // 그 자리에서 받은 돈만 입금으로 남긴다. 나머지는 외상으로 원장 잔액(미수금)에 그대로 남는다.
      const paidNow = isFree ? 0 : paymentMode === "paid" ? totalCost : paymentMode === "partial" ? Math.min(totalCost, Math.max(0, parseInt(partialPaid) || 0)) : 0;
      const { count: posted } = await (supabase as any).from("ledger_entries").select("id", { count: "exact", head: true })
        .eq("origin_type", "repair").eq("origin_id", data.id);
      if (paidNow > 0 && posted) {
        const { error: payErr } = await (supabase as any).rpc("record_sale_payment", { p: { origin_type: "repair", origin_id: data.id, amount: paidNow } });
        if (payErr) toast({ title: "수리는 저장됐지만 받은 돈을 원장에 못 적었어요", description: `${payErr.message} — 고객 거래 원장의 「입금」으로 넣어 주세요.`, variant: "destructive" });
      }
      return { id: data.id, receivable: posted ? Math.max(0, (isFree ? 0 : totalCost) - paidNow) : 0, posted: !!posted };
    },
    onSuccess: (res: any) => {
      invalidateRepairViews(qc);
      qc.invalidateQueries({ queryKey: ["repair-error-codes"] });
      qc.invalidateQueries({ queryKey: ["error-code-log"] });
      for (const k of COST_QUERY_KEYS) qc.invalidateQueries({ queryKey: [k] });

      qc.invalidateQueries({ queryKey: ["repair-drafts"] });
      if (draftPrefill?.draftId && onDraftFinalized) {
        onDraftFinalized(draftPrefill.draftId);
      }
      if (res?.id) onCreated?.(res.id);

      // 바로 인쇄할 때는 인쇄 창이 뜨니 결과 창 대신 짧게 알린다
      const told = !!res?.id && !(printAfter && onSaved) && showAfterSave({ kind: "repair", id: res.id });
      if (!told) toast({
        title: "수리 이력이 저장되었습니다.",
        description: res?.receivable > 0 ? `외상 ${formatPrice(res.receivable)}이 거래 원장 잔액에 더해졌어요.`
          : isFree && totalCost > 0 ? `무상(서비스) ${formatPrice(totalCost)} 처리로 기록했어요.`
          : res?.posted ? "거래 원장에 올렸어요." : undefined,
      });
      try { localStorage.setItem(PRINT_AFTER_KEY, printAfter ? "1" : "0"); } catch { /* 기억 못 해도 저장은 끝났다 */ }
      rememberNotifyTo(notifyTo);
      if (res?.id && notifyTo.trim()) {
        void notifyRepairSaved(notifyTo, repairNotice({
          id: res.id, customer: selectedCustomerName, machine: selectedMachineName, content: repairContent,
          technician, total: totalCost, free: isFree, receivable: res.receivable,
        })).then((r) => {
          if (!r) return;
          if (!r.ok) toast({ title: "수리는 저장됐지만 알림을 못 보냈어요", description: r.error, variant: "destructive" });
          else if (r.sent > 0) toast({ title: `${notifyTo}에게 알림을 보냈어요` });
          else toast({ title: "알림 받을 휴대폰이 없어요", description: `${notifyTo} 님이 앱·알림 설정에서 「수리 완료」 알림을 켜야 받아요.` });
        });
      }
      onOpenChange(false);
      if (printAfter && res?.id) onSaved?.(res.id);
    },
    onError: (error: any) => toast({ title: "오류", description: error.message, variant: "destructive" }),
  });

  // 저장이 안 되는 이유를 콕 집어 (아래 안내·흐린 저장 버튼·도우미에 같이 쓴다)
  // 작업현황판·방문수리에서 넘어온 작업과 고른 고객·기계가 다른 점 (다른 손님에게 올라가는 일을 막는다)
  const boardWork: BoardWork | null = draftPrefill?.customerName && !machineId ? {
    customerName: draftPrefill.customerName, phone: draftPrefill.customerPhone,
    machineType: draftPrefill.machineType, model: draftPrefill.model, serial: draftPrefill.serial,
  } : null;
  const sourceLabel = draftPrefill?.sourceLabel ?? "작업현황판";
  const mismatches = boardWork && selectedCustomerId
    ? boardMismatch(boardWork, {
        customerName: selectedCustomerName,
        machine: selectedMachineId && selectedMachineMeta ? { id: selectedMachineId, ...selectedMachineMeta } : null,
      })
    : [];
  const saveProblems = [
    ...repairSaveProblems({
      customerId: selectedCustomerId, machineId: selectedMachineId, machineSearch,
      customerMachineCount: customerMachines.length + relatedMachines.length, repairDate, repairContent,
      machineResultCount: machineSearch.trim() && machineSearchDone === machineSearch ? machineResults.length : null,
    }),
    ...(!stockMachine && repairPaymentProblem(totalCost, paymentMode, parseInt(partialPaid) || 0) ? [repairPaymentProblem(totalCost, paymentMode, parseInt(partialPaid) || 0)!] : []),
    ...(mismatches.length && !mismatchOk ? [`${sourceLabel} 작업과 고른 고객·기계가 달라요. 맞으면 위의 「맞아요, 이대로 저장할게요」에 체크해 주세요`] : []),
  ];
  const valid = saveProblems.length === 0;
  useHelpForm("repair-input", open ? {
    screen: "수리 이력 추가",
    fields: {
      고객: selectedCustomerId ? "골랐음" : machineId ? "(기계 화면에서 열어 고객 칸 없음)" : "안 고름",
      "이 고객의 등록 기계 수": selectedCustomerId ? customerMachines.length : null,
      "관계 고객(법인·가족) 기계 수": selectedCustomerId ? relatedMachines.length : null,
      "수리비 청구": billOption ? `${billOption.name} (${billOption.label})` : null,
      기계: selectedMachineId ? selectedMachineName : "안 고름",
      "기계 검색칸": machineSearch || "",
      "기계 검색 결과 수": machineSearch ? machineResults.length : null,
      수리일: repairDate || "",
      "수리 내용": repairContent ? `${repairContent.length}자` : "비어 있음",
      "담당 기사": technician || "안 고름",
      "부품 줄 수": partRows.length,
      결제: paymentMode,
      "기계 등록 권한": canAddMachine,
    },
    problems: saveProblems,
  } : null);

  // 기계 자동 매칭(작업표 초안)은 비동기로 채워지므로 비교에서 뺀다 — 사람이 입력한 값만 본다
  const snapshot = JSON.stringify({
    repairDate, repairContent, technician, laborCost, operatingHours, notes, accountingPosted, ydsPosted,
    errorCodes: errorCodes.map((c) => c.code), codesResolved,
    paymentMode, partialPaid, freeReason, selectedCustomerId: selectedCustomerId === autoCustomerId ? "" : selectedCustomerId,
    parts: partRows.map((r) => [r.part_name, r.part_number, r.quantity, r.unit_price, r.branch]),
  });
  const closeNow = useCallback(() => onOpenChange(false), [onOpenChange]);
  const payCheck = stockMachine ? null : repairPaymentCheck(totalCost, paymentMode, parseInt(partialPaid) || 0);
  const payWho = billOption?.name || selectedCustomerName || "고객";
  const requestSave = () => {
    if (payCheck) setPayConfirmOpen(true);
    else saveMutation.mutate();
  };
  // 고객·기계를 바꾸면 「이대로 저장」 확인을 다시 받는다
  useEffect(() => { setMismatchOk(false); }, [selectedCustomerId, selectedMachineId]);
  const { requestClose } = useUnsavedGuard({ open, snapshot, onClose: closeNow });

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
          title="수리 이력 추가"
          onClose={requestClose}
          onSave={requestSave}
          saving={saveMutation.isPending}
          saveDisabled={!valid}
          blockedReasons={saveProblems}
        />

        <div
          ref={scrollRef}
          className={`flex-1 min-h-0 overflow-y-auto cursor-grab ${formDialogBodyClass}`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          <div className="space-y-5">
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-muted-foreground">기본 정보</h3>

              {boardWork && draftPrefill && (
                <div className={`rounded-lg border p-3 space-y-2 ${mismatches.length && !mismatchOk ? "border-destructive/50 bg-destructive/5" : "bg-muted/30"}`}>
                  <p className="text-[11px] font-semibold text-muted-foreground">{sourceLabel}에 적힌 작업</p>
                  <div className="grid gap-3 grid-cols-3">
                    <div className="min-w-0">
                      <Label className="text-xs">손님</Label>
                      <p className="text-sm font-medium truncate">{draftPrefill.customerName}</p>
                      {draftPrefill.customerPhone && (
                        <p className="text-xs text-muted-foreground">{draftPrefill.customerPhone}</p>
                      )}
                    </div>
                    <div className="min-w-0">
                      <Label className="text-xs">기계</Label>
                      <p className="text-sm font-medium truncate">{draftPrefill.machineType || "-"}</p>
                    </div>
                    <div className="min-w-0">
                      <Label className="text-xs">품목(모델)</Label>
                      <p className="text-sm font-medium truncate">{draftPrefill.model || "-"}</p>
                      {draftPrefill.serial && <p className="text-[11px] text-muted-foreground font-mono truncate">{draftPrefill.serial}</p>}
                    </div>
                  </div>
                  {boardPick?.customer && selectedCustomerId && selectedCustomerId === autoCustomerId && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-start gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                      <span>
                        {boardPick.customer === "이름" ? "이름이 같은 고객을 골랐어요 (전화번호로는 확인 못 했어요)" : "이름·전화번호가 같은 고객을 골랐어요"}
                        {!selectedMachineId ? " · 기계는 아래에서 직접 골라 주세요"
                          : boardPick.machine ? ` · ${MACHINE_PICK_TEXT[boardPick.machine] ?? "기계"}를 골랐어요` : ""}
                      </span>
                    </p>
                  )}
                  {boardPick && !boardPick.customer && !selectedCustomerId && (
                    <div className="space-y-1.5">
                      <p className="text-xs text-amber-800 dark:text-amber-300 flex items-start gap-1">
                        <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                        <span>
                          이 손님을 딱 한 명으로 찾지 못해 비워 뒀어요.{" "}
                          {boardSuggest.length ? "맞는 고객을 누르거나 아래에서 검색해 주세요." : "아래에서 검색해 고르거나, 없으면 고객부터 등록해 주세요."}
                        </span>
                      </p>
                      {boardSuggest.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {boardSuggest.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => void pickCustomer(c)}
                              className="rounded-full border bg-background px-2.5 py-1 text-xs hover:bg-accent transition-colors"
                            >
                              {c.name} <span className="text-muted-foreground">{c.phone || "번호 없음"}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {mismatches.length > 0 && (
                    <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs space-y-1">
                      <p className="font-semibold text-destructive flex items-center gap-1">
                        <AlertTriangle className="h-3.5 w-3.5" />작업과 달라요 — 다른 손님에게 올라가지 않는지 확인해 주세요
                      </p>
                      <ul className="list-disc pl-4 text-destructive space-y-0.5">
                        {mismatches.map((m) => <li key={m}>{m}</li>)}
                      </ul>
                      <label className="flex items-center gap-2 pt-1 font-medium cursor-pointer">
                        <Checkbox checked={mismatchOk} onCheckedChange={(v) => setMismatchOk(!!v)} />
                        맞아요, 이대로 저장할게요
                      </label>
                    </div>
                  )}
                </div>
              )}

              {stockMachine && ((boardDraft && !boardDraftId) || stockBefore.length > 0) && (
                <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                  {stockBefore.length > 0 && (
                    <div>
                      <p className="font-semibold">이 기계에 이미 올라간 수리가 있어요</p>
                      <ul className="mt-0.5 text-xs text-muted-foreground">
                        {stockBefore.slice(-3).map((r) => <li key={r.id} className="truncate">{r.repair_date.slice(2).replace(/-/g, ".")} · {r.repair_content?.trim() || "정비"} · {formatPrice(repairSum(r).total)}</li>)}
                      </ul>
                      <p className="mt-1 text-xs">같은 수리면 새로 올리지 말고 그 수리를 고쳐 주세요. 다른 수리면 그대로 적으면 돼요.</p>
                    </div>
                  )}
                  {boardDraft && !boardDraftId && (
                    <div className="flex items-center gap-2">
                      <p className="min-w-0 flex-1 text-xs">작업현황판에 적어 둔 내용이 있어요{boardDraft.parts?.length ? ` (부품 ${boardDraft.parts.length}개)` : ""}.</p>
                      <Button type="button" size="sm" variant="outline" className="shrink-0 bg-card" onClick={loadBoardDraft}>불러오기</Button>
                    </div>
                  )}
                </div>
              )}
              {machineId ? (
                <div>
                  <Label>기계</Label>
                  <Input value={selectedMachineName} disabled className="bg-muted" />
                  {otherMachine && <OtherMachineNote />}
                  {billPicker}
                </div>
              ) : (
                <>
                  {/* 1단계: 고객 선택 */}
                  <div className="relative">
                    <Label>1. 고객 선택 *</Label>
                    {selectedCustomerId ? (
                      <SelectedCustomerCard
                        name={selectedCustomerName}
                        phone={selectedCustomerPhone}
                        address={selectedCustomerAddress}
                        onChange={() => { clearCustomer(); setCustomerSearchFocus(true); }}
                      />
                    ) : (
                      <>
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                          <Input
                            placeholder="고객명 또는 전화번호로 검색..."
                            autoFocus={customerSearchFocus}
                            value={customerSearch}
                            onChange={(e) => searchCustomers(e.target.value)}
                            className="pl-9"
                          />
                        </div>
                        {customerResults.length > 0 && (
                          <div className="absolute top-full left-0 right-0 mt-1 bg-popover border rounded-md shadow-lg z-50 max-h-48 overflow-y-auto">
                            {customerResults.map((c) => (
                              <button
                                key={c.id}
                                onClick={() => pickCustomer(c)}
                                className="w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors"
                              >
                                <div className="font-medium">{c.name}</div>
                                <div className="text-xs text-muted-foreground">{c.phone} · {c.address}</div>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* 2단계: 기계 선택 */}
                  <div className="relative">
                    <Label>2. 기계 선택 *</Label>
                    {!selectedCustomerId ? (
                      <p className="text-xs text-muted-foreground py-2">고객을 먼저 선택해주세요.</p>
                    ) : selectedMachineId ? (
                      <>
                      <div className="flex items-center gap-2">
                        <Input value={selectedMachineName} disabled className="bg-muted flex-1" />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9"
                          onClick={() => {
                            setSelectedMachineId("");
                            setSelectedMachineName("");
                            setMachineSearch("");
                          }}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                      {otherMachine && <OtherMachineNote />}
                      {billPicker}
                      </>
                    ) : (
                      <>
                        {customerMachines.length > 0 && (
                          <div className="space-y-1 mb-2">
                            <p className="text-[11px] text-muted-foreground">이 고객의 등록 기계</p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {customerMachines.map((m) => <MachinePickButton key={m.id} m={m} onPick={pickMachine} />)}
                            </div>
                          </div>
                        )}
                        {/* 법인·가족으로 이어진 고객의 기계: 기계는 주인에게 두고 이 고객 이름으로 수리·청구할 수 있다 */}
                        {related.groups.map((g) => (
                          <div key={g.ownerId} className="space-y-1 mb-2">
                            <p className="text-[11px] text-muted-foreground">
                              <span className="font-semibold text-foreground">{g.ownerName}</span> ({g.role}) 기계 · 관계 고객이라 같이 보여요
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {g.machines.map((m) => <MachinePickButton key={m.id} m={m} onPick={pickMachine} owner={g.ownerName} />)}
                            </div>
                          </div>
                        ))}
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                          <Input
                            placeholder={customerMachines.length + relatedMachines.length > 0 ? "다른 기계 검색..." : "모델명, 제조번호, 기종 검색..."}
                            value={machineSearch}
                            onChange={(e) => searchMachines(e.target.value)}
                            className="pl-9"
                          />
                        </div>
                        {(customerMachines.length + relatedMachines.length === 0 || (machineSearch.trim() && machineSearchDone === machineSearch && machineResults.length === 0)) && (
                          <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs space-y-1.5">
                            <p className="text-amber-800 dark:text-amber-300">
                              {machineSearch.trim() && machineSearchDone === machineSearch && machineResults.length === 0
                                ? `이 고객 기계 중 「${machineSearch.trim()}」이(가) 없어요.`
                                : "이 고객에게 등록된 기계가 없어요."}
                              {" "}기계를 먼저 등록해야 수리 이력을 저장할 수 있어요.
                            </p>
                            {canAddMachine ? (
                              <Button type="button" size="sm" variant="outline" className="h-8 gap-1 bg-background" onClick={() => setAddMachineOpen(true)}>
                                <Plus className="h-3.5 w-3.5" />이 고객에게 기계 등록
                              </Button>
                            ) : <p className="text-muted-foreground">기계 등록 권한이 없어요. 관리자에게 등록을 부탁하세요.</p>}
                          </div>
                        )}
                        {machineResults.length > 0 && (
                          <div className="absolute top-full left-0 right-0 mt-1 bg-popover border rounded-md shadow-lg z-50 max-h-48 overflow-y-auto">
                            {machineResults.map((machine) => (
                              <button
                                key={machine.id}
                                onClick={() => pickMachine(machine)}
                                className="w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors"
                              >
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-medium">{machine.model_name}</span>
                                  {isOtherMachine(machine.machine_type) ? <OtherMachineBadge /> : machine.machine_type && (
                                    <span className="text-xs text-muted-foreground">{machine.machine_type}</span>
                                  )}
                                  {selectedCustomerId && machine.customer_id && machine.customer_id !== selectedCustomerId && relatedOwnerName.get(machine.customer_id) && (
                                    <span className="text-[11px] text-sky-700 dark:text-sky-300">{relatedOwnerName.get(machine.customer_id)} 기계</span>
                                  )}
                                </div>
                                <span className="text-xs text-muted-foreground font-mono">{machine.serial_number}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>수리일 *</Label>
                  <Input type="date" value={repairDate} onChange={(e) => setRepairDate(e.target.value)} />
                </div>
                <div>
                  <Label>담당 기사</Label>
                  {/* 직원은 다른 직원 정보를 못 읽으니 이름·팀만 주는 staff_directory로 고른다 (사무실 직원이 기사 이름으로 올릴 때) */}
                  <StaffPicker value={technician} onChange={setTechnician} placeholder="선택하세요" />
                </div>
              </div>

              <div>
                <Label>수리 내용 *</Label>
                <Textarea
                  value={repairContent}
                  onChange={(e) => setRepairContent(e.target.value)}
                  placeholder="수리 내용을 입력하세요"
                  rows={2}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="flex items-center justify-between gap-2">
                  <span>에러코드 <span className="text-muted-foreground font-normal">(선택)</span></span>
                  {errorCodes.length > 0 && (
                    <label className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground cursor-pointer">
                      <Checkbox checked={codesResolved} onCheckedChange={(v) => setCodesResolved(!!v)} />이번 수리로 해결됨
                    </label>
                  )}
                </Label>
                <ErrorCodePicker value={errorCodes} onChange={setErrorCodes} machineModel={modelFromMachineLabel(selectedMachineName)} />
              </div>

              <div>
                <Label>공임비 (원)</Label>
                <Input type="number" value={laborCost} onChange={(e) => setLaborCost(e.target.value)} placeholder="0" />
              </div>
              <div>
                <Label>사용시간 (Hr)</Label>
                <Input
                  type="number"
                  value={operatingHours}
                  onChange={(e) => setOperatingHours(e.target.value)}
                  placeholder="예: 1500"
                />
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t">
              <h3 className="text-sm font-semibold text-muted-foreground">사용 부품</h3>

              {appliedTemplates.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {appliedTemplates.map((template) => (
                    <span
                      key={template.id}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium"
                    >
                      <ListChecks className="h-3 w-3" />
                      {template.name}
                      <button onClick={() => removeTemplate(template.id)} className="hover:bg-primary/20 rounded-full p-0.5">
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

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
                machineModel={modelFromMachineLabel(selectedMachineName)}
                onAdd={addPickedParts}
              />
              <EstimateDiagramPicker
                open={diagramOpen}
                onOpenChange={setDiagramOpen}
                target="수리 부품"
                machineModel={modelFromMachineLabel(selectedMachineName)}
                items={rowsToPanelItems(partRows)}
                onAdd={addPickedParts}
                onUpdate={(key, patch) =>
                  setPartRows((prev) => prev.map((r, i) => (String(i) === key && patch.quantity != null ? { ...r, quantity: patch.quantity } : r)))
                }
                onRemove={(key) => setPartRows((prev) => prev.filter((_, i) => String(i) !== key))}
              />

              <Tabs defaultValue="template">
                <TabsList className="w-full">
                  <TabsTrigger value="template" className="flex-1">템플릿으로 추가</TabsTrigger>
                  <TabsTrigger value="manual" className="flex-1">부품 개별 추가</TabsTrigger>
                </TabsList>

                <TabsContent value="template" className="mt-3 space-y-2">
                  {!templates?.length ? (
                    <p className="text-sm text-muted-foreground text-center py-4">등록된 템플릿이 없습니다.</p>
                  ) : (
                    <>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input placeholder="템플릿 찾기 (이름·부품·부위, 예: 앞차축)" value={tplQuery} onChange={(e) => setTplQuery(e.target.value)} className="pl-9" />
                    </div>
                    {tplMachineModel && (
                      <p className="text-xs text-muted-foreground">{tplMachineModel}{typeOfModel(tplMachineModel, tplSeries) ? ` (${typeOfModel(tplMachineModel, tplSeries)})` : ""}에 맞는 템플릿부터 보여요</p>
                    )}
                    <div className="max-h-[240px] overflow-y-auto pr-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {tplVisible.map(({ t: template, fit }) => {
                          const applied = appliedTemplates.some((item) => item.id === template.id);

                          return (
                            <button
                              key={template.id}
                              onClick={() => !applied && applyTemplate(template)}
                              disabled={applied}
                              className={`text-left p-3 rounded-lg border transition-all ${
                                applied
                                  ? "bg-destructive/10 border-destructive/40 ring-1 ring-destructive/30"
                                  : "hover:bg-accent hover:border-primary/20"
                              }`}
                            >
                              <p className="text-sm font-medium flex items-center gap-1.5">
                                {applied ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-destructive" />
                                ) : (
                                  <ListChecks className="h-3.5 w-3.5 text-primary" />
                                )}
                                {template.template_name}
                                {applied && <span className="text-[10px] text-destructive font-bold ml-auto">적용됨</span>}
                              </p>
                              {(fit >= 2 || template.category || fit === 0) && (
                                <p className="mt-1 flex flex-wrap gap-1 text-[10px]">
                                  {tplMachineModel && fit === 3 && <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">맞는 모델</span>}
                                  {tplMachineModel && fit === 2 && <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 font-semibold text-sky-700 dark:text-sky-300">기종 공통</span>}
                                  {tplMachineModel && fit === 0 && <span className="rounded-full bg-muted px-1.5 py-0.5 text-muted-foreground">다른 기종</span>}
                                  {template.category && <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-800 dark:text-amber-300">{template.category}</span>}
                                </p>
                              )}
                              <p className="text-xs text-muted-foreground mt-1">
                                {(template.repair_template_items || [])
                                  .map((item: any) => item.parts?.part_name)
                                  .filter(Boolean)
                                  .join(", ") || "부품 없음"}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                      {tplVisible.length === 0 && <p className="text-sm text-muted-foreground text-center py-3">맞는 템플릿이 없어요</p>}
                    </div>
                    {tplOthers > 0 && !tplQuery.trim() && (
                      <button type="button" onClick={() => setShowOtherTpl((v) => !v)} className="text-xs text-muted-foreground underline">
                        {showOtherTpl ? "다른 기종 템플릿 접기" : `다른 기종 템플릿 ${tplOthers}개 보기`}
                      </button>
                    )}
                    </>
                  )}
                </TabsContent>

                <TabsContent value="manual" className="mt-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="부품 검색 (품명 또는 부품번호 suffix)..."
                      value={partSearch}
                      onChange={(e) => searchParts(e.target.value)}
                      className="pl-9"
                    />
                    {partResults.length > 0 && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-popover border rounded-md shadow-lg z-50 max-h-48 overflow-y-auto">
                        {partResults.map((part: any) => (
                          <button
                            key={part.id}
                            onClick={() => addPart(part)}
                            className="w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors flex items-center justify-between"
                          >
                            <span>
                              <span className="font-mono text-xs text-muted-foreground">[{part.part_code}]</span>{" "}
                              <span className="font-medium">{part.part_name}</span>
                            </span>
                            <span className="text-xs text-muted-foreground">재고: {part.quantity ?? 0} ({part.branch})</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {partSearch.trim() && partResults.length === 0 && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-popover border rounded-md shadow-lg z-50 p-3 text-sm text-muted-foreground">
                        검색 결과가 없습니다. 아래 "직접 입력"에서 부품을 바로 추가할 수 있습니다.
                      </div>
                    )}
                  </div>

                  <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs text-muted-foreground">직접 입력 (부품관리에 없어도 추가 가능)</Label>
                    </div>
                    <div className="grid grid-cols-12 gap-2">
                      <Input
                        placeholder="부품명 *"
                        value={customPartName}
                        onChange={(e) => setCustomPartName(e.target.value)}
                        className="col-span-12 h-9 sm:col-span-5"
                      />
                      <Input
                        placeholder="부품번호 (선택)"
                        value={customPartNumber}
                        onChange={(e) => setCustomPartNumber(e.target.value)}
                        className="col-span-7 h-9 font-mono text-xs sm:col-span-4"
                      />
                      <Input
                        type="number"
                        min={1}
                        value={customPartQty}
                        onChange={(e) => setCustomPartQty(e.target.value)}
                        className="col-span-3 h-9 text-center sm:col-span-2"
                      />
                      <Button
                        type="button"
                        size="icon"
                        className="col-span-2 h-9 w-full sm:col-span-1"
                        onClick={addCustomPart}
                        title="추가"
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </TabsContent>
              </Tabs>


              {partRows.length > 0 && (
                <div className="space-y-2 mt-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Label className="text-xs text-muted-foreground">사용 부품 목록 ({partRows.length}건)</Label>
                    <div className="flex items-center gap-2">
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
                  </div>
                  <div className="max-h-[240px] overflow-y-auto space-y-2 pr-1">
                    {partRows.map((row, index) => {
                      const remove = (
                        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => removePartRow(index)} aria-label="부품 빼기">
                          <Trash2 className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      );
                      return (
                        // 휴대폰: 1줄 부품명·번호, 2줄 지점·단가·수량·금액 (한 줄이면 이름이 사라지고 금액이 화면 밖으로 밀림)
                        <div
                          key={`${row.part_id}-${index}`}
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={() => handlePartDrop(index)}
                          className={`rounded-md border p-2 sm:flex sm:items-center sm:gap-2 ${
                            draggedPartIndex === index ? "bg-accent/60 border-primary/30" : "bg-muted/50"
                          }`}
                        >
                          <div className="flex items-start gap-2 sm:min-w-0 sm:flex-1 sm:items-center">
                            <div
                              draggable
                              onDragStart={() => setDraggedPartIndex(index)}
                              onDragEnd={() => setDraggedPartIndex(null)}
                              className="shrink-0 cursor-grab rounded-md p-1 text-muted-foreground hover:bg-accent active:cursor-grabbing"
                              title="드래그하여 순서 변경"
                            >
                              <GripVertical className="h-4 w-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-sm font-medium sm:line-clamp-2">{row.part_name}</p>
                              <p className="break-all font-mono text-xs text-muted-foreground">{row.part_number}</p>
                            </div>
                            <div className="sm:hidden">{remove}</div>
                          </div>
                          <div className="mt-1.5 flex items-center gap-1 sm:mt-0 sm:gap-2">
                            <select
                              value={row.branch}
                              onChange={(e) => updatePartRow(index, "branch", e.target.value as "장흥" | "강진")}
                              className="h-8 shrink-0 rounded-md border bg-background px-1 text-xs"
                              title="지점"
                            >
                              <option value="장흥">장흥</option>
                              <option value="강진">강진</option>
                            </select>
                            <Input
                              type="number"
                              inputMode="numeric"
                              value={row.unit_price || ""}
                              onChange={(e) => updatePartRow(index, "unit_price", Number(e.target.value) || 0)}
                              className="h-8 min-w-0 flex-1 px-2 text-right text-sm sm:w-28 sm:flex-none sm:px-3"
                              placeholder="단가"
                              aria-label="단가"
                              min={0}
                            />
                            <Input
                              type="number"
                              inputMode="numeric"
                              value={row.quantity}
                              onChange={(e) => updatePartRow(index, "quantity", Number(e.target.value) || 1)}
                              className="h-8 w-12 shrink-0 px-1 text-center text-sm sm:w-16 sm:px-3"
                              aria-label="수량"
                              min={1}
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
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3 pt-5 pb-2">
            {stockMachine ? (
              <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 space-y-1">
                <p className="text-sm font-semibold text-sky-900 dark:text-sky-200">재고 기계 수리예요 (손님 청구 없음)</p>
                <p className="text-xs text-sky-900/80 dark:text-sky-200/80">
                  거래 원장에 올라가지 않고, 부품·공임 {formatPrice(totalCost)}이 이 기계 판매 손익의 원가로 들어가요. 부품 재고는 그대로 빠져요.
                </p>
                {boardWork0 && <p className="text-xs text-sky-900/80 dark:text-sky-200/80">작업현황판 {boardWork0.row._branch} 「{boardWork0.row.손님성명}」 작업의 수리 내역에도 같이 보여요.</p>}
              </div>
            ) : (
            <div className="rounded-lg border p-3 space-y-2">
              <Label className="text-sm">결제</Label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {REPAIR_PAYMENT_OPTIONS.map(([v,l]) => (
                  <Button key={v} type="button" size="sm" variant={paymentMode === v ? "default" : "outline"} onClick={() => setPaymentMode(v)}
                    className={v === "free" && paymentMode === v ? "bg-emerald-600 hover:bg-emerald-600/90" : undefined}>
                    {v === "free" && <Gift className="h-3.5 w-3.5 mr-1" />}{l}
                  </Button>
                ))}
              </div>
              {isFree && (
                <div className="space-y-1.5">
                  <Input value={freeReason} onChange={(e) => setFreeReason(e.target.value)} className="h-9"
                    placeholder="무상 사유 (예: 보증기간 내 불량, 단골 서비스, 재수리)" />
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">
                    청구 0원으로 저장하고, 원래 금액 {formatPrice(totalCost)}은 무상(서비스) 금액으로 남겨요. 부품 재고는 그대로 빠져요.
                  </p>
                </div>
              )}
              {paymentMode === "partial" && (
                <Input type="number" min={0} value={partialPaid} onChange={(e) => setPartialPaid(e.target.value)} placeholder="받은 금액" className="h-9" />
              )}
              {(paymentMode === "unpaid" || paymentMode === "partial") && totalCost > 0 && (
                <p className="text-xs text-muted-foreground">
                  저장하면 외상 {formatPrice(Math.max(0, totalCost - (paymentMode === "partial" ? parseInt(partialPaid) || 0 : 0)))}이 고객 거래 원장 잔액(미수금)에 더해져요.
                </p>
              )}
            </div>
            )}

            <div className="px-1">
              <PostingChecks idPrefix="accounting-posted" mj={accountingPosted} yds={ydsPosted} onMj={setAccountingPosted} onYds={setYdsPosted} />
            </div>
            <div className="space-y-1.5 px-1">
              <Label className="text-sm flex items-center gap-1.5"><BellRing className="h-4 w-4 text-primary" /> 저장하면 알림 보낼 사람</Label>
              <StaffPicker pushHint value={notifyTo} onChange={setNotifyTo} multiple placeholder="안 보냄 (사무팀 등 골라 주세요)" />
              <p className="text-[11px] text-muted-foreground">「수리 완료」 알림이 가요. 고른 사람은 다음에도 그대로 기억해요.</p>
            </div>
            {onSaved && (
              <div className="flex items-center gap-2 px-1">
                <Checkbox id="print-after" checked={printAfter} onCheckedChange={(v) => setPrintAfter(!!v)} />
                <Label htmlFor="print-after" className="cursor-pointer text-sm">저장하고 바로 거래명세서 인쇄</Label>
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
          {!valid && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 self-center max-w-xs">저장하려면: {saveProblems.join(" · ")}</p>
          )}
        </DialogFooter>
        {selectedCustomerId && (
          <AddMachineForCustomerDialog open={addMachineOpen} onOpenChange={setAddMachineOpen} customerId={selectedCustomerId}
            initialModel={machineSearch} onCreated={(m) => { setCustomerMachines((prev) => [...prev, m]); pickMachine(m); }} />
        )}
      </DialogContent>
      <AlertDialog open={payConfirmOpen} onOpenChange={setPayConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{payCheck?.kind === "partial" ? "일부 입금이 맞아요?" : "완납이 맞아요?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                {payCheck?.kind === "partial" ? (
                  <>
                    <p><b className="text-foreground">{payWho}</b> 님에게 오늘 <b className="text-foreground">{formatPrice(payCheck.paid)}</b>을 받았다고 기록해요.</p>
                    <p>남은 <b className="text-foreground">{formatPrice(payCheck.rest)}</b>은 외상(미수)으로 거래 원장에 남아요.</p>
                  </>
                ) : payCheck ? (
                  <>
                    <p><b className="text-foreground">{payWho}</b> 님에게 수리비 <b className="text-foreground">{formatPrice(payCheck.total)}</b>을 오늘 <b className="text-foreground">다 받았다</b>고 기록해요.</p>
                    <p>외상이 남지 않아요. 아직 돈을 안 받았으면 「외상(미수)」로 저장해 주세요.</p>
                  </>
                ) : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPaymentMode("unpaid")}>외상(미수)로 바꾸기</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setPayConfirmOpen(false); saveMutation.mutate(); }}>
              네, 받았어요 · 저장
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}

type PickableMachine = { id: string; model_name: string | null; serial_number: string | null; machine_type: string | null; classification: string | null };

/** 수리 등록 기계 고르기 버튼 (관계 고객 기계면 주인 이름을 같이) */
function MachinePickButton({ m, onPick, owner }: { m: PickableMachine; onPick: (m: PickableMachine) => void; owner?: string }) {
  const other = isOtherMachine(m.machine_type);
  return (
    <button onClick={() => onPick(m)} className="text-left p-2 rounded-md border hover:bg-accent transition-colors">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm font-medium">{m.model_name}</span>
        {other && <OtherMachineBadge />}
        {(m.classification || (m.machine_type && !other)) && (
          <span className="text-[10px] text-muted-foreground">{[m.classification, other ? null : m.machine_type].filter(Boolean).join(" · ")}</span>
        )}
      </div>
      <span className="text-[11px] text-muted-foreground font-mono">{m.serial_number}</span>
      {owner && <span className="block text-[11px] text-sky-700 dark:text-sky-300">{owner} 기계</span>}
    </button>
  );
}
