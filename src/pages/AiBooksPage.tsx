import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { PageHeader, SectionTabs } from "@/components/page/PageParts";
import { BankAsk } from "@/components/aiBooks/BankAsk";
import { ExpenseAsk } from "@/components/aiBooks/ExpenseAsk";
import { MonthCheck } from "@/components/aiBooks/MonthCheck";
import { Words } from "@/components/aiBooks/Words";
import { useAiState } from "@/components/aiBooks/aiBooksData";
import { useUserRole } from "@/hooks/useUserRole";
import { trust } from "@/lib/aiBooks";

type Tab = "bank" | "expense" | "words" | "check";

/**
 * AI 경리: 회계를 몰라도 쉬운 말로 답하면 장부가 되는 화면. AI는 권하기만 하고, 사람이 눌러야 저장된다.
 * 통장 돈(통장 거래 정리) · 쓴 돈(지출 등록) · 말로 적기(전표 입력) · 이달 점검(세무·마감 조회). 권한 있는 탭만 보인다.
 */
export default function AiBooksPage() {
  const { hasPermission: can, isLoading } = useUserRole(), [params, setParams] = useSearchParams();
  const bank = can("manage_bank"), expense = can("manage_expenses"), books = can("view_accounting"), words = books && can("manage_accounting");
  const tabs = useMemo(() => ([
    bank && { value: "bank", label: "통장 돈" }, expense && { value: "expense", label: "쓴 돈" }, words && { value: "words", label: "말로 적기" }, books && { value: "check", label: "이달 점검" },
  ].filter(Boolean) as { value: Tab; label: string }[]), [bank, expense, words, books]);
  const tab = tabs.find((t) => t.value === params.get("tab"))?.value ?? tabs[0]?.value;
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-help-private>
      <PageHeader title="AI 경리" sub="AI가 무슨 돈인지 먼저 보고 쉬운 말로 물어요. 맞는 답을 누르면 장부에 적혀요" />
      {!tabs.length ? (!isLoading && <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">통장 거래 정리나 지출 등록 권한이 있으면 쓸 수 있어요. 관리자에게 말씀해 주세요.</p>) : (
        <>
          {tabs.length > 1 && <SectionTabs<Tab> label="AI 경리 화면" value={tab!} options={tabs} onChange={(t) => setParams((p) => { const n = new URLSearchParams(p); n.set("tab", t); return n; }, { replace: true })} />}
          {tab === "bank" ? <BankAsk /> : tab === "expense" ? <ExpenseAsk /> : tab === "words" ? <Words /> : <MonthCheck bank={can("view_bank")} />}
          {(tab === "bank" || tab === "expense") && <Trust />}
        </>
      )}
    </div>
  );
}
/** AI가 권한 대로 고른 비율. 얼마나 믿을지 정할 때 본다 */
function Trust() {
  const { data } = useAiState(), t = data ? trust(data.same, data.changed) : null;
  if (t === null) return null;
  return <p className="px-1 text-xs text-muted-foreground">지난 두 달 동안 AI가 권한 {(data!.same + data!.changed).toLocaleString("ko-KR")}건 가운데 {t}%를 그대로 골랐어요.</p>;
}
