// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_LEVELS } from "./aiModels";

/** 서버 함수 ai-books 전체: 진짜 코드와 진짜 SDK, 인터넷(AI·DB)만 흉내 낸다 */
let handler: (req: Request) => Promise<Response>;
vi.stubGlobal("Deno", { env: { get: (k: string) => ({ ANTHROPIC_API_KEY: "test", SUPABASE_URL: "http://db.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "svc" } as Record<string, string>)[k] }, serve: (h: typeof handler) => { handler = h; } });
const js = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const sse = (text: string) => new Response(ev("message_start", { message: { id: "m", type: "message", role: "assistant", content: [], model: "x", stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } })
  + ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }) + ev("content_block_delta", { index: 0, delta: { type: "text_delta", text } }) + ev("content_block_stop", { index: 0 })
  + ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 10 } }) + ev("message_stop", {}), { headers: { "content-type": "text/event-stream" } });
type Body = { model: string; system: { text: string }[]; messages: { content: string }[] };
let ai: Body[] = [], rpc: { name: string; body: Record<string, any>; auth: string }[] = [], answers: Record<string, Response | unknown> = {}, reply: unknown = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
beforeAll(async () => {
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input), text = (init?.body as string | undefined) ?? "", headers = new Headers(init?.headers);
    if (url.includes("/auth/v1/user")) return js({ id: "p", aud: "authenticated" });
    if (url.includes("/rpc/")) {
      const name = url.split("/rpc/")[1]; rpc.push({ name, body: text ? JSON.parse(text) : {}, auth: headers.get("authorization") ?? "" });
      const a = answers[name]; return a instanceof Response ? a.clone() : js(a ?? (name === "ai_claim" ? { ok: true, id: "u" } : 1));
    }
    ai.push(JSON.parse(text)); return sse(JSON.stringify(reply));
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const fn = "../../supabase/functions/ai-books/index.ts"; await import(/* @vite-ignore */ fn);
});
const ID = "00000000-0000-4000-8000-000000000601";
beforeEach(() => { ai = []; rpc = []; reply = {}; answers = { ai_books_bank: { loans: [], cards: [], accounts: [], rows: [{ id: ID, date: "2026-12-04", amount: 1000, party: "가나생명", text: null, branch: "장흥", vendors: null, invoices: null, spent: null }] }, gl_account_list: { can_write: true, rows: [] } }; });
const call = async (body: object) => { const r = await handler(new Request("http://fn", { method: "POST", headers: { Authorization: "Bearer 나" .replace("나", "me") }, body: JSON.stringify(body) })); return { status: r.status, body: await r.json() }; };
const stored = () => rpc.find((r) => r.name === "ai_books_store");

describe("ai-books", () => {
  it("출금: 부른 사람의 로그인으로 읽고, 추천은 서버만 적고, 돈 기록은 건드리지 않는다", async () => {
    reply = { rows: [{ n: 1, say: "보험회사예요", sure: true, question: null, answers: [{ label: "보험료예요", kind: "expense", category: "보험료", vendor: null, tax: null, loan: null, all_interest: null, card: null, account: null, note: null }] }] };
    const r = await call({ action: "bank", ids: [ID, "이상한것"] });
    expect(r.status).toBe(200); expect(r.body.tips[ID].answers[0].category).toBe("보험료");
    expect(ai[0].model).toBe(AI_LEVELS.best.model);
    expect(rpc.find((x) => x.name === "ai_books_bank")).toMatchObject({ body: { p_ids: [ID] }, auth: "Bearer me" });
    expect(stored()).toMatchObject({ auth: "Bearer svc", body: { p_target: "bank", p_user: "p" } });
    expect(new Set(rpc.map((x) => x.name))).toEqual(new Set(["ai_books_bank", "ai_claim", "ai_books_store", "ai_finish"]));
  });
  it("볼 줄이 없거나 권한이 없으면 AI를 부르지 않는다", async () => {
    answers.ai_books_bank = { loans: [], cards: [], accounts: [], rows: [] };
    expect((await call({ action: "bank", ids: [ID] })).body).toEqual({ tips: {} });
    answers.ai_books_bank = js({ code: "P0001", message: "통장 거래를 정리할 권한이 없어요" }, 400);
    expect(await call({ action: "bank", ids: [ID] })).toMatchObject({ status: 403, body: { error: "통장 거래를 정리할 권한이 없어요" } });
    answers.gl_account_list = { can_write: false };
    expect((await call({ action: "words", text: "전기요금", today: "2027-01-02", accounts: Array.from({ length: 12 }, (_, i) => `${800 + i} 계정`) })).status).toBe(403);
    expect((await call({ action: "bank", ids: [] })).status).toBe(400);
    expect(ai).toHaveLength(0);
  });
  it("말로 적기: 맞지 않는 전표는 돌려주지 않는다", async () => {
    const words = () => call({ action: "words", text: "전기요금 1000원 아직 안 냈어요", today: "2027-01-02", accounts: Array.from({ length: 12 }, (_, i) => `${810 + i} 계정${i}`) });
    const v = (c: number) => ({ kind: "voucher", say: "적었어요", screen: null, question: null, choices: [], date: null, memo: "전기", lines: [{ side: "D", code: "815", partner: null, memo: null, amount: 1000 }, { side: "C", code: "816", partner: null, memo: null, amount: c }], check: null });
    reply = v(1000); expect((await words()).body.reply).toMatchObject({ kind: "voucher", d: "2027-01-02" }); expect(ai[0].system[0].text).toContain("815 계정5");
    reply = v(900); expect((await words()).status).toBe(422);
    expect(stored()).toBeUndefined();
  });
});
