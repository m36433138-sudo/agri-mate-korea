import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Chip } from "@/components/bank/BankParts";
import { won } from "@/components/purchases/purchaseData";
import { buildHometaxIssueWorkbook, fmtBizNo, ISSUE_PER_FILE, issueProblems, type IssueDraft, type TaxCompany } from "@/lib/hometaxExcel";
import { TAX_TYPE_LABEL } from "@/lib/taxType";
import { cn } from "@/lib/utils";
import { Note, Warn } from "./AccParts";

const draftKey = (d: IssueDraft) => `${d.customerId}|${d.taxType}`;

/** 원장보다 덜 끊은 금액 → 홈택스 일괄발급 엑셀. 원장에는 사업장 구분이 없어서 어느 사업장이 누구에게 끊을지는 직원이 고른다 */
export function TaxIssueDialog({ companies, companyId, drafts, exempt, defaultDate, hasSales, unknown, onClose }: {
  companies: TaxCompany[]; companyId: string | null; drafts: IssueDraft[]; exempt: number; defaultDate: string; hasSales: boolean; unknown: number; onClose: () => void;
}) {
  const [company, setCompany] = useState<string | null>(companyId);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [writeDate, setWriteDate] = useState(defaultDate);
  const [itemName, setItemName] = useState("농기계 부품 및 수리");
  const [purpose, setPurpose] = useState<"영수" | "청구">("청구");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const c = companies.find((x) => x.id === company) ?? null;
  const picked = drafts.filter((d) => on.has(draftKey(d)));
  const blank = picked.filter((d) => !d.bizNo).length;
  const problems = [...issueProblems(c, picked, { writeDate, itemName, purpose }), ...(checked ? [] : ["이 기간 매출 파일을 모두 올렸는지 확인해 주세요"])];

  const save = async () => {
    setBusy(true);
    try {
      const XLSX = await import("xlsx");
      const books = buildHometaxIssueWorkbook(XLSX, c!, picked, { writeDate, itemName, purpose });
      books.forEach((wb, i) => XLSX.writeFile(wb, `홈택스일괄발급_${c!.company_name.replace(/[\\/:*?"<>|]/g, "")}_${writeDate}${books.length > 1 ? `_${i + 1}` : ""}.xlsx`));
      toast.success(`${picked.length}건을 엑셀로 받았어요`, { description: blank ? `등록번호가 빈칸인 ${blank}건은 홈택스에 올리기 전에 채워 주세요.` : "홈택스 → 전자세금계산서 일괄발급에 올리면 돼요. 아직 발급된 것은 아니에요." });
      onClose();
    } catch (e) { toast.error("엑셀을 만들지 못했어요", { description: (e as Error).message }); } finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-2xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="홈택스 일괄발급" onClose={onClose} onSave={() => void save()} saving={busy} saveDisabled={problems.length > 0} blockedReasons={problems} saveLabel="받기" />
        <DialogDescription className="sr-only">덜 끊은 매출을 홈택스 일괄발급 엑셀로 받아요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          <div className="space-y-1.5"><p className="text-sm font-semibold">어느 사업장으로 끊어요?</p>
            <div className="flex flex-wrap gap-1.5">{companies.map((x) => <Chip key={x.id} on={company === x.id} onClick={() => setCompany(x.id)}>{x.company_name}</Chip>)}</div>
            <Note>거래 원장에는 사업장 구분이 없어요. 이 사업장이 끊을 고객만 아래에서 골라 주세요. 공급자 정보는 <Link to="/quotes/companies" className="underline">사업자 관리</Link>에서 가져와요.</Note></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="tax-issue-date">작성일자</Label><Input id="tax-issue-date" type="date" value={writeDate} onChange={(e) => setWriteDate(e.target.value)} className="h-11" /></div>
            <div className="space-y-1.5"><Label>영수·청구</Label><div className="flex gap-1.5">{(["청구", "영수"] as const).map((p) => <Chip key={p} on={purpose === p} onClick={() => setPurpose(p)}>{p}</Chip>)}</div></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="tax-issue-item">품목 이름</Label><Input id="tax-issue-item" value={itemName} maxLength={100} onChange={(e) => setItemName(e.target.value)} className="h-11" /></div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">끊을 고객 {picked.length}/{drafts.length}</p>
              <Chip on={picked.length === drafts.length && drafts.length > 0} disabled={!drafts.length} onClick={() => setOn(picked.length === drafts.length ? new Set() : new Set(drafts.map(draftKey)))}>모두 고르기</Chip></div>
            <ul className="rounded-2xl border divide-y text-sm">
              {drafts.map((d) => (
                <li key={draftKey(d)}><label className="flex items-center gap-3 px-3 py-2 min-h-12 cursor-pointer">
                  <Checkbox checked={on.has(draftKey(d))} onCheckedChange={(v) => { const n = new Set(on); if (v) n.add(draftKey(d)); else n.delete(draftKey(d)); setOn(n); }} />
                  <span className="min-w-0 flex-1"><span className="block truncate">{d.name}</span><span className={cn("block text-xs tabular-nums", d.bizNo ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300")}>{TAX_TYPE_LABEL[d.taxType]} · {d.bizNo ? fmtBizNo(d.bizNo) : "등록번호 빈칸"}</span></span>
                  <span className="shrink-0 text-right tabular-nums">{won(d.supply + d.vat)}<span className="block text-xs text-muted-foreground">세액 {won(d.vat)}</span></span>
                </label></li>
              ))}
              {!drafts.length && <li className="px-3 py-6 text-center text-muted-foreground">덜 끊은 고객이 없어요</li>}
            </ul>
          </div>
          {picked.length > 0 && <p className="text-sm font-semibold tabular-nums">합계 {won(picked.reduce((s, d) => s + d.supply + d.vat, 0))}{picked.length > ISSUE_PER_FILE ? ` · ${ISSUE_PER_FILE}건씩 ${Math.ceil(picked.length / ISSUE_PER_FILE)}개 파일` : ""}</p>}
          {blank > 0 && <Warn>사업자번호가 없는 고객 {blank}명은 「공급받는자 등록번호」를 빈칸으로 둬요. 주민등록번호로 끊는 고객은 홈택스에 올리기 전에 받은 엑셀에서 직접 적어 주세요. CSGM은 주민등록번호를 엑셀에 넣지 않아요.</Warn>}
          {exempt > 0 && <Note>면세 {exempt}건은 전자계산서 양식이 달라서 뺐어요. 홈택스에서 따로 끊어 주세요.</Note>}
          {!hasSales && <Warn>이 기간에 올린 홈택스 매출 계산서가 하나도 없어요. 이미 끊은 계산서가 있는데 안 올렸다면 두 번 끊게 돼요.</Warn>}
          {unknown > 0 && <Warn>어느 고객 것인지 모르는 매출 계산서가 {unknown}건 있어요. 이미 끊은 고객이 「덜 끊음」으로 보일 수 있으니 「계산서 목록 → 고객 모름」에서 고객을 먼저 골라 주세요.</Warn>}
          <label className="flex items-start gap-2 text-sm min-h-9"><Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => setChecked(!!v)} /><span>이 기간에 끊은 매출 세금계산서를 모든 사업장 것까지 홈택스에서 받아 올렸어요</span></label>
          <Note>받은 파일은 초안이에요. 홈택스에서 올리고 「발급」까지 눌러야 끊겨요. 홈택스가 양식을 바꾸면 안 올라갈 수 있으니, 처음에는 홈택스에서 받은 빈 양식과 칸 순서를 맞춰 보고 1건만 먼저 올려 보세요.</Note>
        </div>
      </DialogContent>
    </Dialog>
  );
}
