import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { StaffPicker } from "@/components/StaffPicker";
import { Chip } from "@/components/bank/BankParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { useUserRole } from "@/hooks/useUserRole";
import { callRpc } from "@/lib/callRpc";
import { DUE_EXAMPLES, FORM_AREAS, NOTIFY_CHOICES, addDays, dueProblems, duePayload, dueToForm, emptyDue, type DueForm, type DueItem, type DueWho } from "@/lib/due";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { invalidateDue } from "./dueData";

/** 기한 적기·고치기 */
export function DueFormDialog({ item, onClose }: { item: DueItem | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { userId, isAdmin } = useUserRole();
  const { data: staff = [], isLoading: staffLoading } = useStaffDirectory();
  const today = todayKst();
  // 직원 목록이 늦게 와도 이름이 비지 않게, 고치는 창은 목록이 온 뒤에 채운다
  const [draft, setDraft] = useState<DueForm | null>(() => (item ? null : emptyDue(crypto.randomUUID(), addDays(today, 7))));
  const f = draft ?? (item && !staffLoading ? dueToForm(item, userId ?? "", staff) : null);
  const set = (v: Partial<DueForm>) => f && setDraft({ ...f, ...v });
  const problems = f ? dueProblems(f, item && f.due_on === item.due_on ? "0000-00-00" : today, staff) : ["잠시만요"];

  const save = useMutation({
    mutationFn: () => callRpc<DueItem>("save_due_item", { p: duePayload(f!, userId ?? "", staff) }),
    onSuccess: () => { invalidateDue(qc); toast.success(item ? "고쳤어요" : "기한을 적었어요"); onClose(); },
    onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
  });
  const who: { v: DueWho; l: string }[] = [{ v: "me", l: "나만" }, { v: "pick", l: "사람 고르기" }, { v: "staff", l: "직원 모두" }, ...(isAdmin || f?.who === "admin" ? [{ v: "admin" as const, l: "관리자만" }] : [])];

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "flex max-h-[92vh] flex-col overflow-hidden sm:max-w-md")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={item ? "기한 고치기" : "기한 적기"} onClose={onClose} onSave={() => save.mutate()} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} />
        {f && (
          <div className={cn(formDialogBodyClass, "flex-1 space-y-5 overflow-y-auto overflow-x-hidden pb-6")}>
            {!item && (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">누르면 제목과 알림이 채워져요. 날짜는 직접 골라 주세요.</p>
                <div className="flex flex-wrap gap-1.5">{DUE_EXAMPLES.map((x) => <Chip key={x.label} on={f.title === x.set.title} onClick={() => set({ repeat: "", shift: false, ...x.set })}>{x.label}</Chip>)}</div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="due-title">무엇을 해야 하나요</Label>
              <Input id="due-title" value={f.title} maxLength={100} placeholder="예: 화재 보험 다시 들기" onChange={(e) => set({ title: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="due-on">언제까지</Label>
              <Input id="due-on" type="date" value={f.due_on} onChange={(e) => set({ due_on: e.target.value })} />
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <Chip on={!f.repeat} onClick={() => set({ repeat: "" })}>한 번만</Chip>
                <Chip on={f.repeat === "monthly"} onClick={() => set({ repeat: "monthly" })}>매달</Chip>
                <Chip on={f.repeat === "yearly"} onClick={() => set({ repeat: "yearly" })}>매년</Chip>
              </div>
              {f.repeat && <p className="text-xs text-muted-foreground">끝냄을 누르면 다음 {f.repeat === "monthly" ? "달" : "해"} 것이 저절로 생겨요.</p>}
              <label className="flex min-h-11 items-center justify-between gap-3 text-sm">쉬는 날이면 다음 영업일로 <Switch checked={f.shift} onCheckedChange={(v) => set({ shift: v })} /></label>
            </div>
            <div className="space-y-1.5">
              <Label>누가 할 일인가요</Label>
              <div className="flex flex-wrap gap-1.5">{who.map((w) => <Chip key={w.v} on={f.who === w.v} onClick={() => set({ who: w.v })}>{w.l}</Chip>)}</div>
              {f.who === "pick" && <StaffPicker multiple pushHint value={f.people} onChange={(v) => set({ people: v })} placeholder="사람 고르기" className="h-11" />}
              <p className="text-xs text-muted-foreground">{f.who === "me" ? "나에게만 보여요 (관리자는 볼 수 있어요)." : f.who === "pick" ? "고른 사람과 적은 사람에게 보여요." : f.who === "admin" ? "관리자에게만 보여요." : "직원 모두에게 보여요."}</p>
            </div>
            <div className="space-y-1.5">
              <Label>며칠 전부터 아침 알림</Label>
              <div className="flex flex-wrap gap-1.5">{[...NOTIFY_CHOICES, ...(NOTIFY_CHOICES.some((n) => n.v === f.notify_days) ? [] : [{ v: f.notify_days, l: `${f.notify_days}일 전` }])].map((n) => <Chip key={n.v} on={f.notify_days === n.v} onClick={() => set({ notify_days: n.v })}>{n.l}</Chip>)}</div>
            </div>
            <div className="space-y-1.5">
              <Label>분야</Label>
              <div className="flex flex-wrap gap-1.5">{FORM_AREAS.map((a) => <Chip key={a} on={f.area === a} onClick={() => set({ area: a })}>{a}</Chip>)}</div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="due-note">메모 (선택)</Label>
              <Textarea id="due-note" rows={3} maxLength={500} value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="예: 서류는 사무실 왼쪽 서랍" />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
