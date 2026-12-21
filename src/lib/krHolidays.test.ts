import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { holidayName, holidaysIn, isKrHoliday, knowsHolidayYear } from "@/lib/krHolidays";
import { isHolidayOrWeekend, isPublicHoliday } from "@/hooks/useAttendance";
import { previewDays } from "@/lib/hr";

/** DB kr_is_holiday 를 마지막으로 정의한 migration 의 날짜들 */
function sqlHolidays(): string[] {
  const dir = join(process.cwd(), "drizzle/migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const last = files.filter((f) => /FUNCTION public\.kr_is_holiday/.test(readFileSync(join(dir, f), "utf8"))).pop()!;
  const sql = readFileSync(join(dir, last), "utf8");
  const body = sql.slice(sql.lastIndexOf("FUNCTION public.kr_is_holiday"));
  return [...body.matchAll(/'(\d{4}-\d{2}-\d{2})'/g)].map((m) => m[1]).sort();
}

describe("krHolidays", () => {
  it("matches the dates in the latest kr_is_holiday migration", () => {
    expect(sqlHolidays()).toEqual(holidaysIn("2000-01-01", "2099-12-31").map((h) => h.date));
  });

  it("has the days the old list was missing, 제헌절 and 2028", () => {
    for (const d of ["2025-01-27", "2025-03-03", "2025-06-03", "2026-05-25", "2026-06-03", "2026-07-17", "2026-08-17", "2026-10-05", "2027-05-03", "2027-07-19", "2028-01-26", "2028-10-05"]) {
      expect(isKrHoliday(d), d).toBe(true);
    }
    expect(holidayName("2026-07-17")).toBe("제헌절");
    expect(holidayName("2026-05-01")).toBe("노동절");
    expect(knowsHolidayYear(2028)).toBe(true);
    expect(knowsHolidayYear(2029)).toBe(false);
  });

  it("drives attendance and leave counting", () => {
    expect(isPublicHoliday("2026-08-17")).toBe(true);
    expect(isPublicHoliday("2026-08-18")).toBe(false);
    expect(isHolidayOrWeekend("2026-10-05")).toBe(true);
    // 2026-08-14(금) ~ 08-18(화): 15·16 주말, 17 대체공휴일 → 금·화 이틀
    expect(previewDays("연차", "2026-08-14", "2026-08-18")).toBe(2);
  });
});
