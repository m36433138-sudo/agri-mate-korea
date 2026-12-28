import { describe, expect, it } from "vitest";
import { KEY, SPREAD, rays } from "./studio";

/** 위를 보는 바닥이 받는 빛: 방향마다의 빛을 모은 것 */
const floor = (n: number) => rays(n).reduce((a, r) => a + r.dir.y * r.color[1], 0) / n;

describe("사진관 조명", () => {
  it("모을 빛은 길이가 1이고, 바닥 밑에서는 비추지 않는다", () => {
    for (const r of rays(48)) { expect(r.dir.length()).toBeCloseTo(1, 5); expect(Math.min(...r.color) > 0).toBe(r.dir.y > 0.02); }
  });
  it("느린 기기에서 적게 모아도 밝기가 비슷하다", () => {
    const full = floor(2000);
    for (const n of [20, 48]) expect(Math.abs(floor(n) / full - 1)).toBeLessThan(0.08);
  });
  it("돌려 볼 때의 셈(큰 등 + 넓은 빛)과 멈췄을 때 모은 빛의 밝기가 맞는다: 멈출 때 확 밝아지거나 어두워지지 않는다", () => {
    const up = (s: typeof SPREAD.rest) => s[0].y * 0.282095 + s[1].y * 0.488603 + s[6].y * -0.315392 + s[8].y * -0.546274;
    const live = KEY.dir.y * KEY.color[1] + up(SPREAD.rest) - up(SPREAD.floor);
    expect(Math.abs(live / floor(2000) - 1)).toBeLessThan(0.12);
  });
});
