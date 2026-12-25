import { describe, expect, it } from "vitest";
import { badgeOf, bigBookFirst, boxAround, boxOfMark, centerOf, centerOn, clampView, cropBox, cropTo, fitSize, hitBox, hitMark, hitPart, linkedSheet, linkedSheets, markWho, MAX_ZOOM, middleOf, partOfSpot, partPhotos, photoBooks, photoKey, photoTitles, progressText, pullCorner, sheetBoxOfMark, sheetParts, spotsOfPart, unionBox, zoomAround, zoomFor, zoomInto, type PartPhotoRow, type PhotoMark } from "./photoMatch";

const box = { w: 390, h: 300 };
describe("사진·도면 확대와 이동", () => {
  it("세로 사진은 높이에, 가로 도면은 너비에 맞추고 남는 쪽은 가운데에 둔다", () => {
    expect(fitSize(box, 0.75)).toEqual({ w: 225, h: 300 });
    expect(fitSize(box, 1.5)).toEqual({ w: 390, h: 260 });
    expect(clampView({ s: 1, x: 99, y: 99 }, box, fitSize(box, 1.5))).toEqual({ s: 1, x: 0, y: 20 });
  });
  it("손가락 밑의 자리는 확대해도 그대로 있다", () => {
    const fit = fitSize(box, 1.5);
    const a = clampView({ s: 2, x: -100, y: -100 }, box, fit);
    const at = (v: typeof a) => ({ x: (200 - v.x) / (fit.w * v.s), y: (150 - v.y) / (fit.h * v.s) });
    const b = zoomAround(a, 4, 200, 150, box, fit);
    expect(b.s).toBe(4);
    expect(at(b).x).toBeCloseTo(at(a).x, 6);
    expect(at(b).y).toBeCloseTo(at(a).y, 6);
    expect(zoomAround(a, 99, 0, 0, box, fit).s).toBe(MAX_ZOOM);
    expect(zoomAround(a, 0.1, 0, 0, box, fit)).toEqual({ s: 1, x: 0, y: 20 });
  });
  it("찍은 자리를 가운데로 보내고, 가장자리면 빈 곳이 안 보이게 멈춘다", () => {
    const fit = fitSize(box, 0.75);
    expect(centerOf(centerOn({ x: 40, y: 60 }, 4, box, fit), box, fit).x).toBeCloseTo(40, 6);
    expect(centerOn({ x: 0, y: 0 }, 4, box, fit)).toMatchObject({ x: 0, y: 0 });
    expect(zoomFor([{ x: 10, y: 10 }])).toMatchObject({ s: 3 });
    expect(zoomFor([{ x: 10, y: 10 }, { x: 90, y: 20 }])!.s).toBe(1);
    expect(zoomFor([])).toBeNull();
  });
});

