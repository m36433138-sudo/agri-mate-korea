import { describe, expect, it } from "vitest";
import { noteBits, noteBlocks, notePeek, noteViews, spotsOf, type Bit, type NoteRow } from "./noteText";

/** 전선은 {번호:색/줄}, 값은 <값>으로 적어 본다 */
const show = (bits: readonly Bit[]) => bits.map((b) => (b.t === "wire" ? `{${b.no ?? ""}:${b.base}${b.stripe ? `/${b.stripe}` : ""}}` : b.t === "value" ? `<${b.text}>` : b.text)).join("");
const rows = (body: string): NoteRow[] => { const b = noteBlocks(body); expect(b.map((x) => x.t)).toEqual(["rows"]); return b[0].t === "rows" ? b[0].rows : []; };
const row = (body: string) => { const [r] = rows(body); return { label: r.label && show(r.label), parts: r.parts.map(show) }; };

describe("정비 자료의 글을 조각으로", () => {
  it("전선: 색 · 줄 색 · 선 번호를 어느 책의 적는 법이든 읽는다", () => {
    expect(show(noteBits("신호 빨강/흰(J99), 접지 100 검정"))).toBe("신호 {J99:빨강/흰}, 접지 {100:검정}");
    expect(show(noteBits("접지 P99(검/빨) · 5V P98(노)"))).toBe("접지 {P99:검정/빨강} · <5V> {P98:노랑}");
    expect(show(noteBits("엔코더 A상(파)"))).toBe("엔코더 A상{:파랑}");
    expect(show(noteBits("한쪽은 모두 접지(100 검정)예요"))).toBe("한쪽은 모두 접지{100:검정}예요");
    expect(show(noteBits("흰색 커플러와 노랑풍선"))).toBe("흰색 커플러와 노랑풍선");
  });

  it("잰 값은 굵게, 부품번호와 날짜는 값이 아니다", () => {
    expect(show(noteBits("약 5kΩ이면 정상, 12 V 이상"))).toBe("<약 5kΩ>이면 정상, <12 V 이상>");
    expect(show(noteBits("0.5~4.5V가 나와요"))).toBe("<0.5~4.5V>가 나와요");
    expect(show(noteBits("AAA111-00010 V벨트"))).toBe("AAA111-00010 V벨트");
    // 분수의 뒤쪽만 굵어지지 않는다
    expect(show(noteBits("1/2~3/4바퀴 더, 2.3V/4.5V"))).toBe("1/2~3/4바퀴 더, <2.3V>/<4.5V>");
  });

  it("조각을 다시 이으면 원래 글이다", () => {
    for (const s of ["신호 빨강/흰(J99), 접지 100 검정 · 약 5kΩ", "①(갈) → ②(빨/초) 0~5kΩ(위치센서)"]) expect(noteBits(s).map((b) => b.text).join("")).toBe(s);
  });

  it("「· 이름: 내용」은 표의 한 줄, 핀이 여럿이면 하나씩", () => {
    expect(row("· 가센서: 전원 빨강(A11) · 신호 노랑(A12) · 접지 검정(A13)")).toEqual({ label: "가센서", parts: ["전원 {A11:빨강}", "신호 {A12:노랑}", "접지 {A13:검정}"] });
    // 이름 없이 색만 이어지면 앞의 것과 한 덩어리
    expect(row("· 통신: 노랑(R92) · 초록(R93)")).toEqual({ label: "통신", parts: ["{R92:노랑} · {R93:초록}"] });
    expect(row("· 앞바퀴와 뒷바퀴 · 가운데를 먼저 봐요")).toEqual({ label: null, parts: ["앞바퀴와 뒷바퀴 · 가운데를 먼저 봐요"] });
    expect(rows("· 앞: 빨강(A11) · 뒤: 검정(A12)")).toHaveLength(2);
  });

  it("온도 · 볼트처럼 「이름 값」이 이어진 줄은 작은 표로", () => {
    expect(rows("0℃ 5.0 / 10℃ 4.1~4.3 / 20℃ 3.2 / 30℃ 2.1")[0].cells).toEqual([{ k: "0℃", v: "5.0" }, { k: "10℃", v: "4.1~4.3" }, { k: "20℃", v: "3.2" }, { k: "30℃", v: "2.1" }]);
    const [r] = rows("· 볼트: M6 1~2 / M8 3~4 / M10 5~6 / M12 7~8");
    expect([show(r.label!), r.cells?.length]).toEqual(["볼트", 4]);
  });

  it("퓨즈박스처럼 차례로 이어진 이름은 옆으로 늘어놓고, 전선이 붙으면 한 줄에 하나씩", () => {
    const [r] = rows("윗줄: 가릴레이 / 나릴레이 / 다릴레이 / 라릴레이");
    expect([r.side, r.parts.map(show)]).toEqual([true, ["가릴레이", "나릴레이", "다릴레이", "라릴레이"]]);
    expect(rows("아랫줄: 가 5A, 나 10A, 다 15A, 라 20A.")[0].parts.map(show)).toEqual(["가 <5A>", "나 <10A>", "다 <15A>", "라 <20A>"]);
    expect(rows("가등 5A 빨강(A11) / 나등 5A 노랑(A12) / 다등 5A 흰(A13) / 라등 5A 파랑(A14)")).toHaveLength(4);
    expect(rows("가 AAA111-00010 / 나 AAA111-00020 / 다 AAA111-00030")).toHaveLength(3);
  });

  it("순서와 덧붙인 말은 따로, 색 적는 법을 알리는 줄은 뺀다", () => {
    const b = noteBlocks("색은 「바탕/줄」, 괄호는 선 번호예요.\n1. 키를 꺼요\n2. 커플러를 빼요\n※ 책의 색과 다를 수 있어요\n\n여기까지예요");
    expect(b.map((x) => x.t)).toEqual(["steps", "ours", "text"]);
    expect(b[0].t === "steps" && b[0].steps.map((s) => s.no + show(s.bits))).toEqual(["1키를 꺼요", "2커플러를 빼요"]);
    expect(show(notePeek("색은 「바탕/줄」, 괄호는 선 번호예요.\n· 신호 빨강(A11)"))).toBe("신호 {A11:빨강}");
    expect(notePeek("※ 덧붙임만")).toEqual([]);
  });
});

