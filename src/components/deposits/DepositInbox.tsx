import { memo, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { formatPrice } from "@/lib/formatters";
import type { FinanceRecord } from "@/types/workspace";
import { outstandingOf, SOURCE_TYPE_LABELS } from "@/types/workspace";
import {
  allocateDeposit, confidenceOf, suggestMatches,
  type Allocation, type MatchCandidate, type OpenReceivable,
} from "@/lib/depositMatch";
import { useDeposits, fmtDepositTime, type BankDeposit } from "./useDeposits";
import { DepositPasteDialog } from "./DepositPasteDialog";
import { DepositSetupDialog } from "./DepositSetupDialog";
import { membersByHead, useFamilyMembers } from "@/components/customers/familyData";
import { useBankAccountLabels, usePartyCompanies, type BankAccountLabel } from "@/components/bank/bankData";
import { db } from "@/components/purchases/purchaseData";
import { CrossBadge } from "@/components/bank/BankParts";
import { CashTaxBadge } from "@/components/accounting/CashTaxBadge";
import { useTaxCash } from "@/components/accounting/taxCashData";
import type { CashTx } from "@/lib/taxCash";
import { todayKst } from "@/lib/kstDate";
import { useCloseState } from "@/components/accounting/closeData";
import { isCrossCompany } from "@/lib/bankReconcile";
import { ShowMore } from "@/components/page/PageParts";
import { Banknote, Check, ClipboardPaste, EyeOff, Settings2, Undo2 } from "lucide-react";

/** 장부 전환일 전이라 DB가 저절로 「처리됨」에 둔 입금 (0111 _bank_pre_note 와 같은 말) */
const PRE_NOTE = "장부 전환일 전 입금";
/** 처음에 보이는 줄 수 (나머지는 「더 보기」). 한꺼번에 다 그리면 대기 입금이 100건을 넘을 때 화면이 멈춘다 */
const PAGE = 20;
/** 미수가 남은 고객 묶음 — 줄마다 다시 만들지 않게 위에서 한 번만 만든다 */
type OwingCustomer = { id: string; name: string; total: number; rows: OpenReceivable[] };
const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);

const confClass = (score: number) =>
  score >= 90 ? "bg-green-500/15 text-green-700 dark:text-green-400" : score >= 60 ? "bg-blue-500/15 text-blue-700 dark:text-blue-400" : "bg-amber-500/15 text-amber-700 dark:text-amber-400";

