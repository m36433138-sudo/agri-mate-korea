import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Pencil, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { keyNumberForSave } from "@/lib/machineValidation";

/**
 * 기계 상세의 키 번호: 열쇠·키 봉투에 적힌 번호(예: A5127).
 * 고칠 수 있는 사람은 눌러서 바로 적거나 고친다 (기계 정보 수정 창을 열지 않아도 된다).
 */
export function MachineKeyNumber({ machineId, value, canEdit }: { machineId: string; value: string | null | undefined; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const shown = (value ?? "").trim();

  if (!shown && !canEdit) return null;
  return (
    <>
      {shown ? (
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setOpen(true)}
          className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-sm font-semibold text-amber-800 dark:text-amber-200 enabled:hover:bg-amber-500/20 disabled:cursor-default print:border-0 print:bg-transparent print:px-0 print:text-black"
          aria-label={canEdit ? `키 번호 ${shown} 고치기` : `키 번호 ${shown}`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          <span className="shrink-0">키 번호</span> <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{shown}</span>
          {canEdit && <Pencil className="h-3 w-3 opacity-60 print:hidden" />}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-1 inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-primary print:hidden"
        >
          <Plus className="h-3 w-3" /> 키 번호 적기
        </button>
      )}
      {canEdit && <KeyNumberDialog open={open} onOpenChange={setOpen} machineId={machineId} value={shown} />}
    </>
  );
}

function KeyNumberDialog({ open, onOpenChange, machineId, value }: { open: boolean; onOpenChange: (v: boolean) => void; machineId: string; value: string }) {
  const qc = useQueryClient();
  const [text, setText] = useState(value);
  useEffect(() => { if (open) setText(value); }, [open, value]);

  const save = useMutation({
    mutationFn: async (next: string | null) => {
      const { error } = await supabase.from("machines").update({ key_number: next }).eq("id", machineId);
      if (error) throw error;
      return next;
    },
    onSuccess: (next) => {
      qc.invalidateQueries({ queryKey: ["machine", machineId] });
      qc.invalidateQueries({ queryKey: ["machines"] });
      toast.success(next ? `키 번호 ${next}로 적었어요` : "키 번호를 지웠어요");
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error("키 번호를 저장하지 못했어요", { description: e.message }),
  });
  const next = keyNumberForSave(text);
  const changed = (next ?? "") !== value;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><KeyRound className="h-4 w-4 text-amber-600" /> 키 번호</DialogTitle>
          <DialogDescription>열쇠나 키 봉투에 적힌 번호를 적어 주세요. 키를 잃어버렸을 때 같은 키를 찾거나 맞출 때 써요.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => { e.preventDefault(); if (changed && !save.isPending) save.mutate(next); }}
          className="space-y-3"
        >
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="예: A5127"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={40}
            className="font-mono text-lg"
            aria-label="키 번호"
          />
          <DialogFooter className="gap-2 sm:gap-2">
            {value && (
              <Button type="button" variant="ghost" className="sm:mr-auto text-muted-foreground" disabled={save.isPending}
                onClick={() => save.mutate(null)}>지우기</Button>
            )}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
            <Button type="submit" disabled={!changed || !next || save.isPending}>{save.isPending ? "저장 중…" : "저장"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
