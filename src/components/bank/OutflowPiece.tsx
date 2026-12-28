import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Note, Warn } from "@/components/accounting/AccParts";
import { won } from "@/components/purchases/purchaseData";
import { categoryChoices } from "@/lib/expenses";
import { NEEDS_NOTE, NOTE_IDEAS, type OutPiece } from "@/lib/bankOutflow";
import {
  isCrossCompany, moveMonth, normalizeParty, periodText, TAX_LABELS, transferInfo,
  type BankAccountRow, type BankTxRow, type NearRecord, type OutflowCandidates, type OutflowOptions,
} from "@/lib/bankReconcile";
import { cn } from "@/lib/utils";
import { digits, useNearRecords, useOutflowTargets, usePartyCompanies, type OutflowTargets } from "./bankData";
import { Chip, CrossBadge, MoneyInput } from "./BankParts";

const day = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const fmt = (n: number) => n.toLocaleString("ko-KR");

type Props = {
  tx: BankTxRow; piece: OutPiece; onChange: (p: Partial<OutPiece>) => void;
  accounts: BankAccountRow[]; options: OutflowOptions; candidates?: OutflowCandidates;
};

/** 고른 종류에 맞는 칸들 (한 몫). 금액 칸은 나눴을 때 창이 따로 보여 준다 */
export function PieceFields(x: Props) {
  switch (x.piece.kind) {
    case "vendor": return <VendorFields {...x} />;
    case "expense": return <ExpenseFields {...x} />;
    case "card_settlement": return <CardFields {...x} />;
    case "internal_transfer": return <TransferFields {...x} />;
    case "payroll": case "tax": return <PayTaxFields {...x} />;
    case "loan": return <LoanFields {...x} />;
    case "bill": return <BillFields {...x} />;
    case "advance": return <AdvanceFields {...x} />;
    case "owner": case "deposit": case "other": return <NoteFields {...x} />;
    default: return null;
  }
}

function VendorFields({ tx, piece, onChange, accounts, options }: Props) {
  const from = accounts.find((a) => a.id === tx.bank_account_id);
  const { data: parties } = usePartyCompanies("vendor", piece.vendorId ? [piece.vendorId] : []);
  if (piece.paymentId) return <Linked text="이미 적어 둔 출금과 이어요. 새 출금은 만들지 않아요." onOff={() => onChange({ paymentId: undefined })} />;
  return (
    <div className="space-y-2">
      <VendorPick options={options} value={piece.vendorId ?? ""} onChange={(id) => onChange({ vendorId: id })} />
      {isCrossCompany(from?.company_id, parties?.get(piece.vendorId ?? "")) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><CrossBadge /><span>매입한 사업장과 돈 낸 통장이 달라요. 그대로 정리해도 돼요.</span></div>
      )}
      <Note>거래처 미지급금에서 빠져요. 지출은 매입할 때 이미 들어가 있어 또 넣지 않아요.</Note>
    </div>
  );
}