function DepositInboxImpl({ finance, canManage, isAdmin }: { finance: FinanceRecord[]; canManage: boolean; isAdmin: boolean }) {
  const [tab, setTabOnly] = useState<"pending" | "done">("pending");
  const [shown, setShown] = useState(PAGE);
  const setTab = (t: "pending" | "done") => { setTabOnly(t); setShown(PAGE); };
  const [pasteOpen, setPasteOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const { data: deposits = [], isLoading } = useDeposits(tab);
  // 미수 함께: 대표 장부에 함께 적는 가족 이름으로 들어온 입금도 그 장부 후보로
  const { data: familyRows = [] } = useFamilyMembers();
  const familyOf = useMemo(() => membersByHead(familyRows), [familyRows]);
  const learned = useLearnedNames();
  const { data: accounts } = useBankAccountLabels();
  const { data: close } = useCloseState();
  const { data: tax } = useTaxCash(Number(todayKst().slice(0, 4)), deposits.some((d) => d.bank_transaction_id));
  const taxOf = (d: BankDeposit) => (d.bank_transaction_id ? tax?.byTx.get(d.bank_transaction_id) : undefined);

  const open: OpenReceivable[] = useMemo(
    () =>
      finance
        .filter((f) => f.record_type === "receivable" && !f.is_paid && outstandingOf(f) > 0)
        .map((f) => ({
          id: f.id, customer_id: f.customer_id, customer_name: f.customers?.name ?? null,
          outstanding: outstandingOf(f), due_date: f.due_date, created_at: f.created_at,
          label: f.documents?.title || f.notes || `${SOURCE_TYPE_LABELS[f.source_type] ?? "미수금"}`,
          aliases: f.customer_id ? (familyOf.get(f.customer_id) ?? []).map((m) => m.name) : undefined,
          learned: f.customer_id ? learned.get(f.customer_id) : undefined,
        })),
    [finance, familyOf, learned],
  );
  // 다른 사업자 통장: 통장을 아는 입금만, 추천 1순위(또는 처리한) 고객이 거래한 사업자와 견준다
  const suggested = useMemo(
    () => new Map(tab === "pending" ? deposits.map((d) => [d.id, suggestMatches({ amount: Number(d.amount), depositorName: d.depositor_name }, open)]) : []),
    [deposits, open, tab],
  );
  const { data: parties } = usePartyCompanies("customer", deposits.filter((d) => d.bank_account_id)
    .map((d) => (tab === "pending" ? suggested.get(d.id)?.[0]?.customerId : d.customer_id)).filter((x): x is string => !!x));
  const labelOf = useMemo(() => new Map(open.map((r) => [r.id, r])), [open]);
  const customers = useMemo(() => {
    const m = new Map<string, OwingCustomer>();
    for (const r of open) {
      if (!r.customer_id) continue;
      const g = m.get(r.customer_id) ?? { id: r.customer_id, name: r.customer_name ?? "-", total: 0, rows: [] };
      g.total += r.outstanding; g.rows.push(r); m.set(r.customer_id, g);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [open]);

  // 전환일 전이라 승인할 수 없는 입금 (천년경영 기간) — 한 번에 넘긴다
  const { clearPre } = useDepositActions();
  const pre = tab === "pending" && close?.switch_date ? deposits.filter((d) => kstDate(d.deposited_at) < close.switch_date!) : [];
  // 확인할 입금이 없으면 한 줄로 접는다 (문자 붙여넣기·처리됨은 그대로)
  const emptyPending = tab === "pending" && !isLoading && deposits.length === 0;
  return (
    <Card>
      <div className={`flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 ${emptyPending ? "" : "border-b border-border/40"}`}>
        <div className="flex items-center gap-2">
          <Banknote className="h-4 w-4 text-primary" />
          <span className="font-semibold text-sm">입금 확인</span>
          <div className="flex gap-1 ml-1">
            <Button size="sm" variant={tab === "pending" ? "secondary" : "ghost"} className="h-7" onClick={() => setTab("pending")}>
              대기{tab === "pending" && deposits.length > 0 ? ` ${deposits.length}` : ""}
            </Button>
            <Button size="sm" variant={tab === "done" ? "secondary" : "ghost"} className="h-7" onClick={() => setTab("done")}>처리됨</Button>
          </div>
          {emptyPending && <span className="text-xs text-muted-foreground">확인할 입금 없음</span>}
        </div>
        <div className="flex gap-2">
          {canManage && (
            <Button size="sm" variant="outline" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste className="h-4 w-4 mr-1" /> 문자 붙여넣기
            </Button>
          )}
          {isAdmin && (
            <Button size="sm" variant="ghost" onClick={() => setSetupOpen(true)} aria-label="자동 받기 설정">
              <Settings2 className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">자동 받기 설정</span>
            </Button>
          )}
        </div>
      </div>
      {canManage && pre.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border/40 bg-amber-500/10 px-4 sm:px-5 py-3 text-sm">
          <p className="min-w-0 flex-1 basis-60 text-amber-800 dark:text-amber-200">장부 전환일({close!.switch_date}) 전 입금이 <b>{pre.length}건</b> 있어요. 천년경영에 적는 돈이라 여기서는 승인하지 않아요.</p>
          <Button size="sm" variant="outline" disabled={clearPre.isPending} onClick={() => {
            if (confirm(`전환일 전 입금 ${pre.length}건(${formatPrice(pre.reduce((s, d) => s + Number(d.amount), 0))})을 「처리됨」으로 넘길까요?\n천년경영에 입금이 다 들어가 있는지 먼저 확인해 주세요. 넘긴 뒤에도 하나씩 되돌릴 수 있어요.`)) clearPre.mutate(pre);
          }}>한 번에 정리</Button>
        </div>
      )}
      {!emptyPending && <CardContent className="p-0 divide-y divide-border/40">
        {isLoading ? (
          <p className="p-6 text-center text-sm text-muted-foreground">불러오는 중...</p>
        ) : deposits.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {tab === "pending" ? "확인할 입금이 없어요. 입금 문자가 들어오면 여기에 떠요." : "처리한 입금이 없어요."}
          </p>
        ) : tab === "pending" ? (
          deposits.slice(0, shown).map((d) => (
            <PendingRow key={d.id} deposit={d} tax={taxOf(d)} switchDate={close?.switch_date ?? null} customers={customers} labelOf={labelOf} canManage={canManage} candidates={suggested.get(d.id) ?? NO_MATCHES} finance={finance}
              account={d.bank_account_id ? accounts?.get(d.bank_account_id) : undefined} parties={parties} />
          ))
        ) : (
          deposits.slice(0, shown).map((d) => <DoneRow key={d.id} deposit={d} tax={taxOf(d)} canManage={canManage}
            account={d.bank_account_id ? accounts?.get(d.bank_account_id) : undefined} parties={parties} />)
        )}
      </CardContent>}
      <ShowMore shown={shown} total={deposits.length} onMore={() => setShown((n) => n + PAGE)} />
      <DepositPasteDialog open={pasteOpen} onOpenChange={setPasteOpen} />
      {isAdmin && <DepositSetupDialog open={setupOpen} onOpenChange={setSetupOpen} />}
    </Card>
  );
}
/** 미수금 화면에서 검색어를 치는 동안 다시 그리지 않게 */
export const DepositInbox = memo(DepositInboxImpl);
const NO_MATCHES: MatchCandidate[] = [];

function useDepositActions() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const refresh = () => {
    ["bank-deposits", "finance", "customer-receivables", "bank-accounts", "bank-tx", "bank-learned", "tax-cash"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  };
  const approve = useMutation({
    mutationFn: async ({ id, allocations }: { id: string; allocations: Allocation[]; name: string }) => {
      const { error } = await (supabase as any).rpc("approve_bank_deposit", { _deposit_id: id, _allocations: allocations });
      if (error) throw error;
    },
    onSuccess: (_d, v) => { refresh(); toast({ title: `${v.name} 미수금에 입금 처리했어요` }); },
    onError: (e: any) => toast({ title: "승인하지 못했어요", description: e.message, variant: "destructive" }),
  });
  const ignore = useMutation({
    mutationFn: async (id: string) => {
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await (supabase as any).from("bank_deposits")
        .update({ status: "ignored", decided_by: auth.user?.id, decided_at: new Date().toISOString() }).eq("id", id).eq("status", "pending");
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast({ title: "미수금과 관계없는 입금으로 넘겼어요" }); },
    onError: (e: any) => toast({ title: "처리하지 못했어요", description: e.message, variant: "destructive" }),
  });
  const revert = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).rpc("revert_bank_deposit", { _deposit_id: id });
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast({ title: "다시 확인 대기로 돌렸어요", description: "넣었던 입금 기록도 지웠어요." }); },
    onError: (e: any) => toast({ title: "되돌리지 못했어요", description: e.message, variant: "destructive" }),
  });
  /** 장부 전환일 전 입금 여러 건을 「처리됨」으로 (적힌 메모가 있으면 그대로 둔다) */
  const clearPre = useMutation({
    mutationFn: async (rows: BankDeposit[]) => {
      const { data: auth } = await supabase.auth.getUser();
      const done = { status: "ignored", decided_by: auth.user?.id, decided_at: new Date().toISOString() };
      for (const [list, patch] of [[rows.filter((r) => !r.note), { ...done, note: PRE_NOTE }], [rows.filter((r) => r.note), done]] as const) {
        for (let i = 0; i < list.length; i += 100) {
          const { error } = await db.from("bank_deposits").update(patch).in("id", list.slice(i, i + 100).map((r) => r.id)).eq("status", "pending");
          if (error) throw error;
        }
      }
    },
    onSuccess: (_d, v) => { refresh(); toast({ title: `전환일 전 입금 ${v.length}건을 정리했어요`, description: "「처리됨」에서 볼 수 있어요." }); },
    onError: (e: Error) => { refresh(); toast({ title: "정리하지 못했어요", description: e.message, variant: "destructive" }); },
  });
  return { approve, ignore, revert, clearPre };
}

