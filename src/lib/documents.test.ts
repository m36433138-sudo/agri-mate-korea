import { describe, expect, it } from "vitest";
import { bodyLines, docState, docStepProblems, emptyDoc, firstFill, hasResident, minutesText, missingFields, mustCount, prefill, purgeProblems, safetyLines, signedHtml, whoSees, type DocKind, type SafetyTarget, type SignedDoc } from "./documents";

const T = "2026-12-28";
const kind = (p: Partial<DocKind>): DocKind => ({ key: "rent", category: "계약", title: "빌린 계약", hint: "", who: "office", has_expiry: true, notify_days: 90, keep_years: 10, keep_from: "ended", keep_basis: "10년", source_url: null, checked: "", first_fill: true, ...p });

describe("문서함", () => {
  it("형편: 지남·곧·날짜 없음·기한 없음·끝난 서류", () => {
    const d = { closed_on: null, valid_until: "2026-12-20" as string | null, no_expiry: false, has_expiry: true, notify_days: 30 };
    expect(docState(d, T)).toMatchObject({ key: "late", label: "8일 지남" });
    expect(docState({ ...d, valid_until: T }, T).label).toBe("오늘 끝남");
    expect(docState({ ...d, valid_until: "2027-01-20" }, T)).toMatchObject({ key: "soon", label: "23일 남음" });
    expect(docState({ ...d, valid_until: "2027-06-01" }, T)).toMatchObject({ key: "ok", label: "2027.06.01까지" });
    expect(docState({ ...d, valid_until: null }, T).key).toBe("nodate");
    expect(docState({ ...d, valid_until: null, no_expiry: true }, T).label).toBe("기한 없음");
    expect(docState({ ...d, closed_on: T }, T).key).toBe("closed");
  });
  it("처음 채울 것은 끝난 서류를 세지 않는다", () => {
    expect(firstFill([kind({}), kind({ key: "tax", first_fill: false }), kind({ key: "labor", who: "pay" })], [{ kind: "rent", closed_on: T }])).toMatchObject({ total: 1, left: [{ key: "rent" }] });
    expect(firstFill([kind({})], [{ kind: "rent", closed_on: null }]).left).toEqual([]);
  });
  it("걸음마다 빠진 것을 알려 준다", () => {
    const f = emptyDoc();
    expect(docStepProblems(0, f, undefined, 1, false)[0]).toContain("뒷자리");
    expect(docStepProblems(1, f, kind({ who: "staff" }), 1, true)).toEqual(["누구 서류인지 골라 주세요", "제목을 적어 주세요"]);
    expect(docStepProblems(2, f, kind({}), 1, true)[0]).toContain("끝나는 날");
    expect(docStepProblems(2, { ...f, no_expiry: true }, kind({}), 1, true)).toEqual([]);
    expect(docStepProblems(3, { ...f, legal_hold: true }, kind({}), 1, true)[0]).toContain("왜 지우지 않는지");
  });
  it("주민번호 모양만 막는다 (전화·계약 번호는 지나간다)", () => {
    expect(hasResident("900101-1234567")).toBe(true);
    expect(hasResident("9001011234567")).toBe(true);
    expect(hasResident("010-1234-5678", "2026-0001", "1234567890123456")).toBe(false);
  });
  it("누가 볼 수 있는지", () => {
    expect(whoSees({ who: "pay" }, false)).toContain("급여");
    expect(whoSees({ who: "office" }, true)).toBe("관리자만 봐요");
  });
});

describe("서명 문서", () => {
  const body = "## 물건\n- 이름: 트랙터\n! 확인했습니다\n\n끝";
  it("글을 줄로 나눈다", () => {
    expect(bodyLines(body).map((l) => l.kind)).toEqual(["head", "item", "must", "text"]);
    expect(mustCount(body)).toBe(1);
  });
  it("빈칸과 미리 채우기", () => {
    const f = [{ key: "기계", label: "기계", type: "text" as const, required: true }, { key: "제조번호", label: "제조번호", type: "text" as const }, { key: "넘긴 날", label: "넘긴 날", type: "date" as const, required: true }];
    expect(prefill(f, { machine: "법인가 T1", serial: "미확인-1", today: T })).toEqual({ 기계: "법인가 T1", "넘긴 날": T });
    expect(missingFields(f, { 기계: " " })).toEqual(["기계", "넘긴 날"]);
  });
  it("인쇄: 확인 전 글은 연습용이 찍히고, 이름에 든 꺾쇠는 글자로만 나온다", () => {
    const d = { title: "보관증", company: { name: "법인가(주)", ceo: "대표가" }, party_name: "<b>고객가</b>", body, practice: true, reviewer: "변호사", status: "작성 중", data: {}, signature: "javascript:x" } as unknown as SignedDoc;
    const h = signedHtml(d, "javascript:alert(1)");
    expect(h).toContain("연습용"); expect(h).toContain("변호사 확인 전"); expect(h).toContain("서명 전");
    expect(h).toContain("&lt;b&gt;고객가"); expect(h).not.toContain("javascript:");
    expect(signedHtml({ ...d, practice: false })).not.toContain("연습용");
  });
});

describe("교육 기록", () => {
  const t = (p: Partial<SafetyTarget>): SafetyTarget => ({ key: "a", kind: "정기 안전교육", title: "", minutes: 360, per: "half", who: "office", basis: "", source_url: null, checked: "", confirmed_by: null, confirmed_on: null, is_active: true, ...p });
  it("사무팀과 현장을 나누고 반년씩 센다", () => {
    const p = { id: "1", name: "직원A", branch: null, team: "사무팀", done: [{ kind: "정기 안전교육", held_on: "2026-06-30", minutes: 360 }, { kind: "정기 안전교육", held_on: "2026-07-01", minutes: 60 }] };
    const list = [t({}), t({ key: "b", who: "field", minutes: 720 }), t({ key: "c", kind: "성희롱 예방", who: "all", per: "year", minutes: null }), t({ key: "d", who: "all", is_active: false })];
    expect(safetyLines(p, list, 1).map((l) => [l.target.key, l.state])).toEqual([["a", "있음"], ["c", "없음"]]);
    expect(safetyLines(p, list, 2)[0]).toMatchObject({ done: 60, state: "모자람" });
    expect(safetyLines({ ...p, team: null }, list, 1)[0].target.key).toBe("b");
  });
  it("시간 말", () => { expect([45, 60, 90].map(minutesText)).toEqual(["45분", "1시간", "1시간 30분"]); });
});

it("개인정보: 개수를 똑같이 적어야 지울 수 있다", () => {
  expect(purgeProblems(3, "3", "기간이 지남")).toEqual([]);
  expect(purgeProblems(3, "2", "기간이 지남")[0]).toContain("3을 똑같이");
  expect(purgeProblems(0, "", "기간이 지남")).toEqual(["지울 것을 골라 주세요"]);
  expect(purgeProblems(501, "501", "기간이 지남")[0]).toContain("500개");
});