function ExpenseFields({ tx, piece, onChange }: Props) {
  const near = useNearRecords(tx.id, piece.vendor ?? "", digits(piece.amount), !piece.expenseIds?.length);
  if (piece.expenseIds?.length) return <Linked text="이미 적어 둔 지출과 이어요. 새 지출은 만들지 않아요." onOff={() => onChange({ expenseIds: undefined })} />;
  return (
    <div className="space-y-2">
      <NearAsk rows={near.data ?? []} onChange={onChange} />
      {/* 아직 안 골랐으면 펼쳐 두어 한 번에 고르고, 고른 뒤에는 접는다 */}
      {!piece.category ? (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-muted-foreground">무엇에 썼어요?</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="지출 분류">{categoryChoices().map((c) => <Chip key={c} on={false} onClick={() => onChange({ category: c })}>{c}</Chip>)}</div>
        </div>
      ) : (
        <Select value={piece.category} onValueChange={(c) => onChange({ category: c })}>
          <SelectTrigger aria-label="지출 분류"><SelectValue placeholder="지출 분류 고르기" /></SelectTrigger>
          <SelectContent>{categoryChoices(piece.category).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
        </Select>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Input value={piece.vendor ?? ""} onChange={(e) => onChange({ vendor: e.target.value })} placeholder="어디에" aria-label="지출한 곳" maxLength={100} />
        <Input value={piece.description ?? ""} onChange={(e) => onChange({ description: e.target.value })} placeholder="내용" aria-label="지출 내용" maxLength={200} />
      </div>
      <div className="flex items-center gap-2">
        <Label className="text-xs shrink-0">그중 부가세</Label>
        <MoneyInput label="부가세" value={piece.vat ?? ""} onChange={(a) => onChange({ vat: a })} placeholder="없으면 비움" className="min-w-0" />
        <Button type="button" variant="outline" size="sm" className="h-10 shrink-0" onClick={() => onChange({ vat: fmt(digits(piece.amount) - Math.round(digits(piece.amount) / 1.1)) })}>10%</Button>
      </div>
      <Note>지출 관리에 계좌이체로 들어가요. 부품·기계를 산 돈이면 「거래처에 줌」으로 정리해 주세요.</Note>
    </div>
  );
}

/** 혹시 이 매입 값인가요? 같은 거래처 매입·지출이 한 달 안에 있으면 새 지출을 만들기 전에 묻는다 */
function NearAsk({ rows, onChange }: { rows: NearRecord[]; onChange: Props["onChange"] }) {
  const list = [...rows].sort((a, b) => Number(b.same) - Number(a.same)).slice(0, 3);
  if (!list.length) return null;
  const pick = (r: NearRecord) => (r.type === "purchase" && r.method !== "계좌이체" && r.vendor_id
    ? onChange({ kind: "vendor", vendorId: r.vendor_id, category: undefined, vat: undefined }) : onChange({ expenseIds: r.expense_ids }));
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-sm">
      <p className="font-semibold">혹시 이 {list[0].type === "purchase" ? "매입 값" : "지출"}인가요?</p>
      {list.map((r) => (
        <div key={r.id} className="flex items-center gap-2">
          <p className="min-w-0 flex-1 break-words text-xs"><b className="text-sm">{day(r.date)} {r.vendor}</b><br /><span className="tabular-nums">{won(Number(r.amount))}</span>{r.method ? ` · ${r.method}` : ""}{r.same ? " · 금액이 같아요" : ""}</p>
          {(r.type === "purchase" && r.method !== "계좌이체") || (r.same && r.expense_ids.length > 0) ? <Button type="button" size="sm" variant="outline" className="h-10 shrink-0 bg-background" onClick={() => pick(r)}>네, 이거예요</Button> : null}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">아니면 아래에서 새 지출로 적어 주세요. 같은 돈을 두 번 적으면 비용이 두 배가 돼요.</p>
    </div>
  );
}

function CardFields({ piece, onChange, options }: Props) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">{options.cards.map((c) => <Chip key={c.id} on={piece.cardId === c.id} onClick={() => onChange({ cardId: c.id })}>{c.name}{c.last4 ? ` (${c.last4})` : ""}</Chip>)}</div>
      {options.cards.length === 0 && <Warn>등록한 카드가 없어요. 지출 관리의 「회사 카드」에서 먼저 등록해 주세요.</Warn>}
      <Note>카드로 쓴 돈은 쓴 날 지출로 이미 들어가 있어서, 카드대금은 지출로 또 넣지 않아요.</Note>
    </div>
  );
}

function TransferFields({ tx, piece, onChange, accounts, candidates }: Props) {
  const from = accounts.find((a) => a.id === tx.bank_account_id), to = accounts.find((a) => a.id === piece.toAccountId), info = transferInfo(from, to);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {accounts.filter((a) => a.id !== tx.bank_account_id && a.is_active).map((a) => (
          <Chip key={a.id} on={piece.toAccountId === a.id} onClick={() => onChange({ toAccountId: a.id, pairTxId: (candidates?.transfers ?? []).find((t) => t.account_id === a.id)?.id })}>{a.nickname}</Chip>
        ))}
      </div>
      {to && (info.hint.includes("세무사") ? <Warn>{info.hint}</Warn> : <Note>{info.hint}</Note>)}
      {to && (piece.pairTxId ? <Note>그 통장에 들어온 같은 금액 입금과 연결해요. 그 입금은 미수금 확인에서 빠져요.</Note>
        : <Note>받는 통장 입금이 아직 없어요. 나중에 들어오면 「출금 정리」 위쪽에서 연결해 주세요.</Note>)}
    </div>
  );
}

function PayTaxFields({ tx, piece, onChange, options }: Props) {
  const pay = piece.kind === "payroll", { data } = useOutflowTargets(tx.id, true);
  const targets = (data?.targets ?? []).filter((t) => t.kind === piece.kind);
  return (
    <div className="space-y-3">
      {targets.length > 0 && (
        <PickList label={pay ? "보낼 월급에서 고르기" : "낼 세금·보험료에서 고르기"} rows={targets.map((t) => ({
          id: `${t.source}|${t.ref}`, title: t.title, sub: [t.due_on ? `${day(t.due_on)}까지` : "", t.amount != null ? won(t.amount) : "", t.same ? "금액이 같아요" : ""].filter(Boolean).join(" · "),
        }))} value={piece.target ? `${piece.target.source}|${piece.target.ref}` : ""} onPick={(id) => {
          const t = targets.find((x) => `${x.source}|${x.ref}` === id);
          onChange({ target: t ? { source: t.source, ref: t.ref, title: t.title } : undefined });
        }} />
      )}
      {!pay && !piece.target && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-muted-foreground">무슨 세금·보험료예요?</p>
          <div className="flex flex-wrap gap-1.5">{TAX_LABELS.map((l) => <Chip key={l} on={piece.label === l} onClick={() => onChange({ label: l })}>{l}</Chip>)}</div>
        </div>
      )}
      {!piece.target && <PeriodPick value={piece.period} on={tx.tx_date} onChange={(period) => onChange({ period })} optional={!pay} />}
      {pay ? <Note>지출에는 넣지 않아요. 정리하면 받은 사람 이름과 금액은 급여를 보는 사람에게만 보여요.{options.can && !options.can.payroll ? " 정리한 뒤에는 이 줄이 목록에서 사라져요." : ""}</Note>
        : <Note>세금·4대보험은 지출로 넣지 않고 따로 적어요. 직원 몫이 섞여 있어서, 비용으로 얼마를 볼지는 세무사가 나눠요.</Note>}
    </div>
  );
}

/** 몇 월분: 지난달·이번 달은 한 번에, 다른 달은 달력으로 */
export function PeriodPick({ value, on, onChange, optional }: { value: string | undefined; on: string; onChange: (v: string | undefined) => void; optional?: boolean }) {
  const now = on.slice(0, 7), quick = [moveMonth(now, -1), now], other = !!value && !quick.includes(value);
  const [more, setMore] = useState(other);
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-muted-foreground">몇 월분이에요?{optional ? " (모르면 비워 둬도 돼요)" : ""}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {quick.map((m) => <Chip key={m} on={value === m} onClick={() => { setMore(false); onChange(optional && value === m ? undefined : m); }}>{Number(m.slice(5))}월분</Chip>)}
        <Chip on={other || more} onClick={() => setMore(true)}>{other ? periodText(value) : "다른 달"}</Chip>
        {more && <Input type="month" aria-label="몇 월분인지 고르기" value={value ?? ""} max="2099-12" onChange={(e) => onChange(e.target.value || undefined)} className="h-9 w-40" />}
      </div>
    </div>
  );
}

