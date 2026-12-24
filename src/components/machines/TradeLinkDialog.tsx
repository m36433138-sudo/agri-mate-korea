import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Link2, Link2Off, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BalanceLine } from "@/components/customers/LedgerPickList";
import type { TradeRow } from "@/components/machines/MachineTradeFix";
import { invalidateTradeLinks, useTradeLinkOptions } from "@/components/machines/tradeLinkData";
import { db } from "@/components/partReceipts/receiptData";
import { won } from "@/components/used/usedData";
import { todayKst } from "@/lib/kstDate";
import { tradeCustomer } from "@/lib/machineSale";
import { isUnknownSerial } from "@/lib/machineValidation";
import { dayText, linkNotes, priceText, saleKey, saleParams, takenKey, takenParams, type LinkPreview, type SaleOption } from "@/lib/tradeLink";
import { cn } from "@/lib/utils";

const digits = (s: string) => s.replace(/[^\d]/g, "");
const money = (s: string) => (digits(s) ? Number(digits(s)).toLocaleString("ko-KR") : "");
const serialText = (s: string | null) => (s && !isUnknownSerial(s) ? s : "제조번호 없음");

function Choice({ on, onClick, title, lines }: { on: boolean; onClick: () => void; title: string; lines: string[] }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cn("w-full rounded-xl border px-3 py-2 text-left", on ? "border-primary bg-primary/10" : "hover:bg-muted/60")}>
      <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{title}</span>
      {lines.map((l) => <span key={l} className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{l}</span>)}
    </button>
  );
}

/** 그 손님에게 판 기계 고르기 */
export function SaleChoices({ sales, value, onChange }: { sales: SaleOption[]; value: string; onChange: (key: string) => void }) {
  const today = todayKst();
  return (
    <div className="max-h-60 space-y-1.5 overflow-y-auto">
      {sales.map((s) => (
        <Choice key={saleKey(s)} on={value === saleKey(s)} onClick={() => onChange(saleKey(s))} title={s.model}
          lines={[`${dayText(s.date, today)} 판매${s.price ? ` · ${won(s.price)}` : ""} · ${serialText(s.serial)}`,
            ...(s.trade_ins.length ? [`이미 받은 보상 중고: ${s.trade_ins.map((t) => t.model).join(", ")}`] : [])]} />
      ))}
    </div>
  );
}

/** trade: 중고 인수 줄에서 판 기계 고르기 · sale: 판매 줄에서 받은 중고 고르기 */
export type LinkTarget = { kind: "trade" | "sale"; row: TradeRow };

/**
 * 따로 저장한 중고 인수와 기계 판매를 나중에 잇기 · 쳐 준 값 고치기 · 떼기 (link_trade_in).
 * 저장 전에 손님 잔액이 어떻게 바뀌는지 미리 보여 준다.
 */
