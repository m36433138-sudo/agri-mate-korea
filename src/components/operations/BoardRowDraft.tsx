import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { useMe } from "@/hooks/useMyAttendance";
import { isMine } from "@/lib/assignments";
import { dbToSheetRow } from "@/lib/operationRows";
import { cn } from "@/lib/utils";
import { useBoardRepairInput } from "./BoardRepairInput";
import { RepairDraftModal } from "./RepairDraftModal";

const db = supabase as any;

/** 작업현황판 한 줄의 수리내역(가져간 부품)을 다른 화면(홈·내 업무·중고 매물)에서 연다. 사진을 주면 바로 「사진으로 부품 넣기」 */
export function BoardRowDraft({ rowId, photos, onClose }: { rowId: string | null; photos?: File[] | null; onClose: () => void }) {
  // 수리이력으로 넘기면 수리 내역 창은 닫고, 수리 등록 창이 끝날 때 전체를 닫는다
  const [moving, setMoving] = useState(false), going = useRef(false);
  const done = () => { going.current = false; setMoving(false); onClose(); };
  const input = useBoardRepairInput(done);
  const { data: row, isLoading } = useQuery({
    queryKey: ["operation-row", rowId],
    enabled: !!rowId,
    queryFn: async () => {
      const { data, error } = await db.from("operation_rows").select("*").eq("id", rowId).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? dbToSheetRow(data) : null;
    },
  });
  if (!rowId) return null;
  if (isLoading) return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"><Loader2 className="h-6 w-6 animate-spin text-white" /></div>;
  if (!row) return null;
  return (
    <>
      {!moving && (
        <RepairDraftModal open row={row} initialPhotos={photos}
          onClose={() => { if (going.current) setMoving(true); else onClose(); }}
          onTransferToRepair={(p) => { going.current = true; void input.transfer(p); }} />
      )}
      {input.dialog}
    </>
  );
}

export type OpenBoardRow = { id: string; branch: string; customer_name: string | null; machine: string | null; model: string | null; status_label: string | null; technician: string | null; updated_at: string | null };

/** 아직 출고 안 한 작업현황판 줄 (내 담당 먼저) */
export function useOpenBoardRows(enabled: boolean) {
  const { data: me } = useMe();
  const q = useQuery({
    queryKey: ["open-board-rows"],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db.from("operation_rows")
        .select("id, branch, customer_name, machine, model, status_label, technician, updated_at")
        .eq("is_completed", false).order("updated_at", { ascending: false }).limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []) as OpenBoardRow[];
    },
  });
  const rows = useMemo(() => {
    const list = (q.data ?? []).filter((r) => (r.customer_name ?? "").trim());
    return list.map((r) => ({ ...r, mine: !!me?.name && isMine(r.technician, me.name) })).sort((a, b) => Number(b.mine) - Number(a.mine));
  }, [q.data, me?.name]);
  return { rows, isLoading: q.isLoading };
}

/** 부품을 넣을 작업 고르기 (내 담당이 위, 손님·기계로 찾기) */
export function BoardRowPicker({ onPick }: { onPick: (id: string) => void }) {
  const { rows, isLoading } = useOpenBoardRows(true);
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const shown = (t ? rows.filter((r) => [r.customer_name, r.machine, r.model, r.technician].some((v) => (v ?? "").toLowerCase().includes(t))) : rows).slice(0, 60);
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="손님·기계·기사로 찾기" className="pl-9 h-10" />
      </div>
      {isLoading ? <p className="py-6 text-center text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" />작업 불러오는 중…</p>
        : !shown.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t ? "찾는 작업이 없어요" : "작업현황판에 진행 중인 작업이 없어요"}</p>
        : (
          <ul className="max-h-72 overflow-y-auto divide-y rounded-xl border">
            {shown.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onPick(r.id)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-muted/50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{r.customer_name}
                      {r.mine && <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">내 담당</span>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{[r.branch, [r.machine, r.model].filter(Boolean).join(" "), r.technician].filter(Boolean).join(" · ")}</p>
                  </div>
                  {r.status_label && <span className={cn("shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground")}>{r.status_label}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