/** 전에 그 이름으로 들어온 돈을 승인해 준 고객 (0107을 적용하기 전이면 조용히 비운다) */
function useLearnedNames() {
  const { data } = useQuery({
    queryKey: ["bank-learned"], staleTime: 60_000, retry: false,
    queryFn: async () => {
      const { data: rows, error } = await db.from("counterparty_aliases").select("alias_norm, customer_id").not("customer_id", "is", null).limit(1000);
      if (error) throw new Error(error.message);
      const m = new Map<string, string[]>();
      for (const r of (rows ?? []) as { alias_norm: string; customer_id: string }[]) m.set(r.customer_id, [...(m.get(r.customer_id) ?? []), r.alias_norm]);
      return m;
    },
  });
  return data ?? NO_NAMES;
}
const NO_NAMES = new Map<string, string[]>();

/** 어느 통장으로 들어왔는지. 등록한 통장이면 통장 이름, 아니면 예전처럼 은행 이름 */
const AccountBadge = ({ deposit, account }: { deposit: BankDeposit; account?: BankAccountLabel }) =>
  <Badge variant="outline" className="text-xs max-w-full whitespace-normal break-words" title={account?.company_name}>{account?.nickname ?? deposit.bank}</Badge>;

/** 같은 고객에게 같은 금액을 앞뒤 7일 안에 손으로 이미 적었으면 그 날짜 */
function alreadyRecorded(finance: FinanceRecord[], customerId: string | null | undefined, amount: number, at: string): string | null {
  if (!customerId) return null;
  const t = Date.parse(at);
  for (const f of finance) {
    if (f.customer_id !== customerId) continue;
    for (const p of f.finance_payments ?? []) {
      if (!p.is_discount && Number(p.amount) === amount && !/^(입금 문자|계좌 입금) 매칭/.test(p.notes ?? "") && Math.abs(Date.parse(`${p.paid_date}T12:00:00+09:00`) - t) <= 7.5 * 86400_000) return p.paid_date;
    }
  }
  return null;
}

