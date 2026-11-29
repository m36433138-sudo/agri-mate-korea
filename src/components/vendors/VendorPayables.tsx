import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { db } from "@/components/partReceipts/receiptData";
import { Banknote, FileText, Plus, Trash2 } from "lucide-react";

export type VendorBalance = {
  vendor_id: string; purchased: number; paid: number; balance: number; last_purchase: string | null; last_paid: string | null;
  statement_balance: number | null; statement_date: string | null;
};
const won = (n: number | null | undefined) => (n == null ? "-" : `${Math.round(Number(n)).toLocaleString("ko-KR")}원`);
const kst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 거래처별 미지급 잔액 = 기초 + 외상 매입 명세서 − 입금 */
export function useVendorBalances() {
  return useQuery({
    queryKey: ["vendor-balances"],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("vendor_balances");
      if (error) throw new Error(error.message);
      const rows = ((data ?? []) as VendorBalance[]).map((r) => ({
        ...r, purchased: Number(r.purchased), paid: Number(r.paid), balance: Number(r.balance), statement_balance: r.statement_balance == null ? null : Number(r.statement_balance),
      }));
      return new Map(rows.map((r) => [r.vendor_id, r]));
    },
  });
}

type Payment = { id: string; paid_date: string; amount: number; method: string | null; notes: string | null };
type Receipt = { id: string; doc_date: string | null; doc_number: string | null; total_amount: number | null; payment_status: "외상" | "결제완료"; statement_balance: number | null; status: string; branch: string; photo_paths: string[] | null; source: string };

