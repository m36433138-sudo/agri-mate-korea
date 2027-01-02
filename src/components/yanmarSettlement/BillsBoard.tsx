import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, FileSpreadsheet, Loader2, MoreHorizontal, PenLine } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Segmented } from "@/components/page/PageParts";
import { Note, Section, Warn } from "@/components/accounting/AccParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import { BRANCHES, monthLabel, won, type Branch, type Settlement } from "@/lib/yanmarSettlement";
import {
  BILL_STATE_LABEL, billNoTail, billView, earlyPayload, feeCheck, feeSum, guessStatementMonth, parsedBillProblems,
  type Bill, type BillState, type EarlyPayment, type EarlyStatement, type ParsedBill, type ParsedStatement,
} from "@/lib/yanmarEarlyPay";
import { cn } from "@/lib/utils";
import { deleteBill, deleteEarlyStatement, emptyBillDraft, invalidateBills, isEarlyExists, readEarlyFile, saveBill, saveEarlyStatement, settleBill, useBills, useEarlyStatements, type BillDraft } from "./billData";
import { Chip, Money, type ChipTone } from "./parts";
import { day, kstToday } from "./format";

const STATE_TONE: Record<BillState, ChipTone> = { settled: "ok", paid: "ok", replaced: "muted", open: "sky", overdue: "rose" };
const METHOD_TONE: Record<string, ChipTone> = { 판매금융: "sky", 융자금: "ok", 현금: "amber", 기타: "muted" };
const pct = (r: number | null) => (r == null ? null : `${(r * 100).toFixed(2).replace(/\.?0+$/, "")}%`);
const dLabel = (n: number | null) => (n == null ? "" : n === 0 ? "오늘" : n > 0 ? `${n}일 남음` : `${-n}일 지남`);


/**
 * 「어음·조기결제」: 얀마에 끊어 준 어음과, 만기 전에 미리 갚은 내역(조기결제 접수 양식 엑셀).
 * 엑셀은 화면에서만 읽고 우리 대리점 줄만 저장한다.
 */
