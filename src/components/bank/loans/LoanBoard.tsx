import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BellOff, ChevronDown, HandCoins, MoreHorizontal, Pencil, Phone, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Note, Retry, Tile } from "@/components/accounting/AccParts";
import { won } from "@/components/purchases/purchaseData";
import { toastDeleted } from "@/components/trash/undoDelete";
import type { BankAccountRow } from "@/lib/bankReconcile";
import {
  EVENT_KINDS, MATURITY_TONE_STYLE, currentRate, cycleLabel, eventText, eventsNewestFirst, loanTitle, loanTotals, maturityNeedsAttention,
  maturityStatus, monthlyInterest, nextInterestDate, nextRateReset, pct, rateParts, scheduledRate, sortLoans,
  type LoanEvent, type LoanEventKind, type LoanRow,
} from "@/lib/loans";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { LoanEventDialog } from "./LoanEventDialog";
import { LoanFormDialog } from "./LoanFormDialog";
import { invalidateLoans, loanRpc, useCompanyNames, useLoans } from "./loanData";

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
/** 「1/18(월)」 */
const mdw = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
const dot = (d: string) => d.replace(/-/g, ".");

/** 통장·자금 「대출」: 남은 대출·이자·만기를 한눈에, 대출마다 기록(이자·상환·금리·연장) */
export function LoanBoard({ accounts, canManage }: { accounts: BankAccountRow[]; canManage: boolean }) {
  const today = todayKst();
  const { data, isLoading, error, refetch, isFetching } = useLoans();
  const { data: companies = [] } = useCompanyNames();
  const [params] = useSearchParams();
  const [form, setForm] = useState<LoanRow | "new" | null>(null);
  const [eventFor, setEventFor] = useState<{ loan: LoanRow; kind: LoanEventKind } | null>(null);
  const [showRepaid, setShowRepaid] = useState(false);
  const loans = useMemo(() => sortLoans(data?.loans ?? []), [data]);
  const events = useMemo(() => data?.events ?? [], [data]);
  const totals = loanTotals(loans, events, today);
  const companyName = (id: string) => companies.find((c) => c.id === id)?.company_name ?? "";
  const active = loans.filter((l) => l.status === "active");
  const repaid = loans.filter((l) => l.status === "repaid");
  const focus = params.get("loan");

  if (error) return <Retry busy={isFetching} onRetry={() => refetch()}>대출을 불러오지 못했어요: {(error as Error).message}</Retry>;
  if (isLoading) return <Skeleton className="h-56 rounded-3xl" />;

  const attention = active.map((l) => ({ l, s: maturityStatus(l, today) })).filter((x) => maturityNeedsAttention(x.s.tone));
  const nearest = totals.nearest ? maturityStatus(totals.nearest.loan, today) : null;

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-bold">대출</h2>
          <p className="text-xs text-muted-foreground">만기 90일 전부터, 이자 빠지기 이틀 전에 휴대폰으로 알려요</p>
        </div>
        {canManage && <Button className="h-11 rounded-xl" onClick={() => setForm("new")}><Plus className="h-4 w-4 mr-1.5" />대출 등록</Button>}
      </div>

      {loans.length === 0 ? (
        <div className="rounded-3xl border bg-card p-8 text-center space-y-2">
          <HandCoins className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="font-semibold">등록한 대출이 없어요</p>
          <p className="text-sm text-muted-foreground">{canManage ? "대출 약정서나 은행 안내문을 보고 원금·금리·만기를 적어 두면 만기와 이자일을 알려 드려요." : "통장 거래 정리 권한이 있는 사람이 대출을 등록하면 여기 보여요."}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Tile label="남은 대출" value={won(totals.balance)} sub={`갚는 중 ${totals.active}건${totals.principal !== totals.balance ? ` · 빌린 돈 ${won(totals.principal)}` : ""}`} />
            <Tile label="한 달 이자 (어림)" value={won(totals.monthlyInterest)} sub={totals.noRate ? `금리 모르는 ${totals.noRate}건 빠짐` : "잔액 × 금리 ÷ 12 · 참고만"} />
            <Tile label="가까운 만기" value={nearest ? nearest.title : "-"} sub={totals.nearest ? `${dot(totals.nearest.loan.maturity_date)} · ${loanTitle(totals.nearest.loan)}` : "갚는 중인 대출 없음"}
              valueTone={nearest && maturityNeedsAttention(nearest.tone) ? "text-red-600 dark:text-red-400" : undefined} />
            <Tile label="다음 이자 빠지는 날" value={totals.nextInterest ? mdw(totals.nextInterest.date) : "-"} sub={totals.nextInterest ? loanTitle(totals.nextInterest.loan) : "이자 내는 날을 적으면 보여요"} />
          </div>

          {attention.length > 0 && (
            <div role="alert" className={cn("rounded-2xl border px-4 py-3 text-sm", MATURITY_TONE_STYLE[attention[0].s.tone])}>
              <b>{loanTitle(attention[0].l)} · {attention[0].s.title}</b>{attention.length > 1 && <b> 외 {attention.length - 1}건</b>}
              <span className="block opacity-90">{attention[0].s.detail}</span>
            </div>
          )}

          <div className="space-y-3">
            {active.map((l) => (
              <LoanCard key={l.id} loan={l} events={events.filter((e) => e.loan_id === l.id)} today={today} companyName={companyName(l.company_id)}
                account={accounts.find((a) => a.id === l.pay_account_id) ?? null} canManage={canManage} focused={focus === l.id}
                onEdit={() => setForm(l)} onEvent={(kind) => setEventFor({ loan: l, kind })} />
            ))}
          </div>

          {repaid.length > 0 && (
            <div className="space-y-3">
              <button type="button" aria-expanded={showRepaid} onClick={() => setShowRepaid((v) => !v)}
                className="flex w-full items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm font-medium hover:bg-muted/50">
                다 갚은 대출 {repaid.length}건 <ChevronDown className={cn("ml-auto h-4 w-4 transition-transform", showRepaid && "rotate-180")} />
              </button>
              {(showRepaid || repaid.some((l) => l.id === focus)) && repaid.map((l) => (
                <LoanCard key={l.id} loan={l} events={events.filter((e) => e.loan_id === l.id)} today={today} companyName={companyName(l.company_id)}
                  account={accounts.find((a) => a.id === l.pay_account_id) ?? null} canManage={canManage} focused={focus === l.id}
                  onEdit={() => setForm(l)} onEvent={(kind) => setEventFor({ loan: l, kind })} />
              ))}
            </div>
          )}
          <Note>이자는 은행이 날수로 계산해서 실제 금액과 조금 달라요. 실제로 빠져나간 이자는 「이자 냄」으로 남겨 두면 기록에 쌓여요.</Note>
        </>
      )}

      {form && <LoanFormDialog loan={form === "new" ? null : form} accounts={accounts} onClose={() => setForm(null)} />}
      {eventFor && <LoanEventDialog loan={eventFor.loan} initialKind={eventFor.kind} onClose={() => setEventFor(null)} />}
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

function LoanCard({ loan, events, today, companyName, account, canManage, focused, onEdit, onEvent }: {
  loan: LoanRow; events: LoanEvent[]; today: string; companyName: string; account: BankAccountRow | null; canManage: boolean; focused: boolean;
  onEdit: () => void; onEvent: (kind: LoanEventKind) => void;
}) {
  const qc = useQueryClient();
  const ref = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(focused);
  useEffect(() => {
    if (!focused) return;
    setOpen(true);
    ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [focused]);
  const status = maturityStatus(loan, today);
  const rate = currentRate(events, today);
  const upcoming = scheduledRate(events, today);
  const nextInterest = loan.status === "active" ? nextInterestDate(loan.interest_day, loan.interest_cycle_months, loan.start_date, today) : null;
  const nextReset = loan.status === "active" ? nextRateReset(loan.start_date, loan.rate_reset_months, today) : null;
  const monthly = monthlyInterest(loan.balance, rate?.applied);
  const history = eventsNewestFirst(events);
  const lastInterest = history.find((e) => e.kind === "이자");
  const title = loanTitle(loan);

  const removeEvent = useMutation({
    mutationFn: (id: string) => loanRpc("delete_loan_event", { p_id: id }),
    onSuccess: (_d, id) => { invalidateLoans(qc); toastDeleted("기록을 지웠어요", "loan_events", id, () => invalidateLoans(qc)); },
    onError: (e: Error) => toast.error("지우지 못했어요", { description: e.message }),
  });
  const removeLoan = useMutation({
    mutationFn: () => loanRpc("delete_loan", { p_id: loan.id }),
    onSuccess: () => { invalidateLoans(qc); toastDeleted("대출을 지웠어요", "loans", loan.id, () => invalidateLoans(qc), "휴지통에서도 되살릴 수 있어요"); },
    onError: (e: Error) => toast.error("지우지 못했어요", { description: e.message }),
  });

  return (
    <article ref={ref} className={cn("rounded-3xl border bg-card p-4 space-y-3 min-w-0 scroll-mt-20", focused && "ring-2 ring-primary/50")} aria-label={title}>
      <div className="flex items-start gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <p className="font-bold break-words">{title}{loan.account_tail && <span className="font-normal text-muted-foreground whitespace-nowrap"> (…{loan.account_tail})</span>}</p>
          <p className="text-xs text-muted-foreground break-words">{[companyName, loan.lender_office ? `${loan.lender} ${loan.lender_office}` : loan.lender, loan.nickname ? loan.loan_kind : ""].filter(Boolean).join(" · ")}</p>
        </button>
        <span className={cn("shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold", MATURITY_TONE_STYLE[status.tone])}>{status.title}</span>
        {canManage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={`${title} 더 보기`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onEdit}><Pencil className="h-4 w-4 mr-2" />대출 정보 고치기</DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onClick={async () => { if (await confirmAction(`「${title}」 대출과 기록을 모두 지울까요? 휴지통에서 되살릴 수 있어요.`, "delete")) removeLoan.mutate(); }}>
                <Trash2 className="h-4 w-4 mr-2" />대출 지우기
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2">
        <div className="min-w-0 col-span-2 sm:col-span-1">
          <dt className="text-xs text-muted-foreground">남은 대출</dt>
          <dd className="text-lg font-extrabold tabular-nums [overflow-wrap:anywhere]">{won(loan.balance)}</dd>
        </div>
        <Info label="지금 금리">
          {rate ? <><b className="tabular-nums">{pct(rate.applied)}</b>{rateParts(rate) && <span className="block text-xs text-muted-foreground">{rateParts(rate)}</span>}</> : <span className="text-muted-foreground">기록 없음</span>}
        </Info>
        <Info label={loan.status === "active" ? "다음 이자" : "다 갚은 날"}>
          {loan.status === "repaid" ? (loan.repaid_on ? dot(loan.repaid_on) : "-") : nextInterest ? (
            <><b className="tabular-nums">{mdw(nextInterest)}</b>{!loan.interest_alert && <BellOff className="inline h-3.5 w-3.5 ml-1 text-muted-foreground" aria-label="이자 알림 꺼짐" />}
              {monthly != null && <span className="block text-xs text-muted-foreground tabular-nums">약 {won(monthly)}</span>}</>
          ) : <span className="text-muted-foreground">{loan.interest_day ? "만기에 같이" : "날짜 모름"}</span>}
        </Info>
        <Info label="만기">
          <b className="tabular-nums">{dot(loan.maturity_date)}</b>
          {loan.maturity_date !== loan.first_maturity && <span className="block text-xs text-muted-foreground">연장함 (처음 {dot(loan.first_maturity)})</span>}
        </Info>
      </dl>

      {upcoming && <p className="text-xs rounded-xl bg-sky-500/10 text-sky-800 dark:text-sky-300 px-3 py-2">{dot(upcoming.since)}부터 금리 {pct(upcoming.applied)}로 바뀌어요</p>}

      {canManage && loan.status === "active" && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${title} 기록 남기기`}>
          {EVENT_KINDS.map((k) => (
            <button key={k.value} type="button" onClick={() => onEvent(k.value)} className="shrink-0 min-h-9 rounded-full border px-3 text-sm hover:bg-muted">+ {k.label}</button>
          ))}
        </div>
      )}

      {open && (
        <div className="space-y-3 border-t pt-3">
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2">
            <Info label="처음 빌린 돈">{won(loan.principal)}</Info>
            <Info label="대출일">{dot(loan.start_date)}</Info>
            <Info label="상환 방식">{loan.repayment_type}</Info>
            <Info label="금리 종류">{loan.rate_kind || "-"}{loan.rate_reset_months ? ` · ${loan.rate_reset_months}개월마다` : ""}</Info>
            {nextReset && <Info label="다음 금리 바뀌는 날 (예상)">{dot(nextReset)}</Info>}
            <Info label="이자 내는 날">{loan.interest_day ? `${cycleLabel(loan.interest_cycle_months)} ${loan.interest_day}일 (휴일이면 다음 영업일)` : "-"}</Info>
            <Info label="이자 나가는 통장">{account ? `${account.nickname} · ${account.account_number_masked}` : "-"}</Info>
            {lastInterest && <Info label="마지막 이자 기록">{dot(lastInterest.event_date)} · {won(lastInterest.amount)}</Info>}
            {loan.collateral && <Info label="담보·보증">{loan.collateral}</Info>}
            {loan.notify && <Info label="알림 받는 사람">{loan.notify} (+관리자)</Info>}
            {loan.office_phone && (
              <Info label="지점 전화"><a href={`tel:${loan.office_phone}`} className="inline-flex items-center gap-1 text-primary underline underline-offset-2"><Phone className="h-3.5 w-3.5" />{loan.office_phone}</a></Info>
            )}
          </dl>
          {loan.memo && <p className="text-sm whitespace-pre-wrap break-words rounded-xl bg-muted/60 px-3 py-2">{loan.memo}</p>}
          <section aria-label={`${title} 기록`} className="space-y-1.5">
            <h3 className="text-sm font-bold">기록 {history.length}</h3>
            {history.length === 0 && <p className="text-sm text-muted-foreground">기록이 없어요.</p>}
            <ul className="divide-y">
              {history.map((e) => (
                <li key={e.id} className="flex items-start gap-2 py-2">
                  <span className="w-[4.5rem] shrink-0 text-xs text-muted-foreground tabular-nums pt-0.5">{dot(e.event_date)}</span>
                  <span className="min-w-0 flex-1 text-sm break-words">
                    {eventText(e)}
                    {(e.memo || e.created_by_name) && <span className="block text-xs text-muted-foreground">{[e.memo, e.created_by_name].filter(Boolean).join(" · ")}</span>}
                  </span>
                  {canManage && (
                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`${dot(e.event_date)} ${eventText(e)} 기록 지우기`} disabled={removeEvent.isPending}
                      onClick={async () => { if (await confirmAction("이 기록을 지울까요?", "delete")) removeEvent.mutate(e.id); }}>
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        {open ? "접기" : `자세히 · 기록 ${history.length}`}<ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
      </button>
    </article>
  );
}