/** 거래처 상세: 미지급 잔액, 입금 기록, 매입 명세서(외상/결제완료) */
export function VendorPayables({ vendor }: { vendor: { id: string; name: string; opening_balance?: number | null; opening_date?: string | null } }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: balances, isLoading } = useVendorBalances();
  const b = balances?.get(vendor.id);
  const refresh = () => ["vendor-balances", "vendor-payments", "vendor-receipts", "vendor"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const { data: payments = [] } = useQuery({
    queryKey: ["vendor-payments", vendor.id],
    queryFn: async () => {
      const { data, error } = await db.from("vendor_payments").select("id, paid_date, amount, method, notes").eq("vendor_id", vendor.id).order("paid_date", { ascending: false }).limit(200);
      if (error) throw new Error(error.message);
      return (data ?? []).map((p: Payment) => ({ ...p, amount: Number(p.amount) })) as Payment[];
    },
  });
  const { data: receipts = [] } = useQuery({
    queryKey: ["vendor-receipts", vendor.id],
    queryFn: async () => {
      const { data, error } = await db.from("part_receipts").select("id, doc_date, doc_number, total_amount, payment_status, statement_balance, status, branch, photo_paths, source")
        .eq("vendor_id", vendor.id).order("doc_date", { ascending: false }).limit(200);
      if (error) throw new Error(error.message);
      return (data ?? []) as Receipt[];
    },
  });

  const [pay, setPay] = useState({ paid_date: kst(), amount: "", method: "계좌이체", notes: "" });
  const addPay = useMutation({
    mutationFn: async () => {
      const { error } = await db.from("vendor_payments").insert({ vendor_id: vendor.id, paid_date: pay.paid_date, amount: Number(pay.amount), method: pay.method || null, notes: pay.notes.trim() || null });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast({ title: `${vendor.name}에 ${won(Number(pay.amount))} 입금을 기록했어요` }); setPay({ ...pay, amount: "", notes: "" }); refresh(); },
    onError: (e: Error) => toast({ title: "기록하지 못했어요", description: e.message, variant: "destructive" }),
  });
  const delPay = useMutation({
    mutationFn: async (id: string) => { const { error } = await db.from("vendor_payments").delete().eq("id", id); if (error) throw new Error(error.message); },
    onSuccess: refresh,
  });
  const setStatus = useMutation({
    mutationFn: async ({ id, s }: { id: string; s: Receipt["payment_status"] }) => { const { error } = await db.from("part_receipts").update({ payment_status: s }).eq("id", id); if (error) throw new Error(error.message); },
    onSuccess: refresh,
  });
  const [opening, setOpening] = useState<{ amount: string; date: string } | null>(null);
  const saveOpening = async () => {
    if (!opening) return;
    const { error } = await db.from("vendors").update({ opening_balance: Number(opening.amount) || 0, opening_date: opening.date || null }).eq("id", vendor.id);
    if (error) { toast({ title: "저장하지 못했어요", description: error.message, variant: "destructive" }); return; }
    setOpening(null); refresh();
  };

  const diff = b?.statement_balance != null ? b.statement_balance - b.balance : null;
  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-border/70 bg-card card-shadow p-4 sm:p-5 space-y-3">
        <h2 className="font-bold flex items-center gap-2"><Banknote className="h-5 w-5 text-primary" /> 미지급 (우리가 줄 돈)</h2>
        {isLoading ? <Skeleton className="h-20 rounded-2xl" /> : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              ["기초 잔액", won(vendor.opening_balance ?? 0), vendor.opening_date ? `${vendor.opening_date} 기준` : "기준일 없음"],
              ["외상 매입", won(b?.purchased), b?.last_purchase ? `최근 ${b.last_purchase}` : "명세서 없음"],
              ["입금", won(b?.paid), b?.last_paid ? `최근 ${b.last_paid}` : "입금 기록 없음"],
              ["남은 미지급", won(b?.balance ?? vendor.opening_balance ?? 0), "기초 + 외상 매입 − 입금"],
            ].map(([l, v, s], i) => (
              <div key={l} className={cn("rounded-2xl px-3 py-2.5", i === 3 ? "bg-primary/10" : "bg-muted/50")}>
                <p className="text-[11px] text-muted-foreground">{l}</p>
                <p className={cn("font-extrabold tabular-nums", i === 3 ? "text-xl text-primary" : "text-lg")}>{v}</p>
                <p className="text-[11px] text-muted-foreground">{s}</p>
              </div>
            ))}
          </div>
        )}
        {b?.statement_balance != null && (
          <p className={cn("text-sm rounded-2xl px-3 py-2", diff ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300")}>
            업체 명세서에 찍힌 잔액 <b>{won(b.statement_balance)}</b> ({b.statement_date})
            {diff ? ` · 우리 계산과 ${won(Math.abs(diff))} ${diff > 0 ? "더 많아요 (빠진 명세서나 입금 확인)" : "적어요 (입금 기록 확인)"}` : " · 우리 계산과 같아요"}
          </p>
        )}
        {opening ? (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border p-2">
            <span className="text-sm">기초 잔액</span>
            <Input className="w-36" inputMode="numeric" value={opening.amount} onChange={(e) => setOpening({ ...opening, amount: e.target.value.replace(/[^\d-]/g, "") })} placeholder="예: 1500000" />
            <Input className="w-40" type="date" value={opening.date} onChange={(e) => setOpening({ ...opening, date: e.target.value })} />
            <Button size="sm" onClick={saveOpening}>저장</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpening(null)}>취소</Button>
            <p className="text-xs text-muted-foreground w-full">이 날짜까지의 남은 금액을 넣으면, 그 뒤 명세서·입금만 더하고 빼요.</p>
          </div>
        ) : <Button variant="outline" size="sm" onClick={() => setOpening({ amount: String(vendor.opening_balance ?? 0), date: vendor.opening_date ?? kst() })}>기초 잔액 설정</Button>}
      </section>

      <section className="rounded-3xl border border-border/70 bg-card card-shadow p-4 sm:p-5 space-y-3">
        <h2 className="font-bold">입금 기록 (언제 얼마 보냈는지)</h2>
        <div className="flex flex-wrap gap-2">
          <Input type="date" className="w-40" value={pay.paid_date} onChange={(e) => setPay({ ...pay, paid_date: e.target.value })} />
          <Input className="w-36" inputMode="numeric" placeholder="금액" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/[^\d-]/g, "") })} />
          <Input className="w-28" placeholder="방법" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} />
          <Input className="flex-1 min-w-[10rem]" placeholder="메모 (예: 11월분)" value={pay.notes} onChange={(e) => setPay({ ...pay, notes: e.target.value })} />
          <Button className="gap-1" disabled={!Number(pay.amount) || addPay.isPending} onClick={() => addPay.mutate()}><Plus className="h-4 w-4" /> 입금 기록</Button>
        </div>
        <ul className="divide-y rounded-2xl border">
          {payments.length === 0 ? <li className="p-3 text-sm text-muted-foreground">입금 기록이 없어요</li> : payments.map((p) => (
            <li key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="tabular-nums w-24 shrink-0">{p.paid_date}</span>
              <span className="font-semibold tabular-nums">{won(p.amount)}</span>
              <span className="text-muted-foreground truncate flex-1">{[p.method, p.notes].filter(Boolean).join(" · ")}</span>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { if (confirm("이 입금 기록을 지울까요?")) delPay.mutate(p.id); }} aria-label="지우기"><Trash2 className="h-3.5 w-3.5" /></Button>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-3xl border border-border/70 bg-card card-shadow p-4 sm:p-5 space-y-3">
        <h2 className="font-bold">매입 명세서</h2>
        <p className="text-xs text-muted-foreground">지출 관리에서 올린 부품 매입 명세서예요. 카드·현금으로 바로 낸 것은 「결제 완료」로 바꾸면 미지급에서 빠져요.</p>
        <ul className="divide-y rounded-2xl border">
          {receipts.length === 0 ? <li className="p-3 text-sm text-muted-foreground">명세서가 없어요</li> : receipts.map((r) => (
            <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm flex-wrap">
              <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="tabular-nums w-24 shrink-0">{r.doc_date ?? "-"}</span>
              <span className="text-muted-foreground truncate flex-1 min-w-0">{r.doc_number ?? (r.source === "yanmar" ? "얀마 명세서" : "명세서")} · {r.branch}{r.photo_paths?.length ? ` · 입고 사진 ${r.photo_paths.length}장` : ""}{r.status === "done" ? " · 입고 완료" : " · 입고 대기"}</span>
              <span className="font-semibold tabular-nums">{won(r.total_amount)}</span>
              <button type="button" onClick={() => setStatus.mutate({ id: r.id, s: r.payment_status === "외상" ? "결제완료" : "외상" })}
                className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", r.payment_status === "외상" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300")}>
                {r.payment_status}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
