import { describe, expect, it } from "vitest";
import { addDaysKst, todayKst } from "@/lib/kstDate";

describe("한국 날짜", () => {
  it("한국 오전 9시 전에도 오늘 날짜 (UTC로 자르면 어제가 된다)", () => {
    const at0830 = Date.parse("2026-05-14T23:30:00Z"); // 한국 5월 15일 08:30
    expect(new Date(at0830).toISOString().slice(0, 10)).toBe("2026-05-14");
    expect(todayKst(at0830)).toBe("2026-05-15");
    expect(todayKst(new Date("2026-05-15T00:30:00Z"))).toBe("2026-05-15"); // 09:30
    expect(todayKst(Date.parse("2026-05-15T14:59:00Z"))).toBe("2026-05-15"); // 23:59
    expect(todayKst(Date.parse("2026-05-15T15:00:00Z"))).toBe("2026-05-16"); // 다음 날 00:00
  });
  it("며칠 뒤·앞", () => {
    const at0830 = Date.parse("2026-05-14T23:30:00Z");
    expect(addDaysKst(3, at0830)).toBe("2026-05-18");
    expect(addDaysKst(-45, at0830)).toBe("2026-03-31");
  });
});
