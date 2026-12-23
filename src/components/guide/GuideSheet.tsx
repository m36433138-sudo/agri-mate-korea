import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Lock, UserSearch } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { GuideBody } from "@/components/guide/GuideSteps";
import { GROUP_LOOK } from "@/components/guide/guideIcons";
import { useUserRole } from "@/hooks/useUserRole";
import { canDo, guideOf, pickPath, startsFor, type WorkGuide } from "@/lib/workGuide";
import { PERMISSION_LABELS } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** 일감 하나: 순서를 보고 아래 큰 버튼으로 그 화면을 바로 연다 */
export default function GuideSheet({ id, open, onOpenChange, onPick }: {
  id: string | null; open: boolean; onOpenChange: (v: boolean) => void;
  /** 이어서 할 일로 넘어가기 */
  onPick: (id: string) => void;
}) {
  const navigate = useNavigate();
  const { hasPermission } = useUserRole();
  const [picking, setPicking] = useState(false);
  useEffect(() => { if (!open) setPicking(false); }, [open]);
  const g = guideOf(id);
  if (!g) return null;
  const look = GROUP_LOOK[g.group];
  const ok = canDo(g, hasPermission);
  const starts = startsFor(g, hasPermission);
  const go = (to: string) => { onOpenChange(false); navigate(to); };
  const next = (g.next ?? []).map(guideOf).filter((x): x is WorkGuide => !!x && canDo(x, hasPermission));

  return (
    <>
      <Dialog open={open && !picking} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg" onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className="flex items-start gap-3 border-b px-5 pb-4 pr-12 pt-5">
            <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-2xl", look.tone)}><look.icon className="h-5 w-5" /></span>
            <div className="min-w-0">
              <DialogTitle className="text-lg leading-snug">{g.title}</DialogTitle>
              <DialogDescription className="mt-0.5">{g.hint}</DialogDescription>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <GuideBody g={g} />
            {next.length > 0 && (
              <div className="mt-5">
                <p className="mb-2 text-sm font-semibold text-muted-foreground">이어서 할 일</p>
                <div className="flex flex-wrap gap-2">
                  {next.map((n) => (
                    <button key={n.id} type="button" onClick={() => onPick(n.id)} className="rounded-full border px-3.5 py-2 text-sm hover:bg-muted">{n.title}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="space-y-2 border-t px-5 pt-3 pb-[max(0.75rem,var(--sab,0px))]">
            {!ok ? (
              <p className="flex gap-2 py-1 text-sm text-muted-foreground">
                <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>이 일은 「{g.need.map((k) => PERMISSION_LABELS[k] ?? k).join("」 또는 「")}」 권한이 있어야 해요. 관리자에게 켜 달라고 해 주세요.</span>
              </p>
            ) : g.pick ? (
              <Button className="h-12 w-full gap-2 rounded-xl text-base" onClick={() => setPicking(true)}><UserSearch className="h-5 w-5" /> 손님 고르기</Button>
            ) : starts.map((s, i) => (
              <Button key={s.to} variant={i ? "outline" : "default"} className="h-12 w-full gap-2 rounded-xl text-base" onClick={() => go(s.to)}>
                {s.label} <ArrowRight className="h-4 w-4" />
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      {g.pick && <CustomerPickerDialog open={open && picking} onOpenChange={(v) => { if (!v) setPicking(false); }} onPick={(c) => go(pickPath(g.pick!, c.id))} />}
    </>
  );
}
