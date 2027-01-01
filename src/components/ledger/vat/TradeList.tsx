import { useMemo } from "react";
import { TYPE_NAME, typeSums, type BoxTrade } from "@/lib/vatForm";
import { BookTable, money, type BookCol } from "../frame";
import { bizNo } from "./parts";

const typeText = (t: string) => (t ? `${t} ${TYPE_NAME[t] ?? ""}` : "나눌 수 없음");
export const tradeCols = (rows: BoxTrade[]): BookCol<BoxTrade>[] => [
  { key: "d", head: "일자", width: "5.75rem", value: (r) => r.d ?? "", cell: (r) => <span className="tabular-nums">{r.d ? r.d.slice(5).replace("-", ".") : ""}</span>, card: "sub" },
  { key: "party", head: "거래처", grow: true, value: (r) => r.party, cell: (r) => <>{r.party || "이름 없음"}{r.memo && <span className="ml-1.5 text-[11px] text-muted-foreground">{r.memo}</span>}</> },
  { key: "biz", head: "사업자번호", width: "7.25rem", value: (r) => bizNo(r.biz_no), card: "sub", className: "max-2xl:hidden" },
  { key: "type", head: "유형", width: "4.5rem", value: (r) => typeText(r.type), card: "sub" },
  { key: "supply", head: "금액", num: true, width: "7rem", value: (r) => r.supply, foot: rows.reduce((a, x) => a + x.supply, 0), card: "value" },
  { key: "vat", head: "세액", num: true, width: "6.25rem", value: (r) => r.vat, foot: rows.reduce((a, x) => a + (x.vat ?? 0), 0), card: "main" },
];
/** 인쇄·엑셀용: 좁은 화면에서 감춘 열도 넣고 비고를 따로 */
export const tradeOutCols = (rows: BoxTrade[]): BookCol<BoxTrade>[] => [...tradeCols(rows).map((c) => ({ ...c, className: undefined, value: c.key === "party" ? (r: BoxTrade) => r.party : c.value })), { key: "item", head: "내용", width: "9rem", value: (r) => r.item ?? "" }, { key: "memo", head: "비고", width: "9rem", value: (r) => r.memo }];

/**
 * 고른 칸을 이룬 거래: 위에는 과세유형마다 건수·금액·세액(전표내역), 아래에는 거래 한 줄씩(전표상세내역).
 * 유형 번호는 매입매출전표입력의 유형과 같다 (11 과세, 12 영세, 51 과세, 54 불공, 57 카과, 61 현과 …)
 */
export function TradeList({ rows, loading, label }: { rows: BoxTrade[] | undefined; loading?: boolean; label: string }) {
  const sums = useMemo(() => typeSums(rows ?? []), [rows]), cols = useMemo(() => tradeCols(rows ?? []), [rows]);
  const total = sums.reduce((a, x) => ({ n: a.n + x.n, supply: a.supply + x.supply, vat: a.vat + x.vat }), { n: 0, supply: 0, vat: 0 });
  return (
    <div className="space-y-3">
      {sums.length > 0 && (
        <div className="overflow-hidden rounded-xl border">
          <table className="w-full text-[13px]" aria-label={`${label} 유형별 합계`}>
            <thead><tr className="border-b bg-muted/60 text-xs font-semibold text-muted-foreground"><th className="px-2.5 py-1.5 text-left">유형</th><th className="px-2.5 py-1.5 text-right">건수</th><th className="px-2.5 py-1.5 text-right">금액</th><th className="px-2.5 py-1.5 text-right">세액</th></tr></thead>
            <tbody>
              {sums.map((s) => <tr key={s.type} className="border-b last:border-0"><td className="px-2.5 py-1.5">{typeText(s.type)}</td><td className="px-2.5 py-1.5 text-right tabular-nums">{s.n.toLocaleString("ko-KR")}</td><td className="px-2.5 py-1.5 text-right tabular-nums">{money(s.supply)}</td><td className="px-2.5 py-1.5 text-right tabular-nums">{money(s.vat)}</td></tr>)}
              {sums.length > 1 && <tr className="bg-primary/[0.07] font-semibold"><td className="px-2.5 py-1.5">합계</td><td className="px-2.5 py-1.5 text-right tabular-nums">{total.n.toLocaleString("ko-KR")}</td><td className="px-2.5 py-1.5 text-right tabular-nums">{money(total.supply)}</td><td className="px-2.5 py-1.5 text-right tabular-nums">{money(total.vat)}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <BookTable<BoxTrade> label={`${label} 거래`} cols={cols} rows={rows} rowKey={(r) => r.id} loading={loading} maxHeight="26rem" empty="이 칸에 들어간 거래가 없어요." />
    </div>
  );
}
