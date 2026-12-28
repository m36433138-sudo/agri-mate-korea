import { beforeEach, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ tell: (_e: string, _s: unknown) => {} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { onAuthStateChange: (f: typeof h.tell) => { h.tell = f; return { data: { subscription: { unsubscribe() {} } } }; } } } }));
import { forgetUserOnSignOut } from "./forgetUser";

const as = (id: string | null) => h.tell("x", id ? { user: { id } } : null);
let qc: QueryClient;
beforeEach(() => { qc = new QueryClient(); localStorage.clear(); sessionStorage.clear(); forgetUserOnSignOut(qc); as("a"); qc.setQueryData(["payroll"], 1); });

it("같은 사람이면 그대로 둔다", () => { as("a"); expect(qc.getQueryData(["payroll"])).toBe(1); });
it("로그아웃하면 본 자료와 통장 이름을 지우고, 못 보낸 실사 기록은 남긴다", () => {
  localStorage.setItem("payment-slip.bank", "통장가"); localStorage.setItem("stockCount.unsent", "1"); sessionStorage.setItem("vat", "1");
  as(null);
  expect(qc.getQueryData(["payroll"])).toBeUndefined();
  expect([localStorage.getItem("payment-slip.bank"), localStorage.getItem("stockCount.unsent"), sessionStorage.getItem("vat")]).toEqual([null, "1", null]);
});
it("다른 사람이 바로 로그인하면 본 자료를 지우되 새 로그인 정보는 건드리지 않는다", () => {
  sessionStorage.setItem("sb-auth", "new"); as("b");
  expect(qc.getQueryData(["payroll"])).toBeUndefined(); expect(sessionStorage.getItem("sb-auth")).toBe("new");
});
