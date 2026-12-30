import { describe, expect, it } from "vitest";
import { buildChart, STANDARD_CHART } from "./chart";
import { glAccountMap } from "./glAccounts";
import type { ManualVoucher } from "./ledgerBooks";
import {
  actionsOf, addLine, addTemplate, approvePlan, AUTO_SCREENS, backStep, blankForm, copyAsNew, copyLine, diffText, draftProblems, enterStep, ENTRY_KEYS, entryNotes, fillBalance, findPresets, fromVoucher,
  keyAct, MAX_LINES, newLine, nextSide, parseAmount, presetLines, PRESETS, readTemplates, reasonProblem, removeLine, sideOfKey, snapshotOf, submitProblems, summaryOf, swapSides, templateLines, templateOf,
  templateProblem, toPayload, totals, type EntryForm, type EntryLine,
} from "./voucherEntry";

const chart = buildChart(glAccountMap([]), [{ code: "84901", name: "우리 계정", grp: "판매비와관리비", is_active: true }]);
const ctx = { chart, today: "2027-03-10", startOn: "2026-12-01", closedThrough: "2027-01-31" };
const L = (s: "D" | "C", code: string, amount: number, over: Partial<EntryLine> = {}) => newLine(s, { code, amount, ...over });
const form = (lines: EntryLine[], over: Partial<EntryForm> = {}): EntryForm => ({ ...blankForm("2027-03-05", "co1", "장흥"), lines, ...over });
const voucher = (over: Partial<ManualVoucher> = {}): ManualVoucher => ({
  id: "v1", rev: 3, no: 7, d: "2027-02-20", company_id: "co1", branch: null, memo: "이자", total: 50000, status: "waiting", reason: null, created_by: "u1", created_by_name: "직원A", created_at: "2027-02-20T01:00:00Z", updated_at: "2027-02-20T01:00:00Z",
  decided_by_name: null, decided_at: null, closed: false, mine: true, lines: [{ k: "acc:951", s: "D", a: 50000, p: "은행가", m: "2월 이자" }, { k: "bank", s: "C", a: 50000 }], ...over,
});

describe("금액과 구분 읽기", () => {
  it("쉼표, 000, 만·천·억", () => {
    expect(parseAmount("")).toBe(0);
    expect(parseAmount(" 1,234,000원 ")).toBe(1234000);
    expect(parseAmount("1200+")).toBe(1200000);
    expect(parseAmount("12++")).toBe(12000000);
    expect(parseAmount("3만5천")).toBe(35000);
    expect(parseAmount("1억2000만")).toBe(120000000);
    expect(parseAmount("5천500")).toBe(5500);
    expect(parseAmount("35만+")).toBe(350000000);
  });
  it("읽지 못하는 글은 0 이 아니라 null", () => {
    for (const t of ["-500", "12.5", "abc", "1e5", "+", "만", "9999999999999"]) expect(parseAmount(t), t).toBeNull();
  });
  it("3·4, 차·대", () => {
    expect(["3", "d", "차", "ㅊ"].map(sideOfKey)).toEqual(["D", "D", "D", "D"]);
    expect(["4", "c", "대", "ㄷ"].map(sideOfKey)).toEqual(["C", "C", "C", "C"]);
    expect(sideOfKey("5")).toBeNull();
  });
});

describe("합계와 차액 채우기", () => {
  it("합계, 차액 말", () => {
    const t = totals([L("D", "951", 50000), L("C", "103", 20000)]);
    expect(t).toEqual({ dr: 50000, cr: 20000, diff: 30000, balanced: false });
    expect(diffText(t)).toBe("대변이 30,000원 모자라요");
    expect(diffText(totals([L("D", "951", 10), L("C", "103", 40)]))).toBe("차변이 30원 모자라요");
    expect(totals([newLine("D"), newLine("C")]).balanced).toBe(false);
    expect(diffText(totals([L("D", "951", 5), L("C", "103", 5)]))).toBe("차변과 대변이 같아요");
  });
  it("빈 줄을 차액으로 채운다", () => {
    const lines = fillBalance([L("D", "951", 50000), L("C", "103", 20000), L("C", "101", 0)], 2);
    expect(lines[2].amount).toBe(30000);
    expect(totals(lines).balanced).toBe(true);
  });
  it("구분이 반대면 바꿔서 채우고, 이미 적힌 금액은 다시 셈한다", () => {
    const flipped = fillBalance([L("D", "951", 50000), L("D", "103", 0)], 1);
    expect([flipped[1].s, flipped[1].amount]).toEqual(["C", 50000]);
    const again = fillBalance([L("D", "951", 50000), L("C", "103", 99)], 1);
    expect(again[1].amount).toBe(50000);
  });
  it("메울 것이 없으면 그대로", () => {
    const lines = [L("D", "951", 500), L("C", "103", 500), L("C", "101", 0)];
    expect(fillBalance(lines, 2)).toBe(lines);
    expect(fillBalance(lines, 9)).toBe(lines);
  });
  it("새 줄의 구분은 모자란 쪽", () => {
    expect(nextSide([L("D", "951", 500)])).toBe("C");
    expect(nextSide([L("C", "951", 500)])).toBe("D");
    expect(nextSide([])).toBe("D");
  });
});

