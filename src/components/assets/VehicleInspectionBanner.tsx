import { Link } from "react-router-dom";
import { Car } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUserRole } from "@/hooks/useUserRole";
import { INSPECTION_TONE_STYLE, inspectionStatus, localToday, needsAttention, vehicleLabel } from "@/lib/vehicleInspection";
import { useVehicles } from "./vehicleData";

/** 홈 화면: 정기검사 만료가 30일 안으로 다가오거나 지난 차량이 있으면 맨 위에 알린다 (자산관리 볼 수 있는 사람만) */
export function VehicleInspectionBanner() {
  const { hasPermission, isLoading } = useUserRole();
  const can = !isLoading && hasPermission("view_assets");
  const { data = [] } = useVehicles(can);
  if (!can) return null;
  const today = localToday();
  const due = data
    .filter((v) => v.status === "사용중" && v.inspection_due)
    .map((v) => ({ v, s: inspectionStatus(v.inspection_due, today) }))
    .filter((x) => needsAttention(x.s.tone))
    .sort((a, b) => (a.s.days ?? 0) - (b.s.days ?? 0));
  if (!due.length) return null;
  const { v, s } = due[0];
  return (
    <Link
      to="/assets?tab=vehicles"
      className={cn("flex items-center gap-3 rounded-3xl border px-5 py-3.5 transition-opacity hover:opacity-90", INSPECTION_TONE_STYLE[s.tone])}
    >
      <Car className="h-5 w-5 shrink-0" />
      <span className="flex-1 min-w-0 text-sm">
        <b>{vehicleLabel(v)} · {s.title}</b>
        {due.length > 1 && <b> 외 {due.length - 1}대</b>}
        <span className="block sm:inline opacity-90"><span className="hidden sm:inline"> · </span>{s.detail}</span>
      </span>
      <span className="text-sm font-semibold shrink-0">보기 ›</span>
    </Link>
  );
}
