import { describe, expect, it } from "vitest";
import { areaOfPart, drawingOf, drawnBox, drawnCallouts, intoBox, outOfBox, partAreas, spotAreas, type PartArea } from "./partArea";
import type { Box } from "./photoMatch";

/** 도면처럼 흰 바탕에 검은 줄을 그린다 (실제 책 쪽은 저장소에 두지 않는다) */
class Sheet {
  readonly data: Uint8ClampedArray;
  constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4).fill(255); }
  dot(x: number, y: number, r = 1.5) {
    for (let Y = Math.ceil(y - r); Y <= y + r; Y++) for (let X = Math.ceil(x - r); X <= x + r; X++) {
      if (X < 0 || Y < 0 || X >= this.width || Y >= this.height || Math.hypot(X - x, Y - y) > r) continue;
      const k = (Y * this.width + X) * 4;
      this.data[k] = this.data[k + 1] = this.data[k + 2] = 0;
    }
  }
  line(...p: [number, number][]) {
    for (let i = 1; i < p.length; i++) {
      const [a, b] = [p[i - 1], p[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2);
      for (let k = 0; k <= n; k++) this.dot(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n);
    }
    return this;
  }
  rect(x: number, y: number, w: number, h: number) { return this.line([x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]); }
  ring(x: number, y: number, r: number) { return this.line(...Array.from({ length: 73 }, (_, k): [number, number] => [x + r * Math.cos((k * Math.PI) / 36), y + r * Math.sin((k * Math.PI) / 36)])); }
  /** 번호 상자(px)와, 그 안에 든 숫자 자국 */
  no(x: number, y: number): Box { this.line([x - 4, y - 8], [x + 4, y - 8], [x + 4, y + 8]); return { x: ((x - 13) / this.width) * 100, y: ((y - 13) / this.height) * 100, w: (26 / this.width) * 100, h: (26 / this.height) * 100 }; }
}
/** 찾은 자리를 px로 (가장자리 여유 3px를 빼고) */
const px = (a: PartArea | undefined, s: Sheet) => a && [a.area.x * s.width / 100 + 3, a.area.y * s.height / 100 + 3, (a.area.x + a.area.w) * s.width / 100 - 3, (a.area.y + a.area.h) * s.height / 100 - 3];
const near = (got: number[] | undefined, want: number[], by = 6) => { expect(got).toBeDefined(); got!.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(by)); };

describe("도면 번호가 가리키는 부품 그림", () => {
  it("곧은 지시선·꺾인 지시선을 따라가 부품 전체를 감싸고, 가는 중심선으로 이어진 이웃은 빼 준다", () => {
    const s = new Sheet(900, 700);
    s.rect(300, 120, 120, 80).ring(360, 160, 25); // 1번: 구멍 뚫린 판
    s.ring(360, 330, 40); // 2번: 고리
    s.line([360, 200], [360, 290]); // 두 부품을 잇는 중심선
    const [a, b] = [s.no(150, 160), s.no(200, 420)];
    s.line([172, 160], [300, 160]);
    s.line([200, 398], [200, 340], [321, 330]);
    const r = partAreas(s, [{ key: "a", box: a }, { key: "b", box: b }]);
    expect(r.get("a")?.sure && r.get("b")?.sure).toBe(true);
    near(px(r.get("a"), s), [300, 120, 420, 200]);
    near(px(r.get("b"), s), [320, 290, 400, 370]);
  });
  it("테두리 안에 따로 그린 그림도 테두리가 아니라 부품마다 나눈다", () => {
    const s = new Sheet(1000, 800);
    s.rect(200, 200, 700, 500).ring(350, 500, 50).ring(650, 500, 60);
    const [a, b] = [s.no(350, 300), s.no(650, 300)];
    s.line([350, 322], [350, 450]).line([650, 322], [650, 440]);
    const r = partAreas(s, [{ key: "a", box: a }, { key: "b", box: b }]);
    near(px(r.get("a"), s), [300, 450, 400, 550]);
    near(px(r.get("b"), s), [590, 440, 710, 560]);
  });
  it("여러 번호를 묶는 조합 번호는 묶음선이 아니라 묶인 부품들을 모두 감싼다", () => {
    const s = new Sheet(1000, 800);
    const y = [150, 250, 450], nos = y.map((v) => s.no(320, v)), head = s.no(150, 300);
    s.line([285, 150], [285, 450]); // 묶음선: 왼쪽에 묶는 번호, 오른쪽에 묶인 번호 셋
    s.line([172, 300], [285, 300]);
    y.forEach((v, i) => { s.line([285, v], [302, v]); s.line([342, v], [560, v]); s.rect(560, v - 40, 80 + i * 40, 80); });
    const r = partAreas(s, [{ key: "조합", box: head }, ...nos.map((box, i) => ({ key: `${i}`, box }))]);
    near(px(r.get("0"), s), [560, 110, 640, 190]);
    near(px(r.get("조합"), s), [560, 110, 720, 490]);
    expect(r.get("조합")?.sure).toBe(true);
  });
  it("지시선이 없는 번호와 아래쪽 비고 칸의 번호는 비워 둔다", () => {
    const s = new Sheet(900, 700);
    s.ring(500, 300, 60).line([30, 620], [870, 620]);
    const [alone, memo] = [s.no(200, 300), s.no(200, 660)];
    s.line([222, 660], [400, 660]);
    expect(partAreas(s, [{ key: "a", box: alone }, { key: "b", box: memo }]).size).toBe(0);
  });
});