describe("줄 고치기", () => {
  it("더하기는 적요를 물려받고 모자란 쪽으로", () => {
    const lines = addLine([L("D", "951", 500, { memo: "2월 이자" })]);
    expect(lines).toHaveLength(2);
    expect([lines[1].s, lines[1].memo, lines[1].code, lines[1].amount]).toEqual(["C", "2월 이자", "", 0]);
    expect(addLine([L("D", "1", 1), L("C", "2", 1)], 0).map((l) => l.code)).toEqual(["1", "", "2"]);
  });
  it("복사는 바로 아래에, 다른 id 로", () => {
    const src = [L("D", "951", 500, { hint: "도움말" }), L("C", "103", 500)], out = copyLine(src, 0);
    expect(out.map((l) => l.code)).toEqual(["951", "951", "103"]);
    expect(out[1].id).not.toBe(out[0].id);
    expect(out[1].hint).toBeUndefined();
  });
  it("지우기는 두 줄 아래로 줄지 않는다", () => {
    const two = [L("D", "951", 500), L("C", "103", 500)], out = removeLine(two, 0);
    expect(out).toHaveLength(2);
    expect([out[0].s, out[0].code, out[0].amount]).toEqual(["D", "", 0]);
    expect(removeLine([...two, L("C", "101", 1)], 1).map((l) => l.code)).toEqual(["951", "101"]);
  });
  it("줄 수 한도", () => {
    const many = Array.from({ length: MAX_LINES }, () => L("D", "951", 1));
    expect(addLine(many)).toBe(many);
    expect(copyLine(many, 0)).toBe(many);
  });
  it("차변과 대변 바꾸기", () => expect(swapSides([L("D", "1", 1), L("C", "2", 1)]).map((l) => l.s)).toEqual(["C", "D"]));
});

