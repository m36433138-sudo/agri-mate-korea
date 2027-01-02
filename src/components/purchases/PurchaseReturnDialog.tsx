import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Minus, Plus, Undo2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { isUnknownSerial } from "@/lib/machineValidation";
import { isCredit, returnTotals, returnableLines, type PurchaseRow } from "@/lib/purchases";
import { cn } from "@/lib/utils";
import { db, invalidatePurchases, kstToday, won } from "./purchaseData";

const digits = (s: string) => s.replace(/[^\d]/g, "");
type Settle = "외상" | "계좌이체" | "현금";
const SETTLE: { value: Settle; label: string; hint: string }[] = [
  { value: "외상", label: "미지급에서 빼기", hint: "거래처에 줄 돈이 그만큼 줄어요" },
  { value: "계좌이체", label: "계좌로 돌려받음", hint: "미지급은 그대로, 돈은 통장으로 받았어요" },
  { value: "현금", label: "현금으로 돌려받음", hint: "미지급은 그대로, 현금으로 받았어요" },
];

/**
 * 매입 반품: 이 매입에서 되돌려 보낸 부품(수량)·기계·작업기·기타를 고르면
 * 부품 재고에서 빼고, 재고 기계는 지우고, 지출에 마이너스 1줄, 외상이면 거래처 미지급에서 뺀다 (create_purchase_return).
 */
