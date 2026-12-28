import { useState } from "react";
import { Check, Truck } from "lucide-react";
import type { RepairNote } from "@/hooks/useRepairNotes";
import { dayWord, md } from "@/lib/boardJob";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { DayPick } from "./DayPick";

/** 조달 메모 한 줄의 「시켰는지 · 언제 오는지 · 왔는지」 */
export function NoteOrder({ note, busy, onSave, onArrived }: {
  note: RepairNote; busy: boolean; onSave: (orderedOn: string | null, expectedOn: string | null) => Promise<boolean>; onArrived: () => void;
}) {
  const [open, setOpen] = useState(false);
  const today = todayKst(), late = !!note.expected_on && note.expected_on < today;
  const save = async (orderedOn: string | null, expectedOn: string | null) => { if (await onSave(orderedOn, expectedOn)) setOpen(false); };
  const small = "min-h-10 rounded-lg border bg-background px-3 text-xs font-semibold hover:border-primary/50 disabled:opacity-50";
  if (open) return (
    <div className="mt-2 space-y-1.5 rounded-lg bg-background p-2.5">
      <p className="text-xs font-semibold">언제 온대요?</p>
      <DayPick label="부품 오는 날" value={note.expected_on} days={[1, 2, 3]} disabled={busy} onPick={(d) => void save(note.ordered_on ?? today, d)} />
      <div className="flex flex-wrap gap-x-3">
        <button type="button" disabled={busy} className="min-h-10 text-xs font-medium text-muted-foreground hover:underline" onClick={() => void save(note.ordered_on ?? today, null)}>날짜는 아직 몰라요</button>
        {note.ordered_on && <button type="button" disabled={busy} className="min-h-10 text-xs font-medium text-muted-foreground hover:underline" onClick={() => void save(null, null)}>안 시켰어요</button>}
        <button type="button" className="min-h-10 text-xs font-medium text-muted-foreground hover:underline" onClick={() => setOpen(false)}>닫기</button>
      </div>
    </div>
  );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {note.ordered_on ? (
        <button type="button" onClick={() => setOpen(true)} title={`${md(note.ordered_on)} 주문${note.ordered_by ? ` · ${note.ordered_by}` : ""}`}
          className={cn("inline-flex min-h-10 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold", late ? "bg-red-500/15 text-red-700 dark:text-red-300" : "bg-sky-500/15 text-sky-800 dark:text-sky-200")}>
          <Truck className="h-3.5 w-3.5" />{note.expected_on ? late ? `${md(note.expected_on)} 온다더니 안 왔어요` : `${dayWord(note.expected_on, today)} 와요` : "시켰어요 · 날짜 모름"}
        </button>
      ) : <button type="button" className={small} onClick={() => setOpen(true)}>주문했어요</button>}
      <button type="button" className={cn(small, "inline-flex items-center gap-1")} disabled={busy} onClick={onArrived}><Check className="h-3.5 w-3.5" />{note.ordered_on ? "왔어요" : "구했어요"}</button>
    </div>
  );
}
