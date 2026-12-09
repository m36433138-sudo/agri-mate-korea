import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { Download, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchField, Segmented, ShowMore } from "@/components/page/PageParts";
import { kstToday } from "@/components/used/usedData";
import { SaleProfitDialog, type ProfitTarget } from "@/components/machines/SaleProfitFields";
import {
  costFormFrom, filterProfits, groupSheetRows, kindOf, MACHINE_KIND_LABEL, monthlyProfit, pct, PERIOD_LABEL, periodRange, profitByClass, profitByKind,
  profitSheetRows, profitTotals, profitView, stockSheetRows, stockTotals, stockView,
  type GroupRow, type MachineKind, type PeriodKey, type ProfitRow, type ProfitView, type StockRow, type StockView,
} from "@/lib/saleProfit";
import { classLabel, manwon } from "@/lib/performanceStats";
import { daysInStock } from "@/lib/usedMachines";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

const won = (n: number | null | undefined) => (n == null ? "-" : Math.round(Number(n)).toLocaleString("ko-KR"));
const PERIODS: PeriodKey[] = ["year", "h1", "h2", "month", "lastMonth", "lastYear", "lastH2"];
const tone = (v: number | null) => (v == null ? "text-amber-700 dark:text-amber-300" : v < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-300");
type Board = "sold" | "stock";

/**
 * 손익·매출: 기간 안의 기계 판매(앱에서 판매 처리한 것 + 앱 이전 판매)를 모아 매출·원가·손익을 본다.
 * 손익 = 판매가 − (매입가 + 부품대금 + 공임 + 운송비 + 기타), 부품·공임에는 재고일 때 적은 수리이력이 저절로 들어간다.
 * 「재고 원가」는 아직 안 판 기계에 지금까지 든 원가와 희망가 대비 예상 손익.
 */
export function SaleProfitBoard({ canEdit }: { canEdit: boolean }) {
  const [board, setBoard] = useState<Board>("sold");
  const [edit, setEdit] = useState<ProfitTarget | null>(null);
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
        <Segmented<Board> label="손익 보기" value={board} onChange={(v) => setBoard(v)} options={[{ value: "sold", label: "판매한 기계" }, { value: "stock", label: "재고 원가" }]} />
      </div>
      {board === "sold" ? <SoldBoard canEdit={canEdit} onEdit={setEdit} /> : <StockBoard canEdit={canEdit} onEdit={setEdit} />}
      <SaleProfitDialog target={edit} onOpenChange={(v) => !v && setEdit(null)} />
    </div>
  );
}

function Tile({ label, value, sub, valueTone }: { label: string; value: string; sub: string; valueTone?: string }) {
  return (
    <div className="rounded-2xl border bg-card px-3 py-2.5 min-w-0">
      <p className="text-xs text-muted-foreground truncate">{label}</p>
      <p className={cn("text-lg sm:text-xl font-extrabold tabular-nums truncate", valueTone)}>{value}</p>
      <p className="text-[11px] text-muted-foreground line-clamp-2">{sub}</p>
    </div>
  );
}

/* ── 판매한 기계 ─────────────────────────────────────────────── */

