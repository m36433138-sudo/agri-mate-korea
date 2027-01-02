import { confirmAction } from "@/components/ui/confirmAction";
import { showAfterSave } from "@/lib/guideBus";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Fuel, Recycle, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { db, invalidateUsed, kstToday, manwon, won } from "@/components/used/usedData";
import { isUnknownSerial } from "@/lib/machineValidation";
import {
  REFUND_METHODS, RETURN_SUGGEST_DAYS, daysSince, emptyReturnForm, returnPayload, returnProblems, returnRefund, suggestedRefund, type FuelMoved, type ReturnForm, type ReturnTradeIn,
} from "@/lib/machineSale";
import { useHelpForm } from "@/lib/helpContext";
import { useCustomerFamily } from "@/components/customers/familyData";
import { returnUnitsPayload, returnUnitsTotal, type ReturnUnit, type ReturnUnitAction } from "@/lib/machineKind";
import { cn } from "@/lib/utils";

const digits = (s: string) => s.replace(/[^\d]/g, "");
const money = (s: string) => (digits(s) ? Number(digits(s)).toLocaleString("ko-KR") : "");
const REASONS = ["마음에 안 듦", "고장·하자", "할부·대출이 안 됨", "다른 기계로 바꿈"];
const FUEL: [FuelMoved, string][] = [["yes", "올렸어요"], ["no", "안 올렸어요"], ["unknown", "몰라요"]];

export type ReturnMachine = {
  id: string; model_name: string | null; serial_number: string | null; manufacturer: string | null; machine_type: string | null;
  sale_price: number | null; sale_date: string | null; customer_id: string | null; customers?: { name?: string | null } | null;
};

/**
 * 판매 취소(반납): 산 지 얼마 안 된 손님이 돌려줄 때 판매를 없던 일로 한다 (cancel_machine_sale 한 번).
 * 기계는 재고로(매입가 그대로, 판매 실적에서 빠짐), 판매 이력에 「반납」(환불액·공제액·사유), 중고 매물은 판매 준비로,
 * 그 판매 때 받은 보상 중고는 돌려주거나 우리가 갖는다. 오래 쓰다 되파는 건 「중고 인수」(onUseTradeIn).
 */
