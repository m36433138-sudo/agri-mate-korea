import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Link2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Chip } from "@/components/bank/BankParts";
import { SearchField, Segmented } from "@/components/page/PageParts";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { useAllPurchases, won } from "@/components/purchases/purchaseData";
import { EXPENSE_CATEGORIES } from "@/lib/expenses";
import { fmtBizNo } from "@/lib/hometaxExcel";
import { leftOf, purchaseLeft, STATUS_LABEL, suggestCategory, suggestPurchases, type TaxInvoice } from "@/lib/taxReconcile";
import { TAX_TYPE_LABEL } from "@/lib/taxType";
import { cn } from "@/lib/utils";
import { Note, Warn } from "./AccParts";
import { useCloseState } from "./closeData";
import { invalidateTax, TaxError, taxRpc, usePurchaseLinks, useSameExpenses } from "./taxInvoiceData";

const PAY = ["계좌이체", "카드", "현금", "기타"];
const REASONS = ["개인 용도", "잘못 발급된 계산서", "다른 곳에서 처리함"];
type Mode = "purchase" | "expense" | "ignore";

/** 세금계산서 한 장: 매입과 연결 · 지출로 등록 · 제외 (매출은 고객 정하기). 추천은 고르기만 하고 버튼을 눌러야 저장된다 */
export function TaxInvoiceDialog({ invoice, companyName, canManage, onClose }: { invoice: TaxInvoice; companyName: string; canManage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const purchase = invoice.direction === "purchase";
  const left = leftOf(invoice);
  const { data: close } = useCloseState();
  const closed = !!close?.closed_through && invoice.write_date <= close.closed_through && invoice.write_date >= close.switch_date;
  const canEdit = canManage && !closed;
  const [mode, setMode] = useState<Mode>("purchase");
  const [custOpen, setCustOpen] = useState(false);

  const run = useMutation({
    mutationFn: ({ rpc, args }: { rpc: string; args: Record<string, unknown>; done: string }) => taxRpc(rpc, args),
    onSuccess: (_r, v) => { invalidateTax(qc); toast.success(v.done); onClose(); },
    onError: (e: Error) => { if (!["tax_party_mismatch", "tax_duplicate"].includes((e as TaxError).hint ?? "")) toast.error("저장하지 못했어요", { description: e.message }); },
  });
  const ask = run.error instanceof TaxError && ["tax_party_mismatch", "tax_duplicate"].includes(run.error.hint ?? "") ? run.error : null;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-xl max-h-[92dvh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left min-w-0">
          <DialogTitle className="break-words pr-6">{invoice.counterparty_name}</DialogTitle>
          <DialogDescription className="break-words">{purchase ? "받은" : "끊은"} {invoice.doc_kind} · {companyName}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 min-w-0">
          <dl className="rounded-2xl bg-muted/50 px-3 py-2.5 text-sm space-y-1">
            <Line k="합계"><b className={cn("text-base", invoice.total_amount < 0 && "text-sky-700 dark:text-sky-300")}>{won(invoice.total_amount)}</b></Line>
            <Line k={TAX_TYPE_LABEL[invoice.tax_type]}>공급가 {won(invoice.supply_amount)} · 세액 {won(invoice.vat_amount)}</Line>
            <Line k="작성일">{invoice.write_date}{invoice.purpose_type ? ` · ${invoice.purpose_type}` : ""}{invoice.is_modified ? " · 수정세금계산서" : ""}</Line>
            <Line k="등록번호">{invoice.counterparty_id_type === "biz_no" ? fmtBizNo(invoice.counterparty_biz_no) : invoice.counterparty_biz_no ?? "없음"}</Line>
            {invoice.tax_invoice_items.length > 0 && <Line k="품목">{invoice.tax_invoice_items.map((i) => i.name).filter(Boolean).join(", ") || "-"}</Line>}
            {invoice.raw_summary?.비고 && <Line k="비고">{invoice.raw_summary.비고}</Line>}
            <Line k="상태">{STATUS_LABEL[invoice.direction][invoice.reconcile_status]}{invoice.ignore_reason ? ` (${invoice.ignore_reason})` : ""}</Line>
          </dl>
          {closed && <Warn>{close!.closed_through}까지 마감해서 이 계산서의 연결은 바꿀 수 없어요. 관리자가 「월마감」에서 다시 열면 돼요.</Warn>}

          {invoice.tax_invoice_links.length > 0 && <Links invoice={invoice} canEdit={canEdit} busy={run.isPending}
            onUnlink={(id, made) => run.mutate({ rpc: "unlink_tax_invoice_link", args: { p_link: id }, done: made ? "연결을 풀고 만든 지출도 지웠어요" : "연결을 풀었어요" })} />}

          {canEdit && invoice.reconcile_status === "ignored" && (
            <Button variant="outline" className="w-full h-11 rounded-xl" disabled={run.isPending} onClick={() => run.mutate({ rpc: "unignore_tax_invoice", args: { p_invoice: invoice.id }, done: "다시 대사할 목록에 넣었어요" })}>제외 취소</Button>
          )}

          {canEdit && !purchase && invoice.reconcile_status !== "ignored" && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <Button className="h-11 rounded-xl" disabled={run.isPending} onClick={() => setCustOpen(true)}>{invoice.customer_id ? "고객 바꾸기" : "고객 고르기"}</Button>
                <Button variant="outline" className="h-11 rounded-xl" disabled={run.isPending} onClick={() => setMode(mode === "ignore" ? "purchase" : "ignore")}>제외</Button>
              </div>
              {mode === "ignore" && <IgnoreForm busy={run.isPending} onSave={(p_reason) => run.mutate({ rpc: "ignore_tax_invoice", args: { p_invoice: invoice.id, p_reason }, done: "제외했어요" })} />}
              <Note>고객은 거래 원장 매출과 비교할 때만 써요. 원장이나 미수금은 바뀌지 않아요.</Note>
              <CustomerPickerDialog open={custOpen} onOpenChange={setCustOpen} onPick={(c) => { setCustOpen(false); run.mutate({ rpc: "set_tax_invoice_customer", args: { p_invoice: invoice.id, p_customer: c.id }, done: `${c.name} 고객 계산서로 정했어요` }); }} />
            </div>
          )}

          {canEdit && purchase && invoice.reconcile_status !== "ignored" && left !== 0 && (
            <div className="space-y-3">
              <Segmented<Mode> label="정리 방법" value={mode} onChange={(m) => { setMode(m); run.reset(); }}
                options={[{ value: "purchase", label: "매입과 연결" }, { value: "expense", label: "지출로 등록" }, { value: "ignore", label: "제외" }]} />
              {mode === "purchase" && <PurchaseForm invoice={invoice} left={left} busy={run.isPending} ask={ask?.message ?? null}
                onSave={(ids, force) => run.mutate({ rpc: "link_tax_invoice_to_purchases", args: { p_invoice: invoice.id, p_purchases: ids, p_force: force }, done: `매입 ${ids.length}건과 연결했어요` })} />}
              {mode === "expense" && (invoice.tax_invoice_links.length ? <Warn>이미 매입이나 지출과 이어져 있어서 새 지출로 넣을 수 없어요. 연결을 풀거나 남은 금액도 매입과 이어 주세요.</Warn>
                : <ExpenseForm invoice={invoice} busy={run.isPending} ask={ask?.message ?? null}
                    onLink={(id) => run.mutate({ rpc: "link_tax_invoice_to_expense", args: { p_invoice: invoice.id, p_expense: id }, done: "이미 있던 지출과 연결했어요" })}
                    onSave={(p) => run.mutate({ rpc: "create_expense_from_tax_invoice", args: { p: { invoice_id: invoice.id, ...p } }, done: "지출로 등록했어요" })} />)}
              {mode === "ignore" && (invoice.tax_invoice_links.length ? <Warn>이어진 기록이 있어요. 연결을 먼저 풀어 주세요.</Warn>
                : <IgnoreForm busy={run.isPending} onSave={(p_reason) => run.mutate({ rpc: "ignore_tax_invoice", args: { p_invoice: invoice.id, p_reason }, done: "제외했어요" })} />)}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Line({ k, children }: { k: string; children: ReactNode }) {
  return <div className="flex gap-3"><dt className="w-14 shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 break-words tabular-nums">{children}</dd></div>;
}

function Links({ invoice, canEdit, busy, onUnlink }: { invoice: TaxInvoice; canEdit: boolean; busy: boolean; onUnlink: (id: string, made: boolean) => void }) {
  const { data: purchases = [] } = useAllPurchases(invoice.tax_invoice_links.some((l) => l.target_type === "purchase"));
  const [sure, setSure] = useState<string | null>(null);
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold">이어진 기록</p>
      <ul className="rounded-2xl border divide-y text-sm">
        {invoice.tax_invoice_links.map((l) => {
          const p = purchases.find((x) => x.id === l.target_id);
          return (
            <li key={l.id} className="px-3 py-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0"><span className="block break-words">{l.target_type === "purchase" ? `매입 · ${p?.vendor_name ?? "거래처"}` : l.created_expense ? "여기서 등록한 지출" : "지출"}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">{p ? `${p.purchase_date} · ` : ""}{won(l.allocated_amount)}</span></span>
                {canEdit && <Button size="sm" variant="ghost" className="shrink-0 h-10 gap-1" disabled={busy} onClick={() => (l.created_expense && sure !== l.id ? setSure(l.id) : onUnlink(l.id, l.created_expense))}><Unlink className="h-4 w-4" />{sure === l.id ? "지출도 지우고 풀기" : "풀기"}</Button>}
              </div>
              {sure === l.id && <Warn>연결을 풀면 여기서 만든 지출도 지워져요.</Warn>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** DB가 다시 물은 것(사업자번호가 다름 · 같은 기록이 있음)에 직원이 확인했다고 표시해야 보낼 수 있다 */
function Confirm({ message, checked, onChange, label }: { message: string; checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <div className="space-y-2"><Warn>{message}</Warn><label className="flex items-center gap-2 text-sm min-h-9"><Checkbox checked={checked} onCheckedChange={(v) => onChange(!!v)} />{label}</label></div>;
}

function PurchaseForm({ invoice, left, busy, ask, onSave }: { invoice: TaxInvoice; left: number; busy: boolean; ask: string | null; onSave: (ids: string[], force: boolean) => void }) {
  const { data: purchases = [], isLoading, error } = useAllPurchases();
  const { data: links = [] } = usePurchaseLinks(true);
  const [ids, setIds] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [force, setForce] = useState(false);
  const leftFor = useMemo(() => purchaseLeft([{ tax_invoice_links: links }]), [links]);
  const suggestions = useMemo(() => suggestPurchases(invoice, purchases, leftFor), [invoice, purchases, leftFor]);
  const byId = useMemo(() => new Map(purchases.map((p) => [p.id, p])), [purchases]);
  const word = q.trim().toLowerCase().replace(/,/g, "");
  const list = useMemo(() => purchases.filter((p) => Math.sign(leftFor(p)) === Math.sign(left)
    && (word ? [p.vendor_name, p.purchase_date, String(p.total_amount), p.doc_number ?? ""].some((x) => x.toLowerCase().includes(word)) : Math.abs(Date.parse(p.purchase_date) - Date.parse(invoice.write_date)) <= 31 * 86400_000))
    .slice(0, 30), [purchases, leftFor, left, word, invoice.write_date]);
  const sum = ids.reduce((s, id) => s + (byId.get(id) ? leftFor(byId.get(id)!) : 0), 0);
  const pick = (next: string[]) => { setIds(next); setForce(false); };
  if (error) return <Warn>매입을 불러오지 못했어요: {(error as Error).message}</Warn>;
  if (isLoading) return <p className="text-sm text-muted-foreground">매입을 찾는 중...</p>;
  return (
    <div className="space-y-3">
      {suggestions.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold">추천</p>
          {suggestions.map((s) => {
            const on = s.ids.length === ids.length && s.ids.every((i) => ids.includes(i));
            const p = byId.get(s.ids[0]);
            return (
              <button key={s.ids.join()} type="button" aria-pressed={on} onClick={() => pick(on ? [] : s.ids)} className={cn("w-full rounded-2xl border px-3 py-2.5 text-left text-sm", on ? "border-primary bg-primary/10" : "hover:bg-muted/50")}>
                <span className="flex justify-between gap-3"><span className="min-w-0 break-words font-medium">{p?.vendor_name}{s.ids.length > 1 ? ` 외 ${s.ids.length - 1}건` : ""}</span><span className="shrink-0 tabular-nums font-semibold">{won(s.total)}</span></span>
                <span className="block text-xs text-muted-foreground">{s.ids.length === 1 ? `${p?.purchase_date} · ` : ""}{s.reason}</span>
              </button>
            );
          })}
        </div>
      ) : <Note>딱 맞는 매입을 찾지 못했어요. 아래에서 직접 고르거나, 매입이 아닌 경비면 「지출로 등록」을 눌러 주세요.</Note>}
      <SearchField value={q} onChange={setQ} placeholder="거래처·날짜·금액으로 찾기" />
      <ul className="rounded-2xl border divide-y text-sm max-h-64 overflow-y-auto">
        {list.map((p) => (
          <li key={p.id}><label className="flex items-center gap-3 px-3 py-2 min-h-12 cursor-pointer">
            <Checkbox checked={ids.includes(p.id)} onCheckedChange={(v) => pick(v ? [...ids, p.id] : ids.filter((i) => i !== p.id))} />
            <span className="min-w-0 flex-1"><span className="block truncate">{p.vendor_name}{p.is_return ? " (반품)" : ""}</span><span className="block text-xs text-muted-foreground tabular-nums">{p.purchase_date}{p.tax_invoice ? " · 계산서 받음 표시됨" : ""}</span></span>
            <span className="shrink-0 tabular-nums">{won(leftFor(p))}</span>
          </label></li>
        ))}
        {!list.length && <li className="px-3 py-5 text-center text-muted-foreground">{word ? "찾는 매입이 없어요" : "한 달 안의 매입이 없어요"}</li>}
      </ul>
      {ids.length > 0 && <p className="text-sm tabular-nums">고른 매입 {won(sum)} / 계산서 {won(left)}{sum === left ? <span className="text-green-700 dark:text-green-400"> · 딱 맞아요</span> : <span className="text-amber-700 dark:text-amber-300"> · {won(Math.abs(sum - left))} 달라요</span>}</p>}
      {ask && <Confirm message={ask} checked={force} onChange={setForce} label="확인했어요. 같은 거래가 맞아요" />}
      <Button className="w-full h-11 rounded-xl gap-1.5" disabled={!ids.length || busy || (!!ask && !force)} onClick={() => onSave(ids, force)}><Link2 className="h-4 w-4" />{ids.length ? `매입 ${ids.length}건과 연결` : "연결할 매입을 골라 주세요"}</Button>
    </div>
  );
}

function ExpenseForm({ invoice, busy, ask, onSave, onLink }: { invoice: TaxInvoice; busy: boolean; ask: string | null; onSave: (p: Record<string, unknown>) => void; onLink: (id: string) => void }) {
  const items = invoice.tax_invoice_items.map((i) => i.name).filter(Boolean).join(", ");
  const [category, setCategory] = useState<string | null>(() => suggestCategory(invoice.counterparty_name, items));
  const [pay, setPay] = useState<string>("계좌이체");
  const [description, setDescription] = useState(items || invoice.counterparty_name);
  const [branch, setBranch] = useState<string | null>(null);
  const [force, setForce] = useState(false);
  const { data: purchases = [] } = useAllPurchases();
  const { data: same = [] } = useSameExpenses(invoice.write_date, invoice.total_amount, true);
  const owned = useMemo(() => new Set(purchases.map((p) => p.expense_group).filter(Boolean)), [purchases]);
  const free = same.filter((e) => !e.receipt_group || !owned.has(e.receipt_group));
  return (
    <div className="space-y-3">
      {free.length > 0 && (
        <div className="space-y-1.5">
          <Warn>금액이 같은 지출이 이미 있어요. 같은 거래면 새로 등록하지 말고 연결해 주세요.</Warn>
          {free.map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-sm">
              <span className="min-w-0"><span className="block truncate">{e.vendor || e.description || "지출"}</span><span className="block text-xs text-muted-foreground">{e.expense_date} · {e.category}</span></span>
              <Button size="sm" variant="outline" className="shrink-0 h-10" disabled={busy} onClick={() => onLink(e.id)}>이 지출과 연결</Button>
            </div>
          ))}
        </div>
      )}
      <div className="space-y-1.5"><Label>분류</Label><div className="flex flex-wrap gap-1.5">{EXPENSE_CATEGORIES.map((c) => <Chip key={c} on={category === c} onClick={() => setCategory(c)}>{c}</Chip>)}</div></div>
      <div className="space-y-1.5"><Label>결제</Label><div className="flex flex-wrap gap-1.5">{PAY.map((c) => <Chip key={c} on={pay === c} onClick={() => setPay(c)}>{c}</Chip>)}</div></div>
      <div className="space-y-1.5"><Label>지점</Label><div className="flex gap-1.5">{["장흥", "강진"].map((b) => <Chip key={b} on={branch === b} onClick={() => setBranch(branch === b ? null : b)}>{b}</Chip>)}</div></div>
      <div className="space-y-1.5"><Label htmlFor="tax-exp-desc">내용</Label><Input id="tax-exp-desc" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} className="h-11" /></div>
      <Note>{invoice.write_date} 지출 {won(invoice.total_amount)} (부가세 {won(invoice.vat_amount)}) 한 줄이 생겨요. 부품·기계를 산 것이면 매입관리에 먼저 등록하고 「매입과 연결」을 눌러 주세요.</Note>
      {ask && <Confirm message={ask} checked={force} onChange={setForce} label="확인했어요. 다른 거래예요" />}
      <Button className="w-full h-11 rounded-xl gap-1.5" disabled={!category || busy || (!!ask && !force)} onClick={() => onSave({ category, payment_method: pay, branch, description, force })}><Check className="h-4 w-4" />{category ? "지출로 등록" : "분류를 골라 주세요"}</Button>
    </div>
  );
}

function IgnoreForm({ busy, onSave }: { busy: boolean; onSave: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">{REASONS.map((r) => <Chip key={r} on={reason === r} onClick={() => setReason(r)}>{r}</Chip>)}</div>
      <Input aria-label="제외하는 이유" placeholder="이유를 적어 주세요" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} className="h-11" />
      <Button variant="outline" className="w-full h-11 rounded-xl" disabled={busy || reason.trim().length < 2} onClick={() => onSave(reason.trim())}>대사에서 제외하기</Button>
    </div>
  );
}
