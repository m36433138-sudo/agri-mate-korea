import { describe, expect, it } from "vitest";
import { NO_LOCATION, matchesStorageLocation, storageLocationCounts, storageLocationForSave } from "./storageLocation";

describe("storageLocationForSave", () => {
  it("trims and collapses spaces, empty becomes null", () => {
    expect(storageLocationForSave("  2번   창고 ")).toBe("2번 창고");
    expect(storageLocationForSave("   ")).toBeNull();
    expect(storageLocationForSave(null)).toBeNull();
  });
  it("snaps spacing variants to the main locations", () => {
    expect(storageLocationForSave("강진축사")).toBe("강진 축사");
    expect(storageLocationForSave("장흥  얀마")).toBe("장흥 얀마");
  });
  it("caps at 40 characters", () => {
    expect(storageLocationForSave("가".repeat(50))).toHaveLength(40);
  });
});

describe("matchesStorageLocation", () => {
  it("filters by saved shape, all, and not written", () => {
    expect(matchesStorageLocation("강진축사", "강진 축사")).toBe(true);
    expect(matchesStorageLocation("강진 얀마", "강진 축사")).toBe(false);
    expect(matchesStorageLocation(null, "")).toBe(true);
    expect(matchesStorageLocation(null, NO_LOCATION)).toBe(true);
    expect(matchesStorageLocation("장흥 얀마", NO_LOCATION)).toBe(false);
  });
});

describe("storageLocationCounts", () => {
  it("lists the main three first, then others by count, then not written", () => {
    expect(storageLocationCounts(["강진축사", "강진 축사", "임시 창고", null, "", "장흥 얀마", "B 창고", "B 창고"])).toEqual([
      { label: "장흥 얀마", count: 1 },
      { label: "강진 축사", count: 2 },
      { label: "강진 얀마", count: 0 },
      { label: "B 창고", count: 2 },
      { label: "임시 창고", count: 1 },
      { label: NO_LOCATION, count: 2 },
    ]);
  });
  it("drops the not-written chip when every machine has a location", () => {
    expect(storageLocationCounts(["장흥 얀마"]).map((c) => c.label)).not.toContain(NO_LOCATION);
  });
});
