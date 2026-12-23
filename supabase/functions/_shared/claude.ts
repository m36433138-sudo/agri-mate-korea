// 모든 AI 기능이 쓰는 Claude 연결 + 하루 한도.
// - 키: 함수 비밀값 ANTHROPIC_API_KEY (관리자가 Lovable 비밀값 창에서 등록, 코드·채팅에 적지 않음)
// - 모델: 기능마다 어떤 AI를 쓰는지는 aiModels.ts 한 곳에서 정한다.
// - 한도: 부르기 전에 ai_claim(사람·기능)으로 오늘 쓴 횟수·금액을 확인하고, 끝나면 ai_finish로 토큰·비용을 남긴다.
//   ai_claim / ai_finish 는 service_role 만 부를 수 있어 직원이 사용 기록을 꾸밀 수 없다.
import Anthropic from "npm:@anthropic-ai/sdk@1.15.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { levelOf, modelOf, usageCostUsd, type AiLevel, type Usage } from "./aiModels.ts";

/** 직원에게 그대로 보여 줄 문구와 HTTP 상태를 가진 오류 */
export class AiUserError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

let client: Anthropic | null = null;
export function claude(): Anthropic {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) throw new AiUserError("AI 키가 아직 등록되지 않았어요. 관리자에게 알려 주세요.", 503);
  client ??= new Anthropic({ apiKey, maxRetries: 2 });
  return client;
}

function statusOf(e: unknown): number | null {
  if (e instanceof Anthropic.APIError) {
    if (typeof e.status === "number") return e.status;
    // 스트림 도중 오류는 상태 없이 온다 → 오류 종류로 판단
    const type = (e as unknown as { type?: string }).type ?? (e.error as { error?: { type?: string } } | undefined)?.error?.type;
    return ({ overloaded_error: 529, rate_limit_error: 429, billing_error: 402, authentication_error: 401, permission_error: 403 } as Record<string, number>)[type ?? ""] ?? 500;
  }
  return null;
}

/** 오류를 직원이 알아볼 문구 + 돌려줄 상태로 바꾼다 */
export function aiFailure(e: unknown, fallback = "AI가 지금 처리하지 못했어요. 잠시 뒤 다시 해 주세요."): { message: string; status: number } {
  if (e instanceof AiUserError) return { message: e.message, status: e.status };
  const status = statusOf(e);
  if (status == null) return { message: fallback, status: 500 };
  const code = (e as { errorCode?: string }).errorCode;
  if (status === 401) return { message: "AI 키가 맞지 않아요. 관리자가 키를 다시 등록해야 해요.", status: 503 };
  if (status === 402) return { message: "AI 요금(크레딧)이 바닥났어요. 관리자가 Claude 콘솔에서 충전해야 해요.", status: 402 };
  if (status === 403) return { message: "AI 사용이 막혀 있어요. 관리자에게 알려 주세요.", status: 403 };
  if (status === 429 && code === "enforced_spend_limit_reached") return { message: "이번 달 AI 요금 한도에 닿았어요. 관리자가 Claude 콘솔에서 한도를 올려야 해요.", status: 429 };
  if (status === 429) return { message: "AI 요청이 몰려 있어요. 잠시 뒤 다시 해 주세요.", status: 429 };
  if (status === 413) return { message: "파일이 너무 커요. 더 작은 파일로 다시 해 주세요.", status: 413 };
  if (status === 529 || status === 503) return { message: "AI가 지금 바빠요. 잠시 뒤 다시 해 주세요.", status: 503 };
  return { message: fallback, status: status >= 500 ? 502 : 400 };
}

// ---------------- 하루 한도 ----------------

function admin() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
}

export type AiRun = {
  /** 이 기능이 쓰는 AI */
  level: AiLevel;
  /** 한 번의 사용(여러 번 부르는 기능은 합쳐서) 동안 토큰과 요금을 더한다 */
  add(u: Usage | null | undefined, model: string): void;
  /** 정해 둔 AI를 못 써서 기본 AI로 읽었는지 (화면에 알려 준다) */
  degraded: boolean;
  /** 사용 기록에 남길 말 (다시 읽음, 기본 AI로 바꿈 …) */
  note(text: string): void;
  finish(status: "ok" | "error", error?: string): Promise<void>;
  /** 스트림이 기록 닫기를 넘겨받았는지 (runAi가 먼저 닫지 않게) */
  streaming?: boolean;
};

/**
 * AI를 부르기 전에 오늘 한도를 확인하고 사용 기록을 연다. 넘었으면 AiUserError(429).
 * feature: 기능 이름 (help-chat, read-receipt …)
 */
