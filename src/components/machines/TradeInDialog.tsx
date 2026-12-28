import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Info, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SellMachinePicker } from "@/components/machines/SellMachinePicker";
import { SaleChoices } from "@/components/machines/TradeLinkDialog";
import { invalidateTradeLinks, useTradeLinkOptions } from "@/components/machines/tradeLinkData";
import { useBoardReservations } from "@/components/operations/stockBoardData";
import { db } from "@/components/partReceipts/receiptData";
import { useLedgerSwitchDate } from "@/components/receivables/receivableData";
import { showAfterSave } from "@/lib/guideBus";
import { todayKst } from "@/lib/kstDate";
import { daysSince, RETURN_SUGGEST_DAYS } from "@/lib/machineSale";
import { saleKey, saleParams } from "@/lib/tradeLink";
import { cn } from "@/lib/utils";

const digits = (s: string) => s.replace(/[^\d]/g, "");
const money = (s: string) => (digits(s) ? Number(digits(s)).toLocaleString("ko-KR") : "");
type Together = "none" | "now" | "sold";
type Machine = { id: string; model_name: string; serial_number: string | null; sale_date: string | null; customers?: { id: string; name: string; phone?: string | null } | null };

/**
 * 중고 인수: 손님 기계를 우리 재고(중고)로 받는다.
 * 새 기계를 팔면서 받는 일이 많아서, 같이 파는 기계가 있는지 물어보고 그 판매의 보상 중고로 잇는다 (나중에 이어도 된다).
 */
