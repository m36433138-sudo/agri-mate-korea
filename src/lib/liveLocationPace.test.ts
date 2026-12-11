import { describe, expect, it } from "vitest";
import { LIVE_MOVE_MS, LIVE_STILL_MS, shouldSaveLive } from "./liveLocationPace";

const here = { lat: 34.68, lng: 126.9 };
// 위도 0.001도 ≈ 111m
const near = { lat: 34.6809, lng: 126.9 }; // 약 100m
const far = { lat: 34.684, lng: 126.9 }; // 약 440m

describe("shouldSaveLive", () => {
  it("saves the first fix", () => {
    expect(shouldSaveLive(null, here, 0)).toBe(true);
  });

  it("waits 5 minutes while standing still", () => {
    const prev = { at: 0, ...here };
    expect(shouldSaveLive(prev, here, 60_000)).toBe(false);
    expect(shouldSaveLive(prev, here, LIVE_STILL_MS - 1)).toBe(false);
    expect(shouldSaveLive(prev, here, LIVE_STILL_MS)).toBe(true);
  });

  it("small moves do not count as moving", () => {
    const prev = { at: 0, ...here };
    expect(shouldSaveLive(prev, near, LIVE_MOVE_MS + 1)).toBe(false);
  });

  it("while moving, saves at most every 2 minutes", () => {
    const prev = { at: 0, ...here };
    expect(shouldSaveLive(prev, far, 30_000)).toBe(false);
    expect(shouldSaveLive(prev, far, LIVE_MOVE_MS - 1)).toBe(false);
    expect(shouldSaveLive(prev, far, LIVE_MOVE_MS)).toBe(true);
  });
});