export async function startAi(userId: string, feature: string): Promise<AiRun> {
  claude(); // 키가 없으면 기록을 남기기 전에 멈춘다
  const db = admin();
  const { data, error } = await db.rpc("ai_claim", { p_user: userId, p_feature: feature });
  if (error) {
    console.error("[ai] claim failed", error);
    throw new AiUserError("AI 사용량을 확인하지 못했어요. 잠시 뒤 다시 해 주세요.", 503);
  }
  const r = data as { ok: boolean; id?: string; message?: string };
  if (!r?.ok || !r.id) throw new AiUserError(r?.message ?? "오늘 AI 사용 한도를 다 썼어요.", 429);
  const id = r.id;
  const sum = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  // 요금표가 모델·프롬프트 길이마다 달라 부를 때마다 따로 계산해 더한다
  let cost = 0;
  const models: string[] = [];
  const notes: string[] = [];
  let done = false;
  return {
    level: levelOf(feature),
    degraded: false,
    note(text) { notes.push(text); },
    add(u, model) {
      if (!u) return;
      if (!models.includes(model)) models.push(model);
      cost += usageCostUsd(model, u);
      sum.input_tokens += u.input_tokens ?? 0;
      sum.output_tokens += u.output_tokens ?? 0;
      sum.cache_read_input_tokens += u.cache_read_input_tokens ?? 0;
      sum.cache_creation_input_tokens += u.cache_creation_input_tokens ?? 0;
    },
    async finish(status, err) {
      if (done) return;
      done = true;
      const { error: fe } = await db.rpc("ai_finish", {
        p_id: id, p_status: status,
        p_input: sum.input_tokens, p_output: sum.output_tokens,
        p_cache_read: sum.cache_read_input_tokens, p_cache_write: sum.cache_creation_input_tokens,
        p_cost: cost, p_model: models.join("+") || modelOf(levelOf(feature)), p_error: [...notes, err].filter(Boolean).join(" · ").slice(0, 500) || null,
      });
      if (fe) console.error("[ai] finish failed", fe);
    },
  };
}

// ---------------- 부르기 ----------------

type Params = Omit<Anthropic.MessageCreateParamsNonStreaming, "model" | "stream">;

async function askOnce(run: AiRun, params: Params, model: string, signal?: AbortSignal): Promise<Anthropic.Message> {
  const stream = claude().messages.stream({ ...params, model }, { signal });
  try {
    const msg = await stream.finalMessage();
    run.add(msg.usage, model);
    return msg;
  } catch (e) {
    run.add(stream.currentMessage?.usage, model);
    throw e;
  }
}

/** 정해진 JSON 모양을 끝내 못 맞추고 멈춘 응답 (200으로 오지만 내용은 버려야 한다) */
const shapeFailed = (m: Anthropic.Message) => (m.stop_reason as string) === "schema_enforcement_failed";

/** 기본 AI로 바꿔 읽어도 될 오류인지. 키·크레딧·요금 한도·파일 크기는 바꿔도 똑같이 막힌다 */
function canFallBack(e: unknown): boolean {
  const status = statusOf(e);
  if (status == null || status === 401 || status === 402 || status === 413) return false;
  return !(status === 429 && (e as { errorCode?: string }).errorCode === "enforced_spend_limit_reached");
}

/**
 * 한 번 묻고 끝까지 받는다 (긴 응답도 끊기지 않게 스트리밍으로 받아 합친다).
 * AI는 기능에 정해 둔 것(aiModels.ts). 그 AI가 바쁘거나 거절하면 기본 AI로 읽고 run.degraded를 켠다 — 화면이 직원에게 알린다.
 * level: 이번만 다른 AI로 · fallback: false면 기본 AI로 바꾸지 않고 실패한다
 */
export async function askClaude(run: AiRun, params: Params, signal?: AbortSignal, opts: { level?: AiLevel; fallback?: boolean } = {}): Promise<Anthropic.Message> {
  const level = opts.level ?? run.level;
  const model = modelOf(level);
  const canDrop = level !== "basic" && opts.fallback !== false;
  try {
    let msg = await askOnce(run, params, model, signal);
    if (shapeFailed(msg)) msg = await askOnce(run, params, model, signal);
    if (!canDrop || (msg.stop_reason !== "refusal" && !shapeFailed(msg))) return msg;
    run.note(`기본 AI로 읽음 (${msg.stop_reason})`);
  } catch (e) {
    if (!canDrop || signal?.aborted || !canFallBack(e)) throw e;
    console.error("[ai] fallback", e);
    run.note(`기본 AI로 읽음 (${statusOf(e)} ${e instanceof Error ? e.message.slice(0, 200) : ""})`);
  }
  run.degraded = true;
  return await askOnce(run, params, modelOf("basic"), signal);
}

