import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { ChevronLeft, ChevronRight, Download, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, SearchField, SectionNav, Segmented, ShowMore } from "@/components/page/PageParts";
import { ACCOUNTING_SECTIONS, validTab } from "@/lib/sectionTabs";
import { MonthCloseBoard } from "@/components/accounting/MonthCloseBoard";
import { StockLedgerBoard } from "@/components/accounting/StockLedgerBoard";
import { TaxExportBoard } from "@/components/accounting/TaxExportBoard";
import { TaxInvoiceBoard } from "@/components/accounting/TaxInvoiceBoard";
import { OutsideSalesDialog, OutsideSalesNote } from "@/components/accounting/OutsideSales";
import { Note, Section, Tile, Warn } from "@/components/accounting/AccParts";
import { TaxNow } from "@/components/vat/TaxNow";
import { TaxCalendarBoard } from "@/components/vat/TaxCalendarBoard";
import { FarmBoard } from "@/components/vat/FarmBoard";
import { DeductBoard } from "@/components/vat/DeductBoard";
import { CompanyBoard } from "@/components/vat/CompanyBoard";
import { AssetBoard } from "@/components/books/AssetBoard";
import { PackBoard } from "@/components/books/PackBoard";
import { ProfitBoard } from "@/components/books/ProfitBoard";
import { VoucherBoard } from "@/components/books/VoucherBoard";
import { VatPick } from "@/components/vat/VatPick";
import { VatReadyPanel } from "@/components/vat/VatReadyParts";
import { useRulesBoard, useVatPick } from "@/components/vat/vatData";
import { kstToday } from "@/components/used/usedData";
import { fetchAllRows } from "@/lib/pagination";
import { filterCustomers } from "@/lib/customerSearch";
import { asTaxType, TAX_TYPE_LABEL, TAX_TYPES, type TaxType } from "@/lib/taxType";
import {
  currentVatPeriod, monthlySheetRows, summarize, summarySheetRows, vatMonthly, vatPeriodRange, VAT_PERIOD_LABEL, VAT_PERIODS,
  type Amt, type VatPeriodKey, type VatSummaryData,
} from "@/lib/vatSummary";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

type AccTab = "now" | "calendar" | "vat" | "invoice" | "farm" | "deduct" | "company" | "stock" | "export" | "close" | "profit" | "vouchers" | "assets" | "pack";
const TAB_SUB: Record<AccTab, string> = {
  now: "이번 달 마감과 다가오는 신고를 순서대로 해요",
  calendar: "세금을 언제까지 신고하고 내는지, 얼마 냈는지 적어요",
  farm: "부가세 없이 판 고객이 농민인지 확인하고 판 금액을 모아요",
  deduct: "부가세를 돌려받을 수 있는 지출인지 골라요",
  company: "거래마다 어느 사업자 일인지 나눠 봐요",
  vat: "부가세 신고 기간별로 매출·매입 부가세를 모아 봐요",
  invoice: "홈택스 매출·매입 엑셀을 올려 매입·원장과 맞춰 봐요",
  stock: "부품이 언제 얼마나 들고 났는지, 기말 재고가 얼마인지 봐요",
  export: "매출·입금·매입·지출을 더존 전표로 바꿔 세무사에게 넘겨요",
  close: "마감한 기간의 돈 기록은 고치거나 지울 수 없게 잠가요",
  profit: "판 돈에서 물건 값과 비용을 빼 얼마 벌었는지 봐요",
  vouchers: "기록에서 저절로 만들어 저장해 둔 전표를 봐요",
  assets: "차량·기계처럼 오래 쓰는 것의 값을 여러 해로 나눠요",
  pack: "세무사에게 줄 자료를 파일 하나로 받아요",
};

