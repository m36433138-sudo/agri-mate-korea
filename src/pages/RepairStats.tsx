import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { useOldCompletedRows, useOperationRows } from "@/hooks/useOperationRows";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { isCompleted, getTechnicianColor } from "@/types/operations";
import { TechBadge, BranchBadge } from "@/components/operations/StatusBadgeOps";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterPick, PageHeader, SectionTabs, ShowMore } from "@/components/page/PageParts";
import { fetchAllRows } from "@/lib/pagination";
import { returnStats } from "@/lib/machineSale";
import {
  STATS_PERIODS, STATS_BRANCHES, periodRanges, filterData, summarize, techStats, monthKeysOf, monthLabel, monthlyRows,
  salesByClass, salesBySalesperson, partSalesByBranch, boardRecOf, compare, manwon, classLabel, splitPeople, toYmd,
  statsSheets, ymd, UNASSIGNED,
  type StatsPeriod, type StatsBranch, type StatsData, type RepairRec, type OnsiteRec, type PartSaleRec, type MachineSaleRec, type DateRange,
} from "@/lib/performanceStats";
import {
  Download, RefreshCw, Wrench, ShoppingCart, Package, MapPin, RotateCcw, ArrowUpRight, ArrowDownRight, ClipboardCheck, Users, CalendarDays,
} from "lucide-react";

const db = supabase as any;
type Tab = "tech" | "month" | "machines" | "parts" | "board";

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const shortDay = (d: string | null, withYear: boolean) =>
  !d ? "-" : withYear ? `${d.slice(2, 4)}.${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}` : `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
const rangeText = (r: DateRange) => `${r.from.replace(/-/g, ".")} ~ ${r.to.replace(/-/g, ".")}`;

/** 판매 이력의 반납(판매 취소) 줄 */
type ReturnRow = {
  id: string; event_date: string; price: number | null; deduction: number | null; notes: string | null;
  machines: { id: string; model_name: string; machine_type: string | null; salesperson: string | null } | null;
  from_customer: { name: string } | null;
};

function useStatsData(span: DateRange) {
  const key = [span.from, span.to];
  const repairs = useQuery({
    queryKey: ["perf-repairs", ...key],
    staleTime: 3 * 60_000,
    queryFn: async (): Promise<RepairRec[]> => {
      const rows = await fetchAllRows<any>((a, b) =>
        db.from("repairs")
          .select("id, repair_date, technician, total_cost, is_free_service, waived_amount, stock_repair, repair_content, machine_id, machines(model_name, classification, customers(name)), repair_parts(branch)")
          .gte("repair_date", span.from).lte("repair_date", span.to)
          .order("repair_date", { ascending: false }).order("id").range(a, b));
      return rows.filter((r) => r.repair_date).map((r) => ({
        // 재고 기계 수리(상품화)는 손님 매출이 아니라 판매 원가라 금액은 0으로 센다
        id: r.id, date: r.repair_date, technician: r.technician, total: r.stock_repair ? 0 : Number(r.total_cost) || 0,
        free: !!r.is_free_service, waived: Number(r.waived_amount) || 0, machineId: r.machine_id,
        model: r.machines?.model_name ?? "", classification: r.machines?.classification ?? null,
        customer: r.stock_repair ? "재고 수리" : r.machines?.customers?.name ?? "", content: r.repair_content ?? "",
        partBranches: (r.repair_parts ?? []).map((p: { branch: string | null }) => p.branch),
      }));
    },
  });
  const onsite = useQuery({
    queryKey: ["perf-onsite"],
    staleTime: 3 * 60_000,
    queryFn: async (): Promise<OnsiteRec[]> => {
      const rows = await fetchAllRows<any>((a, b) =>
        db.from("onsite_visits")
          .select("id, branch, technician, completed_on, scheduled_on, updated_at, customer_name, machine, model, category, detail, repair_id")
          .eq("status", "완료").order("id").range(a, b));
      // 완료일을 안 적은 방문수리가 많아서: 완료일 → 예정일 → 마지막으로 고친 날
      return rows.map((r) => ({
        id: r.id, date: toYmd(r.completed_on) ?? toYmd(r.scheduled_on) ?? toYmd(r.updated_at),
        branch: r.branch, technician: r.technician, customer: r.customer_name ?? "",
        machine: [r.machine, r.model].filter(Boolean).join(" "), category: r.category, detail: r.detail ?? "",
        repairId: r.repair_id ?? null,
      }));
    },
  });
  const partSales = useQuery({
    queryKey: ["perf-part-sales", ...key],
    staleTime: 3 * 60_000,
    queryFn: async (): Promise<PartSaleRec[]> => {
      const rows = await fetchAllRows<any>((a, b) =>
        db.from("part_sales")
          .select("id, sale_date, branch, total_amount, buyer_name, customers(name), part_sale_items(id)")
          .gte("sale_date", span.from).lte("sale_date", span.to)
          .order("sale_date", { ascending: false }).order("id").range(a, b));
      return rows.map((r) => ({
        id: r.id, date: r.sale_date, branch: r.branch, total: Number(r.total_amount) || 0,
        buyer: r.customers?.name ?? r.buyer_name ?? "", items: (r.part_sale_items ?? []).length,
      }));
    },
  });
  const machineSales = useQuery({
    queryKey: ["perf-machine-sales", ...key],
    staleTime: 3 * 60_000,
    queryFn: async (): Promise<MachineSaleRec[]> => {
      const rows = await fetchAllRows<any>((a, b) =>
        db.from("machines")
          .select("id, model_name, machine_type, classification, sale_price, sale_date, salesperson, customers(name)")
          .gte("sale_date", span.from).lte("sale_date", span.to)
          // 본기계에 달려 같이 판(따로 값이 없는) 작업기는 본기계 판매 한 건에 들어 있다
          .or("mounted_on.is.null,sale_price.gt.0")
          .order("sale_date", { ascending: false }).order("id").range(a, b));
      return rows.map((m) => ({
        id: m.id, date: m.sale_date, price: Number(m.sale_price) || 0, machineType: m.machine_type,
        classification: m.classification, model: m.model_name ?? "", salesperson: m.salesperson, customer: m.customers?.name ?? "",
      }));
    },
  });
  const returns = useQuery({
    queryKey: ["perf-returns", ...key],
    staleTime: 3 * 60_000,
    queryFn: async (): Promise<ReturnRow[]> => {
      const { data, error } = await db
        .from("machine_sales_history")
        .select("id, event_date, price, deduction, notes, machines!machine_sales_history_machine_id_fkey(id, model_name, machine_type, salesperson), from_customer:customers!machine_sales_history_from_customer_id_fkey(name)")
        // 같이 판 작업기의 반납 줄(related_machine_id 있음)은 본기계 반납 한 건에 들어 있어 세지 않는다
        .eq("event_type", "return").is("related_machine_id", null).gte("event_date", span.from).lte("event_date", span.to)
        .order("event_date", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  return { repairs, onsite, partSales, machineSales, returns };
}

function Change({ cur, prev, label, money }: { cur: number; prev: number; label: string; money?: boolean }) {
  const { diff, pct } = compare(cur, prev);
  const prevText = money ? manwon(prev) : prev.toLocaleString("ko-KR");
  return (
    <p className="text-[11px] text-muted-foreground flex items-center gap-1 flex-wrap">
      <span>{label} {prevText}</span>
      {diff !== 0 && (
        <span className={`inline-flex items-center font-medium ${diff > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
          {diff > 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
          {pct != null ? `${Math.abs(pct)}%` : money ? manwon(Math.abs(diff)) : Math.abs(diff)}
        </span>
      )}
    </p>
  );
}

