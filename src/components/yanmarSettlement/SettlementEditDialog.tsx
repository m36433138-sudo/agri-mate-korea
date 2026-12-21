import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Segmented } from "@/components/page/PageParts";
import { Warn } from "@/components/accounting/AccParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import {
  BRANCHES, KIND_LABEL, cashToPay, emptyLine, lineProblems, monthLabel, recalcLine, settlementPayload, settlementProblems, settlementTotals, won,
  type Adjustment, type Branch, type Settlement, type SettlementKind, type SettlementLine,
} from "@/lib/yanmarSettlement";
import { cn } from "@/lib/utils";
import { SETTLEMENT_BUCKET, invalidateSettlements, saveSettlement } from "./settlementData";
import { supabase } from "@/integrations/supabase/client";

const KINDS: SettlementKind[] = ["machine", "parts", "repair", "other"];
const fmt = (n: number | null | undefined) => (n == null ? "" : Math.abs(Math.round(n)).toLocaleString("ko-KR"));
const parse = (s: string): number | null => { const d = s.replace(/[^0-9]/g, "").slice(0, 13); return d ? Number(d) : null; };

function Money({ label, value, onChange, nullable, className }: { label: string; value: number | null; onChange: (n: number | null) => void; nullable?: boolean; className?: string }) {
  return (
    <div className={className}>
      <Label className="text-[11px] text-muted-foreground">{label}</Label>
      <Input aria-label={label} inputMode="numeric" autoComplete="off" className="h-10 text-right tabular-nums" placeholder={nullable ? "-" : "0"}
        value={value == null || (!nullable && value === 0) ? "" : fmt(value)} onChange={(e) => { const n = parse(e.target.value); onChange(nullable ? n : n ?? 0); }} />
    </div>
  );
}

/**
 * 얀마 월 정산서 확인·고치기 (AI가 읽은 것도 여기서 사람이 확인하고 저장한다).
 * 줄마다 계산이 정산서 규칙과 안 맞으면 노란 글로 알려 준다 (저장은 된다).
 */
