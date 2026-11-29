import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/page/PageParts";
import { useToast } from "@/hooks/use-toast";
import { fetchAllRows } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import {
  existingFor, groupLedger, missingInLedger, pickMachine, repairContent, repairNotes, repairPartsOf,
  type AppRepair, type CustomerMachine, type LedgerGroup, type LedgerLine,
} from "@/lib/ledgerRepairs";
import { BookOpen, Loader2 } from "lucide-react";

const db = supabase as any;
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const kst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const shift = (d: string, days: number) => new Date(Date.parse(d) + days * 86_400_000).toISOString().slice(0, 10);
const chunks = <T,>(xs: T[], n = 200) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

type Customer = { id: string; name: string; branch: string | null };
type Cand = { g: LedgerGroup; customer: Customer | null; machines: CustomerMachine[]; machineId: string | null; existing: AppRepair | null; checked: boolean };
type Loaded = { cands: Cand[]; partsOnly: number; missing: (AppRepair & { customer: string })[]; latest: string | null };

async function load(from: string, to: string): Promise<Loaded> {
  const lines = await fetchAllRows<LedgerLine>((a, b) => db.from("ledger_entries")
    .select("source_key, customer_id, entry_date, item_code, item_name, spec, quantity, unit_price, total_amount, is_free")
    .eq("book", "new").eq("kind", "sale").gte("entry_date", from).lte("entry_date", to).order("source_key").range(a, b));
  const groups = groupLedger(lines);
  const { data: last } = await db.from("ledger_entries").select("entry_date").eq("book", "new").order("entry_date", { ascending: false }).limit(1);

  // 앱 수리 (±3일): 이미 있는지, 앱에만 있는지
  const repairs = (await fetchAllRows<any>((a, b) => db.from("repairs")
    .select("id, repair_date, ledger_key, repair_content, accounting_posted, technician, total_cost, machines!inner(customer_id, customers(name))")
    .gte("repair_date", shift(from, -3)).lte("repair_date", shift(to, 3)).order("id").range(a, b)))
    .map((r) => ({ ...r, customer_id: r.machines?.customer_id ?? null, customer: r.machines?.customers?.name ?? "" })) as (AppRepair & { customer: string })[];

  const custIds = [...new Set(groups.map((g) => g.customer_id))];
  const customers = new Map<string, Customer>();
  const machines = new Map<string, CustomerMachine[]>();
  for (const ids of chunks(custIds)) {
    const [c, m] = await Promise.all([
      db.from("customers").select("id, name, branch").in("id", ids),
      db.from("machines").select("id, model_name, classification, sale_date, customer_id").in("customer_id", ids),
    ]);
    (c.data ?? []).forEach((x: Customer) => customers.set(x.id, x));
    (m.data ?? []).forEach((x: CustomerMachine & { customer_id: string }) => machines.set(x.customer_id, [...(machines.get(x.customer_id) ?? []), x]));
  }

  // 부품이 나오는 도면 기종 → 어느 기계 수리인지 맞추는 데 쓴다
  const repairGroups = groups.filter((g) => g.isRepair);
  const codes = [...new Set(repairGroups.flatMap((g) => repairPartsOf(g).map((p) => p.code).filter(Boolean) as string[]))];
  const diagramOf = new Map<string, Set<string>>();
  for (const cs of chunks(codes)) {
    const { data } = await db.from("diagram_hotspots").select("part_code, diagram_id").in("part_code", cs).limit(5000);
    (data ?? []).forEach((h: { part_code: string; diagram_id: string }) => diagramOf.set(h.part_code, (diagramOf.get(h.part_code) ?? new Set()).add(h.diagram_id)));
  }
  const diagramIds = [...new Set([...diagramOf.values()].flatMap((s) => [...s]))];
  const modelOfDiagram = new Map<string, string>();
  for (const ds of chunks(diagramIds)) {
    const { data } = await db.from("diagrams").select("id, model_name").in("id", ds);
    (data ?? []).forEach((d: { id: string; model_name: string | null }) => d.model_name && modelOfDiagram.set(d.id, d.model_name));
  }
  const modelsByCode = new Map([...diagramOf.entries()].map(([code, ids]) => [code, [...ids].map((id) => modelOfDiagram.get(id)).filter(Boolean) as string[]]));

  const cands: Cand[] = repairGroups.map((g) => {
    const ms = machines.get(g.customer_id) ?? [];
    const machineId = pickMachine(ms, repairPartsOf(g).map((p) => p.code).filter(Boolean) as string[], modelsByCode);
    const existing = existingFor(g, repairs);
    return { g, customer: customers.get(g.customer_id) ?? null, machines: ms, machineId, existing, checked: !existing && !!machineId && g.machines.length === 0 };
  });
  const inRange = repairs.filter((r) => r.repair_date >= from && r.repair_date <= to);
  return { cands, partsOnly: groups.length - repairGroups.length, missing: missingInLedger(inRange, groups) as (AppRepair & { customer: string })[], latest: last?.[0]?.entry_date ?? null };
}