function SoldBoard({ canEdit, onEdit }: { canEdit: boolean; onEdit: (t: ProfitTarget) => void }) {
  const today = kstToday();
  const [[from, to], setRange] = useState<[string, string]>(() => periodRange("year", today));
  const [kind, setKind] = useState<MachineKind>("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);

  const { data: raw = [], isLoading, error } = useQuery({
    queryKey: ["sale-profits", from, to],
    enabled: !!from && !!to && from <= to,
    queryFn: async () => {
      const { data, error: e } = await supabase.rpc("machine_sale_profits" as never, { p_from: from, p_to: to } as never);
      if (e) throw e;
      return (data ?? []) as unknown as ProfitRow[];
    },
  });
  const all = useMemo(() => raw.map(profitView), [raw]);
  const rows = useMemo(() => filterProfits(all, kind, q), [all, kind, q]);
  const t = profitTotals(rows);
  const months = useMemo(() => monthlyProfit(rows, from, to, today), [rows, from, to, today]);
  const kinds = useMemo(() => profitByKind(rows), [rows]);
  const classes = useMemo(() => profitByClass(rows), [rows]);
  const count = (k: MachineKind) => (k === "all" ? all.length : all.filter((r) => kindOf(r.machine_type) === k).length);

  const openEdit = (r: ProfitView) => onEdit({
    historyId: r.history_id, machineId: r.machine_id, saleDate: r.sale_date, price: r.price,
    label: `${r.manufacturer ?? ""} ${r.model_name ?? ""}${r.buyer_name ? ` → ${r.buyer_name}` : ""}`.trim(),
    initial: costFormFrom(r.has_costs ? r : null, r.purchase_hint), repair: r.repair,
    hint: r.purchase_hint ? { amount: Number(r.purchase_hint), label: "중고 인수가·기계 매입가" } : null,
  });

  const exportXlsx = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(profitSheetRows(rows)), "판매 손익");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(groupSheetRows(months, "달")), "월별");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...groupSheetRows(kinds, "구분"), ...groupSheetRows(classes, "구분")]), "구분·기종별");
    XLSX.writeFile(wb, `기계손익_${MACHINE_KIND_LABEL[kind]}_${from}_${to}.xlsx`);
  };
  const preset = PERIODS.find((k) => { const [a, b] = periodRange(k, today); return a === from && b === to; });
  const avg = t.priced ? t.sales / t.priced : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex items-center gap-1.5">
          <Input type="date" value={from} max={to} onChange={(e) => setRange([e.target.value, to])} className="h-11 w-40" aria-label="시작일" />
          <span className="text-muted-foreground">~</span>
          <Input type="date" value={to} min={from} onChange={(e) => setRange([from, e.target.value])} className="h-11 w-40" aria-label="끝일" />
        </div>
        <Button variant="outline" className="h-11 rounded-xl gap-1.5 ml-auto" onClick={exportXlsx} disabled={!rows.length}><Download className="h-4 w-4" />엑셀</Button>
      </div>
      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
        {PERIODS.map((k) => (
          <button key={k} type="button" aria-pressed={preset === k} onClick={() => setRange(periodRange(k, today))}
            className={cn("shrink-0 h-9 px-3 rounded-full border text-sm", preset === k ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>{PERIOD_LABEL[k]}</button>
        ))}
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <Segmented<MachineKind> label="기계 구분" value={kind} onChange={(v) => setKind(v)}
          options={(["all", "new", "used"] as MachineKind[]).map((k) => ({ value: k, label: `${MACHINE_KIND_LABEL[k]} ${count(k)}` }))} />
        <SearchField value={q} onChange={setQ} placeholder="모델·제조번호·구매자·메모" className="sm:max-w-sm" />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <Tile label="기계 매출" value={isLoading ? "–" : manwon(t.sales)} sub={`${t.count}대 판매${t.noPrice ? ` · 판매가 모름 ${t.noPrice}대 빼고` : ""}${avg ? ` · 대당 ${manwon(avg)}` : ""}`} />
        <Tile label="원가" value={isLoading ? "–" : t.profitCount ? manwon(t.profitCost) : "–"} sub={t.profitCount ? `매입가·판매가 아는 ${t.profitCount}대 (매출 ${manwon(t.profitSales)}) 기준 · 수리·운송 포함` : "매입가를 넣으면 원가가 모여요"} />
        <Tile label="손익" value={isLoading ? "–" : t.profitCount ? manwon(t.profit) : "–"} valueTone={t.profitCount ? tone(t.profit) : undefined}
          sub={t.profitCount ? `이익률 ${pct(t.rate)} · ${t.profitCount}대 기준 (매입가·판매가 아는 판매)` : "매입가와 판매가를 다 아는 판매가 없어요"} />
        <Tile label="손익 못 셈" value={isLoading ? "–" : `${t.unknown}대`} valueTone={t.unknown ? "text-amber-700 dark:text-amber-300" : undefined}
          sub={`매입가 모름 ${t.missing}대 · 판매가 모름 ${t.noPrice}대 · 매입가 추정 ${t.estimated}대${t.imported ? ` · 앱 이전 판매 ${t.imported}대` : ""}`} />
      </div>

      {error ? <p className="text-sm text-destructive">판매 손익을 불러오지 못했어요: {(error as Error).message}</p>
        : isLoading ? <Skeleton className="h-48 rounded-3xl" /> : (
        <>
          <MonthlyChart rows={months} />
          <div className="grid gap-3 lg:grid-cols-2">
            <GroupTable title="중고 · 새 기계" head="구분" rows={kinds} />
            <GroupTable title="기종별" head="기종" rows={classes} />
          </div>
          <SoldTable rows={rows} limit={limit} canEdit={canEdit} onEdit={openEdit} t={t} kind={kind} />
          <ShowMore shown={Math.min(limit, rows.length)} total={rows.length} onMore={() => setLimit((n) => n + 100)} />
        </>
      )}
      <p className="text-xs text-muted-foreground">
        앱에서 판매 처리한 판매와 그 전부터 판매일이 적혀 있던 판매(「앱 이전」)가 모두 모여요. 판매 취소(반납)된 판매와 타사기계는 빠져요.
        부품대금·공임에는 재고일 때 그 기계에 적은 수리이력이 저절로 들어가요. 매입가를 안 넣은 판매는 중고 인수가·기계 매입가로 「추정」해요.
        부가세 신고는 1기(1~6월)·2기(7~12월), 종합소득세는 1년 단위로 골라 엑셀로 받으세요.
      </p>
    </div>
  );
}

