import { describe, expect, it } from "vitest";
import {
  isUnposted,
  matchesPostingFilter,
  parsePostingFilter,
  postedByText,
  postedWhen,
  postingState,
  unpostedCounts,
  ydsTarget,
} from "./repairPosting";

const yanmar = { manufacturer: "얀마", machine_type: "새기계" };
const deere = { manufacturer: "존디어", machine_type: "새기계" };
const other = { manufacturer: "얀마", machine_type: "타사기계" };

describe("repairPosting", () => {
  it("YDS는 얀마 기계만 (제조사 안 적은 우리 기계는 얀마로)", () => {
    expect(ydsTarget(yanmar)).toBe(true);
    expect(ydsTarget({ manufacturer: "YANMAR", machine_type: "중고기계" })).toBe(true);
    expect(ydsTarget({ manufacturer: null, machine_type: "새기계" })).toBe(true);
    expect(ydsTarget(null)).toBe(true);
    expect(ydsTarget(deere)).toBe(false);
    expect(ydsTarget({ manufacturer: "대동", machine_type: "중고기계" })).toBe(false);
    expect(ydsTarget(other)).toBe(false);
  });

  it("상태: 천년경영·YDS 따로, 누가·언제", () => {
    const r = { accounting_posted: true, mj_posted_by: "직원A", mj_posted_at: "2026-12-14T03:00:00Z", yds_posted: false, machines: yanmar };
    expect(postingState(r, "mj")).toEqual({ done: true, needed: true, by: "직원A", at: "2026-12-14T03:00:00Z" });
    expect(postingState(r, "yds")).toMatchObject({ done: false, needed: true, by: null });
    expect(isUnposted(r, "mj")).toBe(false);
    expect(isUnposted(r, "yds")).toBe(true);
    // 존디어는 YDS 해당없음이라 미기표로 안 센다
    expect(isUnposted({ ...r, machines: deere }, "yds")).toBe(false);
  });

  it("거르기와 건수", () => {
    const rows = [
      { accounting_posted: false, yds_posted: false, machines: yanmar },
      { accounting_posted: true, yds_posted: false, machines: yanmar },
      { accounting_posted: true, yds_posted: true, machines: yanmar },
      { accounting_posted: true, yds_posted: false, machines: deere },
    ];
    expect(unpostedCounts(rows)).toEqual({ mj: 1, yds: 2 });
    expect(rows.filter((r) => matchesPostingFilter(r, "mj"))).toHaveLength(1);
    expect(rows.filter((r) => matchesPostingFilter(r, "yds"))).toHaveLength(2);
    expect(rows.filter((r) => matchesPostingFilter(r, "done"))).toHaveLength(2);
    expect(rows.filter((r) => matchesPostingFilter(r, "all"))).toHaveLength(4);
  });

  it("주소 값: 옛 링크도 읽는다", () => {
    expect(parsePostingFilter("unposted")).toBe("mj");
    expect(parsePostingFilter("posted")).toBe("done");
    expect(parsePostingFilter("yds")).toBe("yds");
    expect(parsePostingFilter(null)).toBe("all");
  });

  it("기표한 날·이름 글자 (한국 시간)", () => {
    const now = new Date("2026-12-16T00:00:00Z");
    // 12-14 15:30 UTC = 12-15 00:30 KST
    expect(postedWhen("2026-12-14T15:30:00Z", now)).toBe("12.15");
    expect(postedWhen("2025-12-14T03:00:00Z", now)).toBe("25.12.14");
    expect(postedWhen(null, now)).toBe("");
    expect(postedByText({ by: "직원A", at: "2026-12-14T03:00:00Z" }, now)).toBe("직원A · 12.14");
    expect(postedByText({ by: null, at: "2026-12-14T03:00:00Z" }, now)).toBe("12.14");
    expect(postedByText({ by: null, at: null }, now)).toBe("");
  });
});