describe("부품이 차지하는 네모", () => {
  const b = { x: 20, y: 30, w: 20, h: 10 };
  it("누른 자리를 가운데로 놓되 그림 밖으로 나가지 않는다", () => {
    expect(boxAround({ x: 50, y: 50 }, 20, 10)).toEqual({ x: 40, y: 45, w: 20, h: 10 });
    expect(boxAround({ x: 2, y: 99 }, 20, 10)).toEqual({ x: 0, y: 90, w: 20, h: 10 });
    expect(boxAround({ x: 2, y: 99 }, 300, 10)).toMatchObject({ x: 0, w: 100 });
  });
  it("모서리를 끌면 맞은편은 그대로 있고, 너무 작아지거나 그림 밖으로 나가지 않는다", () => {
    const min = { w: 4, h: 4 };
    expect(pullCorner(b, "se", { x: 60, y: 70 }, min)).toEqual({ x: 20, y: 30, w: 40, h: 40 });
    expect(pullCorner(b, "nw", { x: 10, y: 35 }, min)).toEqual({ x: 10, y: 35, w: 30, h: 5 });
    expect(pullCorner(b, "ne", { x: 0, y: 90 }, min)).toEqual({ x: 20, y: 36, w: 4, h: 4 });
    expect(pullCorner(b, "sw", { x: -50, y: 150 }, min)).toEqual({ x: 0, y: 30, w: 40, h: 70 });
  });
  it("네모가 칸에 꽉 차게 당긴다 (작은 부품은 많이, 최대 배율까지)", () => {
    const fit = fitSize(box, 1.5), z = zoomInto(b, box, fit);
    expect(z.at).toEqual({ x: 30, y: 35 });
    expect(z.s * fit.w * 0.2).toBeCloseTo(box.w * 0.62, 6);
    expect(zoomInto({ x: 0, y: 0, w: 0.2, h: 0.2 }, box, fit).s).toBe(MAX_ZOOM);
    expect(zoomInto({ x: 0, y: 0, w: 100, h: 100 }, box, fit).s).toBe(1);
  });
  it("작은 미리보기 칸에는 네모 전체가 가운데에 들어온다", () => {
    const c = cropTo(b, 0.75);
    const mid = { x: c.left + (30 / 100) * c.width, y: c.top + (35 / 100) * c.height };
    expect(mid.x).toBeCloseTo(50, 6);
    expect(mid.y).toBeCloseTo(50, 6);
    expect(c.width * 0.2).toBeLessThanOrEqual(74.01);
    // 길쭉해서 배율 1에도 못 미치면 그림 전체
    expect(cropTo({ x: 0, y: 0, w: 100, h: 100 }, 0.75)).toMatchObject({ top: 0, height: 100 });
  });
  it("점만 찍은 것은 네모가 없고 번호표가 그 자리에, 네모가 있으면 번호표는 왼쪽 위 모서리에", () => {
    const m = { x: 30, y: 35, w: null, h: null } as PhotoMark;
    expect([boxOfMark(m), badgeOf(m), sheetBoxOfMark(m)]).toEqual([null, { x: 30, y: 35 }, null]);
    const full = { ...m, w: 20, h: 10, sheet_x: 0, sheet_y: 5, sheet_w: 6, sheet_h: 7 };
    expect(boxOfMark(full)).toEqual(b);
    expect(badgeOf(full)).toMatchObject({ x: 20, y: 30 });
    expect(sheetBoxOfMark(full)).toEqual({ x: 0, y: 5, w: 6, h: 7 });
    expect(middleOf(b)).toEqual({ x: 30, y: 35 });
    expect(unionBox([b, { x: 0, y: 35, w: 5, h: 30 }])).toEqual({ x: 0, y: 30, w: 40, h: 35 });
    expect(unionBox([])).toBeNull();
  });
});

