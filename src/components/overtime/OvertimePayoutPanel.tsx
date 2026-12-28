import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Banknote, Check, Loader2, PenLine, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FilterChips } from "@/components/page/PageParts";
import { callRpc } from "@/lib/callRpc";
import {
  isMyName, matchesPayout, payoutState, signatureOf, wonText,
  type PayoutFilter, type PayoutRow, type PayoutState, type Signature,
} from "@/lib/payoutSheet";
import { cn } from "@/lib/utils";
import { LoadFailed, Notice, hm } from "./OvertimeParts";
import { SignDialog } from "./SignDialog";
import { invokePayout, usePayoutMe, usePayoutRows, usePayoutSignatures, usePayoutTabs } from "./overtimeData";

type Item = { row: PayoutRow; sig: Signature | null; st: PayoutState; mine: boolean };
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" }) : "");
const tag = "rounded-full px-2 py-0.5 text-[11px] font-semibold";
const GREEN = "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
const AMBER = "bg-amber-500/15 text-amber-700 dark:text-amber-300";
const GREY = "bg-foreground/[0.07] text-muted-foreground";

function SignTag({ st }: { st: PayoutState }) {
  return st.sign === "signed" ? <span className={cn(tag, GREEN)}>서명함</span> : st.sign === "changed" ? <span className={cn(tag, AMBER)}>금액이 바뀜 · 다시 서명</span>
    : st.sign === "sheet" ? <span className={cn(tag, GREY)}>시트에 사인 표시</span> : <span className={cn(tag, AMBER)}>서명 전</span>;
}
function PayTag({ st }: { st: PayoutState }) {
  return st.pay === "paid" ? <span className={cn(tag, GREEN)}>지급함</span> : st.pay === "none" ? <span className={cn(tag, GREY)}>지급 전</span> : <span className={cn(tag, GREY)}>{st.pay === "old" ? "예전 지급 표시" : "시트에 지급 표시"}</span>;
}

