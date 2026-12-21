import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useStaffPushStatus } from "@/hooks/usePushStatus";
import { pushErrorText, pushReach, sortStaffPush, type PushReach } from "@/lib/pushNudge";

const REACH: Record<PushReach, { label: string; cls: string }> = {
  on: { label: "받는 중", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  broken: { label: "알림 안 감", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  off: { label: "안 켬", cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300" },
};

const day = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric", timeZone: "Asia/Seoul" }) : null;

/** 관리자: 직원마다 휴대폰 알림을 켰는지, 마지막으로 받은 날, 안 가는 이유 */
export function StaffPushOverview() {
  const { data, isLoading, error } = useStaffPushStatus();
  if (isLoading) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;
  if (error) return <p className="text-sm text-destructive">직원 알림 현황을 못 읽었어요.</p>;
  const rows = sortStaffPush(data ?? []);
  const on = rows.filter((r) => pushReach(r) === "on").length;
  return (
    <div className="space-y-3">
      <p className="text-sm">
        알림 받는 직원 <b className="text-primary">{on}</b> / {rows.length}명
        {on < rows.length && <span className="text-muted-foreground"> · 안 켠 직원은 홈 맨 위 「알림 켜기」를 한 번 누르면 돼요</span>}
      </p>
      <ul className="divide-y rounded-2xl border">
        {rows.map((r) => {
          const reach = pushReach(r);
          const last = day(r.last_success_at);
          return (
            <li key={r.user_id ?? r.name} className="flex items-start justify-between gap-3 px-4 py-3">
              <span className="min-w-0">
                <span className="block text-sm font-medium">{r.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {[r.team, r.branch].filter(Boolean).join(" · ") || "소속 없음"}
                  {r.devices > 0 && ` · 기기 ${r.devices}대`}
                  {last && ` · 마지막 받음 ${last}`}
                </span>
                {reach === "broken" && r.last_error && <span className="block text-xs text-amber-700 dark:text-amber-400 break-all">{pushErrorText(r.last_error)}</span>}
              </span>
              <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", REACH[reach].cls)}>{REACH[reach].label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
