import { invalidateRepairViews } from "@/lib/serviceLinks";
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
  LINE_KIND_LABEL, defaultExcluded, existingFor, groupLedger, holdReasons, lineKind, missingInLedger, pickMachine, repairContent, repairNotes, repairPartsOf, summarize,
  type AppRepair, type CustomerMachine, type LedgerGroup, type LedgerLine,
} from "@/lib/ledgerRepairs";
import { BookOpen, ChevronDown, ChevronUp, Info, Loader2 } from "lucide-react";

const db = supabase as any;
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const kst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const shift = (d: string, days: number) => new Date(Date.parse(d) + days * 86_400_000).toISOString().slice(0, 10);
const chunks = <T,>(xs: T[], n = 200) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

type Customer = { id: string; name: string; branch: string | null };
/** g = 원장 그대로, excluded = 직원이 뺀 줄 번호, eff = 뺀 줄을 빼고 다시 센 묶음 (등록되는 내용) */
type Cand = { g: LedgerGroup; excluded: Set<number>; customer: Customer | null; machines: (CustomerMachine & { owner_name?: string })[]; machineId: string | null; existing: AppRepair | null; checked: boolean; open?: boolean };
type Loaded = { cands: Cand[]; missing: (AppRepair & { customer: string })[]; latest: string | null };
const effOf = (c: Cand) => summarize(c.g.key, c.g.customer_id, c.g.date, c.g.lines.filter((_, i) => !c.excluded.has(i)));
const KIND_STYLE: Record<string, string> = {
  labor: "bg-sky-500/15 text-sky-700 dark:text-sky-300", part: "bg-muted text-foreground", other: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  discount: "bg-rose-500/15 text-rose-700 dark:text-rose-300", machine: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
};