function PayoutCard({ it, isAdmin, busy, onSign, onPay, onSync }: { it: Item; isAdmin: boolean; busy: boolean; onSign: () => void; onPay: (paid: boolean) => void; onSync: () => void }) {
  const { row, sig, st, mine } = it;
  const lag = st.sheetLag.filter((k) => isAdmin || k === "signed");
  return (
    <li className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold">{row.name}</p>
          <p className="text-xs tabular-nums text-muted-foreground">{row.periodStart || "-"} ~ {row.periodEnd || "-"}</p>
        </div>
        <p className="shrink-0 text-xl font-bold tabular-nums">{wonText(row.total)}</p>
      </div>
      <p className="text-[13px] tabular-nums text-muted-foreground">
        연장 {row.hours == null ? "-" : hm(Math.round(row.hours * 60))} · 추가수당 {wonText(row.amount)}{row.bonus ? ` · 보너스 ${wonText(row.bonus)}` : ""}
      </p>
      <div className="flex flex-wrap items-center gap-1.5"><SignTag st={st} /><PayTag st={st} /></div>
      {(sig?.signed_at || st.pay === "paid" || st.pay === "old") && (
        <div className="flex items-center gap-3 text-xs leading-relaxed text-muted-foreground">
          {sig?.signature_data && <img src={sig.signature_data} alt={`${row.name} 서명`} className="h-11 w-20 shrink-0 rounded-lg border bg-white object-contain p-0.5" />}
          <div className="min-w-0">
            {sig?.signed_at && <p>{day(sig.signed_at)} 서명{st.sign === "changed" && <> (그때 금액 <b className="text-foreground">{wonText(sig.total_amount == null ? null : Number(sig.total_amount))}</b>)</>}</p>}
            {st.pay === "paid" && <p>{day(sig!.paid_at)} 지급{sig!.paid_by_name && ` · ${sig!.paid_by_name} 체크`}</p>}
            {st.pay === "old" && <p>예전에는 서명하면 지급 표시도 같이 켜졌어요{isAdmin ? ". 정말 지급했으면 「지급했어요」를 눌러 주세요" : ""}</p>}
          </div>
        </div>
      )}
      {st.paidChanged && <Notice tone="warn">지급했다고 체크한 뒤 금액이 바뀌었어요 ({wonText(Number(sig!.paid_amount))} → {wonText(row.total)}).{isAdmin && " 차액을 맞춘 뒤 다시 「지급했어요」를 눌러 주세요."}</Notice>}
      {(mine || isAdmin) && (
        <div className="flex flex-wrap gap-2">
          {mine && st.sign !== "signed" && (
            <Button className="h-11 flex-1 gap-1.5 rounded-xl sm:flex-none" disabled={busy} onClick={onSign}><PenLine className="h-4 w-4" />{st.sign === "changed" ? "바뀐 금액으로 다시 서명" : "금액 확인하고 서명"}</Button>
          )}
          {isAdmin && (st.pay !== "paid" || st.paidChanged) && (
            <Button variant={st.sign === "signed" ? "default" : "outline"} className={cn("h-11 flex-1 gap-1.5 rounded-xl sm:flex-none", st.sign !== "signed" && "bg-card")} disabled={busy} onClick={() => onPay(true)}><Banknote className="h-4 w-4" />지급했어요</Button>
          )}
          {isAdmin && st.pay === "paid" && <Button variant="outline" className="h-11 rounded-xl bg-card" disabled={busy} onClick={() => onPay(false)}>지급 표시 풀기</Button>}
          {lag.length > 0 && (mine || isAdmin) && (
            <Button variant="outline" className="h-11 gap-1.5 rounded-xl bg-card" disabled={busy} onClick={onSync}><RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} />시트 칸에도 표시</Button>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * 「인사관리」 시트의 달별 초과수당을 확인하고 서명한다. 서명(본인)과 지급(관리자)은 따로다.
 * 누구에게 무엇을 줄지는 서버가 정한다: hr-overtime-sheet 가 본인 줄만 보내고, 서명·지급은 0139 의 함수로만 적는다.
 * 옛 함수가 게시돼 있는 동안에는 모든 줄이 오므로 화면에서도 본인 줄만 남긴다.
 */
export default function OvertimePayoutPanel({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState("");
  const [filter, setFilter] = useState<PayoutFilter>("all");
  const [signing, setSigning] = useState<Item | null>(null);
  const [paying, setPaying] = useState<{ it: Item; paid: boolean } | null>(null);
  const { me, isLoading: meLoading } = usePayoutMe();
  const tabs = usePayoutTabs();
  const tab = picked && tabs.data?.includes(picked) ? picked : tabs.data?.[tabs.data.length - 1] ?? "";
  const rows = usePayoutRows(tab);
  const sigs = usePayoutSignatures(tab);
  useEffect(() => setFilter("all"), [tab]);

  const items = useMemo<Item[]>(() => {
    const all = rows.data ?? [];
    return all.map((row) => {
      const sig = signatureOf(row, sigs.data ?? [], all);
      return { row, sig, st: payoutState(row, sig), mine: isMyName(row.name, me) };
    }).filter((x) => isAdmin || x.mine);
  }, [rows.data, sigs.data, me, isAdmin]);
  const shown = items.filter((x) => matchesPayout(filter, x.st));
  const count = (f: PayoutFilter) => items.filter((x) => matchesPayout(f, x.st)).length;

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["hr-overtime-rows", tab] }), qc.invalidateQueries({ queryKey: ["hr-overtime-signatures", tab] })]);
  const args = (it: Item) => ({ tab, row_index: it.row.rowIndex, id: it.sig?.id ?? null, name: it.row.name, period_start: it.row.periodStart, period_end: it.row.periodEnd });
  // 시트의 지급·사인 칸. 옛 함수는 안 보낸 칸을 켜 버리므로 늘 두 칸 값을 다 보낸다 (새 함수는 직원의 지급 칸, 관리자의 사인 끄기를 무시한다)
  const mark = (it: Item, v: { signed: boolean; paid: boolean }) => invokePayout({ action: "markPaidAndSigned", tab, rowIndex: it.row.rowIndex, name: it.row.name, ...v }, "시트에 표시하지 못했어요");
  const sheetFail = (done: string) => (e: Error) => { toast.warning(`${done}. 시트 칸에는 아직 표시하지 못했어요`, { description: `${e.message} · 「시트 칸에도 표시」로 다시 할 수 있어요` }); return null; };

  const sign = useMutation({
    mutationFn: async ({ it, data }: { it: Item; data: string }) => {
      const r = await callRpc<{ already: boolean }>("sign_overtime_payout", { p: { ...args(it), hours: it.row.hours, amount: it.row.amount, bonus: it.row.bonus, total: it.row.total, signature: data } });
      const ok = await mark(it, { signed: true, paid: it.row.paidChecked }).catch(sheetFail("서명은 저장했어요"));
      if (ok) toast.success(r.already ? "이미 서명한 금액이에요" : "서명했어요", { description: "지급은 관리자가 따로 표시해요" });
    },
    onSuccess: () => setSigning(null),
    onError: (e: Error) => toast.error("서명하지 못했어요", { description: e.message }),
    onSettled: refresh,
  });
  const pay = useMutation({
    mutationFn: async ({ it, paid }: { it: Item; paid: boolean }) => {
      await callRpc("set_overtime_payout_paid", { p: { ...args(it), total: it.row.total, paid } });
      const ok = await mark(it, { paid, signed: it.row.signedChecked || !!it.sig?.signed_at }).catch(sheetFail(paid ? "지급했다고 표시했어요" : "지급 표시를 풀었어요"));
      if (ok) toast.success(paid ? `${it.row.name} 지급했다고 표시했어요` : `${it.row.name} 지급 표시를 풀었어요`);
    },
    onError: (e: Error) => toast.error("표시하지 못했어요", { description: e.message }),
    onSettled: refresh,
  });
  const sync = useMutation({
    mutationFn: (it: Item) => mark(it, { signed: it.row.signedChecked || !!it.sig?.signed_at, paid: isAdmin ? it.st.pay === "paid" || it.row.paidChecked : it.row.paidChecked }),
    onSuccess: () => toast.success("시트 칸에도 표시했어요"),
    onError: (e: Error) => toast.error("시트에 표시하지 못했어요", { description: e.message }),
    onSettled: refresh,
  });
  const busyRow = (sign.isPending && sign.variables?.it.row.rowIndex) || (pay.isPending && pay.variables?.it.row.rowIndex) || (sync.isPending && sync.variables?.row.rowIndex) || null;
  const failed = tabs.error ?? rows.error ?? sigs.error;
  const loading = tabs.isLoading || meLoading || (!!tab && (rows.isLoading || sigs.isLoading));

  return (
    <div className="space-y-4">
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        「인사관리」 시트에 정해진 초과수당이에요. {isAdmin ? "서명은 본인이 하고, 지급은 관리자가 「지급했어요」로 표시해요." : "금액을 보고 맞으면 서명해 주세요. 내 것만 보여요."}
      </p>
      {(tabs.data?.length ?? 0) > 0 && (
        <div className="flex items-center gap-2">
          <Select value={tab} onValueChange={setPicked}>
            <SelectTrigger aria-label="어느 달" className="h-11 w-full rounded-xl bg-card font-medium sm:w-56"><SelectValue placeholder="달 고르기" /></SelectTrigger>
            <SelectContent>{[...(tabs.data ?? [])].reverse().map((t) => <SelectItem key={t} value={t} className="min-h-10">{t}</SelectItem>)}</SelectContent>
          </Select>
          <Button variant="outline" className="h-11 w-11 shrink-0 rounded-xl bg-card p-0" onClick={() => void refresh()} disabled={rows.isFetching} aria-label="시트 다시 읽기" title="시트 다시 읽기"><RefreshCw className={cn("h-4 w-4", rows.isFetching && "animate-spin")} /></Button>
        </div>
      )}
      {loading ? <div className="space-y-2">{[1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}</div>
        : !isAdmin && !me ? <Notice tone="warn" title="이 계정에 직원 정보가 이어져 있지 않아요">관리자에게 「계정 관리」에서 내 직원 정보와 이 계정을 이어 달라고 말해 주세요.</Notice>
        : failed ? <LoadFailed what="초과수당을" error={failed} onRetry={() => { void tabs.refetch(); void refresh(); }} />
        : !tab || !items.length ? (
          <Notice title={isAdmin ? "시트에 적힌 초과수당이 없어요" : "내 이름으로 적힌 초과수당이 없어요"}>
            {isAdmin ? "「인사관리」 시트의 달별 탭에 「기사 이름」 머리글과 사람별 금액이 있어야 보여요."
              : <>{tab && "다른 달을 골라 보세요. "}금액이 있어야 하는데 안 보이면 시트에 이름이 「{me?.name}{me?.namesake && me.branch ? `(${me.branch})` : ""}」 그대로 적혀 있는지 관리자에게 확인해 주세요.</>}
          </Notice>
        ) : (
          <>
            {isAdmin && (
              <>
                <p className="rounded-2xl border bg-card px-4 py-3 text-sm tabular-nums">
                  <b>{items.length}명</b> · 서명 {items.filter((x) => x.st.sign === "signed").length}명 · 지급 {items.filter((x) => x.st.pay === "paid").length}명 · 합계 <b>{wonText(items.reduce((s, x) => s + (x.row.total ?? 0), 0))}</b>
                </p>
                <FilterChips<PayoutFilter> label="거르기" value={filter} onChange={setFilter} options={[
                  { value: "all", label: "모두", count: items.length }, { value: "unsigned", label: "서명 전", count: count("unsigned") },
                  { value: "unpaid", label: "지급 전", count: count("unpaid") }, { value: "changed", label: "금액 바뀜", count: count("changed") },
                ]} />
              </>
            )}
            {shown.length ? (
              <ul className="grid gap-3 lg:grid-cols-2">
                {shown.map((it) => (
                  <PayoutCard key={it.row.rowIndex} it={it} isAdmin={isAdmin} busy={busyRow === it.row.rowIndex}
                    onSign={() => setSigning(it)} onPay={(paid) => setPaying({ it, paid })} onSync={() => sync.mutate(it)} />
                ))}
              </ul>
            ) : <Notice>여기에 맞는 사람이 없어요.</Notice>}
          </>
        )}

      {signing && <SignDialog row={signing.row} before={signing.st.sign === "changed" ? signing.sig : null} saving={sign.isPending} onClose={() => setSigning(null)} onSign={(data) => { if (!sign.isPending) sign.mutate({ it: signing, data }); }} />}
      <AlertDialog open={!!paying} onOpenChange={(v) => !v && setPaying(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{paying?.paid ? `${paying.it.row.name} · ${wonText(paying.it.row.total)} 지급했어요?` : `${paying?.it.row.name} 지급 표시를 풀까요?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {paying?.paid
                ? <>돈을 보낸 뒤에 눌러 주세요. 앱이 돈을 보내지는 않아요.{paying.it.st.sign !== "signed" && " 아직 본인 서명이 없어요."}</>
                : "서명은 그대로 남아요. 시트의 지급 칸도 같이 꺼요."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (paying && !pay.isPending) pay.mutate(paying); setPaying(null); }}>
              {pay.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}{paying?.paid ? "네, 지급했어요" : "풀기"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