describe("책 그림의 자리", () => {
  it("잘못된 값은 버리고 쓸 수 있는 것만", () => {
    expect(noteViews(null)).toEqual([]);
    expect(noteViews({ p: 1 })).toEqual([]);
    expect(noteViews([{ p: 0, b: [0, 0, 1, 1] }, { p: 2, b: [0, 0, 0, 1] }, { p: 2, b: "x" }, null, { p: 3, n: "회로도", r: 45, b: [1, 2, 3, 4], s: [{ t: "A1", b: [1, 1, 1, 1] }, { t: 3 }, null] }]))
      .toEqual([{ p: 3, n: "회로도", b: [1, 2, 3, 4], s: [{ t: "A1", b: [1, 1, 1, 1] }] }]);
    expect(noteViews([{ p: 3, r: 90, b: [1, 2, 3, 4] }])).toEqual([{ p: 3, r: 90, b: [1, 2, 3, 4], s: [] }]);
  });

  it("선 번호가 가장 많이 짚인 그림을 찾는다", () => {
    const at = (t: string) => ({ t, b: [1, 1, 1, 1] }), views = noteViews([{ p: 1, b: [0, 0, 9, 9], s: [at("A1")] }, { p: 2, b: [0, 0, 9, 9], s: [at("A2"), at("A1"), at("A1")] }]);
    expect(spotsOf(views, "A1")).toEqual({ view: 1, at: [1, 2] });
    expect(spotsOf(views, "A1·A2")).toEqual({ view: 1, at: [0, 1, 2] });
    expect(spotsOf(views, "A9")).toBeNull();
    expect(spotsOf(views, null)).toBeNull();
  });
});
