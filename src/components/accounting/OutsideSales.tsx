import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, CircleAlert } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/page/PageParts";
import { formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { AssignBuyerDialog } from "@/components/sales/AssignBuyerDialog";
import { Note, Retry } from "@/components/accounting/AccParts";
import { won } from "@/components/used/usedData";
import { useUserRole } from "@/hooks/useUserRole";
import { callRpc } from "@/lib/callRpc";
import { OUTSIDE_HINT, OUTSIDE_KIND_LABEL, outsideLink, outsideTotals, type AssignTarget, type OutsideRow, type OutsideSales } from "@/lib/outsideSales";
import { cn } from "@/lib/utils";

const useOutsideSales = (enabled = true) =>
  useQuery({ queryKey: ["outside-sales"], enabled, staleTime: 60_000, queryFn: () => callRpc<OutsideSales>("outside_sales", { p_from: null, p_to: null }) });

/** 세무·마감 아래 한 줄: 장부에 안 들어간 거래가 있을 때만 보인다 */
export function OutsideSalesNote({ onOpen }: { onOpen: () => void }) {
  const { data } = useOutsideSales();
  const t = data && outsideTotals(data.rows);
  if (!t?.outside.n) return null;
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-left text-sm text-amber-900 dark:text-amber-200">
      <CircleAlert className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">장부에 안 들어간 거래가 <b>{t.outside.n}건 · {won(t.outside.amount)}</b> 있어요. 매출·부가세 숫자에 빠져 있어요.</span>
      <ChevronRight className="h-4 w-4 shrink-0" />
    </button>
  );
}

/** 장부에 안 들어간 거래 목록 (/accounting?outside=1): 하나씩 보고 고른다. 저절로 넣지 않는다 */
export function OutsideSalesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { isAdmin, hasPermission } = useUserRole();
  const canMachine = isAdmin || hasPermission("add_machines") || hasPermission("edit_machines");
  const canPart = isAdmin || hasPermission("manage_part_sales") || hasPermission("manage_receivables");
  const { data, error, isFetching, refetch } = useOutsideSales(open);
  const [view, setView] = useState<OutsideRow["state"]>("outside");
  const [pick, setPick] = useState<AssignTarget | null>(null);
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => r.state === view), [data, view]);
  const t = outsideTotals(data?.rows ?? []);
  const target = (r: OutsideRow): AssignTarget => ({
    kind: r.kind as "machine" | "part_sale", id: r.id, machineId: r.machine_id, title: r.label, date: r.sale_date, amount: r.amount, buyer: r.buyer,
    walkin: r.state === "walkin", branch: r.branch, method: r.method, suggest: r.suggest_id ? { id: r.suggest_id, name: r.suggest_name ?? "" } : null,
  });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={cn("sm:max-w-2xl max-h-[92vh] flex flex-col", formDialogContentClass)} onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className="pr-10 max-sm:pt-[max(0.75rem,var(--sat))] space-y-1 text-left">
            <DialogTitle className="text-lg">장부에 안 들어간 거래</DialogTitle>
            <DialogDescription className="text-xs">{data ? `장부 전환일(${data.switch_date}) 뒤에 있었던 거래예요.` : "불러오는 중..."} 하나씩 보고 어디에 적을지 골라 주세요. 저절로 들어가지 않아요.</DialogDescription>
          </div>
          <div className={`flex-1 overflow-y-auto space-y-3 pb-4 ${formDialogBodyClass}`}>
            <Segmented label="장부 상태" value={view} onChange={(v) => setView(v as OutsideRow["state"])}
              options={[{ value: "outside", label: `장부에 없음 ${t.outside.n}` }, { value: "walkin", label: `현장 손님 장부 ${t.walkin.n}` }]} />
            {error ? <Retry busy={isFetching} onRetry={() => void refetch()}>불러오지 못했어요: {(error as Error).message}</Retry>
              : !data ? <p className="py-8 text-center text-sm text-muted-foreground">불러오는 중...</p>
              : !rows.length ? <p className="py-8 text-center text-sm text-muted-foreground">{view === "outside" ? "장부에 빠진 거래가 없어요." : "현장 손님 장부에 적힌 판매가 없어요."}</p>
              : (
                <ul className="divide-y rounded-2xl border">
                  {rows.map((r) => {
                    const sale = r.kind === "machine" || r.kind === "part_sale";
                    const can = r.kind === "machine" ? canMachine : canPart;
                    return (
                      <li key={`${r.kind}-${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
                        <div className="min-w-0 flex-1 basis-52 space-y-0.5">
                          <p className="text-xs text-muted-foreground">{[OUTSIDE_KIND_LABEL[r.kind], r.sale_date, r.branch].filter(Boolean).join(" · ")}</p>
                          <p className="text-sm font-semibold break-words">{r.label}</p>
                          <p className="text-xs text-muted-foreground break-words">{[r.why, r.buyer?.trim() && `적어 둔 이름 ${r.buyer.trim()}`, r.method && `받은 방법 ${r.method}`].filter(Boolean).join(" · ")}</p>
                          {r.state === "outside" && <p className="text-xs text-muted-foreground">{OUTSIDE_HINT[r.kind]}</p>}
                        </div>
                        <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-between">
                          <b className="text-sm tabular-nums">{won(r.amount)}</b>
                          {sale
                            ? <Button size="sm" variant="outline" className="h-10 rounded-xl" disabled={!can} title={can ? undefined : r.kind === "machine" ? "기계 등록·수정 권한이 있어야 해요" : "부품 판매 등록 권한이 있어야 해요"} onClick={() => setPick(target(r))}>구매자 정하기</Button>
                            : <Button size="sm" variant="outline" className="h-10 rounded-xl" asChild><Link to={outsideLink(r)}>{r.kind === "insurance" ? "청구하러 가기" : "기계 보기"}</Link></Button>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            {data?.closed_through && <Note>{data.closed_through}까지는 마감했어요. 그 안의 거래를 넣으려면 월마감에서 먼저 다시 열어 주세요.</Note>}
            <Note>현장 손님 장부는 누군지 모르는 손님에게 그 자리에서 다 받고 판 것을 지점마다 모아 적는 곳이에요. 나중에 누군지 알게 되면 여기서 고객에게 이을 수 있어요.</Note>
          </div>
        </DialogContent>
      </Dialog>
      {pick && <AssignBuyerDialog open onOpenChange={(v) => !v && setPick(null)} target={pick} />}
    </>
  );
}
