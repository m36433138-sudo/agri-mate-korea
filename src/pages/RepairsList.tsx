import { fetchAllRows } from "@/lib/pagination";
import { invalidateRepairViews, machineRepairsPath } from "@/lib/serviceLinks";
import { useState, useMemo, useEffect } from "react";
import { BillTag } from "@/components/customers/BillCustomerPicker";
import { billNameOf } from "@/lib/billCustomer";
import { useTechnicians } from "@/hooks/useTechnicians";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { useListFilter } from "@/hooks/useListFilter";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatPrice, formatDate } from "@/lib/formatters";
import { Search, Plus, Trash2, Check, ChevronDown, RotateCcw, Pencil, FileUp, AlertTriangle, Map as MapIcon, MoreHorizontal, Printer, Gift, BookOpen, Tractor } from "lucide-react";
import { RepairStatementDialog } from "@/components/print/RepairStatementDialog";
import RepairDiagramDialog from "@/components/diagrams/RepairDiagramDialog";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { PostingBadges } from "@/components/repairs/PostingBadges";
import {
  POSTING_COLUMN, POSTING_FILTERS, POSTING_LABEL, matchesPostingFilter, parsePostingFilter, postedByText, postingState, unpostedCounts,
  type PostingFilter, type PostingRow, type PostingSystem,
} from "@/lib/repairPosting";
import RepairInputModal from "@/components/RepairInputModal";
import RepairEditDialog from "@/components/RepairEditDialog";
import RepairErrorCodeDialog from "@/components/RepairErrorCodeDialog";
import BillingPdfImportDialog from "@/components/BillingPdfImportDialog";
import LedgerRepairImportDialog from "@/components/repairs/LedgerRepairImportDialog";
import { useUserRole } from "@/hooks/useUserRole";

import MechanicRepairForm from "@/components/MechanicRepairForm";
import RepairLogHistory from "@/components/RepairLogHistory";
import type { RepairWithMachine } from "@/types/database";
import { toastDeleted } from "@/components/trash/undoDelete";

const PAGE = 100;

function FreeBadge({ waived }: { waived?: number | null }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-xs font-semibold whitespace-nowrap">
      <Gift className="h-3 w-3" /> 무상{waived ? ` ${formatPrice(waived)}` : ""}
    </span>
  );
}