function StatCard({ icon, title, value, unit, sub, change, note, onClick, loading }: {
  icon: ReactNode; title: string; value: number; unit: string; sub?: ReactNode; change?: ReactNode; note?: ReactNode;
  onClick?: () => void; loading?: boolean;
}) {
  return (
    <Card className={onClick ? "cursor-pointer transition-colors hover:bg-muted/40" : undefined} onClick={onClick}>
      <CardContent className="p-4 space-y-1">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{icon}{title}</div>
        {loading ? <Skeleton className="h-8 w-20" /> : (
          <p className="text-2xl font-bold tabular-nums">{value.toLocaleString("ko-KR")}<span className="text-sm font-normal text-muted-foreground ml-1">{unit}</span></p>
        )}
        {sub && <p className="text-sm font-medium tabular-nums">{sub}</p>}
        {!loading && change}
        {note && <p className="text-[11px] text-amber-700 dark:text-amber-400">{note}</p>}
      </CardContent>
    </Card>
  );
}

function SparkBar({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(...values, 1);
  return (
    <div className="flex items-end gap-0.5 h-8">
      {values.map((v, i) => (
        <div key={i} className="flex-1 rounded-sm min-h-[2px]" title={`${v}건`}
          style={{ height: `${Math.round((v / max) * 100)}%`, backgroundColor: v > 0 ? color : "hsl(var(--muted))" }} />
      ))}
    </div>
  );
}

/** 넓은 화면은 표, 폰은 카드. 100줄씩 더 보기. */
function DetailList<T>({ rows, head, cells, card, rowKey, empty }: {
  rows: T[]; head: string[]; cells: (r: T) => ReactNode[]; card: (r: T) => ReactNode; rowKey: (r: T) => string; empty: string;
}) {
  const [shown, setShown] = useState(100);
  if (!rows.length) return <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">{empty}</CardContent></Card>;
  const list = rows.slice(0, shown);
  return (
    <div className="space-y-2">
      <Card className="overflow-hidden hidden lg:block">
        <Table>
          <TableHeader><TableRow>{head.map((h) => <TableHead key={h} className="whitespace-nowrap">{h}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {list.map((r) => <TableRow key={rowKey(r)}>{cells(r).map((c, i) => <TableCell key={i} className="text-sm">{c}</TableCell>)}</TableRow>)}
          </TableBody>
        </Table>
      </Card>
      <div className="lg:hidden space-y-2">{list.map((r) => <Card key={rowKey(r)}><CardContent className="p-3">{card(r)}</CardContent></Card>)}</div>
      <ShowMore shown={shown} total={rows.length} onMore={() => setShown((s) => s + 100)} />
    </div>
  );
}

type WorkRow = { key: string; kind: "수리" | "방문"; date: string; technician: string; customer: string; machine: string; content: string; amount: number | null; free: boolean; machineId: string | null };

export default function RepairStats() {
  const qc = useQueryClient();
  const today = useMemo(() => new Date(), []);
  const [period, setPeriod] = useState<StatsPeriod>("이번달");
  const [branch, setBranch] = useState<StatsBranch>("전체");
  const [tab, setTab] = useState<Tab>(() => { const v = new URLSearchParams(window.location.search).get("view"); return v === "month" || v === "machines" || v === "parts" || v === "board" ? v : "tech"; });
  const [person, setPerson] = useState<string>("전체");

  const { cur, prev, prevLabel } = useMemo(() => periodRanges(period, today), [period, today]);
  const span = useMemo(() => ({ from: prev.from < cur.from ? prev.from : cur.from, to: cur.to }), [cur, prev]);
  const withYear = cur.from.slice(0, 4) !== cur.to.slice(0, 4) || cur.from.slice(0, 4) !== String(today.getFullYear());

  const q = useStatsData(span);
  const { allData: boardRows, isLoading: rowsLoading, refresh } = useOperationRows();
  const old = useOldCompletedRows();
  const boardLoading = rowsLoading || old.isLoading;
  const allWithArchive = useMemo(() => [...boardRows, ...(old.data ?? [])], [boardRows, old.data]);
  const staff = useStaffDirectory();
  const techBranch = useMemo(() => new Map((staff.data ?? []).filter((s) => s.branch).map((s) => [s.name, s.branch as string])), [staff.data]);

  const all: StatsData = useMemo(() => ({
    repairs: q.repairs.data ?? [], onsite: q.onsite.data ?? [], partSales: q.partSales.data ?? [], machineSales: q.machineSales.data ?? [],
    board: allWithArchive.filter((r) => isCompleted(r.전체완료)).map(boardRecOf),
  }), [q.repairs.data, q.onsite.data, q.partSales.data, q.machineSales.data, allWithArchive]);
  const undatedBoard = useMemo(() => all.board.filter((r) => !r.date && (branch === "전체" || r.branch === branch)).length, [all.board, branch]);

  const curData = useMemo(() => filterData(all, cur, branch, techBranch), [all, cur, branch, techBranch]);
  const prevData = useMemo(() => filterData(all, prev, branch, techBranch), [all, prev, branch, techBranch]);
  const s = useMemo(() => summarize(curData), [curData]);
  const p = useMemo(() => summarize(prevData), [prevData]);
  // 앞으로 올 달은 비어 있으니 오늘이 든 달까지만
  const months = useMemo(() => {
    const t = ymd(today);
    return monthKeysOf({ from: cur.from, to: cur.to < t ? cur.to : t });
  }, [cur, today]);
  const techs = useMemo(() => techStats(curData, months, techBranch), [curData, months, techBranch]);
  const monthRows = useMemo(() => monthlyRows(curData, months), [curData, months]);
  const byClass = useMemo(() => salesByClass(curData.machineSales), [curData.machineSales]);
  const bySalesperson = useMemo(() => salesBySalesperson(curData.machineSales), [curData.machineSales]);
  const partBranches = useMemo(() => partSalesByBranch(curData.partSales), [curData.partSales]);
  const returns = useMemo(() => returnStats(q.returns.data ?? [], cur.from, cur.to), [q.returns.data, cur]);

  const work: WorkRow[] = useMemo(() => {
    const rows: WorkRow[] = [
      ...curData.repairs.map((r) => ({ key: `r-${r.id}`, kind: "수리" as const, date: r.date, technician: r.technician ?? "", customer: r.customer, machine: r.model, content: r.content, amount: r.total, free: r.free, machineId: r.machineId })),
      ...curData.onsite.map((r) => ({ key: `o-${r.id}`, kind: "방문" as const, date: r.date ?? "", technician: r.technician ?? "", customer: r.customer, machine: r.machine, content: r.detail, amount: null, free: false, machineId: null })),
    ];
    const mine = person === "전체" ? rows : rows.filter((r) => {
      const names = splitPeople(r.technician);
      return person === UNASSIGNED ? names.length === 0 : names.includes(person);
    });
    return mine.sort((a, b) => b.date.localeCompare(a.date));
  }, [curData, person]);

  const loadingMain = q.repairs.isLoading || q.onsite.isLoading || q.partSales.isLoading || q.machineSales.isLoading;
  const failed = [q.repairs.error && "수리이력", q.onsite.error && "방문수리", q.partSales.error && "부품 판매", q.machineSales.error && "기계 판매"].filter(Boolean);

  const refreshAll = () => {
    for (const k of ["perf-repairs", "perf-onsite", "perf-part-sales", "perf-machine-sales", "perf-returns"]) qc.invalidateQueries({ queryKey: [k] });
    refresh();
  };

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const sheets = statsSheets(curData, techs, monthRows, techBranch);
    const head = [`실적 현황 ${rangeText(cur)} · ${branch === "전체" ? "두 지점" : branch}`];
    for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head, [], ...rows]), name);
    XLSX.writeFile(wb, `실적현황_${cur.from}_${cur.to}${branch === "전체" ? "" : `_${branch}`}.xlsx`);
  };

  const tabs: { value: Tab; label: string }[] = [
    { value: "tech", label: "기사별" },
    { value: "month", label: "월별" },
    { value: "machines", label: `기계 판매 ${s.machineSales.count}` },
    { value: "parts", label: `부품 판매 ${s.partSales.count}` },
    { value: "board", label: `현황판 출고 ${s.board.count}` },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="실적 현황"
        sub={<>{rangeText(cur)} · {branch === "전체" ? "두 지점" : branch} <span className="hidden sm:inline"> · 수리이력·방문수리·부품 판매·기계 판매를 한곳에서 봐요</span></>}
        actions={
          <>
            <Button onClick={exportExcel} variant="outline" className="h-11 rounded-xl bg-card" disabled={loadingMain}>
              <Download className="h-4 w-4 mr-1.5" /> 엑셀
            </Button>
            <Button onClick={refreshAll} variant="outline" className="h-11 w-11 p-0 rounded-xl bg-card" aria-label="새로고침" title="새로고침">
              <RefreshCw className="h-4 w-4" />
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap">
        <FilterPick label="기간" value={period} onChange={(v) => setPeriod(v)} options={STATS_PERIODS.map((v) => ({ value: v, label: v }))} />
        <FilterPick label="지점" value={branch} onChange={(v) => setBranch(v)} options={STATS_BRANCHES.map((v) => ({ value: v, label: v === "전체" ? "두 지점" : v }))} />
      </div>

      {failed.length > 0 && (
        <p className="text-sm text-rose-600 dark:text-rose-400">{failed.join(", ")} 기록을 못 읽었어요. 새로고침해 보거나 권한을 확인해 주세요.</p>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Wrench className="h-3.5 w-3.5" />} title="수리 (수리이력)" value={s.repairs.count} unit="건" loading={q.repairs.isLoading}
          sub={<>{manwon(s.repairs.amount)}{s.repairs.free > 0 && <span className="text-xs text-muted-foreground font-normal"> · 무상 {s.repairs.free}건</span>}</>}
          change={<Change cur={s.repairs.count} prev={p.repairs.count} label={prevLabel} />}
          onClick={() => setTab("tech")}
        />
        <StatCard
          icon={<MapPin className="h-3.5 w-3.5" />} title="방문수리 완료" value={s.onsite.count} unit="건" loading={q.onsite.isLoading}
          sub={<span className="text-xs text-muted-foreground font-normal">작업현황판 출고 {s.board.count}건</span>}
          change={<Change cur={s.onsite.count} prev={p.onsite.count} label={prevLabel} />}
          onClick={() => setTab("tech")}
        />
        <StatCard
          icon={<Package className="h-3.5 w-3.5" />} title="부품 판매 (카운터)" value={s.partSales.count} unit="건" loading={q.partSales.isLoading}
          sub={manwon(s.partSales.amount)}
          change={<Change cur={s.partSales.amount} prev={p.partSales.amount} label={prevLabel} money />}
          onClick={() => setTab("parts")}
        />
        <StatCard
          icon={<ShoppingCart className="h-3.5 w-3.5" />} title="기계 판매" value={s.machineSales.count} unit="대" loading={q.machineSales.isLoading}
          sub={<>{manwon(s.machineSales.amount)}<span className="text-xs text-muted-foreground font-normal"> · 새 {s.machineSales.newCount} · 중고 {s.machineSales.usedCount}</span></>}
          change={<Change cur={s.machineSales.count} prev={p.machineSales.count} label={prevLabel} />}
          note={branch !== "전체" ? "기계 판매는 지점 기록이 없어 두 지점 합계예요" : undefined}
          onClick={() => setTab("machines")}
        />
      </div>

      <SectionTabs label="실적 보기" value={tab} onChange={(v) => setTab(v)} options={tabs} />

      {tab === "tech" && (
        <div className="space-y-5">
          <p className="text-xs text-muted-foreground">
            수리이력과 방문수리 완료를 담당 기사마다 셌어요. 같이 한 일은 각자 1건이고, 수리 이력과 이은 방문수리는 합계에 한 번만 들어가요. 작업현황판 출고는 수리이력으로 옮긴 일과 겹칠 수 있어서 따로 적었어요.
            {branch !== "전체" && " 수리이력은 부품을 뺀 창고, 없으면 담당 기사의 소속 지점으로 나눴어요."}
          </p>
          {loadingMain ? (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-44 rounded-xl" />)}</div>
          ) : techs.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">이 기간에 기록된 수리·방문수리가 없어요</CardContent></Card>
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {techs.map((t) => {
                const color = t.name === UNASSIGNED ? "#94a3b8" : getTechnicianColor(t.name);
                const active = person === t.name;
                return (
                  <Card key={t.name} className={`overflow-hidden cursor-pointer transition-colors ${active ? "ring-2 ring-primary" : "hover:bg-muted/40"}`}
                    onClick={() => setPerson(active ? "전체" : t.name)}>
                    <div className="h-1" style={{ backgroundColor: color }} />
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            {t.name === UNASSIGNED ? <span className="text-sm font-semibold text-muted-foreground">담당 없음</span> : <TechBadge name={t.name} />}
                            {t.branch && <BranchBadge branch={t.branch} />}
                          </div>
                          {t.together > 0 && <p className="text-[11px] text-muted-foreground">같이 한 일 {t.together}건</p>}
                        </div>
                        <div className="text-right">
                          <p className="text-2xl font-bold tabular-nums">{t.total}<span className="text-sm font-normal text-muted-foreground ml-0.5">건</span></p>
                          <p className="text-[11px] text-muted-foreground">수리+방문</p>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-lg bg-muted/60 py-1.5">
                          <p className="text-[11px] text-muted-foreground">수리이력</p>
                          <p className="text-sm font-semibold tabular-nums">{t.repairs}건</p>
                          <p className="text-[11px] text-muted-foreground tabular-nums">{manwon(t.repairAmount)}</p>
                        </div>
                        <div className="rounded-lg bg-muted/60 py-1.5">
                          <p className="text-[11px] text-muted-foreground">방문수리</p>
                          <p className="text-sm font-semibold tabular-nums">{t.onsite}건</p>
                        </div>
                        <div className="rounded-lg bg-muted/60 py-1.5">
                          <p className="text-[11px] text-muted-foreground">현황판 출고</p>
                          <p className="text-sm font-semibold tabular-nums">{t.board}건</p>
                          {t.avgDays !== "-" && <p className="text-[11px] text-muted-foreground">평균 {t.avgDays}일</p>}
                        </div>
                      </div>
                      {months.length > 1 && (
                        <div>
                          <SparkBar values={t.months} color={color} />
                          <div className="flex justify-between text-[10px] text-muted-foreground mt-0.5">
                            <span>{monthLabel(months[0])}</span><span>{monthLabel(months[months.length - 1])}</span>
                          </div>
                        </div>
                      )}
                      {t.topModels.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {t.topModels.map(([m, n]) => <span key={m} className="text-[11px] rounded-md bg-muted px-1.5 py-0.5">{m} {n}</span>)}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          {techs.length > 0 && months.length > 1 && (
            <section className="hidden md:block">
              <h3 className="text-base font-bold mb-3 flex items-center gap-2"><CalendarDays className="h-4 w-4" /> 월별 기사 건수 (수리+방문)</h3>
              <Card className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>기사</TableHead>
                      {months.map((k) => <TableHead key={k} className="text-center">{monthLabel(k)}</TableHead>)}
                      <TableHead className="text-center">합계</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {techs.map((t) => (
                      <TableRow key={t.name}>
                        <TableCell className="font-medium whitespace-nowrap">{t.name === UNASSIGNED ? "담당 없음" : t.name}</TableCell>
                        {t.months.map((v, i) => <TableCell key={i} className="text-center tabular-nums">{v || <span className="text-muted-foreground/40">-</span>}</TableCell>)}
                        <TableCell className="text-center font-semibold tabular-nums">{t.total}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            </section>
          )}

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-base font-bold flex items-center gap-2"><Users className="h-4 w-4" /> 수리·방문 상세 {person !== "전체" && <span className="text-sm font-normal text-muted-foreground">· {person === UNASSIGNED ? "담당 없음" : person}</span>}</h3>
              {person !== "전체" && <Button variant="ghost" size="sm" onClick={() => setPerson("전체")}>모두 보기</Button>}
            </div>
            <DetailList
              rows={work} rowKey={(r) => r.key} empty="이 기간에 기록이 없어요"
              head={["날짜", "구분", "기사", "고객", "기계", "내용", "금액"]}
              cells={(r) => [
                <span className="tabular-nums whitespace-nowrap">{shortDay(r.date, withYear)}</span>,
                <KindBadge kind={r.kind} />,
                r.technician || <span className="text-muted-foreground">-</span>,
                r.customer || "-",
                r.machineId ? <Link to={`/machines/${r.machineId}`} className="text-primary hover:underline">{r.machine || "기계"}</Link> : (r.machine || "-"),
                <span className="line-clamp-1 max-w-[320px]">{r.content || "-"}</span>,
                r.amount == null ? <span className="text-muted-foreground">-</span> : r.free ? <span className="text-muted-foreground">무상</span> : <span className="tabular-nums">{won(r.amount)}</span>,
              ]}
              card={(r) => (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0"><KindBadge kind={r.kind} /><span className="font-medium truncate">{r.customer || "-"}</span></div>
                    <span className="text-xs text-muted-foreground tabular-nums shrink-0">{shortDay(r.date, withYear)}</span>
                  </div>
                  <p className="text-sm text-muted-foreground truncate">{[r.machine, r.technician].filter(Boolean).join(" · ") || "-"}</p>
                  {r.content && <p className="text-sm line-clamp-2">{r.content}</p>}
                  {r.amount != null && <p className="text-sm font-semibold tabular-nums">{r.free ? "무상" : won(r.amount)}</p>}
                </div>
              )}
            />
          </section>
        </div>
      )}

      {tab === "month" && (
        <section className="space-y-3">
          <Card className="overflow-x-auto hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>월</TableHead>
                  <TableHead className="text-right">수리</TableHead>
                  <TableHead className="text-right">수리 금액</TableHead>
                  <TableHead className="text-right">방문수리</TableHead>
                  <TableHead className="text-right">부품 판매</TableHead>
                  <TableHead className="text-right">부품 판매 금액</TableHead>
                  <TableHead className="text-right">기계 판매</TableHead>
                  <TableHead className="text-right">기계 판매 금액</TableHead>
                  <TableHead className="text-right">현황판 출고</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {monthRows.map((m) => (
                  <TableRow key={m.key}>
                    <TableCell className="font-medium whitespace-nowrap">{withYear ? `${m.key.slice(0, 4)}년 ` : ""}{m.label}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.repairs}</TableCell>
                    <TableCell className="text-right tabular-nums">{manwon(m.repairAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.onsite}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.partSales}</TableCell>
                    <TableCell className="text-right tabular-nums">{manwon(m.partAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.machines}</TableCell>
                    <TableCell className="text-right tabular-nums">{manwon(m.machineAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.board}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-muted/40 font-semibold">
                  <TableCell>합계</TableCell>
                  <TableCell className="text-right tabular-nums">{s.repairs.count}</TableCell>
                  <TableCell className="text-right tabular-nums">{manwon(s.repairs.amount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.onsite.count}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.partSales.count}</TableCell>
                  <TableCell className="text-right tabular-nums">{manwon(s.partSales.amount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.machineSales.count}</TableCell>
                  <TableCell className="text-right tabular-nums">{manwon(s.machineSales.amount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.board.count}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden space-y-2">
            {monthRows.slice().reverse().map((m) => (
              <Card key={m.key}>
                <CardContent className="p-3 space-y-1.5">
                  <p className="font-semibold">{withYear ? `${m.key.slice(0, 4)}년 ` : ""}{m.label}</p>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                    <span className="text-muted-foreground">수리</span><span className="text-right tabular-nums">{m.repairs}건 · {manwon(m.repairAmount)}</span>
                    <span className="text-muted-foreground">방문수리</span><span className="text-right tabular-nums">{m.onsite}건</span>
                    <span className="text-muted-foreground">부품 판매</span><span className="text-right tabular-nums">{m.partSales}건 · {manwon(m.partAmount)}</span>
                    <span className="text-muted-foreground">기계 판매</span><span className="text-right tabular-nums">{m.machines}대 · {manwon(m.machineAmount)}</span>
                    <span className="text-muted-foreground">현황판 출고</span><span className="text-right tabular-nums">{m.board}건</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {tab === "machines" && (
        <div className="space-y-5">
          {branch !== "전체" && <p className="text-xs text-amber-700 dark:text-amber-400">기계 판매는 지점 기록이 없어서 두 지점을 합쳐 보여 줘요.</p>}
          <section>
            <h3 className="text-base font-bold mb-3">기종별</h3>
            {byClass.length === 0 ? (
              <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">이 기간에 판매한 기계가 없어요</CardContent></Card>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                {byClass.map((g) => (
                  <Card key={g.label}>
                    <CardContent className="p-4 space-y-1">
                      <p className="text-xs text-muted-foreground">{g.label}</p>
                      <p className="text-xl font-bold tabular-nums">{g.count}<span className="text-sm font-normal text-muted-foreground ml-1">대</span></p>
                      <p className="text-sm tabular-nums">{manwon(g.amount)}</p>
                      <p className="text-[11px] text-muted-foreground">새 {g.newCount} · 중고 {g.usedCount}</p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section>
            <h3 className="text-base font-bold mb-2">영업담당별</h3>
            {bySalesperson.length === 0 ? (
              <p className="text-sm text-muted-foreground">이 기간 판매에는 영업담당이 적혀 있지 않아요. 기계 상세 → 「정보 수정」에서 영업담당을 적으면 사람별로 볼 수 있어요.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {bySalesperson.map((g) => (
                  <span key={g.label} className="rounded-full bg-muted px-3 py-1 text-sm">
                    {g.label} <b className="tabular-nums">{g.count}대</b> · {manwon(g.amount)}
                  </span>
                ))}
                {bySalesperson.reduce((n, g) => n + g.count, 0) < s.machineSales.count && (
                  <span className="rounded-full px-3 py-1 text-sm text-muted-foreground">담당 없음 {s.machineSales.count - bySalesperson.reduce((n, g) => n + g.count, 0)}대</span>
                )}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-base font-bold">판매 상세</h3>
            <DetailList
              rows={curData.machineSales} rowKey={(m) => m.id} empty="이 기간에 판매한 기계가 없어요"
              head={["판매일", "모델", "기종", "구분", "고객", "판매가", "영업담당"]}
              cells={(m) => [
                <span className="tabular-nums whitespace-nowrap">{shortDay(m.date, withYear)}</span>,
                <Link to={`/machines/${m.id}`} className="text-primary hover:underline font-medium">{m.model}</Link>,
                classLabel(m.classification),
                m.machineType ?? "-",
                m.customer || <span className="text-muted-foreground">-</span>,
                <span className="tabular-nums">{m.price ? won(m.price) : "-"}</span>,
                m.salesperson ?? <span className="text-muted-foreground">-</span>,
              ]}
              card={(m) => (
                <Link to={`/machines/${m.id}`} className="block space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{m.model}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{shortDay(m.date, withYear)}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">{[classLabel(m.classification), m.machineType, m.customer].filter(Boolean).join(" · ")}</p>
                  <p className="text-sm font-semibold tabular-nums">{m.price ? won(m.price) : "-"}</p>
                </Link>
              )}
            />
          </section>

          <section className="space-y-2">
            <h3 className="text-base font-bold flex items-center gap-2"><RotateCcw className="h-4 w-4" /> 판매 취소(반납) {returns.count}건</h3>
            <p className="text-xs text-muted-foreground">반납된 판매는 위 판매 대수·금액에서 이미 빠져 있어요. 공제액은 반납 때 받은 사용료·수리비예요. 환불 {manwon(returns.refund)} · 공제 {manwon(returns.deduction)}</p>
            {returns.count > 0 && (
              <DetailList
                rows={returns.list} rowKey={(r) => r.id} empty=""
                head={["반납일", "모델", "고객", "환불", "공제", "사유"]}
                cells={(r) => [
                  <span className="tabular-nums">{shortDay(r.event_date, withYear)}</span>,
                  r.machines ? <Link to={`/machines/${r.machines.id}`} className="text-primary hover:underline">{r.machines.model_name}</Link> : "-",
                  r.from_customer?.name ?? "-",
                  <span className="tabular-nums">{won(r.price || 0)}</span>,
                  <span className="tabular-nums">{won(r.deduction || 0)}</span>,
                  <span className="line-clamp-1 max-w-[260px]">{r.notes ?? "-"}</span>,
                ]}
                card={(r) => (
                  <div className="space-y-0.5">
                    <div className="flex justify-between gap-2"><span className="font-medium">{r.machines?.model_name ?? "-"}</span><span className="text-xs text-muted-foreground">{shortDay(r.event_date, withYear)}</span></div>
                    <p className="text-sm text-muted-foreground">{r.from_customer?.name ?? "-"} · 환불 {won(r.price || 0)} · 공제 {won(r.deduction || 0)}</p>
                  </div>
                )}
              />
            )}
          </section>
        </div>
      )}

      {tab === "parts" && (
        <div className="space-y-5">
          {partBranches.length > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {partBranches.map((g) => (
                <Card key={g.branch}>
                  <CardContent className="p-4 space-y-1">
                    <p className="text-xs text-muted-foreground">{g.branch}</p>
                    <p className="text-xl font-bold tabular-nums">{g.count}<span className="text-sm font-normal text-muted-foreground ml-1">건</span></p>
                    <p className="text-sm tabular-nums">{manwon(g.amount)}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">판매 상세</h3>
              <Button asChild variant="ghost" size="sm"><Link to="/part-sales">부품 판매 화면으로</Link></Button>
            </div>
            <DetailList
              rows={curData.partSales} rowKey={(r) => r.id} empty="이 기간에 카운터 부품 판매가 없어요"
              head={["판매일", "지점", "구매자", "품목", "금액"]}
              cells={(r) => [
                <span className="tabular-nums">{shortDay(r.date, withYear)}</span>,
                r.branch ? <BranchBadge branch={r.branch} /> : "-",
                r.buyer || <span className="text-muted-foreground">-</span>,
                `${r.items}개`,
                <span className="tabular-nums">{won(r.total)}</span>,
              ]}
              card={(r) => (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{r.buyer || "-"}</p>
                    <p className="text-xs text-muted-foreground">{shortDay(r.date, withYear)} · {r.branch ?? "-"} · {r.items}개</p>
                  </div>
                  <span className="font-semibold tabular-nums shrink-0">{won(r.total)}</span>
                </div>
              )}
            />
          </section>
        </div>
      )}

      {tab === "board" && (
        <section className="space-y-3">
          <p className="text-xs text-muted-foreground">
            작업현황판에서 출고 완료한 줄이에요(예전 구글시트 「완료된 항목」 포함). 날짜는 출고일 → 수리완료일 → 마지막으로 고친 날 → 입고일 순서로 봐요.
            {undatedBoard > 0 && ` 날짜가 하나도 없는 ${undatedBoard}건은 기간에 넣지 않았어요.`}
          </p>
          {boardLoading ? <Skeleton className="h-40 rounded-xl" /> : (
            <DetailList
              rows={curData.board.slice().sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))} rowKey={(r) => r.key} empty="이 기간에 출고 완료한 줄이 없어요"
              head={["완료일", "지점", "기사", "고객", "기계", "입고일", "수리 기간"]}
              cells={(r) => [
                <span className="tabular-nums">{shortDay(r.date, withYear)}</span>,
                <BranchBadge branch={r.branch} />,
                r.technician || <span className="text-muted-foreground">-</span>,
                r.customer || "-",
                [r.machine, r.model].filter(Boolean).join(" ") || "-",
                <span className="tabular-nums">{r.entry || "-"}</span>,
                r.days != null ? `${r.days}일` : "-",
              ]}
              card={(r) => (
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate flex items-center gap-1.5"><ClipboardCheck className="h-3.5 w-3.5 text-muted-foreground" />{r.customer || "-"}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{shortDay(r.date, withYear)}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">{[r.branch, [r.machine, r.model].filter(Boolean).join(" "), r.technician, r.days != null ? `${r.days}일` : ""].filter(Boolean).join(" · ")}</p>
                </div>
              )}
            />
          )}
        </section>
      )}
    </div>
  );
}

function KindBadge({ kind }: { kind: "수리" | "방문" }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ${kind === "수리" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : "bg-sky-500/15 text-sky-700 dark:text-sky-400"}`}>
      {kind === "수리" ? "수리" : "방문"}
    </span>
  );
}
