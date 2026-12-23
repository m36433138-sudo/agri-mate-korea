import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowRightLeft, BookOpenText, ChevronLeft, ChevronRight, Gift, History, MinusCircle, MoreVertical, Pointer, PencilLine, Printer, Plus, Undo2, Wallet, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { LedgerSlipDialog } from "@/components/customers/LedgerEntryDialogs";
import { PaymentSlipDialog } from "@/components/receivables/PaymentSlipDialog";
import { PartReturnDialog } from "@/components/customers/PartReturnDialog";
import { MjAheadNotice } from "@/components/receivables/LedgerSwitchDialog";
import { ReceivableFixDialog } from "@/components/receivables/ReceivableFixDialog";
import { LedgerMoveDialog } from "@/components/customers/LedgerMoveDialog";
import { LedgerDeleteDialog } from "@/components/customers/LedgerDeleteDialog";
import { LedgerHistoryDialog } from "@/components/customers/LedgerHistoryDialog";
import { LedgerLineDialog, SOURCE_LABEL } from "@/components/customers/LedgerLineDialog";
import { LedgerEditDialog } from "@/components/customers/LedgerEditDialog";
import RepairEditDialog from "@/components/RepairEditDialog";
import { useCustomerLedger } from "@/components/customers/ledgerData";
import { useUserRole } from "@/hooks/useUserRole";
import { cn } from "@/lib/utils";
import {
  buildLedger, ledgerToStatement, ledgerYears, monthCounts, newBookView, oldBookCount, periodOf, type LedgerLine,
} from "@/lib/customerLedger";
import { editChanges } from "@/lib/ledgerEdit";
import { deleteItems, moveItems, wrongPreset } from "@/lib/ledgerMove";
import type { SlipPreset } from "@/lib/ledgerSlip";
import { StatementPrintDialog } from "@/components/print/StatementPrintDialog";
import { mjBookLabel } from "@/components/customers/MjLedgerImportDialog";
import { useCustomerFamily } from "@/components/customers/familyData";

const db = supabase as any;
const won = (v: number) => v.toLocaleString("ko-KR");
/** 거래 하나를 가리키는 값 (ledgerMove.moveItems의 id와 같다): 천년경영은 한 줄씩, CSGM은 거래째 */
const itemId = (l: LedgerLine) => (l.source === "mjsoft" ? l.key : l.group);
const DAYS_STEP = 60;

/**
 * 천년경영 「거래처 원장」처럼 고객의 거래를 해·달로 넘겨 본다.
 * 줄을 누르면 고치기·옮기기·지우기, 날짜를 고르면 거래명세서와 여러 거래를 한 번에 옮기기·지우기.
 */
