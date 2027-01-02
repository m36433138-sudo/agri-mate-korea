import InventoryDiagrams from "@/components/parts/InventoryDiagrams";
import { useUserRole } from "@/hooks/useUserRole";
import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Plus, Map as MapIcon, FileSpreadsheet, Trash2, Download, Pencil, Lightbulb, MapPin, MoreHorizontal, GitBranch } from "lucide-react";
import { SearchField, Segmented } from "@/components/page/PageParts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { inventorySearchFilter } from "@/lib/partSearch";
import { yanmarSalesPrice, normalizePartCode, missingPriceFields, type PartOrigin } from "@/lib/partPricing";
import * as XLSX from "xlsx";
import PartTipsDialog from "@/components/parts/PartTipsDialog";
import { useSearchParams } from "react-router-dom";
import { heldQtyByCode, usePartHolds } from "@/lib/partHolds";
import { CodeFlags, PartFamilyDialog, usePartCodeFlags } from "@/components/parts/PartFamily";
import { ChangeHistory } from "@/components/audit/ChangeHistory";
import { toastDeleted } from "@/components/trash/undoDelete";
import { LocationBoard, LocationColumns } from "@/components/parts/LocationBoard";
import { useBranchStock, type Branch, type InventoryItem } from "@/components/parts/locationData";
import { bayRange, columnQuery, findLoc, parseLocQuery } from "@/lib/partLocation";
import { cn } from "@/lib/utils";
import { callRpc } from "@/lib/callRpc";
import { saveErrorText, saveErrorTitle, useEditKey } from "@/lib/saveKey";
import { priceBasisNote } from "@/lib/priceBasis";

