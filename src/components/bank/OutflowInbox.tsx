import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Link2, ListChecks, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Warn } from "@/components/accounting/AccParts";
import { ShowMore } from "@/components/page/PageParts";
import { kstToday, won } from "@/components/purchases/purchaseData";
import { outflowCall, pieceOf } from "@/lib/bankOutflow";
import { BATCH, ONE_TAP, suggestionReady, suggestOutflow, wantsBill, type BankAccountRow, type BankTxRow, type OutflowSuggestion } from "@/lib/bankReconcile";
import { bankRpc, EMPTY_OPTIONS, fmtTxTime, invalidateBank, useOutflowCandidates, useOutflowOptions, usePendingOutflows, type BankError } from "./bankData";
import { OutflowBatchDialog } from "./OutflowBatchDialog";
import { OutflowDialog, savedText } from "./OutflowDialog";
import { CashTaxBadge } from "@/components/accounting/CashTaxBadge";
import { useTaxCash } from "@/components/accounting/taxCashData";

export type TopPick = { tx: BankTxRow; top: OutflowSuggestion | undefined };

/**
 * 정리할 출금: 무슨 돈인지 골라 거래처·지출·월급·세금·대출·어음 … 제자리로 보낸다.
 * 추천은 고르기만 돕는다. 뚜렷한 것은 줄에서 바로 「이대로 정리」, 여러 건은 「한꺼번에」 확인 목록에서 사람이 누른다.
 */
