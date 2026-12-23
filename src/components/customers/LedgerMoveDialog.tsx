import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Info, Loader2, Undo2, UserRoundSearch } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateLedgerMoves, useCustomerLedger, type LedgerMoveRow } from "@/components/customers/ledgerData";
import { useCustomerFamily } from "@/components/customers/familyData";
import { newBookView } from "@/lib/customerLedger";
import { carryNote, dayRange, moveItems, moveItemTitle, moveKeys, type MoveItem, type MoveResult } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

type Who = { id: string; name: string };
const RECENT_DAYS = 40;

/** 되돌리기 (알림의 「되돌리기」와 옮긴 기록 창이 같이 쓴다) */
async function undoMove(id: string, after: () => void) {
  const { data, error } = await db.rpc("undo_ledger_move", { p_move: id });
  if (error) { toast.error("되돌리지 못했어요", { description: error.message }); return; }
  after();
  const skipped = Number(data?.skipped ?? 0);
  toast.success("원래 고객 장부로 되돌렸어요", { description: skipped ? `${skipped}건은 그 뒤에 바뀌어서 그대로 뒀어요.` : undefined });
}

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
  const [days, setDays] = useState(RECENT_DAYS);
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
    setTo(null); setTag(null); setState("auto"); setNote(""); setDays(RECENT_DAYS);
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
  const byDay = useMemo(() => {
    const m = new Map<string, MoveItem[]>();
    for (const i of items) m.set(i.date, [...(m.get(i.date) ?? []), i]);
    return [...m.entries()];
  }, [items]);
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
            {isLoading ? <Skeleton className="h-32 rounded-2xl" /> : !byDay.length ? <p className="rounded-2xl border p-4 text-center text-sm text-muted-foreground">옮길 거래가 없어요.</p> : (
              <ul className="rounded-2xl border divide-y overflow-hidden">
                {byDay.slice(0, days).map(([d, list]) => {
                  const free = list.filter((i) => !i.blocked).map((i) => i.id);
                  const on = free.length > 0 && free.every((i) => picked.has(i));
                  return (
                    <li key={d} className="p-3">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox checked={on} disabled={!free.length} onCheckedChange={(v) => flip(free, !!v)} aria-label={`${d} 모두 고르기`} />
                        <span className="font-semibold tabular-nums text-sm">{d}</span>
                      </label>
                      <ul className="mt-1.5 space-y-0.5 pl-6">
                        {list.map((i) => (
                          <li key={i.id}>
                            <label className={cn("flex items-start gap-2 rounded-lg px-1.5 py-1 text-sm", i.blocked ? "text-muted-foreground" : "cursor-pointer hover:bg-muted/50")}>
                              <Checkbox className="mt-0.5" checked={picked.has(i.id)} disabled={!!i.blocked} onCheckedChange={(v) => flip([i.id], !!v)} />
                              <span className="min-w-0 flex-1 break-words">{moveItemTitle(i)}
                                {i.blocked && <span className="block text-[11px]">{i.blocked}</span>}
                              </span>
                              {i.amount !== 0 && <span className={cn("shrink-0 tabular-nums font-medium", i.amount < 0 && "text-sky-700 dark:text-sky-300")}>{signedWon(i.amount)}</span>}
                            </label>
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            )}
            {byDay.length > days && <Button variant="outline" size="sm" className="w-full" onClick={() => setDays((n) => n + RECENT_DAYS)}>지난 거래 더 보기</Button>}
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

function BalanceLine({ name, before, after }: { name: string; before: number; after: number }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="min-w-0 break-words font-semibold">{name}</span>
      <span className="ml-auto flex items-center gap-1.5 tabular-nums">
        <span className="text-muted-foreground">{signedWon(before)}</span><ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
        <b className={cn(after < 0 && "text-sky-700 dark:text-sky-300")}>{signedWon(after)}</b>
      </span>
    </p>
  );
}

/** 이 고객 장부에서 나가거나 들어온 옮긴 기록 + 되돌리기 */
export function LedgerMovesDialog({ open, onOpenChange, customer, moves, canManage }: {
  open: boolean; onOpenChange: (v: boolean) => void; customer: Who; moves: LedgerMoveRow[]; canManage: boolean;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const undo = async (m: LedgerMoveRow) => {
    if (!confirm(`${m.to_name}님 장부로 옮긴 거래 ${m.line_count}건을 ${m.from_name}님 장부로 되돌릴까요?`)) return;
    setBusy(m.id);
    await undoMove(m.id, () => invalidateLedgerMoves(qc));
    setBusy(null);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[88vh] overflow-y-auto">
        <DialogHeader className="text-left">
          <DialogTitle>옮긴 기록 · {customer.name}</DialogTitle>
          <DialogDescription>이 장부에서 다른 고객에게 보냈거나 받아 온 거래예요.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-2xl border">
          {moves.map((m) => (
            <li key={m.id} className={cn("p-3 space-y-1 text-sm", m.undone_at && "opacity-60")}>
              <p className="flex flex-wrap items-center gap-x-1.5 font-semibold">
                <span>{m.from_name}</span><ArrowRight className="h-3.5 w-3.5 text-muted-foreground" /><span>{m.to_name}</span>
                <span className="ml-auto tabular-nums">{signedWon(m.amount)}</span>
              </p>
              <p className="text-xs text-muted-foreground">{dayRange(m.first_date, m.last_date)} 거래 {m.line_count}건{m.keep_tag ? " · 이름표 남김" : ""} · {m.moved_by_name ?? "시스템"} {kst(m.moved_at)}</p>
              {m.note && <p className="text-xs">{m.note}</p>}
              <p className="line-clamp-2 break-words text-xs text-muted-foreground">{m.lines.filter((l) => l.kind !== "carry").map((l) => l.label).filter(Boolean).join(", ")}</p>
              {m.undone_at ? <p className="text-xs font-medium">되돌렸어요 · {m.undone_by_name ?? ""} {kst(m.undone_at)}</p>
                : canManage && <Button size="sm" variant="outline" className="gap-1" disabled={busy === m.id} onClick={() => void undo(m)}><Undo2 className="h-4 w-4" />되돌리기</Button>}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
const kst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
