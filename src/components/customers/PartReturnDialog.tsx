import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Minus, PackageOpen, Plus, Undo2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LedgerSlipDialog } from "@/components/customers/LedgerEntryDialogs";
import { supabase } from "@/integrations/supabase/client";
import { returnPreset, returnableParts, signedWon, type BoughtPart, type SlipPreset } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

const db = supabase as any;
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const ORIGIN: Record<string, string> = { part_sale: "부품 판매", repair: "수리", slip: "거래 입력" };
const asBranch = (b: string | null | undefined) => (b === "장흥" || b === "강진" ? b : null);

type Row = { id: string; entry_date: string; origin_type: string; origin_id: string | null; item_code: string; item_name: string | null; quantity: number; unit_price: number | null; stock_branch: string | null };

/** 이 고객이 최근 1년 동안 산 부품 (원장의 부품 판매·수리·거래 입력 줄)과 이미 반납한 수량 */
async function loadBought(customerId: string): Promise<{ bought: BoughtPart[]; returned: { code: string; qty: number }[] }> {
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await db.from("ledger_entries")
    .select("id, entry_date, origin_type, origin_id, item_code, item_name, quantity, unit_price, stock_branch")
    .eq("book", "app").eq("kind", "sale").not("item_code", "is", null)
    .or(`customer_id.eq.${customerId},for_customer_id.eq.${customerId}`)
    .gte("entry_date", since).order("entry_date", { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Row[];

  // 창고: 부품 판매는 그 판매 창고, 수리는 그 부품을 뺀 창고, 거래 입력은 줄에 적힌 창고
  const saleIds = [...new Set(rows.filter((r) => r.origin_type === "part_sale" && r.origin_id).map((r) => r.origin_id!))];
  const repairIds = [...new Set(rows.filter((r) => r.origin_type === "repair" && r.origin_id).map((r) => r.origin_id!))];
  const [sales, parts] = await Promise.all([
    saleIds.length ? db.from("part_sales").select("id, branch").in("id", saleIds) : { data: [] },
    repairIds.length ? db.from("repair_parts").select("repair_id, branch, parts(part_number)").in("repair_id", repairIds) : { data: [] },
  ]);
  const saleBranch = new Map<string, string>((sales.data ?? []).map((s: { id: string; branch: string }) => [s.id, s.branch]));
  const repairBranch = new Map<string, string>();
  for (const p of (parts.data ?? []) as { repair_id: string; branch: string | null; parts: { part_number: string | null } | null }[]) {
    if (p.parts?.part_number && p.branch) repairBranch.set(`${p.repair_id}:${p.parts.part_number}`, p.branch);
  }
  const branchOf = (r: Row) => asBranch(
    r.origin_type === "part_sale" ? saleBranch.get(r.origin_id ?? "")
      : r.origin_type === "repair" ? repairBranch.get(`${r.origin_id}:${r.item_code}`)
      : r.stock_branch,
  );

  const bought: BoughtPart[] = [];
  const returned: { code: string; qty: number }[] = [];
  for (const r of rows) {
    const q = Number(r.quantity) || 0;
    if (q < 0) { returned.push({ code: r.item_code, qty: q }); continue; }
    if (q <= 0 || !Number.isInteger(q)) continue;
    bought.push({
      key: r.id, date: r.entry_date, origin: r.origin_type, originId: r.origin_id,
      code: r.item_code, name: r.item_name || r.item_code, qty: q, price: Math.max(0, Number(r.unit_price) || 0), branch: branchOf(r),
    });
  }
  return { bought, returned };
}

/**
 * 부품 반납: 손님이 산 부품을 골라 수량을 정하면 거래 입력(빼기 줄)으로 넘긴다.
 * 저장하면 원장 잔액에서 빠지고 부품은 산 창고 재고로 돌아가며, 그 자리에서 돌려준 돈도 적을 수 있다.
 * saleId를 주면 그 부품 판매의 부품만 보여 준다.
 */
export function PartReturnDialog({ open, onOpenChange, customer, saleId }: {
  open: boolean; onOpenChange: (v: boolean) => void; customer: { id: string; name: string }; saleId?: string | null;
}) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [preset, setPreset] = useState<SlipPreset | null>(null);
  useEffect(() => { if (open) { setQty({}); setPreset(null); } }, [open]);

  const { data, isLoading, error } = useQuery({
    queryKey: ["part-return-bought", customer.id],
    enabled: open,
    staleTime: 0,
    queryFn: () => loadBought(customer.id),
  });
  const list = useMemo(() => {
    if (!data) return [];
    const all = returnableParts(data.bought, data.returned);
    return saleId ? all.filter((b) => b.origin === "part_sale" && b.originId === saleId) : all;
  }, [data, saleId]);

  const picked = list.filter((b) => (qty[b.key] ?? 0) > 0).map((b) => ({ part: b, qty: qty[b.key] }));
  const total = picked.reduce((s, p) => s + p.qty * p.part.price, 0);
  const branches = new Set(picked.map((p) => p.part.branch).filter(Boolean));
  const set = (key: string, n: number, max: number) => setQty((q) => ({ ...q, [key]: Math.max(0, Math.min(max, n)) }));

  return (
    <>
      <Dialog open={open && !preset} onOpenChange={onOpenChange}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-xl max-h-[90vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader className="text-left">
            <DialogTitle className="flex items-center gap-2"><PackageOpen className="h-5 w-5" />부품 반납 · {customer.name}</DialogTitle>
            <DialogDescription>돌려받은 부품과 수량을 고르면 거래 입력에 빼기(−) 줄로 채워져요. 저장하면 원장 잔액에서 빠지고 부품은 산 창고 재고로 돌아가요.</DialogDescription>
          </DialogHeader>

          {isLoading ? (
            <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
          ) : error ? (
            <p className="text-sm text-destructive">{(error as Error).message}</p>
          ) : list.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground space-y-2">
              <p>{saleId ? "이 판매에서 돌려받을 부품이 없어요 (이미 반납했거나 원장에 없는 판매예요)." : "최근 1년 동안 앱으로 판 부품이 없어요."}</p>
              <p className="text-xs">천년경영 때 판 부품은 「거래 입력」에서 빼기(−) 줄로 직접 넣어 주세요.</p>
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setPreset({ lines: [{ name: "", price: 0, minus: true }], memo: "부품 반납" })}>
                <Undo2 className="h-4 w-4" />빈 빼기 줄로 넣기
              </Button>
            </div>
          ) : (
            <div className="space-y-2 min-w-0">
              {list.map((b) => {
                const n = qty[b.key] ?? 0;
                return (
                  <div key={b.key} className={cn("rounded-2xl border p-3 flex flex-wrap items-center gap-x-3 gap-y-2", n > 0 && "border-sky-500/50 bg-sky-500/5")}>
                    <div className="flex-1 min-w-[10rem] text-sm">
                      <p className="truncate"><span className="font-mono text-xs text-muted-foreground mr-1.5">{b.code}</span>{b.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {b.date.slice(5).replace("-", "/")} {ORIGIN[b.origin] ?? b.origin} · {signedWon(b.price)} · 산 {b.qty}개{b.left < b.qty ? ` 중 ${b.left}개 남음` : ""}{b.branch ? ` · ${b.branch}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 ml-auto">
                      <Button type="button" size="icon" variant="outline" className="h-9 w-9" aria-label="하나 빼기" disabled={n <= 0} onClick={() => set(b.key, n - 1, b.left)}><Minus className="h-4 w-4" /></Button>
                      <span className="w-7 text-center font-bold tabular-nums">{n}</span>
                      <Button type="button" size="icon" variant="outline" className="h-9 w-9" aria-label="하나 더" disabled={n >= b.left} onClick={() => set(b.key, n + 1, b.left)}><Plus className="h-4 w-4" /></Button>
                      {b.left > 1 && <Button type="button" size="sm" variant="ghost" className="h-9 px-2 text-xs" onClick={() => set(b.key, b.left, b.left)}>모두</Button>}
                    </div>
                  </div>
                );
              })}
              {branches.size > 1 && (
                <p className="text-xs text-amber-700 dark:text-amber-400">장흥·강진 부품이 섞였어요. 한 번에 한 창고로만 되돌아가니 창고별로 나눠 넣어 주세요.</p>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:items-center">
            {picked.length > 0 && <span className="text-sm mr-auto">반납 {picked.reduce((s, p) => s + p.qty, 0)}개 · <b className="tabular-nums text-sky-700 dark:text-sky-300">{signedWon(-total)}</b></span>}
            <Button variant="outline" onClick={() => onOpenChange(false)}>닫기</Button>
            <Button disabled={!picked.length || branches.size > 1} onClick={() => setPreset(returnPreset(picked, kstToday()))}>거래 입력으로 넘기기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LedgerSlipDialog open={open && !!preset} onOpenChange={(v) => { if (!v) { setPreset(null); onOpenChange(false); } }} customer={customer} preset={preset} />
    </>
  );
}
