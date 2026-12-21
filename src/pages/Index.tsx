import { machineRepairsPath } from "@/lib/serviceLinks";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { Skeleton } from "@/components/ui/skeleton";
import MessengerFeedCard from "@/components/dashboard/MessengerFeedCard";
import { PushNudge } from "@/components/dashboard/PushNudge";
import { VehicleInspectionBanner } from "@/components/assets/VehicleInspectionBanner";
import { LoanBanner } from "@/components/bank/loans/LoanBanner";
import { LiveStaffPanel } from "@/components/dashboard/LiveStaffPanel";
import { MyLeaveCard } from "@/pages/MyLeave";
import { TodayCalendarCard } from "@/components/calendar/TodayCalendarCard";
import { useAppUpdates, useUnseenUpdates } from "@/lib/appUpdates";
import { Megaphone } from "lucide-react";
import { Panel } from "@/components/dashboard/Panel";
import { AiAssistantCard, DeltaChip, KpiCard, TechnicianLoad } from "@/components/dashboard/DashboardBits";
import {
  Tractor, Wrench, ClipboardList, TrendingUp, Plus, FileWarning, Wallet, Coins, CalendarDays, HandCoins, Camera,
  type LucideIcon,
} from "lucide-react";
import { formatPrice, formatDate } from "@/lib/formatters";
import { TypeBadge } from "@/components/StatusBadge";
import { Link } from "react-router-dom";
import { Suspense, useMemo, useState } from "react";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { useUserRole } from "@/hooks/useUserRole";
import { outstandingOf } from "@/types/workspace";
import { buildRepairTrend, trendStart, type TrendRow } from "@/lib/repairTrend";
import { unpostedCounts } from "@/lib/repairPosting";
import { fetchAllRows } from "@/lib/pagination";

/** 금액을 "1,234만" 처럼 짧게 */
function shortWon(n: number) {
  if (n >= 100000000) return { value: (n / 100000000).toFixed(1).replace(/\.0$/, ""), unit: "억원" };
  if (n >= 10000) return { value: Math.round(n / 10000).toLocaleString("ko-KR"), unit: "만원" };
  return { value: n.toLocaleString("ko-KR"), unit: "원" };
}

// 첫 화면을 가볍게: 그래프(recharts ≈ 350 KB)와 「사진으로 등록」 창(수리 입력 창까지 딸려 옴)은 필요할 때 불러온다
const SalesTrendChart = lazyWithRetry(() => import("@/components/dashboard/SalesTrendChart").then((m) => ({ default: m.SalesTrendChart })));
const QuickPhotoDialog = lazyWithRetry(() => import("@/components/dashboard/QuickPhotoDialog").then((m) => ({ default: m.QuickPhotoDialog })));

const AI_SUGGESTIONS = ["이번 달 판매 실적은 어떤가요?", "수리 이력을 요약해 주세요", "현재 재고 현황을 알려주세요"];

