import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FileSpreadsheet, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/page/PageParts";
import { Note, Section, Tile, Warn } from "@/components/accounting/AccParts";
import { fetchInventoryLedger } from "@/components/accounting/stockLedgerData";
import { BookBar, BookTable, Money, money, printBook, useBookPick, type BookCol } from "@/components/ledger/frame";
import {
  basisLabel, combineBranches, filterLedger, isNoBasis, kindLabel, ledgerSheetRows, ledgerTotals, LEDGER_SORTS, LEDGER_VIEWS,
  moveSheetRows, sortLedger, startNotice, totalsSheetRows,
  type LedgerSort, type LedgerView, type StockLedgerRow, type StockMove, type StockStatus,
} from "@/lib/stockLedger";
import { avgCostOf, avgCostText, basisShort, pickBranchOf, STOCK_BRANCHES, STOCK_BRANCH_LABEL, stockBranchOf, stockNotes, stockSub, type StockBranch } from "@/lib/stockView";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const qty = (n: number) => n.toLocaleString("ko-KR");
const signed = (n: number) => (n > 0 ? `+${qty(n)}` : n < 0 ? `−${qty(-n)}` : "0");
const signedWon = (n: number) => (n > 0 ? `+${won(n)}` : n < 0 ? `−${won(-n)}` : won(0));

type Branch = StockBranch;
const BRANCH_LABEL = STOCK_BRANCH_LABEL;
/** 엑셀은 누를 때 받아 온다. 시트는 예전과 같은 칸(stockLedger.ts) */
async function saveSheets(file: string, sheets: [string, Record<string, string | number>[]][]) {
  const XLSX = await import("xlsx"), wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), name);
  XLSX.writeFile(wb, file);
}
const rowId = (r: StockLedgerRow) => `${r.branch}:${r.part_code}`;

/**
 * 세무·마감 「재고 수불부」: 부품번호마다 기초 → 매입 → 출고 → 이동 → 조정 → 기말을 이동평균단가 금액으로.
 * 조회 줄·표·인쇄는 회계 장부와 같은 틀(ledger/frame)이고, 부품을 누르면 그 기간에 들고 난 줄(언제·누가·왜·몇 개·얼마)을 본다.
 */
