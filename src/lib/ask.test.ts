import { describe, expect, it } from "vitest";
import { answerBlocks, applyEvent, askParser, exampleQuestions, historyGroups, inline, mergeSources, pairLog, plainAnswer, rowToMsg, waitingMsg, type AskEvent, type AskMsg, type AskRow, type LogMsg, type Source } from "./ask";
import { askHead, ASK_RULES, hidePersonal, nowText, screenText } from "../../supabase/functions/_shared/askPrompt";
import { citedIn, PRIVATE_ROUTES } from "../../supabase/functions/_shared/askShared";
import { searchManual, splitManual, tokens } from "../../supabase/functions/_shared/guideSearch";
import { APP_GUIDE } from "../../supabase/functions/_shared/appGuide";

const src = (n: number, over: Partial<Source> = {}): Source => ({ n, kind: "part", label: `부품 ${n}`, url: `/parts?search=${n}`, ...over });
const read = (chunks: string[]) => { const got: AskEvent[] = []; const p = askParser((e) => got.push(e)); chunks.forEach((c) => p.push(c)); return { got, ended: p.end() }; };
const fold = (got: AskEvent[], m: AskMsg = waitingMsg("a")) => got.reduce(applyEvent, m);

describe("흘러오는 줄", () => {
  const whole = [
    { chat: { id: "c", answer: "a1", title: "제목" } }, { step: { id: "t", label: "부품 재고 찾는 중", state: "run" } }, { sources: [src(1)] }, { step: { id: "t", label: "부품 재고 찾는 중", state: "done" } },
    { choices: [{ index: 0, delta: { content: "찾아" } }] }, { clear: true }, { choices: [{ index: 0, delta: { content: "7개 있어요 " } }] }, { choices: [{ index: 0, delta: { content: "[자료 1]" } }] }, { notice: "빠른 AI" },
  ].map((x) => `data: ${JSON.stringify(x)}\n\n`).join("") + ": 찾는 중\n\ndata: [DONE]\n\n";
  it("어디서 잘려 와도 같은 답이 된다", () => {
    for (const size of [1, 7, 64, 9999]) {
      const { got, ended } = read(whole.match(new RegExp(`[\\s\\S]{1,${size}}`, "g"))!);
      expect(ended).toBe(true);
      expect(fold(got)).toMatchObject({ id: "a1", saved: true, content: "7개 있어요 [자료 1]", notice: "빠른 AI", steps: [{ id: "t", state: "done" }], sources: [{ n: 1 }] });
    }
  });
  it("끝 표시 없이 끊기면 알 수 있고, 실패는 그때까지 온 글을 지우지 않는다", () => {
    expect(read(['data: {"choices":[{"delta":{"content":"반"}}]}\n']).ended).toBe(false);
    expect(fold([{ choices: [{ delta: { content: "반쪽" } }] }, { error: "끊겼어요" }])).toMatchObject({ status: "error", content: "반쪽", error: "끊겼어요" });
  });
  it("예전 서버 함수의 답(책 목록 + 글)도 읽는다", () => {
    const { got } = read(['data: {"sources":[{"n":2,"id":"d1","title":"정비서","page":7}]}\n\n', 'data: {"choices":[{"delta":{"content":"7쪽을 보세요 [자료 2]"}}]}\n\ndata: [DONE]\n']);
    const m = fold(got);
    expect(m.sources).toEqual([{ n: 2, kind: "book", id: "d1", title: "정비서", page: 7, label: "정비서 7쪽", url: "/knowledge?d=d1&p=7" }]);
    expect(m.saved).toBe(false);
  });
  it("나중에 온 근거가 같은 번호를 덮는다", () => {
    expect(mergeSources([src(1), src(3)], [src(2), src(1, { label: "새 이름" })]).map((s) => s.label)).toEqual(["새 이름", "부품 2", "부품 3"]);
    expect(mergeSources([src(1)], "이상한 값")).toEqual([src(1)]);
  });
});

