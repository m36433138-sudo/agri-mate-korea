import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Plus } from "lucide-react";
import RepairEditDialog from "@/components/RepairEditDialog";
import { COST_QUERY_KEYS, type StockRepairDetail } from "@/components/machines/costData";
import { StockRepairList } from "@/components/machines/StockRepairList";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { RepairDraft, RepairDraftPart } from "@/hooks/useRepairDrafts";
import { useUserRole } from "@/hooks/useUserRole";
import { usedQty, type TakenPart } from "@/lib/draftParts";
import { invalidateRepairViews } from "@/lib/serviceLinks";
import { missingDraftParts, repairDone, repairFill, repairPrepItem, repairToConfirm, repairsTotal } from "@/lib/stockRepairs";
import { getStatus, type SheetRow } from "@/types/operations";
import { confirmBoardRepair, releaseBoardRepair } from "./stockRepairData";

type Props = {
  row: SheetRow; repairs: StockRepairDetail[]; draft: RepairDraft | null; parts: RepairDraftPart[];
  /** 현황판에 적은 기사 · 사용시간 (수리이력이 비어 있으면 채워 준다) */
  technician: string; hours: number | null;
  /** 중고기계면 매물 창으로 가는 길을 보인다 */
  used: boolean;
  /** 잇기·풀기를 한 뒤 다시 읽기 */
  onChanged: () => void;
  /** 이 기계 수리를 더 적기 (수리 등록 창) */
  onAdd?: () => void;
};
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const names = (list: { part_name: string; part_code: string | null }[]) => list.slice(0, 4).map((p) => p.part_name || p.part_code).join(", ") + (list.length > 4 ? ` 외 ${list.length - 4}개` : "");

/**
 * 작업현황판 「수리 내역」 위쪽: 이 재고 기계에 올라간 수리 전부 (수리이력·중고기계에서 적은 것까지).
 * 수리가 끝나면 여기서 「맞아요」를 눌러 이 작업의 수리로 확인한다. 비어 있는 기사·시간은 현황판에 적은 것으로 채운다.
 */
export function StockRepairPanel({ row, repairs, draft, parts, technician, hours, used, onChanged, onAdd }: Props) {
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useUserRole();
  const canEdit = isAdmin || hasPermission("edit_repairs");
  const linkedId = draft?.repair_id ?? null, target = repairToConfirm(repairs, linkedId);
  const [edit, setEdit] = useState<{ repair: StockRepairDetail; add?: TakenPart[] } | null>(null);
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  if (!target) return null;

  const fill = repairFill(target, { technician, hours }), prep = repairPrepItem(row._prepChecks), done = repairDone(getStatus(row));
  const missing = linkedId ? [] : missingDraftParts(parts, target);
  const checks = [
    fill.technician && { key: "tech", label: <>비어 있는 담당 기사를 <b>{fill.technician}</b>으로 채우기</> },
    fill.hours && { key: "hours", label: <>비어 있는 사용시간을 <b>{fill.hours.toLocaleString("ko-KR")}Hr</b>로 채우기</> },
    prep && { key: "prep", label: <>출고 전 할 일 <b>「{prep.label}」</b>도 끝낸 것으로</> },
  ].filter((x): x is { key: string; label: JSX.Element } => !!x);
  const refresh = () => {
    for (const k of ["repair-drafts", "sheets", "operation-row", "board-reservations"]) qc.invalidateQueries({ queryKey: [k] });
    for (const k of COST_QUERY_KEYS) qc.invalidateQueries({ queryKey: [k] });
    invalidateRepairViews(qc);
    onChanged();
  };
  const run = async (work: () => Promise<string>, fail: string) => {
    setBusy(true);
    try { toast.success(await work()); refresh(); } catch (e) { toast.error(fail, { description: (e as Error).message }); } finally { setBusy(false); }
  };
  const confirm = () => run(async () => {
    if (!row._id) throw new Error("새로고침한 뒤 다시 눌러 주세요.");
    const r = await confirmBoardRepair({
      row_id: row._id, repair_id: target.id, technician: off.tech ? null : fill.technician, hours: off.hours ? null : fill.hours, prep_key: off.prep ? null : prep?.k,
    });
    return r.fill_skipped ? "확인했어요. 기사·시간은 수리이력을 고칠 권한이 있는 분이 채워 주세요" : "이 작업의 수리로 확인했어요";
  }, "확인을 저장하지 못했어요");

  return (
    <section className="space-y-2.5" aria-label="이 기계 수리 기록">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold">이 기계 수리 기록</h3>
        <span className="text-sm font-bold tabular-nums">{repairs.length > 1 && <span className="mr-1 font-normal text-muted-foreground">{repairs.length}건</span>}{won(repairsTotal(repairs))}</span>
      </div>
      <StockRepairList repairs={repairs} linkedId={linkedId} onEdit={canEdit ? (repair) => setEdit({ repair }) : undefined} />

      {linkedId ? (
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />확인한 기록이에요. 이 기계 원가에 들어가 있어요.
          {draft && <button type="button" className="min-h-9 px-1 text-muted-foreground underline underline-offset-2" disabled={busy}
            onClick={() => void run(async () => { await releaseBoardRepair(draft.id); return "확인을 풀었어요. 수리 기록은 그대로 있어요"; }, "확인을 풀지 못했어요")}>확인 풀기</button>}
        </p>
      ) : (
        <div className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <p className="font-semibold">{done ? "수리가 끝났어요. 이 기록이 맞나요?" : "이미 올라간 수리예요. 이 작업에서 한 것이 맞나요?"}</p>
          {checks.length > 0 && (
            <div className="space-y-0.5">
              {checks.map((c) => (
                <label key={c.key} className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
                  <Checkbox checked={!off[c.key]} onCheckedChange={(v) => setOff((o) => ({ ...o, [c.key]: v !== true }))} /><span>{c.label}</span>
                </label>
              ))}
            </div>
          )}
          {missing.length > 0 && (
            <div className="space-y-1.5 text-[13px]">
              <p className="flex gap-1.5 text-amber-800 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>현황판에 적은 부품 {missing.length}개가 수리 기록에는 없어요: {names(missing)}</span></p>
              {canEdit && <Button type="button" size="sm" variant="outline" className="bg-card" onClick={() => setEdit({ repair: target, add: missing })}>수리 기록에 넣기</Button>}
            </div>
          )}
          <Button type="button" className="h-11 w-full" disabled={busy} onClick={() => void confirm()}>{busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-4 w-4" />}맞아요, 확인했어요</Button>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {onAdd && <Button type="button" size="sm" variant="outline" className="h-9 gap-1" onClick={onAdd}><Plus className="h-3.5 w-3.5" />수리 더 넣기</Button>}
        {used && hasPermission("view_machines") && <Button asChild size="sm" variant="outline" className="h-9 gap-1"><Link to={`/used-machines?machine=${row._machineId}`}><ExternalLink className="h-3.5 w-3.5" />중고 매물 · 원가</Link></Button>}
        {hasPermission("view_machines") && <Button asChild size="sm" variant="outline" className="h-9 gap-1"><Link to={`/machines/${row._machineId}`}><ExternalLink className="h-3.5 w-3.5" />기계 상세</Link></Button>}
      </div>

      {edit && <RepairEditDialog open onOpenChange={(v) => { if (!v) setEdit(null); }} repair={edit.repair} branch={row._branch}
        addParts={edit.add?.map((p) => ({ part_code: p.part_code ?? "", part_name: p.part_name, quantity: usedQty(p), unit_price: p.unit_price })) ?? null} />}
    </section>
  );
}
