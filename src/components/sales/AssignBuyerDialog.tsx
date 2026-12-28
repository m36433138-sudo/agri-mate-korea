import { useEffect, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { invalidateLedgerMoves } from "@/components/customers/ledgerData";
import { undoMove } from "@/components/customers/LedgerHistoryDialog";
import { useLedgerSwitchDate } from "@/components/receivables/receivableData";
import { invalidateUsed, won } from "@/components/used/usedData";
import { useUserRole } from "@/hooks/useUserRole";
import { callRpc } from "@/lib/callRpc";
import { ONSPOT_METHODS, asksPaid, assignLines, assignPayload, assignProblems, emptyAssign, type AssignForm, type AssignResult, type AssignTarget, type AssignTo } from "@/lib/outsideSales";
import { cn } from "@/lib/utils";

/** 구매자를 정하면 바뀌는 화면들 */
export function invalidateAssign(qc: QueryClient) {
  invalidateLedgerMoves(qc);
  invalidateUsed(qc);
  for (const k of ["customers", "customers-search", "customer-part-sales", "outside-sales", "sale-profits", "vat-summary", "accounting-export", "accounting-close-preview"]) qc.invalidateQueries({ queryKey: [k] });
}

export function PickChips<T extends string>({ value, options, onPick, label }: { value: string; options: readonly (readonly [T, string])[]; onPick: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, t]) => (
        <button key={v} type="button" onClick={() => onPick(v)} aria-pressed={value === v}
          className={cn("min-h-10 rounded-full border px-3.5 text-sm", value === v ? "border-primary bg-primary/15 text-primary font-semibold" : "text-muted-foreground hover:bg-muted")}>{t}</button>
      ))}
    </div>
  );
}

/**
 * 구매자 정하기 (assign_sale_buyer): 고객 없는 부품 판매·구매자를 모르는 기계 판매를
 * 고객에게 잇거나, 현장 손님 장부에 넣거나, 장부에서 뺀다. 저장 전에 잔액이 어떻게 바뀌는지 먼저 보여 준다.
 */
