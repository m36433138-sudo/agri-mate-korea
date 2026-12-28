import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, Check, ChevronDown, Copy, Info, Loader2, Minus, RotateCcw, Sparkles, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { AnswerText, type RefOpen } from "@/components/ask/AnswerText";
import { plainAnswer, type AskMsg, type AskStep } from "@/lib/ask";
import { askAgain, askVote } from "@/lib/askStore";
import { cn } from "@/lib/utils";

const Spin = () => <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden />;

/** 무엇을 찾아보는지. 답이 나오기 시작하면 한 줄로 접힌다 */
function Steps({ m }: { m: AskMsg }) {
  const [open, setOpen] = useState(false);
  const live = m.status === "running" && !m.content;
  const line = (s: AskStep) => (
    <li key={s.id} className="flex items-center gap-2 text-sm text-muted-foreground">
      {live && s.state === "run" ? <Spin /> : s.state === "none" ? <Minus className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label="볼 수 없거나 찾지 못함" /> : <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />}
      <span className="min-w-0">{live && s.state === "run" ? `${s.label}…` : s.label.replace(/ (찾는|보는|읽는|셈하는) 중$/, "")}</span>
    </li>
  );
  if (live) {
    const waiting = !m.steps.some((s) => s.state === "run");
    return (
      <ul className="space-y-1.5" aria-live="polite">
        {m.steps.slice(-6).map(line)}
        {waiting && <li className="flex items-center gap-2 text-sm text-muted-foreground"><Spin /> {m.resuming ? "연결이 끊겨 답을 이어 받는 중…" : m.steps.length ? "찾은 것을 정리하는 중…" : "생각하는 중…"}</li>}
      </ul>
    );
  }
  if (!m.steps.length) return null;
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="-ml-1 flex min-h-8 items-center gap-1 rounded-lg px-1 text-[13px] text-muted-foreground hover:text-foreground">
        전산에서 {m.steps.length}가지를 찾아봤어요 <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && <ul className="space-y-1 pb-1 pl-0.5">{m.steps.map(line)}</ul>}
    </div>
  );
}

const act = "inline-flex h-10 items-center justify-center gap-1.5 rounded-full text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground";

function Answer({ m, last, busy, ...o }: { m: AskMsg; last: boolean; busy: boolean } & RefOpen) {
  const running = m.status === "running";
  const vote = async (v: boolean) => {
    if (!(await askVote(m.id, v))) toast.error("표시하지 못했어요. 잠시 뒤 다시 눌러 주세요");
    else if (!v) toast("알려 줘서 고마워요", { description: "관리자가 이 질문을 보고 고칠게요. 「더 꼼꼼히」를 누르면 더 넓게 다시 찾아봐요." });
  };
  const copy = async () => { try { await navigator.clipboard.writeText(plainAnswer(m.content)); toast.success("답을 복사했어요"); } catch { toast.error("복사하지 못했어요. 글을 길게 눌러 골라 주세요"); } };
  return (
    <div className="space-y-2">
      <Steps m={m} />
      {m.notice && <p className="flex items-start gap-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-[13px] text-amber-800 dark:text-amber-200"><Info className="mt-0.5 h-4 w-4 shrink-0" />{m.notice}</p>}
      {m.content && <AnswerText text={m.content} sources={m.sources} live={running} {...o} />}
      {running && m.content && <p className="flex items-center gap-2 text-[13px] text-muted-foreground" aria-hidden><Spin />{m.resuming && "이어 받는 중…"}</p>}
      {m.status === "stopped" && <p className="text-[13px] text-muted-foreground">여기서 멈췄어요.</p>}
      {m.status === "error" && (
        <div role="alert" className="rounded-2xl bg-rose-500/10 px-3.5 py-3 text-sm text-rose-800 dark:text-rose-200">
          <p>{m.error ?? "답을 받지 못했어요."}</p>
          {last && <button type="button" disabled={busy} onClick={() => askAgain()} className="mt-2 inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-500/40 px-3.5 font-semibold hover:bg-rose-500/10"><RotateCcw className="h-4 w-4" /> 다시 묻기</button>}
        </div>
      )}
      {!running && m.status !== "error" && (
        <div className="-ml-2 flex flex-wrap items-center">
          {m.saved && m.content && <>
            <button type="button" className={cn(act, "w-10", m.helpful === true && "text-emerald-600 dark:text-emerald-400")} aria-label="도움 됐어요" aria-pressed={m.helpful === true} title="도움 됐어요" onClick={() => void vote(true)}><ThumbsUp className="h-4 w-4" /></button>
            <button type="button" className={cn(act, "w-10", m.helpful === false && "text-rose-600 dark:text-rose-400")} aria-label="도움 안 됐어요" aria-pressed={m.helpful === false} title="도움 안 됐어요" onClick={() => void vote(false)}><ThumbsDown className="h-4 w-4" /></button>
          </>}
          {m.content && <button type="button" className={cn(act, "w-10")} aria-label="답 복사" title="답 복사" onClick={() => void copy()}><Copy className="h-4 w-4" /></button>}
          {last && <button type="button" disabled={busy} className={cn(act, "px-3")} onClick={() => askAgain()}><RotateCcw className="h-4 w-4" /> 다시 묻기</button>}
          {last && m.saved && !m.careful && <button type="button" disabled={busy} className={cn(act, "px-3")} title="가장 좋은 AI가 더 넓게 다시 찾아봐요" onClick={() => askAgain(true)}><Sparkles className="h-4 w-4" /> 더 꼼꼼히</button>}
          {m.careful && <span className="px-2 text-[13px] text-muted-foreground">꼼꼼히 찾은 답</span>}
        </div>
      )}
    </div>
  );
}

