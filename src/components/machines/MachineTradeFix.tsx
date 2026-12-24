import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRightLeft, History, Info, Link2, Loader2, Trash2, UserRoundSearch } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MoreMenu } from "@/components/page/MoreMenu";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { db } from "@/components/partReceipts/receiptData";
import { DeletePreview } from "@/components/customers/LedgerDeleteDialog";
import { LedgerHistoryDialog, undoDelete, undoMove } from "@/components/customers/LedgerHistoryDialog";
import { BalanceLine } from "@/components/customers/LedgerPickList";
import { invalidateLedgerMoves, useMachineTradeDeletes } from "@/components/customers/ledgerData";
import { FIXABLE_EVENTS, saleEventLabel, tradeCustomer } from "@/lib/machineSale";
import type { DeleteResult, MoveResult } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";
import type { LinkTarget } from "@/components/machines/TradeLinkDialog";
import type { ReceivedTrade } from "@/components/machines/tradeLinkData";

type Who = { id: string; name: string };
/** 기계 판매 이력 한 줄 */
export type TradeRow = { id: string; event_type: string; event_date: string; price: number | null; from_customer: Who | null; to_customer: Who | null; machine_id?: string; related_machine_id?: string | null; sale_history_id?: string | null };
type Fix = { kind: "delete" | "move"; row: TradeRow };

const titleOf = (h: TradeRow) => `${h.event_date} ${saleEventLabel(h.event_type)}${h.price ? ` ${signedWon(h.price)}` : ""}`;

/** 0067 때 판 기계 자신에 붙여 둔 대물 기록은 이을 상대가 없다 */
const selfTrade = (row: TradeRow) => !!row.related_machine_id && row.related_machine_id === row.machine_id;
/** 보상 중고로 잇거나 고칠 수 있는 줄: 손님을 아는 중고 인수, 본기계 판매 */
const linkKind = (row: TradeRow): LinkTarget["kind"] | null =>
  row.event_type === "trade_in" && row.from_customer && !selfTrade(row) ? "trade" : row.event_type === "sale" && row.to_customer && !row.related_machine_id ? "sale" : null;

/** 판매 이력 줄의 ⋯ : 보상 중고 잇기 / 다른 손님으로 옮기기 / 잘못 넣은 기록 지우기 */
export function TradeRowMenu({ row, onFix, onLink }: { row: TradeRow; onFix: (f: Fix) => void; onLink: (t: LinkTarget) => void }) {
  if (!FIXABLE_EVENTS.includes(row.event_type)) return null;
  const kind = linkKind(row);
  return (
    <MoreMenu className="ml-auto h-9 w-9 rounded-full border-0 bg-transparent print:hidden" label={`${titleOf(row)} 고치기`} actions={[
      kind && { label: kind === "sale" ? "받은 중고 잇기 (보상 중고)" : row.related_machine_id ? "보상 중고 값 고치기 · 떼기" : "판 기계에 잇기 (보상 중고)", icon: Link2, onSelect: () => onLink({ kind, row }) },
      tradeCustomer(row) && { label: "다른 손님으로 옮기기", icon: ArrowRightLeft, onSelect: () => onFix({ kind: "move", row }) },
      { label: "잘못 넣은 기록 지우기", icon: Trash2, onSelect: () => onFix({ kind: "delete", row }) },
    ]} />
  );
}

/** 판매 이력 줄 아래 한 줄: 이 중고를 받고 판 기계 ↔ 이 기계를 팔면서 받은 중고 */
export function TradePartnerLine({ row, machineId, partners, onLink }: {
  row: TradeRow; machineId: string; partners?: { names: Record<string, string>; received: ReceivedTrade[] }; onLink?: (t: LinkTarget) => void;
}) {
  const kind = linkKind(row), cls = "mt-1 flex flex-wrap items-center gap-x-1.5 text-xs";
  if (kind === "trade" && !row.related_machine_id) {
    return onLink ? <button type="button" onClick={() => onLink({ kind, row })} className="mt-1 inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-primary hover:underline print:hidden"><Link2 className="h-3.5 w-3.5" />새 기계를 팔면서 받은 거면 여기서 이어요</button> : null;
  }
  if (kind === "trade") {
    const name = partners?.names[row.related_machine_id!];
    return name ? <p className={cls}><Link2 className="h-3.5 w-3.5 text-muted-foreground" /><Link to={`/machines/${row.related_machine_id}`} className="font-semibold text-primary hover:underline">{name}</Link><span className="text-muted-foreground">판매의 보상 중고</span></p> : null;
  }
  if (kind !== "sale") return null;
  const got = (partners?.received ?? []).filter((t) => t.machine_id !== machineId && t.from_customer_id === row.to_customer!.id
    && (t.sale_history_id ? t.sale_history_id === row.id : t.event_date >= row.event_date));
  return got.length ? (
    <p className={cls}><Link2 className="h-3.5 w-3.5 text-muted-foreground" /><span className="text-muted-foreground">받은 보상 중고</span>
      {got.map((t) => <Link key={t.id} to={`/machines/${t.machine_id}`} className="font-semibold text-primary hover:underline">{t.model}{t.price ? ` ${signedWon(t.price)}` : ""}</Link>)}</p>
  ) : null;
}

/**
 * 기계 화면에서 잘못 넣은 판매 이력을 지우거나 다른 손님으로 옮긴다 (delete_machine_trade · move_machine_trade).
 * 장부 전환일 전 판매는 거래 원장에 줄이 없어서 여기서만 고칠 수 있다.
 */
