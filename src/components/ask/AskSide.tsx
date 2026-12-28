import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Eye, Maximize2, SquarePen, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { AskBox } from "@/components/ask/AskBox";
import { AskThread } from "@/components/ask/AskThread";
import { StepList } from "@/components/guide/GuideSteps";
import { openGuide } from "@/lib/guideBus";
import type { ScreenCtx } from "@/lib/helpContext";
import { askQuestion, askStop, newChat, useAsk } from "@/lib/askStore";
import { guideForScreen, searchGuides } from "@/lib/workGuide";
import { cn } from "@/lib/utils";

/** 지금 화면에서 바로 알 수 있는 것: 저장이 안 되는 이유와 그 일의 순서 (AI 없이) */
function ScreenCard({ ctx }: { ctx: ScreenCtx }) {
  const [seen, setSeen] = useState(false);
  const guide = useMemo(() => guideForScreen(ctx.from) ?? guideForScreen(ctx.page), [ctx]);
  return (
    <div className="space-y-3">
      {ctx.problems.length > 0 && (
        <div className="space-y-1 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <p className="font-semibold text-amber-800 dark:text-amber-300">지금 저장이 안 되는 이유</p>
          {ctx.problems.map((p) => <p key={p}>• {p}</p>)}
        </div>
      )}
      {guide && (
        <div className="rounded-2xl border px-4 py-3">
          <p className="mb-2 text-sm font-semibold">「{guide.title}」 순서</p>
          <StepList steps={guide.steps} />
          {guide.careful && <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">{guide.careful}</p>}
        </div>
      )}
      <div className="rounded-2xl bg-muted/60 px-3 text-xs">
        {ctx.private ? <p className="flex items-center gap-1.5 py-2.5 text-muted-foreground"><Eye className="h-3.5 w-3.5 shrink-0" />이 화면의 글은 AI에 보내지 않아요. 화면 이름만 알려 줘요.</p> : <>
          <button type="button" className="flex min-h-10 w-full items-center gap-1.5 text-left text-muted-foreground" onClick={() => setSeen((v) => !v)} aria-expanded={seen}>
            <Eye className="h-3.5 w-3.5 shrink-0" /><span className="flex-1">물어볼 때 같이 보내는 화면 글</span><ChevronDown className={cn("h-3.5 w-3.5 transition-transform", seen && "rotate-180")} />
          </button>
          {seen && (
            <div className="max-h-48 space-y-1 overflow-y-auto pb-2.5">
              {ctx.lines.slice(0, 40).map((l, i) => <p key={i} className="truncate text-muted-foreground">{l}</p>)}
              <p className="pt-1 text-muted-foreground">전화·주민번호·계좌는 가려서 보내요. AI는 읽기만 하고 아무것도 고치지 않아요.</p>
            </div>
          )}
        </>}
      </div>
    </div>
  );
}

/**
 * 옆 창 물어보기: 홈·/chat 과 같은 대화에, 연 순간의 화면(ctx)을 같이 보낸다.
 * stay = 적던 창이 열려 있다. 그때는 다른 화면으로 옮기지 않는다 (적던 것이 사라지지 않게)
 */
export default function AskSide({ ctx, stay, question, onClose }: { ctx: ScreenCtx; stay: boolean; question: string | null; onClose: () => void }) {
  const navigate = useNavigate();
  const { chat, msgs, busy } = useAsk();
  const [draft, setDraft] = useState("");
  const [asked, setAsked] = useState(false);
  const send = (t: string, photos = [] as Parameters<typeof askQuestion>[1]["photos"]) => { setDraft(""); setAsked(true); askQuestion(t, { photos, ctx }); };
  // 「왜 저장이 안 돼요?」처럼 물을 말과 함께 열렸으면 바로 묻는다
  useEffect(() => { if (question) { newChat(); send(question); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tasks = !stay && draft.trim().length >= 2 ? searchGuides(draft, 3, 3) : [];
  const chips = [...(ctx.problems.length ? ["왜 저장이 안 돼요?"] : []), "이 화면은 어떻게 써요?", ...(ctx.problems.length ? [] : ["잘못 넣었어요. 어떻게 고쳐요?"]), "권한이 없다고 나와요"];
  const where = ctx.from || ctx.page;
  const icon = "h-10 w-10 shrink-0 rounded-full";
  return (
    <>
      <div className="flex items-center gap-1 border-b px-4 py-2">
        <div className="min-w-0 flex-1">
          <SheetTitle className="text-base">물어보기</SheetTitle>
          <SheetDescription className="truncate text-xs">{where ? `지금 화면: ${where}` : "무엇이든 물어보세요"}</SheetDescription>
        </div>
        {msgs.length > 0 && <Button size="icon" variant="ghost" className={icon} aria-label="새 대화" title="새 대화" onClick={() => { newChat(); setAsked(false); setDraft(""); }}><SquarePen className="h-5 w-5" /></Button>}
        {!stay && <Button size="icon" variant="ghost" className={icon} aria-label="큰 화면으로 보기" title="큰 화면으로 보기 (지난 대화도 있어요)" onClick={() => { onClose(); navigate(chat ? `/chat?c=${chat.id}` : "/chat"); }}><Maximize2 className="h-5 w-5" /></Button>}
        <Button size="icon" variant="ghost" className={icon} aria-label="물어보기 닫기" onClick={onClose}><X className="h-5 w-5" /></Button>
      </div>
      <AskThread msgs={msgs} busy={busy} stay={stay} onLeave={onClose}
        head={<div className="space-y-3"><p className="text-sm">무엇을 하려는데 잘 안 되나요? 지금 화면을 보고 답해 드려요. 재고나 고객, 고장도 물어볼 수 있어요.</p><ScreenCard ctx={ctx} /></div>}
        tail={msgs.length > 0 && !asked ? <div className="border-t pt-4"><p className="mb-3 text-[13px] font-semibold text-muted-foreground">지금 화면{where ? ` 「${where}」` : ""}</p><ScreenCard ctx={ctx} /></div> : undefined} />
      <div className="space-y-2 border-t px-3 py-2.5">
        {tasks.length > 0 ? (
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto" aria-label="이 일을 찾으세요?">
            {tasks.map((g) => <button key={g.id} type="button" onClick={() => { onClose(); openGuide(g.id); }} className="h-9 shrink-0 rounded-full border border-primary/40 bg-primary/10 px-3 text-[13px] font-semibold text-primary">{g.title} · 순서 보기</button>)}
          </div>
        ) : !asked && !draft && (
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
            {chips.map((c) => <button key={c} type="button" disabled={busy} onClick={() => send(c)} className="h-9 shrink-0 rounded-full border px-3 text-[13px] hover:bg-muted disabled:opacity-50">{c}</button>)}
          </div>
        )}
        <AskBox autoFocus value={draft} onChange={setDraft} busy={busy} onStop={askStop} onSend={send} placeholder={msgs.length ? "이어서 물어보세요" : "예: 저장이 안 돼요"} />
        <p className="px-1 text-center text-[11px] leading-snug text-muted-foreground">물어본 것은 관리자도 볼 수 있어요</p>
      </div>
    </>
  );
}
