import { describe, expect, it } from "vitest";
import { isRoughFarFix } from "./onsiteRoute";

describe("isRoughFarFix", () => {
  it("PC 인터넷 회선 위치(서울, 오차 1.5km)는 믿지 않는다", () => {
    expect(isRoughFarFix({ lat: 37.5544, lng: 126.9268, accuracy: 1500 })).toBe(true);
  });
  it("GPS로 정확히 잡힌 위치는 서울이어도 그대로", () => {
    expect(isRoughFarFix({ lat: 37.5544, lng: 126.9268, accuracy: 20 })).toBe(false);
    expect(isRoughFarFix({ lat: 37.5544, lng: 126.9268, accuracy: null })).toBe(false);
  });
  it("오차가 커도 장흥·강진 근처면 보여준다", () => {
    expect(isRoughFarFix({ lat: 34.6771, lng: 126.9152, accuracy: 10046 })).toBe(false);
    expect(isRoughFarFix({ lat: 35.16, lng: 126.85, accuracy: 3000 })).toBe(false); // 광주 (약 55km)
  });
});