const row = (no: string, code: string, o: object = {}) => ({ id: `r${no}`, part_code: code, x: 54, y: 10, w: 44, h: 2, fitment: { no }, callout_no: null, ...o });
const callout = (id: string, no: string, code: string, o: object = {}) => ({ id, part_code: code, callout_no: no, x: 10, y: 50, w: 2, h: 2, ...o });
const area = (x: number, sure = true): PartArea => ({ area: { x, y: 10, w: 5, h: 5 }, sure });

describe("도면의 상자와 잇기", () => {
  it("부품표를 뺀 그림 자리: 표가 오른쪽·아래·없음, 예전 책은 품번 칸만 있어 조금 더 뺀다", () => {
    expect(drawingOf([row("1", "A"), row("2", "B")]).w).toBeCloseTo(53.7);
    expect(drawingOf([row("1", "A", { fitment: null, x: 58.4 }), row("2", "B", { fitment: null, x: 58.4 })]).w).toBeCloseTo(53.4);
    expect(drawingOf([row("1", "A", { fitment: null, x: 11, y: 60 }), row("2", "B", { fitment: null, x: 11, y: 64 })])).toEqual({ x: 0, y: 0, w: 100, h: 58 });
    expect(drawingOf([callout("c", "1", "A")])).toEqual({ x: 0, y: 0, w: 100, h: 100 });
    const f = { x: 0, y: 0, w: 50, h: 80 }, b = { x: 10, y: 40, w: 5, h: 8 };
    expect(intoBox(b, f)).toEqual({ x: 20, y: 50, w: 10, h: 10 });
    expect(outOfBox(intoBox(b, f), f)).toEqual(b);
  });
  it("그림 밖(부품표 위)에 잘못 읽힌 번호와 다른 도면으로 가는 상자는 묻지 않는다", () => {
    const spots = [row("1", "A"), row("2", "B"), callout("c1", "1", "A"), callout("c2", "2", "B", { x: 70 }), callout("c3", "3", "", {}), callout("c4", "4", "C", { target_diagram_id: "다른" })];
    expect(drawnCallouts(spots).callouts.map((c) => c.key)).toEqual(["c1"]);
    expect(spotAreas(spots, [["c1", { area: { x: 0, y: 0, w: 100, h: 50 }, sure: true }]]).get("c1")!.area.w).toBeCloseTo(53.7);
  });
  it("누른 번호의 그림을 쓰고, 목록에서 골랐으면 확실한 것, 그림이 없는 「3-1」은 3번 것", () => {
    const spots = [callout("a", "3", "A"), callout("b", "3", "A"), callout("c", "3-1", "B"), callout("d", "4", "C")];
    const areas = new Map([["a", area(1, false)], ["b", area(2)], ["d", area(3, false)]]);
    const get = (code: string, no: string | null, spot?: string) => areaOfPart(spots, areas, { code, no, spot });
    expect(get("A", "3", "a")?.area.x).toBe(1);
    expect(get("A", "3")?.area.x).toBe(2);
    expect(get("B", "3-1")).toMatchObject({ area: { x: 2 }, base: "3" });
    expect(get("Z", "3-2")).toMatchObject({ area: { x: 2 }, base: "3" });
    expect(get("C", "4")).toMatchObject({ area: { x: 3 }, sure: false });
    expect(get("Z", "9")).toBeNull();
    expect(get("A", null)?.area.x).toBe(2);
  });
  it("처음 보여 줄 자리는 그림이 있는 번호와 부품만 감싼다", () => {
    const spots = [callout("a", "1", "A"), callout("b", "2", "B", { y: 95 })];
    expect(drawnBox(spots, new Map([["a", area(20)]]))).toEqual({ x: 10, y: 10, w: 15, h: 42 });
    expect(drawnBox(spots, new Map())).toBeNull();
  });
});
