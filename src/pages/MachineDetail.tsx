import { repairIdFromHash, serviceTarget } from "@/lib/serviceLinks";
import { useServiceJump } from "@/hooks/useServiceJump";
import { fetchAllRows } from "@/lib/pagination";
import { attachmentFitWarning } from "@/lib/attachments";
import { BillTag } from "@/components/customers/BillCustomerPicker";
import { billNameOf } from "@/lib/billCustomer";
import { FertilizerSerialHint, StockAttachmentPick, UnmountButton, type HostMachine } from "@/components/attachments/StockAttachments";
import { MachineMergeDialog, MountedOnLine, MountedUnitsSection, SerialCheckBanner, useMountedUnits, type MachineLite } from "@/components/machines/MachineUnits";
import { kindOf, machineKindFor, MACHINE_KINDS, type MachineKind } from "@/lib/machineKind";
import { useEffect, useState } from "react";
import { useParams, Link, useSearchParams } from "react-router-dom";
import { useUserRole } from "@/hooks/useUserRole";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { MachineBadges, OtherMachineNote } from "@/components/StatusBadge";
import { isOtherMachine } from "@/lib/otherMachine";
import { formatPrice, formatDate } from "@/lib/formatters";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Plus, Pencil, Printer, ChevronDown, ChevronUp, Tractor, Trash2, Zap, Undo2, History, ArrowRight, Images, Cog, Recycle, Globe, UserPlus, RotateCcw, Combine } from "lucide-react";
import MachineSaleDialog, { LinkBuyerDialog } from "@/components/machines/MachineSaleDialog";
import MachineReturnDialog from "@/components/machines/MachineReturnDialog";
import { SaleProfitCard } from "@/components/machines/SaleProfitCard";
import { saleEventLabel } from "@/lib/machineSale";
import { useUsedListingFor, manwon } from "@/components/used/usedData";
import { USED_STATUS_LABEL, USED_STATUS_TONE } from "@/lib/usedMachines";
import { Textarea } from "@/components/ui/textarea";
import RepairInputModal from "@/components/RepairInputModal";
import type { Machine, Customer, Repair } from "@/types/database";
import { keyNumberForSave, serialForSave, validateMachineTypeClassification } from "@/lib/machineValidation";
import LastModifiedInfo from "@/components/LastModifiedInfo";
import MachinePhotoManager from "@/components/machines/MachinePhotoManager";
import { ChangeHistory } from "@/components/audit/ChangeHistory";
import { MachineModelField } from "@/components/machines/MachineModelField";
import { MachineKeyNumber } from "@/components/machines/MachineKeyNumber";
import { MachineStorageLocation } from "@/components/machines/StorageLocation";
import { MachineBoardReservation } from "@/components/operations/BoardReservation";
import { classificationChoices, classificationLabel } from "@/lib/machineModels";

const MANUFACTURERS = ["얀마", "구보다", "LS", "TYM", "대동", "존디어", "펜트", "도이치바", "기타"];
const MACHINE_TYPES = ["새기계", "중고기계", "타사기계"];

