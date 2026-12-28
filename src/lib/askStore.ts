/**
 * 물어보기 대화 하나를 홈·/chat·옆 창이 같이 본다 (화면을 옮겨도 답이 계속 흘러온다).
 * 답은 서버가 저장하므로 연결이 끊기면 그 답을 다시 읽어 이어 보인다. 같은 질문은 같은 번호(key)로 보내 두 번 적히지 않는다.
 */
import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/callRpc";
import type { ScreenCtx } from "@/lib/helpContext";
import { applyEvent, askParser, pollWait, rowToMsg, RUN_LIMIT_MS, userMsg, waitingMsg, type AskEvent, type AskMsg, type AskRow } from "@/lib/ask";

export type AskPhoto = { big: string; thumb: string };
export type AskState = {
  chat: { id: string; title: string } | null;
  msgs: AskMsg[];
  busy: boolean;
  /** 지난 대화를 여는 중 */
  loading: boolean;
  /** 지난 대화를 열지 못한 이유 */
  problem: string | null;
  /** 마지막으로 묻거나 답을 받은 때 */
  lastAt: number;
  /** 대화 목록이 달라질 때마다 하나씩 는다 */
  stamp: number;
};
type Extra = { photos?: AskPhoto[]; ctx?: ScreenCtx | null };
type Run = { at: string; ac: AbortController; answer: string | null; stop: boolean; over: boolean };

