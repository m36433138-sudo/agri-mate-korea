import { useMemo, useState } from "react";
import { HandCoins, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchField, ShowMore } from "@/components/page/PageParts";
import { AdvanceDialog, type AdvanceMode } from "@/components/receivables/AdvanceDialog";
import { AdvanceItem, isOldAdvance, OLD_DAYS } from "@/components/receivables/AdvanceItem";
import { leftOf, useAdvances, type Advance } from "@/components/receivables/advanceData";

/** 미수금 관리 「맡아 둔 계약금」: 아직 쓰지도 돌려주지도 않은 계약금 모두 */
export function AdvancesBoard({ canManage }: { canManage: boolean }) {
  const { data: rows, isLoading, error, refetch } = useAdvances(null, { all: true });
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(50);
  const [open, setOpen] = useState<{ mode: AdvanceMode; customer: { id: string; name: string } | null; advances: Advance[] } | null>(null);
  const list = useMemo(() => {
    const t = q.trim();
    return (rows ?? []).filter((a) => !t || [a.customer, a.purpose, a.machine, a.note].some((v) => (v ?? "").includes(t)));
  }, [rows, q]);
  const old = (rows ?? []).filter(isOldAdvance).length;
  const start = (mode: AdvanceMode, a: Advance) => setOpen({ mode, customer: { id: a.customer_id, name: a.customer }, advances: [a] });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-2xl font-extrabold tabular-nums">{rows ? `${leftOf(rows).toLocaleString("ko-KR")}원` : "–"}</p>
          <p className="text-sm text-muted-foreground">손님 돈을 {rows?.length ?? 0}건 맡아 두고 있어요{old > 0 ? ` · ${OLD_DAYS}일 넘은 것 ${old}건` : ""}</p>
        </div>
        {canManage && <Button className="h-11 rounded-xl px-5 gap-1" onClick={() => setOpen({ mode: "add", customer: null, advances: [] })}><Plus className="h-4 w-4" />계약금 받기</Button>}
      </div>
      {(rows?.length ?? 0) > 5 && <SearchField value={q} onChange={setQ} placeholder="고객·기계·메모로 찾기" className="max-w-md" />}
      {error ? (
        <div className="rounded-2xl border border-destructive/40 p-4 text-sm space-y-2"><p className="text-destructive">계약금을 불러오지 못했어요: {(error as Error).message}</p><Button size="sm" variant="outline" onClick={() => void refetch()}>다시 불러오기</Button></div>
      ) : isLoading ? <Skeleton className="h-28 rounded-2xl" /> : list.length === 0 ? (
        <div className="rounded-3xl border border-dashed p-8 text-center text-sm text-muted-foreground space-y-1">
          <HandCoins className="mx-auto h-6 w-6" /><p>{q.trim() ? "찾는 계약금이 없어요" : "맡아 둔 계약금이 없어요"}</p>
          {!q.trim() && <p className="text-xs">기계를 팔기 전에 미리 받은 돈은 여기 적어 두면 미수금과 섞이지 않아요.</p>}
        </div>
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2">{list.slice(0, shown).map((a) => <AdvanceItem key={a.id} a={a} canManage={canManage} showCustomer onUse={() => start("use", a)} onRefund={() => start("refund", a)} />)}</ul>
      )}
      <ShowMore shown={Math.min(shown, list.length)} total={list.length} onMore={() => setShown((n) => n + 50)} />
      {open && <AdvanceDialog mode={open.mode} customer={open.customer} advances={open.advances} onClose={() => setOpen(null)} />}
    </div>
  );
}
