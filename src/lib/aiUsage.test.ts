import { describe, expect, it } from "vitest";
import { aiSettingsProblems, featureLabel, formatKrw, kstDay, summarizeAiUsage, type AiUsageRow } from "./aiUsage";

const row = (p: Partial<AiUsageRow>): AiUsageRow => ({
  id: Math.random().toString(36), created_at: "2026-12-06T01:00:00Z", day: "2026-12-06", user_id: "u1", user_name: "홍길동",
  feature: "help-chat", status: "ok", input_tokens: 1000, output_tokens: 100, cache_read_tokens: 0, cache_write_tokens: 0,
  cost_usd: 0.001, error: null, ...p,
});

describe("summarizeAiUsage", () => {
  it("사람·기능·날짜로 묶고, 막힌 것은 횟수에서 뺀다", () => {
    const s = summarizeAiUsage([
      row({}),
      row({ feature: "read-receipt", cost_usd: "0.002" }),
      row({ user_id: "u2", user_name: "홍길순", status: "refused", cost_usd: 0 }),
      row({ user_id: "u2", user_name: "홍길순", status: "error", day: "2026-12-05", cost_usd: 0 }),
    ], 1500);
    expect(s.total.calls).toBe(3);
    expect(s.total.refused).toBe(1);
    expect(s.total.errors).toBe(1);
    expect(s.total.costKrw).toBeCloseTo(4.5);
    expect(s.people[0]).toMatchObject({ label: "홍길동", calls: 2 });
    expect(s.people[1]).toMatchObject({ label: "홍길순", calls: 1, refused: 1 });
    expect(s.features[0].label).toBe("영수증·명세서 읽기");
    expect(s.days.map((d) => d.key)).toEqual(["2026-12-06", "2026-12-05"]);
  });
});

describe("formatKrw / featureLabel / kstDay", () => {
  it("작은 금액은 소수 한 자리", () => {
    expect(formatKrw(0)).toBe("0원");
    expect(formatKrw(0.73)).toBe("0.7원");
    expect(formatKrw(12345.6)).toBe("12,346원");
  });
  it("모르는 기능은 이름 그대로", () => {
    expect(featureLabel("help-chat")).toBe("도우미 (예전)");
    expect(featureLabel("new-thing")).toBe("new-thing");
  });
  it("한국 날짜 기준 (UTC 16시 = 다음 날 1시)", () => {
    expect(kstDay(new Date("2026-12-05T16:00:00Z"))).toBe("2026-12-06");
    expect(kstDay(new Date("2026-12-05T16:00:00Z"), 6)).toBe("2026-11-30");
  });
});

describe("aiSettingsProblems", () => {
  it("빈 값·음수·소수 횟수를 막는다", () => {
    expect(aiSettingsProblems({ per_user_daily: "50", daily_budget_krw: "5,000", usd_krw: "1450" })).toEqual([]);
    expect(aiSettingsProblems({ per_user_daily: "", daily_budget_krw: "-1", usd_krw: "0" })).toHaveLength(3);
    expect(aiSettingsProblems({ per_user_daily: "1.5", daily_budget_krw: "0", usd_krw: "1400.5" })).toHaveLength(1);
  });
});
