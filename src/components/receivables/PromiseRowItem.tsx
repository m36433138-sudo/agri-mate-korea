import { callRpc } from "@/lib/callRpc";
import { saveErrorText, useEditKey } from "@/lib/saveKey";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateReceivables, kstToday } from "@/components/receivables/receivableData";
import { STATE_LABEL, STATE_TONE, type PromiseView } from "@/lib/promises";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const dayLabel = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} (${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;

/** 약속 한 줄: 날짜·고객·금액·받은 돈·상태, ⋯ 에서 미루기·취소 */
export function PromiseRowItem({ v, showCustomer = true }: { v: PromiseView & { customers?: { id: string; name: string } | null }; showCustomer?: boolean }) {
  const qc = useQueryClient();
  const [moving, setMoving] = useState(false);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const editKey = useEditKey();
  const open = v.status === "open" && v.received < v.amount;
  const left = Math.max(0, v.amount - v.received);

  const act = async (fn: () => Promise<{ error: { message: string } | null }>, msg: string) => {
    setBusy(true);
    try {
      const { error } = await fn();
      if (error) throw new Error(error.message);
      toast.success(msg);
      invalidateReceivables(qc);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const move = () => act(async () => {
    // 옛 약속을 「미룸」으로 바꾸는 것과 새 약속을 한 거래로 (0156): 반만 되어 약속이 사라지지 않는다
    const body = { id: v.id, to, amount: left };
    try { await callRpc("move_promise", { p: { client_key: editKey(body), ...body } }); editKey.done(); return { error: null }; } catch (e) { return { error: { message: saveErrorText(e) } }; }
  }, "약속을 미뤘어요").then(() => { setMoving(false); setTo(""); });

  return (
    <li className="px-3 py-2.5 space-y-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={cn("text-sm font-semibold tabular-nums", v.state === "missed" && "text-destructive")}>{dayLabel(v.promised_on)}</span>
            {showCustomer && v.customers && <Link to={`/customers/${v.customer_id}`} className="text-sm font-semibold hover:text-primary truncate">{v.customers.name}</Link>}
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATE_TONE[v.state])}>{STATE_LABEL[v.state]}</span>
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {v.note ? `${v.note} · ` : ""}{v.made_on.slice(5)} {v.created_by_name ?? ""} 적음{v.doneOn ? ` · ${v.doneOn.slice(5)} 다 받음` : ""}
          </p>
        </div>
        <div className="text-right shrink-0 tabular-nums">
          <p className={cn("font-bold", v.status !== "open" && "line-through text-muted-foreground")}>{won(v.amount)}</p>
          {v.status === "open" && v.received > 0 && v.received < v.amount && <p className="text-[11px] text-muted-foreground">받음 {won(v.received)}</p>}
        </div>
        {v.status === "open" && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label="약속 더 보기" disabled={busy}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {open && <DropdownMenuItem onClick={() => setMoving(true)}>날짜 미루기</DropdownMenuItem>}
              <DropdownMenuItem onClick={() => act(() => db.from("receivable_promises").update({ status: "cancelled" }).eq("id", v.id), "약속을 취소했어요")}>약속 취소</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {moving && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 p-2">
          <span className="text-xs">남은 {won(left)}을</span>
          <Input type="date" className="h-9 w-40" value={to} min={kstToday()} onChange={(e) => setTo(e.target.value)} />
          <span className="text-xs">까지로</span>
          <Button size="sm" onClick={move} disabled={!to || busy}>미루기</Button>
          <Button size="sm" variant="ghost" onClick={() => setMoving(false)}>그만</Button>
        </div>
      )}
    </li>
  );
}