export default function MachineReturnDialog({ open, onOpenChange, machine, onUseTradeIn }: {
  open: boolean; onOpenChange: (v: boolean) => void; machine: ReturnMachine; onUseTradeIn?: () => void;
}) {
  const qc = useQueryClient();
  const today = kstToday();
  const [f, setF] = useState<ReturnForm>(() => emptyReturnForm(today));
  const [saving, setSaving] = useState(false);
  const [unitPicks, setUnitPicks] = useState<Record<string, ReturnUnitAction>>({});
  useEffect(() => { if (open) { setF(emptyReturnForm(kstToday())); setUnitPicks({}); } }, [open]);

  // 그 판매 때 같이 판 작업기 (판매 처리 「달린 작업기 · 같이 팔기」)
  const { data: units = [] } = useQuery({
    queryKey: ["sale-units", machine.id, machine.sale_date],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await db.from("machine_sales_history")
        .select("machine_id, price, event_date, machines!machine_sales_history_machine_id_fkey(model_name, status, customer_id, sale_price)")
        .eq("event_type", "sale").eq("related_machine_id", machine.id).neq("machine_id", machine.id);
      if (error) throw error;
      type Row = { machine_id: string; price: number | null; event_date: string; machines: { model_name: string; status: string | null; customer_id: string | null; sale_price: number | null } | null };
      const seen = new Set<string>();
      return ((data ?? []) as Row[])
        .filter((h) => (!machine.sale_date || h.event_date >= machine.sale_date) && h.machines?.status === "판매완료" && h.machines.customer_id === machine.customer_id)
        .filter((h) => (seen.has(h.machine_id) ? false : (seen.add(h.machine_id), true)))
        .map((h): ReturnUnit => ({ machineId: h.machine_id, model: h.machines?.model_name ?? "작업기", price: h.price ?? h.machines?.sale_price ?? 0 }));
    },
  });

  // 그 판매 때 받은 보상 중고 (판매 처리에서 같이 넣은 것)
  const { data: tradeIns = [] } = useQuery({
    queryKey: ["sale-trade-ins", machine.id, machine.sale_date],
    enabled: open,
    queryFn: async () => {
      const [{ data, error }, last] = await Promise.all([
        db.from("machine_sales_history")
          .select("machine_id, price, event_date, sale_history_id, machines!machine_sales_history_machine_id_fkey(model_name, status)")
          .eq("event_type", "trade_in").eq("related_machine_id", machine.id),
        db.from("machine_sales_history").select("id").eq("machine_id", machine.id).eq("event_type", "sale").order("created_at", { ascending: false }).limit(1),
      ]);
      if (error || last.error) throw error ?? last.error;
      const saleId = (last.data as { id: string }[] | null)?.[0]?.id;
      // 따로 받아 나중에 이은 중고는 이은 그 판매 것만 (cancel_machine_sale과 같은 규칙)
      return ((data ?? []) as { machine_id: string; price: number | null; event_date: string; sale_history_id: string | null; machines: { model_name: string; status: string | null } | null }[])
        .filter((h) => (h.sale_history_id ? h.sale_history_id === saleId : !machine.sale_date || h.event_date >= machine.sale_date))
        .map((h): ReturnTradeIn => ({ machineId: h.machine_id, model: h.machines?.model_name ?? "보상 기계", price: h.price ?? 0, status: h.machines?.status ?? null }));
    },
  });

  const used = machine.machine_type === "중고기계";
  const buyer = machine.customers?.name || "이름 모름 손님";
  const days = daysSince(machine.sale_date, today);
  const late = days != null && days > RETURN_SUGGEST_DAYS;
  // 같이 반납하는 작업기 값도 돌려준다 (손님이 가지는 작업기 값은 그대로 청구)
  const fullRefund = returnRefund(machine.sale_price, f.deduction, tradeIns, f.tradeIns) + returnUnitsTotal(units, unitPicks);
  // 아직 안 받은 돈은 돌려줄 돈이 아니다: 원장 잔액(미수 함께면 대표 장부)이 남은 만큼 빼고 채워 준다
  const { data: fam, isLoading: famLoading } = useCustomerFamily(open ? machine.customer_id : null);
  const owed = !machine.customer_id || !fam ? null : fam.outstanding[fam.head?.id ?? machine.customer_id] ?? 0;
  const autoRefund = suggestedRefund(fullRefund, owed);
  const refund = f.refundTouched ? Number(digits(f.refund)) || 0 : autoRefund;
  const problems = [...returnProblems(f, tradeIns, machine.sale_date, refund), ...(famLoading && !f.refundTouched ? ["손님 잔액을 확인하는 중이에요. 잠깐만 기다려 주세요"] : [])];
  const set = <K extends keyof ReturnForm>(k: K, v: ReturnForm[K]) => setF((x) => ({ ...x, [k]: v }));

  const steps = useMemo(() => {
    const out = [`기계가 재고로 돌아가요 · ${buyer} 연결이 풀리고 판매가·판매일이 지워져 판매 실적에서 빠져요 (매입가·입고일은 그대로)`];
    out.push(`판매 이력에 「판매 취소(반납)」 · 환불 ${won(refund)}${refund > 0 && f.method ? ` (${f.method === "계좌이체" ? "통장" : f.method})` : ""}${Number(digits(f.deduction)) ? ` · 공제 ${won(Number(digits(f.deduction)))}` : ""}`);
    if (used) out.push(`중고 매물은 「판매 준비」로 돌아가요 (마켓 공개는 꺼져요)${f.fuel !== "no" ? " · 면세유는 「정리 전」으로 표시" : ""}`);
    else out.push("새기계로 판 거라 새기계 재고로 돌아가요. 많이 썼으면 「기계 정보 수정」에서 구분을 중고기계로 바꿔 주세요");
    for (const u of units) {
      out.push((unitPicks[u.machineId] ?? "back") === "back"
        ? `같이 판 작업기 ${u.model}도 재고로 돌아와 이 기계에 다시 달려요${u.price ? ` (작업기 값 ${won(u.price)} 환불에 포함)` : ""}`
        : `작업기 ${u.model}은(는) 손님이 그대로 가져요${u.price ? ` (작업기 값 ${won(u.price)}은 청구 그대로)` : ""}`);
    }
    for (const t of tradeIns) {
      const a = f.tradeIns[t.machineId];
      if (a === "back") out.push(`보상 중고 ${t.model}은(는) 손님에게 돌려줘요 (받기 전 상태로, 재고에서 빠짐)`);
      if (a === "keep") out.push(`보상 중고 ${t.model}은(는) 재고에 그대로 둬요 (보상가 ${won(t.price)}도 손님에게 줄 돈)`);
    }
    return out;
  }, [buyer, refund, f, used, tradeIns, units, unitPicks]);

  useHelpForm("machine-return", {
    screen: "판매 취소(반납)",
    fields: { 기계: machine.model_name, 구매자: buyer, 판매일: machine.sale_date, "판매 뒤 며칠": days, 반납일: f.date, 사유: f.reason, 환불액: refund, "보상 중고": tradeIns.length },
    problems,
  });

  const save = async () => {
    if (!(await confirmAction(`정말 판매를 취소할까요?\n\n${steps.map((s) => `• ${s}`).join("\n")}`, "discard"))) return;
    setSaving(true);
    const payload = { ...returnPayload({ ...f, refund: String(refund), refundTouched: true }, machine.id, machine.sale_price, tradeIns), ...(units.length ? { attachments: returnUnitsPayload(units, unitPicks) } : {}) };
    const { error } = await supabase.rpc("cancel_machine_sale" as never, { p: payload } as never);
    setSaving(false);
    if (error) { toast.error("판매 취소를 못 했어요", { description: error.message }); return; }
    for (const k of ["machine", "machines", "machine-units", "machine-sales-history", "customers", "customer-machines", "customer-machine-history", "sale-trade-ins", "sale-units", "sale-buyer-machines", "trade-link-options", "customer-ledger", "customer-family", "finance", "outside-sales", "vat-summary"]) qc.invalidateQueries({ queryKey: [k] });
    invalidateUsed(qc);
    if (!showAfterSave({ kind: "machine_return", machineId: machine.id })) toast.success("판매를 취소했어요", { description: `환불 ${won(refund)} · 고객 거래 원장에 매출 취소·공제·환불이 적혔어요`, duration: 8000 });
    onOpenChange(false);
  };

  const chip = (on: boolean, text: string, onClick: () => void, opts: { key?: string; disabled?: boolean } = {}) => (
    <button key={opts.key ?? text} type="button" onClick={onClick} disabled={opts.disabled} aria-pressed={on}
      className={cn("rounded-full border px-3 py-1.5 text-sm", on ? "border-primary bg-primary/15 text-primary font-semibold" : "text-muted-foreground hover:bg-muted", opts.disabled && "opacity-50 cursor-not-allowed")}>{text}</button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-2xl max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="판매 취소(반납)" onClose={() => onOpenChange(false)} onSave={save} saving={saving}
          saveLabel="판매 취소" saveDisabled={problems.length > 0} blockedReasons={problems} />
        <div className={`flex-1 overflow-y-auto space-y-5 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription asChild>
            <div className="rounded-2xl bg-muted/60 p-3 text-sm flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-base font-bold text-foreground">{machine.manufacturer} {machine.model_name}</span>
              <span className="text-xs">{machine.machine_type} · 제조번호 {machine.serial_number && !isUnknownSerial(machine.serial_number) ? machine.serial_number : "없음"}</span>
              <span className="text-xs">{buyer} · {machine.sale_date ?? "-"} 판매{days != null ? ` (${days}일 전)` : ""} · {won(machine.sale_price)}</span>
            </div>
          </DialogDescription>

          {late ? (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
              <p className="text-sm font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-300"><AlertTriangle className="h-4 w-4" />판매한 지 {days}일 지났어요</p>
              <p className="text-xs text-amber-800 dark:text-amber-300">손님이 쓰다가 우리에게 다시 파는 거면 「중고 인수」가 맞아요. 판매 실적은 그대로 두고 새로 사 오는 걸로 기록해요. 판매 자체를 없던 일로 할 때만 판매 취소를 하세요.</p>
              {onUseTradeIn && <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => { onOpenChange(false); onUseTradeIn(); }}><Undo2 className="h-4 w-4" />중고 인수로 하기</Button>}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              판매를 없던 일로 해요. 손님이 오래 쓰다가 다시 파는 거면 「중고 인수」를 쓰세요.
              금액이나 손님을 잘못 넣은 판매면 이 창을 닫고 「소유 · 판매 이력」 줄의 ⋯에서 지우거나 옮기는 게 맞아요. 반납 기록이 안 남아요.
            </p>
          )}

          <section className="space-y-3">
            <h3 className="text-sm font-bold">언제, 왜 돌려줬어요?</h3>
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              <div className="space-y-1"><Label className="text-xs">반납일 *</Label><Input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></div>
              <div className="space-y-1">
                <Label className="text-xs">사유 *</Label>
                <div className="flex flex-wrap gap-1.5">{REASONS.map((r) => chip(f.reason === r, r, () => set("reason", r)))}</div>
                <Textarea rows={2} value={f.reason} onChange={(e) => set("reason", e.target.value)} placeholder="예: 시운전 뒤 변속 충격이 크다고 함" maxLength={500} />
              </div>
            </div>
          </section>

          {units.length > 0 && (
            <section className="space-y-2 rounded-2xl border p-3">
              <h3 className="text-sm font-bold">이 판매 때 같이 판 작업기</h3>
              {units.map((u) => (
                <div key={u.machineId} className="rounded-xl bg-muted/50 p-2.5 space-y-1.5">
                  <p className="text-sm"><span className="font-semibold">{u.model}</span> <span className="text-muted-foreground text-xs">작업기 값 {won(u.price)}</span></p>
                  <div className="flex flex-wrap gap-1.5">
                    {chip((unitPicks[u.machineId] ?? "back") === "back", "같이 반납", () => setUnitPicks((x) => ({ ...x, [u.machineId]: "back" })), { key: "b" })}
                    {chip(unitPicks[u.machineId] === "keep", "손님이 가짐", () => setUnitPicks((x) => ({ ...x, [u.machineId]: "keep" })), { key: "k" })}
                  </div>
                </div>
              ))}
            </section>
          )}

          {tradeIns.length > 0 && (
            <section className="space-y-2 rounded-2xl border p-3">
              <h3 className="text-sm font-bold flex items-center gap-1.5"><Recycle className="h-4 w-4 text-primary" />이 판매 때 받은 보상 중고</h3>
              {tradeIns.map((t) => {
                const stock = t.status === "재고중";
                return (
                  <div key={t.machineId} className="rounded-xl bg-muted/50 p-2.5 space-y-1.5">
                    <p className="text-sm"><span className="font-semibold">{t.model}</span> <span className="text-muted-foreground text-xs">보상가 {won(t.price)} · 지금 {t.status ?? "-"}</span></p>
                    <div className="flex flex-wrap gap-1.5">
                      {chip(f.tradeIns[t.machineId] === "back", "손님에게 돌려줌", () => set("tradeIns", { ...f.tradeIns, [t.machineId]: "back" }), { key: "b", disabled: !stock })}
                      {chip(f.tradeIns[t.machineId] === "keep", "우리가 가짐", () => set("tradeIns", { ...f.tradeIns, [t.machineId]: "keep" }), { key: "k" })}
                    </div>
                    {!stock && <p className="text-[11px] text-amber-700 dark:text-amber-300">이미 재고가 아니라 돌려줄 수 없어요. 보상가만큼 손님에게 돈으로 줘야 해요.</p>}
                  </div>
                );
              })}
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-sm font-bold">돌려줄 돈</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label className="text-xs">공제액 <span className="font-normal text-muted-foreground">(사용료·수리비)</span></Label>
                <Input inputMode="numeric" className="text-right tabular-nums" value={money(f.deduction)} onChange={(e) => set("deduction", digits(e.target.value))} placeholder="없으면 비워 두세요" />
              </div>
              <div className="space-y-1"><Label className="text-xs">환불액 (원) *</Label>
                <Input inputMode="numeric" className="text-right tabular-nums font-semibold" value={f.refundTouched ? money(f.refund) : autoRefund.toLocaleString("ko-KR")}
                  onChange={(e) => setF((x) => ({ ...x, refund: digits(e.target.value), refundTouched: true }))} />
                <p className="text-[11px] text-muted-foreground">
                  {f.refundTouched
                    ? <button type="button" className="text-primary underline" onClick={() => setF((x) => ({ ...x, refund: "", refundTouched: false }))}>자동 계산으로 ({manwon(autoRefund)})</button>
                    : `${units.length ? "판매가 + 같이 반납하는 작업기 값" : "판매가"} − 공제액 − 돌려주는 보상 중고값${owed ? " − 아직 안 받은 돈" : ""}`}
                </p>
              </div>
            </div>
            {refund > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs">어떻게 돌려줬어요? *</Label>
                <div className="flex flex-wrap gap-1.5">{REFUND_METHODS.map((m) => chip(f.method === m, m === "계좌이체" ? "통장" : m, () => set("method", m), { key: m }))}</div>
              </div>
            )}
            {owed != null && owed > 0 && autoRefund < fullRefund && (
              <p className="rounded-xl bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                {buyer}님에게 아직 못 받은 돈이 {won(owed)} 있어요. {autoRefund === 0 ? "받은 돈이 없으니 돌려줄 돈도 0원으로 뒀어요." : `그래서 돌려줄 돈을 ${won(autoRefund)}으로 뒀어요.`} 판매가는 장부에서 따로 빠져요. 실제로 돌려준 돈이 다르면 고쳐 주세요.
              </p>
            )}
            <p className="text-xs text-muted-foreground">저장하면 고객 거래 원장에 매출 취소(−판매가)·공제·환불 지급이 적혀 잔액이 맞춰져요. 천년경영도 같이 쓰는 동안은 그쪽에도 매출 취소 전표를 넣어 주세요.</p>
          </section>

          {used && (
            <section className="space-y-2 rounded-2xl border p-3">
              <h3 className="text-sm font-bold flex items-center gap-1.5"><Fuel className="h-4 w-4" />구매자가 면세유 카드에 이 기계를 올렸나요?</h3>
              <div className="flex flex-wrap gap-1.5">{FUEL.map(([v, t]) => chip(f.fuel === v, t, () => set("fuel", v), { key: v }))}</div>
              <p className="text-[11px] text-muted-foreground">{f.fuel === "no" ? "면세유 상태는 팔기 전 그대로 둬요." : "매물에 「면세유 정리 전」으로 표시돼요. 그 손님 카드에서 빼야 다음 손님에게 넘길 수 있어요."}</p>
            </section>
          )}

          <section className="rounded-2xl bg-muted/60 p-3 space-y-1.5">
            <p className="text-sm font-bold">이렇게 처리돼요</p>
            <ul className="text-sm space-y-1">{steps.map((s) => <li key={s} className="flex gap-1.5"><span className="text-muted-foreground">•</span><span>{s}</span></li>)}</ul>
            {problems.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300 pt-1">아직: {problems.join(" · ")}</p>}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