describe("Enter 로 끝까지", () => {
  it("칸을 차례로 지난다", () => {
    const lines = [L("D", "951", 0), L("C", "103", 0)];
    expect(enterStep(lines, 0, "s").to).toEqual({ row: 0, col: "code" });
    expect(enterStep(lines, 0, "code").to).toEqual({ row: 0, col: "partner" });
    expect(enterStep(lines, 0, "partner").to).toEqual({ row: 0, col: "memo" });
    expect(enterStep(lines, 0, "memo").to).toEqual({ row: 0, col: "amount" });
  });
  it("금액에서 Enter: 다음 줄 계정으로", () => {
    const lines = [L("D", "951", 50000), L("C", "103", 0)];
    expect(enterStep(lines, 0, "amount")).toEqual({ lines, to: { row: 1, col: "code" } });
  });
  it("마지막 줄의 빈 금액에서 Enter: 차액을 채우고 저장으로", () => {
    const step = enterStep([L("D", "951", 50000), L("C", "103", 0)], 1, "amount");
    expect(step.to).toBe("save");
    expect(step.lines[1].amount).toBe(50000);
  });
  it("안 맞으면 새 줄을 만든다", () => {
    const step = enterStep([L("D", "951", 50000), L("C", "103", 20000)], 1, "amount");
    expect(step.lines).toHaveLength(3);
    expect(step.to).toEqual({ row: 2, col: "code" });
    expect(step.lines[2].s).toBe("C");
  });
  it("키보드만으로 전표 한 장: 차변 두 줄, 대변 한 줄", () => {
    let lines = [newLine("D"), newLine("C")], at = { row: 0, col: "code" as const };
    const type = (code: string, amount: number) => {
      lines = lines.map((l, i) => (i === at.row ? { ...l, code, amount } : l));
      for (const col of ["code", "partner", "memo", "amount"] as const) { const s = enterStep(lines, at.row, col); lines = s.lines; if (s.to === "save") return "save"; at = s.to as typeof at; }
      return at;
    };
    lines[1] = { ...lines[1], s: "D" }; // 둘째 줄의 구분을 3 으로 바꿈
    type("951", 40000); type("831", 10000);
    expect(lines).toHaveLength(3);
    expect(lines[2].s).toBe("C");
    expect(type("103", 0)).toBe("save");
    expect(totals(lines)).toEqual({ dr: 50000, cr: 50000, diff: 0, balanced: true });
  });
  it("Shift+Enter 는 앞 칸, 첫 칸에서는 윗줄 금액", () => {
    expect(backStep(1, "amount")).toEqual({ row: 1, col: "memo" });
    expect(backStep(1, "s")).toEqual({ row: 0, col: "amount" });
    expect(backStep(0, "s")).toEqual({ row: 0, col: "s" });
  });
  it("단축키", () => {
    expect(keyAct({ key: "d", ctrlKey: true })).toBe("copy");
    expect(keyAct({ key: "ㅇ", ctrlKey: true })).toBe("copy");
    expect(keyAct({ key: "Backspace", ctrlKey: true })).toBe("remove");
    expect(keyAct({ key: "i", metaKey: true })).toBe("insert");
    expect(keyAct({ key: "F8" })).toBe("fill");
    expect(keyAct({ key: "S", ctrlKey: true })).toBe("draft");
    expect(keyAct({ key: "Enter", ctrlKey: true })).toBe("submit");
    expect(keyAct({ key: "Enter", metaKey: true, shiftKey: true })).toBe("approve");
    expect(keyAct({ key: "ArrowDown" })).toBe("down");
    expect(keyAct({ key: "F8", altKey: true })).toBeNull();
    for (const key of ["Enter", "s", "d", "Backspace"]) expect(keyAct({ key }), key).toBeNull();
    // 브라우저가 페이지에 넘겨 주지 않는 키를 안내에 넣지 않는다
    for (const k of ENTRY_KEYS) expect(k.keys).not.toMatch(/\bF(1|3|5|6|7|11|12)\b|Ctrl\+(W|T|N|R|P|F|L)\b/);
  });
});

