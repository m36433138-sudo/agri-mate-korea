import { afterEach, describe, expect, it, vi } from "vitest";

const said = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: said }));
import { copyText } from "./copyText";

const clip = (f: () => Promise<void>) => Object.defineProperty(navigator, "clipboard", { value: { writeText: f }, configurable: true });
const old = (ok: boolean) => { const f = vi.fn(() => ok); Object.defineProperty(document, "execCommand", { value: f, configurable: true }); return f; };
afterEach(() => vi.clearAllMocks());

describe("복사", () => {
  it("되면 됐다고 한다", async () => {
    const f = old(true); clip(async () => undefined); await copyText("가", "했어요");
    expect(said.success).toHaveBeenCalledWith("했어요"); expect(f).not.toHaveBeenCalled();
  });
  it("새 방식이 막히면 예전 방식으로 하고, 둘 다 안 되면 못 했다고 한다", async () => {
    clip(async () => { throw new Error("막힘"); });
    old(true); await copyText("가", "했어요"); expect(said.success).toHaveBeenCalledTimes(1);
    old(false); await copyText("가", "했어요"); expect(said.success).toHaveBeenCalledTimes(1); expect(said.error).toHaveBeenCalledTimes(1);
    expect(document.querySelector("textarea")).toBeNull();
  });
});
