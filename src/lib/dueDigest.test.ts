// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { digestMessage } from "./dueDigest";

describe("아침 알림 글", () => {
  const line = (title: string, days: number) => ({ title, days });
  it("급한 것부터 세 줄, 나머지는 몇 가지인지만", () => {
    const m = digestMessage({ user_id: "u", n: 5, overdue: 1, today_n: 1, lines: [line("서류 내기", -2), line("보험 다시 들기", 0), line("신고", 1), line("계약", 5), line("점검", 7)] });
    expect(m.title).toBe("기한 알림 · 오늘까지 1가지, 지난 것 1가지, 다가오는 것 3가지");
    expect(m.body).toBe("오늘 보험 다시 들기\n내일 신고\n5일 뒤 계약\n외 2가지");
    expect(m.url).toBe("/due");
  });
  it("하나뿐이면 군더더기가 없다", () => {
    expect(digestMessage({ user_id: "u", n: 1, overdue: 0, today_n: 0, lines: [line("보험", 3)] })).toMatchObject({ title: "기한 알림 · 다가오는 것 1가지", body: "3일 뒤 보험" });
  });
});

/** 서버 함수 due-digest 전체 흐름 (인터넷만 흉내) */
describe("due-digest", () => {
  let handler: (req: Request) => Promise<Response>;
  let calls: { url: string; body: Record<string, unknown> }[] = [];
  let holiday = false, rows: object[] = [];
  const js = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
  const SECRET = "x".repeat(40);
  const run = (secret = SECRET, method = "POST") => handler(new Request("http://fn", { method, headers: { "x-cron-secret": secret } }));
  const called = (name: string) => calls.filter((c) => c.url.includes(`/rpc/${name}`));
  beforeAll(async () => {
    vi.stubGlobal("Deno", { env: { get: (k: string) => ({ SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "svc" } as Record<string, string>)[k] }, serve: (h: typeof handler) => { handler = h; } });
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input), body = init?.body ? JSON.parse(init.body as string) : {};
      calls.push({ url, body });
      if (url.includes("check_cron_secret")) return js(body.p_secret === SECRET && body.p_name === "due_digest");
      if (url.includes("kr_is_holiday")) return js(holiday);
      if (url.includes("claim_due_digest")) return js(rows);
      if (url.includes("push_subscriptions")) return js([]);
      return js(1);
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = "../../supabase/functions/due-digest/index.ts";
    await import(/* @vite-ignore */ fn);
  });
  beforeEach(() => { calls = []; holiday = false; rows = []; vi.setSystemTime(new Date("2026-12-27T23:20:00Z")); });

  it("비밀값이 틀리면 아무것도 하지 않는다", async () => {
    expect((await run("short")).status).toBe(401);
    expect((await run("y".repeat(40))).status).toBe(401);
    expect((await run(SECRET, "GET")).status).toBe(405);
    expect(called("claim_due_digest")).toHaveLength(0);
  });
  it("쉬는 날과 주말에는 보내지도, 보냈다고 적지도 않는다", async () => {
    holiday = true;
    expect(await (await run()).json()).toEqual({ ok: true, skipped: "holiday" });
    holiday = false;
    vi.setSystemTime(new Date("2026-12-26T23:20:00Z")); // 한국 일요일 아침
    expect(await (await run()).json()).toEqual({ ok: true, skipped: "holiday" });
    expect(called("claim_due_digest")).toHaveLength(0);
  });
  it("알릴 것이 없으면 아무에게도 안 보낸다", async () => {
    expect(await (await run()).json()).toEqual({ ok: true, people: 0, delivered: 0, failed: 0 });
    expect(calls.some((c) => c.url.includes("push_subscriptions"))).toBe(false);
  });
  it("보낸 결과를 남기고, 받을 기기가 없으면 까닭을 적는다", async () => {
    rows = [{ user_id: "u1", n: 1, overdue: 0, today_n: 1, titles: ["보험"], lines: [{ title: "보험", days: 0 }] }];
    expect(await (await run()).json()).toMatchObject({ people: 1, delivered: 0, failed: 0 });
    expect(called("finish_due_digest")[0].body).toMatchObject({ p_user: "u1", p_error: "받을 기기가 없어요" });
  });
});
