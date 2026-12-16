import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import RepairInputModal from "@/components/RepairInputModal";
import RepairEditDialog from "@/components/RepairEditDialog";
import { PartPhotoDialog, type PhotoPartLine } from "@/components/operations/PartPhotoDialog";
import { useMe } from "@/hooks/useMyAttendance";
import { onsiteRepairPrefill, visitWorkDate, visitsForParts } from "@/lib/onsiteRepair";
import type { OnsiteVisit } from "@/lib/onsiteVisits";
import { cn } from "@/lib/utils";
import { findForVisit } from "./OnsiteRepairDialog";

const db = supabase as any;
const today = () => new Date().toISOString().slice(0, 10);

type PickVisit = Pick<OnsiteVisit, "id" | "status" | "customer_name" | "machine" | "model" | "technician" | "scheduled_on" | "completed_on" | "updated_at" | "repair_id" | "no_repair_reason" | "branch">;

/** 부품을 넣을 방문 건: 안 끝낸 건 + 최근 30일 안에 끝낸 건 (내 담당이 위) */
export function useVisitsForParts(enabled: boolean) {
  const { data: me } = useMe();
  const q = useQuery({
    queryKey: ["visits-for-parts"],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10);
      const { data, error } = await db.from("onsite_visits")
        .select("id, status, customer_name, machine, model, technician, scheduled_on, completed_on, updated_at, repair_id, no_repair_reason, branch")
        .or(`status.neq.완료,completed_on.gte.${since},updated_at.gte.${since}`)
        .order("updated_at", { ascending: false }).limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []) as PickVisit[];
    },
  });
  const rows = useMemo(() => visitsForParts(q.data ?? [], me?.name, today()), [q.data, me?.name]);
  return { rows, isLoading: q.isLoading };
}