export function TradeFixDialog({ fix, onClose, model }: { fix: Fix | null; onClose: () => void; model: string }) {
  const qc = useQueryClient();
  const [to, setTo] = useState<Who | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setTo(null); setNote(""); }, [fix]);
  const row = fix?.row, del = fix?.kind === "delete", who = row ? tradeCustomer(row) : null;
  const rpc = del ? "delete_machine_trade" : "move_machine_trade";
  const params = { history_id: row?.id, ...(del ? {} : { to_customer: to?.id }) };
  const preview = useQuery({
    queryKey: ["machine-trade-preview", rpc, row?.id, to?.id],
    enabled: !!row && !busy && (del || !!to), retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc(rpc, { p: { ...params, dry: true } });
      if (error) throw new Error(error.message);
      return data as DeleteResult | MoveResult;
    },
  });
  const missing = !del && !to ? "받을 손님을 골라 주세요" : preview.error ? (preview.error as Error).message : null;
  const save = async () => {
    if (missing) return toast.error(missing);
    if (!preview.data) return;
    setBusy(true);
    const { data, error } = await db.rpc(rpc, { p: { ...params, note } });
    setBusy(false);
    if (error) return toast.error(del ? "지우지 못했어요" : "옮기지 못했어요", { description: error.message });
    const after = () => invalidateLedgerMoves(qc);
    after();
    if (del) toast.success("판매 기록을 지웠어요", { description: "「지운 기록」에서도 되살릴 수 있어요", duration: 10_000, action: { label: "되살리기", onClick: () => void undoDelete(data.delete_id, after) } });
    else toast.success(`${to!.name}님 판매로 옮겼어요`, { duration: 10_000, action: { label: "되돌리기", onClick: () => void undoMove(data.move_id, after) } });
    onClose();
  };
  const hint = (t: ReactNode) => <p className="flex gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t}</p>;
  const p = preview.data;
  return (
    <Dialog open={!!fix} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>{del ? "잘못 넣은 기록 지우기" : "다른 손님으로 옮기기"}</DialogTitle>
          <DialogDescription>{del ? "처음부터 안 넣은 것처럼 지워요. 손님이 정말 돌려준 거면 「판매 취소(반납)」를 쓰세요." : "손님을 잘못 골랐을 때 맞는 손님 판매로 바꿔요. 되돌릴 수 있어요."}</DialogDescription>
        </DialogHeader>
        {row && (
          <div className="space-y-4 text-sm">
            <div className="rounded-2xl border p-3"><p className="font-semibold">{model}</p><p className="text-muted-foreground">{titleOf(row)}{who ? ` · ${who.name}` : ""}</p></div>
            {!del && (
              <Button variant="outline" className={cn("h-11 w-full justify-start gap-2", to && "border-primary font-semibold text-primary")} onClick={() => setPickOpen(true)}>
                <UserRoundSearch className="h-4 w-4" />{to ? `${to.name} (바꾸기)` : "받을 손님 찾기"}
              </Button>
            )}
            {(del || to) && (
              <section className="rounded-2xl bg-muted/50 p-3 space-y-2" aria-live="polite">
                {preview.error ? <p className="text-destructive">{(preview.error as Error).message}</p>
                  : !p ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />어떻게 되는지 계산하는 중…</p>
                  : "machines" in p ? <DeletePreview name={`${who?.name ?? "손님"} 잔액`} p={p} notes={p.before != null && p.before === p.after ? ["거래 원장 잔액은 바뀌지 않아요"] : []} />
                  : <>
                      <BalanceLine name={who?.name ?? "지금 손님"} {...p.from} />
                      <BalanceLine name={to?.name ?? ""} {...p.to} />
                      {!!p.together?.length && hint(`같은 기계 거래라 함께 옮겨요: ${p.together.join(", ")}`)}
                      {hint("지금 그 손님 기계로 되어 있으면 기계 주인도 바뀌어요.")}
                    </>}
              </section>
            )}
            <div className="space-y-1.5"><Label htmlFor="trade-fix-note">메모 (안 적어도 돼요)</Label><Input id="trade-fix-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="예: 판매가를 잘못 넣음" /></div>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>취소</Button>
          <Button variant={del ? "destructive" : "default"} onClick={() => void save()} aria-disabled={!!missing} disabled={busy || (!missing && !p)} className={cn("gap-1.5", missing && "opacity-60")}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : del ? <Trash2 className="h-4 w-4" /> : null}{del ? "지우기" : "옮기기"}
          </Button>
        </DialogFooter>
        <CustomerPickerDialog open={pickOpen} onOpenChange={setPickOpen} onPick={(c) => {
          if (c.id === who?.id) return void toast.error("지금 손님과 같은 손님이에요");
          setTo({ id: c.id, name: c.name });
        }} />
      </DialogContent>
    </Dialog>
  );
}

/** 이 기계 판매 이력에서 지운 기록 (있을 때만 버튼) + 되살리기 */
export function TradeDeletesButton({ machineId, model, canManage }: { machineId: string; model: string; canManage: boolean }) {
  const [open, setOpen] = useState(false);
  const { data = [] } = useMachineTradeDeletes(machineId);
  if (!data.length) return null;
  return (
    <>
      <Button size="sm" variant="ghost" className="gap-1 print:hidden" onClick={() => setOpen(true)}><History className="h-4 w-4" />지운 기록 {data.length}</Button>
      <LedgerHistoryDialog open={open} onOpenChange={setOpen} customer={{ id: machineId, name: model }} moves={[]} deletes={data} canManage={canManage}
        title="지운 기록" hint="잘못 넣어서 지운 이 기계의 판매·인수·반납 기록이에요. 되살리면 지우기 전으로 돌아가요." />
    </>
  );
}
