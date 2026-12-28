import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { SelectedCustomerCard } from "@/components/SelectedCustomerCard";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import { MachineSearchInput } from "@/components/MachineSearchInput";
import { StaffPicker } from "@/components/StaffPicker";
import { notifyAssignees } from "@/lib/assignments";
import InsurancePhotoManager from "./InsurancePhotoManager";
import InsuranceEstimateEditor from "./InsuranceEstimateEditor";
import { estimateTotals, newKey, type EstimateItem } from "@/lib/insuranceEstimate";
import EstimatePrintDialog from "./EstimatePrintDialog";
import {
  INSURANCE_STATUSES,
  useInsuranceCompanies,
  useInsuranceRepairs,
  useSaveInsuranceRepair,
  statusSideEffects,
  type InsuranceRepair,
  type InsuranceStatus,
} from "@/hooks/useInsurance";
import { ExternalLink, FileText, ShieldCheck } from "lucide-react";
import { InsuranceBillingDialog } from "./InsuranceBillingDialog";
import { billingState, canPickStatus, isAfterBill } from "@/lib/insuranceBilling";

const selectCls =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** 견적번호: INS-연월일-건 번호 앞 4자리 (같은 건은 늘 같은 번호) */
const estimateDocNumber = (id: string | null, createdAt: string | null) => {
  const d = createdAt ? new Date(createdAt) : new Date();
  const ymd = `${String(d.getFullYear() % 100).padStart(2, "0")}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `INS-${ymd}${id ? `-${id.slice(0, 4).toUpperCase()}` : ""}`;
};

/** 새 보험수리를 다른 화면(작업현황판)에서 열 때 미리 채울 값 */
export type InsurancePrefill = {
  customerId?: string | null;
  customerName?: string;
  customerPhone?: string | null;
  customerAddress?: string | null;
  machineId?: string | null;
  machineName?: string;
  machineModel?: string | null;
  branch?: string;
  technician?: string;
  description?: string;
  notes?: string;
};

const num = (v: string) => (v.trim() === "" ? null : Math.round(Number(v.replace(/[^0-9-]/g, "")) || 0));

export default function InsuranceRepairModal({
  open,
  onOpenChange,
  repair: opened,
  prefill,
  onSaved,
  notice,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  repair?: InsuranceRepair | null;
  /** 새 건일 때 미리 채울 값 */
  prefill?: InsurancePrefill | null;
  /** 저장한 뒤 (새 건이면 isNew) — 작업현황판 작업과 잇는 데 쓴다 */
  onSaved?: (id: string, isNew: boolean) => void;
  /** 머리 아래 안내 (예: 작업현황판 작업과 이어져요) */
  notice?: ReactNode;
}) {
  const { toast } = useToast();
  const { data: companies = [] } = useInsuranceCompanies();
  const save = useSaveInsuranceRepair();
  const qc = useQueryClient();
  // 새 건 번호는 창을 열 때 한 번 만든다: 저장을 두 번 눌러도 한 건만 생긴다
  const newId = useRef("");
  const [savedId, setSavedId] = useState<string | null>(null);
  // 청구·입금은 이 창을 연 채로 바뀔 수 있어 목록에서 지금 값을 다시 찾는다
  const { data: list } = useInsuranceRepairs();
  const live = list?.find((x) => x.id === savedId) ?? opened ?? null;
  const bill = billingState(live);
  const [billOpen, setBillOpen] = useState(false);

  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState<string | null>(null);
  const [customerAddress, setCustomerAddress] = useState<string | null>(null);
  // 이미 고른 고객은 카드로 고정하고, 「고객 변경」을 눌렀을 때만 검색을 연다
  const [changingCustomer, setChangingCustomer] = useState(false);
  const customerBackup = useRef<{ id: string | null; name: string; phone: string | null; address: string | null } | null>(null);
  const [machineId, setMachineId] = useState<string | null>(null);
  const [machineName, setMachineName] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [branch, setBranch] = useState("장흥");
  const [technician, setTechnician] = useState("");
  const [status, setStatus] = useState<InsuranceStatus>("수리대기");
  const [accidentDate, setAccidentDate] = useState("");
  const [claimNumber, setClaimNumber] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [quoteId, setQuoteId] = useState("");
  const [estimateAmount, setEstimateAmount] = useState("");
  const [claimAmount, setClaimAmount] = useState("");
  const [deductible, setDeductible] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [machineModel, setMachineModel] = useState<string | null>(null);
  const [items, setItems] = useState<EstimateItem[]>([]);
  // 기존 건의 견적 항목을 다 불러온 뒤에만 저장 때 덮어쓴다 (못 불러왔는데 빈 목록으로 지우지 않게)
  const [itemsReady, setItemsReady] = useState(false);
  const total = estimateTotals(items).total;

  const [printOpen, setPrintOpen] = useState(false);

  const { data: quotes = [] } = useQuery({
    queryKey: ["quotes-picker"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("quotes")
        .select("id, quote_number, customer_name, total_amount, quote_date")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data as any[];
    },
    staleTime: 1000 * 60 * 2,
  });

  useEffect(() => {
    if (!open) return;
    setChangingCustomer(false);
    setBillOpen(false);
    newId.current = crypto.randomUUID();
    customerBackup.current = null;
    const repair = opened;
    if (repair) {
      setCustomerId(repair.customer_id);
      setCustomerName(repair.customers?.name || "");
      setCustomerPhone(repair.customers?.phone || null);
      setCustomerAddress(repair.customers?.address || null);
      setMachineId(repair.machine_id);
      setMachineName(repair.machines?.model_name || "");
      setCompanyId(repair.insurance_company_id || "");
      setBranch(repair.branch || "장흥");
      setTechnician(repair.technician || "");
      setStatus(repair.status);
      setAccidentDate(repair.accident_date || "");
      setClaimNumber(repair.claim_number || "");
      setDescription(repair.description || "");
      setNotes(repair.notes || "");
      setQuoteId(repair.quote_id || "");
      setEstimateAmount(repair.estimate_amount?.toString() || "");
      setClaimAmount(repair.claim_amount?.toString() || "");
      setDeductible(repair.deductible?.toString() || "");
      setPaidAmount(repair.paid_amount?.toString() || "");
      setSavedId(repair.id);
      setMachineModel(repair.machines?.model_name || null);
      setItems([]); setItemsReady(false);
      let cancelled = false;
      (supabase as any)
        .from("insurance_estimate_items")
        .select("*")
        .eq("insurance_repair_id", repair.id)
        .order("sort_order")
        .then(({ data, error }: any) => {
          if (cancelled) return;
          if (error) { toast({ title: "견적 항목을 불러오지 못했습니다", description: error.message, variant: "destructive" }); return; }
          setItems((data || []).map((r: any) => ({
            key: newKey(), item_type: r.item_type, part_code: r.part_code || "", part_name: r.part_name || "",
            quantity: Number(r.quantity) || 1, unit_price: r.unit_price || 0,
            diagram_id: r.diagram_id, diagram_title: r.diagram_title, notes: r.notes,
          })));
          setItemsReady(true);
        });
      return () => { cancelled = true; };
    } else {
      const p = prefill ?? {};
      setCustomerId(p.customerId ?? null); setCustomerName(p.customerName ?? ""); setCustomerPhone(p.customerPhone ?? null); setCustomerAddress(p.customerAddress ?? null);
      setMachineId(p.machineId ?? null); setMachineName(p.machineName ?? "");
      setCompanyId(""); setBranch(p.branch || "장흥"); setTechnician(p.technician ?? ""); setStatus("수리대기");
      setAccidentDate(""); setClaimNumber(""); setDescription(p.description ?? ""); setNotes(p.notes ?? "");
      setQuoteId(""); setEstimateAmount(""); setClaimAmount(""); setDeductible(""); setPaidAmount("");
      setSavedId(null);
      setMachineModel(p.machineModel ?? null); setItems([]); setItemsReady(true);
    }
  }, [open, opened, prefill]); // eslint-disable-line react-hooks/exhaustive-deps

  const snapshot = JSON.stringify({
    customerId, customerName, machineId, companyId, branch, technician, status, accidentDate, claimNumber,
    description, notes, quoteId, estimateAmount, claimAmount, deductible, paidAmount,
    items: items.map(({ key: _k, ...it }) => it),
  });
  const closeNow = useCallback(() => onOpenChange(false), [onOpenChange]);
  const { markClean, requestClose } = useUnsavedGuard({ open, ready: itemsReady, snapshot, onClose: closeNow });

  const startChangeCustomer = () => {
    customerBackup.current = { id: customerId, name: customerName, phone: customerPhone, address: customerAddress };
    setChangingCustomer(true);
  };
  const cancelChangeCustomer = () => {
    const b = customerBackup.current;
    if (b) { setCustomerId(b.id); setCustomerName(b.name); setCustomerPhone(b.phone); setCustomerAddress(b.address); }
    customerBackup.current = null;
    setChangingCustomer(false);
  };

  // 견적서를 선택하면 견적금액을 자동으로 채운다
  useEffect(() => {
    if (!quoteId) return;
    const q = quotes.find((x) => x.id === quoteId);
    if (q && !estimateAmount) setEstimateAmount(String(Math.round(q.total_amount || 0)));
  }, [quoteId, quotes]); // eslint-disable-line react-hooks/exhaustive-deps

  // 청구·입금 창에서 단계와 금액이 바뀌면 이 창의 칸도 따라간다
  const liveKey = live ? `${live.status}|${live.claim_amount ?? ""}|${live.deductible ?? ""}|${live.paid_amount ?? ""}|${live.billed_on ?? ""}` : "";
  useEffect(() => {
    if (!open || !live) return;
    setStatus(live.status);
    setClaimAmount(live.claim_amount?.toString() || ""); setDeductible(live.deductible?.toString() || ""); setPaidAmount(live.paid_amount?.toString() || "");
  }, [liveKey]); // eslint-disable-line react-hooks/exhaustive-deps -- 장부 쪽 값이 바뀔 때만

  /** 저장. stay = 저장하고 이 창을 그대로 둔다 (청구하기로 이어 갈 때) */
  const handleSave = async (stay = false): Promise<boolean> => {
    if (save.isPending) return false;
    if (!customerId && !customerName.trim()) {
      toast({ title: "고객을 선택하세요", variant: "destructive" });
      return false;
    }
    const prevStatus = live?.status;
    try {
      const id = await save.mutateAsync({
        ...(savedId ? { id: savedId } : { new_id: newId.current }),
        row: {
        customer_id: customerId,
        machine_id: machineId,
        insurance_company_id: companyId || null,
        branch,
        technician: technician || null,
        status,
        accident_date: accidentDate || null,
        claim_number: claimNumber || null,
        description: description || null,
        notes: notes || null,
        quote_id: quoteId || null,
        estimate_amount: items.length > 0 ? total : num(estimateAmount),
        // 청구를 올린 뒤에는 금액이 장부에서 온다 (「청구 취소」로만 바꾼다)
        ...(bill === "billed" ? {} : { claim_amount: num(claimAmount), deductible: num(deductible), paid_amount: num(paidAmount) }),
        ...(status !== prevStatus ? statusSideEffects(status) : {}),
        },
        // 견적을 다 불러온 뒤에만 같이 보낸다 (못 불러왔는데 빈 목록으로 지우지 않게)
        ...(itemsReady ? { items: items.map(({ key: _k, ...it }) => it) } : {}),
      });
      setSavedId(id);
      onSaved?.(id, !savedId);
      // 새로 담당 기사가 된 사람에게 알림 (내 업무 「내 담당」에도 뜬다)
      void notifyAssignees(technician, live?.technician, { title: "보험수리 담당", body: [claimNumber, description].filter(Boolean).join(" · ").slice(0, 160) || "보험수리 건이 배정됐어요", url: "/insurance-repairs", tag: `ins-${id}` });
      if (items.length > 0) setEstimateAmount(String(total));
      markClean();
      toast({
        title: savedId ? "보험수리 건을 수정했습니다." : "보험수리 건을 등록했습니다.",
        description: savedId ? undefined : "이제 수리사진을 첨부할 수 있습니다.",
      });
      if (savedId && !stay) onOpenChange(false);
      return true;
    } catch (e: any) {
      toast({ title: "저장하지 못했어요", description: e.message, variant: "destructive" });
      return false;
    }
  };
  // 청구 창은 저장된 값으로 청구하니, 고친 것이 있으면 먼저 저장한다
  const openBilling = async () => {
    if (await handleSave(true)) { await qc.refetchQueries({ queryKey: ["insurance-repairs"] }); setBillOpen(true); }
  };

  const selectedQuote = quotes.find((q) => q.id === quoteId);
  const selectedCompany = companies.find((c) => c.id === companyId);

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : requestClose())}>
      <DialogContent
        hideClose
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => { e.preventDefault(); requestClose(); }}
        className={`max-w-4xl max-h-[92vh] flex flex-col ${formDialogContentClass}`}
      >
        <FormDialogTopBar
          title={opened ? "보험수리 수정" : "보험수리 등록"}
          onClose={requestClose}
          onSave={() => void handleSave()}
          saving={save.isPending}
          saveLabel={savedId ? "저장" : "등록"}
        />

        <div className={`flex-1 min-h-0 overflow-y-auto space-y-4 pb-2 ${formDialogBodyClass}`}>
          <p className="flex items-center gap-2 text-sm">
            <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
            <span className="text-muted-foreground">진행 단계</span>
            <Badge variant="secondary" className="shrink-0">{status}</Badge>
            <span className="text-xs text-muted-foreground">아래 「진행상태」에서 바꿔요</span>
          </p>
          {notice && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-900 dark:text-sky-200">{notice}</div>
          )}
          {/* 고객 · 기계 */}
          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">고객 *</Label>
              {customerId && !changingCustomer ? (
                <SelectedCustomerCard
                  name={customerName}
                  phone={customerPhone}
                  address={customerAddress}
                  onChange={startChangeCustomer}
                />
              ) : (
                <div className="flex items-start gap-2">
                  <CustomerSearchInput
                    className="flex-1"
                    autoFocus={changingCustomer}
                    value={customerName}
                    onChange={(v) => { setCustomerName(v); if (!v) { setCustomerId(null); setCustomerPhone(null); setCustomerAddress(null); setMachineId(null); setMachineName(""); } }}
                    onSelect={(c) => {
                      setCustomerId(c.id); setCustomerPhone(c.phone || null); setCustomerAddress(c.address || null);
                      setMachineId(null); setMachineName(""); setMachineModel(null);
                      setChangingCustomer(false); customerBackup.current = null;
                    }}
                  />
                  {changingCustomer && (
                    <Button type="button" variant="ghost" className="h-10 shrink-0" onClick={cancelChangeCustomer}>취소</Button>
                  )}
                </div>
              )}
            </div>
            <div>
              <Label className="text-xs">기계</Label>
              <MachineSearchInput
                value={machineName}
                customerId={customerId}
                onChange={(v) => { setMachineName(v); if (!v) { setMachineId(null); setMachineModel(null); } }}
                onSelect={(m) => { setMachineId(m.id); setMachineModel(m.model_name); setMachineName(`${m.model_name} (${m.serial_number})`); }}
                placeholder={customerId ? "보유 기계 선택" : "고객을 먼저 선택하세요"}
              />
            </div>
          </div>

          {/* 보험사 · 접수번호 · 사고일 */}
          <div className="grid md:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs">보험사</Label>
              <select className={selectCls} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                <option value="">선택하세요</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.contact_person ? ` · ${c.contact_person}` : ""}{c.phone ? ` · ${c.phone}` : ""}
                  </option>
                ))}
              </select>
              {selectedCompany && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  담당: {selectedCompany.contact_person || "-"}
                  {selectedCompany.phone && (
                    <>
                      {" · "}
                      <a href={`tel:${selectedCompany.phone}`} className="hover:underline">{selectedCompany.phone}</a>
                    </>
                  )}
                </p>
              )}
            </div>
            <div>
              <Label className="text-xs">접수번호</Label>
              <Input value={claimNumber} onChange={(e) => setClaimNumber(e.target.value)} placeholder="보험 접수번호" />
            </div>
            <div>
              <Label className="text-xs">사고일</Label>
              <Input type="date" value={accidentDate} onChange={(e) => setAccidentDate(e.target.value)} />
            </div>
          </div>

          {/* 지점 · 기사 · 진행상태 */}
          <div className="grid md:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs">지점</Label>
              <select className={selectCls} value={branch} onChange={(e) => setBranch(e.target.value)}>
                <option value="장흥">장흥</option>
                <option value="강진">강진</option>
              </select>
            </div>
            <div>
              <Label className="text-xs">담당 기사</Label>
              <StaffPicker pushHint multiple value={technician} onChange={setTechnician} placeholder="담당 기사 선택" />
            </div>
            <div>
              <Label className="text-xs">진행상태</Label>
              <select className={selectCls} value={status} onChange={(e) => setStatus(e.target.value as InsuranceStatus)}>
                {INSURANCE_STATUSES.map((s) => (
                  <option key={s} value={s} disabled={!canPickStatus(live, s)}>{s}</option>
                ))}
              </select>
              {bill !== "skipped" && <p className="text-[11px] text-muted-foreground mt-1">{bill === "billed" ? "청구한 뒤 단계는 받은 돈을 따라 바뀌어요" : "「청구완료」는 아래 「청구하기」를 하면 저절로 바뀌어요"}</p>}
            </div>
          </div>

          {/* 내용 */}
          <div>
            <Label className="text-xs">사고 · 수리 내용</Label>
            <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)}
              placeholder="파손 부위, 수리 내용 등" />
          </div>

          {/* 보험 견적서 (도면 클릭 · 직접 입력) */}
          <InsuranceEstimateEditor
            items={items}
            setItems={setItems}
            machineModel={machineModel}
            onPrint={() => setPrintOpen(true)}
          />
          <EstimatePrintDialog
            open={printOpen}
            onOpenChange={setPrintOpen}
            items={items}
            info={{
              customerName: customerName || "-",
              customerPhone: customerPhone ?? undefined,
              machine: machineName || null,
              insuranceCompany: selectedCompany?.name,
              claimNumber, accidentDate, technician, branch, description,
              docNumber: estimateDocNumber(savedId, live?.created_at ?? null),
            }}
          />

          {/* 판매 견적서 연결 (선택) */}
          <div className="rounded-xl border p-3 space-y-2 bg-muted/20">
            <Label className="text-xs flex items-center gap-1"><FileText className="h-3.5 w-3.5" /> 소비자 판매 견적서 연결 (선택)</Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <select className={selectCls} value={quoteId} onChange={(e) => setQuoteId(e.target.value)}>
                <option value="">견적서 없음</option>
                {quotes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.quote_number} · {q.customer_name || "고객없음"} · {Math.round(q.total_amount || 0).toLocaleString()}원
                  </option>
                ))}
              </select>
              {selectedQuote ? (
                <Button asChild variant="outline" size="sm" className="shrink-0">
                  <Link to={`/quotes/${quoteId}`} target="_blank">
                    <ExternalLink className="h-3.5 w-3.5 mr-1" /> 견적서 열기
                  </Link>
                </Button>
              ) : (
                <Button asChild variant="outline" size="sm" className="shrink-0">
                  <Link to="/quotes/new" target="_blank">
                    <FileText className="h-3.5 w-3.5 mr-1" /> 새 견적서 작성
                  </Link>
                </Button>
              )}
            </div>
          </div>

          {/* 금액 */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <Label className="text-xs">견적금액{items.length > 0 && <span className="text-muted-foreground"> · 견적서 합계</span>}</Label>
              <Input value={items.length > 0 ? total.toLocaleString("ko-KR") : estimateAmount} readOnly={items.length > 0} onChange={(e) => setEstimateAmount(e.target.value)} placeholder="0" />
            </div>
            <div>
              <Label className="text-xs">청구금액 (보험사)</Label>
              <Input inputMode="numeric" readOnly={bill === "billed"} value={claimAmount} onChange={(e) => setClaimAmount(e.target.value)} placeholder="0" />
            </div>
            <div>
              <Label className="text-xs">자기부담금</Label>
              <Input inputMode="numeric" readOnly={bill === "billed"} value={deductible} onChange={(e) => setDeductible(e.target.value)} placeholder="0" />
            </div>
            <div>
              <Label className="text-xs">입금액</Label>
              <Input inputMode="numeric" readOnly={bill === "billed" || (bill === "none" && !(live && isAfterBill(live.status)))} value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} placeholder="0" />
            </div>
          </div>

          <div className="rounded-xl border p-3 flex flex-wrap items-center gap-2">
            <p className="flex-1 min-w-[14rem] text-xs text-muted-foreground">
              {bill === "billed" ? <><b className="text-foreground">{live?.billed_on} 거래 원장에 청구를 올렸어요.</b> 금액이 틀렸으면 「청구 취소」를 하고 다시 청구해요.</>
                : bill === "skipped" ? <><b className="text-foreground">거래 원장에 안 올리기로 한 건이에요.</b> 까닭: {live?.no_ledger_reason}</>
                : <><b className="text-foreground">아직 거래 원장에 없어요.</b> 「청구하기」를 누르면 보험사 몫과 자기부담금이 장부에 한 번만 적혀요.</>}
            </p>
            <Button type="button" variant={bill === "none" ? "default" : "outline"} size="sm" onClick={() => (bill === "none" ? void openBilling() : setBillOpen(true))} disabled={save.isPending || !itemsReady}>
              {bill === "billed" ? "받은 돈 · 청구 취소" : bill === "skipped" ? "장부 다시 정하기" : savedId ? "청구하기" : "저장하고 청구하기"}
            </Button>
          </div>

          <div>
            <Label className="text-xs">비고</Label>
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {/* 수리사진 */}
          <div className="rounded-xl border p-3 space-y-2">
            <Label className="text-xs">수리사진 · 견적서 파일</Label>
            {savedId ? (
              <InsurancePhotoManager repairId={savedId} />
            ) : (
              <p className="text-xs text-muted-foreground">먼저 저장하면 사진을 첨부할 수 있습니다.</p>
            )}
          </div>

        </div>
        {billOpen && <InsuranceBillingDialog repair={live} onClose={() => setBillOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}