const Question = memo(function Question({ m }: { m: AskMsg }) {
  return (
    <div className="flex flex-col items-end gap-1.5">
      {!!m.photos?.length && <div className="flex gap-1.5">{m.photos.map((p, i) => <img key={i} src={p} alt={`붙인 사진 ${i + 1}`} className="h-24 max-w-[9rem] rounded-2xl border object-cover" />)}</div>}
      <p className="max-w-[88%] whitespace-pre-wrap rounded-3xl rounded-br-lg bg-primary px-4 py-2.5 text-[15px] leading-relaxed text-primary-foreground [overflow-wrap:anywhere] [word-break:keep-all]">{m.content}</p>
    </div>
  );
});

/**
 * 대화가 흐르는 자리. 답이 길어지면 질문이 맨 위에 닿을 때까지만 따라 내려가 답의 첫 줄부터 읽을 수 있고,
 * 직접 밀어 올리면 따라가지 않는다.
 */
export function AskThread({ msgs, busy, head, tail, className, inner, ...o }: { msgs: AskMsg[]; busy: boolean; /** 대화가 없을 때 */ head?: ReactNode; /** 대화 끝에 */ tail?: ReactNode; className?: string; inner?: string } & RefOpen) {
  const box = useRef<HTMLDivElement>(null), lastQ = useRef<HTMLDivElement>(null), follow = useRef(true), asked = useRef("");
  const [more, setMore] = useState(false);
  const question = [...msgs].reverse().find((m) => m.role === "user")?.content ?? "", count = msgs.length;
  const measure = () => { const el = box.current; if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 80); };
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const key = `${count}|${question}`;
    if (asked.current !== key) { asked.current = key; follow.current = true; }
    if (follow.current) {
      const bottom = el.scrollHeight - el.clientHeight, q = lastQ.current ? lastQ.current.offsetTop - 12 : bottom;
      el.scrollTop = busy ? Math.min(bottom, Math.max(q, 0)) : Math.max(el.scrollTop, Math.min(bottom, Math.max(q, 0)));
    }
    measure();
  }, [msgs, busy, count, question]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const off = () => { follow.current = false; };
    el.addEventListener("wheel", off, { passive: true });
    el.addEventListener("touchmove", off, { passive: true });
    return () => { el.removeEventListener("wheel", off); el.removeEventListener("touchmove", off); };
  }, []);
  const lastUser = msgs.map((m) => m.role).lastIndexOf("user");
  return (
    <div className={cn("relative min-h-0 flex-1", className)}>
      <div ref={box} onScroll={measure} className="h-full overflow-y-auto overscroll-contain">
        <div className={cn("relative space-y-6 px-4 py-4", inner)}>
          {!msgs.length && head}
          {msgs.map((m, i) => (
            <div key={m.id} ref={i === lastUser ? lastQ : undefined}>{m.role === "user" ? <Question m={m} /> : <Answer m={m} last={i === msgs.length - 1} busy={busy} {...o} />}</div>
          ))}
          {tail}
        </div>
      </div>
      {more && msgs.length > 0 && (
        <button type="button" aria-label="맨 아래로" onClick={() => box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" })}
          className="absolute bottom-3 left-1/2 grid h-10 w-10 -translate-x-1/2 place-items-center rounded-full border bg-background shadow-md"><ArrowDown className="h-5 w-5" /></button>
      )}
    </div>
  );
}
