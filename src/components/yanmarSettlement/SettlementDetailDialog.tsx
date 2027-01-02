import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ExternalLink, FileText, Link2, Loader2, Paperclip, Pencil, Trash2, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Note, Section, Tile, Warn } from "@/components/accounting/AccParts";
import { formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import type { PurchaseRow } from "@/lib/purchases";
import {
  KIND_LABEL, adjustmentsNet, cashToPay, lineProblems, machineCandidates, monthLabel, partsCompare, settlementTotals, unitIncentiveOf, unitSupplyOf, unitTotalOf, won,
  type CandidateMachine, type MachineCandidate, type Settlement, type SettlementLine, type SettlementUnit,
} from "@/lib/yanmarSettlement";
import { cn } from "@/lib/utils";
import { applyLine, attachOriginal, deleteSettlement, invalidateSettlements, originalUrl, unlinkUnit, useCandidateMachines, useFiftyHourCount } from "./settlementData";
import { BILL_STATE_LABEL, billNoTail, billView, earlyOfSettlement, type Bill, type EarlyStatement } from "@/lib/yanmarEarlyPay";
import { BillFormDialog } from "./BillsBoard";
import { emptyBillDraft, type BillDraft } from "./billData";
import { kstToday } from "./format";

const day = (d: string | null | undefined) => (d ? `${d.slice(2, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}` : "날짜 모름");
const machineState = (m: CandidateMachine) => [m.status, m.customer_name ? `${m.customer_name} 님` : null].filter(Boolean).join(" · ");

/**
 * 정산서 한 장: 낼 돈·결제일, 빼고 더하는 것, 줄별 숫자, 그리고 앱의 다른 기록과 이은 것
 * (기계 줄 ↔ 기계·매입, 부품매출 ↔ 그 달 얀마 부품 명세서, 50시간비용 ↔ 50시간 A/S 명부).
 */
export default function SettlementDetailDialog({ settlement: s, purchases, units, canApply, bills, statements, onClose, onEdit }: {
  settlement: Settlement; purchases: PurchaseRow[]; units: SettlementUnit[]; canApply: boolean; bills: Bill[]; statements: EarlyStatement[]; onClose: () => void; onEdit: () => void;
}) {
  const qc = useQueryClient();
  const totals = useMemo(() => settlementTotals(s.lines), [s.lines]);
  const lineIds = useMemo(() => new Set(s.lines.map((l) => l.id)), [s.lines]);
  const myUnits = useMemo(() => units.filter((u) => lineIds.has(u.line_id)), [units, lineIds]);
  const { data: machines = [], isLoading: loadingMachines } = useCandidateMachines(s.settle_month, myUnits.map((u) => u.machine_id));
  const { data: fifty } = useFiftyHourCount(s.settle_month);
  const [linking, setLinking] = useState<SettlementLine | null>(null);
  const [billDraft, setBillDraft] = useState<BillDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const today = kstToday();
  // 이 달 정산분으로 끊은 어음과, 이 달에 미리 갚은 내역(조기결제)
  const monthBills = useMemo(() => bills.filter((b) => b.branch === s.branch && b.sale_month === s.settle_month), [bills, s.branch, s.settle_month]);
  const early = useMemo(() => earlyOfSettlement(s, statements, bills), [s, statements, bills]);

  const partsLine = s.lines.find((l) => l.kind === "parts");
  const parts = partsLine ? partsCompare(partsLine, s.settle_month, s.branch, purchases) : null;
  const net = adjustmentsNet(s.adjustments);
  const has50 = s.adjustments.find((a) => /50\s*시간/.test(a.label));
  const machineById = useMemo(() => new Map(machines.map((m) => [m.id, m])), [machines]);

  const openOriginal = async () => {
    try { window.open(await originalUrl(s.file_path!), "_blank", "noopener"); } catch { toast.error("원본을 열지 못했어요"); }
  };
  // 원본 없이 넣어 둔 정산서에 PDF·사진만 붙인다 (숫자는 그대로)
  const attach = async (file: File) => {
    setAttaching(true);
    try { await attachOriginal(s, file); invalidateSettlements(qc); toast.success("원본을 붙였어요", { description: `${monthLabel(s.settle_month)} ${s.branch} 정산서` }); }
    catch (e) { toast.error("원본을 붙이지 못했어요", { description: (e as Error).message }); }
    finally { setAttaching(false); }
  };
  const remove = async () => {
    if (!(await confirmAction(`${monthLabel(s.settle_month)} ${s.branch} 정산서를 지울까요?\n이어 둔 기계는 연결만 풀리고, 채워 둔 매입가는 그대로 남아요.`, "delete"))) return;
    setBusy(true);
    try { await deleteSettlement(s.id!); invalidateSettlements(qc); toast.success("정산서를 지웠어요"); onClose(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const unlink = async (m: CandidateMachine | undefined, machineId: string) => {
    if (!(await confirmAction(`${m?.model_name ?? "이 기계"} 연결을 풀까요?\n이 정산서로 채운 매입가는 전 값으로 돌아가요 (그 뒤에 고친 값은 그대로 둬요).`))) return;
    try {
      const r = await unlinkUnit(machineId);
      invalidateSettlements(qc);
      toast.success(r.price_restored ? "연결을 풀고 매입가를 전 값으로 돌렸어요" : "연결을 풀었어요");
    } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className={`sm:max-w-3xl max-h-[92vh] flex flex-col gap-3 ${formDialogContentClass}`} onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="-mx-6 -mt-6 px-6 pt-4 pb-3 border-b bg-background sm:rounded-t-lg max-sm:-mx-4 max-sm:mt-0 max-sm:px-3 max-sm:pt-[max(0.5rem,var(--sat))] max-sm:pb-2 flex items-center gap-2">
          <Button type="button" variant="outline" size="lg" className="h-11 px-3 gap-1 shrink-0" onClick={onClose}><X className="h-5 w-5" /> 닫기</Button>
          <DialogTitle className="flex-1 min-w-0 truncate text-center text-base sm:text-lg">{monthLabel(s.settle_month)} {s.branch} 정산서</DialogTitle>
          <Button type="button" variant="outline" size="lg" className="h-11 px-3 gap-1 shrink-0" onClick={onEdit}><Pencil className="h-4 w-4" /> 고치기</Button>
        </div>
        <div className="flex-1 overflow-y-auto space-y-4 -mx-6 px-6 max-sm:-mx-4 max-sm:px-4 pb-3">
          <DialogDescription className="sr-only">얀마 월 판매정산서 상세</DialogDescription>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile label="현금으로 다 낼 때" value={won(cashToPay(s))} sub={`현금결제 기한 ${day(s.cash_due_on)}`} />
            <Tile label="공급가 합계" value={won(totals.supply)} sub={`기계 ${totals.machines}대 · VAT포함 ${won(totals.vat_incl)}`} />
            <Tile label="판매 장려금" value={won(totals.deduct_bill)} sub={`현금으로 내면 수수료 ${won(totals.cash_fee)} 더`} />
            <Tile label="빼고 더하는 것" value={won(net)} sub={net < 0 ? "낼 돈에서 빠져요" : net > 0 ? "낼 돈에 더해져요" : "없음"} valueTone={net < 0 ? "text-sky-700 dark:text-sky-300" : undefined} />
          </div>

          <Section title="결제">
            <ul className="text-sm divide-y">
              {totals.bills.map((b) => (
                <li key={b.due_on} className="flex justify-between gap-2 py-1.5"><span>어음으로 낼 때 · 만기 <b>{day(b.due_on)}</b></span><span className="tabular-nums font-semibold">{won(b.amount)}</span></li>
              ))}
              {totals.cash_only > 0 && <li className="flex justify-between gap-2 py-1.5"><span>현금으로만 받는 줄 (판촉물·외상매출금 등)</span><span className="tabular-nums">{won(totals.cash_only)}</span></li>}
              <li className="flex justify-between gap-2 py-1.5"><span>현금으로 낼 때 수금대상 · 기한 <b>{day(s.cash_due_on)}</b></span><span className="tabular-nums font-semibold">{won(totals.due_cash)}</span></li>
              {s.carry_over !== 0 && <li className="flex justify-between gap-2 py-1.5"><span>전월 이월금</span><span className="tabular-nums">{won(s.carry_over)}</span></li>}
              {s.bill_cash_fee !== 0 && <li className="flex justify-between gap-2 py-1.5"><span>15일 어음 현금 결제 수수료</span><span className="tabular-nums">{won(s.bill_cash_fee)}</span></li>}
            </ul>
            {s.e_bill_issue_on && <Note>전자어음으로 낼 때는 <b>{day(s.e_bill_issue_on)}</b>에 발행해 달라고 적혀 있어요.</Note>}
            {monthBills.length > 0 && (
              <ul className="text-sm divide-y border-t">
                {monthBills.map((b) => {
                  const v = billView(b, bills, today);
                  return (
                    <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-2 py-1.5">
                      <span>끊은 어음 {b.bill_no ? billNoTail(b.bill_no) : ""} <span className="text-xs text-muted-foreground">갚는 날 {day(b.due_on)} · {BILL_STATE_LABEL[v.state]}{v.remaining > 0 && v.remaining !== b.amount ? ` · 남은 ${won(v.remaining)}` : ""}</span></span>
                      <span className="tabular-nums">{won(b.amount)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">{monthBills.length ? "어음을 더 끊었으면 적어 두세요." : "이 달 정산분을 어음으로 끊었으면 적어 두세요. 갚는 날이 「어음·조기결제」에 보여요."}</span>
              <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => setBillDraft({
                ...emptyBillDraft(s.branch), sale_month: s.settle_month, issued_on: s.e_bill_issue_on,
                due_on: totals.bills.find((b) => b.due_on)?.due_on ?? null, amount: monthBills.length ? 0 : totals.bills.reduce((t, b) => t + b.amount, 0),
              })}>어음 적기</Button>
            </div>
          </Section>

          {s.adjustments.length > 0 && (
            <Section title="정산 때 빼고 더하는 것">
              <ul className="text-sm divide-y">
                {s.adjustments.map((a, i) => (
                  <li key={i} className="flex justify-between gap-2 py-1.5">
                    <span>{a.label} <span className="text-xs text-muted-foreground">{a.side === "pay" ? "지급 대상 · 빼기" : "수금 대상 · 더하기"}</span></span>
                    <span className={cn("tabular-nums font-semibold", a.amount < 0 ? "text-sky-700 dark:text-sky-300" : "text-rose-700 dark:text-rose-300")}>{a.amount > 0 ? "+" : ""}{won(a.amount)}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-2 py-1.5 font-semibold"><span>합계</span><span className="tabular-nums">{net > 0 ? "+" : ""}{won(net)}</span></li>
              </ul>
              {early.settlementFee != null && (
                !early.statement
                  ? <Warn>이 달 「조기결제 접수 양식」 엑셀을 아직 안 올렸어요. 「어음·조기결제」에서 올리면 수수료 {won(early.settlementFee)}가 어느 어음을 미리 갚아서 나온 것인지 볼 수 있어요.</Warn>
                  : early.diff
                    ? <Warn>조기결제 내역의 수수료 합계는 {won(early.statement.fee_total)}라 정산서와 {won(Math.abs(early.diff))} 차이가 나요.</Warn>
                    : <Note>조기결제수수료는 이 달 조기결제 내역 {early.payments.length}줄({[...new Set(early.payments.map((p) => p.method))].join("·")})의 수수료 합계와 맞아요.</Note>
              )}
              {has50 && fifty && (
                <Note>
                  50시간 A/S 명부에 적힌 것: 이 달 {fifty.month.done}건(YCMS 등록 {fifty.month.ycms}건), 전달 {fifty.prev.done}건(YCMS 등록 {fifty.prev.ycms}건).{" "}
                  <Link to="/first-service" className="underline">50시간 A/S 보기</Link>
                </Note>
              )}
            </Section>
          )}

          <Section title="기계 · 기계관리와 잇기">
            {!s.lines.some((l) => l.kind === "machine") && <p className="text-sm text-muted-foreground">기계 줄이 없어요.</p>}
            {s.lines.filter((l) => l.kind === "machine").map((l) => {
              const linked = myUnits.filter((u) => u.line_id === l.id);
              const left = Math.max(0, (l.qty ?? 0) - linked.length);
              return (
                <div key={l.id} className="rounded-2xl border p-3 space-y-2">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <b>{l.label}</b><span className="text-sm text-muted-foreground">× {l.qty ?? "?"}</span>
                    <span className="ml-auto text-sm tabular-nums">한 대 공급가 <b>{won(unitSupplyOf(l))}</b></span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    VAT포함 {won(unitTotalOf(l))} · 장려금 {won(unitIncentiveOf(l))}{l.due_bill_on ? ` · 어음 만기 ${day(l.due_bill_on)}` : ""}{l.note ? ` · ${l.note}` : ""}
                  </p>
                  {linked.map((u) => {
                    const m = machineById.get(u.machine_id);
                    return (
                      <div key={u.id} className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-2.5 py-1.5 text-sm">
                        <Link2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
                        <Link to={`/machines/${u.machine_id}`} className="min-w-0 flex-1 underline-offset-2 hover:underline">
                          <span className="block truncate">{m ? `${m.model_name} · ${m.serial_number ?? ""}` : "기계"}</span>
                          <span className="block text-xs text-muted-foreground">{[m ? machineState(m) : null, !u.price_set ? "매입가는 전 값 그대로" : "매입가 채움", u.purchase_item_id ? "매입 전표 있음" : null].filter(Boolean).join(" · ")}</span>
                        </Link>
                        {canApply && <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="연결 풀기" onClick={() => void unlink(m, u.machine_id)}><X className="h-4 w-4" /></Button>}
                      </div>
                    );
                  })}
                  {left > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-amber-700 dark:text-amber-300">{left}대를 아직 안 이었어요</span>
                      {canApply && <Button type="button" size="sm" variant="outline" className="gap-1 ml-auto" disabled={loadingMachines} onClick={() => setLinking(l)}><Link2 className="h-4 w-4" />기계 잇기</Button>}
                    </div>
                  )}
                </div>
              );
            })}
            <Note>이으면 그 기계의 매입가(비어 있거나 0·1원일 때)를 정산서 <b>공급가</b>로 채워요. 0원으로 등록해 둔 얀마 매입 전표가 있으면 그 금액(VAT포함)과 결제 예정일도 같이 채워요.</Note>
            {!canApply && <Note>기계를 이으려면 「매입 관리」 권한도 있어야 해요.</Note>}
          </Section>

          {partsLine && parts && (
            <Section title="부품 · 그 달 얀마 부품 명세서와 견주기">
              <ul className="text-sm divide-y">
                <li className="flex justify-between gap-2 py-1.5"><span>정산서 「{partsLine.label}」 공급가</span><span className="tabular-nums font-semibold">{won(parts.settlement)}</span></li>
                <li className="flex justify-between gap-2 py-1.5"><span>앱에 올린 {s.branch} 얀마 부품 명세서 {parts.count}건</span><span className="tabular-nums">{won(parts.statements)}</span></li>
                <li className="flex justify-between gap-2 py-1.5 font-semibold"><span>차이</span><span className={cn("tabular-nums", Math.abs(parts.diff) > 10 && "text-amber-700 dark:text-amber-300")}>{won(parts.diff)}</span></li>
              </ul>
              {parts.count === 0
                ? <Warn>이 달 {s.branch} 얀마 부품 명세서가 앱에 하나도 없어요. 매입 관리 「명세서 올리기」로 올려 두면 여기서 빠진 명세서를 찾을 수 있어요.</Warn>
                : Math.abs(parts.diff) > 10 ? <Warn>차이가 나요. 안 올린 명세서나 반품, 다른 지점으로 적힌 명세서가 있는지 봐 주세요.</Warn>
                : <Note>정산서와 명세서 합계가 맞아요.</Note>}
            </Section>
          )}

          <Section title="정산서 줄">
            <ul className="divide-y sm:hidden">
              {s.lines.map((l) => {
                const probs = lineProblems(l);
                return (
                  <li key={l.id} className="py-2 text-sm">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-medium">{l.label}</span>{l.qty ? <span className="text-muted-foreground">× {l.qty}</span> : null}
                      <span className="text-[11px] text-muted-foreground">{KIND_LABEL[l.kind]}</span>
                      <span className="ml-auto tabular-nums font-semibold">{won(l.supply)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {[l.deduct_bill ? `장려금 ${won(l.deduct_bill)}` : null, l.due_bill != null ? `어음 ${won(l.due_bill)}` : null, l.due_cash != null ? `현금 ${won(l.due_cash)}` : null].filter(Boolean).join(" · ")}
                    </p>
                    {l.note && <p className="text-xs text-muted-foreground">{l.note}</p>}
                    {probs.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{probs[0]}</p>}
                  </li>
                );
              })}
            </ul>
            <div className="hidden sm:block">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="text-right [&>th]:px-1.5 [&>th]:py-1 [&>th]:font-medium">
                    <th className="text-left">줄</th><th>대수</th><th>공급가</th><th>장려금</th><th>어음 수금대상</th><th>현금 수금대상</th>
                  </tr>
                </thead>
                <tbody className="divide-y tabular-nums">
                  {s.lines.map((l) => {
                    const probs = lineProblems(l);
                    return (
                      <tr key={l.id} className="text-right [&>td]:px-1.5 [&>td]:py-1.5 align-top">
                        <td className="text-left">
                          <span className="font-medium">{l.label}</span> <span className="text-[11px] text-muted-foreground whitespace-nowrap">{KIND_LABEL[l.kind]}</span>
                          {l.note && <p className="text-xs text-muted-foreground">{l.note}</p>}
                          {probs.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{probs[0]}</p>}
                        </td>
                        <td>{l.qty ?? "-"}</td><td>{won(l.supply)}</td><td>{l.deduct_bill ? won(l.deduct_bill) : "-"}</td>
                        <td>{l.due_bill == null ? "-" : won(l.due_bill)}</td><td>{l.due_cash == null ? "-" : won(l.due_cash)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>

          <div className="flex flex-wrap gap-2">
            {s.file_path ? <Button type="button" variant="outline" className="gap-1.5" onClick={() => void openOriginal()}><FileText className="h-4 w-4" />원본 보기<ExternalLink className="h-3.5 w-3.5" /></Button>
              : <>
                <Button type="button" variant="outline" className="gap-1.5" disabled={attaching} onClick={() => fileInput.current?.click()}>
                  {attaching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}원본 붙이기
                </Button>
                <input ref={fileInput} type="file" accept="application/pdf,image/*" className="hidden" aria-label="정산서 원본 파일"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void attach(f); }} />
              </>}
            <Button type="button" variant="ghost" className="gap-1.5 text-destructive ml-auto" disabled={busy} onClick={() => void remove()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}정산서 지우기</Button>
          </div>
        </div>
        <BillFormDialog draft={billDraft} onClose={() => setBillDraft(null)} />
        {linking && (
          <LinkMachinesDialog line={linking} left={Math.max(0, (linking.qty ?? 0) - myUnits.filter((u) => u.line_id === linking.id).length)}
            candidates={machineCandidates(linking, s.settle_month, s.branch, machines, units).filter((c) => c.linkedLine !== linking.id)}
            onClose={() => setLinking(null)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 정산서 기계 줄에 이을 기계 고르기 (모델이 비슷한 것부터, 매입가가 빈 것 먼저) */
function LinkMachinesDialog({ line, left, candidates, onClose }: { line: SettlementLine; left: number; candidates: MachineCandidate[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [overwrite, setOverwrite] = useState(false);
  const [saving, setSaving] = useState(false);
  const priced = candidates.filter((c) => picked.has(c.id) && !c.unpriced).length;
  const toggle = (id: string) => setPicked((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id);
    else if (n.size < left) n.add(id);
    else toast.info(`정산서에 ${left}대만 남았어요`);
    return n;
  });
  const save = async () => {
    setSaving(true);
    try {
      const r = await applyLine(line.id!, [...picked], overwrite);
      invalidateSettlements(qc);
      toast.success(`${r.machines}대를 이었어요`, {
        description: [r.machines_priced ? `매입가 채움 ${r.machines_priced}대` : null, r.machines_kept ? `전 매입가 그대로 ${r.machines_kept}대` : null, r.items ? `매입 전표 ${r.items}건 채움` : null].filter(Boolean).join(" · ") || undefined,
      });
      onClose();
    } catch (e) { toast.error((e as Error).message); }
    finally { setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[86vh] flex flex-col" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle>{line.label} 기계 잇기</DialogTitle>
        <DialogDescription>정산서에 남은 {left}대까지 고를 수 있어요. 한 대 공급가 {won(unitSupplyOf(line))}</DialogDescription>
        <div className="flex-1 overflow-y-auto -mx-2 px-2 space-y-1.5">
          {!candidates.length && <p className="text-sm text-muted-foreground py-6 text-center">모델이 비슷한 기계를 찾지 못했어요. 기계관리에 먼저 등록돼 있는지, 모델 이름이 맞는지 봐 주세요.</p>}
          {candidates.map((c) => (
            <label key={c.id} className={cn("flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer", picked.has(c.id) && "border-primary bg-primary/5")}>
              <Checkbox className="mt-0.5" checked={picked.has(c.id)} onCheckedChange={() => toggle(c.id)} />
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-semibold">{c.model_name}</span> <span className="text-muted-foreground">{c.serial_number}</span>
                {c.score < 3 && <span className="ml-1 text-[11px] rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1.5 py-0.5">모델 비슷</span>}
                <span className="block text-xs text-muted-foreground">
                  입고 {day(c.entry_date)} · {machineState(c) || "상태 모름"}
                  {c.purchase ? ` · 매입 전표 ${c.purchase.branch ?? ""} ${c.purchase.payment ?? ""}` : " · 매입 전표 없음"}
                </span>
                <span className={cn("block text-xs", c.unpriced ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300")}>
                  {c.unpriced ? "매입가 비어 있음 → 공급가로 채워요" : `매입가 ${won(c.purchase_price)} 적혀 있음`}
                </span>
              </span>
            </label>
          ))}
        </div>
        {priced > 0 && (
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={overwrite} onCheckedChange={(v) => setOverwrite(!!v)} />이미 적힌 매입가 {priced}대도 정산서 공급가로 바꾸기</label>
        )}
        <Button type="button" className="h-11" disabled={!picked.size || saving} onClick={() => void save()}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : `${picked.size}대 잇기`}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
