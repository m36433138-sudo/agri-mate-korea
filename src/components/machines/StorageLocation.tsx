import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MapPin, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { STORAGE_LOCATIONS, storageLocationForSave } from "@/lib/storageLocation";
import { cn } from "@/lib/utils";

const MAIN = STORAGE_LOCATIONS as readonly string[];

/**
 * 보관 위치 고르기: 주로 쓰는 세 곳은 칩, 그 밖은 「직접 적기」.
 * 고른 칩을 다시 누르면 비운다.
 */
export function StorageLocationChips({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const saved = storageLocationForSave(value);
  const custom = !!value && !MAIN.includes(saved ?? "");
  const [typing, setTyping] = useState(custom);
  useEffect(() => { if (custom) setTyping(true); }, [custom]);

  const chip = (on: boolean, label: string, onClick: () => void) => (
    <button key={label} type="button" disabled={disabled} onClick={onClick} aria-pressed={on}
      className={cn("h-9 px-3 rounded-full border text-sm whitespace-nowrap transition-colors disabled:opacity-60",
        on ? "border-primary bg-primary/10 text-primary font-semibold" : "bg-card text-muted-foreground hover:text-foreground")}>
      {label}
    </button>
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {MAIN.map((k) => chip(!typing && saved === k, k, () => { setTyping(false); onChange(saved === k ? "" : k); }))}
        {chip(typing, "직접 적기", () => { if (typing) { setTyping(false); onChange(""); } else { setTyping(true); onChange(custom ? value : ""); } })}
      </div>
      {typing && (
        <Input value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} maxLength={40} autoFocus
          placeholder="예: 장흥 얀마 뒤 창고" aria-label="보관 위치 직접 적기" />
      )}
    </div>
  );
}

/** 목록·카드에 붙이는 작은 위치 표시 */
export function StorageLocationBadge({ value, className }: { value: string | null | undefined; className?: string }) {
  const v = storageLocationForSave(value);
  if (!v) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-xs font-semibold text-sky-800 dark:text-sky-200 whitespace-nowrap", className)}>
      <MapPin className="h-3 w-3" />{v}
    </span>
  );
}

/** 보관 위치만 바꾸기 (재고중 기계, 직원 누구나 — DB 함수가 확인한다) */
export function useSetStorageLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ machineId, location }: { machineId: string; location: string | null }) => {
      const { data, error } = await (supabase as any).rpc("set_machine_storage_location", { p_machine_id: machineId, p_location: location });
      if (error) throw new Error(error.message);
      return (data as string | null) ?? null;
    },
    onSuccess: (_saved, { machineId }) => {
      for (const k of [["machine", machineId], ["machines"], ["used-listings"], ["stock-machines-board"], ["board-stock-machines"], ["sell-picker"]]) qc.invalidateQueries({ queryKey: k });
    },
  });
}

/**
 * 기계 상세의 보관 위치: 재고중일 때만 보인다. 눌러서 바로 바꾼다.
 */
export function MachineStorageLocation({ machineId, value }: { machineId: string; value: string | null | undefined }) {
  const [open, setOpen] = useState(false);
  const shown = storageLocationForSave(value);
  return (
    <>
      {shown ? (
        <button type="button" onClick={() => setOpen(true)}
          className="mt-1 ml-1 inline-flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/10 px-2.5 py-0.5 text-sm font-semibold text-sky-800 dark:text-sky-200 hover:bg-sky-500/20 print:border-0 print:bg-transparent print:px-0 print:text-black"
          aria-label={`보관 위치 ${shown} 바꾸기`}>
          <MapPin className="h-3.5 w-3.5" />{shown}<Pencil className="h-3 w-3 opacity-60 print:hidden" />
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)}
          className="mt-1 ml-1 inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-primary print:hidden">
          <Plus className="h-3 w-3" /> 보관 위치 적기
        </button>
      )}
      <StorageLocationDialog open={open} onOpenChange={setOpen} machineId={machineId} value={shown ?? ""} />
    </>
  );
}

export function StorageLocationDialog({ open, onOpenChange, machineId, value, title }: {
  open: boolean; onOpenChange: (v: boolean) => void; machineId: string; value: string; title?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => { if (open) setText(value); }, [open, value]);
  const save = useSetStorageLocation();
  const next = storageLocationForSave(text);
  const changed = (next ?? "") !== value;
  const run = (loc: string | null) => save.mutate({ machineId, location: loc }, {
    onSuccess: (saved) => { toast.success(saved ? `보관 위치: ${saved}` : "보관 위치를 지웠어요"); onOpenChange(false); },
    onError: (e: Error) => toast.error("보관 위치를 저장하지 못했어요", { description: e.message }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><MapPin className="h-4 w-4 text-sky-600" /> {title ?? "보관 위치"}</DialogTitle>
          <DialogDescription>이 재고 기계가 지금 어디 있는지 골라 주세요. 기계를 옮기면 여기만 바꾸면 돼요. 팔리면 저절로 지워져요.</DialogDescription>
        </DialogHeader>
        <StorageLocationChips value={text} onChange={setText} disabled={save.isPending} />
        <DialogFooter className="gap-2 sm:gap-2">
          {value && (
            <Button type="button" variant="ghost" className="sm:mr-auto text-muted-foreground" disabled={save.isPending} onClick={() => run(null)}>지우기</Button>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button type="button" disabled={!changed || !next || save.isPending} onClick={() => run(next)}>{save.isPending ? "저장 중…" : "저장"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
