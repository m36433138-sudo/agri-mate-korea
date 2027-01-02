import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { PickChips } from "@/components/sales/AssignBuyerDialog";
import { invalidateReceivables, useLedgerSwitchDate } from "@/components/receivables/receivableData";
import type { InsuranceRepair } from "@/hooks/useInsurance";
import { callRpc, isHint } from "@/lib/callRpc";
import {
  SHARE_LABEL, SKIP_REASONS, billPayload, billProblems, billingState, emptyBill, leftTotal, payPayload, payProblems,
  type BillForm, type InsuranceState, type PayForm, type Share,
} from "@/lib/insuranceBilling";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";

const won = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;
const money = (s: string) => { const d = s.replace(/[^\d]/g, ""); return d ? Number(d).toLocaleString("ko-KR") : ""; };
const BANK_KEY = "payment-slip.bank";
const recall = () => { try { return localStorage.getItem(BANK_KEY) ?? ""; } catch { return ""; } };

/** 청구·입금이 바뀌면 새로 읽을 화면 */
export function invalidateInsurance(qc: QueryClient) {
  invalidateReceivables(qc);
  for (const k of ["insurance-repairs", "insurance-billing", "inventory", "inventory-stats", "inventory-search", "outside-sales", "vat-summary", "accounting-export", "accounting-close-preview", "payment-slips", "customers"]) qc.invalidateQueries({ queryKey: [k] });
}

/**
 * 보험수리 청구·입금. 청구 전이면 「청구하기」(보험사 몫은 보험사 장부, 자기부담금은 고객 장부에 한 번만),
 * 청구 뒤면 남은 돈·받은 돈 적기·청구 취소. 천년경영이나 수리이력에 이미 적은 건은 까닭만 적고 장부는 안 건드린다.
 */
export function InsuranceBillingDialog({ repair, onClose }: { repair: InsuranceRepair | null; onClose: () => void }) {
  if (!repair) return null;
  return <Body key={`${repair.id}|${repair.billed_on ?? ""}|${repair.no_ledger_reason ?? ""}`} repair={repair} onClose={onClose} />;
}

