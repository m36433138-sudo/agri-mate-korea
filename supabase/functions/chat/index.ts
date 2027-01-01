// 물어보기: 홈의 묻는 칸, /chat, 어느 화면에서든 열리는 옆 창이 모두 이 함수 하나에 묻는다.
// AI가 도구(_shared/askTools.ts)로 전산을 직접 찾아보고 답한다. 찾기는 모두 물어본 사람의 로그인으로 돌고, 쓰기는 없다.
// 대화는 서버가 저장한다(ask_begin/ask_finish). 휴대폰이 끊겨도 답을 끝까지 만들어 두어 화면이 이어서 읽는다.
//
// 보내는 줄(data: JSON): {chat} {notice} {step} {choices:[{delta:{content}}]} {clear} {sources} {error} 그리고 [DONE].
// ask 없이 messages 만 보내는 새로고침 전 화면에는 예전 모양(choices·sources)으로 답하고 저장하지 않는다.
import { requireCaller } from "../_shared/auth.ts";
import { aiFailure, chatTurns, imageBlock, serviceDb, startAi, toolLoop, type AiRun } from "../_shared/claude.ts";
import { askHead, ASK_RULES, hidePersonal, screenText } from "../_shared/askPrompt.ts";
import { citedIn, type Json, PRIVATE_ROUTES, type Source } from "../_shared/askShared.ts";
import { askToolDefs, howTo, Refs, runAskTool, stepLabel, type AskCtx, type AskDb } from "../_shared/askTools.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** 함수는 한 번에 150초쯤까지 산다: 찾기는 90초까지, 답은 138초까지 */
const SEARCH_MS = 90_000, TOTAL_MS = 138_000, MAX_TURNS = 8, MAX_TOKENS = 8000;
/** 오늘 회사 AI 금액을 이만큼 쓰면 물어보기는 꼼꼼 AI로 (영수증·명세서 읽을 몫을 남긴다) */
const SHARE = 0.7;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v) ? v : null);
const list = (v: unknown): Json[] => (Array.isArray(v) ? v : []);
const noCites = (t: string) => t.replace(/ ?\[자료[^\]\n]*\]/g, "");
type Turn = { role: "user" | "assistant"; content: string };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await requireCaller(req, corsHeaders, { staff: true });
  if (caller instanceof Response) return caller;
  const body = await req.json().catch(() => ({}));

  // ───────── 무엇을 물었나 ─────────
  const ask = body?.ask && typeof body.ask === "object" ? body.ask : null;
  const old: Turn[] = ask ? [] : list(body?.messages).filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string").slice(-12)
    .map((m) => ({ role: m.role, content: (m.role === "assistant" ? noCites(m.content) : m.content).slice(0, 4000) }));
  const retry = uuid(ask?.retry);
  const text = ask ? str(ask.text, 4000).trim() : old.at(-1)?.role === "user" ? old.pop()!.content.trim() : "";
  if (!text && !retry) return json({ error: "물어볼 말을 적어 주세요." }, 400);
  const careful = ask?.careful === true;

  let run: AiRun | null = null;
  try {
    const photos = list(ask?.photos).slice(0, 2).map((p) => imageBlock(String(p)));
    // 한도·키·크레딧은 아무것도 적기 전에 확인한다
    run = await (careful ? startAi(caller.userId, "chat-best") : startAi(caller.userId, "chat"));

    // ───────── 누가 물었나: 화면이 보낸 값이 아니라 서버에서 본인 것을 읽는다 ─────────
    const db = caller.userClient, svc = serviceDb();
    const [{ data: isAdmin }, { data: perms }, { data: name }, { data: spent }] = await Promise.all([
      db.rpc("has_role", { _user_id: caller.userId, _role: "admin" }),
      db.from("employee_permissions").select("permission_key, is_allowed").eq("employee_id", caller.userId),
      db.rpc("my_employee_name"),
      svc.rpc("ai_spent_today"),
    ]);
    const on = new Set([...list(perms).filter((p) => p.is_allowed).map((p) => String(p.permission_key)), "view_customers", "view_machines"]);
    const can = (k: string) => isAdmin === true || on.has(k);
    let notice = "";
    if (!careful && spent?.budget > 0 && spent.spent >= spent.budget * SHARE) {
      run.level = "careful";
      run.note("예산이 얼마 안 남아 꼼꼼 AI로 답함");
      notice = "오늘 회사 AI 금액을 많이 써서 한 단계 아래 AI로 답해요. 내일은 다시 가장 좋은 AI로 답해요.";
    }

    // ───────── 대화 적기 ─────────
    let chat: { id: string; answer: string; title: string } | null = null, question = text, history: (Turn & { sources?: Source[] | null })[] = old;
    if (ask) {
      const ctx = ask.ctx ?? {}, hidden = ctx.private === true || PRIVATE_ROUTES.test(str(ctx.route, 200));
      const { data, error } = await svc.rpc("ask_begin", {
        p_user: caller.userId, p_chat: uuid(ask.chat), p_key: uuid(ask.key), p_question: text, p_retry: retry,
        p_meta: {
          route: str(ctx.route, 200) || null, screen: hidePersonal(str(ctx.from, 100) || str(ctx.page, 100)) || null, problems: hidden ? [] : list(ctx.problems).slice(0, 10).map((p) => hidePersonal(str(p, 300))),
          photos: list(ask.thumbs).slice(0, 2).filter((t) => typeof t === "string" && t.length <= 24_000 && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(t)),
        },
      });
      if (error) throw Object.assign(new Error(error.message), { begin: true });
      if (data.dup) {
        await run.finish("error", "같은 질문이 두 번 와서 부르지 않음");
        return json({ dup: true, chat: data.chat, answer: data.answer });
      }
      chat = { id: data.chat, answer: data.answer, title: data.title };
      question = data.question;
      history = list(data.history);
    }

    const refs = new Refs(history.flatMap((h) => list(h.sources)) as Source[]);
    const toolCtx: AskCtx = { db: db as unknown as AskDb, can, refs };
    const screen = ask ? screenText(ask.ctx) : "";
    // 막힌 창에서 물었으면 그 일의 순서를 미리 찾아 둔다 (한 번 덜 묻게)
    const hint = ask?.ctx?.from ? howTo(toolCtx, `${str(ask.ctx.from, 60)} ${question.slice(0, 60)}`).slice(0, 3500) : "";
    const head = askHead({ name: typeof name === "string" ? name : null, admin: isAdmin === true, off: (k) => !can(k) }, screen);
    const messages = chatTurns(history.map((h) => ({ role: h.role, content: hidePersonal(h.content).slice(0, 3000) })));
    messages.push({
      role: "user",
      content: [
        ...(hint ? [{ type: "text" as const, text: `[쓰는 법 미리 찾은 것]\n${hint}` }] : []),
        { type: "text", text: head },
        ...photos,
        { type: "text", text: hidePersonal(question) + (retry && careful ? "\n\n(앞의 답이 모자랐어요. 더 넓게, 여러 번 찾아보고 답해 주세요.)" : "") + (retry && !photos.length && ask?.hadPhotos === true ? "\n\n(처음 물을 때 붙인 사진은 지금 볼 수 없어요. 사진이 꼭 필요하면 다시 붙여 달라고 하세요.)" : "") },
      ],
    });

    return answer({ run, chat, notice, refs, toolCtx, messages, careful });
  } catch (e) {
    console.error("[ask]", e);
    await run?.finish("error", e instanceof Error ? e.message : String(e));
    // ask_begin 이 말로 거절한 것(빈 질문, 지워진 대화 …)은 그대로 알린다
    if ((e as { begin?: boolean }).begin) return json({ error: /[가-힣]/.test((e as Error).message) ? (e as Error).message : "대화를 저장하지 못했어요. 잠시 뒤 다시 물어봐 주세요." }, 400);
    const f = aiFailure(e, "지금은 답할 수 없어요. 잠시 뒤 다시 물어봐 주세요.");
    return json({ error: f.message }, f.status);
  }
});

