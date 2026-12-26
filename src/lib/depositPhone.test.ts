import { describe, expect, it } from "vitest";
import { phoneState } from "./depositPhone";

const now = new Date("2026-12-26T09:00:00+09:00").getTime();
const row = (received_at: string, result: string) => ({ received_at, result });

describe("입금 문자 휴대폰 상태", () => {
  it("받은 적이 없거나 시험·틀린 주소뿐이면 none", () => {
    expect(phoneState([], now).kind).toBe("none");
    expect(phoneState([row("2026-12-26T08:00:00+09:00", "test"), row("2026-12-25T08:00:00+09:00", "unauthorized")], now).kind).toBe("none");
  });
  it("최근에 받았으면 ok, 주말 이틀 조용한 것은 괜찮다", () => {
    expect(phoneState([row("2026-12-26T08:00:00+09:00", "duplicate")], now)).toMatchObject({ kind: "ok", days: 0 });
    expect(phoneState([row("2026-12-23T10:00:00+09:00", "saved")], now)).toMatchObject({ kind: "ok", days: 2 });
  });
  it("나흘 넘게 안 오면 예전에 잘 왔더라도 quiet (시험을 눌러도 그대로)", () => {
    expect(phoneState([row("2026-12-26T08:59:00+09:00", "test"), row("2026-11-25T17:11:00+09:00", "saved")], now)).toMatchObject({ kind: "quiet", days: 30 });
    expect(phoneState([row("2026-12-15T16:49:00+09:00", "empty")], now).kind).toBe("quiet");
  });
  it("최근 것이 내용 없이 왔으면 empty", () => {
    expect(phoneState([row("2026-12-26T08:00:00+09:00", "empty"), row("2026-12-25T08:00:00+09:00", "saved")], now).kind).toBe("empty");
  });
});
