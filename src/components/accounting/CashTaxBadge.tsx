import { FileCheck2, FileQuestion, FileX2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { won } from "@/components/purchases/purchaseData";
import { CASH_LABEL, type CashState, type CashTx } from "@/lib/taxCash";
import { cn } from "@/lib/utils";

const TONE: Record<Exclude<CashState, "skip">, string> = {
  ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  diff: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  none: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
};
const ICON = { ok: FileCheck2, diff: FileQuestion, none: FileX2 };

/** 통장 거래 한 줄에 붙는 계산서 표시. 세금·대출·카드처럼 계산서가 필요 없는 거래에는 붙이지 않는다 */
export function CashTaxBadge({ tx }: { tx: CashTx | undefined }) {
  if (!tx || tx.state === "skip") return null;
  const Icon = ICON[tx.state];
  return <Badge variant="outline" className={cn("text-xs gap-1", TONE[tx.state])}><Icon className="h-3 w-3" />{CASH_LABEL[tx.state]}</Badge>;
}

/** 거래 상세에서: 어떤 계산서와 맞는지, 왜 없는지 */
export function CashTaxDetail({ tx }: { tx: CashTx | undefined }) {
  if (!tx) return null;
  const word = tx.side === "in" ? "발급한" : "받은";
  return (
    <div className="rounded-xl border p-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">세금계산서</span>{tx.state === "skip" ? <span className="text-xs text-muted-foreground">필요 없음 · {tx.why}</span> : <CashTaxBadge tx={tx} />}</div>
      {tx.state === "none" && <p className="text-xs text-muted-foreground">{tx.how === "none" ? `이 이름으로 ${word} 계산서를 찾지 못했어요. 다른 이름으로 끊었을 수 있어요.` : `이 상대에게 ${word} 계산서는 다른 거래와 이미 맞아서 이 돈에 맞는 계산서가 없어요.`}</p>}
      {tx.state === "diff" && <p className="text-xs text-muted-foreground">{word} 계산서는 있는데 금액이 달라요. 외상을 나눠 낸 돈이거나 일부만 끊은 계산서일 수 있어요.</p>}
      {tx.invoices.length > 0 && (
        <ul className="divide-y rounded-lg border text-xs">
          {tx.invoices.slice(0, 8).map((i) => <li key={i.id} className="flex justify-between gap-3 px-2.5 py-1.5 tabular-nums"><span className="min-w-0 break-words">{i.on.slice(5).replace("-", ".")} · {i.name} · {i.type}</span><span className="shrink-0 font-medium">{won(i.total)}</span></li>)}
          {tx.invoices.length > 8 && <li className="px-2.5 py-1.5 text-muted-foreground">그 밖에 {tx.invoices.length - 8}건</li>}
        </ul>
      )}
      {tx.many && <p className="text-xs text-amber-700 dark:text-amber-300">같은 이름의 상대가 여럿이라 금액이 맞는 쪽으로 골랐어요. 한 번 확인해 주세요.</p>}
      {tx.how === "ledger" && <p className="text-xs text-muted-foreground">통장에 찍힌 이름은 다르지만, 거래 원장에 같은 금액 입금이 적힌 고객으로 찾았어요.</p>}
    </div>
  );
}