export function OutflowInbox({ accounts, all, canManage }: { accounts: BankAccountRow[]; all: BankAccountRow[]; canManage: boolean }) {
  const qc = useQueryClient();
  const { data = [], isLoading, error } = usePendingOutflows();
  const options = useOutflowOptions();
  const opts = options.data ?? EMPTY_OPTIONS;
  const ids = useMemo(() => new Set(accounts.map((a) => a.id)), [accounts]);
  const mine = useMemo(() => data.filter((t) => ids.has(t.bank_account_id)), [data, ids]);
  // 방금 정리한 줄은 목록을 다시 받기 전에도 빼 둔다 (두 번 누르지 않게)
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const pending = useMemo(() => mine.filter((t) => t.match_status === "pending" && !gone.has(t.id)), [mine, gone]);
  const unpaired = mine.filter((t) => t.match_status !== "pending");
  const candidates = useOutflowCandidates(mine.map((t) => t.id));
  const cands = useMemo(() => candidates.data ?? {}, [candidates.data]);
  // 추천을 못 불러온 것과 맞는 추천이 없는 것을 구분해 알린다
  const failed = options.isError || candidates.isError;
  const { data: tax } = useTaxCash(Number(kstToday().slice(0, 4)), pending.length > 0);
  const [limit, setLimit] = useState(50);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dup, setDup] = useState<{ id: string; message: string } | null>(null);
  const [last, setLast] = useState<{ id: string; text: string } | null>(null);
  const [batch, setBatch] = useState(false);
  const acc = useMemo(() => new Map(all.map((a) => [a.id, a])), [all]);
  const picks = useMemo<TopPick[]>(() => pending.map((tx) => ({ tx, top: suggestOutflow(tx, opts, cands[tx.id], all, 1)[0] })), [pending, opts, cands, all]);
  const sure = useMemo(() => (failed || !candidates.data ? [] : picks.filter((p) => p.top && p.top.score >= BATCH && suggestionReady(p.top))), [picks, failed, candidates.data]);
  const branchOf = (t: BankTxRow) => acc.get(t.bank_account_id)?.branch ?? null;

  const hide = (id: string) => setGone((s) => new Set(s).add(id));
  const undo = useMutation({
    mutationFn: (id: string) => bankRpc("revert_bank_outflow", { p_tx: id }),
    onSuccess: (_d, id) => { setGone((s) => { const n = new Set(s); n.delete(id); return n; }); setLast(null); invalidateBank(qc); toast.success("정리 전으로 되돌렸어요"); },
    onError: (e: Error) => toast.error("되돌리지 못했어요", { description: e.message }),
  });
  const quick = useMutation({
    mutationFn: ({ tx, top }: { tx: BankTxRow; top: OutflowSuggestion }) => { const c = outflowCall(tx, [pieceOf(top, tx)], { branch: branchOf(tx) }); return bankRpc(c.rpc, c.args); },
    onSuccess: (_d, { tx, top }) => {
      hide(tx.id); invalidateBank(qc);
      toast.success("출금을 정리했어요", { description: `${tx.counterparty ?? "출금"} ${won(tx.amount)} → ${savedText([pieceOf(top, tx)], opts, all)}`, action: { label: "되돌리기", onClick: () => undo.mutate(tx.id) } });
    },
    // 이미 적은 기록이 있을 때는 창을 열어 사람이 확인한다
    onError: (e: BankError, { tx }) => { if (e.hint === "bank_duplicate") { setDup({ id: tx.id, message: e.message }); setOpenId(tx.id); } else toast.error("정리하지 못했어요", { description: e.message }); },
  });

  const at = pending.findIndex((t) => t.id === openId), open = at >= 0 ? pending[at] : null;
  const next = at >= 0 ? pending[at + 1] ?? pending[at - 1] ?? null : null;
  const start = (id: string) => { setLast(null); setDup(null); setOpenId(id); };
  const close = () => { setOpenId(null); setLast(null); setDup(null); };
  const saved = (text: string) => {
    const id = open!.id;
    hide(id); invalidateBank(qc); setDup(null);
    if (next) { setLast({ id, text }); setOpenId(next.id); } else { close(); toast.success("출금을 모두 정리했어요", { description: text, action: { label: "되돌리기", onClick: () => undo.mutate(id) } }); }
  };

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
      {canManage && pending.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card px-4 py-3">
          <p className="min-w-0 flex-1 basis-48 text-sm"><b>{pending.length.toLocaleString("ko-KR")}건</b> 남았어요{sure.length > 1 ? <span className="text-muted-foreground"> · 그중 {sure.length.toLocaleString("ko-KR")}건은 추천이 뚜렷해요</span> : ""}</p>
          {sure.length > 1 && <Button className="h-11 rounded-xl" onClick={() => setBatch(true)}><ListChecks className="h-4 w-4 mr-1.5" />뚜렷한 {sure.length}건 한꺼번에</Button>}
          <Button variant="outline" className="h-11 rounded-xl" onClick={() => start(pending[0].id)}>하나씩 이어서</Button>
          <Button asChild variant="outline" className="h-11 rounded-xl"><Link to="/ai-books?tab=bank"><Sparkles className="h-4 w-4 mr-1.5" />AI에게 맡기기</Link></Button>
        </div>
      )}
      {pending.length === 0 ? (
        <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">새로 정리할 출금이 없어요. 출금 문자가 오거나 NH 엑셀을 올리면 여기에 떠요.</p>
      ) : (
        <ul className="rounded-3xl border bg-card divide-y overflow-hidden">
          {picks.slice(0, limit).map(({ tx: t, top }) => (
            <li key={t.id}>
              <button type="button" disabled={!canManage} onClick={() => start(t.id)} className="w-full text-left px-4 pt-3 pb-2 space-y-1.5 enabled:hover:bg-muted/50">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-semibold min-w-0 break-words">{t.counterparty ?? "받는 곳 모름"}</span>
                  <span className="ml-auto shrink-0 font-extrabold tabular-nums">−{won(t.amount)}</span>
                </span>
                <span className="flex items-start gap-2 text-xs text-muted-foreground">
                  <span className="tabular-nums shrink-0">{fmtTxTime(t)}</span>
                  <span className="min-w-0 break-words">{[acc.get(t.bank_account_id)?.nickname, t.description, t.memo].filter(Boolean).join(" · ")}</span>
                  {canManage && <ChevronRight className="h-4 w-4 ml-auto shrink-0" />}
                </span>
                {/* 월급·세금·대출처럼 계산서를 안 받는 돈으로 보이면 「계산서 없음」을 붙이지 않는다 */}
                {wantsBill(top) && <CashTaxBadge tx={tax?.byTx.get(t.id)} />}
                {t.note && <span className="block text-xs text-amber-700 dark:text-amber-300 break-words">{t.note}</span>}
              </button>
              {top && (
                <div className="flex items-center gap-2 px-4 pb-3">
                  <p className="flex min-w-0 flex-1 items-start gap-1.5 text-xs text-primary"><Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span className="min-w-0 break-words"><b>{top.title}</b> · {top.reason}</span></p>
                  {canManage && !failed && top.score >= ONE_TAP && suggestionReady(top) && (
                    <Button size="sm" variant="outline" className="h-10 shrink-0 rounded-xl" aria-label={`이대로 정리: ${top.title}`} disabled={quick.isPending} onClick={() => quick.mutate({ tx: t, top })}><Check className="h-4 w-4 mr-1" />이대로 정리</Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ShowMore shown={Math.min(limit, pending.length)} total={pending.length} onMore={() => setLimit((n) => n + 50)} />
      {open && (
        <OutflowDialog key={open.id} tx={open} accounts={all} options={opts} candidates={cands[open.id]} failed={failed} dupMessage={dup?.id === open.id ? dup.message : null} left={pending.length - 1}
          last={last ? { text: last.text, busy: undo.isPending, undo: () => undo.mutate(last.id) } : null}
          onSaved={saved} onSkip={next ? () => { setLast(null); setDup(null); setOpenId((pending[at + 1] ?? pending[0]).id); } : undefined} onClose={close} />
      )}
      {batch && <OutflowBatchDialog picks={sure} options={opts} accounts={all} branchOf={branchOf} onDone={hide} onClose={() => { setBatch(false); invalidateBank(qc); }} />}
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
