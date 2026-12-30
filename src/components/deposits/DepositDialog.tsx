import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Plus, Sparkles, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Note, Warn } from "@/components/accounting/AccParts";
import { Chip, MoneyInput } from "@/components/bank/BankParts";
import { PickList, VendorPick } from "@/components/bank/OutflowPiece";
import { digits } from "@/components/bank/bankData";
import { db, won } from "@/components/purchases/purchaseData";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import {
  IGNORE_IDEAS, IN_LABEL, IN_NEEDS_NOTE, IN_NOTE_IDEAS, inflowProblems, PURPOSE_IDEAS, suggestInflow,
  type DepositCandidates, type DepositOptions, type InChoice, type InKind, type InPiece,
} from "@/lib/bankInflow";
import { allocateDeposit, withDiscount, type OpenReceivable } from "@/lib/depositMatch";
import { cn } from "@/lib/utils";
import { DiscountPick } from "./DiscountPick";
import { fmtDepositTime, useDepositActions, useDepositPayments, type BankDeposit } from "./useDeposits";

const KINDS: InChoice[] = ["existing", "advance", "customer", "card_payout", "insurance", "loan_in", "interest_income", "subsidy", "vendor_refund", "tax_refund", "owner", "deposit", "other", "none"];
const fmt = (n: number) => n.toLocaleString("ko-KR");
const day = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);

/** 몫 하나를 사람 말로 */
export const inText = (p: InPiece) => [p.customerName, p.paymentIds?.length || p.advanceId ? "이미 적은 입금과 잇기" : IN_LABEL[p.kind],
  (p.allocations ?? []).some((a) => a.discount) ? `할인 ${won((p.allocations ?? []).reduce((s, a) => s + (a.discount ?? 0), 0))}` : ""].filter(Boolean).join(" · ");

