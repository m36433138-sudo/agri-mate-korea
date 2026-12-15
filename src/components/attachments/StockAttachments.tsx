import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link2, Loader2, Search, Sparkles, Undo2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fertilizerFromSerial, stockFitScore } from "@/lib/attachments";
import { isUnknownSerial } from "@/lib/machineValidation";
import { functionErrorMessage } from "@/lib/functionError";
import { cn } from "@/lib/utils";
import { db, invalidateAttachmentUnits } from "./attachmentData";

/**
 * 재고 작업기 ↔ 기계: 측조시비기(FT06·FT08)처럼 기계와 같이 들어와 기계에 달려 나가는 작업기.
 * 「달기」는 기계관리의 재고 한 대를 그 기계의 작업기로 옮기고(mount_stock_attachment), 기계가 팔리면 작업기도 같이 넘어간다.
 * 「재고로」는 같은 기계 기록으로 재고에 되돌린다(unmount_stock_attachment, 기계가 아직 재고중일 때만).
 */

export type StockUnit = {
  id: string;
  model_name: string;
  serial_number: string | null;
  manufacturer: string | null;
  classification: string | null;
  entry_date: string | null;
  purchase_price: number | null;
  storage_location: string | null;
  notes: string | null;
  catalog_id: string | null;
  attachment_catalog?: { brand: string; name: string; model: string | null } | null;
  purchase_items?: { purchase_id: string }[] | null;
};

export type HostMachine = {
  id: string;
  model_name: string;
  serial_number: string | null;
  classification: string | null;
  status: string | null;
  entry_date?: string | null;
  storage_location?: string | null;
  customers?: { name: string } | null;
  purchase_items?: { purchase_id: string }[] | null;
};

const MAIN_TYPES = "(농업용트랙터,콤바인,이앙기)";
const serialText = (s: string | null) => (!s || isUnknownSerial(s) ? "번호 없음" : s);
const won = (n: number | null | undefined) => (n ? `${Math.round(n).toLocaleString("ko-KR")}원` : null);
const purchaseIds = (r: { purchase_items?: { purchase_id: string }[] | null }) => (r.purchase_items ?? []).map((p) => p.purchase_id);

/** 기계관리에 재고로 있는 작업기 (작업기 관리 모델에 이어졌거나 기종 「기타」) */
export function useStockAttachmentUnits(enabled: boolean) {
  return useQuery({
    queryKey: ["stock-attachment-units"],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db.from("machines")
        .select("id, model_name, serial_number, manufacturer, classification, entry_date, purchase_price, storage_location, notes, catalog_id, attachment_catalog(brand, name, model), purchase_items(purchase_id)")
        .eq("status", "재고중")
        .or("catalog_id.not.is.null,classification.eq.기타")
        .order("entry_date", { ascending: true, nullsFirst: false })
        .limit(300);
      if (error) throw new Error(error.message);
      return ((data ?? []) as StockUnit[]).filter((u) => !["농업용트랙터", "콤바인", "이앙기"].includes(u.classification ?? ""));
    },
  });
}

function useHostPurchaseIds(machineId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["machine-purchase-ids", machineId],
    enabled,
    queryFn: async () => {
      const { data, error } = await db.from("purchase_items").select("purchase_id").eq("machine_id", machineId);
      if (error) throw new Error(error.message);
      return ((data ?? []) as { purchase_id: string }[]).map((r) => r.purchase_id);
    },
  });
}

function invalidateMount(qc: QueryClient, hostId: string, unitId?: string) {
  invalidateAttachmentUnits(qc);
  qc.invalidateQueries({ queryKey: ["machine-attachments", hostId] });
  qc.invalidateQueries({ queryKey: ["stock-attachment-units"] });
  qc.invalidateQueries({ queryKey: ["stock-costs"] });
  qc.invalidateQueries({ queryKey: ["sale-costs"] });
  if (unitId) qc.invalidateQueries({ queryKey: ["machine", unitId] });
}

