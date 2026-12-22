import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip } from "@/components/bank/BankParts";
import { SearchField, ShowMore } from "@/components/page/PageParts";
import { won } from "@/components/purchases/purchaseData";
import { cashParties, PARTY_LABEL, sumStates, type CashSide, type PartyLine, type PartyState } from "@/lib/taxCash";
import { TAX_TYPE_LABEL, asTaxType } from "@/lib/taxType";
import { cn } from "@/lib/utils";
import { Note, Retry, Tile, Warn } from "./AccParts";
import { CashTaxBadge } from "./CashTaxBadge";
import type { useTaxCash } from "./taxCashData";

const ORDER: PartyState[] = ["none", "short", "over", "match"];
const TONE: Record<PartyState, string> = {
  match: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", short: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  over: "bg-sky-500/15 text-sky-700 dark:text-sky-300", none: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};
const md = (d: string) => d.slice(5).replace("-", ".");

/** 거래처마다 통장에 오간 돈과 세금계산서 합계를 나란히 (매출 = 입금, 매입 = 출금) */
export function TaxCashCompare({ side, from, to, cash, oneCompany }: { side: CashSide; from: string; to: string; cash: ReturnType<typeof useTaxCash>; oneCompany: boolean }) {
  const [state, setState] = useState<PartyState | null>(null);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const [open, setOpen] = useState<string | null>(null);
  const r = cash.data;
  const all = useMemo(() => (r ? cashParties(r, side, from, to) : []), [r, side, from, to]);
  const sums = useMemo(() => sumStates((r?.txs ?? []).filter((t) => t.side === side && t.on >= from && t.on <= to)), [r, side, from, to]);
  if (cash.error) return <Retry busy={cash.isFetching} onRetry={() => void cash.refetch()}>통장과 비교하지 못했어요: {(cash.error as Error).message}</Retry>;
  if (cash.isLoading || !r) return <Skeleton className="h-64 rounded-3xl" />;
  const money = side === "in" ? "입금" : "출금", n = (x: number) => `${x.toLocaleString("ko-KR")}건`;
  const word = q.trim(), num = word.replace(/[,원\s]/g, "");
  const list = all.filter((l) => (state ? l.state === state : l.state !== "match") && (!word || l.name.includes(word) || l.txs.some((t) => t.name?.includes(word)) || (/^\d{3,}$/.test(num) && [...l.txs.map((t) => t.amount), ...l.invoices.map((i) => i.total)].some((x) => String(x).includes(num)))));
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <Tile label={`계산서 있는 ${money}`} value={won(sums.ok.total)} sub={n(sums.ok.n)} valueTone="text-emerald-700 dark:text-emerald-300" />
        <Tile label="금액이 다른 것" value={won(sums.diff.total)} sub={`${n(sums.diff.n)} · 나눠 낸 돈일 수 있어요`} />
        <Tile label={`계산서 없는 ${money}`} value={won(sums.none.total)} sub={n(sums.none.n)} valueTone={sums.none.n ? "text-rose-700 dark:text-rose-300" : undefined} />
        <Tile label="계산서 필요 없는 것" value={won(sums.skip.total)} sub={`${n(sums.skip.n)} · 세금·대출·카드·직원`} />
      </div>
      {oneCompany && <Warn>통장 비교는 늘 전체 통합이에요. 본점 통장으로 받고 지점에서 끊은 계산서도 같이 봐요.</Warn>}
      <SearchField value={q} onChange={(v) => { setQ(v); setLimit(100); }} placeholder="이름·금액" />
      <div className="flex flex-wrap gap-1.5">
        <Chip on={!state} onClick={() => { setState(null); setLimit(100); }}>확인할 것 {all.filter((l) => l.state !== "match").length}</Chip>
        {ORDER.map((s) => <Chip key={s} on={state === s} onClick={() => { setState(s); setLimit(100); }}>{PARTY_LABEL[side][s]} {all.filter((l) => l.state === s).length}</Chip>)}
      </div>
      <ul className="rounded-3xl border bg-card divide-y overflow-hidden">
        {list.slice(0, limit).map((l) => <PartyRow key={l.key} line={l} side={side} open={open === l.key} onToggle={() => setOpen(open === l.key ? null : l.key)} />)}
        {!list.length && <li className="px-4 py-10 text-center text-sm text-muted-foreground">맞는 거래처가 없어요</li>}
      </ul>
      <ShowMore shown={Math.min(limit, list.length)} total={list.length} onMore={() => setLimit((x) => x + 100)} />
      <Note>이름·대표자·거래 원장의 입금 기록으로 같은 상대를 찾고, 넉 달 안의 같은 금액이나 몇 건을 더한 금액이 맞으면 「계산서 있음」으로 봐요. {side === "in" ? "현금·카드로 받았거나 융자금처럼 얀마로 바로 간 돈은 통장에 없어서 「입금 적음」으로 나와요." : "현금·카드·어음으로 낸 것은 통장에 없어서 「출금 적음」으로 나와요."}</Note>
    </div>
  );
}

function PartyRow({ line: l, side, open, onToggle }: { line: PartyLine; side: CashSide; open: boolean; onToggle: () => void }) {
  const money = side === "in" ? "입금" : "출금";
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={onToggle} className="w-full px-4 py-3 text-left hover:bg-muted/50 space-y-1">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 font-semibold break-words">{l.name}</span>
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE[l.state])}>{l.txs.length ? PARTY_LABEL[side][l.state] : `통장 ${money} 없음`}</span>
        </span>
        <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
          <span className="min-w-0">통장 {won(l.cash)} · 계산서 {won(l.invoiced)}{l.diff ? <b className="block text-foreground">차이 {won(Math.abs(l.diff))}</b> : null}</span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      {open && (
        <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2 text-xs tabular-nums">
          <div className="space-y-1"><p className="font-semibold">통장 {money} {l.txs.length}건</p>
            {l.txs.map((t) => <div key={t.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t py-1.5"><span>{md(t.on)}</span><span className="min-w-0 break-words text-muted-foreground">{t.name}</span><span className="ml-auto font-medium">{won(t.amount)}</span><CashTaxBadge tx={t} /></div>)}
            {!l.txs.length && <p className="border-t py-1.5 text-muted-foreground">이 기간에 없어요</p>}</div>
          <div className="space-y-1"><p className="font-semibold">{side === "in" ? "발급한" : "받은"} 계산서 {l.invoices.length}건</p>
            {l.invoices.map((i) => <div key={i.id} className="flex flex-wrap items-center gap-x-2 border-t py-1.5"><span>{md(i.on)}</span><span className="min-w-0 break-words text-muted-foreground">{TAX_TYPE_LABEL[asTaxType(i.type)]}{i.name !== l.name ? ` · ${i.name}` : ""}</span><span className="ml-auto font-medium">{won(i.total)}</span></div>)}
            {!l.invoices.length && <p className="border-t py-1.5 text-muted-foreground">이 기간에 없어요</p>}</div>
          {l.customer_id && <Link to={`/customers/${l.customer_id}`} className="text-primary underline-offset-2 hover:underline">고객 화면 보기</Link>}
        </div>
      )}
    </li>
  );
}
