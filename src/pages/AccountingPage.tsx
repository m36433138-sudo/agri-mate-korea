import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PageHeader, SectionNav, Segmented } from "@/components/page/PageParts";
import { ACCOUNTING_SECTIONS, validTab } from "@/lib/sectionTabs";
import { MonthCloseBoard } from "@/components/accounting/MonthCloseBoard";
import { StockLedgerBoard } from "@/components/accounting/StockLedgerBoard";
import { TaxExportBoard } from "@/components/accounting/TaxExportBoard";
import { TaxInvoiceBoard } from "@/components/accounting/TaxInvoiceBoard";
import { OutsideSalesDialog, OutsideSalesNote } from "@/components/accounting/OutsideSales";
import { VatBoard } from "@/components/accounting/VatBoard";
import { tabParams } from "@/components/ledger/frame/bookPick";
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
  // 탭을 바꿔도 조회 조건(사업자·지점·기간)과 하던 순서로 돌아가는 길(back)은 남기고, 그 화면만의 값(kind, d …)은 지운다
  const setTab = (t: AccTab) => setParams((p) => tabParams(p, t, "now", { back: p.get("back"), backTitle: p.get("backTitle"), outside: p.get("outside") }), { replace: true });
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

