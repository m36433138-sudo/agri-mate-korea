import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeftRight, Combine, Link2, Loader2, Plus, Search, Unlink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { functionErrorMessage } from "@/lib/functionError";
import { isUnknownSerial } from "@/lib/machineValidation";
import { kindOf, mergeCountLines, mountProblem, needsSerialCheck, suggestKeep, type MachineKind } from "@/lib/machineKind";
import { cn } from "@/lib/utils";

/**
 * 본기계 ↔ 작업기 (machines.mounted_on, migration 0099).
 * 작업기도 기계관리의 한 줄이고, 「달린 기계」만 가리킨다. 주인이 같은 기계에만 달린다.
 */

const db = supabase;

export type MachineLite = {
  id: string;
  model_name: string;
  serial_number: string | null;
  manufacturer?: string | null;
  classification: string | null;
  kind?: string | null;
  status: string | null;
  machine_type?: string | null;
  customer_id: string | null;
  mounted_on?: string | null;
  entry_date?: string | null;
  sale_price?: number | null;
  storage_location?: string | null;
  created_at?: string;
};

const LITE = "id, model_name, serial_number, manufacturer, classification, kind, status, machine_type, customer_id, mounted_on, entry_date, sale_price, storage_location, created_at";
export const serialLabel = (s: string | null | undefined) => (!s || isUnknownSerial(s) ? "번호 확인 필요" : s);
const won = (n: number | null | undefined) => (n ? `${Math.round(n).toLocaleString("ko-KR")}원` : null);

export function invalidateMachineUnits(qc: QueryClient, ids: (string | null | undefined)[]) {
  for (const k of ["machines", "machine-units", "unit-candidates", "machine-host", "attachment-units", "stock-attachment-units", "mount-hosts", "used-listings", "stock-costs", "sale-costs", "sell-picker"]) {
    qc.invalidateQueries({ queryKey: [k] });
  }
  for (const id of ids) if (id) qc.invalidateQueries({ queryKey: ["machine", id] });
}

/** 이 기계에 달린 작업기 */
export function useMountedUnits(hostId: string | undefined) {
  return useQuery({
    queryKey: ["machine-units", hostId],
    enabled: !!hostId,
    queryFn: async () => {
      const { data, error } = await db.from("machines").select(LITE).eq("mounted_on", hostId).order("created_at");
      if (error) throw new Error(error.message);
      return (data ?? []) as MachineLite[];
    },
  });
}

export function useMountMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ hostId, unitId }: { hostId: string; unitId: string }) => {
      const { error } = await db.rpc("mount_machine", { p_host: hostId, p_unit: unitId });
      if (error) throw new Error(await functionErrorMessage(error));
      return { hostId, unitId };
    },
    onSuccess: ({ hostId, unitId }) => { invalidateMachineUnits(qc, [hostId, unitId]); toast.success("작업기를 달았어요"); },
    onError: (e: Error) => toast.error(`작업기를 달지 못했어요: ${e.message}`),
  });
}

export function useUnmountMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ unitId, hostId }: { unitId: string; hostId?: string | null }) => {
      const { error } = await db.rpc("unmount_machine", { p_unit: unitId });
      if (error) throw new Error(await functionErrorMessage(error));
      return { unitId, hostId };
    },
    onSuccess: ({ unitId, hostId }) => { invalidateMachineUnits(qc, [unitId, hostId]); toast.success("작업기를 뗐어요 (기계 기록은 그대로 있어요)"); },
    onError: (e: Error) => toast.error(`작업기를 떼지 못했어요: ${e.message}`),
  });
}

/** 주인이 같은 기계 후보 (재고는 재고끼리, 손님 것은 그 손님 것끼리) */
function useSameOwnerMachines(base: MachineLite, want: MachineKind, open: boolean) {
  return useQuery({
    queryKey: ["unit-candidates", base.id, want, base.customer_id, base.status],
    enabled: open,
    queryFn: async () => {
      let q = db.from("machines").select(LITE).eq("kind", want).neq("id", base.id).order("entry_date", { ascending: false, nullsFirst: false }).limit(300);
      q = base.customer_id ? q.eq("customer_id", base.customer_id) : q.is("customer_id", null).eq("status", base.status);
      if (want === "작업기") q = q.is("mounted_on", null);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return (data ?? []) as MachineLite[];
    },
  });
}

