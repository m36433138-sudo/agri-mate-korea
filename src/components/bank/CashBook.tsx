import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, FileDown, Plus, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchField, ShowMore } from "@/components/page/PageParts";
import { kstToday, won } from "@/components/purchases/purchaseData";
import { CASH_BRANCHES, matchesCash, withRunning, type CashBranch, type CashEntry } from "@/lib/cashBookSheet";
import { monthEnd } from "@/lib/monthClose";
import { cn } from "@/lib/utils";
import { Chip } from "./BankParts";
import { useCashEntries, useCashSummary } from "./cashData";
import { CashEntryDialog } from "./CashEntryDialog";
import { CashImportDialog } from "./CashImportDialog";
import { CashOpeningDialog } from "./CashOpeningDialog";

type BranchView = "전체" | CashBranch;
const move = (ym: string, n: number) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);

/** 현금 출납부: 지점마다 현금이 들어오고 나간 것을 적고 시재를 본다 (0117). 지출·미수금·통장 기록은 만들지 않는다 */
export function CashBook({ canManage, isAdmin }: { canManage: boolean; isAdmin: boolean }) {
  const today = kstToday(), now = today.slice(0, 7);
  const [branch, setBranch] = useState<BranchView>("전체");
  const [ym, setYm] = useState(now);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const [edit, setEdit] = useState<CashEntry | "new" | null>(null);
  const [dialog, setDialog] = useState<"import" | "opening" | null>(null);
  const period = range?.from && range.to && range.from <= range.to ? range : range ? null : { from: `${ym}-01`, to: monthEnd(ym) };
  const { from, to } = period ?? { from: `${ym}-01`, to: monthEnd(ym) };
  const summary = useCashSummary(from, to), entries = useCashEntries(from, to);
  const cards = useMemo(() => summary.data ?? [], [summary.data]);
  const shown = cards.filter((s) => branch === "전체" || s.branch === branch);
  const total = (k: "balance" | "period_in" | "period_out") => shown.reduce((s, r) => s + r[k], 0);
  const error = summary.error ?? entries.error, loading = summary.isLoading || entries.isLoading;

  const rows = useMemo(() => withRunning(entries.data ?? [], Object.fromEntries(cards.map((s) => [s.branch, s.before_balance])))
    .filter((e) => (branch === "전체" || e.branch === branch) && matchesCash(e, q)).reverse(), [entries.data, cards, branch, q]);
  const sum = (d: "in" | "out") => rows.reduce((s, e) => (e.direction === d ? s + e.amount : s), 0);
  const label = range ? `${from} ~ ${to}` : `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5))}월`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5" role="group" aria-label="지점 고르기">
          {(["전체", ...CASH_BRANCHES] as BranchView[]).map((b) => <Chip key={b} on={branch === b} onClick={() => { setBranch(b); setLimit(100); }}>{b}</Chip>)}
        </div>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {canManage && <Button className="h-11 rounded-xl" onClick={() => setEdit("new")}><Plus className="h-4 w-4 mr-1" />현금 적기</Button>}
          {isAdmin && <Button variant="outline" className="h-11 rounded-xl" onClick={() => setDialog("import")}><FileDown className="h-4 w-4 mr-1.5" />구글시트에서 가져오기</Button>}
          {isAdmin && <Button variant="outline" className="h-11 rounded-xl" onClick={() => setDialog("opening")}><Settings2 className="h-4 w-4 mr-1.5" />기초 잔액</Button>}
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">현금 출납부를 불러오지 못했어요: {(error as Error).message}</p> : summary.isLoading ? <Skeleton className="h-40 rounded-3xl" /> : (
        <section aria-label="현금 잔액" className="rounded-3xl border bg-card p-4 sm:p-5 space-y-3">
          <div>
            <p className="text-sm text-muted-foreground">{branch === "전체" ? "전체 현금 잔액" : `${branch} 현금 잔액`}</p>
            <p className={cn("text-2xl sm:text-3xl font-extrabold tabular-nums break-all", total("balance") < 0 && "text-destructive")} data-testid="cash-total">{won(total("balance"))}</p>
          </div>
          {branch === "전체" && (
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
              {cards.map((s) => (
                <div key={s.branch} className="rounded-2xl border px-3 py-2 min-w-0">
                  <p className="text-xs text-muted-foreground">{s.branch}</p>
                  <p className={cn("font-bold tabular-nums break-all", s.balance < 0 && "text-destructive")}>{won(s.balance)}</p>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground tabular-nums">
            <span>{label}</span>
            <span>입금 <b className="text-green-700 dark:text-green-400" data-testid="cash-in">{won(total("period_in"))}</b></span>
            <span>출금 <b className="text-foreground" data-testid="cash-out">{won(total("period_out"))}</b></span>
          </div>
          {isAdmin && shown.some((s) => s.imported_at) && (
            <div className="flex flex-wrap gap-1.5">
              {shown.filter((s) => s.imported_at).map((s) => <Badge key={s.branch} variant="secondary" className="text-xs whitespace-normal">{s.branch} · {kstDate(s.imported_at!)} 가져옴</Badge>)}
            </div>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {range ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Input type="date" aria-label="시작 날짜" className="h-11 w-[9.5rem] rounded-xl" value={range.from} max={range.to || undefined} onChange={(e) => { setRange({ ...range, from: e.target.value }); setLimit(100); }} />
            <span aria-hidden>~</span>
            <Input type="date" aria-label="끝 날짜" className="h-11 w-[9.5rem] rounded-xl" value={range.to} min={range.from || undefined} onChange={(e) => { setRange({ ...range, to: e.target.value }); setLimit(100); }} />
          </div>
        ) : (
          <div className="flex items-center h-11 rounded-xl border bg-card">
            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="지난달" onClick={() => { setYm(move(ym, -1)); setLimit(100); }}><ChevronLeft className="h-4 w-4" /></Button>
            <span className="px-1 font-bold tabular-nums">{ym.replace("-", ". ")}</span>
            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="다음 달" disabled={ym >= now} onClick={() => { setYm(move(ym, 1)); setLimit(100); }}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        )}
        <Chip on={!!range} onClick={() => { setRange(range ? null : { from, to: to > today ? today : to }); setLimit(100); }}>기간 직접 고르기</Chip>
        <SearchField value={q} onChange={(v) => { setQ(v); setLimit(100); }} placeholder="적요·거래처·금액" className="min-w-[10rem]" />
      </div>

      {!period ? <p className="text-sm text-amber-700 dark:text-amber-300">시작 날짜와 끝 날짜를 확인해 주세요.</p> : error ? null : loading ? <Skeleton className="h-64 rounded-3xl" /> : (
        <>
          <p className="text-xs text-muted-foreground tabular-nums">{rows.length.toLocaleString("ko-KR")}건{q.trim() && ` · 찾은 것 입금 ${won(sum("in"))} · 출금 ${won(sum("out"))}`}</p>
          {rows.length === 0 ? <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">{q.trim() ? "맞는 현금 거래가 없어요." : "이 기간에 적은 현금 거래가 없어요."}</p> : (
            <ul className="rounded-3xl border bg-card divide-y overflow-hidden">
              {rows.slice(0, limit).map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => setEdit(e)} className="w-full text-left px-4 py-2.5 hover:bg-muted/50 space-y-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-medium min-w-0 break-words">{e.description}</span>
                      <span className={cn("ml-auto font-bold tabular-nums", e.direction === "in" && "text-green-700 dark:text-green-400")}>{e.direction === "in" ? "+" : "−"}{won(e.amount)}</span>
                    </span>
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground tabular-nums">
                      <span className="min-w-0 break-words">{[e.entry_date.slice(range ? 0 : 5), e.branch, e.category, e.counterparty !== e.description ? e.counterparty : null].filter(Boolean).join(" · ")}</span>
                      <span className="ml-auto">잔액 {won(e.running)}</span>
                    </span>
                    {e.memo && <span className="block text-xs text-muted-foreground break-words">{e.memo}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <ShowMore shown={Math.min(limit, rows.length)} total={rows.length} onMore={() => setLimit((n) => n + 100)} />
        </>
      )}

      {edit && <CashEntryDialog entry={edit === "new" ? null : edit} branch={branch === "전체" ? null : branch} settings={cards} canManage={canManage} onClose={() => setEdit(null)} />}
      {dialog === "import" && <CashImportDialog settings={cards} initialBranch={branch === "전체" ? "장흥" : branch} onClose={() => setDialog(null)} />}
      {dialog === "opening" && <CashOpeningDialog settings={cards} initialBranch={branch === "전체" ? "장흥" : branch} onClose={() => setDialog(null)} />}
    </div>
  );
}
