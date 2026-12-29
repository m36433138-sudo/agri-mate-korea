import { useState } from "react";
import { ChevronDown, CreditCard, FileText, Image as ImageIcon, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MoreMenu } from "@/components/page/MoreMenu";
import { bundleText, categoryChoices, isBuying, type Expense, type ExpenseGroup, type ReceiptBundle } from "@/lib/expenses";
import { countsInPurchase, deductText, proofNote, proofView } from "@/lib/expenseProof";
import { cn } from "@/lib/utils";
import { cardLabel, type CompanyCard } from "./Cards";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
type Acts = {
  cards: CompanyCard[]; canManage: boolean; byPerson: boolean;
  onReceipt: (path: string) => void; onPay: (rows: Expense[]) => void; onProof: (rows: Expense[]) => void; onCategory: (id: string, category: string) => void; onRemove: (rows: Expense[]) => void;
};

/** 지출 목록: 영수증 한 장이 한 줄. 누르면 품목이 펼쳐진다 */
export function ReceiptList({ groups, ...acts }: { groups: ExpenseGroup[] } & Acts) {
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.label}>
          <h2 className="mb-1.5 flex items-baseline justify-between gap-2 px-1 text-sm"><span className="font-semibold">{g.label}</span><span className="tabular-nums text-muted-foreground">{g.items.length}건 · <b className="text-foreground">{won(g.total)}</b></span></h2>
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card">{g.items.map((b) => <Bundle key={b.key} b={b} {...acts} />)}</ul>
        </section>
      ))}
    </div>
  );
}

function Bundle({ b, cards, canManage, byPerson, onReceipt, onPay, onProof, onCategory, onRemove }: { b: ReceiptBundle } & Acts) {
  const [open, setOpen] = useState(false);
  const text = bundleText(b), card = cardLabel(cards.find((c) => c.id === b.cardId));
  const who = [byPerson ? `${Number(b.date.slice(5, 7))}.${b.date.slice(8, 10)}` : b.usedBy, card || b.method].filter(Boolean).join(" · ");
  const buying = b.rows.every(isBuying), many = b.rows.length > 1;
  return (
    <li>
      <div className="flex items-center gap-1 pr-2 hover:bg-muted/25">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold">{b.vendor ?? text}</span>
            <span className="block truncate text-[13px] text-muted-foreground">{b.vendor ? text : "쓴 곳 안 적음"}</span>
            {who && <span className="block truncate text-xs text-muted-foreground">{who}</span>}
          </span>
          <span className="shrink-0 text-[15px] font-bold tabular-nums">{buying && b.total === 0 ? <span className="text-sm font-medium text-muted-foreground">가격 아직</span> : won(b.total)}</span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
        </button>
        {b.path && <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" onClick={() => onReceipt(b.path!)} aria-label="원본 보기" title="원본 보기">
          {b.path.endsWith(".pdf") ? <FileText className="h-4 w-4 text-muted-foreground" /> : <ImageIcon className="h-4 w-4 text-muted-foreground" />}
        </Button>}
      </div>
      <div className="px-4 empty:hidden [&>*]:-mt-1 [&>*]:mb-2.5"><ProofLine rows={b.rows} quiet={!open} onOpen={canManage ? onProof : undefined} /></div>
      {open && (
        <div className="border-t bg-muted/20 px-4 py-2">
          <ul className="divide-y">
            {b.rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-sm">
                <span className="min-w-[8rem] flex-1 [overflow-wrap:anywhere]">{r.description}{r.quantity ? <span className="text-xs text-muted-foreground"> ×{r.quantity}</span> : null}</span>
                <span className="font-medium tabular-nums">{won(Number(r.amount))}</span>
                <span className="flex w-full items-center justify-end gap-1 sm:w-auto">
                  {canManage && !isBuying(r) ? <>
                    <Select value={r.category} onValueChange={(v) => onCategory(r.id, v)}>
                      <SelectTrigger className="h-9 w-32 text-xs" aria-label={`${r.description} 분류 바꾸기`}><SelectValue /></SelectTrigger>
                      <SelectContent>{categoryChoices(r.category).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                    </Select>
                    {many && <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`${r.description} 지우기`} onClick={() => onRemove([r])}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>}
                  </> : <span className="text-xs text-muted-foreground">{r.category}</span>}
                </span>
              </li>
            ))}
          </ul>
          {canManage && !buying && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-2">
              <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-card" onClick={() => onPay(b.rows)}><CreditCard className="h-4 w-4" /> 쓴 곳 · 카드 · 쓴 사람</Button>
              <MoreMenu className="ml-auto h-9 w-9" actions={[{ label: many ? "영수증 전체 지우기" : "지우기", icon: Trash2, onSelect: () => onRemove(b.rows) }]} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** 영수증 아래 한 줄: 증빙과 공제. 챙길 것이 있는 줄만 모아 묻고, 눌러서 한꺼번에 고친다 (매입 전표 줄은 매입에서 세므로 안 보인다) */
function ProofLine({ rows, quiet, onOpen }: { rows: Expense[]; /** 접혀 있을 때는 챙길 것이 있을 때만 */ quiet?: boolean; onOpen?: (rows: Expense[]) => void }) {
  const mine = rows.filter((r) => !countsInPurchase(r.category) && !isBuying(r));
  if (!mine.length) return null;
  const noted = mine.map((r) => ({ r, note: proofNote(r) })), rank = { warn: 0, ask: 1, mute: 2 };
  const top = noted.filter((x) => x.note).sort((a, b) => rank[a.note!.tone] - rank[b.note!.tone])[0], note = top?.note;
  const target = note ? noted.filter((x) => x.note?.text === note.text).map((x) => x.r) : mine;
  const v = proofView(mine[0]), text = note ? note.text + (target.length < mine.length ? ` · ${target.length}가지` : "") : [v.proof, deductText(mine[0])].filter(Boolean).join(" · ");
  if ((!onOpen && !text) || (quiet && (!note || note.tone === "mute"))) return null;
  const cls = cn("block text-left text-xs leading-snug", note?.tone === "warn" ? "font-semibold text-destructive" : note?.tone === "ask" ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground");
  return onOpen ? <button type="button" className={cn(cls, "min-h-7 underline-offset-2 hover:underline")} onClick={() => onOpen(target)} title="증빙과 부가세 고치기">{text || "증빙 고르기"}</button> : <span className={cls}>{text}</span>;
}
