import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { CountStore } from "@/lib/countStore";
import { leftOf, type PlanColumn, type StockCount } from "@/lib/stockCount";
import { colName } from "./CountRun";
import { n, useCountAction } from "./countData";

/** 실사 마치기: 안 센 열을 보여 주고, 남았으면 이유를 받는다 */
export function CloseDialog({ count, plan, store, onClose }: { count: StockCount; plan: PlanColumn[]; store: CountStore; onClose: () => void }) {
  const [note, setNote] = useState("");
  const act = useCountAction();
  const rows = plan.map((c) => ({ col: c.key, left: leftOf(c.codes, store.done), all: c.codes.length })).filter((c) => c.left > 0);
  const left = rows.reduce((k, r) => k + r.left, 0), total = plan.reduce((k, c) => k + c.codes.length, 0);
  const wait = store.unsent.length > 0, ok = !wait && (left === 0 || note.trim().length >= 2);
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !act.isPending) onClose(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>{count.branch} 재고 실사 마치기</DialogTitle>
          <DialogDescription>{wait ? "아직 저장되지 않은 것이 있어요. 저장이 끝난 다음 마쳐 주세요." : left ? `아직 안 센 부품이 ${n(left)}개 있어요. 그래도 마치려면 이유를 적어 주세요.` : `부품 ${n(total)}개를 모두 셌어요. 마치면 더 고칠 수 없고, 필요하면 다시 열 수 있어요.`}</DialogDescription>
        </DialogHeader>
        {rows.length > 0 && (
          <ul className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto" aria-label="안 센 열">
            {rows.map((r) => <li key={r.col} className="rounded-lg border px-2.5 py-1.5 text-sm"><b>{colName(r.col)}</b> <span className="text-muted-foreground">{r.left === r.all ? "하나도 안 셈" : `${n(r.left)}개`}</span></li>)}
          </ul>
        )}
        {left > 0 && <label className="block text-sm font-medium">왜 여기서 마쳐요?<Textarea value={note} maxLength={300} rows={3} onChange={(e) => setNote(e.target.value)} placeholder="예: 나머지 열은 내년 상반기에 세기로 함" className="mt-1.5" /></label>}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-12 rounded-xl" onClick={onClose} disabled={act.isPending}>더 셀게요</Button>
          <Button className="h-12 rounded-xl" disabled={!ok || act.isPending}
            onClick={() => act.mutate({ name: "close_stock_count", args: { p: { id: count.id, left, total, note: note.trim(), left_columns: rows.map((r) => ({ col: r.col, left: r.left })) } }, done: "재고 실사를 마쳤어요" }, { onSuccess: () => { void store.refresh(); onClose(); } })}>마치기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
