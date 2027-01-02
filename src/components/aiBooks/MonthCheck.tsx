import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Check, ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Warn } from "@/components/accounting/AccParts";
import { useCloseState } from "@/components/accounting/closeData";
import { useBankAccounts } from "@/components/bank/bankData";
import { db } from "@/components/purchases/purchaseData";
import { monthChecks } from "@/lib/aiBooks";
import { callRpc } from "@/lib/callRpc";
import { addDaysKst, todayKst } from "@/lib/kstDate";
import type { ManualList } from "@/lib/ledgerBooks";
import { CLOSE_CHECKS, type ClosePreview } from "@/lib/monthClose";
import { Empty } from "./AskCard";

/** 이달 점검: 빠진 자료와 남은 일을 위에서부터 하나씩 (AI 없이 전산이 센다) */
export function MonthCheck({ bank }: { bank: boolean }) {
  const today = todayKst(), close = useCloseState(), start = close.data?.switch_date, accounts = useBankAccounts();
  const q = useQuery({
    queryKey: ["accounting-close-preview", "ai-books", today], enabled: !!start, staleTime: 30_000,
    queryFn: async () => {
      const through = addDaysKst(-1), ready = through >= start!;
      const [pre, inv, w, d] = await Promise.all([
        ready ? callRpc<ClosePreview>("accounting_close_preview", { p_through: through }) : null,
        db.from("tax_invoices").select("write_date").order("write_date", { ascending: false }).limit(1).then((r: { data: { write_date: string }[] | null; error: Error | null }) => { if (r.error) throw r.error; return r.data?.[0]?.write_date ?? null; }),
        ...(["waiting", "draft"] as const).map((status) => callRpc<ManualList>("gl_manual_list", { p: { from: start, to: today, status, limit: 1 } })),
      ]);
      return { pre, invoice: inv as string | null, waiting: w.n, draft: d.n };
    },
  });
  const error = close.error ?? q.error ?? (bank ? accounts.error : null);
  if (error) return <Warn>점검할 것을 세지 못했어요: {(error as Error).message}</Warn>;
  if (!q.data || (bank && !accounts.data)) return <Skeleton className="h-56 rounded-3xl" />;
  const list = monthChecks({
    today, banks: bank ? (accounts.data ?? []).filter((a) => a.is_active).map((a) => ({ name: a.nickname, last: a.last_tx_at ? new Date(Date.parse(a.last_tx_at) + 9 * 3600_000).toISOString().slice(0, 10) : null })) : [],
    invoice: q.data.invoice, waiting: q.data.waiting, draft: q.data.draft, checks: CLOSE_CHECKS.map((c) => ({ ...c, ...(c.key === "bank_out_pending" && bank ? { hint: "AI 경리가 무슨 돈인지 먼저 보고 물어봐요", to: "/ai-books?tab=bank" } : {}), n: Number(q.data!.pre?.checks?.[c.key]) || 0 })),
  });
  if (!list.length) return <Empty><Check className="mx-auto mb-2 h-6 w-6 text-emerald-600" />빠진 것이 없어요. 달이 끝나면 세무·마감의 「월마감」에서 잠그면 돼요.</Empty>;
  return (
    <ol className="divide-y overflow-hidden rounded-3xl border bg-card">{list.map((c, i) => (
      <li key={c.key}><Link to={c.to} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-muted/50">
        <span className="w-5 shrink-0 text-center text-sm font-bold text-muted-foreground tabular-nums">{i + 1}</span>
        <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold [word-break:keep-all]">{c.title}</span><span className="block text-xs text-muted-foreground [word-break:keep-all]">{c.why}</span></span>
        <span className="hidden shrink-0 text-sm text-primary sm:block">{c.button}</span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </Link></li>
    ))}</ol>
  );
}
