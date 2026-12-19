import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, ReceiptText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { bookLines } from "@/lib/customerLedger";
import { fetchAllRows } from "@/lib/pagination";
import { accountLabel, repairAccount, receivablesPath } from "@/lib/serviceLinks";
import { useCustomerFamily } from "./familyData";
import { useLedgerSwitchDate } from "@/components/receivables/receivableData";

async function readPosting(repairId: string, switchDate: string | null) {
  const rows = await fetchAllRows((from, to) =>
    supabase
      .from("ledger_entries")
      .select("id, book, customer_id, for_customer_id, entry_date, kind, item_name, total_amount, is_free")
      .eq("book", "app")
      .eq("origin_type", "repair")
      .eq("origin_id", repairId)
      .order("source_key")
      .order("id")
      .range(from, to),
  );
  const { rows: lines } = bookLines(rows, switchDate);
  const account = repairAccount(lines);
  if (!account) return null;
  const { accountId, billedId } = account;
  const { data, error } = await supabase
    .from("customers")
    .select("id, name")
    .in("id", [...new Set([accountId, billedId])]);
  if (error) throw error;
  const names = new Map(data.map((c) => [c.id, c.name]));
  if (!names.has(accountId) || !names.has(billedId)) return null;
  return { ...account, lines, accountName: names.get(accountId), billedName: names.get(billedId) };
}

interface Props {
  repair: { id: string; repair_date: string; stock_repair?: boolean | null };
}

function PostingDetails({ repair, close }: Props & { close: () => void }) {
  const { data: switchDate, isLoading: loadingDate } = useLedgerSwitchDate();
  const legacy = !!switchDate && repair.repair_date < switchDate;
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["repair-posting", repair.id, switchDate],
    enabled: !loadingDate && !legacy,
    queryFn: () => readPosting(repair.id, switchDate ?? null),
    staleTime: 0,
    gcTime: 0,
  });
  const family = useCustomerFamily(data?.accountId);
  if (loadingDate || isFetching) return <p role="status">거래 원장을 확인하고 있어요.</p>;
  if (legacy) return <p>장부 전환일({switchDate}) 이전 수리예요. 천년경영 원장에서 당시 거래를 확인해 주세요.</p>;
  if (isError)
    return (
      <p role="alert">
        원장을 확인하지 못했어요.{" "}
        <button className="underline" onClick={() => void refetch()}>
          다시 시도
        </button>
      </p>
    );
  if (!data) return <p>이 수리와 연결된 원장을 찾지 못했어요. 거래 원장에서 청구처와 날짜를 확인해 주세요.</p>;
  const balance = accountLabel(family.data?.outstanding[data.accountId]);
  return (
    <>
      <div className="rounded-2xl bg-gradient-to-br from-[#15264e] to-[#3448bb] text-white p-4 space-y-3">
        <p className="text-sm break-words">
          {data.billedName} 청구{data.billedId !== data.accountId && " · " + data.accountName + " 대표 장부"}
        </p>
        <div className="flex justify-between flex-wrap gap-2 items-baseline">
          <span className="text-sm">이 수리 청구액</span>
          <strong className="text-xl tabular-nums">{data.amount.toLocaleString("ko-KR") + "원"}</strong>
        </div>
        <div className="border-t border-white/20 pt-3 flex justify-between flex-wrap gap-2 items-baseline">
          <span className="text-sm">
            {balance.label === "장부" ? "장부 전체 잔액" : "장부 전체 " + balance.label}
          </span>
          <strong className="tabular-nums">
            {family.isError ? "조회 실패" : family.isLoading ? "조회 중" : balance.amount}
          </strong>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        입금은 장부 단위로 반영돼요. 전체 잔액에는 다른 거래도 포함돼요.
      </p>
      <ul className="divide-y text-sm">
        {data.lines.map((line) => (
          <li key={line.id} className="flex justify-between gap-3 py-2">
            <span className="min-w-0 [overflow-wrap:anywhere]">{line.item_name}</span>
            <span className="shrink-0 tabular-nums">
              {line.is_free
                ? "무상"
                : line.kind === "sale"
                  ? Number(line.total_amount).toLocaleString("ko-KR") + "원"
                  : "메모"}
            </span>
          </li>
        ))}
      </ul>
      <Link
        onClick={close}
        to={receivablesPath(data.accountId)}
        className="flex items-center justify-center rounded-xl bg-primary text-primary-foreground px-3 py-3 text-sm font-semibold"
      >
        {data.accountName} 미수금 보기
        <ChevronRight className="h-4 w-4 shrink-0" />
      </Link>
    </>
  );
}

export function RepairAccountButton({ repair }: Props) {
  const [open, setOpen] = useState(false);
  if (repair.stock_repair) return null;
  return (
    <div className="mt-1 print:hidden" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-primary hover:underline"
        onClick={() => setOpen(true)}
      >
        <ReceiptText className="h-4 w-4" />
        청구·미수금
        <ChevronRight className="h-3.5 w-3.5" />
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-h-[80dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader>
              <DialogTitle>청구·미수금</DialogTitle>
              <DialogDescription>{repair.repair_date} 수리의 거래 원장</DialogDescription>
            </DialogHeader>
            <PostingDetails repair={repair} close={() => setOpen(false)} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