export function TradeInDialog({ open, onOpenChange, machine, onCancelSale }: { open: boolean; onOpenChange: (v: boolean) => void; machine: Machine; /** 판매를 잘못 누른 거면 여기서 바로 판매 취소로 */ onCancelSale?: () => void }) {
  const qc = useQueryClient();
  const today = todayKst();
  const [form, setForm] = useState({ price: "", date: today, notes: "" });
  const [together, setTogether] = useState<Together>("none");
  const [sale, setSale] = useState("");
  const [selling, setSelling] = useState(false);
  useEffect(() => { if (open) { setForm({ price: "", date: todayKst(), notes: "" }); setTogether("none"); setSale(""); } }, [open]);

  const owner = machine.customers ?? null;
  const soldDays = daysSince(machine.sale_date, today);
  const { data: options } = useTradeLinkOptions(owner?.id, open);
  const sales = (options?.sales ?? []).filter((s) => s.machine_id !== machine.id);
  const picked = sales.find((s) => saleKey(s) === sale);
  const { data: reservations = [] } = useBoardReservations(open && !!owner);
  const reserved = owner ? reservations.filter((r) => r.buyerId === owner.id) : [];
  const { data: switchDate } = useLedgerSwitchDate();

  const missing = !form.date ? "인수일을 넣어 주세요"
    : together !== "sold" ? null
    : !picked ? "어느 기계를 팔면서 받은 건지 골라 주세요"
    : !digits(form.price) ? "쳐 준 값을 적어 주세요. 값을 안 쳐 줬으면 0을 적어요" : null;

  const mutation = useMutation({
    mutationFn: async () => {
      // 기계 상태·인수 이력·판매와 잇기를 한 번에 (중간에 실패해도 반쯤 바뀐 기계가 남지 않게)
      const { error } = await db.rpc("trade_in_machine", {
        p: { machine_id: machine.id, date: form.date, price: digits(form.price) || null, notes: form.notes || null, ...(together === "sold" ? saleParams(sale) : {}) },
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      invalidateTradeLinks(qc);
      if (!showAfterSave({ kind: "machine_in", id: machine.id, from: "trade_in" })) toast.success("중고로 받았어요", { description: "재고(중고기계)로 들어왔고, 수리 이력은 그대로 이어져요." });
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error("중고 인수를 못 했어요", { description: e.message }),
  });
  const save = () => {
    if (missing) return void toast.error(missing);
    if (together === "now") { onOpenChange(false); setSelling(true); return; }
    mutation.mutate();
  };

  const ask = (v: Together, title: string, hint: string) => (
    <button type="button" onClick={() => setTogether(v)} aria-pressed={together === v}
      className={cn("w-full rounded-xl border px-3 py-2.5 text-left", together === v ? "border-primary bg-primary/10" : "hover:bg-muted/60")}>
      <span className={cn("block text-sm font-semibold", together === v && "text-primary")}>{title}</span>
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </button>
  );

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md max-h-[92vh] overflow-y-auto" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader className="text-left">
            <DialogTitle className="flex items-center gap-2"><Undo2 className="h-4 w-4" /> 중고 인수 (재고 편입)</DialogTitle>
            <DialogDescription>
              {owner ? `${owner.name}님의 ` : ""}<b className="text-foreground">{machine.model_name}</b>을(를) 우리 중고 재고로 받아요. 예전 수리 이력은 기계에 그대로 남아요.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {soldDays != null && soldDays <= RETURN_SUGGEST_DAYS && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                <p>
                {soldDays === 0 ? "오늘" : `${soldDays}일 전에`} 판 기계예요. 「중고 인수」는 <b>이 기계</b>를 손님에게서 되사 올 때 써요.
                손님이 타던 <b>다른 기계</b>를 받은 거면 판매 처리할 때 「보상 중고」에 넣어 주세요.
                </p>
                {onCancelSale && <Button type="button" size="sm" variant="outline" className="mt-2 text-foreground" onClick={() => { onOpenChange(false); onCancelSale(); }}>판매를 잘못 눌렀거나 물리는 거예요</Button>}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label htmlFor="trade-in-date" className="text-xs">인수일 *</Label>
                <Input id="trade-in-date" type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} /></div>
              <div className="space-y-1"><Label htmlFor="trade-in-price" className="text-xs">쳐 준 값 (인수가, 원){together === "sold" ? " *" : ""}</Label>
                <Input id="trade-in-price" inputMode="numeric" className="text-right tabular-nums" value={money(form.price)} onChange={(e) => setForm((f) => ({ ...f, price: digits(e.target.value) }))} placeholder={together === "sold" ? "안 쳐 줬으면 0" : "몰라도 돼요"} /></div>
            </div>

            {owner && (
              <div className="space-y-2">
                <p className="text-sm font-bold">이 중고를 받으면서 파는 기계가 있어요?</p>
                {ask("none", "아니요, 아직 없어요", "나중에 이 손님에게 팔 때 판매 창에 이 중고가 저절로 떠요")}
                {ask("now", "네, 지금 같이 팔아요", reserved.length ? `출고 예정: ${reserved.map((r) => r.machine?.model_name ?? "기계").join(", ")}` : "팔 기계를 고르면 판매와 인수를 한 번에 저장해요")}
                {sales.length > 0 && ask("sold", `네, 이미 판매 처리했어요 (${sales.length})`, "판 기계를 고르면 그 판매의 보상 중고로 이어요")}
                {together === "sold" && <SaleChoices sales={sales} value={sale} onChange={setSale} />}
                {together === "sold" && picked && (
                  <p className="flex gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {switchDate && form.date < switchDate && picked.date < switchDate
                      ? `장부 전환일(${switchDate}) 전 거래라 거래 원장은 안 바뀌어요. 그때 장부는 천년경영이에요.`
                      : "쳐 준 값만큼 손님이 낼 돈에서 빠져요 (거래 원장 「보상 중고 (대물)」)."}
                  </p>
                )}
              </div>
            )}

            {together !== "now" && (
              <div className="space-y-1"><Label htmlFor="trade-in-notes" className="text-xs">비고</Label>
                <Textarea id="trade-in-notes" rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="인수 사유·상태 등 (안 적어도 돼요)" /></div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
            <Button onClick={save} aria-disabled={!!missing} disabled={mutation.isPending} className={cn(missing && "opacity-60")}>
              {mutation.isPending ? "처리 중..." : together === "now" ? "팔 기계 고르기" : "재고로 편입"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {owner && (
        <SellMachinePicker open={selling} onOpenChange={setSelling} buyer={owner} tradeIn={{ machineId: machine.id, model: machine.model_name, price: digits(form.price) }} />
      )}
    </>
  );
}
