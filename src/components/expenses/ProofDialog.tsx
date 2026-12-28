import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Chip, MoneyInput } from "@/components/bank/BankParts";
import { callRpc } from "@/lib/callRpc";
import { NO_DEDUCT, NO_DEDUCT_HINT, PROOFS, PROOF_HINT, guessDeduct, lacksProof, proofView, type NoDeduct, type Proof, type ProofRow } from "@/lib/expenseProof";
import type { Expense } from "@/lib/expenses";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
export type ProofTarget = ProofRow & Pick<Expense, "id" | "expense_date" | "vendor" | "description">;
/** 증빙·공제가 바뀌면 지출과 부가세 숫자를 다시 읽는다 */
export const invalidateProof = (qc: ReturnType<typeof useQueryClient>) => Promise.all([["expenses"], ["vat"], ["flow"], ["due"]].map((queryKey) => qc.invalidateQueries({ queryKey })));

/** 지출 한 줄(또는 여러 줄)의 증빙과 부가세 공제. 저장할 때 전산이 채워 두므로 다를 때만 연다 */
export function ProofDialog({ rows, onClose }: { rows: ProofTarget[] | null; onClose: () => void }) {
  const qc = useQueryClient();
  const one = rows?.length === 1 ? rows[0] : null, first = rows?.[0];
  const [proof, setProof] = useState<Proof | null>(null);
  const [ok, setOk] = useState<boolean | null>(null);
  const [reason, setReason] = useState<NoDeduct | null>(null);
  const [guests, setGuests] = useState("");
  const [vat, setVat] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!first) return;
    const v = proofView(first);
    setProof(v.proof); setOk(v.ok); setReason(v.reason); setGuests(first.guests ?? ""); setVat(first.vat ? Number(first.vat).toLocaleString("ko-KR") : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 창을 열 때 한 번만 채운다
  }, [first?.id]);
  if (!rows?.length || !first) return null;
  const amount = rows.reduce((s, r) => s + Number(r.amount), 0), treat = rows.every((r) => r.category === "접대");
  const pickProof = (p: Proof) => { setProof(p); const g = guessDeduct(first.category, p); setOk(g.ok); setReason(g.reason); };
  const problems = [...(!proof ? ["증빙을 골라 주세요"] : []), ...(ok === null ? ["부가세를 공제받는지 골라 주세요"] : []), ...(ok === false && !reason ? ["공제가 안 되는 까닭을 골라 주세요"] : [])];
  const vatNo = Number(vat.replace(/,/g, "")) || 0, vatChanged = !!one && vatNo !== Number(one.vat ?? 0);
  const save = async () => {
    setSaving(true);
    try {
      await callRpc("set_expense_proof", { p: { ids: rows.map((r) => r.id), proof_type: proof, deductible: ok, reason: ok === false ? reason : null, ...(treat ? { guests } : {}), ...(vatChanged ? { vat: vatNo || null } : {}) } });
      await invalidateProof(qc);
      toast.success(`지출 ${rows.length}건을 고쳤어요`);
      onClose();
    } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className={`sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="증빙과 부가세" onClose={onClose} onSave={save} saving={saving} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <div className={`flex-1 overflow-y-auto space-y-5 pb-4 ${formDialogBodyClass}`}>
          <div className="rounded-2xl bg-muted/50 px-3 py-2.5 text-sm">
            <DialogDescription className="text-xs">{one ? `${one.expense_date.replace(/-/g, ".")} · ${one.category}` : `같은 종류 ${rows.length}건을 한꺼번에 고쳐요`}</DialogDescription>
            <p className="font-semibold break-words">{one ? [one.vendor, one.description].filter(Boolean).join(" · ") : [...new Set(rows.map((r) => r.category))].join(", ")}</p>
            <p className="tabular-nums">{won(amount)}</p>
          </div>
          <div className="space-y-2">
            <Label>어떤 증빙이에요?</Label>
            <div className="flex flex-wrap gap-1.5">{PROOFS.map((p) => <Chip key={p} on={proof === p} onClick={() => pickProof(p)}>{p}</Chip>)}</div>
            {proof && <p className="text-xs text-muted-foreground">{PROOF_HINT[proof]}</p>}
            {lacksProof({ ...first, proof_type: proof }) && <p className="text-xs text-amber-700 dark:text-amber-300">3만원이 넘으면 계산서·카드·현금영수증이 있어야 비용으로 인정돼요. 받을 수 있는지 거래처에 물어보세요.</p>}
          </div>
          <div className="space-y-2">
            <Label>부가세를 공제받나요?</Label>
            <div className="flex flex-wrap gap-1.5">
              <Chip on={ok === true} onClick={() => { setOk(true); setReason(null); }}>공제돼요</Chip>
              <Chip on={ok === false} onClick={() => setOk(false)}>공제 안 돼요</Chip>
            </div>
            {ok === null && (first.category === "유류비" || first.category === "차량 유지") && <p className="text-xs text-muted-foreground">트럭·승합·경차는 공제되고, 승용차는 안 돼요. 카드마다 한 번 고르면 다음부터는 저절로 채워요.</p>}
            {ok === false && (
              <div className="space-y-1.5 pt-1">
                <div className="flex flex-wrap gap-1.5">{NO_DEDUCT.map((r) => <Chip key={r} on={reason === r} onClick={() => setReason(r)}>{r}</Chip>)}</div>
                {reason && <p className="text-xs text-muted-foreground">{NO_DEDUCT_HINT[reason]}</p>}
              </div>
            )}
          </div>
          {one && proof !== "계산서" && proof !== "없음" && proof !== "간이영수증" && (
            <div className="space-y-1.5">
              <Label>영수증에 적힌 부가세</Label>
              <div className="flex gap-2"><MoneyInput label="부가세" value={vat} onChange={setVat} className="h-11" />
                <button type="button" className="shrink-0 rounded-xl border px-3 text-sm min-h-11" onClick={() => setVat(Math.round(Number(one.amount) / 11).toLocaleString("ko-KR"))}>10%로 채우기</button></div>
              <p className="text-xs text-muted-foreground">영수증에 부가세가 따로 없으면 비워 두세요.</p>
            </div>
          )}
          {treat && <div className="space-y-1.5"><Label htmlFor="proof-guests">누구와 썼나요?</Label><Input id="proof-guests" className="h-11" maxLength={200} value={guests} onChange={(e) => setGuests(e.target.value)} placeholder="예: 거래처가 담당자 외 2명" /></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
