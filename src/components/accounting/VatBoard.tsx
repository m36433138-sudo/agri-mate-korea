import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BookBar, BookTable, Money, bookExcel, money, printBook, printSection, useBookKeys, useBookPick, type BookCol } from "@/components/ledger/frame";
import { SearchField, ShowMore } from "@/components/page/PageParts";
import { rowsSheet, vatMonthTotals, vatPeriodOf, vatSplitRows, type VatRow } from "@/lib/accountingViews";
import { filterCustomers } from "@/lib/customerSearch";
import { fetchAllRows } from "@/lib/pagination";
import { asTaxType, TAX_TYPE_LABEL, TAX_TYPES, type TaxType } from "@/lib/taxType";
import { currentVatPeriod, monthlySheetRows, summarize, summarySheetRows, vatMonthly, vatPeriodRange, VAT_PERIOD_LABEL, VAT_PERIODS, type VatMonth, type VatPeriodKey, type VatSummaryData } from "@/lib/vatSummary";
import { cn } from "@/lib/utils";
import { Note, Retry, Section, Tile, Warn } from "./AccParts";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const count = (n: number | null) => (n === null ? "" : n.toLocaleString("ko-KR"));

const SPLIT_COLS: BookCol<VatRow>[] = [
  { key: "label", head: "구분", grow: true, value: (r) => r.label },
  { key: "n", head: "건수", width: "5rem", align: "right", value: (r) => r.n, cell: (r) => <span className="tabular-nums">{count(r.n)}</span>, card: "sub" },
  { key: "supply", head: "공급가", num: true, value: (r) => r.supply, cell: (r) => <Money v={r.supply} tone="minus" /> },
  { key: "vat", head: "세액", num: true, value: (r) => r.vat, cell: (r) => <Money v={r.vat} tone="minus" /> },
  { key: "total", head: "합계", num: true, value: (r) => r.total, cell: (r) => <Money v={r.total} tone="minus" /> },
  { key: "memo", head: "비고", width: "11rem", value: (r) => r.memo, card: "sub" },
];
const pay = (v: number) => <Money v={v} className={cn("font-semibold", v < 0 && "text-sky-700 dark:text-sky-300")} />;
const monthCols = (t: ReturnType<typeof vatMonthTotals>): BookCol<VatMonth>[] => [
  { key: "ym", head: "달", width: "5.75rem", value: (m) => m.ym, className: "tabular-nums" },
  { key: "salesSupply", head: "과세 공급가", group: "매출", num: true, width: "7rem", value: (m) => m.salesSupply, foot: t.salesSupply },
  { key: "salesVat", head: "매출세액", group: "매출", num: true, width: "6.5rem", value: (m) => m.salesVat, foot: t.salesVat },
  { key: "zero", head: "영세율·면세", group: "매출", num: true, width: "7rem", value: (m) => m.zeroSales + m.exemptSales, foot: t.zeroSales + t.exemptSales },
  { key: "purchaseSupply", head: "공급가", group: "매입·지출", num: true, width: "6.5rem", value: (m) => m.purchaseSupply, foot: t.purchaseSupply },
  { key: "purchaseVat", head: "매입세액", group: "매입·지출", num: true, width: "6.5rem", value: (m) => m.purchaseVat, foot: t.purchaseVat },
  { key: "expenseVat", head: "지출 세액", group: "매입·지출", num: true, width: "5.75rem", value: (m) => m.expenseVat, foot: t.expenseVat },
  { key: "pendingVat", head: "계산서 없는 세액", group: "매입·지출", num: true, width: "7.25rem", value: (m) => m.pendingVat, foot: t.pendingVat },
  { key: "payable", head: "납부 (−환급)", num: true, width: "7.25rem", value: (m) => m.payable, cell: (m) => pay(m.payable), foot: t.payable },
];

