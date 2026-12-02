import { describe, expect, it } from "vitest";
import { createSseParser } from "./sseStream";

describe("createSseParser", () => {
  it("잘려 온 줄을 이어 붙이고 [DONE]·주석은 건너뛴다", () => {
    const out: string[] = [];
    const p = createSseParser((t) => out.push(t));
    p.push('data: {"choices":[{"delta":{"content":"기계를 "}}]}\n\n: keep-alive\ndata: {"choices":[{"del');
    p.push('ta":{"content":"골라 주세요"}}]}\r\ndata: [DONE]\n');
    p.end();
    expect(out.join("")).toBe("기계를 골라 주세요");
  });
});
