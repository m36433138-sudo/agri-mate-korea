import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Link2, Plus, Unlink, Wrench } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import RepairInputModal from "@/components/RepairInputModal";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatPrice } from "@/lib/formatters";
import type { OnsiteVisit } from "@/lib/onsiteVisits";
import {
  NO_REPAIR_REASONS, gapLabel, onsiteRepairPrefill, phoneLikePattern, pickVisitMachine, repairCandidates,
  resolveVisitCustomer, visitWorkDate, type CustomerOption, type MachineOption,
} from "@/lib/onsiteRepair";
import { cn } from "@/lib/utils";

const db = supabase as any;

export type Found = {
  customer: CustomerOption | null;
  how: string | null;
  machines: MachineOption[];
  machine: MachineOption | null;
  candidates: { id: string; repair_date: string; total_cost: number | null; repair_content: string | null; machine_id: string; gap: number; is_free_service: boolean | null }[];
  linked: { id: string; repair_date: string; total_cost: number | null; repair_content: string | null; machine_id: string; is_free_service: boolean | null } | null;
};

/** 방문 건의 고객·기계·가까운 수리 이력 찾기 */
export async function findForVisit(v: OnsiteVisit): Promise<Found> {
  const linked = v.repair_id
    ? ((await db.from("repairs").select("id, repair_date, total_cost, repair_content, machine_id, is_free_service").eq("id", v.repair_id).maybeSingle()).data ?? null)
    : null;

  // 고객 후보: 이어진 고객 + 전화번호가 닮은 고객 + 이름이 같은 고객
  const ors: string[] = [];
  if (v.customer_id) ors.push(`id.eq.${v.customer_id}`);
  const pat = phoneLikePattern(v.phone);
  if (pat) ors.push(`phone.ilike.${pat}`);
  const name = v.customer_name.trim().replace(/[,()"\\]/g, " ").trim();
  if (name) ors.push(`name.eq."${name}"`);
  const { data: cands } = ors.length ? await db.from("customers").select("id, name, phone").or(ors.join(",")).limit(30) : { data: [] };
  const hit = resolveVisitCustomer(v, (cands ?? []) as CustomerOption[]);
  if (!hit) return { customer: null, how: null, machines: [], machine: null, candidates: [], linked };

  const { data: ms } = await db.from("machines").select("id, model_name, serial_number, machine_type").eq("customer_id", hit.customer.id).order("model_name");
  const machines = (ms ?? []) as MachineOption[];
  const machine = pickVisitMachine(machines, v);

  let candidates: Found["candidates"] = [];
  if (machines.length && !v.repair_id) {
    const day = visitWorkDate(v);
    const from = new Date(Date.parse(day) - 14 * 86_400_000).toISOString().slice(0, 10);
    const to = new Date(Date.parse(day) + 14 * 86_400_000).toISOString().slice(0, 10);
    const { data: rs } = await db.from("repairs").select("id, repair_date, total_cost, repair_content, machine_id, is_free_service")
      .in("machine_id", machines.map((m) => m.id)).gte("repair_date", from).lte("repair_date", to);
    const ids = (rs ?? []).map((r: { id: string }) => r.id);
    const { data: taken } = ids.length ? await db.from("onsite_visits").select("repair_id").in("repair_id", ids) : { data: [] };
    candidates = repairCandidates(rs ?? [], day, new Set((taken ?? []).map((t: { repair_id: string }) => t.repair_id)));
  }
  return { customer: hit.customer, how: hit.how, machines, machine, candidates, linked };
}

type Props = {
  visit: OnsiteVisit | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** 수리 이력을 새로 넣을 수 있는지 (manage_repairs) */
  canAddRepair: boolean;
};

/**
 * 끝낸 방문수리를 수리 이력으로 정리: 새로 넣기 / 이미 넣은 수리와 잇기 / 기록 필요 없음.
 * 수리 이력이 있어야 거래 원장 청구·부품 재고 차감이 된다.
 */
export function OnsiteRepairDialog({ visit, open, onOpenChange, canAddRepair }: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [repairOpen, setRepairOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: found, isLoading } = useQuery({
    queryKey: ["onsite-repair-find", visit?.id, visit?.repair_id, visit?.customer_id],
    enabled: open && !!visit,
    queryFn: () => findForVisit(visit!),
  });

  // 열 때마다 새 객체면 수리 입력 창이 계속 처음으로 돌아가니 한 번 만든 값을 쓴다
  const prefill = useMemo(
    () => (visit ? onsiteRepairPrefill(visit, { customerId: found?.customer?.id, machineId: found?.machine?.id }) : null),
    // 방문 목록이 다시 불려 와도(실시간) 쓰던 수리 입력이 지워지지 않게 id로만 다시 만든다
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visit?.id, found?.customer?.id, found?.machine?.id],
  );

  if (!visit) return null;
  const v = visit;
  const machineLabel = (id: string) => {
    const m = found?.machines.find((x) => x.id === id);
    return m ? m.model_name : "";
  };

  const update = async (change: Record<string, unknown>, done: string) => {
    setBusy(true);
    const { error } = await db.from("onsite_visits").update(change).eq("id", v.id);
    setBusy(false);
    if (error) {
      const dup = /onsite_visits_repair_id_key|duplicate/i.test(error.message);
      toast({ title: "저장하지 못했어요", description: dup ? "이 수리 이력은 벌써 다른 방문 건에 이어져 있어요." : error.message, variant: "destructive" });
      return false;
    }
    qc.invalidateQueries({ queryKey: ["onsite-visits"] });
    qc.invalidateQueries({ queryKey: ["onsite-repair-find"] });
    qc.invalidateQueries({ queryKey: ["perf-onsite"] });
    toast({ title: done });
    return true;
  };

  /** 수리와 잇기: 방문 건의 고객도 그 수리 기계의 주인으로 맞춘다 */
  const link = async (repairId: string, machineId?: string | null) => {
    let customerId = v.customer_id;
    if (!customerId && machineId) {
      const { data: m } = await db.from("machines").select("customer_id").eq("id", machineId).maybeSingle();
      customerId = m?.customer_id ?? found?.customer?.id ?? null;
    }
    const ok = await update({ repair_id: repairId, no_repair_reason: null, customer_id: customerId ?? null }, "수리 이력과 이었어요");
    if (ok) onOpenChange(false);
  };

  /** 새 수리를 저장했다: 방문 건 연결은 같은 저장에서 끝났으니 목록만 새로 읽는다 (못 이었으면 수리 창이 알린다) */
  const onCreated = (_id: string, linked: boolean) => {
    if (linked) toast({ title: "수리 이력과 이었어요" });
    for (const k of ["onsite-visits", "onsite-repair-find", "perf-onsite"]) qc.invalidateQueries({ queryKey: [k] });
    onOpenChange(false);
  };

  return (
    <>
      <Dialog open={open && !repairOpen} onOpenChange={onOpenChange}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[90vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Wrench className="h-5 w-5" />수리 기록 남기기</DialogTitle>
            <DialogDescription>
              방문수리는 수리 이력으로 남겨야 거래 원장에 청구되고 쓴 부품이 재고에서 빠져요.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-2xl bg-muted/50 px-4 py-3 text-sm space-y-0.5">
            <p className="font-bold text-base">{v.customer_name}</p>
            <p className="text-muted-foreground">
              {[v.machine, v.model].filter(Boolean).join(" ") || "기계 안 적음"} · {visitWorkDate(v).slice(5).replace("-", "/")} 일함{v.technician ? ` · 기사 ${v.technician}` : ""}
            </p>
            {isLoading ? <p className="text-xs text-muted-foreground pt-1">고객을 찾는 중…</p>
              : found?.customer ? (
                <p className="text-xs pt-1"><span className="text-emerald-700 dark:text-emerald-400 font-semibold">고객 {found.customer.name}</span>
                  <span className="text-muted-foreground"> · {found.how === "연결됨" ? "이어진 고객" : `${found.how}로 찾음`}{found.machine ? ` · 기계 ${found.machine.model_name}` : found.machines.length ? ` · 기계 ${found.machines.length}대 중 골라요` : " · 등록 기계 없음"}</span></p>
              ) : <p className="text-xs text-amber-700 dark:text-amber-400 pt-1">등록된 고객을 못 찾았어요. 수리 입력 창에서 고객을 고르거나 새로 등록해 주세요.</p>}
          </div>

          {/* 이미 이어진 수리 */}
          {found?.linked ? (
            <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/5 p-3 space-y-2">
              <p className="text-sm font-semibold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-4 w-4" />수리 이력과 이어져 있어요</p>
              <p className="text-sm">{found.linked.repair_date} · {found.linked.is_free_service ? "무상" : formatPrice(Number(found.linked.total_cost) || 0)}</p>
              {found.linked.repair_content && <p className="text-xs text-muted-foreground line-clamp-2">{found.linked.repair_content}</p>}
              <div className="flex gap-2">
                <Button asChild size="sm" variant="outline" className="rounded-full"><Link to={`/machines/${found.linked.machine_id}`}>기계 상세에서 보기</Link></Button>
                <Button size="sm" variant="ghost" className="rounded-full gap-1 text-muted-foreground" disabled={busy}
                  onClick={async () => { if (await confirmAction("이 방문 건과 수리 이력의 연결을 끊을까요? (수리 이력은 그대로 남아요)", "discard")) void update({ repair_id: null }, "연결을 끊었어요"); }}>
                  <Unlink className="h-3.5 w-3.5" />연결 끊기
                </Button>
              </div>
            </div>
          ) : v.no_repair_reason ? (
            <div className="rounded-2xl border p-3 space-y-2">
              <p className="text-sm"><span className="font-semibold">기록 필요 없음</span> · {v.no_repair_reason}</p>
              <Button size="sm" variant="outline" className="rounded-full" disabled={busy} onClick={() => void update({ no_repair_reason: null }, "다시 「수리 기록 없음」으로 돌렸어요")}>되돌리기</Button>
            </div>
          ) : (
            <>
              {canAddRepair ? (
                <Button className="w-full h-12 rounded-xl gap-1.5 text-base" disabled={isLoading} onClick={() => setRepairOpen(true)}>
                  <Plus className="h-5 w-5" />수리 이력 새로 넣기
                </Button>
              ) : (
                <p className="text-sm text-muted-foreground rounded-2xl border border-dashed px-3 py-2">수리 이력을 넣을 권한이 없어요. 사무실에 「수리 기록 없음」 건을 넣어 달라고 해 주세요.</p>
              )}

              {!!found?.candidates.length && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold">이미 넣은 수리가 있나요? <span className="font-normal text-muted-foreground">이 고객의 가까운 날 수리</span></p>
                  {found.candidates.slice(0, 5).map((r) => (
                    <div key={r.id} className="rounded-2xl border p-3 flex items-start gap-3">
                      <div className="flex-1 min-w-0 text-sm">
                        <p className="font-medium">{r.repair_date.slice(5).replace("-", "/")} <span className="text-xs text-muted-foreground">({gapLabel(r.gap)})</span> · {machineLabel(r.machine_id)}</p>
                        <p className="text-xs text-muted-foreground line-clamp-2">{r.repair_content || "내용 없음"}</p>
                        <p className="text-xs font-semibold tabular-nums mt-0.5">{r.is_free_service ? "무상" : formatPrice(Number(r.total_cost) || 0)}</p>
                      </div>
                      <Button size="sm" variant="secondary" className="rounded-full gap-1 shrink-0" disabled={busy} onClick={() => void link(r.id, r.machine_id)}>
                        <Link2 className="h-3.5 w-3.5" />잇기
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 pt-1">
                <p className="text-sm font-semibold">수리 기록이 필요 없나요?</p>
                <div className="flex flex-wrap gap-1.5">
                  {NO_REPAIR_REASONS.map((r) => (
                    <button key={r} type="button" onClick={() => setReason(r)}
                      className={cn("rounded-full border px-3 py-1.5 text-xs", reason === r ? "border-primary bg-primary/10 text-primary font-semibold" : "hover:bg-muted")}>{r}</button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 200))} placeholder="이유 (직접 적어도 돼요)" className="h-10" />
                  <Button variant="outline" className="shrink-0" disabled={busy || !reason.trim()}
                    onClick={async () => { if (await update({ no_repair_reason: reason.trim(), repair_id: null }, "「기록 필요 없음」으로 정리했어요")) { setReason(""); onOpenChange(false); } }}>
                    기록 없이 정리
                  </Button>
                </div>
              </div>
            </>
          )}

          <Button variant="ghost" className="w-full text-muted-foreground" onClick={() => onOpenChange(false)}>나중에 할게요</Button>
        </DialogContent>
      </Dialog>

      <RepairInputModal
        open={repairOpen}
        onOpenChange={setRepairOpen}
        draftPrefill={repairOpen ? prefill : null}
        onCreated={onCreated}
      />
    </>
  );
}
