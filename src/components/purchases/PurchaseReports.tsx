import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { ArrowDown, ArrowUp, Download, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchField } from "@/components/page/PageParts";
import { KIND_LABEL, PURCHASE_KINDS, monthlyReport, priceHistory, priceKeys, reportYears, vendorMonthly, type PurchaseRow } from "@/lib/purchases";
import { cn } from "@/lib/utils";
import { kstToday, won } from "./purchaseData";

const n0 = (x: number) => (x ? Math.round(x).toLocaleString("ko-KR") : "");
const signed = (x: number) => (x > 0 ? `+${won(x)}` : x < 0 ? `−${won(-x)}` : "0원");

// ───────── 단가 이력 ─────────

/**
 * 부품번호(또는 기계 모델)마다 언제 어느 거래처에서 얼마에 샀는지: 최근·최저·최고·평균, 거래처별 최근 단가, 매입 줄.
 */
export function PriceHistoryBoard({ purchases, onOpen }: { purchases: PurchaseRow[]; onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [key, setKey] = useState<string | null>(null);
  const keys = useMemo(() => priceKeys(purchases, q, 60), [purchases, q]);
  const h = useMemo(() => (key ? priceHistory(purchases, key) : null), [purchases, key]);
  const picked = key ? keys.find((k) => k.key === key) ?? priceKeys(purchases, key.slice(2), 1)[0] : null;

  return (
    <div className="grid gap-3 lg:grid-cols-[18rem_1fr]">
      <div className="rounded-3xl border bg-card p-2 space-y-1 lg:max-h-[72vh] lg:overflow-y-auto">
        <div className="relative p-1">
          <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8 h-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="부품번호, 이름, 모델" aria-label="단가 이력 찾기" />
        </div>
        {!q && <p className="px-2 text-[11px] text-muted-foreground">많이 산 순서예요</p>}
        {keys.length === 0 ? <p className="p-4 text-center text-sm text-muted-foreground">찾는 매입이 없어요</p> : (
          <div className="flex lg:block gap-1 overflow-x-auto pb-1">
            {keys.map((k) => (
              <button key={k.key} type="button" onClick={() => setKey(k.key)}
                className={cn("shrink-0 w-56 lg:w-full text-left rounded-xl px-3 py-2", k.key === key ? "bg-primary/15" : "hover:bg-muted")}>
                <span className={cn("block text-sm font-medium truncate", k.key === key && "text-primary")}>{k.name}</span>
                <span className="flex gap-1.5 text-[11px] text-muted-foreground">
                  <span className="font-mono truncate">{k.code ?? k.kind}</span>
                  <span className="ml-auto shrink-0">{k.count}번 · {won(k.last.unit_price)}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-3 min-w-0">
        {!h || !picked ? (
          <p className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">부품을 고르면 거래처별 매입 단가가 어떻게 바뀌었는지 보여요.<br />매입 등록할 때도 부품번호를 넣으면 「지난번 매입가」가 바로 떠요.</p>
        ) : (
          <>
            <div>
              <h3 className="text-lg font-bold">{picked.name}</h3>
              <p className="text-xs text-muted-foreground">{picked.code ? <span className="font-mono">{picked.code}</span> : picked.kind} · 매입 {h.rows.length}번 · 모두 {h.qty.toLocaleString("ko-KR")}개</p>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {[
                ["최근 단가", won(h.last?.unit_price), h.last ? `${h.last.vendor} · ${h.last.date}` : ""],
                ["가장 싸게", won(h.min), h.vendors[0]?.vendor ?? ""],
                ["가장 비싸게", won(h.max), ""],
                ["평균 (수량 기준)", won(h.avg), ""],
              ].map(([l, v, sub]) => (
                <div key={l} className="rounded-2xl border bg-card px-3 py-2.5 min-w-0">
                  <p className="text-xs text-muted-foreground">{l}</p>
                  <p className="text-lg font-extrabold tabular-nums truncate">{v}</p>
                  {sub ? <p className="text-[11px] text-muted-foreground truncate">{sub}</p> : null}
                </div>
              ))}
            </div>

            {h.vendors.length > 1 && (
              <section className="rounded-3xl border bg-card p-3 space-y-1.5">
                <h4 className="text-sm font-bold">거래처별 최근 단가 <span className="font-normal text-xs text-muted-foreground">싼 순서</span></h4>
                {h.vendors.map((v, i) => (
                  <div key={v.vendor} className="flex items-center gap-2 text-sm">
                    <span className="font-medium min-w-0 flex-1 truncate">{v.vendor}</span>
                    <span className="text-xs text-muted-foreground tabular-nums shrink-0">{v.date}</span>
                    <span className="tabular-nums font-semibold w-24 text-right shrink-0">{won(v.unit_price)}</span>
                    <span className="w-24 text-right text-xs tabular-nums shrink-0 text-muted-foreground">{i === 0 ? "제일 쌈" : `+${won(v.unit_price - h.vendors[0].unit_price)}`}</span>
                  </div>
                ))}
              </section>
            )}

            <div className="rounded-3xl border bg-card overflow-x-auto">
              <table className="w-full text-sm min-w-[480px]">
                <thead><tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left p-2.5 font-medium">매입일</th><th className="text-left p-2.5 font-medium">거래처</th>
                  <th className="text-right p-2.5 font-medium">수량</th><th className="text-right p-2.5 font-medium">단가</th><th className="text-right p-2.5 font-medium">같은 거래처 지난번보다</th>
                </tr></thead>
                <tbody>
                  {h.rows.map((r, i) => {
                    // 같은 거래처의 바로 전 매입과 견준다 (거래처마다 값이 달라서)
                    const prev = h.rows.slice(i + 1).find((x) => x.vendor === r.vendor);
                    const diff = prev ? r.unit_price - prev.unit_price : 0;
                    return (
                      <tr key={`${r.purchase_id}-${i}`} className="border-b last:border-0 cursor-pointer hover:bg-muted/40" onClick={() => onOpen(r.purchase_id)}>
                        <td className="p-2.5 tabular-nums text-xs whitespace-nowrap">{r.date}</td>
                        <td className="p-2.5">{r.vendor}</td>
                        <td className="p-2.5 text-right tabular-nums">{r.quantity}</td>
                        <td className="p-2.5 text-right tabular-nums font-semibold whitespace-nowrap">{won(r.unit_price)}</td>
                        <td className="p-2.5 text-right tabular-nums text-xs whitespace-nowrap">
                          {!prev ? <span className="text-muted-foreground">처음</span> : diff === 0 ? <span className="text-muted-foreground">같음</span> : (
                            <span className={cn("inline-flex items-center gap-0.5 font-semibold", diff > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}>
                              {diff > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}{won(Math.abs(diff))}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ───────── 월별·거래처별 현황 ─────────

/**
 * 한 해 매입 현황: 월별 막대(올해, 작년 같은 달 표시), 종류별 월 표, 거래처 × 월 표, 엑셀 두 장.
 * 반품은 빼고 센다.
 */
export function PurchaseReportBoard({ purchases }: { purchases: PurchaseRow[] }) {
  const today = kstToday();
  const thisYear = Number(today.slice(0, 4));
  const years = useMemo(() => reportYears(purchases, thisYear), [purchases, thisYear]);
  const [year, setYear] = useState(thisYear);
  const [hover, setHover] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const rep = useMemo(() => monthlyReport(purchases, year), [purchases, year]);
  const vendors = useMemo(() => vendorMonthly(purchases, year), [purchases, year]);
  // 올해는 이번 달까지만 작년과 견준다
  const upTo = year === thisYear ? Number(today.slice(5, 7)) : 12;
  const prevSame = rep.months.slice(0, upTo).reduce((s, m) => s + m.prevTotal, 0);
  const curSame = rep.months.slice(0, upTo).reduce((s, m) => s + m.total, 0);
  const max = Math.max(1, ...rep.months.flatMap((m) => [m.total, m.prevTotal]));
  const shownVendors = vendors.filter((v) => !q.trim() || v.vendor.includes(q.trim()));
  const hm = hover != null ? rep.months[hover] : null;

  const exportXlsx = () => {
    const head = ["월", ...PURCHASE_KINDS.map((k) => KIND_LABEL[k]), "반품", "합계", `${year - 1}년 같은 달`, "증감"];
    const row = (label: string, m: typeof rep.total) => [label, ...PURCHASE_KINDS.map((k) => m.byKind[k]), -m.returns, m.total, m.prevTotal, m.total - m.prevTotal];
    const ws1 = XLSX.utils.aoa_to_sheet([head, ...rep.months.map((m) => row(`${m.month}월`, m)), row("합계", rep.total)]);
    ws1["!cols"] = head.map((_, i) => ({ wch: i ? 13 : 6 }));
    const ws2 = XLSX.utils.aoa_to_sheet([["거래처", ...Array.from({ length: 12 }, (_, i) => `${i + 1}월`), "합계", "건수"],
      ...vendors.map((v) => [v.vendor, ...v.months, v.total, v.count])]);
    ws2["!cols"] = [{ wch: 18 }, ...Array.from({ length: 14 }, () => ({ wch: 12 }))];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws1, "월별");
    XLSX.utils.book_append_sheet(wb, ws2, "거래처별");
    XLSX.writeFile(wb, `매입현황_${year}.xlsx`);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select className="h-11 rounded-xl border border-input bg-card px-3 text-sm font-semibold" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="해">
          {years.map((y) => <option key={y} value={y}>{y}년</option>)}
        </select>
        <span className="text-xs text-muted-foreground flex-1">반품은 빼고 셌어요</span>
        <Button variant="outline" className="h-11 rounded-full bg-card gap-1.5" onClick={exportXlsx}><Download className="h-4 w-4" />엑셀</Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {[
          [`${year}년 매입`, won(rep.total.total), `반품 ${won(rep.total.returns)} 뺌`],
          [year === thisYear ? `작년 ${upTo}월까지` : `${year - 1}년`, won(prevSame), prevSame ? `올해 ${signed(curSame - prevSame)}` : "작년 기록 없음"],
          ["가장 많이 산 달", (() => { const top = [...rep.months].sort((a, b) => b.total - a.total)[0]; return top?.total ? `${top.month}월` : "-"; })(),
            won([...rep.months].sort((a, b) => b.total - a.total)[0]?.total ?? 0)],
          ["많이 산 거래처", vendors[0]?.vendor ?? "-", vendors[0] ? `${won(vendors[0].total)} · ${vendors[0].count}건` : ""],
        ].map(([l, v, sub]) => (
          <div key={l} className="rounded-2xl border bg-card px-3 py-2.5 min-w-0">
            <p className="text-xs text-muted-foreground truncate">{l}</p>
            <p className="text-lg sm:text-xl font-extrabold tabular-nums truncate">{v}</p>
            <p className="text-[11px] text-muted-foreground truncate">{sub}</p>
          </div>
        ))}
      </div>

      <section className="rounded-3xl border bg-card p-3 sm:p-4 space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-sm font-bold flex-1">월별 매입</h3>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="h-2.5 w-2.5 rounded-sm bg-primary" />{year}년</span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="h-0.5 w-3 bg-foreground/50" />{year - 1}년 같은 달</span>
        </div>
        <p className="text-xs h-4 tabular-nums text-muted-foreground" aria-live="polite">
          {hm ? <><b className="text-foreground">{hm.month}월</b> · {year}년 {won(hm.total)} · {year - 1}년 {won(hm.prevTotal)}{hm.returns ? ` · 반품 ${won(hm.returns)}` : ""}</> : "막대를 누르면 금액이 보여요"}
        </p>
        <div className="grid grid-cols-12 gap-0.5 sm:gap-1 h-40 items-end border-b border-border/70" onMouseLeave={() => setHover(null)}>
          {rep.months.map((m, i) => (
            <button key={m.month} type="button" className="relative h-full flex items-end justify-center group focus:outline-none"
              onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onClick={() => setHover(i)}
              aria-label={`${m.month}월 ${won(m.total)}, 작년 ${won(m.prevTotal)}`}>
              <span className={cn("w-3/5 max-w-7 rounded-t-[4px] bg-primary transition-opacity", hover != null && hover !== i && "opacity-40")}
                style={{ height: `${(Math.max(0, m.total) / max) * 100}%` }} />
              {m.prevTotal > 0 && <span className="absolute left-[10%] right-[10%] h-0.5 bg-foreground/50 ring-2 ring-card" style={{ bottom: `calc(${(m.prevTotal / max) * 100}% - 1px)` }} />}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-12 gap-0.5 sm:gap-1 text-center text-[10px] sm:text-xs text-muted-foreground tabular-nums">
          {rep.months.map((m) => <span key={m.month}>{m.month}</span>)}
        </div>
      </section>

      <div className="rounded-3xl border bg-card overflow-x-auto">
        <table className="w-full text-sm min-w-[760px]">
          <thead><tr className="border-b bg-muted/40 text-xs text-muted-foreground">
            <th className="text-left p-2.5 font-medium sticky left-0 bg-muted/40 backdrop-blur">월</th>
            {PURCHASE_KINDS.map((k) => <th key={k} className="text-right p-2.5 font-medium">{KIND_LABEL[k]}</th>)}
            <th className="text-right p-2.5 font-medium">반품</th><th className="text-right p-2.5 font-medium">합계</th>
            <th className="text-right p-2.5 font-medium">{year - 1}년</th><th className="text-right p-2.5 font-medium">증감</th>
          </tr></thead>
          <tbody>
            {rep.months.map((m) => (
              <tr key={m.month} className="border-b last:border-0">
                <td className="p-2.5 font-medium sticky left-0 bg-card">{m.month}월</td>
                {PURCHASE_KINDS.map((k) => <td key={k} className="p-2.5 text-right tabular-nums whitespace-nowrap">{n0(m.byKind[k])}</td>)}
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-violet-700 dark:text-violet-300">{m.returns ? `−${n0(m.returns)}` : ""}</td>
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap font-semibold">{n0(m.total)}</td>
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-muted-foreground">{n0(m.prevTotal)}</td>
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-xs">{m.total || m.prevTotal ? signed(m.total - m.prevTotal) : ""}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t-2 font-bold">
            <td className="p-2.5 sticky left-0 bg-card">합계</td>
            {PURCHASE_KINDS.map((k) => <td key={k} className="p-2.5 text-right tabular-nums whitespace-nowrap">{n0(rep.total.byKind[k])}</td>)}
            <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-violet-700 dark:text-violet-300">{rep.total.returns ? `−${n0(rep.total.returns)}` : ""}</td>
            <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-primary">{n0(rep.total.total)}</td>
            <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-muted-foreground">{n0(rep.total.prevTotal)}</td>
            <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-xs">{signed(rep.total.total - rep.total.prevTotal)}</td>
          </tr></tfoot>
        </table>
      </div>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold flex-1">거래처별 · 월별 <span className="font-normal text-xs text-muted-foreground">{vendors.length}곳</span></h3>
          <SearchField value={q} onChange={setQ} placeholder="거래처 찾기" className="w-48" />
        </div>
        {shownVendors.length === 0 ? <p className="rounded-3xl border border-dashed p-8 text-center text-sm text-muted-foreground">{year}년 매입이 없어요.</p> : (
          <div className="rounded-3xl border bg-card overflow-x-auto">
            <table className="w-full text-xs min-w-[980px]">
              <thead><tr className="border-b bg-muted/40 text-muted-foreground">
                <th className="text-left p-2 font-medium sticky left-0 bg-muted/40 backdrop-blur min-w-[8rem]">거래처</th>
                {Array.from({ length: 12 }, (_, i) => <th key={i} className="text-right p-2 font-medium">{i + 1}월</th>)}
                <th className="text-right p-2 font-medium">합계</th>
              </tr></thead>
              <tbody>
                {shownVendors.map((v) => (
                  <tr key={v.vendor} className="border-b last:border-0">
                    <td className="p-2 font-medium sticky left-0 bg-card truncate max-w-[10rem]">{v.vendor}<span className="block text-[10px] font-normal text-muted-foreground">{v.count}건</span></td>
                    {v.months.map((x, i) => <td key={i} className={cn("p-2 text-right tabular-nums whitespace-nowrap", x < 0 && "text-violet-700 dark:text-violet-300")}>{x ? (x < 0 ? `−${n0(-x)}` : n0(x)) : ""}</td>)}
                    <td className="p-2 text-right tabular-nums whitespace-nowrap font-bold">{n0(v.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