export default function MachineDetail() {
  const { id } = useParams<{ id: string }>();
  // 중고 매물 (중고 재고가 되면 저절로 생긴다)
  const { data: usedListing } = useUsedListingFor(id);
  const { toast } = useToast();
  const qc = useQueryClient();
  const [saleOpen, setSaleOpen] = useState(false);
  const [repairOpen, setRepairOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [expandedRepair, setExpandedRepair] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachPre, setAttachPre] = useState<{ model: string; serial: string } | null>(null);
  const [tradeInOpen, setTradeInOpen] = useState(false);
  const [linkBuyerOpen, setLinkBuyerOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  // 중고 매물 「판매 처리」에서 넘어오면(?sell=1&price=) 판매 창을 바로 연다
  const [params, setParams] = useSearchParams();
  const [salePrice, setSalePrice] = useState<string>("");
  useEffect(() => {
    if (params.get("sell") !== "1") return;
    setSalePrice(params.get("price") ?? "");
    setSaleOpen(true);
    const n = new URLSearchParams(params); n.delete("sell"); n.delete("price");
    setParams(n, { replace: true });
  }, [params, setParams]);
  const { hasPermission, isAdmin } = useUserRole();
  const canSeeAttachments = hasPermission("view_attachments");
  // 판매 취소는 판매 실적이 바뀌어서 기계 수정 권한만
  const canCancelSale = hasPermission("edit_machines");
  // 판매 손익(세금 관리용): 판매 처리하는 사람(기계 등록·수정)이 넣고, 매입 조회 권한도 볼 수 있다
  const canEditSales = hasPermission("add_machines") || hasPermission("edit_machines");
  const canSeeProfit = canEditSales || hasPermission("view_purchases") || hasPermission("manage_purchases");
  const canFixSaleDate = canEditSales || hasPermission("manage_receivables");

  const { data: machine, isLoading } = useQuery({
    queryKey: ["machine", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("machines").select("*, customers(id, name, phone), attachment_catalog(id, brand, name)").eq("id", id!).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: attachments, isLoading: attachLoading } = useQuery({
    queryKey: ["machine-attachments", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("machine_attachments")
        .select("*")
        .eq("machine_id", id!)
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });

  const { data: mountedUnits } = useMountedUnits(id);

  const deleteAttachment = useMutation({
    mutationFn: async (attachId: string) => {
      const { error } = await supabase.from("machine_attachments").delete().eq("id", attachId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["machine-attachments", id] }),
  });

  const { data: repairs, isLoading: repairsLoading, isError: repairsError } = useQuery({
    queryKey: ["repairs", id],
    queryFn: async () => {
      return fetchAllRows((from, to) => supabase
        .from("repairs")
        .select("*, bill:customers!repairs_bill_customer_id_fkey(name), repair_parts(*, parts(part_name, part_number, unit))")
        .eq("machine_id", id!)
        .order("repair_date", { ascending: false }).order("id").range(from, to));
    },
  });

  const { data: salesHistory, isLoading: historyLoading } = useQuery({
    queryKey: ["machine-sales-history", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("machine_sales_history")
        .select("*, from_customer:customers!machine_sales_history_from_customer_id_fkey(id, name), to_customer:customers!machine_sales_history_to_customer_id_fkey(id, name)")
        .eq("machine_id", id!)
        .order("event_date", { ascending: false });
      if (error) throw error;
      return data as any[];
    },
  });

  const hash = useServiceJump(!!machine && !repairsLoading && !historyLoading && !attachLoading);
  const requested = repairIdFromHash(hash);
  const targetId = repairs?.find(r => r.id === requested)?.id;
  useEffect(() => {
    if (targetId) setExpandedRepair(targetId);
  }, [targetId]);

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-48 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (!machine) return <p className="text-muted-foreground">기계를 찾을 수 없습니다.</p>;
  const isOther = isOtherMachine(machine.machine_type);
  // 본기계(트랙터·콤바인·이앙기…) / 작업기(로더·로타리·살포기…) — 작업기는 「달린 기계」를 가리킨다
  const kind = kindOf(machine);
  const lite = machine as unknown as MachineLite;

  return (
    <div>
      <div className="flex items-center justify-between mb-4 print:hidden">
        <Link to="/machines" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4 mr-1" /> 기계 목록
        </Link>
        <Button variant="outline" className="h-10 rounded-full bg-card" onClick={() => window.print()}>
          <Printer className="h-4 w-4 mr-1.5" /> 인쇄
        </Button>
      </div>

      <div className="hidden print:block mb-6">
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">얀마 관리 시스템 — 기계 상세 정보</h1>
        <p className="text-sm text-gray-500">출력일: {new Date().toLocaleDateString("ko-KR")}</p>
      </div>

      <Card className="mb-6 print:shadow-none print:border">
        <CardContent className="p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0 print:hidden">
              <Tractor className="h-7 w-7" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight [overflow-wrap:anywhere] print:text-xl">{machine.model_name}</h1>
                {(machine as any).ecu_mapped && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold tracking-wide bg-gradient-to-r from-blue-600 to-violet-600 text-white">
                    <Zap className="h-3 w-3" />
                    ECU UP{(machine as any).ecu_hp ? ` ${(machine as any).ecu_hp}HP` : ""}
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground font-mono mt-1 [overflow-wrap:anywhere]">제조번호: {machine.serial_number || <span className="print:hidden">미등록</span>}</p>
              <MachineKeyNumber machineId={machine.id} value={machine.key_number} canEdit={hasPermission("add_machines")} />
              {/* 재고 기계가 어디 서 있는지 (장흥 얀마·강진 축사·강진 얀마…) — 직원 누구나 바로 바꾼다 */}
              {machine.status === "재고중" && <MachineStorageLocation machineId={machine.id} value={(machine as any).storage_location} />}
              {/* 작업현황판에서 출고 준비 중이면 누구에게 나갈지 (판매 처리는 출고할 때) */}
              {machine.status === "재고중" && <MachineBoardReservation machineId={machine.id} />}
              <LastModifiedInfo
                updatedBy={(machine as any).updated_by}
                updatedAt={(machine as any).updated_at}
                className="mt-1 print:hidden"
              />
              <div className="flex gap-1.5 items-center mt-2 flex-wrap empty:hidden">
                {!isOther && <MachineBadges type={machine.machine_type} status={machine.status} />}
                {canSeeAttachments && (machine as any).attachment_catalog && (
                  // 작업기 관리의 모델과 이어진 작업기: 같은 모델 재고·판매를 한눈에
                  <Link to={`/attachments?item=${(machine as any).attachment_catalog.id}`}
                    className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium text-primary hover:bg-primary/10 print:hidden">
                    <Cog className="h-3 w-3" />작업기 관리: {(machine as any).attachment_catalog.brand} {(machine as any).attachment_catalog.name}
                  </Link>
                )}
              </div>
              {/* 우리가 판 기계가 아님을 접수·수리 때 바로 알아보게 */}
              {isOther && <OtherMachineNote />}
              {kind === "작업기" && <MountedOnLine unit={lite} canManage={canEditSales} />}
            </div>
            <div className="flex flex-col gap-2 shrink-0 print:hidden">
              <Button variant="outline" onClick={() => setEditOpen(true)} className="h-11 w-11 p-0 rounded-full" aria-label="기계 정보 수정" title="수정">
                <Pencil className="h-4 w-4" />
              </Button>
              {isAdmin && (
                <Button variant="outline" onClick={() => setMergeOpen(true)} className="h-11 w-11 p-0 rounded-full" aria-label="다른 기계와 합치기" title="다른 기계와 합치기">
                  <Combine className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
          <SerialCheckBanner machine={machine} onEdit={() => setEditOpen(true)} onMerge={isAdmin ? () => setMergeOpen(true) : undefined} />

          {requested && !repairsLoading && !targetId && <p role="status" className="mt-3 text-sm text-muted-foreground">
            이 기계에서 선택한 수리를 찾지 못했어요. 수리 이력을 확인해 주세요.
          </p>}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 mt-5">
            <InfoItem label="제조사" value={machine.manufacturer || "-"} />
            <InfoItem label="기종" value={`${(machine as any).classification ? ((machine as any).classification === "농업용트랙터" ? "트랙터" : (machine as any).classification) : "-"} · ${kind}`} />
            <InfoItem label="입고일" value={formatDate(machine.entry_date)} />
            <InfoItem label="매입가" value={formatPrice(machine.purchase_price)} bold />
            {(machine as any).engine_number && <InfoItem label="엔진번호" value={(machine as any).engine_number} />}
            {(machine as any).salesperson && <InfoItem label="영업담당" value={(machine as any).salesperson} />}
            {machine.status === "판매완료" && (
              <>
                {!isOther && <InfoItem label="판매가" value={machine.sale_price ? formatPrice(machine.sale_price) : "-"} bold primary />}
                {!isOther && <InfoItem label="판매일" value={machine.sale_date ? formatDate(machine.sale_date) : "-"} />}
                {machine.customers && (
                  <InfoItem label="고객" value={
                    <Link to={`/customers/${(machine.customers as any).id}`} className="text-primary hover:underline print:text-black print:no-underline">
                      {(machine.customers as any).name}
                    </Link>
                  } />
                )}
              </>
            )}
            {machine.notes && <InfoItem label="특이사항" value={machine.notes} />}
            {(machine as any).ecu_mapped && (
              <InfoItem label="ECU 업그레이드" value={
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold bg-gradient-to-r from-blue-600 to-violet-600 text-white">
                  <Zap className="h-3 w-3" />
                  {(machine as any).ecu_hp ? `${(machine as any).ecu_hp}HP` : "완료"}
                </span>
              } />
            )}
          </div>

          {machine.status === "재고중" && (
            <div className="mt-6 pt-4 border-t print:hidden">
              <Button onClick={() => setSaleOpen(true)}>
                {isOther ? "고객 연결" : "판매 처리"}
              </Button>
            </div>
          )}
          {machine.status === "판매완료" && (
            <div className="mt-6 pt-4 border-t print:hidden flex flex-wrap gap-2">
              {!machine.customer_id && (
                <Button onClick={() => setLinkBuyerOpen(true)}>
                  <UserPlus className="h-4 w-4 mr-1.5" /> {isOther ? "고객 연결" : "구매자 고객 연결"}
                </Button>
              )}
              <Button variant="outline" onClick={() => setTradeInOpen(true)}>
                <Undo2 className="h-4 w-4 mr-1.5" /> 중고 인수 (재고 편입)
              </Button>
              {canCancelSale && !isOther && (
                <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setReturnOpen(true)}>
                  <RotateCcw className="h-4 w-4 mr-1.5" /> 판매 취소(반납)
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {usedListing && (
        <Link to={`/used-machines?machine=${machine.id}`} className="mb-4 flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 hover:bg-muted/40 print:hidden">
          <Recycle className="h-5 w-5 text-primary shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">중고 매물</span>
            <span className="block text-xs text-muted-foreground">판매 가격 {manwon(usedListing.asking_price)} · 사진·설명을 넣고 마켓에 올려요</span>
          </span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${USED_STATUS_TONE[usedListing.status]}`}>{USED_STATUS_LABEL[usedListing.status]}</span>
          {usedListing.publish_market && <span className="rounded-full bg-primary text-primary-foreground px-2 py-0.5 text-[11px] font-semibold inline-flex items-center gap-1"><Globe className="h-3 w-3" />마켓</span>}
          <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
        </Link>
      )}

      <Card className="mb-4 print:shadow-none print:border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Images className="h-4 w-4 text-muted-foreground" /> 기계 사진
          </CardTitle>
        </CardHeader>
        <CardContent>
          <MachinePhotoManager machineId={machine.id} />
        </CardContent>
      </Card>

      {canSeeProfit && salesHistory && (
        <SaleProfitCard machine={machine} history={salesHistory} repairs={repairs as never} canEdit={canEditSales} canFixDate={canFixSaleDate} />
      )}

      {/* 소유 · 판매 이력 */}
      <Card className="mb-4 print:shadow-none print:border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <History className="h-4 w-4 text-muted-foreground" /> 소유 · 판매 이력
            <span className="text-sm font-normal text-muted-foreground">({salesHistory?.length ?? 0})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {historyLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : !salesHistory || salesHistory.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">기록된 이력이 없습니다.</p>
          ) : (
            <div className="relative">
              <div className="absolute left-3 top-0 bottom-0 w-px bg-border" />
              <div className="space-y-4 pl-8">
                {salesHistory.map((h: any) => {
                  const eventLabel = saleEventLabel(h.event_type);
                  return (
                    <div key={h.id} className="relative">
                      <div className="absolute -left-[22px] top-1.5 w-2.5 h-2.5 rounded-full bg-primary ring-2 ring-card" />
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold">{formatDate(h.event_date)}</span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-primary/10 text-primary text-xs font-medium">
                          {eventLabel}
                        </span>
                        {h.price ? <span className="text-muted-foreground">· {formatPrice(h.price)}</span> : null}
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-sm">
                        {h.from_customer ? (
                          <Link to={`/customers/${h.from_customer.id}`} className="text-primary hover:underline">
                            {h.from_customer.name}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">재고/광문농기</span>
                        )}
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                        {h.to_customer ? (
                          <Link to={`/customers/${h.to_customer.id}`} className="text-primary hover:underline">
                            {h.to_customer.name}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">재고/광문농기</span>
                        )}
                      </div>
                      {h.notes && <p className="text-xs text-muted-foreground mt-1">{h.notes}</p>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 작업기 섹션: 본기계만 (작업기에는 작업기를 달지 않는다) */}
      {(kind === "본기계" || (attachments?.length ?? 0) > 0) && <Card className="mb-4 print:shadow-none print:border">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Tractor className="h-4 w-4 text-muted-foreground" /> 작업기
            <span className="text-sm font-normal text-muted-foreground">({(attachments?.length ?? 0) + (mountedUnits?.length ?? 0)})</span>
          </CardTitle>
          <Button size="sm" variant="outline" onClick={() => setAttachOpen(true)} className="print:hidden">
            <Plus className="h-4 w-4 mr-1" /> 작업기 추가
          </Button>
        </CardHeader>
        <CardContent>
          {kind === "본기계" && <MountedUnitsSection host={lite} canManage={canEditSales} />}
          {kind === "본기계" && (attachments?.length ?? 0) > 0 && <p className="mb-2 text-sm font-semibold">예전 방식으로 적은 작업기</p>}
          {!attachLoading && (
            <FertilizerSerialHint host={machine as unknown as HostMachine} attachmentSerials={[...(attachments ?? []).map((a: any) => a.serial_number), ...(mountedUnits ?? []).map((u) => u.serial_number)]}
              canManage={canEditSales} onAddManual={(pre) => { setAttachPre(pre); setAttachOpen(true); }} />
          )}
          {attachLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : attachments?.length === 0 ? (
            kind === "본기계" ? null : <p className="text-sm text-muted-foreground text-center py-4">등록된 작업기가 없습니다.</p>
          ) : (
            <div className="space-y-2">
              {attachments?.map((a: any) => (
                <div key={a.id} className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-muted/40 hover:bg-muted/60 transition-colors">
                  <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <Tractor className="h-3.5 w-3.5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold">
                      {a.brand && <span className="text-xs text-muted-foreground mr-1">[{a.brand}]</span>}
                      {a.name}
                      {a.rotary_blade && (
                        <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded-md bg-primary/10 text-primary text-[10px] font-medium align-middle">
                          발: {a.rotary_blade}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[a.model, a.serial_number ? `S/N: ${a.serial_number}` : null, a.notes].filter(Boolean).join(" · ")}
                    </p>
                    {a.from_stock && (
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                        재고에서 단 작업기{a.from_stock.machine?.entry_date ? ` · 입고 ${a.from_stock.machine.entry_date}` : ""}{machine.status === "재고중" ? " · 기계를 팔면 같이 넘어가요" : ""}
                      </p>
                    )}
                  </div>
                  {a.from_stock && machine.status === "재고중" && canEditSales && (
                    <UnmountButton attachmentId={a.id} hostId={machine.id} label={[a.model ?? a.name, a.serial_number].filter(Boolean).join(" ")} />
                  )}

                  <Button
                    variant="ghost" size="icon" className="h-7 w-7 print:hidden text-muted-foreground hover:text-destructive"
                    onClick={() => { if (confirm(a.from_stock ? `${a.name}을(를) 지울까요? 재고에서 단 작업기라 지우면 재고로도 안 돌아가요. 재고로 되돌리려면 「재고로」를 누르세요.` : `${a.name}을(를) 삭제하시겠습니까?`)) deleteAttachment.mutate(a.id); }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>}

      <Card {...serviceTarget("repairs")} className="print:shadow-none print:border">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <CardTitle className="text-base font-semibold">수리 이력</CardTitle>
          <Button size="sm" variant="outline" onClick={() => setRepairOpen(true)} className="print:hidden">
            <Plus className="h-4 w-4 mr-1" /> 수리 이력 추가
          </Button>
        </CardHeader>
        <CardContent>
          {repairsError ? <p role="alert">수리 이력을 불러오지 못했어요.</p> : repairsLoading ? (
            <div className="space-y-3">{[1,2,3].map(i => <Skeleton key={i} className="h-16 w-full" />)}</div>
          ) : repairs?.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">수리 이력이 없습니다. 첫 수리를 등록해보세요.</p>
          ) : (
            <>
              {/* Screen view */}
              <div className="relative print:hidden">
                <div className="absolute left-3 top-0 bottom-0 w-px bg-border" />
                <div className="space-y-6 pl-8">
                  {repairs?.map((r) => (
                    <div key={r.id} {...serviceTarget("repair-" + r.id)} aria-current={targetId === r.id ? "true" : undefined}
                      className="relative rounded-lg aria-[current=true]:ring-2 aria-[current=true]:ring-primary aria-[current=true]:ring-offset-4 aria-[current=true]:ring-offset-card">
                      {targetId === r.id && (
                        <p className="mb-2 border-b border-border/70 pb-2 text-sm font-semibold [overflow-wrap:anywhere] print:hidden">
                          {machine.model_name} <span className="font-mono text-xs font-normal text-muted-foreground">{machine.serial_number || "제조번호 미등록"}</span>
                        </p>
                      )}
                      <div className="absolute -left-[22px] top-1 w-2.5 h-2.5 rounded-full bg-primary ring-2 ring-card" />
                      <div className="flex items-start justify-between">
                        <div className="min-w-0 [overflow-wrap:anywhere]">
                          <p className="text-sm font-semibold flex flex-wrap items-center gap-1.5">{formatDate(r.repair_date)}
                            {r.stock_repair && <span className="rounded-full bg-sky-500/15 text-sky-800 dark:text-sky-300 px-2 py-0.5 text-[11px] font-semibold" title="재고일 때 한 수리: 손님 청구 없이 판매 손익의 원가로 들어가요">재고 수리 · 원가</span>}
                          </p>
                          <p className="text-sm mt-1">{r.repair_content}</p>
                          {billNameOf(r) && <BillTag name={billNameOf(r)!} className="mt-1" />}
                        </div>
                        {(r.repair_parts?.length > 0) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="shrink-0 h-7 px-2"
                            aria-label="사용 부품" aria-expanded={expandedRepair === r.id}
                            onClick={() => setExpandedRepair(expandedRepair === r.id ? null : r.id)}
                          >
                            {expandedRepair === r.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </Button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-xs text-muted-foreground">
                        {r.operating_hours && <span>사용시간: {r.operating_hours.toLocaleString()}Hr</span>}
                        {r.labor_cost > 0 && <span>공임비: {formatPrice(r.labor_cost)}</span>}
                        {r.total_cost > 0 && <span>총비용: {formatPrice(r.total_cost)}</span>}
                        {r.technician && <span>담당: {r.technician}</span>}
                      </div>
                      {expandedRepair === r.id && r.repair_parts?.length > 0 && (
                        <div className="mt-2 rounded-md bg-muted/50 p-2">
                          <p className="text-xs font-medium text-muted-foreground mb-1">사용 부품</p>
                          {r.repair_parts.map((rp) => (
                            <div key={rp.id} className="flex justify-between gap-2 text-xs py-0.5">
                              <span className="min-w-0 [overflow-wrap:anywhere]">{rp.parts?.part_name} <span className="text-muted-foreground font-mono">({rp.parts?.part_number})</span></span>
                              <span className="shrink-0">{rp.quantity} {rp.parts?.unit || "개"}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Print view */}
              <table className="hidden print:table w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 pr-3 font-semibold">수리일</th>
                    <th className="text-left py-2 pr-3 font-semibold">수리 내용</th>
                    <th className="text-left py-2 pr-3 font-semibold">사용 부품</th>
                    <th className="text-right py-2 pr-3 font-semibold">사용시간</th>
                    <th className="text-right py-2 pr-3 font-semibold">공임비</th>
                    <th className="text-right py-2 pr-3 font-semibold">총비용</th>
                    <th className="text-left py-2 font-semibold">담당</th>
                  </tr>
                </thead>
                <tbody>
                  {repairs?.map((r: any) => (
                    <tr key={r.id} className="border-b">
                      <td className="py-2 pr-3 whitespace-nowrap">{formatDate(r.repair_date)}</td>
                      <td className="py-2 pr-3">{r.repair_content}</td>
                      <td className="py-2 pr-3">{r.repair_parts?.map((rp: any) => `${rp.parts?.part_name} x${rp.quantity}`).join(", ") || "-"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{r.operating_hours ? `${r.operating_hours.toLocaleString()}Hr` : "-"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{r.labor_cost > 0 ? formatPrice(r.labor_cost) : "-"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{r.total_cost > 0 ? formatPrice(r.total_cost) : "-"}</td>
                      <td className="py-2">{r.technician || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </CardContent>
      </Card>

      <MachineSaleDialog open={saleOpen && machine.status === "재고중"} onOpenChange={setSaleOpen} machine={machine} initialPrice={salePrice} />
      {machine.status === "판매완료" && !machine.customer_id && <LinkBuyerDialog open={linkBuyerOpen} onOpenChange={setLinkBuyerOpen} machine={machine} />}
      {machine.status === "판매완료" && <MachineReturnDialog open={returnOpen} onOpenChange={setReturnOpen} machine={machine} onUseTradeIn={() => setTradeInOpen(true)} />}
      <RepairInputModal open={repairOpen} onOpenChange={setRepairOpen} machineId={machine.id} machineName={`${machine.model_name} (${machine.serial_number})`} />
      <EditMachineDialog open={editOpen} onOpenChange={setEditOpen} machine={machine} />
      <AttachmentDialog open={attachOpen} onOpenChange={(v) => { setAttachOpen(v); if (!v) setAttachPre(null); }} machineId={machine.id} hostModel={machine.model_name}
        host={machine as unknown as HostMachine} canMountStock={canEditSales} preset={attachPre} />
      <TradeInDialog open={tradeInOpen} onOpenChange={setTradeInOpen} machine={machine} />
      {isAdmin && <MachineMergeDialog machine={lite as MachineLite & { created_at: string }} open={mergeOpen} onOpenChange={setMergeOpen} />}
      <ChangeHistory table="machines" rowId={machine.id} className="mt-6" />
    </div>
  );
}

function InfoItem({ label, value, bold, primary }: { label: string; value: any; bold?: boolean; primary?: boolean }) {
  return (
    <div className="rounded-2xl bg-muted/60 px-4 py-3 min-w-0 print:bg-transparent print:px-0">
      <p className={`text-xs mb-1 ${primary ? "text-primary font-semibold" : "text-muted-foreground"}`}>{label}</p>
      <div className={`${bold ? "font-bold tabular-nums" : "font-medium"} ${primary ? "text-primary" : ""}`}>{value}</div>
    </div>
  );
}

function AttachmentDialog({ open, onOpenChange, machineId, hostModel, host, canMountStock, preset }: {
  open: boolean; onOpenChange: (v: boolean) => void; machineId: string; hostModel?: string | null;
  /** 「재고에서 달기」에 쓰는 이 기계 */ host: HostMachine; canMountStock: boolean;
  /** 제조번호에 적힌 측조시비기로 열 때: 카탈로그 모델·제조번호를 채워 둔다 */ preset?: { model: string; serial: string } | null;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [mode, setMode] = useState<"stock" | "catalog" | "manual">("catalog");
  const [catalogId, setCatalogId] = useState<string>("");
  const [brandFilter, setBrandFilter] = useState<string>("전체");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [form, setForm] = useState({ name: "", model: "", serial_number: "", brand: "", notes: "", rotary_blade: "" });

  const { data: catalog = [] } = useQuery({
    queryKey: ["attachment-catalog-active"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("attachment_catalog")
        .select("id, brand, name, model, category, rotary_blade_options")
        .eq("is_active", true)
        .order("brand").order("name");
      if (error) throw error;
      return data as Array<{ id: string; brand: string; name: string; model: string | null; category: string | null; rotary_blade_options: string[] | null }>;
    },
  });


  const brands = ["전체", ...Array.from(new Set(catalog.map(c => c.brand))).sort()];
  const filteredCatalog = catalog.filter(c => {
    if (brandFilter !== "전체" && c.brand !== brandFilter) return false;
    if (catalogSearch.trim()) {
      const s = catalogSearch.toLowerCase();
      return c.name.toLowerCase().includes(s) || (c.model || "").toLowerCase().includes(s) || (c.category || "").toLowerCase().includes(s);
    }
    return true;
  });
  const selected = catalog.find(c => c.id === catalogId);

  const reset = () => {
    setMode("catalog"); setCatalogId(""); setBrandFilter("전체"); setCatalogSearch("");
    setForm({ name: "", model: "", serial_number: "", brand: "", notes: "", rotary_blade: "" });
  };

  // 열 때: 측조시비기 번호로 열었으면 그 모델·번호를 채우고, 아니면 재고 작업기 고르기부터 보여 준다
  useEffect(() => {
    if (!open) return;
    if (preset) {
      setMode("catalog");
      setForm((f) => ({ ...f, serial_number: preset.serial }));
    } else if (canMountStock) {
      setMode("stock");
    }
  }, [open, preset, canMountStock]);
  useEffect(() => {
    if (!open || !preset || catalogId) return;
    const hit = catalog.find((c) => (c.model ?? "").toUpperCase() === preset.model.toUpperCase());
    if (hit) setCatalogId(hit.id);
    else { setMode("manual"); setForm((f) => ({ ...f, name: "승용이앙기용측조시비기", model: preset.model, brand: "얀마", serial_number: preset.serial })); }
  }, [open, preset, catalog, catalogId]);

  const selectedIsRotary = !!selected && (selected.category === "로터리" || selected.category === "로타리");
  const bladeOptions = (selected?.rotary_blade_options ?? []) as string[];

  const mutation = useMutation({
    mutationFn: async () => {
      const sn = (form.serial_number || "").trim();
      if (sn) {
        const { data: dup, error: dupErr } = await (supabase as any)
          .from("machine_attachments")
          .select("id, machine_id, name")
          .eq("serial_number", sn)
          .limit(1);
        if (dupErr) throw dupErr;
        if (dup && dup.length > 0) {
          const sameMachine = dup[0].machine_id === machineId;
          throw new Error(
            `이미 등록된 제조번호입니다 (${sn}) — ${dup[0].name}${sameMachine ? " (이 기계)" : " (다른 기계)"}`
          );
        }
      }
      const payload = mode === "catalog" && selected
        ? {
            machine_id: machineId,
            catalog_id: selected.id,
            brand: selected.brand,
            name: selected.name,
            model: selected.model,
            serial_number: sn || null,
            notes: form.notes || null,
            rotary_blade: selectedIsRotary && form.rotary_blade ? form.rotary_blade : null,
          }
        : {
            machine_id: machineId,
            catalog_id: null,
            brand: form.brand || null,
            name: form.name,
            model: form.model || null,
            serial_number: sn || null,
            notes: form.notes || null,
            rotary_blade: null,
          };

      const { error } = await (supabase as any).from("machine_attachments").insert(payload);
      if (error) throw error;
    },

    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["machine-attachments", machineId] });
      toast({ title: "작업기가 등록되었습니다." });
      onOpenChange(false);
      reset();
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const canSubmit = mode === "catalog" ? !!catalogId : !!form.name;
  const fitWarning = attachmentFitWarning(hostModel, mode === "catalog" ? selected?.model : form.model);

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Tractor className="h-4 w-4" /> 작업기 추가</DialogTitle></DialogHeader>

        <div className="flex gap-2 border-b pb-2 overflow-x-auto">
          {canMountStock && (
            <Button size="sm" variant={mode === "stock" ? "default" : "ghost"} onClick={() => setMode("stock")}>
              재고에서 달기
            </Button>
          )}
          <Button size="sm" variant={mode === "catalog" ? "default" : "ghost"} onClick={() => setMode("catalog")}>
            카탈로그에서 선택
          </Button>
          <Button size="sm" variant={mode === "manual" ? "default" : "ghost"} onClick={() => setMode("manual")}>
            직접 입력
          </Button>
        </div>

        {mode === "stock" ? (
          <StockAttachmentPick host={host} onDone={() => { onOpenChange(false); reset(); }} />
        ) : mode === "catalog" ? (
          <div className="space-y-3">
            <div className="flex gap-2 flex-wrap">
              {brands.map(b => (
                <Button key={b} size="sm" variant={brandFilter === b ? "default" : "outline"}
                  onClick={() => setBrandFilter(b)} className="h-7">
                  {b}
                </Button>
              ))}
            </div>
            <Input placeholder="작업기 검색..." value={catalogSearch} onChange={e => setCatalogSearch(e.target.value)} />
            <div className="border rounded-lg max-h-56 overflow-y-auto">
              {catalog.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">
                  등록된 카탈로그가 없습니다. <Link to="/attachments" className="text-primary underline">작업기 관리</Link>에서 먼저 등록하세요.
                </p>
              ) : filteredCatalog.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">검색 결과가 없습니다.</p>
              ) : (
                filteredCatalog.map(c => (
                  <button key={c.id} type="button" onClick={() => setCatalogId(c.id)}
                    className={`w-full text-left px-3 py-2 border-b last:border-b-0 hover:bg-muted/60 transition-colors ${catalogId === c.id ? "bg-primary/10" : ""}`}>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-xs text-muted-foreground shrink-0">[{c.brand}]</span>
                      <span className="font-medium">{c.name}</span>
                      {c.category && <span className="text-xs text-muted-foreground">· {c.category}</span>}
                      {c.model && <span className="text-xs text-muted-foreground ml-auto">{c.model}</span>}
                    </div>
                  </button>
                ))
              )}
            </div>
            {selectedIsRotary && (
              <div>
                <Label>로터리 발</Label>
                {bladeOptions.length > 0 ? (
                  <Select value={form.rotary_blade} onValueChange={v => setForm(f => ({ ...f, rotary_blade: v }))}>
                    <SelectTrigger><SelectValue placeholder="발 선택 (선택)" /></SelectTrigger>
                    <SelectContent>
                      {bladeOptions.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input value={form.rotary_blade} onChange={e => setForm(f => ({ ...f, rotary_blade: e.target.value }))}
                    placeholder="발 종류 직접 입력 (카탈로그에 옵션 미등록)" />
                )}
              </div>
            )}
            <div>
              <Label>제조번호</Label>
              <Input value={form.serial_number} onChange={e => setForm(f => ({ ...f, serial_number: e.target.value }))}
                placeholder="S/N (선택)" disabled={!catalogId} />
            </div>

            <div>
              <Label>비고</Label>
              <Input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                placeholder="특이사항 (선택)" disabled={!catalogId} />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <Label>브랜드</Label>
              <Input value={form.brand} onChange={e => setForm(f => ({ ...f, brand: e.target.value }))} placeholder="브랜드 (선택)" />
            </div>
            <div>
              <Label>작업기명 *</Label>
              <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="로터리, 쟁기, 파종기..." />
            </div>
            <div>
              <Label>모델명</Label>
              <Input value={form.model} onChange={e => setForm(f => ({ ...f, model: e.target.value }))} placeholder="모델명 (선택)" />
            </div>
            <div>
              <Label>제조번호</Label>
              <Input value={form.serial_number} onChange={e => setForm(f => ({ ...f, serial_number: e.target.value }))} placeholder="S/N (선택)" />
            </div>
            <div>
              <Label>비고</Label>
              <Input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="특이사항" />
            </div>
          </div>
        )}
        {mode !== "stock" && fitWarning && <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">{fitWarning}</p>}
        {mode !== "stock" && (
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
            <Button onClick={() => mutation.mutate()} disabled={!canSubmit || mutation.isPending}>
              {mutation.isPending ? "등록 중..." : "등록"}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditMachineDialog({ open, onOpenChange, machine }: { open: boolean; onOpenChange: (v: boolean) => void; machine: any }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const formFrom = (m: any) => ({
    model_name: m.model_name, serial_number: m.serial_number,
    machine_type: m.machine_type, manufacturer: m.manufacturer || "얀마",
    classification: (m as any).classification || "농업용트랙터",
    entry_date: m.entry_date,
    purchase_price: String(m.purchase_price), notes: m.notes || "",
    ecu_mapped: !!(m as any).ecu_mapped,
    ecu_hp: String((m as any).ecu_hp || ""),
    engine_number: (m as any).engine_number || "",
    key_number: m.key_number || "",
    salesperson: (m as any).salesperson || "",
    kind: kindOf(m) as MachineKind,
  });
  const [form, setForm] = useState(() => formFrom(machine));
  // 열 때마다 지금 기계 값으로 다시 채운다 (상세에서 키 번호만 고친 뒤 열어도 옛 값으로 덮지 않게)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) setForm(formFrom(machine)); }, [open]);

  const mutation = useMutation({
    mutationFn: async () => {
      const check = validateMachineTypeClassification({ machine_type: form.machine_type, classification: form.classification });
      if (check.ok === false) throw new Error(check.message);
      const serial = serialForSave(form.serial_number, form.manufacturer);
      if (!serial) throw new Error("얀마 기계는 제조번호를 적어 주세요");
      const { error } = await supabase.from("machines").update({
        model_name: form.model_name, serial_number: serial,
        machine_type: form.machine_type, manufacturer: form.manufacturer,
        classification: form.classification,
        entry_date: form.entry_date,
        purchase_price: parseInt(form.purchase_price), notes: form.notes || null,
        ecu_mapped: form.ecu_mapped,
        ecu_hp: form.ecu_mapped && form.ecu_hp ? parseInt(form.ecu_hp) : null,
        engine_number: form.engine_number || null,
        key_number: keyNumberForSave(form.key_number),
        salesperson: form.salesperson || null,
        kind: form.kind,
      } as any).eq("id", machine.id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["machine", machine.id] });
      qc.invalidateQueries({ queryKey: ["machines"] });
      qc.invalidateQueries({ queryKey: ["machine-units"] });
      qc.invalidateQueries({ queryKey: ["used-listing"] });
      qc.invalidateQueries({ queryKey: ["used-listings"] });
      qc.invalidateQueries({ queryKey: ["other-machines"] });
      toast({ title: "기계 정보가 수정되었습니다." });
      onOpenChange(false);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>정보 수정</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>제조사</Label>
            <Select value={form.manufacturer} onValueChange={v => setForm(f => ({...f, manufacturer: v}))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{MANUFACTURERS.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>모델명</Label>
            <MachineModelField value={form.model_name} onChange={v => setForm(f => ({...f, model_name: v}))}
              onPick={m => setForm(f => ({ ...f, model_name: m.model, classification: m.classification, kind: machineKindFor(m.classification, m.model), manufacturer: m.manufacturer && MANUFACTURERS.includes(m.manufacturer) ? m.manufacturer : f.manufacturer }))} />
          </div>
          <div><Label>제조번호</Label><Input value={form.serial_number} onChange={e => setForm(f => ({...f, serial_number: e.target.value}))} /></div>
          <div><Label>엔진번호</Label><Input value={form.engine_number} onChange={e => setForm(f => ({...f, engine_number: e.target.value}))} placeholder="엔진번호 (선택)" /></div>
          <div><Label>키 번호</Label><Input value={form.key_number} onChange={e => setForm(f => ({...f, key_number: e.target.value}))} placeholder="열쇠·키 봉투에 적힌 번호 (예: A5127)" autoCapitalize="characters" /></div>
          <div>
            <Label>기종 <span className="text-xs text-muted-foreground">(트랙터/콤바인/이앙기)</span></Label>
            <Select value={form.classification} onValueChange={v => setForm(f => ({...f, classification: v, kind: machineKindFor(v, f.model_name)}))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{classificationChoices(form.classification).map(c => <SelectItem key={c} value={c}>{classificationLabel(c)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label>본기계 / 작업기</Label>
            <div className="mt-1.5 grid grid-cols-2 gap-2" role="group" aria-label="본기계 또는 작업기">
              {MACHINE_KINDS.map(k => (
                <button key={k} type="button" aria-pressed={form.kind === k} onClick={() => setForm(f => ({ ...f, kind: k }))}
                  className={`h-10 rounded-lg border text-sm font-medium ${form.kind === k ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}>
                  {k}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">작업기는 로더·로타리·써레·살포기처럼 본기계에 다는 것이에요. 기종을 바꾸면 저절로 맞춰져요.</p>
          </div>
          <div>
            <Label>구분 <span className="text-xs text-muted-foreground">(새기계/중고기계)</span></Label>
            <Select value={form.machine_type} onValueChange={v => setForm(f => ({...f, machine_type: v}))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{MACHINE_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>입고일</Label><Input type="date" value={form.entry_date} onChange={e => setForm(f => ({...f, entry_date: e.target.value}))} /></div>
          <div><Label>매입가 (원)</Label><Input type="number" value={form.purchase_price} onChange={e => setForm(f => ({...f, purchase_price: e.target.value}))} /></div>
          <div><Label>영업담당</Label><Input value={form.salesperson} onChange={e => setForm(f => ({...f, salesperson: e.target.value}))} placeholder="영업 담당자 이름 (선택)" /></div>
          <div><Label>특이사항</Label><Input value={form.notes} onChange={e => setForm(f => ({...f, notes: e.target.value}))} /></div>

          {/* ECU 맵핑/업그레이드 */}
          <div className="rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-blue-600" />
                <Label className="text-blue-700 font-semibold cursor-pointer" htmlFor="ecu-toggle">ECU 맵핑 / 업그레이드</Label>
              </div>
              <button
                id="ecu-toggle"
                type="button"
                onClick={() => setForm(f => ({ ...f, ecu_mapped: !f.ecu_mapped, ecu_hp: !f.ecu_mapped ? f.ecu_hp : "" }))}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${form.ecu_mapped ? "bg-blue-600" : "bg-gray-200"}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${form.ecu_mapped ? "translate-x-6" : "translate-x-1"}`} />
              </button>
            </div>
            {form.ecu_mapped && (
              <div>
                <Label className="text-xs text-blue-600">업그레이드 마력 (HP)</Label>
                <div className="flex items-center gap-2 mt-1">
                  <Input
                    type="number"
                    value={form.ecu_hp}
                    onChange={e => setForm(f => ({ ...f, ecu_hp: e.target.value }))}
                    placeholder="예: 120"
                    className="border-blue-200 focus-visible:ring-blue-400"
                  />
                  <span className="text-sm font-semibold text-blue-600 shrink-0">HP</span>
                </div>
              </div>
            )}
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

function TradeInDialog({ open, onOpenChange, machine }: { open: boolean; onOpenChange: (v: boolean) => void; machine: any }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    trade_in_price: "",
    trade_in_date: today,
    notes: "",
  });

  const prevOwnerName = machine.customers?.name || "";

  const mutation = useMutation({
    mutationFn: async () => {
      const tradePrice = form.trade_in_price ? parseInt(form.trade_in_price) : null;
      // 기계 상태와 인수 이력을 한 번에 (중간에 실패해도 반쯤 바뀐 기계가 남지 않게)
      const { error } = await (supabase as any).rpc("trade_in_machine", {
        p: { machine_id: machine.id, date: form.trade_in_date, price: tradePrice, notes: form.notes || null },
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["machine", machine.id] });
      qc.invalidateQueries({ queryKey: ["machines"] });
      qc.invalidateQueries({ queryKey: ["used-listing"] });
      qc.invalidateQueries({ queryKey: ["used-listings"] });
      qc.invalidateQueries({ queryKey: ["other-machines"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["machine-sales-history", machine.id] });
      toast({ title: "중고 인수 완료", description: "재고(중고기계)로 편입되었습니다. 수리 이력은 그대로 유지됩니다." });
      onOpenChange(false);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Undo2 className="h-4 w-4" /> 중고 인수 (재고 편입)
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="rounded-md bg-muted/60 p-3 text-sm space-y-1">
            <div><span className="text-muted-foreground">기계: </span><span className="font-medium">{machine.model_name} ({machine.serial_number})</span></div>
            {prevOwnerName && <div><span className="text-muted-foreground">이전 소유자: </span><span className="font-medium">{prevOwnerName}</span></div>}
            <p className="text-xs text-muted-foreground pt-1">
              인수 후: 재고중 · 중고기계로 변경되며, 고객 연결은 해제됩니다. 수리 이력은 기계에 계속 남습니다.
            </p>
          </div>
          <div>
            <Label>인수일 *</Label>
            <Input type="date" value={form.trade_in_date} onChange={(e) => setForm(f => ({ ...f, trade_in_date: e.target.value }))} />
          </div>
          <div>
            <Label>인수가 (원)</Label>
            <Input type="number" value={form.trade_in_price} onChange={(e) => setForm(f => ({ ...f, trade_in_price: e.target.value }))} placeholder="선택" />
          </div>
          <div>
            <Label>비고</Label>
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="인수 사유·상태 등 (선택)" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={!form.trade_in_date || mutation.isPending}>
            {mutation.isPending ? "처리 중..." : "재고로 편입"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