export function TradeLinkDialog({ target, onClose, model }: { target: LinkTarget | null; onClose: () => void; model: string }) {
  const qc = useQueryClient();
  const today = todayKst();
  const row = target?.row, isTrade = target?.kind === "trade";
  const who = row ? tradeCustomer(row) : null;
  const linked = isTrade && !!row?.related_machine_id;
  const { data: options, isLoading, error: loadError } = useTradeLinkOptions(who?.id, !!target);
  const [pick, setPick] = useState("");
  const [price, setPrice] = useState("");
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPick(""); setOff(false); setPrice(target?.kind === "trade" ? priceText(target.row.price) : ""); }, [target]);
  // 이미 이어 둔 중고면 그 판매를 골라 둔다
  useEffect(() => {
    if (!options || !linked || !row) return;
    const s = options.sales.find((x) => (row.sale_history_id ? x.sale_id === row.sale_history_id : x.machine_id === row.related_machine_id));
    if (s) setPick((p) => p || saleKey(s));
  }, [options, linked, row]);
  const [askPrice, setAskPrice] = useState("");
  useEffect(() => { const t = setTimeout(() => setAskPrice(price), 350); return () => clearTimeout(t); }, [price]);

  const params = off ? { trade_in_id: row?.id, unlink: true } : isTrade ? { trade_in_id: row?.id, ...saleParams(pick) } : { sale_id: row?.id, ...takenParams(pick) };
  const ready = !!row && (off || (!!pick && askPrice !== ""));
  const preview = useQuery({
    queryKey: ["trade-link-preview", row?.id, off, pick, askPrice],
    enabled: ready && !busy, retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("link_trade_in", { p: { ...params, price: askPrice, dry: true } });
      if (error) throw new Error(error.message);
      return data as LinkPreview;
    },
  });
  const none = !!options && (isTrade ? options.sales.length : options.trade_ins.length) === 0;
  const missing = off ? null
    : !pick ? (isTrade ? "이 중고를 받으면서 판 기계를 골라 주세요" : "이 기계를 팔면서 받은 중고를 골라 주세요")
    : price === "" ? "쳐 준 값을 적어 주세요. 값을 안 쳐 줬으면 0을 적어요" : null;
  const problem = missing ?? (preview.error ? (preview.error as Error).message : null);
  const waiting = !problem && (!preview.data || askPrice !== price);

  const save = async () => {
    if (problem) return void toast.error(problem);
    if (waiting) return;
    setBusy(true);
    const { error } = await db.rpc("link_trade_in", { p: { ...params, price } });
    setBusy(false);
    if (error) return void toast.error(off ? "떼지 못했어요" : "잇지 못했어요", { description: error.message });
    invalidateTradeLinks(qc);
    toast.success(off ? "판매에서 뗐어요" : "보상 중고로 이었어요", { description: off ? "중고는 재고에 그대로 있어요" : "판매 이력에서 다시 고치거나 뗄 수 있어요" });
    onClose();
  };

  const p = preview.data;
  return (
    <Dialog open={!!target} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>{linked ? "보상 중고 잇기 고치기" : "보상 중고로 잇기"}</DialogTitle>
          <DialogDescription>
            {isTrade ? "이 중고를 받으면서 판 기계를 고르면 한 거래로 이어져요." : "이 기계를 팔면서 받은 중고를 고르면 한 거래로 이어져요."}
          </DialogDescription>
        </DialogHeader>
        {row && (
          <div className="space-y-4 text-sm">
            <div className="rounded-2xl border p-3">
              <p className="font-semibold [overflow-wrap:anywhere]">{model}</p>
              <p className="text-muted-foreground">{dayText(row.event_date, today)}에 {isTrade ? "받은 중고" : "판 기계"}{who ? ` · ${who.name}` : ""}</p>
            </div>
            {!off && (
              <>
                {isLoading ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />찾는 중…</p>
                  : loadError ? <p className="text-destructive">{(loadError as Error).message}</p>
                  : none ? (
                    <p className="rounded-xl border border-dashed p-3 text-muted-foreground">
                      {isTrade ? "이 손님에게 판 기계가 아직 없어요. 새 기계를 팔 때 판매 창 3번에 이 중고가 저절로 떠요."
                        : "이 손님에게서 받아 둔 중고가 없어요. 손님 기계 화면에서 「중고 인수」로 받으면 여기에 나와요."}
                    </p>
                  ) : isTrade ? <SaleChoices sales={options?.sales ?? []} value={pick} onChange={setPick} />
                  : (
                    <div className="max-h-60 space-y-1.5 overflow-y-auto">
                      {(options?.trade_ins ?? []).map((t) => (
                        <Choice key={takenKey(t)} on={pick === takenKey(t)} onClick={() => { setPick(takenKey(t)); setPrice(priceText(t.price)); }} title={t.model}
                          lines={[`${dayText(t.date, today)}에 받음${priceText(t.price) ? ` · ${won(t.price!)}` : ""} · ${serialText(t.serial)}`]} />
                      ))}
                    </div>
                  )}
                {!!pick && (
                  <div className="max-w-[14rem] space-y-1"><Label htmlFor="trade-link-price" className="text-xs">쳐 준 값 (보상가, 원) *</Label>
                    <Input id="trade-link-price" inputMode="numeric" className="text-right tabular-nums" value={money(price)} onChange={(e) => setPrice(digits(e.target.value))} placeholder="예: 6,000,000" /></div>
                )}
              </>
            )}
            {ready && (
              <section className="space-y-2 rounded-2xl bg-muted/50 p-3" aria-live="polite">
                {preview.error ? <p className="text-destructive">{(preview.error as Error).message}</p>
                  : !p ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />어떻게 되는지 계산하는 중…</p>
                  : <>
                      {p.before != null && p.after != null && p.before !== p.after && <BalanceLine name={`${who?.name ?? "손님"} 잔액`} before={p.before} after={p.after} />}
                      {linkNotes(p, off ? "unlink" : "link", Number(askPrice) || 0).map((n) => <p key={n} className="flex gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{n}</p>)}
                    </>}
              </section>
            )}
            {linked && (
              <Button type="button" variant="ghost" size="sm" className="gap-1.5 px-2 text-muted-foreground" onClick={() => setOff((v) => !v)}>
                {off ? <Link2 className="h-4 w-4" /> : <Link2Off className="h-4 w-4" />}{off ? "떼지 않고 값·판매 고치기" : "이 판매에서 떼기"}
              </Button>
            )}
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>취소</Button>
          <Button onClick={() => void save()} aria-disabled={!!problem} disabled={busy || waiting} className={cn("gap-1.5", problem && "opacity-60")}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : off ? <Link2Off className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}{off ? "떼기" : linked ? "저장" : "잇기"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