const URL_ = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`;
/** 이만큼 아무 소식이 없으면 끊긴 것으로 본다 (서버는 15초마다 숨을 보낸다) */
const SILENT_MS = 40_000;
const empty = (stamp = 0): AskState => ({ chat: null, msgs: [], busy: false, loading: false, problem: null, lastAt: 0, stamp });

let state = empty(), run: Run | null = null, uid: string | null = null, opening = 0, frame = 0;
const sent = new Map<string, Extra & { text: string }>();
const subs = new Set<() => void>();
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const tell = () => { frame = 0; for (const f of subs) f(); };
function set(next: Partial<AskState>, soon = false) {
  state = { ...state, ...next };
  // 글자는 한 화면에 한 번만 다시 그린다
  if (soon && typeof requestAnimationFrame === "function" && document.visibilityState === "visible") { if (!frame) frame = requestAnimationFrame(tell); }
  else { if (frame) cancelAnimationFrame(frame); tell(); }
}
const patch = (id: string, f: (m: AskMsg) => AskMsg, soon = false) => set({ msgs: state.msgs.map((m) => (m.id === id ? f(m) : m)) }, soon);

// 다른 사람이 로그인하면 앞 사람의 대화를 지운다
supabase.auth.onAuthStateChange((_e, s) => {
  const next = s?.user?.id ?? null;
  if (uid && next !== uid) { run?.ac.abort(); run = null; sent.clear(); set(empty(state.stamp + 1)); }
  uid = next;
});

export const askState = () => state;
export function useAsk(): AskState {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, askState, askState);
}

/** 새 대화 (답하는 중이던 것은 서버가 끝까지 만들어 지난 대화에 남긴다) */
export function newChat() {
  opening += 1; run = null; sent.clear();
  set(empty(state.stamp + 1));
}

const screenNote = (c?: ScreenCtx | null) => (!c ? "" : `\n\n[지금 화면: ${c.from || c.page || c.route}]${c.problems.length ? `\n저장 막힘 이유: ${c.problems.join(" / ")}` : ""}`);

async function post(body: unknown, signal: AbortSignal): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  return fetch(URL_, {
    method: "POST", signal, body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
  });
}

/** 저장되고 있는 답을 다 될 때까지 읽는다 */
async function follow(r: Run) {
  if (r.over || !r.answer) return;
  patch(r.at, (m) => ({ ...m, resuming: true, steps: [] }));
  const from = Date.now();
  for (let i = 0; run === r && !r.stop; i++) {
    const { data, error } = await supabase.from("ai_messages" as never).select("*").eq("id", r.answer).maybeSingle();
    if (run !== r || r.stop) return;
    const row = data as unknown as AskRow | null;
    if (!error && !row) { patch(r.at, (m) => ({ ...m, status: "error", resuming: false, error: "지워진 대화예요." })); break; }
    if (row && row.status !== "running") { patch(r.at, () => rowToMsg(row)); break; }
    if (Date.now() - from > RUN_LIMIT_MS) { patch(r.at, (m) => ({ ...m, status: "error", resuming: false, error: "연결이 끊겨 답을 받지 못했어요. 「다시 묻기」를 눌러 주세요." })); break; }
    await wait(pollWait(i));
  }
}

async function talk(r: Run, body: Record<string, unknown>) {
  const got = (e: AskEvent) => {
    if (e.chat) {
      // 그 사이 멈췄거나 새 대화로 갔어도 번호는 받아 둔다 (서버도 멈추게)
      const id = r.at, i = state.msgs.findIndex((m) => m.id === id);
      r.answer = r.at = e.chat.answer;
      if (i >= 0) set({ chat: { id: e.chat.id, title: e.chat.title }, stamp: state.stamp + 1, msgs: state.msgs.map((m, k) => (k === i ? applyEvent(m, e) : k === i - 1 ? { ...m, saved: true } : m)) });
      if (r.stop) void finishStop(r);
      return;
    }
    if (run !== r) return;
    if (!r.stop) patch(r.at, (m) => applyEvent(m, e), !!e.choices);
  };
  const fail = (error: string) => { if (run === r && !r.stop) patch(r.at, (m) => ({ ...m, status: "error", resuming: false, error })); };
  try {
    let resp: Response;
    try { resp = await post(body, r.ac.signal); }
    catch (e) {
      if (r.ac.signal.aborted) return;
      // 보내다 끊겼다: 같은 번호로 한 번 더 보낸다 (이미 갔으면 서버가 그 답을 알려 준다)
      await wait(1500);
      if (run !== r || r.ac.signal.aborted) return;
      resp = await post(body, r.ac.signal);
    }
    if (!(resp.headers.get("content-type") ?? "").includes("event-stream")) {
      const d = await resp.json().catch(() => null) as { dup?: boolean; chat?: string; answer?: string; error?: string } | null;
      if (d?.dup && d.answer && d.chat) { got({ chat: { id: d.chat, answer: d.answer, title: state.chat?.title ?? state.msgs.at(-2)?.content.slice(0, 60) ?? "" } }); return void await follow(r); }
      return fail(d?.error ?? `답을 받지 못했어요 (${resp.status}). 잠시 뒤 다시 물어봐 주세요.`);
    }
    const reader = resp.body!.getReader(), dec = new TextDecoder(), p = askParser(got);
    let ended = false;
    try {
      for (;;) {
        let t: ReturnType<typeof setTimeout> | undefined;
        const x = await Promise.race([reader.read(), new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("조용함")), SILENT_MS); })]).finally(() => clearTimeout(t));
        if (x.done) break;
        p.push(dec.decode(x.value, { stream: true }));
      }
      ended = p.end();
    } catch { ended = p.end(); void reader.cancel().catch(() => undefined); }
    if (run !== r || r.stop) return;
    if (ended) patch(r.at, (m) => (m.status === "running" ? (m.content.trim() ? { ...m, status: "done" } : { ...m, status: "error", error: "빈 답이 왔어요. 「다시 묻기」를 눌러 주세요." }) : m));
    else if (r.answer) await follow(r);
    else fail("답하다가 끊겼어요. 「다시 묻기」를 눌러 주세요.");
  } catch {
    if (!r.ac.signal.aborted) fail(navigator.onLine === false ? "인터넷이 끊겨 있어요. 연결되면 「다시 묻기」를 눌러 주세요." : "서버에 닿지 못했어요. 잠시 뒤 「다시 묻기」를 눌러 주세요.");
  } finally {
    r.over = true;
    if (run === r) { run = null; set({ busy: false, lastAt: Date.now(), stamp: state.stamp + 1 }); }
  }
}

function start(body: Record<string, unknown>, msgs: AskMsg[]) {
  const r: Run = { at: msgs.at(-1)!.id, ac: new AbortController(), answer: null, stop: false, over: false };
  run = r;
  set({ msgs, busy: true, problem: null, lastAt: Date.now() });
  return talk(r, body);
}

/** 앞의 말들 (새 서버 함수는 저장된 대화를 읽으므로 안 쓰고, 예전 함수만 읽는다) */
const turns = (msgs: AskMsg[], text: string, ctx?: ScreenCtx | null) => [
  ...msgs.filter((m) => m.content.trim() && m.status !== "error").slice(-10).map((m) => ({ role: m.role, content: m.content })),
  { role: "user", content: text + screenNote(ctx) },
];
const askBody = (e: Extra) => ({ photos: (e.photos ?? []).map((p) => p.big), thumbs: (e.photos ?? []).map((p) => p.thumb), ctx: e.ctx ?? undefined });

export function askQuestion(text: string, extra: Extra = {}) {
  const q = text.trim();
  if (!q || state.busy || state.loading) return;
  const key = crypto.randomUUID(), before = state.msgs;
  sent.set(key, { text: q, ...extra });
  void start({ ask: { text: q, key, chat: state.chat?.id, ...askBody(extra) }, messages: turns(before, q, extra.ctx) },
    [...before, userMsg(key, q, (extra.photos ?? []).map((p) => p.thumb)), waitingMsg(`a-${key}`)]);
}

/** 마지막 답을 다시. careful = 가장 좋은 AI로 더 넓게 */
export function askAgain(careful = false) {
  const answer = state.msgs.at(-1), q = state.msgs.at(-2);
  if (state.busy || answer?.role !== "assistant" || q?.role !== "user") return;
  const was = sent.get(q.id) ?? { text: q.content }, before = state.msgs.slice(0, -2);
  const how = answer.saved ? { retry: answer.id, hadPhotos: !!q.photos?.length } : { text: q.content, key: q.id, chat: state.chat?.id };
  void start({ ask: { ...how, careful, ...askBody(was) }, messages: turns(before, q.content, was.ctx) }, [...state.msgs.slice(0, -1), waitingMsg(`a-${crypto.randomUUID()}`, careful)]);
}

async function finishStop(r: Run) {
  const text = state.msgs.find((m) => m.id === r.at)?.content ?? "";
  await callRpc("ask_stop", { p_answer: r.answer, p_content: text }).catch(() => undefined);
  r.ac.abort();
  if (run === r) run = null;
  set({ stamp: state.stamp + 1 });
}
/** 멈추기: 서버에 멈췄다고 적고(그래야 서버도 멈춘다) 그때까지 온 글을 남긴다 */
export function askStop() {
  const r = run;
  if (!r || r.stop) return;
  r.stop = true;
  patch(r.at, (m) => ({ ...m, status: "stopped", resuming: false, steps: m.steps.filter((s) => s.state !== "run") }));
  set({ busy: false });
  if (r.answer) void finishStop(r);
  // 아직 답 번호를 못 받았으면 받는 대로 멈춘다 (예전 서버 함수는 번호가 없으므로 줄만 끊는다)
  else setTimeout(() => { if (!r.answer) { r.ac.abort(); if (run === r) run = null; } }, 8000);
}

/** 지난 대화 열기. 답하는 중이면 이어 받는다 */
export async function openChat(id: string) {
  if (state.chat?.id === id && !state.problem) return;
  const my = ++opening;
  run = null; sent.clear();
  set({ ...empty(state.stamp), loading: true });
  const [chat, rows, me] = await Promise.all([
    supabase.from("ai_chats" as never).select("id, title, user_id").eq("id", id).maybeSingle(),
    supabase.from("ai_messages" as never).select("id, role, content, status, meta, helpful, created_at").eq("chat_id", id).eq("replaced", false).order("seq", { ascending: false }).limit(200),
    supabase.auth.getSession(),
  ]);
  if (my !== opening) return;
  const c = chat.data as unknown as { id: string; title: string; user_id: string } | null;
  if (chat.error || rows.error) return set({ loading: false, problem: "대화를 불러오지 못했어요. 인터넷을 확인하고 다시 열어 주세요." });
  if (!c || c.user_id !== me.data.session?.user.id) return set({ loading: false, problem: "지워졌거나 볼 수 없는 대화예요." });
  const msgs = (rows.data as unknown as AskRow[]).reverse().map((r) => rowToMsg(r)), last = msgs.at(-1);
  set({ chat: { id: c.id, title: c.title }, msgs, loading: false, lastAt: Date.now() });
  if (last?.role === "assistant" && last.status === "running") {
    const r: Run = { at: last.id, ac: new AbortController(), answer: last.id, stop: false, over: false };
    run = r; set({ busy: true });
    await follow(r);
    if (run === r) { run = null; set({ busy: false, stamp: state.stamp + 1 }); }
  }
}

/** 도움 됐어요 / 안 됐어요 */
export async function askVote(id: string, helpful: boolean): Promise<boolean> {
  const was = state.msgs.find((m) => m.id === id)?.helpful ?? null;
  patch(id, (m) => ({ ...m, helpful }));
  const { error } = await supabase.from("ai_messages" as never).update({ helpful } as never).eq("id", id);
  if (error) patch(id, (m) => ({ ...m, helpful: was }));
  return !error;
}

/** 목록에서 이름을 바꾸거나 지웠을 때 지금 대화도 맞춘다 */
export function chatRenamed(id: string, title: string) { set(state.chat?.id === id ? { chat: { id, title }, stamp: state.stamp + 1 } : { stamp: state.stamp + 1 }); }
export function chatDeleted(id: string) { if (state.chat?.id === id) newChat(); else set({ stamp: state.stamp + 1 }); }
