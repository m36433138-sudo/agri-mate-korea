import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Note, Warn } from "@/components/accounting/AccParts";
import { won } from "@/components/purchases/purchaseData";
import { emptyPiece, NEEDS_NOTE, outflowCall, outflowProblems, outflowText, pieceOf, type OutPiece } from "@/lib/bankOutflow";
import { OUT_LABEL, PRESELECT, suggestOutflow, type BankAccountRow, type BankTxRow, type OutflowCandidates, type OutflowKind, type OutflowOptions } from "@/lib/bankReconcile";
import { cn } from "@/lib/utils";
import { bankRpc, digits, fmtTxTime, type BankError } from "./bankData";
import { Chip, MoneyInput } from "./BankParts";
import { PieceFields } from "./OutflowPiece";

/** 고르는 순서: 자주 나가는 돈부터 */
const KINDS: OutflowKind[] = ["vendor", "expense", "payroll", "tax", "loan", "card_settlement", "internal_transfer", "bill", "owner", "advance", "deposit", "other"];
const NONE_IDEAS = ["천년경영에만 적는 출금", "잘못 보냈다가 돌려받은 돈", "은행 계좌 확인용 출금"];

/** 정리한 몫을 사람 말로 (거래처·카드·통장·대출 이름까지) */
export function savedText(pieces: OutPiece[], options: OutflowOptions, accounts: BankAccountRow[]): string {
  return outflowText(pieces, (p) => {
    switch (p.kind) {
      case "vendor": return options.vendors.find((v) => v.id === p.vendorId)?.name;
      case "expense": return p.category;
      case "card_settlement": return options.cards.find((c) => c.id === p.cardId)?.name;
      case "internal_transfer": return accounts.find((a) => a.id === p.toAccountId)?.nickname;
      case "loan": return options.loans?.find((l) => l.id === p.loanId)?.name;
      default: return undefined;
    }
  });
}

/**
 * 출금 한 건 정리. 추천이 뚜렷하면 미리 채워 두지만, 사람이 「정리하기」를 눌러야 장부에 들어간다.
 * 한 출금에 다른 돈이 섞여 있으면 몫을 나눈다. 저장하면 다음 출금으로 이어진다 (OutflowInbox 가 줄을 넘긴다).
 */