describe("저장을 막는 문제", () => {
  const good = () => form([L("D", "951", 50000), L("C", "103", 50000)]);
  it("맞는 전표는 문제가 없다", () => {
    expect(draftProblems(good(), ctx)).toEqual([]);
    expect(submitProblems(good(), ctx)).toEqual([]);
  });
  it("날짜: 없음, 없는 날, 시작 전, 마감", () => {
    expect(draftProblems(form(good().lines, { d: "" }), ctx)[0].text).toBe("날짜를 적어 주세요");
    expect(draftProblems(form(good().lines, { d: "2027-02-30" }), ctx)[0].col).toBe("d");
    expect(draftProblems(form(good().lines, { d: "2026-11-30" }), ctx)[0].text).toContain("2026년 12월 1일부터");
    expect(draftProblems(form(good().lines, { d: "2027-01-31" }), ctx)[0].text).toContain("2027년 1월 31일까지 마감");
    expect(draftProblems(form(good().lines, { d: "2027-02-01" }), ctx)).toEqual([]);
    expect(draftProblems(form(good().lines, { d: "2020-01-01" }), { chart, today: "2027-03-10" })).toEqual([]);
  });
  it("사업자, 빈 전표, 표에 없는 계정", () => {
    expect(draftProblems(form(good().lines, { company_id: "" }), ctx)[0].col).toBe("company");
    expect(draftProblems(form([newLine("D"), newLine("C")]), ctx)[0].text).toBe("줄을 하나 이상 적어 주세요");
    expect(draftProblems(form([L("D", "777", 1), L("C", "103", 1)]), ctx)[0]).toMatchObject({ line: 0, col: "code" });
    expect(draftProblems(form([L("D", "84901", 1), L("C", "103", 1)]), ctx)).toEqual([]);
  });
  it("쓰는 중은 안 맞아도 되고, 올릴 때는 맞아야 한다", () => {
    const f = form([L("D", "951", 50000), L("C", "103", 20000)]);
    expect(draftProblems(f, ctx)).toEqual([]);
    expect(submitProblems(f, ctx).map((p) => p.text)).toEqual(["대변이 30,000원 모자라요"]);
  });
  it("계정이나 금액이 빠진 줄, 한쪽뿐인 전표", () => {
    expect(submitProblems(form([L("D", "", 500), L("C", "103", 500)]), ctx)[0]).toMatchObject({ line: 0, col: "code" });
    expect(submitProblems(form([L("D", "951", 0, { memo: "메모만" }), L("C", "103", 500)]), ctx).map((p) => p.col)).toContain("amount");
    expect(submitProblems(form([L("D", "951", 500), newLine("C")]), ctx).map((p) => p.text)).toContain("차변과 대변에 한 줄씩은 있어야 해요");
    expect(submitProblems(form([L("D", "951", 500), L("D", "831", 500)]), ctx).map((p) => p.text)).toContain("대변 줄이 없어요");
  });
  it("통째로 빈 줄은 문제로 치지 않는다", () => expect(submitProblems(form([...good().lines, newLine("D"), newLine("C")]), ctx)).toEqual([]));
  it("알림: 앞날, 전산이 저절로 쓰는 계정", () => {
    expect(entryNotes(good(), ctx)).toEqual([]);
    expect(entryNotes(form(good().lines, { d: "2027-04-01" }), ctx)[0]).toContain("오늘보다 뒤");
    const notes = entryNotes(form([L("D", "108", 500), L("C", "401", 500)]), ctx);
    expect(notes).toHaveLength(2);
    expect(notes.join()).toContain("두 번 잡혀요");
    expect(entryNotes(form([L("D", "802", 500), L("C", "146", 500)]), ctx)).toHaveLength(2);
  });
});

describe("주고받기", () => {
  it("저장 모양: acc: 열쇠, 빈 줄 빼기, 빈 글은 null", () => {
    const f = form([L("D", "951", 50000, { partner: " 은행가 ", memo: "" }), newLine("C"), L("C", "103", 50000)], { memo: "  2월  이자 " });
    expect(toPayload(f, "draft")).toEqual({ d: "2027-03-05", company_id: "co1", branch: "장흥", memo: "2월 이자", submit: false, lines: [{ k: "acc:951", s: "D", a: 50000, p: "은행가", m: null }, { k: "acc:103", s: "C", a: 50000, p: null, m: null }] });
    expect(toPayload(f, "submit")).toMatchObject({ submit: true });
    expect(toPayload(f, "submit")).not.toHaveProperty("approve");
    expect(toPayload(f, "approve")).toMatchObject({ submit: true, approve: true });
    expect(toPayload({ ...f, id: "v1", rev: 4, branch: "" }, "draft", "k1")).toMatchObject({ id: "v1", rev: 4, branch: null });
    expect(toPayload({ ...f, id: "v1", rev: 4 }, "draft", "k1")).not.toHaveProperty("client_key");
    expect(toPayload(f, "submit", "k1")).toMatchObject({ client_key: "k1" });
  });
  it("저장된 전표 열기: 전산 열쇠도 번호로", () => {
    const f = fromVoucher(voucher(), chart);
    expect(f).toMatchObject({ id: "v1", rev: 3, d: "2027-02-20", branch: "", memo: "이자" });
    expect(f.lines.map((l) => [l.s, l.code, l.amount, l.partner, l.memo])).toEqual([["D", "951", 50000, "은행가", "2월 이자"], ["C", "103", 50000, "", ""]]);
    expect(fromVoucher(voucher({ lines: [] }), chart).lines).toHaveLength(2);
  });
  it("복사해서 새로", () => expect(copyAsNew(voucher(), chart, "2027-03-10")).toMatchObject({ id: null, rev: null, d: "2027-03-10" }));
  it("열었다 그대로면 바뀐 것이 없다", () => {
    const f = fromVoucher(voucher(), chart);
    expect(snapshotOf({ ...f, lines: [...f.lines, newLine("D")] })).toBe(snapshotOf(f));
    expect(snapshotOf({ ...f, memo: "x" })).not.toBe(snapshotOf(f));
  });
  it("요약", () => {
    expect(summaryOf(voucher().lines, chart)).toBe("이자비용 / 보통예금");
    expect(summaryOf([...voucher().lines, { k: "acc:101", s: "C", a: 1 }], chart)).toBe("이자비용 / 보통예금 외 1");
    expect(summaryOf([], chart)).toBe("- / -");
  });
});

