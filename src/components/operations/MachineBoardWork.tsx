import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { draftHasContent } from "@/lib/stockRepairs";
import { cn } from "@/lib/utils";
import { getStatus } from "@/types/operations";
import { BoardRowDraft } from "./BoardRowDraft";
import { RowFormModal } from "./RowFormModal";
import { useMachineBoardWork } from "./stockRepairData";

/**
 * 재고 기계 ↔ 작업현황판: 올라가 있으면 지금 단계와 「수리 내역」, 없으면 「작업현황판에 올리기」.
 * 판매 처리나 중고 인수를 다시 하지 않고도 재고 기계를 바로 수리 작업으로 올린다.
 */
export function MachineBoardWork({ machineId, storageLocation, className, hideWhenOn }: {
  machineId: string; storageLocation?: string | null; className?: string;
  /** 이미 올라간 기계면 아무것도 안 보인다 (기계 상세는 「출고 준비 중」 줄이 따로 있다) */
  hideWhenOn?: boolean;
}) {
  const qc = useQueryClient();
  const { data, isLoading } = useMachineBoardWork(machineId);
  const [draft, setDraft] = useState(false), [add, setAdd] = useState(false);
  if (isLoading || (hideWhenOn && data)) return null;
  const refresh = () => {
    for (const k of ["repair-drafts", "sheets", "board-reservations", "sale-costs", "stock-costs"]) qc.invalidateQueries({ queryKey: [k] });
  };
  const row = data?.row, waiting = draftHasContent(data?.draft);
  return (
    <>
      {row ? (
        <button type="button" onClick={() => setDraft(true)} className={cn("flex min-h-11 w-full items-center gap-2 rounded-xl border bg-card px-3 py-2 text-left text-sm hover:bg-muted/50", className)}>
          <ClipboardList className="h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">작업현황판 {row._branch} · {getStatus(row)}</span>
            <span className="block truncate text-xs text-muted-foreground">{waiting ? "적어 둔 수리 내용이 아직 수리이력에 안 올라갔어요" : row.수리기사 ? `담당 ${row.수리기사}` : "담당 기사 안 정함"}</span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-primary">수리 내역</span>
        </button>
      ) : (
        <Button type="button" variant="outline" className={cn("h-11 gap-1.5", className)} onClick={() => setAdd(true)}><Plus className="h-4 w-4" />작업현황판에 올리기</Button>
      )}
      {draft && row?._id && <BoardRowDraft rowId={row._id} onClose={() => { setDraft(false); refresh(); }} />}
      {add && <RowFormModal open onClose={() => setAdd(false)} onSuccess={refresh} branch={(storageLocation ?? "").includes("강진") ? "강진" : "장흥"} stockMachineId={machineId} />}
    </>
  );
}
