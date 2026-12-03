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
  costFormFrom, filterProfits, kindOf, MACHINE_KIND_LABEL, pct, PERIOD_LABEL, periodRange, profitSheetRows, profitTotals, profitView,
  type MachineKind, type PeriodKey, type ProfitRow, type ProfitView,
} from "@/lib/saleProfit";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

const won = (n: number | null | undefined) => (n == null ? "-" : Math.round(Number(n)).toLocaleString("ko-KR"));
const PERIODS: PeriodKey[] = ["year", "h1", "h2", "month", "lastMonth", "lastYear", "lastH2"];

/**
 * 판매 손익 (세금 관리용): 기간 안의 판매마다 판매가 − (매입가 + 부품대금 + 공임 + 기타) = 남는 돈.
 * 부가세 1기(1~6월)·2기(7~12월)와 해 단위로 모아 보고 엑셀로 받는다. 매입가를 안 넣은 판매는 추정(회색)으로 보인다.
 */
export function SaleProfitBoard({ canEdit }: { canEdit: boolean }) {
  const today = kstToday();
  const [[from, to], setRange] = useState<[string, string]>(() => periodRange("year", today));
  const [kind, setKind] = useState<MachineKind>("used");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const [edit, setEdit] = useState<ProfitTarget | null>(null);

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
  const count = (k: MachineKind) => (k === "all" ? all.length : all.filter((r) => kindOf(r.machine_type) === k).length);
  const noCosts = rows.filter((r) => !r.has_costs).length;

  const openEdit = (r: ProfitView) => setEdit({
    historyId: r.history_id, label: `${r.manufacturer ?? ""} ${r.model_name ?? ""}${r.buyer_name ? ` → ${r.buyer_name}` : ""}`.trim(),
    saleDate: r.sale_date, price: Number(r.sale_price) || 0,
    initial: costFormFrom(r.has_costs ? r : null, r.purchase_hint),
    hint: r.purchase_hint ? { amount: Number(r.purchase_hint), label: "중고 인수가·기계 매입가" } : null,
  });

  const exportXlsx = () => {
    const ws = XLSX.utils.json_to_sheet(profitSheetRows(rows));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "판매 손익");
    XLSX.writeFile(wb, `판매손익_${MACHINE_KIND_LABEL[kind]}_${from}_${to}.xlsx`);
  };

  const preset = PERIODS.find((k) => { const [a, b] = periodRange(k, today); return a === from && b === to; });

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
        <Segmented<MachineKind> label="기계 구분" value={kind} onChange={setKind}
          options={(["used", "new", "all"] as MachineKind[]).map((k) => ({ value: k, label: `${MACHINE_KIND_LABEL[k]} ${count(k)}` }))} />
        <SearchField value={q} onChange={setQ} placeholder="모델·제조번호·구매자·메모" className="sm:max-w-sm" />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {[
          ["판매", `${t.count}대`, `판매액 ${won(t.sales)}원`, ""],
          ["비용 합계", `${won(t.cost)}원`, `매입 ${won(t.purchase)} · 부품 ${won(t.parts)} · 공임 ${won(t.labor)} · 기타 ${won(t.other)}`, ""],
          ["남는 돈", signedWon(t.profit), t.rate == null ? "매입가를 아는 판매가 없어요" : `이익률 ${pct(t.rate)}${t.missing ? ` · 매입가 모름 ${t.missing}대 빼고` : ""}`, t.profit < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-300"],
          ["확인할 것", `${noCosts}대`, `손익 안 넣음 · 추정 매입가 ${t.estimated}대 · 매입가 모름 ${t.missing}대`, noCosts ? "text-amber-700 dark:text-amber-300" : ""],
        ].map(([l, v, sub, tone]) => (
          <div key={l} className="rounded-2xl border bg-card px-3 py-2.5 min-w-0">
            <p className="text-xs text-muted-foreground truncate">{l}</p>
            <p className={cn("text-lg sm:text-xl font-extrabold tabular-nums truncate", tone)}>{isLoading ? "–" : v}</p>
            <p className="text-[11px] text-muted-foreground line-clamp-2">{sub}</p>
          </div>
        ))}
      </div>

      {error ? <p className="text-sm text-destructive">판매 손익을 불러오지 못했어요: {(error as Error).message}</p>
        : isLoading ? <Skeleton className="h-48 rounded-3xl" /> : (
        <div className="rounded-3xl border border-border/70 bg-card card-shadow overflow-hidden">
          <table className="hidden lg:table w-full text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="text-left font-medium px-4 py-2.5">판매일</th><th className="text-left font-medium px-3">기계</th><th className="text-left font-medium px-3">구매자</th>
                <th className="text-right font-medium px-3">판매가</th><th className="text-right font-medium px-3">매입가</th><th className="text-right font-medium px-3">부품</th>
                <th className="text-right font-medium px-3">공임</th><th className="text-right font-medium px-3">기타</th><th className="text-right font-medium px-3">남는 돈</th>
                <th className="text-right font-medium px-3">이익률</th><th className="w-12" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.slice(0, limit).map((r) => (
                <tr key={r.history_id} className="hover:bg-muted/30">
                  <td className="px-4 py-2.5 tabular-nums">{r.sale_date}</td>
                  <td className="px-3"><Link to={`/machines/${r.machine_id}`} className="font-semibold hover:text-primary">{r.manufacturer} {r.model_name}</Link>
                    <span className="ml-1.5 text-[11px] text-muted-foreground">{kindOf(r.machine_type) === "used" ? "중고" : "새 기계"}</span></td>
                  <td className="px-3">{r.buyer_id ? <Link to={`/customers/${r.buyer_id}`} className="hover:text-primary">{r.buyer_name}</Link> : <span className="text-muted-foreground">{r.buyer_name ?? "-"}</span>}</td>
                  <td className="px-3 text-right tabular-nums font-semibold">{won(r.sale_price)}</td>
                  <td className={cn("px-3 text-right tabular-nums", r.estimated && "text-muted-foreground")} title={r.estimated ? "매입가를 안 넣어 중고 인수가·기계 매입가로 추정했어요" : undefined}>{won(r.purchase)}{r.estimated ? " ·추정" : ""}</td>
                  <td className="px-3 text-right tabular-nums">{r.parts_cost ? won(r.parts_cost) : ""}</td>
                  <td className="px-3 text-right tabular-nums">{r.labor_cost ? won(r.labor_cost) : ""}</td>
                  <td className="px-3 text-right tabular-nums">{r.other_cost ? won(r.other_cost) : ""}</td>
                  <td className={cn("px-3 text-right tabular-nums font-bold", r.profit == null ? "text-amber-700 dark:text-amber-300 font-medium" : r.profit < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-300")}>{r.profit == null ? "매입가 필요" : signedWon(r.profit)}</td>
                  <td className="px-3 text-right tabular-nums text-muted-foreground">{pct(r.rate)}</td>
                  <td className="px-2">{canEdit && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="손익 넣기·고치기" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></Button>}</td>
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="bg-emerald-500/10 font-bold">
                <tr><td className="px-4 py-2.5">합계</td><td className="px-3">{t.count}대</td><td /><td className="px-3 text-right tabular-nums">{won(t.sales)}</td>
                  <td className="px-3 text-right tabular-nums">{won(t.purchase)}</td><td className="px-3 text-right tabular-nums">{won(t.parts)}</td><td className="px-3 text-right tabular-nums">{won(t.labor)}</td>
                  <td className="px-3 text-right tabular-nums">{won(t.other)}</td><td className="px-3 text-right tabular-nums">{signedWon(t.profit)}</td><td className="px-3 text-right tabular-nums">{pct(t.rate)}</td><td /></tr>
              </tfoot>
            )}
          </table>
          <ul className="lg:hidden divide-y">
            {rows.slice(0, limit).map((r) => (
              <li key={r.history_id} className="px-4 py-3 space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs tabular-nums text-muted-foreground">{r.sale_date.slice(2)}</span>
                  <Link to={`/machines/${r.machine_id}`} className="font-semibold truncate">{r.manufacturer} {r.model_name}</Link>
                  <span className="text-[11px] text-muted-foreground shrink-0">{kindOf(r.machine_type) === "used" ? "중고" : "새 기계"}</span>
                  {canEdit && <Button size="icon" variant="ghost" className="h-8 w-8 ml-auto shrink-0" aria-label="손익 넣기·고치기" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></Button>}
                </div>
                <p className="text-xs text-muted-foreground truncate">{r.buyer_name ?? "구매자 모름"} · 판매 {won(r.sale_price)} · 매입 {won(r.purchase)}{r.estimated ? "(추정)" : ""}
                  {r.parts_cost + r.labor_cost + r.other_cost > 0 ? ` · 부품·공임·기타 ${won(r.parts_cost + r.labor_cost + r.other_cost)}` : ""}</p>
                <p className={cn("text-sm font-bold tabular-nums", r.profit == null ? "text-amber-700 dark:text-amber-300" : r.profit < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-300")}>
                  {r.profit == null ? "매입가를 넣어야 남는 돈이 나와요" : `남는 돈 ${signedWon(r.profit)} (${pct(r.rate)})`}</p>
              </li>
            ))}
          </ul>
          {rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">이 기간에 판매 처리한 {kind === "all" ? "" : `${MACHINE_KIND_LABEL[kind]} `}기계가 없어요</p>}
        </div>
      )}
      <ShowMore shown={Math.min(limit, rows.length)} total={rows.length} onMore={() => setLimit((n) => n + 100)} />
      <p className="text-xs text-muted-foreground">
        앱에서 판매 처리한 판매만 모여요 (판매 취소(반납)된 판매와 타사기계 고객 연결은 빠져요). 매입가를 안 넣은 판매는 중고 인수가·기계 매입가로 추정해서 「추정」으로 보여요.
        부가세 신고는 1기(1~6월)·2기(7~12월), 종합소득세는 1년 단위로 골라 엑셀로 받아 세무 자료로 쓰세요.
      </p>
      <SaleProfitDialog target={edit} onOpenChange={(v) => !v && setEdit(null)} />
    </div>
  );
}
