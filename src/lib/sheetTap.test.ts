import { describe, expect, it } from "vitest";
import { closeUp, sheetFrame, tapSpots, type TapSpot } from "./sheetTap";

// 휴대폰에서 2배로 본 얀마 도면: 그림 너비 780px → 1% = 7.8px, 높이 552px → 1% = 5.52px
const shown = { w: 780, h: 552 };
const no = (n: string, x: number, y: number, more: Partial<TapSpot> = {}): TapSpot =>
  ({ id: `${n}@${x}`, part_code: `P-${n}`, callout_no: n, x: x - 0.8, y: y - 1.1, w: 1.6, h: 2.2, ...more });
const nos = (r: TapSpot[]) => r.map((h) => h.fitment?.no ?? h.callout_no);

describe("도면에서 누른 번호", () => {
  const spots = [no("3", 20, 20), no("11", 22.4, 20), no("7", 40, 40)];
  it("혼자 있는 번호는 손가락이 조금 빗나가도 열린다", () => {
    expect(nos(tapSpots(spots, { x: 40, y: 40 }, shown, true))).toEqual(["7"]);
    expect(nos(tapSpots(spots, { x: 42.5, y: 42 }, shown, true))).toEqual(["7"]);
    expect(tapSpots(spots, { x: 60, y: 60 }, shown, true)).toEqual([]);
  });
  it("붙어 있는 번호는 옆 부품을 열지 않고 물어본다 (번호 순)", () => {
    expect(nos(tapSpots(spots, { x: 22, y: 20 }, shown, true))).toEqual(["3", "11"]);
  });
  it("크게 확대하면 붙어 있던 번호도 바로 열린다", () => {
    const big = { w: 780 * 4, h: 552 * 4 };
    expect(nos(tapSpots(spots, { x: 22.4, y: 20 }, big, true))).toEqual(["11"]);
    expect(nos(tapSpots(spots, { x: 20, y: 20 }, big, true))).toEqual(["3"]);
  });
  it("마우스는 가리킨 번호를 바로 연다", () => {
    expect(nos(tapSpots(spots, { x: 21.8, y: 20 }, shown, false))).toEqual(["11"]);
    expect(tapSpots(spots, { x: 42.5, y: 42 }, shown, false)).toEqual([]);
  });
  it("한 자리에 번호가 겹쳐 있으면(2와 2-1) 마우스로 눌러도 둘 다 보여 준다", () => {
    const two = [no("2-1", 50, 50), no("2", 50, 50)];
    expect(nos(tapSpots(two, { x: 50, y: 50 }, shown, false))).toEqual(["2", "2-1"]);
  });
  it("같은 부품이 두 번 잡히면 묻지 않는다", () => {
    expect(tapSpots([no("5", 50, 50), no("5", 51, 50)], { x: 50.5, y: 50 }, shown, true)).toHaveLength(1);
  });
  it("부품표는 줄이 촘촘해서 위아래 줄까지 물어본다", () => {
    const row = (i: number): TapSpot => ({ id: `r${i}`, part_code: `R-${i}`, fitment: { no: String(i) }, x: 52, y: 10 + i * 2, w: 40, h: 1.9 });
    const rows = [1, 2, 3, 4, 5, 6].map(row);
    expect(nos(tapSpots(rows, { x: 70, y: 17 }, shown, true))).toEqual(["2", "3", "4"]);
    expect(nos(tapSpots(rows, { x: 70, y: 17 }, shown, false))).toEqual(["3"]);
    // 번호를 모르는 예전 책도 위에서부터
    const old = rows.map((r) => ({ ...r, fitment: null }));
    expect(tapSpots(old, { x: 70, y: 17 }, shown, true).map((h) => h.part_code)).toEqual(["R-2", "R-3", "R-4"]);
  });
  it("사진의 큰 「도면으로 이동」 칸 안에 작은 칸이 있으면 작은 칸", () => {
    const link = (id: string, x: number, y: number, w: number, h: number): TapSpot => ({ id, part_code: "", target_diagram_id: id, x, y, w, h });
    const r = tapSpots([link("큰", 10, 10, 60, 60), link("작은", 30, 30, 10, 10)], { x: 35, y: 35 }, shown, true);
    expect(r.map((h) => h.id)).toEqual(["작은"]);
  });
});

describe("도면 칸", () => {
  it("물어볼 때는 번호가 누를 만한 크기가 되게 당긴다", () => {
    const pane = { w: 358, h: 506 }, two = [no("3", 20, 20), no("11", 22.4, 20)];
    const a = closeUp(two, pane, shown);
    const k = (pane.w * 0.62) / ((a.w / 100) * shown.w);
    expect(k * 0.022 * shown.h).toBeGreaterThan(36);
    expect(a.x + a.w / 2).toBeCloseTo(21.2, 6);
    // 이미 크게 보고 있으면 더 당기지 않는다
    expect(closeUp(two, pane, { w: 6000, h: 4246 }).w).toBeGreaterThan(3);
  });
  it("휴대폰은 얀마 책의 그림 쪽 절반을 꽉 차게, 존디어처럼 세로로 긴 그림은 위에서부터", () => {
    const yanmar = sheetFrame(1.414, 358, 844, { photo: false, wide: false });
    expect(yanmar.home.w).toBe(50);
    expect(yanmar.height).toBeCloseTo(506, 0);
    expect(sheetFrame(0.4, 358, 844, { photo: false, wide: false })).toMatchObject({ home: { w: 100 }, height: 844 * 0.64 });
    expect(sheetFrame(1.414, 358, 844, { photo: false, wide: true }).home.w).toBe(100);
    expect(sheetFrame(0.75, 358, 844, { photo: true, wide: false }).height).toBeCloseTo(477, 0);
  });
  it("PC는 가로 도면을 지금처럼 너비에 꽉 차게 다 보여 준다", () => {
    expect(sheetFrame(1.414, 1100, 700, { photo: false, wide: false }).height).toBeCloseTo(1100 / 1.414, 6);
    expect(sheetFrame(0.4, 1100, 900, { photo: false, wide: false }).height).toBeCloseTo(1100 / 1.3, 6);
  });
});