function answer({ run, chat, notice, refs, toolCtx, messages, careful }: {
  run: AiRun; chat: { id: string; answer: string; title: string } | null; notice: string; refs: Refs; toolCtx: AskCtx; messages: ReturnType<typeof chatTurns>; careful: boolean;
}): Response {
  const enc = new TextEncoder(), ac = new AbortController(), svc = serviceDb();
  let out: ReadableStreamDefaultController<Uint8Array>, gone = false, stopped = false;
  const raw = (t: string) => { if (gone) return; try { out.enqueue(enc.encode(t)); } catch { gone = true; } };
  const emit = (o: unknown) => raw(`data: ${JSON.stringify(o)}\n\n`);
  const say = (t: string) => emit({ choices: [{ index: 0, delta: { content: t } }] });
  const sendRefs = () => { const f = refs.take(); if (f.length) emit({ sources: chat ? f : refs.list.filter((s) => s.kind === "book") }); };

  /** 줄이 끊겼다: 직원이 「멈추기」를 누른 것인지(답이 닫힘), 휴대폰이 끊긴 것인지(계속 만든다) */
  const lineGone = async () => {
    if (!chat) { ac.abort(); return; }
    for (const wait of [1_200, 4_000, 10_000]) {
      await new Promise((r) => setTimeout(r, wait));
      const { data } = await svc.rpc("ask_running", { p_answer: chat.answer });
      if (data === false) { stopped = true; ac.abort(); return; }
    }
  };

  const work = async () => {
    const started = Date.now(), steps: string[] = [];
    let said = "", over = false;
    const timer = setTimeout(() => { over = true; ac.abort(); }, TOTAL_MS), ping = setInterval(() => raw(": 찾는 중\n\n"), 15_000);
    const close = async (content: string, status: "done" | "error", extra: Record<string, unknown> = {}) => {
      if (!chat) return;
      const { error } = await svc.rpc("ask_finish", {
        p_answer: chat.answer, p_content: content, p_status: status,
        p_meta: { sources: citedIn(content, refs.list), steps: steps.slice(0, 20), ...(careful ? { careful: true } : {}), ...(run.degraded || notice ? { degraded: true } : {}), ...extra },
      });
      if (error) console.error("[ask] finish", error.message);
    };
    try {
      if (chat) emit({ chat });
      if (notice) emit({ notice });
      sendRefs();
      const r = await toolLoop(run, {
        max_tokens: MAX_TOKENS,
        output_config: { effort: careful ? "high" : "medium" },
        tools: askToolDefs(),
        // 규칙과 도구 설명은 늘 같아서 1시간 보관하고, 찾아본 글은 이번 질문 동안만(5분) 보관한다
        system: [{ type: "text", text: ASK_RULES, cache_control: { type: "ephemeral", ttl: "1h" } }],
        cache_control: { type: "ephemeral" },
        messages,
      }, {
        signal: ac.signal, maxTurns: careful ? MAX_TURNS + 4 : MAX_TURNS, stopSearchAt: started + SEARCH_MS,
        onText: (t) => { said += t; say(t); },
        onClear: () => { said = ""; if (chat) emit({ clear: true }); },
        runTool: async (c) => {
          const label = stepLabel(c.name, c.input);
          steps.push(label);
          emit({ step: { id: c.id, label, state: "run" } });
          const res = await runAskTool(toolCtx, c.name, c.input);
          sendRefs();
          emit({ step: { id: c.id, label, state: res.failed ? "none" : "done" } });
          return res;
        },
      });
      let content = r.text;
      if (r.stop === "refusal") { content = "이 질문에는 답할 수 없어요. 다르게 물어봐 주세요."; say(content); }
      else if (r.stop === "max_tokens") { const t = "\n\n(답이 길어 여기까지만 보여 드려요. 나눠서 물어봐 주세요)"; content += t; say(t); }
      else if (!content.trim()) { content = "답을 만들지 못했어요. 「다시 묻기」를 눌러 주세요."; say(content); }
      if (run.degraded && !notice) emit({ notice: "좋은 AI가 바빠서 한 단계 아래 AI로 답했어요. 중요한 것은 화면에서 한 번 더 확인해 주세요." });
      await close(content, "done");
      await run.finish("ok");
    } catch (e) {
      if (stopped || (ac.signal.aborted && !over)) { run.note("직원이 멈춤"); await run.finish("ok"); return; }
      const message = over ? "답하는 데 너무 오래 걸려 멈췄어요. 질문을 나눠서 다시 물어봐 주세요." : aiFailure(e, "답하다가 끊겼어요. 「다시 묻기」를 눌러 주세요.").message;
      console.error("[ask] answer", e);
      if (chat) emit({ error: message }); else say(`\n\n(${message})`);
      await close(said, "error", { error: message });
      await run.finish("error", e instanceof Error ? e.message : String(e));
    } finally {
      clearTimeout(timer); clearInterval(ping);
      raw("data: [DONE]\n\n");
      if (!gone) { try { out.close(); } catch { /* 이미 닫힘 */ } }
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      out = c;
      const p = work();
      // 줄이 끊겨도 답을 끝까지 만들어 저장하게 함수를 붙잡아 둔다
      (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
    },
    cancel() { gone = true; void lineGone(); },
  });
  return new Response(stream, { headers: { ...corsHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
}
