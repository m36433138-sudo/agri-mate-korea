import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { eok, won, type StockGroup, type StockSummary } from "@/lib/priceBook";

const MASK = "•••••";

/** 공급처(안내문) 재고 대수 배지. 0 이나 없으면 아무것도 안 그린다 */
export function QtyBadge({ qty, kind = "supplier", className }: { qty: number | null | undefined; kind?: "supplier" | "own"; className?: string }) {
  if (!qty) return null;
  return (
    <span className={cn(
      "inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums whitespace-nowrap",
      kind === "supplier" ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300" : "bg-sky-500/15 text-sky-800 dark:text-sky-300",
      className,
    )}>
      {kind === "supplier" ? "재고" : "우리"} {qty}대
    </span>
  );
}

function Big({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl sm:text-2xl font-bold tabular-nums leading-tight">{value}</div>
      {sub ? <div className="text-xs text-muted-foreground mt-0.5">{sub}</div> : null}
    </div>
  );
}

/** 「재고 한눈에」: 제조사마다 공급처 재고 대수·금액, 연식별, 우리 매장 재고 (공급처 재고가 있는 제조사 먼저) */
export function StockSummaryPanel({ summaries, hide, sourceOf }: { summaries: StockSummary[]; hide: boolean; sourceOf: (brand: string) => string | null }) {
  const list = [...summaries].sort((a, b) => Number(b.qty > 0) - Number(a.qty > 0));
  return (
    <Card>
      <CardContent className="p-3 sm:p-4 divide-y">
        {list.map((s) => {
          const supplier = s.qty > 0;
          const src = sourceOf(s.brand);
          return (
            <section key={s.brand} className="py-3 first:pt-0 last:pb-0 space-y-2" aria-label={`${s.brand} 재고 한눈에`}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">{s.brand} 재고 한눈에</h2>
                {s.pending ? <Badge variant="outline" className="font-normal text-amber-700 dark:text-amber-300">가격 미정 {s.pending}줄</Badge> : null}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {supplier ? (
                  <>
                    <Big label="공급처 재고" value={`${s.qty}대`} sub={`모델 ${s.models}종${src ? " · 안내문 기준" : ""}`} />
                    <Big label="재고 금액" value={hide ? MASK : eok(s.amount)}
                      sub={["공급가 × 대수", hide ? null : `${won(s.amount)}원`, s.unpricedQty ? `가격 없는 ${s.unpricedQty}대 빠짐` : null].filter(Boolean).join(" · ")} />
                  </>
                ) : null}
                <Big label="우리 매장 재고" value={`${s.ownQty}대`}
                  sub={["새 기계 · 이 표의 모델만",
                    s.ownQty && !hide ? (s.ownPriced ? `매입가 ${eok(s.ownPurchase)}${s.ownPriced < s.ownQty ? ` (${s.ownPriced}대분)` : ""}` : "매입가 안 적힘") : null,
                  ].filter(Boolean).join(" · ")} />
              </div>
              {supplier && s.editions.length > 1 ? (
                <div className="flex flex-wrap gap-2 text-xs">
                  {s.editions.map((e) => (
                    <span key={e.edition} className="rounded-lg border px-2 py-1">
                      <span className="text-muted-foreground">{e.edition}</span>{" "}
                      <span className="font-semibold tabular-nums">{e.qty}대</span>
                      {!hide && e.amount ? <span className="text-muted-foreground tabular-nums"> · {eok(e.amount)}</span> : null}
                    </span>
                  ))}
                </div>
              ) : null}
              {src ? <p className="text-[11px] text-muted-foreground">{src}</p> : null}
            </section>
          );
        })}
      </CardContent>
    </Card>
  );
}

const variantText = (v: string | null) => v ?? "기본";

