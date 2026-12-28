import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** 이유를 꼭 적어야 하는 확인 창 (되돌리기, 건너뛰기, 그만두기) */
export function ReasonDialog({ title, hint, label, button, busy, onClose, onSubmit }: {
  title: string; hint: string; label: string; button: string; busy?: boolean; onClose: () => void; onSubmit: (reason: string) => void;
}) {
  const [text, setText] = useState("");
  const ok = text.trim().length >= 2;
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !busy) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md">
        <DialogHeader className="text-left"><DialogTitle>{title}</DialogTitle><DialogDescription>{hint}</DialogDescription></DialogHeader>
        <label className="space-y-1.5 text-sm font-medium">{label}<Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={3} className="mt-1.5" /></label>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11 rounded-xl" onClick={onClose} disabled={busy}>닫기</Button>
          <Button className="h-11 rounded-xl" disabled={!ok || busy} onClick={() => onSubmit(text.trim())}>{button}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