/** 수리이력 → 「천년경영 원장에서 가져오기」 */
export default function LedgerRepairImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const today = kst();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState<"load" | "save" | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [cands, setCands] = useState<Cand[]>([]);
  const [tab, setTab] = useState<"new" | "dup" | "missing">("new");
  const [progress, setProgress] = useState(0);

  useEffect(() => { if (!open) { setData(null); setCands([]); setTab("new"); } }, [open]);

  const run = async () => {
    setBusy("load");
    try {
      const d = await load(from, to);
      setData(d); setCands(d.cands);
    } catch (e) {
      toast({ title: "원장을 읽지 못했어요", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally { setBusy(null); }
  };

  const fresh = cands.filter((c) => !c.existing);
  const dups = cands.filter((c) => c.existing);
  const picked = cands.filter((c) => c.checked && c.machineId);
  const set = (key: string, patch: Partial<Cand>) => setCands((cs) => cs.map((c) => (c.g.key === key ? { ...c, ...patch } : c)));

  const save = async () => {
    setBusy("save"); setProgress(0);
    let made = 0, skipped = 0; const failed: string[] = [];
    for (const c of picked) {
      const { g } = c;
      const { data: id, error } = await db.rpc("create_ledger_repair", { p: {
        ledger_key: g.key, machine_id: c.machineId, repair_date: g.date, repair_content: repairContent(g), technician: g.technicians.join(", "),
        labor_cost: g.laborCost, total_cost: g.total, is_free: g.free, notes: repairNotes(g), branch: c.customer?.branch === "강진" ? "강진" : "장흥",
        parts: repairPartsOf(g),
      } });
      if (error) failed.push(`${c.customer?.name ?? ""} ${g.date}: ${error.message}`);
      else if (id) made++; else skipped++;
      setProgress((p) => p + 1);
    }
    setBusy(null);
    qc.invalidateQueries({ queryKey: ["all-repairs"] });
    toast({
      title: `수리 이력 ${made}건을 등록했어요`,
      description: [skipped && `이미 가져온 ${skipped}건은 건너뛰었어요`, failed.length && `실패 ${failed.length}건: ${failed.slice(0, 3).join(" / ")}`].filter(Boolean).join(" · ") || undefined,
      variant: failed.length ? "destructive" : undefined,
    });
    if (!failed.length) onOpenChange(false);
    else void run();
  };

  const list = tab === "new" ? fresh : tab === "dup" ? dups : [];
  const machineLabel = (m: CustomerMachine) => `${m.model_name}${m.sale_date ? ` (${m.sale_date.slice(0, 4)})` : ""}`;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-primary" /> 천년경영 원장에서 수리 이력 가져오기</DialogTitle>
          <p className="text-sm text-muted-foreground">공임·출장비가 들어간 매출을 고객·날짜별로 묶어 수리 이력으로 만들어요. 앱에 이미 있는 수리(같은 고객 ±3일)는 걸러요. 기표완료로 들어가고 미수금·재고는 바꾸지 않아요(천년경영 기준).</p>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-2">
          <div><Label className="text-xs">시작</Label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" /></div>
          <div><Label className="text-xs">끝</Label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" /></div>
          <Button onClick={run} disabled={busy !== null || !from || !to || from > to}>{busy === "load" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}불러오기</Button>
          {data?.latest && <p className="text-xs text-muted-foreground w-full">원장은 {data.latest}까지 들어와 있어요. 그 뒤 날짜는 먼저 고객관리 ⋯ → 천년경영 원장 가져오기로 원장을 올려 주세요.</p>}
        </div>

        {data && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented<typeof tab> label="보기" value={tab} onChange={setTab} options={[
                { value: "new", label: `새로 등록 ${fresh.length}` },
                { value: "dup", label: `이미 있음 ${dups.length}` },
                { value: "missing", label: `천년경영에 없음 ${data.missing.length}` },
              ]} />
              <span className="text-xs text-muted-foreground">공임 없이 부품만 판 날 {data.partsOnly}건은 부품 판매로 보고 가져오지 않아요.</span>
            </div>

            {tab === "missing" ? (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">앱에는 수리가 있는데 천년경영 원장에 같은 고객 ±3일 매출이 없는 미기표 수리예요. 천년경영에 매출을 넣고 수리이력에서 「기표완료」로 바꿔 주세요.</p>
                {data.missing.length === 0 ? <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground text-center">빠뜨린 것이 없어요</p> : data.missing.map((r) => (
                  <div key={r.id} className="rounded-xl border px-3 py-2 text-sm">
                    <span className="tabular-nums text-muted-foreground mr-2">{r.repair_date}</span><b>{r.customer}</b>
                    <span className="text-muted-foreground"> · {r.repair_content.slice(0, 80)}{r.technician ? ` · ${r.technician}` : ""}{r.total_cost ? ` · ${won(r.total_cost)}` : ""}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-1.5">
                {tab === "new" && fresh.length > 0 && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox checked={fresh.every((c) => c.checked || !c.machineId)} onCheckedChange={(v) => setCands((cs) => cs.map((c) => (c.existing ? c : { ...c, checked: !!v && !!c.machineId })))} />
                    기계가 정해진 것 모두 고르기
                  </label>
                )}
                {list.length === 0 ? <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground text-center">{tab === "new" ? "새로 가져올 수리가 없어요" : "겹치는 수리가 없어요"}</p> : list.map((c) => (
                  <div key={c.g.key} className={cn("rounded-xl border px-3 py-2.5 text-sm space-y-1.5", c.checked && "border-primary/50 bg-primary/5")}>
                    <div className="flex items-start gap-2">
                      <Checkbox className="mt-0.5" checked={c.checked} disabled={!c.machineId} onCheckedChange={(v) => set(c.g.key, { checked: !!v })} />
                      <div className="flex-1 min-w-0">
                        <p><span className="tabular-nums text-muted-foreground mr-2">{c.g.date}</span><b>{c.customer?.name ?? "고객"}</b>
                          <span className="text-muted-foreground">{c.customer?.branch ? ` · ${c.customer.branch}` : ""}{c.g.technicians.length ? ` · ${c.g.technicians.join(", ")}` : ""}</span></p>
                        <p className="text-muted-foreground break-words">{repairContent(c.g)}</p>
                        {c.existing && <p className="text-xs text-sky-700 dark:text-sky-300">앱에 이미 있음: {c.existing.repair_date} · {c.existing.repair_content.slice(0, 60)}</p>}
                        {c.g.machines.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">기계 판매 줄이 같이 있어요 (판매 때 공임이면 빼 주세요)</p>}
                      </div>
                      <span className="font-semibold tabular-nums shrink-0">{won(c.g.total)}</span>
                    </div>
                    <div className="pl-6">
                      {c.machines.length === 0 ? (
                        <p className="text-xs text-rose-700 dark:text-rose-300">이 고객 기계가 앱에 없어요. 고객 상세에서 기계를 먼저 등록해 주세요.</p>
                      ) : (
                        <select className={cn("h-8 rounded-lg border bg-card px-2 text-xs", !c.machineId && "border-amber-500")} value={c.machineId ?? ""}
                          onChange={(e) => set(c.g.key, { machineId: e.target.value || null, checked: !!e.target.value && !c.existing })} aria-label="수리한 기계">
                          <option value="">어느 기계인지 골라 주세요</option>
                          {c.machines.map((m) => <option key={m.id} value={m.id}>{machineLabel(m)}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy === "save"}>닫기</Button>
          {data && tab !== "missing" && (
            <Button onClick={save} disabled={busy !== null || picked.length === 0}>
              {busy === "save" ? <><Loader2 className="h-4 w-4 mr-1 animate-spin" />{progress}/{picked.length}</> : `고른 ${picked.length}건 등록`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
