import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, FileUp, Landmark, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader, Segmented } from "@/components/page/PageParts";
import { won } from "@/components/purchases/purchaseData";
import { BalanceCards } from "@/components/bank/BalanceCards";
import { BankSettingsDialog } from "@/components/bank/BankSettingsDialog";
import { BankUploadDialog } from "@/components/bank/BankUploadDialog";
import { CashBook } from "@/components/bank/CashBook";
import { OutflowInbox } from "@/components/bank/OutflowInbox";
import { LoanBoard } from "@/components/bank/loans/LoanBoard";
import { TxList } from "@/components/bank/TxList";
import { EMPTY_OPTIONS, useBankAccounts, useOutflowOptions } from "@/components/bank/bankData";
import { useUserRole } from "@/hooks/useUserRole";
import { pickBankFile } from "@/lib/bankExcel";
import { ALL_COMPANIES, balanceTotals, filterAccounts } from "@/lib/bankReconcile";
import { cn } from "@/lib/utils";

type BankTab = "out" | "tx" | "cash" | "loan";
const TABS: BankTab[] = ["out", "tx", "cash", "loan"];
const SUBS: Record<BankTab, string> = {
  out: "회사 통장 잔액을 한 번에 보고, 나간 돈을 정리해요",
  tx: "회사 통장 잔액을 한 번에 보고, 나간 돈을 정리해요",
  cash: "지점마다 현금이 들어오고 나간 것을 적어요",
  loan: "은행 대출의 금리·이자 날·만기를 챙겨요",
};

/**
 * 통장·자금 (관리자 또는 「통장·자금 조회」): 회사 통장 잔액(전체 통합/사업장별), 정리할 출금, 거래 내역, 현금 출납부, 대출.
 * 거래는 은행 문자와 NH 엑셀로 들어오고, 입금은 미수금 관리에서, 출금은 여기서 사람이 정리한다.
 * 현금 출납부(?tab=cash)와 대출(?tab=loan)은 통장과 따로라 통장을 하나도 등록하지 않아도 쓴다.
 */
export default function BankPage() {
  const { isAdmin, hasPermission } = useUserRole();
  const canManage = hasPermission("manage_bank");
  const [params, setParams] = useSearchParams();
  const tab: BankTab = TABS.find((t) => t === params.get("tab")) ?? "out";
  const bankTab = tab === "out" || tab === "tx";
  const [company, setCompany] = useState<string>(ALL_COMPANIES);
  const [upload, setUpload] = useState<{ file: File | null } | null>(null);
  const [settings, setSettings] = useState(false);
  const [over, setOver] = useState(false);
  const { data: accounts = [], isLoading, error } = useBankAccounts();
  const { data: options = EMPTY_OPTIONS, isError: optionsFailed } = useOutflowOptions();
  const current = company !== ALL_COMPANIES && !accounts.some((a) => a.company_id === company) ? ALL_COMPANIES : company;
  const shown = filterAccounts(accounts, current);
  const totals = balanceTotals(shown);
  const canDrop = canManage && bankTab && accounts.some((a) => a.is_active) && !upload && !settings;

  return (
    <div className={cn("space-y-4 max-w-5xl rounded-3xl", over && "outline outline-2 outline-dashed outline-primary outline-offset-8")}
      onDragOver={(e) => { if (canDrop && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { if (!canDrop) return; e.preventDefault(); setOver(false); const got = pickBankFile(e.dataTransfer.files); if (got.file) setUpload({ file: got.file }); else toast.error(got.error); }}>
      <PageHeader title="통장·자금" sub={SUBS[tab]} actions={canManage && bankTab && (
        <>
          <Button className="h-11 rounded-xl" disabled={!accounts.some((a) => a.is_active)} onClick={() => setUpload({ file: null })}><FileUp className="h-4 w-4 mr-1.5" />NH 엑셀 올리기</Button>
          <Button variant="outline" className="h-11 rounded-xl" onClick={() => setSettings(true)}><Settings2 className="h-4 w-4 mr-1.5" />통장 설정</Button>
        </>
      )} />
      <Segmented<BankTab> label="통장·자금 보기" value={tab} onChange={(t) => setParams((p) => { const n = new URLSearchParams(p); if (t === "out") n.delete("tab"); else n.set("tab", t); n.delete("loan"); return n; }, { replace: true })}
        options={[{ value: "out", label: `출금 정리${totals.pendingOut ? ` ${totals.pendingOut}` : ""}` }, { value: "tx", label: "거래 내역" }, { value: "cash", label: "현금 출납부" }, { value: "loan", label: "대출" }]} />
      {tab === "cash" ? <CashBook canManage={canManage} isAdmin={isAdmin} />
        : tab === "loan" ? <LoanBoard accounts={accounts} canManage={canManage} />
        : error ? <p className="text-sm text-destructive">통장을 불러오지 못했어요: {(error as Error).message}</p> : isLoading ? <Skeleton className="h-56 rounded-3xl" /> : accounts.length === 0 ? (
        <div className="rounded-3xl border bg-card p-8 text-center space-y-3">
          <Landmark className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="font-semibold">등록한 통장이 없어요</p>
          <p className="text-sm text-muted-foreground">{isAdmin ? "통장을 등록하면 은행 문자와 NH 엑셀이 그 통장으로 모여요." : "관리자가 통장을 등록하면 잔액과 거래가 보여요."}</p>
          {isAdmin && <Button onClick={() => setSettings(true)}>통장 등록하기</Button>}
        </div>
      ) : (
        <>
          <BalanceCards accounts={accounts} company={current} onCompany={setCompany} />
          {totals.pendingIn > 0 && hasPermission("view_receivables") && (
            <Link to="/receivables" className="flex items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm hover:bg-muted/50">
              <span className="min-w-0">확인 안 한 입금 <b>{totals.pendingIn}건</b> <span className="text-muted-foreground tabular-nums">{won(totals.pendingInAmount)}</span> · 미수금 관리에서 승인해요</span><ChevronRight className="h-4 w-4 ml-auto shrink-0" />
            </Link>
          )}
          {tab === "out" ? <OutflowInbox accounts={shown} all={accounts} canManage={canManage} /> : <TxList accounts={shown} all={accounts} canManage={canManage} />}
        </>
      )}
      {upload && <BankUploadDialog accounts={accounts} initialFile={upload.file} onClose={() => setUpload(null)} />}
      {settings && <BankSettingsDialog accounts={accounts} options={options} optionsFailed={optionsFailed} isAdmin={isAdmin} onClose={() => setSettings(false)} />}
    </div>
  );
}
