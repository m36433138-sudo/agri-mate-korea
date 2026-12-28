import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, FileDown, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip } from "@/components/bank/BankParts";
import { SearchField, Segmented, ShowMore } from "@/components/page/PageParts";
import { kstToday, won } from "@/components/purchases/purchaseData";
import { useUserRole } from "@/hooks/useUserRole";
import { fmtBizNo, type Direction, type TaxCompany } from "@/lib/hometaxExcel";
import {
  COMPARE_LABEL, compareSales, compareTotals, isOpen, issueDrafts, leftOf, needsCheck, OWN_LABEL, STATUS_LABEL, summarizeInvoices,
  type CompareCustomer, type CompareState, type ReconcileStatus, type TaxInvoice,
} from "@/lib/taxReconcile";
import { isOwnInvoice, ownNumbers, type CashTx } from "@/lib/taxCash";
import { TAX_TYPE_LABEL, TAX_TYPES } from "@/lib/taxType";
import { currentVatPeriod, vatPeriodRange } from "@/lib/vatSummary";
import { cn } from "@/lib/utils";
import { CompanyName, Note, Retry, Section, Tile, Warn } from "./AccParts";
import { TaxCashCompare } from "./TaxCashCompare";
import { useTaxCash } from "./taxCashData";
import { TaxCustomerMatch } from "./TaxCustomerMatch";
import { TaxInvoiceDialog } from "./TaxInvoiceDialog";
import { TaxInvoiceUploadDialog } from "./TaxInvoiceUploadDialog";
import { IssueReviewNote, TaxIssueDialog } from "./TaxIssueDialog";
import { useSalesCompare, useTaxCompanies, useTaxInvoices } from "./taxInvoiceData";

