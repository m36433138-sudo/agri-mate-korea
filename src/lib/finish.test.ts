import { describe, expect, it } from "vitest";
import { finishOf, isPane } from "./finish";

/** scripts/models/soup.py · shapes.py의 색 */
const RED = [0.76, 0.07, 0.11], WHITE = [0.9, 0.905, 0.9], YELLOW = [0.96, 0.76, 0.08], BLACK = [0.13, 0.135, 0.15], FRAME = [0.2, 0.21, 0.24], CASE = [0.62, 0.65, 0.67], STEEL = [0.74, 0.76, 0.77], GOLD = [0.8, 0.7, 0.42];
const of = (c: number[], name = "bonnet_79") => finishOf(c[0], c[1], c[2], name);

describe("겉면의 결", () => {
  it("칠한 판은 매끈하고 쇠처럼 비치지 않는다", () => {
    for (const c of [RED, WHITE, YELLOW]) { expect(of(c).metal).toBe(0); expect(of(c).rough).toBeLessThan(0.5); expect(of(c).dull).toBe(0); }
  });
  it("깎은 쇠는 케이스보다 매끈하고, 둘 다 쇠다", () => {
    expect(of(STEEL).metal).toBeGreaterThan(0.9);
    expect(of(CASE, "mission_1").metal).toBeGreaterThan(0.4);
    expect(of(STEEL).rough).toBeLessThan(of(CASE, "mission_1").rough);
    expect(of(GOLD).metal).toBeGreaterThan(0.9);
    expect(of(CASE, "mission_1").grain).toBeGreaterThan(of(STEEL).grain);
  });
  it("같은 검은색이라도 바퀴와 벨트는 고무다", () => {
    for (const n of ["fwheel_63", "rwheel_60", "crawler_1", "belt_8", "63"]) expect(of(BLACK, n).rough, n).toBeGreaterThan(0.9);
    for (const c of [BLACK, FRAME]) expect(of(c, "frontframe_90").rough).toBeLessThan(0.7);
  });
  it("캐빈 유리는 유리고, 문틀의 검은 칠은 유리가 아니다", () => {
    for (const n of ["cabglass_307", "cabdoor_306", "cb-glass"]) {
      expect(isPane(n), n).toBe(true);
      expect(of([0.2, 0.27, 0.31], n).rough, n).toBeLessThan(0.1);
      expect(of(BLACK, n).rough, n).toBeGreaterThan(0.3);
    }
    for (const n of ["mirror_316", "cabframe_302", "bonnet_236"]) expect(isPane(n), n).toBe(false);
  });
  it("살포기 통은 비치는 까만 플라스틱이다 (맑은 유리면 흰 바탕에서 사라진다)", () => {
    for (const n of ["sphopper_5", "pshopper"]) { expect(isPane(n), n).toBe(true); expect(of([0.2, 0.24, 0.3], n).rough).toBeGreaterThan(of([0.5, 0.6, 0.8], "cabglass_307").rough); }
  });
  it("트랙터의 누런 휠은 칠이고, 같은 바퀴의 도금 볼트는 쇠다", () => {
    expect(of([0.75, 0.685, 0.43], "rwheel_142").metal).toBe(0);
    expect(of(GOLD, "rwheel_142").metal).toBeGreaterThan(0.9);
  });
  it("값은 모두 0과 1 사이다 (점마다 한 바이트로 담는다)", () => {
    for (let r = 0; r <= 1; r += 0.25) for (let g = 0; g <= 1; g += 0.25) for (let b = 0; b <= 1; b += 0.25) for (const n of ["fwheel_1", "cabglass_1", "engine_2"]) {
      for (const v of Object.values(finishOf(r, g, b, n))) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });
});
