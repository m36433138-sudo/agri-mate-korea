import { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { PART_VAT_RATE, YANMAR_MARGIN_RATE } from "@/lib/partPricing";
import {
  fetchPriceLookup, parsePastedParts, priceSheetRows, priceSummary, PRICE_SHEET_HEAD, type PriceRow,
} from "@/lib/priceLookup";
import { Download, Loader2, Printer, Search, X } from "lucide-react";

const DRAFT_KEY = "part-price-lookup-draft";
const won = (n: number | null) => (n == null ? "-" : n.toLocaleString("ko-KR"));
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

type Part = Extract<PriceRow, { kind: "part" }>;
const SOURCE_STYLE: Record<string, string> = {
  재고: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  공급가표: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "비슷한 번호": "bg-amber-500/15 text-amber-700 dark:text-amber-300",
};

function SourceBadge({ r }: { r: Part }) {
  if (!r.source) return <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">못 찾음</span>;
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", SOURCE_STYLE[r.source])}>{r.source}</span>;
}

function StockText({ r, branch }: { r: Part; branch: string }) {
  const s = r.stock.find((x) => x.branch === branch);
  if (!s) return <span className="text-muted-foreground">-</span>;
  return (
    <span className="whitespace-nowrap">
      <b className={cn("tabular-nums", s.qty > 0 ? "text-foreground" : "text-muted-foreground")}>{s.qty}</b>
      {s.location && <span className="ml-1 text-xs text-muted-foreground">{s.location}</span>}
    </span>
  );
}

function printSheet(rows: PriceRow[]) {
  const body = rows.map((r) => {
    if (r.kind === "heading") return `<tr class="h"><td colspan="7">${esc(r.text)}</td></tr>`;
    const s = (b: string) => { const x = r.stock.find((y) => y.branch === b); return x ? `${x.qty}${x.location ? ` <small>${esc(x.location)}</small>` : ""}` : "-"; };
    return `<tr><td class="c">${r.no}</td><td>${esc(r.code)}</td><td>${esc(r.name)}${r.englishName && r.englishName !== r.name ? `<br><small>${esc(r.englishName)}</small>` : ""}</td>`
      + `<td class="n">${r.price == null ? "확인 필요" : won(r.price)}</td><td class="c">${s("장흥")}</td><td class="c">${s("강진")}</td><td><small>${esc(r.notes.join(" · "))}</small></td></tr>`;
  }).join("");
  printHtmlDocument(`<!doctype html><html><head><meta charset="utf-8"><title>부품 단가표</title><style>
@page{size:A4 landscape;margin:12mm}body{font-family:'Malgun Gothic','Apple SD Gothic Neo',sans-serif;font-size:11px;color:#111}
h1{font-size:18px;margin:0 0 2px}p{margin:0 0 8px;color:#555}table{width:100%;border-collapse:collapse}
th,td{border:1px solid #bbb;padding:3px 5px;vertical-align:top}th{background:#1f4e78;color:#fff}thead{display:table-header-group}
tr{page-break-inside:avoid}.c{text-align:center}.n{text-align:right;font-weight:700;white-space:nowrap}small{color:#555}.h td{background:#ddebf7;font-weight:700}
</style></head><body><h1>부품 단가표</h1><p>${today()} · 판매가는 부가세 포함 (부품관리 판매가, 없으면 얀마 공급가 × ${1 + PART_VAT_RATE} × ${1 + YANMAR_MARGIN_RATE}, 100원 반올림)</p>
<table><thead><tr><th>No</th><th>부품번호</th><th>부품명</th><th>판매가</th><th>장흥 재고</th><th>강진 재고</th><th>비고</th></tr></thead><tbody>${body}</tbody></table></body></html>`);
}

function downloadSheet(rows: PriceRow[]) {
  const ws = XLSX.utils.aoa_to_sheet([[`부품 단가표 (${today()}) · 판매가는 부가세 포함: 부품관리 판매가, 없으면 얀마 공급가 × ${1 + PART_VAT_RATE} × ${1 + YANMAR_MARGIN_RATE} (100원 반올림)`], [], PRICE_SHEET_HEAD, ...priceSheetRows(rows)]);
  ws["!cols"] = [5, 17, 18, 22, 12, 10, 12, 8, 12, 8, 12, 60].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "부품 단가표");
  XLSX.writeFile(wb, `부품_단가표_${today()}.xlsx`);
}