describe("목록과 승인", () => {
  const clerk = { write: true, approve: false }, admin = { write: true, approve: true };
  it("쓰는 중·돌려보냄·기다림은 고칠 수 있다", () => {
    for (const status of ["draft", "rejected", "waiting"] as const) expect(actionsOf({ status, closed: false, mine: true }, clerk)).toMatchObject({ edit: true, remove: true, approve: false, why: null });
    expect(actionsOf({ status: "draft", closed: false, mine: false }, clerk).remove).toBe(false);
    expect(actionsOf({ status: "draft", closed: false, mine: false }, admin).remove).toBe(true);
  });
  it("승인한 것은 풀어야 고친다", () => {
    expect(actionsOf({ status: "approved", closed: false, mine: true }, clerk)).toMatchObject({ edit: false, remove: false, reopen: false, copy: true });
    expect(actionsOf({ status: "approved", closed: false, mine: true }, clerk).why).toContain("관리자");
    expect(actionsOf({ status: "approved", closed: false, mine: false }, admin)).toMatchObject({ edit: false, reopen: true });
    expect(actionsOf({ status: "waiting", closed: false, mine: false }, admin)).toMatchObject({ approve: true, reject: true });
  });
  it("마감한 달은 아무것도 못 바꾼다", () => {
    expect(actionsOf({ status: "approved", closed: true, mine: true }, admin)).toMatchObject({ edit: false, remove: false, reopen: false, approve: false, copy: true });
    expect(actionsOf({ status: "waiting", closed: true, mine: true }, admin).why).toContain("마감");
  });
  it("볼 수만 있는 사람", () => expect(actionsOf({ status: "draft", closed: false, mine: false }, { write: false, approve: false })).toMatchObject({ edit: false, copy: false, why: "전표 입력 권한이 없어요" }));
  it("돌려보내는 까닭", () => {
    expect(reasonProblem(" ")).toBeTruthy();
    expect(reasonProblem("가")).toBeTruthy();
    expect(reasonProblem("계정이 달라요")).toBeNull();
    expect(reasonProblem("가".repeat(201))).toBeTruthy();
  });
  it("한꺼번에 승인: 되는 것만", () => {
    const rows = [voucher(), voucher({ id: "v2", closed: true }), voucher({ id: "v3", status: "draft" }), voucher({ id: "v4", lines: [{ k: "acc:951", s: "D", a: 5 }] }), voucher({ id: "v5" })];
    const plan = approvePlan(rows, new Set(["v1", "v2", "v3", "v4"]));
    expect(plan.ok.map((v) => v.id)).toEqual(["v1"]);
    expect(plan.skip.map((s) => [s.v.id, s.why])).toEqual([["v2", "마감한 달"], ["v3", "승인을 기다리는 전표가 아님"], ["v4", "차변과 대변이 다름"]]);
    expect(plan.total).toBe(50000);
  });
});