function LoanFields({ tx, piece, onChange, options }: Props) {
  const loans = options.loans ?? [], loan = loans.find((l) => l.id === piece.loanId), { data } = useOutflowTargets(tx.id, true);
  const amount = digits(piece.amount), interest = piece.interest == null || piece.interest === "" ? null : digits(piece.interest);
  const events = linkable((data?.loan_events ?? []).filter((e) => e.loan_id === piece.loanId), amount);
  if (piece.loanEvents?.length) return <Linked text={`대출에 이미 적어 둔 기록(${piece.loanEvents.map((e) => `${e.kind} ${won(e.amount)}`).join(", ")})과 이어요. 새로 만들지 않아요.`} onOff={() => onChange({ loanEvents: undefined })} />;
  return (
    <div className="space-y-3">
      {loans.length === 0 ? <Warn>등록한 대출이 없어요. 금액만 나눠 적어 두고, 대출은 <Link to="/bank?tab=loan" className="underline underline-offset-2">대출 탭</Link>에서 등록해 주세요.</Warn> : (
        <PickList label="어느 대출이에요?" rows={loans.map((l) => ({ id: l.id, title: `${l.lender} · ${l.name}`, sub: `남은 원금 ${won(Number(l.balance))}${l.interest_day ? ` · 이자 날 ${l.interest_day}일` : ""}` }))} value={piece.loanId ?? ""}
          onPick={(id) => { const l = loans.find((x) => x.id === id); onChange({ loanId: id || undefined, ...(l?.monthly && amount >= l.monthly * 0.7 && amount <= l.monthly * 1.4 && !piece.interest ? { interest: fmt(amount) } : {}) }); }} />
      )}
      {events && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-center gap-2 text-sm">
          <p className="min-w-0 flex-1 break-words">대출에 이미 적어 뒀어요: {events.map((e) => `${day(e.date)} ${e.kind} ${won(e.amount)}`).join(", ")}</p>
          <Button type="button" size="sm" variant="outline" className="h-10 shrink-0 bg-background" onClick={() => onChange({ loanEvents: events.map((e) => ({ id: e.id, kind: e.kind, amount: e.amount })) })}>그 기록과 잇기</Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1"><Label className="text-xs">그중 이자</Label><MoneyInput label="그중 이자" value={piece.interest ?? ""} onChange={(v) => onChange({ interest: v })} placeholder="이자가 없으면 0" /></div>
        <div className="space-y-1"><Label className="text-xs">원금 갚은 돈</Label><p className="h-10 flex items-center justify-end rounded-md border bg-muted/50 px-3 tabular-nums" aria-label="원금 갚은 돈">{interest == null ? "—" : fmt(Math.max(0, amount - interest))}</p></div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Chip on={interest === amount} onClick={() => onChange({ interest: fmt(amount) })}>모두 이자</Chip>
        <Chip on={interest === 0} onClick={() => onChange({ interest: "0" })}>모두 원금</Chip>
        {!!loan?.monthly && amount > loan.monthly * 1.4 && <Chip on={interest === Number(loan.monthly)} onClick={() => onChange({ interest: fmt(Number(loan.monthly)) })}>이자 어림값 {fmt(Number(loan.monthly))}</Chip>}
      </div>
      <Note>{piece.loanId ? "대출 탭에도 이자·상환 기록이 같이 생기고, 원금만큼 남은 대출이 줄어요. 되돌리면 같이 지워져요." : "어느 대출인지 안 고르면 금액만 적어 둬요."} 이자 어림값은 하루 단위로 세지 않은 값이라 은행 문자의 숫자로 고쳐 주세요.</Note>
    </div>
  );
}
/** 적어 둔 대출 기록 중 한 건 또는 전부가 출금액과 같으면 그 기록들 */
function linkable(events: OutflowTargets["loan_events"], amount: number) {
  const one = events.find((e) => e.amount === amount);
  if (one) return [one];
  return events.length > 1 && events.length <= 4 && events.reduce((s, e) => s + e.amount, 0) === amount ? events : null;
}

function BillFields({ tx, piece, onChange, options }: Props) {
  const { data, isLoading } = useOutflowTargets(tx.id, true), amount = digits(piece.amount);
  const bills = data?.bills ?? [];
  const hit = bills.find((b) => b.id === piece.billId);
  return (
    <div className="space-y-2">
      {bills.length > 0 && <PickList label="어느 어음이에요?" rows={bills.map((b) => ({ id: b.id, title: `${b.branch} · ${day(b.due_on)} 만기`, sub: [b.left != null ? `남은 돈 ${won(b.left)}` : "", b.same ? "금액이 같아요" : ""].filter(Boolean).join(" · ") }))} value={piece.billId ?? ""} onPick={(id) => onChange({ billId: id || undefined })} />}
      {!isLoading && bills.length === 0 && <Warn>남은 어음이 없어요. 얀마 정산에 어음을 아직 안 올렸다면 메모만 적어 두고 정리해도 돼요.</Warn>}
      {hit?.left != null && hit.left !== amount && <Warn>이 어음에 남은 돈은 {won(hit.left)}이에요. 어음 하나에 맞춰 금액을 나눠 주세요.</Warn>}
      {!piece.billId && <Input value={piece.note ?? ""} onChange={(e) => onChange({ note: e.target.value })} placeholder="어느 어음인지 모르면 메모 (예: 11월 얀마 어음)" aria-label="어음 메모" maxLength={200} />}
      <Note>{piece.billId ? "그 어음이 「결제함」으로 바뀌고, 되돌리면 같이 풀려요." : "어음을 고르지 않으면 통장에만 「어음 갚음」으로 적혀요."}{options.can && !options.can.bills ? " 어음 금액은 세무·마감 권한이 있어야 보여요." : ""}</Note>
    </div>
  );
}

function AdvanceFields({ tx, piece, onChange }: Props) {
  const { data, isLoading } = useOutflowTargets(tx.id, true), amount = digits(piece.amount);
  const rows = [
    ...(data?.refunds ?? []).filter((r) => r.amount === amount).map((r) => ({ id: `r|${r.id}`, title: `${r.customer} · 이미 적은 「돌려줌」`, sub: `${day(r.on)} ${won(r.amount)}` })),
    ...(data?.advances ?? []).map((a) => ({ id: `a|${a.id}`, title: `${a.customer} · ${a.purpose}`, sub: `${day(a.on)} 받음 · 남은 돈 ${won(a.left)}` })),
  ];
  const left = (data?.advances ?? []).find((a) => a.id === piece.advanceId)?.left;
  return (
    <div className="space-y-2">
      {rows.length > 0 && <PickList label="누구의 계약금을 돌려줬어요?" rows={rows} value={piece.refundId ? `r|${piece.refundId}` : piece.advanceId ? `a|${piece.advanceId}` : ""}
        onPick={(id) => { const [k, v] = id.split("|"); onChange({ advanceId: k === "a" ? v : undefined, refundId: k === "r" ? v : undefined }); }} />}
      {!isLoading && rows.length === 0 && <Warn>맡아 둔 계약금이 없어요. 계약금을 받을 때 안 적었으면 고객 화면의 「맡아 둔 계약금」에서 먼저 적어 주세요.</Warn>}
      {left != null && left < amount && <Warn>남은 계약금({won(left)})보다 많이 돌려줄 수 없어요. 나머지는 다른 종류로 나눠 주세요.</Warn>}
      <Note>고객 화면의 「맡아 둔 계약금」에서 그만큼 줄어요.</Note>
    </div>
  );
}

const NOTE_HELP = {
  owner: "대표님이 가져간 돈은 비용이 아니에요. 세무사가 꼭 물어보니 무엇 때문인지 적어 주세요.", deposit: "보증금은 나중에 돌려받을 돈이라 비용으로 넣지 않아요.", other: "어디에도 안 맞는 돈이에요. 월말 마감 때 이 메모를 보고 다시 확인해요.",
};
function NoteFields({ piece, onChange }: Props) {
  const kind = piece.kind as "owner" | "deposit" | "other";
  return (
    <div className="space-y-2">
      <Label htmlFor="piece-note" className="text-xs font-semibold">{NEEDS_NOTE[kind]} (꼭 적어 주세요)</Label>
      <Input id="piece-note" value={piece.note ?? ""} onChange={(e) => onChange({ note: e.target.value })} maxLength={200} />
      {NOTE_IDEAS[kind] && <div className="flex flex-wrap gap-1.5">{NOTE_IDEAS[kind]!.map((t) => <Chip key={t} on={piece.note === t} onClick={() => onChange({ note: t })}>{t}</Chip>)}</div>}
      <Note>{NOTE_HELP[kind]}</Note>
    </div>
  );
}

function Linked({ text, onOff }: { text: string; onOff: () => void }) {
  return (
    <div className="rounded-xl border border-primary/40 bg-primary/5 p-3 flex items-center gap-2 text-sm">
      <p className="min-w-0 flex-1 break-words">{text}</p><Button type="button" variant="ghost" size="sm" className="h-10 shrink-0" onClick={onOff}>아니에요</Button>
    </div>
  );
}

export function PickList({ label, rows, value, onPick, max = 4 }: { label: string; rows: { id: string; title: string; sub: string }[]; value: string; onPick: (id: string) => void; max?: number }) {
  const [all, setAll] = useState(false);
  const cur = rows.findIndex((r) => r.id === value), list = all || cur >= max ? rows : rows.slice(0, max);
  return (
    <div className="space-y-1.5" role="group" aria-label={label}>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <div className="rounded-xl border divide-y overflow-hidden">
        {list.map((r) => (
          <label key={r.id} className={cn("flex items-center gap-2.5 px-3 py-2.5 text-sm cursor-pointer", value === r.id ? "bg-primary/10" : "hover:bg-muted/50")}>
            <Checkbox checked={value === r.id} onCheckedChange={(c) => onPick(c === true ? r.id : "")} />
            <span className="min-w-0 flex-1"><span className="block font-medium break-words">{r.title}</span>{r.sub && <span className="block text-xs text-muted-foreground tabular-nums break-words">{r.sub}</span>}</span>
          </label>
        ))}
        {list.length < rows.length && <button type="button" className="w-full px-3 py-2.5 text-sm text-primary" onClick={() => setAll(true)}>{rows.length - list.length}개 더 보기</button>}
      </div>
    </div>
  );
}

export function VendorPick({ options, value, onChange }: { options: { vendors: { id: string; name: string; balance: number; holders?: string[] }[] }; value: string; onChange: (id: string) => void }) {
  const [q, setQ] = useState("");
  const cur = options.vendors.find((v) => v.id === value);
  let body: ReactNode;
  if (cur) {
    body = (
      <div className="flex items-center gap-2 rounded-xl border px-3 py-2">
        <span className="min-w-0 flex-1"><span className="block font-semibold break-words">{cur.name}</span><span className="block text-xs text-muted-foreground tabular-nums">미지급 {won(cur.balance)}</span></span>
        <Button type="button" variant="ghost" size="sm" className="h-10" onClick={() => onChange("")}>바꾸기</Button>
      </div>
    );
  } else {
    const key = normalizeParty(q);
    const hits = options.vendors.filter((v) => (key ? normalizeParty(v.name).includes(key) || (v.holders ?? []).some((h) => normalizeParty(h).includes(key)) : Number(v.balance) > 0)).slice(0, 8);
    body = (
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
  return body;
}