describe("저장된 답", () => {
  const row = (o: Partial<AskRow>): AskRow => ({ id: "m", role: "assistant", content: "답", status: "done", meta: {}, helpful: null, created_at: "2026-12-28T00:00:00Z", ...o });
  it("끝난 답, 만드는 중인 답, 만들다 멎은 답을 가린다", () => {
    const at = Date.parse("2026-12-28T00:01:00Z");
    expect(rowToMsg(row({ status: "running" }), at).status).toBe("running");
    expect(rowToMsg(row({ status: "running" }), at + 5 * 60_000)).toMatchObject({ status: "error", error: expect.stringContaining("다시 묻기") });
    expect(rowToMsg(row({ meta: { steps: ["찾는 중"], sources: [src(1)], careful: true, degraded: true } }), at)).toMatchObject({ steps: [{ label: "찾는 중", state: "done" }], sources: [{ n: 1 }], careful: true, notice: expect.stringContaining("빠른 AI") });
  });
  it("사진 자리에는 그림만 넣는다", () => {
    expect(rowToMsg(row({ role: "user", meta: { photos: ["data:image/jpeg;base64,AA", "https://밖", 3] } })).photos).toEqual(["data:image/jpeg;base64,AA"]);
  });
});

describe("답 글 모양", () => {
  it("문단·번호·점·표를 나누고 근거는 단추가 된다", () => {
    const b = answerBlocks("**7개** 있어요 [자료 1, 9].\n\n1. 연다\n\n2. 고른다\n   - 품번 확인\n3. 누른다\n\n| 모델 | 수량 |\n|---|---:|\n| YT490 | 2 [자료 1] |\n| YR8D |\n\n## 더 보기\n- `Q1-4`", [src(1)]);
    expect(b.map((x) => x.t)).toEqual(["p", "ol", "table", "h", "ul"]);
    expect(b[0]).toEqual({ t: "p", line: [{ t: "b", s: "7개" }, { t: "text", s: " 있어요" }, { t: "ref", source: src(1) }, { t: "text", s: "." }] });
    expect(b[1]).toMatchObject({ items: [{ n: 1, depth: 0 }, { n: 2, depth: 0 }, { depth: 1 }, { n: 3, depth: 0 }] });
    expect(b[2]).toMatchObject({ head: [[{ s: "모델" }], [{ s: "수량" }]], rows: [[[{ s: "YT490" }], [{ s: "2" }, { t: "ref" }]], [[{ s: "YR8D" }], []]] });
  });
  it("흘러오는 중에는 덜 온 근거 번호·굵게 표시·표 첫 줄을 보이지 않는다", () => {
    const text = (s: string) => JSON.stringify(answerBlocks(s, [src(1)], true));
    for (const t of ["있어요 [", "있어요 [자", "있어요 [자료 1"]) expect(text(t)).toBe(JSON.stringify([{ t: "p", line: [{ t: "text", s: "있어요 " }] }]));
    expect(text("모두 **4대")).not.toContain("**");
    expect(answerBlocks("**가** 나", [], true)).toEqual([{ t: "p", line: [{ t: "b", s: "가" }, { t: "text", s: " 나" }] }]);
    expect(answerBlocks("| 모델 | 수량 |", [], true)).toEqual([]);
  });
  it("답 속 주소는 누를 수 없는 글자로 둔다", () => {
    expect(inline("[여기](https://밖.example/a)를 보세요 ![그림](/x.png)", [])).toEqual([{ t: "text", s: "여기를 보세요 그림" }]);
  });
  it("복사할 때 번호와 별표를 뺀다", () => expect(plainAnswer("**7개** 있어요 [자료 1, 2].")).toBe("7개 있어요."));
  it("답이 가리킨 근거만 남긴다", () => expect(citedIn("가 [자료 2] 나 [자료 3, 5]", [src(1), src(2), src(3)]).map((s) => s.n)).toEqual([2, 3]));
});

describe("예시 질문", () => {
  it("팀에 맞는 것부터, 볼 수 있는 것만", () => {
    const tech = exampleQuestions("기사팀", false, (k) => ["view_parts", "view_operations"].includes(k), 4);
    expect(tech[0]).toContain("할 일");
    expect(tech[1]).toContain("필터");
    expect(tech.join()).not.toMatch(/미수금|매출/);
    expect(exampleQuestions("사무팀", false, () => true, 3).join()).toContain("미수금");
    expect(exampleQuestions(null, true, () => true, 3).join()).toContain("매출");
    expect(exampleQuestions("사무팀", false, () => false, 12).join()).not.toMatch(/미수금|매출|명세서|재고/);
  });
});