const spot = (id: string, code: string, o: object = {}) => ({ id, part_code: code, part_name: null as string | null, x: 0, y: 0, w: 2, h: 2, ...o });
describe("누른 자리에서 부품 찾기", () => {
  const shown = { w: 1000, h: 1000 };
  it("겹친 상자는 작은 것, 살짝 빗나가면 손가락 너비 안의 가까운 것", () => {
    const boxes = [spot("큰", "A", { w: 50, h: 50 }), spot("작은", "B", { x: 10, y: 10 }), spot("먼", "C", { x: 80, y: 80 })];
    expect(hitBox(boxes, { x: 11, y: 11 }, shown)?.id).toBe("작은");
    expect(hitBox(boxes, { x: 40, y: 40 }, shown)?.id).toBe("큰");
    expect(hitBox(boxes, { x: 79, y: 81 }, shown)?.id).toBe("먼");
    expect(hitBox(boxes, { x: 70, y: 70 }, shown)).toBeNull();
    // 확대하면 같은 %라도 멀리 떨어진 것
    expect(hitBox(boxes, { x: 79, y: 81 }, { w: 4000, h: 4000 })).toBeNull();
  });
  it("도면은 번호 → 부품 그림(겹치면 작은 것) → 번호 근처 차례로 찾는다", () => {
    const spots = [spot("큰", "A", { x: 5, y: 5 }), spot("작은", "B", { x: 40, y: 5 })];
    const areas = new Map([["큰", { area: { x: 10, y: 10, w: 60, h: 60 } }], ["작은", { area: { x: 30, y: 30, w: 5, h: 5 } }]]);
    const at = (x: number, y: number) => hitPart(spots, areas, { x, y }, shown)?.id;
    expect(at(60, 60)).toBe("큰");
    expect(at(32, 32)).toBe("작은");
    expect(at(41, 6)).toBe("작은");
    expect(at(41, 8.3)).toBe("작은"); // 번호에서 살짝 빗나감 (그림 밖)
    expect(at(90, 90)).toBeUndefined();
  });
  it("점은 가장 가까운 것 하나", () => {
    const marks = [{ id: 1, x: 10, y: 10 }, { id: 2, x: 11.5, y: 10 }];
    expect(hitMark(marks, { x: 11, y: 10 }, shown)?.id).toBe(2);
    expect(hitMark(marks, { x: 20, y: 10 }, shown)).toBeNull();
  });
  it("도면으로 이동 상자 안을 찍으면 그 도면을 권한다", () => {
    const spots = [spot("a", "", { x: 10, y: 10, w: 30, h: 30, target_diagram_id: "엔진" }), spot("b", "", { x: 20, y: 20, w: 5, h: 5, target_diagram_id: "연료통" })];
    expect(linkedSheet(spots, { x: 22, y: 22 })).toBe("연료통");
    expect(linkedSheet(spots, { x: 12, y: 12 })).toBe("엔진");
    expect(linkedSheet(spots, { x: 60, y: 60 })).toBeNull();
  });
});

describe("도면 한 장의 부품 목록", () => {
  const spots = [
    spot("c1", "AAA111-00020", { callout_no: "2", x: 5 }), spot("c2", "AAA111-00020", { callout_no: "2", x: 9 }),
    spot("t2", "AAA111-00020", { y: 30, x: 50, part_name: "부품나", fitment: { no: "2" } }),
    spot("t1", "AAA111-00010", { y: 20, x: 50, part_name: "부품가", fitment: { no: "1" } }),
    spot("t5", "AAA111-00010", { y: 40, x: 50, part_name: "부품가", fitment: { no: "5" } }),
    spot("link", "", { target_diagram_id: "다른 도면" }),
  ];
  const parts = sheetParts(spots);
  it("부품표 순서로 한 줄씩, 같은 부품이 다른 번호로 또 나오면 두 줄", () => {
    expect(parts.map((r) => [r.no, r.code, r.name])).toEqual([["1", "AAA111-00010", "부품가"], ["2", "AAA111-00020", "부품나"], ["5", "AAA111-00010", "부품가"]]);
  });
  it("그림 번호를 누르면 그 줄, 줄을 고르면 그림 번호와 부품표 자리를 모두 짚는다", () => {
    expect(partOfSpot(parts, spots[0])?.no).toBe("2");
    expect(spotsOfPart(spots, parts[1]).map((h) => h.id)).toEqual(["c1", "c2", "t2"]);
    expect(spotsOfPart(spots, parts[2]).map((h) => h.id)).toEqual(["t5"]);
  });
  it("부품표가 없는 예전 도면은 그림의 번호로 만든다", () => {
    const old = [spot("a", "CCC1", { callout_no: "10", part_name: "가" }), spot("b", "BBB1", { callout_no: "2" }), spot("c", "BBB1", { part_name: "나" }), spot("d", "DDD1")];
    expect(sheetParts(old).map((r) => [r.no, r.code, r.name])).toEqual([["2", "BBB1", "나"], ["10", "CCC1", "가"], [null, "DDD1", null]]);
  });
});

