import { Link } from "react-router-dom";
import { ChevronRight, ListChecks } from "lucide-react";
import { useMyFlows } from "@/hooks/useFlow";
import { useUserRole } from "@/hooks/useUserRole";

/** 홈: 하다가 멈춘 순서가 있을 때만 한 줄 */
export function MyFlowsCard() {
  const { isAdmin, isEmployee, isLoading } = useUserRole();
  const { data = [] } = useMyFlows(!isLoading && (isAdmin || isEmployee));
  if (!data.length) return null;
  const r = data[0];
  return (
    <Link to={data.length > 1 ? "/flow" : `/flow/run/${r.id}`} className="flex items-center gap-3 rounded-3xl border border-primary/30 bg-primary/5 px-5 py-3.5 hover:bg-primary/10">
      <ListChecks className="h-5 w-5 shrink-0 text-primary" />
      <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">하던 일 이어 하기 · {r.title}</span><span className="block text-[13px] text-muted-foreground">{r.total}개 중 {r.done}개 끝{data.length > 1 ? ` · 다른 순서 ${data.length - 1}개 더` : ""}</span></span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