function PickMachineDialog({ base, want, open, onOpenChange }: { base: MachineLite; want: MachineKind; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [q, setQ] = useState("");
  useEffect(() => { if (open) setQ(""); }, [open]);
  const list = useSameOwnerMachines(base, want, open);
  const mount = useMountMachine();
  const rows = useMemo(() => {
    const t = q.trim().toUpperCase();
    return (list.data ?? []).filter((m) => !t || [m.model_name, m.serial_number, m.manufacturer, m.storage_location].some((s) => (s ?? "").toUpperCase().includes(t)));
  }, [list.data, q]);
  const owner = base.customer_id ? "이 손님" : base.status === "재고중" ? "재고" : "같은 상태";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{want === "작업기" ? "작업기 달기" : "기계에 달기"}</DialogTitle>
          <DialogDescription>
            {want === "작업기" ? `${owner} 작업기 중 아직 안 달린 것을 이 기계에 달아요.` : `${owner} 본기계 중에서 골라요. 주인이 같은 기계에만 달 수 있어요.`}
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="모델·제조번호·보관 위치" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto border rounded-lg">
          {list.isLoading ? <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />찾는 중…</p>
            : !rows.length ? <p className="py-6 text-center text-sm text-muted-foreground">{q ? "찾는 기계가 없어요." : want === "작업기" ? "달 수 있는 작업기가 없어요. 작업기를 먼저 기계로 등록해 주세요." : "달 수 있는 본기계가 없어요."}</p>
            : rows.map((m) => {
              const host = want === "작업기" ? base : m;
              const unit = want === "작업기" ? m : base;
              const problem = mountProblem(host, unit);
              return (
                <div key={m.id} className="flex items-center gap-2 px-3 py-2 border-b last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{m.model_name} <span className="text-xs font-normal text-muted-foreground">{m.classification ?? ""}</span></p>
                    <p className="text-xs text-muted-foreground truncate tabular-nums">
                      {serialLabel(m.serial_number)}{m.entry_date ? ` · 입고 ${m.entry_date}` : ""}{m.storage_location ? ` · ${m.storage_location}` : ""}{m.mounted_on ? " · 다른 기계에 달림" : ""}
                    </p>
                    {problem && <p className="text-[11px] text-amber-700 dark:text-amber-300">{problem}</p>}
                  </div>
                  <Button size="sm" variant="outline" className="shrink-0" disabled={!!problem || mount.isPending}
                    onClick={() => mount.mutate({ hostId: host.id, unitId: unit.id }, { onSuccess: () => onOpenChange(false) })}>
                    달기
                  </Button>
                </div>
              );
            })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 본기계 상세: 달린 작업기 (기계관리에 한 줄씩 있는 작업기) */
export function MountedUnitsSection({ host, canManage }: { host: MachineLite; canManage: boolean }) {
  const units = useMountedUnits(host.id);
  const unmount = useUnmountMachine();
  const [pick, setPick] = useState(false);
  const list = units.data ?? [];
  if (!list.length && !canManage) return null;
  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center gap-2">
        <p className="text-sm font-semibold">달린 작업기 <span className="font-normal text-muted-foreground">({list.length})</span></p>
        {canManage && (
          <Button size="sm" variant="ghost" className="ml-auto h-8 gap-1 text-primary print:hidden" onClick={() => setPick(true)}>
            <Plus className="h-3.5 w-3.5" />작업기 달기
          </Button>
        )}
      </div>
      {units.isLoading ? <p className="text-sm text-muted-foreground">불러오는 중…</p>
        : !list.length ? <p className="rounded-lg bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">아직 달린 작업기가 없어요.</p>
        : (
          <div className="space-y-2">
            {list.map((u) => (
              <div key={u.id} className="flex items-center gap-3 rounded-lg bg-muted/40 px-3 py-2.5">
                <Link2 className="h-4 w-4 shrink-0 text-primary" />
                <Link to={`/machines/${u.id}`} className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{u.model_name}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {[u.classification, serialLabel(u.serial_number), u.status === "판매완료" && host.status === "판매완료" && won(u.sale_price) ? `같이 판매 ${won(u.sale_price)}` : null].filter(Boolean).join(" · ")}
                  </p>
                </Link>
                {canManage && (
                  <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1 px-2 text-xs text-muted-foreground print:hidden" disabled={unmount.isPending}
                    onClick={async () => { if (await confirmAction(`${u.model_name}을(를) 이 기계에서 뗄까요? 작업기 기록은 기계관리에 그대로 남아요.`, "discard")) unmount.mutate({ unitId: u.id, hostId: host.id }); }}>
                    <Unlink className="h-3.5 w-3.5" />떼기
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      {host.status === "재고중" && list.some((u) => u.status === "재고중") && (
        <p className="mt-2 text-xs text-muted-foreground">이 기계를 팔 때 달린 작업기를 같이 팔지, 떼어 둘지 고를 수 있어요.</p>
      )}
      {canManage && <PickMachineDialog base={host} want="작업기" open={pick} onOpenChange={setPick} />}
    </div>
  );
}

/** 작업기 상세: 어느 기계에 달렸는지 + 달기/떼기 */
export function MountedOnLine({ unit, canManage }: { unit: MachineLite; canManage: boolean }) {
  const hostId = unit.mounted_on ?? null;
  const host = useQuery({
    queryKey: ["machine-host", hostId],
    enabled: !!hostId,
    queryFn: async () => {
      const { data, error } = await db.from("machines").select("id, model_name, serial_number").eq("id", hostId).maybeSingle();
      if (error) throw new Error(error.message);
      return data as { id: string; model_name: string; serial_number: string | null } | null;
    },
  });
  const unmount = useUnmountMachine();
  const [pick, setPick] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 px-3 py-2 text-sm">
      <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
      {hostId ? (
        <span className="min-w-0 flex-1">
          달린 기계{" "}
          <Link to={`/machines/${hostId}`} className="font-semibold text-primary hover:underline">
            {host.data ? `${host.data.model_name} · ${serialLabel(host.data.serial_number)}` : "불러오는 중…"}
          </Link>
        </span>
      ) : (
        <span className="min-w-0 flex-1 text-muted-foreground">작업기 · 아직 어느 기계에도 안 달렸어요</span>
      )}
      {canManage && (hostId ? (
        <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs print:hidden" disabled={unmount.isPending}
          onClick={async () => { if (await confirmAction("이 작업기를 기계에서 뗄까요?", "discard")) unmount.mutate({ unitId: unit.id, hostId }); }}>
          <Unlink className="h-3.5 w-3.5" />떼기
        </Button>
      ) : (
        <Button size="sm" variant="outline" className="h-8 bg-card print:hidden" onClick={() => setPick(true)}>기계에 달기</Button>
      ))}
      {canManage && <PickMachineDialog base={unit} want="본기계" open={pick} onOpenChange={setPick} />}
    </div>
  );
}

/** 제조번호를 모르는 기계(「미확인-…」) 안내 */
export function SerialCheckBanner({ machine, onEdit, onMerge }: { machine: { serial_number: string | null }; onEdit?: () => void; onMerge?: () => void }) {
  if (!needsSerialCheck(machine)) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200 print:hidden">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">제조번호를 아직 몰라요. 명판을 보고 적어 주세요.{onMerge ? " 같은 기계가 두 번 올라가 있으면 합쳐 주세요." : ""}</span>
      {onEdit && <Button size="sm" variant="outline" className="h-8 bg-card" onClick={onEdit}>제조번호 적기</Button>}
      {onMerge && <Button size="sm" variant="ghost" className="h-8" onClick={onMerge}>합치기</Button>}
    </div>
  );
}

/* ── 기계 합치기 (관리자) ─────────────────────────────────────────── */

type Brief = {
  id: string; model_name: string; serial_number: string | null; status: string | null; kind: string | null; classification: string | null;
  manufacturer: string | null; customer_id: string | null; customer_name: string | null; entry_date: string | null; sale_date: string | null;
  key_number: string | null; created_at: string;
};
type Preview = { src: Brief; dst: Brief; blocks: string[]; warnings: string[]; counts: Record<string, number> };

function BriefCard({ b, tone }: { b: Brief; tone: "keep" | "drop" }) {
  return (
    <div className={cn("rounded-xl border px-3 py-2.5", tone === "keep" ? "border-primary/50 bg-primary/5" : "border-dashed bg-muted/30")}>
      <p className={cn("text-[11px] font-semibold", tone === "keep" ? "text-primary" : "text-muted-foreground")}>{tone === "keep" ? "남기는 기계" : "합쳐지고 없어지는 기계"}</p>
      <p className="text-sm font-semibold [overflow-wrap:anywhere]">{b.model_name}</p>
      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
        {[serialLabel(b.serial_number), b.key_number ? `키 ${b.key_number}` : null, b.status, b.customer_name ? `${b.customer_name} 님` : null, b.entry_date ? `입고 ${b.entry_date}` : null].filter(Boolean).join(" · ")}
      </p>
    </div>
  );
}

/** 같은 기계가 두 번 등록됐을 때 한쪽으로 모은다 (merge_machines). 수리·사진·판매 기록이 남기는 기계로 옮겨진다. */
export function MachineMergeDialog({ machine, open, onOpenChange }: { machine: MachineLite & { created_at: string }; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [other, setOther] = useState<MachineLite | null>(null);
  const [keepId, setKeepId] = useState<string | null>(null);
  useEffect(() => { if (open) { setQ(machine.model_name); setOther(null); setKeepId(null); } }, [open, machine.model_name]);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.replace(/[,()%*]/g, " ").trim()), 250); return () => clearTimeout(t); }, [q]);

  const found = useQuery({
    queryKey: ["merge-candidates", machine.id, debounced],
    enabled: open && !other && debounced.length >= 2,
    queryFn: async () => {
      const t = debounced;
      const { data, error } = await db.from("machines").select(`${LITE}, customers(name)`)
        .or(`model_name.ilike.%${t}%,serial_number.ilike.%${t}%,key_number.ilike.%${t}%`)
        .neq("id", machine.id).order("created_at", { ascending: false }).limit(40);
      if (error) throw new Error(error.message);
      return (data ?? []) as (MachineLite & { customers: { name: string } | null })[];
    },
  });

  const srcId = other && keepId ? (keepId === machine.id ? other.id : machine.id) : null;
  const dstId = other && keepId ? keepId : null;
  const preview = useQuery({
    queryKey: ["merge-preview", srcId, dstId],
    enabled: !!srcId && !!dstId,
    queryFn: async () => {
      const { data, error } = await db.rpc("merge_machines_preview", { p_src: srcId, p_dst: dstId });
      if (error) throw new Error(await functionErrorMessage(error));
      return data as Preview;
    },
  });

  const merge = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("merge_machines", { p: { src_id: srcId, dst_id: dstId } });
      if (error) throw new Error(await functionErrorMessage(error));
      return data as { dst_id: string };
    },
    onSuccess: (res) => {
      invalidateMachineUnits(qc, [srcId, dstId]);
      for (const k of ["repairs", "machine-attachments", "machine-sales-history", "customer-machines", "used-listing", "operations"]) qc.invalidateQueries({ queryKey: [k] });
      toast.success("두 기계를 하나로 합쳤어요");
      onOpenChange(false);
      if (res.dst_id !== machine.id) navigate(`/machines/${res.dst_id}`, { replace: true });
    },
    onError: (e: Error) => toast.error(`합치지 못했어요: ${e.message}`),
  });

  const choose = (m: MachineLite) => {
    setOther(m);
    const { keep } = suggestKeep({ ...machine, created_at: machine.created_at }, { ...m, created_at: m.created_at ?? "" });
    setKeepId(keep.id);
  };
  const p = preview.data;
  const lines = mergeCountLines(p?.counts);
  const blocked = !!p && p.blocks.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Combine className="h-5 w-5" />다른 기계와 합치기</DialogTitle>
          <DialogDescription>같은 기계가 두 번 등록됐을 때 하나로 모아요. 수리·사진·판매 기록은 남기는 기계로 옮겨져요.</DialogDescription>
        </DialogHeader>
        {!other ? (
          <>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input className="pl-9" placeholder="모델·제조번호·키 번호" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto border rounded-lg">
              {found.isLoading ? <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />찾는 중…</p>
                : !(found.data ?? []).length ? <p className="py-6 text-center text-sm text-muted-foreground">{debounced.length < 2 ? "두 글자 이상 적어 주세요." : "찾는 기계가 없어요."}</p>
                : (found.data ?? []).map((m) => (
                  <button key={m.id} type="button" onClick={() => choose(m)} className="w-full border-b px-3 py-2 text-left last:border-b-0 hover:bg-muted/60">
                    <p className="text-sm font-medium truncate">{m.model_name} <span className="text-xs font-normal text-muted-foreground">{kindOf(m)}</span></p>
                    <p className="text-xs text-muted-foreground truncate">{[serialLabel(m.serial_number), m.status, m.customers?.name ? `${m.customers.name} 님` : null].filter(Boolean).join(" · ")}</p>
                  </button>
                ))}
            </div>
          </>
        ) : (
          <div className="flex-1 min-h-0 space-y-3 overflow-y-auto">
            {preview.isLoading || !p ? (
              preview.isError ? <p role="alert" className="text-sm text-destructive">{(preview.error as Error).message}</p>
                : <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />살펴보는 중…</p>
            ) : (
              <>
                <BriefCard b={p.dst} tone="keep" />
                <div className="flex justify-center">
                  <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={() => setKeepId(keepId === machine.id ? other.id : machine.id)}>
                    <ArrowLeftRight className="h-3.5 w-3.5" />남길 기계 바꾸기
                  </Button>
                </div>
                <BriefCard b={p.src} tone="drop" />
                <div className="rounded-xl bg-muted/40 px-3 py-2 text-sm">
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">남기는 기계로 옮겨지는 것</p>
                  {lines.length ? <p>{lines.map((l) => `${l.label} ${l.n}`).join(" · ")}</p> : <p className="text-muted-foreground">옮길 기록이 없어요.</p>}
                </div>
                {p.warnings.map((w) => <p key={w} className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">{w}</p>)}
                {p.blocks.map((b) => <p key={b} role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">{b}</p>)}
              </>
            )}
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1" onClick={() => { setOther(null); setKeepId(null); }}>다시 고르기</Button>
              <Button className="flex-1" disabled={!p || blocked || merge.isPending}
                onClick={async () => { if (await confirmAction("합치면 되돌리기 어려워요. 합칠까요?", "discard")) merge.mutate(); }}>
                {merge.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Combine className="h-4 w-4 mr-1" />}합치기
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