describe("무엇을 적나요", () => {
  const standard = new Set(STANDARD_CHART.map((a) => a.code));
  it("틀의 계정은 모두 계정과목표에 있다", () => {
    for (const p of PRESETS) for (const l of p.lines) if (l.code) expect(standard.has(l.code), `${p.id} ${l.code}`).toBe(true);
    // 도움말에 적은 번호도
    for (const p of PRESETS) for (const l of p.lines) for (const m of l.hint.matchAll(/\b(\d{3})\b/g)) expect(standard.has(m[1]), `${p.id} 도움말 ${m[1]}`).toBe(true);
  });
  it("틀마다 차변과 대변이 있고 이름이 겹치지 않는다", () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    for (const p of PRESETS) { expect(p.lines.some((l) => l.s === "D") && p.lines.some((l) => l.s === "C"), p.id).toBe(true); expect(p.say.length, p.id).toBeGreaterThan(10); }
  });
  it("세무사가 정할 것은 그렇게 적혀 있다", () => {
    for (const id of ["bad_debt", "retire", "vat_close", "corp_tax", "asset_sale", "capital", "owner_out", "owner_in", "prepaid"]) expect(PRESETS.find((p) => p.id === id)?.ask, id).toMatch(/세무사|노무사/);
  });
  it("통장에서 정리하면 저절로 적히는 것은 그 화면을 먼저 알린다", () => expect(PRESETS.find((p) => p.id === "interest_out")?.instead).toContain("통장·자금"));
  it("줄이 채워진다: 계정과 도움말, 금액은 비움", () => {
    const lines = presetLines(PRESETS.find((p) => p.id === "accrued")!);
    expect(lines.map((l) => [l.s, l.code, l.amount])).toEqual([["D", "", 0], ["C", "262", 0]]);
    expect(lines[0].hint).toContain("쓴 비용");
    // 한 줄에 금액을 적고 다음 줄에서 Enter 하면 채워진다
    const step = enterStep([{ ...lines[0], code: "816", amount: 88000 }, lines[1]], 1, "amount");
    expect(step.lines[1].amount).toBe(88000);
  });
  it("찾기: 직원이 하는 말로", () => {
    expect(findPresets("")).toHaveLength(PRESETS.length);
    expect(findPresets("이자").map((p) => p.id)).toEqual(expect.arrayContaining(["interest_out", "accrued_income"]));
    expect(findPresets("차 팔았").map((p) => p.id)).toEqual(["asset_sale"]);
    expect(findPresets("가지급금")[0].id).toBe("owner_out");
    expect(findPresets("미지급비용")[0].id).toBe("accrued");
    expect(findPresets("없는말")).toEqual([]);
  });
  it("여기 적지 않는 거래는 갈 화면이 있다", () => { for (const a of AUTO_SCREENS) expect(a.to).toMatch(/^\/[a-z-]+/); });
});

describe("자주 쓰는 틀", () => {
  const f = form([L("D", "951", 50000, { partner: "은행가" }), L("C", "103", 50000), newLine("D")], { memo: "이자" });
  it("틀로 두기: 금액을 빼거나 남기거나", () => {
    expect(templateOf(" 이자 ", f, false)).toEqual({ name: "이자", memo: "이자", lines: [{ s: "D", code: "951", partner: "은행가", memo: "", amount: 0 }, { s: "C", code: "103", partner: "", memo: "", amount: 0 }] });
    expect(templateOf("이자", f, true).lines[0].amount).toBe(50000);
    expect(templateProblem("", f)).toBeTruthy();
    expect(templateProblem("이자", form([newLine("D"), newLine("C")]))).toBeTruthy();
    expect(templateProblem("이자", f)).toBeNull();
  });
  it("같은 이름은 바꿔 넣는다", () => {
    const a = templateOf("이자", f, false), b = templateOf("이자", f, true), c = templateOf("월세", f, false);
    expect(addTemplate(addTemplate([a], c), b).map((t) => [t.name, t.lines[0].amount])).toEqual([["이자", 50000], ["월세", 0]]);
  });
  it("저장해 둔 글 읽기: 깨진 것은 버린다", () => {
    const ok = templateOf("이자", f, true);
    expect(readTemplates(JSON.stringify([ok]))).toEqual([ok]);
    expect(readTemplates(null)).toEqual([]);
    expect(readTemplates("{")).toEqual([]);
    expect(readTemplates(JSON.stringify({ name: "x" }))).toEqual([]);
    expect(readTemplates(JSON.stringify([null, { name: "", lines: [] }, { name: "x", lines: [{ s: "Q", code: "1" }] }, { name: "y", lines: [{ s: "D", code: "abc" }] }, { name: "z", lines: [{ s: "D", code: "951", amount: -5 }] }]))).toEqual([{ name: "z", memo: "", lines: [{ s: "D", code: "951", partner: "", memo: "", amount: 0 }] }]);
  });
  it("틀에서 줄 만들기", () => {
    expect(templateLines(templateOf("이자", f, true)).map((l) => [l.s, l.code, l.amount])).toEqual([["D", "951", 50000], ["C", "103", 50000]]);
    expect(templateLines({ name: "x", memo: "", lines: [{ s: "D", code: "951", partner: "", memo: "", amount: 5 }] })).toHaveLength(2);
  });
});
