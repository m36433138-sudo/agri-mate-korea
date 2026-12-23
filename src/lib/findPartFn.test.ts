// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_LEVELS } from "./aiModels";

/** 서버 함수 find-part-by-photo 전체 흐름: 하루 횟수 → 도면 고르기 → 도면과 대조 (인터넷만 흉내) */
let handler: (req: Request) => Promise<Response>;
vi.stubGlobal("Deno", {
  env: { get: (k: string) => ({ ANTHROPIC_API_KEY: "test", SUPABASE_URL: "http://db.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "svc" } as Record<string, string>)[k] },
  serve: (h: typeof handler) => { handler = h; },
});
const js = (x: unknown) => new Response(JSON.stringify(x), { headers: { "content-type": "application/json" } });
const sse = (text: string) => {
  const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  return new Response(ev("message_start", { message: { id: "m", type: "message", role: "assistant", content: [], model: "x", stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } })
    + ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }) + ev("content_block_delta", { index: 0, delta: { type: "text_delta", text } })
    + ev("content_block_stop", { index: 0 }) + ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 10 } }) + ev("message_stop", {}),
  { headers: { "content-type": "text/event-stream" } });
};
const LIMIT = "이 기능은 한 사람 하루 3번까지예요. 오늘은 다 썼고, 내일 다시 쓸 수 있어요.";
let models: string[] = [], replies: (object | "slow")[] = [], over = false, finished: { p_status?: string; p_error?: string | null } | null = null;
let clock = new AbortController();
beforeAll(async () => {
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const text = (init?.body as string | undefined) ?? "";
    if (url.includes("/auth/v1/user")) return js({ id: "p", aud: "authenticated" });
    if (url.includes("/rpc/")) {
      if (url.includes("ai_finish")) finished = JSON.parse(text);
      return js(url.includes("ai_claim") ? (over ? { ok: false, message: LIMIT } : { ok: true, id: "u" }) : true);
    }
    if (url.includes("/rest/v1/diagrams")) return js([{ id: "d1", title: "Fig.1 엔진", image_path: "a.webp" }, { id: "d2", title: "Fig.2 미션", image_path: "b.webp" }]);
    if (url.includes("/rest/v1/diagram_hotspots")) return js([{ part_code: "1A2345-00001", part_name: "패킹", callout_no: "3" }]);
    if (url.includes("/storage/")) return new Response("{}", { status: 404 });
    models.push(JSON.parse(text).model);
    const r = replies.shift();
    if (r !== "slow") return sse(JSON.stringify(r));
    clock.abort(new DOMException("timeout", "TimeoutError"));
    throw new DOMException("aborted", "AbortError");
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(AbortSignal, "timeout").mockImplementation(() => clock.signal);
  // 주소를 변수로 두어 앱 타입 검사(tsc)가 Deno용 코드까지 따라가지 않게 한다
  const fn = "../../supabase/functions/find-part-by-photo/index.ts";
  await import(/* @vite-ignore */ fn);
});
beforeEach(() => { models = []; replies = []; over = false; finished = null; clock = new AbortController(); });
const find = async () => {
  const res = await handler(new Request("http://fn", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ image: `data:image/jpeg;base64,${btoa("x")}`, model: "YR6D", diagram_ids: ["d1", "d2"] }) }));
  return { status: res.status, body: await res.json() };
};
const step1 = { description: "고무 패킹", label_codes: [], picks: [{ n: 1, reason: "엔진 쪽" }] };
const hit = (part_code: string) => ({ fig: 1, part_code, confidence: "보통", reason: "모양" });

describe("find-part-by-photo", () => {
  it("가장 좋은 AI로 두 번 묻고, 도면에 없는 번호는 버린다", async () => {
    replies = [step1, { matches: [hit("1A2345-00001"), hit("9Z9999-99999")] }];
    const r = await find();
    expect(models).toEqual([AI_LEVELS.best.model, AI_LEVELS.best.model]);
    expect(r.body.matches.map((m: { part_code: string }) => m.part_code)).toEqual(["1A2345-00001"]);
    expect(r.body.degraded).toBe(false);
    expect(finished?.p_status).toBe("ok");
  });
  it("하루 횟수를 다 쓰면 AI를 부르지 않고 429로 까닭을 알린다", async () => {
    over = true;
    const r = await find();
    expect(r).toEqual({ status: 429, body: expect.objectContaining({ error: LIMIT }) });
    expect(models).toEqual([]);
  });
  it("시간이 다 되면 고른 도면까지만 보여 주고, 시작도 못 했으면 실패로 끝내 횟수에 넣지 않는다", async () => {
    replies = [step1, "slow"];
    const r = await find();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ matches: [], areas: [{ diagram_id: "d1" }] });
    clock = new AbortController(); replies = ["slow"];
    const no = await find();
    expect(no.status).toBe(504);
    expect(no.body.error).toContain("너무 오래");
    expect(finished?.p_status).toBe("error");
  });
});