/** 사진 속 부품을 넣을 방문 건 고르기 */
export function VisitPicker({ onPick }: { onPick: (id: string) => void }) {
  const { rows, isLoading } = useVisitsForParts(true);
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const shown = (t ? rows.filter((r) => [r.customer_name, r.machine, r.model, r.technician].some((v) => (v ?? "").toLowerCase().includes(t))) : rows).slice(0, 60);
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="손님·기계·기사로 찾기" className="pl-9 h-10" />
      </div>
      {isLoading ? <p className="py-6 text-center text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" />방문 건 불러오는 중…</p>
        : !shown.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t ? "찾는 방문 건이 없어요" : "진행 중이거나 최근에 끝낸 방문 건이 없어요"}</p>
        : (
          <ul className="max-h-72 overflow-y-auto divide-y rounded-xl border">
            {shown.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onPick(r.id)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-muted/50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{r.customer_name}
                      {r.mine && <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">내 담당</span>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[visitWorkDate(r).slice(5).replace("-", "/"), [r.machine, r.model].filter(Boolean).join(" "), r.technician].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px]",
                    r.repair_id ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>
                    {r.repair_id ? "수리 이력 있음" : r.status}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

/**
 * 방문 건 하나에 사진으로 부품 넣기: 라벨 사진을 읽어(PartPhotoDialog) 고른 부품을
 * 아직 수리 이력이 없으면 새 수리 입력 창(방문 내용·고객·기계를 채워서)에, 있으면 그 수리 이력 수정 창에 넣는다.
 * 저장은 늘 직원이 수리 창에서 확인한 뒤에 되고, 새로 저장한 수리는 이 방문 건과 이어진다(원장 청구·재고 차감).
 */
export function VisitPhotoParts({ visitId, photos, onClose }: { visitId: string | null; photos?: File[] | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [parts, setParts] = useState<PhotoPartLine[] | null>(null);
  // 「넣기」 뒤에 사진 창이 스스로 닫힐 때 전체를 닫지 않게 (그 순간엔 parts가 아직 옛 값)
  const added = useRef(false);

  const { data, isLoading } = useQuery({
    queryKey: ["visit-photo-parts", visitId],
    enabled: !!visitId,
    staleTime: 0,
    queryFn: async () => {
      const { data: v, error } = await db.from("onsite_visits").select("*").eq("id", visitId).maybeSingle();
      if (error) throw new Error(error.message);
      if (!v) return null;
      const visit = v as OnsiteVisit;
      const found = await findForVisit(visit);
      // 이미 이어진 수리: 수정 창에 넘길 전체 행 + 이미 넣은 부품 번호
      let repair: Record<string, unknown> | null = null;
      let codes: string[] = [];
      if (visit.repair_id) {
        const { data: r } = await db.from("repairs").select("*, machines(model_name, serial_number)").eq("id", visit.repair_id).maybeSingle();
        repair = r ?? null;
        const { data: rp } = await db.from("repair_parts").select("parts(part_number)").eq("repair_id", visit.repair_id);
        codes = ((rp ?? []) as { parts: { part_number: string | null } | null }[]).map((x) => x.parts?.part_number ?? "").filter(Boolean);
      }
      return { visit, found, repair, codes };
    },
  });

  const prefill = useMemo(() => {
    if (!data?.visit || !parts) return null;
    return { ...onsiteRepairPrefill(data.visit, { customerId: data.found.customer?.id, machineId: data.found.machine?.id }), parts };
    // 같은 방문·같은 부품이면 같은 객체 (새 객체면 수리 입력 창이 처음으로 돌아간다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.visit?.id, data?.found.customer?.id, data?.found.machine?.id, parts]);

  if (!visitId) return null;
  if (isLoading) return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"><Loader2 className="h-6 w-6 animate-spin text-white" /></div>;
  if (!data) return null;
  const { visit, repair, codes } = data;

  const close = () => { added.current = false; setParts(null); onClose(); };

  /** 새로 저장한 수리를 이 방문 건과 잇는다 (고객이 비어 있으면 그 기계 주인으로) */
  const link = async (repairId: string) => {
    let customerId = visit.customer_id;
    if (!customerId) {
      const { data: r } = await db.from("repairs").select("machine_id, machines(customer_id)").eq("id", repairId).maybeSingle();
      customerId = r?.machines?.customer_id ?? data.found.customer?.id ?? null;
    }
    const { error } = await db.from("onsite_visits").update({ repair_id: repairId, no_repair_reason: null, customer_id: customerId ?? null }).eq("id", visit.id);
    if (error) {
      toast.error(`수리는 저장했는데 방문 건과 잇지 못했어요: ${/duplicate|repair_id_key/i.test(error.message) ? "이 수리 이력은 벌써 다른 방문 건에 이어져 있어요" : error.message}`);
    } else {
      toast.success("방문 건과 수리 이력을 이었어요");
    }
    for (const k of ["onsite-visits", "onsite-repair-find", "perf-onsite", "visits-for-parts", "my-assigned-work"]) qc.invalidateQueries({ queryKey: [k] });
  };

  const target = `방문수리 · ${visit.customer_name}${[visit.machine, visit.model].filter(Boolean).length ? ` · ${[visit.machine, visit.model].filter(Boolean).join(" ")}` : ""}${repair ? " (수리 이력에 더하기)" : ""}`;

  return (
    <>
      <PartPhotoDialog
        open={!parts}
        onOpenChange={(v) => { if (!v && !added.current) close(); }}
        initialFiles={photos}
        existingCodes={codes}
        target={target}
        onAdd={async (lines) => { added.current = true; setParts(lines); }}
      />
      {parts && (repair ? (
        <RepairEditDialog open onOpenChange={(v) => { if (!v) close(); }} repair={repair} addParts={parts} />
      ) : (
        <RepairInputModal
          open
          onOpenChange={(v) => { if (!v) close(); }}
          draftPrefill={prefill}
          onCreated={(id) => void link(id)}
        />
      ))}
    </>
  );
}
