import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip } from "@/components/bank/BankParts";
import { SearchField, ShowMore } from "@/components/page/PageParts";
import { won } from "@/components/purchases/purchaseData";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { candReason, hintKey, LEVEL_LABEL, pickRows, type CustomerHint, type HintLevel } from "@/lib/taxCustomers";
import { Note, Retry } from "./AccParts";
import { invalidateTax, taxRpc, useCustomerHints } from "./taxInvoiceData";

const LEVELS: HintLevel[] = ["sure", "likely", "check", "none"];

/** 매출 계산서 상대를 우리 고객과 맞춘다. 이름이 맞고 원장·입금으로도 확인되면 한꺼번에, 나머지는 까닭을 보고 하나씩 */
export function TaxCustomerMatch({ from, to, canManage }: { from: string; to: string; canManage: boolean }) {
  const qc = useQueryClient();
  const { data = [], isLoading, error, isFetching, refetch } = useCustomerHints(from, to);
  const [level, setLevel] = useState<HintLevel | null>(null);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(50);
  const [picking, setPicking] = useState<CustomerHint | null>(null);
  const save = useMutation({
    mutationFn: ({ hints, customer }: { hints: CustomerHint[]; customer?: { id: string; name: string } }) => taxRpc<number>("set_tax_invoice_customers", { p_rows: pickRows(hints, (h) => customer?.id ?? h.pick) }),
    onSuccess: (n, v) => { invalidateTax(qc); toast.success(v.customer ? `${v.customer.name} 고객으로 정했어요 (계산서 ${n}건)` : `계산서 ${n}건의 고객을 정했어요`); },
    onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
  });
  const by = useMemo(() => new Map(LEVELS.map((l) => [l, data.filter((h) => h.level === l)])), [data]);
  if (error) return <Retry busy={isFetching} onRetry={() => void refetch()}>고객 추천을 불러오지 못했어요: {(error as Error).message}</Retry>;
  if (isLoading) return <Skeleton className="h-48 rounded-3xl" />;
  if (!data.length) return <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">이 기간의 매출 계산서는 고객이 모두 정해져 있어요.</p>;

  const sure = by.get("sure")!, shown = level && by.get(level)!.length ? level : LEVELS.find((l) => by.get(l)!.length)!; // 다 끝낸 단계면 다음 단계로
  const word = q.trim(), list = by.get(shown)!.filter((h) => !word || [h.name, h.ceo, ...h.cands.map((c) => c.name)].some((x) => x?.includes(word)));
  return (
    <div className="space-y-3">
      {canManage && sure.length > 0 && (
        <Button className="w-full h-12 rounded-xl gap-1.5" disabled={save.isPending} onClick={() => save.mutate({ hints: sure })}>
          <CheckCheck className="h-4 w-4" />확실한 {sure.length.toLocaleString("ko-KR")}곳 한꺼번에 확인 (계산서 {sure.reduce((s, h) => s + h.n, 0).toLocaleString("ko-KR")}건)
        </Button>
      )}
      <div className="flex flex-wrap gap-1.5">{LEVELS.map((l) => <Chip key={l} on={shown === l} disabled={!by.get(l)!.length} onClick={() => { setLevel(l); setLimit(50); }}>{LEVEL_LABEL[l]} {by.get(l)!.length}</Chip>)}</div>
      <SearchField value={q} onChange={(v) => { setQ(v); setLimit(50); }} placeholder="계산서 상호·고객 이름" />
      <ul className="rounded-3xl border bg-card divide-y overflow-hidden">
        {list.slice(0, limit).map((h) => (
          <li key={hintKey(h)} className="px-4 py-3 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="min-w-0 font-semibold break-words">{h.name}</span>
              <span className="ml-auto shrink-0 font-bold tabular-nums">{won(h.total)}</span>
            </div>
            <p className="text-xs text-muted-foreground tabular-nums break-words">
              {[h.ceo && h.ceo !== h.name ? `대표 ${h.ceo}` : null, `계산서 ${h.n}건`, h.invoices.slice(0, 3).map((i) => i.on.slice(5).replace("-", ".")).join(", ") + (h.n > 3 ? " …" : "")].filter(Boolean).join(" · ")}
            </p>
            {h.cands.slice(0, h.pick ? 1 : 4).map((c) => (
              <div key={c.id} className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2">
                <span className="min-w-0 flex-1"><span className="block text-sm font-medium break-words">{c.name}</span><span className="block text-xs text-muted-foreground break-words">{candReason(c)}{c.address && !h.pick ? ` · ${c.address}` : ""}</span></span>
                {canManage && <Button size="sm" className="h-10 shrink-0 rounded-xl" aria-label={`${h.name} 계산서를 ${c.name} 고객으로 정하기`} disabled={save.isPending} onClick={() => save.mutate({ hints: [h], customer: c })}>맞아요</Button>}
              </div>
            ))}
            {canManage && <Button variant="ghost" size="sm" className="h-10 rounded-xl gap-1.5 text-muted-foreground" disabled={save.isPending} onClick={() => setPicking(h)}><UserRound className="h-4 w-4" />{h.cands.length ? "다른 고객 고르기" : "고객 고르기"}</Button>}
          </li>
        ))}
        {!list.length && <li className="px-4 py-10 text-center text-sm text-muted-foreground">맞는 계산서가 없어요</li>}
      </ul>
      <ShowMore shown={Math.min(limit, list.length)} total={list.length} onMore={() => setLimit((n) => n + 50)} />
      <Note>고객은 거래 원장·통장과 비교할 때만 써요. 원장이나 미수금은 바뀌지 않고, 「목록」에서 계산서를 눌러 고치거나 지울 수 있어요.</Note>
      <CustomerPickerDialog open={!!picking} onOpenChange={(o) => { if (!o) setPicking(null); }} onPick={(c) => { if (picking) save.mutate({ hints: [picking], customer: { id: c.id, name: c.name } }); setPicking(null); }} />
    </div>
  );
}
