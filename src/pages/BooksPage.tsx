import { useSearchParams } from "react-router-dom";
import { PageHeader, SectionNav } from "@/components/page/PageParts";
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
import { tabParams } from "@/components/ledger/frame/bookPick";

const TABS = {
  entry: { sub: "전산이 만들지 않는 전표를 직접 쳐요", el: EntryBoard }, approve: { sub: "올라온 전표를 보고 승인하거나 돌려보내요", el: ApproveBoard },
  account: { sub: "계정 하나에 들고 난 돈과 잔액을 줄마다 봐요", el: AccountBook }, partner: { sub: "거래처마다 외상과 갚은 돈, 남은 잔액을 봐요", el: PartnerBook },
  day: { sub: "하루나 한 달 동안 계정마다 얼마가 움직였는지 봐요", el: DayBook }, trial: { sub: "모든 계정의 합계와 잔액이 맞는지 봐요", el: TrialBook },
  bs: { sub: "그날 가진 것과 갚을 것을 봐요", el: BalanceSheet }, is: { sub: "한 해 동안 번 돈과 쓴 돈을 정해진 양식으로 봐요", el: IncomeStatement },
  opening: { sub: "세무사가 준 시산표의 잔액을 넣어요. 나중에 채워도 돼요", el: OpeningBoard }, chart: { sub: "계정 번호와 이름을 보고 우리 계정을 더해요", el: ChartBoard },
} as const;
type Tab = keyof typeof TABS;

/**
 * 회계 장부 (/books, 세무·마감 조회 권한): 전표 직접 입력·승인, 장부, 재무제표, 기초 설정. 전산이 만든 전표(gl_vouchers)와 손으로 친 전표를 함께 센다.
 * 탭을 바꿔도 조회 조건(사업자·지점·기간: ?co=&br=&from=&to=)은 남고, 그 화면만의 값(계정·찾는 말)은 지운다 (frame/useBookPick)
 */
export default function BooksPage() {
  const [params, setParams] = useSearchParams();
  const tab = validTab(BOOKS_SECTIONS, params.get("tab")) as Tab, View = TABS[tab].el;
  return (
    <div className="space-y-4">
      <PageHeader title="회계 장부" sub={TABS[tab].sub} />
      <SectionNav label="회계 장부 화면" groups={BOOKS_SECTIONS} value={tab} onChange={(t) => setParams((p) => tabParams(p, t, "entry"), { replace: true })} />
      <View />
    </div>
  );
}