/** 달마다 매출 막대 (한 계열이라 범례 없음, 막대에 대면 대수·매출·손익) + 아래 표 */
function MonthlyChart({ rows }: { rows: GroupRow[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...rows.map((r) => r.sales));
  if (!rows.length) return null;
  const peak = rows.findIndex((r) => r.sales === max && max > 0);
  const h = hover != null ? rows[hover] : null;
  return (
    <section className="rounded-3xl border bg-card p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="font-bold text-sm">달마다 기계 매출</h3>
        <span className="text-xs text-muted-foreground">막대에 손가락을 대면 손익도 보여요</span>
      </div>
      {peak >= 0 && <p className="text-xs text-muted-foreground tabular-nums">가장 많이 판 달 <b className="text-foreground font-semibold">{rows[peak].label} {manwon(rows[peak].sales)}</b> ({rows[peak].count}대)</p>}
      <div className="relative">
        <div className="h-36 flex items-end gap-0.5 border-b border-border" role="list" aria-label="달마다 기계 매출">
          {rows.map((r, i) => (
            <button key={r.key} type="button" role="listitem" aria-label={`${r.label} 매출 ${manwon(r.sales)} ${r.count}대`}
              className="flex-1 min-w-0 h-full flex flex-col justify-end items-center group focus:outline-none"
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => setHover(hover === i ? null : i)}>
              <span className={cn("w-full max-w-6 rounded-t bg-primary transition-opacity", hover != null && hover !== i && "opacity-40", r.sales === 0 && "bg-transparent")}
                style={{ height: max ? `${Math.max(r.sales ? 2 : 0, (r.sales / max) * 100)}%` : 0 }} />
            </button>
          ))}
        </div>
        <div className="flex gap-0.5 mt-1">
          {rows.map((r) => <span key={r.key} className="flex-1 min-w-0 text-center text-[10px] text-muted-foreground tabular-nums truncate">{Number(r.key.slice(5, 7))}월</span>)}
        </div>
        {h && (
          <div className="absolute top-0 z-10 rounded-xl border bg-popover text-popover-foreground shadow-md px-3 py-2 text-xs space-y-0.5 pointer-events-none"
            style={{ left: `clamp(0px, calc(${((hover! + 0.5) / rows.length) * 100}% - 80px), calc(100% - 170px))`, width: 170 }}>
            <p className="font-semibold">{h.label}</p>
            <p className="tabular-nums">매출 {manwon(h.sales)} · {h.count}대{h.count - h.priced ? ` (가격 모름 ${h.count - h.priced})` : ""}</p>
            <p className={cn("tabular-nums", h.profitCount ? tone(h.profit) : "text-muted-foreground")}>{h.profitCount ? `손익 ${signedWon(h.profit)} (${pct(h.rate)}) · ${h.profitCount}대 기준` : "손익: 매입가를 아는 판매가 없어요"}</p>
          </div>
        )}
      </div>
      <details className="text-sm">
        <summary className="text-xs text-primary cursor-pointer">표로 보기</summary>
        <table className="w-full mt-2 text-xs sm:text-sm">
          <thead className="text-muted-foreground"><tr><th className="text-left font-medium py-1">달</th><th className="text-right font-medium">대수</th><th className="text-right font-medium">매출</th><th className="text-right font-medium">손익</th><th className="text-right font-medium">이익률</th></tr></thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.key}><td className="py-1">{r.label}</td><td className="text-right tabular-nums">{r.count}</td><td className="text-right tabular-nums">{won(r.sales)}</td>
                <td className={cn("text-right tabular-nums", r.profitCount ? tone(r.profit) : "text-muted-foreground")}>{r.profitCount ? signedWon(r.profit) : "-"}</td><td className="text-right tabular-nums text-muted-foreground">{pct(r.rate)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function GroupTable({ title, head, rows }: { title: string; head: string; rows: GroupRow[] }) {
  if (!rows.length) return null;
  return (
    <section className="rounded-3xl border bg-card p-3 sm:p-4">
      <h3 className="font-bold text-sm mb-2">{title}</h3>
      <table className="w-full text-xs sm:text-sm">
        <thead className="text-muted-foreground"><tr><th className="text-left font-medium py-1">{head}</th><th className="text-right font-medium">대수</th><th className="text-right font-medium">매출</th><th className="text-right font-medium">손익</th><th className="text-right font-medium">이익률</th></tr></thead>
        <tbody className="divide-y">
          {rows.map((g) => (
            <tr key={g.key}>
              <td className="py-1.5 font-medium">{g.label}</td>
              <td className="text-right tabular-nums">{g.count}</td>
              <td className="text-right tabular-nums">{manwon(g.sales)}</td>
              <td className={cn("text-right tabular-nums", g.profitCount ? tone(g.profit) : "text-muted-foreground")}>{g.profitCount ? manwon(g.profit) : "-"}</td>
              <td className="text-right tabular-nums text-muted-foreground">{pct(g.rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function SoldTable({ rows, limit, canEdit, onEdit, t, kind }: { rows: ProfitView[]; limit: number; canEdit: boolean; onEdit: (r: ProfitView) => void; t: ReturnType<typeof profitTotals>; kind: MachineKind }) {
  const editBtn = (r: ProfitView, cls = "") => canEdit && (
    <Button size="icon" variant="ghost" className={cn("h-8 w-8", cls)} aria-label="손익 넣기·고치기" onClick={() => onEdit(r)}><Pencil className="h-4 w-4" /></Button>
  );
  const tag = (r: ProfitView) => (
    <span className="ml-1.5 text-[11px] text-muted-foreground">{kindOf(r.machine_type) === "used" ? "중고" : "새 기계"}{r.source === "imported" ? " · 앱 이전" : ""}</span>
  );
  return (
    <div className="rounded-3xl border border-border/70 bg-card card-shadow overflow-hidden">
      <table className="hidden lg:table w-full text-sm">
        <thead className="bg-muted/50 text-muted-foreground">
          <tr>
            <th className="text-left font-medium px-4 py-2.5">판매일</th><th className="text-left font-medium px-3">기계</th><th className="text-left font-medium px-3">구매자</th>
            <th className="text-right font-medium px-3">판매가</th><th className="text-right font-medium px-3">매입가</th><th className="text-right font-medium px-3">부품</th>
            <th className="text-right font-medium px-3">공임</th><th className="text-right font-medium px-3">운송·기타</th><th className="text-right font-medium px-3">손익</th>
            <th className="text-right font-medium px-3">이익률</th><th className="w-12" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.slice(0, limit).map((r) => (
            <tr key={r.key} className="hover:bg-muted/30">
              <td className="px-4 py-2.5 tabular-nums">{r.sale_date}</td>
              <td className="px-3"><Link to={`/machines/${r.machine_id}`} className="font-semibold hover:text-primary">{r.manufacturer} {r.model_name}</Link>{tag(r)}</td>
              <td className="px-3">{r.buyer_id ? <Link to={`/customers/${r.buyer_id}`} className="hover:text-primary">{r.buyer_name}</Link> : <span className="text-muted-foreground">{r.buyer_name ?? "-"}</span>}</td>
              <td className={cn("px-3 text-right tabular-nums font-semibold", r.price == null && "text-muted-foreground font-normal")}>{r.price == null ? "모름" : won(r.price)}</td>
              <td className={cn("px-3 text-right tabular-nums", r.estimated && "text-muted-foreground")} title={r.estimated ? "매입가를 안 넣어 중고 인수가·기계 매입가로 추정했어요" : undefined}>{won(r.purchase)}{r.estimated ? " ·추정" : ""}</td>
              <td className="px-3 text-right tabular-nums" title={r.repair.count ? `수리이력 ${r.repair.count}건 포함` : undefined}>{r.parts ? won(r.parts) : ""}{r.repair.count ? <span className="text-[10px] text-sky-700 dark:text-sky-300"> 수리</span> : null}</td>
              <td className="px-3 text-right tabular-nums">{r.labor ? won(r.labor) : ""}</td>
              <td className="px-3 text-right tabular-nums">{r.transport + r.other ? won(r.transport + r.other) : ""}</td>
              <td className={cn("px-3 text-right tabular-nums font-bold", r.profit == null ? "text-amber-700 dark:text-amber-300 font-medium" : tone(r.profit))}>{r.profit == null ? (r.price == null ? "판매가 모름" : "매입가 필요") : signedWon(r.profit)}</td>
              <td className="px-3 text-right tabular-nums text-muted-foreground">{pct(r.rate)}</td>
              <td className="px-2">{editBtn(r)}</td>
            </tr>
          ))}
        </tbody>
        {rows.length > 0 && (
          <tfoot className="bg-emerald-500/10 font-bold">
            <tr><td className="px-4 py-2.5">합계</td><td className="px-3">{t.count}대</td><td /><td className="px-3 text-right tabular-nums">{won(t.sales)}</td>
              <td className="px-3 text-right tabular-nums">{won(t.purchase)}</td><td className="px-3 text-right tabular-nums">{won(t.parts)}</td><td className="px-3 text-right tabular-nums">{won(t.labor)}</td>
              <td className="px-3 text-right tabular-nums">{won(t.transport + t.other)}</td><td className="px-3 text-right tabular-nums">{signedWon(t.profit)}</td><td className="px-3 text-right tabular-nums">{pct(t.rate)}</td><td /></tr>
          </tfoot>
        )}
      </table>
      <ul className="lg:hidden divide-y">
        {rows.slice(0, limit).map((r) => (
          <li key={r.key} className="px-4 py-3 space-y-1">
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="text-xs tabular-nums text-muted-foreground shrink-0">{r.sale_date.slice(2)}</span>
              <Link to={`/machines/${r.machine_id}`} className="font-semibold truncate">{r.manufacturer} {r.model_name}</Link>
              <span className="shrink-0">{tag(r)}</span>
              {editBtn(r, "ml-auto shrink-0")}
            </div>
            <p className="text-xs text-muted-foreground truncate">{r.buyer_name ?? "구매자 모름"} · 판매 {r.price == null ? "모름" : won(r.price)} · 매입 {won(r.purchase)}{r.estimated ? "(추정)" : ""}
              {r.parts + r.labor + r.transport + r.other > 0 ? ` · 부품·공임·운송·기타 ${won(r.parts + r.labor + r.transport + r.other)}` : ""}</p>
            <p className={cn("text-sm font-bold tabular-nums", tone(r.profit))}>
              {r.profit == null ? (r.price == null ? "판매가를 몰라 손익을 못 세요" : "매입가를 넣어야 손익이 나와요") : `손익 ${signedWon(r.profit)} (${pct(r.rate)})`}</p>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">이 기간에 판매한 {kind === "all" ? "" : `${MACHINE_KIND_LABEL[kind]} `}기계가 없어요</p>}
    </div>
  );
}

/* ── 재고 원가 ───────────────────────────────────────────────── */

function StockBoard({ canEdit, onEdit }: { canEdit: boolean; onEdit: (t: ProfitTarget) => void }) {
  const today = kstToday();
  const [kind, setKind] = useState<MachineKind>("all");
  const [q, setQ] = useState("");
  const { data: raw = [], isLoading, error } = useQuery({
    queryKey: ["stock-costs"],
    queryFn: async () => {
      const { data, error: e } = await supabase.rpc("machine_stock_costs" as never);
      if (e) throw e;
      return (data ?? []) as unknown as StockRow[];
    },
  });
  const all = useMemo(() => raw.map(stockView), [raw]);
  const rows = useMemo(() => filterProfits(all, kind, q), [all, kind, q]);
  const t = stockTotals(rows);
  const count = (k: MachineKind) => (k === "all" ? all.length : all.filter((r) => kindOf(r.machine_type) === k).length);
  const openEdit = (r: StockView) => onEdit({
    machineId: r.machine_id, stock: true, label: `${r.manufacturer ?? ""} ${r.model_name ?? ""}`.trim(), price: r.asking_price,
    initial: costFormFrom(r.has_costs ? r : null, r.purchase_hint), repair: r.repair,
    hint: r.purchase_hint ? { amount: Number(r.purchase_hint), label: "기계 매입가·중고 인수가" } : null,
  });
  const exportXlsx = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stockSheetRows(rows)), "재고 원가");
    XLSX.writeFile(wb, `재고원가_${MACHINE_KIND_LABEL[kind]}_${today}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <Segmented<MachineKind> label="기계 구분" value={kind} onChange={(v) => setKind(v)}
          options={(["all", "new", "used"] as MachineKind[]).map((k) => ({ value: k, label: `${MACHINE_KIND_LABEL[k]} ${count(k)}` }))} />
        <SearchField value={q} onChange={setQ} placeholder="모델·제조번호·메모" className="sm:max-w-sm" />
        <Button variant="outline" className="h-11 rounded-xl gap-1.5 sm:ml-auto" onClick={exportXlsx} disabled={!rows.length}><Download className="h-4 w-4" />엑셀</Button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <Tile label="재고" value={isLoading ? "–" : `${t.count}대`} sub="아직 안 판 기계 (새 기계·중고)" />
        <Tile label="지금까지 든 원가" value={isLoading ? "–" : manwon(t.cost)} sub={`수리이력 ${manwon(t.repairs)} 포함${t.missing ? ` · 매입가 모름 ${t.missing}대 빼고` : ""}`} />
        <Tile label="판매 희망가 합계" value={isLoading ? "–" : manwon(t.asking)} sub={t.askingCount ? `희망가 넣은 ${t.askingCount}대` : "희망가를 넣은 기계가 없어요"} />
        <Tile label="예상 손익" value={isLoading ? "–" : t.expectedCount ? manwon(t.expected) : "–"} valueTone={t.expectedCount ? tone(t.expected) : undefined}
          sub={t.expectedCount ? `희망가대로 팔면 · ${t.expectedCount}대 기준` : "매입가와 희망가가 다 있는 기계가 없어요"} />
      </div>
      {error ? <p className="text-sm text-destructive">재고 원가를 불러오지 못했어요: {(error as Error).message}</p>
        : isLoading ? <Skeleton className="h-48 rounded-3xl" /> : (
        <div className="rounded-3xl border border-border/70 bg-card card-shadow overflow-hidden">
          <table className="hidden lg:table w-full text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="text-left font-medium px-4 py-2.5">기계</th><th className="text-left font-medium px-3">입고</th>
                <th className="text-right font-medium px-3">매입가</th><th className="text-right font-medium px-3">부품</th><th className="text-right font-medium px-3">공임</th>
                <th className="text-right font-medium px-3">운송·기타</th><th className="text-right font-medium px-3">원가 합계</th><th className="text-right font-medium px-3">희망가</th>
                <th className="text-right font-medium px-3">예상 손익</th><th className="w-12" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => {
                const days = daysInStock(r.entry_date, null, today);
                return (
                  <tr key={r.machine_id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5"><Link to={`/machines/${r.machine_id}`} className="font-semibold hover:text-primary">{r.manufacturer} {r.model_name}</Link>
                      <span className="ml-1.5 text-[11px] text-muted-foreground">{kindOf(r.machine_type) === "used" ? "중고" : "새 기계"} · {classLabel(r.classification)}</span></td>
                    <td className="px-3 tabular-nums text-muted-foreground">{r.entry_date ?? "-"}{days != null ? ` (${days}일)` : ""}</td>
                    <td className={cn("px-3 text-right tabular-nums", r.estimated && "text-muted-foreground", r.purchase == null && "text-amber-700 dark:text-amber-300")}>{r.purchase == null ? "모름" : won(r.purchase)}</td>
                    <td className="px-3 text-right tabular-nums">{r.parts ? won(r.parts) : ""}{r.repair.count ? <span className="text-[10px] text-sky-700 dark:text-sky-300"> 수리 {r.repair.count}</span> : null}</td>
                    <td className="px-3 text-right tabular-nums">{r.labor ? won(r.labor) : ""}</td>
                    <td className="px-3 text-right tabular-nums">{r.transport + r.other ? won(r.transport + r.other) : ""}</td>
                    <td className={cn("px-3 text-right tabular-nums font-semibold", r.purchase == null && "text-muted-foreground font-normal")}>{r.purchase == null && !r.cost ? "-" : won(r.cost)}{r.purchase == null && r.cost ? <span className="block text-[10px]">매입가 빼고</span> : null}</td>
                    <td className="px-3 text-right tabular-nums">{r.asking_price ? won(r.asking_price) : <span className="text-muted-foreground">-</span>}</td>
                    <td className={cn("px-3 text-right tabular-nums font-bold", r.expected == null ? "text-muted-foreground font-normal" : tone(r.expected))}>{r.expected == null ? "-" : signedWon(r.expected)}</td>
                    <td className="px-2">{canEdit && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="원가 넣기·고치기" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></Button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ul className="lg:hidden divide-y">
            {rows.map((r) => (
              <li key={r.machine_id} className="px-4 py-3 space-y-1">
                <div className="flex items-baseline gap-2 min-w-0">
                  <Link to={`/machines/${r.machine_id}`} className="font-semibold truncate">{r.manufacturer} {r.model_name}</Link>
                  <span className="text-[11px] text-muted-foreground shrink-0">{kindOf(r.machine_type) === "used" ? "중고" : "새 기계"}</span>
                  {canEdit && <Button size="icon" variant="ghost" className="h-8 w-8 ml-auto shrink-0" aria-label="원가 넣기·고치기" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></Button>}
                </div>
                <p className="text-xs text-muted-foreground truncate">입고 {r.entry_date ?? "-"} · 매입 {r.purchase == null ? "모름" : won(r.purchase)}
                  {r.parts + r.labor + r.transport + r.other > 0 ? ` · 수리·운송 등 ${won(r.parts + r.labor + r.transport + r.other)}` : ""}</p>
                <p className="text-sm tabular-nums"><span className="font-semibold">{r.purchase == null ? (r.cost ? `원가 ${won(r.cost)}원 (매입가 빼고)` : "매입가를 넣어 주세요") : `원가 ${won(r.cost)}원`}</span>
                  {r.expected != null && <span className={cn("ml-2 font-bold", tone(r.expected))}>희망가대로면 {signedWon(r.expected)}</span>}</p>
              </li>
            ))}
          </ul>
          {rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">재고 기계가 없어요</p>}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        원가 = 매입가 + 재고일 때 적은 수리이력(부품·공임) + 넣어 둔 운송비·기타. 연필을 눌러 매입가·운송비를 넣어 두면 판매 처리할 때 그 판매의 손익으로 넘어가요.
      </p>
    </div>
  );
}
