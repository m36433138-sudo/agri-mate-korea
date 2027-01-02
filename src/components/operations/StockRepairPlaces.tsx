import { Link, useLocation, useNavigate } from "react-router-dom";
import { useBoardMachine } from "./StockMachineField";
import { useMachineBoardWork } from "./stockRepairData";
import { getStatus } from "@/types/operations";
import { useUserRole } from "@/hooks/useUserRole";

/** 재고 기계 수리가 같이 보이는 곳: 작업현황판의 이 작업 · 중고 매물 (수리 수정 창에서 바로 간다) */
export function StockRepairPlaces({ machineId, canLeave = () => true }: { machineId: string; /** 저장 안 한 내용이 있으면 물어본다 */ canLeave?: () => boolean | Promise<boolean> }) {
  const navigate = useNavigate();
  const go = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    const answer = canLeave();
    if (answer === true) return;
    // Link가 먼저 이동하지 않도록 확인을 기다리기 전에 막는다.
    e.preventDefault();
    const { pathname, search, hash, href } = e.currentTarget;
    const newTab = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!(await answer)) return;
    if (newTab) window.open(href, "_blank", "noopener");
    else navigate({ pathname, search, hash });
  };
  const { hasPermission } = useUserRole();
  const { pathname } = useLocation();
  const { data: work } = useMachineBoardWork(machineId);
  const { data: machine } = useBoardMachine(machineId);
  // 지금 보고 있는 화면으로 가는 길은 뺀다
  const board = pathname === "/dashboard/operations" ? null : work;
  const used = pathname !== "/used-machines" && machine?.machine_type === "중고기계" && machine.status === "재고중" && hasPermission("view_machines");
  if (!board && !used) return null;
  const cls = "inline-flex min-h-9 items-center rounded-lg border bg-card px-2.5 text-xs font-semibold text-primary";
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1">
      <span className="text-xs text-muted-foreground">같이 보이는 곳</span>
      {board?.row._id && <Link className={cls} onClick={go} to={`/dashboard/operations?row=${board.row._id}`}>작업현황판 {board.row._branch} · {getStatus(board.row)}</Link>}
      {used && <Link className={cls} onClick={go} to={`/used-machines?machine=${machineId}`}>중고 매물 · 원가</Link>}
    </div>
  );
}