export function useMountStock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ hostId, unitId }: { hostId: string; unitId: string }) => {
      const { data, error } = await db.rpc("mount_stock_attachment", { p_host: hostId, p_unit: unitId });
      if (error) throw new Error(await functionErrorMessage(error));
      return { hostId, unitId, res: data as { label: string; cost_added: number } };
    },
    onSuccess: ({ hostId, unitId, res }) => {
      invalidateMount(qc, hostId, unitId);
      toast.success(`${res.label}을(를) 달았어요`, {
        description: res.cost_added > 0 ? `작업기 원가 ${won(res.cost_added)}을 이 기계 재고 원가(기타)에 더했어요` : "기계를 팔면 작업기도 같이 넘어가요",
      });
    },
    onError: (e: Error) => toast.error(`작업기를 달지 못했어요: ${e.message}`),
  });
}

export function useUnmountStock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ attachmentId, hostId }: { attachmentId: string; hostId: string }) => {
      const { data, error } = await db.rpc("unmount_stock_attachment", { p_attachment: attachmentId });
      if (error) throw new Error(await functionErrorMessage(error));
      return { hostId, unitId: data as string };
    },
    onSuccess: ({ hostId, unitId }) => { invalidateMount(qc, hostId, unitId); toast.success("작업기를 떼서 재고로 되돌렸어요"); },
    onError: (e: Error) => toast.error(`재고로 되돌리지 못했어요: ${e.message}`),
  });
}

