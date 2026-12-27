import { describe, expect, it } from "vitest";
import { codePatterns, modelsAsked, pickErrors, pickNotes, serviceContext, wordsAsked, type ErrorRow, type NoteRow } from "../../supabase/functions/_shared/serviceContext";

const err = (over: Partial<ErrorRow>): ErrorRow => ({ code: "84 04610.**", series: "YH6115·YH7115 콤바인", controller: null, part: "시험센서 이상", symptom: null, cause: null, remedy: null, recovery: null, part_codes: null, ...over });
const note = (over: Partial<NoteRow>): NoteRow => ({ id: "1", book: "yh6115", page_label: "1-1", kind: "점검", title: "가", body: "", models: ["YH6115", "YH7115"], also: ["YH6140", "YH7140"], part_codes: [], ...over });

describe("AI 어시스턴트: 고장 질문에서 자료 찾기", () => {
  it("에러코드는 어떻게 적어도 찾고, 엔진 코드의 앞 0은 뗀다", () => {
    expect(codePatterns("YH6140 84 04610 에러가 떠요")).toEqual(["84 04610%"]);
    expect(codePatterns("8404610.02 이랑 00 07F8A0 뭐야")).toEqual(["84 04610%", "00 7F8A0%"]);
    expect(codePatterns("c2 22 경보, 04610은?")).toEqual(["C2-22%", "__ 04610%"]);
    // 부품번호, 날짜, 금액, 전화번호는 에러코드가 아니다
    expect(codePatterns("1E6A80-81500 재고랑 2026년 12월 010-1234-5678, 15000원")).toEqual([]);
  });

  it("모델과 낱말을 뽑는다", () => {
    expect(modelsAsked("yh6140gajs 랑 YH 7115 유압")).toEqual(["YH6140", "YH7115"]);
    expect(wordsAsked("YH6140 유압밸브가 안돼 어디부터 점검")).toEqual(["유압밸브"]);
    expect(wordsAsked("오거에서 선회모터는 왜")).toEqual(["오거", "선회모터"]);
  });

  it("물어본 기종의 에러코드가 있으면 그것만", () => {
    const rows = [err({}), err({ series: "YH6140·YH7140 콤바인" })];
    expect(pickErrors(rows, ["YH6140"]).map((r) => r.series)).toEqual(["YH6140·YH7140 콤바인"]);
    expect(pickErrors(rows, ["YT5113"])).toHaveLength(2);
  });

  it("정비 자료는 제목이 맞는 것, 그 기종의 책부터 고르고 상관없는 것은 뺀다", () => {
    const rows = [note({ id: "body", body: "선회 모터를 본다" }), note({ id: "title", title: "선회모터 점검" }), note({ id: "own", title: "선회모터", book: "yh6140", models: ["YH6140"], also: [] }), note({ id: "no", title: "예취칼날" }), note({ id: "code", part_codes: ["AAA111-00010"] })];
    expect(pickNotes(rows, ["선회모터"], ["YH6140"]).map((n) => n.id)).toEqual(["own", "title"]);
    expect(pickNotes(rows, [], ["YH1150"], ["AAA111-00010"]).map((n) => n.id)).toEqual(["code"]);
    expect(pickNotes(rows, ["선회모터"], ["YT5113"])).toEqual([]);
  });

  it("숫자까지만 물어도 A 모델 책을 찾고, 쪽은 한 번만 적는다", () => {
    const a = note({ id: "a", title: "시동 배선", book: "yt490a", page_label: "8쪽", models: ["YT5113A", "YT5113AR"], also: [] });
    expect(pickNotes([a], ["시동"], modelsAsked("YT5113A 시동이 안 걸려요")).map((n) => n.id)).toEqual(["a"]);
    expect(serviceContext([], [a])).toContain("(YT490A·YT5101A·YT5113A 전기·유압 자료집 8쪽)");
  });

  it("빈 칸은 빼고 출처를 붙여 글로 묶는다", () => {
    const text = serviceContext([err({ remedy: "커넥터부터", part_codes: ["AAA111-00010"] })], [note({ title: "시험", body: "본문" })]);
    expect(text).toContain("- 점검 순서: 커넥터부터\n- 관련 부품번호: AAA111-00010");
    expect(text).toContain("[점검] 시험 (YH6115·YH7115 기술매뉴얼 1-1쪽)");
    expect(text).not.toContain("현상");
    expect(serviceContext([], [])).toBe("");
  });
});