// 검색어 디바운스 훅 (300ms)
function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export default function InventoryManagement() {
  const [searchParams] = useSearchParams();
  const [branch, setBranch] = useState<Branch>("장흥");
  const [search, setSearch] = useState(searchParams.get('search') ?? "");
  useEffect(() => { setSearch(searchParams.get('search') ?? ''); }, [searchParams]);
  const [addOpen, setAddOpen] = useState(false);
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [tipsItem, setTipsItem] = useState<InventoryItem | null>(null);
  const { toast } = useToast();
  const qc = useQueryClient();

  // 열·번호를 눌러 옮길 때는 기다리지 않고 바로 (직접 칠 때만 0.3초 기다린다)
  const [jump, setJump] = useState<string | null>(null);
  const typed = useDebounce(search, 300);
  const debouncedSearch = jump === search ? search : typed;
  const searchBox = useRef<HTMLDivElement>(null);
  const goTo = (text: string) => {
    setJump(text);
    setSearch(text);
    // 목록을 내려 보던 중이면 검색칸부터 다시 보이게
    requestAnimationFrame(() => { const el = searchBox.current; if (el && el.getBoundingClientRect().top < 72) el.scrollIntoView({ block: "start" }); });
  };
  const hasSearch = debouncedSearch.trim().length >= 2;

  // 지점을 바꿔도 이어지도록 앞 글자 키만 넘긴다
  useRealtimeSync("inventory", [["inventory-stats"], ["inventory-search"]]);

  // ① 요약 숫자와 위치 정리표 (수량·위치만 받아 가볍다)
  const { stats, index, isLoading: statsLoading, isError: statsError, refetch: retryStats } = useBranchStock(branch);

  // 위치로 찾기: 「Q」 「Q열」 「Q1」 「Q1-4」. 이 창고에 없으면 다른 창고에 있는지 본다.
  const locQuery = useMemo(() => parseLocQuery(debouncedSearch), [debouncedSearch]);
  const locHit = useMemo(() => (index && locQuery ? findLoc(index, locQuery) : null), [index, locQuery]);
  const column = locQuery && !locHit ? index?.columns.find((c) => c.col === locQuery.col) : undefined;
  // BELT·POST처럼 긴 낱말은 부품명일 때가 많아 품번·부품명부터 보여 준다
  const wordy = !!locQuery && !locQuery.explicit && !locQuery.tokens.length && locQuery.col.length > 3;
  const otherBranch: Branch = branch === "장흥" ? "강진" : "장흥";
  const { index: otherIndex } = useBranchStock(otherBranch, !!locQuery && !!index && !locHit && !wordy);
  const otherHit = useMemo(() => (otherIndex && locQuery && !locHit ? findLoc(otherIndex, locQuery) : null), [otherIndex, locQuery, locHit]);
  const [picked, setPicked] = useState<{ text: string; mode: "loc" | "text" } | null>(null);
  const mode = locHit ? (picked?.text === debouncedSearch ? picked.mode : wordy ? "text" : "loc") : "text";
  const locPending = !!locQuery && !wordy && statsLoading;

  // 관련 품번(설계 변경·YNK·사제) 창과 목록 표시
  const { hasPermission } = useUserRole();
  const canViewDiagrams = hasPermission("view_diagrams");
  const [diagramCode, setDiagramCode] = useState<string | null>(null);
  const [familyCode, setFamilyCode] = useState<string | null>(null);

  // 빼놓은 부품(아직 안 쓴 것) 수량 — 재고 숫자 옆 「빼놓음 N」
  const { data: holds = [] } = usePartHolds("held");
  const heldQty = heldQtyByCode(holds, branch);

  // ② 검색 시에만 서버에서 데이터 가져옴 (최대 50개)
  const { data: searchResults, isLoading: searchLoading, isError: searchError, refetch: retrySearch } = useQuery({
    queryKey: ["inventory-search", branch, debouncedSearch],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory")
        .select("*")
        .eq("branch", branch)
        .or(inventorySearchFilter(debouncedSearch))
        .order("part_code")
        .limit(50);
      if (error) throw error;
      return data as InventoryItem[];
    },
    enabled: hasSearch && mode === "text" && !locPending, // 검색어 2자 이상, 위치로 찾는 중이 아닐 때만
    staleTime: 1000 * 30, // 30초 캐시
  });

  // ③ 검색 결과 부품들의 팁 개수 (부품코드 기준, 지점 공통)
  const partCodes = (searchResults || []).map((i) => i.part_code);
  const { data: codeFlags } = usePartCodeFlags(partCodes);
  const { data: tipCounts = {} } = useQuery({
    queryKey: ["part-tip-counts", partCodes],
    enabled: hasSearch && partCodes.length > 0,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("part_tips")
        .select("part_code")
        .in("part_code", partCodes);
      if (error) throw error;
      const counts: Record<string, number> = {};
      (data as { part_code: string }[]).forEach((t) => {
        counts[t.part_code] = (counts[t.part_code] || 0) + 1;
      });
      return counts;
    },
    staleTime: 1000 * 60,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("inventory").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, id) => {
      const refresh = () => {
        qc.invalidateQueries({ queryKey: ["inventory-stats"] });
        qc.invalidateQueries({ queryKey: ["inventory-search"] });
      };
      refresh();
      toastDeleted("재고 품목을 지웠어요", "inventory", id, refresh);
      setDeleteId(null);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const downloadTemplate = () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ["부품코드", "부품명", "수량", "매입가", "매출가", "위치(메인)", "위치(서브)"],
      ["22217-160000", "엔진오일 필터", 10, 8500, 12000, "부품창고", "A-1-3"],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "재고");
    XLSX.writeFile(wb, `재고_템플릿_${branch}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* 지점 선택 + 액션 버튼 */}
      <div className="flex items-center justify-between gap-2">
        <Segmented
          label="지점"
          value={branch}
          onChange={(b) => setBranch(b)}
          options={[{ value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }]}
        />
        <div className="flex gap-2">
          <Button variant="outline" className="h-11 rounded-xl bg-card hidden md:inline-flex" onClick={() => setBulkOpen(true)}>
            <FileSpreadsheet className="h-4 w-4 mr-1" /> 엑셀 등록
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="h-11 w-11 p-0 rounded-xl bg-card md:hidden" aria-label="더 보기">
                <MoreHorizontal className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setBulkOpen(true)}><FileSpreadsheet className="h-4 w-4 mr-2" /> 엑셀 등록</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button className="h-11 rounded-xl px-4 sm:px-5" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> 재고 등록
          </Button>
        </div>
      </div>

      <div ref={searchBox} className="scroll-mt-[calc(var(--sat,0px)+4.5rem)]">
        <SearchField value={search} onChange={(v) => { setJump(null); setSearch(v); }} placeholder="품번·부품명·위치 (예: Q1-4)" />
      </div>

      {search === debouncedSearch && locHit && hasSearch && !locQuery?.explicit && (
        <Segmented label="찾는 방법" value={mode} onChange={(m) => setPicked({ text: debouncedSearch, mode: m })}
          options={[{ value: "loc", label: "위치" }, { value: "text", label: "품번·부품명" }]} />
      )}
      {search === debouncedSearch && locQuery && !locHit && (otherHit ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/5 px-3 py-2.5 text-sm">
          <span className="flex items-center gap-1.5"><MapPin className="h-4 w-4 shrink-0 text-primary" />{debouncedSearch.trim().toUpperCase()} 위치는 {otherBranch} 창고에 있어요.</span>
          <Button size="sm" className="h-9" onClick={() => setBranch(otherBranch)}>{otherBranch}에서 보기</Button>
        </div>
      ) : column && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2.5 text-sm">
          <span>{branch} {column.col}열에 그 번호는 없어요.{bayRange(column) && ` 적힌 번호는 ${bayRange(column)}이에요.`}</span>
          <Button size="sm" variant="outline" className="h-9" onClick={() => goTo(columnQuery(column.col))}>{column.col}열 보기</Button>
        </div>
      ))}

      {search !== debouncedSearch ? (
        <p role="status" className="text-sm text-muted-foreground">검색 중…</p>
      ) : locPending ? (
        <div className="space-y-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}</div>
      ) : mode === "loc" && locHit ? (
        <LocationBoard branch={branch} hit={locHit} onSearch={goTo} held={heldQty}
          onEdit={setEditItem} onFamily={setFamilyCode} onDiagram={canViewDiagrams ? setDiagramCode : undefined} onTips={setTipsItem} />
      ) : !hasSearch ? (
        <div className="space-y-6">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">{branch} 재고 현황</h2>
          {statsError ? (
            <p role="alert" className="text-sm">재고 현황을 불러오지 못했어요. <Button variant="outline" onClick={() => void retryStats()}>다시 시도</Button></p>
          ) : (
            <dl className="grid grid-cols-3 divide-x rounded-2xl border bg-card py-4 text-center">
              {([
                ["총 품목", stats?.totalItems, "종"],
                ["총 수량", stats?.totalQty, "개"],
                ["재고 부족", stats?.lowStockCount, "건"],
              ] as const).map(([label, value, unit]) => (
                <div key={label} className="px-1">
                  <dt className="text-[13px] text-muted-foreground">{label}</dt>
                  <dd className={`mt-1 text-lg font-bold tabular-nums sm:text-2xl [overflow-wrap:anywhere] ${unit === "건" && value ? "text-destructive" : ""}`}>
                    {statsLoading ? <Skeleton className="mx-auto h-7 w-16" /> : <>{value?.toLocaleString("ko-KR")}<span className="ml-1 text-xs">{unit}</span></>}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <p className="text-sm text-muted-foreground">{search.trim() ? "두 글자 이상 입력해 주세요." : "품번 뒷자리, 영문 부품명, 설계변경코드로도 찾을 수 있어요."}</p>
        </section>
        {index && !search.trim() && <LocationColumns index={index} onSearch={goTo} />}
        </div>
      ) : searchError ? (
        <p role="alert" className="text-sm">부품을 불러오지 못했어요. <Button variant="outline" onClick={() => void retrySearch()}>다시 시도</Button></p>
      ) : searchLoading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}
        </div>
      ) : !searchResults || searchResults.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <p className="text-sm [overflow-wrap:anywhere]">{branch}에서 「{debouncedSearch}」에 맞는 부품을 찾지 못했어요.</p>
          </CardContent>
        </Card>
      ) : (
        <>
        <p role="status" className="text-sm font-semibold">
          {branch} 검색 결과 {searchResults.length}건{searchResults.length === 50 && " (최대 50건 표시)"}
        </p>
        <div className="grid gap-3 md:grid-cols-2 lg:hidden">
          {searchResults.map((item) => {
            const isLow = (item.quantity ?? 0) < (item.min_stock ?? 1);
            const loc = [item.location_main, item.location_sub].filter(Boolean);
            return (
              <Card key={item.id} className={isLow ? "border-destructive/40" : ""}>
                <CardContent className="p-4 space-y-3 [overflow-wrap:anywhere]">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-sm font-semibold">{item.part_code} <CodeFlags code={item.part_code} flags={codeFlags} /></p>
                      <p className="mt-1 text-base font-bold leading-snug">{item.part_name}</p>
                      {item.alt_part_code && <p className="text-xs text-muted-foreground">설계변경코드 {item.alt_part_code}</p>}
                      {item.part_name_en && item.part_name_en !== item.part_name && <p className="text-xs text-muted-foreground leading-snug">{item.part_name_en}</p>}
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-xl font-bold tabular-nums leading-none ${isLow ? "text-destructive" : ""}`}>{item.quantity ?? 0}<span className="text-xs font-normal text-muted-foreground ml-0.5">개</span></p>
                      {heldQty.get(item.part_code) ? <span className="mt-1 inline-block rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap">빼놓음 {heldQty.get(item.part_code)}</span> : null}
                      <p className="mt-1 text-xs text-muted-foreground">{isLow && <strong className="text-destructive">부족 · </strong>}적정 {item.min_stock ?? 1}개</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className={`flex min-w-0 items-center gap-1 rounded-lg px-2.5 py-2 text-sm font-semibold ${loc.length ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
                      <MapPin className="h-4 w-4 shrink-0" />
                      <span>{loc.join(" · ") || "위치 미지정"}</span>
                    </div>
                    <p className="ml-auto text-xs text-muted-foreground">매출가 <strong className="text-sm text-foreground tabular-nums">{item.sales_price == null ? "미등록" : item.sales_price.toLocaleString("ko-KR") + "원"}</strong></p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 border-t pt-2">
                    <Button variant="ghost" className="h-10 gap-1 px-2 text-[13px]" onClick={() => setFamilyCode(item.part_code)}>
                      <GitBranch />관련 품번
                    </Button>
                    {canViewDiagrams && <Button variant="ghost" className="h-10 gap-1 px-2 text-[13px]" onClick={() => setDiagramCode(item.part_code)}>
                      <MapIcon />도면
                    </Button>}
                    <Button variant="ghost" className="h-10 gap-1 px-2 text-[13px]" onClick={() => setTipsItem(item)}>
                      <Lightbulb className={tipCounts[item.part_code] ? "text-amber-600 dark:text-amber-400" : ""} />팁·사진 {tipCounts[item.part_code] || ""}
                    </Button>
                    <Button variant="ghost" size="icon" className="ml-auto h-10 w-9" onClick={() => setEditItem(item)} aria-label="수정">
                      <Pencil />
                    </Button>
                    <Button variant="ghost" size="icon" className="hidden h-10 w-9 sm:inline-flex" onClick={() => setDeleteId(item.id)} aria-label="삭제">
                      <Trash2 />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
        <Card className="overflow-hidden hidden lg:block">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-left p-3 pl-5 font-medium text-muted-foreground text-xs">부품코드</th>
                  <th className="text-left p-3 font-medium text-muted-foreground text-xs">부품명</th>
                  <th className="text-right p-3 whitespace-nowrap font-medium text-muted-foreground text-xs">수량</th>
                  <th className="text-right p-3 whitespace-nowrap font-medium text-muted-foreground text-xs hidden sm:table-cell">적정재고</th>
                  <th className="text-right p-3 whitespace-nowrap font-medium text-muted-foreground text-xs hidden sm:table-cell">매출가</th>
                  <th className="text-left p-3 font-medium text-muted-foreground text-xs">위치</th>
                  <th className="w-20"></th>
                </tr>
              </thead>
              <tbody>
                {searchResults.map((item) => {
                  const isLow = (item.quantity ?? 0) < (item.min_stock ?? 1);
                  return (
                    <tr
                      key={item.id}
                      className={`border-b border-border/60 last:border-0 transition-colors ${isLow ? "bg-destructive/5 hover:bg-destructive/10" : "hover:bg-foreground/[0.03]"}`}
                    >
                      <td className="min-w-40 p-3 pl-5 text-xs [overflow-wrap:anywhere]">
                        <p className="font-mono text-[13px] font-semibold">{item.part_code}</p>
                        <CodeFlags code={item.part_code} flags={codeFlags} />
                        {item.alt_part_code && <p className="mt-1 text-muted-foreground">설계변경코드 {item.alt_part_code}</p>}
                      </td>
                      <td className="min-w-28 p-3 font-medium [overflow-wrap:anywhere]">
                        {item.part_name}
                        {isLow && <span className="ml-1 whitespace-nowrap rounded-full bg-destructive/10 px-1.5 py-0.5 text-[11px] font-semibold text-destructive">부족</span>}
                        {item.part_name_en && <p className="text-xs text-muted-foreground">{item.part_name_en}</p>}
                      </td>
                      <td className={`p-3 text-right font-bold tabular-nums ${isLow ? "text-destructive" : ""}`}>
                        {item.quantity ?? 0}
                        {heldQty.get(item.part_code) ? <span className="block">{heldQty.get(item.part_code) ? <span className="inline-block rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap">빼놓음 {heldQty.get(item.part_code)}</span> : null}</span> : null}
                      </td>
                      <td className="p-3 text-right text-muted-foreground hidden sm:table-cell">
                        {item.min_stock ?? 1}
                      </td>
                      <td className="p-3 text-right font-semibold whitespace-nowrap tabular-nums">
                        {item.sales_price == null ? "미등록" : item.sales_price.toLocaleString("ko-KR") + "원"}
                      </td>
                      <td className="p-3 min-w-36 [overflow-wrap:anywhere]">
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary text-xs font-semibold px-2.5 py-1">
                        {[item.location_main, item.location_sub].filter(Boolean).join(" / ") || "위치 없음"}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setFamilyCode(item.part_code)} title="관련 품번 (설계 변경·YNK·사제)">
                            <GitBranch className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                          {canViewDiagrams && <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setDiagramCode(item.part_code)} title="도면 찾기">
                            <MapIcon className="text-muted-foreground" />
                          </Button>}
                          <Button variant="ghost" size="icon" className="h-8 w-8 relative" onClick={() => setTipsItem(item)} title="부품 팁·사진">
                            <Lightbulb className={`h-3.5 w-3.5 ${tipCounts[item.part_code] ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`} />
                            {!!tipCounts[item.part_code] && (
                              <span className="absolute -top-0.5 -right-0.5 text-[9px] bg-amber-400/20 text-amber-600 dark:text-amber-400 rounded-full px-1 leading-3">
                                {tipCounts[item.part_code]}
                              </span>
                            )}
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" title="수정" onClick={() => setEditItem(item)}>
                            <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" title="삭제" onClick={() => setDeleteId(item.id)}>
                            <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        </>
      )}

      {canViewDiagrams && diagramCode && <InventoryDiagrams code={diagramCode} onClose={() => setDiagramCode(null)} />}
      <PartFamilyDialog code={familyCode} onClose={() => setFamilyCode(null)} />
      <AddInventoryDialog open={addOpen} onOpenChange={setAddOpen} branch={branch} />
      {editItem && (
        <EditInventoryDialog item={editItem} onOpenChange={(v) => !v && setEditItem(null)} />
      )}
      <BulkInventoryDialog open={bulkOpen} onOpenChange={setBulkOpen} branch={branch} onDownloadTemplate={downloadTemplate} />
      {tipsItem && (
        <PartTipsDialog
          partCode={tipsItem.part_code}
          partName={tipsItem.part_name}
          open={!!tipsItem}
          onOpenChange={(v) => !v && setTipsItem(null)}
        />
      )}

      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>재고 삭제</AlertDialogTitle>
            <AlertDialogDescription>이 재고 항목을 삭제하시겠습니까?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteId && deleteMutation.mutate(deleteId)}>삭제</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AddInventoryDialog({ open, onOpenChange, branch }: { open: boolean; onOpenChange: (v: boolean) => void; branch: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const emptyForm = {
    part_code: "", part_name: "", part_name_en: "", quantity: "0", min_stock: "1",
    purchase_price: "", sales_price: "", location_main: "", location_sub: "",
  };
  const [form, setForm] = useState(emptyForm);
  const [origin, setOrigin] = useState<PartOrigin>("yanmar");
  // 사용자가 매출가를 직접 고치면 자동 입력이 덮어쓰지 않음
  const [priceTouched, setPriceTouched] = useState(false);
  // 자동으로 채운 값 기억 → 부품코드를 바꾸면 자동 값만 지움(직접 쓴 값은 유지)
  const [autoFilled, setAutoFilled] = useState({ part_name: "", part_name_en: "", sales_price: "" });
  const clearAutoFilled = (f: typeof emptyForm) => ({
    ...f,
    part_name: f.part_name === autoFilled.part_name ? "" : f.part_name,
    part_name_en: f.part_name_en === autoFilled.part_name_en ? "" : f.part_name_en,
    sales_price: f.sales_price === autoFilled.sales_price ? "" : f.sales_price,
  });

  const code = useDebounce(normalizePartCode(form.part_code), 400);

  const { data: lookup, isFetching: lookingUp } = useQuery({
    queryKey: ["part-price-lookup", code, branch],
    enabled: open && code.length >= 4,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const [supplyRes, invRes] = await Promise.all([
        supabase.from("yanmar_supply_prices").select("part_name, supply_price, effective_date").eq("part_code", code).maybeSingle(),
        supabase.from("inventory").select("branch, part_name, part_name_en, sales_price").eq("part_code", code).limit(5),
      ]);
      if (supplyRes.error) throw supplyRes.error;
      if (invRes.error) throw invRes.error;
      const existing = (invRes.data ?? []).find((r) => r.sales_price != null) ?? (invRes.data ?? [])[0] ?? null;
      const sameBranch = (invRes.data ?? []).some((r) => r.branch === branch);
      return { supply: supplyRes.data, existing, sameBranch };
    },
  });

  const supplyPrice = lookup?.supply?.supply_price ?? null;
  const calcPrice = yanmarSalesPrice(supplyPrice);
  // 다른 지점에 이미 있는 부품이면 그 매출가 우선(두 지점 매출가는 항상 같게 유지됨)
  const autoPrice = lookup?.existing?.sales_price ?? calcPrice;

  useEffect(() => {
    if (!lookup || origin !== "yanmar") return;
    setForm((f) => {
      const next = {
        ...f,
        sales_price: !priceTouched && autoPrice != null ? String(autoPrice) : f.sales_price,
        part_name: f.part_name || lookup.existing?.part_name || lookup.supply?.part_name || "",
        part_name_en: f.part_name_en || lookup.existing?.part_name_en || lookup.supply?.part_name || "",
      };
      setAutoFilled({
        part_name: next.part_name !== f.part_name ? next.part_name : autoFilled.part_name,
        part_name_en: next.part_name_en !== f.part_name_en ? next.part_name_en : autoFilled.part_name_en,
        sales_price: next.sales_price !== f.sales_price ? next.sales_price : autoFilled.sales_price,
      });
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookup, origin]);

  const reset = () => { setForm(emptyForm); setOrigin("yanmar"); setPriceTouched(false); setAutoFilled({ part_name: "", part_name_en: "", sales_price: "" }); };
  const chooseOrigin = (value: PartOrigin) => {
    setOrigin(value);
    if (value === "other") setForm((f) => clearAutoFilled(f));
  };

  const missing = missingPriceFields(origin, form.purchase_price, form.sales_price);

  const mutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("inventory").insert({
        branch,
        part_code: form.part_code.trim(),
        part_name: form.part_name,
        part_name_en: form.part_name_en.trim() || null,
        quantity: parseInt(form.quantity) || 0,
        min_stock: parseInt(form.min_stock) || 1,
        purchase_price: form.purchase_price ? parseInt(form.purchase_price) : null,
        sales_price: form.sales_price ? parseInt(form.sales_price) : null,
        location_main: form.location_main || null,
        location_sub: form.location_sub || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-stats"] });
      qc.invalidateQueries({ queryKey: ["inventory-search"] });
      toast({ title: "재고가 등록되었습니다." });
      onOpenChange(false);
      reset();
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const codeReady = code.length >= 4 && code === normalizePartCode(form.part_code);
  let priceHint: React.ReactNode = null;
  if (origin === "yanmar" && codeReady) {
    if (lookingUp) priceHint = "얀마 공급가 찾는 중…";
    else if (lookup?.existing?.sales_price != null)
      priceHint = `${lookup.existing.branch}에 이미 있는 부품이라 같은 매출가를 넣었어요.`;
    else if (calcPrice != null && lookup?.supply)
      priceHint = `얀마 공급가 ${supplyPrice!.toLocaleString()}원(부가세 별도, ${lookup.supply.effective_date} 기준) × 1.1 × 1.35`;
    else if (lookup && !lookup.supply)
      priceHint = "얀마 공급가 표에 없는 번호예요. 타사 부품이면 위에서 「타사 부품」을 골라 주세요.";
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>재고 등록 ({branch})</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="부품 종류">
            {([["yanmar", "얀마 부품"], ["other", "타사 부품"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={origin === value}
                onClick={() => chooseOrigin(value)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${origin === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div>
            <Label>부품코드 *</Label>
            <Input value={form.part_code} onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...clearAutoFilled(f), part_code: v })); setPriceTouched(false); }} placeholder="22217-160000" />
          </div>
          <div>
            <Label>부품명(한글) *</Label>
            <Input value={form.part_name} onChange={(e) => setForm((f) => ({ ...f, part_name: e.target.value }))} placeholder="엔진오일 필터" />
          </div>
          <div>
            <Label>부품명(영문)</Label>
            <Input value={form.part_name_en} onChange={(e) => setForm((f) => ({ ...f, part_name_en: e.target.value }))} placeholder="OIL FILTER" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>수량</Label>
              <Input type="number" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} />
            </div>
            <div>
              <Label>적정재고량</Label>
              <Input type="number" value={form.min_stock} onChange={(e) => setForm((f) => ({ ...f, min_stock: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>매입가{origin === "other" ? " *" : ""}</Label>
              <Input type="number" value={form.purchase_price} onChange={(e) => setForm((f) => ({ ...f, purchase_price: e.target.value }))} />
            </div>
            <div>
              <Label>매출가{origin === "other" ? " *" : " (자동, 수정 가능)"}</Label>
              <Input type="number" value={form.sales_price} onChange={(e) => { setForm((f) => ({ ...f, sales_price: e.target.value })); setPriceTouched(true); }} />
            </div>
          </div>
          {codeReady && lookup?.sameBranch && (
            <p className="text-xs text-destructive -mt-1">이미 {branch}에 등록된 부품이에요. 목록에서 찾아 수량을 고쳐 주세요.</p>
          )}
          {priceHint && <p className="text-xs text-muted-foreground -mt-1">{priceHint}</p>}
          {origin === "other" && <p className="text-xs text-muted-foreground -mt-1">타사 부품은 매입가와 매출가를 직접 적어 주세요(부가세 포함).</p>}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>위치(메인)</Label>
              <Input value={form.location_main} onChange={(e) => setForm((f) => ({ ...f, location_main: e.target.value }))} placeholder="부품창고" />
            </div>
            <div>
              <Label>위치(서브)</Label>
              <Input value={form.location_sub} onChange={(e) => setForm((f) => ({ ...f, location_sub: e.target.value }))} placeholder="A-1-3" />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { onOpenChange(false); reset(); }}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={!(form.part_code && form.part_name) || missing.length > 0 || (codeReady && !!lookup?.sameBranch) || mutation.isPending}>
            {mutation.isPending ? "등록 중..." : "등록"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 수량을 손으로 바꾸는 까닭. 「입고」「부품 판매」로 시작하면 DB 가 입고·판매로 세므로(_inv_kind) 그렇게 적지 않는다 */
const OTHER_WHY = "다른 까닭";
const QTY_WHY = ["세어 보니 달라요", "잘못 적은 것 바로잡기", "깨짐·잃어버림", "우리가 씀", OTHER_WHY];

function EditInventoryDialog({ item, onOpenChange }: { item: InventoryItem; onOpenChange: (v: boolean) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState({
    part_name: item.part_name ?? "",
    part_name_en: item.part_name_en ?? "",
    quantity: String(item.quantity ?? 0),
    min_stock: String(item.min_stock ?? 1),
    purchase_price: String(item.purchase_price ?? ""),
    sales_price: String(item.sales_price ?? ""),
    location_main: item.location_main ?? "",
    location_sub: item.location_sub ?? "",
  });

  const saveKey = useEditKey();
  const seen = item.quantity ?? 0;
  const qty = parseInt(form.quantity) || 0;
  const qtyChanged = qty !== seen;
  const [why, setWhy] = useState("");
  const [whyText, setWhyText] = useState("");
  const reason = why === OTHER_WHY ? whyText.trim() : why;

  const mutation = useMutation({
    mutationFn: async () => {
      const { error } = await (supabase as any).from("inventory").update({
        part_name: form.part_name.trim() || item.part_name,
        part_name_en: form.part_name_en.trim() || null,
        min_stock: parseInt(form.min_stock) || 1,
        purchase_price: form.purchase_price ? parseInt(form.purchase_price) : null,
        sales_price: form.sales_price ? parseInt(form.sales_price) : null,
        location_main: form.location_main || null,
        location_sub: form.location_sub || null,
      }).eq("id", item.id);
      if (error) throw error;
      // 수량은 바꿨을 때만, 까닭과 같이 (0156). 창을 연 사이 팔린 것을 옛 숫자로 덮어쓰지 않는다
      if (qtyChanged) {
        const body = { id: item.id, seen, quantity: qty, reason };
        await callRpc("adjust_stock", { p: { client_key: saveKey(body), ...body } });
        saveKey.done();
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory_adjustments"] });
      qc.invalidateQueries({ queryKey: ["audit-row", "inventory", item.id] });
      qc.invalidateQueries({ queryKey: ["inventory-stats"] });
      qc.invalidateQueries({ queryKey: ["inventory-search"] });
      toast({ title: "재고가 수정되었습니다." });
      onOpenChange(false);
    },
    onError: (e) => {
      qc.invalidateQueries({ queryKey: ["inventory-stats"] });
      qc.invalidateQueries({ queryKey: ["inventory-search"] });
      toast({ title: saveErrorTitle(e, "수량을 고치지 못했어요"), description: saveErrorText(e), variant: "destructive" });
    },
  });

  return (
    <Dialog open={true} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>재고 수정</DialogTitle>
          <p className="text-sm text-muted-foreground font-mono">{item.part_code} — {item.part_name}</p>
        </DialogHeader>
        <div className="min-w-0 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>부품명(한글)</Label>
              <Input value={form.part_name} onChange={(e) => setForm((f) => ({ ...f, part_name: e.target.value }))} />
            </div>
            <div>
              <Label>부품명(영문)</Label>
              <Input value={form.part_name_en} onChange={(e) => setForm((f) => ({ ...f, part_name_en: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>수량</Label>
              <Input type="number" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} />
            </div>
            <div>
              <Label>적정재고량</Label>
              <Input type="number" value={form.min_stock} onChange={(e) => setForm((f) => ({ ...f, min_stock: e.target.value }))} />
            </div>
          </div>
          {qtyChanged && (
            <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
              <p className="text-sm font-semibold">{seen}개 → {qty}개, 왜 바꾸나요?</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="수량을 바꾸는 까닭">
                {QTY_WHY.map((w) => (
                  <button key={w} type="button" aria-pressed={why === w} onClick={() => setWhy(w)}
                    className={cn("min-h-10 rounded-full border px-3 text-[13px] font-medium", why === w ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{w}</button>
                ))}
              </div>
              {why === OTHER_WHY && <Input value={whyText} onChange={(e) => setWhyText(e.target.value)} placeholder="까닭을 짧게 적어 주세요" aria-label="까닭" maxLength={60} />}
              {qty < seen && <p className="text-xs text-muted-foreground">손님에게 팔았거나 수리에 썼으면 여기서 고치지 말고 「부품 판매」나 「수리이력」에 적어 주세요. 그래야 청구가 되고 재고도 저절로 빠져요.</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>매입가</Label>
              <Input type="number" value={form.purchase_price} onChange={(e) => setForm((f) => ({ ...f, purchase_price: e.target.value }))} />
              <p className="mt-1 text-[11px] text-muted-foreground">{form.purchase_price === String(item.purchase_price ?? "") ? priceBasisNote(item.purchase_price, (item as { price_basis?: string | null }).price_basis) : "손으로 고친 값은 부가세 기준을 모르는 것으로 적혀요"}</p>
            </div>
            <div>
              <Label>매출가</Label>
              <Input type="number" value={form.sales_price} onChange={(e) => setForm((f) => ({ ...f, sales_price: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>위치(메인)</Label>
              <Input value={form.location_main} onChange={(e) => setForm((f) => ({ ...f, location_main: e.target.value }))} />
            </div>
            <div>
              <Label>위치(서브)</Label>
              <Input value={form.location_sub} onChange={(e) => setForm((f) => ({ ...f, location_sub: e.target.value }))} />
            </div>
          </div>
          <ChangeHistory table="inventory" rowId={item.id} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={mutation.isPending || (qtyChanged && !reason)}>
            {mutation.isPending ? "수정 중..." : qtyChanged && !reason ? "까닭을 골라 주세요" : "수정"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BulkInventoryDialog({
  open, onOpenChange, branch, onDownloadTemplate,
}: { open: boolean; onOpenChange: (v: boolean) => void; branch: string; onDownloadTemplate: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [rows, setRows] = useState<any[]>([]);
  const [step, setStep] = useState<"upload" | "preview">("upload");

  const handleExcelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const wb = XLSX.read(evt.target?.result, { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, any>>(ws);
        const mapped = json.map((row) => {
          const raw = Object.values(row);
          return {
            part_code: String(raw[0] || ""),
            part_name: String(raw[1] || ""),
            quantity: parseInt(String(raw[2] || "0")) || 0,
            purchase_price: parseInt(String(raw[3] || "")) || null,
            sales_price: parseInt(String(raw[4] || "")) || null,
            location_main: String(raw[5] || "") || null,
            location_sub: String(raw[6] || "") || null,
          };
        });
        setRows(mapped);
        setStep("preview");
        toast({ title: `${mapped.length}건을 불러왔습니다.` });
      } catch {
        toast({ title: "엑셀 파일을 읽을 수 없습니다.", variant: "destructive" });
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = "";
  };

  const validRows = rows.filter((r) => r.part_code && r.part_name);

  const mutation = useMutation({
    mutationFn: async () => {
      const inserts = validRows.map((r) => ({ branch, ...r }));
      const { error } = await supabase.from("inventory").upsert(inserts, { onConflict: "branch,part_code" });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-stats"] });
      qc.invalidateQueries({ queryKey: ["inventory-search"] });
      toast({ title: `${validRows.length}건 등록 완료` });
      onOpenChange(false);
      setRows([]);
      setStep("upload");
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const handleClose = () => { onOpenChange(false); setRows([]); setStep("upload"); };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>재고 엑셀 일괄등록 ({branch})</DialogTitle>
          <p className="text-sm text-muted-foreground">동일한 부품코드는 자동으로 업데이트됩니다.</p>
        </DialogHeader>
        {step === "upload" ? (
          <div className="flex flex-col items-center gap-4 py-8">
            <Button variant="outline" onClick={onDownloadTemplate}>
              <Download className="h-4 w-4 mr-1" /> 엑셀 템플릿 다운로드
            </Button>
            <p className="text-xs text-muted-foreground">열 순서: 부품코드, 부품명, 수량, 매입가, 매출가, 위치(메인), 위치(서브)</p>
            <label className="cursor-pointer">
              <div className="border-2 border-dashed rounded-lg p-8 text-center hover:border-primary transition-colors">
                <FileSpreadsheet className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                <p className="text-sm font-medium">엑셀 파일 선택</p>
                <p className="text-xs text-muted-foreground">.xlsx, .xls, .csv</p>
              </div>
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleExcelUpload} />
            </label>
          </div>
        ) : (
          <>
            <ScrollArea className="flex-1 -mx-6 px-6">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/30">
                    <th className="text-left p-2 font-medium text-muted-foreground">부품코드</th>
                    <th className="text-left p-2 font-medium text-muted-foreground">부품명</th>
                    <th className="text-right p-2 font-medium text-muted-foreground">수량</th>
                    <th className="text-right p-2 font-medium text-muted-foreground">매입가</th>
                    <th className="text-right p-2 font-medium text-muted-foreground">매출가</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className={`border-b ${!r.part_code || !r.part_name ? "bg-destructive/10" : ""}`}>
                      <td className="p-2 font-mono text-xs">{r.part_code || <span className="text-destructive">누락</span>}</td>
                      <td className="p-2">{r.part_name || <span className="text-destructive">누락</span>}</td>
                      <td className="p-2 text-right">{r.quantity}</td>
                      <td className="p-2 text-right">{r.purchase_price?.toLocaleString() ?? "-"}</td>
                      <td className="p-2 text-right">{r.sales_price?.toLocaleString() ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollArea>
            <DialogFooter className="pt-4 border-t">
              <span className="text-sm text-muted-foreground mr-auto">유효: {validRows.length} / {rows.length}건</span>
              <Button variant="outline" onClick={() => setStep("upload")}>다시 선택</Button>
              <Button onClick={() => mutation.mutate()} disabled={validRows.length === 0 || mutation.isPending}>
                {mutation.isPending ? "등록 중..." : `${validRows.length}건 등록`}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