export default function BillsBoard({ settlements }: { settlements: Settlement[] }) {
  const qc = useQueryClient();
  const { data: bills = [], isLoading } = useBills();
  const { data: statements = [] } = useEarlyStatements();
  const [upload, setUpload] = useState<{ parsed: ParsedStatement; fileName: string } | null>(null);
  const [draft, setDraft] = useState<BillDraft | null>(null);
  const [settling, setSettling] = useState<Bill | null>(null);
  const [busy, setBusy] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const today = kstToday();

  const views = useMemo(() => bills.map((bill) => ({ bill, view: billView(bill, bills, today) })), [bills, today]);
  const open = views.filter((x) => x.view.state === "open" || x.view.state === "overdue").sort((a, b) => (a.bill.due_on ?? "9999").localeCompare(b.bill.due_on ?? "9999"));
  const closed = views.filter((x) => !(x.view.state === "open" || x.view.state === "overdue")).sort((a, b) => (b.bill.due_on ?? "").localeCompare(a.bill.due_on ?? ""));
  const openTotal = open.reduce((s, x) => s + x.view.remaining, 0);
  const byId = useMemo(() => new Map(bills.map((b) => [b.id, b])), [bills]);

  const read = async (file: File) => {
    setBusy(true);
    try {
      const parsed = await readEarlyFile(file);
      if (!parsed) throw new Error("「조기결제 접수 양식」 엑셀이 아닌 것 같아요 (매출월·금액(A)·유형 칸을 못 찾았어요)");
      if (!parsed.bills.length) throw new Error("이 파일에 장흥·강진 대리점 줄이 없어요");
      setUpload({ parsed, fileName: file.name });
    } catch (e) {
      toast.error(`조기결제 내역을 읽지 못했어요: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const removeStatement = async (s: EarlyStatement) => {
    if (!(await confirmAction(`${monthLabel(s.statement_month)} ${s.branch} 조기결제 내역을 지울까요?\n그 내역의 조기결제 줄과, 그 내역으로 들어온 어음(다른 기록이 없는 것)이 같이 지워져요.`, "delete"))) return;
    try { await deleteEarlyStatement(s.id); invalidateBills(qc); toast.success("조기결제 내역을 지웠어요"); }
    catch (e) { toast.error((e as Error).message); }
  };
  const removeBill = async (b: Bill) => {
    if (!(await confirmAction(`어음 ${billNoTail(b.bill_no)} (${won(b.amount)})을 지울까요?`, "delete"))) return;
    try { await deleteBill(b.id); invalidateBills(qc); toast.success("어음을 지웠어요"); }
    catch (e) { toast.error((e as Error).message); }
  };
  const unsettle = async (b: Bill) => {
    try { await settleBill(b.id, null, null); invalidateBills(qc); toast.success("결제 표시를 지웠어요"); }
    catch (e) { toast.error((e as Error).message); }
  };

  const card = ({ bill, view }: (typeof views)[number]) => {
    const parent = bill.parent_bill_id ? byId.get(bill.parent_bill_id) : null;
    return (
      <div key={bill.id} className={cn("rounded-2xl border p-3 space-y-2", view.state === "overdue" && "border-rose-500/50")}>
        <div className="flex items-center gap-2">
          <p className="font-semibold leading-snug whitespace-nowrap">{bill.sale_month ? `${monthLabel(bill.sale_month)}분` : "매출월 모름"}</p>
          <span className="text-sm text-muted-foreground">{bill.branch}</span>
          <Chip tone={STATE_TONE[view.state]}>{BILL_STATE_LABEL[view.state]}</Chip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button type="button" size="icon" variant="ghost" className="ml-auto h-8 w-8 shrink-0 -mr-1" aria-label="어음 더 보기"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {bill.settled_on
                ? <DropdownMenuItem onClick={() => void unsettle(bill)}>결제 표시 지우기</DropdownMenuItem>
                : <DropdownMenuItem onClick={() => setSettling(bill)}>만기에 결제함</DropdownMenuItem>}
              <DropdownMenuItem onClick={() => setDraft({ id: bill.id, branch: bill.branch, sale_month: bill.sale_month, items: bill.items ?? "", amount: bill.amount, bill_no: bill.bill_no ?? "", issued_on: bill.issued_on, due_on: bill.due_on, early_limit_on: bill.early_limit_on, note: bill.note ?? "" })}>고치기</DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onClick={() => void removeBill(bill)}>지우기</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-xs text-muted-foreground">{bill.items ?? ""}</span>
          <span className="font-bold tabular-nums shrink-0">{won(bill.amount)}</span>
        </div>
        <p className="text-xs text-muted-foreground">
          {[
            bill.due_on ? `갚는 날 ${day(bill.due_on)}${view.state === "open" || view.state === "overdue" ? ` (${dLabel(view.daysLeft)})` : ""}` : "갚는 날 안 적힘",
            bill.bill_no ? `어음번호 ${billNoTail(bill.bill_no)}` : "어음번호 안 적음",
            bill.early_limit_on ? `조기결제는 ${day(bill.early_limit_on)}까지` : null,
            parent ? `${billNoTail(parent.bill_no)}의 남은 금액으로 다시 끊은 수정어음` : null,
            bill.settled_on ? `${day(bill.settled_on)} 결제${bill.settled_note ? ` · ${bill.settled_note}` : ""}` : null,
          ].filter(Boolean).join(" · ")}
        </p>
        {bill.payments.length > 0 && <PaymentRows payments={bill.payments} />}
        {view.children.map((c) => (
          <p key={c.id} className="text-xs text-muted-foreground">→ 남은 {won(c.amount)}은 수정어음 {billNoTail(c.bill_no)} (갚는 날 {day(c.due_on) ?? "모름"})으로 바뀜</p>
        ))}
        {view.remaining > 0 && (view.paid > 0 || view.replaced > 0) && <p className="text-sm font-semibold">남은 금액 <span className="tabular-nums">{won(view.remaining)}</span></p>}
        {bill.note && <p className="text-xs text-muted-foreground">{bill.note}</p>}
        {view.state === "overdue" && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-rose-700 dark:text-rose-300">갚는 날이 지났어요. 통장에서 나갔으면 표시해 주세요.</span>
            <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => setSettling(bill)}>만기에 결제함</Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button className="h-11 rounded-xl gap-1.5" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}조기결제 내역 올리기</Button>
        <Button variant="outline" className="h-11 rounded-xl bg-card gap-1.5" onClick={() => setDraft(emptyBillDraft(settlements[0]?.branch ?? "장흥"))}><PenLine className="h-4 w-4" />어음 적기</Button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
      </div>
      <Note>얀마가 보내는 「조기결제 접수 양식」 엑셀을 올리면 어음별로 판매금융·융자금·현금으로 미리 갚은 돈과 수수료, 남은 금액으로 다시 끊은 수정어음을 읽어요. 엑셀에 없는 어음은 「어음 적기」로 넣어 두면 갚는 날을 놓치지 않아요.</Note>

      {isLoading ? <Skeleton className="h-40 rounded-3xl" /> : (
        <>
          <Section title={`남은 어음 ${open.length}장${open.length ? ` · ${won(openTotal)}` : ""}`}>
            {!open.length && <p className="text-sm text-muted-foreground">남은 어음이 없어요.</p>}
            <div className="grid gap-2 lg:grid-cols-2">{open.map(card)}</div>
          </Section>

          <Section title={`조기결제 내역 ${statements.length}건`}>
            {!statements.length && <p className="text-sm text-muted-foreground">아직 올린 조기결제 내역이 없어요.</p>}
            <ul className="divide-y">
              {statements.map((s) => {
                const f = feeCheck(s, settlements);
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-sm">
                    <b>{monthLabel(s.statement_month)}</b><span className="text-muted-foreground">{s.branch}</span>
                    <span className="tabular-nums">수수료 {won(s.fee_total)}</span>
                    {!f.hasSettlement ? <Chip tone="muted">그 달 정산서 없음</Chip>
                      : f.settlementFee == null ? <Chip tone="amber">정산서에 조기결제수수료 없음</Chip>
                      : f.diff === 0 ? <Chip tone="ok">정산서와 맞음</Chip>
                      : <Chip tone="amber">정산서와 {won(Math.abs(f.diff ?? 0))} 차이</Chip>}
                    <Button type="button" size="sm" variant="ghost" className="ml-auto h-8 text-destructive" onClick={() => void removeStatement(s)}>지우기</Button>
                  </li>
                );
              })}
            </ul>
          </Section>

          {closed.length > 0 && (
            <section className="rounded-3xl border bg-card p-4 space-y-2">
              <button type="button" className="w-full flex items-center gap-2 text-left" onClick={() => setShowClosed((v) => !v)} aria-expanded={showClosed}>
                <h2 className="font-bold flex-1">끝난 어음 {closed.length}장</h2>
                <ChevronDown className={cn("h-4 w-4 transition-transform", showClosed && "rotate-180")} />
              </button>
              {showClosed && <div className="grid gap-2 lg:grid-cols-2">{closed.map(card)}</div>}
            </section>
          )}
        </>
      )}

      {upload && <EarlyUploadDialog parsed={upload.parsed} fileName={upload.fileName} settlements={settlements} statements={statements} onClose={() => setUpload(null)} />}
      <BillFormDialog draft={draft} onClose={() => setDraft(null)} />
      {settling && <SettleDialog bill={settling} onClose={() => setSettling(null)} />}
    </div>
  );
}

function PaymentRows({ payments }: { payments: EarlyPayment[] }) {
  return (
    <ul className="rounded-xl bg-muted/50 px-2.5 py-1.5 text-sm divide-y divide-border/60">
      {payments.map((p, i) => (
        <li key={p.id ?? i} className="flex flex-wrap items-center gap-x-2 py-1">
          <Chip tone={METHOD_TONE[p.method] ?? "muted"}>{p.method}</Chip>
          <span className="text-xs text-muted-foreground">{p.paid_on ? day(p.paid_on) : p.paid_label ?? ""}</span>
          <span className="ml-auto tabular-nums font-medium">{won(p.amount)}</span>
          <span className="w-full text-right text-xs text-muted-foreground tabular-nums sm:w-auto">
            {[p.months != null ? `${p.months}개월` : null, pct(p.rate), `수수료 ${won(p.fee)}`].filter(Boolean).join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** 조기결제 엑셀 미리보기 → 저장 (같은 달이 이미 있으면 물어보고 바꿔 넣는다) */
function EarlyUploadDialog({ parsed, fileName, settlements, statements, onClose }: {
  parsed: ParsedStatement; fileName: string; settlements: Settlement[]; statements: EarlyStatement[]; onClose: () => void;
}) {
  const qc = useQueryClient();
  const branches = useMemo(() => BRANCHES.filter((b) => parsed.bills.some((x) => x.branch === b)), [parsed]);
  const [branch, setBranch] = useState<Branch>(branches[0] ?? "장흥");
  const [month, setMonth] = useState(() => guessStatementMonth(parsed.bills, fileName, kstToday()) ?? "");
  const [saving, setSaving] = useState(false);
  const bills = parsed.bills.filter((b) => b.branch === branch);
  const fee = feeSum(bills);
  const check = month ? feeCheck({ branch, statement_month: month, fee_total: fee }, settlements) : null;
  const exists = statements.find((s) => s.branch === branch && s.statement_month === month);
  const problems = bills.flatMap((b) => parsedBillProblems(b));

  const save = async (replace: boolean) => {
    if (!month) { toast.error("몇 월 내역인지 골라 주세요"); return; }
    if (exists && !replace && !(await confirmAction(`${monthLabel(month)} ${branch} 조기결제 내역이 이미 있어요. 이 파일 내용으로 바꿔 넣을까요?`, "discard"))) return;
    setSaving(true);
    try {
      await saveEarlyStatement(earlyPayload({ branch, statement_month: month, source_file: fileName.slice(0, 200), bills: parsed.bills, replace: replace || !!exists }));
      invalidateBills(qc);
      toast.success(`${monthLabel(month)} ${branch} 조기결제 내역을 저장했어요`);
      onClose();
    } catch (e) {
      if (isEarlyExists(e) && await confirmAction(`${(e as Error).message}. 이 파일 내용으로 바꿔 넣을까요?`, "discard")) { setSaving(false); void save(true); return; }
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className={`sm:max-w-2xl max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="조기결제 내역 확인" onClose={onClose} onSave={() => void save(false)} saving={saving} blockedReasons={month ? undefined : ["몇 월 내역인지 골라 주세요"]} />
        <div className={`flex-1 overflow-y-auto space-y-4 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs">
            시트 「{parsed.sheet}」에서 읽었어요. 엑셀과 맞는지 보고 저장해 주세요.{parsed.otherDealerRows > 0 ? ` 다른 대리점 줄 ${parsed.otherDealerRows}개는 읽지 않았어요.` : ""}
          </DialogDescription>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div>
              <Label className="text-[11px] text-muted-foreground">몇 월 내역 (미리 갚은 달)</Label>
              <Input type="month" className="h-10" aria-label="몇 월 내역" value={month.slice(0, 7)} onChange={(e) => setMonth(e.target.value ? `${e.target.value}-01` : "")} />
            </div>
            <div>
              <Label className="text-[11px] text-muted-foreground">지점</Label>
              <div><Segmented<Branch> label="지점" value={branch} onChange={setBranch} options={branches.map((b) => ({ value: b, label: b }))} /></div>
            </div>
          </div>
          {exists && <Warn>{monthLabel(month)} {branch} 조기결제 내역이 이미 있어요. 저장하면 이 파일 내용으로 바꿔 넣어요.</Warn>}
          {problems.length > 0 && <Warn>확인할 것: {[...new Set(problems)].join(" · ")}</Warn>}

          <div className="space-y-2">
            {bills.map((b, i) => <ParsedBillCard key={`${b.bill_no}-${i}`} bill={b} />)}
          </div>

          <section className="rounded-2xl bg-muted/50 p-3 text-sm space-y-1">
            <div className="flex justify-between"><span className="text-muted-foreground">미리 갚은 돈 합계</span><b className="tabular-nums">{won(bills.reduce((s, b) => s + b.payments.reduce((x, p) => x + p.amount, 0), 0))}</b></div>
            <div className="flex justify-between"><span className="text-muted-foreground">조기결제 수수료 합계</span><b className="tabular-nums">{won(fee)}</b></div>
            {check && (
              <p className={cn("text-xs", check.diff === 0 ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>
                {!check.hasSettlement ? `${monthLabel(month)} ${branch} 정산서를 아직 안 올려서 견줘 보지 못했어요.`
                  : check.settlementFee == null ? "그 달 정산서에 「조기결제수수료」 항목이 없어요. 달이 맞는지 봐 주세요."
                  : check.diff === 0 ? `그 달 정산서의 「조기결제수수료」 ${won(check.settlementFee)}와 맞아요.`
                  : `그 달 정산서의 「조기결제수수료」는 ${won(check.settlementFee)}라 ${won(Math.abs(check.diff ?? 0))} 차이가 나요.`}
              </p>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ParsedBillCard({ bill }: { bill: ParsedBill }) {
  const paid = bill.payments.reduce((s, p) => s + p.amount, 0);
  const probs = parsedBillProblems(bill);
  return (
    <div className={cn("rounded-2xl border p-3 space-y-2", probs.length && "border-amber-500/60")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">{bill.sale_month ? `${monthLabel(bill.sale_month)}분` : "매출월 모름"}</p>
          {bill.items && <p className="text-xs text-muted-foreground">{bill.items}</p>}
        </div>
        <p className="font-bold tabular-nums shrink-0">{won(bill.amount)}</p>
      </div>
      <p className="text-xs text-muted-foreground">
        {[`갚는 날 ${day(bill.due_on) ?? "안 적힘"}`, `어음번호 ${billNoTail(bill.bill_no)}`, bill.early_limit_on ? `조기결제는 ${day(bill.early_limit_on)}까지` : null].filter(Boolean).join(" · ")}
      </p>
      <PaymentRows payments={bill.payments} />
      <p className="text-xs text-muted-foreground">
        미리 갚은 돈 {won(paid)} · 남은 금액 {won(bill.amount - paid)}
        {bill.revised ? ` → 수정어음 ${billNoTail(bill.revised.bill_no)} ${won(bill.revised.amount)} (갚는 날 ${day(bill.revised.due_on) ?? "모름"})` : ""}
      </p>
      {probs.length > 0 && <ul className="text-xs text-amber-700 dark:text-amber-300 list-disc list-inside">{probs.map((p) => <li key={p}>{p}</li>)}</ul>}
    </div>
  );
}

/** 어음 직접 적기 · 고치기 */
export function BillFormDialog({ draft, onClose }: { draft: BillDraft | null; onClose: () => void }) {
  const qc = useQueryClient();
  const open = !!draft;
  const [d, setD] = useState<BillDraft | null>(draft);
  const [seen, setSeen] = useState<BillDraft | null>(draft);
  const [saving, setSaving] = useState(false);
  if (draft !== seen) { setSeen(draft); setD(draft); }
  const guard = useUnsavedGuard({ open, snapshot: JSON.stringify(d), onClose });
  if (!d) return null;
  const patch = (p: Partial<BillDraft>) => setD((prev) => (prev ? { ...prev, ...p } : prev));
  const problems = [d.amount > 0 ? null : "어음 금액을 적어 주세요", d.due_on ? null : "갚는 날(만기일)을 적어 주세요"].filter((x): x is string => !!x);

  const save = async () => {
    setSaving(true);
    try {
      await saveBill({ ...d, items: d.items.trim(), bill_no: d.bill_no.trim(), note: d.note.trim() });
      invalidateBills(qc);
      toast.success(d.id ? "어음을 고쳤어요" : "어음을 적었어요");
      guard.markClean();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && guard.requestClose()}>
      <DialogContent hideClose className={`sm:max-w-lg max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={d.id ? "어음 고치기" : "어음 적기"} onClose={guard.requestClose} onSave={() => void save()} saving={saving} blockedReasons={problems.length ? problems : undefined} />
        <div className={`flex-1 overflow-y-auto space-y-3 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs">얀마에 끊어 준 어음을 적어 두면 갚는 날이 다가올 때 「남은 어음」에 보여요.</DialogDescription>
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2 sm:col-span-1">
              <Label className="text-[11px] text-muted-foreground">지점</Label>
              <div><Segmented<Branch> label="지점" value={d.branch} onChange={(branch) => patch({ branch })} options={BRANCHES.map((b) => ({ value: b, label: b }))} /></div>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <Label className="text-[11px] text-muted-foreground">어느 달 정산분 (매출월)</Label>
              <Input type="month" className="h-10" aria-label="매출월" value={d.sale_month?.slice(0, 7) ?? ""} onChange={(e) => patch({ sale_month: e.target.value ? `${e.target.value}-01` : null })} />
            </div>
            <Money label="어음 금액" value={d.amount} onChange={(n) => patch({ amount: n ?? 0 })} className="col-span-2" />
            <div>
              <Label className="text-[11px] text-muted-foreground">갚는 날 (만기일)</Label>
              <Input type="date" className="h-10" aria-label="갚는 날" value={d.due_on ?? ""} onChange={(e) => patch({ due_on: e.target.value || null })} />
            </div>
            <div>
              <Label className="text-[11px] text-muted-foreground">발행일</Label>
              <Input type="date" className="h-10" aria-label="발행일" value={d.issued_on ?? ""} onChange={(e) => patch({ issued_on: e.target.value || null })} />
            </div>
            <div className="col-span-2">
              <Label className="text-[11px] text-muted-foreground">어음번호 (없으면 비워 두세요)</Label>
              <Input className="h-10" aria-label="어음번호" inputMode="numeric" autoComplete="off" value={d.bill_no} onChange={(e) => patch({ bill_no: e.target.value.slice(0, 40) })} />
            </div>
            <div className="col-span-2">
              <Label className="text-[11px] text-muted-foreground">기종</Label>
              <Input className="h-10" aria-label="기종" placeholder="예: 트랙터, 부품" value={d.items} onChange={(e) => patch({ items: e.target.value.slice(0, 200) })} />
            </div>
            <div className="col-span-2">
              <Label className="text-[11px] text-muted-foreground">메모</Label>
              <Input className="h-10" aria-label="메모" value={d.note} onChange={(e) => patch({ note: e.target.value.slice(0, 500) })} />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SettleDialog({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const qc = useQueryClient();
  const today = kstToday();
  const [on, setOn] = useState(bill.due_on && bill.due_on <= today ? bill.due_on : today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { await settleBill(bill.id, on, note); invalidateBills(qc); toast.success("만기에 결제한 것으로 표시했어요"); onClose(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle>만기에 결제함</DialogTitle>
        <DialogDescription>어음 {billNoTail(bill.bill_no)} · {won(bill.amount)}이 통장에서 나간 날을 적어 주세요.</DialogDescription>
        <div className="space-y-2">
          <div>
            <Label className="text-[11px] text-muted-foreground">결제한 날</Label>
            <Input type="date" className="h-10" aria-label="결제한 날" value={on} max={today} onChange={(e) => setOn(e.target.value)} />
          </div>
          <div>
            <Label className="text-[11px] text-muted-foreground">메모</Label>
            <Input className="h-10" aria-label="메모" placeholder="예: 본점 통장에서 나감" value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} />
          </div>
        </div>
        <Button type="button" className="h-11" disabled={!on || saving} onClick={() => void save()}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "표시하기"}</Button>
      </DialogContent>
    </Dialog>
  );
}
