import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Note, Warn } from "@/components/accounting/AccParts";
import { won } from "@/components/purchases/purchaseData";
import { EXPENSE_CATEGORIES } from "@/lib/expenses";
import {
  isCrossCompany, normalizeParty, splitProblem, suggestOutflow, transferInfo,
  type BankAccountRow, type BankTxRow, type OutflowCandidates, type OutflowKind, type OutflowOptions, type OutflowSuggestion,
} from "@/lib/bankReconcile";
import { cn } from "@/lib/utils";
import { bankRpc, digits, fmtTxTime, invalidateBank, usePartyCompanies, type BankError } from "./bankData";
import { Chip, CrossBadge, MoneyInput } from "./BankParts";

type Kind = OutflowKind | "none";
const KINDS: { value: Kind; label: string }[] = [
  { value: "vendor", label: "거래처 대금" }, { value: "expense", label: "지출" }, { value: "card_settlement", label: "카드대금" },
  { value: "internal_transfer", label: "통장 간 이체" }, { value: "none", label: "안 넣음" },
];
type VendorLine = { vendorId: string; amount: string };
type ExpenseLine = { category: string; description: string; amount: string; vat: string };
const fmt = (n: number) => n.toLocaleString("ko-KR");

/** 출금 한 건 정리. 추천을 눌러 채우고 사람이 「정리하기」를 눌러야 장부에 들어간다 */
export function OutflowDialog({ tx, accounts, options, candidates, failed, onClose }: {
  tx: BankTxRow; accounts: BankAccountRow[]; options: OutflowOptions; candidates?: OutflowCandidates; failed?: boolean; onClose: () => void;
}) {
  const qc = useQueryClient();
  const suggestions = useMemo(() => suggestOutflow(tx, options, candidates, accounts), [tx, options, candidates, accounts]);
  const blankExpense = (category = ""): ExpenseLine => ({ category, description: tx.counterparty ?? "", amount: fmt(tx.amount), vat: "" });
  const [kind, setKind] = useState<Kind>("vendor");
  const [vendors, setVendors] = useState<VendorLine[]>([{ vendorId: "", amount: fmt(tx.amount) }]);
  const [lines, setLines] = useState<ExpenseLine[]>([blankExpense()]);
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [expenseIds, setExpenseIds] = useState<string[] | null>(null);
  const [cardId, setCardId] = useState("");
  const [toId, setToId] = useState("");
  const [pairId, setPairId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [dup, setDup] = useState<string | null>(null);
  const [force, setForce] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);

  const from = accounts.find((a) => a.id === tx.bank_account_id);
  const to = accounts.find((a) => a.id === toId);
  const vendorIds = vendors.map((v) => v.vendorId).filter(Boolean);
  const { data: parties } = usePartyCompanies("vendor", kind === "vendor" ? vendorIds : []);

  const reset = () => { setPaymentId(null); setExpenseIds(null); setPairId(null); setDup(null); setForce(false); };
  const choose = (k: Kind) => { setKind(k); setPicked(null); reset(); };
  const apply = (s: OutflowSuggestion, i: number) => {
    reset(); setKind(s.kind); setPicked(i);
    if (s.kind === "vendor") { setPaymentId(s.paymentId ?? null); setVendors([{ vendorId: s.vendorId ?? "", amount: fmt(tx.amount) }]); }
    if (s.kind === "expense") { setExpenseIds(s.expenseIds ?? null); if (!s.expenseIds) setLines([blankExpense(s.category)]); }
    if (s.kind === "card_settlement") setCardId(s.cardId ?? "");
    if (s.kind === "internal_transfer") { setToId(s.toAccountId ?? ""); setPairId(s.pairTxId ?? null); }
  };

  const problems: string[] = [];
  if (kind === "vendor" && !paymentId) {
    if (vendors.some((v) => !v.vendorId)) problems.push("거래처를 골라 주세요");
    const p = splitProblem(tx.amount, vendors.map((v) => digits(v.amount))); if (p) problems.push(p);
  }
  if (kind === "expense" && !expenseIds) {
    if (lines.some((l) => !l.category)) problems.push("지출 분류를 골라 주세요");
    if (lines.some((l) => digits(l.vat) > 0 && digits(l.vat) >= digits(l.amount))) problems.push("부가세를 확인해 주세요");
    const p = splitProblem(tx.amount, lines.map((l) => digits(l.amount))); if (p) problems.push(p);
  }
  if (kind === "card_settlement" && !cardId) problems.push("어느 카드 대금인지 골라 주세요");
  if (kind === "internal_transfer" && !toId) problems.push("어느 통장으로 옮겼는지 골라 주세요");
  if (kind === "none" && note.trim().length < 2) problems.push("장부에 넣지 않는 이유를 적어 주세요");
  if (dup && !force) problems.push("「다른 거래예요」에 표시하거나, 이미 적은 기록과 이어 주세요");

  const save = useMutation({
    mutationFn: () => {
      const base = { tx_id: tx.id, note: note.trim() || null, force };
      if (kind === "vendor") return bankRpc("approve_bank_outflow_vendor", { p: paymentId ? { ...base, existing_payment_ids: [paymentId] }
        : { ...base, allocations: vendors.map((v) => ({ vendor_id: v.vendorId, amount: digits(v.amount) })) } });
      if (kind === "expense") return bankRpc("approve_bank_outflow_expense", { p: expenseIds ? { ...base, existing_expense_ids: expenseIds }
        : { ...base, lines: lines.map((l) => ({ category: l.category, description: l.description.trim(), amount: digits(l.amount), vat: l.vat ? digits(l.vat) : null, branch: from?.branch ?? null })) } });
      if (kind === "card_settlement") return bankRpc("approve_bank_outflow_card_settlement", { p: { ...base, card_id: cardId } });
      if (kind === "internal_transfer") return bankRpc("approve_bank_outflow_transfer", { p: { ...base, pair_tx_id: pairId, to_account_id: toId } });
      return bankRpc("ignore_bank_outflow", { p_tx: tx.id, p_note: note.trim() });
    },
    onSuccess: () => { invalidateBank(qc); toast.success("출금을 정리했어요", { description: "거래 내역에서 되돌릴 수 있어요" }); onClose(); },
    onError: (e: BankError) => { if (e.hint === "bank_duplicate") { setDup(e.message); setForce(false); } else toast.error("정리하지 못했어요", { description: e.message }); },
  });

  const setVendor = (i: number, v: Partial<VendorLine>) => { setVendors((x) => x.map((r, j) => (j === i ? { ...r, ...v } : r))); setDup(null); };
  const setLine = (i: number, v: Partial<ExpenseLine>) => { setLines((x) => x.map((r, j) => (j === i ? { ...r, ...v } : r))); setDup(null); };
  const left = (sum: number) => fmt(Math.max(0, tx.amount - sum));

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="출금 정리" onClose={onClose} onSave={() => save.mutate()} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} saveLabel="정리하기" />
        <DialogDescription className="sr-only">통장에서 나간 돈을 거래처, 지출, 카드대금, 이체로 정리해요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          <div className="rounded-2xl bg-muted/50 p-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-semibold min-w-0 break-words">{tx.counterparty ?? "받는 곳 모름"}</p>
              <p className="ml-auto shrink-0 text-lg font-extrabold tabular-nums">−{won(tx.amount)}</p>
            </div>
            <p className="text-xs text-muted-foreground break-words">{[fmtTxTime(tx), from?.nickname, tx.description, tx.memo].filter(Boolean).join(" · ")}</p>
          </div>
          {tx.note && <Warn>{tx.note}</Warn>}
          {failed && <Warn>추천을 불러오지 못했어요. 이미 적어 둔 출금·지출이 있는지 확인하고 정리해 주세요.</Warn>}

          {suggestions.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1"><Sparkles className="h-3.5 w-3.5" />추천 (맞으면 눌러 주세요)</p>
              {suggestions.map((s, i) => (
                <button key={i} type="button" onClick={() => apply(s, i)} aria-pressed={picked === i}
                  className={cn("w-full text-left rounded-xl border px-3 py-2 flex items-center gap-2", picked === i ? "border-primary bg-primary/10" : "hover:bg-muted/50")}>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold break-words">{s.title}</span><span className="block text-xs text-muted-foreground">{s.reason}</span></span>
                  {picked === i && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="어디로 정리할지">
            {KINDS.map((k) => <Chip key={k.value} on={kind === k.value} onClick={() => choose(k.value)}>{k.label}</Chip>)}
          </div>

          {kind === "vendor" && (paymentId ? <Note>이미 적어 둔 출금과 이어요. 새 출금은 만들지 않아요. 다른 거래면 위의 「거래처 대금」을 다시 눌러 주세요.</Note> : (
            <div className="space-y-3">
              {vendors.map((v, i) => (
                <div key={i} className="space-y-1.5">
                  <VendorPick options={options} value={v.vendorId} onChange={(id) => setVendor(i, { vendorId: id })} />
                  <div className="flex items-center gap-2">
                    <MoneyInput label="금액" value={v.amount} onChange={(a) => setVendor(i, { amount: a })} />
                    {vendors.length > 1 && <Button type="button" variant="ghost" size="icon" aria-label="이 거래처 빼기" onClick={() => setVendors((x) => x.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                  {isCrossCompany(from?.company_id, parties?.get(v.vendorId)) && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><CrossBadge /><span>매입한 사업장과 돈 낸 통장이 달라요. 그대로 정리해도 돼요.</span></div>
                  )}
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setVendors((x) => [...x, { vendorId: "", amount: left(x.reduce((s, r) => s + digits(r.amount), 0)) }])}><Plus className="h-4 w-4 mr-1" />거래처 나누기</Button>
              <Note>거래처 미지급금에서 빠져요. 지출은 매입할 때 이미 들어가 있어 또 넣지 않아요.</Note>
            </div>
          ))}

          {kind === "expense" && (expenseIds ? <Note>이미 적어 둔 지출과 이어요. 새 지출은 만들지 않아요. 다른 지출이면 위의 「지출」을 다시 눌러 주세요.</Note> : (
            <div className="space-y-3">
              {lines.map((l, i) => (
                <div key={i} className="rounded-xl border p-3 space-y-2">
                  <div className="flex gap-2">
                    <Select value={l.category} onValueChange={(c) => setLine(i, { category: c })}>
                      <SelectTrigger className="flex-1 min-w-0" aria-label="지출 분류"><SelectValue placeholder="지출 분류" /></SelectTrigger>
                      <SelectContent>{EXPENSE_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                    </Select>
                    {lines.length > 1 && <Button type="button" variant="ghost" size="icon" aria-label="이 지출 빼기" onClick={() => setLines((x) => x.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                  <Input value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} placeholder="내용" aria-label="지출 내용" />
                  <div className="grid grid-cols-2 gap-2">
                    <div><div className="flex h-5 items-center"><Label className="text-xs">금액</Label></div><MoneyInput label="지출 금액" value={l.amount} onChange={(a) => setLine(i, { amount: a })} /></div>
                    <div>
                      <div className="flex h-5 items-center justify-between"><Label className="text-xs">그중 부가세</Label>
                        <button type="button" className="text-xs text-primary underline-offset-2 hover:underline" onClick={() => setLine(i, { vat: fmt(digits(l.amount) - Math.round(digits(l.amount) / 1.1)) })}>10% 넣기</button></div>
                      <MoneyInput label="부가세" value={l.vat} onChange={(a) => setLine(i, { vat: a })} placeholder="없으면 비움" />
                    </div>
                  </div>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setLines((x) => [...x, { ...blankExpense(), amount: left(x.reduce((s, r) => s + digits(r.amount), 0)) }])}><Plus className="h-4 w-4 mr-1" />지출 나누기</Button>
              <Note>지출 관리에 계좌이체로 들어가요. 부품·기계를 산 돈이면 「거래처 대금」으로 정리해 주세요.</Note>
            </div>
          ))}

          {kind === "card_settlement" && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {options.cards.map((c) => <Chip key={c.id} on={cardId === c.id} onClick={() => setCardId(c.id)}>{c.name}{c.last4 ? ` (${c.last4})` : ""}</Chip>)}
              </div>
              {options.cards.length === 0 && <Warn>등록한 카드가 없어요. 지출 관리의 「회사 카드」에서 먼저 등록해 주세요.</Warn>}
              <Note>카드로 쓴 돈은 쓴 날 지출로 이미 들어가 있어서, 카드대금은 지출로 또 넣지 않아요.</Note>
            </div>
          )}

          {kind === "internal_transfer" && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {accounts.filter((a) => a.id !== tx.bank_account_id && a.is_active).map((a) => (
                  <Chip key={a.id} on={toId === a.id} onClick={() => { setToId(a.id); setPicked(null); setPairId((candidates?.transfers ?? []).find((t) => t.account_id === a.id)?.id ?? null); }}>{a.nickname}</Chip>
                ))}
              </div>
              {to && (transferInfo(from, to).hint.includes("세무사") ? <Warn>{transferInfo(from, to).hint}</Warn> : <Note>{transferInfo(from, to).hint}</Note>)}
              {to && (pairId ? <Note>그 통장에 들어온 같은 금액 입금과 연결해요. 그 입금은 미수금 확인에서 빠져요.</Note>
                : <Note>받는 통장 입금이 아직 없어요. 나중에 들어오면 「출금 정리」 위쪽에서 연결해 주세요.</Note>)}
            </div>
          )}

          {kind === "none" && <Note>대표 인출처럼 장부에 넣지 않을 출금이에요. 통장 잔액에는 그대로 들어 있어요.</Note>}

          <div><Label htmlFor="bank-note">{kind === "none" ? "이유 (꼭 적어 주세요)" : "메모"}</Label><Input id="bank-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={150} /></div>

          {dup && (
            <div className="space-y-2">
              <Warn>{dup}</Warn>
              <label className="flex items-center gap-2 text-sm min-h-9"><Checkbox checked={force} onCheckedChange={(c) => setForce(c === true)} />다른 거래예요. 새로 넣을게요</label>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function VendorPick({ options, value, onChange }: { options: OutflowOptions; value: string; onChange: (id: string) => void }) {
  const [q, setQ] = useState("");
  const cur = options.vendors.find((v) => v.id === value);
  if (cur) {
    return (
      <div className="flex items-center gap-2 rounded-xl border px-3 py-2">
        <span className="min-w-0 flex-1"><span className="block font-semibold break-words">{cur.name}</span><span className="block text-xs text-muted-foreground tabular-nums">미지급 {won(cur.balance)}</span></span>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>바꾸기</Button>
      </div>
    );
  }
  const key = normalizeParty(q);
  const hits = options.vendors.filter((v) => (key ? normalizeParty(v.name).includes(key) || v.holders.some((h) => normalizeParty(h).includes(key)) : Number(v.balance) > 0)).slice(0, 8);
  return (
    <div className="space-y-1">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="거래처 이름으로 찾기" aria-label="거래처 찾기" autoComplete="off" />
      <div className="rounded-xl border divide-y max-h-56 overflow-y-auto">
        {hits.map((v) => (
          <button key={v.id} type="button" onClick={() => onChange(v.id)} className="w-full px-3 py-2.5 flex justify-between gap-3 text-left text-sm hover:bg-muted/50">
            <span className="min-w-0 break-words">{v.name}</span><span className="shrink-0 text-xs text-muted-foreground tabular-nums">미지급 {won(v.balance)}</span>
          </button>
        ))}
        {hits.length === 0 && <p className="px-3 py-3 text-xs text-muted-foreground">{q ? "맞는 거래처가 없어요. 업체관리에서 먼저 등록해 주세요." : "이름을 적으면 거래처가 나와요."}</p>}
      </div>
    </div>
  );
}
