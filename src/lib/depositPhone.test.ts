import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { phoneState, phoneAddress } from "./depositPhone";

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
  it("앱의 Test만 온 것은 연결됨이 아니라 tested, 진짜 문자가 오면 ok", () => {
    const tried = { ...row("2026-12-26T08:50:00+09:00", "not_deposit"), raw_text: "test message" };
    expect(phoneState([tried], now).kind).toBe("tested");
    expect(phoneState([tried, row("2026-11-25T17:11:00+09:00", "saved")], now).kind).toBe("tested");
    expect(phoneState([row("2026-12-26T08:55:00+09:00", "saved_out"), tried], now).kind).toBe("ok");
    expect(phoneState([tried, row("2026-12-25T08:00:00+09:00", "saved")], now)).toMatchObject({ kind: "ok", days: 1 });
    expect(phoneState([{ ...tried, received_at: "2026-12-10T08:50:00+09:00" }], now).kind).toBe("none");
  });
  it("받지 않는 통장 문자도 휴대폰이 살아 있다는 뜻이다", () => {
    expect(phoneState([row("2026-12-26T08:50:00+09:00", "excluded")], now).kind).toBe("ok");
  });
  it("최근 것이 내용 없이 왔으면 empty", () => {
    expect(phoneState([row("2026-12-26T08:00:00+09:00", "empty"), row("2026-12-25T08:00:00+09:00", "saved")], now).kind).toBe("empty");
  });
});

describe("휴대폰에 넣는 주소", () => {
  it("광문 도우미 앱이 알아보는 모양이다 (실제 설정으로)", () => {
    const java = readFileSync("helper-app/app/src/main/java/com/gwangmun/helper/Rules.java", "utf8").match(/URL = Pattern\.compile\("(.+)"\);/)![1].replace(/\\\\/g, "\\");
    const project = readFileSync(".env", "utf8").match(/VITE_SUPABASE_PROJECT_ID="?([a-z0-9]+)/)![1];
    const url = phoneAddress(project, "0123456789abcdef".repeat(4));
    expect(url.match(new RegExp(java))?.[0]).toBe(url);
  });
});
