import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Loader2, UserRoundSearch } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateLedgerMoves, useCustomerLedger } from "@/components/customers/ledgerData";
import { BalanceLine, LedgerPickList } from "@/components/customers/LedgerPickList";
import { undoMove } from "@/components/customers/LedgerHistoryDialog";
import { useCustomerFamily } from "@/components/customers/familyData";
import { newBookView } from "@/lib/customerLedger";
import { carryNote, moveItems, moveKeys, type MoveResult } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

type Who = { id: string; name: string };

/**
 * 거래 원장의 거래를 다른 고객 장부로 옮긴다 (잘못 올렸을 때, 대신 계산해 줄 때).
 * dates가 있으면 그 날들의 거래를 모두 고른 채로 열고, 없으면 최근 거래에서 고른다.
 */
export function LedgerMoveDialog({ open, onOpenChange, customer, dates }: {
  open: boolean; onOpenChange: (v: boolean) => void; customer: Who; dates?: string[];
}) {
  const qc = useQueryClient();
  const { data, isLoading } = useCustomerLedger(customer.id, open);
  const { data: fam } = useCustomerFamily(open ? customer.id : null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [to, setTo] = useState<Who | null>(null);
  const [tag, setTag] = useState<boolean | null>(null);
  const [state, setState] = useState<"auto" | "done" | "not_done">("auto");
  const [note, setNote] = useState("");
  const [pickOpen, setPickOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const dateKey = dates?.join(",") ?? "";

  const items = useMemo(() => {
    const all = moveItems(newBookView(data?.lines ?? []));
    const only = dateKey ? new Set(dateKey.split(",")) : null;
    return all.filter((i) => !only || only.has(i.date)).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }, [data, dateKey]);
  const loaded = !!data;
  useEffect(() => {
    if (!open) return;
    setTo(null); setTag(null); setState("auto"); setNote("");
  }, [open, customer.id]);
  // 열 때 한 번만 고른다 (원장을 다시 읽어 와도 고르던 것은 그대로)
  const ready = useRef(false);
  useEffect(() => {
    if (!open) { ready.current = false; return; }
    if (!loaded || ready.current) return;
    ready.current = true;
    setPicked(new Set(dateKey ? items.filter((i) => !i.blocked).map((i) => i.id) : []));
  }, [open, loaded, dateKey, items]);

  const chosen = items.filter((i) => picked.has(i.id));
  const keys = moveKeys(chosen);
  const total = chosen.reduce((s, i) => s + i.amount, 0);
  const relatives = (fam?.relations ?? []).map((r) => ({ id: r.other_id, name: r.other_name }));

  const params = { from_customer: customer.id, to_customer: to?.id, keys, keep_tag: tag ?? true, mj_state: state };
  const preview = useQuery({
    queryKey: ["ledger-move-preview", customer.id, to?.id, [...keys].sort().join("|"), state],
    enabled: open && !!to && keys.length > 0,
    retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const { data: r, error } = await db.rpc("move_ledger_lines", { p: { ...params, dry: true } });
      if (error) throw new Error(error.message);
      return r as MoveResult;
    },
  });
  const p = preview.data;
  const missing = !keys.length ? "옮길 거래를 골라 주세요" : !to ? "받을 고객을 골라 주세요" : tag === null ? "왜 옮기는지 골라 주세요"
    : preview.error ? (preview.error as Error).message : p?.ask ? "천년경영에서도 옮겼는지 골라 주세요" : null;

  const save = async () => {
    if (missing) return toast.error(missing);
    if (!to || !p) return;
    setBusy(true);
    const { data: r, error } = await db.rpc("move_ledger_lines", { p: { ...params, note } });
    setBusy(false);
    if (error) return toast.error("옮기지 못했어요", { description: error.message });
    const res = r as MoveResult;
    invalidateLedgerMoves(qc);
    toast.success(`${to.name}님 장부로 ${res.line_count}건을 옮겼어요`, {
      description: `${customer.name} 잔액 ${signedWon(res.from.after)} · ${to.name} 잔액 ${signedWon(res.to.after)}`,
      duration: 10_000, action: { label: "되돌리기", onClick: () => void undoMove(res.move_id!, () => invalidateLedgerMoves(qc)) },
    });
    onOpenChange(false);
  };
  const flip = (ids: string[], on: boolean) => setPicked((s) => { const n = new Set(s); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; });

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-xl max-h-[92vh] flex flex-col gap-3 overflow-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>다른 고객으로 옮기기</DialogTitle>
          <DialogDescription>{customer.name}님 장부에 있는 거래를 맞는 분 장부로 보내요. 옮긴 뒤에도 되돌릴 수 있어요.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden space-y-4 -mx-1 px-1">
          <section className="space-y-2">
            <p className="text-sm font-semibold">1. 옮길 거래</p>
            <LedgerPickList key={`${customer.id}${open}`} items={items} picked={picked} onFlip={flip} loading={isLoading} empty="옮길 거래가 없어요." />
          </section>

          <section className="space-y-2">
            <p className="text-sm font-semibold">2. 받을 고객</p>
            <div className="flex flex-wrap gap-2">
              {relatives.map((r) => (
                <button key={r.id} type="button" aria-pressed={to?.id === r.id} onClick={() => { setTo({ id: r.id, name: r.name }); setState("auto"); }}
                  className={cn("h-10 rounded-full border px-4 text-sm", to?.id === r.id ? "border-primary bg-primary text-primary-foreground font-semibold" : "hover:bg-muted")}>{r.name}</button>
              ))}
              <Button variant="outline" className={cn("h-10 rounded-full gap-1.5", to && !relatives.some((r) => r.id === to.id) && "border-primary text-primary font-semibold")} onClick={() => setPickOpen(true)}>
                <UserRoundSearch className="h-4 w-4" />{to && !relatives.some((r) => r.id === to.id) ? `${to.name} (바꾸기)` : "고객 찾기"}
              </Button>
            </div>
          </section>

          <section className="space-y-2">
            <p className="text-sm font-semibold">3. 왜 옮기나요?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {([[false, "잘못 올렸어요", "처음부터 그분 거래였던 것처럼 옮겨요"], [true, "대신 계산해요", `「${customer.name}」 이름표를 남겨요`]] as const).map(([v, label, hint]) => (
                <button key={label} type="button" aria-pressed={tag === v} onClick={() => setTag(v)}
                  className={cn("rounded-2xl border px-4 py-3 text-left", tag === v ? "border-primary bg-primary/[0.06] ring-1 ring-primary" : "hover:bg-muted/50")}>
                  <span className="block text-sm font-semibold">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span>
                </button>
              ))}
            </div>
          </section>

          {to && keys.length > 0 && (
            <section className="rounded-2xl bg-muted/50 p-3 space-y-2 text-sm" aria-live="polite">
              {preview.isFetching && !p ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />잔액을 미리 계산하는 중…</p>
                : preview.error ? <p className="text-destructive">{(preview.error as Error).message}</p>
                : p && (
                  <>
                    <BalanceLine name={customer.name} {...p.from} />
                    <BalanceLine name={to.name} {...p.to} />
                    {!!p.together?.length && <p className="flex gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />같은 기계 거래라 함께 옮겨요: {p.together.join(", ")}</p>}
                    {chosen.some((i) => i.lines[0].source === "machine") && <p className="flex gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />기계 주인도 {to.name}님으로 바뀌어요.</p>}
                    {carryNote(p) && <p className="flex gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{carryNote(p)}</p>}
                    {(p.ask || state !== "auto") && (
                      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                        <p className="text-amber-800 dark:text-amber-200">천년경영에서도 이 거래를 이미 옮겼나요? 그 뒤에 가져온 이월 금액만으로는 알 수 없어요.</p>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant={state === "done" ? "default" : "outline"} onClick={() => setState("done")}>네, 이미 옮겼어요</Button>
                          <Button size="sm" variant={state === "not_done" ? "default" : "outline"} onClick={() => setState("not_done")}>아니요, 아직이에요</Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
            </section>
          )}
          <div className="space-y-1.5"><Label>메모 (안 적어도 돼요)</Label><Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="예: 법인으로 계산하기로 함" /></div>
        </div>
        <DialogFooter className="gap-2 sm:items-center">
          <p className="mr-auto text-sm text-muted-foreground">고른 거래 {chosen.length}건 · <b className="tabular-nums text-foreground">{signedWon(total)}</b></p>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>취소</Button>
          <Button onClick={save} aria-disabled={!!missing} disabled={busy || (!missing && !p)} className={cn("gap-1.5", missing && "opacity-60")}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}옮기기</Button>
        </DialogFooter>
        <CustomerPickerDialog open={pickOpen} onOpenChange={setPickOpen} onPick={(c) => {
          if (c.id === customer.id) return void toast.error("지금 고객과 같은 고객이에요");
          setTo({ id: c.id, name: c.name }); setState("auto");
        }} />
      </DialogContent>
    </Dialog>
  );
}
