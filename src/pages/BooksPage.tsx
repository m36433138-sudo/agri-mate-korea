import { lazy, Suspense, useMemo, useState, type ComponentType, type LazyExoticComponent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { usePayrollAccess } from "@/components/payroll/payrollData";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserRole } from "@/hooks/useUserRole";
import { BOOK_SUBS, booksMenu, tabGroup, tabLabel } from "@/lib/booksMenu";
import { BOOKS_SECTIONS, validTab } from "@/lib/sectionTabs";
import { AccountBook } from "@/components/ledger/AccountBook";
import { ApproveBoard } from "@/components/ledger/ApproveBoard";
import { BalanceSheet } from "@/components/ledger/BalanceSheet";
import { ChartBoard } from "@/components/ledger/ChartBoard";
import { DayBook } from "@/components/ledger/DayBook";
import { EntryBoard } from "@/components/ledger/EntryBoard";
import { IncomeStatement } from "@/components/ledger/IncomeStatement";
import { OpeningBoard } from "@/components/ledger/OpeningBoard";
import { PartnerBook } from "@/components/ledger/PartnerBook";
import { TrialBook } from "@/components/ledger/TrialBook";
import { BookMenuButton, OpenTabs, useMyMenu, useOpenTabs } from "@/components/ledger/frame/BookMenu";
import { ShellSlotsProvider, type ShellSlots } from "@/components/ledger/frame/BookShell";
import { keptPick } from "@/components/ledger/frame/useBookPick";
import { readPickParams, tabParams, writePickParams } from "@/components/ledger/frame/bookPick";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";

/** 제목 띠 위의 단추: 띠 색 위에서 읽히게 비치는 흰 테두리로, 가장 자주 누르는 것(primary)만 흰 바탕으로 */
const band = "[&_button]:border-primary-foreground/40 [&_button]:bg-primary-foreground/10 [&_button]:text-primary-foreground [&_button:hover]:bg-primary-foreground/25 [&_button:hover]:text-primary-foreground [&_button[data-tone=primary]]:border-transparent [&_button[data-tone=primary]]:bg-primary-foreground [&_button[data-tone=primary]]:font-semibold [&_button[data-tone=primary]]:text-primary";
type View = ComponentType | LazyExoticComponent<ComponentType>;
/** 새 화면은 열 때 받는다: 첫 화면(전표 입력)이 무거워지지 않게 */
const later = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K): View => lazy(() => load().then((m) => ({ default: m[name] })));
const TABS: Record<string, View> = {
  entry: EntryBoard, approve: ApproveBoard, account: AccountBook, partner: PartnerBook, day: DayBook, trial: TrialBook, bs: BalanceSheet, is: IncomeStatement, opening: OpeningBoard, chart: ChartBoard,
  trade: later(() => import("@/components/ledger/TradeBoard"), "TradeBoard"), slips: later(() => import("@/components/ledger/SlipsBoard"), "SlipsBoard"),
  journal: later(() => import("@/components/ledger/JournalBook"), "JournalBook"), general: later(() => import("@/components/ledger/GeneralBook"), "GeneralBook"), cash: later(() => import("@/components/ledger/CashLedger"), "CashLedger"), tradebook: later(() => import("@/components/ledger/TradeBook"), "TradeBook"),
  closing: later(() => import("@/components/ledger/ClosingBoard"), "ClosingBoard"), period: later(() => import("@/components/ledger/PeriodProfit"), "PeriodProfit"),
  vatform: later(() => import("@/components/ledger/VatFormBoard"), "VatFormBoard"), taxsum: later(() => import("@/components/ledger/TaxSumBoard"), "TaxSumBoard"), cardsum: later(() => import("@/components/ledger/CardSumBoard"), "CardSumBoard"), nodeduct: later(() => import("@/components/ledger/NoDeductBoard"), "NoDeductBoard"),
  fund: later(() => import("@/components/ledger/FundDaily"), "FundDaily"), plan: later(() => import("@/components/ledger/FundPlan"), "FundPlan"), deposits: later(() => import("@/components/ledger/DepositsBoard"), "DepositsBoard"),
  popening: later(() => import("@/components/ledger/PartnerOpening"), "PartnerOpening"), partners: later(() => import("@/components/ledger/PartnersBoard"), "PartnersBoard"),
};