export function StockLedgerBoard() {
  const pick = useBookPick();
  const { from, to } = pick, branch = stockBranchOf(pick.branch);
  const [view, setView] = useState<LedgerView>("moved");
  const [sort, setSort] = useState<LedgerSort>("out");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<StockLedgerRow | null>(null);

  const status = useQuery({
    queryKey: ["stock-ledger-status"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("inventory_moves_status");
      if (error) throw new Error(error.message);
      return data as unknown as StockStatus;
    },
  });
  const ledger = useQuery({
    queryKey: ["stock-ledger", from, to, branch],
    queryFn: () => fetchInventoryLedger(from, to, branch === "all" ? null : branch),
  });

  const branchRows = useMemo(() => ledger.data ?? [], [ledger.data]);
  const rows = useMemo(() => (branch === "all" ? combineBranches(branchRows) : branchRows), [branch, branchRows]);
  const t = useMemo(() => ledgerTotals(rows), [rows]);
  const shown = useMemo(() => sortLedger(filterLedger(rows, q, view), sort), [rows, q, view, sort]);
  const st = useMemo(() => ledgerTotals(shown), [shown]);
  const notice = startNotice(status.data?.started_on, from, to);
  const viewCount = (v: LedgerView) => filterLedger(rows, "", v).length;
  const ready = !ledger.isLoading && !ledger.error;

  const cols = useMemo<BookCol<StockLedgerRow>[]>(() => {
    const n = (key: keyof StockLedgerRow & string, head: string, foot: number, group = "수량"): BookCol<StockLedgerRow> => ({ key, head, group, num: true, width: "3.75rem", value: (r) => r[key] as number, foot });
    return [
      { key: "code", head: "부품번호", width: "8rem", value: (r) => r.part_code, cell: (r) => <span className="font-semibold tabular-nums" title={r.part_code}>{r.part_code}</span>, card: "hide" },
      { key: "name", head: "부품명", grow: true, value: (r) => `${r.part_name || "이름 없음"}${branch === "all" ? "" : ` · ${r.branch}`}` },
      n("open_qty", "기초", st.open_qty), n("in_qty", "매입", st.in_qty), n("out_qty", "출고", st.out_qty),
      ...(t.mach_qty !== 0 ? [n("mach_qty", "재고 기계", st.mach_qty)] : []),
      ...(branch !== "all" ? [n("move_qty", "이동", st.move_qty)] : []),
      n("adj_qty", "조정", st.adj_qty),
      { ...n("close_qty", "기말", st.close_qty), cell: (r) => <Money v={r.close_qty} tone="minus" className="font-semibold" /> },
      { key: "out_amt", head: "출고", group: "금액", num: true, width: "5.75rem", value: (r) => r.out_amt, foot: st.out_amt },
      { key: "close_amt", head: "기말", group: "금액", num: true, width: "6.5rem", value: (r) => r.close_amt, foot: st.close_amt, cell: (r) => <Money v={r.close_amt} className="font-semibold" /> },
      { key: "avg", head: "평균 단가", num: true, width: "5.25rem", value: (r) => avgCostOf(r), cell: (r) => (avgCostOf(r) == null ? <span className="text-xs text-muted-foreground">{avgCostText(r)}</span> : <Money v={r.avg_cost} />) },
      { key: "basis", head: "기준", width: "3.75rem", value: (r) => (r.avg_cost && r.close_qty !== 0 ? basisLabel(r.basis) : avgCostText(r)),
        cell: (r) => (r.avg_cost && r.close_qty !== 0 ? <span title={basisLabel(r.basis)} className={cn("text-xs", isNoBasis(r) ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>{basisShort(r.basis)}</span> : null) },
    ];
  }, [branch, st, t.mach_qty]);

  const excel = () => saveSheets(`재고수불부_${BRANCH_LABEL[branch]}_${from}_${to}.xlsx`, [
    ["요약", totalsSheetRows(t, from, to, BRANCH_LABEL[branch])],
    ["수불부", ledgerSheetRows(sortLedger(rows, "code"))],
    ...(branch === "all" ? [["지점별", ledgerSheetRows(sortLedger(branchRows, "code"))] as [string, Record<string, string | number>[]]] : []),
  ]);
  // 종이에서는 금액 열이 넓게(30mm) 잡히므로 수량 열은 글로 바꿔 좁게 찍는다 (부품명 자리를 남기려고)
  const paperCols = (): BookCol<StockLedgerRow>[] => cols.map((c) => (c.group === "수량" ? { ...c, num: false, align: "right" as const, cell: undefined, value: (r: StockLedgerRow) => money(c.value(r) as number), foot: typeof c.foot === "number" ? money(c.foot) : c.foot }
    : c.key === "code" ? { ...c, width: "10.5rem" } : c.key === "basis" ? { ...c, head: "단가 기준", width: "7.5rem" } : c));
  const print = () => printBook({
    title: "재고 수불부", period: pick.periodText, sub: stockSub(branch, view, q), cols: paperCols(), rows: shown, footLabel: `합계 (${shown.length.toLocaleString("ko-KR")}품목)`, landscape: true,
    notes: stockNotes(st, { notice, mismatch: status.data?.mismatch_count, shown: shown.length, all: rows.length }),
  });

  return (
    <div className="space-y-4">
      <BookBar pick={pick} company={false} branch={false} search={{ value: q, onChange: setQ, placeholder: "부품번호·이름" }} onExcel={ready ? excel : undefined} onPrint={ready ? print : undefined}>
        <Segmented<Branch> label="지점" value={branch} onChange={(v) => pick.set({ branch: pickBranchOf(v) })} className="md:h-9 md:rounded-[8px] md:[&>button]:h-7"
          options={STOCK_BRANCHES.map((b) => ({ value: b, label: BRANCH_LABEL[b] }))} />
      </BookBar>
      {notice && <Note>{notice}</Note>}
      {!!status.data?.mismatch_count && (
        <Warn>기록과 지금 재고 수량이 다른 칸이 {status.data.mismatch_count}개 있어요. 앱을 거치지 않고 재고가 바뀐 경우예요. 관리자에게 알려 주세요.</Warn>
      )}

      {ready && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Tile label="기초 재고" value={won(t.open_amt)} sub={`${qty(t.open_qty)}개`} />
            <Tile label="매입" value={won(t.in_amt)} sub={`입고 − 매입 반품 · ${qty(t.in_qty)}개`} />
            <Tile label="출고 (매출원가)" value={won(t.out_amt)} sub={`판매·수리·거래 입력 · ${qty(t.out_qty)}개`} />
            <Tile label="기말 재고" value={won(t.close_amt)} sub={`${qty(t.close_qty)}개 · ${t.parts.toLocaleString("ko-KR")}품목`} />
          </div>
          <Section title="기간 안 흐름">
            <FlowRow label="기초 재고" q={qty(t.open_qty)} a={won(t.open_amt)} />
            <FlowRow label="+ 매입" q={qty(t.in_qty)} a={won(t.in_amt)} />
            <FlowRow label="− 출고" q={qty(t.out_qty)} a={won(t.out_amt)} />
            {t.mach_qty !== 0 && <FlowRow label="− 재고 기계 수리" q={qty(t.mach_qty)} a={won(t.mach_amt)} />}
            {branch !== "all" && <FlowRow label="± 창고 이동" q={signed(t.move_qty)} a={signedWon(t.move_amt)} />}
            <FlowRow label="± 조정" q={signed(t.adj_qty)} a={signedWon(t.adj_amt)} />
            {t.reval_amt !== 0 && <FlowRow label="± 단가 보정" a={signedWon(t.reval_amt)} />}
            <FlowRow label="기말 재고" q={qty(t.close_qty)} a={won(t.close_amt)} strong />
            <Note>출고는 부품 판매·수리·보험수리 부품·거래 입력(반품은 빼고), 조정은 재고 직접 수정·실사·새 부품 등록·삭제예요.</Note>
            <Note>금액은 이동평균단가예요. 입고하면 그 매입가로 평균을 다시 내고, 판매·수리·조정은 그때 평균단가로 매겨요. 매입가가 없는 부품은 얀마 공급가로 시작해요.</Note>
            {t.mach_qty !== 0 && <Note>재고 기계를 고치는 데 쓴 부품은 팔린 게 아니라 그 기계의 원가라서 출고(매출원가)와 따로 셌어요.</Note>}
            {t.noCost > 0 && (
              <Warn>매입가도 공급가도 없어 0원으로 잡힌 부품이 {t.noCost}개 있어요. 다음에 매입가를 적어 입고하면 그때부터 금액이 잡혀요.</Warn>
            )}
            {t.noBasis > 0 && (
              <Warn>매입가가 공급가인지 부가세 포함인지 모르는 부품이 {t.noBasis.toLocaleString("ko-KR")}개({won(t.noBasisAmt)}) 있어요. 금액은 적힌 매입가 그대로 셌어요. 새로 입고하면 그때부터 기준이 붙어요. 결산 재고로 쓰기 전에 세무사와 확인해 주세요.</Warn>
            )}
            {t.negative > 0 && <Warn>재고가 마이너스인 부품이 {t.negative}개 있어요. 부품관리에서 실제 수량으로 맞춰 주세요.</Warn>}
          </Section>
        </>
      )}

      <section className="min-w-0 space-y-2" aria-label="부품별">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="font-bold">부품별</h2>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            순서
            <select value={sort} onChange={(e) => setSort(e.target.value as LedgerSort)} className="h-9 rounded-lg border bg-card px-2 text-sm text-foreground">
              {LEDGER_SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <Link to="/parts" className="ml-auto text-xs text-primary underline-offset-2 hover:underline">부품관리</Link>
        </div>
        <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
          {LEDGER_VIEWS.map((v) => (
            <button key={v.value} type="button" aria-pressed={view === v.value} onClick={() => setView(v.value)}
              className={cn("shrink-0 h-9 px-3 rounded-full border text-sm", view === v.value ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
              {v.label} {ready ? viewCount(v.value).toLocaleString("ko-KR") : ""}
            </button>
          ))}
        </div>
        <p className="hidden text-xs text-muted-foreground md:block">「기준」은 평균 단가가 공급가(부가세 뺀 값)인지, 부가세 포함인지예요. 「모름」은 예전 매입가나 손으로 고친 값이라 알 수 없는 것, 「섞임」은 두 지점이 다른 것이에요.</p>
        <BookTable<StockLedgerRow> key={`${from}|${to}|${branch}|${view}|${sort}|${q}`} label="재고 수불부" cols={cols} rows={ledger.isLoading ? undefined : shown} rowKey={rowId}
          loading={ledger.isLoading} fetching={ledger.isFetching} error={ledger.error ? new Error(`재고 수불부를 불러오지 못했어요: ${(ledger.error as Error).message}`) : null} onRetry={() => void ledger.refetch()}
          empty="맞는 부품이 없어요" onOpen={setOpen} current={open ? rowId(open) : null} footLabel={`합계 (${shown.length.toLocaleString("ko-KR")}품목)`}
          renderCard={(r) => (
            <>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold tabular-nums truncate">{r.part_code}</span>
                <span className="block text-xs text-muted-foreground truncate">
                  {r.part_name || "이름 없음"}{branch === "all" ? "" : ` · ${r.branch}`}
                </span>
                <span className="block text-xs text-muted-foreground tabular-nums">
                  기초 {qty(r.open_qty)}
                  {r.in_qty !== 0 && <> · 매입 {signed(r.in_qty)}</>}
                  {r.out_qty !== 0 && <> · 출고 {signed(-r.out_qty)}</>}
                  {r.mach_qty !== 0 && <> · 재고 기계 {signed(-r.mach_qty)}</>}
                  {r.move_qty !== 0 && <> · 이동 {signed(r.move_qty)}</>}
                  {r.adj_qty !== 0 && <> · 조정 {signed(r.adj_qty)}</>}
                  {" → "}기말 <b className={cn("font-semibold", r.close_qty < 0 ? "text-destructive" : "text-foreground")}>{qty(r.close_qty)}</b>
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-bold tabular-nums">{won(r.close_amt)}</span>
                <span className="block text-[11px] text-muted-foreground tabular-nums">
                  {r.avg_cost == null || r.avg_cost === 0 ? (r.close_qty !== 0 ? "단가 모름" : "") : `평균 ${won(r.avg_cost)}`}
                </span>
                {!!r.avg_cost && r.close_qty !== 0 && (
                  <span className={cn("block text-[11px]", isNoBasis(r) ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>{basisLabel(r.basis)}</span>
                )}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </>
          )} />
      </section>
      <PartMovesDialog row={open} from={from} to={to} period={pick.periodText} branch={branch} onOpenChange={(v) => !v && setOpen(null)} />
    </div>
  );
}

function FlowRow({ label, q, a, strong }: { label: string; q?: string; a: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-2 py-1", strong && "border-t pt-2")}>
      <span className={cn("text-sm", strong ? "font-bold" : "text-muted-foreground")}>{label}</span>
      <span className="text-right tabular-nums">
        <span className={cn(strong ? "font-extrabold" : "font-semibold")}>{a}</span>
        {q != null && <span className="block text-[11px] text-muted-foreground">{q}개</span>}
      </span>
    </div>
  );
}

/** 한 부품이 기간 안에 들고 난 줄 */
function PartMovesDialog({ row, from, to, period, branch, onOpenChange }: {
  row: StockLedgerRow | null; from: string; to: string; period: string; branch: Branch; onOpenChange: (v: boolean) => void;
}) {
  const code = row?.part_code ?? "";
  const { data = [], isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["stock-part-moves", code, from, to],
    enabled: !!code,
    queryFn: async () => {
      const { data: d, error: e } = await supabase.rpc("inventory_part_moves", { p_code: code, p_from: from, p_to: to });
      if (e) throw new Error(e.message);
      return (d ?? []) as unknown as StockMove[];
    },
  });
  const moves = useMemo(
    () => data.filter((m) => (branch === "all" || m.branch === branch) && (m.op !== "opening" || m.move_date >= from)).reverse(),
    [data, branch, from],
  );
  const why = (m: StockMove) => [m.reason && m.reason !== kindLabel(m.kind, m.op) ? m.reason : null, m.actor_name].filter(Boolean).join(" · ");
  const cols: BookCol<StockMove>[] = [
    { key: "d", head: "날짜", width: "5.75rem", value: (m) => m.move_date },
    { key: "kind", head: "종류", width: "7rem", value: (m) => kindLabel(m.kind, m.op), cell: (m) => <span className="font-medium">{kindLabel(m.kind, m.op)}</span> },
    { key: "branch", head: "지점", width: "3.5rem", value: (m) => m.branch },
    { key: "why", head: "까닭 · 한 사람", grow: true, value: why },
    { key: "qty", head: "수량", num: true, width: "4.5rem", value: (m) => m.qty, cell: (m) => <span className={cn("font-semibold", m.qty < 0 ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300")}>{signed(m.qty)}</span> },
    { key: "amt", head: "금액", num: true, width: "6.5rem", value: (m) => m.amount, cell: (m) => <Money v={m.amount} tone="minus" /> },
    { key: "after", head: "남은 수량", num: true, width: "5rem", value: (m) => m.qty_after, cell: (m) => <span className="tabular-nums">{qty(m.qty_after)}</span> },
  ];
  const exportXlsx = () => saveSheets(`재고수불_${code}_${from}_${to}.xlsx`, [["수불", moveSheetRows([...moves].reverse())]]);
  const print = () => printBook({ title: "부품 수불 내역", period, sub: `${code} ${row?.part_name ?? ""} · 지점 ${BRANCH_LABEL[branch]}`, cols, rows: moves,
    notes: row ? [`기초 ${qty(row.open_qty)}개 ${won(row.open_amt)} → 기말 ${qty(row.close_qty)}개 ${won(row.close_amt)} · 출고 ${won(row.out_amt)}`] : [] });
  return (
    <Dialog open={!!row} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-3xl max-h-[88vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader className="text-left">
          <DialogTitle className="tabular-nums">{code}</DialogTitle>
          <DialogDescription>
            {row?.part_name ?? ""} · {BRANCH_LABEL[branch]} · {from} ~ {to}
          </DialogDescription>
        </DialogHeader>
        {row && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <Mini label="기초" v={`${qty(row.open_qty)}개`} sub={won(row.open_amt)} />
            <Mini label="들고 남" v={signed(row.close_qty - row.open_qty)} sub={`출고 ${won(row.out_amt)}`} />
            <Mini label="기말" v={`${qty(row.close_qty)}개`} sub={won(row.close_amt)} />
          </div>
        )}
        <BookTable<StockMove> label="부품 수불 내역" cols={cols} rows={isLoading ? undefined : moves} rowKey={(m) => String(m.id)} loading={isLoading} fetching={isFetching}
          error={(error as Error | null) ?? null} onRetry={() => void refetch()} empty="이 기간에 들고 난 기록이 없어요" maxHeight="46vh"
          renderCard={(m) => (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-sm">
                  <span className="font-medium">{kindLabel(m.kind, m.op)}</span>
                  <span className="text-xs text-muted-foreground"> · {m.move_date.slice(5).replace("-", ".")} · {m.branch}</span>
                </span>
                <span className="block text-xs text-muted-foreground truncate">{why(m) || "\u00a0"}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className={cn("block font-semibold", m.qty < 0 ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300")}>{signed(m.qty)}</span>
                <span className="block text-[11px] text-muted-foreground">{signedWon(m.amount)} · 남은 {qty(m.qty_after)}</span>
              </span>
            </>
          )} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-11 flex-1 rounded-xl gap-1.5 md:h-9 md:flex-none md:rounded-[8px] md:text-[13px]" onClick={() => void exportXlsx()} disabled={!moves.length}><FileSpreadsheet className="h-4 w-4" />이 부품 엑셀</Button>
          <Button variant="outline" className="h-11 flex-1 rounded-xl gap-1.5 md:h-9 md:flex-none md:rounded-[8px] md:text-[13px]" onClick={print} disabled={!moves.length}><Printer className="h-4 w-4" />이 부품 인쇄</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Mini({ label, v, sub }: { label: string; v: string; sub: string }) {
  return (
    <div className="rounded-xl bg-muted/50 px-2 py-2 min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="font-bold tabular-nums truncate">{v}</p>
      <p className="text-[11px] text-muted-foreground tabular-nums truncate">{sub}</p>
    </div>
  );
}
