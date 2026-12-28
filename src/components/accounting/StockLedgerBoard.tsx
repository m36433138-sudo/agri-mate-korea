import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchField, Segmented, ShowMore } from "@/components/page/PageParts";
import { Note, Section, Tile, Warn } from "@/components/accounting/AccParts";
import { fetchInventoryLedger } from "@/components/accounting/stockLedgerData";
import { kstToday } from "@/components/used/usedData";
import {
  basisLabel, combineBranches, filterLedger, isNoBasis, kindLabel, ledgerRange, ledgerSheetRows, ledgerTotals, LEDGER_SORTS, LEDGER_VIEWS,
  moveSheetRows, sortLedger, startNotice, totalsSheetRows,
  type LedgerSort, type LedgerView, type StockLedgerRow, type StockMove, type StockStatus,
} from "@/lib/stockLedger";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const qty = (n: number) => n.toLocaleString("ko-KR");
const signed = (n: number) => (n > 0 ? `+${qty(n)}` : n < 0 ? `−${qty(-n)}` : "0");
const signedWon = (n: number) => (n > 0 ? `+${won(n)}` : n < 0 ? `−${won(-n)}` : won(0));

type Branch = "all" | "장흥" | "강진";
const BRANCH_LABEL: Record<Branch, string> = { all: "전체", 장흥: "장흥", 강진: "강진" };

/**
 * 세무·마감 「재고 수불부」: 부품번호마다 기초 → 매입 → 출고 → 이동 → 조정 → 기말을 이동평균단가 금액으로.
 * 부품을 누르면 그 기간에 들고 난 줄(언제·누가·왜·몇 개·얼마)을 본다.
 */
