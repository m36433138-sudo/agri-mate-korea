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
import { buildHometaxIssueWorkbook, fmtBizNo, ISSUE_PER_FILE, issueCuts, issueProblems, type IssueDraft, type TaxCompany } from "@/lib/hometaxExcel";
import type { IssueReview } from "@/lib/taxReconcile";
import { TAX_TYPE_LABEL } from "@/lib/taxType";
import { cn } from "@/lib/utils";
import { CompanyName, Note, Warn } from "./AccParts";

const draftKey = (d: IssueDraft) => `${d.customerId}|${d.taxType}`;

/** 정상 계산서 한 장으로 볼 수 없어 초안에서 뺀 고객 */
export function IssueReviewNote({ review }: { review: IssueReview[] }) {
  return <Warn>확인이 필요해 초안에서 뺀 것이 {review.length}건 있어요: {review.slice(0, 5).map((r) => `${r.name} ${TAX_TYPE_LABEL[r.taxType]} (${r.reason})`).join(" / ")}{review.length > 5 ? " …" : ""}. 원장과 계산서를 확인하고 홈택스에서 따로 발급해 주세요.</Warn>;
}

/** 원장보다 발급이 부족한 금액 → 홈택스 일괄발급 초안. 원장에는 사업장 구분이 없어서 어느 사업장이 누구에게 발급할지는 직원이 고른다 */
export function TaxIssueDialog({ companies, companyId, drafts, exempt, review, defaultDate, hasSales, unknown, onClose }: {
  companies: TaxCompany[]; companyId: string | null; drafts: IssueDraft[]; exempt: number; review: IssueReview[]; defaultDate: string; hasSales: boolean; unknown: number; onClose: () => void;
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
  const cuts = issueCuts(picked);
  const problems = [...issueProblems(c, picked, { writeDate, itemName, purpose }), ...(checked ? [] : ["이 기간 매출 파일을 모두 올렸는지 확인해 주세요"])];

  const save = async () => {
    setBusy(true);
    try {
      const XLSX = await import("xlsx");
      const books = buildHometaxIssueWorkbook(XLSX, c!, picked, { writeDate, itemName, purpose });
      books.forEach((wb, i) => XLSX.writeFile(wb, `홈택스일괄발급초안_${c!.company_name.replace(/[\\/:*?"<>|]/g, "")}_${writeDate}${books.length > 1 ? `_${i + 1}` : ""}.xlsx`));
      toast.success(`${picked.length}건을 초안 엑셀로 받았어요`, { description: `홈택스 양식과 입력 내용을 확인한 뒤 올려 주세요. 아직 발급된 것은 아니에요.${blank ? ` 등록번호가 빈칸인 ${blank}건은 먼저 채워야 해요.` : ""}`, duration: 10_000 });
      onClose();
    } catch (e) { toast.error("엑셀을 만들지 못했어요", { description: (e as Error).message }); } finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-2xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="일괄발급 초안" onClose={onClose} onSave={() => void save()} saving={busy} saveDisabled={problems.length > 0} blockedReasons={problems} saveLabel="받기" />
        <DialogDescription className="sr-only">발급이 부족한 매출을 홈택스 일괄발급 초안 엑셀로 받아요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          <Warn>받는 파일은 초안이에요. 홈택스 양식과 입력 내용을 확인한 뒤 올려 주세요. 홈택스에서 받은 빈 양식과 칸 순서를 맞춰 보고, 처음에는 1건만 올려 보세요. 홈택스에서 「발급」까지 눌러야 발급돼요.</Warn>
          <div className="space-y-1.5"><p className="text-sm font-semibold">발급할 사업장을 골라 주세요</p>
            <div className="flex flex-wrap gap-1.5">{companies.map((x) => <Chip key={x.id} on={company === x.id} onClick={() => setCompany(x.id)}><CompanyName>{x.company_name}</CompanyName></Chip>)}</div>
            <Note>거래 원장에는 사업장 구분이 없어요. 이 사업장이 발급할 고객만 아래에서 골라 주세요. 공급자 정보는 <Link to="/quotes/companies" className="underline">사업자 관리</Link>에서 가져와요.</Note></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="tax-issue-date">작성일자</Label><Input id="tax-issue-date" type="date" value={writeDate} onChange={(e) => setWriteDate(e.target.value)} className="h-11" /></div>
            <div className="space-y-1.5"><Label>영수·청구</Label><div className="flex gap-1.5">{(["청구", "영수"] as const).map((p) => <Chip key={p} on={purpose === p} onClick={() => setPurpose(p)}>{p}</Chip>)}</div></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="tax-issue-item">품목 이름</Label><Input id="tax-issue-item" value={itemName} maxLength={100} onChange={(e) => setItemName(e.target.value)} className="h-11" /></div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">발급할 고객 {picked.length}/{drafts.length}</p>
              <Chip on={picked.length === drafts.length && drafts.length > 0} disabled={!drafts.length} onClick={() => setOn(picked.length === drafts.length ? new Set() : new Set(drafts.map(draftKey)))}>모두 고르기</Chip></div>
            <ul className="rounded-2xl border divide-y text-sm">
              {drafts.map((d) => (
                <li key={draftKey(d)}><label className="flex items-start gap-3 px-3 py-2.5 min-h-12 cursor-pointer">
                  <Checkbox className="mt-0.5" checked={on.has(draftKey(d))} onCheckedChange={(v) => { const n = new Set(on); if (v) n.add(draftKey(d)); else n.delete(draftKey(d)); setOn(n); }} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="min-w-0 break-words font-medium">{d.name}</span><span className="ml-auto shrink-0 tabular-nums font-semibold">{won(d.supply + d.vat)}</span></span>
                    <span className="flex flex-wrap justify-between gap-x-3 text-xs tabular-nums text-muted-foreground"><span className={cn(!d.bizNo && "text-amber-700 dark:text-amber-300")}>{TAX_TYPE_LABEL[d.taxType]} · {d.bizNo ? fmtBizNo(d.bizNo) : "등록번호 빈칸"}</span><span className="ml-auto">공급가 {won(d.supply)} · 세액 {won(d.vat)}</span></span>
                  </span>
                </label></li>
              ))}
              {!drafts.length && <li className="px-3 py-6 text-center text-muted-foreground">초안을 만들 고객이 없어요</li>}
            </ul>
          </div>
          {picked.length > 0 && <p className="text-sm font-semibold tabular-nums">합계 {won(picked.reduce((s, d) => s + d.supply + d.vat, 0))}{picked.length > ISSUE_PER_FILE ? ` · ${ISSUE_PER_FILE}건씩 ${Math.ceil(picked.length / ISSUE_PER_FILE)}개 파일` : ""}</p>}
          {blank > 0 && <Warn>사업자번호가 없는 고객 {blank}명은 「공급받는자 등록번호」를 빈칸으로 둬요. 주민등록번호로 발급하는 고객은 홈택스에 올리기 전에 받은 엑셀에서 직접 적어 주세요. CSGM은 주민등록번호를 엑셀에 넣지 않아요.</Warn>}
          {cuts.length > 0 && <Warn>상호·주소·이메일이 길어 뒤가 잘리는 고객이 있어요: {cuts.slice(0, 5).join(", ")}{cuts.length > 5 ? " …" : ""}. 받은 엑셀에서 고쳐 주세요.</Warn>}
          {review.length > 0 && <IssueReviewNote review={review} />}
          {exempt > 0 && <Note>면세 {exempt}건은 전자계산서 양식이 달라서 뺐어요. 홈택스에서 따로 발급해 주세요.</Note>}
          {!hasSales && <Warn>이 기간에 올린 홈택스 매출 계산서가 하나도 없어요. 이미 발급한 계산서가 있는데 안 올렸다면 두 번 발급하게 돼요.</Warn>}
          {unknown > 0 && <Warn>어느 고객 것인지 모르는 매출 계산서가 {unknown}건 있어요. 이미 발급한 고객이 「발급 부족」으로 보일 수 있으니 「계산서 목록 → 고객 미확인」에서 고객을 먼저 골라 주세요.</Warn>}
          <label className="flex items-start gap-2 text-sm min-h-9"><Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => setChecked(!!v)} /><span>이 기간에 발급한 매출 세금계산서를 모든 사업장 것까지 홈택스에서 받아 올렸어요</span></label>
          <Note>공급받는자 성명에는 고객 이름을 그대로 넣고, 종사업장번호·업태·종목은 빈칸으로 둬요. 대표자 이름이 다르면 받은 엑셀에서 고쳐 주세요.</Note>
        </div>
      </DialogContent>
    </Dialog>
  );
}
