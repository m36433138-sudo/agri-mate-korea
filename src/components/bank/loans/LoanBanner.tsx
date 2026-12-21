import { Link } from "react-router-dom";
import { HandCoins } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUserRole } from "@/hooks/useUserRole";
import { todayKst } from "@/lib/kstDate";
import { MATURITY_TONE_STYLE, daysBetween, loanTitle, maturityNeedsAttention, maturityStatus, nextInterestDate } from "@/lib/loans";
import { useActiveLoanDates } from "./loanData";

/** 이자 출금을 미리 알리는 날 수 (알림 푸시와 같은 이틀) */
const INTEREST_NOTICE_DAYS = 2;

/**
 * 홈 화면: 만기가 30일 안이거나 지난 대출, 이틀 안에 이자가 빠지는 대출을 맨 위에 알린다.
 * 통장·자금을 볼 수 있는 사람만 (관리자 포함). 금액은 보여 주지 않는다.
 */
export function LoanBanner() {
  const { hasPermission, isLoading } = useUserRole();
  const can = !isLoading && (hasPermission("view_bank") || hasPermission("manage_bank"));
  const { data = [] } = useActiveLoanDates(can);
  if (!can || !data.length) return null;
  const today = todayKst();
  const maturity = data
    .map((l) => ({ l, s: maturityStatus(l, today) }))
    .filter((x) => maturityNeedsAttention(x.s.tone))
    .sort((a, b) => a.s.days - b.s.days);
  const interest = data
    .filter((l) => l.interest_alert)
    .map((l) => ({ l, d: nextInterestDate(l.interest_day, l.interest_cycle_months, l.start_date, today) }))
    .filter((x): x is { l: typeof x.l; d: string } => !!x.d && x.d < x.l.maturity_date && daysBetween(today, x.d) <= INTEREST_NOTICE_DAYS)
    .sort((a, b) => a.d.localeCompare(b.d));
  if (!maturity.length && !interest.length) return null;

  const first = maturity[0];
  const when = (d: string) => { const n = daysBetween(today, d); return n <= 0 ? "오늘" : n === 1 ? "내일" : `${n}일 뒤`; };
  const loanFocus = first ? first.l.id : interest[0].l.id;
  return (
    <Link
      to={`/bank?tab=loan&loan=${loanFocus}`}
      className={cn("flex items-center gap-3 rounded-3xl border px-5 py-3.5 transition-opacity hover:opacity-90", MATURITY_TONE_STYLE[first ? first.s.tone : "soon"])}
    >
      <HandCoins className="h-5 w-5 shrink-0" />
      <span className="flex-1 min-w-0 text-sm">
        {first ? (
          <>
            <b>{loanTitle(first.l)} · {first.s.title}</b>
            {maturity.length > 1 && <b> 외 {maturity.length - 1}건</b>}
            <span className="block sm:inline opacity-90"><span className="hidden sm:inline"> · </span>{first.s.detail}</span>
            {interest.length > 0 && <span className="block opacity-90">대출 이자 {when(interest[0].d)} 빠져나가요{interest.length > 1 ? ` (${interest.length}건)` : ""}</span>}
          </>
        ) : (
          <>
            <b>대출 이자 {when(interest[0].d)} 빠져나가요</b>
            <span className="block sm:inline opacity-90"><span className="hidden sm:inline"> · </span>{interest.length > 1 ? `${loanTitle(interest[0].l)} 외 ${interest.length - 1}건` : loanTitle(interest[0].l)} · 통장 잔액을 확인해 주세요</span>
          </>
        )}
      </span>
      <span className="text-sm font-semibold shrink-0">보기 ›</span>
    </Link>
  );
}
