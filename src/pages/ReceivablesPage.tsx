import { memo, useCallback, useDeferredValue, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { isWalkinAccount, useFinance } from "@/hooks/useFinance";
import { useUserRole } from "@/hooks/useUserRole";
import { FinanceModal } from "@/components/workspace/modals/FinanceModal";
import { PageHeader, SearchField, SectionNav, Segmented, ShowMore } from "@/components/page/PageParts";
import { RECEIVABLE_SECTIONS, validTab } from "@/lib/sectionTabs";
import { DepositInbox } from "@/components/deposits/DepositInbox";
import { MjReceivables } from "@/components/receivables/MjReceivables";
import { PromisesBoard } from "@/components/receivables/PromisesBoard";
import { PromiseDialog } from "@/components/receivables/PromiseDialog";
import { AdvancesBoard } from "@/components/receivables/AdvancesBoard";
import { PaymentSlipDialog } from "@/components/receivables/PaymentSlipDialog";
import { PaymentsBoard } from "@/components/receivables/PaymentsBoard";
import { LedgerOverlapBoard } from "@/components/receivables/LedgerOverlapBoard";
import { kstToday, useLedgerOverlaps, usePromises, useLedgerSwitchDate } from "@/components/receivables/receivableData";
import { LedgerSlipDialog } from "@/components/customers/LedgerEntryDialogs";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { ReceivableFixDialog } from "@/components/receivables/ReceivableFixDialog";
import { LedgerMoveDialog } from "@/components/customers/LedgerMoveDialog";
import { LedgerDeleteDialog } from "@/components/customers/LedgerDeleteDialog";
import { LedgerSwitchChip } from "@/components/receivables/LedgerSwitchChip";
import { membersByHead, useFamilyMembers } from "@/components/customers/familyData";
import { accountRecordLine } from "@/lib/mjReconcile";
import { monthSummary, nextPromise, STATE_LABEL, STATE_TONE } from "@/lib/promises";
import type { FinanceRecord } from "@/types/workspace";
import { outstandingOf, SOURCE_TYPE_LABELS } from "@/types/workspace";
import { cn } from "@/lib/utils";
import { useOpenParam } from "@/hooks/useOpenParam";
import { DebtBoard } from "@/components/receivables/DebtBoard";
import { supabase } from "@/integrations/supabase/client";
import {
  Plus, Wallet, AlertTriangle, CheckCircle2, ExternalLink, Users, Handshake, PencilLine,
} from "lucide-react";

const fmt = (n: number) => `₩${Math.round(Number(n)).toLocaleString("ko-KR")}`;

type Filter = "all" | "overdue" | "soon" | "paid";

const dayDiff = (due: string | null, today: string) => {
  if (!due) return null;
  const a = new Date(due).getTime();
  const b = new Date(today).getTime();
  if (isNaN(a) || isNaN(b)) return null;
  return Math.floor((a - b) / (1000 * 60 * 60 * 24));
};

type Group = { name: string; customerId: string | null; rows: FinanceRecord[]; total: number };
type PromiseTarget = { id: string; name: string; outstanding: number };

const recordTitle = (r: FinanceRecord) =>
  r.source_type === "ledger" ? "거래 원장 잔액" : r.documents?.title || r.notes || `${SOURCE_TYPE_LABELS[r.source_type] ?? "미수금"} 미수금`;

/** 고객 한 명 카드. 검색어를 치거나 창을 여는 동안 바뀌지 않은 카드는 다시 그리지 않는다 */
const GroupCard = memo(function GroupCard({ g, np, family, paidView, today, switchDate, canManage, canFix, onEdit, onPromise, onFix }: {
  g: Group; np: ReturnType<typeof nextPromise>; family?: { name: string }[]; paidView: boolean; today: string; switchDate: string | null; canManage: boolean; canFix: boolean;
  onEdit: (r: FinanceRecord) => void; onPromise: (t: PromiseTarget) => void; onFix: (t: PromiseTarget) => void;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-border/40">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
          {g.customerId ? (
            <Link
              to={`/customers/${g.customerId}`}
              className="font-semibold text-sm truncate hover:text-primary transition-colors flex items-center gap-1"
            >
              {g.name}
              <ExternalLink className="h-3 w-3 shrink-0 opacity-50" />
            </Link>
          ) : (
            <span className="font-semibold text-sm truncate">{g.name}</span>
          )}
          <Badge variant="secondary" className="shrink-0 text-xs">{g.rows.length}건</Badge>
          {!!family?.length && (
            <span className="min-w-0 truncate rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 px-2 py-0.5 text-[11px] font-semibold"
              title="미수 함께: 이 장부에 함께 적는 가족">
              함께 {family.map((m) => m.name).join(", ")}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 ml-auto">
          {np && (
            <span className={cn("text-[11px] rounded-full px-2 py-0.5 font-semibold tabular-nums", STATE_TONE[np.state])}>
              약속 {np.promised_on.slice(5)} {fmt(np.amount - np.received)}{np.state !== "upcoming" ? ` · ${STATE_LABEL[np.state]}` : ""}
            </span>
          )}
          {g.customerId && !paidView && (
            <Button size="sm" variant="outline" className="h-8 rounded-full gap-1" onClick={() => onPromise({ id: g.customerId!, name: g.name, outstanding: g.total })}>
              <Handshake className="h-3.5 w-3.5" />약속
            </Button>
          )}
          {g.customerId && !paidView && canFix && (
            <Button size="sm" variant="outline" className="h-8 rounded-full gap-1" onClick={() => onFix({ id: g.customerId!, name: g.name, outstanding: g.total })} title="맞는 잔액을 적고 까닭을 고르면 원장에 거래로 남겨요">
              <PencilLine className="h-3.5 w-3.5" />정정
            </Button>
          )}
          <p className="text-sm font-bold tabular-nums">
            {paidView ? `완납 ${fmt(g.total)}` : `잔액 ${fmt(g.total)}`}
          </p>
        </div>
      </div>
      <CardContent className="p-0 divide-y divide-border/40">
        {g.rows.map((r) => {
          const balance = outstandingOf(r);
          const d = dayDiff(r.due_date, today);
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => canManage && onEdit(r)}
              className={`w-full text-left px-4 sm:px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 transition-colors ${
                canManage ? "hover:bg-muted/40 cursor-pointer" : "cursor-default"
              }`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className="text-[11px] shrink-0">
                    {SOURCE_TYPE_LABELS[r.source_type] ?? "미수금"}
                  </Badge>
                  <span className="text-sm font-medium truncate">{recordTitle(r)}</span>
                  {r.assignee && <span className="shrink-0 text-[11px] rounded-full bg-primary/10 text-primary px-2 py-0.5">담당 {r.assignee}</span>}
                  {r.is_paid ? (
                    <Badge className="text-[11px] bg-green-500/15 text-green-700 dark:text-green-400 shrink-0 hover:bg-green-500/15">완납</Badge>
                  ) : d !== null && d < 0 ? (
                    <Badge className="text-[11px] bg-destructive/15 text-destructive shrink-0 hover:bg-destructive/15">
                      연체 {Math.abs(d)}일
                    </Badge>
                  ) : d !== null && d <= 3 ? (
                    <Badge className="text-[11px] bg-amber-500/15 text-amber-700 dark:text-amber-400 shrink-0 hover:bg-amber-500/15">
                      {d === 0 ? "오늘 만기" : `만기 ${d}일 전`}
                    </Badge>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {r.source_type === "ledger" ? accountRecordLine(r, switchDate) : `등록 ${r.created_at?.slice(0, 10)}`}
                  {r.due_date ? ` · 만기 ${r.due_date}` : ""}
                  {(r.finance_payments?.length ?? 0) > 0
                    ? ` · 입금 ${r.finance_payments!.length}회`
                    : ""}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-bold tabular-nums">{fmt(balance)}</p>
                {r.source_type !== "ledger" && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {fmt(Number(r.amount))} 중 입금 {fmt(Number(r.paid_amount ?? 0))}
                  </p>
                )}
              </div>
            </button>
          );
        })}
      </CardContent>
    </Card>
  );
});

export default function ReceivablesPage() {
  const { finance, isLoading } = useFinance();
  const { hasPermission, isAdmin } = useUserRole();
  const canManage = hasPermission("manage_receivables");

  const [filter, setFilter] = useState<Filter>("all");
  type Source = "app" | "payments" | "promise" | "advance" | "overlap" | "mj" | "limits";
  // 주소에 ?tab= 이 있으면 그 탭, 없으면 이 기기에서 마지막에 본 탭
  const [params, setParams] = useSearchParams();
  const [saved] = useState(() => { try { return localStorage.getItem("receivables.source"); } catch { return null; } });
  const source = validTab(RECEIVABLE_SECTIONS, params.get("tab") ?? saved) as Source;
  const [slipOpen, setSlipOpen] = useState(false);
  const pickSource = (v: Source) => { setParams((p) => { const n = new URLSearchParams(p); n.set("tab", v); return n; }, { replace: true }); try { localStorage.setItem("receivables.source", v); } catch { /* 무시 */ } };
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<FinanceRecord | undefined>();
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(100);
  const [promiseFor, setPromiseFor] = useState<PromiseTarget | null>(null);
  const [fixFor, setFixFor] = useState<PromiseTarget | null>(null);
  const [moveFor, setMoveFor] = useState<{ id: string; name: string } | null>(null);
  const [deleteFor, setDeleteFor] = useState<{ id: string; name: string } | null>(null);
  const { data: switchDate } = useLedgerSwitchDate();
  const { data: promiseData } = usePromises();
  // 천년경영(장부 전환 전)과 두 번 잡힌 것 같은 거래 수 — 탭에 숫자로
  const { data: overlaps = [] } = useLedgerOverlaps(false);
  // 미수 함께: 대표 장부에 함께 적는 가족 (이름으로도 찾고, 대표 줄에 「함께」로 보인다)
  const { data: familyRows = [] } = useFamilyMembers();
  const familyOf = useMemo(() => membersByHead(familyRows), [familyRows]);
  const overlapCount = new Set(overlaps.map((o) => `${o.origin_type}:${o.origin_id}`)).size;
  const canFixSaleDate = canManage || isAdmin || hasPermission("add_machines") || hasPermission("edit_machines");
  // 「거래 입력」(예전 「미수금 등록」): 고객을 고르고 천년경영 매출 전표처럼 넣는다
  const [pickOpen, setPickOpen] = useState(false);
  const [slipFor, setSlipFor] = useState<{ id: string; name: string } | null>(null);
  // 업무 길잡이·결과 창에서: ?pay=1 입금 등록, ?pay=<고객 id> 그 고객으로 입금 등록, ?slip=1 거래 입력
  const [payFor, setPayFor] = useState<{ id: string; name: string } | null>(null);
  useOpenParam("pay", canManage || isAdmin, async (v) => {
    const { data } = v === "1" ? { data: null } : await supabase.from("customers").select("id, name").eq("id", v).maybeSingle();
    setPayFor(data ?? null);
    setSlipOpen(true);
  });
  useOpenParam("slip", canManage || isAdmin, () => setPickOpen(true));
  const promiseViews = useMemo(() => promiseData?.views ?? [], [promiseData]);

  const today = kstToday();
  const thisMonth = today.slice(0, 7);
  const monthPromises = monthSummary(promiseViews, thisMonth);

  const receivables = useMemo(
    () => finance.filter((f) => f.record_type === "receivable" && !isWalkinAccount(f)),
    [finance]
  );

  const { unpaid, overdue, soon, paid } = useMemo(() => {
    const open = receivables.filter((f) => !f.is_paid && outstandingOf(f) > 0);
    const days = (f: FinanceRecord) => dayDiff(f.due_date, today);
    return {
      unpaid: open,
      overdue: open.filter((f) => { const d = days(f); return d !== null && d < 0; }),
      soon: open.filter((f) => { const d = days(f); return d !== null && d >= 0 && d <= 3; }),
      paid: receivables.filter((f) => f.is_paid && !f.merged_into), // 천년경영 미수로 합친 건은 완납이 아니다
    };
  }, [receivables, today]);

  const totalOutstanding = unpaid.reduce((s, f) => s + outstandingOf(f), 0);
  const overdueAmount = overdue.reduce((s, f) => s + outstandingOf(f), 0);
  // 고객마다 CSGM 잔액 (선수금처럼 음수도 그대로) — 천년경영 비교에 쓴다
  const csgmBalance = useMemo(() => {
    const m = new Map<string, number>();
    receivables.forEach((f) => {
      if (!f.customer_id || f.merged_into || (f.source_type !== "ledger" && f.is_paid)) return;
      m.set(f.customer_id, (m.get(f.customer_id) ?? 0) + Number(f.amount) - Number(f.paid_amount ?? 0));
    });
    return m;
  }, [receivables]);

  const monthIncome = useMemo(() => {
    let sum = 0;
    finance.forEach((f) =>
      (f.finance_payments ?? []).forEach((p) => {
        if (p.paid_date?.startsWith(thisMonth) && !p.is_discount) sum += Number(p.amount); // 할인은 들어온 돈이 아니다
      })
    );
    return sum;
  }, [finance, thisMonth]);

  const filtered =
    filter === "all" ? unpaid
    : filter === "overdue" ? overdue
    : filter === "soon" ? soon
    : paid;

  // 고객별 그룹 (잔액 큰 순)
  const allGroups = useMemo(() => {
    const map = new Map<string, Group>();
    filtered.forEach((f) => {
      const key = f.customer_id ?? "none";
      const g = map.get(key) ?? {
        name: f.customers?.name ?? "고객 미지정",
        customerId: f.customer_id,
        rows: [],
        total: 0,
      };
      g.rows.push(f);
      g.total += f.is_paid ? Number(f.amount) : outstandingOf(f);
      map.set(key, g);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filtered]);
  // 글자를 치는 동안은 입력 칸이 먼저, 목록은 뒤따라 바뀐다
  const search = useDeferredValue(q);
  const groups = useMemo(() => {
    const t = search.trim();
    return t ? allGroups.filter((g) => g.name.includes(t) || (g.customerId ? familyOf.get(g.customerId) ?? [] : []).some((m) => m.name.includes(t))
      || g.rows.some((r) => (r.notes ?? "").includes(t) || (r.assignee ?? "").includes(t))) : allGroups;
  }, [allGroups, search, familyOf]);

  const openEdit = useCallback((r: FinanceRecord) => { setEditTarget(r); setModalOpen(true); }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="미수금 관리"
        sub={isLoading ? "불러오는 중…" : <>미결제 {unpaid.length}건{overdue.length > 0 && <> · <span className="text-destructive font-semibold">연체 {overdue.length}건</span></>}</>}
        actions={canManage || isAdmin ? (
          <>
            <Button onClick={() => setSlipOpen(true)} className="h-11 rounded-xl px-5">
              <Wallet className="h-4 w-4 mr-1" /> 입금 등록
            </Button>
            <Button variant="outline" onClick={() => setPickOpen(true)} className="h-11 rounded-xl px-5" title="외상 거래를 고객 거래 원장에 넣어요">
              <Plus className="h-4 w-4 mr-1" /> 거래 입력
            </Button>
          </>
        ) : undefined}
      />

      <LedgerSwitchChip isAdmin={isAdmin} />

      <SectionNav label="미수금 관리 화면" groups={RECEIVABLE_SECTIONS} value={source} onChange={(v) => pickSource(v as Source)} counts={{ promise: monthPromises.count, overlap: overlapCount }} />

      {source === "mj" ? <MjReceivables appOutstanding={csgmBalance} /> : source === "promise" ? <PromisesBoard /> : source === "payments" ? <PaymentsBoard canManage={canManage || isAdmin} />
        : source === "limits" ? <DebtBoard />
        : source === "advance" ? <AdvancesBoard canManage={canManage || isAdmin} />
        : source === "overlap" ? <LedgerOverlapBoard canManage={canManage || isAdmin} canFixDate={canFixSaleDate} /> : <>
      {/* 고객 찾기가 먼저: 요약·입금 확인을 지나지 않고 바로 찾게 */}
      <SearchField value={q} onChange={(v) => { setQ(v); setShown(100); }} placeholder="고객·가족 이름, 메모, 담당으로 찾기" className="max-w-md" />

      {/* 요약 카드 (누르면 거르기) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {([
          { key: "all" as Filter, label: "총 미수 잔액", icon: Wallet, value: fmt(totalOutstanding), sub: `${unpaid.length}건`, tone: "" },
          { key: "overdue" as Filter, label: "연체", icon: AlertTriangle, value: fmt(overdueAmount), sub: `${overdue.length}건`, tone: overdueAmount > 0 ? "text-destructive" : "" },
          { key: "promise" as const, label: "이번 달 약속", icon: Handshake, value: fmt(monthPromises.promised), sub: `${monthPromises.count}건 · 받음 ${fmt(monthPromises.received)}`, tone: "" },
          { key: "paid" as Filter, label: "이번 달 입금", icon: CheckCircle2, value: fmt(monthIncome), sub: `완납 ${paid.length}건`, tone: "text-up" },
        ]).map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => (c.key === "promise" ? pickSource("promise") : setFilter(c.key))}
            aria-pressed={filter === c.key}
            className={`text-left rounded-3xl border bg-card card-shadow p-4 sm:p-5 transition-all ${
              filter === c.key ? "border-transparent ring-2 ring-primary" : "border-border/70 hover:border-foreground/20"
            }`}
          >
            <span className="flex items-center gap-2 text-[13px] sm:text-sm font-medium text-muted-foreground">
              <span className="hidden sm:flex w-8 h-8 rounded-full bg-foreground/[0.06] items-center justify-center"><c.icon className="h-4 w-4" /></span>
              {c.label}
            </span>
            <span className={`block mt-2.5 text-[20px] sm:text-[26px] leading-none font-extrabold tracking-tight tabular-nums ${c.tone}`}>
              {isLoading ? "–" : c.value}
            </span>
            <span className="block mt-1.5 text-xs text-muted-foreground">{isLoading ? "" : c.sub}</span>
          </button>
        ))}
      </div>

      {/* 입금 문자 → 미수금 매칭 대기 */}
      <DepositInbox finance={finance} canManage={canManage} isAdmin={isAdmin} />

      {/* 필터 */}
      <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
      <Segmented<Filter>
          label="미수금 거르기"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `미결제 ${unpaid.length}` },
            { value: "overdue", label: `연체 ${overdue.length}` },
            { value: "soon", label: `만기 임박 ${soon.length}` },
            { value: "paid", label: `완납 ${paid.length}` },
          ]}
        />
      </div>

      {/* 고객별 목록 */}
      {isLoading ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            불러오는 중...
          </CardContent>
        </Card>
      ) : groups.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center text-sm text-muted-foreground">
            {filter === "paid" ? "완납된 미수금이 없습니다." : "미수금이 없습니다."}
          </CardContent>
        </Card>
      ) : (
        groups.slice(0, shown).map((g) => (
          <GroupCard key={g.customerId ?? "none"} g={g} np={g.customerId ? nextPromise(promiseViews, g.customerId) : null} family={g.customerId ? familyOf.get(g.customerId) : undefined}
            paidView={filter === "paid"} today={today} switchDate={switchDate ?? null} canManage={canManage} canFix={canManage || isAdmin} onEdit={openEdit} onPromise={setPromiseFor} onFix={setFixFor} />
        ))
      )}
      <ShowMore shown={shown} total={groups.length} onMore={() => setShown((n) => n + 100)} />

      </>}

      {(canManage || isAdmin) && <PaymentSlipDialog open={slipOpen} onOpenChange={(v) => { setSlipOpen(v); if (!v) setPayFor(null); }} customer={payFor} />}
      {(canManage || isAdmin) && <CustomerPickerDialog open={pickOpen} onOpenChange={setPickOpen} onPick={(c) => { setPickOpen(false); setSlipFor({ id: c.id, name: c.name }); }} />}
      {slipFor && <LedgerSlipDialog open={!!slipFor} onOpenChange={(v) => !v && setSlipFor(null)} customer={slipFor} />}
      {fixFor && <ReceivableFixDialog open onOpenChange={(v) => !v && setFixFor(null)} customer={fixFor} balance={fixFor.outstanding} onMove={() => setMoveFor(fixFor)} onDelete={() => setDeleteFor(fixFor)} />}
      {moveFor && <LedgerMoveDialog open onOpenChange={(v) => !v && setMoveFor(null)} customer={moveFor} />}
      {deleteFor && <LedgerDeleteDialog open onOpenChange={(v) => !v && setDeleteFor(null)} customer={deleteFor} />}
      <PromiseDialog open={!!promiseFor} onOpenChange={(v) => !v && setPromiseFor(null)} customer={promiseFor} outstanding={promiseFor?.outstanding} />

      <FinanceModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setEditTarget(undefined); }}
        initialData={editTarget}
      />
    </div>
  );
}
