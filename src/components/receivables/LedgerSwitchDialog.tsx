import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { dayBefore, invalidateReceivables, useLedgerSwitchDate, useMjSyncState } from "@/components/receivables/receivableData";
import { DROP_TYPE, mjAhead, nextDay, type SwitchPreview } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const n = (v: number) => v.toLocaleString("ko-KR");
const SHOW = 8;

/**
 * 장부 전환일 바꾸기 (관리자): 천년경영을 언제까지 장부로 쓸지 정한다.
 * 저장 전에 미수 합계·고객별 잔액이 어떻게 바뀌는지, CSGM에만 있어서 미수금에서 빠질 거래가 무엇인지 보여 준다.
 */
export function LedgerSwitchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const { data: switchDate } = useLedgerSwitchDate();
  const { data: sync } = useMjSyncState();
  const [date, setDate] = useState("");
  const [all, setAll] = useState<"drop" | "change" | null>(null);
  const [busy, setBusy] = useState(false);
  const ahead = mjAhead(switchDate, sync?.asOf);
  useEffect(() => {
    if (!open) { setDate(""); setAll(null); return; }
    if (!date && switchDate && sync) setDate(ahead ? nextDay(sync.asOf!) : switchDate);
  }, [open, date, switchDate, sync, ahead]);

  const preview = useQuery({
    queryKey: ["ledger-switch-preview", date],
    enabled: open && /^\d{4}-\d{2}-\d{2}$/.test(date) && date !== switchDate,
    retry: false, staleTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("ledger_switch_preview", { p_date: date });
      if (error) throw new Error(error.message);
      return data as SwitchPreview;
    },
  });
  const p = preview.data;
  const dropped = p?.dropped ?? [], changes = p?.changes ?? [];

  const save = async () => {
    setBusy(true);
    const { data, error } = await db.rpc("set_ledger_switch_date", { p_date: date });
    setBusy(false);
    if (error) { toast.error("바꾸지 못했어요", { description: error.message }); return; }
    toast.success(`${md(dayBefore(date))}까지 천년경영 기록으로 맞췄어요`, { description: `미수 ${n(Number(data?.customers ?? 0))}명 · ${signedWon(Number(data?.outstanding ?? 0))}` });
    invalidateReceivables(qc);
    for (const k of ["bank-deposits", "close-state", "accounting-close"]) qc.invalidateQueries({ queryKey: [k] });
    onOpenChange(false);
  };
  const excel = async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dropped.map((d) => ({ 고객: d.name, 날짜: d.date, 종류: DROP_TYPE[d.type] ?? d.type, 내용: d.label, 줄수: d.lines, 금액: d.amount }))), "CSGM에만 있는 거래");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(changes.map((c) => ({ 고객: c.name, 지금잔액: c.now, 바뀔잔액: c.after, 차이: c.after - c.now }))), "잔액이 바뀌는 고객");
    XLSX.writeFile(wb, `장부전환_미리보기_${date}.xlsx`);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>천년경영을 언제까지 장부로 쓸까요?</DialogTitle>
          <DialogDescription>그날까지는 올린 천년경영 거래·잔액을 그대로 쓰고, 다음 날부터는 CSGM 거래가 장부예요. 언제든 다시 바꿀 수 있어요.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5"><Label htmlFor="mj-until">천년경영을 장부로 쓰는 마지막 날</Label>
              <Input id="mj-until" type="date" className="w-44" value={date ? dayBefore(date) : ""} onChange={(e) => e.target.value && setDate(nextDay(e.target.value))} /></div>
            <p className="text-xs text-muted-foreground">
              지금은 {switchDate ? md(dayBefore(switchDate)) : "–"}까지{sync?.asOf ? <><br />올린 천년경영 원장은 {md(sync.asOf)}까지</> : null}
            </p>
          </div>

          {date === switchDate ? <p className="rounded-2xl bg-muted/50 p-3 text-muted-foreground">지금과 같은 날이에요.</p>
            : preview.isLoading ? <Skeleton className="h-40 rounded-2xl" />
            : preview.error ? <p className="text-destructive">{(preview.error as Error).message}</p>
            : p && (
              <>
                {sync?.asOf && date > nextDay(sync.asOf) && (
                  <p className="flex gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    올린 천년경영 원장은 {md(sync.asOf)}까지예요. 그 뒤 {md(dayBefore(date))}까지는 아무 거래도 안 잡혀요. 원장을 먼저 올려 주세요.</p>
                )}
                {p.now && p.after ? (
                  <div className="rounded-2xl bg-muted/50 p-3 space-y-1.5">
                    <p className="flex flex-wrap items-baseline gap-x-2"><span>받을 돈 합계</span>
                      <span className="ml-auto flex items-center gap-1.5 tabular-nums"><span className="text-muted-foreground">{signedWon(p.now.outstanding)}</span><ArrowRight className="h-3.5 w-3.5 text-muted-foreground" /><b>{signedWon(p.after.outstanding)}</b></span></p>
                    <p className="flex flex-wrap items-baseline gap-x-2 text-muted-foreground"><span>미수 고객</span><span className="ml-auto tabular-nums">{n(p.now.customers)}명 → {n(p.after.customers)}명</span></p>
                    <p className="flex flex-wrap items-baseline gap-x-2 text-muted-foreground"><span>새로 장부에 들어오는 천년경영 거래</span><span className="ml-auto tabular-nums">{n(p.mj_lines)}줄</span></p>
                  </div>
                ) : <p className="rounded-2xl bg-muted/50 p-3 text-muted-foreground">날짜를 앞으로 당기면 그 뒤의 CSGM 거래가 다시 장부에 들어와요. 잔액은 바꾼 뒤에 보여요.</p>}

                {dropped.length > 0 && (
                  <section className="space-y-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3">
                    <p className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-200"><AlertTriangle className="h-4 w-4 shrink-0" />CSGM에만 있는 거래 {dropped.length}건은 미수금에서 빠져요</p>
                    <p className="text-xs text-muted-foreground">같은 고객·같은 금액이 천년경영에 안 보여요. 맞는 거래면 천년경영에 넣고 원장을 다시 올려 주세요. 수리·판매 기록과 재고는 그대로 남아요.</p>
                    <ul className="divide-y divide-amber-500/20">
                      {(all === "drop" ? dropped : dropped.slice(0, SHOW)).map((d, i) => (
                        <li key={i} className="flex items-baseline gap-2 py-1.5">
                          <span className="min-w-0 flex-1 break-words"><Link to={`/customers/${d.id}`} className="font-medium hover:underline" onClick={() => onOpenChange(false)}>{d.name}</Link>
                            <span className="block text-xs text-muted-foreground">{d.date.slice(5).replace("-", "/")} · {DROP_TYPE[d.type] ?? d.type} · {d.label}{d.lines > 1 ? ` 외 ${d.lines - 1}` : ""}</span></span>
                          <span className="shrink-0 tabular-nums font-medium">{d.type === "payment" ? `입금 ${signedWon(d.amount)}` : signedWon(d.amount)}</span>
                        </li>
                      ))}
                    </ul>
                    {dropped.length > SHOW && all !== "drop" && <Button size="sm" variant="ghost" onClick={() => setAll("drop")}>{dropped.length - SHOW}건 더 보기</Button>}
                  </section>
                )}

                {changes.length > 0 && (
                  <section className="space-y-2">
                    <p className="font-semibold">잔액이 바뀌는 고객 {n(p.change_count ?? changes.length)}명</p>
                    <ul className="divide-y rounded-2xl border px-3">
                      {(all === "change" ? changes : changes.slice(0, SHOW)).map((c) => (
                        <li key={c.id} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
                          <span className="min-w-0 break-words font-medium">{c.name}</span>
                          <span className="ml-auto flex items-center gap-1.5 text-xs tabular-nums"><span className="text-muted-foreground">{signedWon(c.now)}</span><ArrowRight className="h-3 w-3 text-muted-foreground" /><b className={cn("text-sm", c.after < 0 && "text-sky-700 dark:text-sky-300")}>{signedWon(c.after)}</b></span>
                        </li>
                      ))}
                    </ul>
                    {changes.length > SHOW && all !== "change" && <Button size="sm" variant="ghost" onClick={() => setAll("change")}>{changes.length - SHOW}명 더 보기</Button>}
                  </section>
                )}
                {p.deposits > 0 && <p className="text-xs text-muted-foreground">확인 대기 중인 입금 {n(p.deposits)}건도 천년경영 기간이 돼요. 「입금 확인」에서 한 번에 정리할 수 있어요.</p>}
                <p className="text-xs text-muted-foreground">천년경영을 같이 쓰는 동안은 원장을 새로 올릴 때마다 여기서 날짜를 맞춰 주세요. 그날까지의 입금·거래 입력은 CSGM이 아니라 천년경영에 넣어요.</p>
              </>
            )}
        </div>
        <DialogFooter className="gap-2">
          {(dropped.length > 0 || changes.length > 0) && <Button variant="ghost" className="gap-1.5 sm:mr-auto" onClick={() => void excel()}><Download className="h-4 w-4" />엑셀</Button>}
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>취소</Button>
          <Button onClick={() => void save()} disabled={busy || !p || date === switchDate} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{date && date !== switchDate ? `${md(dayBefore(date))}까지로 맞추기` : "맞추기"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 올린 천년경영 원장이 전환일을 넘겨 비교용으로만 남아 있을 때의 안내 (관리자에게만 단추) */
export function MjAheadNotice({ isAdmin, className }: { isAdmin: boolean; className?: string }) {
  const { data: switchDate } = useLedgerSwitchDate();
  const { data: sync } = useMjSyncState();
  const [open, setOpen] = useState(false);
  if (!mjAhead(switchDate, sync?.asOf)) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm", className)}>
      <p className="min-w-0 flex-1 basis-60">
        <b>올린 천년경영 {md(sync!.asOf!)}까지 중 {md(switchDate!)}부터는 아직 미수금에 안 들어가 있어요.</b>
        <span className="block text-xs text-muted-foreground">{isAdmin ? "미리 보고 맞추면 고객 거래 원장과 미수금이 천년경영과 같아져요." : "관리자가 맞추면 고객 거래 원장과 미수금에 들어가요."}</span>
      </p>
      {isAdmin && <Button size="sm" className="h-10 shrink-0" onClick={() => setOpen(true)}>천년경영에 맞추기</Button>}
      {isAdmin && <LedgerSwitchDialog open={open} onOpenChange={setOpen} />}
    </div>
  );
}
