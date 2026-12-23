import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, CircleHelp, Eye, Loader2, ListChecks, Send, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { HELP_EVENT, helpForms, maskPersonal, screenSnapshot, type HelpFormState, type HelpOpenDetail } from "@/lib/helpContext";
import { readSse } from "@/lib/sseStream";
import { StepList } from "@/components/guide/GuideSteps";
import { cn } from "@/lib/utils";
import { openGuide } from "@/lib/guideBus";
import type { WorkGuide } from "@/lib/workGuide";

const HELP_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/help-chat`;
const db = supabase as any;

type Msg = { role: "user" | "assistant"; content: string; logId?: string; helpful?: boolean | null; error?: boolean };
type Ctx = { route: string; page: string; from?: string; problems: string[]; forms: HelpFormState[]; lines: string[] };

/** **굵게** 와 줄머리 「- 」·「1. 」 정도만 꾸민다 */
function renderAnswer(text: string): ReactNode {
  return text.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((p, j) => (p.startsWith("**") && p.endsWith("**") ? <b key={j}>{p.slice(2, -2)}</b> : p));
    const bullet = /^\s*([-•]|\d+[.)])\s+/.test(line);
    return <p key={i} className={cn("min-h-[0.5em]", bullet && "pl-3 -indent-3")}>{parts}</p>;
  });
}

/**
 * 도우미: 어느 화면에서든(머리 막대 「도우미」, 입력 창 위 「?」) 열어 「왜 안 돼요?」를 묻는다.
 * 열 때 지금 화면(열린 창의 칸·값·눌리지 않는 버튼, 입력 창이 계산한 저장 막힘 이유)을 읽어 같이 보낸다. 개인정보는 가린다.
 */
export function HelpAssistant() {
  const location = useLocation();
  const { isAdmin, isCustomer } = useUserRole();
  const [open, setOpen] = useState(false);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [showCtx, setShowCtx] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pending = useRef<string | null>(null);
  // 지금 창에서 하는 일의 순서 (AI 없이 바로 보여 준다), 물어볼 말이 적히면 맞는 일감도
  const [lib, setLib] = useState<typeof import("@/lib/workGuide") | null>(null);
  const [guide, setGuide] = useState<WorkGuide | undefined>();
  useEffect(() => { if (open && !lib) void import("@/lib/workGuide").then(setLib).catch(() => { /* 순서 없이도 도우미는 된다 */ }); }, [open, lib]);
  useEffect(() => { setGuide(open ? lib?.guideForScreen(ctx?.from) ?? lib?.guideForScreen(ctx?.page) : undefined); }, [open, lib, ctx]);
  // 입력 창을 띄운 채로는 다른 화면으로 보내지 않는다 (적던 것이 사라지지 않게)
  const tasks = lib && ctx && !ctx.from && !ctx.forms.length && input.trim().length >= 2 ? lib.searchGuides(input, 3, 3) : [];

  const ask = useCallback(async (question: string, context: Ctx, history: Msg[]) => {
    const q = question.trim();
    if (!q || busy) return;
    const base: Msg[] = [...history, { role: "user", content: q }];
    setMsgs([...base, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    const ac = new AbortController();
    abort.current = ac;
    let answer = "";
    try {
      const { data: s } = await supabase.auth.getSession();
      const resp = await fetch(HELP_URL, {
        method: "POST", signal: ac.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token ?? ""}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ messages: base.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content })), context }),
      });
      if (!resp.ok) {
        const e = await resp.json().catch(() => null);
        throw new Error(e?.error || `도우미가 답하지 못했어요 (${resp.status})`);
      }
      await readSse(resp, (t) => {
        answer += t;
        setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, content: answer } : x)));
      }, ac.signal);
      if (!answer.trim()) throw new Error("도우미가 빈 답을 보냈어요. 다시 물어봐 주세요.");
      // 어디서 막혔는지 관리자가 볼 수 있게 남긴다 (실패해도 대화는 계속)
      const { data: row } = await db.from("help_questions").insert({
        question: q.slice(0, 2000), answer: answer.slice(0, 8000), route: context.route, screen: context.from || context.page || null, problems: context.problems.slice(0, 10),
      }).select("id").maybeSingle();
      if (row?.id) setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, logId: row.id } : x)));
    } catch (e) {
      if (ac.signal.aborted) return;
      setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, content: (e as Error).message, error: true } : x)));
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }, [busy]);

  // 어느 화면에서든 openHelp()로 연다: 여는 순간의 화면을 읽어 둔다
  useEffect(() => {
    const onOpen = (ev: Event) => {
      const d = ((ev as CustomEvent<HelpOpenDetail>).detail ?? {}) as HelpOpenDetail;
      const snap = screenSnapshot(document);
      const forms = helpForms();
      const problems = [...new Set([...(d.problems ?? []), ...forms.flatMap((f) => f.problems ?? [])])];
      const next: Ctx = {
        route: location.pathname, page: snap.title, from: d.from, problems,
        forms: forms.map((f) => ({ ...f, fields: Object.fromEntries(Object.entries(f.fields).map(([k, v]) => [k, typeof v === "string" ? maskPersonal(v) : v])) })),
        lines: snap.lines,
      };
      setCtx(next);
      setMsgs([]);
      setShowCtx(false);
      setOpen(true);
      pending.current = d.question ?? null;
    };
    window.addEventListener(HELP_EVENT, onOpen);
    return () => window.removeEventListener(HELP_EVENT, onOpen);
  }, [location.pathname]);

  useEffect(() => {
    if (open && ctx && pending.current) { const q = pending.current; pending.current = null; void ask(q, ctx, []); }
  }, [open, ctx, ask]);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); }, [msgs]);
  useEffect(() => { if (!open) abort.current?.abort(); }, [open]);

  const vote = async (i: number, helpful: boolean) => {
    const m = msgs[i];
    if (!m?.logId) return;
    setMsgs((all) => all.map((x, j) => (j === i ? { ...x, helpful } : x)));
    const { error } = await db.from("help_questions").update({ helpful }).eq("id", m.logId);
    if (error) toast.error("표시하지 못했어요");
    else if (!helpful) toast("관리자가 이 질문을 보고 화면을 고칠게요", { description: "급하면 화면 사진을 찍어 관리자에게 보내 주세요." });
  };

  if (isCustomer) return null;
  const chips = [
    ...(ctx?.problems.length ? ["왜 저장이 안 돼요?"] : []),
    "이 화면은 어떻게 써요?",
    "권한이 없다고 나와요",
    "다른 사람 이름으로 올리려면?",
  ];
  const where = ctx?.from || ctx?.page || ctx?.route || "";

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" data-help-panel className="w-full sm:max-w-md p-0 flex flex-col gap-0 pt-[var(--sat)] pb-[var(--sab)] [&>[data-sheet-close]]:hidden"
          onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className="flex items-center gap-2 border-b px-4 py-3">
            <CircleHelp className="h-5 w-5 text-primary shrink-0" />
            <div className="min-w-0 flex-1">
              <SheetTitle className="text-base">도우미</SheetTitle>
              <SheetDescription className="text-xs truncate">{where ? `지금 화면: ${where}` : "무엇이 잘 안 되는지 물어보세요"}</SheetDescription>
            </div>
            {isAdmin && <Button size="sm" variant="ghost" className="gap-1 text-xs" onClick={() => setLogOpen(true)}><ListChecks className="h-4 w-4" />직원 질문</Button>}
            <Button size="icon" variant="ghost" className="h-9 w-9" aria-label="도우미 닫기" onClick={() => setOpen(false)}><X className="h-5 w-5" /></Button>
          </div>

          <div ref={scroller} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {ctx && (
              <div className="rounded-2xl bg-muted/60 px-3 py-2 text-xs">
                <button type="button" className="w-full flex items-center gap-1.5 text-left text-muted-foreground" onClick={() => setShowCtx((v) => !v)} aria-expanded={showCtx}>
                  <Eye className="h-3.5 w-3.5" />
                  <span className="flex-1">도우미가 본 화면 {ctx.forms.length ? `· 입력 창 ${ctx.forms.length}개` : ""}{ctx.problems.length ? ` · 저장 막힘 ${ctx.problems.length}가지` : ""}</span>
                  <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showCtx && "rotate-180")} />
                </button>
                {showCtx && (
                  <div className="mt-2 space-y-1 max-h-48 overflow-y-auto">
                    {ctx.problems.map((p) => <p key={p} className="text-amber-700 dark:text-amber-300">• {p}</p>)}
                    {ctx.lines.slice(0, 40).map((l, i) => <p key={i} className="text-muted-foreground truncate">{l}</p>)}
                    <p className="text-[10px] text-muted-foreground pt-1">전화·주민번호·계좌는 가려서 보내요. 도우미는 읽기만 하고 아무것도 고치지 않아요.</p>
                  </div>
                )}
              </div>
            )}

            {msgs.length === 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-sm">무엇을 하려는데 잘 안 되나요? 지금 화면을 보고 이유를 찾아 드려요.</p>
                {ctx?.problems.length ? (
                  <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm space-y-1">
                    <p className="font-semibold text-amber-800 dark:text-amber-300">지금 저장이 안 되는 이유</p>
                    {ctx.problems.map((p) => <p key={p}>• {p}</p>)}
                  </div>
                ) : null}
                {guide && (
                  <div className="rounded-2xl border px-4 py-3">
                    <p className="mb-2 text-sm font-semibold">「{guide.title}」 순서</p>
                    <StepList steps={guide.steps} />
                    {guide.careful && <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">{guide.careful}</p>}
                  </div>
                )}
              </div>
            )}

            {msgs.map((m, i) => (
              <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[88%] rounded-2xl px-3 py-2 text-sm leading-relaxed",
                  m.role === "user" ? "bg-primary text-primary-foreground" : m.error ? "bg-rose-500/10 text-rose-700 dark:text-rose-300" : "bg-muted")}>
                  {m.role === "assistant" && !m.content && busy ? <Loader2 className="h-4 w-4 animate-spin" /> : m.role === "assistant" ? renderAnswer(m.content) : m.content}
                  {m.role === "assistant" && m.logId && (
                    <div className="flex items-center gap-1 pt-1.5 mt-1.5 border-t border-foreground/10 text-xs text-muted-foreground">
                      <span className="flex-1">도움이 됐나요?</span>
                      <Button size="icon" variant="ghost" className={cn("h-7 w-7", m.helpful === true && "text-emerald-600")} aria-label="도움 됐어요" onClick={() => void vote(i, true)}><ThumbsUp className="h-3.5 w-3.5" /></Button>
                      <Button size="icon" variant="ghost" className={cn("h-7 w-7", m.helpful === false && "text-rose-600")} aria-label="도움 안 됐어요" onClick={() => void vote(i, false)}><ThumbsDown className="h-3.5 w-3.5" /></Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t px-3 py-2.5 space-y-2">
            {tasks.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto pb-0.5" aria-label="이 일을 찾으세요?">
                {tasks.map((g) => (
                  <button key={g.id} type="button" onClick={() => { setOpen(false); setInput(""); openGuide(g.id); }}
                    className="shrink-0 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{g.title} · 순서 보기</button>
                ))}
              </div>
            )}
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {chips.map((c) => (
                <button key={c} type="button" disabled={busy || !ctx} onClick={() => ctx && void ask(c, ctx, msgs)}
                  className="shrink-0 rounded-full border px-3 py-1 text-xs hover:bg-muted disabled:opacity-50">{c}</button>
              ))}
            </div>
            <div className="flex gap-2 items-end">
              <Textarea rows={1} value={input} onChange={(e) => setInput(e.target.value)} placeholder="예: 수리 저장이 안 돼요" className="min-h-[44px] max-h-32 resize-none"
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (ctx) void ask(input, ctx, msgs); } }} />
              <Button size="icon" className="h-11 w-11 shrink-0" disabled={busy || !input.trim() || !ctx} aria-label="보내기" onClick={() => ctx && void ask(input, ctx, msgs)}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
      {isAdmin && <HelpLogDialog open={logOpen} onOpenChange={setLogOpen} />}
    </>
  );
}

type LogRow = { id: string; user_name: string | null; route: string | null; screen: string | null; question: string; answer: string | null; helpful: boolean | null; problems: string[]; created_at: string };

/** 관리자: 직원들이 도우미에게 물은 것 (도움 안 됐어요 먼저 볼 수 있게) — 자주 막히는 화면을 고치려고 */
function HelpLogDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [onlyBad, setOnlyBad] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ["help-questions"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await db.from("help_questions").select("id, user_name, route, screen, question, answer, helpful, problems, created_at")
        .order("created_at", { ascending: false }).limit(200);
      if (error) throw new Error(error.message);
      return (data ?? []) as LogRow[];
    },
  });
  const rows = onlyBad ? data.filter((r) => r.helpful === false) : data;
  const byScreen = new Map<string, number>();
  for (const r of data) { const k = r.screen || r.route || "?"; byScreen.set(k, (byScreen.get(k) ?? 0) + 1); }
  const top = [...byScreen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[88vh] flex flex-col">
        <DialogTitle>직원이 도우미에게 물은 것</DialogTitle>
        <p className="text-xs text-muted-foreground -mt-2">자주 막히는 화면을 보고 고칠 곳을 찾아요. 최근 200건.</p>
        {top.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {top.map(([k, n]) => <span key={k} className="rounded-full bg-muted px-2.5 py-0.5 text-xs">{k} <b>{n}</b></span>)}
          </div>
        )}
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={onlyBad} onChange={(e) => setOnlyBad(e.target.checked)} />「도움 안 됐어요」만</label>
        <div className="flex-1 overflow-y-auto divide-y rounded-2xl border">
          {isLoading ? <p className="p-4 text-sm text-muted-foreground">불러오는 중…</p> : rows.length === 0 ? <p className="p-4 text-sm text-muted-foreground">아직 질문이 없어요.</p> : rows.map((r) => (
            <button key={r.id} type="button" className="w-full text-left px-3 py-2.5 hover:bg-muted/40" onClick={() => setOpenId(openId === r.id ? null : r.id)}>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="tabular-nums">{r.created_at.slice(5, 16).replace("T", " ")}</span>
                <span className="font-semibold text-foreground">{r.user_name ?? "?"}</span>
                <span className="truncate flex-1">{r.screen || r.route}</span>
                {r.helpful === true && <ThumbsUp className="h-3.5 w-3.5 text-emerald-600" />}
                {r.helpful === false && <ThumbsDown className="h-3.5 w-3.5 text-rose-600" />}
              </div>
              <p className="text-sm font-medium mt-0.5">{r.question}</p>
              {openId === r.id && (
                <div className="mt-1.5 space-y-1 text-sm">
                  {r.problems?.length ? <p className="text-xs text-amber-700 dark:text-amber-300">저장 막힘: {r.problems.join(" · ")}</p> : null}
                  <div className="rounded-xl bg-muted/60 px-3 py-2 text-sm">{renderAnswer(r.answer ?? "")}</div>
                </div>
              )}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
