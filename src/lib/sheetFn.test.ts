/** google-sheets 함수를 가짜 구글로 돌려 본다: 줄·칸이 새지 않는지, 권한, 돌려주는 오류 글 */
import { generateKeyPairSync } from "node:crypto";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ run: (_r: Request): Promise<Response> => { throw new Error(); }, perms: [] as string[], admin: false }));
vi.mock("https://deno.land/std@0.168.0/http/server.ts", () => ({ serve: (f: typeof h.run) => { h.run = f; } }));
vi.mock("../../supabase/functions/_shared/auth.ts", () => ({
  requireCaller: async () => ({ userId: "u1", userClient: { rpc: async (f: string, a: { _permission: string }) => ({ data: f === "has_role" ? h.admin : h.perms.includes(a._permission) }) } }),
}));
let sent: { url: string; body: string }[] = [], broken = false;

beforeAll(async () => {
  const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
  const env: Record<string, string> = { GOOGLE_SHEETS_ID: "SHEET", SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "k", GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "a@test", private_key: pem }) };
  vi.stubGlobal("Deno", { env: { get: (k: string) => env[k] } });
  vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
    const url = decodeURIComponent(String(u)); const ok = (d: unknown) => new Response(JSON.stringify(d));
    if (url.includes("oauth2")) return ok({ access_token: "t" });
    if (url.includes("employees")) return ok([]);
    if (url.includes("fields=sheets")) return ok({ sheets: ["출장", "현금출납부(장흥)", "장흥(입출수)"].map((title) => ({ properties: { title } })) });
    if (broken) return new Response("spreadsheets/SHEET 를 찾지 못함", { status: 400 });
    sent.push({ url: url.split("/values")[1], body: String(init?.body ?? "") });
    return ok({ values: [["가"]] });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  // 이름을 변수로 두어 tsc 가 서버 함수(Deno) 쪽까지 읽지 않게 한다
  const fn = "../../supabase/functions/google-sheets/index.ts";
  await import(/* @vite-ignore */ fn);
});
beforeEach(() => { sent = []; h.perms = []; h.admin = false; broken = false; });
const call = async (b: unknown) => { const r = await h.run(new Request("http://f.test", { method: "POST", body: JSON.stringify(b) })); return { status: r.status, body: await r.json() }; };

it("한 줄만 고치고 지운다. 줄·칸 자리에 범위를 넣으면 구글에 보내지 않는다", async () => {
  expect((await call({ action: "clearRow", sheetName: "출장", rowIndex: 7 })).status).toBe(200);
  expect(sent[0].url).toBe("/'출장'!A7:R7:clear");
  for (const b of [{ action: "clearRow", rowIndex: "2:R900" }, { action: "updateCell", rowIndex: 3, col: "A1:Z", value: "가" }, { action: "markComplete", rowIndex: 3, col: "A1:P" }]) expect((await call({ sheetName: "출장", ...b })).status).toBe(500);
  expect(sent).toHaveLength(1);
});
it("적은 글은 수식이 되지 않는다", async () => {
  await call({ action: "addRow", sheetName: "출장", values: ["=IMPORTDATA(A1)", "고객가", 3, "2026-12-28"] });
  await call({ action: "updateRowWithoutSerial", sheetName: "장흥(입출수)", rowIndex: 4, values: Array(18).fill("+가") });
  expect(JSON.parse(sent[0].body).values[0]).toEqual(["'=IMPORTDATA(A1)", "고객가", 3, "2026-12-28"]);
  expect(JSON.parse(sent[1].body).data.map((d: { range: string; values: string[][] }) => [d.range, d.values[0].length])).toEqual([["'장흥(입출수)'!A4:I4", 9], ["'장흥(입출수)'!K4:R4", 8]]);
});
it("현금출납부 탭은 통장·자금 권한이 있어야 읽는다. 다른 탭은 그대로", async () => {
  expect((await call({ tab: "현금 출납부(장흥)" })).status).toBe(403);
  expect((await call({ tab: "출장" })).body).toEqual({ values: [["가"]] });
  h.perms = ["view_bank"]; expect((await call({ tab: "현금출납부(장흥)" })).status).toBe(200);
  h.perms = []; h.admin = true; expect((await call({ tab: "현금출납부(장흥)" })).status).toBe(200);
});
it("고객 가져오기는 고객 등록 권한이 있어야 한다", async () => { expect((await call({ action: "importCustomersAndMachines" })).status).toBe(403); });
it("없는 탭은 까닭을 말하고, 구글이 준 글은 돌려주지 않는다", async () => {
  expect((await call({ tab: "없는탭" })).body.error).toContain("탭이 없습니다");
  broken = true; const r = await call({ tab: "출장" });
  expect([r.status, r.body.error.includes("SHEET")]).toEqual([500, false]);
});