/** 입금 한 건 정리: 미수금이 아닌 돈의 제자리를 고르거나, 이미 적은 입금과 잇거나, 섞인 돈을 나눈다. 저장은 사람이 누른다 */
export function DepositDialog({ deposit, options, candidates, rowsOf, preset, onClose }: {
  deposit: BankDeposit; options?: DepositOptions; candidates?: DepositCandidates;
  /** 고객의 받을 돈 (미수금에 넣기) */
  rowsOf: (customerId: string) => OpenReceivable[];
  preset?: { choice: InChoice; pieces: InPiece[] } | null; onClose: () => void;
}) {
  const total = Number(deposit.amount);
  const blank = (kind: InKind, amount = total): InPiece => ({ kind, amount: amount > 0 ? fmt(amount) : "" });
  const { settle, ignore } = useDepositActions();
  const suggestions = useMemo(() => suggestInflow(deposit, options, candidates), [deposit, options, candidates]);
  const [choice, setChoice] = useState<InChoice | null>(preset?.choice ?? null);
  const [pieces, setPieces] = useState<InPiece[]>(preset?.pieces ?? []);
  const [reason, setReason] = useState("");
  const [dup, setDup] = useState<string | null>(null);
  const [force, setForce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clear = () => { setDup(null); setForce(false); setError(null); };
  const change = (next: InPiece[]) => { setPieces(next); clear(); };
  const pick = (c: InChoice) => { setChoice(c); change(c === "none" ? [] : [blank(c === "existing" ? "customer" : c)]); };
  const set = (i: number, p: Partial<InPiece>) => change(pieces.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const problems = choice === "none" ? (reason.trim().length < 2 ? ["장부에 안 넣는 이유를 적어 주세요"] : [])
    : !choice || !pieces.length ? ["무슨 돈인지 골라 주세요"]
    : choice === "existing" && pieces.length === 1 && !pieces[0].paymentIds?.length && !pieces[0].advanceId ? ["이미 적어 둔 입금을 골라 주세요"] : inflowProblems(total, pieces);
  if (dup && !force && problems.length === 0) problems.push("「다른 돈이에요」에 표시하거나, 이미 적은 기록과 이어 주세요");
  const busy = settle.isPending || ignore.isPending;
  const save = () => {
    if (busy) return;
    if (choice === "none") { ignore.mutate({ id: deposit.id, note: reason }, { onSuccess: onClose, onError: (e) => setError(e.message) }); return; }
    settle.mutate({ id: deposit.id, pieces, force, text: `${deposit.depositor_name ?? "입금"} ${won(total)} → ${pieces.map(inText).join(" + ")}` }, {
      onSuccess: onClose, onError: (e) => { if (e.hint === "bank_duplicate") { setDup(e.message); setForce(false); setError(null); } else setError(e.message); },
    });
  };
  const sum = pieces.reduce((s, p) => s + digits(p.amount), 0);
  /** 몫 더하기: 미수금보다 더 들어온 돈이면 미수금만큼만 남기고 나머지를 맡아 둔 돈으로 */
  const split = () => {
    const trimmed = pieces.map((p) => { const got = (p.allocations ?? []).reduce((s, a) => s + a.amount, 0); return p.kind === "customer" && got > 0 && got < digits(p.amount) ? { ...p, amount: fmt(got) } : p; });
    const left = total - trimmed.reduce((s, p) => s + digits(p.amount), 0), first = trimmed[0];
    change([...trimmed, { ...blank("advance", left), customerId: first.customerId, customerName: first.customerName, purpose: first.kind === "customer" ? "더 보낸 돈" : undefined }]);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="입금 정리" onClose={onClose} onSave={save} saving={busy} saveDisabled={problems.length > 0} blockedReasons={problems} saveLabel="정리하기" />
        <DialogDescription className="sr-only">통장에 들어온 돈이 무슨 돈인지 골라 정리해요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          <div className="rounded-2xl bg-muted/50 p-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-semibold min-w-0 break-words">{deposit.depositor_name ?? "입금자 모름"}</p>
              <p className="ml-auto shrink-0 text-lg font-extrabold tabular-nums text-green-700 dark:text-green-400">+{won(total)}</p>
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">{fmtDepositTime(deposit.deposited_at)}</p>
          </div>
          {deposit.note && <Warn>{deposit.note}</Warn>}

          {suggestions.length > 0 && !(pieces.length > 1) && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1"><Sparkles className="h-3.5 w-3.5" />추천 (맞으면 눌러 주세요)</p>
              {suggestions.slice(0, 4).map((s, i) => {
                const on = choice === s.kind && !!s.piece && pieces.length === 1 && (s.kind !== "existing" || (s.piece.advanceId ? s.piece.advanceId === pieces[0].advanceId : s.piece.paymentIds?.join() === pieces[0].paymentIds?.join()));
                return (
                  <button key={i} type="button" aria-pressed={on} onClick={() => { setChoice(s.kind); change(s.piece ? [s.piece] : []); }}
                    className={cn("w-full text-left rounded-xl border px-3 py-2 flex items-center gap-2", on ? "border-primary bg-primary/10" : "hover:bg-muted/50")}>
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold break-words">{s.title}</span><span className="block text-xs text-muted-foreground break-words">{s.reason}</span></span>
                    {on && <Check className="h-4 w-4 shrink-0 text-primary" />}
                  </button>
                );
              })}
            </div>
          )}

          {pieces.length <= 1 ? (
            <>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">무슨 돈이에요?</p>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="무슨 돈인지">{KINDS.map((k) => <Chip key={k} on={choice === k} onClick={() => pick(k)}>{IN_LABEL[k]}</Chip>)}</div>
              </div>
              {choice === "existing" && pieces[0] ? <ExistingFields deposit={deposit} piece={pieces[0]} onChange={(p) => set(0, p)} />
                : pieces[0] && <InFields deposit={deposit} piece={pieces[0]} onChange={(p) => set(0, p)} options={options} rowsOf={rowsOf} />}
            </>
          ) : pieces.map((p, i) => (
            <div key={i} className="rounded-2xl border p-3 space-y-3">
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-sm font-bold">{i + 1}</span>
                <MoneyInput label={`${i + 1}번째 금액`} value={p.amount} disabled={!!p.paymentIds?.length} onChange={(a) => set(i, { amount: a, ...(p.kind === "customer" && p.customerId && !p.paymentIds ? { allocations: allocateDeposit(digits(a), rowsOf(p.customerId)).allocations } : {}) })} />
                <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label={`${i + 1}번째 몫 빼기`} onClick={() => change(pieces.filter((_, j) => j !== i).map((x, _j, a) => (a.length === 1 && !x.paymentIds ? { ...x, amount: fmt(total) } : x)))}><Trash2 className="h-4 w-4" /></Button>
              </div>
              {p.paymentIds?.length ? <p className="text-sm break-words">{inText(p)}</p> : (
                <>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${i + 1}번째는 무슨 돈인지`}>
                    {KINDS.filter((k): k is InKind => k !== "existing" && k !== "none").map((k) => <Chip key={k} on={p.kind === k} onClick={() => change(pieces.map((x, j) => (j === i ? { ...blank(k, digits(x.amount)), customerId: x.customerId, customerName: x.customerName } : x)))}>{IN_LABEL[k]}</Chip>)}
                  </div>
                  <InFields deposit={deposit} piece={p} onChange={(v) => set(i, v)} options={options} rowsOf={rowsOf} />
                </>
              )}
            </div>
          ))}
          {pieces.length > 0 && pieces.length < 8 && (
            <Button type="button" variant="outline" size="sm" className="h-10" onClick={split}><Plus className="h-4 w-4 mr-1" />{pieces.length > 1 ? "몫 더 나누기" : "다른 돈도 섞여 있어요 (나누기)"}</Button>
          )}
          {pieces.length > 1 && <p className={cn("rounded-xl px-3 py-2 text-sm tabular-nums", sum !== total ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : "bg-green-500/10 text-green-800 dark:text-green-300")}>들어온 돈 {won(total)} · 나눈 돈 {won(sum)}{sum === total ? " · 딱 맞아요" : sum < total ? ` · ${won(total - sum)}이 남았어요` : ` · ${won(sum - total)} 많아요`}</p>}

          {choice === "none" && (
            <div className="space-y-1.5">
              <Label htmlFor="in-reason">이유 (꼭 적어 주세요)</Label>
              <Input id="in-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
              <div className="flex flex-wrap gap-1.5">{IGNORE_IDEAS.map((t) => <Chip key={t} on={reason === t} onClick={() => setReason(t)}>{t}</Chip>)}</div>
              <Note>통장 잔액에는 그대로 들어 있고, 미수금에도 다른 장부에도 넣지 않아요.</Note>
            </div>
          )}
          {dup && (
            <div className="space-y-2">
              <Warn>{dup}</Warn>
              <label className="flex items-center gap-2 text-sm min-h-11"><Checkbox checked={force} onCheckedChange={(c) => setForce(c === true)} />다른 돈이에요. 새로 넣을게요</label>
            </div>
          )}
          {error && <div role="alert"><Warn>정리하지 못했어요. {error}</Warn></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CustomerPick({ deposit, piece, label, onPick }: { deposit: BankDeposit; piece: InPiece; label: string; onPick: (c: { id: string; name: string } | null) => void }) {
  const [open, setOpen] = useState(false);
  const name = (deposit.depositor_name ?? "").trim();
  // 입금자와 이름이 같은 고객은 바로 고르게
  const { data: same = [] } = useQuery({
    queryKey: ["bank-deposits", "same-name", name], enabled: name.length >= 2 && !piece.customerId, staleTime: 60_000, retry: false,
    queryFn: async () => { const { data, error } = await db.from("customers").select("id, name, address").eq("name", name).limit(5); if (error) throw new Error(error.message); return (data ?? []) as { id: string; name: string; address: string | null }[]; },
  });
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      {piece.customerId ? (
        <div className="flex items-center gap-2 rounded-xl border px-3 py-2">
          <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 font-semibold break-words">{piece.customerName ?? "고객"}</span>
          <Button type="button" variant="ghost" size="sm" className="h-10" onClick={() => onPick(null)}>바꾸기</Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {same.map((c) => <Chip key={c.id} on={false} onClick={() => onPick(c)}>{c.name}{c.address ? ` (${c.address.split(" ").slice(1, 3).join(" ")})` : ""}</Chip>)}
          <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => setOpen(true)}>고객 찾기</Button>
        </div>
      )}
      {open && <CustomerPickerDialog open onOpenChange={setOpen} onPick={(c) => { setOpen(false); onPick(c); }} />}
    </div>
  );
}

/** 이미 적은 입금전표·계약금과 잇기: 새 입금을 만들지 않는다 */
function ExistingFields({ deposit, piece, onChange }: { deposit: BankDeposit; piece: InPiece; onChange: (p: Partial<InPiece>) => void }) {
  const { data: rows = [], isLoading } = useDepositPayments(deposit.id, piece.advanceId ? undefined : piece.customerId);
  if (piece.advanceId) return <Note>적어 둔 계약금과 이어요. 새로 만들지 않아요.</Note>;
  return (
    <div className="space-y-3">
      <CustomerPick deposit={deposit} piece={piece} label="누구의 입금을 적어 뒀어요?" onPick={(c) => onChange({ customerId: c?.id, customerName: c?.name, paymentIds: undefined })} />
      {piece.customerId && (rows.length > 0 ? (
        <PickList label="적어 둔 입금" value={piece.paymentIds?.join() ?? ""} rows={rows.map((r) => ({ id: r.ids.join(), title: `${day(r.date)} ${won(Number(r.amount))}`, sub: [r.method, r.account, Number(r.amount) === Number(deposit.amount) ? "금액이 같아요" : ""].filter(Boolean).join(" · ") }))}
          onPick={(id) => { const r = rows.find((x) => x.ids.join() === id); onChange({ paymentIds: r?.ids, amount: fmt(Number(r?.amount ?? deposit.amount)) }); }} />
      ) : !isLoading && <Warn>통장과 이을 수 있는 입금이 앞뒤 45일 안에 없어요. 아직 안 적었으면 「미수금」으로 넣어 주세요.</Warn>)}
      {piece.paymentIds && digits(piece.amount) < Number(deposit.amount) && <Warn>들어온 돈이 {won(Number(deposit.amount) - digits(piece.amount))} 더 많아요. 「나누기」로 남은 돈이 무엇인지 골라 주세요.</Warn>}
      <Note>새 입금을 만들지 않고 짝만 지어요. 되돌리면 적어 둔 입금은 그대로 남아요.</Note>
    </div>
  );
}

function InFields({ deposit, piece, onChange, options, rowsOf }: { deposit: BankDeposit; piece: InPiece; onChange: (p: Partial<InPiece>) => void; options?: DepositOptions; rowsOf: (id: string) => OpenReceivable[] }) {
  const [more, setMore] = useState(false);
  const amount = digits(piece.amount);
  switch (piece.kind) {
    case "customer": {
      const owing = piece.customerId ? rowsOf(piece.customerId) : [], got = allocateDeposit(amount, owing), left = owing.reduce((s, r) => s + r.outstanding, 0), discount = (piece.allocations ?? []).reduce((s, a) => s + (a.discount ?? 0), 0);
      return (
        <div className="space-y-2">
          <CustomerPick deposit={deposit} piece={piece} label="누구의 미수금이에요?" onPick={(c) => onChange({ customerId: c?.id, customerName: c?.name, allocations: c ? allocateDeposit(amount, rowsOf(c.id)).allocations : undefined })} />
          {piece.customerId && (left > 0 ? <p className="text-sm tabular-nums">미수금 {won(left)} 중 <b>{won(amount - got.unallocated)}</b>을 받은 것으로 적어요.</p> : <Warn>이 고객은 지금 받을 미수금이 없어요. 미리 받은 돈이면 「계약금·맡은 돈」으로 골라 주세요.</Warn>)}
          {piece.customerId && amount > 0 && left > amount && <DiscountPick owe={left} paid={amount} value={discount} onChange={(d) => onChange({ allocations: withDiscount(got.allocations, owing, d) })} />}
          {piece.customerId && left > 0 && got.unallocated > 0 && <Warn>미수금보다 {won(got.unallocated)} 많아요. 아래 「나누기」를 누르면 남는 돈을 「계약금·맡은 돈」으로 나눠요.</Warn>}
        </div>
      );
    }
    case "advance":
      if (piece.advanceId) return <Note>적어 둔 계약금과 이어요. 새로 만들지 않아요.</Note>;
      return (
        <div className="space-y-3">
          <CustomerPick deposit={deposit} piece={piece} label="누가 맡긴 돈이에요?" onPick={(c) => onChange({ customerId: c?.id, customerName: c?.name })} />
          <div className="space-y-1.5">
            <Label htmlFor="in-purpose" className="text-xs font-semibold text-muted-foreground">무엇을 위한 돈이에요?</Label>
            <Input id="in-purpose" value={piece.purpose ?? ""} onChange={(e) => onChange({ purpose: e.target.value })} placeholder="예: 이앙기 계약금" maxLength={100} />
            <div className="flex flex-wrap gap-1.5">{PURPOSE_IDEAS.map((t) => <Chip key={t} on={piece.purpose === t} onClick={() => onChange({ purpose: t })}>{t}</Chip>)}</div>
          </div>
          <Note>미수금을 줄이지 않고 고객 화면의 「맡아 둔 계약금」에 따로 둬요. 기계를 팔거나 입금전표를 쓸 때 「계약금 쓰기」로 써요.</Note>
        </div>
      );
    case "loan_in":
      return (
        <div className="space-y-3">
          {options?.loans.length ? <PickList label="어느 대출이에요?" value={piece.loanId ?? ""} rows={options.loans.map((l) => ({ id: l.id, title: `${l.lender} · ${l.name}`, sub: `${l.start_date} 시작 · 빌린 돈 ${won(Number(l.principal))}` }))}
            onPick={(id) => { const l = options.loans.find((x) => x.id === id); onChange({ loanId: id || undefined, more: !!l && (Number(l.principal) !== amount || Math.abs(Date.parse(l.start_date) - Date.parse(kstDate(deposit.deposited_at))) > 31 * 86400_000) }); }} />
            : <Warn>{options && !options.can.bank ? "대출은 통장·자금 권한이 있는 사람에게만 보여요. 대출금이라고만 적어 둘게요." : "등록한 대출이 없어요. 대출금이라고 적어 두고, 통장·자금 「대출」에서 등록해 주세요."}</Warn>}
          {piece.loanId && options?.can.loan && (
            <label className="flex items-center gap-2 text-sm min-h-11"><Checkbox checked={!!piece.more} onCheckedChange={(c) => onChange({ more: c === true })} />더 빌린 돈이에요 (대출에 「추가대출」로 적기)</label>
          )}
          {piece.loanId && !piece.more && <Note>처음 빌린 돈이거나 대출에 이미 적은 돈으로 보고, 대출 기록은 바꾸지 않아요.</Note>}
        </div>
      );
    case "vendor_refund":
      return (
        <div className="space-y-2">
          <VendorPick options={{ vendors: options?.vendors ?? [] }} value={piece.vendorId ?? ""} onChange={(id) => onChange({ vendorId: id || undefined })} />
          <label className="flex items-start gap-2 text-sm min-h-11 py-2"><Checkbox className="mt-0.5" checked={!!piece.post} onCheckedChange={(c) => onChange({ post: c === true })} /><span>거래처 외상값에도 반영하기<span className="block text-xs text-muted-foreground">잘못 보냈거나 더 보낸 돈이 돌아온 거예요. 매입 반품을 「계좌이체」로 이미 적었으면 켜지 마세요.</span></span></label>
        </div>
      );
    case "card_payout":
      return (
        <div className="space-y-2">
          <Label className="text-xs">카드사가 뗀 수수료 (알면 적어 주세요)</Label>
          <MoneyInput label="카드 수수료" value={piece.fee ?? ""} onChange={(v) => onChange({ fee: v })} placeholder="모르면 비움" />
          <Note>손님이 카드로 낸 돈은 카드를 긁은 날 이미 미수금에서 빠졌어요. 여기서는 카드사가 보내 준 돈으로만 적어요.</Note>
        </div>
      );
    case "owner": case "deposit": case "other":
      return (
        <div className="space-y-2">
          <Label htmlFor="in-note" className="text-xs font-semibold">{IN_NEEDS_NOTE[piece.kind]} (꼭 적어 주세요)</Label>
          <Input id="in-note" value={piece.note ?? ""} onChange={(e) => onChange({ note: e.target.value })} maxLength={200} />
          {IN_NOTE_IDEAS[piece.kind] && <div className="flex flex-wrap gap-1.5">{IN_NOTE_IDEAS[piece.kind]!.map((t) => <Chip key={t} on={piece.note === t} onClick={() => onChange({ note: t })}>{t}</Chip>)}</div>}
        </div>
      );
    default:
      return more || piece.note ? <Input value={piece.note ?? ""} onChange={(e) => onChange({ note: e.target.value })} placeholder={piece.kind === "insurance" ? "무슨 사고 보험금인지" : "메모"} aria-label="메모" maxLength={200} />
        : <Button type="button" variant="ghost" size="sm" className="h-10" onClick={() => setMore(true)}>메모 적기 (안 적어도 돼요)</Button>;
  }
}
