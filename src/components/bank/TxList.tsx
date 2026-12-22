import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchField, ShowMore } from "@/components/page/PageParts";
import { kstToday, won } from "@/components/purchases/purchaseData";
import { MATCH_LABEL, matchLabel, normalizeParty, type BankAccountRow, type BankTxRow } from "@/lib/bankReconcile";
import { cn } from "@/lib/utils";
import { bankRpc, fmtTxTime, invalidateBank, useMonthTransactions, useTxAllocations } from "./bankData";
import { Chip, CrossBadge, InterBadge } from "./BankParts";
import { CashTaxBadge, CashTaxDetail } from "@/components/accounting/CashTaxBadge";
import { useTaxCash } from "@/components/accounting/taxCashData";
import { CASH_LABEL, sumStates, type CashState, type CashTx } from "@/lib/taxCash";

type View = "all" | "in" | "out" | "pending" | "inter" | "cross";
const VIEWS: { value: View; label: string; test: (t: BankTxRow) => boolean }[] = [
  { value: "all", label: "전체", test: () => true }, { value: "in", label: "입금", test: (t) => t.direction === "in" }, { value: "out", label: "출금", test: (t) => t.direction === "out" },
  { value: "pending", label: "정리 전", test: (t) => t.match_status === "pending" }, { value: "inter", label: "사업자간 이체", test: (t) => t.inter_company }, { value: "cross", label: "다른 사업자 통장", test: (t) => t.cross_company },
];
const move = (ym: string, n: number) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };

