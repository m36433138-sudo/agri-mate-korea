import { TriangleAlert } from "lucide-react";
import { won } from "@/components/purchases/purchaseData";
import { ALL_COMPANIES, balanceProblem, balanceTotals, companyOptions, filterAccounts, type BankAccountRow } from "@/lib/bankReconcile";
import { cn } from "@/lib/utils";
import { Chip } from "./BankParts";

const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : null);

/** 자금 잔액: 처음에는 「전체 통합」, 칩으로 사업장마다 나눠 본다 */
export function BalanceCards({ accounts, company, onCompany }: { accounts: BankAccountRow[]; company: string; onCompany: (c: string) => void }) {
  const companies = companyOptions(accounts);
  const shown = filterAccounts(accounts, company);
  const t = balanceTotals(shown);
  return (
    <section className="space-y-3" aria-label="통장 잔액">
      {companies.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="사업장 고르기">
          <Chip on={company === ALL_COMPANIES} onClick={() => onCompany(ALL_COMPANIES)}>전체 통합</Chip>
          {companies.map((c) => <Chip key={c.id} on={company === c.id} onClick={() => onCompany(c.id)}>{c.name}</Chip>)}
        </div>
      )}
      <div className="rounded-3xl border bg-card p-4 sm:p-5">
        <p className="text-sm text-muted-foreground">{company === ALL_COMPANIES ? "전체 통합 잔액" : `${companies.find((c) => c.id === company)?.name ?? ""} 잔액`}</p>
        <p className="text-2xl sm:text-3xl font-extrabold tabular-nums break-all" data-testid="bank-total">{won(t.balance)}</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground tabular-nums">
          <span>오늘 입금 <b className="text-green-700 dark:text-green-400">{won(t.dayIn)}</b></span>
          <span>오늘 출금 <b className="text-foreground">{won(t.dayOut)}</b></span>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((a) => {
          const problem = balanceProblem(a);
          return (
            <div key={a.id} className={cn("rounded-2xl border bg-card p-3.5 min-w-0", !a.is_active && "opacity-60")}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{a.nickname}{!a.is_active && <span className="text-xs font-normal text-muted-foreground"> · 안 씀</span>}</p>
                  <p className="text-xs text-muted-foreground truncate">{a.company_name}{a.branch ? ` · ${a.branch}` : ""}</p>
                </div>
                <p className="shrink-0 text-[11px] text-muted-foreground tabular-nums text-right">{a.bank_name}<br />{a.account_number_masked}</p>
              </div>
              <p className="mt-2 text-xl font-extrabold tabular-nums break-all">{won(a.balance)}</p>
              <p className="text-[11px] text-muted-foreground">{a.last_tx_at ? `마지막 거래 ${at(a.last_tx_at)}` : `${a.opening_date} 기초 잔액이에요. 거래가 아직 없어요`}</p>
              {problem && <p className="mt-2 flex gap-1.5 text-xs text-amber-700 dark:text-amber-300"><TriangleAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span>{problem}. NH 엑셀을 올리면 빠진 거래가 채워져요.</span></p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
