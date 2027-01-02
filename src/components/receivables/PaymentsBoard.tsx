import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchField } from "@/components/page/PageParts";
import { db } from "@/components/partReceipts/receiptData";
import { PaymentSlipDialog } from "@/components/receivables/PaymentSlipDialog";
import { invalidateReceivables, kstToday } from "@/components/receivables/receivableData";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { fetchAllRows } from "@/lib/pagination";
import { groupPaymentSlips, quickRanges, slipTotals, type PaymentRow } from "@/lib/paymentSlips";
import { cn } from "@/lib/utils";
import { toastDeleted } from "@/components/trash/undoDelete";

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");

const WALKIN = "현장 손님";
type Raw = Omit<PaymentRow, "customer_id" | "customer_name"> & { finance_records: { customer_id: string | null; customers: { name: string } | null } };

/** 「입금 내역」: 천년경영 입금 검색처럼 기간의 입금전표(입금·할인)를 한 줄씩, 합계·엑셀·지우기 */
export function PaymentsBoard({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const today = kstToday();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const { data: staff = [] } = useStaffDirectory();
  const nameOf = (uid: string | null) => staff.find((s) => s.user_id === uid)?.name ?? "";

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["payment-slips", from, to],
    queryFn: async () => {
      const raw = await fetchAllRows<Raw>((a, b) => db.from("finance_payments")
        .select("id, amount, paid_date, method, notes, is_discount, bank_account, batch_id, created_by, created_at, finance_records!inner(customer_id, record_type, customers(name))")
        .eq("finance_records.record_type", "receivable").gte("paid_date", from).lte("paid_date", to)
        .order("paid_date", { ascending: false }).order("created_at", { ascending: false }).range(a, b));
      // 이름 없이 고객 번호만 오면 고객 없는 판매의 「현장 손님」 계정이다 (열어 볼 고객 화면이 없다)
      return raw.map(({ finance_records: f, ...p }) => ({ ...p, customer_id: f?.customers ? f.customer_id : null, customer_name: f?.customers?.name ?? (f?.customer_id ? WALKIN : null) }));
    },
  });
  const slips = useMemo(() => {
    const t = q.trim();
    return groupPaymentSlips(rows).filter((s) => !t || [s.customer_name, s.note, s.bank].some((v) => (v ?? "").includes(t)));
  }, [rows, q]);
  const tot = slipTotals(slips);

  const remove = async (firstId: string, name: string | null) => {
    if (!(await confirmAction(`${name ?? "고객"}님 입금전표(입금·할인 모두)를 지울까요? 미수금이 다시 늘어나요.`, "delete"))) return;
    const { error: e } = await db.rpc("delete_customer_payment", { p_payment: firstId });
    if (e) return toast.error(e.message);
    const refresh = () => { invalidateReceivables(qc); qc.invalidateQueries({ queryKey: ["payment-slips"] }); };
    refresh();
    toastDeleted("입금전표를 지웠어요", "finance_payments", firstId, refresh);
  };

  const exportXlsx = async () => {
    const XLSX = await import("xlsx"); // 엑셀 도구(약 430KB)는 누를 때만 받는다
    const ws = XLSX.utils.json_to_sheet(slips.map((s) => ({
      일자: s.date, 거래처: s.customer_name ?? "", 금액: s.amount, 할인: s.discount, 결제방법: s.method ?? "", 결제정보: s.bank ?? "", 비고: s.note ?? "", 처리: nameOf(s.created_by),
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "입금");
    XLSX.writeFile(wb, `입금내역_${from}_${to}.xlsx`);
  };

  if (error) return <p className="text-sm text-destructive">입금 내역을 불러오지 못했어요: {(error as Error).message}</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex w-full items-center gap-1.5 sm:w-auto">
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-11 min-w-0 flex-1 px-2 sm:w-40 sm:flex-none sm:px-3" aria-label="시작일" />
          <span className="text-muted-foreground">~</span>
          <Input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="h-11 min-w-0 flex-1 px-2 sm:w-40 sm:flex-none sm:px-3" aria-label="끝일" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {quickRanges(today).map((r) => (
            <button key={r.label} type="button" aria-pressed={from === r.from && to === r.to} onClick={() => { setFrom(r.from); setTo(r.to); }}
              className={cn("h-9 px-3 rounded-full border text-sm", from === r.from && to === r.to ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>{r.label}</button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" className="h-11 rounded-xl gap-1.5" onClick={exportXlsx} disabled={!slips.length}><Download className="h-4 w-4" />엑셀</Button>
          {canManage && <Button className="h-11 rounded-xl px-5 gap-1" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />입금 등록</Button>}
        </div>
      </div>
      <SearchField value={q} onChange={setQ} placeholder="거래처·비고·통장으로 찾기" className="max-w-md" />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[["입금 건수", `${tot.count}건`, ""], ["입금 합계", `${won(tot.amount)}원`, "text-sky-700 dark:text-sky-300"], ["할인 합계", `${won(tot.discount)}원`, ""]].map(([l, v, tone]) => (
          <div key={l} className={cn("min-w-0 rounded-3xl border border-border/70 bg-card card-shadow p-4", l === "입금 합계" && "order-first col-span-2 sm:order-none sm:col-span-1")}>
            <p className="text-xs sm:text-sm text-muted-foreground">{l}</p>
            <p className={cn("mt-1.5 text-lg sm:text-2xl font-extrabold tabular-nums break-words", tone)}>{isLoading ? "–" : v}</p>
          </div>
        ))}
      </div>

      {isLoading ? <Skeleton className="h-48 rounded-3xl" /> : (
        <div className="rounded-3xl border border-border/70 bg-card card-shadow overflow-hidden">
          <table className="hidden lg:table w-full text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr><th className="text-left font-medium px-4 py-2.5">일자</th><th className="text-left font-medium px-3">거래처</th><th className="text-right font-medium px-3">금액</th>
                <th className="text-right font-medium px-3">할인</th><th className="text-left font-medium px-3">결제방법</th><th className="text-left font-medium px-3">결제정보</th>
                <th className="text-left font-medium px-3">비고</th><th className="text-left font-medium px-3">처리</th><th className="w-12" /></tr>
            </thead>
            <tbody className="divide-y">
              {slips.map((s) => (
                <tr key={s.key}>
                  <td className="px-4 py-2.5 tabular-nums">{s.date}</td>
                  <td className="px-3">{s.customer_id ? <Link to={`/customers/${s.customer_id}`} className="font-semibold hover:text-primary">{s.customer_name}</Link> : s.customer_name ?? "–"}</td>
                  <td className="px-3 text-right tabular-nums font-semibold">{won(s.amount)}</td>
                  <td className="px-3 text-right tabular-nums">{s.discount ? won(s.discount) : ""}</td>
                  <td className="px-3">{s.method === "계좌이체" ? "통장" : s.method ?? ""}</td>
                  <td className="px-3 text-muted-foreground">{s.bank ?? ""}</td>
                  <td className="px-3 text-muted-foreground max-w-[14rem] truncate">{s.note ?? ""}</td>
                  <td className="px-3 text-muted-foreground">{nameOf(s.created_by)}</td>
                  <td className="px-2">{canManage && s.customer_name !== WALKIN && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="입금전표 지우기" onClick={() => void remove(s.firstId, s.customer_name)}><Trash2 className="h-4 w-4" /></Button>}</td>
                </tr>
              ))}
            </tbody>
            {slips.length > 0 && (
              <tfoot className="bg-emerald-500/10 font-bold"><tr><td className="px-4 py-2.5">합계</td><td className="px-3">{tot.count}건</td><td className="px-3 text-right tabular-nums">{won(tot.amount)}</td><td className="px-3 text-right tabular-nums">{won(tot.discount)}</td><td colSpan={5} /></tr></tfoot>
            )}
          </table>
          <ul className="lg:hidden divide-y">
            {slips.map((s) => (
              <li key={s.key} className="flex items-center gap-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2"><span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">{s.date.slice(5)}</span>
                    {s.customer_id ? <Link to={`/customers/${s.customer_id}`} className="font-semibold truncate">{s.customer_name}</Link> : <span>{s.customer_name ?? "–"}</span>}</p>
                  <p className="text-xs text-muted-foreground truncate">{[s.method === "계좌이체" ? "통장" : s.method, s.bank, s.note, nameOf(s.created_by)].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <p className="font-bold">{won(s.amount)}원</p>
                  {s.discount > 0 && <p className="text-[11px] text-muted-foreground">할인 {won(s.discount)}</p>}
                </div>
                {canManage && s.customer_name !== WALKIN && <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label="입금전표 지우기" onClick={() => void remove(s.firstId, s.customer_name)}><Trash2 className="h-4 w-4" /></Button>}
              </li>
            ))}
          </ul>
          {slips.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">이 기간에 앱에서 받은 입금이 없어요</p>}
        </div>
      )}
      <p className="text-xs text-muted-foreground">앱에서 처리한 입금전표예요 (입금 문자로 들어온 입금 포함). 천년경영에서만 넣은 입금은 천년경영 원장에서 봐요.</p>
      {canManage && <PaymentSlipDialog open={adding} onOpenChange={setAdding} />}
    </div>
  );
}
