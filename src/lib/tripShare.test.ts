import { describe, expect, it } from "vitest";
import { kstAt, kstHM, parseTrip, serverTripUntil, tripChoices, untilText } from "./tripShare";

const at = (iso: string) => Date.parse(iso);

describe("출장 위치 공유 시간", () => {
  it("2시간·4시간·저녁 7시까지", () => {
    const now = at("2026-12-19T14:00:00+09:00");
    const c = tripChoices(now);
    expect(c.map((x) => x.key)).toEqual(["2h", "4h", "evening"]);
    expect(kstHM(c[0].until)).toBe("16:00");
    expect(kstHM(c[1].until)).toBe("18:00");
    expect(c[2].until).toBe(at("2026-12-19T19:00:00+09:00"));
  });
  it("저녁 7시가 30분도 안 남으면 「저녁 7시까지」는 뺀다", () => {
    expect(tripChoices(at("2026-12-19T18:40:00+09:00")).map((x) => x.key)).toEqual(["2h", "4h"]);
    expect(tripChoices(at("2026-12-19T18:30:00+09:00")).map((x) => x.key)).toContain("evening");
  });
  it("한국 시각 기준 날짜 (UTC 로는 전날인 새벽)", () => {
    const now = at("2026-12-19T07:00:00+09:00"); // UTC 12/18 22:00
    expect(kstAt(now, "19:00")).toBe(at("2026-12-19T19:00:00+09:00"));
  });
  it("끝나는 시각 글자", () => {
    const now = at("2026-12-19T23:00:00+09:00");
    expect(untilText(now + 2 * 3600_000, now)).toBe("내일 01:00까지");
    expect(untilText(at("2026-12-19T23:30:00+09:00"), now)).toBe("23:30까지");
  });
  it("기기에 남긴 값 읽기", () => {
    expect(parseTrip(JSON.stringify({ until: 123 }))).toBe(123);
    expect(parseTrip("{")).toBeNull();
    expect(parseTrip(JSON.stringify({ until: "x" }))).toBeNull();
    expect(parseTrip(null)).toBeNull();
  });
  it("서버 줄: 공유 중이고 끝 시각이 안 지났을 때만", () => {
    const now = at("2026-12-19T14:00:00+09:00");
    expect(serverTripUntil({ sharing: true, share_until: "2026-12-19T16:00:00+09:00" }, now)).toBe(at("2026-12-19T16:00:00+09:00"));
    expect(serverTripUntil({ sharing: true, share_until: "2026-12-19T13:00:00+09:00" }, now)).toBeNull();
    expect(serverTripUntil({ sharing: false, share_until: "2026-12-19T16:00:00+09:00" }, now)).toBeNull();
    expect(serverTripUntil({ sharing: true, share_until: null }, now)).toBeNull();
  });
});
