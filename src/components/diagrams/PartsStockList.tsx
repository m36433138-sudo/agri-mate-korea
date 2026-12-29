import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { GitBranch, Loader2, MapPin, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/page/PageParts";
import { cn } from "@/lib/utils";
import { fetchDiagramInventory, fetchSupplyPrices, inventoryPriceOf, matchesInventory, type DiagramInventoryRow } from "@/lib/diagramInventory";
import { branchesOf, exactRows, pickPlan, type SimilarBranch, type SimilarPart, type StockRow } from "@/lib/designChange";
import { splitVariant } from "@/lib/partCodes";
import { resolvePartPrice, type PartPrice } from "@/lib/partPricing";
import { partsSheetHtml } from "@/lib/partsSheet";
import { todayKst } from "@/lib/kstDate";
import { usePartStock } from "./partStockData";

const won = (n: number | null | undefined) => (n == null ? "미등록" : `${n.toLocaleString("ko-KR")}원`);

export function usePartsStock(codes: string[], enabled = true) {
  const sorted = [...new Set(codes)].sort();
  return useQuery<DiagramInventoryRow[]>({
    queryKey: ["parts-stock", sorted],
    enabled: enabled && sorted.length > 0,
    staleTime: 120_000,
    queryFn: ({ signal }) => fetchDiagramInventory(sorted, signal),
  });
}

/** 얀마 공급가표 공급가 (부품번호 대문자 → 공급가) */
export function useSupplyPrices(codes: string[], enabled = true) {
  const sorted = [...new Set(codes.map((c) => c.trim().toUpperCase()))].sort();
  return useQuery<Map<string, number>>({
    queryKey: ["supply-prices", sorted],
    enabled: enabled && sorted.length > 0,
    staleTime: 600_000,
    queryFn: ({ signal }) => fetchSupplyPrices(sorted, signal),
  });
}

/** 재고 매출가 → 없으면 공급가표로 계산한 매출가 */
export function partPriceOf(code: string, rows: DiagramInventoryRow[], supply: Map<string, number> | undefined): PartPrice | null {
  return resolvePartPrice(inventoryPriceOf(code, rows), supply?.get(code.trim().toUpperCase()));
}

/** 판매가: 재고에 등록된 매출가 중 첫 번째 값 */
export function salesPriceOf(code: string, rows: DiagramInventoryRow[]): number | null {
  return rows.find((r) => matchesInventory(code, r) && r.sales_price != null)?.sales_price ?? null;
}

const BRANCHES = ["장흥", "강진"] as const;

/** 창고 한 칸: 위치를 가장 크게, 그 옆에 재고 */
function BranchCell({ branch, at }: { branch: string; at?: SimilarBranch }) {
  const qty = at?.qty ?? 0;
  return (
    <div className={cn("min-w-0 rounded-xl px-2.5 py-2", qty > 0 ? "bg-primary/10" : "bg-muted/60")}>
      <p className="flex items-baseline justify-between gap-1 text-[11px] text-muted-foreground">
        {branch}<b className={cn("text-sm tabular-nums", qty > 0 ? "text-foreground" : "font-medium text-muted-foreground")}>{at ? `${qty}개` : "없음"}</b>
      </p>
      <p className={cn("text-base font-extrabold leading-tight [overflow-wrap:anywhere]", at?.loc ? (qty > 0 ? "text-primary" : "text-muted-foreground") : "text-xs font-normal text-muted-foreground")}>
        {at?.loc || (at ? "위치 안 적음" : "—")}
      </p>
    </div>
  );
}

/** 품번에서 고른 번호와 다른 자리만 굵게 */
export function DiffCode({ code, diff }: { code: string; diff: number[] }) {
  return <span className="font-mono text-xs break-all">{[...code].map((ch, i) => diff.includes(i)
    ? <b key={i} className="rounded-sm bg-amber-500/20 text-amber-700 dark:text-amber-300">{ch}</b> : <span key={i}>{ch}</span>)}</span>;
}

const VARIANT_BADGE = { YNK: "bg-sky-500/15 text-sky-700 dark:text-sky-300", 사제: "bg-violet-500/15 text-violet-700 dark:text-violet-300" } as const;
const badge = "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold";

/** 설계 변경·한두 자리만 다른 번호의 재고·위치. 재고 있는 것부터, 많으면 접어 둔다 */
export function SimilarPartList({ similar, title = true }: { similar: SimilarPart[]; title?: boolean }) {
  const [all, setAll] = useState(false);
  if (!similar.length) return null;
  const first = similar.filter((s, i) => i < 4 || (s.total > 0 && i < 6));
  const list = all ? similar : first;
  return (
    <div className="rounded-xl border border-dashed px-2.5 py-2">
      {title && <p className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground"><GitBranch className="h-3 w-3" /> 설계 변경 · 비슷한 번호</p>}
      <ul className="divide-y divide-border/60">
        {list.map((s) => {
          const { variant } = splitVariant(s.code);
          return (
            <li key={s.code} className="py-1.5 last:pb-0">
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <DiffCode code={s.code} diff={s.diff} />
                {s.turn === "new" && <span className={cn(badge, "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300")}>새 번호</span>}
                {s.turn === "old" && <span className={cn(badge, "bg-muted text-muted-foreground")}>옛 번호</span>}
                {variant !== "정품" && <span className={cn(badge, VARIANT_BADGE[variant])}>{variant}</span>}
                {s.name && <span className={cn("min-w-0 truncate text-xs", s.names === "different" ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>{s.name}</span>}
              </p>
              {s.branches.length === 0 ? <p className="text-xs text-muted-foreground">창고에 없는 번호예요</p> : (
                <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                  {s.branches.map((b) => (
                    <span key={b.branch} className={b.qty > 0 ? "" : "text-muted-foreground"}>
                      {b.branch} {b.loc ? <b className={cn("text-sm", b.qty > 0 && "text-primary")}>{b.loc}</b> : "위치 안 적음"} <span className="tabular-nums">{b.qty}개</span>
                    </span>
                  ))}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {similar.length > first.length && (
        <Button variant="ghost" size="sm" className="mt-1 h-7 px-1 text-xs text-muted-foreground" onClick={() => setAll((v) => !v)}>{all ? "접기" : `${similar.length - first.length}개 더 보기`}</Button>
      )}
    </div>
  );
}

export type ListedPart = { code: string; name?: string | null; need?: number | null };

/** 위치 순: 창고마다 위치 이름 순서로 모아, 한 바퀴 돌며 꺼낼 수 있게 */
function PlaceView({ parts, rows, similarOf }: { parts: ListedPart[]; rows: StockRow[]; similarOf: (code: string) => SimilarPart[] }) {
  const plan = pickPlan(parts, () => rows, similarOf);
  return (
    <div className="space-y-4">
      {plan.branches.map((b) => (
        <section key={b.branch} aria-label={`${b.branch} 위치 순`}>
          <h4 className="mb-1 text-sm font-semibold">{b.branch} <span className="font-normal text-muted-foreground">{b.spots.length}곳</span></h4>
          <ul className="divide-y rounded-xl border">
            {b.spots.map((s, i) => (
              <li key={`${s.code}-${i}`} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2 px-3 py-2">
                <span className={cn("[overflow-wrap:anywhere] leading-tight", s.loc ? "text-base font-extrabold text-primary" : "text-xs text-muted-foreground")}>{s.loc || "위치 안 적음"}</span>
                <span className="min-w-0">
                  <span className="block font-mono text-xs font-semibold break-all">{s.code}{s.need != null && s.need > 1 && <span className="font-sans text-primary"> ×{s.need}</span>}</span>
                  {s.name && <span className="block truncate text-xs text-muted-foreground">{s.name}</span>}
                  {s.instead && <span className="block text-[11px] text-amber-700 dark:text-amber-300 break-all">{s.instead}의 비슷한 번호 · 도면 확인</span>}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">재고 {s.qty}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {plan.missing.length > 0 && (
        <section aria-label="창고에 없는 부품">
          <h4 className="mb-1 text-sm font-semibold text-destructive">두 창고 모두 없어요 {plan.missing.length}</h4>
          <ul className="space-y-1 text-xs">{plan.missing.map((m) => <li key={m.code}><span className="font-mono font-semibold break-all">{m.code}</span> <span className="text-muted-foreground">{m.name}{m.need != null && m.need > 1 ? ` ×${m.need}` : ""}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

/**
 * 여러 부품의 두 창고 위치·재고를 한꺼번에 보여준다. 설계 변경으로 번호가 한두 자리 바뀐 것도 바로 아래에 같이 나온다.
 * 「위치 순」은 창고마다 위치 이름 순서로 모아 보여 준다.
 * printTitle이 있으면 보고 있는 순서 그대로 인쇄하는 단추가 나온다.
 */
export default function PartsStockList({ parts, showCost = true, actions, printTitle }: { parts: ListedPart[]; showCost?: boolean; actions?: (part: ListedPart) => ReactNode; printTitle?: string }) {
  const [view, setView] = useState<"part" | "place">("part");
  const { rows, similarOf, ready, isPending, isError, refetch } = usePartStock(parts);
  const codes = useMemo(() => parts.map((p) => p.code), [parts]);
  const { data: supply } = useSupplyPrices(codes);
  if (parts.length === 0) return <p className="text-sm text-muted-foreground">선택한 부품이 없어요.</p>;
  const failed = isError && <div role="alert" className="text-sm text-destructive">재고를 불러오지 못했어요. <Button variant="ghost" size="sm" onClick={() => void refetch()}>다시 시도</Button></div>;
  if (!actions && (isPending || isError)) return failed || <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> 재고 확인 중…</p>;
  const allReady = parts.every((p) => ready(p.code));
  const print = async () => {
    // 인쇄 코드는 누를 때 받는다
    const { printHtmlDocument } = await import("@/lib/printInsuranceEstimate");
    printHtmlDocument(partsSheetHtml({ title: printTitle!, date: todayKst().replace(/-/g, "."), parts, rows, similarOf, view: parts.length > 1 ? view : "part" }));
  };

  return (
    <div className="space-y-2.5">
      {failed}
      {(parts.length > 1 || printTitle) && !isError && (
        <div className="flex items-center justify-between gap-2">
          {parts.length > 1 ? <Segmented<"part" | "place"> label="보는 방법" value={view} onChange={setView} options={[{ value: "part", label: "부품별" }, { value: "place", label: "위치 순" }]} /> : <span />}
          {printTitle && <Button type="button" variant="outline" className="h-11 shrink-0 gap-1.5 rounded-xl" disabled={!allReady} onClick={() => void print()}><Printer className="h-4 w-4" /> 인쇄</Button>}
        </div>
      )}
      {view === "place" && !isError ? (allReady ? <PlaceView parts={parts} rows={rows} similarOf={similarOf} />
        : <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> 재고 확인 중…</p>)
      : parts.map((p) => {
        const own = exactRows(p.code, rows);
        const branches = branchesOf(own);
        const total = branches.reduce((s, b) => s + b.qty, 0);
        const similar = similarOf(p.code);
        const nearQty = similar.reduce((s, x) => s + Math.max(0, x.total), 0);
        const price = partPriceOf(p.code, rows, supply);
        const cost = own.find((r) => r.purchase_price != null)?.purchase_price;
        const others = branches.filter((b) => !BRANCHES.includes(b.branch as (typeof BRANCHES)[number]));
        return (
          <div key={p.code} className="space-y-2 rounded-2xl border p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-sm font-semibold break-all">{p.code}</p>
                <p className="truncate text-xs text-muted-foreground" title={p.name ?? undefined}>{p.name || own[0]?.part_name || "부품명 미등록"}</p>
              </div>
              {actions?.(p)}
            </div>
            {isError ? null : !ready(p.code) ? <p role="status" className="flex items-center gap-2 py-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> 재고 확인 중…</p> : <>
              <div className="grid grid-cols-2 gap-2">
                {BRANCHES.map((b) => <BranchCell key={b} branch={b} at={branches.find((x) => x.branch === b)} />)}
                {others.map((b) => <BranchCell key={b.branch} branch={b.branch} at={b} />)}
              </div>
              {total <= 0 && nearQty > 0 && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">이 번호는 재고가 없고, 아래 번호로 {nearQty}개 있어요. 도면에서 맞는지 확인하고 쓰세요.</p>}
              <SimilarPartList similar={similar} />
              {(price || (showCost && cost != null)) && (
                <p className="text-xs text-muted-foreground">
                  {price && <>판매 <b className="font-semibold text-foreground tabular-nums">{won(price.price)}</b>{price.source === "공급가표" && " (공급가표 기준)"}</>}
                  {showCost && cost != null && <span className="tabular-nums">{price ? " · " : ""}매입 {won(cost)}</span>}
                </p>
              )}
            </>}
          </div>
        );
      })}
    </div>
  );
}
