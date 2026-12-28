import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { filterCustomers } from "@/lib/customerSearch";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Upload, Trash2, FileSpreadsheet, CloudDownload, Loader2, ChevronRight, UserMinus, Phone, MoreHorizontal, Sparkles } from "lucide-react";
import { PageHeader, SearchField, Segmented, ShowMore } from "@/components/page/PageParts";
import { FavoriteStar } from "@/components/customers/FavoriteStar";
import { useFavorites } from "@/lib/favorites";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import * as XLSX from "xlsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Customer } from "@/types/database";
import { useUserRole } from "@/hooks/useUserRole";
import { MjLedgerImportDialog } from "@/components/customers/MjLedgerImportDialog";
import { NameCleanupDialog } from "@/components/customers/NameCleanupDialog";
import { CustomerInfoFields, customerRowFrom, emptyCustomerForm, saveResident, useResidentAccess, type CustomerFormValue } from "@/components/customers/CustomerInfoFields";
import { toastDeleted } from "@/components/trash/undoDelete";

export default function CustomersList() {
  const [open, setOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [mjOpen, setMjOpen] = useState(false);
  const [familyOpen, setFamilyOpen] = useState(false);
  const { isAdmin, hasPermission } = useUserRole();
  const canEditCustomers = isAdmin || hasPermission("edit_customers");
  const [importing, setImporting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [cleanupConfirm, setCleanupConfirm] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  useRealtimeSync("customers", [["customers"]]);

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("customers").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      toastDeleted("고객을 지웠어요", "customers", id, () => qc.invalidateQueries({ queryKey: ["customers"] }));
      setDeleteTarget(null);
    },
    onError: (e: any) => { setDeleteTarget(null); toast({ title: "지우지 못했어요", description: e.message, variant: "destructive" }); },
  });

  // 불완전 고객 정리: 주소 없음 + 보유기계 0대
  const handleCleanup = async () => {
    setCleaning(true);
    try {
      // 보유기계가 있는 고객 ID 목록
      const { data: machineRows, error: me } = await supabase
        .from("machines")
        .select("customer_id")
        .not("customer_id", "is", null);
      if (me) throw new Error(me.message);
      const ownedIds = new Set((machineRows ?? []).map((r: any) => r.customer_id));

      // 드라이브 링크가 있는 고객 ID 목록 (FK 제약 방지)
      const { data: linkRows, error: le } = await supabase
        .from("customer_drive_links")
        .select("customer_id");
      if (le) throw new Error(le.message);
      const linkedIds = new Set((linkRows ?? []).map((r: any) => r.customer_id));

      // 조건: 주소 없음 + 기계 없음 + 드라이브 링크 없음
      const incomplete = (customers ?? []).filter(c => {
        const noAddress = !c.address || c.address.trim().length < 2;
        return noAddress && !ownedIds.has(c.id) && !linkedIds.has(c.id);
      });

      if (incomplete.length === 0) {
        toast({ title: "삭제할 고객이 없습니다.", description: "모든 고객이 유효합니다." });
        setCleanupConfirm(false);
        return;
      }

      // 한 명씩 삭제해서 FK 오류 시에도 나머지 진행
      let deleted = 0;
      let books = 0, other = 0; // 거래 기록이 있어 남긴 고객 (DB 가 막는다), 다른 자료가 이어져 남은 고객
      for (const c of incomplete) {
        const { error } = await supabase.from("customers").delete().eq("id", c.id);
        if (!error) deleted++;
        else if (error.hint === "customer_has_books") books++;
        else other++;
      }

      qc.invalidateQueries({ queryKey: ["customers"] });
      const kept = [books && `거래 기록이 있는 ${books}명`, other && `다른 자료가 이어진 ${other}명`].filter(Boolean).join(", ");
      toast({ title: deleted ? `불완전 고객 ${deleted}명을 지웠어요` : "지운 고객이 없어요", description: kept ? `${kept}은 그대로 뒀어요` : undefined });
    } catch (e: any) {
      toast({ title: "정리 실패", description: e.message, variant: "destructive" });
    } finally {
      setCleaning(false);
      setCleanupConfirm(false);
    }
  };

  const { data: customers, isLoading, isError, refetch } = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const all: Customer[] = [];
      const PAGE = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from("customers")
          .select("*")
          .order("name")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        all.push(...(data as Customer[]));
        if (data.length < PAGE) break;
        from += PAGE;
      }
      return all;
    },
  });

  // 이름·연락처(숫자만 쳐도)·주소, 띄어 쓴 낱말은 모두 맞아야 함 (src/lib/customerSearch.ts)
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => filterCustomers(customers, search), [customers, search]);

  const handleSheetImport = async () => {
    setImporting(true);
    try {
      const { data, error } = await supabase.functions.invoke("google-sheets", {
        body: { action: "importCustomersAndMachines" },
      });
      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["machines"] });
      toast({
        title: "구글시트 가져오기 완료",
        description: `고객 ${data.customers.inserted}명 추가 (${data.customers.skipped}명 기존), 기계 ${data.machines.inserted}대 추가 (${data.machines.skipped}대 기존)`,
      });
    } catch (e: any) {
      toast({ title: "가져오기 실패", description: e.message, variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  // 천 명이 넘어도 휴대폰에서 가볍게: 100명씩 그린다
  const [shown, setShown] = useState(100);
  // 나만의 고객: ☆ 로 고른 고객만 (메모 포함)
  const [mine, setMine] = useState<"all" | "mine">(() => { try { return localStorage.getItem("customers.view") === "mine" ? "mine" : "all"; } catch { return "all"; } });
  const { data: favs = [], isLoading: favLoading, isError: favError, refetch: retryFavorites } = useFavorites();
  const favSet = new Set(favs.map((f) => f.customer_id));
  const noteOf = new Map(favs.map((f) => [f.customer_id, f.note]));
  const list = mine === "mine" ? (filtered ?? []).filter((c) => favSet.has(c.id)) : filtered;
  useEffect(() => setShown(100), [search, mine]);
  useEffect(() => { try { localStorage.setItem("customers.view", mine); } catch { /* 무시 */ } }, [mine]);

  const loading = isLoading || (mine === "mine" && favLoading);
  const failed = isError || (mine === "mine" && favError);

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        className="flex-row flex-wrap items-center gap-2"
        title="고객관리"
        sub={<span role="status">
          {failed ? "조회 실패" : loading ? "불러오는 중…" :
            (search ? "검색 결과 " : mine === "mine" ? "내 고객 " : "전체 ") + list.length.toLocaleString("ko-KR") + "명"}
        </span>}
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-11 rounded-xl bg-card px-3 sm:px-4" disabled={importing || cleaning}>
                  {importing || cleaning ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <MoreHorizontal className="h-4 w-4 mr-1.5" />}
                  {importing ? "가져오는 중…" : cleaning ? "정리 중…" : "관리"}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => setBulkOpen(true)}><Upload className="h-4 w-4 mr-2" /> 일괄 등록 (엑셀)</DropdownMenuItem>
                {canEditCustomers && <DropdownMenuItem onSelect={handleSheetImport}><CloudDownload className="h-4 w-4 mr-2" /> 시트 가져오기</DropdownMenuItem>}
                {isAdmin && <DropdownMenuItem onSelect={() => setMjOpen(true)}><FileSpreadsheet className="h-4 w-4 mr-2" /> 천년경영 거래 원장 가져오기</DropdownMenuItem>}
                {canEditCustomers && <DropdownMenuItem onSelect={() => setFamilyOpen(true)} disabled={isLoading}><Sparkles className="h-4 w-4 mr-2" /> 이름·가족 정리</DropdownMenuItem>}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setCleanupConfirm(true)} disabled={isLoading} className="text-destructive focus:text-destructive">
                  <UserMinus className="h-4 w-4 mr-2" /> 불완전 고객 정리
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button className="h-11 rounded-xl px-3 sm:px-5" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4 mr-1" /> 고객 등록
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <div role="search" aria-label="고객 검색" className="w-full sm:max-w-xl sm:flex-1">
          <SearchField value={search} onChange={setSearch} placeholder="이름·연락처·주소로 찾기" />
        </div>
        <div className="[&_button]:flex-1 sm:shrink-0">
          <Segmented<"all" | "mine"> label="보기" value={mine} onChange={setMine} options={[
            { value: "all", label: "전체 고객" },
            { value: "mine", label: <>★ 내 고객{!favLoading && !favError && ` ${favs.length}`}</> },
          ]} />
        </div>
      </div>

      {/* 고객 목록 */}
      {failed ? (
        <div role="alert" className="rounded-3xl bg-card p-6 text-center text-sm">
          고객 목록을 불러오지 못했어요.
          <Button variant="outline" className="ml-2" onClick={() => void (isError ? refetch() : retryFavorites())}>다시 시도</Button>
        </div>
      ) : loading ? (
        <div className="space-y-2">{[1,2,3,4,5].map(i => <Skeleton key={i} className="h-16 w-full rounded-2xl" />)}</div>
      ) : list?.length === 0 ? (
        <div className="rounded-3xl border border-border/70 bg-card px-5 py-16 text-center text-muted-foreground text-sm [overflow-wrap:anywhere]">
          {mine === "mine" && !search ? "아직 내 고객이 없어요. 고객 옆 ☆ 를 누르면 여기 모여요." : search ? (mine === "mine" ? "내 고객에 검색 결과가 없어요. 전체 고객에서도 찾아보세요." : "검색 결과가 없어요. 이름·연락처·주소를 확인해 주세요.") : "등록된 고객이 없습니다."}
        </div>
      ) : (
        <>
          <div className="rounded-3xl border border-border/70 bg-card card-shadow overflow-hidden px-2 sm:px-3 grid lg:grid-cols-2 gap-x-4 divide-y divide-border/60 lg:divide-y-0">
            {list?.slice(0, shown).map((c) => (
              <div key={c.id} className="flex min-w-0 items-center gap-1 px-1 py-3 sm:gap-2 sm:px-2 hover:bg-foreground/[0.04] transition-colors group">
                <Link to={`/customers/${c.id}`} className="flex items-center gap-3 flex-1 min-w-0">
                  <div aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 font-bold text-primary">
                    {c.name.charAt(0)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-[15px] [overflow-wrap:anywhere]">{c.name}</p>
                      {c.grade && <CustomerGradeBadge grade={c.grade} />}
                    </div>
                    {c.phone && <p className="truncate text-[13px] tabular-nums text-muted-foreground">{c.phone}</p>}
                    {c.address && <p className="line-clamp-2 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{c.address}</p>}
                    {noteOf.get(c.id) && <p className="text-[12px] text-amber-700 dark:text-amber-300 truncate">★ {noteOf.get(c.id)}</p>}
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground/0 group-hover:text-muted-foreground/60 transition-colors shrink-0 hidden sm:block" />
                </Link>
                <FavoriteStar customerId={c.id} size="sm" className="h-10 w-10 shrink-0" />
                {c.phone && (
                  <a
                    href={`tel:${c.phone}`}
                    className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-primary bg-primary/10 hover:bg-primary/15 transition-colors"
                    aria-label={`${c.name}님께 전화`}
                    title="전화 걸기"
                  >
                    <Phone className="h-4 w-4" />
                  </a>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-xl text-muted-foreground" aria-label="더 보기">
                      <MoreHorizontal className="h-5 w-5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild><Link to={`/customers/${c.id}`}>상세 보기</Link></DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setDeleteTarget(c)} className="text-destructive focus:text-destructive">
                      <Trash2 className="h-4 w-4 mr-2" /> 삭제
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}
          </div>
          <ShowMore shown={shown} total={list?.length ?? 0} onMore={() => setShown((n) => n + 100)} />
        </>
      )}

      <AddCustomerDialog open={open} onOpenChange={setOpen} />
      <BulkCustomerDialog open={bulkOpen} onOpenChange={setBulkOpen} />

      {/* 삭제 확인 다이얼로그 */}
      <AlertDialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>고객을 삭제하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.name}님의 고객 정보를 지워요. 거래 원장·수리·미수 같은 기록이 있으면 지워지지 않아요. 같은 분이 두 번 등록됐으면 지우지 말고 고객 화면 ⋯ 「다른 고객과 합치기」를 써 주세요. 지운 고객은 휴지통에서 되살릴 수 있어요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "삭제 중..." : "삭제"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 불완전 고객 일괄 정리 확인 */}
      <AlertDialog open={cleanupConfirm} onOpenChange={v => { if (!v) setCleanupConfirm(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>불완전 고객을 삭제하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>
              주소가 없고 보유 기계도 없는 고객을 모두 지워요 (전화번호만 있는 고객도 지워져요).
              거래 기록이 있는 고객은 지우지 않고 남겨요. 지운 고객은 휴지통에서 되살릴 수 있어요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cleaning}>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleCleanup}
              disabled={cleaning}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {cleaning ? "정리 중..." : "정리하기"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {isAdmin && <MjLedgerImportDialog open={mjOpen} onOpenChange={setMjOpen} />}
      {canEditCustomers && familyOpen && (
        <NameCleanupDialog open={familyOpen} onOpenChange={setFamilyOpen} customers={customers ?? []}
          canBill={isAdmin || hasPermission("manage_receivables")} canMerge={isAdmin} />
      )}
    </div>
  );
}

const GRADE_CONFIG: Record<string, { label: string; style: string }> = {
  VVIP:   { label: "VVIP",   style: "bg-gradient-to-r from-violet-600 to-purple-500 text-white shadow-sm shadow-violet-200" },
  VIP:    { label: "VIP",    style: "bg-gradient-to-r from-amber-500 to-orange-400 text-white shadow-sm shadow-amber-200" },
  GOLD:   { label: "GOLD",   style: "bg-gradient-to-r from-yellow-400 to-amber-400 text-white shadow-sm shadow-yellow-200" },
  SILVER: { label: "SILVER", style: "bg-gradient-to-r from-slate-400 to-gray-400 text-white shadow-sm shadow-slate-200" },
};

export function CustomerGradeBadge({ grade }: { grade: string }) {
  const cfg = GRADE_CONFIG[grade];
  if (!cfg) return null;
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide ${cfg.style}`}>
      {cfg.label}
    </span>
  );
}

function AddCustomerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const canResident = useResidentAccess();
  const [form, setForm] = useState<CustomerFormValue>(emptyCustomerForm());

  const mutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from("customers").insert(customerRowFrom(form)).select("id").single();
      if (error) throw error;
      if (canResident) await saveResident(data.id, form.resident);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      toast({ title: "고객이 등록되었습니다." });
      onOpenChange(false);
      setForm(emptyCustomerForm());
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader><DialogTitle>고객 등록</DialogTitle></DialogHeader>
        <CustomerInfoFields value={form} onChange={setForm} canResident={canResident} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={!(form.name.trim() && form.phone.trim()) || mutation.isPending}>{mutation.isPending ? "등록 중..." : "등록"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type BulkCustomerRow = { name: string; phone: string; address: string; notes: string };
const emptyCustomerRow = (): BulkCustomerRow => ({ name: "", phone: "", address: "", notes: "" });

function BulkCustomerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [rows, setRows] = useState<BulkCustomerRow[]>([emptyCustomerRow(), emptyCustomerRow(), emptyCustomerRow()]);

  const updateRow = (i: number, field: keyof BulkCustomerRow, value: string) => {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)));
  };

  const removeRow = (i: number) => setRows((prev) => prev.filter((_, idx) => idx !== i));
  const addRow = () => setRows((prev) => [...prev, emptyCustomerRow()]);

  const handleExcelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const wb = XLSX.read(evt.target?.result, { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, any>>(ws);
        const mapped: BulkCustomerRow[] = json.map((row) => {
          const raw = Object.values(row);
          return {
            name: String(raw[0] || ""),
            phone: String(raw[1] || ""),
            address: String(raw[2] || ""),
            notes: String(raw[3] || ""),
          };
        });
        setRows((prev) => [...prev.filter(r => r.name || r.phone), ...mapped]);
        toast({ title: `엑셀에서 ${mapped.length}행을 불러왔습니다.` });
      } catch {
        toast({ title: "엑셀 파일을 읽을 수 없습니다.", variant: "destructive" });
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = "";
  };

  const validRows = rows.filter((r) => r.name && r.phone);

  const mutation = useMutation({
    mutationFn: async () => {
      const inserts = validRows.map((r) => ({
        name: r.name,
        phone: r.phone,
        address: r.address || null,
        notes: r.notes || null,
      }));
      const { error } = await supabase.from("customers").insert(inserts);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      toast({ title: `${validRows.length}명의 고객이 일괄 등록되었습니다.` });
      onOpenChange(false);
      setRows([emptyCustomerRow(), emptyCustomerRow(), emptyCustomerRow()]);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>고객 일괄 등록</DialogTitle>
          <p className="text-sm text-muted-foreground">여러 고객을 한 번에 등록할 수 있습니다. 엑셀 파일을 업로드하거나 직접 입력하세요.</p>
          <p className="text-xs text-muted-foreground">엑셀 열 순서: 고객명, 연락처, 주소, 비고</p>
        </DialogHeader>

        <div>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-sm font-medium text-primary hover:underline">
            <FileSpreadsheet className="h-4 w-4" />
            엑셀 파일 불러오기
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleExcelUpload} />
          </label>
        </div>

        <ScrollArea className="flex-1 -mx-6 px-6">
          <div className="space-y-3">
            {rows.map((row, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
                {i === 0 && (
                  <>
                    <Label className="text-xs">고객명 *</Label>
                    <Label className="text-xs">연락처 *</Label>
                    <Label className="text-xs">주소</Label>
                    <div />
                  </>
                )}
                <Input value={row.name} onChange={(e) => updateRow(i, "name", e.target.value)} placeholder="고객명" className="h-9 text-sm" />
                <Input value={row.phone} onChange={(e) => updateRow(i, "phone", e.target.value)} placeholder="010-0000-0000" className="h-9 text-sm" />
                <Input value={row.address} onChange={(e) => updateRow(i, "address", e.target.value)} placeholder="주소 (선택)" className="h-9 text-sm" />
                <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => removeRow(i)} disabled={rows.length <= 1}>
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
            ))}
          </div>

          <Button variant="outline" size="sm" className="mt-3" onClick={addRow}>
            <Plus className="h-3.5 w-3.5 mr-1" /> 행 추가
          </Button>
        </ScrollArea>

        <DialogFooter className="pt-4 border-t">
          <span className="text-sm text-muted-foreground mr-auto">유효한 행: {validRows.length} / {rows.length}</span>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={validRows.length === 0 || mutation.isPending}>
            {mutation.isPending ? "등록 중..." : `${validRows.length}명 일괄 등록`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