const PendingRow = memo(function PendingRow({ deposit, tax, switchDate, customers, labelOf, canManage, candidates, finance, account, parties }: {
  deposit: BankDeposit; tax?: CashTx; switchDate: string | null; customers: OwingCustomer[]; labelOf: Map<string, OpenReceivable>; canManage: boolean;
  candidates: MatchCandidate[]; finance: FinanceRecord[]; account?: BankAccountLabel; parties?: Map<string, string[]>;
}) {
  const { approve, ignore } = useDepositActions();
  // 고객 목록(수백 줄)은 펼친 동안에만 그린다. 닫힌 목록도 그려 두면 줄 수만큼 곱해져 화면이 멈춘다
  const [listOpen, setListOpen] = useState(false);

  const [pickedCustomer, setPickedCustomer] = useState<string | null>(null);
  const manual: MatchCandidate | null = useMemo(() => {
    if (!pickedCustomer) return null;
    const g = customers.find((c) => c.id === pickedCustomer);
    if (!g) return null;
    const { allocations, unallocated } = allocateDeposit(Number(deposit.amount), g.rows);
    return { customerId: g.id, customerName: g.name, score: 0, reasons: ["직접 고름"], allocations, unallocated, outstandingTotal: g.total };
  }, [pickedCustomer, customers, deposit.amount]);

  const chosen = manual ?? candidates[0] ?? null;
  // 전환일 전 입금은 천년경영이 장부라 승인할 수 없다 (DB도 막는다)
  const before = !!switchDate && kstDate(deposit.deposited_at) < switchDate;
  const busy = approve.isPending || ignore.isPending;
  const { data: picked } = usePartyCompanies("customer", account && pickedCustomer ? [pickedCustomer] : []);
  const cross = !!chosen?.customerId && isCrossCompany(account?.company_id, (manual ? picked : parties)?.get(chosen.customerId));
  const already = alreadyRecorded(finance, chosen?.customerId, Number(deposit.amount), deposit.deposited_at);

  return (
    <div className="px-4 sm:px-5 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <AccountBadge deposit={deposit} account={account} />
        <span className="text-xs text-muted-foreground tabular-nums">{fmtDepositTime(deposit.deposited_at)}</span>
        <span className="font-semibold min-w-0 break-words">{deposit.depositor_name ?? "입금자 모름"}</span>
        <CashTaxBadge tx={tax} />
        <span className="ml-auto text-base font-extrabold tabular-nums text-green-500">+{formatPrice(deposit.amount)}</span>
      </div>
      <p className="text-xs text-muted-foreground whitespace-pre-line break-words line-clamp-2">{deposit.raw_text}</p>
      {deposit.note && <p className="text-xs text-amber-700 dark:text-amber-300">{deposit.note}</p>}

      {before ? (
        <p className="text-xs rounded-lg bg-amber-500/10 text-amber-800 dark:text-amber-200 p-3">
          장부 전환일({switchDate}) 전 입금이라 여기서 승인할 수 없어요. 그 전 입금은 천년경영 장부에 적는 돈이에요. 확인했으면 「미수금 아님」으로 넘겨 주세요.
        </p>
      ) : chosen ? (
        <div className="rounded-lg bg-muted/40 p-3 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{chosen.customerName}</span>
            {!manual && <Badge className={`text-xs ${confClass(chosen.score)}`}>{confidenceOf(chosen.score)}</Badge>}
            <span className="text-xs text-muted-foreground">{chosen.reasons.join(" · ")}</span>
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">미수 잔액 {formatPrice(chosen.outstandingTotal)}</span>
          </div>
          <ul className="text-xs space-y-0.5">
            {chosen.allocations.map((a) => (
              <li key={a.finance_id} className="flex justify-between gap-3">
                <span className="truncate text-muted-foreground">{labelOf.get(a.finance_id)?.label ?? "미수금"}</span>
                <span className="tabular-nums shrink-0">{formatPrice(a.amount)}</span>
              </li>
            ))}
          </ul>
          {chosen.unallocated > 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400">미수금보다 {formatPrice(chosen.unallocated)} 더 들어왔어요. 남는 금액은 따로 확인해 주세요.</p>
          )}
          {cross && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><CrossBadge /><span>거래한 사업장과 돈 받은 통장이 달라요. 맞으면 그대로 승인해도 돼요.</span></div>
          )}
          {already && (
            <p className="text-xs text-amber-600 dark:text-amber-400">이 고객에게 같은 금액 입금이 {Number(already.slice(5, 7))}월 {Number(already.slice(8, 10))}일로 이미 적혀 있어요. 같은 돈이면 「미수금 아님」으로 넘겨 주세요.</p>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground rounded-lg bg-muted/40 p-3">
          이름·금액이 맞는 미수금이 없어요. 가족·농장 이름으로 들어온 입금이면 아래에서 고객을 직접 골라 주세요.
        </p>
      )}

      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          {!before && <><Button size="sm" disabled={!chosen || busy || chosen.allocations.length === 0}
            onClick={() => chosen && approve.mutate({ id: deposit.id, allocations: chosen.allocations, name: chosen.customerName })}>
            <Check className="h-4 w-4 mr-1" /> {chosen ? `${chosen.customerName} 입금 승인` : "승인"}
          </Button>
          <Select open={listOpen} onOpenChange={setListOpen} value={pickedCustomer ?? "__auto"} onValueChange={(v) => setPickedCustomer(v === "__auto" ? null : v)}>
            <SelectTrigger className="h-9 w-auto min-w-[150px] text-xs"><SelectValue placeholder="다른 고객 고르기">{manual ? `${manual.customerName} (${formatPrice(manual.outstandingTotal)})` : candidates.length > 0 ? "추천 고객" : "다른 고객 고르기"}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="__auto">{candidates.length > 0 ? "추천 고객" : "다른 고객 고르기"}</SelectItem>
              {listOpen && candidates.slice(1).filter((c) => c.customerId).map((c) => (
                <SelectItem key={`c-${c.customerId}`} value={c.customerId!}>추천 · {c.customerName} ({formatPrice(c.outstandingTotal)})</SelectItem>
              ))}
              {listOpen && customers.filter((c) => !candidates.slice(1).some((x) => x.customerId === c.id)).map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.name} ({formatPrice(c.total)})</SelectItem>
              ))}
            </SelectContent>
          </Select></>}
          <Button size="sm" variant="ghost" className="text-muted-foreground ml-auto" disabled={busy} onClick={() => ignore.mutate(deposit.id)}>
            <EyeOff className="h-4 w-4 mr-1" /> 미수금 아님
          </Button>
        </div>
      )}
    </div>
  );
});