export default function SettlementEditDialog({ initial, onClose, onSaved }: {
  initial: Settlement | null; onClose: () => void; onSaved: (id: string) => void;
}) {
  const qc = useQueryClient();
  const open = !!initial;
  const [s, setS] = useState<Settlement | null>(initial);
  const [openLine, setOpenLine] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const fresh = !!initial && !initial.id && initial.source === "ai";

  useEffect(() => {
    setS(initial);
    // 계산이 안 맞는 줄은 펼쳐서 보여 준다
    setOpenLine(new Set((initial?.lines ?? []).map((l, i) => (lineProblems(l).length || !l.label ? i : -1)).filter((i) => i >= 0)));
  }, [initial]);

  const snapshot = JSON.stringify(s);
  const close = async (saved = false) => {
    // 읽기만 하고 저장하지 않은 원본은 보관함에 남기지 않는다
    if (!saved && fresh && initial?.file_path) await supabase.storage.from(SETTLEMENT_BUCKET).remove([initial.file_path]).catch(() => undefined);
    onClose();
  };
  const guard = useUnsavedGuard({ open, snapshot, onClose: () => void close() });
  const requestClose = () => {
    if (fresh && !guard.dirty && !window.confirm("읽은 정산서를 저장하지 않고 닫을까요?")) return;
    guard.requestClose();
  };

  const totals = useMemo(() => (s ? settlementTotals(s.lines) : null), [s]);
  const problems = s ? settlementProblems(s) : [];
  const wrong = s ? s.lines.filter((l) => lineProblems(l).length).length : 0;
  if (!s || !totals) return null;

  const patch = (p: Partial<Settlement>) => setS((prev) => (prev ? { ...prev, ...p } : prev));
  const setLine = (i: number, p: Partial<SettlementLine>) => setS((prev) => {
    if (!prev) return prev;
    const lines = prev.lines.map((l, n) => (n === i ? recalcLine(l, { ...l, ...p }) : l));
    return { ...prev, lines };
  });
  const setAdj = (i: number, p: Partial<Adjustment>) => setS((prev) => {
    if (!prev) return prev;
    const adjustments = prev.adjustments.map((a, n) => {
      if (n !== i) return a;
      const next = { ...a, ...p };
      return { ...next, amount: Math.abs(next.amount) * (next.side === "pay" ? -1 : 1) };
    });
    return { ...prev, adjustments };
  });
  const toggle = (i: number) => setOpenLine((prev) => { const n = new Set(prev); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  const save = async () => {
    setSaving(true);
    try {
      const id = await saveSettlement(settlementPayload(s));
      invalidateSettlements(qc);
      toast.success(`${monthLabel(s.settle_month)} ${s.branch} 정산서를 저장했어요`);
      guard.markClean();
      await close(true);
      onSaved(id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && requestClose()}>
      <DialogContent hideClose className={`sm:max-w-3xl max-h-[92vh] flex flex-col ${formDialogContentClass}`}
        onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={s.id ? "얀마 정산서 고치기" : "얀마 정산서 확인"} onClose={requestClose} onSave={save} saving={saving} blockedReasons={problems.length ? problems : undefined} />
        <div className={`flex-1 overflow-y-auto space-y-5 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs">
            {fresh ? "AI가 읽은 숫자예요. 정산서와 맞는지 보고 저장해 주세요. " : ""}줄마다 장려금·수수료·수금대상 계산이 안 맞으면 노란 글로 알려 드려요.
          </DialogDescription>
          {fresh && wrong > 0 && <Warn>계산이 안 맞는 줄이 {wrong}개 있어요. 펼쳐 둔 줄의 숫자를 정산서와 견줘 봐 주세요.</Warn>}

          <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="col-span-2 sm:col-span-1">
              <Label className="text-[11px] text-muted-foreground">정산 달</Label>
              <Input type="month" className="h-10" aria-label="정산 달" value={s.settle_month.slice(0, 7)} onChange={(e) => patch({ settle_month: e.target.value ? `${e.target.value}-01` : "" })} />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <Label className="text-[11px] text-muted-foreground">지점</Label>
              <div><Segmented<Branch> label="지점" value={s.branch} onChange={(branch) => patch({ branch })} options={BRANCHES.map((b) => ({ value: b, label: b }))} /></div>
            </div>
            <div>
              <Label className="text-[11px] text-muted-foreground">현금결제 기한</Label>
              <Input type="date" className="h-10" aria-label="현금결제 기한" value={s.cash_due_on ?? ""} onChange={(e) => patch({ cash_due_on: e.target.value || null })} />
            </div>
            <div>
              <Label className="text-[11px] text-muted-foreground">전자어음 발행일</Label>
              <Input type="date" className="h-10" aria-label="전자어음 발행일" value={s.e_bill_issue_on ?? ""} onChange={(e) => patch({ e_bill_issue_on: e.target.value || null })} />
            </div>
            <Money label="전월 이월금" value={s.carry_over} onChange={(n) => patch({ carry_over: n ?? 0 })} />
            <Money label="15일 어음 현금 결제 수수료" value={s.bill_cash_fee} onChange={(n) => patch({ bill_cash_fee: n ?? 0 })} />
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm">정산 때 빼고 더하는 것</h3>
              <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => patch({ adjustments: [...s.adjustments, { label: "", amount: 0, side: "pay" }] })}><Plus className="h-4 w-4" />추가</Button>
            </div>
            {!s.adjustments.length && <p className="text-xs text-muted-foreground">조기결제수수료·과입금·클레임·50시간비용·융자금잔액 같은 항목이 있으면 넣어 주세요.</p>}
            {s.adjustments.map((a, i) => (
              <div key={i} className="rounded-2xl border p-2 space-y-2">
                <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                  <div>
                    <Label className="text-[11px] text-muted-foreground">항목</Label>
                    <Input className="h-10" aria-label="항목" value={a.label} placeholder="예: 조기결제수수료" onChange={(e) => setAdj(i, { label: e.target.value.slice(0, 40) })} />
                  </div>
                  <Button type="button" size="icon" variant="ghost" className="h-10 w-10" aria-label="항목 지우기" onClick={() => patch({ adjustments: s.adjustments.filter((_, n) => n !== i) })}><Trash2 className="h-4 w-4" /></Button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr] sm:items-end">
                  <div className="overflow-x-auto"><Segmented<Adjustment["side"]> label="빼기 더하기" value={a.side} onChange={(side) => setAdj(i, { side })}
                    options={[{ value: "pay", label: "빼기 (지급 대상)" }, { value: "collect", label: "더하기 (수금 대상)" }]} /></div>
                  <Money label="금액" value={Math.abs(a.amount)} onChange={(n) => setAdj(i, { amount: n ?? 0 })} />
                </div>
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm">정산서 줄 <span className="text-muted-foreground font-normal">{s.lines.length}줄</span></h3>
              <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => { patch({ lines: [...s.lines, emptyLine(s.lines.length + 1)] }); setOpenLine((p) => new Set(p).add(s.lines.length)); }}><Plus className="h-4 w-4" />줄 추가</Button>
            </div>
            {s.lines.map((l, i) => {
              const probs = lineProblems(l);
              const isOpen = openLine.has(i);
              return (
                <div key={l.id ?? `n${i}`} className={cn("rounded-2xl border", probs.length && "border-amber-500/60")}>
                  <button type="button" className="w-full flex items-center gap-2 px-3 py-2.5 text-left" onClick={() => toggle(i)} aria-expanded={isOpen}>
                    <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 shrink-0">{KIND_LABEL[l.kind]}</span>
                    <span className="font-semibold truncate flex-1">{l.label || "이름 없음"}{l.qty ? <span className="text-muted-foreground font-normal"> × {l.qty}</span> : null}</span>
                    <span className="text-sm tabular-nums shrink-0">{won(l.supply)}</span>
                    <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", isOpen && "rotate-180")} />
                  </button>
                  {probs.length > 0 && <ul className="px-3 pb-2 text-xs text-amber-700 dark:text-amber-300 list-disc list-inside">{probs.map((p) => <li key={p}>{p}</li>)}</ul>}
                  {isOpen && (
                    <div className="border-t p-3 space-y-3">
                      <div className="grid grid-cols-[1fr_auto] gap-2">
                        <div>
                          <Label className="text-[11px] text-muted-foreground">형식 · 이름</Label>
                          <Input className="h-10" aria-label="형식 이름" value={l.label} placeholder="예: YT5113A, 부품매출" onChange={(e) => setLine(i, { label: e.target.value.slice(0, 80) })} />
                        </div>
                        <Button type="button" size="icon" variant="ghost" className="h-10 w-10 self-end" aria-label="줄 지우기"
                          onClick={() => { if (window.confirm(`「${l.label || "이 줄"}」을 지울까요?${l.id ? " 이어 둔 기계가 있으면 연결이 풀려요." : ""}`)) patch({ lines: s.lines.filter((_, n) => n !== i) }); }}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                      <div className="overflow-x-auto -mx-1 px-1">
                        <Segmented<SettlementKind> label="종류" value={l.kind} onChange={(kind) => setLine(i, { kind, qty: kind === "machine" ? l.qty ?? 1 : l.qty })} options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <Money label="대수" nullable value={l.qty} onChange={(n) => setLine(i, { qty: n })} />
                        <Money label="한 대 공급가" nullable value={l.unit_price} onChange={(n) => setLine(i, { unit_price: n })} />
                        <Money label="공급가액" value={l.supply} onChange={(n) => setLine(i, { supply: n ?? 0 })} />
                        <Money label="VAT포함" value={l.vat_incl} onChange={(n) => setLine(i, { vat_incl: n ?? 0 })} />
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label className="text-[11px] text-muted-foreground">판매 장려금</Label>
                          <Button type="button" size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => setLine(i, { incentives: [...l.incentives, { name: "", amount: 0, rate: null }] })}><Plus className="h-3.5 w-3.5" />장려금</Button>
                        </div>
                        {l.incentives.map((inc, n) => (
                          <div key={n} className="grid grid-cols-[1fr_8rem_auto] gap-2">
                            <Input className="h-10" aria-label="장려금 이름" placeholder="예: 기본장려금" value={inc.name} onChange={(e) => setLine(i, { incentives: l.incentives.map((x, k) => (k === n ? { ...x, name: e.target.value.slice(0, 30) } : x)) })} />
                            <Input className="h-10 text-right tabular-nums" aria-label="장려금 금액" inputMode="numeric" placeholder="0" value={inc.amount ? fmt(inc.amount) : ""}
                              onChange={(e) => setLine(i, { incentives: l.incentives.map((x, k) => (k === n ? { ...x, amount: parse(e.target.value) ?? 0 } : x)) })} />
                            <Button type="button" size="icon" variant="ghost" className="h-10 w-10" aria-label="장려금 지우기" onClick={() => setLine(i, { incentives: l.incentives.filter((_, k) => k !== n) })}><Trash2 className="h-4 w-4" /></Button>
                          </div>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        <Money label="현금결제 수수료" value={l.cash_fee} onChange={(n) => setLine(i, { cash_fee: n ?? 0 })} />
                        <Money label="장려금·수수료 (어음)" value={l.deduct_bill} onChange={(n) => setLine(i, { deduct_bill: n ?? 0 })} />
                        <Money label="장려금·수수료 (현금)" value={l.deduct_cash} onChange={(n) => setLine(i, { deduct_cash: n ?? 0 })} />
                        <Money label="수금대상 (어음)" nullable value={l.due_bill} onChange={(n) => setLine(i, { due_bill: n })} />
                        <div>
                          <Label className="text-[11px] text-muted-foreground">어음 만기일</Label>
                          <Input type="date" className="h-10" aria-label="어음 만기일" value={l.due_bill_on ?? ""} onChange={(e) => setLine(i, { due_bill_on: e.target.value || null })} />
                        </div>
                        <Money label="수금대상 (현금)" nullable value={l.due_cash} onChange={(n) => setLine(i, { due_cash: n })} />
                      </div>
                      {Object.keys(l.extra).length > 0 && (
                        <p className="text-xs text-muted-foreground">그 밖의 칸: {Object.entries(l.extra).map(([k, v]) => `${k} ${v == null ? "-" : v.toLocaleString("ko-KR")}`).join(" · ")}</p>
                      )}
                      <div>
                        <Label className="text-[11px] text-muted-foreground">비고</Label>
                        <Input className="h-10" aria-label="비고" value={l.note ?? ""} onChange={(e) => setLine(i, { note: e.target.value.slice(0, 200) || null })} />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <section className="rounded-2xl bg-muted/50 p-3 text-sm space-y-1">
            <div className="flex justify-between"><span className="text-muted-foreground">공급가 합계 · 기계 {totals.machines}대</span><b className="tabular-nums">{won(totals.supply)}</b></div>
            <div className="flex justify-between"><span className="text-muted-foreground">VAT포함 합계</span><span className="tabular-nums">{won(totals.vat_incl)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">현금 수금대상 합계</span><span className="tabular-nums">{won(totals.due_cash)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">현금으로 다 낼 때 보낼 돈</span><b className="tabular-nums">{won(cashToPay(s))}</b></div>
            <p className="text-[11px] text-muted-foreground">정산서 맨 아래 「매출 총 합계」 줄과 견줘 보세요.</p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
