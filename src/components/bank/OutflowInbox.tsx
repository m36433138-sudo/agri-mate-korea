import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Link2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ShowMore } from "@/components/page/PageParts";
import { won } from "@/components/purchases/purchaseData";
import { suggestOutflow, type BankAccountRow, type BankTxRow } from "@/lib/bankReconcile";
import { bankRpc, EMPTY_OPTIONS, fmtTxTime, invalidateBank, useOutflowCandidates, useOutflowOptions, usePendingOutflows } from "./bankData";
import { OutflowDialog } from "./OutflowDialog";

/** 정리할 출금: 눌러서 거래처 출금 · 지출 · 카드대금 · 통장 간 이체로 정리한다. 추천은 고르기만 돕고 저절로 저장되지 않는다 */
export function OutflowInbox({ accounts, all, canManage }: { accounts: BankAccountRow[]; all: BankAccountRow[]; canManage: boolean }) {
  const { data = [], isLoading, error } = usePendingOutflows();
  const { data: opts = EMPTY_OPTIONS } = useOutflowOptions();
  const ids = useMemo(() => new Set(accounts.map((a) => a.id)), [accounts]);
  const mine = useMemo(() => data.filter((t) => ids.has(t.bank_account_id)), [data, ids]);
  const pending = mine.filter((t) => t.match_status === "pending");
  const unpaired = mine.filter((t) => t.match_status !== "pending");
  const { data: cands = {} } = useOutflowCandidates(mine.map((t) => t.id));
  const [limit, setLimit] = useState(50);
  const [open, setOpen] = useState<BankTxRow | null>(null);
  const acc = useMemo(() => new Map(all.map((a) => [a.id, a])), [all]);

  if (error) return <p className="text-sm text-destructive">출금을 불러오지 못했어요: {(error as Error).message}</p>;
  if (isLoading) return <Skeleton className="h-48 rounded-3xl" />;
  return (
    <div className="space-y-3">
      {unpaired.map((t) => <UnpairedRow key={t.id} tx={t} to={t.to_account_id ? acc.get(t.to_account_id) : undefined} from={acc.get(t.bank_account_id)}
        pair={(cands[t.id]?.transfers ?? []).find((x) => x.account_id === t.to_account_id)?.id} canManage={canManage} />)}
      {pending.length === 0 ? (
        <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">정리할 출금이 없어요. 출금 문자가 오거나 NH 엑셀을 올리면 여기에 떠요.</p>
      ) : (
        <ul className="rounded-3xl border bg-card divide-y overflow-hidden">
          {pending.slice(0, limit).map((t) => {
            const top = suggestOutflow(t, opts, cands[t.id], all, 1)[0];
            return (
              <li key={t.id}>
                <button type="button" disabled={!canManage} onClick={() => setOpen(t)} className="w-full text-left px-4 py-3 space-y-1.5 enabled:hover:bg-muted/50">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold truncate min-w-0">{t.counterparty ?? "받는 곳 모름"}</span>
                    <span className="shrink-0 font-extrabold tabular-nums">−{won(t.amount)}</span>
                  </span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="tabular-nums shrink-0">{fmtTxTime(t)}</span>
                    <span className="truncate">{[acc.get(t.bank_account_id)?.nickname, t.description, t.memo].filter(Boolean).join(" · ")}</span>
                    {canManage && <ChevronRight className="h-4 w-4 ml-auto shrink-0" />}
                  </span>
                  {top && (
                    <span className="flex items-center gap-1.5 text-xs text-primary min-w-0">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" /><span className="truncate"><b>{top.title}</b> · {top.reason}</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ShowMore shown={Math.min(limit, pending.length)} total={pending.length} onMore={() => setLimit((n) => n + 50)} />
      {open && <OutflowDialog tx={open} accounts={all} options={opts} candidates={cands[open.id]} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** 보낸 쪽만 정리한 이체: 받은 쪽 입금이 들어오면 눌러서 짝을 잇는다 (이어야 그 입금이 미수금 확인에서 빠진다) */
function UnpairedRow({ tx, from, to, pair, canManage }: { tx: BankTxRow; from?: BankAccountRow; to?: BankAccountRow; pair?: string; canManage: boolean }) {
  const qc = useQueryClient();
  const link = useMutation({
    mutationFn: () => bankRpc("approve_bank_outflow_transfer", { p: { tx_id: tx.id, pair_tx_id: pair } }),
    onSuccess: () => { invalidateBank(qc); toast.success("받은 쪽 입금과 이었어요"); },
    onError: (e: Error) => toast.error("잇지 못했어요", { description: e.message }),
  });
  return (
    <div className="rounded-2xl border border-violet-500/30 bg-violet-500/5 px-4 py-3 flex flex-wrap items-center gap-2 text-sm">
      <Badge variant="outline" className="text-[11px]">이체 짝 찾는 중</Badge>
      <span className="min-w-0">{fmtTxTime(tx)} {from?.nickname} → {to?.nickname} <b className="tabular-nums">{won(tx.amount)}</b></span>
      {pair && canManage
        ? <Button size="sm" className="ml-auto" onClick={() => link.mutate()} disabled={link.isPending}><Link2 className="h-4 w-4 mr-1" />들어온 입금과 잇기</Button>
        : <span className="text-xs text-muted-foreground">받은 통장의 문자나 엑셀이 들어오면 이을 수 있어요</span>}
    </div>
  );
}