export default function Dashboard() {
  useRealtimeSync("machines", [["machines"]]);
  useRealtimeSync("repairs", [["repairs-recent"], ["dashboard-repair-counts"], ["dashboard-repair-trend"]]);
  const { isAdmin, hasPermission } = useUserRole();
  const [photoOpen, setPhotoOpen] = useState(false);
  // 한 번 연 뒤에는 닫혀도 남겨 둔다 (닫히는 움직임이 끊기지 않게)
  const [photoUsed, setPhotoUsed] = useState(false);
  const openPhoto = () => { setPhotoUsed(true); setPhotoOpen(true); };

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

  const now = new Date();
  const start = trendStart(now);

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

  const { data: repairs, isLoading: rl } = useQuery({
    queryKey: ["repairs-recent"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("repairs")
        .select("*, machines(model_name, serial_number, customers(name))")
        .order("repair_date", { ascending: false })
        .limit(8);
      if (error) throw error;
      return data;
    },
  });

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

  const trend = useMemo(() => buildRepairTrend(trendRows ?? [], now), [trendRows]); // eslint-disable-line react-hooks/exhaustive-deps

  const inStock = machines?.filter((m) => m.status === "재고중") ?? [];
  const newMachines = inStock.filter((m) => m.machine_type === "새기계");
  const usedMachines = inStock.filter((m) => m.machine_type === "중고기계");
  const recentEntries = useMemo(
    () => [...inStock].sort((a, b) => (b.entry_date > a.entry_date ? 1 : -1)).slice(0, 5),
    [machines], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const sales = shortWon(trend.thisMonth.total);
  const won = shortWon(receivableOutstanding);
  const yearTotal = trend.months.reduce((s, m) => s + m.total, 0);
  const quickActions: { label: string; icon: LucideIcon; tone: string; to: string }[] = [
    ...(hasPermission("view_operations") ? [{ label: "작업현황판", icon: ClipboardList, tone: "bg-primary/10 text-primary", to: "/dashboard/operations" }] : []),
    ...(hasPermission("view_stats") ? [{ label: "실적 현황", icon: TrendingUp, tone: "bg-violet-500/10 text-violet-600 dark:text-violet-300", to: "/dashboard/stats" }] : []),
    // 「기계 매출은 어디서 하나요?」: 재고 기계를 골라 판매 처리
    ...(isAdmin || hasPermission("add_machines") || hasPermission("edit_machines") ? [{ label: "기계 판매", icon: HandCoins, tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300", to: "/machines?sell=1" }] : []),
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">오늘의 업무</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <CalendarDays className="h-4 w-4" />
            {now.toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "long" })}
          </p>
        </div>
        {hasPermission("manage_repairs") && (
          <Link to="/repairs?new=1" className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
            <Plus className="h-4 w-4" /> 수리 등록
          </Link>
        )}
      </header>
      <PushNudge />
      <VehicleInspectionBanner />
      <LoanBanner />
      <UpdatesBanner />

      <div className="grid items-start gap-4 lg:grid-cols-12 lg:gap-5">
        <div className="contents lg:col-span-6 lg:block lg:min-w-0 lg:space-y-4 xl:col-span-5">
          <LiveStaffPanel canVisit={hasPermission("view_onsite")} />
          <nav aria-label="업무 바로가기" className="flex rounded-3xl border border-border/70 bg-card p-2 card-shadow">
            {quickActions.map((a) => (
              <Link key={a.to} to={a.to} className="flex min-w-0 flex-1 flex-col items-center gap-2 rounded-2xl py-3 text-center text-xs font-semibold hover:bg-muted">
                <span className={`grid h-10 w-10 place-items-center rounded-2xl ${a.tone}`}>
                  <a.icon className="h-5 w-5" />
                </span>
                {a.label}
              </Link>
            ))}
            <button type="button" onClick={openPhoto} className="flex min-w-0 flex-1 flex-col items-center gap-2 rounded-2xl py-3 text-xs font-semibold hover:bg-muted">
              <span className="grid h-10 w-10 place-items-center rounded-2xl bg-up/10 text-up">
                <Camera className="h-5 w-5" />
              </span>
              사진으로 등록
            </button>
          </nav>
          <div className="order-2 min-w-0 space-y-4">
            <TodayCalendarCard />
            <MyLeaveCard />
          </div>
        </div>
        <div className="contents lg:col-span-6 lg:block lg:min-w-0 lg:space-y-4 xl:col-span-7">
          <Panel title="최근 정비 내역" to="/repairs" className="min-w-0">
            {rl ? (
              <div className="space-y-2 px-3">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}</div>
            ) : !repairs?.length ? (
              <p className="text-sm text-muted-foreground py-10 text-center">수리 이력이 없습니다.</p>
            ) : (
              <div>
                {repairs.slice(0, 6).map((r) => (
                  <Link
                    key={r.id}
                    to={r.machine_id ? machineRepairsPath(r.machine_id, r.id) : "/repairs"}
                    className="flex items-center gap-3 px-3 py-3 rounded-2xl hover:bg-foreground/[0.04] transition-colors"
                  >
                    <div className="w-10 h-10 rounded-full bg-foreground/[0.06] flex items-center justify-center shrink-0">
                      <Wrench className="h-[18px] w-[18px] text-muted-foreground" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[15px] font-semibold truncate">
                        {r.machines?.model_name ?? "기계 미지정"}
                        {r.machines?.customers?.name && (
                          <span className="text-[13px] font-normal text-muted-foreground"> · {r.machines.customers.name}</span>
                        )}
                      </p>
                      {r.machines?.serial_number && (
                        <p className="truncate font-mono text-xs text-muted-foreground">{r.machines.serial_number}</p>
                      )}
                      <p className="text-[13px] text-muted-foreground truncate mt-0.5">{r.repair_content}</p>
                    </div>
                    <div className="text-right shrink-0">
                      {r.total_cost > 0 && <p className="text-[15px] font-bold tabular-nums">{formatPrice(r.total_cost)}</p>}
                      <p className="text-xs text-muted-foreground mt-0.5">{formatDate(r.repair_date)}</p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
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
        </div>
      </div>
      {photoUsed && (
        <Suspense fallback={null}>
          <QuickPhotoDialog open={photoOpen} onOpenChange={setPhotoOpen} />
        </Suspense>
      )}
      <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
        <MessengerFeedCard limit={5} />
        <AiAssistantCard suggestions={AI_SUGGESTIONS} className="min-h-[300px]" />
      </div>

      {/* 매출 그래프 + 기사별 */}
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

      {/* 재고 기계 */}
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
    </div>
  );
}


/** 아직 안 본 전산 업데이트가 있으면 대시보드 위에 알린다 */
function UpdatesBanner() {
  const n = useUnseenUpdates();
  const { data = [] } = useAppUpdates();
  if (!n) return null;
  return (
    <Link to="/updates" className="flex items-center gap-3 rounded-3xl border border-primary/30 bg-primary/5 px-5 py-3.5 hover:bg-primary/10 transition-colors">
      <Megaphone className="h-5 w-5 text-primary shrink-0" />
      <span className="flex-1 min-w-0 text-sm"><b>새 업데이트 {n}개</b> <span className="text-muted-foreground truncate">· {data[0]?.title}</span></span>
      <span className="text-sm text-primary font-semibold shrink-0">보기 ›</span>
    </Link>
  );
}
