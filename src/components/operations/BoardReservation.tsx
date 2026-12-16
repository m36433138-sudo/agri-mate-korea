import { Link } from "react-router-dom";
import { PackageCheck, Truck } from "lucide-react";
import { useBoardReservations, type BoardReservation } from "@/components/operations/stockBoardData";
import { prepChipLabel, readPrepItems } from "@/lib/boardPrep";
import { cn } from "@/lib/utils";

const where = (r: BoardReservation) => [r.branch, r.statusLabel].filter(Boolean).join(" · ");

/**
 * 기계 상세: 작업현황판에서 출고 준비 중인 재고 기계면 「출고 예정 → 손님」을 보여 준다.
 * 새 기계는 손님이 바뀔 수 있어 판매 처리는 출고할 때 한다 — 그 전엔 손님만 정해 둔다.
 */
export function MachineBoardReservation({ machineId, className }: { machineId: string; className?: string }) {
  const { data = [] } = useBoardReservations();
  const r = data.find((x) => x.machineId === machineId);
  if (!r) return null;
  const items = readPrepItems(r.prep);
  return (
    <Link to="/dashboard/operations" className={cn("mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm hover:bg-emerald-500/15 print:hidden", className)}>
      <Truck className="h-4 w-4 text-emerald-700 dark:text-emerald-300" />
      {r.buyerId ? (
        <span className="font-semibold text-emerald-800 dark:text-emerald-200">{r.buyerName ?? "(이름 없음)"} 님께 출고 예정</span>
      ) : (
        <span className="font-semibold text-emerald-800 dark:text-emerald-200">출고 준비 중 · 손님 아직 안 정함</span>
      )}
      <span className="text-xs text-muted-foreground">작업현황판 {where(r)}{items?.length ? ` · ${prepChipLabel(items)}` : ""} · 판매 처리는 출고할 때 해요</span>
    </Link>
  );
}

/** 고객 상세: 이 손님에게 나갈(출고 손님으로 정해 둔) 재고 기계 */
export function CustomerBoardReservations({ customerId }: { customerId: string }) {
  const { data = [] } = useBoardReservations();
  const mine = data.filter((r) => r.buyerId === customerId);
  if (!mine.length) return null;
  return (
    <div className="mb-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
      <p className="text-sm font-semibold flex items-center gap-1.5 text-emerald-800 dark:text-emerald-200">
        <PackageCheck className="h-4 w-4" />출고 기다리는 기계 ({mine.length})
      </p>
      <p className="text-xs text-muted-foreground">작업현황판에서 이 손님에게 나가기로 정해 둔 기계예요. 출고 완료 때 판매 처리돼요 (그 전엔 손님을 바꿀 수 있어요).</p>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {mine.map((r) => {
          const items = readPrepItems(r.prep);
          return (
            <li key={r.rowId}>
              <Link to={`/machines/${r.machineId}`} className="block rounded-lg border bg-card px-3 py-2 hover:bg-muted/50 transition-colors">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium [overflow-wrap:anywhere]">{r.machine?.model_name ?? "재고 기계"}</span>
                  {r.machine?.machine_type && <span className="text-[11px] text-muted-foreground">{r.machine.machine_type}</span>}
                </span>
                {r.machine?.serial_number && <span className="block text-xs font-mono text-muted-foreground [overflow-wrap:anywhere]">{r.machine.serial_number}</span>}
                <span className="block text-xs text-muted-foreground">작업현황판 {where(r)}{items?.length ? ` · ${prepChipLabel(items)}` : ""}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
