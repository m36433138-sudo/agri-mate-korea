import { describe, expect, it } from "vitest";
import { maskPersonal, screenSnapshot } from "./helpContext";
import { repairSaveProblems } from "./repairSaveHint";

describe("maskPersonal", () => {
  it("전화·주민번호·계좌는 가리고 부품번호·날짜·금액은 둔다", () => {
    expect(maskPersonal("고객가 01055556666")).toBe("고객가 010-****-6666");
    expect(maskPersonal("010-1234-5678 / 061-862-1234")).toBe("010-****-5678 / 061-****-1234");
    expect(maskPersonal("주민 800101-1234567, 8001011234567")).toBe("주민 ******-*******, *************");
    expect(maskPersonal("농협 301-0000-1234-11")).toBe("농협 301…11");
    expect(maskPersonal("기업 30101234567 / 하나 1234567890")).toBe("기업 301…67 / 하나 123…90");
    expect(maskPersonal("119802-55710 · 1A7700-12345 · 2026-12-02 · 4,170,000원")).toBe("119802-55710 · 1A7700-12345 · 2026-12-02 · 4,170,000원");
  });
});

describe("repairSaveProblems", () => {
  const base = { customerId: "c", machineId: "", machineSearch: "", customerMachineCount: 0, repairDate: "2026-12-02", repairContent: "스프링교환" };
  it("검색어만 적고 기계를 안 누른 경우를 콕 집는다", () => {
    expect(repairSaveProblems({ ...base, machineSearch: "YH400" })).toEqual(["기계 검색칸에 「YH400」만 적혀 있어요. 아래 목록에서 기계를 눌러야 골라져요"]);
    expect(repairSaveProblems(base)[0]).toContain("등록된 기계가 없어요");
    expect(repairSaveProblems({ ...base, machineSearch: "YH400", machineResultCount: 0 })[0]).toBe("이 고객에게 「YH400」 기계가 없어요. 「이 고객에게 기계 등록」으로 먼저 등록해 주세요");
    expect(repairSaveProblems({ ...base, customerMachineCount: 2 })[0]).toContain("눌러 골라");
    expect(repairSaveProblems({ ...base, customerId: "", repairContent: " ", repairDate: "" })).toEqual([
      "고객을 먼저 고르고, 그 고객의 기계를 골라 주세요", "수리일을 넣어 주세요", "수리 내용을 적어 주세요",
    ]);
    expect(repairSaveProblems({ ...base, machineId: "m" })).toEqual([]);
  });
});

describe("민감한 칸", () => {
  it("통장·계좌 칸은 하이픈 둘로 나뉜 번호도 끝 2자리만 남긴다", () => {
    document.body.innerHTML = `
      <div role="dialog" data-state="open"><h2>출금 처리</h2>
        <div><label>보낸 통장</label><input placeholder="예: 농협 301-…" value="농협 352-123456789"></div>
        <div><label>메모</label><input value="119802-55710 2개"></div>
      </div>`;
    const s = screenSnapshot(document);
    expect(s.lines).toContain("예: 농협 301-…: 「농협 ***-*******89」");
    expect(s.lines).toContain("메모: 「119802-55710 2개」");
  });
});

describe("screenSnapshot", () => {
  it("맨 위 창의 칸·값·눌리지 않는 버튼·안내를 읽고 도우미 창은 뺀다", () => {
    document.body.innerHTML = `
      <main><h1>수리이력</h1></main>
      <div role="dialog" data-state="open"><h2>수리 이력 추가</h2>
        <label for="d">수리일 *</label><input id="d" value="2026-12-02">
        <input placeholder="다른 기계 검색..." value="YH400">
        <label>수리 내용 *<textarea></textarea></label>
        <button disabled>저장</button>
        <p>기계·수리일·수리 내용을 넣으면 저장할 수 있어요</p>
        <p>고객 01055556666</p>
      </div>
      <div role="dialog" data-state="open" data-help-panel><h2>도우미</h2><p>무엇을 도와드릴까요</p></div>`;
    const s = screenSnapshot(document);
    expect(s.title).toBe("수리 이력 추가");
    expect(s.lines).toEqual([
      "## 수리 이력 추가", "수리일 *: 「2026-12-02」", "다른 기계 검색...: 「YH400」", "수리 내용 *: 비어 있음",
      "버튼 「저장」 (눌리지 않음)", "기계·수리일·수리 내용을 넣으면 저장할 수 있어요", "고객 010-****-6666",
    ]);
  });
});

describe("비밀 화면", () => {
  it("급여 화면이나 급여 창이 하나라도 있으면 도우미에게 아무 글자도 보내지 않는다", () => {
    document.body.innerHTML = '<main><h1>급여</h1><div data-help-private="true">기본급 3,000,000원</div></main><div role="dialog" data-state="open"><h2>직원A</h2><p>소득세 65,000원</p></div>';
    const s = JSON.stringify(screenSnapshot());
    expect(s).not.toMatch(/\d{3}/); expect(s).not.toContain("직원A"); expect(s).toContain("보내지 않았어요");
    document.body.innerHTML = "";
  });
});