export function OutflowDialog({ tx, accounts, options, candidates, failed, dupMessage, start, left = 0, last, onSaved, onSkip, onClose }: {
  tx: BankTxRow; accounts: BankAccountRow[]; options: OutflowOptions; candidates?: OutflowCandidates; failed?: boolean; dupMessage?: string | null;
  /** 미리 골라 둔 몫 (AI 경리에서 답을 눌렀는데 더 적을 것이 있을 때) */
  start?: OutPiece;
  /** 이 뒤에 남은 줄 수 · 방금 정리한 것 */
  left?: number; last?: { text: string; undo: () => void; busy: boolean } | null;
  onSaved: (text: string) => void; onSkip?: () => void; onClose: () => void;
}) {
  const suggestions = useMemo(() => suggestOutflow(tx, options, candidates, accounts), [tx, options, candidates, accounts]);
  // 손대기 전에는 가장 뚜렷한 추천을 미리 채워 보여 준다 (추천이 늦게 와도 따라간다)
  const [own, setOwn] = useState<{ pieces: OutPiece[]; picked: number | null; none: boolean } | null>(start ? { pieces: [start], picked: null, none: false } : null);
  const auto = !own && (suggestions[0]?.score ?? 0) >= PRESELECT;
  const picked = own ? own.picked : auto ? 0 : null, none = own?.none ?? false;
  const pieces = useMemo(() => own?.pieces ?? [auto ? pieceOf(suggestions[0], tx) : emptyPiece(tx)], [own, auto, suggestions, tx]);
  const [note, setNote] = useState("");
  const [dup, setDup] = useState<string | null>(dupMessage ?? null);
  const [force, setForce] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = accounts.find((a) => a.id === tx.bank_account_id);
  const change = (next: OutPiece[], p: number | null = null) => { setOwn({ pieces: next, picked: p, none: false }); setDup(null); setForce(false); setError(null); };
  const setPiece = (i: number, p: Partial<OutPiece>) => change(pieces.map((x, j) => (j === i ? { ...x, ...p } : x)), pieces.length === 1 ? picked : null);
  const setKind = (i: number, k: OutflowKind) => change(pieces.map((x, j) => (j === i ? (x.kind === k ? x : emptyPiece(tx, k, pieces.length > 1 ? digits(x.amount) : tx.amount)) : x)), pieces.length === 1 && pieces[0].kind === k ? picked : null);
  const split = () => change([...pieces, emptyPiece(tx, null, Math.max(0, tx.amount - pieces.reduce((s, p) => s + digits(p.amount), 0)))]);
  const drop = (i: number) => { const rest = pieces.filter((_, j) => j !== i); change(rest.length === 1 ? [{ ...rest[0], amount: tx.amount.toLocaleString("ko-KR") }] : rest); };

  const problems = none ? (note.trim().length < 2 ? ["장부에 넣지 않는 이유를 적어 주세요"] : []) : outflowProblems(tx, pieces);
  if (dup && !force && problems.length === 0) problems.push("「다른 거래예요」에 표시하거나, 이미 적은 기록과 이어 주세요");

  const save = useMutation({
    mutationFn: async () => {
      if (none) return bankRpc("ignore_bank_outflow", { p_tx: tx.id, p_note: note.trim() });
      const call = outflowCall(tx, pieces, { note, force, branch: from?.branch ?? null });
      return bankRpc(call.rpc, call.args);
    },
    onSuccess: () => onSaved(`${tx.counterparty ?? "출금"} ${won(tx.amount)} → ${none ? "장부에 안 넣음" : savedText(pieces, options, accounts)}`),
    onError: (e: BankError) => { if (e.hint === "bank_duplicate") { setDup(e.message); setForce(false); setError(null); } else setError(e.message); },
  });
  const single = pieces.length === 1;
  const ownNote = !none && single && (!!NEEDS_NOTE[pieces[0].kind as OutflowKind] || pieces[0].kind === "bill");

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="출금 정리" onClose={onClose} onSave={() => { if (!save.isPending) save.mutate(); }} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} saveLabel="정리하기" />
        <DialogDescription className="sr-only">통장에서 나간 돈이 무슨 돈인지 골라 정리해요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          {last && (
            <div role="status" className="flex items-center gap-2 rounded-xl bg-green-500/10 px-3 py-2 text-xs text-green-800 dark:text-green-300">
              <Check className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 break-words">{last.text}</span>
              <Button type="button" variant="ghost" size="sm" className="h-9 shrink-0" disabled={last.busy} onClick={last.undo}>되돌리기</Button>
            </div>
          )}
          <div className="rounded-2xl bg-muted/50 p-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-semibold min-w-0 break-words">{tx.counterparty ?? "받는 곳 모름"}</p>
              <p className="ml-auto shrink-0 text-lg font-extrabold tabular-nums">−{won(tx.amount)}</p>
            </div>
            <p className="text-xs text-muted-foreground break-words">{[fmtTxTime(tx), from?.nickname, tx.description, tx.memo].filter(Boolean).join(" · ")}</p>
            {left > 0 && (
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
                <span>정리하면 다음 것이 나와요 · {left.toLocaleString("ko-KR")}건 남음</span>
                {onSkip && <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={onSkip}>건너뛰기</Button>}
              </div>
            )}
          </div>
          {tx.note && <Warn>{tx.note}</Warn>}
          {failed && <Warn>추천을 불러오지 못했어요. 이미 적어 둔 출금·지출이 있는지 확인하고 정리해 주세요.</Warn>}

          {suggestions.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1"><Sparkles className="h-3.5 w-3.5" />추천 {auto ? "(맞으면 그대로 「정리하기」)" : "(맞으면 눌러 주세요)"}</p>
              {suggestions.map((s, i) => (
                <button key={i} type="button" onClick={() => change([pieceOf(s, tx)], i)} aria-pressed={picked === i}
                  className={cn("w-full text-left rounded-xl border px-3 py-2 flex items-center gap-2", picked === i ? "border-primary bg-primary/10" : "hover:bg-muted/50")}>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold break-words">{s.title}</span><span className="block text-xs text-muted-foreground break-words">{s.reason}</span></span>
                  {picked === i && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              ))}
            </div>
          )}

          {single ? (
            <>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">무슨 돈이에요?</p>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="무슨 돈인지">
                  {KINDS.map((k) => <Chip key={k} on={!none && pieces[0].kind === k} onClick={() => setKind(0, k)}>{OUT_LABEL[k]}</Chip>)}
                  <Chip on={none} onClick={() => { setOwn({ pieces, picked: null, none: true }); setDup(null); setError(null); }}>장부에 안 넣음</Chip>
                </div>
              </div>
              {!none && <PieceFields tx={tx} piece={pieces[0]} onChange={(p) => setPiece(0, p)} accounts={accounts} options={options} candidates={candidates} />}
            </>
          ) : pieces.map((p, i) => (
            <div key={i} className="rounded-2xl border p-3 space-y-3">
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-sm font-bold">{i + 1}</span>
                <MoneyInput label={`${i + 1}번째 금액`} value={p.amount} onChange={(a) => setPiece(i, { amount: a })} />
                <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label={`${i + 1}번째 몫 빼기`} onClick={() => drop(i)}><Trash2 className="h-4 w-4" /></Button>
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${i + 1}번째는 무슨 돈인지`}>
                {KINDS.filter((k) => k !== "internal_transfer").map((k) => (!p.kind || p.kind === k) && <Chip key={k} on={p.kind === k} onClick={() => setKind(i, k)}>{OUT_LABEL[k]}</Chip>)}
                {p.kind && <Chip on={false} onClick={() => setPiece(i, { ...emptyPiece(tx, null, digits(p.amount)) })}>종류 바꾸기</Chip>}
              </div>
              <PieceFields tx={tx} piece={p} onChange={(v) => setPiece(i, v)} accounts={accounts} options={options} candidates={candidates} />
            </div>
          ))}
          {!none && pieces[0].kind && pieces[0].kind !== "internal_transfer" && pieces.length < 8 && (
            <Button type="button" variant="outline" size="sm" className="h-10" onClick={split}><Plus className="h-4 w-4 mr-1" />{single ? "다른 돈도 섞여 있어요 (나누기)" : "몫 더 나누기"}</Button>
          )}
          {!single && <SplitSum total={tx.amount} sum={pieces.reduce((s, p) => s + digits(p.amount), 0)} />}

          {none && <Note>통장 잔액에는 그대로 들어 있고, 어느 장부에도 넣지 않아요. 대표님이 가져간 돈이면 「대표가 가져감」으로 정리해 주세요.</Note>}
          {!ownNote && (
            <div className="space-y-1.5">
              <Label htmlFor="bank-note">{none ? "이유 (꼭 적어 주세요)" : "메모 (안 적어도 돼요)"}</Label>
              <Input id="bank-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={150} />
              {none && <div className="flex flex-wrap gap-1.5">{NONE_IDEAS.map((t) => <Chip key={t} on={note === t} onClick={() => setNote(t)}>{t}</Chip>)}</div>}
            </div>
          )}

          {dup && (
            <div className="space-y-2">
              <Warn>{dup}</Warn>
              <label className="flex items-center gap-2 text-sm min-h-11"><Checkbox checked={force} onCheckedChange={(c) => setForce(c === true)} />다른 거래예요. 새로 넣을게요</label>
            </div>
          )}
          {error && <div role="alert"><Warn>정리하지 못했어요. {error}</Warn></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SplitSum({ total, sum }: { total: number; sum: number }) {
  const d = total - sum;
  return (
    <p className={cn("rounded-xl px-3 py-2 text-sm tabular-nums", d ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : "bg-green-500/10 text-green-800 dark:text-green-300")}>
      나간 돈 {won(total)} · 나눈 돈 {won(sum)}{d ? ` · ${d > 0 ? `${won(d)}이 남았어요` : `${won(-d)} 많아요`}` : " · 딱 맞아요"}
    </p>
  );
}
