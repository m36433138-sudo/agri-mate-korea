import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { StaffPicker } from "@/components/StaffPicker";
import { cn } from "@/lib/utils";
import { splitNames } from "@/hooks/useTechnicians";
import {
  EVENT_KINDS, TONE_STYLE, canEditEvent, emptyEventForm, eventProblems, formFromEvent, kindLabel, kindTone, periodText, selfKinds,
  type CompanyEvent, type EventForm, type EventKind,
} from "@/lib/companyCalendar";
import { useDeleteEvent, useSaveEvent } from "./calendarData";
import { CalendarDays, Clock, MapPin, Pencil, Plane, Trash2, UserRound, Users } from "lucide-react";

const TITLE_HINT: Record<EventKind, string> = {
  교육: "예: 얀마 본사 이앙기 교육",
  회사: "예: 월례 회의, 회식",
  출장: "예: 광주 부품 가지러",
  근무: "예: 토요일 당번",
  개인: "예: 병원",
  휴무: "예: 여름 휴가 (회사 전체)",
};
const PLACE_CHIPS: Partial<Record<EventKind, string[]>> = { 교육: ["얀마 본사", "와이케이 건기"] };

/** 일정 올리기·고치기 (휴대폰은 전체 화면) */
export function EventFormDialog({ open, onOpenChange, date, event, myName, defaultKind }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** 새 일정이면 그날 */
  date: string;
  /** 고칠 일정 */
  event?: CompanyEvent | null;
  myName?: string | null;
  defaultKind?: EventKind;
}) {
  const save = useSaveEvent();
  const [f, setF] = useState<EventForm>(() => emptyEventForm(date, myName, defaultKind));
  const [notify, setNotify] = useState(true);

  useEffect(() => {
    if (!open) return;
    setF(event ? formFromEvent(event) : emptyEventForm(date, myName, defaultKind));
    setNotify(true);
  }, [open, event, date, myName, defaultKind]);

  const set = <K extends keyof EventForm>(k: K, v: EventForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const pickKind = (k: EventKind) => setF((p) => ({
    ...p, kind: k,
    // 개인·출장·출근은 비어 있으면 내 이름을 넣어 준다
    people: !p.people && selfKinds.includes(k) && myName ? myName : p.people,
  }));
  const problems = eventProblems(f);
  const names = splitNames(f.people);

  const submit = () => {
    if (problems.length) return;
    save.mutate({ id: event?.id, form: f, notify, myName }, {
      onSuccess: (saved) => {
        toast.success(event ? "일정을 고쳤어요" : "일정을 올렸어요", { description: `${saved.title} · ${periodText(saved)}` });
        onOpenChange(false);
      },
      onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className={cn("sm:max-w-lg max-h-[92dvh] flex flex-col", formDialogContentClass)} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={event ? "일정 고치기" : "일정 올리기"} onClose={() => onOpenChange(false)} onSave={submit}
          saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <DialogDescription className="sr-only">회사 달력에 일정을 올려요</DialogDescription>
        <div className={cn("flex-1 overflow-y-auto space-y-5 pb-4", formDialogBodyClass)}>
          {!event && (
            <Link to="/leave" onClick={() => onOpenChange(false)} className="flex items-center gap-2 rounded-xl bg-violet-500/10 px-3 py-2 text-sm text-violet-800 dark:text-violet-200">
              <Plane className="h-4 w-4 shrink-0" /> 휴가는 「내 휴가」에서 신청하면 달력에 저절로 떠요 ›
            </Link>
          )}

          <div className="space-y-2">
            <Label>어떤 일정이에요?</Label>
            <div className="grid grid-cols-3 gap-2">
              {EVENT_KINDS.map((k) => {
                const on = f.kind === k.value;
                return (
                  <button key={k.value} type="button" onClick={() => pickKind(k.value)} aria-pressed={on}
                    className={cn("h-12 rounded-xl border text-sm font-semibold transition-colors flex items-center justify-center gap-1.5",
                      on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:bg-muted")}>
                    <i className={cn("h-2.5 w-2.5 rounded-full", TONE_STYLE[kindTone(k.value)].dot)} />{k.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">{EVENT_KINDS.find((k) => k.value === f.kind)?.hint}</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ev-title">무슨 일정</Label>
            <Input id="ev-title" className="h-12 text-base" value={f.title} maxLength={80} placeholder={TITLE_HINT[f.kind]} onChange={(e) => set("title", e.target.value)} />
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ev-start">시작 날짜</Label>
                <Input id="ev-start" type="date" className="h-12" value={f.start_date}
                  onChange={(e) => setF((p) => ({ ...p, start_date: e.target.value, end_date: p.end_date && p.end_date < e.target.value ? e.target.value : p.end_date }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ev-end">끝나는 날짜</Label>
                <Input id="ev-end" type="date" className="h-12" value={f.end_date} min={f.start_date} onChange={(e) => set("end_date", e.target.value)} />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-xl border px-3 h-12">
              <Label htmlFor="ev-allday" className="font-normal">하루 종일</Label>
              <Switch id="ev-allday" checked={f.allDay} onCheckedChange={(v) => set("allDay", v)} />
            </div>
            {!f.allDay && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ev-st">시작 시각</Label>
                  <Input id="ev-st" type="time" className="h-12" value={f.start_time} onChange={(e) => set("start_time", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ev-et">끝 시각 (몰라도 돼요)</Label>
                  <Input id="ev-et" type="time" className="h-12" value={f.end_time} onChange={(e) => set("end_time", e.target.value)} />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ev-place">어디서</Label>
            <Input id="ev-place" className="h-12" value={f.place} maxLength={80} placeholder="장소 (없으면 비워 두세요)" onChange={(e) => set("place", e.target.value)} />
            {PLACE_CHIPS[f.kind] && (
              <div className="flex flex-wrap gap-2">
                {PLACE_CHIPS[f.kind]!.map((p) => (
                  <button key={p} type="button" onClick={() => set("place", p)}
                    className={cn("h-9 px-3 rounded-full border text-sm", f.place === p ? "border-primary bg-primary/10" : "border-border text-muted-foreground")}>{p}</button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label>누가</Label>
            <StaffPicker pushHint multiple value={f.people} onChange={(v) => set("people", v)} placeholder={f.kind === "개인" ? "누구 일정인지 골라 주세요" : "비워 두면 전 직원"} className="h-12" />
            {myName && !names.includes(myName) && (
              <button type="button" className="text-sm text-primary font-medium" onClick={() => set("people", [...names, myName].join(", "))}>+ 나도 넣기</button>
            )}
          </div>

          <div className="space-y-1.5">
            <Label>지점</Label>
            <div className="flex gap-2">
              {([["", "두 지점 모두"], ["장흥", "장흥"], ["강진", "강진"]] as const).map(([v, l]) => (
                <button key={l} type="button" onClick={() => set("branch", v)} aria-pressed={f.branch === v}
                  className={cn("h-11 flex-1 rounded-xl border text-sm font-medium", f.branch === v ? "border-primary bg-primary/10" : "border-border text-muted-foreground")}>{l}</button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ev-memo">메모</Label>
            <Textarea id="ev-memo" rows={3} value={f.memo} maxLength={1000} placeholder="준비물, 연락처, 출발 시각 등" onChange={(e) => set("memo", e.target.value)} />
          </div>

          {names.some((n) => n !== myName) && (
            <label className="flex items-center gap-2.5 rounded-xl border px-3 h-12 text-sm cursor-pointer">
              <Checkbox checked={notify} onCheckedChange={(v) => setNotify(v === true)} />
              넣은 사람 휴대폰에 알림 보내기
            </label>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 일정 보기: 무엇·언제·어디·누가 + 고치기·지우기 (올린 사람·관리자만) */
export function EventDetailDialog({ event, onOpenChange, uid, isAdmin, onEdit }: {
  event: CompanyEvent | null;
  onOpenChange: (v: boolean) => void;
  uid: string | null;
  isAdmin: boolean;
  onEdit: (ev: CompanyEvent) => void;
}) {
  const del = useDeleteEvent();
  if (!event) return null;
  const editable = canEditEvent(event, uid, isAdmin);
  const names = splitNames(event.people);
  const tone = TONE_STYLE[kindTone(event.kind)];
  const remove = async () => {
    if (!(await confirmAction(`「${event.title}」 일정을 지울까요?`, "delete"))) return;
    del.mutate(event.id, {
      onSuccess: () => { toast.success("일정을 지웠어요"); onOpenChange(false); },
      onError: (e: Error) => toast.error("지우지 못했어요", { description: e.message }),
    });
  };
  return (
    <Dialog open={!!event} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-sm:w-[calc(100vw-1.5rem)] rounded-2xl">
        <DialogHeader className="text-left space-y-2">
          <span className={cn("inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold", tone.chip)}>
            <i className={cn("h-2 w-2 rounded-full", tone.dot)} />{kindLabel(event.kind)}
          </span>
          <DialogTitle className="text-xl leading-snug">{event.title}</DialogTitle>
          <DialogDescription className="sr-only">회사 일정 자세히</DialogDescription>
        </DialogHeader>
        <ul className="space-y-3 text-[15px]">
          <li className="flex gap-3"><CalendarDays className="h-5 w-5 shrink-0 text-muted-foreground" /><span>{periodText(event)}</span></li>
          {event.start_time && !event.end_time && <li className="flex gap-3 text-sm text-muted-foreground"><Clock className="h-5 w-5 shrink-0" />끝나는 시각은 안 적었어요</li>}
          {event.place && <li className="flex gap-3"><MapPin className="h-5 w-5 shrink-0 text-muted-foreground" /><span>{event.place}</span></li>}
          <li className="flex gap-3"><Users className="h-5 w-5 shrink-0 text-muted-foreground" />
            <span>{names.length ? names.join(", ") : event.kind === "회사" || event.kind === "교육" || event.kind === "휴무" ? "전 직원" : "사람 안 정함"}{event.branch ? ` · ${event.branch}` : ""}</span>
          </li>
          {event.memo && <li className="whitespace-pre-wrap rounded-xl bg-muted/60 px-3 py-2 text-sm">{event.memo}</li>}
          <li className="flex gap-3 text-xs text-muted-foreground"><UserRound className="h-4 w-4 shrink-0" />
            {event.created_by_name ?? "누군가"} 님이 올림 · {new Date(event.created_at).toLocaleDateString("ko-KR", { month: "long", day: "numeric" })}
          </li>
        </ul>
        <DialogFooter className="flex-row gap-2 sm:justify-between">
          {editable ? (
            <>
              <Button variant="ghost" className="h-11 text-destructive gap-1.5" onClick={remove} disabled={del.isPending}><Trash2 className="h-4 w-4" /> 지우기</Button>
              <Button className="h-11 gap-1.5 flex-1 sm:flex-none" onClick={() => onEdit(event)}><Pencil className="h-4 w-4" /> 고치기</Button>
            </>
          ) : (
            <p className="text-xs text-muted-foreground self-center flex-1">고치기·지우기는 올린 사람이나 관리자만 해요</p>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
