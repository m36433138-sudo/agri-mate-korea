import { useSearchParams } from "react-router-dom";
import { PageHeader, SectionTabs } from "@/components/page/PageParts";
import { Skeleton } from "@/components/ui/skeleton";
import OvertimePayoutPanel from "@/components/overtime/OvertimePayoutPanel";
import { MyOvertime, TeamOvertime } from "@/components/overtime/OvertimeTime";
import { useUserRole } from "@/hooks/useUserRole";

type Tab = "time" | "pay";

/**
 * 초과근무 현황: 지문 도장으로 센 연장 시간 + 인사관리 시트의 수당 확인 서명.
 * 앱의 출근·퇴근 버튼은 없앴다 (2026-12). 본인은 자기 것만, 관리자는 모두 본다 (서버 my_fingerprint · 표 권한이 지킨다).
 */
export default function OvertimeDashboard() {
  const { userId, isAdmin, isLoading } = useUserRole();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "pay" ? "pay" : "time";
  return (
    <div className="space-y-4">
      <PageHeader title="초과근무" sub={isAdmin ? "지문 도장으로 센 연장 시간과 수당 확인 서명을 봐요" : "내 지문 도장으로 센 연장 시간과 수당을 봐요"} />
      <SectionTabs<Tab> label="초과근무 화면" value={tab} onChange={(v) => setParams(v === "time" ? {} : { tab: v }, { replace: true })}
        options={[{ value: "time", label: "연장 시간" }, { value: "pay", label: "수당 확인·서명" }]} />
      {!userId || isLoading ? <Skeleton className="h-56 rounded-2xl" />
        : tab === "pay" ? <OvertimePayoutPanel isAdmin={isAdmin} />
        : isAdmin ? <TeamOvertime /> : <MyOvertime />}
    </div>
  );
}
