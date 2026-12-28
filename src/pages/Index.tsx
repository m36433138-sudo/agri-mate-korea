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
import { Panel } from "@/components/dashboard/Panel";
import { AiAssistantCard } from "@/components/dashboard/DashboardBits";
import { HomeCharts, HomeKpis, HomeStock } from "@/components/dashboard/HomeNumbers";
import { MyFlowsCard } from "@/components/flow/MyFlowsCard";
import { StartCard } from "@/components/guide/StartCard";
import { ChevronDown, Megaphone, Plus, Wrench } from "lucide-react";
import { formatPrice, formatDate } from "@/lib/formatters";
import { Link } from "react-router-dom";
import { Suspense, useState } from "react";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { useUserRole } from "@/hooks/useUserRole";
import { PageHeader } from "@/components/page/PageParts";
import { cn } from "@/lib/utils";

// 첫 화면을 가볍게: 「사진으로 등록」 창(수리 입력 창까지 딸려 옴)은 필요할 때 불러온다
const QuickPhotoDialog = lazyWithRetry(() => import("@/components/dashboard/QuickPhotoDialog").then((m) => ({ default: m.QuickPhotoDialog })));

const AI_SUGGESTIONS = ["이번 달 판매 실적은 어떤가요?", "수리 이력을 요약해 주세요", "현재 재고 현황을 알려주세요"];

/** 숫자·그래프까지 보일지 (이 기기에 기억, 처음엔 관리자만 펼쳐 둔다) */
const DETAIL_KEY = "home.detail";
function useHomeDetail(isAdmin: boolean): [boolean, () => void] {
  const [saved, setSaved] = useState<string | null>(() => { try { return localStorage.getItem(DETAIL_KEY); } catch { return null; } });
  const on = saved == null ? isAdmin : saved === "1";
  const toggle = () => {
    const v = on ? "0" : "1";
    setSaved(v);
    try { localStorage.setItem(DETAIL_KEY, v); } catch { /* 기억 못 해도 지금은 바뀐다 */ }
  };
  return [on, toggle];
}

export default function Dashboard() {
  useRealtimeSync("repairs", [["repairs-recent"], ["dashboard-repair-counts"], ["dashboard-repair-trend"]]);
  const { isAdmin, hasPermission } = useUserRole();
  const [detail, toggleDetail] = useHomeDetail(isAdmin);
  const [photoOpen, setPhotoOpen] = useState(false);
  // 한 번 연 뒤에는 닫혀도 남겨 둔다 (닫히는 움직임이 끊기지 않게)
  const [photoUsed, setPhotoUsed] = useState(false);
  const openPhoto = () => { setPhotoUsed(true); setPhotoOpen(true); };

  const now = new Date();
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

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title="오늘의 업무" sub={now.toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "long" })}
        actions={hasPermission("manage_repairs") ? (
          <Link to="/repairs?new=1" className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
            <Plus className="h-4 w-4" /> 수리 등록
          </Link>
        ) : undefined} />
      <PushNudge />
      <VehicleInspectionBanner />
      <LoanBanner />
      <UpdatesBanner />
      <MyFlowsCard />
      <StartCard onPhoto={openPhoto} />

      <div className="grid items-start gap-4 lg:grid-cols-12 lg:gap-5">
        <div className="contents lg:col-span-6 lg:block lg:min-w-0 lg:space-y-4 xl:col-span-5">
          <LiveStaffPanel canVisit={hasPermission("view_onsite")} />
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
          {detail && <HomeKpis />}
        </div>
      </div>
      {photoUsed && (
        <Suspense fallback={null}>
          <QuickPhotoDialog open={photoOpen} onOpenChange={setPhotoOpen} />
        </Suspense>
      )}
      <div className={cn("grid gap-4 lg:gap-5", detail && "lg:grid-cols-2")}>
        <MessengerFeedCard limit={5} />
        {detail && <AiAssistantCard suggestions={AI_SUGGESTIONS} className="min-h-[300px]" />}
      </div>
      {detail && <><HomeCharts /><HomeStock /></>}
      <button type="button" onClick={toggleDetail} aria-expanded={detail}
        className="mx-auto flex h-11 items-center gap-1.5 rounded-xl px-4 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
        {detail ? "숫자·그래프 접기" : "숫자·그래프 보기"} <ChevronDown className={cn("h-4 w-4 transition-transform", detail && "rotate-180")} />
      </button>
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
      <span className="flex min-w-0 flex-1 flex-col text-sm sm:flex-row sm:gap-1.5">
        <b className="shrink-0">새 업데이트 {n}개</b>
        <span className="truncate text-muted-foreground"><span className="hidden sm:inline">· </span>{data[0]?.title}</span>
      </span>
      <span className="text-sm text-primary font-semibold shrink-0">보기 ›</span>
    </Link>
  );
}