/** 부품관리 「단가 조회」: 엑셀에서 부품번호(+이름) 목록을 붙여 넣으면 판매가·공급가·두 창고 재고를 한꺼번에 보고 단가표로 받는다 */
export default function PartPriceLookup() {
  const [text, setText] = useState(() => { try { return localStorage.getItem(DRAFT_KEY) ?? ""; } catch { return ""; } });
  const [rows, setRows] = useState<PriceRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const parsed = useMemo(() => parsePastedParts(text), [text]);
  const count = parsed.filter((p) => p.kind === "part").length;
  const sum = rows ? priceSummary(rows) : null;

  const save = (v: string) => { setText(v); try { localStorage.setItem(DRAFT_KEY, v); } catch { /* 저장 못 해도 조회는 된다 */ } };
  const run = async () => {
    if (!count) { toast.error("부품번호를 한 줄에 하나씩 붙여 넣어 주세요"); return; }
    abort.current?.abort();
    const ctrl = new AbortController(); abort.current = ctrl;
    setBusy(true);
    try {
      const out = await fetchPriceLookup(parsed, ctrl.signal);
      if (!ctrl.signal.aborted) setRows(out);
    } catch (e) {
      if (!ctrl.signal.aborted) toast.error(`조회하지 못했어요: ${(e as Error).message}`);
    } finally {
      if (abort.current === ctrl) setBusy(false);
    }
  };
  const parts = (rows ?? []).filter((r): r is Part => r.kind === "part");

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-4">
          <div>
            <p className="font-semibold">부품번호를 한꺼번에 붙여 넣으세요</p>
            <p className="text-xs text-muted-foreground">
              엑셀에서 「부품번호 · 이름 · 메모」 칸을 그대로 복사해도 되고, 한 줄에 번호 하나만 적어도 돼요. 번호 없는 줄은 묶음 제목으로 남아요.
            </p>
          </div>
          <Textarea value={text} onChange={(e) => save(e.target.value)} rows={8} className="font-mono text-sm"
            placeholder={"1J5040-11700\t핀 어셈블리\n1S7302-32100\t나이프\n22217-060000"} aria-label="부품번호 목록" />
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void run()} disabled={busy || !count} className="gap-1">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} {count ? `${count}개 조회` : "조회"}
            </Button>
            {text && <Button variant="ghost" className="gap-1" onClick={() => { save(""); setRows(null); }}><X className="h-4 w-4" />지우기</Button>}
            <span className="text-xs text-muted-foreground">
              판매가는 부가세 포함: 부품관리 판매가, 없으면 얀마 공급가 × {1 + PART_VAT_RATE} × {1 + YANMAR_MARGIN_RATE} (견적·수리와 같은 계산)
            </span>
          </div>
        </CardContent>
      </Card>

      {rows && sum && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{sum.total}개</span>
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-300">가격 찾음 {sum.exact}</span>
              {sum.similar > 0 && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-300">비슷한 번호 {sum.similar}</span>}
              {sum.missing > 0 && <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-xs text-rose-700 dark:text-rose-300">못 찾음 {sum.missing}</span>}
              <div className="ml-auto flex gap-2">
                <Button size="sm" variant="outline" className="gap-1" onClick={() => downloadSheet(rows)}><Download className="h-4 w-4" />엑셀로 받기</Button>
                <Button size="sm" variant="outline" className="gap-1" onClick={() => printSheet(rows)}><Printer className="h-4 w-4" />인쇄</Button>
              </div>
            </div>

            <div className="hidden overflow-x-auto rounded-xl border lg:block">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 text-left">No</th><th className="px-2 py-2 text-left">부품번호</th><th className="px-2 py-2 text-left">부품명</th>
                    <th className="px-2 py-2 text-right">판매가</th><th className="px-2 py-2 text-left">근거</th><th className="px-2 py-2 text-right">얀마 공급가</th>
                    <th className="px-2 py-2 text-left">장흥</th><th className="px-2 py-2 text-left">강진</th><th className="px-2 py-2 text-left">비고</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r, i) => r.kind === "heading" ? (
                    <tr key={`h${i}`} className="bg-primary/[0.06]"><td colSpan={9} className="px-2 py-1.5 font-semibold">{r.text}</td></tr>
                  ) : (
                    <tr key={`p${i}`} className={cn(!r.source && "bg-rose-500/[0.06]")}>
                      <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{r.no}</td>
                      <td className="px-2 py-1.5 font-mono text-xs">{r.code}</td>
                      <td className="px-2 py-1.5">{r.name}{r.englishName && r.englishName !== r.name && <div className="text-xs text-muted-foreground">{r.englishName}</div>}</td>
                      <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{r.price == null ? "-" : won(r.price)}</td>
                      <td className="px-2 py-1.5"><SourceBadge r={r} /></td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">{won(r.supply)}</td>
                      <td className="px-2 py-1.5"><StockText r={r} branch="장흥" /></td>
                      <td className="px-2 py-1.5"><StockText r={r} branch="강진" /></td>
                      <td className="px-2 py-1.5 text-xs text-muted-foreground">{r.notes.join(" · ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="space-y-2 lg:hidden">
              {rows.map((r, i) => r.kind === "heading" ? (
                <li key={`h${i}`} className="px-1 pt-2 text-sm font-semibold">{r.text}</li>
              ) : (
                <li key={`p${i}`} className={cn("rounded-xl border p-3", !r.source && "border-rose-500/40 bg-rose-500/[0.05]")}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-xs text-muted-foreground">{r.no}. {r.code}</div>
                      <div className="font-medium">{r.name || r.englishName || "-"}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold tabular-nums">{r.price == null ? "-" : `${won(r.price)}원`}</div>
                      <SourceBadge r={r} />
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    <span>장흥 <StockText r={r} branch="장흥" /></span>
                    <span>강진 <StockText r={r} branch="강진" /></span>
                    {r.supply != null && <span className="text-muted-foreground">공급가 {won(r.supply)}</span>}
                  </div>
                  {r.notes.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{r.notes.join(" · ")}</p>}
                </li>
              ))}
            </ul>
            {parts.some((r) => r.source === "비슷한 번호") && (
              <p className="text-xs text-muted-foreground">「비슷한 번호」는 적은 번호가 따로 없어 끝번호만 다른 번호의 값을 쓴 거예요. 주문 전에 번호를 확인해 주세요.</p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