describe("사진에 맞는 책", () => {
  const all = ["YR8D", "YR8DA", "YR8DAG", "YR6D", "YR06", "YR08", "YT5113"].map((m) => ({ kind: "diagram" as const, model_name: m }));
  it("같은 기종 책 먼저, 그다음 같은 계열", () => {
    const b = photoBooks([...all, { kind: "photo", model_name: "YR9" }], "YR8D");
    expect(b).toMatchObject({ first: "YR8D", exact: true });
    expect(b.chips).toEqual(["YR8D", "YR8DA", "YR8DAG"]);
  });
  it("기계 이름으로 적은 사진도 맞는 책을 찾는다", () => {
    expect(photoBooks(all, "YR8DZ-F")).toMatchObject({ first: "YR8D", exact: false });
    expect(photoBooks(all, "YR06 / YR08").chips.slice(0, 2)).toEqual(["YR06", "YR08"]);
  });
  it("한 기종에 책이 두 권이면 장수가 많은 본체 책부터", () => {
    const d = (n: number, catalog_edition: string | null) => ({ n, catalog_edition });
    expect(bigBookFirst([d(1, null), d(2, "본체"), d(3, null), d(4, "본체"), d(5, "본체")]).map((x) => x.n)).toEqual([2, 4, 5, 1, 3]);
  });
  it("맞는 책이 없으면 비어 있다", () => {
    expect(photoBooks(all, "모르는기계")).toEqual({ chips: [], first: null, exact: false });
    expect(photoBooks(all, null).first).toBeNull();
  });
});

describe("이름과 글", () => {
  it("사진 이름은 이미 있는 번호 다음부터", () => {
    expect(photoTitles("YR8D", "", [], 2)).toEqual(["YR8D 실물 사진 1", "YR8D 실물 사진 2"]);
    expect(photoTitles("YR8D", "엔진룸", ["YR8D 엔진룸 2", "YR8D 엔진룸 앞 9", "YR8D 엔진룸", null], 1)).toEqual(["YR8D 엔진룸 3"]);
  });
  it("누가 언제 (한국 날짜)", () => {
    const m = { status: "추정" as const, created_by_name: "직원A", confirmed_by_name: null, confirmed_at: null, created_at: "2026-12-22T23:30:00Z" };
    expect(markWho(m)).toBe("직원A 추정 · 12월 23일");
    expect(markWho({ ...m, status: "확인함", confirmed_by_name: "직원B", confirmed_at: "2026-12-24T01:00:00Z" })).toBe("직원B 확인 · 12월 24일");
    // 사람 계정 없이 넣은 것은 AI가 맞춘 것. 직원이 확인하면 그 직원 이름으로 바뀐다
    expect(markWho({ ...m, created_by: null, created_by_name: null })).toBe("AI 추정 · 12월 23일");
    expect(markWho({ ...m, created_by: "u1", created_by_name: null })).toBe("직원 추정 · 12월 23일");
  });
  it("쌓은 정도", () => {
    expect(progressText({ total: 2235, matched: 37 })).toBe("부품 2,235가지 중 37가지 맞춤");
    expect(progressText({ total: 2235, matched: 0 })).toBe("부품 2,235가지 중 0가지 맞춤");
    expect(progressText({ total: 0, matched: 0 })).toBe("");
  });
});