/**
 * 회계 장부 (/books, 세무·마감 조회 권한). 전산이 만든 전표(gl_vouchers)와 손으로 친 전표를 함께 센다.
 * 화면 위쪽은 회계 프로그램을 써 본 사람에게 익은 차례다: 제목 띠(전체메뉴 · 화면 이름 · 그 화면의 기능 단추 · 엑셀·인쇄 · 기능모음) → 열어 둔 화면 줄 → 화면(조회 영역 · 표 · 분개 칸 · 가이드 칸).
 * 기능 단추와 엑셀·인쇄는 화면(BookShell, BookBar)이 제목 띠의 빈자리에 그려 넣는다 (ShellSlots).
 * 화면을 바꿔도 조회 조건(사업자·지점·기간: ?co=&br=&from=&to=)은 남고, 그 화면만의 값(계정·찾는 말)은 지운다 (frame/useBookPick)
 */
export default function BooksPage() {
  const [params] = useSearchParams(), nav = useNavigate();
  const tab = validTab(BOOKS_SECTIONS, params.get("tab")), Screen = TABS[tab];
  const { userId, hasPermission, isAdmin, isCustomer } = useUserRole();
  const payroll = !!usePayrollAccess(userId, !isCustomer).data;
  const bank = isAdmin || hasPermission("view_bank") || hasPermission("manage_bank");
  const groups = useMemo(() => booksMenu({ accounting: true, bank, payroll }), [bank, payroll]);
  const my = useMyMenu(), open = useOpenTabs(tab);
  const [fn, setFn] = useState<HTMLElement | null>(null), [out, setOut] = useState<HTMLElement | null>(null), [keys, setKeys] = useState<HTMLElement | null>(null);
  const slots = useMemo<ShellSlots>(() => ({ fn, out, keys }), [fn, out, keys]);
  const key = params.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- params 는 key 가 같으면 같은 값
  const linkOf = useMemo(() => { const today = todayKst(), kept = writePickParams(new URLSearchParams(), readPickParams(params, keptPick(), today, "month"), today); return (t: string) => `/books?${tabParams(kept, t, "entry")}`; }, [key]);
  return (
    <div className="space-y-2 md:-mt-3 lg:-mx-4">
      <header className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-primary px-2 py-1.5 text-primary-foreground print:hidden">
        <BookMenuButton groups={groups} current={tab} linkOf={linkOf} my={my} />
        <span className="h-5 w-px bg-primary-foreground/30" aria-hidden />
        <div className="flex min-w-0 flex-1 items-baseline gap-2 px-1">
          <h1 className="shrink-0 text-[15px] font-bold leading-9"><span className="font-medium opacity-80 max-sm:hidden">{tabGroup(tab)} · </span>{tabLabel(tab)}</h1>
          <p className="min-w-0 truncate text-xs opacity-80 max-lg:hidden">{BOOK_SUBS[tab]}</p>
        </div>
        {/* 화면이 그려 넣는 자리: 기능 단추·기능모음(fn), 엑셀·인쇄(out). 띠 위에서도 읽히게 단추는 카드 색 그대로 둔다 */}
        <div ref={setFn} className={cn("flex min-w-0 items-center empty:hidden max-md:order-last max-md:w-full", band)} />
        <div ref={setOut} className={cn("flex items-center gap-1.5 empty:hidden [&_button]:md:h-8", band)} />
      </header>
      <div className="flex min-w-0 items-end border-b print:hidden">
        <OpenTabs className="min-w-0 flex-1 border-b-0" tabs={open.list} current={tab} linkOf={linkOf} onClose={(t) => { const go = open.close(t); if (go) nav(linkOf(go), { replace: true }); }} />
        <div ref={setKeys} className="hidden shrink-0 self-center pl-3 lg:block" />
      </div>
      <p className="text-[13px] text-muted-foreground lg:hidden">{BOOK_SUBS[tab]}</p>
      <ShellSlotsProvider value={slots}>
        <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}><Screen /></Suspense>
      </ShellSlotsProvider>
    </div>
  );
}