/** 재고 현황 (넓은 화면): 모델 묶음마다 구분·연식·대수·공급가·금액, 모델 합계 줄 */
export function StockTable({ groups, hide }: { groups: StockGroup[]; hide: boolean }) {
  const total = groups.reduce((a, g) => ({ qty: a.qty + g.qty, amount: a.amount + g.amount, own: a.own + (g.own?.qty ?? 0) }), { qty: 0, amount: 0, own: 0 });
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="text-left font-medium px-3 py-2">모델</th>
            <th className="text-left font-medium px-3 py-2">구분</th>
            <th className="text-left font-medium px-3 py-2">연식</th>
            <th className="text-right font-medium px-3 py-2">공급처 재고</th>
            <th className="text-right font-medium px-3 py-2">공급가</th>
            <th className="text-right font-medium px-3 py-2">금액</th>
            <th className="text-right font-medium px-3 py-2">우리 재고</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const span = Math.max(1, g.items.length);
            return g.items.length ? g.items.map((it, i) => (
              <tr key={it.row.id} className={cn(i === 0 && "border-t")}>
                {i === 0 ? <td rowSpan={span} className="px-3 py-2 align-top font-semibold whitespace-nowrap">{g.model}
                  {g.items.length > 1 ? <div className="text-xs font-normal text-muted-foreground tabular-nums">합계 {g.qty}대{!hide && g.amount ? ` · ${eok(g.amount)}` : ""}</div> : null}
                </td> : null}
                <td className="px-3 py-2">{variantText(it.variant)}</td>
                <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{it.row.edition ?? "-"}</td>
                <td className="px-3 py-2 text-right"><QtyBadge qty={it.qty} /></td>
                <td className="px-3 py-2 text-right tabular-nums">{it.row.supply_price === null ? <span className="text-muted-foreground">-</span> : hide ? MASK : won(it.row.supply_price)}</td>
                <td className="px-3 py-2 text-right tabular-nums font-medium">{it.amount === null ? <span className="text-muted-foreground font-normal">가격 없음</span> : hide ? MASK : won(it.amount)}</td>
                {i === 0 ? <td rowSpan={span} className="px-3 py-2 text-right align-top"><QtyBadge qty={g.own?.qty} kind="own" />{!g.own?.qty ? <span className="text-muted-foreground">-</span> : null}</td> : null}
              </tr>
            )) : (
              <tr key={g.key} className="border-t">
                <td className="px-3 py-2 font-semibold whitespace-nowrap">{g.model}</td>
                <td className="px-3 py-2 text-muted-foreground" colSpan={5}>공급처 안내문 재고 없음</td>
                <td className="px-3 py-2 text-right"><QtyBadge qty={g.own?.qty} kind="own" /></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t bg-muted/40 font-semibold">
            <td className="px-3 py-2" colSpan={3}>합계</td>
            <td className="px-3 py-2 text-right tabular-nums">{total.qty}대</td>
            <td />
            <td className="px-3 py-2 text-right tabular-nums">{hide ? MASK : won(total.amount)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{total.own}대</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** 재고 현황 (휴대폰): 모델 카드 안에 연식·구분 줄 */
export function StockCards({ groups, hide }: { groups: StockGroup[]; hide: boolean }) {
  return (
    <div className="space-y-2">
      {groups.map((g) => (
        <div key={g.key} className="rounded-xl border bg-card px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold">{g.model}</span>
            <span className="flex-1" />
            <QtyBadge qty={g.qty} />
            <QtyBadge qty={g.own?.qty} kind="own" />
          </div>
          {g.items.map((it) => (
            <div key={it.row.id} className="flex items-baseline gap-2 border-t first:border-t-0 mt-1.5 pt-1.5 text-sm">
              <div className="min-w-0 flex-1">
                <div className="break-keep">{variantText(it.variant)} <span className="text-xs text-muted-foreground whitespace-nowrap">{it.row.edition ?? ""}</span></div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  {it.qty}대 × {it.row.supply_price === null ? "가격 없음" : hide ? MASK : won(it.row.supply_price)}
                </div>
              </div>
              <div className="text-right font-medium tabular-nums whitespace-nowrap">{it.amount === null ? "-" : hide ? MASK : eok(it.amount)}</div>
            </div>
          ))}
          {!g.items.length ? <p className="text-xs text-muted-foreground mt-1">공급처 안내문 재고 없음</p> : null}
          {g.items.length > 1 && !hide && g.amount ? (
            <div className="border-t mt-1.5 pt-1.5 text-xs text-right text-muted-foreground tabular-nums">모델 합계 {g.qty}대 · {eok(g.amount)}</div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