/**
 * 세무·마감 (관리자 또는 「세무·마감 조회」):
 * - 지금 할 일: 하던 순서·다가오는 세금·정할 것 (탭을 안 고르면 이것), 세무 달력 (?tab=calendar)
 * - 부가세 집계(?tab=vat): 부가세 기·분기별로 매출(과세·영세율·면세)·매입·지출 부가세를 모아 매출세액 − 매입세액 = 예상 납부세액 (세무사 확인 전 참고값)
 * - 세금계산서: 홈택스 매출·매입 엑셀을 올려 매입·지출과 연결하고, 매출은 원장과 비교, 일괄발급 초안 엑셀 (?tab=invoice)
 * - 재고 수불부: 부품별 기초·매입·출고·이동·조정·기말을 이동평균단가 금액으로 (?tab=stock)
 * - 세무사 자료: 기간의 돈 기록을 더존 매입매출·일반전표·분개장 엑셀로 (?tab=export, 계정과목은 관리자가 세무사 계정에 맞춤)
 * - 손익·전표: 월 손익(?tab=profit), 저장된 전표와 정정(?tab=vouchers), 장부 자산·감가상각(?tab=assets), 세무사 꾸러미(?tab=pack)
 * - 월마감: 마감일까지의 돈 기록을 잠그고(관리자), 마감/다시 열기 기록을 본다 (?tab=close)
 */
export default function AccountingPage() {
  const [params, setParams] = useSearchParams();
  const tab = validTab(ACCOUNTING_SECTIONS, params.get("tab")) as AccTab;
  const setTab = (t: AccTab) => setParams((p) => { const n = new URLSearchParams(p); n.delete("d"); if (t === "now") n.delete("tab"); else n.set("tab", t); return n; }, { replace: true });
  // 장부에 안 들어간 거래(고객 없는 판매 등): 월마감 확인 목록·부가세 집계에서 ?outside=1 로 연다
  const outside = params.get("outside") === "1";
  const setOutside = (v: boolean) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set("outside", "1"); else n.delete("outside"); return n; }, { replace: true });
  return (
    <div className="space-y-4">
      <PageHeader title="세무·마감" sub={TAB_SUB[tab]} />
      <SectionNav label="세무·마감 화면" groups={ACCOUNTING_SECTIONS} value={tab} onChange={(t) => setTab(t as AccTab)} />
      {(tab === "now" || tab === "vat" || tab === "close" || tab === "export") && <OutsideSalesNote onOpen={() => setOutside(true)} />}
      {tab === "now" ? <TaxNow /> : tab === "calendar" ? <TaxCalendarBoard /> : tab === "farm" ? <FarmBoard /> : tab === "deduct" ? <DeductBoard /> : tab === "company" ? <CompanyBoard /> : tab === "close" ? <MonthCloseBoard /> : tab === "invoice" ? <TaxInvoiceBoard /> : tab === "stock" ? <StockLedgerBoard /> : tab === "export" ? <TaxExportBoard /> : tab === "profit" ? <ProfitBoard /> : tab === "vouchers" ? <VoucherBoard /> : tab === "assets" ? <AssetBoard /> : tab === "pack" ? <PackBoard /> : <VatTab />}
      <OutsideSalesDialog open={outside} onOpenChange={setOutside} />
    </div>
  );
}

/** 부가세 집계: 회사 전체 표(예전 그대로)와 사업자 하나의 예상 */
function VatTab() {
  const { data: b } = useRulesBoard();
  const { company, key, set } = useVatPick();
  const [one, setOne] = useState(() => !!new URLSearchParams(window.location.search).get("back"));
  const cur = b?.companies.find((c) => c.id === company) ?? b?.companies[0];
  if (!b || b.companies.length < 2) return <VatBoard />;
  return (
    <div className="space-y-4">
      <Segmented<"all" | "one"> label="무엇을 볼까요" value={one ? "one" : "all"} onChange={(v) => setOne(v === "one")} options={[{ value: "all", label: "회사 전체" }, { value: "one", label: "사업자마다" }]} />
      {one && cur ? <><VatPick companies={b.companies} company={cur.id} periodKey={key} set={set} /><VatReadyPanel key={cur.id + key} company={cur.id} name={cur.name} periodKey={key} /></> : <VatBoard />}
    </div>
  );
}

