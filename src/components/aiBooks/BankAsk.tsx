import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ListChecks } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Warn } from "@/components/accounting/AccParts";
import { bankRpc, EMPTY_OPTIONS, fmtTxTime, invalidateBank, useBankAccounts, useOutflowCandidates, useOutflowOptions, usePendingOutflows, type BankError } from "@/components/bank/bankData";
import { OutflowBatchDialog } from "@/components/bank/OutflowBatchDialog";
import { OutflowDialog, savedText } from "@/components/bank/OutflowDialog";
import { ShowMore } from "@/components/page/PageParts";
import { won } from "@/components/purchases/purchaseData";
import { sortBank, type Ask, type Sure } from "@/lib/aiBooks";
import { outflowCall, type OutPiece } from "@/lib/bankOutflow";
import { suggestOutflow, type BankTxRow } from "@/lib/bankReconcile";
import { AskCard, Empty, LookLine } from "./AskCard";
import { AI_KEY, askAiBooks, useAiLook, useAiState } from "./aiBooksData";

/** 통장에서 나간 돈: 확실한 것은 한꺼번에, 나머지는 쉬운 말로 하나씩 묻는다. 저장은 「출금 정리」와 같은 함수로 한다 */
export function BankAsk() {
  const qc = useQueryClient();
  const pendingQ = usePendingOutflows(), accountsQ = useBankAccounts(), optionsQ = useOutflowOptions(), state = useAiState();
  const all = useMemo(() => accountsQ.data ?? [], [accountsQ.data]), opts = optionsQ.data ?? EMPTY_OPTIONS;
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set()), [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const txs = useMemo(() => (pendingQ.data ?? []).filter((t) => t.match_status === "pending" && !gone.has(t.id)), [pendingQ.data, gone]);
  const cand = useOutflowCandidates(txs.map((t) => t.id)), cands = useMemo(() => cand.data ?? {}, [cand.data]);
  const loaded = !!pendingQ.data && !!accountsQ.data && !!optionsQ.data && !!state.data && (txs.length === 0 || !!cand.data) && !cand.isPlaceholderData;
  const pre = useMemo(() => sortBank(txs, (t) => suggestOutflow(t, opts, cands[t.id], all, 1)[0], state.data?.bank ?? {}, cands), [txs, opts, cands, all, state.data]);
  const look = useAiLook(pre.wait.map((t) => t.id), 15, loaded, (ids) => askAiBooks({ action: "bank", ids }));
  const sorted = useMemo(() => sortBank(txs, (t) => suggestOutflow(t, opts, cands[t.id], all, 1)[0], state.data?.bank ?? {}, cands, look.tried), [txs, opts, cands, all, state.data, look.tried]);
  const asks = sorted.ask.filter((a) => !later.has(a.tx.id)), put = sorted.ask.length - asks.length;
  const [limit, setLimit] = useState(10), [batch, setBatch] = useState<Sure[] | null>(null);
  const [open, setOpen] = useState<{ tx: BankTxRow; start?: OutPiece; dup?: string } | null>(null);
  const branchOf = (t: BankTxRow) => all.find((a) => a.id === t.bank_account_id)?.branch ?? null;
  const nick = (t: BankTxRow) => all.find((a) => a.id === t.bank_account_id)?.nickname;
  const first = (id: string) => sorted.ask.find((a) => a.tx.id === id)?.choices[0]?.piece ?? sorted.sure.find((s) => s.tx.id === id)?.piece;

  /** 정리된 뒤: 목록에서 빼고, AI가 처음 권한 것과 같았는지 적어 둔다 (적지 못해도 정리는 이미 끝났다) */
  const done = (id: string, same: boolean, picked: string) => {
    setGone((s) => new Set(s).add(id));
    void bankRpc("ai_books_mark", { p_tx: id, p_same: same, p_picked: picked }).catch(() => undefined).then(() => qc.invalidateQueries({ queryKey: AI_KEY }));
  };
  const undo = useMutation({
    mutationFn: (id: string) => bankRpc("revert_bank_outflow", { p_tx: id }),
    onSuccess: (_d, id) => { setGone((s) => { const n = new Set(s); n.delete(id); return n; }); invalidateBank(qc); toast.success("정리 전으로 되돌렸어요"); },
    onError: (e: Error) => toast.error("되돌리지 못했어요", { description: e.message }),
  });
  const said = (tx: BankTxRow, text: string) => toast.success("정리했어요", { description: text, action: { label: "되돌리기", onClick: () => undo.mutate(tx.id) } });
  const save = useMutation({
    mutationFn: ({ ask, i }: { ask: Ask; i: number }) => { const c = outflowCall(ask.tx, [ask.choices[i].piece], { branch: branchOf(ask.tx) }); return bankRpc(c.rpc, c.args); },
    onSuccess: (_d, { ask, i }) => { const c = ask.choices[i]; done(ask.tx.id, i === 0, c.label); invalidateBank(qc); said(ask.tx, `${ask.tx.counterparty ?? "출금"} ${won(ask.tx.amount)} → ${savedText([c.piece], opts, all)}`); },
    onError: (e: BankError, { ask, i }) => { if (e.hint === "bank_duplicate") setOpen({ tx: ask.tx, start: ask.choices[i].piece, dup: e.message }); else toast.error("정리하지 못했어요", { description: e.message }); },
  });
  const pick = (ask: Ask, i: number) => { if (ask.choices[i].ready) save.mutate({ ask, i }); else setOpen({ tx: ask.tx, start: ask.choices[i].piece }); };

  const error = pendingQ.error ?? accountsQ.error ?? optionsQ.error ?? cand.error ?? state.error;
  if (error) return <Warn>통장 거래를 읽지 못했어요: {(error as Error).message}</Warn>;
  if (!loaded && !cand.isPlaceholderData) return <Skeleton className="h-56 rounded-3xl" />;
  return (
    <div className="space-y-3">
      <LookLine left={look.left} error={look.error} onRetry={look.retry} />
      {sorted.sure.length > 0 && (
        <section className="space-y-3 rounded-3xl border bg-card p-4">
          <div><h2 className="font-bold">거의 확실한 {sorted.sure.length}건</h2><p className="text-xs text-muted-foreground">눌러서 하나씩 보고, 맞으면 한 번에 정리해요</p></div>
          <ul className="divide-y">{sorted.sure.slice(0, 4).map((s) => (
            <li key={s.tx.id} className="flex items-baseline gap-3 py-2 text-sm"><span className="min-w-0 flex-1 break-words"><b className="font-medium">{s.tx.counterparty ?? "받는 곳 모름"}</b> <span className="text-primary">→ {savedText([s.piece], opts, all) || s.title}</span></span><span className="shrink-0 tabular-nums">{won(s.tx.amount)}</span></li>
          ))}</ul>
          {sorted.sure.length > 4 && <p className="text-xs text-muted-foreground">그 밖에 {sorted.sure.length - 4}건</p>}
          <Button className="h-11 rounded-xl" onClick={() => setBatch(sorted.sure)}><ListChecks className="mr-1.5 h-4 w-4" />{sorted.sure.length}건 보고 정리하기</Button>
        </section>
      )}
      {asks.length > 0 && <h2 className="px-1 pt-1 font-bold">물어볼 것 {asks.length}건</h2>}
      <ul className="space-y-3">{asks.slice(0, limit).map((a) => (
        <AskCard key={a.tx.id} title={a.tx.counterparty ?? "받는 곳 모름"} amount={`−${won(a.tx.amount)}`} sub={[fmtTxTime(a.tx), nick(a.tx), a.tx.description, a.tx.memo].filter(Boolean).join(" · ")}
          say={a.say} question={a.question} ai={a.ai} busy={save.isPending} choices={a.choices.map((c) => ({ label: c.label, hint: c.ready ? undefined : "누르면 한 가지만 더 물어요" }))}
          onPick={(i) => pick(a, i)} onOther={() => setOpen({ tx: a.tx })} onLater={() => setLater((s) => new Set(s).add(a.tx.id))} />
      ))}</ul>
      <ShowMore shown={Math.min(limit, asks.length)} total={asks.length} onMore={() => setLimit((n) => n + 10)} />
      {put > 0 && <button type="button" className="px-1 text-sm text-primary underline-offset-2 hover:underline" onClick={() => setLater(new Set())}>나중에 하기로 한 {put}건 다시 보기</button>}
      {!txs.length && <Empty><Check className="mx-auto mb-2 h-6 w-6 text-emerald-600" />정리할 출금이 없어요. 은행 문자가 오거나 통장·자금에서 NH 엑셀을 올리면 여기서 물어볼게요.</Empty>}
      {open && (
        <OutflowDialog key={open.tx.id} tx={open.tx} accounts={all} options={opts} candidates={cands[open.tx.id]} start={open.start} dupMessage={open.dup ?? null} onClose={() => setOpen(null)}
          onSaved={(text) => { const f = first(open.tx.id); done(open.tx.id, !!open.start && open.start === f, text); invalidateBank(qc); said(open.tx, text); setOpen(null); }} />
      )}
      {batch && <OutflowBatchDialog rows={batch.map((s) => ({ tx: s.tx, piece: s.piece, title: s.title, reason: s.say }))} note="전에 정리한 대로이거나 AI가 거의 확실하다고 본 것이에요." options={opts} accounts={all} branchOf={branchOf}
        onDone={(id) => done(id, true, batch.find((s) => s.tx.id === id)?.title ?? "")} onClose={() => { setBatch(null); invalidateBank(qc); }} />}
    </div>
  );
}