export function AssignBuyerDialog({ open, onOpenChange, target, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; target: AssignTarget; onDone?: () => void }) {
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useUserRole();
  const canTakeOut = isAdmin || hasPermission("manage_receivables");
  const { data: switchDate } = useLedgerSwitchDate();
  const beforeSwitch = !!switchDate && !!target.date && target.date < switchDate;
  const [f, setF] = useState<AssignForm>(() => emptyAssign(target));
  const [busy, setBusy] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 열 때 한 번만 채운다
  useEffect(() => { if (open) setF(emptyAssign(target)); }, [open, target.id, target.machineId]);
  const set = (p: Partial<AssignForm>) => setF((x) => ({ ...x, ...p }));

  const problems = assignProblems(target, f, beforeSwitch);
  const canPreview = open && !problems.length && !(f.to === "customer" && f.isNew);
  const payload = assignPayload(target, f, f.customerId || null, beforeSwitch);
  const { data: preview, error: previewError, isFetching } = useQuery({
    queryKey: ["assign-buyer-preview", payload],
    enabled: canPreview, staleTime: 0, retry: false,
    queryFn: () => callRpc<AssignResult>("assign_sale_buyer", { p: { ...payload, dry: true } }),
  });

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let cid = f.customerId || null;
      if (f.to === "customer" && f.isNew) {
        const { data, error } = await supabase.from("customers").insert({ name: f.newName.trim(), phone: f.newPhone.trim() }).select("id").single();
        if (error) throw error;
        cid = data.id;
        // 이 다음이 거절돼도 고객이 두 번 생기지 않게, 만든 고객을 고른 것으로 바꿔 둔다
        set({ isNew: false, customerId: cid, customerLabel: f.newName.trim() });
      }
      const r = await callRpc<AssignResult>("assign_sale_buyer", { p: assignPayload(target, f, cid, beforeSwitch) });
      invalidateAssign(qc);
      toast.success(f.to === "customer" ? "구매자를 고객으로 이었어요" : f.to === "walkin" ? "현장 손님 장부에 넣었어요" : "장부에서 뺐어요", {
        description: assignLines(f, r).slice(-1)[0], duration: 8000,
        ...(r.move_id && canTakeOut ? { action: { label: "되돌리기", onClick: () => void undoMove(r.move_id!, () => invalidateAssign(qc)) } } : {}),
      });
      onDone?.();
      onOpenChange(false);
    } catch (e) {
      toast.error("저장하지 못했어요", { description: (e as Error).message, duration: 9000 });
    } finally {
      setBusy(false);
    }
  };

  const tos: [AssignTo, string][] = [
    ["customer", "고객에게 잇기"],
    ...(!target.walkin && !beforeSwitch ? [["walkin", "현장 손님 장부에 넣기"] as [AssignTo, string]] : []),
    ...(target.walkin && canTakeOut ? [["none", "장부에서 빼기"] as [AssignTo, string]] : []),
  ];

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent hideClose className={`sm:max-w-lg max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="구매자 정하기" onClose={() => onOpenChange(false)} onSave={save} saving={busy} saveDisabled={problems.length > 0 || !!previewError}
          blockedReasons={problems.length ? problems : previewError ? [(previewError as Error).message] : []} />
        <div className={`flex-1 overflow-y-auto space-y-5 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription asChild>
            <div className="rounded-2xl bg-muted/60 p-3 text-sm space-y-0.5">
              <p className="text-base font-bold text-foreground break-words">{target.title}</p>
              <p className="text-xs">{[target.date && `${target.date} 판매`, target.amount != null && won(target.amount), target.buyer?.trim() && `적어 둔 이름: ${target.buyer.trim()}`].filter(Boolean).join(" · ")}</p>
              <p className="text-xs">{beforeSwitch ? "장부 전환일 전 판매예요. 고객만 잇고 거래 원장은 안 바뀌어요." : target.walkin ? `지금 현장 손님${target.branch ? ` (${target.branch})` : ""} 장부에 받은 돈까지 적혀 있어요.` : "지금 거래 원장·부가세 집계에 안 들어가 있어요."}</p>
            </div>
          </DialogDescription>

          <section className="space-y-2">
            <h3 className="text-sm font-bold">어떻게 할까요?</h3>
            <PickChips label="어떻게 할까요" value={f.to} options={tos} onPick={(to) => set({ to })} />
          </section>

          {f.to === "customer" && (
            <section className="space-y-2">
              <h3 className="text-sm font-bold">누가 샀어요?</h3>
              <PickChips label="고객 고르는 방법" value={f.isNew ? "new" : "old"} options={[["old", "기존 고객"], ["new", "새 고객 등록"]]} onPick={(v) => set({ isNew: v === "new" })} />
              {f.isNew ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1"><Label className="text-xs">이름 *</Label><Input value={f.newName} onChange={(e) => set({ newName: e.target.value })} maxLength={40} /></div>
                  <div className="space-y-1"><Label className="text-xs">연락처 (몰라도 돼요)</Label><Input inputMode="tel" value={f.newPhone} onChange={(e) => set({ newPhone: e.target.value })} placeholder="010-" maxLength={30} /></div>
                </div>
              ) : (
                <CustomerSearchInput value={f.customerLabel} placeholder="고객 이름·전화번호로 찾기"
                  onChange={(v) => set({ customerLabel: v, customerId: "" })} onSelect={(c) => set({ customerId: c.id, customerLabel: c.phone ? `${c.name} (${c.phone})` : c.name })} />
              )}
              {asksPaid(target, f, beforeSwitch) && (
                <div className="space-y-1.5 pt-1">
                  <h3 className="text-sm font-bold">돈은 받았어요?</h3>
                  <PickChips label="돈을 받았는지" value={f.paid} options={[["paid", "그 자리에서 다 받았어요"], ["unpaid", "외상이에요"]]} onPick={(paid) => set({ paid })} />
                  {f.paid === "unpaid" && <p className="text-xs text-muted-foreground">판매 금액이 그 고객 미수금으로 잡혀요. 나중에 받으면 입금전표로 적어요.</p>}
                </div>
              )}
            </section>
          )}

          {((f.to === "walkin") || (asksPaid(target, f, beforeSwitch) && f.paid === "paid")) && (
            <section className="space-y-2">
              {f.to === "walkin" && target.kind === "machine" && (
                <>
                  <h3 className="text-sm font-bold">어느 지점에서 팔았어요?</h3>
                  <PickChips label="지점" value={f.branch} options={[["장흥", "장흥"], ["강진", "강진"]]} onPick={(branch) => set({ branch })} />
                </>
              )}
              <h3 className="text-sm font-bold">돈을 어떻게 받았어요?</h3>
              <PickChips label="받은 방법" value={f.method} options={ONSPOT_METHODS.map((m) => [m, m === "계좌이체" ? "통장" : m] as const)} onPick={(method) => set({ method })} />
              {f.to === "walkin" && <p className="text-xs text-muted-foreground">현장 손님은 누군지 모르는 손님을 모아 적는 장부예요. 그 자리에서 다 받은 판매만 넣어요. 고객 목록과 미수금에는 안 나와요.</p>}
            </section>
          )}

          <section className="rounded-2xl bg-muted/60 p-3 space-y-1.5" aria-live="polite">
            <p className="text-sm font-bold">이렇게 처리돼요</p>
            {previewError ? <p className="text-sm text-destructive">{(previewError as Error).message}</p>
              : preview && canPreview ? <ul className="text-sm space-y-1">{assignLines(f, preview).map((s) => <li key={s} className="flex gap-1.5"><span className="text-muted-foreground">•</span><span>{s}</span></li>)}</ul>
              : <p className="text-xs text-muted-foreground">{problems.length ? `아직: ${problems.join(" · ")}` : f.isNew ? "저장하면 고객관리에 등록하고 이 판매를 이어요." : isFetching ? "확인하는 중..." : ""}</p>}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
