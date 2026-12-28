import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { db } from "@/components/partReceipts/receiptData";
import { notifyAssignees } from "@/lib/assignments";
import type { DayVisit, JobPatch } from "@/lib/boardJob";
import { callRpc } from "@/lib/callRpc";
import { mirrorToSheet, sheetNameOf } from "@/lib/operationRows";
import type { SheetRow } from "@/types/operations";

/** 「작업 챙기기」 저장: 보낸 칸만. 기사만 시트에도 있는 칸이라 백업에 같이 쓴다(H열) */
export function useSaveJob() {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const save = useCallback(async (row: SheetRow, patch: JobPatch, done?: string): Promise<boolean> => {
    if (!row._id) { toast.error("이 줄은 아직 전산에 저장되지 않았어요. 새로고침해 주세요"); return false; }
    setSaving(true);
    try {
      await callRpc("save_board_job", { p_row: row._id, p: patch });
      for (const queryKey of [["due"], ["my-assigned-work"]]) void qc.invalidateQueries({ queryKey });
      await qc.invalidateQueries({ queryKey: ["sheets", row._branch] });
      if (done) toast.success(done);
      if ("technician" in patch && (patch.technician ?? "") !== row.수리기사) {
        if (row._rowIndex > 0) void mirrorToSheet({ action: "updateCell", sheetName: sheetNameOf(row._branch), rowIndex: row._rowIndex, col: "H", value: patch.technician ?? "" });
        void notifyAssignees(patch.technician, row.수리기사, {
          title: `작업 배정 · ${row.손님성명}`, body: [row.기계, row.품목, row.손님요구사항].filter(Boolean).join(" · ").slice(0, 160), url: `/dashboard/operations?job=${row._id}`,
        });
      }
      return true;
    } catch (e) {
      toast.error("저장하지 못했어요", { description: (e as Error).message });
      return false;
    } finally { setSaving(false); }
  }, [qc]);
  return { save, saving };
}

export type BoardVisit = DayVisit & { customer_name: string | null; machine: string | null; model: string | null; address: string | null; branch: string | null };

/** 하루 일감에 같이 보여 줄 방문수리 (그날까지 잡혀 있고 아직 안 끝난 것) */
export function useDayVisits(until: string, enabled: boolean) {
  return useQuery<BoardVisit[]>({
    queryKey: ["onsite-visits", "board-day", until],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("onsite_visits").select("id, status, technician, scheduled_on, customer_name, machine, model, address, branch")
        .neq("status", "완료").lte("scheduled_on", until).order("scheduled_on").limit(300);
      if (error) throw new Error(error.message);
      return (data ?? []) as BoardVisit[];
    },
  });
}