export function StockLedgerBoard() {
  const today = kstToday();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState<number | null>(Number(today.slice(5, 7)));
  const [branch, setBranch] = useState<Branch>("all");
  const [view, setView] = useState<LedgerView>("moved");
  const [sort, setSort] = useState<LedgerSort>("out");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const [open, setOpen] = useState<StockLedgerRow | null>(null);
  const [from, to] = ledgerRange(year, month);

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
  const notice = startNotice(status.data?.started_on, from, to);
  const viewCount = (v: LedgerView) => filterLedger(rows, "", v).length;

  const exportXlsx = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(totalsSheetRows(t, from, to, BRANCH_LABEL[branch])), "요약");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ledgerSheetRows(sortLedger(rows, "code"))), "수불부");
    if (branch === "all") XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ledgerSheetRows(sortLedger(branchRows, "code"))), "지점별");
    XLSX.writeFile(wb, `재고수불부_${BRANCH_LABEL[branch]}_${from}_${to}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center h-11 rounded-xl border bg-card">
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="지난해" onClick={() => setYear((y) => y - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="px-1 font-bold tabular-nums">{year}년</span>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="다음 해" onClick={() => setYear((y) => y + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <Segmented<Branch> label="지점" value={branch} onChange={(v) => { setBranch(v); setLimit(100); }}
          options={(["all", "장흥", "강진"] as Branch[]).map((b) => ({ value: b, label: BRANCH_LABEL[b] }))} />
        <Button variant="outline" className="h-11 rounded-xl gap-1.5 ml-auto" onClick={exportXlsx} disabled={ledger.isLoading || !!ledger.error}><Download className="h-4 w-4" />엑셀</Button>
      </div>
      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
        {[null, ...Array.from({ length: 12 }, (_, i) => i + 1)].map((m) => (
          <button key={m ?? "year"} type="button" aria-pressed={month === m} onClick={() => { setMonth(m); setLimit(100); }}
            className={cn("shrink-0 h-9 px-3 rounded-full border text-sm", month === m ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
            {m == null ? "한 해" : `${m}월`}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">{from} ~ {to}</p>
      {notice && <Note>{notice}</Note>}
      {!!status.data?.mismatch_count && (
        <Warn>기록과 지금 재고 수량이 다른 칸이 {status.data.mismatch_count}개 있어요. 앱을 거치지 않고 재고가 바뀐 경우예요. 관리자에게 알려 주세요.</Warn>
      )}

      {ledger.error ? <p className="text-sm text-destructive">재고 수불부를 불러오지 못했어요: {(ledger.error as Error).message}</p>
        : ledger.isLoading ? <Skeleton className="h-64 rounded-3xl" /> : (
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

          <Section title="부품별" action={<Link to="/parts" className="text-xs text-primary underline-offset-2 hover:underline">부품관리</Link>}>
            <SearchField value={q} onChange={(v) => { setQ(v); setLimit(100); }} placeholder="부품번호·이름" />
            <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
              {LEDGER_VIEWS.map((v) => (
                <button key={v.value} type="button" aria-pressed={view === v.value} onClick={() => { setView(v.value); setLimit(100); }}
                  className={cn("shrink-0 h-9 px-3 rounded-full border text-sm", view === v.value ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
                  {v.label} {viewCount(v.value).toLocaleString("ko-KR")}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              순서
              <select value={sort} onChange={(e) => setSort(e.target.value as LedgerSort)} className="h-9 rounded-lg border bg-card px-2 text-sm text-foreground">
                {LEDGER_SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
            <div className="divide-y rounded-2xl border">
              {shown.slice(0, limit).map((r) => (
                <button key={`${r.branch}:${r.part_code}`} type="button" onClick={() => setOpen(r)}
                  className="w-full text-left px-3 py-2.5 hover:bg-muted/50 flex items-start gap-2">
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
                  <ChevronRight className="h-4 w-4 shrink-0 mt-1 text-muted-foreground" />
                </button>
              ))}
              {!shown.length && <p className="px-3 py-6 text-center text-sm text-muted-foreground">맞는 부품이 없어요</p>}
            </div>
            <ShowMore shown={Math.min(limit, shown.length)} total={shown.length} onMore={() => setLimit((l) => l + 100)} />
          </Section>
        </>
      )}
      <PartMovesDialog row={open} from={from} to={to} branch={branch} onOpenChange={(v) => !v && setOpen(null)} />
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
function PartMovesDialog({ row, from, to, branch, onOpenChange }: {
  row: StockLedgerRow | null; from: string; to: string; branch: Branch; onOpenChange: (v: boolean) => void;
}) {
  const code = row?.part_code ?? "";
  const { data = [], isLoading, error } = useQuery({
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
  const exportXlsx = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(moveSheetRows([...moves].reverse())), "수불");
    XLSX.writeFile(wb, `재고수불_${code}_${from}_${to}.xlsx`);
  };
  return (
    <Dialog open={!!row} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[88vh] overflow-y-auto overflow-x-hidden">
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
        {error ? <p className="text-sm text-destructive">{(error as Error).message}</p>
          : isLoading ? <Skeleton className="h-40 rounded-2xl" /> : (
          <div className="divide-y rounded-2xl border">
            {moves.map((m) => (
              <div key={m.id} className="px-3 py-2 flex items-start gap-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">
                    <span className="font-medium">{kindLabel(m.kind, m.op)}</span>
                    <span className="text-xs text-muted-foreground"> · {m.move_date.slice(5).replace("-", ".")} · {m.branch}</span>
                  </span>
                  <span className="block text-xs text-muted-foreground truncate">
                    {[m.reason && m.reason !== kindLabel(m.kind, m.op) ? m.reason : null, m.actor_name].filter(Boolean).join(" · ") || "\u00a0"}
                  </span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <span className={cn("block font-semibold", m.qty < 0 ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300")}>{signed(m.qty)}</span>
                  <span className="block text-[11px] text-muted-foreground">{signedWon(m.amount)} · 남은 {qty(m.qty_after)}</span>
                </span>
              </div>
            ))}
            {!moves.length && <p className="px-3 py-6 text-center text-sm text-muted-foreground">이 기간에 들고 난 기록이 없어요</p>}
          </div>
        )}
        <Button variant="outline" className="h-11 rounded-xl gap-1.5" onClick={exportXlsx} disabled={!moves.length}><Download className="h-4 w-4" />이 부품 엑셀</Button>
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
