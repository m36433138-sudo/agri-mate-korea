import { Suspense, useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Coins, FileWarning, Tractor, Wallet, Wrench } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { Skeleton } from "@/components/ui/skeleton";
import { Panel } from "@/components/dashboard/Panel";
import { DeltaChip, KpiCard, TechnicianLoad } from "@/components/dashboard/DashboardBits";
import { TypeBadge } from "@/components/StatusBadge";
import { formatDate, formatPrice } from "@/lib/formatters";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { fetchAllRows } from "@/lib/pagination";
import { buildRepairTrend, trendStart, type TrendRow } from "@/lib/repairTrend";
import { unpostedCounts } from "@/lib/repairPosting";
import { outstandingOf } from "@/types/workspace";

/** 홈의 숫자·그래프 (「자세히」일 때만 그리고 불러온다) */

// 그래프(recharts ≈ 350 KB)는 필요할 때 불러온다
const SalesTrendChart = lazyWithRetry(() => import("@/components/dashboard/SalesTrendChart").then((m) => ({ default: m.SalesTrendChart })));

/** 금액을 "1,234만" 처럼 짧게 */
function shortWon(n: number) {
  if (n >= 100000000) return { value: (n / 100000000).toFixed(1).replace(/\.0$/, ""), unit: "억원" };
  if (n >= 10000) return { value: Math.round(n / 10000).toLocaleString("ko-KR"), unit: "만원" };
  return { value: n.toLocaleString("ko-KR"), unit: "원" };
}

function useHomeTrend() {
  const now = new Date();
  const start = trendStart(now);
  // 최근 12개월 수리 (그래프 · 이번 달/지난달 비교). Data API 1000행 제한을 넘도록 범위로 나눠 받는다.
  const { data: trendRows, isLoading: tl } = useQuery({
    queryKey: ["dashboard-repair-trend", start],
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const out: TrendRow[] = [];
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("repairs")
          .select("id, repair_date, labor_cost, total_cost, technician")
          .gte("repair_date", start)
          .order("repair_date")
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        out.push(...((data ?? []) as TrendRow[]));
        if (!data || data.length < PAGE) break;
      }
      return out;
    },
  });

  const trend = useMemo(() => buildRepairTrend(trendRows ?? [], now), [trendRows]); // eslint-disable-line react-hooks/exhaustive-deps
  return { trend, tl };
}

/** 이번 달 수리 매출·건수, 미수금, 미기표 */
export function HomeKpis() {
  const { trend, tl } = useHomeTrend();
  // 미수금 잔액: 남은 미수 줄의 금액만 (예전엔 입금 내역까지 전부 받았다). ["finance"] 무효화에 같이 새로고침된다.
  const { data: receivables = [], isLoading: fl } = useQuery({
    queryKey: ["finance", "home-receivables"],
    queryFn: () => fetchAllRows<{ amount: number; paid_amount: number | null }>((from, to) =>
      supabase
        .from("finance_records")
        .select("amount, paid_amount")
        .eq("record_type", "receivable")
        .or("is_paid.is.null,is_paid.eq.false")
        .order("id")
        .range(from, to),
    ),
  });
  const receivableOutstanding = receivables.reduce((s, f) => s + outstandingOf(f), 0);

  // 미기표 수리: 천년경영 · YDS 따로 (YDS는 얀마 기계만 센다)
  const { data: unposted, isLoading: ul } = useQuery({
    queryKey: ["dashboard-repair-counts"],
    staleTime: 1000 * 60,
    queryFn: async () => {
      const rows = await fetchAllRows((from, to) =>
        supabase
          .from("repairs")
          .select("id, accounting_posted, yds_posted, machines(manufacturer, machine_type)")
          .or("accounting_posted.is.null,accounting_posted.eq.false,yds_posted.eq.false")
          .order("id")
          .range(from, to),
      );
      return unpostedCounts(rows);
    },
  });

  const sales = shortWon(trend.thisMonth.total);
  const won = shortWon(receivableOutstanding);
  return (
    <div className="order-3 grid min-w-0 grid-cols-2 gap-3 sm:gap-4">
      <KpiCard
        label="이번 달 수리 매출" icon={Coins} value={sales.value} unit={sales.unit} loading={tl}
        chip={<DeltaChip pct={trend.totalChange} />} sub={`지난달 이맘때 ${shortWon(trend.lastMonthToDate.total).value}${shortWon(trend.lastMonthToDate.total).unit}`} to="/dashboard/stats"
      />
      <KpiCard
        label="이번 달 수리" icon={Wrench} value={trend.thisMonth.count} unit="건" loading={tl}
        chip={<DeltaChip pct={trend.countChange} />} sub={`지난달 이맘때 ${trend.lastMonthToDate.count}건`} to="/repairs"
      />
      <KpiCard
        label="미수금 잔액" icon={Wallet} value={won.value} unit={won.unit} loading={fl}
        sub={`${receivables.length}건 남음`} to="/receivables"
      />
      <KpiCard
        label="천년경영 미기표" icon={FileWarning} value={unposted?.mj ?? 0} unit="건" loading={ul} warn={(unposted?.mj ?? 0) > 0}
        sub={`YDS 미기표 ${unposted?.yds ?? 0}건`} to={(unposted?.mj ?? 0) === 0 && (unposted?.yds ?? 0) > 0 ? "/repairs?accounting=yds" : "/repairs?accounting=mj"}
      />
    </div>
  );
}

