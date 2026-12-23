import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Camera, ChevronRight, ClipboardList } from "lucide-react";
import { useUserRole } from "@/hooks/useUserRole";
import { useMe } from "@/hooks/useMyAttendance";
import { homeGuides } from "@/lib/workGuide";
import { openGuide } from "@/lib/guideBus";
import { GROUP_LOOK } from "@/components/guide/guideIcons";
import { cn } from "@/lib/utils";

/** 홈 맨 위 「무엇을 하시겠어요?」: 하려는 일을 말 그대로 고르면 순서와 시작 버튼이 나온다 */
export function StartCard({ onPhoto }: { onPhoto: () => void }) {
  const { isAdmin, hasPermission, permissions } = useUserRole();
  const { data: me } = useMe();
  const list = useMemo(() => homeGuides(me?.team, isAdmin, hasPermission), [me?.team, isAdmin, permissions]); // eslint-disable-line react-hooks/exhaustive-deps
  const chip = "inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium hover:bg-muted";
  return (
    <section aria-label="무엇을 하시겠어요?" className="rounded-3xl border border-border/70 bg-card p-4 card-shadow sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">무엇을 하시겠어요?</h2>
        <Link to="/guide" className="flex shrink-0 items-center gap-0.5 text-sm font-semibold text-primary hover:underline">모두 보기 <ChevronRight className="h-4 w-4" /></Link>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {list.map((g) => {
          const look = GROUP_LOOK[g.group];
          return (
            <button key={g.id} type="button" onClick={() => openGuide(g.id)}
              className="flex min-h-[4.25rem] items-center gap-2.5 rounded-2xl border border-border/70 px-3 py-2.5 text-left hover:bg-muted">
              <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", look.tone)}><look.icon className="h-[18px] w-[18px]" /></span>
              <span className="min-w-0 text-[15px] font-semibold leading-snug [word-break:keep-all]">{g.title}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onPhoto} className={chip}><Camera className="h-4 w-4 text-muted-foreground" /> 사진으로 등록</button>
        {hasPermission("view_operations") && <Link to="/dashboard/operations" className={chip}><ClipboardList className="h-4 w-4 text-muted-foreground" /> 작업현황판</Link>}
      </div>
    </section>
  );
}
