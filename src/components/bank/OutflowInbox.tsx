import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Link2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Warn } from "@/components/accounting/AccParts";
import { ShowMore } from "@/components/page/PageParts";
import { kstToday, won } from "@/components/purchases/purchaseData";
import { suggestOutflow, type BankAccountRow, type BankTxRow } from "@/lib/bankReconcile";
import { bankRpc, EMPTY_OPTIONS, fmtTxTime, invalidateBank, useOutflowCandidates, useOutflowOptions, usePendingOutflows } from "./bankData";
import { OutflowDialog } from "./OutflowDialog";
import { CashTaxBadge } from "@/components/accounting/CashTaxBadge";
import { useTaxCash } from "@/components/accounting/taxCashData";

/** 정리할 출금: 눌러서 거래처 출금 · 지출 · 카드대금 · 통장 간 이체로 정리한다. 추천은 고르기만 돕고 저절로 저장되지 않는다 */
export function OutflowInbox({ accounts, all, canManage }: { accounts: BankAccountRow[]; all: BankAccountRow[]; canManage: boolean }) {
  const { data = [], isLoading, error } = usePendingOutflows();
  const options = useOutflowOptions();
  const opts = options.data ?? EMPTY_OPTIONS;
  const ids = useMemo(() => new Set(accounts.map((a) => a.id)), [accounts]);
  const mine = useMemo(() => data.filter((t) => ids.has(t.bank_account_id)), [data, ids]);
  const pending = mine.filter((t) => t.match_status === "pending");
  const unpaired = mine.filter((t) => t.match_status !== "pending");
  const candidates = useOutflowCandidates(mine.map((t) => t.id));
  const cands = candidates.data ?? {};
  // 추천을 못 불러온 것과 맞는 추천이 없는 것을 구분해 알린다
  const failed = options.isError || candidates.isError;
  const { data: tax } = useTaxCash(Number(kstToday().slice(0, 4)), pending.length > 0);
  const [limit, setLimit] = useState(50);
  const [open, setOpen] = useState<BankTxRow | null>(null);
  const acc = useMemo(() => new Map(all.map((a) => [a.id, a])), [all]);

  if (error) return <p className="text-sm text-destructive">출금을 불러오지 못했어요: {(error as Error).message}</p>;
  if (isLoading) return <Skeleton className="h-48 rounded-3xl" />;
  return (
    <div className="space-y-3">
      {failed && mine.length > 0 && (
        <Warn>추천을 불러오지 못했어요. 이미 적어 둔 출금·지출이 있어도 안 보일 수 있어요.{" "}
          <button type="button" className="underline underline-offset-2" onClick={() => { void options.refetch(); void candidates.refetch(); }}>다시 불러오기</button></Warn>
      )}
      {unpaired.map((t) => <UnpairedRow key={t.id} tx={t} to={t.to_account_id ? acc.get(t.to_account_id) : undefined} from={acc.get(t.bank_account_id)}
        pair={(cands[t.id]?.transfers ?? []).find((x) => x.account_id === t.to_account_id)?.id} failed={candidates.isError} canManage={canManage} />)}
      {pending.length === 0 ? (
        <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">새로 정리할 출금이 없어요. 출금 문자가 오거나 NH 엑셀을 올리면 여기에 떠요.</p>
      ) : (
        <ul className="rounded-3xl border bg-card divide-y overflow-hidden">
          {pending.slice(0, limit).map((t) => {
            const top = suggestOutflow(t, opts, cands[t.id], all, 1)[0];
            return (
              <li key={t.id}>
                <button type="button" disabled={!canManage} onClick={() => setOpen(t)} className="w-full text-left px-4 py-3 space-y-1.5 enabled:hover:bg-muted/50">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-semibold min-w-0 break-words">{t.counterparty ?? "받는 곳 모름"}</span>
                    <span className="ml-auto shrink-0 font-extrabold tabular-nums">−{won(t.amount)}</span>
                  </span>
                  <span className="flex items-start gap-2 text-xs text-muted-foreground">
                    <span className="tabular-nums shrink-0">{fmtTxTime(t)}</span>
                    <span className="min-w-0 break-words">{[acc.get(t.bank_account_id)?.nickname, t.description, t.memo].filter(Boolean).join(" · ")}</span>
                    {canManage && <ChevronRight className="h-4 w-4 ml-auto shrink-0" />}
                  </span>
                  {top && (
                    <span className="flex items-start gap-1.5 text-xs text-primary min-w-0">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span className="min-w-0 break-words"><b>{top.title}</b> · {top.reason}</span>
                    </span>
                  )}
                  <CashTaxBadge tx={tax?.byTx.get(t.id)} />
                  {t.note && <span className="block text-xs text-amber-700 dark:text-amber-300 break-words">{t.note}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ShowMore shown={Math.min(limit, pending.length)} total={pending.length} onMore={() => setLimit((n) => n + 50)} />
      {open && <OutflowDialog tx={open} accounts={all} options={opts} candidates={cands[open.id]} failed={failed} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** 보낸 쪽만 정리한 이체: 받은 쪽 입금이 들어오면 눌러서 연결한다 (연결해야 그 입금이 미수금 확인에서 빠진다) */
function UnpairedRow({ tx, from, to, pair, failed, canManage }: { tx: BankTxRow; from?: BankAccountRow; to?: BankAccountRow; pair?: string; failed: boolean; canManage: boolean }) {
  const qc = useQueryClient();
  const link = useMutation({
    mutationFn: () => bankRpc("approve_bank_outflow_transfer", { p: { tx_id: tx.id, pair_tx_id: pair } }),
    onSuccess: () => { invalidateBank(qc); toast.success("이체 입금을 연결했어요"); },
    onError: (e: Error) => toast.error("이체 입금을 연결하지 못했어요", { description: e.message }),
  });
  return (
    <div className="rounded-2xl border border-violet-500/30 bg-violet-500/5 px-4 py-3 space-y-1.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Badge variant="outline" className="text-xs">받는 통장 입금 확인 중</Badge>
        <b className="ml-auto tabular-nums">{won(tx.amount)}</b>
      </div>
      <p className="break-words">{fmtTxTime(tx)} · {from?.nickname ?? "보낸 통장"} → {to?.nickname ?? "받는 통장"}</p>
      {pair && canManage
        ? <Button size="sm" onClick={() => link.mutate()} disabled={link.isPending}><Link2 className="h-4 w-4 mr-1" />이체 입금 연결하기</Button>
        : <p className="text-xs text-muted-foreground">{failed ? "받는 통장 입금을 불러오지 못했어요. 다시 불러와 주세요." : "받는 통장의 문자나 엑셀이 들어오면 연결할 수 있어요."}</p>}
    </div>
  );
}
