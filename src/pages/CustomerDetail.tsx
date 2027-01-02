import { confirmAction } from "@/components/ui/confirmAction";
import { machineRepairsPath } from "@/lib/serviceLinks";
import { fetchAllRows } from "@/lib/pagination";
import { useState, useMemo, useEffect, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { OtherMachineBadge } from "@/components/StatusBadge";
import { isOtherMachine } from "@/lib/otherMachine";
import { formatPrice, formatDate } from "@/lib/formatters";
import { ArrowLeft, ChevronDown, ChevronRight, Pencil, UserCheck, FolderOpen, Plus, Trash2, ExternalLink, History, Wallet, ShoppingCart, Phone, MapPin, Tractor, Handshake, MoreHorizontal, Combine, Users, FileSignature } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import type { Customer, Machine, Repair } from "@/types/database";
import { CustomerGradeBadge } from "@/pages/CustomersList";
import LastModifiedInfo from "@/components/LastModifiedInfo";
import { FinanceModal } from "@/components/workspace/modals/FinanceModal";
import type { FinanceRecord } from "@/types/workspace";
import { outstandingOf, SOURCE_TYPE_LABELS } from "@/types/workspace";
import { isUnknownSerial, isYanmar, machineFormReady, serialForSave, validateMachineTypeClassification } from "@/lib/machineValidation";
import { splitMounted } from "@/lib/machineKind";
import { useUserRole } from "@/hooks/useUserRole";
import { PartSaleDialog } from "@/components/partSales/PartSaleDialog";
import { PartSaleDetailDialog } from "@/components/partSales/PartSaleDetailDialog";
import { useCustomerPartSales } from "@/components/partSales/usePartSales";
import type { PartSaleRow } from "@/components/partSales/types";
import { PAYMENT_MODE_LABELS } from "@/components/partSales/types";
import { CustomerLedgerCard } from "@/components/customers/CustomerLedgerCard";
import { CustomerAdvanceCard } from "@/components/receivables/CustomerAdvanceCard";
import { CustomerFamilyCard } from "@/components/customers/CustomerFamilyCard";
import { CustomerBoardReservations } from "@/components/operations/BoardReservation";
import { CustomerMergeDialog } from "@/components/customers/CustomerMergeDialog";
import { ChangeHistory } from "@/components/audit/ChangeHistory";
import { FavoriteNote, FavoriteStar } from "@/components/customers/FavoriteStar";
import { AddMachineForCustomerDialog } from "@/components/machines/AddMachineForCustomerDialog";
import { CustomerInfoFields, customerFormFrom, customerRowFrom, saveResident, useResidentAccess, type CustomerFormValue } from "@/components/customers/CustomerInfoFields";
import { asTaxType, TAX_TYPE_LABEL } from "@/lib/taxType";
import { CustomerExtraInfo, useResidentInfo } from "@/components/customers/CustomerExtraInfo";
import { PromiseDialog } from "@/components/receivables/PromiseDialog";
import { PromiseRowItem } from "@/components/receivables/PromiseRowItem";
import { useLedgerSwitchDate, usePromises } from "@/components/receivables/receivableData";
import { accountRecordLine } from "@/lib/mjReconcile";
import { classificationChoices, classificationLabel } from "@/lib/machineModels";
import { toastDeleted } from "@/components/trash/undoDelete";
import { useRelatedMachines } from "@/components/customers/sharedMachineData";
import { useServiceJump } from "@/hooks/useServiceJump";
import { useCustomerFamily } from "@/components/customers/familyData";
import { useCustomerLedger } from "@/components/customers/ledgerData";
import { BillTag } from "@/components/customers/BillCustomerPicker";
import { billNameOf, mergeCustomerRepairs } from "@/lib/billCustomer";
import { todayKst } from "@/lib/kstDate";

const MANUFACTURERS = ["얀마", "구보다", "LS", "TYM", "대동", "존디어", "펜트", "도이치바", "기타"];

export default function CustomerDetail() {
  const { id } = useParams<{ id: string }>();
  const machineSection = useRef<HTMLDivElement>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [machineOpen, setMachineOpen] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(false);
  const [promiseOpen, setPromiseOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const { data: residentInfo } = useResidentInfo(id);
  const { data: ledgerSwitch } = useLedgerSwitchDate();
  const { data: promiseData } = usePromises(id);
  // 지난 약속은 뒤로: 아직 못 받은 것 → 날짜 가까운 순
  const customerPromises = (promiseData?.views ?? []).filter((v) => v.status !== "cancelled")
    .sort((a, b) => Number(a.received >= a.amount || a.status !== "open") - Number(b.received >= b.amount || b.status !== "open") || a.promised_on.localeCompare(b.promised_on));
  const { hasPermission, isAdmin } = useUserRole();
  const canViewPartSales = hasPermission("view_part_sales");
  const canManagePartSales = hasPermission("manage_part_sales");
  const [partSaleOpen, setPartSaleOpen] = useState(false);
  const [partSaleDetail, setPartSaleDetail] = useState<PartSaleRow | null>(null);
  const { data: partSales } = useCustomerPartSales(id, canViewPartSales);
  const [editFinance, setEditFinance] = useState<FinanceRecord | undefined>();
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data: customer, isLoading } = useQuery({
    queryKey: ["customer", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("customers").select("*").eq("id", id!).single();
      if (error) throw error;
      return data as Customer & { user_id: string | null };
    },
  });

  const { data: machines, isLoading: machinesLoading, isError: machinesError } = useQuery({
    queryKey: ["customer-machines", id],
    queryFn: async () => {
      const data = await fetchAllRows((from, to) => supabase.from("machines").select("*")
        .eq("customer_id", id!).order("sale_date", { ascending: false }).order("id").range(from, to));
      return data as Machine[];
    },
  });

  const { data: salesHistory, isLoading: salesLoading, isError: salesError } = useQuery({
    queryKey: ["customer-machine-history", id],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("machine_sales_history")
        .select("*, machines(*)")
        .or(`from_customer_id.eq.${id},to_customer_id.eq.${id}`)
        .order("event_date", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: driveLinks } = useQuery({
    queryKey: ["customer-drive-links", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("customer_drive_links")
        .select("*")
        .eq("customer_id", id!)
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });

  const deleteLinkMutation = useMutation({
    mutationFn: async (linkId: string) => {
      const { error } = await supabase.from("customer_drive_links").delete().eq("id", linkId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-drive-links", id] }),
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  const { data: receivables, isLoading: balanceLoading, isError: balanceError } = useQuery({
    queryKey: ["customer-receivables", id],
    queryFn: async () => {
      const rows = await fetchAllRows((from, to) => supabase
        .from("finance_records")
        .select("*, documents(id, title, doc_type), finance_payments(*)")
        .eq("customer_id", id!)
        .eq("record_type", "receivable")
        .order("created_at", { ascending: false }).order("id").range(from, to));
      return rows as FinanceRecord[];
    },
  });

  const deleteMachineMutation = useMutation({
    mutationFn: async (machineId: string) => {
      const { error } = await supabase.from("machines").delete().eq("id", machineId);
      if (error) throw error;
    },
    onSuccess: (_, machineId) => {
      const refresh = () => {
        qc.invalidateQueries({ queryKey: ["customer-machines", id] });
        qc.invalidateQueries({ queryKey: ["machines"] });
      };
      refresh();
      toastDeleted("기계를 지웠어요", "machines", machineId, refresh);
    },
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  // 현재 보유 + 과거 거래 기계 통합 이력
  const machineHistory = useMemo(() => {
    if (!id) return [];
    const map = new Map<string, any>();
    const today = todayKst();

    const diffDays = (from: string | null, to: string | null) => {
      if (!from || !to) return 0;
      const a = new Date(from).getTime();
      const b = new Date(to).getTime();
      if (isNaN(a) || isNaN(b)) return 0;
      return Math.max(0, Math.floor((b - a) / (1000 * 60 * 60 * 24)));
    };

    // 현재 보유 기계 등록
    machines?.forEach((m) => {
      map.set(m.id, {
        ...m,
        _holding: true,
        _acquiredDate: m.sale_date || m.entry_date,
        _lastEventDate: m.sale_date || m.entry_date,
        _lastEventType: "current",
        _ownershipDays: diffDays(m.sale_date || m.entry_date, today),
      });
    });

    // 거래 이력을 기계별로 그룹화하여 정확한 보유 기간 계산
    const historyByMachine: Record<string, any[]> = {};
    salesHistory?.forEach((h: any) => {
      if (!historyByMachine[h.machine_id]) historyByMachine[h.machine_id] = [];
      historyByMachine[h.machine_id].push(h);
    });

    Object.entries(historyByMachine).forEach(([machineId, events]) => {
      const sorted = [...events].sort((a, b) => a.event_date.localeCompare(b.event_date));
      const isHolding = !!machines?.find(m => m.id === machineId);
      let days = 0;
      let startDate: string | null = null;

      sorted.forEach((e) => {
        if (e.to_customer_id === id) {
          startDate = e.event_date;
        } else if (e.from_customer_id === id && startDate) {
          days += diffDays(startDate, e.event_date);
          startDate = null;
        }
      });

      if (startDate && isHolding) {
        days += diffDays(startDate, today);
      }

      const lastEvent = sorted[sorted.length - 1];
      const lastEventDate = lastEvent?.event_date || (isHolding ? sorted[0]?.machines?.sale_date || sorted[0]?.machines?.entry_date : null);
      const lastEventType = isHolding ? "current" : lastEvent?.event_type;
      const machineData = lastEvent?.machines || machines?.find(m => m.id === machineId);

      if (!machineData) return;

      // history 기반 보유 기간이 계산되지 않았으면 (거래 이력만 있는 경우 등) 단순 기간 fallback
      const fallbackDays = isHolding
        ? diffDays(machineData.sale_date || machineData.entry_date, today)
        : diffDays(machineData.sale_date || machineData.entry_date, lastEventDate);

      const ownershipDays = days > 0 ? days : fallbackDays;

      if (map.has(machineId)) {
        const existing = map.get(machineId);
        existing._lastEventDate = lastEventDate || existing._lastEventDate;
        existing._lastEventType = lastEventType || existing._lastEventType;
        existing._ownershipDays = ownershipDays;
      } else {
        map.set(machineId, {
          ...machineData,
          _holding: isHolding,
          _acquiredDate: machineData.sale_date || machineData.entry_date,
          _lastEventDate: lastEventDate,
          _lastEventType: lastEventType,
          _ownershipDays: ownershipDays,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) =>
      (b._lastEventDate || "").localeCompare(a._lastEventDate || "")
    );
  }, [machines, salesHistory, id]);

  // 본기계에 달린 작업기는 그 기계 줄 밑으로 접는다 (작업기도 기계관리의 한 대: machines.mounted_on)
  const { top: historyRows, unitsOf } = useMemo(() => splitMounted(machineHistory), [machineHistory]);
  const mountedCount = useMemo(() => (machines ?? []).filter((m) => m.mounted_on && machines?.some((h) => h.id === m.mounted_on)).length, [machines]);

  const machineIds = machines?.map(m => m.id) ?? [];
  // 법인·가족으로 이어진 고객의 기계 (기계는 그 고객에게 두고 여기서 같이 본다)
  const related = useRelatedMachines(id);
  // 업무 길잡이·결과 창에서 「거래 원장」「보유 기계」 자리로 바로 온다 (위쪽 카드가 다 그려진 다음)
  const { isFetched: ledgerReady } = useCustomerLedger(id);
  const { isFetched: familyReady } = useCustomerFamily(id);
  useServiceJump(!!customer && ledgerReady && familyReady && !machinesLoading && !salesLoading);

  // 내 기계 수리 + 다른 고객 기계지만 이 고객에게 청구한 수리 (법인으로 계산한 개인 기계 등)
  const { data: repairs, isLoading: repairsLoading, isError: repairsError } = useQuery({
    queryKey: ["customer-repairs", id, machineIds],
    enabled: !!id && machines !== undefined,
    queryFn: async () => {
      const sel = "*, bill:customers!repairs_bill_customer_id_fkey(name), machines(model_name, serial_number, customer_id, customers(name))";
      const list = () => supabase.from("repairs").select(sel).order("repair_date", { ascending: false }).order("id");
      const billed = await fetchAllRows((from, to) => list().eq("bill_customer_id", id!).range(from, to));
      const own: typeof billed = [];
      // 긴 in() 주소와 Data API 행 수 제한을 모두 피한다.
      for (let i = 0; i < machineIds.length; i += 80) {
        const batch = machineIds.slice(i, i + 80);
        own.push(...await fetchAllRows((from, to) => list().in("machine_id", batch).range(from, to)));
      }
      return mergeCustomerRepairs(own, billed);
    },
  });

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-32 w-full" /></div>;
  if (!customer) return <p className="text-muted-foreground">고객을 찾을 수 없습니다.</p>;

  const openReceivables = receivables?.filter(r => !r.is_paid && !r.merged_into);
  const outstanding = openReceivables?.reduce((sum, r) => sum + outstandingOf(r), 0) ?? 0;

  // Group repairs by machine
  const repairsByMachine: Record<string, { machineName: string; items: NonNullable<typeof repairs> }> = {};
  repairs?.forEach((r) => {
    const mid = r.machine_id;
    if (!repairsByMachine[mid]) {
      const owner = r.machines?.customer_id && r.machines.customer_id !== id ? r.machines?.customers?.name : null;
      const name = [r.machines?.model_name || "알 수 없음", r.machines?.serial_number, owner && owner + " 기계"].filter(Boolean).join(" · ");
      repairsByMachine[mid] = { machineName: name, items: [] };
    }
    repairsByMachine[mid].items.push(r);
  });

  return (
    <div>
      <Link to="/customers" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft className="h-4 w-4 mr-1" /> 고객 목록
      </Link>

      <Card className="mb-6 overflow-hidden">
        <CardContent className="p-5 sm:p-6">
          <div className="flex items-start gap-2 sm:gap-4">
            <div aria-hidden="true" className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center text-2xl font-extrabold shrink-0">
              {customer.name.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-[28px] font-extrabold tracking-tight [overflow-wrap:anywhere]">{customer.name}</h1>
                {customer.grade && <CustomerGradeBadge grade={customer.grade} />}
                {customer.tax_type && customer.tax_type !== "과세" && (
                  <Badge variant="secondary" className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" title="부가세 구분 (정보 수정에서 바꿔요)">
                    {TAX_TYPE_LABEL[asTaxType(customer.tax_type)]}
                  </Badge>
                )}
                {customer.user_id && (
                  <Badge variant="secondary" className="gap-1 rounded-full">
                    <UserCheck className="h-3 w-3" /> 계정 연동됨
                  </Badge>
                )}
              </div>
              <LastModifiedInfo
                updatedBy={(customer as any).updated_by}
                updatedAt={(customer as any).updated_at}
                className="mt-1"
              />
            </div>
            <div className="flex gap-2 shrink-0">
              <FavoriteStar customerId={customer.id} />
              {customer.phone && (
                <Button asChild className="h-11 rounded-xl px-4 hidden sm:inline-flex">
                  <a href={`tel:${customer.phone}`}><Phone className="h-4 w-4 mr-1.5" />전화</a>
                </Button>
              )}
              <Button variant="outline" className="h-11 w-11 p-0 rounded-xl" onClick={() => setEditOpen(true)} aria-label="고객 정보 수정" title="수정">
                <Pencil className="h-4 w-4" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="h-11 w-11 p-0 rounded-xl" aria-label="고객 메뉴" title="더 보기">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuItem asChild><Link to={`/documents?tab=sign&customer=${customer.id}`}><FileSignature className="h-4 w-4 mr-2" />보관증·계약서 (서명 문서)</Link></DropdownMenuItem>
                  {isAdmin && <DropdownMenuItem onSelect={() => setMergeOpen(true)}><Combine className="h-4 w-4 mr-2" />다른 고객과 합치기</DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className="grid gap-2 lg:grid-cols-3 mt-4">
            <a
              href={customer.phone ? `tel:${customer.phone}` : undefined}
              className="flex items-center gap-3 rounded-2xl bg-muted/60 px-4 py-3 min-w-0 hover:bg-muted transition-colors"
            >
              <Phone className="h-4 w-4 text-primary shrink-0" />
              <span className="min-w-0">
                <span className="block text-xs text-muted-foreground">연락처</span>
                <span className="block font-semibold tabular-nums truncate">{customer.phone || "-"}</span>
              </span>
            </a>
            <div className="flex items-center gap-3 rounded-2xl bg-muted/60 px-4 py-3 min-w-0">
              <MapPin className="h-4 w-4 text-primary shrink-0" />
              <span className="min-w-0">
                <span className="block text-xs text-muted-foreground">주소{customer.zip_code ? ` (${customer.zip_code})` : ""}</span>
                <span className="block font-semibold [overflow-wrap:anywhere]" title={customer.address ?? undefined}>{customer.address || "-"}</span>
              </span>
            </div>
            <button
              type="button"
              aria-controls="customer-machines"
              className="flex min-w-0 items-center gap-3 rounded-2xl bg-primary/10 px-4 py-3 text-left transition-colors hover:bg-primary/15"
              onClick={() => {
                machineSection.current?.focus({ preventScroll: true });
                machineSection.current?.scrollIntoView({ block: "start" });
              }}
            >
              <Tractor className="h-5 w-5 shrink-0 text-primary" />
              <span className="flex-1">
                <span className="block text-xs text-muted-foreground">보유 기계</span>
                <span className="block font-semibold">
                  {machinesError ? "조회 실패" : machinesLoading ? "조회 중" : `${(machines?.length ?? 0) - mountedCount}대`}
                  {mountedCount > 0 && <span className="text-xs font-normal text-muted-foreground"> · 달린 작업기 {mountedCount}</span>}
                  {related.machines.length > 0 && <span className="text-xs font-normal text-muted-foreground"> · 관계 고객 {related.machines.length}대</span>}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary">
                목록 보기<ChevronDown className="h-4 w-4" />
              </span>
            </button>
          </div>
          <CustomerExtraInfo customer={customer} resident={residentInfo} />
          {customer.notes && (
            <p className="mt-3 text-sm text-muted-foreground rounded-2xl border border-dashed px-4 py-3 whitespace-pre-wrap">{customer.notes}</p>
          )}
          <FavoriteNote customerId={customer.id} />
        </CardContent>
      </Card>

      {/* 가족·관계: 서로 바로 가기, 미수 함께(대표 장부)/따로 */}
      <CustomerFamilyCard customer={customer} canEdit={isAdmin || hasPermission("edit_customers")} canBill={isAdmin || hasPermission("manage_receivables")} />

      {/* 미수금과 따로 맡아 둔 계약금 */}
      <CustomerAdvanceCard customer={{ id: customer.id, name: customer.name }} canManage={isAdmin || hasPermission("manage_receivables")} />

      {/* 천년경영식 거래 원장 (해·달별) */}
      <div id="customer-ledger" data-service-target tabIndex={-1} className="scroll-mt-[calc(var(--sat,0px)+76px)] outline-none">
        <CustomerLedgerCard customer={customer} canManage={hasPermission("manage_receivables") || isAdmin} />
      </div>
      {isAdmin && <CustomerMergeDialog open={mergeOpen} onOpenChange={setMergeOpen} current={{ id: customer.id, name: customer.name }} />}

      {/* 구글 드라이브 링크 */}
      <Card className="mb-6">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <CardTitle className="min-w-0 text-base font-semibold flex items-center gap-2">
            <FolderOpen className="h-4 w-4 shrink-0 text-muted-foreground" />
            사진/서류 (드라이브)
            {driveLinks && driveLinks.length > 0 && (
              <span className="text-sm font-normal text-muted-foreground">({driveLinks.length})</span>
            )}
          </CardTitle>
          <Button size="sm" variant="outline" className="shrink-0" onClick={() => setLinkOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> 링크 추가
          </Button>
        </CardHeader>
        <CardContent>
          {!driveLinks || driveLinks.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              등록된 드라이브 링크가 없습니다.
            </p>
          ) : (
            <div className="space-y-2">
              {driveLinks.map((link: any) => (
                <div key={link.id} className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-muted/40 hover:bg-muted/60 transition-colors group">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center shrink-0">
                    <FolderOpen className="h-4 w-4 text-blue-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{link.label}</p>
                    <p className="text-xs text-muted-foreground truncate">{link.url}</p>
                  </div>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 p-1.5 rounded-md hover:bg-blue-100 text-blue-600 transition-colors"
                    title="드라이브 열기"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                  <Button
                    variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground/50 hover:text-destructive opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={async () => { if (await confirmAction(`"${link.label}" 링크를 삭제하시겠습니까?`, "delete")) deleteLinkMutation.mutate(link.id); }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 미수금 */}
      {canViewPartSales && (
        <Card className="mb-6">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
            <CardTitle className="min-w-0 text-base font-semibold flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 shrink-0 text-muted-foreground" />
              부품 구매 내역
              {partSales && partSales.length > 0 && (
                <Badge variant="secondary" className="text-xs">
                  {partSales.length}건 · {formatPrice(partSales.reduce((s, r) => s + Number(r.total_amount), 0))}
                </Badge>
              )}
            </CardTitle>
            {canManagePartSales && customer && (
              <Button size="sm" variant="outline" className="shrink-0" onClick={() => setPartSaleOpen(true)}>
                <Plus className="h-4 w-4 mr-1" /> 부품 판매
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {!partSales || partSales.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">부품 구매 내역이 없습니다.</p>
            ) : (
              <div className="space-y-2">
                {partSales.slice(0, 20).map((s) => {
                  const items = s.part_sale_items ?? [];
                  return (
                    <button key={s.id} type="button" onClick={() => setPartSaleDetail(s)}
                      className="w-full text-left flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 rounded-lg bg-muted/40 hover:bg-muted/60 transition-colors">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">
                          {items.slice(0, 2).map((i) => `${i.part_name || i.part_code} ×${i.quantity}`).join(", ")}
                          {items.length > 2 ? ` 외 ${items.length - 2}건` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">{s.sale_date} · {s.branch}</p>
                      </div>
                      <Badge className={`text-[11px] shrink-0 ${s.payment_mode === "paid" ? "bg-green-500/15 text-green-700 dark:text-green-400" : "bg-amber-500/15 text-amber-700 dark:text-amber-400"}`}>
                        {PAYMENT_MODE_LABELS[s.payment_mode]}
                      </Badge>
                      <span className="text-sm font-bold tabular-nums shrink-0">{formatPrice(s.total_amount)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="mb-6">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <CardTitle className="min-w-0 text-base font-semibold flex items-center gap-2">
            <Wallet className="h-4 w-4 shrink-0 text-muted-foreground" />
            미수금
            {!!openReceivables?.length && (
              <Badge variant="secondary" className="text-xs">
                잔액 {formatPrice(outstanding)}
              </Badge>
            )}
          </CardTitle>
          <div className="flex gap-2 shrink-0">
            <Button size="sm" variant="outline" onClick={() => setPromiseOpen(true)}>
              <Handshake className="h-4 w-4 mr-1" /> 입금 약속
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => { setEditFinance(undefined); setFinanceOpen(true); }}
            >
              <Plus className="h-4 w-4 mr-1" /> 미수금 등록
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {balanceError ? <p role="alert">미수금을 불러오지 못했어요.</p> : balanceLoading ? <Skeleton className="h-16" /> : !receivables?.length ? (
            <p className="text-sm text-muted-foreground text-center py-4">미수금이 없습니다.</p>
          ) : (
            <div className="space-y-2">
              {receivables.map((r) => {
                const balance = outstandingOf(r);
                const todayStr = todayKst();
                const overdue = !r.is_paid && !!r.due_date && r.due_date < todayStr;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => { setEditFinance(r); setFinanceOpen(true); }}
                    className="w-full text-left flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 rounded-lg bg-muted/40 hover:bg-muted/60 transition-colors"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        {r.source_type === "ledger" ? "거래 원장 잔액" : r.documents?.title || r.notes || `${SOURCE_TYPE_LABELS[r.source_type] ?? "미수금"} 미수금`}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {r.source_type === "ledger" ? `${accountRecordLine(r, ledgerSwitch ?? null)}${r.due_date ? ` · 만기 ${r.due_date}` : ""}` : r.due_date ? `만기 ${r.due_date}` : `등록 ${r.created_at?.slice(0, 10)}`}
                        {(r.finance_payments?.length ?? 0) > 0 ? ` · 입금 ${r.finance_payments!.length}회` : ""}
                      </p>
                    </div>
                    {r.merged_into ? (
                      <Badge variant="secondary" className="text-[11px] shrink-0">천년경영 미수로 합침</Badge>
                    ) : r.is_paid ? (
                      <Badge className="text-[11px] bg-green-500/15 text-green-700 dark:text-green-400 shrink-0">완납</Badge>
                    ) : overdue ? (
                      <Badge className="text-[11px] bg-destructive/15 text-destructive shrink-0">연체</Badge>
                    ) : null}
                    <span className={`text-sm font-bold tabular-nums shrink-0 ${balance > 0 ? "text-destructive" : "text-green-500"}`}>
                      {formatPrice(balance)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {customerPromises.length > 0 && (
            <div className="mt-4 space-y-1.5">
              <p className="text-sm font-semibold flex items-center gap-1.5"><Handshake className="h-4 w-4 text-muted-foreground" />입금 약속</p>
              <ul className="rounded-2xl border divide-y">
                {customerPromises.slice(0, 6).map((v) => <PromiseRowItem key={v.id} v={v} showCustomer={false} />)}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
      <PromiseDialog open={promiseOpen} onOpenChange={setPromiseOpen} customer={customer ? { id: customer.id, name: customer.name } : null}
        outstanding={outstanding} />

      <Card ref={machineSection} id="customer-machines" data-service-target tabIndex={-1} aria-label="보유·구매·이전 기계" role="region"
        className="mb-6 scroll-mt-[calc(var(--sat,0px)+76px)] focus-visible:ring-2 focus-visible:ring-primary">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <CardTitle className="min-w-0 text-base font-semibold flex items-center gap-2">
            <History className="h-4 w-4 shrink-0 text-muted-foreground" />
            보유/구매/이전 기계 ({historyRows.length})
          </CardTitle>
          <Button size="sm" variant="outline" className="shrink-0" onClick={() => setMachineOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> 기계 추가
          </Button>
        </CardHeader>
        <CardContent>
          {/* 작업현황판에서 이 손님에게 나가기로 정해 둔 재고 기계 (출고 때 판매 처리) */}
          <CustomerBoardReservations customerId={id!} />
          {machinesError || salesError ? <p role="alert">보유·이전 기계를 모두 불러오지 못했어요.</p> : null}
          {machinesLoading || salesLoading ? <Skeleton className="h-16" /> : machineHistory.length === 0 ? (
            !machinesError && !salesError && <p className="text-sm text-muted-foreground">구매/보유/이전 기계 기록이 없습니다.</p>
          ) : (
            <div className="space-y-2">
              {historyRows.map((m) => {
                const other = isOtherMachine(m.machine_type);
                const units = unitsOf.get(m.id) ?? [];
                // 타사기계는 우리가 판 게 아니라 「판매완료」 대신 「고객 연결」
                const status = other && m._lastEventType === "sale" ? "customer_link" : m._lastEventType;
                const statusLabel =
                  status === "current" ? "보유중" :
                  status === "sale" ? "판매완료" :
                  status === "trade_in" ? "중고 인수" :
                  status === "customer_link" ? "고객 연결" :
                  status === "transfer" ? "소유권 이전" :
                  status === "return" ? "판매 취소(반납)" :
                  status === "trade_in_back" ? "보상 중고 돌려받음" : "-";
                const statusColor =
                  status === "current" ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" :
                  status === "sale" ? "bg-blue-500/10 text-blue-500 border-blue-500/20" :
                  status === "trade_in" ? "bg-amber-500/10 text-amber-500 border-amber-500/20" :
                  "bg-muted text-muted-foreground border-border";

                return (
                  <div key={m.id} className="space-y-1">
                  <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-muted/40 p-3 transition-colors hover:bg-muted/70 group lg:flex-row lg:items-center lg:gap-4">
                    <Link to={`/machines/${m.id}`} className="relative block min-h-11 min-w-0 pr-6 lg:flex-1">
                      <p className="font-semibold [overflow-wrap:anywhere]">{m.model_name}</p>
                      <ChevronRight className="absolute right-0 top-3 h-4 w-4 text-muted-foreground" />
                      <p className="font-mono text-sm text-muted-foreground [overflow-wrap:anywhere]">{m.serial_number}</p>
                      {(m as any).engine_number && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">엔진: {(m as any).engine_number}</p>}
                      {m.key_number && <p className="text-xs text-amber-700 dark:text-amber-300 [overflow-wrap:anywhere]">키 번호: <span className="font-mono">{m.key_number}</span></p>}
                    </Link>
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 lg:flex lg:max-w-[60%] lg:flex-wrap lg:justify-end lg:gap-x-4 lg:text-right">
                      <div className="col-start-1 flex flex-wrap items-center gap-1 lg:flex-col lg:items-end">
                        {other && <OtherMachineBadge />}
                        <span className={`whitespace-nowrap text-xs px-2 py-0.5 rounded-full border ${statusColor}`}>{statusLabel}</span>
                        {(m as any).classification && <Badge variant="outline" className="whitespace-nowrap text-xs">{(m as any).classification}</Badge>}
                      </div>
                      <div className="col-start-1 flex min-w-0 flex-wrap gap-x-2 text-xs text-muted-foreground lg:flex-col lg:items-end">
                        <span>보유 {m._ownershipDays.toLocaleString()}일</span>
                        {m._lastEventDate && <span>마지막 거래 {formatDate(m._lastEventDate)}</span>}
                      </div>
                      {m._holding && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="col-start-2 row-start-1 row-span-2 h-10 w-10 shrink-0 text-muted-foreground hover:text-destructive"
                          aria-label={`${m.model_name} ${m.serial_number ?? ""} 삭제`}
                          onClick={async (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (await confirmAction(`"${m.model_name} (${m.serial_number})" 기계를 정말로 삭제하시겠습니까?\n연결된 수리 이력도 함께 사라질 수 있습니다.`, "delete")) {
                              deleteMachineMutation.mutate(m.id);
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                  {units.length > 0 && (
                    <div className="ml-3 flex flex-wrap items-center gap-1.5 border-l-2 border-primary/20 pl-3 text-xs">
                      <span className="text-muted-foreground">달린 작업기</span>
                      {units.map((u) => (
                        <Link key={u.id} to={`/machines/${u.id}`} className="rounded-full bg-muted/60 px-2 py-1 font-medium hover:bg-muted [overflow-wrap:anywhere]">
                          {u.model_name}{u.serial_number && !isUnknownSerial(u.serial_number) ? ` · ${u.serial_number}` : ""}
                        </Link>
                      ))}
                    </div>
                  )}
                  </div>
                );
              })}
            </div>
          )}
          {related.groups.length > 0 && (
            <div className="mt-4 border-t pt-3 space-y-3">
              <div>
                <p className="text-sm font-semibold flex items-center gap-1.5"><Users className="h-4 w-4 text-muted-foreground" />관계 고객 기계 (같이 보기)</p>
                <p className="text-xs text-muted-foreground mt-0.5">기계는 아래 고객에게 등록돼 있어요. 계산만 따로 하면 수리 등록 때 「수리비 청구」에서 이 고객을 고르세요.</p>
              </div>
              {related.groups.map((g) => (
                <div key={g.ownerId}>
                  <Link to={`/customers/${g.ownerId}`} className="text-xs font-semibold hover:text-primary">
                    {g.ownerName} <span className="font-normal text-muted-foreground">({g.role}) · {g.machines.length}대</span>
                  </Link>
                  <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                    {g.machines.map((m) => (
                      <li key={m.id}>
                        <Link to={`/machines/${m.id}`} className="block rounded-lg border px-3 py-2 hover:bg-muted/50 transition-colors">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-medium [overflow-wrap:anywhere]">{m.model_name}</span>
                            {isOtherMachine(m.machine_type) && <OtherMachineBadge />}
                            {m.classification && <span className="text-[11px] text-muted-foreground">{m.classification}</span>}
                          </span>
                          <span className="block text-xs font-mono text-muted-foreground [overflow-wrap:anywhere]">{m.serial_number}</span>
                          {m.key_number && <span className="block text-xs text-amber-700 dark:text-amber-300">키 번호: <span className="font-mono">{m.key_number}</span></span>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base font-semibold">전체 수리 이력</CardTitle></CardHeader>
        <CardContent>
          {machinesError || repairsError ? <p role="alert">수리 이력을 불러오지 못했어요.</p> : machinesLoading || repairsLoading ? <Skeleton className="h-16" /> : !repairs?.length ? (
            <p className="text-sm text-muted-foreground">수리 이력이 없습니다.</p>
          ) : (
            <div className="space-y-6">
              {Object.entries(repairsByMachine).map(([mid, group]) => (
                <div key={mid}>
                  <h4 className="text-sm font-semibold mb-2 [overflow-wrap:anywhere]">{group.machineName}</h4>
                  <div className="space-y-2">
                    {group.items.map((r) => (
                      // 누르면 기계 상세에서 이 수리가 표시되고 사용 부품이 펼쳐진다
                      <Link key={r.id} to={machineRepairsPath(mid, r.id)} className="relative block rounded-xl bg-muted/40 p-3 pr-9 hover:bg-muted/70 transition-colors">
                        <ChevronRight className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <div className="flex justify-between gap-2">
                          <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{r.repair_content}</p>
                          {r.total_cost > 0 && <span className="shrink-0 text-sm tabular-nums font-medium">{formatPrice(r.total_cost)}</span>}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {formatDate(r.repair_date)}{r.technician ? ` · ${r.technician}` : ""}
                          {r.labor_cost > 0 ? ` · 공임비 ${formatPrice(r.labor_cost)}` : ""}
                          {r.stock_repair ? " · 재고 때 수리(청구 없음)" : ""}
                        </p>
                        {r.bill_customer_id && r.bill_customer_id !== id && billNameOf(r) && <BillTag name={billNameOf(r)!} className="mt-1" />}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {customer && <EditCustomerDialog open={editOpen} onOpenChange={setEditOpen} customer={customer} residentMasked={residentInfo?.masked} />}
      <AddDriveLinkDialog open={linkOpen} onOpenChange={setLinkOpen} customerId={id!} />
      <AddMachineForCustomerDialog open={machineOpen} onOpenChange={setMachineOpen} customerId={id!} />
      <FinanceModal
        open={financeOpen}
        onClose={() => { setFinanceOpen(false); setEditFinance(undefined); }}
        initialData={editFinance}
        defaultCustomerId={id!}
      />
      <PartSaleDialog
        open={partSaleOpen}
        onOpenChange={setPartSaleOpen}
        initialCustomer={customer ? { id: customer.id, name: customer.name, phone: customer.phone ?? null } : null}
      />
      <PartSaleDetailDialog sale={partSaleDetail} onClose={() => setPartSaleDetail(null)} canManage={canManagePartSales} />
      <ChangeHistory table="customers" rowId={customer.id} className="mt-6" />
    </div>
  );
}

function AddDriveLinkDialog({ open, onOpenChange, customerId }: { open: boolean; onOpenChange: (v: boolean) => void; customerId: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState({ label: "", url: "" });

  const mutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("customer_drive_links").insert({
        customer_id: customerId,
        label: form.label,
        url: form.url,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customer-drive-links", customerId] });
      toast({ title: "링크가 추가되었습니다." });
      onOpenChange(false);
      setForm({ label: "", url: "" });
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const isValid = form.label.trim() && form.url.trim().startsWith("http");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-blue-600" /> 드라이브 링크 추가
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>분류명 *</Label>
            <Input
              value={form.label}
              onChange={e => setForm(f => ({ ...f, label: e.target.value }))}
              placeholder="예: 융자서류, 인물사진, 수리사진 2024"
            />
          </div>
          <div>
            <Label>구글 드라이브 링크 *</Label>
            <Input
              value={form.url}
              onChange={e => setForm(f => ({ ...f, url: e.target.value }))}
              placeholder="https://drive.google.com/drive/folders/..."
            />
            <p className="text-xs text-muted-foreground mt-1">
              드라이브에서 폴더 우클릭 → 공유 → 링크 복사
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={!isValid || mutation.isPending}>
            {mutation.isPending ? "추가 중..." : "추가"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const GRADES = ["VVIP", "VIP", "GOLD", "SILVER"];
const GRADE_STYLES: Record<string, string> = {
  VVIP:   "bg-gradient-to-r from-violet-600 to-purple-500 text-white",
  VIP:    "bg-gradient-to-r from-amber-500 to-orange-400 text-white",
  GOLD:   "bg-gradient-to-r from-yellow-400 to-amber-400 text-white",
  SILVER: "bg-gradient-to-r from-slate-400 to-gray-400 text-white",
};

function EditCustomerDialog({ open, onOpenChange, customer, residentMasked }: { open: boolean; onOpenChange: (v: boolean) => void; customer: Customer; residentMasked?: string | null }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const canResident = useResidentAccess();
  const [info, setInfo] = useState<CustomerFormValue>(customerFormFrom(customer));
  const [form, setForm] = useState({ grade: customer.grade || "" });
  useEffect(() => { if (open) { setInfo(customerFormFrom(customer)); setForm({ grade: customer.grade || "" }); } }, [open, customer]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!info.name.trim() || !info.phone.trim()) throw new Error("고객명과 연락처를 적어 주세요");
      const { error } = await supabase.from("customers").update({ ...customerRowFrom(info), grade: form.grade || null }).eq("id", customer.id);
      if (error) throw error;
      if (canResident) await saveResident(customer.id, info.resident);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customer-resident", customer.id] });
      qc.invalidateQueries({ queryKey: ["customer", customer.id] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      toast({ title: "고객 정보가 수정되었습니다." });
      onOpenChange(false);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader><DialogTitle>고객 정보 수정</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <CustomerInfoFields value={info} onChange={setInfo} canResident={canResident} residentMasked={residentMasked} />
          <div>
            <Label>고객 등급</Label>
            <div className="flex gap-2 mt-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setForm(f => ({ ...f, grade: "" }))}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${!form.grade ? "border-foreground bg-foreground text-background" : "border-muted text-muted-foreground hover:border-foreground/40"}`}
              >
                없음
              </button>
              {GRADES.map(g => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setForm(f => ({ ...f, grade: g }))}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold tracking-wide transition-all ${form.grade === g ? GRADE_STYLES[g] : "border border-muted text-muted-foreground hover:border-foreground/40"}`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>{mutation.isPending ? "저장 중..." : "저장"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