export default function PurchaseReturnDialog({ orig, purchases, open, onOpenChange, onSaved }: {
  orig: PurchaseRow; purchases: PurchaseRow[]; open: boolean; onOpenChange: (v: boolean) => void; onSaved?: (id: string) => void;
}) {
  const qc = useQueryClient();
  const lines = useMemo(() => returnableLines(orig, purchases), [orig, purchases]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [price, setPrice] = useState<Record<string, number>>({});
  const [machines, setMachines] = useState<Set<string>>(new Set());
  const [etc, setEtc] = useState<Record<number, number>>({});
  const [settle, setSettle] = useState<Settle>("외상");
  const [date, setDate] = useState(kstToday());
  const [memo, setMemo] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQty({}); setMachines(new Set()); setEtc({}); setMemo(""); setDate(kstToday());
    setPrice(Object.fromEntries(lines.flatMap((l) => (l.kind === "부품" ? [[l.part_code, l.unit_price]] : []))));
    setSettle(isCredit(orig.payment_method) ? "외상" : "계좌이체");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const branch = orig.part_receipts?.branch ?? orig.branch ?? "장흥";
  const pending = orig.part_receipts?.status === "pending";
  const codes = lines.flatMap((l) => (l.kind === "부품" ? [l.part_code] : []));
  const { data: stock } = useQuery({
    queryKey: ["return-stock", branch, codes.join("|")],
    enabled: open && codes.length > 0,
    queryFn: async () => {
      const { data } = await db.from("inventory").select("part_code, quantity").eq("branch", branch).in("part_code", codes);
      return new Map(((data ?? []) as { part_code: string; quantity: number | null }[]).map((r) => [r.part_code.toUpperCase(), Number(r.quantity ?? 0)]));
    },
  });

  const items = [
    ...lines.flatMap((l) => (l.kind === "부품" && (qty[l.part_code] ?? 0) > 0
      ? [{ item_kind: "부품", part_code: l.part_code, name: l.name, quantity: qty[l.part_code], unit_price: price[l.part_code] ?? l.unit_price }] : [])),
    ...lines.flatMap((l) => ((l.kind === "기계" || l.kind === "작업기") && machines.has(l.machine_id)
      ? [{ item_kind: l.kind, machine_id: l.machine_id, name: l.name, quantity: 1, unit_price: l.unit_price }] : [])),
    ...lines.flatMap((l, i) => (l.kind === "기타" && (etc[i] ?? 0) > 0 ? [{ item_kind: "기타", name: l.name, quantity: 1, unit_price: etc[i] }] : [])),
  ];
  const { supply, vat, total } = returnTotals(orig, items.reduce((s, i) => s + Math.round(i.quantity * i.unit_price), 0));
  const short = lines.find((l) => l.kind === "부품" && (qty[l.part_code] ?? 0) > 0 && stock && (qty[l.part_code] ?? 0) > (stock.get(l.part_code) ?? 0));

  const save = async () => {
    if (!items.length) { toast.error("반품할 것을 골라 주세요"); return; }
    const hasMachine = items.some((i) => i.item_kind === "기계" || i.item_kind === "작업기");
    if (hasMachine && !(await confirmAction("반품한 기계·작업기는 기계관리 재고에서 지워져요. 이 반품은 나중에 되돌릴 수 없어요. 계속할까요?"))) return;
    setSaving(true);
    const { data, error } = await db.rpc("create_purchase_return", {
      p: { return_of: orig.id, purchase_date: date, payment_method: settle, memo: memo.trim() || null, items },
    });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`${orig.vendor_name} 반품 ${won(total)}을 등록했어요`, {
      description: settle === "외상" ? "거래처 미지급에서 뺐어요" : "돌려받은 돈으로 적었어요",
    });
    invalidatePurchases(qc);
    qc.invalidateQueries({ queryKey: ["inventory"] });
    onOpenChange(false);
    onSaved?.(data as string);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-lg max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="반품 등록" onClose={() => onOpenChange(false)} onSave={save} saving={saving} saveDisabled={!items.length || !!short} saveLabel="반품" />
        <div className={`flex-1 overflow-y-auto space-y-4 pb-3 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs">
            {orig.vendor_name} · {orig.purchase_date} 매입에서 되돌려 보낸 것을 고르세요. 부품은 {branch} 창고 재고에서 빠지고, 지출 관리에는 마이너스로 들어가요.
          </DialogDescription>

          {pending && codes.length > 0 && (
            <p className="rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-300 px-3 py-2 text-sm">
              부품이 아직 입고 전이에요. 안 받을 부품은 부품 입고에서 「안 들어옴」으로 처리하거나 이 매입을 고쳐 주세요.
            </p>
          )}
          {lines.length === 0 && <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">반품할 수 있는 것이 없어요. (이미 다 반품했거나, 안 들어온 부품이거나, 판 기계예요)</p>}

          {lines.some((l) => l.kind === "부품") && !pending && (
            <section className="space-y-2">
              <h3 className="text-sm font-bold">부품</h3>
              <ul className="rounded-2xl border divide-y">
                {lines.map((l) => {
                  if (l.kind !== "부품") return null;
                  const n = qty[l.part_code] ?? 0;
                  const have = stock?.get(l.part_code);
                  const set = (v: number) => setQty({ ...qty, [l.part_code]: Math.max(0, Math.min(l.left, v)) });
                  return (
                    <li key={l.part_code} className="px-3 py-2.5 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium truncate">{l.name}</span>
                          <span className="block text-xs text-muted-foreground"><span className="font-mono">{l.part_code}</span> · 산 것 {l.bought}{l.received !== l.bought ? ` · 받은 것 ${l.received}` : ""}{l.returned ? ` · 반품 ${l.returned}` : ""} · 창고 {have ?? "…"}개</span>
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button type="button" size="icon" variant="outline" className="h-9 w-9" aria-label="하나 빼기" onClick={() => set(n - 1)} disabled={n <= 0}><Minus className="h-4 w-4" /></Button>
                          <Input inputMode="numeric" aria-label={`${l.part_code} 반품 수량`} className="w-14 h-9 text-center tabular-nums" value={n || ""} placeholder="0"
                            onChange={(e) => set(Number(digits(e.target.value)) || 0)} />
                          <Button type="button" size="icon" variant="outline" className="h-9 w-9" aria-label="하나 더" onClick={() => set(n + 1)} disabled={n >= l.left}><Plus className="h-4 w-4" /></Button>
                        </div>
                      </div>
                      {n > 0 && (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-muted-foreground">단가</span>
                          <Input inputMode="numeric" aria-label={`${l.part_code} 반품 단가`} className="h-8 w-28 text-right tabular-nums" value={(price[l.part_code] ?? 0).toLocaleString("ko-KR")}
                            onChange={(e) => setPrice({ ...price, [l.part_code]: Number(digits(e.target.value)) || 0 })} />
                          <span className="ml-auto font-semibold tabular-nums">{won(n * (price[l.part_code] ?? 0))}</span>
                        </div>
                      )}
                      {n > 0 && have != null && n > have && <p className="text-xs text-rose-600">창고에 {have}개뿐이에요. 다른 창고에 있으면 「창고 이동」부터 해 주세요.</p>}
                      {n === 0 && l.left > 1 && <button type="button" className="text-xs text-primary" onClick={() => set(l.left)}>남은 {l.left}개 전부</button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {lines.some((l) => l.kind === "기계" || l.kind === "작업기") && (
            <section className="space-y-2">
              <h3 className="text-sm font-bold">기계 · 작업기 <span className="font-normal text-xs text-muted-foreground">재고인 것만</span></h3>
              <ul className="rounded-2xl border divide-y">
                {lines.map((l) => (l.kind === "기계" || l.kind === "작업기") && (
                  <li key={l.machine_id}>
                    <label className="flex items-center gap-2 px-3 py-2.5 cursor-pointer">
                      <Checkbox checked={machines.has(l.machine_id)} onCheckedChange={(v) => { const s = new Set(machines); if (v) s.add(l.machine_id); else s.delete(l.machine_id); setMachines(s); }} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{l.name}</span>
                        <span className="block text-xs text-muted-foreground">{l.kind} · 제조번호 {l.serial && !isUnknownSerial(l.serial) ? l.serial : "없음"}</span>
                      </span>
                      <span className="tabular-nums text-sm font-semibold">{won(l.unit_price)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {lines.some((l) => l.kind === "기타") && (
            <section className="space-y-2">
              <h3 className="text-sm font-bold">기타 <span className="font-normal text-xs text-muted-foreground">돌려받는 금액</span></h3>
              <ul className="rounded-2xl border divide-y">
                {lines.map((l, i) => l.kind === "기타" && (
                  <li key={i} className="flex items-center gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1 text-sm truncate">{l.name}<span className="block text-xs text-muted-foreground">산 금액 {won(l.amount)}</span></span>
                    <Input inputMode="numeric" aria-label={`${l.name} 반품 금액`} className="h-9 w-32 text-right tabular-nums" placeholder="0" value={etc[i] ? etc[i].toLocaleString("ko-KR") : ""}
                      onChange={(e) => setEtc({ ...etc, [i]: Math.min(l.amount, Number(digits(e.target.value)) || 0) })} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="space-y-2">
            <Label>돈은 어떻게 했나요</Label>
            <div className="grid gap-1.5 sm:grid-cols-3">
              {SETTLE.map((s) => (
                <button key={s.value} type="button" onClick={() => setSettle(s.value)}
                  className={cn("rounded-2xl border px-3 py-2 text-left", settle === s.value ? "border-primary bg-primary/10" : "hover:bg-muted")}>
                  <span className={cn("block text-sm font-semibold", settle === s.value && "text-primary")}>{s.label}</span>
                  <span className="block text-[11px] text-muted-foreground leading-snug">{s.hint}</span>
                </button>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-2 gap-3">
            <div><Label>반품일</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><Label>메모</Label><Input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 규격 틀림" /></div>
          </div>

          <div className="rounded-2xl bg-violet-500/10 px-4 py-3 flex items-center gap-2">
            <Undo2 className="h-5 w-5 text-violet-700 dark:text-violet-300" />
            <span className="text-sm flex-1">반품 {items.length}줄
              {vat > 0 && <span className="block text-xs text-muted-foreground tabular-nums">공급가 {won(supply)} + 부가세 {won(vat)}</span>}</span>
            <span className="text-xl font-extrabold tabular-nums text-violet-700 dark:text-violet-300">{won(total)}</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