export function CustomerLedgerCard({ customer, canManage = false }: {
  customer: { id: string; name: string; phone: string | null; address: string | null };
  /** 미수금 관리 권한: 거래 입력·입금 처리 */
  canManage?: boolean;
}) {
  const qc = useQueryClient();
  const { data, isLoading } = useCustomerLedger(customer.id);
  const { data: fam } = useCustomerFamily(customer.id);
  const head = fam?.head ?? null;
  const [payOpen, setPayOpen] = useState(false);
  const [slipOpen, setSlipOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [fixOpen, setFixOpen] = useState(false);
  const { isAdmin } = useUserRole();
  // 줄을 누르면 뜨는 창 → 고치기 창
  const [tapped, setTapped] = useState<LedgerLine | null>(null);
  const [editing, setEditing] = useState<LedgerLine | null>(null);
  const [repair, setRepair] = useState<Record<string, unknown> | null>(null);
  // 옮기기·지우기: 고른 날들에서 고르기, 누른 거래 하나, 또는 최근 거래에서 고르기({})
  const [move, setMove] = useState<{ dates?: string[]; only?: string } | null>(null);
  const [del, setDel] = useState<{ dates?: string[]; only?: string } | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [wrong, setWrong] = useState<SlipPreset | null>(null);
  const allLines = useMemo(() => data?.lines ?? [], [data]);
  // 장부는 신천년 이월부터: 구천년(~2025-10-31) 기록은 참고로 펼쳐 볼 때만 붙인다
  const [showOld, setShowOld] = useState(false);
  const oldCount = useMemo(() => oldBookCount(allLines), [allLines]);
  const newLines = useMemo(() => newBookView(allLines), [allLines]);
  const lines = showOld ? allLines : newLines;
  const years = useMemo(() => ledgerYears(lines), [lines]);
  const [year, setYear] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [printOpen, setPrintOpen] = useState(false);
  const [shownDays, setShownDays] = useState(DAYS_STEP);

  const y = year ?? years[0] ?? new Date().getFullYear();
  useEffect(() => { setPicked(new Set()); setShownDays(DAYS_STEP); }, [y, month]);

  const counts = useMemo(() => monthCounts(lines, y), [lines, y]);
  const view = useMemo(() => buildLedger(lines, ...periodOf(y, month)), [lines, y, month]);
  const yi = years.indexOf(y);

  const pickedLines = view.days.filter((d) => picked.has(d.date)).flatMap((d) => d.lines);
  const pickedBalance = pickedLines.length ? pickedLines[pickedLines.length - 1].balance : undefined;
  const doc = pickedLines.length ? ledgerToStatement(pickedLines, customer, pickedBalance) : null;
  const canMove = canManage && moveItems(pickedLines).some((i) => !i.blocked);
  const canDelete = canManage && deleteItems(pickedLines).some((i) => !i.blocked);
  const wrongLines = canManage ? wrongPreset(pickedLines) : null;
  const moves = data?.moves ?? [], deletes = data?.deletes ?? [];
  // 고친 줄 → 무엇이 어떻게 바뀌었는지 (되돌리지 않은 것 가운데 처음 값 → 마지막 값)
  const edited = useMemo(() => {
    const m = new Map<string, string[]>();
    const first = new Map<string, Record<string, string | number | null>>();
    for (const d of [...(data?.deletes ?? [])].reverse()) {
      const i = d.items[0];
      if (d.action !== "edit" || d.undone_at || !i?.key) continue;
      if (!first.has(i.key)) first.set(i.key, i.before ?? {});
      m.set(i.key, editChanges(first.get(i.key), i.after));
    }
    return m;
  }, [data]);
  const toggle = (date: string) => setPicked((p) => { const n = new Set(p); n.has(date) ? n.delete(date) : n.add(date); return n; });

  const nowBalance = useMemo(() => buildLedger(newLines, "0000-01-01", "9999-12-31").closing, [newLines]);
  const toggleOld = () => { setShowOld((v) => !v); setYear(null); setMonth(null); };

  if (isLoading) return <Skeleton className="h-40 w-full mb-6" />;
  if (!allLines.length && !canManage && !head) return null;
  // 미수 함께로 가족 대표 장부에 적는 고객: 입금은 (자기 남은 잔액 다음) 대표 장부로 간다
  const headBalance = head ? fam?.outstanding[head.id] ?? 0 : 0;
  const payBalance = Math.max(0, nowBalance) + (head ? Math.max(0, headBalance) : 0);

  return (
    <Card className="mb-6">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
        <CardTitle className="min-w-0 text-base font-semibold flex items-center gap-2">
          <BookOpenText className="h-4 w-4 shrink-0 text-muted-foreground" /> 거래 원장
          <span className={cn("text-xs font-semibold tabular-nums rounded-full px-2 py-0.5", nowBalance > 0 ? "bg-rose-500/15 text-rose-700 dark:text-rose-300" : nowBalance < 0 ? "bg-sky-500/15 text-sky-700 dark:text-sky-300" : "bg-muted text-muted-foreground")}
            title={nowBalance < 0 ? "잔액이 0보다 작으면 손님에게 줄 돈(선수금)이에요. 다음 거래에서 빠져요." : undefined}>지금 잔액 {won(nowBalance)}{nowBalance < 0 ? " (선수)" : ""}</span>
        </CardTitle>
        {canManage && (
          <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:ml-auto">
            <Button size="sm" className="gap-1" onClick={() => setPayOpen(true)}><Wallet className="h-4 w-4" />입금</Button>
            <Button size="sm" variant="outline" className="gap-1" onClick={() => setSlipOpen(true)}><Plus className="h-4 w-4" />거래 입력</Button>
            <Button size="sm" variant="outline" className="gap-1" onClick={() => (head ? toast.info(`${head.name}님 장부에 함께 적는 고객이에요`, { description: `${head.name}님 거래 원장에서 정정해 주세요.` }) : setFixOpen(true))} title="잔액이 틀렸을 때: 맞는 잔액을 적고 까닭을 고르면 원장에 거래로 남겨요"><PencilLine className="h-4 w-4" />정정</Button>
            <Button size="sm" variant="outline" className="gap-1" onClick={() => setReturnOpen(true)} title="손님이 돌려준 부품: 원장에서 빼고 재고로 되돌려요"><Undo2 className="h-4 w-4" />반납</Button>
          </div>
        )}
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="h-9 w-9" disabled={yi < 0 || yi >= years.length - 1} onClick={() => { setYear(years[yi + 1]); setMonth(null); }} aria-label="이전 해">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="w-16 text-center font-bold tabular-nums">{y}년</span>
          <Button size="icon" variant="outline" className="h-9 w-9" disabled={yi <= 0} onClick={() => { setYear(years[yi - 1]); setMonth(null); }} aria-label="다음 해">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {!!data?.hiddenMj && <MjAheadNotice isAdmin={isAdmin} />}
        {head && (
          <div className="flex flex-col gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm sm:flex-row sm:items-center">
            <span className="min-w-0 flex-1">
              <b>미수 함께</b> · 이 고객의 수리·판매·거래 입력은 <b>{head.name}</b>님 장부(대표)에 이름표를 달고 적혀요.
              {headBalance !== 0 && <span className="text-muted-foreground"> 대표 장부 잔액 <b className="tabular-nums text-foreground">{won(headBalance)}</b>원</span>}
            </span>
            <Button asChild size="sm" variant="outline" className="shrink-0 self-start bg-background sm:self-auto">
              <Link to={`/customers/${head.id}`}>{head.name}님 장부 보기</Link>
            </Button>
          </div>
        )}
        {(data?.tagged ?? 0) > 0 && (fam?.members.length ?? 0) > 0 && (
          <p className="text-xs text-muted-foreground">
            함께 적는 가족: {fam!.members.map((m) => m.name).join(", ")} — 그분들 거래에는 이름표가 붙어요.
          </p>
        )}
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
          <MonthChip on={month === null} onClick={() => setMonth(null)} label="전체" />
          {counts.map((c, i) => (
            <MonthChip key={i} on={month === i + 1} disabled={!c} onClick={() => setMonth(i + 1)} label={`${i + 1}월`} dot={c > 0} />
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
          <Stat label="이월 잔액" value={view.opening} />
          <Stat label="매출" value={view.sum.total} sub={`공급가 ${won(view.sum.supply)} · 부가세 ${won(view.sum.vat)}`} />
          <Stat label="입금" value={view.sum.paid} tone="text-sky-700 dark:text-sky-300" />
          <Stat label="할인" value={view.sum.discount} />
          <Stat label="잔액 (미수)" value={view.closing} tone={view.closing > 0 ? "text-rose-600 dark:text-rose-400" : undefined} />
        </div>
        {view.sum.free > 0 && (
          <p className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
            <Gift className="h-3.5 w-3.5" /> 무상(서비스) {view.sum.free}줄{view.sum.freeAmount ? ` · ${won(view.sum.freeAmount)}원` : ""}
          </p>
        )}

        {view.days.length > 0 && (
          <p className="flex items-start gap-1.5 text-sm"><Pointer className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span><b>줄을 누르면</b> {canManage ? "고치기 · 다른 고객으로 옮기기 · 지우기를 할 수 있어요." : "자세한 내용이 나와요."} <span className="text-muted-foreground">날짜를 체크하면 거래명세서를 뽑아요.</span></span></p>
        )}
        {view.days.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">이 기간에는 거래가 없어요.</p>
        ) : (
          <ul className="divide-y rounded-2xl border overflow-hidden">
            {view.days.slice(0, shownDays).map((d) => {
              const on = picked.has(d.date);
              const end = d.lines[d.lines.length - 1].balance;
              return (
                <li key={d.date} className={cn("p-3", on && "bg-primary/[0.05]")}>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox checked={on} onCheckedChange={() => toggle(d.date)} aria-label={`${d.date} 고르기`} />
                    <span className="font-semibold tabular-nums">{d.date}</span>
                    <span className="ml-auto text-xs text-muted-foreground tabular-nums">잔액 <b className="text-foreground">{won(end)}</b></span>
                  </label>
                  <ul className="mt-1 pl-4 sm:pl-6">
                    {d.lines.map((l) => (
                      <li key={l.key}>
                        <button type="button" onClick={() => setTapped(l)} className="flex min-h-10 w-full items-center gap-1 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <span className="min-w-0 flex-1"><LedgerRow l={l} edited={edited.has(l.key)} /></span>
                          <MoreVertical className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
        {view.days.length > shownDays && (
          <Button variant="outline" className="w-full" onClick={() => setShownDays((n) => n + DAYS_STEP)}>
            더 보기 ({shownDays}/{view.days.length}일)
          </Button>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <p className="text-xs text-muted-foreground mr-auto">
            {data?.switchDate
              ? <>{data.switchDate} 전은 천년경영(신천년) 기록이에요. 그날부터는 수리·부품 판매·기계 판매·거래 입력·입금을 저장하는 순간 여기 적혀요.
                  {data.hiddenMj > 0 && <> 그 뒤로 가져온 천년경영 줄 {data.hiddenMj}개는 아직 여기 안 들어가 있어요.</>}</>
              : "천년경영에서 가져온 기록과 CSGM에서 넣은 거래예요."}
            {oldCount > 0 && (showOld
              ? <> 구천년(2025-10-31까지) 기록은 참고용이에요. 2025-11-01 「여기부터 신천년 장부」 줄에서 잔액을 신천년 이월로 맞춰요.</>
              : <> 잔액은 신천년 이월부터 계산해요.</>)}
          </p>
          {oldCount > 0 && (
            <Button size="sm" variant="outline" className="gap-1" onClick={toggleOld} title="구천년(장흥·강진) 장부 기록: 잔액에는 넣지 않고 참고로만 봐요">
              <History className="h-4 w-4" />{showOld ? "구천년 기록 숨기기" : `구천년 기록 보기 (${won(oldCount)}줄)`}
            </Button>
          )}
          {view.days.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setPicked(picked.size === view.days.length ? new Set() : new Set(view.days.map((d) => d.date)))}>
              {picked.size === view.days.length ? "선택 해제" : "기간 전체 선택"}
            </Button>
          )}
          {moves.length + deletes.length > 0 && (
            <Button size="sm" variant="ghost" className="gap-1" onClick={() => setLogOpen(true)}><History className="h-4 w-4" />고치고 옮기고 지운 기록 {moves.length + deletes.length}</Button>
          )}
          {!picked.size && <Button size="sm" className="gap-1.5" disabled><Printer className="h-4 w-4" /> 거래명세서</Button>}
        </div>
        {/* 날을 고르면 화면 아래에 떠서 목록 어디서든 바로 누를 수 있게 (휴대폰은 아래 탭 위) */}
        {picked.size > 0 && createPortal(
          <div role="region" aria-label="고른 거래" className="fixed inset-x-3 bottom-[calc(var(--sab)+4rem)] md:left-auto md:right-6 md:bottom-6 z-30 rounded-2xl border bg-background/95 p-2 shadow-lg backdrop-blur print:hidden">
            <p className="px-1 pb-1.5 text-xs text-muted-foreground">고른 {picked.size}일{canManage ? " · 거래명세서를 뽑거나, 여러 거래를 한 번에 옮기고 지울 수 있어요" : ""}</p>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Button size="sm" className="gap-1.5" disabled={!doc} onClick={() => setPrintOpen(true)}><Printer className="h-4 w-4" />거래명세서</Button>
              {canMove && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setMove({ dates: [...picked] })}><ArrowRightLeft className="h-4 w-4" />다른 고객으로</Button>}
              {canDelete && <Button size="sm" variant="outline" className="gap-1.5 text-destructive hover:text-destructive" onClick={() => setDel({ dates: [...picked] })}><Trash2 className="h-4 w-4" />지우기</Button>}
              {wrongLines && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setWrong(wrongLines)} title="줄은 남겨 두고, 오늘 날짜에 빼기(−) 거래를 적어요"><MinusCircle className="h-4 w-4" />잘못된 거래 빼기</Button>}
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>선택 해제</Button>
            </div>
          </div>, document.body)}
        {picked.size > 0 && <div className="h-28 md:h-20" aria-hidden />}
      </CardContent>
      {doc && <StatementPrintDialog doc={doc} open={printOpen} onOpenChange={setPrintOpen} />}
      {canManage && <PaymentSlipDialog open={payOpen} onOpenChange={setPayOpen} customer={customer} balance={payBalance} familyHead={head} />}
      {canManage && <LedgerSlipDialog open={slipOpen} onOpenChange={setSlipOpen} customer={customer} />}
      {canManage && <PartReturnDialog open={returnOpen} onOpenChange={setReturnOpen} customer={customer} />}
      {canManage && <LedgerSlipDialog open={!!wrong} onOpenChange={(v) => !v && setWrong(null)} customer={customer} preset={wrong} />}
      {canManage && <ReceivableFixDialog open={fixOpen} onOpenChange={setFixOpen} customer={customer} balance={nowBalance} onMove={() => setMove({})} onDelete={() => setDel({})} />}
      {canManage && <LedgerMoveDialog open={!!move} onOpenChange={(v) => { if (!v) { setMove(null); setPicked(new Set()); } }} customer={customer} dates={move?.dates} only={move?.only} />}
      {canManage && <LedgerDeleteDialog open={!!del} onOpenChange={(v) => { if (!v) { setDel(null); setPicked(new Set()); } }} customer={customer} dates={del?.dates} only={del?.only} />}
      <LedgerLineDialog line={tapped} onClose={() => setTapped(null)} canManage={canManage} edited={tapped ? edited.get(tapped.key) : undefined}
        onEdit={setEditing} onRepair={setRepair} onFix={() => setFixOpen(true)}
        onMove={(l) => setMove({ dates: [l.date], only: itemId(l) })} onDelete={(l) => setDel({ dates: [l.date], only: itemId(l) })}
        onPrint={(l) => { setPicked(new Set([l.date])); setPrintOpen(true); }} />
      {canManage && <LedgerEditDialog line={editing} onClose={() => setEditing(null)} customer={customer} />}
      {repair && <RepairEditDialog open onOpenChange={(v) => { if (!v) setRepair(null); }} repair={repair} />}
      <LedgerHistoryDialog open={logOpen} onOpenChange={setLogOpen} customer={customer} moves={moves} deletes={deletes} canManage={canManage} />
    </Card>
  );
}

function MonthChip({ on, onClick, label, disabled, dot }: { on: boolean; onClick: () => void; label: string; disabled?: boolean; dot?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={cn("relative shrink-0 h-9 px-3 rounded-full border text-sm font-medium transition-colors disabled:opacity-35",
        on ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted")}>
      {label}
      {dot && !on && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-primary" />}
    </button>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-muted/60 px-3 py-2 min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("font-bold tabular-nums truncate", tone)}>{won(value)}</p>
      {sub && <p className="text-[10px] text-muted-foreground truncate">{sub}</p>}
    </div>
  );
}

/** 미수 함께: 가족 대표 장부에 적힌 그 가족의 줄 */
function ForTag({ l }: { l: LedgerLine }) {
  if (!l.forName) return null;
  return <span className="mr-1 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 px-1.5 text-[10px] font-semibold align-middle">{l.forName}</span>;
}

const EditedTag = () => <span className="ml-1 whitespace-nowrap rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 px-1.5 text-[10px] font-semibold align-middle">고침</span>;

function LedgerRow({ l, edited }: { l: LedgerLine; edited?: boolean }) {
  if (l.kind === "adjust") {
    return (
      <span className="flex items-baseline gap-2 text-xs text-amber-700 dark:text-amber-400">
        <span className="min-w-0 flex-1 break-words">⚖ {l.name}</span>
        <span className="tabular-nums font-semibold shrink-0">{l.total > 0 ? "+" : ""}{won(l.total)}</span>
      </span>
    );
  }
  if (l.kind === "memo") {
    return <span className={cn("block text-xs italic", l.isFree ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}><ForTag l={l} />※ {l.name}{edited && <EditedTag />}</span>;
  }
  if (l.kind === "payment" || l.kind === "discount") {
    return (
      <span className="flex items-baseline gap-2 text-sm">
        <span className={cn("min-w-0 truncate", l.kind === "payment" ? "text-sky-700 dark:text-sky-300" : "text-muted-foreground")}><ForTag l={l} />{l.name}</span>
        {l.source !== "mjsoft" && <span className="shrink-0 rounded-full bg-primary/10 text-primary px-1.5 text-[10px]">{SOURCE_LABEL[l.source]}</span>}
        {edited && <span className="shrink-0"><EditedTag /></span>}
        <span className="ml-auto tabular-nums font-medium">−{won(l.paid + l.discount)}</span>
      </span>
    );
  }
  return (
    <span className="flex items-baseline gap-2 text-sm">
      <span className="min-w-0 flex-1">
        <ForTag l={l} />
        <span className="break-words">{l.name}</span>
        {l.spec && <span className="text-xs text-muted-foreground"> {l.spec}</span>}
        {l.isFree && <span className="ml-1 inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-1.5 text-[10px] font-semibold align-middle"><Gift className="h-2.5 w-2.5" />무상</span>}
        {l.source !== "mjsoft" && <span className="ml-1 whitespace-nowrap rounded-full bg-primary/10 text-primary px-1.5 text-[10px] align-middle">{SOURCE_LABEL[l.source]}</span>}
        {l.source === "mjsoft" && l.book && l.book !== "new" && <span className="ml-1 rounded-full bg-muted text-muted-foreground px-1.5 text-[10px] align-middle">{mjBookLabel(l.book)}</span>}
        {edited && <EditedTag />}
        {l.qty != null && <span className="block text-[11px] text-muted-foreground tabular-nums">{l.code ? `${l.code} · ` : ""}{l.qty < 0 ? `−${-l.qty}` : l.qty}{l.unit ?? ""} × {won(l.unitPrice)}</span>}
      </span>
      {/* 빼기 줄(반납·반품·에누리·겹친 거래 취소)은 잔액에서 빠진다 */}
      <span className={cn("tabular-nums font-semibold shrink-0", l.total < 0 && "text-sky-700 dark:text-sky-300")}>
        {l.isFree && l.waived ? <span className="text-xs text-muted-foreground line-through mr-1">{won(l.waived)}</span> : null}
        {l.total < 0 ? `−${won(-l.total)}` : won(l.total)}
      </span>
    </span>
  );
}
