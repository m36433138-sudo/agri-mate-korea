import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Chip, MoneyInput } from "@/components/bank/BankParts";
import { CATEGORY_HINT, categoryChoices } from "@/lib/expenses";
import { PROOFS, PROOF_HINT, lacksProof, type Proof } from "@/lib/expenseProof";
import { todayKst } from "@/lib/kstDate";

const EMPTY = () => ({ expense_date: todayKst(), vendor: "", description: "", category: "기타", amount: "", vat: "", guests: "", proof: null as Proof | null });
const no = (s: string) => Number(s.replace(/,/g, "")) || 0;

/** 영수증 없이 지출 한 줄 적기. 증빙을 고르면 부가세 공제는 전산이 채운다 */
export function ManualExpenseDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; onSaved: (date: string) => void }) {
  const { toast } = useToast();
  const [f, setF] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const amount = no(f.amount), hasVat = f.proof === "세금계산서" || f.proof === "카드" || f.proof === "현금영수증";
  const problems = [...(!f.description.trim() ? ["무엇에 썼는지 적어 주세요"] : []), ...(!amount ? ["금액을 적어 주세요"] : []), ...(hasVat && no(f.vat) > amount / 11 + 10 ? ["부가세가 금액의 11분의 1보다 커요"] : [])];
  const save = async () => {
    setSaving(true);
    const row = {
      expense_date: f.expense_date, vendor: f.vendor.trim() || null, description: f.description.trim(), category: f.category, amount, source: "manual",
      proof_type: f.proof, vat: hasVat && no(f.vat) ? no(f.vat) : null, guests: f.category === "접대" ? f.guests.trim() || null : null,
      ...(f.proof === "카드" || f.proof === "현금영수증" ? { payment_method: f.proof } : {}),
    };
    const { error } = await supabase.from("expenses").insert(row as never);
    setSaving(false);
    if (error) { toast({ title: "저장하지 못했어요", description: error.message, variant: "destructive" }); return; }
    onSaved(f.expense_date); onOpenChange(false); setF(EMPTY());
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-md max-h-[92vh] flex flex-col overflow-hidden ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="지출 직접 입력" onClose={() => onOpenChange(false)} onSave={save} saving={saving} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <div className={`flex-1 overflow-y-auto space-y-3.5 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs">영수증이 있으면 「영수증 올리기」가 더 빨라요.</DialogDescription>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5"><Label>쓴 날</Label><Input type="date" className="h-11" value={f.expense_date} onChange={(e) => setF({ ...f, expense_date: e.target.value })} aria-label="날짜" /></div>
            <div className="space-y-1.5"><Label>금액</Label><MoneyInput label="금액" className="h-11" value={f.amount} onChange={(amount) => setF({ ...f, amount })} /></div>
          </div>
          <div className="space-y-1.5"><Label>어디에</Label><Input className="h-11" value={f.vendor} placeholder="거래처, 가게 이름" onChange={(e) => setF({ ...f, vendor: e.target.value })} /></div>
          <div className="space-y-1.5"><Label>무엇에</Label><Input className="h-11" value={f.description} placeholder="예: 경유 50L" onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <div className="space-y-1.5">
            <Label>분류</Label>
            <Select value={f.category} onValueChange={(v) => setF({ ...f, category: v })}>
              <SelectTrigger className="h-11" aria-label="분류"><SelectValue /></SelectTrigger>
              <SelectContent>{categoryChoices(f.category).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
            </Select>
            {CATEGORY_HINT[f.category] && <p className="text-xs text-muted-foreground">{CATEGORY_HINT[f.category]}</p>}
          </div>
          {f.category === "접대" && <div className="space-y-1.5"><Label>누구와 썼나요?</Label><Input className="h-11" maxLength={200} value={f.guests} placeholder="예: 거래처가 담당자 외 2명" onChange={(e) => setF({ ...f, guests: e.target.value })} /></div>}
          <div className="space-y-1.5">
            <Label>증빙 (모르면 비워 두세요)</Label>
            <div className="flex flex-wrap gap-1.5">{PROOFS.map((p) => <Chip key={p} on={f.proof === p} onClick={() => setF({ ...f, proof: f.proof === p ? null : p })}>{p}</Chip>)}</div>
            {f.proof && <p className="text-xs text-muted-foreground">{PROOF_HINT[f.proof]}</p>}
            {lacksProof({ category: f.category, amount, proof_type: f.proof }) && <p className="text-xs text-amber-700 dark:text-amber-300">3만원이 넘으면 계산서·카드·현금영수증이 있어야 비용으로 인정돼요.</p>}
          </div>
          {hasVat && (
            <div className="space-y-1.5"><Label>영수증에 적힌 부가세 (없으면 비워 두세요)</Label>
              <div className="flex gap-2"><MoneyInput label="부가세" className="h-11" value={f.vat} onChange={(vat) => setF({ ...f, vat })} /><Button type="button" variant="outline" className="h-11 shrink-0" disabled={!amount} onClick={() => setF({ ...f, vat: Math.round(amount / 11).toLocaleString("ko-KR") })}>10%로 채우기</Button></div></div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
