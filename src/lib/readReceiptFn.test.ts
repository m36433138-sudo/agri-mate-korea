// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_LEVELS } from "./aiModels";

/** 서버 함수 read-receipt 전체 흐름: 읽기 → 검산 → 안 맞으면 더 좋은 AI로 한 번 더 (인터넷만 흉내) */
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
let models: string[] = [], prompts: string[] = [], replies: (object | null)[] = [], note: string | null = null;
beforeAll(async () => {
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const text = (init?.body as string | undefined) ?? (input instanceof Request ? await input.text() : "");
    if (url.includes("/auth/v1/user")) return js({ id: "p", aud: "authenticated" });
    if (url.includes("/rpc/has_role")) return js(true);
    if (url.includes("/rpc/")) { if (url.includes("ai_finish")) note = JSON.parse(text).p_error; return js(url.includes("ai_claim") ? { ok: true, id: "u" } : true); }
    if (url.includes("/companies")) return js([{ company_name: "주식회사 우리농기", business_number: "123-45-67891" }]);
    const b = JSON.parse(text);
    models.push(b.model);
    prompts.push(b.messages[0].content[1].text);
    const r = replies.shift();
    return r ? sse(JSON.stringify(r)) : new Response("{}", { status: 400 });
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  // 주소를 변수로 두어 앱 타입 검사(tsc)가 Deno용 코드까지 따라가지 않게 한다
  const fn = "../../supabase/functions/read-receipt/index.ts";
  await import(/* @vite-ignore */ fn);
});
beforeEach(() => { models = []; prompts = []; replies = []; note = null; });

const line = (quantity: number, unit_price: number, amount: number) => ({ date: null, merchant: null, description: "필터", quantity, unit_price, amount, category: "부품 매입" });
const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const doc = (x: object) => ({ doc_type: "거래명세서", vendor: "가나상사", business_number: null, date: today, payment_method: null, card_last4: null, total: 110_000, vat: 10_000, statement_balance: null, items: [line(2, 50_000, 100_000)], ...x });
const read = async () => {
  const res = await handler(new Request("http://fn", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ file: `data:image/jpeg;base64,${btoa("x")}`, filename: "명세서.jpg" }) }));
  return { status: res.status, body: await res.json() };
};
const { careful, best } = AI_LEVELS;

describe("read-receipt", () => {
  it("검산이 맞으면 한 번만 읽는다", async () => {
    replies = [doc({})];
    const r = await read();
    expect(models).toEqual([careful.model]);
    expect(prompts[0]).toContain(today);
    expect(r.body.check).toEqual({ problems: [], sumOk: true });
    expect(note).toBeNull();
  });
  it("안 맞으면 어디가 안 맞는지 알려 주고 더 좋은 AI로 다시 읽어 바로잡는다", async () => {
    replies = [doc({ items: [line(2, 50_000, 180_000)] }), doc({})];
    const r = await read();
    expect(models).toEqual([careful.model, best.model]);
    expect(prompts[1]).toContain("180,000원");
    expect(r.body.items[0].amount).toBe(100_000);
    expect(r.body.check).toEqual({ problems: [], sumOk: true, reread: true, same: false });
    expect(note).toContain("다시 읽음");
  });
  it("두 번 읽어도 같으면 그대로 두고 표시한다", async () => {
    const odd = doc({ total: 105_000, vat: null });
    replies = [odd, odd];
    const r = await read();
    expect(r.body.total).toBe(105_000);
    expect(r.body.check).toMatchObject({ sumOk: false, reread: true, same: true });
    expect(r.body.check.problems).toHaveLength(1);
  });
  it("다시 읽기가 실패해도 처음 읽은 것을 돌려준다", async () => {
    replies = [doc({ items: [line(2, 50_000, 180_000)] }), null];
    const r = await read();
    expect(r.status).toBe(200);
    expect(r.body.items[0].amount).toBe(180_000);
    expect(r.body.check.reread).toBeUndefined();
    expect(note).toContain("다시 읽기 실패");
  });
  it("틀리게 읽은 사업자번호는 비우고 알린다 (다시 읽지는 않는다)", async () => {
    replies = [doc({ business_number: "123-45-67890" })];
    const r = await read();
    expect(models).toHaveLength(1);
    expect(r.body.business_number).toBeNull();
    expect(r.body.check.problems.map((p: { kind: string }) => p.kind)).toEqual(["biz"]);
  });
});