function DoneRow({ deposit, tax, canManage, account, parties }: {
  deposit: BankDeposit; tax?: CashTx; canManage: boolean; account?: BankAccountLabel; parties?: Map<string, string[]>;
}) {
  const { revert } = useDepositActions();
  const transfer = deposit.note === "사업자간 이체" || deposit.note === "우리 통장 간 이체";
  const pre = deposit.status === "ignored" && deposit.note === PRE_NOTE;
  return (
    <div className="px-4 sm:px-5 py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <AccountBadge deposit={deposit} account={account} />
      <span className="text-xs text-muted-foreground tabular-nums">{fmtDepositTime(deposit.deposited_at)}</span>
      <span className="font-medium min-w-0 break-words">{deposit.depositor_name ?? "입금자 모름"}</span>
      {deposit.status === "approved" ? (
        <Badge className="text-xs bg-green-500/15 text-green-700 dark:text-green-400">→ {deposit.customers?.name ?? "고객"} 입금 처리</Badge>
      ) : (
        <Badge variant="secondary" className="text-xs">{transfer || pre ? deposit.note : "미수금 아님"}</Badge>
      )}
      {deposit.status === "approved" && deposit.customer_id && isCrossCompany(account?.company_id, parties?.get(deposit.customer_id)) && <CrossBadge />}
      {deposit.status === "approved" && deposit.allocations.length > 1 && (
        <span className="text-xs text-muted-foreground">{deposit.allocations.length}건에 나눠 넣음</span>
      )}
      {Number(deposit.unallocated_amount) > 0 && (
        <span className="text-xs text-amber-600 dark:text-amber-400">남은 {formatPrice(deposit.unallocated_amount)}</span>
      )}
      <CashTaxBadge tx={tax} />
      <span className="ml-auto font-semibold tabular-nums">{formatPrice(deposit.amount)}</span>
      {canManage && !transfer && !pre && (
        <Button size="sm" variant="ghost" className="h-7 text-muted-foreground" disabled={revert.isPending}
          onClick={() => revert.mutate(deposit.id)}>
          <Undo2 className="h-3.5 w-3.5 mr-1" /> 되돌리기
        </Button>
      )}
    </div>
  );
}
