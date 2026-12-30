import { boardView } from "@/components/operations/boardView";
import { useState, useMemo } from "react";
import { useGoogleSheets, markRowComplete, updateRowStatus } from "@/hooks/useGoogleSheets";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { importBranchFromSheet } from "@/lib/operationRows";
import { SheetRow, getStatus, OperationStatus, getMachineTypeColor, getTechnicianColor, isCompleted } from "@/types/operations";
import { RowFormModal } from "@/components/operations/RowFormModal";
import { RepairNoteModal } from "@/components/operations/RepairNoteModal";
import { RepairDraftModal } from "@/components/operations/RepairDraftModal";
import { useBoardRepairInput } from "@/components/operations/BoardRepairInput";
import { useRepairNotes } from "@/hooks/useRepairNotes";
import { useRepairDrafts, draftState } from "@/hooks/useRepairDrafts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RefreshCw, AlertCircle, Plus, Wrench, Package, Phone, MapPin, Pencil, FileText, ArrowRight, ChevronDown, ChevronUp, Scissors, Download, Truck, History, Warehouse, Clock, Check, ShieldCheck, AlertTriangle } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { OnsiteRowFormModal } from "@/components/onsite/OnsiteRowFormModal";
import { notifyVisitTechnician } from "@/hooks/useOnsiteVisits";
import { mirrorVisit, type OnsiteVisit, type VisitInput } from "@/lib/onsiteVisits";
import { mirrorToSheet, sheetNameOf } from "@/lib/operationRows";
import { db } from "@/components/partReceipts/receiptData";
import { canMoveToOnsite, onsiteDefaultsFromRow, phoneDigits, pickCustomerByPhone, type OnsiteDefaults } from "@/lib/onsiteMove";
import { FilterPick, PageHeader, Segmented } from "@/components/page/PageParts";
import { cn } from "@/lib/utils";
import { type PrevOwner } from "@/lib/stockBoard";
import { draftHasContent, repairChip, repairLinkState } from "@/lib/stockRepairs";
import { useStockRepairs } from "@/components/operations/stockRepairData";
import { setBoardBuyer, useStockBoardMachines, useStockPrevOwners, type BoardStockInfo } from "@/components/operations/stockBoardData";
import { BoardDeliveryDialog, BoardPrepDialog, BuyerLine, PrepChip, buyerOfRow, type BoardBuyer } from "@/components/operations/BoardPrepDialog";
import { StorageLocationBadge } from "@/components/machines/StorageLocation";
import MachineSaleDialog from "@/components/machines/MachineSaleDialog";
import type { PrepItem } from "@/lib/boardPrep";
import { OP_STATUS_META as STATUS_META, OP_STATUS_ORDER as STATUS_ORDER, oddStatusLabel } from "@/lib/operationStatus";
import { OperationLogDialog } from "@/components/operations/OperationLogDialog";
import { BoardInsuranceDialog } from "@/components/operations/BoardInsuranceDialog";
import { useInsuranceRepairs, type InsuranceRepair } from "@/hooks/useInsurance";
import { insuranceTag, mentionsInsurance, workKinds } from "@/lib/boardInsurance";
import { boardOtherMachine, type OtherMachine } from "@/lib/otherMachine";
import { MoreMenu } from "@/components/page/MoreMenu";
import { useOtherMachines } from "@/components/machines/otherMachineData";
import { useOpenParam } from "@/hooks/useOpenParam";
import { useSearchParams } from "react-router-dom";
import { transitionHint, type JobStepKey } from "@/lib/boardJob";
import { BoardJobDialog } from "@/components/operations/BoardJobDialog";
import { DayBoard } from "@/components/operations/DayBoard";
import { JobLineBar } from "@/components/operations/JobLineBar";
import { BOARD_GROUPS, hoursText, kindOf, nextWord, stageWord, type BoardGroup, type WorkKind } from "@/lib/boardKind";

type Branch = "전체" | "장흥" | "강진";

const STATUS_TRANSITIONS: Record<OperationStatus, { label: string; next: OperationStatus | "완료" } | null> = {
  입고대기: { label: "입고완료", next: "수리대기" },
  수리대기: { label: "수리시작", next: "수리중" },
  수리중:   { label: "수리완료", next: "수리완료" },
  수리완료: { label: "출고대기로", next: "출고대기" },
  출고대기: { label: "출고완료", next: "완료" },
  보류:     null,
};

/** 단계 배지. 시트에서 온 판의 단계가 아닌 글자(「부품대기」 등)는 옆에 작게 같이 보여 준다 */
function StatusBadge({ status, label, kind }: { status: OperationStatus; label?: string; kind: WorkKind }) {
  const m = STATUS_META[status];
  const odd = oddStatusLabel(label);
  return (
    <span className="inline-flex items-center gap-1 min-w-0">
      <span className={`inline-flex items-center text-xs font-bold px-2.5 py-1 rounded-full ring-1 ring-inset whitespace-nowrap ${m.badge}`}>
        {stageWord(status, kind)}
      </span>
      {odd && <span className="text-[11px] font-medium text-muted-foreground whitespace-nowrap truncate" title={`적힌 상태: ${odd}`}>{odd}</span>}
    </span>
  );
}

/** 재고(중고·새) 기계 작업 표시: 손님 청구 없이 재고 수리로 넘어간다. 이름(「재고 중고」)을 꼬리표 안에 써서 좁은 칸에서도 안 잘린다 */
function StockTag({ label }: { label?: string }) {
  return (
    <span title="재고 기계 — 수리이력으로 넘기면 손님 청구 없이 정비 원가로 들어가요"
      className="inline-flex items-center gap-1 shrink-0 whitespace-nowrap text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 ring-1 ring-inset ring-amber-500/30">
      <Warehouse className="h-3 w-3" />{label?.trim() || "재고"}
    </span>
  );
}

/** 재고 중고의 전 주인 (중고 매물에 적힌 사람) */
function PrevOwnerLine({ owner, className }: { owner: PrevOwner; className?: string }) {
  return (
    <p className={cn("text-xs text-muted-foreground truncate", className)} title={`전 주인 ${owner.name}`}>
      전 주인 <span className="font-semibold text-foreground/85">{owner.name}</span>
    </p>
  );
}

