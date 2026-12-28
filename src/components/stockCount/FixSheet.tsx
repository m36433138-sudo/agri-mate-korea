import { useState } from "react";
import { MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { SaveItem } from "@/lib/countStore";
import { locProblem, ro, tidyLoc, type CountPart } from "@/lib/stockCount";
import { cn } from "@/lib/utils";
import { LocInput, NumberPad } from "./Inputs";
import { n } from "./countData";

export const sheetClass = "mx-auto max-h-[92dvh] max-w-lg overflow-y-auto rounded-t-3xl p-4 pb-[calc(var(--sab)+1rem)] data-[state=open]:duration-200 [&>[data-sheet-close]]:hidden";
export function SheetTop({ title, sub, onClose }: { title: string; sub: string; onClose: () => void }) {
  return (
    <div className="mb-3 flex items-start gap-2">
      <div className="min-w-0 flex-1"><SheetTitle className="break-all text-xl font-bold leading-tight">{title}</SheetTitle><SheetDescription className="line-clamp-2 break-keep text-[15px]">{sub}</SheetDescription></div>
      <Button variant="ghost" size="icon" aria-label="닫기" className="-mr-1 -mt-1 h-11 w-11 shrink-0" onClick={onClose}><X className="h-5 w-5" /></Button>
    </div>
  );
}

/** 저장 버튼에 무엇을 하는지 그대로 쓴다 */
export function fixLabel(p: CountPart, qty: number, main: string | null, sub: string | null): string {
  const q = qty !== p.qty, m = (main ?? "") !== (p.main ?? ""), s = (sub ?? "") !== (p.sub ?? "");
  const where = m ? (main ? `${ro(main)} ${p.main ? "옮기기" : "적기"}` : "위치 지우기") : s ? "둘째 위치 고치기" : "";
  if (q && where) return `${qty === 0 ? "0개로" : `${n(qty)}개로`} 고치고 ${where}`;
  return q ? (qty === 0 ? "없어요 (0개로)" : `${n(qty)}개로 고치기`) : where || "맞아요";
}

/** 수량·위치 고치기 (아래에서 올라오는 창) */
export function FixSheet({ part: p, spot, start, spots, onClose, onSave }: {
  part: CountPart; spot: string; start: "qty" | "loc"; spots: string[]; onClose: () => void; onSave: (item: SaveItem) => void;
}) {
  const [tab, setTab] = useState(start);
  const [qty, setQty] = useState(Math.max(0, p.qty));
  const [fresh, setFresh] = useState(true);
  const [main, setMain] = useState(p.main ?? ""), [sub, setSub] = useState(p.sub ?? "");
  const [two, setTwo] = useState(!!p.sub), [memo, setMemo] = useState(""), [note, setNote] = useState(false);
  const [tall, setTall] = useState(false); // 글자판이 올라와도 추천 자리와 저장 단추가 보이게 창을 키운다
  const m = tidyLoc(main), s = two ? tidyLoc(sub) : null;
  const problem = (m !== p.main && locProblem(main)) || (s !== p.sub && two && locProblem(sub)) || null;
  const pick = (id: "qty" | "loc", title: string, was: string, now: string) => (
    <button type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={cn("min-w-0 rounded-2xl border-2 px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === id ? "border-primary bg-primary/5" : "border-border")}>
      <span className="block text-xs text-muted-foreground">{title}</span>
      <span className="block truncate text-lg font-bold tabular-nums">{was === now ? now : <><span className="font-medium text-muted-foreground">{was} → </span>{now}</>}</span>
    </button>
  );
  return (
    <Sheet open onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="bottom" className={cn(sheetClass, tall && "h-[92dvh]")} onFocusCapture={(e) => { if (e.target instanceof HTMLInputElement) setTall(true); }} onOpenAutoFocus={(e) => e.preventDefault()}>
        <SheetTop title={p.code} sub={p.name} onClose={onClose} />
        <div className="mb-4 grid grid-cols-2 gap-2">
          {pick("qty", "수량", `${n(p.qty)}개`, `${n(qty)}개`)}
          {pick("loc", "위치", p.main ?? "없음", m ?? "없음")}
        </div>
        {tab === "qty" ? <NumberPad value={qty} fresh={fresh} onChange={(v) => { setQty(v); setFresh(false); }} /> : (
          <div className="space-y-4">
            <LocInput id="fix-main" label="어디에 있어요?" value={main} onChange={setMain} spots={spots} near={p.main ?? spot} autoFocus={!p.main} />
            {two ? <LocInput id="fix-sub" label="둘째 위치" value={sub} onChange={setSub} spots={spots} near={p.sub} />
              : <Button variant="outline" className="h-11 gap-1.5 rounded-xl" onClick={() => setTwo(true)}><MapPin className="h-4 w-4" />두 군데에 있어요</Button>}
          </div>
        )}
        {note ? <Input aria-label="메모" autoFocus value={memo} maxLength={200} onChange={(e) => setMemo(e.target.value)} placeholder="메모 (예: 포장이 뜯어져 있음)" className="mt-4 h-11 rounded-xl" />
          : <button type="button" onClick={() => setNote(true)} className="mt-2 min-h-10 text-sm text-muted-foreground underline underline-offset-4">메모 적기</button>}
        <Button className="mt-3 h-14 w-full rounded-2xl text-lg font-bold" disabled={!!problem}
          onClick={() => onSave({ code: p.code, name: p.name, seen: { q: p.qty, m: p.main, s: p.sub }, qty, main: m, sub: s, spot: spot || null, memo: memo.trim() || undefined })}>
          {fixLabel({ ...p }, qty, m, s)}
        </Button>
        {problem && <p className="mt-2 text-center text-sm text-destructive">{problem}</p>}
      </SheetContent>
    </Sheet>
  );
}
