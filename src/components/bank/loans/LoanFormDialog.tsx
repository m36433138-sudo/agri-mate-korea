import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { StaffPicker } from "@/components/StaffPicker";
import { Note } from "@/components/accounting/AccParts";
import type { BankAccountRow } from "@/lib/bankReconcile";
import {
  INTEREST_CYCLES, REPAYMENT_TYPES, cycleLabel, emptyLoanForm, formRate, loanFormFrom, loanFormProblems, loanPayload, pct, tailOf,
  type LoanForm, type LoanRow,
} from "@/lib/loans";
import { cn } from "@/lib/utils";
import { Chip, MoneyInput } from "../BankParts";
import { invalidateLoans, loanRpc, useCompanyNames } from "./loanData";

function Field({ label, htmlFor, hint, children, className }: { label: string; htmlFor?: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-bold text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

/** 대출 등록·고치기. 새로 등록할 때만 지금 금리를 받고, 그 뒤 금리는 「금리 바뀜」 기록으로 적는다 */
export function LoanFormDialog({ loan, accounts, onClose, onSaved }: { loan: LoanRow | null; accounts: BankAccountRow[]; onClose: () => void; onSaved?: (id: string) => void }) {
  const qc = useQueryClient();
  const isNew = !loan;
  const { data: companies = [] } = useCompanyNames();
  const [f, setF] = useState<LoanForm>(() => (loan ? loanFormFrom(loan) : emptyLoanForm()));
  const set = <K extends keyof LoanForm>(k: K, v: LoanForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const problems = loanFormProblems(f, isNew);
  const rate = formRate(f);

  const save = useMutation({
    mutationFn: () => loanRpc<string>("save_loan", { p: loanPayload(f, loan?.id) }),
    onSuccess: (id) => { invalidateLoans(qc); toast.success(isNew ? "대출을 등록했어요" : "대출을 고쳤어요"); onSaved?.(id); onClose(); },
    onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={isNew ? "대출 등록" : "대출 고치기"} onClose={onClose} onSave={() => save.mutate()} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-6 pb-6")}>
          <Group title="어디서 빌렸나요">
            <Field label="빌린 사업자">
              <Select value={f.company_id} onValueChange={(v) => set("company_id", v)}>
                <SelectTrigger aria-label="빌린 사업자"><SelectValue placeholder="사업자 고르기" /></SelectTrigger>
                <SelectContent>{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.company_name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="은행" htmlFor="ln-lender"><Input id="ln-lender" value={f.lender} maxLength={30} onChange={(e) => set("lender", e.target.value)} placeholder="예: 농협" /></Field>
              <Field label="지점 (선택)" htmlFor="ln-office"><Input id="ln-office" value={f.lender_office} maxLength={40} onChange={(e) => set("lender_office", e.target.value)} placeholder="예: ○○지점" /></Field>
            </div>
            <Field label="대출 종류" htmlFor="ln-kind"><Input id="ln-kind" value={f.loan_kind} maxLength={60} onChange={(e) => set("loan_kind", e.target.value)} placeholder="예: 운전자금대출" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="별명 (선택)" htmlFor="ln-nick" hint="목록에 이 이름으로 보여요"><Input id="ln-nick" value={f.nickname} maxLength={30} onChange={(e) => set("nickname", e.target.value)} placeholder="예: 운전자금 ①" /></Field>
              <Field label="계좌번호 끝 4자리" htmlFor="ln-tail" hint={f.account_tail && f.account_tail.replace(/[^0-9]/g, "").length > 4 ? `끝 4자리 ${tailOf(f.account_tail)}만 저장해요` : "번호 전체는 저장하지 않아요"}>
                <Input id="ln-tail" value={f.account_tail} inputMode="numeric" autoComplete="off" maxLength={30} onChange={(e) => set("account_tail", e.target.value.replace(/[^0-9-]/g, ""))} placeholder="0000" />
              </Field>
            </div>
            <Field label="지점 전화 (선택)" htmlFor="ln-phone"><Input id="ln-phone" value={f.office_phone} inputMode="tel" maxLength={15} onChange={(e) => set("office_phone", e.target.value.replace(/[^0-9-]/g, ""))} placeholder="061-000-0000" /></Field>
          </Group>

          <Group title="얼마를 언제까지">
            <Field label="대출금액 (처음 빌린 돈)"><MoneyInput label="대출금액" value={f.principal} onChange={(v) => set("principal", v)} /></Field>
            {!isNew && <Note>잔액은 「원금 갚음」·「더 빌림」 기록으로 바뀌어요. 여기서는 처음 빌린 돈만 고쳐요.</Note>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="대출일" htmlFor="ln-start"><Input id="ln-start" type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} /></Field>
              <Field label={isNew ? "만기일" : "처음 만기일"} htmlFor="ln-mat" hint={isNew ? undefined : "연장은 「만기 연장」 기록으로 적어요"}><Input id="ln-mat" type="date" value={f.first_maturity} onChange={(e) => set("first_maturity", e.target.value)} /></Field>
            </div>
            <Field label="상환 방식">
              <div className="flex flex-wrap gap-2">{REPAYMENT_TYPES.map((t) => <Chip key={t} on={f.repayment_type === t} onClick={() => set("repayment_type", t)}>{t}</Chip>)}</div>
            </Field>
          </Group>

          <Group title="금리">
            <div className="grid grid-cols-2 gap-3">
              <Field label="금리 종류 (선택)" htmlFor="ln-ratekind"><Input id="ln-ratekind" value={f.rate_kind} maxLength={40} onChange={(e) => set("rate_kind", e.target.value)} placeholder="예: 변동 6개월" /></Field>
              <Field label="금리 바뀌는 주기 (개월)" htmlFor="ln-reset" hint="변동금리면 적어 두세요 (다음 바뀌는 날 예상)">
                <Input id="ln-reset" value={f.rate_reset_months} inputMode="numeric" maxLength={2} onChange={(e) => set("rate_reset_months", e.target.value.replace(/[^0-9]/g, ""))} placeholder="예: 6" />
              </Field>
            </div>
            {isNew ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="기준 금리" htmlFor="ln-base"><Input id="ln-base" value={f.base_rate} inputMode="decimal" maxLength={7} onChange={(e) => set("base_rate", e.target.value.replace(/[^0-9.]/g, ""))} placeholder="%" /></Field>
                  <Field label="가산 금리" htmlFor="ln-spread"><Input id="ln-spread" value={f.spread} inputMode="decimal" maxLength={7} onChange={(e) => set("spread", e.target.value.replace(/[^0-9.]/g, ""))} placeholder="%" /></Field>
                  <Field label="적용 금리" htmlFor="ln-rate"><Input id="ln-rate" value={f.applied_rate} inputMode="decimal" maxLength={7} onChange={(e) => set("applied_rate", e.target.value.replace(/[^0-9.]/g, ""))} placeholder={rate != null && !f.applied_rate ? String(rate) : "%"} /></Field>
                </div>
                <p className="text-xs text-muted-foreground">{rate != null ? `지금 금리 ${pct(rate)}로 적어요. ` : ""}기준·가산만 적으면 더해서 적용 금리가 돼요.</p>
                <Field label="이 금리가 적용된 날 (선택)" htmlFor="ln-since" hint="비우면 대출일부터예요. 그 전 금리가 있었으면 등록한 뒤 「금리 바뀜」으로 더 적어요">
                  <Input id="ln-since" type="date" value={f.rate_since} onChange={(e) => set("rate_since", e.target.value)} />
                </Field>
              </>
            ) : <Note>금리가 바뀌면 대출 카드의 「금리 바뀜」으로 적어 주세요. 바뀐 날부터 새 금리로 보여요.</Note>}
          </Group>

          <Group title="이자">
            <div className="grid grid-cols-2 gap-3">
              <Field label="이자 내는 날" htmlFor="ln-day" hint="휴일이면 다음 영업일로 계산해요">
                <div className="flex items-center gap-1.5"><Input id="ln-day" value={f.interest_day} inputMode="numeric" maxLength={2} onChange={(e) => set("interest_day", e.target.value.replace(/[^0-9]/g, ""))} placeholder="예: 18" className="w-20" /><span className="text-sm">일</span></div>
              </Field>
              <Field label="이자 내는 주기">
                <div className="flex flex-wrap gap-1.5">{INTEREST_CYCLES.map((c) => <Chip key={c} on={f.interest_cycle_months === c} onClick={() => set("interest_cycle_months", c)}>{cycleLabel(c)}</Chip>)}</div>
              </Field>
            </div>
            <Field label="이자 나가는 통장 (선택)">
              <Select value={f.pay_account_id || "none"} onValueChange={(v) => set("pay_account_id", v === "none" ? "" : v)}>
                <SelectTrigger aria-label="이자 나가는 통장"><SelectValue placeholder="통장 고르기" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">정하지 않음</SelectItem>
                  {accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.nickname} · {a.account_number_masked}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <label className="flex items-center justify-between gap-3 rounded-2xl border px-3 py-2.5">
              <span className="min-w-0"><span className="block text-sm font-medium">이자 빠지기 이틀 전 알림</span><span className="block text-xs text-muted-foreground">통장 잔액을 미리 채워 두게 알려요 (만기 알림은 늘 가요)</span></span>
              <Switch checked={f.interest_alert} onCheckedChange={(v) => set("interest_alert", v)} aria-label="이자 알림" />
            </label>
          </Group>

          <Group title="그 밖에">
            <Field label="담보·보증 (선택)" htmlFor="ln-coll"><Input id="ln-coll" value={f.collateral} maxLength={80} onChange={(e) => set("collateral", e.target.value)} placeholder="예: 신용, 보증서, 부동산 담보" /></Field>
            <Field label="알림 받을 사람 (선택)" hint="관리자는 늘 받아요. 통장·자금을 볼 수 있는 직원만 받아요">
              <StaffPicker multiple pushHint value={f.notify} onChange={(v) => set("notify", v)} placeholder="직원 고르기" />
            </Field>
            <Field label="메모 (선택)" htmlFor="ln-memo" hint="계좌번호처럼 보이는 숫자는 가려서 저장해요"><Textarea id="ln-memo" value={f.memo} maxLength={500} rows={3} onChange={(e) => set("memo", e.target.value)} /></Field>
          </Group>
        </div>
      </DialogContent>
    </Dialog>
  );
}