function Body({ repair: r, onClose }: { repair: InsuranceRepair; onClose: () => void }) {
  const qc = useQueryClient();
  const st = billingState(r);
  const today = todayKst();
  const [busy, setBusy] = useState(false);
  const { data: switchDate } = useLedgerSwitchDate();
  const { data: state } = useQuery({
    queryKey: ["insurance-billing", r.id],
    staleTime: 0,
    queryFn: () => callRpc<InsuranceState>("insurance_billing_state", { p_id: r.id }),
  });

  /* ── 청구하기 ── */
  const { data: items } = useQuery({
    queryKey: ["insurance-billing", r.id, "items"],
    enabled: st === "none",
    queryFn: async () => {
      const { data, error } = await supabase.from("insurance_estimate_items" as never).select("item_type, part_code, part_name, quantity").eq("insurance_repair_id", r.id).order("sort_order");
      if (error) throw error;
      return data as unknown as { item_type: string; part_code: string | null; part_name: string | null; quantity: number }[];
    },
  });
  const [f, setF] = useState<BillForm | null>(null);
  useEffect(() => { if (items && !f) setF(emptyBill(r, items, today)); }, [items]); // eslint-disable-line react-hooks/exhaustive-deps -- 처음 한 번만 채운다
  const set = (p: Partial<BillForm>) => setF((x) => (x ? { ...x, ...p } : x));
  const codes = useMemo(() => (f?.parts ?? []).map((p) => p.part_code), [f?.parts]);
  const { data: stock } = useQuery({
    queryKey: ["insurance-billing", r.id, "stock", codes.join(",")],
    enabled: !!f?.useParts && codes.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("inventory").select("branch, part_code, quantity").in("part_code", codes);
      if (error) throw error;
      return new Map((data ?? []).map((x) => [`${x.branch}|${x.part_code.toUpperCase()}`, x.quantity ?? 0]));
    },
  });
  const problems = f ? billProblems(f, r, switchDate ?? null, today) : ["불러오는 중이에요"];

  /* ── 받은 돈 ── */
  const shares = state?.shares ?? [];
  const open = shares.filter((s) => s.left > 0);
  const [pay, setPay] = useState<PayForm | null>(null);
  const startPay = (s: Share) => setPay({ who: s.who, amount: String(s.left), discount: "", date: today, method: s.who === "insurer" ? "계좌이체" : "", bank: recall() });
  const share = shares.find((s) => s.who === pay?.who);
  const payIssues = pay ? payProblems(pay, share, today) : [];

  const run = async (name: string, args: Record<string, unknown>, okText: string, okDesc?: string, close = false) => {
    if (busy) return;
    setBusy(true);
    try {
      await callRpc(name, args);
      invalidateInsurance(qc);
      toast.success(okText, { description: okDesc });
      setPay(null);
      if (close) onClose();
    } catch (e) {
      if (isHint(e, "insurance_changed") || isHint(e, "insurance_billed")) invalidateInsurance(qc);
      toast.error("저장하지 못했어요", { description: (e as Error).message, duration: 9000 });
    } finally {
      setBusy(false);
    }
  };
  const bill = () => f && run("bill_insurance_repair", { p: billPayload(f, r.id) },
    f.mode === "skip" ? "장부에 안 올리는 것으로 적었어요" : "청구를 올렸어요", f.mode === "skip" ? undefined : "보험사와 고객 거래 원장에 한 번만 적혔어요. 돈을 받으면 「받은 돈 적기」를 눌러 주세요.", true);
  const savePay = () => {
    if (!pay || !share) return;
    if (pay.method === "계좌이체" && pay.bank.trim()) try { localStorage.setItem(BANK_KEY, pay.bank.trim()); } catch { /* 기억 못 해도 된다 */ }
    void run("record_insurance_payment", { p: payPayload(pay, share, r.id) }, "받은 돈을 적었어요");
  };
  const unbill = async () => {
    if (!(await confirmAction(st === "skipped" ? "「장부에 안 올림」 표시를 지울까요?\n다시 청구할 수 있게 「수리완료」로 돌아가요." : "청구를 취소할까요?\n보험사·고객 거래 원장에서 이 청구가 빠지고 「수리완료」로 돌아가요. 뺐던 부품도 재고로 돌아와요.", st === "skipped" ? "delete" : "discard"))) return;
    void run("unbill_insurance_repair", { p_id: r.id }, st === "skipped" ? "표시를 지웠어요" : "청구를 취소했어요");
  };

  const title = st === "none" ? "보험수리 청구" : st === "billed" ? "보험수리 받은 돈" : "보험수리 장부";
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent hideClose className={`sm:max-w-lg max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        {st === "none"
          ? <FormDialogTopBar title={title} onClose={onClose} onSave={bill} saving={busy} saveLabel={f?.mode === "skip" ? "저장" : "청구"} saveDisabled={problems.length > 0} blockedReasons={problems} />
          : <FormDialogTopBar title={title} onClose={onClose} onSave={pay ? savePay : onClose} saving={busy} saveLabel={pay ? "저장" : "닫기"} saveDisabled={!!pay && payIssues.length > 0} blockedReasons={payIssues} />}
        <div className={`flex-1 overflow-y-auto space-y-5 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription asChild>
            <div className="rounded-2xl bg-muted/60 p-3 text-sm space-y-0.5">
              <p className="text-base font-bold text-foreground">{r.customers?.name ?? "고객 미지정"}{r.machines ? ` · ${r.machines.model_name}` : ""}</p>
              <p className="text-xs">{[r.insurance_companies?.name ?? "보험사 안 고름", r.claim_number && `접수 ${r.claim_number}`, r.estimate_amount != null && `견적 ${won(r.estimate_amount)}`].filter(Boolean).join(" · ")}</p>
            </div>
          </DialogDescription>

          {st === "none" && !f && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />불러오는 중...</p>}
          {st === "none" && f && (
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-bold">장부에 어떻게 적을까요?</h3>
                <PickChips label="장부에 적는 방법" value={f.mode} options={[["post", "여기서 청구해요"], ["skip", "장부에 안 올려요"]]} onPick={(mode) => set({ mode })} />
              </section>
              {!!state?.repairs.length && (
                <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm space-y-1">
                  <p className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5"><AlertTriangle className="h-4 w-4 shrink-0" />같은 기계 수리가 거래 원장에 이미 있어요</p>
                  {state.repairs.slice(0, 3).map((x) => (
                    <p key={x.id} className="text-xs"><Link to={`/machines/${r.machine_id}#repair-${x.id}`} className="underline">{x.date}</Link> · {won(x.total)} · {x.content ?? "내용 없음"}</p>
                  ))}
                  <p className="text-xs text-muted-foreground">이 수리가 보험수리와 같은 일이면 두 번 청구돼요. 그러면 「장부에 안 올려요」를 골라 주세요.</p>
                </div>
              )}
              {f.mode === "skip" ? (
                <section className="space-y-2">
                  <h3 className="text-sm font-bold">왜 안 올려요?</h3>
                  <PickChips label="까닭" value={f.reason} options={SKIP_REASONS.map((x) => [x, x] as const)} onPick={(reason) => set({ reason })} />
                  <Input value={f.reason} onChange={(e) => set({ reason: e.target.value })} placeholder="다른 까닭이면 적어 주세요" maxLength={200} />
                  <p className="text-xs text-muted-foreground">거래 원장과 부가세 집계에는 안 들어가고, 단계만 「청구완료」로 바뀌어요.</p>
                </section>
              ) : (
                <>
                  <section className="space-y-3">
                    <h3 className="text-sm font-bold">누구에게 얼마를 청구해요?</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1"><Label className="text-xs">보험사 {r.insurance_companies ? `(${r.insurance_companies.name})` : ""}</Label>
                        <Input inputMode="numeric" className="text-right tabular-nums font-semibold" value={money(f.insurer)} onChange={(e) => set({ insurer: e.target.value })} placeholder="0" /></div>
                      <div className="space-y-1"><Label className="text-xs">고객 자기부담금</Label>
                        <Input inputMode="numeric" className="text-right tabular-nums font-semibold" value={money(f.customer)} onChange={(e) => set({ customer: e.target.value })} placeholder="0" /></div>
                    </div>
                    <div className="space-y-1 max-w-[12rem]"><Label className="text-xs">청구일</Label><Input type="date" value={f.date} max={today} onChange={(e) => set({ date: e.target.value })} /></div>
                    <p className="text-xs text-muted-foreground">보험사 몫은 보험사 이름의 거래 원장에, 자기부담금은 고객 거래 원장에 적혀요. 보험사 거래 원장이 없으면 고객 목록에 하나 만들어요. 금액은 부가세까지 더한 값이에요.</p>
                    <p className="text-xs text-amber-700 dark:text-amber-300">세금계산서를 누구에게 얼마로 끊는지는 세무사에게 확인해 주세요.</p>
                  </section>
                  {f.parts.length > 0 && (
                    <section className="space-y-2 rounded-2xl border p-3">
                      <label className="flex items-center gap-2 text-sm font-bold"><Switch checked={f.useParts} onCheckedChange={(v) => set({ useParts: v })} />견적의 부품을 재고에서 빼기</label>
                      <p className="text-xs text-muted-foreground">수리 이력이나 다른 데서 이미 뺀 부품이면 켜지 마세요. 두 번 빠져요.</p>
                      {f.useParts && (
                        <>
                          <PickChips label="창고" value={f.branch} options={[["장흥", "장흥 창고"], ["강진", "강진 창고"]]} onPick={(branch) => set({ branch })} />
                          {f.parts.map((p) => {
                            const have = stock?.get(`${f.branch}|${p.part_code}`);
                            const short = p.on && stock && (have == null || have < p.qty);
                            return (
                              <div key={p.key} className="flex items-center gap-2 rounded-xl bg-muted/50 px-2.5 py-2">
                                <Checkbox id={`bp-${p.key}`} checked={p.on} onCheckedChange={(v) => set({ parts: f.parts.map((x) => (x.key === p.key ? { ...x, on: v === true } : x)) })} />
                                <label htmlFor={`bp-${p.key}`} className="flex-1 min-w-0 text-sm"><span className="block truncate">{p.part_name || "이름 없음"}</span>
                                  <span className={cn("block text-[11px]", short ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>{p.part_code} · {stock ? (have == null ? `${f.branch} 창고에 없음` : `재고 ${have}개`) : "재고 확인 중"}</span></label>
                                <Input inputMode="numeric" aria-label={`${p.part_code} 수량`} className="h-9 w-16 text-right tabular-nums" value={p.qty || ""} onChange={(e) => set({ parts: f.parts.map((x) => (x.key === p.key ? { ...x, qty: Number(e.target.value.replace(/[^\d]/g, "")) || 0 } : x)) })} />
                              </div>
                            );
                          })}
                        </>
                      )}
                    </section>
                  )}
                </>
              )}
              {problems.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">아직: {problems.join(" · ")}</p>}
            </>
          )}

          {st === "skipped" && (
            <section className="space-y-3">
              <p className="text-sm">거래 원장에 안 올리기로 한 건이에요.</p>
              <p className="rounded-xl bg-muted/60 p-3 text-sm">까닭: {r.no_ledger_reason}</p>
              <Button variant="outline" onClick={unbill} disabled={busy}>표시 지우고 다시 청구하기</Button>
            </section>
          )}

          {st === "billed" && (
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-bold">{r.billed_on} 청구{r.billed_by_name ? ` · ${r.billed_by_name}` : ""}</h3>
                {!state && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />불러오는 중...</p>}
                {shares.map((s) => (
                  <div key={s.who} className="rounded-2xl border p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0"><p className="text-xs text-muted-foreground">{SHARE_LABEL[s.who]}</p>
                        <Link to={`/customers/${s.customer_id}#customer-ledger`} className="font-semibold hover:text-primary truncate block">{s.name ?? "이름 없음"}</Link></div>
                      <div className="text-right shrink-0"><p className="text-xs text-muted-foreground">남은 돈</p><p className={cn("font-bold tabular-nums", s.left > 0 && !r.paid_elsewhere && "text-destructive")}>{r.paid_elsewhere ? "입금 확인함" : won(s.left)}</p></div>
                    </div>
                    <p className="text-xs text-muted-foreground tabular-nums">청구 {won(s.billed)} · 받음 {won(s.received)}{s.discounted ? ` · 깎임 ${won(s.discounted)}` : ""}</p>
                    {s.left > 0 && !r.paid_elsewhere && pay?.who !== s.who && <Button size="sm" className="w-full" onClick={() => startPay(s)}>받은 돈 적기</Button>}
                    {pay?.who === s.who && (
                      <div className="space-y-3 border-t pt-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1"><Label className="text-xs">받은 돈</Label><Input inputMode="numeric" className="text-right tabular-nums font-semibold" value={money(pay.amount)} onChange={(e) => setPay({ ...pay, amount: e.target.value })} placeholder="0" /></div>
                          <div className="space-y-1"><Label className="text-xs">깎인 금액 <span className="font-normal text-muted-foreground">(선택)</span></Label><Input inputMode="numeric" className="text-right tabular-nums" value={money(pay.discount)} onChange={(e) => setPay({ ...pay, discount: e.target.value })} placeholder="0" /></div>
                        </div>
                        <PickChips label="받은 방법" value={pay.method} options={[["계좌이체", "통장"], ["현금", "현금"], ["카드", "카드"]]} onPick={(method) => setPay({ ...pay, method })} />
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1"><Label className="text-xs">받은 날</Label><Input type="date" value={pay.date} max={today} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></div>
                          {pay.method === "계좌이체" && <div className="space-y-1"><Label className="text-xs">받은 통장</Label><Input value={pay.bank} onChange={(e) => setPay({ ...pay, bank: e.target.value })} placeholder="예: 농협" maxLength={40} /></div>}
                        </div>
                        {payIssues.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">아직: {payIssues.join(" · ")}</p>}
                        <div className="flex gap-2"><Button variant="ghost" size="sm" onClick={() => setPay(null)}>취소</Button><Button size="sm" className="flex-1" onClick={savePay} disabled={busy || payIssues.length > 0}>{busy ? "저장 중..." : "받은 돈 저장"}</Button></div>
                      </div>
                    )}
                  </div>
                ))}
              </section>

              {!!state?.payments.length && (
                <section className="space-y-1.5">
                  <h3 className="text-sm font-bold">적은 돈</h3>
                  {state.payments.map((x) => (
                    <div key={x.id} className="flex items-center gap-2 rounded-xl bg-muted/50 pl-3 pr-1 py-1 text-sm">
                      <span className="flex-1 min-w-0 truncate">{x.paid_date} · {x.name ?? "-"} · {x.is_discount ? "깎인 금액" : x.method === "계좌이체" ? "통장" : x.method ?? "방법 없음"}</span>
                      <span className="tabular-nums font-semibold shrink-0">{won(x.amount)}</span>
                      <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground" aria-label="받은 돈 지우기" disabled={busy}
                        onClick={async () => await confirmAction(`${x.paid_date} ${won(x.amount)}을 지울까요?\n거래 원장에서도 빠져요. 같이 적은 깎인 금액도 함께 지워져요.`, "delete") && void run("delete_insurance_payment", { p_payment: x.id }, "받은 돈을 지웠어요")}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  ))}
                </section>
              )}

              {(r.paid_elsewhere || (!state?.payments.length && open.length > 0)) && (
                <label className="flex items-start gap-2 rounded-2xl border p-3 text-sm">
                  <Checkbox className="mt-0.5" checked={!!r.paid_elsewhere} disabled={busy}
                    onCheckedChange={(v) => void run("record_insurance_payment", { p: { id: r.id, already: v === true } }, v === true ? "입금완료로 바꿨어요" : "표시를 풀었어요")} />
                  <span>받은 돈을 「입금 확인」이나 입금전표로 이미 적었어요<span className="block text-xs text-muted-foreground">장부는 그대로 두고 이 건만 「입금완료」로 바꿔요. 여기서 또 적으면 두 번 들어가요.</span></span>
                </label>
              )}

              {!!r.billed_parts && <p className="text-xs text-muted-foreground">청구할 때 견적 부품 {(r.billed_parts as unknown[]).length}가지를 재고에서 뺐어요. 「청구 취소」를 하면 돌아와요.</p>}
              <div className="border-t pt-3">
                <Button variant="ghost" size="sm" className="text-destructive" onClick={unbill} disabled={busy || !!state?.payments.length}>청구 취소</Button>
                <span className="text-xs text-muted-foreground">{state?.payments.length ? "적은 돈을 먼저 지워야 취소할 수 있어요" : leftTotal(state) ? "금액이 틀렸으면 취소하고 다시 청구해요" : ""}</span>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
