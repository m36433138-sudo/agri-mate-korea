import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Tile } from "@/components/accounting/AccParts";
import { useCloseState } from "@/components/accounting/closeData";
import { monthLabel, won, type Settlement } from "@/lib/yanmarSettlement";
import { financeGap, financeMonthly, type DirectPayment, type FinanceMonth } from "@/lib/yanmarEarlyPay";
import { cn } from "@/lib/utils";
import { useBills, useDirectPayments, useEarlyStatements } from "./billData";
import { Chip } from "./parts";
import { day, kstToday } from "./format";

function PairText({ p }: { p: { sales: number; loan: number } }) {
  if (!p.sales && !p.loan) return <>없음</>;
  return <>{p.sales ? <span className="block whitespace-nowrap">판매금융 {won(p.sales)}</span> : null}{p.loan ? <span className="block whitespace-nowrap">융자금 {won(p.loan)}</span> : null}</>;
}

/**
 * 「판매금융·융자금」: 고객이 캐피탈(판매금융)이나 농협 융자로 낸 돈은 우리 통장이 아니라 얀마로 바로 간다.
 * 얀마가 받았다고 한 돈(조기결제에 쓴 것 + 정산서에 잔액으로 남은 것)과
 * 우리가 고객 거래 원장에 「융자금·판매금융」 입금으로 적은 돈을 달마다 견준다.
 */
export default function FinanceBoard({ settlements }: { settlements: Settlement[] }) {
  const { data: bills = [], isLoading } = useBills();
  const { data: statements = [] } = useEarlyStatements();
  const { data: close } = useCloseState();
  const today = kstToday();
  const switchDate = close?.switch_date ?? null;
  const { data: payments = [] } = useDirectPayments(switchDate ?? `${today.slice(0, 4)}-01-01`, today, !!close);
  const [openMonth, setOpenMonth] = useState<string | null>(null);

  const rows = useMemo(() => financeMonthly({ bills, statements, settlements, payments, switchDate }), [bills, statements, settlements, payments, switchDate]);
  const compared = rows.filter((r) => r.diff != null);
  const gap = financeGap(rows);
  const byMonth = useMemo(() => {
    const m = new Map<string, DirectPayment[]>();
    for (const p of payments) { const k = `${p.paid_date.slice(0, 7)}-01`; m.set(k, [...(m.get(k) ?? []), p]); }
    return m;
  }, [payments]);

  if (isLoading) return <Skeleton className="h-40 rounded-3xl" />;
  return (
    <div className="space-y-3">
      <Note>
        고객이 판매금융(캐피탈)이나 농협 융자로 낸 돈은 우리 통장이 아니라 얀마로 바로 들어가요. 고객 거래 원장 「입금」에서 방법을 <b>융자금</b>이나 <b>판매금융</b>으로 적어 두면,
        얀마가 받았다고 한 돈(조기결제에 쓴 것 + 정산서에 잔액으로 남은 것)과 여기서 달마다 견줘 볼 수 있어요.
      </Note>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile label="얀마가 받았다고 한 돈" value={won(compared.reduce((s, r) => s + r.yanmar, 0))} sub={switchDate ? `${day(switchDate)}부터 견주는 달만` : "견줄 달이 아직 없어요"} />
        <Tile label="고객 입금으로 적은 돈" value={won(compared.reduce((s, r) => s + r.oursTotal, 0))} sub="융자금·판매금융으로 적은 입금" />
        <Tile label="차이 (우리 − 얀마)" value={won(gap)} sub={!compared.length ? "얀마 정산서가 나오면 견줘요" : gap === 0 ? "맞아요" : gap > 0 ? "얀마 내역에 안 잡힌 돈" : "고객 입금으로 안 적은 돈"}
          valueTone={gap === 0 ? undefined : "text-amber-700 dark:text-amber-300"} />
      </div>

      {!rows.length && <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">정산서나 조기결제 내역에 판매금융·융자금이 아직 없어요.</p>}
      <div className="space-y-2">
        {rows.map((r) => <MonthCard key={r.month} row={r} open={openMonth === r.month} onToggle={() => setOpenMonth((m) => (m === r.month ? null : r.month))} payments={byMonth.get(r.month) ?? []} />)}
      </div>
      {switchDate && rows.some((r) => r.diff == null && !r.waiting) && <Note>{day(switchDate)} 전 달은 고객 입금을 천년경영에 적던 때라 얀마 쪽 숫자만 보여 드려요.</Note>}
    </div>
  );
}

function MonthCard({ row: r, open, onToggle, payments }: { row: FinanceMonth; open: boolean; onToggle: () => void; payments: DirectPayment[] }) {
  return (
    <section className="rounded-3xl border bg-card p-4 space-y-2">
      <button type="button" className="w-full flex items-center gap-2 text-left" onClick={onToggle} aria-expanded={open} disabled={!payments.length}>
        <b className="text-base">{monthLabel(r.month)}</b>
        {r.waiting ? <Chip tone="sky">얀마 정산서 기다리는 중</Chip> : r.diff == null ? <Chip tone="muted">견주지 않는 달</Chip> : r.diff === 0 ? <Chip tone="ok">맞음</Chip>
          : <Chip tone="amber">얀마 내역보다 {won(Math.abs(r.diff))} {r.diff > 0 ? "많음" : "적음"}</Chip>}
        {payments.length > 0 && <ChevronDown className={cn("ml-auto h-4 w-4 transition-transform", open && "rotate-180")} />}
      </button>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">얀마가 받은 돈</dt><dd className="text-right tabular-nums font-semibold">{won(r.yanmar)}</dd>
        <dt className="text-xs text-muted-foreground pl-2">조기결제에 씀</dt><dd className="text-right text-xs text-muted-foreground tabular-nums"><PairText p={r.used} /></dd>
        <dt className="text-xs text-muted-foreground pl-2">정산서 잔액</dt><dd className="text-right text-xs text-muted-foreground tabular-nums"><PairText p={r.left} /></dd>
        {(r.diff != null || r.waiting) && (
          <>
            <dt className="text-muted-foreground">고객 입금으로 적은 돈</dt><dd className="text-right tabular-nums font-semibold">{won(r.oursTotal)}</dd>
            <dt className="text-xs text-muted-foreground pl-2">방법별</dt><dd className="text-right text-xs text-muted-foreground tabular-nums"><PairText p={r.ours} /></dd>
          </>
        )}
      </dl>
      {open && (
        <ul className="divide-y border-t pt-1 text-sm">
          {payments.map((p, i) => (
            <li key={i} className="flex items-center gap-2 py-1.5">
              <span className="text-xs text-muted-foreground w-14 shrink-0">{day(p.paid_date)}</span>
              {p.customer_id ? <Link to={`/customers/${p.customer_id}`} className="min-w-0 flex-1 truncate underline-offset-2 hover:underline">{p.customer_name ?? "고객"}</Link> : <span className="min-w-0 flex-1 truncate">{p.customer_name ?? "고객 없음"}</span>}
              <Chip tone={p.method === "판매금융" ? "sky" : "ok"}>{p.method}</Chip>
              <span className="tabular-nums font-medium shrink-0">{won(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
