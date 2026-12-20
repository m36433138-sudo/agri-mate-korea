import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { useListFilter } from "@/hooks/useListFilter";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useUserRole } from "@/hooks/useUserRole";
import { SellMachinePicker } from "@/components/machines/SellMachinePicker";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { MachineBadges } from "@/components/StatusBadge";
import { isOtherMachine } from "@/lib/otherMachine";
import { formatPrice, formatDate } from "@/lib/formatters";
import { Plus, Upload, Trash2, FileSpreadsheet, Zap, MoreHorizontal, Tractor, Recycle, HandCoins, Link2, AlertTriangle } from "lucide-react";
import { PageHeader, SearchField, ShowMore, Segmented } from "@/components/page/PageParts";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import * as XLSX from "xlsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { MachineWithCustomer } from "@/types/database";
import { validateMachineTypeClassification } from "@/lib/machineValidation";
import { fetchAllRows } from "@/lib/pagination";
import { planterAttachment } from "@/lib/attachments";
import { toastDeleted } from "@/components/trash/undoDelete";
import AddMachineDialog from "@/components/machines/AddMachineDialog";
import { kindOf, matchesKind, needsSerialCheck, type KindFilter } from "@/lib/machineKind";

const CLASSIFICATIONS = ["농업용트랙터", "콤바인", "이앙기", "기타"];

function MachineNumbers({ machine, hostName }: { machine: MachineWithCustomer; hostName?: string | null }) {
  const unknown = needsSerialCheck(machine);
  return (
    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
      {machine.manufacturer && <span>{machine.manufacturer}</span>}
      {unknown ? (
        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300"><AlertTriangle className="h-3 w-3" />제조번호 확인 필요</span>
      ) : (
        <span className="font-mono text-foreground/85">
          {machine.serial_number ? <><span className="sr-only">제조번호 </span>{machine.serial_number}</> : "제조번호 미등록"}
        </span>
      )}
      {machine.key_number && <span>키 <span className="font-mono">{machine.key_number}</span></span>}
      {hostName && <span className="inline-flex items-center gap-1"><Link2 className="h-3 w-3" />{hostName}에 달림</span>}
    </div>
  );
}

const SEARCH_FIELDS = ["model_name", "serial_number", "customers.name", "manufacturer", "key_number"];
const matchesSearch = (m: MachineWithCustomer, q: string) => {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return SEARCH_FIELDS.some((f) => {
    const v = f.split(".").reduce<unknown>((acc, k) => (acc as Record<string, unknown> | null | undefined)?.[k], m);
    return typeof v === "string" && v.toLowerCase().includes(s);
  });
};