async function load(from: string, to: string): Promise<Loaded> {
  const lines = await fetchAllRows<LedgerLine>((a, b) => db.from("ledger_entries")
    .select("source_key, customer_id, entry_date, item_code, item_name, spec, quantity, unit_price, total_amount, is_free")
    .eq("book", "new").eq("kind", "sale").gte("entry_date", from).lte("entry_date", to).order("source_key").range(a, b));
  const groups = groupLedger(lines);
  const { data: last } = await db.from("ledger_entries").select("entry_date").eq("book", "new").order("entry_date", { ascending: false }).limit(1);

  // 앱 수리 (±3일): 이미 있는지, 앱에만 있는지
  const repairs = (await fetchAllRows<any>((a, b) => db.from("repairs")
    .select("id, repair_date, ledger_key, repair_content, accounting_posted, stock_repair, technician, total_cost, bill_customer_id, bill:customers!repairs_bill_customer_id_fkey(name), machines!inner(customer_id, customers(name))")
    .gte("repair_date", shift(from, -3)).lte("repair_date", shift(to, 3)).order("id").range(a, b)))
    // 청구 고객(법인 등)이 따로 있으면 그 고객의 원장 날과 맞춘다
    .map((r) => ({ ...r, customer_id: r.bill_customer_id ?? r.machines?.customer_id ?? null, customer: r.bill?.name ?? r.machines?.customers?.name ?? "" })) as (AppRepair & { customer: string })[];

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
  // 법인·가족으로 이어진 고객의 기계도 고를 수 있게 (기계는 개인에게, 계산은 법인 장부인 경우)
  const relatedOf = new Map<string, Set<string>>();
  for (const ids of chunks(custIds)) {
    const list = ids.join(",");
    const { data } = await db.from("customer_relations").select("customer_a, customer_b").or(`customer_a.in.(${list}),customer_b.in.(${list})`);
    (data ?? []).forEach((r: { customer_a: string; customer_b: string }) => {
      relatedOf.set(r.customer_a, (relatedOf.get(r.customer_a) ?? new Set()).add(r.customer_b));
      relatedOf.set(r.customer_b, (relatedOf.get(r.customer_b) ?? new Set()).add(r.customer_a));
    });
  }
  const relatedIds = [...new Set(custIds.flatMap((id) => [...(relatedOf.get(id) ?? [])]))].filter((id) => !custIds.includes(id));
  const relatedMachines = new Map<string, (CustomerMachine & { owner_name?: string })[]>();
  for (const ids of chunks(relatedIds)) {
    const { data } = await db.from("machines").select("id, model_name, classification, sale_date, customer_id, customers(name)").in("customer_id", ids);
    (data ?? []).forEach((x: CustomerMachine & { customer_id: string; customers?: { name: string } | null }) =>
      relatedMachines.set(x.customer_id, [...(relatedMachines.get(x.customer_id) ?? []), { id: x.id, model_name: x.model_name, classification: x.classification, sale_date: x.sale_date, owner_name: x.customers?.name ?? "" }]));
  }
  const machinesFor = (customerId: string) => [
    ...(machines.get(customerId) ?? []),
    ...[...(relatedOf.get(customerId) ?? [])].flatMap((rid) => relatedMachines.get(rid) ?? machines.get(rid)?.map((m) => ({ ...m, owner_name: customers.get(rid)?.name ?? "" })) ?? []),
  ];

  // 부품이 나오는 도면 기종 → 어느 기계 수리인지 맞추는 데 쓴다
  const codes = [...new Set(groups.flatMap((g) => repairPartsOf(g).map((p) => p.code).filter(Boolean) as string[]))];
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

  // 공임 있는 날은 바로 고를 수 있게, 부품만 판 날·이미 있는 날은 보이되 처음엔 안 고른다
  const cands: Cand[] = groups.map((g) => {
    const ms = machinesFor(g.customer_id);
    const partCodes = repairPartsOf(g).map((p) => p.code).filter(Boolean) as string[];
    // 자기 기계에서 먼저 찾고, 없을 때만 관계 고객 기계에서
    const machineId = pickMachine(machines.get(g.customer_id) ?? [], partCodes, modelsByCode) ?? pickMachine(ms, partCodes, modelsByCode);
    const existing = existingFor(g, repairs);
    return { g, excluded: defaultExcluded(g), customer: customers.get(g.customer_id) ?? null, machines: ms, machineId, existing, checked: g.isRepair && !existing && !!machineId };
  });
  const inRange = repairs.filter((r) => r.repair_date >= from && r.repair_date <= to);
  return { cands, missing: missingInLedger(inRange, groups) as (AppRepair & { customer: string })[], latest: last?.[0]?.entry_date ?? null };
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
  const [tab, setTab] = useState<"new" | "dup" | "parts" | "missing">("new");
  const [help, setHelp] = useState(false);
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

  const fresh = cands.filter((c) => c.g.isRepair && !c.existing);
  const dups = cands.filter((c) => c.existing);
  const partsOnly = cands.filter((c) => !c.g.isRepair && !c.existing);
  const picked = cands.filter((c) => c.checked && c.machineId && effOf(c).lines.length > 0);
  const toggleLine = (c: Cand, i: number) => {
    const ex = new Set(c.excluded);
    if (ex.has(i)) ex.delete(i); else ex.add(i);
    set(c.g.key, { excluded: ex });
  };
  const set = (key: string, patch: Partial<Cand>) => setCands((cs) => cs.map((c) => (c.g.key === key ? { ...c, ...patch } : c)));

  const save = async () => {
    setBusy("save"); setProgress(0);
    let made = 0, skipped = 0; const failed: string[] = [];
    for (const c of picked) {
      const g = effOf(c);
      const { data: id, error } = await db.rpc("create_ledger_repair", { p: {
        ledger_key: g.key, machine_id: c.machineId, repair_date: g.date, repair_content: repairContent(g), technician: g.technicians.join(", "),
        labor_cost: g.laborCost, total_cost: g.total, is_free: g.free, notes: repairNotes(g), branch: c.customer?.branch === "강진" ? "강진" : "장흥",
        parts: repairPartsOf(g),
        // 관계 고객(개인) 기계로 올려도 계산은 이 원장 고객(법인 등) 앞으로. 기계 주인과 같으면 DB가 비운다
        bill_customer_id: g.customer_id,
      } });
      if (error) failed.push(`${c.customer?.name ?? ""} ${g.date}: ${error.message}`);
      else if (id) made++; else skipped++;
      setProgress((p) => p + 1);
    }
    setBusy(null);
    invalidateRepairViews(qc);
    toast({
      title: `수리 이력 ${made}건을 등록했어요`,
      description: [skipped && `이미 가져온 ${skipped}건은 건너뛰었어요`, failed.length && `실패 ${failed.length}건: ${failed.slice(0, 3).join(" / ")}`].filter(Boolean).join(" · ") || undefined,
      variant: failed.length ? "destructive" : undefined,
    });
    if (!failed.length) onOpenChange(false);
    else void run();
  };

  const list = tab === "new" ? fresh : tab === "dup" ? dups : tab === "parts" ? partsOnly : [];
  const ready = list.filter((c) => c.machineId && c.g.lines.length > c.excluded.size);
  const allReady = ready.length > 0 && ready.every((c) => c.checked);
  const machineLabel = (m: CustomerMachine & { owner_name?: string }) => `${m.model_name}${m.sale_date ? ` (${m.sale_date.slice(0, 4)})` : ""}${m.owner_name ? ` · ${m.owner_name} 기계` : ""}`;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-3xl max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-primary" /> 천년경영 원장에서 수리 이력 가져오기</DialogTitle>
          <p className="text-sm text-muted-foreground">천년경영 매출을 고객·날짜별로 묶어 수리 이력 후보로 보여 줘요. 무엇을 넣고 뺄지는 직접 고르고, 줄 단위로도 뺄 수 있어요. 기표완료로 들어가고 미수금·재고는 바꾸지 않아요(천년경영 기준).</p>
          <button type="button" onClick={() => setHelp((v) => !v)} className="self-start inline-flex items-center gap-1 text-xs font-semibold text-primary">
            <Info className="h-3.5 w-3.5" /> 어떻게 거르나요? {help ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {help && (
            <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-0.5 rounded-xl bg-muted/50 py-2 pr-2">
              <li><b>새로 등록</b>: 공임비·출장비·출장공임·본사유상수리 줄이 있는 날. 기계가 정해진 것은 처음부터 골라 둬요.</li>
              <li><b>이미 있음</b>: 앱에 같은 고객 수리가 ±3일 안에 있거나 이미 가져온 날. 처음엔 안 고르지만, 다른 수리면 골라서 넣을 수 있어요.</li>
              <li><b>부품만</b>: 공임 없이 부품만 판 날 (카운터 판매일 때가 많아요). 수리였다면 골라서 넣으세요.</li>
              <li><b>줄 보기</b>에서 줄마다 넣고 뺄 수 있어요. 기계 판매 줄(300만원 이상)은 처음부터 빼 두고, 할인(사장님 서비스 등)·택배비 같은 기타 줄은 메모로 들어가요.</li>
              <li><b>어느 기계</b>: 기계가 한 대면 그 기계, 여러 대면 부품이 나오는 도면 기종으로 맞추고, 모르면 직접 골라요. 기계가 없는 고객은 고객 상세에서 기계부터 등록해요.</li>
              <li><b>천년경영에 없음</b>: 앱에만 있고 천년경영 매출이 없는 미기표 수리예요. 매출을 빠뜨렸는지 확인하세요.</li>
            </ul>
          )}
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[8.5rem] sm:flex-none"><Label className="text-xs">시작</Label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="sm:w-40" /></div>
          <div className="flex-1 min-w-[8.5rem] sm:flex-none"><Label className="text-xs">끝</Label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="sm:w-40" /></div>
          <Button onClick={run} disabled={busy !== null || !from || !to || from > to}>{busy === "load" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}불러오기</Button>
          {data?.latest && <p className="text-xs text-muted-foreground w-full">원장은 {data.latest}까지 들어와 있어요. 그 뒤 날짜는 먼저 고객관리 ⋯ → 천년경영 원장 가져오기로 원장을 올려 주세요.</p>}
        </div>

        {data && (
          <>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="max-w-full overflow-x-auto"><Segmented<typeof tab> label="보기" value={tab} onChange={setTab} options={[
                { value: "new", label: `새로 등록 ${fresh.length}` },
                { value: "dup", label: `이미 있음 ${dups.length}` },
                { value: "parts", label: `부품만 ${partsOnly.length}` },
                { value: "missing", label: `천년경영에 없음 ${data.missing.length}` },
              ]} /></div>
              <span className="text-xs text-muted-foreground">고른 것 {picked.length}건{cands.filter((c) => c.checked && !c.machineId).length ? ` · 기계를 골라야 하는 것 ${cands.filter((c) => c.checked && !c.machineId).length}건` : ""}</span>
            </div>

            {tab === "missing" ? (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">앱에는 수리가 있는데 천년경영 원장에 같은 고객 ±3일 매출이 없는 미기표 수리예요. 천년경영에 매출을 넣고 수리이력에서 「천년경영」 기표를 완료로 바꿔 주세요.</p>
                {data.missing.length === 0 ? <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground text-center">빠뜨린 것이 없어요</p> : data.missing.map((r) => (
                  <div key={r.id} className="rounded-xl border px-3 py-2 text-sm">
                    <span className="tabular-nums text-muted-foreground mr-2">{r.repair_date}</span><b>{r.customer}</b>
                    <span className="text-muted-foreground"> · {r.repair_content.slice(0, 80)}{r.technician ? ` · ${r.technician}` : ""}{r.total_cost ? ` · ${won(r.total_cost)}` : ""}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-1.5">
                {ready.length > 0 && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox checked={allReady} onCheckedChange={(v) => { const keys = new Set(ready.map((c) => c.g.key)); setCands((cs) => cs.map((c) => (keys.has(c.g.key) ? { ...c, checked: !!v } : c))); }} />
                    이 목록에서 기계가 정해진 {ready.length}건 모두 {allReady ? "빼기" : "고르기"}
                  </label>
                )}
                {list.length === 0 ? <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground text-center">{tab === "new" ? "새로 가져올 수리가 없어요" : tab === "dup" ? "겹치는 수리가 없어요" : "부품만 판 날이 없어요"}</p> : list.map((c) => {
                  const eff = effOf(c);
                  const reasons = holdReasons(c.g, { existing: c.existing, machineCount: c.machines.length, machineId: c.machineId });
                  return (
                  <div key={c.g.key} className={cn("rounded-xl border px-3 py-2.5 text-sm space-y-1.5", c.checked && "border-primary/50 bg-primary/5")}>
                    <div className="flex items-start gap-2">
                      <Checkbox className="mt-0.5" checked={c.checked} disabled={!c.machineId || eff.lines.length === 0} onCheckedChange={(v) => set(c.g.key, { checked: !!v })} aria-label="등록할지 고르기" />
                      <div className="flex-1 min-w-0">
                        <p><span className="tabular-nums text-muted-foreground mr-2">{c.g.date}</span><b>{c.customer?.name ?? "고객"}</b>
                          <span className="text-muted-foreground">{c.customer?.branch ? ` · ${c.customer.branch}` : ""}{eff.technicians.length ? ` · ${eff.technicians.join(", ")}` : ""}</span></p>
                        <p className="text-muted-foreground break-words">{repairContent(eff)}</p>
                        {c.existing && <p className="text-xs text-sky-700 dark:text-sky-300">앱에 있는 수리: {c.existing.repair_date} · {c.existing.repair_content.slice(0, 60)}{c.existing.technician ? ` · ${c.existing.technician}` : ""}</p>}
                        {reasons.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {reasons.map((r) => <span key={r} className="rounded-full bg-amber-500/10 text-amber-800 dark:text-amber-300 px-2 py-0.5 text-[11px]">{r}</span>)}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-semibold tabular-nums">{won(eff.total)}</p>
                        <button type="button" onClick={() => set(c.g.key, { open: !c.open })} className="text-[11px] text-primary inline-flex items-center gap-0.5">
                          줄 보기 {c.g.lines.length}{c.excluded.size ? ` (뺀 것 ${c.excluded.size})` : ""} {c.open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </button>
                      </div>
                    </div>
                    {c.open && (
                      <ul className="ml-6 rounded-lg border divide-y text-xs">
                        {c.g.lines.map((l, i) => {
                          const k = lineKind(l);
                          const off = c.excluded.has(i);
                          return (
                            <li key={i} className={cn("flex items-center gap-2 px-2 py-1.5", off && "opacity-50")}>
                              <Checkbox checked={!off} onCheckedChange={() => toggleLine(c, i)} aria-label="이 줄 넣기" />
                              <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0", KIND_STYLE[k])}>{LINE_KIND_LABEL[k]}</span>
                              <span className={cn("flex-1 min-w-0 truncate", off && "line-through")}>{l.item_name}{l.spec ? <span className="text-muted-foreground"> · {l.spec}</span> : null}</span>
                              <span className="tabular-nums text-muted-foreground shrink-0">{Number(l.quantity ?? 1)}개</span>
                              <span className="tabular-nums w-24 text-right shrink-0">{won(Number(l.total_amount ?? 0))}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <div className="pl-6">
                      {c.machines.length === 0 ? (
                        <p className="text-xs text-rose-700 dark:text-rose-300">이 고객 기계가 앱에 없어요. 고객 상세에서 기계를 먼저 등록해 주세요.</p>
                      ) : (
                        <select className={cn("h-8 rounded-lg border bg-card px-2 text-xs", !c.machineId && "border-amber-500")} value={c.machineId ?? ""}
                          onChange={(e) => set(c.g.key, { machineId: e.target.value || null, checked: !!e.target.value && (c.checked || (c.g.isRepair && !c.existing)) })} aria-label="수리한 기계">
                          <option value="">어느 기계인지 골라 주세요</option>
                          {c.machines.map((m) => <option key={m.id} value={m.id}>{machineLabel(m)}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                  );
                })}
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