/** 월별 수리 매출 + 기사별 */
export function HomeCharts() {
  const { trend, tl } = useHomeTrend();
  const yearTotal = trend.months.reduce((s, m) => s + m.total, 0);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
      <Panel
        title="월별 수리 매출"
        className="lg:col-span-8"
        to="/dashboard/stats"
        linkLabel="실적 현황"
        bodyClassName="px-4 pb-4"
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-1 pb-2 text-sm">
          <span className="text-muted-foreground">최근 12개월 <b className="text-foreground tabular-nums">{formatPrice(yearTotal)}</b></span>
          <span className="flex items-center gap-1.5 text-muted-foreground"><i className="w-2.5 h-2.5 rounded-full bg-chart-1" />수리 매출</span>
          <span className="flex items-center gap-1.5 text-muted-foreground"><i className="w-2.5 h-2.5 rounded-full bg-chart-2" />공임비</span>
        </div>
        {tl ? <Skeleton className="h-[260px] w-full rounded-2xl" /> : (
          <Suspense fallback={<Skeleton className="h-[260px] w-full rounded-2xl" />}>
            <SalesTrendChart data={trend.months} height={260} />
          </Suspense>
        )}
      </Panel>
      <Panel title="이번 달 기사별 수리" className="lg:col-span-4" bodyClassName="px-2 pb-5">
        <TechnicianLoad items={trend.technicians} loading={tl} />
      </Panel>
    </div>
  );
}

/** 최근 입고 기계 */
export function HomeStock() {
  useRealtimeSync("machines", [["machines"]]);
  // 재고 기계만 (예전엔 기계 3천여 대를 통째로 받았고, 한 번에 1,000대까지만 와서 재고 대수가 빠질 수 있었다).
  // 기계관리의 ["machines"] 목록과 키를 나눠 서로의 캐시를 덮지 않게 한다. ["machines"] 무효화에 같이 새로고침된다.
  const { data: machines, isLoading: ml } = useQuery({
    queryKey: ["machines", "home-stock"],
    queryFn: () => fetchAllRows<{ id: string; model_name: string; serial_number: string; entry_date: string; machine_type: string; status: string }>((from, to) =>
      supabase
        .from("machines")
        .select("id, model_name, serial_number, entry_date, machine_type, status")
        .eq("status", "재고중")
        .order("id")
        .range(from, to),
    ),
  });

  const inStock = machines?.filter((m) => m.status === "재고중") ?? [];
  const newMachines = inStock.filter((m) => m.machine_type === "새기계");
  const usedMachines = inStock.filter((m) => m.machine_type === "중고기계");
  const recentEntries = useMemo(
    () => [...inStock].sort((a, b) => (b.entry_date > a.entry_date ? 1 : -1)).slice(0, 5),
    [machines], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <Panel
      title="최근 입고 기계"
      to="/machines"
      badge={!ml ? (
        <span className="text-xs font-medium text-muted-foreground">재고 {inStock.length}대 · 새 {newMachines.length} · 중고 {usedMachines.length}</span>
      ) : undefined}
    >
      {ml ? (
        <div className="space-y-2 px-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}</div>
      ) : recentEntries.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">입고 기계가 없습니다.</p>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3">
          {recentEntries.map((m) => (
            <Link
              key={m.id}
              to={`/machines/${m.id}`}
              className="flex items-center justify-between gap-3 px-3 py-3 rounded-2xl hover:bg-foreground/[0.04] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                  <Tractor className="h-[18px] w-[18px] text-primary" />
                </div>
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold truncate">{m.model_name}</p>
                  <p className="text-xs text-muted-foreground font-mono truncate">{m.serial_number} · {formatDate(m.entry_date)}</p>
                </div>
              </div>
              <span className="shrink-0 whitespace-nowrap"><TypeBadge type={m.machine_type} /></span>
            </Link>
          ))}
        </div>
      )}
    </Panel>
  );
}
