// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_LEVELS, usageCostUsd } from "./aiModels";

/** 서버의 AI 연결(_shared/claude.ts)을 진짜 SDK로 부르되 인터넷만 흉내 낸다 */
const BASIC = AI_LEVELS.basic.model, CAREFUL = AI_LEVELS.careful.model, BEST = AI_LEVELS.best.model, TOP = AI_LEVELS.top.model;

vi.stubGlobal("Deno", { env: { get: (k: string) => ({ ANTHROPIC_API_KEY: "test", SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "svc" } as Record<string, string>)[k] } });

const sse = (text: string, stop: string) => {
  const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const body = ev("message_start", { message: { id: "m", type: "message", role: "assistant", content: [], model: "x", stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 0 } } })
    + ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } })
    + ev("content_block_delta", { index: 0, delta: { type: "text_delta", text } })
    + ev("content_block_stop", { index: 0 })
    + ev("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 100 } })
    + ev("message_stop", {});
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
};
const fail = (status: number, type: string) => new Response(JSON.stringify({ type: "error", error: { type, message: type } }), { status, headers: { "content-type": "application/json", "x-should-retry": "false" } });

let calls: { model: string; body: Record<string, unknown> }[] = [];
let finished: Record<string, unknown> | null = null;
let replies: (() => Response)[] = [];

beforeEach(() => {
  calls = []; finished = null; replies = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const text = (init?.body as string | undefined) ?? (input instanceof Request ? await input.text() : "");
    const body = text ? JSON.parse(text) : {};
    if (url.includes("/rpc/ai_claim")) return new Response(JSON.stringify({ ok: true, id: "u1" }), { headers: { "content-type": "application/json" } });
    if (url.includes("/rpc/ai_finish")) { finished = body; return new Response("null", { headers: { "content-type": "application/json" } }); }
    calls.push({ model: body.model, body });
    return replies.shift()!();
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

// 주소를 변수로 두어 앱 타입 검사(tsc)가 Deno용 코드까지 따라가지 않게 한다
const FILE = "../../supabase/functions/_shared/claude.ts";
const load = () => import(/* @vite-ignore */ FILE);
const params = { max_tokens: 100, messages: [{ role: "user" as const, content: "읽어 줘" }] };

describe("askClaude", () => {
  it("기능에 정한 AI로 부르고 그 요금·이름을 남긴다", async () => {
    const { askClaude, startAi } = await load();
    replies = [() => sse("{}", "end_turn")];
    const run = await startAi("p", "read-receipt");
    await askClaude(run, params);
    await run.finish("ok");
    expect(calls.map((c) => c.model)).toEqual([BEST]);
    expect(calls[0].body.thinking).toBeUndefined();
    expect(finished).toMatchObject({ p_model: BEST, p_status: "ok", p_error: null, p_input: 1000, p_output: 100 });
    expect(finished!.p_cost).toBeCloseTo(usageCostUsd(BEST, { input_tokens: 1000, output_tokens: 100 }), 8);
    expect(run.degraded).toBe(false);
  });

  it("싼 기능은 기본 AI 그대로", async () => {
    const { askClaude, startAi } = await load();
    replies = [() => sse("ok", "end_turn")];
    await askClaude(await startAi("p", "ingest-document"), params);
    expect(calls.map((c) => c.model)).toEqual([BASIC]);
  });

  it("그 AI를 쓸 수 없으면 한 단계 아래 AI로 읽고 알린다 (두 요금을 더하고 이유를 남긴다)", async () => {
    const { askClaude, startAi } = await load();
    replies = [() => fail(404, "not_found_error"), () => sse("{}", "end_turn")];
    const run = await startAi("p", "read-receipt");
    await askClaude(run, params);
    await run.finish("ok");
    expect(calls.map((c) => c.model)).toEqual([BEST, CAREFUL]);
    expect(run.degraded).toBe(true);
    expect(finished!.p_model).toBe(CAREFUL);
    expect(finished!.p_error).toContain("아래 AI로 읽음");
  });

  it("키·크레딧 문제는 바꿔도 같으니 바로 알린다", async () => {
    const { askClaude, startAi, aiFailure } = await load();
    for (const [status, type] of [[401, "authentication_error"], [402, "billing_error"]] as const) {
      calls = [];
      replies = [() => fail(status, type)];
      const e = await askClaude(await startAi("p", "read-receipt"), params).catch((x) => x);
      expect(calls).toHaveLength(1);
      expect(aiFailure(e).message).toMatch(/키|크레딧/);
    }
  });

  it("모양을 못 맞춘 응답은 버리고 같은 AI로 한 번 더, 그래도 안 되면 한 단계 아래 AI로", async () => {
    const { askClaude, startAi, jsonOf } = await load();
    replies = [() => sse('{"a":', "schema_enforcement_failed"), () => sse('{"a":1}', "end_turn")];
    expect(jsonOf(await askClaude(await startAi("p", "read-receipt"), params))).toEqual({ a: 1 });
    expect(calls.map((c) => c.model)).toEqual([BEST, BEST]);
    calls = [];
    replies = [() => sse("{", "schema_enforcement_failed"), () => sse("{", "schema_enforcement_failed"), () => sse('{"a":2}', "end_turn")];
    const run = await startAi("p", "read-receipt");
    expect(jsonOf(await askClaude(run, params))).toEqual({ a: 2 });
    expect(calls.map((c) => c.model)).toEqual([BEST, BEST, CAREFUL]);
    expect(run.degraded).toBe(true);
  });

  it("다시 읽기: 더 좋은 AI로, 실패해도 기본 AI로 바꾸지 않는다", async () => {
    const { askClaude, startAi } = await load();
    replies = [() => sse("{}", "end_turn"), () => sse("{}", "end_turn"), () => fail(400, "invalid_request_error")];
    const run = await startAi("p", "read-receipt");
    await askClaude(run, params);
    await askClaude(run, params, undefined, { level: "top", fallback: false });
    await expect(askClaude(run, params, undefined, { level: "top", fallback: false })).rejects.toThrow();
    run.note("검산 안 맞아 다시 읽음");
    await run.finish("ok");
    expect(calls.map((c) => c.model)).toEqual([BEST, TOP, TOP]);
    expect(run.degraded).toBe(false);
    expect(finished).toMatchObject({ p_model: `${BEST}+${TOP}`, p_error: "검산 안 맞아 다시 읽음", p_input: 2000 });
  });
});