/** 화면이 보낸 대화: 빈 말은 빼고, 첫 말은 사람 말부터 (Claude는 사람 말로 시작해야 한다) */
export function chatTurns(list: { role: "user" | "assistant"; content: string }[]): Anthropic.MessageParam[] {
  const out = list.filter((m) => m.content.trim());
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

/** 응답의 글자 부분만 (생각 블록은 건너뛴다) */
export function textOf(msg: Anthropic.Message): string {
  return msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

/** 구조화 출력(JSON 스키마)으로 받은 응답을 해석한다 */
export function jsonOf<T = any>(msg: Anthropic.Message): T {
  if (msg.stop_reason === "refusal") throw new AiUserError("AI가 이 자료는 처리할 수 없다고 했어요.", 422);
  if (msg.stop_reason === "max_tokens") throw new AiUserError("내용이 너무 많아 끝까지 읽지 못했어요. 나눠서 올려 주세요.", 422);
  if (shapeFailed(msg)) throw new AiUserError("AI 응답을 해석하지 못했어요. 다시 해 주세요.", 502);
  const text = textOf(msg).trim();
  try { return JSON.parse(text) as T; } catch { /* 아래 */ }
  const m = text.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]) as T; } catch { /* 아래 */ } }
  throw new AiUserError("AI 응답을 해석하지 못했어요. 다시 해 주세요.", 502);
}

/** JSON 스키마 응답 형식 */
export const jsonFormat = (schema: Record<string, unknown>) => ({ format: { type: "json_schema" as const, schema } });

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

/** data URL 사진 → Claude 이미지 블록 (종류·크기 확인) */
export function imageBlock(dataUrl: string): Anthropic.ImageBlockParam {
  const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/s.exec(dataUrl);
  const type = m?.[1] === "image/jpg" ? "image/jpeg" : m?.[1];
  if (!m || !IMAGE_TYPES.includes(type as typeof IMAGE_TYPES[number])) throw new AiUserError("사진은 JPG·PNG로 올려 주세요.", 400);
  if (m[2].length * 0.75 > 5_000_000) throw new AiUserError("사진이 너무 커요 (5MB 넘음). 더 작게 찍어 다시 올려 주세요.", 413);
  return { type: "image", source: { type: "base64", media_type: type as typeof IMAGE_TYPES[number], data: m[2] } };
}

/** base64 PDF → Claude 문서 블록 */
export function pdfBlock(base64: string): Anthropic.DocumentBlockParam {
  if (base64.length * 0.75 > 30_000_000) throw new AiUserError("PDF가 너무 커요. 나눠서 올려 주세요.", 413);
  return { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } };
}

/**
 * 채팅 화면용: Claude 스트림을 화면이 이미 읽는 형식(data: {"choices":[{"delta":{"content":…}}]})으로 바꿔 흘려 보낸다.
 * 끝나면 사용 기록을 닫는다. 도중에 끊기면 그 이유를 글로 덧붙인다.
 * head: 글보다 먼저 한 번 보내는 덧붙임 자료 (채팅의 참고 자료 목록)
 */
export function streamChat(run: AiRun, params: Params, signal: AbortSignal, headers: Record<string, string>, head?: Record<string, unknown>): Response {
  run.streaming = true;
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const send = (t: string) => {
        try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: t } }] })}\n\n`)); } catch { /* 화면이 닫힘 */ }
      };
      if (head) { try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify(head)}\n\n`)); } catch { /* 화면이 닫힘 */ } }
      const model = modelOf(run.level);
      const stream = claude().messages.stream({ ...params, model }, { signal });
      stream.on("text", (t) => send(t));
      try {
        const msg = await stream.finalMessage();
        run.add(msg.usage, model);
        if (msg.stop_reason === "refusal") send("\n\n이 질문에는 답할 수 없어요. 다르게 물어봐 주세요.");
        else if (msg.stop_reason === "max_tokens") send("\n\n(답이 길어 여기까지만 보여 드려요)");
        await run.finish("ok");
      } catch (e) {
        run.add(stream.currentMessage?.usage, model);
        const f = aiFailure(e);
        await run.finish("error", e instanceof Error ? e.message : String(e));
        if (!signal.aborted) send(`\n\n(${f.message})`);
      } finally {
        try { ctrl.enqueue(enc.encode("data: [DONE]\n\n")); ctrl.close(); } catch { /* 이미 닫힘 */ }
      }
    },
  });
  return new Response(body, { headers: { ...headers, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
}

/** 기능 하나를 한도 안에서 실행: 시작 → fn → 기록 닫기. 실패는 직원용 문구로 바꿔 JSON으로 돌려준다 */
export async function runAi(
  userId: string,
  feature: string,
  headers: Record<string, string>,
  fn: (run: AiRun) => Promise<unknown>,
  fallback?: string,
): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
  let run: AiRun | null = null;
  try {
    run = await startAi(userId, feature);
    const out = await fn(run);
    if (!run.streaming) await run.finish("ok");
    return out instanceof Response ? out : json(out);
  } catch (e) {
    console.error(`[ai] ${feature}`, e);
    await run?.finish("error", e instanceof Error ? e.message : String(e));
    const f = aiFailure(e, fallback);
    return json({ error: f.message }, f.status);
  }
}