/**
 * 부가세 집계 (회사 전체, vat_summary): 부가세 기·분기별 매출·매입·지출 부가세와 예상 납부세액. 세무사 확인 전 참고값.
 * 조회 줄과 표·엑셀·인쇄는 회계 장부와 같은 틀을 쓴다. 기간은 부가세 기간(1기·2기·예정·확정·한 해)만 고르고, 고른 기간은 다른 탭에도 이어진다.
 */
export function VatBoard() {
  const pick = useBookPick();
  const hit = useMemo(() => vatPeriodOf(pick.from, pick.to), [pick.from, pick.to]);
  // 다른 탭에서 넘어온 기간이 부가세 기간이 아니면(이번 달 등) 지금의 부가세 기를 보여 준다
  const [own, setOwn] = useState(() => currentVatPeriod(pick.today));
  const { year, key } = hit ?? own;
  const choose = (y: number, k: VatPeriodKey) => { setOwn({ year: y, key: k }); const [f, t] = vatPeriodRange(y, k); pick.set({ from: f, to: t }); };
  const [from, to] = vatPeriodRange(year, key);
  const [custOpen, setCustOpen] = useState(false);
  useBookKeys({ "[": () => choose(year - 1, key), "]": () => choose(year + 1, key) });

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["vat-summary", from, to],
    queryFn: async () => {
      const { data: d, error: e } = await supabase.rpc("vat_summary", { p_from: from, p_to: to });
      if (e) throw new Error(e.message);
      return d as unknown as VatSummaryData;
    },
  });
  const s = useMemo(() => summarize(data), [data]);
  const months = useMemo(() => vatMonthly(data, from, to), [data, from, to]);
  const rows = useMemo(() => vatSplitRows(s), [s]);
  const mCols = useMemo(() => monthCols(vatMonthTotals(months)), [months]);
  const switchDate = data?.switch_date ?? "";
  const beforeSwitch = !!switchDate && from < switchDate;
  const afterSwitch = !!switchDate && to >= switchDate;
  const ready = !isLoading && !error && !!data;
  const period = `${year}년 ${VAT_PERIOD_LABEL[key]}`;

  // 화면의 안내·주의와 같은 글을 인쇄물 아래에도 적는다
  const salesNote = `${beforeSwitch && afterSwitch ? `${md(switchDate)} 전은 천년경영(신천년) ${won(s.salesBySrc.mj.total)}, 그 뒤는 CSGM 장부 ${won(s.salesBySrc.app.total)}예요.` : afterSwitch ? "CSGM 장부(거래 원장) 기준이에요." : `장부 전환일(${switchDate || "—"}) 전이라 천년경영(신천년) 원장 기준이에요.`}${beforeSwitch ? " 천년경영 줄은 부가세가 있으면 과세, 0이면 영세율로 셌어요." : ""} 돈을 돌려준 「환불 지급」 줄은 뺐어요.`;
  const discountNote = s.discounts.n > 0 ? `입금 할인 ${won(s.discounts.mj + s.discounts.app)} (${s.discounts.n}건)은 끝전 정리·조정이 섞여 있어 매출에서 빼지 않았어요. 매출 에누리로 신고할 건이 있으면 세무사와 따로 맞춰 주세요.` : null;
  const pendingWarn = s.purchases.pending.n > 0 ? `「계산서 받음」 표시가 없는 매입이 ${s.purchases.pending.n}건 (부가세 ${won(s.purchases.pending.vat)}) 있어요. 세금계산서를 받아야 공제되니 매입세액에는 안 넣었어요. 받은 것은 매입관리에서 표시하면 바로 들어가요. 다 받으면 매입세액은 ${won(s.inputVat + s.pendingVat)}이에요.` : null;
  const noVatWarn = s.purchases.nNoVat > 0 ? `부가세 칸이 빈 매입 전표가 ${s.purchases.nNoVat}건 있어요.` : null;
  const expWarn = s.expenses.nNoVat > 0 ? `부가세가 안 적힌 지출이 ${s.expenses.nNoVat}건 있어요. 카드·영수증의 부가세를 적어야 매입세액에 들어가요 (면세 품목이면 그대로 두세요).` : null;
  const expNote = "매입 전표에서 같이 생긴 지출은 매입에서 세서 여기선 뺐어요. 지출 부가세는 적힌 만큼 다 넣었어요. 공제가 안 되는 것(접대비, 승용차 기름값, 간이영수증 등)은 세무사와 확인해 주세요.";

  const excel = () => bookExcel(`부가세집계_${from}_${to}`, [rowsSheet("요약", summarySheetRows(s), [30, 8, 15, 15, 15, 44]), rowsSheet("월별", monthlySheetRows(months), [10, 16, 14, 14, 14, 14, 24, 22, 14, 16])]);
  const print = () => printBook({
    title: "부가세 집계", company: "회사 전체", period, landscape: true, sub: `${from} ~ ${to}`, cols: SPLIT_COLS, rows, kind: (r) => r.kind, indent: () => 1,
    notes: [
      `매출세액 ${won(s.outputVat)} − 매입세액 ${won(s.inputVat)} = ${s.payable < 0 ? "예상 환급세액" : "예상 납부세액"} ${won(Math.abs(s.payable))} (세무사 확인 전 참고값)`,
      ...(s.pendingVat ? [`아직 계산서가 없는 부가세 ${won(s.pendingVat)}은 매입세액에서 뺐어요.`] : []),
      `영세율·면세 매출 ${won(s.sales.영세.total + s.sales.면세.total)} (${(s.sales.영세.n + s.sales.면세.n).toLocaleString("ko-KR")}건)`,
      salesNote, ...[discountNote, pendingWarn, noVatWarn, expWarn].filter((x): x is string => !!x), expNote,
      `고객 과세 구분: ${TAX_TYPES.map((t) => `${TAX_TYPE_LABEL[t]} ${s.customers[t].toLocaleString("ko-KR")}명`).join(", ")}`,
    ],
  }, [printSection({ heading: "달별 (영세율과 면세를 따로 적은 표는 엑셀의 「월별」에 있어요)", cols: mCols, rows: months })]);

  const box = "h-11 md:h-9", arrow = "h-11 w-11 md:h-9 md:w-8";
  return (
    <div className="space-y-3">
      <BookBar pick={pick} period="none" company={false} branch={false} onExcel={ready ? excel : undefined} onPrint={ready ? print : undefined} keys={[{ keys: "[", also: "]", label: "앞뒤 해" }]}>
        <div className={cn("flex shrink-0 items-center rounded-xl border bg-card md:rounded-[8px]", box)} role="group" aria-label="해">
          <Button variant="ghost" size="icon" className={arrow} aria-label="지난해" title="지난해 ([)" onClick={() => choose(year - 1, key)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="flex-1 px-1 text-center font-bold tabular-nums md:text-[13px]">{year}년</span>
          <Button variant="ghost" size="icon" className={arrow} aria-label="다음 해" title="다음 해 (])" onClick={() => choose(year + 1, key)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <span className="hidden text-xs text-muted-foreground tabular-nums md:inline">{from} ~ {to} · 회사 전체</span>
      </BookBar>
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="group" aria-label="부가세 기간">
        {VAT_PERIODS.map((k) => (
          <button key={k} type="button" aria-pressed={key === k} onClick={() => choose(year, k)}
            className={cn("h-9 shrink-0 rounded-full border px-3 text-sm md:h-8 md:text-[13px]", key === k ? "border-primary bg-primary/10 font-semibold text-primary" : "text-muted-foreground")}>{VAT_PERIOD_LABEL[k]}</button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground tabular-nums md:hidden">{from} ~ {to}</p>

      {error ? <Retry busy={isFetching} onRetry={() => void refetch()}>부가세 집계를 불러오지 못했어요: {(error as Error).message}</Retry>
        : isLoading ? <Skeleton className="h-64 rounded-3xl" /> : (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Tile label="매출세액" value={won(s.outputVat)} sub={`과세 매출 ${s.sales.과세.n.toLocaleString("ko-KR")}건의 부가세`} />
            <Tile label="매입세액" value={won(s.inputVat)}
              sub={`계산서·카드로 산 것 + 지출${s.pendingVat ? ` · 아직 계산서가 없는 부가세 ${won(s.pendingVat)}은 뺐어요` : ""}`} />
            <Tile label={s.payable < 0 ? "예상 환급세액" : "예상 납부세액"} value={won(Math.abs(s.payable))}
              valueTone={s.payable < 0 ? "text-sky-700 dark:text-sky-300" : undefined} sub="매출세액 − 매입세액 · 세무사 확인 전 참고값" />
            <Tile label="영세율·면세 매출" value={won(s.sales.영세.total + s.sales.면세.total)} sub={`부가세 0 · ${(s.sales.영세.n + s.sales.면세.n).toLocaleString("ko-KR")}건`} />
          </div>

          <BookTable<VatRow> label="매출·매입 구분" cols={SPLIT_COLS} rows={rows} rowKey={(r) => r.id} kind={(r) => r.kind} indent={() => 1} maxHeight="none"
            renderCard={(r) => r.kind === "group" ? <span className="font-bold">{r.label}</span> : <>
              <span className="min-w-0 flex-1">
                <span className={cn("block", r.kind ? "font-bold" : "text-muted-foreground")}>{r.label} <span className="text-xs font-normal text-muted-foreground tabular-nums">{count(r.n)}건</span></span>
                <span className="block text-[11px] text-muted-foreground tabular-nums">공급가 {money(r.supply, "0")} · 세액 {money(r.vat, "0")}{r.memo ? ` · ${r.memo}` : ""}</span>
              </span>
              <span className={cn("shrink-0 tabular-nums", r.kind ? "font-extrabold" : "font-semibold")}>{money(r.total, "0")}원</span>
            </>} />

          <div className="grid gap-3 lg:grid-cols-2">
            <Section title="매출에서 알아 둘 것">
              <Note>{salesNote}</Note>
              {discountNote && <Note>{discountNote}</Note>}
            </Section>
            <Section title="매입에서 알아 둘 것" action={<Link to="/purchases" className="text-xs text-primary underline-offset-2 hover:underline">매입관리</Link>}>
              {pendingWarn && <Warn>{pendingWarn}</Warn>}
              {noVatWarn && <Warn>{noVatWarn}</Warn>}
              {!pendingWarn && !noVatWarn && <Note>계산서 표시가 없거나 부가세 칸이 빈 매입이 없어요.</Note>}
            </Section>
            <Section title="지출 (매입 전표 밖)" action={<Link to="/expenses" className="text-xs text-primary underline-offset-2 hover:underline">지출 관리</Link>}>
              {expWarn && <Warn>{expWarn}</Warn>}
              <Note>{expNote}</Note>
            </Section>
            <Section title="고객 과세 구분" action={<Button variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={() => setCustOpen(true)}><Users className="h-3.5 w-3.5" />영세율·면세 고객</Button>}>
              <div className="grid grid-cols-3 gap-2">
                {TAX_TYPES.map((t) => (
                  <div key={t} className="rounded-xl bg-muted/50 px-3 py-2">
                    <p className="text-xs text-muted-foreground">{TAX_TYPE_LABEL[t]}</p>
                    <p className="font-bold tabular-nums">{s.customers[t].toLocaleString("ko-KR")}명</p>
                  </div>
                ))}
              </div>
              <Note>고객 정보 수정의 「부가세」에서 바꿔요. 바꾸면 장부 전환일 뒤 그 고객의 CSGM 매출 줄도 공급가·부가세가 다시 나뉘어요 (금액은 그대로).</Note>
            </Section>
          </div>

          <h2 className="px-1 pt-1 font-bold">달별</h2>
          <BookTable<VatMonth> label="달별 부가세" cols={mCols} rows={months} rowKey={(m) => m.ym} maxHeight="none" footLabel="합계"
            renderCard={(m) => <>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold tabular-nums">{Number(m.ym.slice(5))}월 <span className="text-xs font-normal text-muted-foreground">{m.ym.slice(0, 4)}</span></span>
                <span className="block text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere]">
                  매출세액 {won(m.salesVat)} · 매입세액 {won(m.purchaseVat + m.expenseVat)}
                  {m.pendingVat ? ` · 계산서 없는 것 ${won(m.pendingVat)}` : ""}
                  {m.zeroSales + m.exemptSales ? ` · 영세율·면세 ${won(m.zeroSales + m.exemptSales)}` : ""}
                </span>
              </span>
              <span className={cn("shrink-0 text-right font-bold tabular-nums", m.payable < 0 && "text-sky-700 dark:text-sky-300")}>
                <span className="block text-[11px] font-normal text-muted-foreground">{m.payable < 0 ? "환급" : "납부"}</span>
                {won(Math.abs(m.payable))}
              </span>
            </>} />
        </>
      )}
      <TaxCustomersDialog open={custOpen} onOpenChange={setCustOpen} />
    </div>
  );
}

type TaxCustomer = { id: string; name: string; phone: string | null; phone2: string | null; address: string | null; tax_type: string };

/** 영세율·면세 고객 목록 (고객을 누르면 고객 상세) */
function TaxCustomersDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<TaxType | "all">("all");
  const [limit, setLimit] = useState(100);
  const { data = [], isLoading } = useQuery({
    queryKey: ["tax-type-customers"],
    enabled: open,
    queryFn: () => fetchAllRows<TaxCustomer>((a, b) => supabase.from("customers").select("id, name, phone, phone2, address, tax_type")
      .neq("tax_type", "과세").order("name").order("id").range(a, b)),
  });
  const rows = useMemo(() => {
    const byType = only === "all" ? data : data.filter((c) => asTaxType(c.tax_type) === only);
    return filterCustomers(byType, q);
  }, [data, only, q]);
  const count = (t: TaxType) => data.filter((c) => asTaxType(c.tax_type) === t).length;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[88vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader className="text-left">
          <DialogTitle>영세율·면세 고객</DialogTitle>
          <DialogDescription>천년경영에서 부가세 0으로 받던 고객을 영세율로 옮겨 두었어요. 틀린 고객은 고객 상세 → 정보 수정 → 「부가세」에서 고쳐요.</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1.5 flex-wrap">
          {(["all", "영세", "면세"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={only === t} onClick={() => setOnly(t)}
              className={cn("h-9 px-3 rounded-full border text-sm", only === t ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
              {t === "all" ? `모두 ${data.length}` : `${TAX_TYPE_LABEL[t]} ${count(t)}`}
            </button>
          ))}
        </div>
        <SearchField value={q} onChange={(v) => { setQ(v); setLimit(100); }} placeholder="이름·전화·주소" />
        {isLoading ? <Skeleton className="h-40 rounded-2xl" /> : (
          <div className="divide-y rounded-2xl border">
            {rows.slice(0, limit).map((c) => (
              <Link key={c.id} to={`/customers/${c.id}`} onClick={() => onOpenChange(false)} className="flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-muted/50">
                <span className="min-w-0">
                  <span className="block font-medium truncate">{c.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">{[c.phone, c.address].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="shrink-0 text-xs rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5">{TAX_TYPE_LABEL[asTaxType(c.tax_type)]}</span>
              </Link>
            ))}
            {!rows.length && <p className="px-3 py-6 text-center text-sm text-muted-foreground">맞는 고객이 없어요</p>}
          </div>
        )}
        <ShowMore shown={Math.min(limit, rows.length)} total={rows.length} onMore={() => setLimit((l) => l + 100)} />
      </DialogContent>
    </Dialog>
  );
}