type Period = "h1" | "h2" | "year" | number;
const PERIODS: Period[] = ["h1", "h2", "year", 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const periodLabel = (p: Period) => (typeof p === "number" ? `${p}월` : { h1: "1기", h2: "2기", year: "한 해" }[p]);
const rangeOf = (y: number, p: Period): [string, string] => {
  if (typeof p !== "number") return vatPeriodRange(y, p);
  const m = String(p).padStart(2, "0");
  return [`${y}-${m}-01`, `${y}-${m}-${new Date(Date.UTC(y, p, 0)).getUTCDate()}`];
};
type Filter = "all" | "open" | "matched" | "own" | "ignored";
type View = "compare" | "customers" | "cash" | "list";
const STATUS_TONE: Record<ReconcileStatus, string> = {
  unmatched: "bg-amber-500/15 text-amber-700 dark:text-amber-300", partial: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  matched: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", ignored: "bg-muted text-muted-foreground",
};
const COMPARE_TONE: Record<CompareState, string> = { ok: STATUS_TONE.matched, rounding: STATUS_TONE.ignored, walkin: STATUS_TONE.ignored, missing: STATUS_TONE.unmatched, vat: "bg-violet-500/15 text-violet-700 dark:text-violet-300", over: "bg-rose-500/15 text-rose-700 dark:text-rose-300" };
const Badge = ({ tone, children }: { tone: string; children: string }) => <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", tone)}>{children}</span>;

/** 세무·마감 「세금계산서」: 홈택스 매출·매입 엑셀을 올려 매입·지출과 연결하고, 매출은 거래 원장과 비교한다 (월 고정비 없음) */
export function TaxInvoiceBoard() {
  const { isAdmin, hasPermission } = useUserRole();
  const canManage = isAdmin || (hasPermission("view_accounting") && hasPermission("manage_purchases"));
  const today = kstToday();
  const start = currentVatPeriod(today);
  const [year, setYear] = useState(start.year);
  const [period, setPeriod] = useState<Period>(start.key === "h1" ? "h1" : "h2");
  const [from, to] = rangeOf(year, period);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [direction, setDirection] = useState<Direction>("purchase");
  const [salesView, setSalesView] = useState<View>("compare");
  const [buyView, setBuyView] = useState<View>("list");
  const view = direction === "sales" ? salesView : buyView, setView = direction === "sales" ? setSalesView : setBuyView;
  const [uploading, setUploading] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const { data: companyData, error: companyErr, isFetching: companyBusy, refetch: reloadCompanies } = useTaxCompanies();
  const companies = useMemo(() => companyData ?? [], [companyData]);
  const { data: invoices = [], isLoading, error } = useTaxInvoices(from, to);
  const nameOf = useMemo(() => new Map(companies.map((c) => [c.id, c.company_name])), [companies]);
  const mine = useMemo(() => invoices.filter((r) => r.direction === direction && (!companyId || r.company_id === companyId)), [invoices, direction, companyId]);
  const ownNos = useMemo(() => ownNumbers(companies), [companies]);
  const s = useMemo(() => summarizeInvoices(mine, (r) => isOwnInvoice(r, ownNos)), [mine, ownNos]);
  const cash = useTaxCash(year);
  const paid = cash.data?.paid ?? null;
  const unknown = invoices.filter((r) => r.direction === "sales" && isOpen(r) && !isOwnInvoice(r, ownNos)).length;
  const open = invoices.find((r) => r.id === openId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center h-11 rounded-xl border bg-card">
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="지난해" onClick={() => setYear((y) => y - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="px-1 font-bold tabular-nums">{year}년</span>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="다음 해" onClick={() => setYear((y) => y + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        {canManage && <Button className="h-11 rounded-xl gap-1.5 ml-auto" disabled={!companyData} onClick={() => setUploading(true)}><Upload className="h-4 w-4" />홈택스 엑셀 올리기</Button>}
      </div>
      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap pb-1">{PERIODS.map((p) => <Chip key={p} on={period === p} onClick={() => setPeriod(p)}>{periodLabel(p)}</Chip>)}</div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="사업장">
        <Chip on={!companyId} onClick={() => setCompanyId(null)}>전체 통합</Chip>
        {companies.map((c) => <Chip key={c.id} on={companyId === c.id} onClick={() => setCompanyId(c.id)}><CompanyName>{c.company_name}</CompanyName></Chip>)}
      </div>
      {companyErr && <Retry busy={companyBusy} onRetry={() => void reloadCompanies()}>사업장을 불러오지 못했어요. 사업장별로 보거나 엑셀을 올리려면 다시 시도해 주세요.</Retry>}
      <Segmented<Direction> label="매출·매입" value={direction} onChange={setDirection} options={[{ value: "purchase", label: "매입 (받은 것)" }, { value: "sales", label: "매출 (발급한 것)" }]} />

      {error ? <p className="text-sm text-destructive">세금계산서를 불러오지 못했어요: {(error as Error).message}</p> : isLoading ? <Skeleton className="h-64 rounded-3xl" /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {TAX_TYPES.map((t) => <Tile key={t} label={TAX_TYPE_LABEL[t]} value={won(s.byType[t].total)} sub={`${s.byType[t].n.toLocaleString("ko-KR")}건${t === "과세" ? ` · 세액 ${won(s.byType[t].vat)}` : ""}`} />)}
            <Tile label={direction === "purchase" ? "대사 전" : STATUS_LABEL.sales.unmatched} value={`${s.open.n.toLocaleString("ko-KR")}건`} valueTone={s.open.n ? "text-amber-700 dark:text-amber-300" : undefined}
              sub={s.open.n ? won(s.open.total) : s.all.n ? "모두 정리했어요" : "올린 계산서가 없어요"} />
          </div>
          <Segmented<View> label={direction === "sales" ? "매출 보기" : "매입 보기"} value={view} onChange={setView} options={[
            ...(direction === "sales" ? [{ value: "compare" as const, label: "원장 비교" }, { value: "customers" as const, label: "고객 맞추기" }] : [{ value: "list" as const, label: "계산서 목록" }]),
            ...(cash.allowed ? [{ value: "cash" as const, label: direction === "sales" ? "입금 비교" : "출금과 비교" }] : []),
            ...(direction === "sales" ? [{ value: "list" as const, label: "목록" }] : []),
          ]} />
          {view === "cash" && cash.allowed ? <TaxCashCompare key={`${direction}${from}${to}`} side={direction === "sales" ? "in" : "out"} from={from} to={to} cash={cash} oneCompany={!!companyId} />
            : direction === "sales" && view === "customers" ? <TaxCustomerMatch key={`${from}${to}`} from={from} to={to} canManage={canManage} />
            : direction === "sales" && view === "compare"
            ? <SalesCompare from={from} to={to} today={today} companies={companies} companyId={companyId} canManage={canManage} hasSales={invoices.some((r) => r.direction === "sales")} unknown={unknown} onMatch={() => setSalesView("customers")} />
            : <InvoiceList key={`${direction}${companyId}${from}${to}`} rows={mine} direction={direction} nameOf={companyId ? null : nameOf} own={ownNos} paid={paid} onOpen={setOpenId} canManage={canManage} />}
        </>
      )}
      {uploading && <TaxInvoiceUploadDialog companies={companies} onClose={() => setUploading(false)} onDone={(d, last) => {
        // 보고 있던 기간 밖의 파일이면 그 달로 옮겨 방금 넣은 것이 보이게
        setDirection(d); if (d === "purchase") setBuyView("list");
        if (last < from || last > to) { setYear(Number(last.slice(0, 4))); setPeriod(Number(last.slice(5, 7))); }
      }} />}
      {open && <TaxInvoiceDialog key={open.id} invoice={open} companyName={nameOf.get(open.company_id) ?? ""} canManage={canManage} own={isOwnInvoice(open, ownNos)} paid={paid ? paid.get(open.id) ?? [] : undefined} onClose={() => setOpenId(null)} />}
    </div>
  );
}

const paidText = (txs: CashTx[] | undefined, d: Direction) => txs?.length ? `${d === "sales" ? "입금" : "출금"} ${txs[txs.length - 1].on.slice(5).replace("-", ".")}` : null;

function InvoiceList({ rows, direction, nameOf, own, paid, onOpen, canManage }: { rows: TaxInvoice[]; direction: Direction; nameOf: Map<string, string> | null; own: Set<string>; paid: Map<string, CashTx[]> | null; onOpen: (id: string) => void; canManage: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const word = q.trim().toLowerCase(), num = word.replace(/[,\-\s]/g, "");
  const isOwn = (r: TaxInvoice) => isOwnInvoice(r, own);
  const by = (f: Filter) => rows.filter((r) => (f === "all" ? r.reconcile_status !== "ignored" : f === "own" ? isOwn(r) : f === "open" ? isOpen(r) && !isOwn(r) : r.reconcile_status === f));
  const list = by(filter).filter((r) => !word || r.counterparty_name.toLowerCase().includes(word) || r.customers?.name.toLowerCase().includes(word) || (num && [r.counterparty_biz_no, String(r.total_amount), r.write_date.replace(/-/g, "")].some((x) => x?.includes(num)))
    || r.tax_invoice_items.some((i) => i.name?.toLowerCase().includes(word)));
  const labels: [Filter, string][] = [["all", "전체"], ["open", STATUS_LABEL[direction].unmatched], ["matched", STATUS_LABEL[direction].matched], ...(rows.some(isOwn) ? [["own", OWN_LABEL] as [Filter, string]] : []), ["ignored", "제외"]];
  return (
    <div className="space-y-3">
      <SearchField value={q} onChange={(v) => { setQ(v); setLimit(100); }} placeholder="상호·사업자번호·금액·품목" />
      <div className="flex flex-wrap gap-1.5">{labels.map(([f, l]) => <Chip key={f} on={filter === f} onClick={() => { setFilter(f); setLimit(100); }}>{l} {by(f).length.toLocaleString("ko-KR")}</Chip>)}</div>
      <ul className="rounded-3xl border bg-card divide-y overflow-hidden">
        {list.slice(0, limit).map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => onOpen(r.id)} className="w-full px-4 py-3 text-left hover:bg-muted/50">
              {/* 상호가 길면 금액은 다음 줄 오른쪽으로 */}
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="min-w-0 font-semibold break-words">{r.counterparty_name}</span>
                <span className={cn("ml-auto shrink-0 font-bold tabular-nums", r.total_amount < 0 && "text-sky-700 dark:text-sky-300")}>{won(r.total_amount)}</span>
              </span>
              <span className="mt-1 flex items-center justify-between gap-2">
                <span className="min-w-0 break-words text-xs text-muted-foreground tabular-nums">{[r.write_date.slice(5).replace("-", "."), TAX_TYPE_LABEL[r.tax_type], r.is_modified && "수정", nameOf?.get(r.company_id), r.tax_invoice_items[0]?.name, paidText(paid?.get(r.id), direction)].filter(Boolean).join(" · ")}</span>
                {isOwn(r) && isOpen(r) ? <Badge tone={STATUS_TONE.ignored}>{OWN_LABEL}</Badge> : <Badge tone={STATUS_TONE[r.reconcile_status]}>{STATUS_LABEL[direction][r.reconcile_status]}</Badge>}
              </span>
              {r.customers && r.customers.name !== r.counterparty_name && <span className="block text-xs text-muted-foreground break-words">고객 {r.customers.name}</span>}
              {r.reconcile_status === "partial" && <span className="block text-xs text-sky-700 dark:text-sky-300 tabular-nums">{won(leftOf(r))} 남음</span>}
            </button>
          </li>
        ))}
        {!list.length && <li className="px-4 py-10 text-center text-sm text-muted-foreground">{rows.length ? "맞는 계산서가 없어요" : canManage ? "이 기간에 올린 계산서가 없어요. 「홈택스 엑셀 올리기」로 넣어 주세요." : "이 기간에 올린 계산서가 없어요"}</li>}
      </ul>
      <ShowMore shown={Math.min(limit, list.length)} total={list.length} onMore={() => setLimit((l) => l + 100)} />
      {direction === "purchase" && <Note>계산서를 누르면 매입과 연결하거나 지출로 등록할 수 있어요. 저절로 연결되거나 매입·지출이 생기지는 않아요.</Note>}
    </div>
  );
}

function SalesCompare({ from, to, today, companies, companyId, canManage, hasSales, unknown, onMatch }: { onMatch: () => void; from: string; to: string; today: string; companies: TaxCompany[]; companyId: string | null; canManage: boolean; hasSales: boolean; unknown: number }) {
  const { data, isLoading, error } = useSalesCompare(from, to, true);
  const [only, setOnly] = useState<"diff" | CompareState>("diff");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const [issuing, setIssuing] = useState(false);
  const all = useMemo(() => compareSales(data), [data]);
  const totals = useMemo(() => compareTotals(all), [all]);
  const issue = useMemo(() => issueDrafts(all), [all]);
  if (error) return <p className="text-sm text-destructive">비교를 불러오지 못했어요: {(error as Error).message}</p>;
  if (isLoading) return <Skeleton className="h-48 rounded-3xl" />;
  const match = (c: CompareCustomer, f: typeof only) => (f === "diff" ? needsCheck(c.state) : c.state === f);
  const num = q.replace(/\D/g, "");
  const list = all.filter((c) => match(c, only) && (!q.trim() || c.name.includes(q.trim()) || (num.length >= 3 && !!c.bizNo?.includes(num))));
  return (
    <div className="space-y-3">
      <Section title="거래 원장 매출 − 홈택스 매출">
        {TAX_TYPES.map((t) => (
          <div key={t} className="py-1.5 border-t first:border-t-0">
            <div className="flex items-baseline justify-between gap-2"><span className="text-sm">{TAX_TYPE_LABEL[t]}</span><span className={cn("font-bold tabular-nums", totals[t].diff && "text-amber-700 dark:text-amber-300")}>{won(totals[t].diff)}</span></div>
            <p className="text-[11px] text-muted-foreground tabular-nums text-right">원장 {won(totals[t].ledger)} · 계산서 {won(totals[t].invoice)}{totals[t].diffVat ? ` · 세액 차이 ${won(totals[t].diffVat)}` : ""}</p>
          </div>
        ))}
        {companyId && <Warn>거래 원장에는 사업장 구분이 없어서 비교는 늘 전체 통합이에요. 사업장별 계산서는 「계산서 목록」에서 봐요.</Warn>}
        {unknown > 0 && <button type="button" onClick={onMatch} className="w-full min-h-11 rounded-xl bg-amber-500/10 px-3 py-2 text-left text-sm text-amber-700 dark:text-amber-300">고객을 못 찾은 계산서가 {unknown.toLocaleString("ko-KR")}건 있어요. 「고객 맞추기」에서 정하면 비교가 더 정확해져요 ›</button>}
        {!hasSales && <Warn>이 기간에 올린 홈택스 매출 계산서가 없어서 모두 「발급 부족」으로 보여요.</Warn>}
        <Note>미수를 함께 보는 가족의 계산서는 대표 장부 고객에 모아요. 카드·현금영수증으로 받은 매출도 「발급 부족」에 나와요. 「세액 불일치」는 합계는 같은데 공급가액과 세액이 다른 고객이에요.</Note>
      </Section>
      {canManage && <Button variant="outline" className="w-full h-11 rounded-xl gap-1.5 bg-card" disabled={!issue.drafts.length} onClick={() => setIssuing(true)}><FileDown className="h-4 w-4" />일괄발급 초안 엑셀 받기</Button>}
      {canManage && issue.review.length > 0 && <IssueReviewNote review={issue.review} />}
      <SearchField value={q} onChange={(v) => { setQ(v); setLimit(100); }} placeholder="고객 이름·사업자번호" />
      <div className="flex flex-wrap gap-1.5">
        {(["diff", "missing", "over", "vat", "rounding", "ok", "walkin"] as const).filter((f) => f !== "walkin" || all.some((c) => c.state === "walkin")).map((f) => <Chip key={f} on={only === f} onClick={() => { setOnly(f); setLimit(100); }}>{f === "diff" ? "차이 있음" : COMPARE_LABEL[f]} {all.filter((c) => match(c, f)).length.toLocaleString("ko-KR")}</Chip>)}
      </div>
      <ul className="rounded-3xl border bg-card divide-y overflow-hidden">
        {list.slice(0, limit).map((c) => (
          <li key={c.id ?? "none"} className="px-4 py-3 space-y-1.5">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0"><span className="block font-semibold break-words">{c.id && c.state !== "walkin" ? <Link to={`/customers/${c.id}`} className="hover:underline">{c.name}</Link> : c.name}</span>
                {c.state === "walkin" ? <span className="block text-xs text-muted-foreground">고객을 모르는 판매 모음이라 세금계산서를 끊을 수 없어요</span> : c.id && <span className="block text-xs text-muted-foreground tabular-nums">{c.bizNo ? fmtBizNo(c.bizNo) : "사업자번호 없음"}</span>}</span>
              <Badge tone={COMPARE_TONE[c.state]}>{COMPARE_LABEL[c.state]}</Badge>
            </div>
            {c.lines.map((l) => (
              <div key={l.type} className="text-xs tabular-nums">
                <div className="flex justify-between gap-2"><span className="text-muted-foreground">{TAX_TYPE_LABEL[l.type]} 차이</span><span className="text-sm font-semibold">{won(l.diff)}</span></div>
                <p className="text-right text-[11px] text-muted-foreground">원장 {won(l.ledger_total)} · 계산서 {won(l.invoice_total)} ({l.invoice_n}건)</p>
                {l.state !== "ok" && <p className="text-right text-[11px] text-muted-foreground">공급가액 차이 {won(l.diffSupply)} · 세액 차이 {won(l.diffVat)}</p>}
              </div>
            ))}
          </li>
        ))}
        {!list.length && <li className="px-4 py-10 text-center text-sm text-muted-foreground">{only === "diff" && !q ? "차이 나는 고객이 없어요" : "맞는 고객이 없어요"}</li>}
      </ul>
      <ShowMore shown={Math.min(limit, list.length)} total={list.length} onMore={() => setLimit((l) => l + 100)} />
      {issuing && <TaxIssueDialog companies={companies} companyId={companyId} drafts={issue.drafts} exempt={issue.exempt} review={issue.review} defaultDate={to < today ? to : today} hasSales={hasSales} unknown={unknown} onClose={() => setIssuing(false)} />}
    </div>
  );
}