/** 이름 칸: 재고 기계면 꼬리표 + 전 주인 + 출고 손님(이미 판매 처리됐으면 산 손님), 아니면 손님 이름 */
function RowName({ row, owner, stock, big }: { row: SheetRow; owner?: PrevOwner; stock?: BoardStockInfo; big?: boolean }) {
  if (!row._machineId) return <span className="truncate">{row.손님성명 || "-"}</span>;
  const soldTo = stock?.status === "판매완료" ? stock.customer?.name ?? null : null;
  const buyer = row._buyerName || soldTo;
  return (
    <span className="flex flex-col items-start gap-0.5 min-w-0 max-w-full">
      <StockTag label={row.손님성명} />
      {owner && <PrevOwnerLine owner={owner} className={big ? "text-[13px] font-normal" : "font-normal"} />}
      {buyer && <BuyerLine name={buyer} sold={stock?.status === "판매완료"} className={cn("max-w-full", big ? "text-[13px] font-normal" : "font-normal")} />}
    </span>
  );
}

/** 재고 기계 줄: 지금 있는 곳 + 출고 준비 꼬리표 */
function StockTags({ row, stock, chip, onRepairs, onPrep }: {
  row: SheetRow; stock?: BoardStockInfo; onPrep: () => void;
  /** 이 기계에 올라간 수리: 「수리 N건」, 수리가 끝났는데 확인 전이면 「수리 기록 확인」 */
  chip: { label: string; ask: boolean } | null; onRepairs: () => void;
}) {
  if (!row._machineId) return null;
  return (
    <>
      {stock?.status === "재고중" && (stock.storage_location?.trim()
        ? <StorageLocationBadge value={stock.storage_location} className="text-[11px]" />
        : (
          <button type="button" onClick={onPrep} title="이 재고 기계가 어디 있는지 적어 주세요"
            className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border border-dashed border-amber-500/60 text-amber-700 dark:text-amber-300 whitespace-nowrap">
            <MapPin className="h-3 w-3" />위치 안 적음
          </button>
        ))}
      {chip && (
        <button type="button" onClick={onRepairs} title="이 기계에 올라간 수리 기록 보기"
          className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset",
            chip.ask ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 ring-amber-500/40" : "bg-sky-500/10 text-sky-800 dark:text-sky-300 ring-sky-500/30")}>
          <Wrench className="h-3 w-3" />{chip.label}
        </button>
      )}
      <PrepChip items={row._prepChecks} onClick={onPrep} showEmpty />
    </>
  );
}

/** 연락처 칸에 걸 번호: 줄에 적힌 번호 → 출고 손님 → 전 주인 */
function contactOf(row: SheetRow, owner?: PrevOwner): { phone: string; who?: string } | null {
  if (row.전화번호) return { phone: row.전화번호 };
  if (row._buyerPhone) return { phone: row._buyerPhone, who: "출고 손님" };
  if (owner?.phone) return { phone: owner.phone, who: "전 주인" };
  return null;
}

/** 등록된 타사기계(다른 곳에서 산 손님 기계)와 손님·기계가 맞는 작업: 접수할 때 바로 알아보게 꽉 찬 색으로 */
function OtherTag({ m }: { m: OtherMachine }) {
  const what = [m.manufacturer, m.model_name].filter(Boolean).join(" ");
  return (
    <span title={`타사기계${what ? ` (${what})` : ""} — 우리가 판매하지 않은 손님 기계예요`}
      className="inline-flex items-center gap-1 shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white ring-1 ring-inset ring-rose-700/40">
      <AlertTriangle className="h-3 w-3" />타사기계
    </span>
  );
}

/**
 * 보험수리 · 일반 수리 표시. 보험이 들어 있으면 이어 둔 보험수리 건의 진행 단계를 보여 주고, 누르면 잇기·만들기 창이 열린다.
 * 보험과 일반을 같이 하는 작업은 「일반 수리」도 같이 보인다. 요구사항에 「보험」만 적힌 줄은 「보험수리?」로 묻는다.
 */
function KindTags({ row, insMap, onOpen }: { row: SheetRow; insMap: Map<string, InsuranceRepair>; onOpen: () => void }) {
  const k = workKinds(row);
  const tag = insuranceTag(k, row._insuranceRepairId ? insMap.get(row._insuranceRepairId) : null, row._insuranceRepairId);
  const ask = !k.insurance && !row._machineId && mentionsInsurance(row.손님요구사항, row.비고);
  if (!tag && !ask) return null;
  const pill = "inline-flex items-center gap-1 shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ring-1 ring-inset whitespace-nowrap";
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      {tag && (
        <button type="button" onClick={onOpen} title={tag.linked ? "보험수리 건 보기" : "보험수리 건 잇기·만들기"}
          className={cn(pill, tag.linked
            ? "bg-sky-500/15 text-sky-800 dark:text-sky-200 ring-sky-500/40 hover:bg-sky-500/25"
            : "bg-transparent text-sky-700 dark:text-sky-300 ring-sky-500/50 border-dashed hover:bg-sky-500/10")}>
          <ShieldCheck className="h-3 w-3" />{tag.text}
        </button>
      )}
      {k.insurance && k.general && (
        <button type="button" onClick={onOpen} title="일반 수리(손님 청구)도 같이 하는 작업"
          className={cn(pill, "bg-zinc-500/15 text-zinc-700 dark:text-zinc-200 ring-zinc-500/30 hover:bg-zinc-500/25")}>
          <Wrench className="h-3 w-3" />일반 수리
        </button>
      )}
      {ask && (
        <button type="button" onClick={onOpen} title="요구사항에 「보험」이 있어요 — 보험수리로 표시할까요?"
          className={cn(pill, "bg-transparent text-amber-700 dark:text-amber-300 ring-amber-500/50 hover:bg-amber-500/10")}>
          <ShieldCheck className="h-3 w-3" />보험수리?
        </button>
      )}
    </span>
  );
}

/** 기계 사용시간. 안 적은 줄은 눌러서 적는다 */
function HoursTag({ hours, onOpen }: { hours?: number; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} title={hours ? "기계 사용시간 (누르면 고쳐요)" : "기계 사용시간 적기"}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums whitespace-nowrap",
        hours ? "bg-muted text-foreground hover:bg-muted/70" : "border border-dashed border-border text-muted-foreground hover:border-primary/50 hover:text-primary")}>
      <Clock className="h-3 w-3" />{hours ? hoursText(hours) : "시간 적기"}
    </button>
  );
}

function BranchBadge({ branch }: { branch: string }) {
  return (
    <span className={cn(
      "text-[11px] font-bold px-2 py-0.5 rounded-full ring-1 ring-inset",
      branch === "장흥"
        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 ring-emerald-500/30"
        : "bg-violet-500/15 text-violet-700 dark:text-violet-400 ring-violet-500/30",
    )}>{branch}</span>
  );
}

function TechBadge({ name }: { name?: string }) {
  if (!name) return <span className="text-muted-foreground/60 text-xs">미배정</span>;
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 text-xs font-bold text-white px-2.5 py-1 rounded-full [overflow-wrap:anywhere]"
      style={{ backgroundColor: getTechnicianColor(name) }}
    >
      <Wrench className="h-3 w-3" />
      {name}
    </span>
  );
}