function RowMenu({ onDiagram, onErrorCode, onEdit, onDelete, onStatement, machinePath }: {
  onDiagram: () => void; onErrorCode: () => void; onEdit: () => void; onDelete: () => void; onStatement: () => void;
  /** 기계 상세의 그 수리로 (휴대폰 카드는 눌러도 수정이 열려서 메뉴에 둔다) */
  machinePath?: string | null;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 text-muted-foreground"
          aria-label="더 보기"
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal className="h-5 w-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={onEdit}><Pencil className="h-4 w-4 mr-2" /> 수정</DropdownMenuItem>
        <DropdownMenuItem onSelect={onStatement}><Printer className="h-4 w-4 mr-2" /> 거래명세서</DropdownMenuItem>
        {machinePath && (
          <DropdownMenuItem asChild>
            <Link to={machinePath}><Tractor className="h-4 w-4 mr-2" /> 기계에서 이 수리 보기</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onDiagram}><MapIcon className="h-4 w-4 mr-2" /> 도면에서 부품 보기</DropdownMenuItem>
        <DropdownMenuItem onSelect={onErrorCode}><AlertTriangle className="h-4 w-4 mr-2" /> 에러코드 기록</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onDelete} className="text-destructive focus:text-destructive">
          <Trash2 className="h-4 w-4 mr-2" /> 삭제
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function RepairsList() {
  const [params, setParams] = useSearchParams();
  const [repairOpen, setRepairOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [editRepair, setEditRepair] = useState<any | null>(null);
  const [errorCodeRepair, setErrorCodeRepair] = useState<any | null>(null);
  const [statementId, setStatementId] = useState<string | null>(null);
  const [diagramRepair, setDiagramRepair] = useState<any | null>(null);
  const [technicianFilter, setTechnicianFilter] = useState("");
  // 기표: 천년경영 · YDS 따로 (?accounting=mj|yds|done, 옛 unposted/posted도 읽는다)
  const [accountingFilter, setAccountingFilter] = useState<PostingFilter>(() => parsePostingFilter(params.get("accounting")));
  const [shown, setShown] = useState(PAGE);

  // 대시보드의 「수리 등록」 바로가기 (?new=1)
  useEffect(() => {
    if (params.get("new") === "1") {
      setRepairOpen(true);
      const next = new URLSearchParams(params);
      next.delete("new");
      setParams(next, { replace: true });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [techOpen, setTechOpen] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  useRealtimeSync("repairs", [["all-repairs"]]);

  const { data: repairs, isLoading, isError, refetch } = useQuery({
    queryKey: ["all-repairs"],
    queryFn: async () => {
      const data = await fetchAllRows((from, to) => supabase
        .from("repairs")
        .select("*, bill:customers!repairs_bill_customer_id_fkey(name), machines(id, model_name, serial_number, customer_id, manufacturer, machine_type, customers(name))")
        .order("repair_date", { ascending: false }).order("id").range(from, to));
      return data as RepairWithMachine[];
    },
  });

  // 직원 계정도 기사 전체로 거를 수 있게 (employees는 본인 줄만 보인다)
  const { data: employees } = useTechnicians();

  const { search, setSearch, filtered: searchFiltered } = useListFilter<RepairWithMachine>({
    data: repairs,
    searchFields: ["repair_content", "technician", "machines.serial_number", "machines.model_name", "machines.customers.name", "bill.name"],
  });

  const filtered = useMemo(() => {
    let result = searchFiltered;
    if (technicianFilter) {
      result = result.filter((r) => r.technician === technicianFilter);
    }
    if (accountingFilter !== "all") {
      result = result.filter((r) => matchesPostingFilter(r, accountingFilter));
    }
    return result;
  }, [searchFiltered, technicianFilter, accountingFilter]);

  // 필터가 바뀌면 처음 100건부터 다시 보여 준다 (수천 건도 휴대폰에서 가볍게)
  useEffect(() => setShown(PAGE), [search, technicianFilter, accountingFilter]);
  const visible = filtered.slice(0, shown);
  const unposted = useMemo(() => unpostedCounts(repairs ?? []), [repairs]);
  const askDelete = (r: any) => {
    if (confirm("이 수리 이력을 삭제하시겠습니까?")) deleteMutation.mutate(r.id);
  };

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("repairs").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, id) => {
      invalidateRepairViews(qc);
      toastDeleted("수리 이력을 지웠어요", "repairs", id, () => invalidateRepairViews(qc));
    },
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  // 기표한 사람·때는 DB가 적는다 (repairs_posting_stamp)
  const toggleAccountingMutation = useMutation({
    mutationFn: async ({ id, sys, value }: { id: string; sys: PostingSystem; value: boolean }) => {
      const { error } = await supabase.from("repairs").update({ [POSTING_COLUMN[sys]]: value } as never).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["all-repairs"] });
      qc.invalidateQueries({ queryKey: ["dashboard-repair-counts"] });
    },
    onError: (e: any) => toast({ title: "변경 실패", description: e.message, variant: "destructive" }),
  });
  const togglePosting = (r: PostingRow & { id: string }, sys: PostingSystem, value: boolean) => {
    if (!value) {
      const who = postedByText(postingState(r, sys));
      if (!confirm(`${POSTING_LABEL[sys]} 기표완료를 미기표로 바꿀까요?${who ? `\n(${who} 기록이 지워져요)` : ""}`)) return;
    }
    toggleAccountingMutation.mutate({ id: r.id, sys, value });
  };

  const activeFilters = technicianFilter || accountingFilter !== "all" || search;
  const { hasPermission } = useUserRole();
  const canImportLedger = hasPermission("manage_repairs");
  const [ledgerOpen, setLedgerOpen] = useState(false);

  return (
    <div>
      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-end lg:justify-between gap-4 mb-5 sm:mb-6">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight">수리이력</h1>
          {repairs && (
            <p className="text-[13px] sm:text-sm text-muted-foreground mt-1">
              전체 {repairs.length.toLocaleString("ko-KR")}건
              {(["mj", "yds"] as const).map((sys) => unposted[sys] > 0 && (
                <span key={sys} className="inline-block ml-1">
                  {"· "}
                  <button
                    type="button"
                    className="font-semibold text-amber-700 dark:text-amber-400 hover:underline"
                    onClick={() => setAccountingFilter(sys)}
                  >
                    {POSTING_LABEL[sys]} 미기표 {unposted[sys].toLocaleString("ko-KR")}건
                  </button>
                </span>
              ))}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canImportLedger && (
            <Button variant="outline" className="h-11 rounded-xl flex-1 sm:flex-none gap-1 px-2 sm:px-4 text-[13px] sm:text-sm" onClick={() => setLedgerOpen(true)}>
              <BookOpen className="hidden sm:block h-4 w-4" /> 천년경영 원장
            </Button>
          )}
          <Button variant="outline" className="h-11 rounded-xl flex-1 sm:flex-none gap-1 px-2 sm:px-4 text-[13px] sm:text-sm" onClick={() => setImportOpen(true)}>
            <FileUp className="hidden sm:block h-4 w-4" /> 청구서 PDF
          </Button>
          <Button className="h-11 rounded-xl flex-1 sm:flex-none gap-1 px-2 sm:px-4 text-[13px] sm:text-sm" onClick={() => setRepairOpen(true)}>
            <Plus className="hidden sm:block h-4 w-4" /> 수리 등록
          </Button>
        </div>
      </div>

      <Tabs defaultValue="history" className="space-y-4">
        <TabsList className="h-11 rounded-xl p-1 w-full sm:w-auto grid grid-cols-3 sm:inline-flex">
          <TabsTrigger value="history" className="rounded-lg h-9">수리 이력</TabsTrigger>
          <TabsTrigger value="mechanic-input" className="rounded-lg h-9">정비 입력</TabsTrigger>
          <TabsTrigger value="mechanic-history" className="rounded-lg h-9">정비 이력</TabsTrigger>
        </TabsList>

        <TabsContent value="history" className="space-y-3">
          {/* 필터 막대 */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 xl:grid-cols-[minmax(0,1fr)_auto_auto]">
            <div className="relative min-w-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label="모델, 제조번호, 고객, 수리 내용, 담당 기사 검색"
                placeholder="모델·제조번호·고객·수리"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10 h-11 rounded-xl bg-card text-sm"
              />
            </div>

            <div className="contents">
              <Popover open={techOpen} onOpenChange={setTechOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn("h-11 rounded-xl justify-between max-w-28 sm:max-w-44 gap-1 px-3 bg-card", technicianFilter && "border-primary text-primary")}
                  >
                    <span className="truncate">{technicianFilter || "담당 기사"}</span>
                    <ChevronDown className="h-4 w-4 opacity-60" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[220px] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="기사 검색..." />
                    <CommandList>
                      <CommandEmpty>결과 없음</CommandEmpty>
                      <CommandGroup>
                        <CommandItem
                          onSelect={() => {
                            setTechnicianFilter("");
                            setTechOpen(false);
                          }}
                        >
                          <Check className={cn("mr-2 h-4 w-4", technicianFilter === "" ? "opacity-100" : "opacity-0")} />
                          전체 기사
                        </CommandItem>
                        {employees?.map((emp: any) => (
                          <CommandItem
                            key={emp.id}
                            onSelect={() => {
                              setTechnicianFilter(emp.name);
                              setTechOpen(false);
                            }}
                          >
                            <Check
                              className={cn(
                                "mr-2 h-4 w-4",
                                technicianFilter === emp.name ? "opacity-100" : "opacity-0"
                              )}
                            />
                            {emp.name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>

              <div className="col-span-full xl:col-span-1 flex items-center h-11 rounded-xl bg-muted p-1" role="group" aria-label="기표 상태">
                {POSTING_FILTERS.map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={accountingFilter === v}
                    onClick={() => setAccountingFilter(v)}
                    className={cn(
                      "h-9 flex-auto px-1 sm:px-3.5 rounded-lg text-[13px] sm:text-sm font-medium whitespace-nowrap transition-colors",
                      accountingFilter === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {activeFilters && (
            <div className="flex items-center justify-between px-1 text-sm">
              <span role="status" className="font-semibold">
                {!isLoading && !isError && <>검색 결과 {filtered.length.toLocaleString("ko-KR")}건</>}
              </span>
              <Button
                variant="ghost"
                className="h-10 rounded-xl px-2 text-primary"
                onClick={() => {
                  setTechnicianFilter("");
                  setAccountingFilter("all");
                  setSearch("");
                }}
              >
                <RotateCcw className="h-4 w-4" /> 전체 초기화
              </Button>
            </div>
          )}

          {isError ? (
            <div role="alert" className="flex flex-wrap items-center justify-center gap-3 rounded-2xl bg-card p-6 text-sm">
              수리 이력을 불러오지 못했어요.
              <Button variant="outline" onClick={() => void refetch()}>다시 시도</Button>
            </div>
          ) : isLoading ? (
            <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)}</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl bg-card border border-border/70 py-16 text-center text-muted-foreground">
              {activeFilters ? "조건에 맞는 수리 이력이 없어요." : "수리 이력이 없습니다."}
            </div>
          ) : (
            <>
              {/* PC: 표 */}
              <div className="hidden xl:block rounded-2xl bg-card border border-border/70 card-shadow overflow-hidden">
                <table className="w-full text-sm [overflow-wrap:anywhere]">
                  <thead>
                    <tr className="border-b text-[13px]">
                      <th className="text-left font-medium px-5 py-3 w-[110px]">수리일</th>
                      <th className="text-left font-medium px-3 py-3 w-[190px]">기계 · 고객</th>
                      <th className="text-left font-medium px-3 py-3">수리내용</th>
                      <th className="text-left font-medium px-3 py-3 w-[90px]">담당</th>
                      <th className="text-left font-medium px-3 py-3 w-[190px]">기표 (천년경영 · YDS)</th>
                      <th className="text-right font-medium px-3 py-3 w-[120px]">총비용</th>
                      <th className="px-3 py-3 w-[56px]"><span className="sr-only">메뉴</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((r: any) => (
                      <tr
                        key={r.id}
                        className="border-b border-border/60 last:border-0 hover:bg-muted/40 transition-colors cursor-pointer"
                        onClick={() => setEditRepair(r)}
                      >
                        <td className="px-5 py-3.5 whitespace-nowrap text-muted-foreground tabular-nums">{formatDate(r.repair_date)}</td>
                        <td className="px-3 py-3.5">
                          <Link
                            to={machineRepairsPath(r.machine_id, r.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="font-semibold hover:text-primary"
                          >
                            {r.machines?.model_name}
                          </Link>
                          <p className="text-xs text-muted-foreground font-mono">{r.machines?.serial_number || "제조번호 미등록"}</p>
                          {r.machines?.customers?.name && (
                            <Link
                              to={`/customers/${r.machines.customer_id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="mt-1 block hover:text-primary hover:underline"
                            >
                              {r.machines.customers.name}
                            </Link>
                          )}
                          {billNameOf(r) && <BillTag name={billNameOf(r)!} className="mt-1" />}
                        </td>
                        <td className="px-3 py-3.5">
                          <p className="line-clamp-2 leading-snug">{r.repair_content}</p>
                        </td>
                        <td className="px-3 py-3.5 text-muted-foreground">{r.technician}</td>
                        <td className="px-3 py-3.5">
                          <PostingBadges row={r} disabled={toggleAccountingMutation.isPending} onToggle={(sys, v) => togglePosting(r, sys, v)} />
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums whitespace-nowrap">
                          {r.is_free_service && <FreeBadge waived={r.waived_amount} />}
                          {r.total_cost > 0 && <span className="font-bold">{formatPrice(r.total_cost)}</span>}
                          {r.labor_cost > 0 && (
                            <span className="block text-xs text-muted-foreground">공임 {formatPrice(r.labor_cost)}</span>
                          )}
                        </td>
                        <td className="px-2 py-3.5" onClick={(e) => e.stopPropagation()}>
                          <RowMenu
                            onEdit={() => setEditRepair(r)}
                            onDiagram={() => setDiagramRepair(r)}
                            onErrorCode={() => setErrorCodeRepair(r)}
                            onStatement={() => setStatementId(r.id)}
                            onDelete={() => askDelete(r)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* 휴대폰: 카드 목록 */}
              <ul className="xl:hidden grid gap-3 md:grid-cols-2">
                {visible.map((r: any) => (
                  <li
                    key={r.id}
                    className="rounded-2xl bg-card border border-border/70 min-w-0 p-4 active:bg-muted/40 [overflow-wrap:anywhere]"
                    onClick={() => setEditRepair(r)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-bold">{r.machines?.model_name}</span>
                          <span className="font-mono text-[13px] text-muted-foreground">{r.machines?.serial_number || "제조번호 미등록"}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                          {r.machines?.customers?.name && (
                            <Link
                              to={`/customers/${r.machines.customer_id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="font-medium text-primary hover:underline"
                            >
                              {r.machines.customers.name}
                            </Link>
                          )}
                          {billNameOf(r) && <BillTag name={billNameOf(r)!} />}
                        </div>
                      </div>
                      <div className="-mr-2 -mt-1" onClick={(e) => e.stopPropagation()}>
                        <RowMenu
                          machinePath={r.machine_id ? machineRepairsPath(r.machine_id, r.id) : null}
                          onEdit={() => setEditRepair(r)}
                          onDiagram={() => setDiagramRepair(r)}
                          onErrorCode={() => setErrorCodeRepair(r)}
                          onStatement={() => setStatementId(r.id)}
                          onDelete={() => askDelete(r)}
                        />
                      </div>
                    </div>
                    <button type="button" className="mt-3 block w-full text-left text-sm" aria-label={`${r.repair_content} 수정`}>
                      <span className="line-clamp-2 font-medium">{r.repair_content}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {formatDate(r.repair_date)}
                        {r.technician && ` · 담당 ${r.technician}`}
                      </span>
                    </button>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                      <PostingBadges row={r} className="min-w-0" disabled={toggleAccountingMutation.isPending} onToggle={(sys, v) => togglePosting(r, sys, v)} />
                      <div className="ml-auto text-right tabular-nums">
                        {r.is_free_service ? <FreeBadge waived={r.waived_amount} /> : (
                          <>
                            {r.total_cost > 0 && <span className="block font-extrabold">{formatPrice(r.total_cost)}</span>}
                            {r.labor_cost > 0 && <span className="block text-xs text-muted-foreground">공임 {formatPrice(r.labor_cost)}</span>}
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              {filtered.length > shown && (
                <Button variant="outline" className="w-full h-12 rounded-xl bg-card" onClick={() => setShown((n) => n + PAGE)}>
                  더 보기 ({shown.toLocaleString("ko-KR")} / {filtered.length.toLocaleString("ko-KR")}건)
                </Button>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="mechanic-input">
          <MechanicRepairForm />
        </TabsContent>

        <TabsContent value="mechanic-history">
          <RepairLogHistory />
        </TabsContent>
      </Tabs>

      <RepairInputModal open={repairOpen} onOpenChange={setRepairOpen} onSaved={(id) => setStatementId(id)} />
      <LedgerRepairImportDialog open={ledgerOpen} onOpenChange={setLedgerOpen} />
      <BillingPdfImportDialog open={importOpen} onOpenChange={setImportOpen} />

      <RepairEditDialog
        open={!!editRepair}
        onOpenChange={(v) => !v && setEditRepair(null)}
        repair={editRepair}
      />

      <RepairDiagramDialog
        open={!!diagramRepair}
        onOpenChange={(v) => !v && setDiagramRepair(null)}
        repair={diagramRepair}
      />

      <RepairErrorCodeDialog
        open={!!errorCodeRepair}
        onOpenChange={(v) => !v && setErrorCodeRepair(null)}
        repair={errorCodeRepair}
      />

      <RepairStatementDialog repairId={statementId} onClose={() => setStatementId(null)} />
    </div>
  );
}