function VatBoard() {
  const today = kstToday();
  const start = currentVatPeriod(today);
  const [year, setYear] = useState(start.year);
  const [key, setKey] = useState<VatPeriodKey>(start.key);
  const [from, to] = vatPeriodRange(year, key);
  const [custOpen, setCustOpen] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["vat-summary", from, to],
    queryFn: async () => {
      const { data: d, error: e } = await supabase.rpc("vat_summary", { p_from: from, p_to: to });
      if (e) throw new Error(e.message);
      return d as unknown as VatSummaryData;
    },
  });
  const s = useMemo(() => summarize(data), [data]);
  const months = useMemo(() => vatMonthly(data, from, to), [data, from, to]);
  const switchDate = data?.switch_date ?? "";
  const beforeSwitch = !!switchDate && from < switchDate;
  const afterSwitch = !!switchDate && to >= switchDate;

  const exportXlsx = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summarySheetRows(s)), "요약");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthlySheetRows(months)), "월별");
    XLSX.writeFile(wb, `부가세집계_${from}_${to}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center h-11 rounded-xl border bg-card">
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="지난해" onClick={() => setYear((y) => y - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="px-1 font-bold tabular-nums">{year}년</span>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="다음 해" onClick={() => setYear((y) => y + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <Button variant="outline" className="h-11 rounded-xl gap-1.5 ml-auto" onClick={exportXlsx} disabled={isLoading || !!error}><Download className="h-4 w-4" />엑셀</Button>
      </div>
      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
        {VAT_PERIODS.map((k) => (
          <button key={k} type="button" aria-pressed={key === k} onClick={() => setKey(k)}
            className={cn("shrink-0 h-9 px-3 rounded-full border text-sm", key === k ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>{VAT_PERIOD_LABEL[k]}</button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">{from} ~ {to}</p>

      {error ? <p className="text-sm text-destructive">부가세 집계를 불러오지 못했어요: {(error as Error).message}</p>
        : isLoading ? <Skeleton className="h-64 rounded-3xl" /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Tile label="매출세액" value={won(s.outputVat)} sub={`과세 매출 ${s.sales.과세.n.toLocaleString("ko-KR")}건의 부가세`} />
            <Tile label="매입세액" value={won(s.inputVat)}
              sub={`계산서·카드로 산 것 + 지출${s.pendingVat ? ` · 아직 계산서가 없는 부가세 ${won(s.pendingVat)}은 뺐어요` : ""}`} />
            <Tile label={s.payable < 0 ? "예상 환급세액" : "예상 납부세액"} value={won(Math.abs(s.payable))}
              valueTone={s.payable < 0 ? "text-sky-700 dark:text-sky-300" : undefined} sub="매출세액 − 매입세액 · 세무사 확인 전 참고값" />
            <Tile label="영세율·면세 매출" value={won(s.sales.영세.total + s.sales.면세.total)} sub={`부가세 0 · ${(s.sales.영세.n + s.sales.면세.n).toLocaleString("ko-KR")}건`} />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Section title="매출">
              {TAX_TYPES.map((t) => <AmtRow key={t} label={TAX_TYPE_LABEL[t]} a={s.sales[t]} />)}
              <AmtRow label="합계" a={s.salesAll} strong />
              <Note>
                {beforeSwitch && afterSwitch
                  ? <>{md(switchDate)} 전은 천년경영(신천년) {won(s.salesBySrc.mj.total)}, 그 뒤는 CSGM 장부 {won(s.salesBySrc.app.total)}예요.</>
                  : afterSwitch ? <>CSGM 장부(거래 원장) 기준이에요.</> : <>장부 전환일({switchDate || "—"}) 전이라 천년경영(신천년) 원장 기준이에요.</>}
                {beforeSwitch && " 천년경영 줄은 부가세가 있으면 과세, 0이면 영세율로 셌어요."}
                {" 돈을 돌려준 「환불 지급」 줄은 뺐어요."}
              </Note>
              {s.discounts.n > 0 && (
                <Note>입금 할인 {won(s.discounts.mj + s.discounts.app)} ({s.discounts.n}건)은 끝전 정리·조정이 섞여 있어 매출에서 빼지 않았어요. 매출 에누리로 신고할 건이 있으면 세무사와 따로 맞춰 주세요.</Note>
              )}
            </Section>

            <Section title="매입" action={<Link to="/purchases" className="text-xs text-primary underline-offset-2 hover:underline">매입관리</Link>}>
              <AmtRow label="계산서 받음·카드" a={s.purchases.deduct} />
              <AmtRow label="아직 계산서가 없는 것" a={s.purchases.pending} />
              {s.purchases.returns.n > 0 && <AmtRow label="반품 (빼기)" a={s.purchases.returns} minus />}
              <AmtRow label="합계" a={s.purchases.net} strong />
              {s.purchases.pending.n > 0 && (
                <Warn>「계산서 받음」 표시가 없는 매입이 {s.purchases.pending.n}건 (부가세 {won(s.purchases.pending.vat)}) 있어요. 세금계산서를 받아야 공제되니 매입세액에는 안 넣었어요. 받은 것은 매입관리에서 표시하면 바로 들어가요. 다 받으면 매입세액은 {won(s.inputVat + s.pendingVat)}이에요.</Warn>
              )}
              {s.purchases.nNoVat > 0 && <Warn>부가세 칸이 빈 매입 전표가 {s.purchases.nNoVat}건 있어요.</Warn>}
            </Section>

            <Section title="지출 (매입 전표 밖)" action={<Link to="/expenses" className="text-xs text-primary underline-offset-2 hover:underline">지출 관리</Link>}>
              <AmtRow label="지출" a={{ n: s.expenses.n, supply: s.expenses.amount - s.expenses.vat, vat: s.expenses.vat, total: s.expenses.amount }} strong />
              {s.expenses.nNoVat > 0 && (
                <Warn>부가세가 안 적힌 지출이 {s.expenses.nNoVat}건 있어요. 카드·영수증의 부가세를 적어야 매입세액에 들어가요 (면세 품목이면 그대로 두세요).</Warn>
              )}
              <Note>매입 전표에서 같이 생긴 지출은 매입에서 세서 여기선 뺐어요. 지출 부가세는 적힌 만큼 다 넣었어요. 공제가 안 되는 것(접대비, 승용차 기름값, 간이영수증 등)은 세무사와 확인해 주세요.</Note>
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

          <Section title="달별">
            <div className="divide-y">
              {months.map((m) => (
                <div key={m.ym} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold tabular-nums">{Number(m.ym.slice(5))}월 <span className="text-xs text-muted-foreground font-normal">{m.ym.slice(0, 4)}</span></p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      매출세액 {won(m.salesVat)} · 매입세액 {won(m.purchaseVat + m.expenseVat)}
                      {m.pendingVat ? ` · 계산서 없는 것 ${won(m.pendingVat)}` : ""}
                      {m.zeroSales + m.exemptSales ? ` · 영세율·면세 ${won(m.zeroSales + m.exemptSales)}` : ""}
                    </p>
                  </div>
                  <p className={cn("shrink-0 text-right font-bold tabular-nums", m.payable < 0 && "text-sky-700 dark:text-sky-300")}>
                    <span className="block text-[11px] font-normal text-muted-foreground">{m.payable < 0 ? "환급" : "납부"}</span>
                    {won(Math.abs(m.payable))}
                  </p>
                </div>
              ))}
            </div>
          </Section>
        </>
      )}
      <TaxCustomersDialog open={custOpen} onOpenChange={setCustOpen} />
    </div>
  );
}

/** 한 줄: 이름 · 합계 / 그 아래 공급가 · 세액 · 건수 (휴대폰에서 옆으로 밀리지 않게 두 줄) */
function AmtRow({ label, a, strong, minus }: { label: string; a: Amt; strong?: boolean; minus?: boolean }) {
  const sign = minus ? "−" : "";
  return (
    <div className={cn("py-1.5", strong && "border-t pt-2")}>
      <div className="flex items-baseline justify-between gap-2">
        <span className={cn("text-sm", strong ? "font-bold" : "text-muted-foreground")}>{label}</span>
        <span className={cn("tabular-nums", strong ? "font-extrabold" : "font-semibold")}>{sign}{won(a.total)}</span>
      </div>
      <p className="text-[11px] text-muted-foreground tabular-nums text-right">
        공급가 {sign}{won(a.supply)} · 세액 {sign}{won(a.vat)} · {a.n.toLocaleString("ko-KR")}건
      </p>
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