const row = (id: string, code: string, photo: string | null, model: string, o: Partial<PartPhotoRow> = {}): PartPhotoRow => ({
  id, photo_id: photo ?? "없음", x: 50, y: 50, part_code: code, part_name: null, diagram_id: null, callout_no: null, status: "추정", note: null,
  created_by_name: null, confirmed_by_name: null, confirmed_at: null, created_at: `2026-12-2${id.length}T00:00:00Z`,
  photo: photo ? { id: photo, title: `${model} ${photo}`, model_name: model, image_path: `photos/${photo}.jpg` } : null, ...o,
});
describe("도면·부품 상세의 실물 사진", () => {
  it("확인한 사진이 먼저, 그다음 보고 있는 기종, 그다음 새로 맞춘 것", () => {
    const rows = [
      row("a", "1C7500-08704", "옛추정", "YR6D"),
      row("bbb", "1C7500-08704", "새추정", "YR6D"),
      row("cc", "1C7500-08704", "같은기종", "YR8D"),
      row("d", "1C7500-08704", "확인", "YR6D", { status: "확인함" }),
      row("e", "1C7500-08705", "다른부품", "YR8D"),
    ];
    const of = (skip?: string) => partPhotos(rows, "YR8D", skip).get("1C7500-08704")!.map((p) => p.photo.id);
    expect(of()).toEqual(["확인", "같은기종", "새추정", "옛추정"]);
    expect(of("확인")).toEqual(["같은기종", "새추정", "옛추정"]);
    expect(partPhotos(rows, null).get("1C7500-08705")).toHaveLength(1);
  });
  it("한 사진에 같은 부품이 여러 개면 한 장으로 묶고, 하나라도 확인했으면 확인한 사진", () => {
    const got = partPhotos([row("a", "26106-080202", "차축", "YR8D"), row("b", "26106-080202", "차축", "YR8D", { status: "확인함", x: 70 })], "YR8D").get("26106-080202")!;
    expect(got).toHaveLength(1);
    expect(got[0].sure).toBe(true);
    expect(got[0].marks.map((m) => m.id)).toEqual(["b", "a"]);
  });
  it("지워진 사진은 빼고, 존디어는 JD-가 있든 없든 같은 부품", () => {
    expect(partPhotos([row("a", "RE12345", null, "")], null).size).toBe(0);
    expect(photoKey("jd-re12345")).toBe("RE12345");
    expect(photoKey("RE12345")).toBe("RE12345");
    expect(photoKey(" 1c7500-08704 ")).toBe("1C7500-08704");
    expect(partPhotos([row("a", "JD-RE12345", "p", "5075E")], null).has("RE12345")).toBe(true);
  });
  it("작은 칸은 부품 둘레를 당겨 보여 주고, 가장자리 부품이어도 빈 곳이 없다", () => {
    for (const ratio of [0.5625, 0.75, 4 / 3, 1.7778]) for (const at of [{ x: 50, y: 50 }, { x: 1, y: 99 }, { x: 98, y: 3 }]) {
      const b = cropBox([at], ratio);
      expect(b.left).toBeLessThanOrEqual(1e-9);
      expect(b.top).toBeLessThanOrEqual(1e-9);
      expect(b.left + b.width).toBeGreaterThanOrEqual(100 - 1e-9);
      expect(b.top + b.height).toBeGreaterThanOrEqual(100 - 1e-9);
      // 사진 비율은 그대로고, 부품 자리는 늘 칸 안에 있다
      expect((b.width * 4) / (b.height * 3)).toBeCloseTo(ratio, 6);
      expect(b.left + (at.x / 100) * b.width).toBeGreaterThanOrEqual(0);
      expect(b.top + (at.y / 100) * b.height).toBeLessThanOrEqual(100);
    }
    const mid = cropBox([{ x: 50, y: 50 }], 4 / 3);
    expect(mid.left + mid.width / 2).toBeCloseTo(50, 6);
    expect(mid.width).toBeCloseTo(220, 6);
  });
});

describe("사진과 이어진 도면", () => {
  const m = (diagram_id: string | null, part_code: string, callout_no: string | null, status: "추정" | "확인함" = "확인함") => ({ diagram_id, part_code, part_name: `부품 ${part_code}`, callout_no, status });
  it("맞춘 부품이 많은 도면부터, 도면 없이 번호로 적은 것은 빼고 같은 부품은 한 번만", () => {
    const list = linkedSheets([m("가", "A", "1", "추정"), m("나", "B", "2"), m(null, "C", null), m("나", "D", "3-1"), m("나", "B", "2")]);
    expect(list).toEqual([
      { id: "나", sure: true, parts: [{ no: "2", name: "부품 B" }, { no: "3-1", name: "부품 D" }] },
      { id: "가", sure: false, parts: [{ no: "1", name: "부품 A" }] },
    ]);
    expect(linkedSheets([])).toEqual([]);
  });
});
