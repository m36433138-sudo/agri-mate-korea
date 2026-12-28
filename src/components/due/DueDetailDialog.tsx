import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarPlus, Check, ExternalLink, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Chip } from "@/components/bank/BankParts";
import { DUE_TONE_STYLE, dayLabel, dueTone, moveChoices, repeatLabel, shiftedNote, whenLabel, whoLabel, type DueItem } from "@/lib/due";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { useDueActions } from "./dueData";

/** 기한 하나: 끝냄 · 미루기 · 해당 없음 · 고치기. 저절로 모인 것(대출·차량 등)은 그 화면에서 끝낸다 */
export function DueDetailDialog({ item, onClose, onEdit }: { item: DueItem; onClose: () => void; onEdit: () => void }) {
  const today = todayKst();
  const [mode, setMode] = useState<"view" | "done" | "move" | "skip" | "delete">("view");
  const [on, setOn] = useState(today);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const { status, move, remove, busy } = useDueActions(onClose);
  const open = item.status === "todo";
  const law = item.kind === "rule" && !item.can_move;
  const facts: [string, string][] = [
    ["언제까지", `${dayLabel(item.due_on, today)}${open ? ` · ${whenLabel(item.days)}` : ""}`],
    ...(item.repeat ? [["되풀이", repeatLabel(item.repeat, item.legal_on)] as [string, string]] : []),
    ["누가", whoLabel(item)],
    ["알림", item.notify_days ? `${item.notify_days}일 전부터 아침에` : "그날 아침에"],
    ...(item.by ? [["적은 사람", item.by] as [string, string]] : []),
  ];
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl max-sm:w-[calc(100vw-1.5rem)] sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-start gap-2 pr-6 leading-snug"><span className="min-w-0 break-words">{item.title}</span></DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-1.5">
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-bold", DUE_TONE_STYLE[open ? dueTone(item.days) : "later"])}>{open ? whenLabel(item.days) : item.status === "done" ? "끝냄" : "해당 없음"}</span>
            {item.area}
          </DialogDescription>
        </DialogHeader>
        <dl className="space-y-1.5 text-sm">
          {facts.map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-20 shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 flex-1 break-words">{v}</dd></div>)}
          {!open && item.done_on && <div className="flex gap-3"><dt className="w-20 shrink-0 text-muted-foreground">끝낸 날</dt><dd>{dayLabel(item.done_on, today)}{item.done_by ? ` · ${item.done_by}` : ""}</dd></div>}
        </dl>
        {shiftedNote(item) && <p className="text-xs text-muted-foreground">{shiftedNote(item)}예요.</p>}
        {!!item.moved && item.moved_from && <p className="text-xs text-muted-foreground">{item.moved}번 미뤘어요 (앞 날짜 {dayLabel(item.moved_from)}).</p>}
        {item.hint && <p className="rounded-xl bg-muted/60 px-3 py-2 text-[13px]">{item.hint}</p>}
        {item.note && <p className="whitespace-pre-wrap break-words rounded-xl bg-muted/60 px-3 py-2 text-[13px]">{item.note}</p>}
        {item.done_note && <p className="whitespace-pre-wrap break-words rounded-xl bg-muted/60 px-3 py-2 text-[13px]">{item.done_note}</p>}
        {item.source_url && <a href={item.source_url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 text-xs text-muted-foreground underline underline-offset-2">근거 보기{item.law ? ` (${item.law})` : ""} <ExternalLink className="h-3 w-3" /></a>}

        {mode === "done" ? (
          <div className="space-y-3 rounded-2xl border p-3">
            <div className="space-y-1"><Label htmlFor="due-done">언제 끝냈나요</Label><Input id="due-done" type="date" max={today} value={on} onChange={(e) => setOn(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="due-memo">남길 말 (선택)</Label><Input id="due-memo" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="예: 세무사가 신고함" /></div>
            <div className="flex gap-2"><Button variant="outline" className="h-11 flex-1" onClick={() => setMode("view")}>뒤로</Button><Button className="h-11 flex-1" disabled={busy || !on || on > today} onClick={() => status.mutate({ item, to: "done", note, on })}>끝냄</Button></div>
          </div>
        ) : mode === "move" ? (
          <div className="space-y-3 rounded-2xl border p-3">
            <Label htmlFor="due-to">언제로 미룰까요</Label>
            <div className="flex flex-wrap gap-1.5">{moveChoices(item.due_on, today).map((c) => <Chip key={c.label} on={to === c.date} onClick={() => setTo(c.date)}>{c.label} 뒤 · {Number(c.date.slice(5, 7))}/{Number(c.date.slice(8))}</Chip>)}</div>
            <Input id="due-to" type="date" min={today} value={to} onChange={(e) => setTo(e.target.value)} />
            <Input aria-label="왜 미루는지 (선택)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="왜 미루는지 (선택)" />
            <div className="flex gap-2"><Button variant="outline" className="h-11 flex-1" onClick={() => setMode("view")}>뒤로</Button><Button className="h-11 flex-1" disabled={busy || !to || to <= item.due_on || to < today} onClick={() => move.mutate({ item, to, why: note })}>미루기</Button></div>
          </div>
        ) : mode === "skip" ? (
          <div className="space-y-3 rounded-2xl border p-3">
            <Label htmlFor="due-why">왜 안 해도 되나요</Label>
            <Input id="due-why" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="예: 이번에는 고지서가 안 옴" />
            <div className="flex gap-2"><Button variant="outline" className="h-11 flex-1" onClick={() => setMode("view")}>뒤로</Button><Button className="h-11 flex-1" disabled={busy || note.trim().length < 2} onClick={() => status.mutate({ item, to: "skip", note })}>해당 없음</Button></div>
          </div>
        ) : mode === "delete" ? (
          <div className="space-y-3 rounded-2xl border p-3">
            <p className="text-sm">이 기한을 지울까요? {item.repeat ? "앞으로 되풀이되지도 않아요." : ""}</p>
            <div className="flex gap-2"><Button variant="outline" className="h-11 flex-1" onClick={() => setMode("view")}>뒤로</Button><Button variant="destructive" className="h-11 flex-1" disabled={busy} onClick={() => remove.mutate(item)}>지우기</Button></div>
          </div>
        ) : open ? (
          <div className="space-y-2">
            <div className="flex gap-2">
              <Button className="h-12 flex-1 gap-1.5 text-base" onClick={() => setMode("done")}><Check className="h-5 w-5" />끝냄</Button>
              {!law && <Button variant="outline" className="h-12 flex-1 gap-1.5 text-base" onClick={() => setMode("move")}><CalendarPlus className="h-5 w-5" />미루기</Button>}
            </div>
            {item.url && <Button asChild variant="outline" className="h-11 w-full"><Link to={item.url}>하는 화면으로 가기</Link></Button>}
            {law && <p className="text-xs text-muted-foreground">법으로 정한 날이라 미룰 수 없어요. 늦었으면 끝낸 날을 적고 끝내 주세요.</p>}
            <div className="flex flex-wrap gap-x-1">
              <Button variant="ghost" className="h-11 px-3 text-muted-foreground" onClick={() => setMode("skip")}>해당 없음</Button>
              {item.can_edit && <Button variant="ghost" className="h-11 gap-1 px-3 text-muted-foreground" onClick={onEdit}><Pencil className="h-4 w-4" />고치기</Button>}
              {item.can_edit && <Button variant="ghost" className="h-11 gap-1 px-3 text-muted-foreground" onClick={() => setMode("delete")}><Trash2 className="h-4 w-4" />지우기</Button>}
            </div>
          </div>
        ) : (
          <Button variant="outline" className="h-11 w-full gap-1.5" disabled={busy} onClick={() => status.mutate({ item, to: "todo" })}><RotateCcw className="h-4 w-4" />안 끝났어요 (되돌리기)</Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