export default function MachinesList() {
  const [typeTab, setTypeTab] = useState("전체");
  const [statusTab, setStatusTab] = useState("전체");
  // 구분: 처음엔 본기계만 (작업기는 「작업기」로), 제조번호 모르는 기계만 보기
  const [kindTab, setKindTab] = useState<KindFilter>("본기계");
  const [checkOnly, setCheckOnly] = useState(false);
  const [open, setOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [shown, setShown] = useState(100);
  const navigate = useNavigate();
  // 「기계 판매」: 재고 기계를 골라 바로 판매 처리 (홈 바로가기는 ?sell=1로 연다)
  const { isAdmin, hasPermission } = useUserRole();
  const canSell = isAdmin || hasPermission("add_machines") || hasPermission("edit_machines");
  const [params, setParams] = useSearchParams();
  const sellOpen = params.get("sell") === "1" && canSell;
  const setSellOpen = (v: boolean) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set("sell", "1"); else n.delete("sell"); return n; }, { replace: true });
  const { toast } = useToast();
  const qc = useQueryClient();

  useRealtimeSync("machines", [["machines"]]);

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("machines").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ["machines"] });
      toastDeleted("기계를 지웠어요", "machines", id, () => qc.invalidateQueries({ queryKey: ["machines"] }));
    },
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  const { data: machines, isLoading, isError, refetch } = useQuery({
    queryKey: ["machines"],
    queryFn: async () => {
      return fetchAllRows<MachineWithCustomer>(async (from, to) => {
        const { data, error } = await supabase
        .from("machines")
        .select("*, customers(name)")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to);
        return { data: data as MachineWithCustomer[] | null, error };
      });
    },
  });

  const KNOWN_TYPES = ["농업용트랙터", "콤바인", "이앙기"];
  const normalizeClassification = (c: any) => {
    const s = String(c ?? "").replace(/\s+/g, "");
    if (s === "트랙터" || s === "농업용트랙터") return "농업용트랙터";
    if (s === "콤바인") return "콤바인";
    if (s === "이앙기") return "이앙기";
    return "기타";
  };
  // 상태: 판매완료는 우리가 판 기계만, 타사기계(다른 곳에서 산 손님 기계)는 따로
  const typeFilteredData = useMemo(() => {
    const statusOk = (m: MachineWithCustomer) => {
      const other = isOtherMachine(m.machine_type);
      if (statusTab === "타사기계") return other;
      if (statusTab === "판매완료") return m.status === "판매완료" && !other;
      if (statusTab === "재고중") return m.status === "재고중";
      return true;
    };
    const typeOk = (m: MachineWithCustomer) => kindTab === "작업기" || typeTab === "전체" || normalizeClassification((m as any).classification) === typeTab;
    return machines?.filter((m) => matchesKind(m, kindTab) && typeOk(m) && statusOk(m) && (!checkOnly || needsSerialCheck(m)));
  }, [machines, typeTab, statusTab, kindTab, checkOnly]);
  const kindCount = (k: KindFilter) => machines?.filter((m) => matchesKind(m, k)).length ?? 0;
  const checkCount = machines?.filter((m) => matchesKind(m, kindTab) && needsSerialCheck(m)).length ?? 0;
  // 작업기가 달린 기계 이름 (목록에 다 있으니 바로 찾는다)
  const hostNames = useMemo(() => new Map((machines ?? []).map((m) => [m.id, m.model_name])), [machines]);
  const otherCount = machines?.filter((m) => isOtherMachine(m.machine_type)).length ?? 0;

  const { search, setSearch, filtered } = useListFilter<MachineWithCustomer>({
    data: typeFilteredData,
    searchFields: SEARCH_FIELDS,
  });
  useEffect(() => setShown(100), [search, typeTab, statusTab, kindTab, checkOnly]);
  // 찾는 기계가 다른 구분(작업기/본기계)에 있으면 알려 준다
  const otherKind: KindFilter | null = kindTab === "본기계" ? "작업기" : kindTab === "작업기" ? "본기계" : null;
  const otherKindHits = search.trim() && otherKind ? (machines ?? []).filter((m) => matchesKind(m, otherKind) && matchesSearch(m, search)).length : 0;

  const classLabel = (c: any) => (c ? (c === "농업용트랙터" ? "트랙터" : c) : "");
  const inStockCount = machines?.filter((m) => m.status === "재고중").length ?? 0;
  const askDelete = (m: any) => { if (confirm("이 기계를 삭제하시겠습니까?")) deleteMutation.mutate(m.id); };
  const hasFilters = !!search || typeTab !== "전체" || statusTab !== "전체" || kindTab !== "본기계" || checkOnly;
  const clearFilters = () => {
    setSearch("");
    setTypeTab("전체");
    setStatusTab("전체");
    setKindTab("본기계");
    setCheckOnly(false);
  };
  const visible = (filtered ?? []).slice(0, shown);
  const RowMenu = ({ m }: { m: any }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-9 w-9 rounded-full text-muted-foreground" aria-label={`${m.model_name} ${m.serial_number ?? ""} 더 보기`} onClick={(e) => e.stopPropagation()}>
          <MoreHorizontal className="h-5 w-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem asChild><Link to={`/machines/${m.id}`}>상세 보기</Link></DropdownMenuItem>
        <DropdownMenuItem onSelect={() => askDelete(m)} className="text-destructive focus:text-destructive">
          <Trash2 className="h-4 w-4 mr-2" /> 삭제
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const Ecu = ({ m }: { m: any }) => m.ecu_mapped ? (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gradient-to-r from-blue-600 to-violet-600 text-white whitespace-nowrap">
      <Zap className="h-2.5 w-2.5" />ECU{m.ecu_hp ? ` ${m.ecu_hp}HP` : ""}
    </span>
  ) : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="기계관리"
        className="gap-3 sm:flex-wrap"
        sub={isError ? "조회 실패" : isLoading ? "불러오는 중…" :
          <>본기계 {kindCount("본기계").toLocaleString("ko-KR")}대 · 작업기 {kindCount("작업기").toLocaleString("ko-KR")}대 · 재고 {inStockCount.toLocaleString("ko-KR")}대{otherCount > 0 && ` · 타사기계 ${otherCount.toLocaleString("ko-KR")}대`}</>}
        actions={
          <>
            <Button asChild variant="outline" className="h-11 flex-1 rounded-xl bg-card px-2 sm:flex-none sm:px-4">
              <Link to="/used-machines"><Recycle className="h-4 w-4 mr-1.5" /> 중고기계</Link>
            </Button>
            {canSell && (
              <Button variant="outline" className="h-11 flex-1 rounded-xl bg-card px-2 sm:flex-none sm:px-4" onClick={() => setSellOpen(true)}>
                <HandCoins className="h-4 w-4 mr-1.5" /> 기계 판매
              </Button>
            )}
            <Button variant="outline" className="h-11 flex-1 rounded-xl bg-card px-2 sm:flex-none sm:px-4 hidden sm:inline-flex" onClick={() => setBulkOpen(true)}>
              <Upload className="h-4 w-4 mr-1.5" /> 일괄 등록
            </Button>
            <Button className="h-11 flex-1 rounded-xl px-2 sm:flex-none sm:px-5" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4 mr-1" /> 기계 등록
            </Button>
          </>
        }
      />
      {canSell && <SellMachinePicker open={sellOpen} onOpenChange={setSellOpen} />}

      <div role="search" aria-label="기계 검색" className="space-y-2">
        <SearchField value={search} onChange={setSearch} placeholder="모델·제조번호·키 번호·고객·제조사" />
        <div className="flex flex-wrap items-center gap-2 [&_button]:text-[13px] lg:[&_button]:text-sm">
          <Segmented
            label="구분"
            value={kindTab}
            onChange={(v) => setKindTab(v as KindFilter)}
            options={[
              { value: "본기계", label: "본기계" },
              { value: "작업기", label: "작업기" },
              { value: "전체", label: "모두" },
            ]}
          />
          {checkCount > 0 && (
            <button type="button" aria-pressed={checkOnly} onClick={() => setCheckOnly((v) => !v)}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 font-medium transition-colors ${checkOnly ? "border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-200" : "border-border/70 bg-card text-muted-foreground hover:text-foreground"}`}>
              <AlertTriangle className="h-3.5 w-3.5" />제조번호 확인 필요 {checkCount.toLocaleString("ko-KR")}
            </button>
          )}
        </div>
        <div className="grid gap-2 md:grid-cols-2 [&_button]:min-w-0 [&_button]:flex-1 [&_button]:px-1 [&_button]:text-[13px] lg:[&_button]:text-sm">
          {kindTab !== "작업기" && <Segmented
            label="기종"
            value={typeTab}
            onChange={setTypeTab}
            options={[
              { value: "전체", label: "전체 기종" },
              { value: "농업용트랙터", label: "트랙터" },
              { value: "콤바인", label: "콤바인" },
              { value: "이앙기", label: "이앙기" },
              { value: "기타", label: "기타" },
            ]}
          />}
          <Segmented
            label="상태"
            value={statusTab}
            onChange={setStatusTab}
            options={[
              { value: "전체", label: "전체 상태" },
              { value: "재고중", label: "재고중" },
              { value: "판매완료", label: "판매완료" },
              { value: "타사기계", label: "타사기계" },
            ]}
          />
        </div>
        {hasFilters && !isError && !isLoading && (
          <div className="flex items-center justify-between gap-2 px-1 text-sm">
            <span role="status" className="font-semibold">검색 결과 {filtered.length.toLocaleString("ko-KR")}대</span>
            <button type="button" onClick={clearFilters} className="min-h-10 px-2 font-medium text-primary hover:underline">전체 초기화</button>
          </div>
        )}
        {otherKind && otherKindHits > 0 && !isLoading && (
          <button type="button" onClick={() => setKindTab("전체")} className="w-full rounded-xl bg-primary/10 px-3 py-2 text-left text-sm text-primary">
            「{search.trim()}」 {otherKind} {otherKindHits.toLocaleString("ko-KR")}대도 있어요 · 모두 보기
          </button>
        )}
      </div>

      {isError ? (
        <div role="alert" className="rounded-3xl bg-card p-6 text-center text-sm">
          기계 목록을 불러오지 못했어요.
          <Button variant="outline" className="ml-2" onClick={() => void refetch()}>다시 시도</Button>
        </div>
      ) : isLoading ? (
        <div className="space-y-2">{[1,2,3].map(i => <Skeleton key={i} className="h-16 w-full rounded-2xl" />)}</div>
      ) : filtered?.length === 0 ? (
        <div className="rounded-3xl border border-border/70 bg-card py-16 text-center text-muted-foreground text-sm">
          {hasFilters ? "조건에 맞는 기계가 없어요." : "등록된 기계가 없습니다. 새로운 기계를 등록하여 관리를 시작하세요."}
        </div>
      ) : (
        <>
          {/* PC: 표 */}
          <div className="hidden lg:block rounded-3xl border border-border/70 bg-card card-shadow overflow-hidden">
            <table className="w-full text-sm [overflow-wrap:anywhere]">
              <thead>
                <tr className="border-b text-[13px]">
                  <th className="text-left font-medium px-5 py-3">모델 · 제조번호</th>
                  <th className="text-left font-medium px-3 py-3">기종</th>
                  <th className="text-left font-medium px-3 py-3">구분 · 상태</th>
                  <th className="text-left font-medium px-3 py-3">고객</th>
                  <th className="text-left font-medium px-3 py-3">입고 · 판매</th>
                  <th className="text-right font-medium px-3 py-3">매입가</th>
                  <th className="px-3 py-3 w-[56px]"><span className="sr-only">메뉴</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((m) => (
                  <tr
                    key={m.id}
                    className="border-b border-border/60 last:border-0 hover:bg-foreground/[0.03] transition-colors cursor-pointer"
                    onClick={() => navigate(`/machines/${m.id}`)}
                  >
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link to={`/machines/${m.id}`} onClick={e => e.stopPropagation()} className="font-semibold hover:text-primary">{m.model_name}</Link>
                        <Ecu m={m} />
                      </div>
                      <MachineNumbers machine={m} hostName={m.mounted_on ? hostNames.get(m.mounted_on) ?? "다른 기계" : null} />
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">{classLabel(m.classification) || "-"}{kindTab === "전체" && <span className="block text-xs">{kindOf(m)}</span>}</td>
                    <td className="px-3 py-3"><div className="flex flex-wrap items-center gap-1.5"><MachineBadges type={m.machine_type} status={m.status} /></div></td>
                    <td className="px-3 py-3">
                      {m.customers?.name ? (
                        <Link to={`/customers/${m.customer_id}`} onClick={(e) => e.stopPropagation()} className="hover:text-primary">{m.customers.name}</Link>
                      ) : <span className="text-muted-foreground">-</span>}
                    </td>
                    <td className="px-3 py-3 text-muted-foreground whitespace-nowrap tabular-nums">
                      {formatDate(m.entry_date)}
                      {m.sale_date && !isOtherMachine(m.machine_type) && <span className="block text-xs">판매 {formatDate(m.sale_date)}</span>}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums font-semibold whitespace-nowrap">{m.purchase_price ? formatPrice(m.purchase_price) : ""}</td>
                    <td className="px-2 py-3" onClick={(e) => e.stopPropagation()}><RowMenu m={m} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 휴대폰 · 태블릿: 카드 */}
          <ul className="lg:hidden grid gap-2 md:grid-cols-2">
            {visible.map((m) => (
              <li key={m.id} className="relative min-w-0 rounded-2xl border border-border/70 bg-card transition-colors hover:border-primary/40">
                <Link to={`/machines/${m.id}`} className="block rounded-2xl p-4 active:bg-muted/50">
                  <div className="flex items-start gap-3 pr-9">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                      <Tractor className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="font-bold [overflow-wrap:anywhere]">{m.model_name}</p>
                        <Ecu m={m} />
                      </div>
                      <MachineNumbers machine={m} hostName={m.mounted_on ? hostNames.get(m.mounted_on) ?? "다른 기계" : null} />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <MachineBadges type={m.machine_type} status={m.status} />
                    {classLabel(m.classification) && <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{classLabel(m.classification)}</span>}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-border/60 pt-2 text-sm">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      <span className="font-medium [overflow-wrap:anywhere]">{m.customers?.name || "고객 없음"}</span>
                      {m.entry_date && <span className="text-xs text-muted-foreground">입고 {formatDate(m.entry_date)}</span>}
                    </div>
                    {m.purchase_price ? <span className="text-xs text-muted-foreground">매입가 <b className="text-sm text-foreground tabular-nums">{formatPrice(m.purchase_price)}</b></span> : null}
                  </div>
                </Link>
                <div className="absolute right-2 top-2"><RowMenu m={m} /></div>
              </li>
            ))}
          </ul>
          <ShowMore shown={shown} total={filtered?.length ?? 0} onMore={() => setShown((n) => n + 100)} />
        </>
      )}

      <AddMachineDialog open={open} onOpenChange={setOpen} />
      <BulkMachineDialog open={bulkOpen} onOpenChange={setBulkOpen} />
    </div>
  );
}

type BulkMachineRow = { model_name: string; serial_number: string; classification: string; machine_type: string; entry_date: string; purchase_price: string; notes: string; customer_name: string; customer_phone: string };

const formatExcelDate = (v: any): string => {
  if (!v) return "";
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
  }
  return String(v);
};

const normalizePhone = (v: string) => v.replace(/[^0-9]/g, "");

const emptyMachineRow = (): BulkMachineRow => ({ model_name: "", serial_number: "", classification: "농업용트랙터", machine_type: "새기계", entry_date: "", purchase_price: "", notes: "", customer_name: "", customer_phone: "" });

function BulkMachineDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [rows, setRows] = useState<BulkMachineRow[]>([emptyMachineRow(), emptyMachineRow(), emptyMachineRow()]);

  const updateRow = (i: number, field: keyof BulkMachineRow, value: string) => {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)));
  };
  const removeRow = (i: number) => setRows((prev) => prev.filter((_, idx) => idx !== i));
  const addRow = () => setRows((prev) => [...prev, emptyMachineRow()]);

  const handleExcelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const wb = XLSX.read(evt.target?.result, { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows2D = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 });
        const mapped: BulkMachineRow[] = rows2D.slice(1).map((row: any[]) => {
          return {
            model_name: String(row[0] || ""), serial_number: String(row[1] || ""),
            classification: String(row[2] || "농업용트랙터"),
            machine_type: String(row[3] || "새기계"), entry_date: formatExcelDate(row[4]),
            purchase_price: String(row[5] || "").replace(/[^0-9]/g, ""),
            notes: String(row[6] || ""),
            customer_name: String(row[7] || ""),
            customer_phone: String(row[8] || ""),
          };
        });
        setRows((prev) => [...prev.filter(r => r.model_name || r.serial_number), ...mapped]);
        toast({ title: `엑셀에서 ${mapped.length}행을 불러왔습니다.` });
      } catch {
        toast({ title: "엑셀 파일을 읽을 수 없습니다.", variant: "destructive" });
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = "";
  };

  const validRows = rows.filter((r) => r.model_name && r.serial_number && r.entry_date);

  const mutation = useMutation({
    mutationFn: async () => {
      // 0) Dedupe within batch + check existing serials in DB
      const serials = Array.from(new Set(validRows.map(r => r.serial_number.trim()).filter(Boolean)));
      const existingSerials = new Set<string>();
      // chunk to avoid URL limits
      for (let i = 0; i < serials.length; i += 200) {
        const chunk = serials.slice(i, i + 200);
        const { data, error } = await supabase.from("machines").select("serial_number").in("serial_number", chunk);
        if (error) throw error;
        (data || []).forEach((m: any) => existingSerials.add(m.serial_number));
      }
      const seen = new Set<string>();
      const dupInBatch: string[] = [];
      const dupInDb: string[] = [];
      const filteredRows = validRows.filter((r) => {
        const s = r.serial_number.trim();
        if (existingSerials.has(s)) { dupInDb.push(s); return false; }
        if (seen.has(s)) { dupInBatch.push(s); return false; }
        seen.add(s);
        return true;
      });

      // 1) Resolve/create customers by phone
      const phoneRows = filteredRows.filter(r => normalizePhone(r.customer_phone));
      const phones = Array.from(new Set(phoneRows.map(r => normalizePhone(r.customer_phone))));
      const phoneToId = new Map<string, string>();

      if (phones.length > 0) {
        const { data: existing, error: e1 } = await supabase
          .from("customers").select("id, phone").in("phone", phones);
        if (e1) throw e1;
        (existing || []).forEach((c: any) => phoneToId.set(normalizePhone(c.phone || ""), c.id));

        const toCreate = phoneRows
          .filter(r => !phoneToId.has(normalizePhone(r.customer_phone)))
          .reduce((acc: any[], r) => {
            const p = normalizePhone(r.customer_phone);
            if (acc.find(x => normalizePhone(x.phone) === p)) return acc;
            acc.push({ name: r.customer_name || "미상", phone: r.customer_phone });
            return acc;
          }, []);

        if (toCreate.length > 0) {
          const { data: created, error: e2 } = await supabase
            .from("customers").insert(toCreate).select("id, phone");
          if (e2) throw e2;
          (created || []).forEach((c: any) => phoneToId.set(normalizePhone(c.phone || ""), c.id));
        }
      }

      const inserts = filteredRows.map((r, idx) => {
        const check = validateMachineTypeClassification({ machine_type: r.machine_type, classification: r.classification });
        if (check.ok === false) throw new Error(`${idx + 1}행: ${check.message}`);
        const priceRaw = String(r.purchase_price).replace(/[^0-9]/g, "");
        const price = priceRaw ? parseInt(priceRaw, 10) : null;
        const phone = normalizePhone(r.customer_phone);
        const customer_id = phone ? phoneToId.get(phone) || null : null;
        return {
          model_name: r.model_name, serial_number: r.serial_number.trim(),
          classification: r.classification, machine_type: r.machine_type,
          entry_date: r.entry_date, purchase_price: price, notes: r.notes || null,
          customer_id,
          status: customer_id ? "판매완료" : "재고중",
        };
      });
      if (inserts.length > 0) {
        const { error } = await supabase.from("machines").insert(inserts as any);
        if (error) throw error;
      }
      return { inserted: inserts.length, dupInDb, dupInBatch };
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["machines"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      const skipped = res.dupInDb.length + res.dupInBatch.length;
      const skipMsg = skipped > 0
        ? ` (중복 제외 ${skipped}건${res.dupInDb.length ? ` · 기존 ${res.dupInDb.slice(0,3).join(", ")}${res.dupInDb.length>3?" 외":""}` : ""})`
        : "";
      toast({ title: `${res.inserted}대 등록 완료${skipMsg}` });
      if (res.inserted === 0) return;
      onOpenChange(false);
      setRows([emptyMachineRow(), emptyMachineRow(), emptyMachineRow()]);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>기계 일괄 등록</DialogTitle>
          <p className="text-sm text-muted-foreground">엑셀 열 순서: 모델명, 제조번호, 기종(트랙터/콤바인/이앙기), 구분(새기계/중고기계), 입고일, 매입가, 특이사항, 고객명, 고객전화번호<br />
            · 매입가는 선택 항목입니다. · 고객 전화번호가 있으면 기존 고객과 자동 연결되며, 없으면 새 고객으로 등록됩니다.</p>
        </DialogHeader>
        <div>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-sm font-medium text-primary hover:underline">
            <FileSpreadsheet className="h-4 w-4" /> 엑셀 파일 불러오기
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleExcelUpload} />
          </label>
        </div>
        <ScrollArea className="flex-1 -mx-6 px-6">
          <div className="space-y-3">
            {rows.map((row, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_100px_90px_115px_110px_1fr_120px_auto] gap-2 items-end">
                {i === 0 && (
                  <>
                    <Label className="text-xs">모델명 *</Label><Label className="text-xs">제조번호 *</Label>
                    <Label className="text-xs">기종 *</Label>
                    <Label className="text-xs">구분 *</Label><Label className="text-xs">입고일 *</Label>
                    <Label className="text-xs">매입가</Label>
                    <Label className="text-xs">고객명</Label>
                    <Label className="text-xs">고객전화</Label>
                    <div />
                  </>
                )}
                <Input value={row.model_name} onChange={(e) => updateRow(i, "model_name", e.target.value)} placeholder="모델명" className="h-9 text-sm" />
                <Input value={row.serial_number} onChange={(e) => updateRow(i, "serial_number", e.target.value)} placeholder="제조번호" className="h-9 text-sm" />
                <Select value={row.classification} onValueChange={(v) => updateRow(i, "classification", v)}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{CLASSIFICATIONS.map(c => <SelectItem key={c} value={c}>{c === "농업용트랙터" ? "트랙터" : c}</SelectItem>)}</SelectContent>
                </Select>
                <Select value={row.machine_type} onValueChange={(v) => updateRow(i, "machine_type", v)}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="새기계">새기계</SelectItem><SelectItem value="중고기계">중고</SelectItem><SelectItem value="타사기계">타사기계</SelectItem></SelectContent>
                </Select>
                <Input type="date" value={row.entry_date} onChange={(e) => updateRow(i, "entry_date", e.target.value)} className="h-9 text-sm" />
                <Input type="number" value={row.purchase_price} onChange={(e) => updateRow(i, "purchase_price", e.target.value)} placeholder="선택" className="h-9 text-sm" />
                <Input value={row.customer_name} onChange={(e) => updateRow(i, "customer_name", e.target.value)} placeholder="고객명" className="h-9 text-sm" />
                <Input value={row.customer_phone} onChange={(e) => updateRow(i, "customer_phone", e.target.value)} placeholder="010-0000-0000" className="h-9 text-sm" />
                <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => removeRow(i)} disabled={rows.length <= 1}>
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
            ))}
          </div>
          <Button variant="outline" size="sm" className="mt-3" onClick={addRow}><Plus className="h-3.5 w-3.5 mr-1" /> 행 추가</Button>
        </ScrollArea>
        <DialogFooter className="pt-4 border-t">
          <span className="text-sm text-muted-foreground mr-auto">유효: {validRows.length} / {rows.length}
            {validRows.some(r => planterAttachment(r.model_name)) && <span className="block text-xs text-amber-700 dark:text-amber-300">작업기(PS·TS 6D/8D)가 섞여 있어요 — 이앙기 상세 → 작업기에서 등록하는 게 맞아요</span>}
          </span>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={validRows.length === 0 || mutation.isPending}>
            {mutation.isPending ? "등록 중..." : `${validRows.length}대 일괄 등록`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 약제살포기(PS6D·PS8D)·묘매트살포기(TS6DH·TS8DH)는 기계가 아니라 이앙기 작업기 */
