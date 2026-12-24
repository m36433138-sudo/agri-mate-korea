import { describe, expect, it } from "vitest";
import { sendQueue } from "./sendQueue";

const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe("보내는 줄", () => {
  it("정한 개수까지만 같이 보내고, 다 끝나면 done이 돌아온다", async () => {
    let now = 0, most = 0, sent = 0;
    const q = sendQueue(3);
    for (let i = 0; i < 8; i++) await q.add(async () => { now++; most = Math.max(most, now); await later(3); now--; sent++; });
    expect(sent).toBeLessThan(8);
    await q.done();
    expect([most, sent, now]).toEqual([3, 8, 0]);
  });
  it("하나가 실패하면 더 보내지 않고 처음 난 오류를 던지며, 보내던 것은 끝까지 기다린다", async () => {
    const q = sendQueue(2);
    let kept = 0;
    await q.add(async () => { await later(1); throw new Error("끊김"); });
    await q.add(async () => { await later(12); kept++; });
    await expect(q.add(async () => { kept += 100; })).rejects.toThrow("끊김");
    await q.settle();
    expect(kept).toBe(1);
    await expect(q.done()).rejects.toThrow("끊김");
  });
});