/** 통장 거래 내역 (달마다). 누르면 어디로 정리했는지 보고 되돌린다 */
export function TxList({ accounts, all, canManage }: { accounts: BankAccountRow[]; all: BankAccountRow[]; canManage: boolean }) {
  const now = kstToday().slice(0, 7);
  const [ym, setYm] = useState(now);
  const [view, setView] = useState<View>("all");
  const [accountId, setAccountId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const [open, setOpen] = useState<BankTxRow | null>(null);
  const [tax, setTax] = useState<CashState | null>(null);
  const cash = useTaxCash(Number(ym.slice(0, 4)));
  const taxOf = cash.data?.byTx;
  const chosen = accounts.some((a) => a.id === accountId) ? accountId : null;
  const { data = [], isLoading, error } = useMonthTransactions(ym, chosen ? [chosen] : accounts.map((a) => a.id));
  const name = useMemo(() => new Map(all.map((a) => [a.id, a.nickname])), [all]);
  const found = useMemo(() => {
    const key = normalizeParty(q), money = q.replace(/[,원\s]/g, "");
    return data.filter(VIEWS.find((v) => v.value === view)!.test)
      .filter((t) => !q.trim() || (key && normalizeParty([t.counterparty, t.description, t.memo, t.note].join(" ")).includes(key)) || (/^\d+$/.test(money) && String(t.amount).includes(money)));
  }, [data, view, q]);
  // 계산서 여부: 지금 보이는 거래에서만 세고, 누르면 그것만 보여 준다
  const taxSum = useMemo(() => (taxOf ? sumStates(found.map((t) => taxOf.get(t.id)).filter((x): x is CashTx => !!x)) : null), [found, taxOf]);
  const rows = useMemo(() => (tax && taxOf ? found.filter((t) => taxOf.get(t.id)?.state === tax) : found), [found, tax, taxOf]);
  const sum = (d: "in" | "out") => rows.reduce((s, t) => (t.direction === d ? s + t.amount : s), 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center h-11 rounded-xl border bg-card">
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="지난달" onClick={() => { setYm(move(ym, -1)); setLimit(100); }}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="px-1 font-bold tabular-nums">{ym.replace("-", ". ")}</span>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="다음 달" disabled={ym >= now} onClick={() => { setYm(move(ym, 1)); setLimit(100); }}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <SearchField value={q} onChange={setQ} placeholder="이름·내용·금액" className="min-w-[10rem]" />
      </div>
      <div className="flex flex-wrap gap-1.5">{VIEWS.map((v) => <Chip key={v.value} on={view === v.value} onClick={() => setView(v.value)}>{v.label}</Chip>)}</div>
      {accounts.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="통장 고르기">
          <Chip on={!chosen} onClick={() => setAccountId(null)}>모든 통장</Chip>
          {accounts.map((a) => <Chip key={a.id} on={chosen === a.id} onClick={() => setAccountId(a.id)}>{a.nickname}</Chip>)}
        </div>
      )}
      {taxSum && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="세금계산서 여부">
          {(["none", "diff", "ok"] as const).map((s) => <Chip key={s} on={tax === s} onClick={() => { setTax(tax === s ? null : s); setLimit(100); }}>{CASH_LABEL[s]} {taxSum[s].n.toLocaleString("ko-KR")}</Chip>)}
        </div>
      )}
      {cash.error && <p className="text-xs text-muted-foreground">계산서 여부를 불러오지 못했어요. <button type="button" className="underline underline-offset-2" onClick={() => void cash.refetch()}>다시 시도</button></p>}
      <p className="text-xs text-muted-foreground tabular-nums">{rows.length.toLocaleString("ko-KR")}건 · 입금 {won(sum("in"))} · 출금 {won(sum("out"))}</p>
      {error ? <p className="text-sm text-destructive">거래를 불러오지 못했어요: {(error as Error).message}</p> : isLoading ? <Skeleton className="h-64 rounded-3xl" /> : rows.length === 0 ? (
        <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">이 달에 맞는 거래가 없어요.</p>
      ) : (
        <ul className="rounded-3xl border bg-card divide-y overflow-hidden">
          {rows.slice(0, limit).map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => setOpen(t)} className="w-full text-left px-4 py-2.5 hover:bg-muted/50 space-y-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-medium min-w-0 break-words">{t.counterparty ?? (t.direction === "in" ? "입금자 모름" : "받는 곳 모름")}</span>
                  <span className={cn("shrink-0 font-bold tabular-nums", t.direction === "in" && "text-green-700 dark:text-green-400")}>{t.direction === "in" ? "+" : "−"}{won(t.amount)}</span>
                </span>
                <span className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground tabular-nums">
                  <span className="min-w-0 break-words">{fmtTxTime(t)} · {name.get(t.bank_account_id)}</span>
                  {t.balance_after != null && <span className="shrink-0">잔액 {won(t.balance_after)}</span>}
                </span>
                <span className="flex flex-wrap gap-1.5">
                  {t.match_type === "internal_transfer" ? <InterBadge inter={t.inter_company} />
                    : <Badge variant={t.match_status === "matched" ? "secondary" : "outline"} className={cn("text-xs", t.match_status === "pending" && "border-amber-500/40 text-amber-700 dark:text-amber-300")}>{matchLabel(t)}</Badge>}
                  {t.cross_company && <CrossBadge />}
                  <CashTaxBadge tx={taxOf?.get(t.id)} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ShowMore shown={Math.min(limit, rows.length)} total={rows.length} onMore={() => setLimit((n) => n + 100)} />
      {open && <TxDetail tx={open} tax={taxOf?.get(open.id)} accounts={all} canManage={canManage} onClose={() => setOpen(null)} />}
    </div>
  );
}

const SOURCE = { sms: "은행 문자", excel: "NH 엑셀", api: "은행 연결", manual: "직접 입력" } as const;

function TxDetail({ tx, tax, accounts, canManage, onClose }: { tx: BankTxRow; tax: CashTx | undefined; accounts: BankAccountRow[]; canManage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [sure, setSure] = useState(false);
  const { data: allocs = [] } = useTxAllocations(tx.match_status === "matched" ? tx.id : null);
  const nick = (id: string | null) => accounts.find((a) => a.id === id)?.nickname;
  const canRevert = canManage && tx.match_status !== "pending" && tx.match_type !== "pre_switch" && (tx.direction === "out" || tx.match_type === "internal_transfer");
  const revert = useMutation({
    mutationFn: () => bankRpc("revert_bank_outflow", { p_tx: tx.id }),
    onSuccess: () => { invalidateBank(qc); toast.success("정리 전으로 되돌렸어요"); onClose(); },
    onError: (e: Error) => toast.error("되돌리지 못했어요", { description: e.message }),
  });
  const rows: [string, string | null | undefined][] = [
    ["언제", fmtTxTime(tx)], ["통장", nick(tx.bank_account_id)], ["내용", tx.description], ["통장 메모", tx.memo],
    ["거래 뒤 잔액", tx.balance_after == null ? null : won(tx.balance_after)], ["들어온 길", SOURCE[tx.source]], ["상태", matchLabel(tx)],
    ["옮긴 통장", nick(tx.to_account_id)], ["메모", tx.note], ["정리한 사람", tx.decided_by_name],
  ];
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md max-h-[88vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader className="text-left">
          <DialogTitle className="break-words pr-6">{tx.counterparty ?? "이름 모름"}</DialogTitle>
          <DialogDescription className="text-lg font-extrabold tabular-nums text-foreground">{tx.direction === "in" ? "+" : "−"}{won(tx.amount)}</DialogDescription>
        </DialogHeader>
        <dl className="text-sm space-y-1.5">
          {rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="shrink-0 text-muted-foreground">{k}</dt><dd className="text-right break-words min-w-0">{v}</dd></div>)}
        </dl>
        {(tx.cross_company || tx.match_type === "internal_transfer") && <div className="flex flex-wrap gap-1.5">{tx.cross_company && <CrossBadge />}{tx.match_type === "internal_transfer" && <InterBadge inter={tx.inter_company} />}</div>}
        <CashTaxDetail tx={tax} />
        {allocs.length > 0 && (
          <ul className="rounded-xl border divide-y text-sm">
            {allocs.map((a) => (
              <li key={a.id} className="px-3 py-2 flex justify-between gap-3">
                <span className="min-w-0 break-words">
                  {a.kind === "customer" && a.customer_id ? <Link className="text-primary underline-offset-2 hover:underline" to={`/customers/${a.customer_id}`}>{a.customers?.name ?? "고객"}</Link>
                    : a.kind === "vendor" ? (a.vendors?.name ?? "거래처") : a.kind === "card_settlement" ? (a.company_cards?.name ?? "카드") : MATCH_LABEL[a.kind]}
                  {!a.created_record && a.kind !== "card_settlement" && <span className="text-xs text-muted-foreground"> · 적어 둔 기록과 이음</span>}
                </span>
                <span className="shrink-0 tabular-nums">{won(a.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        {tx.direction === "in" && tx.match_type !== "internal_transfer" && tx.match_type !== "pre_switch" && (
          <Button asChild variant="outline"><Link to="/receivables">미수금 관리에서 {tx.match_status === "pending" ? "확인하기" : "보기"}</Link></Button>
        )}
        {canRevert && (sure ? (
          <div className="rounded-xl bg-muted/50 p-3 space-y-2 text-sm">
            <p>{tx.match_type === "internal_transfer" ? "보낸 쪽과 받은 쪽을 함께 정리 전으로 돌려요." : "이 정리로 새로 만든 출금·지출은 지우고, 전에 적어 둔 기록은 남겨요."}</p>
            <div className="flex gap-2 justify-end"><Button size="sm" variant="ghost" onClick={() => setSure(false)}>그만두기</Button><Button size="sm" variant="destructive" onClick={() => revert.mutate()} disabled={revert.isPending}>되돌리기</Button></div>
          </div>
        ) : <Button variant="outline" onClick={() => setSure(true)}><Undo2 className="h-4 w-4 mr-1" />되돌리기</Button>)}
      </DialogContent>
    </Dialog>
  );
}