/** 기계 상세 → 작업기 추가 → 「재고에서 달기」: 이 기계에 맞는 재고 작업기를 먼저 보여 준다 */
export function StockAttachmentPick({ host, onDone }: { host: HostMachine; onDone: () => void }) {
  const units = useStockAttachmentUnits(true);
  const hostPurchases = useHostPurchaseIds(host.id, true);
  const mount = useMountStock();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string | null>(null);

  const rows = useMemo(() => {
    const t = q.trim().toUpperCase();
    const hostFit = { model_name: host.model_name, serial_number: host.serial_number, purchaseIds: hostPurchases.data ?? [] };
    return (units.data ?? [])
      .filter((u) => !t || [u.model_name, u.serial_number, u.attachment_catalog?.name, u.attachment_catalog?.model, u.storage_location].some((s) => (s ?? "").toUpperCase().includes(t)))
      .map((u) => ({ u, fit: stockFitScore(hostFit, { model_name: u.model_name, serial_number: u.serial_number, catalogModel: u.attachment_catalog?.model, purchaseIds: purchaseIds(u) }) }))
      .sort((a, b) => b.fit.score - a.fit.score);
  }, [units.data, hostPurchases.data, q, host.model_name, host.serial_number]);
  const sel = rows.find((r) => r.u.id === picked);
  const notStock = host.status !== "재고중";

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">기계관리에 재고로 들어온 작업기(측조시비기 같은 것)를 이 기계에 달아요. 기계를 팔면 작업기도 같이 넘어가요.</p>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9" placeholder="모델·제조번호·보관 위치" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="border rounded-lg max-h-64 overflow-y-auto">
        {units.isLoading ? <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />재고 찾는 중…</p>
          : !rows.length ? <p className="py-6 text-center text-sm text-muted-foreground">{q ? "찾는 작업기가 없어요." : "재고로 있는 작업기가 없어요. 「카탈로그에서 선택」으로 새로 적어 주세요."}</p>
          : rows.map(({ u, fit }) => (
            <button key={u.id} type="button" onClick={() => setPicked(u.id)}
              className={cn("w-full text-left px-3 py-2 border-b last:border-b-0 hover:bg-muted/60", picked === u.id && "bg-primary/10", fit.score < 0 && "opacity-60")}>
              <div className="flex items-center gap-2 text-sm">
                <span className="font-medium truncate">{u.attachment_catalog?.name ?? u.model_name}</span>
                <span className="text-xs text-muted-foreground shrink-0">{u.attachment_catalog?.model ?? u.model_name}</span>
                {fit.score >= 2 && <span className="ml-auto shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">추천</span>}
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {serialText(u.serial_number)} · 입고 {u.entry_date ?? "날짜 없음"}{u.storage_location ? ` · ${u.storage_location}` : ""}{won(u.purchase_price) ? ` · 매입 ${won(u.purchase_price)}` : ""}
              </p>
              {fit.reason && <p className={cn("text-[11px]", fit.score < 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300")}>{fit.reason}</p>}
            </button>
          ))}
      </div>
      {notStock && sel && (
        <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          이 기계는 재고가 아니에요{host.customers?.name ? ` (${host.customers.name} 님 기계)` : ""}. 재고 작업기를 달면 청구 없이 넘어가요. 따로 파는 거면 그 작업기의 「판매 처리」로 해 주세요.
        </p>
      )}
      <Button className="w-full" disabled={!sel || mount.isPending}
        onClick={() => {
          if (!sel) return;
          if (notStock && !window.confirm("재고가 아닌 기계에 달면 작업기가 청구 없이 넘어가요. 그래도 달까요?")) return;
          mount.mutate({ hostId: host.id, unitId: sel.u.id }, { onSuccess: () => { setPicked(null); onDone(); } });
        }}>
        {mount.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Link2 className="h-4 w-4 mr-1" />}
        {sel ? `${sel.u.attachment_catalog?.model ?? sel.u.model_name} ${serialText(sel.u.serial_number)} 달기` : "달 작업기를 골라 주세요"}
      </Button>
    </div>
  );
}

/** 작업기 관리 → 재고 한 대 → 「기계에 달기」: 재고로 있는 트랙터·콤바인·이앙기 중에서 고른다 */
export function MountHostDialog({ unit, open, onOpenChange }: { unit: StockUnit | null; open: boolean; onOpenChange: (v: boolean) => void }) {
  const mount = useMountStock();
  const [q, setQ] = useState("");
  const hosts = useQuery({
    queryKey: ["mount-hosts"],
    enabled: open,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db.from("machines")
        .select("id, model_name, serial_number, classification, status, entry_date, storage_location, purchase_items(purchase_id)")
        .eq("status", "재고중").in("classification", MAIN_TYPES.slice(1, -1).split(","))
        .order("entry_date", { ascending: false, nullsFirst: false }).limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []) as HostMachine[];
    },
  });
  const unitPurchases = useQuery({
    queryKey: ["machine-purchase-ids", unit?.id],
    enabled: open && !!unit,
    queryFn: async () => {
      const { data, error } = await db.from("purchase_items").select("purchase_id").eq("machine_id", unit!.id);
      if (error) throw new Error(error.message);
      return ((data ?? []) as { purchase_id: string }[]).map((r) => r.purchase_id);
    },
  });
  const rows = useMemo(() => {
    if (!unit) return [];
    const t = q.trim().toUpperCase();
    const u = { model_name: unit.model_name, serial_number: unit.serial_number, catalogModel: unit.attachment_catalog?.model, purchaseIds: unitPurchases.data ?? purchaseIds(unit) };
    return (hosts.data ?? [])
      .filter((h) => !t || [h.model_name, h.serial_number, h.storage_location].some((s) => (s ?? "").toUpperCase().includes(t)))
      .map((h) => ({ h, fit: stockFitScore({ model_name: h.model_name, serial_number: h.serial_number, purchaseIds: purchaseIds(h) }, u) }))
      .sort((a, b) => b.fit.score - a.fit.score);
  }, [hosts.data, unitPurchases.data, unit, q]);

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setQ(""); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>기계에 달기</DialogTitle>
          <DialogDescription>
            {unit ? `${unit.attachment_catalog?.model ?? unit.model_name} ${serialText(unit.serial_number)}` : ""}을(를) 재고 기계에 달아요. 기계를 팔면 같이 넘어가요.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="모델·제조번호·보관 위치" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto border rounded-lg">
          {hosts.isLoading ? <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />재고 기계 찾는 중…</p>
            : !rows.length ? <p className="py-6 text-center text-sm text-muted-foreground">재고로 있는 트랙터·콤바인·이앙기가 없어요.</p>
            : rows.map(({ h, fit }) => (
              <div key={h.id} className={cn("flex items-center gap-2 px-3 py-2 border-b last:border-b-0", fit.score < 0 && "opacity-60")}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{h.model_name} <span className="text-xs font-normal text-muted-foreground">{h.classification}</span></p>
                  <p className="text-xs text-muted-foreground truncate tabular-nums">{serialText(h.serial_number)} · 입고 {h.entry_date ?? "날짜 없음"}{h.storage_location ? ` · ${h.storage_location}` : ""}</p>
                  {fit.reason && <p className={cn("text-[11px]", fit.score < 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300")}>{fit.reason}</p>}
                </div>
                <Button size="sm" variant={fit.score >= 2 ? "default" : "outline"} className="shrink-0" disabled={!unit || mount.isPending}
                  onClick={() => unit && mount.mutate({ hostId: h.id, unitId: unit.id }, { onSuccess: () => onOpenChange(false) })}>
                  달기
                </Button>
              </div>
            ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 기계 상세 작업기 칸 위 안내: 제조번호에 측조시비기 번호가 같이 적혀 있는데 아직 작업기로 안 올라간 이앙기.
 * 재고에 그 번호 측조시비기가 있으면 바로 달고, 없으면 작업기 추가 창을 그 번호로 연다.
 */
export function FertilizerSerialHint({ host, attachmentSerials, canManage, onAddManual }: {
  host: HostMachine; attachmentSerials: (string | null)[]; canManage: boolean;
  onAddManual: (pre: { model: string; serial: string }) => void;
}) {
  const fert = fertilizerFromSerial(host.serial_number);
  const already = !!fert && attachmentSerials.some((s) => (s ?? "").toUpperCase() === fert.serial);
  const units = useStockAttachmentUnits(!!fert && !already && canManage);
  const mount = useMountStock();
  if (!fert || already || !canManage) return null;
  const stock = (units.data ?? []).find((u) => (u.serial_number ?? "").toUpperCase() === fert.serial);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-primary/10 px-3 py-2 text-sm">
      <Sparkles className="h-4 w-4 text-primary shrink-0" />
      <span className="min-w-0 flex-1">
        제조번호에 측조시비기 번호 <b className="font-mono">{fert.serial}</b>가 같이 적혀 있어요.
        {stock ? " 재고에 같은 번호 측조시비기가 있어요." : " 작업기로 올려 두면 작업기 관리에서도 보여요."}
      </span>
      {stock ? (
        <Button size="sm" className="h-8" disabled={mount.isPending} onClick={() => mount.mutate({ hostId: host.id, unitId: stock.id })}>
          {mount.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "재고에서 달기"}
        </Button>
      ) : (
        <Button size="sm" variant="outline" className="h-8 bg-card" onClick={() => onAddManual({ model: fert.model, serial: fert.serial })}>작업기로 올리기</Button>
      )}
    </div>
  );
}

/** 작업기 줄의 「재고로」 단추 (재고에서 단 작업기, 기계가 아직 재고중일 때만) */
export function UnmountButton({ attachmentId, hostId, label }: { attachmentId: string; hostId: string; label: string }) {
  const unmount = useUnmountStock();
  return (
    <Button variant="ghost" size="sm" className="h-7 px-2 gap-1 text-xs text-muted-foreground print:hidden" disabled={unmount.isPending}
      title="떼서 재고로 되돌리기"
      onClick={() => { if (window.confirm(`${label}을(를) 떼서 기계관리 재고로 되돌릴까요?`)) unmount.mutate({ attachmentId, hostId }); }}>
      {unmount.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}재고로
    </Button>
  );
}