describe("지난 대화 묶기 · 직원 질문", () => {
  it("한국 날짜로 오늘·어제·최근 7일·달", () => {
    const now = Date.parse("2026-12-28T16:00:00Z"); // 한국 29일 새벽 1시
    const at = (iso: string) => ({ last_at: iso });
    expect(historyGroups([at("2026-12-28T15:30:00Z"), at("2026-12-28T14:00:00Z"), at("2026-12-24T00:00:00Z"), at("2026-12-10T00:00:00Z"), at("2025-12-10T00:00:00Z")], now).map((g) => g.label)).toEqual(["오늘", "어제", "최근 7일", "12월", "2025년 12월"]);
  });
  it("질문과 답을 짝짓고, 다시 물은 것은 마지막 답을 보이되 처음 별로였다는 표시는 남긴다", () => {
    const r = (seq: number, chat_id: string, role: string, o: Partial<LogMsg> = {}): LogMsg => ({ id: `${seq}`, seq, chat_id, role, content: `${role}${seq}`, status: "done", meta: {}, helpful: null, replaced: false, created_at: "2026-12-28T00:00:00Z", chat: { user_name: "직원A" }, ...o });
    const log = pairLog([r(6, "b", "assistant", { status: "error", content: "", meta: { error: "끊김" } }), r(4, "a", "assistant"), r(5, "b", "user"), r(2, "a", "assistant", { replaced: true, helpful: false }), r(1, "a", "user", { meta: { screen: "판매 처리", problems: ["판매가"] } })]);
    expect(log).toMatchObject([{ question: "user5", answer: "끊김", failed: true }, { question: "user1", answer: "assistant4", helpful: false, where: "판매 처리", problems: ["판매가"], who: "직원A" }]);
  });
});

describe("AI에 보내는 말", () => {
  it("전화·주민번호·계좌는 가리고 부품번호·날짜·제조번호는 둔다", () => {
    expect(hidePersonal("010-1234-5678, 01012345678, 061 862 1234, 800101-1234567, 농협 301-0000-1234-11")).toBe("010-****-5678, 010-****-5678, 061-****-1234, ******-*******, 농협 301…");
    expect(hidePersonal("129150-35170 · 1A8060-13210 · 2026-12-28 · 4,170,000원 · 7T0A5-01234 · Q1-4")).toBe("129150-35170 · 1A8060-13210 · 2026-12-28 · 4,170,000원 · 7T0A5-01234 · Q1-4");
  });
  it("원가표·급여·기록 화면은 이름만 보낸다", () => {
    for (const r of ["/price-book", "/hr", "/payroll", "/my-page", "/users"]) expect(PRIVATE_ROUTES.test(r)).toBe(true);
    for (const r of ["/", "/payments", "/purchases", "/parts", "/hr-guide"]) expect(PRIVATE_ROUTES.test(r)).toBe(false);
    expect(screenText({ route: "/price-book", page: "공급가·원가표", lines: ["12,345,678"], problems: ["9"] })).toBe("화면: 공급가·원가표");
    expect(screenText({ route: "/flow/run/1", page: "12월 급여", private: true, lines: ["3,000,000"] })).toBe("화면: 12월 급여");
  });
  it("화면 글은 자르고 가리고, 이상한 모양은 버린다", () => {
    const t = screenText({ route: "/customers", page: "고객관리", lines: Array(200).fill("전화 010-1234-5678"), forms: [{ screen: "가", fields: { 메모: "x".repeat(900) } }, null, "x"], problems: "글" });
    expect(t.length).toBeLessThan(5000);
    expect(t).not.toContain("1234-5678");
    expect(screenText(null)).toBe("");
    expect(screenText({ page: 3, route: {} })).toBe("");
  });
  it("때는 한국 시각, 권한은 못 보는 것만 사람 말로. 규칙에는 날짜·이름이 없다", () => {
    expect(nowText(new Date("2026-12-28T15:30:00Z"))).toBe("2026-12-29(화) 00:30");
    const head = askHead({ name: "직원A", admin: false, off: (k) => k === "view_receivables" }, "", "지금");
    expect(head).toContain("볼 수 없는 것: 미수금 조회");
    expect(ASK_RULES).not.toMatch(/20\d\d/);
  });
});

describe("쓰는 법 찾기", () => {
  it("설명서에서 물은 말이 든 대목만, 정한 길이까지", () => {
    const parts = searchManual(APP_GUIDE, "창고 이동은 어떻게 해요", 3000, 800);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.map((p) => p.text).join("").length).toBeLessThanOrEqual(3000);
    expect(parts[0].text + parts[0].head).toMatch(/창고 이동/);
    expect(searchManual(APP_GUIDE, "어떻게 해요")).toEqual([]);
    expect(splitManual(APP_GUIDE).length).toBeGreaterThan(100);
  });
  it("묻는 말에 붙는 낱말은 뺀다", () => expect(tokens("기계 매출은 어디서 하나요?")).toEqual(["기계", "매출"]));
});