/** 행 동작: 조달 · 수리내역 · 수정 + 다음 단계 버튼 (표와 카드가 같이 쓴다) */
function RowActions({
  status, pendingCount, hasDraft, posted, onNote, onDraft, onEdit, onNext, onOnsite, wide, kind,
}: {
  kind: WorkKind; status: OperationStatus; pendingCount: number; hasDraft: boolean;
  /** 이 작업을 이미 수리이력으로 올림 */
  posted?: boolean;
  onNote: () => void; onDraft: () => void; onEdit: () => void; onNext: () => void;
  /** 기계를 들이지 않고 방문수리로 옮기기 (방문수리 쓰기 권한이 있을 때만) */
  onOnsite?: () => void; wide?: boolean;
}) {
  const transition = STATUS_TRANSITIONS[status];
  const draftLabel = posted ? "수리내역 (수리이력 올림)" : hasDraft ? "수리내역 작성 중" : "수리내역";
  const iconBtn = cn("relative flex items-center justify-center transition-colors", wide
    ? "h-9 w-9 rounded-full"
    : "min-h-11 min-w-10 flex-col gap-1 rounded-lg px-1 text-[11px] font-semibold");
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", wide ? "justify-end" : "justify-between w-full")}>
      <div className="flex items-center gap-1">
        <button
          onClick={onNote}
          className={cn(iconBtn, pendingCount > 0
            ? "text-orange-600 dark:text-orange-400 bg-orange-500/15 hover:bg-orange-500/25"
            : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground")}
          title="조달" aria-label={pendingCount ? `조달 미완료 ${pendingCount}건` : "조달"}
        >
          <Package className="h-4 w-4" />
          {!wide && "조달"}
          {pendingCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 bg-orange-500 text-white rounded-full text-[9px] font-bold flex items-center justify-center">
              {pendingCount}
            </span>
          )}
        </button>
        {(status === "수리중" || status === "수리완료" || status === "수리대기") && (
          <button
            onClick={onDraft}
            className={cn(iconBtn, hasDraft
              ? "text-blue-600 dark:text-blue-400 bg-blue-500/15 hover:bg-blue-500/25"
              : posted ? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 hover:bg-emerald-500/25"
              : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground")}
            title={draftLabel} aria-label={draftLabel}
          >
            <FileText className="h-4 w-4" />
            {!wide && (posted ? "이력 올림" : hasDraft ? "내역 작성 중" : "수리내역")}
            {posted && (
              <span className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                <Check className="h-2.5 w-2.5" strokeWidth={3} />
              </span>
            )}
          </button>
        )}
        <button onClick={onEdit} className={cn(iconBtn, "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground")} title="수정" aria-label="수정">
          <Pencil className="h-4 w-4" />{!wide && "수정"}
        </button>
        {onOnsite && canMoveToOnsite(status) && (
          <button onClick={onOnsite} className={cn(iconBtn, "text-violet-700 dark:text-violet-300 hover:bg-violet-500/15")} title="방문수리로 옮기기" aria-label="방문수리로 옮기기">
            <Truck className="h-4 w-4" />{!wide && "방문 이동"}
          </button>
        )}
      </div>
      {transition && (
        <button
          onClick={onNext}
          className={cn("ml-auto flex items-center gap-1 rounded-xl bg-primary/10 font-bold text-primary transition-colors hover:bg-primary/15 whitespace-nowrap",
            wide ? "h-9 px-3 text-sm" : "h-11 px-2.5 text-[13px]")}
          title={nextWord(transition.label, kind)}
        >
          {nextWord(transition.label, kind)}
          <ArrowRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export default function OperationsDashboard() {
  const { allData: rawData, isLoading, error, lastUpdated, refresh } = useGoogleSheets();
  const { isAdmin, hasPermission } = useUserRole();
  const canMoveOnsite = isAdmin || hasPermission("manage_onsite");
  const qc = useQueryClient();
  const [importing, setImporting] = useState(false);
  const [onsiteRow, setOnsiteRow] = useState<{ row: SheetRow; defaults: OnsiteDefaults } | null>(null);
  const handleImportSheet = async () => {
    if (!confirm("구글시트 내용을 앱으로 다시 가져올까요? 시트에 있는 값으로 앱 내용이 덮어써져요 (S/N은 유지).")) return;
    setImporting(true);
    try {
      const a = await importBranchFromSheet("장흥");
      const b = await importBranchFromSheet("강진");
      toast({ title: "시트 가져오기 완료", description: `장흥 ${a}건 · 강진 ${b}건` });
      refresh();
    } catch (e: any) {
      toast({ title: "시트 가져오기 실패", description: e.message, variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };
  // 완료된 항목(P열 TRUE)은 작업현황판에서 제외 — 실적현황으로 이동
  const allData = useMemo(() => rawData.filter(r => !isCompleted(r.전체완료)), [rawData]);
  const [branch, setBranch] = useState<Branch>("전체");
  const [statusFilter, setStatusFilter] = useState<OperationStatus | "전체">("전체");
  const [techFilter, setTechFilter] = useState("전체");
  const [confirmRow, setConfirmRow] = useState<SheetRow | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ label: string; next: OperationStatus | "완료" } | null>(null);
  const [isMarking, setIsMarking] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editRow, setEditRow] = useState<SheetRow | null>(null);
  const [noteRow, setNoteRow] = useState<SheetRow | null>(null);
  const [draftRow, setDraftRow] = useState<SheetRow | null>(null);
  const repairInput = useBoardRepairInput();
  // 작업 챙기기(약속·진단·부품·확인·알리기) 창과 「하루 일감」 보기 (?view=day)
  const [job, setJob] = useState<{ row: SheetRow; step?: JobStepKey } | null>(null);
  const [params, setParams] = useSearchParams();
  const dayView = params.get("view") === "day";
  const setView = (v: "all" | "day") => setParams((p) => { const n = new URLSearchParams(p); if (v === "day") n.set("view", "day"); else n.delete("view"); return n; }, { replace: true });
  const [expandedReq, setExpandedReq] = useState<Set<string>>(new Set());
  const [logOpen, setLogOpen] = useState(false);
  useOpenParam("new", true, () => { setEditRow(null); setFormOpen(true); });
  // 다른 화면(수리 수정·중고 매물)에서 이 작업의 수리 내역으로 바로
  useOpenParam("row", !isLoading, (id) => { const r = allData.find((x) => x._id === id); if (r) setDraftRow(r); });
  useOpenParam("job", !isLoading, (id) => {
    const r = allData.find((x) => x._id === id);
    if (r) setJob({ row: r }); else toast({ title: "이 작업은 작업현황판에 없어요", description: "출고 완료했거나 방문수리로 옮긴 일이에요." });
  });
  // 보험수리 · 일반 수리 창 / 보험수리만 보기
  const [insRow, setInsRow] = useState<SheetRow | null>(null);
  const [insOnly, setInsOnly] = useState(false);
  // 새기계 세팅 / 중고기계 / 부품 대기만 보기
  const [group, setGroup] = useState<BoardGroup | null>(null);
  // 재고 기계 출고 준비 · 출고 완료 · 판매 처리
  const [prepRow, setPrepRow] = useState<SheetRow | null>(null);
  const [deliver, setDeliver] = useState<{ row: SheetRow; items: PrepItem[] | null; buyer: BoardBuyer | null } | null>(null);
  const [saleFor, setSaleFor] = useState<{ row: SheetRow; machine: BoardStockInfo; buyer: BoardBuyer | null } | null>(null);
  const canSell = isAdmin || hasPermission("add_machines") || hasPermission("edit_machines");
  const { data: insRepairs = [] } = useInsuranceRepairs();
  const insMap = useMemo(() => new Map(insRepairs.map((r) => [r.id, r])), [insRepairs]);
  const { data: otherMachines = [] } = useOtherMachines();
  const otherOf = (row: SheetRow) => row._machineId || otherMachines.length === 0 ? null
    : boardOtherMachine({ customerName: row.손님성명, phone: row.전화번호, model: row.품목, serial: row.제조번호 }, otherMachines);
  const { getNotesForRow, allNotes } = useRepairNotes();
  const { getDraftForRow, getConvertedForRow } = useRepairDrafts();
  const { toast } = useToast();

  const technicians = useMemo(() => {
    const set = new Set(allData.map(r => r.수리기사).filter(Boolean));
    return ["전체", ...Array.from(set).sort()];
  }, [allData]);

  const { rowsFor, insuranceCount, groupCount } = useMemo(
    () => boardView(allData, { branch, techFilter, insOnly, group, partsLeft: (r) => allNotes.filter((n) => n.branch === r._branch && n.row_index === r._rowIndex && !n.is_done).length }),
    [allData, branch, techFilter, insOnly, group, allNotes],
  );
  const filtered = rowsFor(statusFilter);
  const hasFilters = branch !== "전체" || statusFilter !== "전체" || techFilter !== "전체" || insOnly || !!group;
  const resetFilters = () => {
    setBranch("전체");
    setTechFilter("전체");
    setInsOnly(false);
    setGroup(null);
    setStatusFilter("전체");
  };
  // 재고 중고 줄의 전 주인 (중고 매물에 적힌 사람)
  const stockIds = useMemo(() => allData.map(r => r._machineId).filter((x): x is string => !!x), [allData]);
  const { data: prevOwners } = useStockPrevOwners(stockIds);
  const ownerOf = (row: SheetRow) => (row._machineId ? prevOwners?.get(row._machineId) : undefined);
  // 재고 기계의 지금 상태 (보관 위치·재고중/판매완료)
  const { data: stockMachines } = useStockBoardMachines(stockIds);
  const stockOf = (row: SheetRow) => (row._machineId ? stockMachines?.get(row._machineId) : undefined);
  // 재고 기계마다 지금까지 올라간 수리 (수리이력·중고기계에서 적은 것까지) → 줄마다 「수리 N건」·「수리 기록 확인」
  const { repairs: stockRepairs } = useStockRepairs(stockIds);
  /** 줄의 수리 기록 상태: 적는 중(hasDraft) / 올림(posted) / 재고 기계 꼬리표(chip) */
  const repairInfo = (row: SheetRow) => {
    const draft = getDraftForRow(row._branch, row._rowIndex), open = draftState(draft, row.손님성명).kind === "open";
    const converted = getConvertedForRow(row._branch, row._rowIndex, row.손님성명);
    if (!row._machineId) return { hasDraft: open, posted: !open && !!converted, chip: null };
    const list = stockRepairs.get(row._machineId) ?? [];
    const state = repairLinkState(list, converted?.repair_id ? converted : open ? draft : null);
    const hasDraft = open && (draftHasContent(draft) || !list.length);
    const chip = repairChip({ state, count: list.length, status: getStatus(row), used: stockOf(row)?.machine_type === "중고기계" });
    return { hasDraft, posted: !hasDraft && !chip?.ask && (list.length > 0 || !!converted), chip };
  };
  const jobRow = job && (allData.find((r) => r._id === job.row._id) ?? job.row);
  const hint = confirmRow && confirmAction ? transitionHint(confirmRow, confirmAction.next) : null;
  const handleTransition = (row: SheetRow) => {
    const transition = STATUS_TRANSITIONS[getStatus(row)];
    if (!transition) return;
    // 재고 기계 출고: 남은 할 일 · 출고 손님 확인 → 판매 처리까지 이어 주는 창
    if (row._machineId && transition.next === "완료") {
      setDeliver({ row, items: row._prepChecks ?? null, buyer: buyerOfRow(row) });
      return;
    }
    setConfirmRow(row);
    setConfirmAction({ ...transition, label: nextWord(transition.label, kindOf(row)) });
  };

  const handleConfirmTransition = async () => {
    if (!confirmRow || !confirmAction) return;
    const row = confirmRow, next = confirmAction.next;
    await applyTransition(row, confirmAction);
    setConfirmRow(null);
    setConfirmAction(null);
    // 재고 기계 수리가 끝나면 바로 기록을 확인하게 수리 내역 창을 연다 (올라간 수리·적어 둔 내용이 맞는지)
    if (next !== "완료" && repairInfo({ ...row, status_label: next }).chip?.ask) setDraftRow({ ...row, status_label: next });
  };

  /** 진행상태 바꾸기 / 출고 완료 (확인 창 · 출고 준비 창이 같이 쓴다) */
  const applyTransition = async (confirmRow: SheetRow, confirmAction: { label: string; next: OperationStatus | "완료" }) => {
    setIsMarking(true);
    const who = confirmRow._machineId
      ? `${confirmRow.손님성명 || "재고"}${confirmRow._buyerName ? ` → ${confirmRow._buyerName}님` : ""}`
      : `${confirmRow.손님성명}님`;
    try {
      const sheetName = confirmRow._branch === "장흥" ? "장흥(입출수)" : "강진(입출수)";
      const newStatus = confirmAction.next;

      if (newStatus === "완료") {
        // P열 TRUE + A열 status_label도 "완료"로 동기화 → 작업현황판에서 제외, 실적현황에 반영
        await markRowComplete(sheetName, confirmRow._rowIndex, confirmRow._doneCol);
        toast({ title: "출고 완료", description: `${who} 작업이 완료 처리되어 실적현황으로 이동했습니다.` });
      } else {
        await updateRowStatus(sheetName, confirmRow._rowIndex, newStatus);
        toast({ title: "상태 변경", description: `${who} → ${newStatus}` });
      }

      // sheet_assignments upsert — 수리기사가 있을 때만
      if (confirmRow.수리기사) {
        try {
          // 기사 ID: 직원 계정은 employees에서 다른 사람을 못 읽으므로 staff_directory에서 이름으로 찾는다
          const { data: staff } = await (supabase as any).rpc("staff_directory");
          const emp = ((staff ?? []) as { id: string; name: string }[]).find((s) => s.name === confirmRow.수리기사) ?? null;

          await (supabase as any)
            .from("sheet_assignments")
            .upsert({
              branch: confirmRow._branch,
              row_index: confirmRow._rowIndex,
              employee_name: confirmRow.수리기사,
              employee_id: emp?.id ?? null,
              status: newStatus === "완료" ? "완료" : newStatus,
              customer_name: confirmRow.손님성명 || null,
              machine_type: confirmRow.기계 || null,
              model: confirmRow.품목 || null,
              updated_at: new Date().toISOString(),
            }, { onConflict: "branch,row_index" });
        } catch {
          // sheet_assignments 실패해도 주 기능에는 영향 없음
        }
      }

      refresh();
    } catch (err: any) {
      toast({ title: "오류", description: err.message || "상태 변경에 실패했습니다.", variant: "destructive" });
    } finally {
      setIsMarking(false);
    }
  };

  /** 출고 완료 창: 판매 처리까지 (판매되면 출고 완료) 또는 출고만 */
  const completeDelivery = (sell: boolean) => {
    if (!deliver) return;
    const { row, buyer } = deliver;
    const machine = stockOf(row);
    setDeliver(null);
    if (sell && machine) { setSaleFor({ row, machine, buyer }); return; }
    void applyTransition({ ...row, _buyerName: buyer?.name ?? row._buyerName }, { label: "출고완료", next: "완료" });
  };

  /** 방문수리로 옮기기: 입력 칸을 채워 열고(같은 전화번호 고객이 한 명이면 이어 둔다), 저장하면 한 번에 옮긴다 */
  const openOnsite = async (row: SheetRow) => {
    const pending = getNotesForRow(row._branch, row._rowIndex).filter((n) => !n.is_done).map((n) => n.content);
    const defaults = onsiteDefaultsFromRow(row, pending);
    const digits = phoneDigits(row.전화번호);
    if (digits.length >= 9) {
      try {
        const tail = digits.slice(-4);
        const { data } = await db.from("customers").select("id, phone, address").ilike("phone", `%${tail}`).limit(50);
        const c = pickCustomerByPhone(row.전화번호, (data ?? []) as { id: string; phone: string | null; address: string | null }[]);
        if (c) { defaults.customer_id = c.id; if (!defaults.address && c.address) defaults.address = c.address; }
      } catch { /* 고객 연결은 못 해도 옮길 수 있다 */ }
    }
    setOnsiteRow({ row, defaults });
  };

  const moveToOnsite = async (input: VisitInput) => {
    if (!onsiteRow) return;
    const { row } = onsiteRow;
    const { data, error } = await db.rpc("move_operation_to_onsite", { p_branch: row._branch, p_row_index: row._rowIndex, p_visit: input });
    if (error) {
      const msg = /row-level|권한/.test(error.message) ? "방문수리를 잡을 권한이 없어요. 관리자에게 「방문수리 관리」 권한을 부탁해 주세요." : error.message;
      toast({ title: "방문수리로 옮기지 못했어요", description: msg, variant: "destructive" });
      throw new Error(msg);
    }
    const visit = data as OnsiteVisit;
    toast({ title: `${visit.customer_name}님 작업을 방문수리로 옮겼어요`, description: "작업현황판에서는 빠지고, 방문수리 화면에서 일정·기사를 챙겨요." });
    notifyVisitTechnician(visit, null);
    // 구글시트 백업은 되는 만큼만 (앱 저장은 이미 끝났다)
    void mirrorVisit(visit);
    if (row._rowIndex > 0) void mirrorToSheet({ action: "clearRow", sheetName: sheetNameOf(row._branch), rowIndex: row._rowIndex });
    qc.invalidateQueries({ queryKey: ["onsite-visits"] });
    qc.invalidateQueries({ queryKey: ["repair-notes"] });
    refresh();
  };

  const toggleReq = (key: string) => {
    setExpandedReq(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  if (error) {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-destructive/50 bg-destructive/5 p-6 text-center space-y-3">
          <AlertCircle className="h-8 w-8 text-destructive mx-auto" />
          <p className="text-destructive font-medium">데이터를 불러오지 못했습니다</p>
          <p className="text-sm text-muted-foreground">{(error as Error).message}</p>
          <Button onClick={refresh} variant="outline" size="sm">
            <RefreshCw className="h-4 w-4 mr-1.5" /> 다시 시도
          </Button>
        </div>
      </div>
    );
  }

  const formBranch = editRow?._branch ?? (branch === "전체" ? "장흥" : branch);

  const GRID = "104px 54px 94px minmax(142px,1.1fr) minmax(155px,1fr) 90px 270px";

  return (
    <div className="space-y-4">
      <PageHeader
        title="작업현황판"
        sub={<>
          {isLoading ? "불러오는 중…" : `전체 지점 진행 중 ${allData.length}건`}
          {lastUpdated && <> · {lastUpdated.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} 갱신</>}
          <span className="hidden sm:inline"> · 앱이 원본, 구글시트는 백업</span>
        </>}
        actions={<>
          <Button onClick={() => { setEditRow(null); setFormOpen(true); }} className="h-11 rounded-xl px-3 sm:px-5">
            <Plus className="h-4 w-4" /> 작업 추가
          </Button>
          <Button onClick={() => setLogOpen(true)} variant="outline" className="h-11 rounded-xl bg-card px-2 sm:px-4" aria-label="변경 기록" title="누가 올리고·고치고·지웠는지">
            <History className="h-4 w-4" /> 변경 기록
          </Button>
          <Button onClick={refresh} variant="outline" disabled={isLoading} className="h-11 w-11 p-0 rounded-xl bg-card" aria-label="새로고침" title="새로고침">
            <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
          </Button>
          <MoreMenu actions={[
            { label: "예취 칼날", icon: Scissors, to: "/blades" },
            isAdmin && { label: importing ? "가져오는 중…" : "시트 가져오기", icon: Download, onSelect: handleImportSheet, disabled: importing },
          ]} />
        </>}
      />

      <section aria-label="작업 필터" className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="max-md:min-w-0 max-md:flex-1">
            <FilterPick<Branch> label="지점" value={branch} onChange={setBranch} options={(["전체", "장흥", "강진"] as Branch[]).map((b) => ({ value: b, label: b === "전체" ? "두 지점" : b }))} />
          </div>
          <Select value={techFilter} onValueChange={setTechFilter}>
            <SelectTrigger aria-label="수리기사" className={cn("h-11 min-w-0 flex-1 gap-1 rounded-xl bg-card px-3 text-[13px] font-medium md:w-[140px] md:flex-none md:text-sm [&>span]:truncate", techFilter !== "전체" && "border-primary text-primary")}>
              <SelectValue placeholder="수리기사" />
            </SelectTrigger>
            <SelectContent>
              {technicians.map(t => <SelectItem key={t} value={t}>{t === "전체" ? "전체 기사" : t}</SelectItem>)}
            </SelectContent>
          </Select>
          <button
            type="button"
            onClick={() => setInsOnly(v => !v)}
            aria-pressed={insOnly}
            className={cn("h-11 shrink-0 px-3 rounded-xl text-[13px] md:text-sm font-medium flex items-center gap-1.5 border transition-colors",
              insOnly ? "bg-sky-500/15 border-sky-500/50 text-sky-800 dark:text-sky-200" : "bg-card border-border/70 text-muted-foreground hover:text-foreground")}
            title="보험수리가 들어 있는 작업만 보기"
          >
            <ShieldCheck className="h-4 w-4" />보험수리 {isLoading ? "–" : insuranceCount}
          </button>
        </div>
        <Segmented<"all" | "day"> label="보기" value={dayView ? "day" : "all"} onChange={setView} className="w-full sm:w-fit [&>button]:flex-1"
          options={[{ value: "all", label: "전체 작업" }, { value: "day", label: "하루 일감" }]} />
        {!dayView && <div className="grid grid-cols-3 gap-2 md:grid-cols-6" role="group" aria-label="작업 단계">
          {STATUS_ORDER.map(status => {
            const active = statusFilter === status;
            return (
              <button key={status} type="button" aria-pressed={active}
                onClick={() => setStatusFilter(active ? "전체" : status)}
                className={cn("flex min-h-12 flex-wrap items-center justify-between gap-1 rounded-xl border px-2 py-2 transition-colors sm:px-3",
                  active ? "border-primary bg-primary/10 text-primary" : "border-border/70 bg-card hover:border-primary/50")}>
                <span className="flex items-center gap-1.5 text-[13px] font-medium">
                  <span className="h-2 w-2 rounded-full" style={{ background: STATUS_META[status].color }} />
                  {status}
                </span>
                <strong className="tabular-nums">{isLoading ? "–" : rowsFor(status).length}</strong>
              </button>
            );
          })}
        </div>}
        {!dayView && <div className="grid grid-cols-3 gap-2" role="group" aria-label="따로 보기">
          {BOARD_GROUPS.map(({ key, label }) => (
            <button key={key} type="button" aria-pressed={group === key} onClick={() => setGroup(group === key ? null : key)}
              className={cn("flex min-h-11 flex-wrap items-center justify-between gap-1 rounded-xl border px-2 py-1.5 text-[13px] font-medium transition-colors sm:px-3",
                group === key ? "border-primary bg-primary/10 text-primary" : "border-border/70 bg-card hover:border-primary/50")}>
              {label}<strong className="tabular-nums">{isLoading ? "–" : groupCount[key]}</strong>
            </button>
          ))}
        </div>}
        {!isLoading && !dayView && hasFilters && (
          <div className="flex flex-wrap items-center gap-x-4 px-1 text-sm">
            <p role="status" className="font-semibold">{[BOARD_GROUPS.find((g) => g.key === group)?.label, statusFilter === "전체" ? null : statusFilter].filter(Boolean).join(" · ") || "선택한 작업"} {filtered.length}건</p>
            {statusFilter !== "전체" && <button type="button" onClick={() => setStatusFilter("전체")} className="min-h-10 font-medium text-primary hover:underline">전체 단계 {rowsFor("전체").length}건 보기</button>}
            <button type="button" className="ml-auto min-h-10 font-medium text-primary hover:underline" onClick={resetFilters}>전체 초기화</button>
          </div>
        )}
      </section>

      {isLoading && (
        <div className="space-y-2">
          {[...Array(6)].map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-2xl" />)}
        </div>
      )}

      {!isLoading && dayView && (
        <DayBoard rows={rowsFor("전체")} branch={branch} tech={techFilter} notesOf={(r) => getNotesForRow(r._branch, r._rowIndex)} onOpen={(row, step) => setJob({ row, step })} />
      )}

      {!isLoading && !dayView && filtered.length === 0 && (
        <div className="rounded-3xl border border-border/70 bg-card py-16 text-center text-sm text-muted-foreground">
          {hasFilters ? "조건에 맞는 작업이 없어요." : "진행 중인 작업이 없어요."}
        </div>
      )}

      {/* ── 넓은 화면: 표 ── */}
      {!isLoading && !dayView && filtered.length > 0 && (
        <div className="hidden xl:block rounded-2xl border border-border/70 bg-card card-shadow overflow-x-auto">
          <div
            className="grid text-[13px] font-medium text-muted-foreground border-b border-border/60 px-4 py-3"
            style={{ gridTemplateColumns: GRID }}
          >
            <span>상태</span>
            <span>지점</span>
            <span>성함</span>
            <span>기계 · 품목 · S/N</span>
            <span>연락처 · 주소</span>
            <span>기사</span>
            <span className="text-right">동작</span>
          </div>

          {filtered.map((row, idx) => {
            const status = getStatus(row);
            const meta = STATUS_META[status];
            const machineColor = getMachineTypeColor(row.기계);
            const rowKey = `${row._branch}-${row._rowIndex}`;
            const reqExpanded = expandedReq.has(rowKey);
            const pendingNotes = getNotesForRow(row._branch, row._rowIndex).filter(n => !n.is_done);
            // 쓰는 중인 임시 수리 (같은 손님) / 이미 수리이력으로 올림 / 재고 기계의 수리 기록
            const { hasDraft, posted, chip } = repairInfo(row);
            const other = otherOf(row);
            const owner = ownerOf(row);
            const contact = contactOf(row, owner);

            return (
              <div
                key={rowKey + idx}
                className="border-b border-border/50 last:border-0 transition-colors hover:bg-foreground/[0.03]"
                style={{ boxShadow: `inset 3px 0 0 ${meta.color}` }}
              >
                <div className="grid items-center px-4 py-3" style={{ gridTemplateColumns: GRID }}>
                  <div className="min-w-0 pr-1"><StatusBadge status={status} label={row.status_label} kind={kindOf(row)} /></div>
                  <div><BranchBadge branch={row._branch} /></div>
                  <div className="font-bold text-[15px] truncate pr-2 flex items-center gap-1.5 min-w-0"><RowName row={row} owner={owner} stock={stockOf(row)} /></div>
                  <div className="min-w-0 pr-3">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                      {row.기계 && (
                        <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full shrink-0 ${machineColor.bg} ${machineColor.text}`}>{row.기계}</span>
                      )}
                      {row.품목 && <span className="text-sm font-medium font-mono [overflow-wrap:anywhere]">{row.품목}</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                      {row.제조번호 && <span className="text-xs font-mono text-muted-foreground [overflow-wrap:anywhere]">{row.제조번호}</span>}
                      <HoursTag hours={row._hours} onOpen={() => setJob({ row, step: "machine" })} />
                    </div>
                    <div className="mt-1 empty:hidden flex flex-wrap items-center gap-1">{other && <OtherTag m={other} />}<StockTags row={row} stock={stockOf(row)} chip={chip} onRepairs={() => setDraftRow(row)} onPrep={() => setPrepRow(row)} /><KindTags row={row} insMap={insMap} onOpen={() => setInsRow(row)} /></div>
                  </div>
                  <div className="min-w-0 pr-3">
                    {contact ? (
                      <a href={`tel:${contact.phone}`} className="text-sm hover:text-primary transition-colors flex items-center gap-1 tabular-nums whitespace-nowrap w-fit">
                        <Phone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        {contact.phone}{contact.who && <span className="text-[11px] text-muted-foreground">{contact.who}</span>}
                      </a>
                    ) : <span className="text-muted-foreground/50 text-sm">연락처 없음</span>}
                    <div className="flex items-center gap-2 mt-0.5 min-w-0">
                      {row.주소 && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground truncate">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span className="truncate">{row.주소}</span>
                        </span>
                      )}
                      {row.손님요구사항 && (
                        <button
                          aria-expanded={reqExpanded} onClick={() => toggleReq(rowKey)}
                          className="flex items-center gap-0.5 text-xs text-primary/80 hover:text-primary transition-colors shrink-0"
                        >
                          {reqExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          요구사항
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="pr-1"><TechBadge name={row.수리기사} /></div>
                  <RowActions
                    wide
                    status={status}
                    kind={kindOf(row)}
                    pendingCount={pendingNotes.length}
                    hasDraft={hasDraft}
                    posted={posted}
                    onNote={() => setNoteRow(row)}
                    onDraft={() => setDraftRow(row)}
                    onEdit={() => { setEditRow(row); setFormOpen(true); }}
                    onNext={() => handleTransition(row)}
                    onOnsite={canMoveOnsite && !row._machineId ? () => void openOnsite(row) : undefined}
                  />
                </div>
                <div className="px-4 pb-2.5 pl-[calc(104px+54px+1rem)]">
                  <div className="max-w-xl"><JobLineBar slim row={row} notes={getNotesForRow(row._branch, row._rowIndex)} onOpen={(step) => setJob({ row, step })} /></div>
                </div>
                {reqExpanded && row.손님요구사항 && (
                  <div className="pr-4 pb-3 pl-[calc(104px+54px+1rem)]">
                    <div className="text-sm text-foreground/85 bg-muted/60 rounded-xl px-3.5 py-2.5 leading-relaxed whitespace-pre-wrap">
                      {row.손님요구사항}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── 휴대폰 · 태블릿: 카드 ── */}
      {!isLoading && !dayView && filtered.length > 0 && (
        <ul className="xl:hidden grid gap-2.5 md:grid-cols-2">
          {filtered.map((row, idx) => {
            const status = getStatus(row);
            const meta = STATUS_META[status];
            const machineColor = getMachineTypeColor(row.기계);
            const rowKey = `${row._branch}-${row._rowIndex}`;
            const reqExpanded = expandedReq.has(rowKey);
            const pendingNotes = getNotesForRow(row._branch, row._rowIndex).filter(n => !n.is_done);
            // 쓰는 중인 임시 수리 (같은 손님) / 이미 수리이력으로 올림 / 재고 기계의 수리 기록
            const { hasDraft, posted, chip } = repairInfo(row);
            const other = otherOf(row);
            const owner = ownerOf(row);
            const contact = contactOf(row, owner);
            return (
              <li
                key={rowKey + idx}
                className="min-w-0 rounded-2xl border border-border/70 bg-card p-4 flex flex-col gap-3 [overflow-wrap:anywhere]"
                style={{ boxShadow: `inset 3px 0 0 ${meta.color}` }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <StatusBadge status={status} label={row.status_label} kind={kindOf(row)} />
                    <BranchBadge branch={row._branch} />
                  </div>
                  <TechBadge name={row.수리기사} />
                </div>
                <div className="min-w-0">
                  <div className="text-[17px] font-bold truncate flex items-center gap-1.5 min-w-0"><RowName row={row} owner={owner} stock={stockOf(row)} big /></div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 min-w-0">
                    {row.기계 && (
                      <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full shrink-0 ${machineColor.bg} ${machineColor.text}`}>{row.기계}</span>
                    )}
                    {row.품목 && <span className="text-sm font-semibold font-mono">{row.품목}</span>}
                    {row.제조번호 && <span className="text-[13px] text-muted-foreground font-mono">{row.제조번호}</span>}
                    <HoursTag hours={row._hours} onOpen={() => setJob({ row, step: "machine" })} />
                  </div>
                  <div className="mt-1.5 empty:hidden flex flex-wrap items-center gap-1">{other && <OtherTag m={other} />}<StockTags row={row} stock={stockOf(row)} chip={chip} onRepairs={() => setDraftRow(row)} onPrep={() => setPrepRow(row)} /><KindTags row={row} insMap={insMap} onOpen={() => setInsRow(row)} /></div>
                </div>
                {(contact || row.주소) && (
                  <div className="flex flex-col gap-1 text-sm text-muted-foreground">
                    {contact && (
                      <a href={`tel:${contact.phone}`} className="flex items-center gap-1.5 hover:text-primary tabular-nums w-fit">
                        <Phone className="h-3.5 w-3.5" /> {contact.phone}{contact.who && <span className="text-xs">({contact.who})</span>}
                      </a>
                    )}
                    {row.주소 && <span className="flex items-start gap-1.5"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{row.주소}</span></span>}
                  </div>
                )}
                {row.손님요구사항 && (
                  <button aria-expanded={reqExpanded} onClick={() => toggleReq(rowKey)} className="flex items-start justify-between gap-2 text-left text-sm bg-muted/60 rounded-xl px-3 py-2.5">
                    <span className={cn("leading-relaxed whitespace-pre-wrap", !reqExpanded && "line-clamp-2")}>{row.손님요구사항}</span>
                    {reqExpanded ? <ChevronUp className="mt-1 h-4 w-4 shrink-0" /> : <ChevronDown className="mt-1 h-4 w-4 shrink-0" />}
                  </button>
                )}
                <JobLineBar row={row} notes={getNotesForRow(row._branch, row._rowIndex)} onOpen={(step) => setJob({ row, step })} />
                <div className="pt-2 border-t border-border/60 mt-auto">
                  <RowActions
                    status={status}
                    kind={kindOf(row)}
                    pendingCount={pendingNotes.length}
                    hasDraft={hasDraft}
                    posted={posted}
                    onNote={() => setNoteRow(row)}
                    onDraft={() => setDraftRow(row)}
                    onEdit={() => { setEditRow(row); setFormOpen(true); }}
                    onNext={() => handleTransition(row)}
                    onOnsite={canMoveOnsite && !row._machineId ? () => void openOnsite(row) : undefined}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Confirm dialog */}
      <AlertDialog open={!!confirmRow && !!confirmAction} onOpenChange={open => { if (!open) { setConfirmRow(null); setConfirmAction(null); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.next === "완료" ? "출고 완료 처리하시겠습니까?" : `${confirmAction?.label} 처리하시겠습니까?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmRow && (confirmRow._machineId
                ? `${confirmRow.손님성명 || "재고"}${ownerOf(confirmRow) ? ` (전 주인 ${ownerOf(confirmRow)!.name})` : ""} · ${confirmRow.기계} ${confirmRow.품목}`
                : `${confirmRow.손님성명}님 · ${confirmRow.기계} ${confirmRow.품목}`)}
              {confirmAction?.next !== "완료" && confirmAction && (
                <span className="block mt-1 font-medium text-foreground">→ {stageWord(confirmAction.next as OperationStatus, confirmRow ? kindOf(confirmRow) : "수리")}</span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {hint && (
            <div className="space-y-2 rounded-xl bg-amber-500/15 p-3 text-sm text-amber-900 dark:text-amber-100">
              <p className="flex gap-1.5"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{hint.text}</p>
              <Button type="button" size="sm" variant="outline" className="h-10 bg-card text-foreground" disabled={isMarking}
                onClick={() => { setJob({ row: confirmRow!, step: hint.step }); setConfirmRow(null); setConfirmAction(null); }}>먼저 확인할게요</Button>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isMarking}>취소</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmTransition} disabled={isMarking}>
              {isMarking ? "처리 중..." : confirmAction?.label || "확인"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RowFormModal
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditRow(null); }}
        onSuccess={refresh}
        row={editRow}
        branch={formBranch as "장흥" | "강진"}
      />

      <OperationLogDialog open={logOpen} onOpenChange={setLogOpen} />

      {prepRow && (
        <BoardPrepDialog
          open={!!prepRow}
          onOpenChange={(v) => { if (!v) setPrepRow(null); }}
          row={prepRow}
          machine={stockOf(prepRow)}
          onDeliver={(items, buyer) => setDeliver({ row: prepRow, items, buyer })}
          onReady={STATUS_ORDER.indexOf(getStatus(prepRow)) < STATUS_ORDER.indexOf("출고대기") && getStatus(prepRow) !== "보류"
            ? () => void applyTransition(prepRow, { label: "출고대기로", next: "출고대기" }) : undefined}
        />
      )}

      {deliver && (
        <BoardDeliveryDialog
          open={!!deliver}
          onOpenChange={(v) => { if (!v) setDeliver(null); }}
          row={deliver.row}
          machine={stockOf(deliver.row)}
          items={deliver.items}
          buyer={deliver.buyer}
          canSell={canSell}
          onBuyerChange={(buyer) => setDeliver((d) => (d ? { ...d, buyer } : d))}
          onComplete={completeDelivery}
          busy={isMarking}
          onRepairs={repairInfo(deliver.row).chip?.ask ? () => { setDraftRow(deliver.row); setDeliver(null); } : undefined}
        />
      )}

      {saleFor && (
        <MachineSaleDialog
          open={!!saleFor}
          onOpenChange={(v) => { if (!v) setSaleFor(null); }}
          machine={saleFor.machine}
          initialBuyer={saleFor.buyer}
          fromBoard
          onSold={(r) => {
            const { row, buyer } = saleFor;
            setSaleFor(null);
            qc.invalidateQueries({ queryKey: ["board-stock-machines"] });
            // 판매 창에서 다른 손님으로 바꿨으면 줄의 출고 손님도 그 고객으로
            if (row._id && r.buyer_customer_id && r.buyer_customer_id !== row._buyerId) void setBoardBuyer(row._id, r.buyer_customer_id).catch(() => undefined);
            void applyTransition({ ...row, _buyerName: r.buyer_customer_id && r.buyer_customer_id !== buyer?.id ? undefined : buyer?.name ?? row._buyerName }, { label: "출고완료", next: "완료" });
          }}
        />
      )}

      <OnsiteRowFormModal
        open={!!onsiteRow}
        onClose={() => setOnsiteRow(null)}
        defaults={onsiteRow?.defaults}
        title="방문수리로 옮기기"
        saveLabel="방문수리로 옮기기"
        notice={onsiteRow && <>기계를 들이지 않고 현장에서 고쳐요. 저장하면 <b>작업현황판에서 빠지고 방문수리에 들어가요</b>{onsiteRow.defaults.detail.includes("필요 부품") ? " (조달 메모는 요청 내용에 옮겨 적었어요)" : ""}.</>}
        onSave={(input) => moveToOnsite(input)}
      />

      {job && jobRow && (
        <BoardJobDialog key={job.row._id} row={jobRow} notes={getNotesForRow(jobRow._branch, jobRow._rowIndex)} step={job.step} onClose={() => setJob(null)}
          onParts={() => setNoteRow(jobRow)} onInsurance={() => { setInsRow(jobRow); setJob(null); }} />
      )}

      {noteRow && (
        <RepairNoteModal open={!!noteRow} onClose={() => setNoteRow(null)} row={noteRow} />
      )}

      {draftRow && (
        <RepairDraftModal
          open={!!draftRow}
          onClose={() => setDraftRow(null)}
          row={draftRow}
          onTransferToRepair={(prefill) => void repairInput.transfer(prefill)}
          onOpenInsurance={() => { setInsRow(draftRow); setDraftRow(null); }}
        />
      )}

      <BoardInsuranceDialog
        row={insRow}
        open={!!insRow}
        onOpenChange={(v) => { if (!v) setInsRow(null); }}
        onChanged={refresh}
      />

      {repairInput.dialog}

    </div>
  );
}
