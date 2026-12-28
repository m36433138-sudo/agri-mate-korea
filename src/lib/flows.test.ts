import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { ALL_PERMISSIONS } from "./permissions";
import { guideOf } from "./workGuide";
import { canUndo, doneBy, dueText, FLOWS, withBack, type FlowRun, type FlowStepRow } from "./flows";

const app = readFileSync("src/App.tsx", "utf8");
const parts = readFileSync("src/components/flow/parts/index.ts", "utf8");
/** 업무마다 마지막 마이그레이션의 _flow_facts_<업무> 본문 */
const facts = (key: string) => {
  const sql = readdirSync("drizzle/migrations").filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(`drizzle/migrations/${f}`, "utf8")).filter((t) => t.includes(`FUNCTION public._flow_facts_${key}(`)).at(-1) ?? "";
  return sql.slice(sql.lastIndexOf(`FUNCTION public._flow_facts_${key}(`)).split("END $$;")[0];
};

describe("순서대로 하기: 글과 DB가 같은 단계를 말한다", () => {
  it("업무와 단계 이름표가 겹치지 않는다", () => {
    expect(new Set(FLOWS.map((f) => f.key)).size).toBe(FLOWS.length);
    for (const f of FLOWS) expect(new Set(f.steps.map((s) => s.key)).size, f.key).toBe(f.steps.length);
  });

  for (const f of FLOWS) it(`${f.title}: 단계 순서·종류가 SQL과 같고, 가는 주소와 권한이 진짜 있다`, () => {
    const inSql = [...facts(f.key).matchAll(/'key',\s*'([a-z0-9_]+)',\s*'kind',\s*'([a-z]+)'/g)].map((m) => `${m[1]}:${m[2]}`);
    expect(inSql).toEqual(f.steps.map((s) => `${s.key}:${s.kind}`));
    const keys = new Set(ALL_PERMISSIONS.map((p) => p.key as string));
    for (const k of f.need) expect(keys, k).toContain(k);
    if (f.guide) expect(guideOf(f.guide), f.guide).toBeTruthy();
    for (const s of f.steps) {
      if (s.go) expect(app.includes(`path="${s.go.url.split("?")[0]}"`), s.go.url).toBe(true);
      if (s.kind === "auto") expect(s.go, `${f.key}.${s.key} 정리하러 갈 곳`).toBeTruthy();
      if (s.kind === "action" && !s.go) expect(parts.includes(`${f.key}:`), `${f.key} 저장 창`).toBe(true);
      expect(s.title.length, s.title).toBeLessThanOrEqual(14);
      expect(s.ready({}).length, s.key).toBeGreaterThan(3); // 자료가 비어도 말이 된다
      expect(s.undo.length).toBeGreaterThan(5);
    }
  });
});

describe("순서 화면 규칙", () => {
  const row = (o: Partial<FlowStepRow>): FlowStepRow => ({ key: "a", kind: "confirm", state: "done", hash: "", facts: {}, blocked: [], warn: [], mark: null, ...o });
  const mark = { mark: "confirm" as const, by: "직원가", at: "2027-01-03T16:00:00Z", note: null, done_on: null };

  it("누가 언제 끝냈는지 (한국 날짜로)", () => {
    expect(doneBy(row({ mark }))).toBe("직원가 · 1월 4일");
    expect(doneBy(row({ mark: { ...mark, mark: "skip" } }))).toBe("건너뜀 · 1월 4일");
    expect(doneBy(row({ mark: { ...mark, done_on: "2027-01-02" } }))).toBe("직원가 · 1월 2일");
    expect(doneBy(row({ kind: "auto" }))).toBe("저절로 끝");
  });
  it("확인 풀기는 뒤에 끝낸 것이 없을 때만", () => {
    const run = (steps: FlowStepRow[], can = true) => ({ can, steps }) as FlowRun;
    const a = row({ mark }), b = row({ key: "b", mark }), auto = row({ key: "c", kind: "auto" }), saved = row({ key: "d", kind: "action" });
    expect(canUndo(run([a, b]), a)).toBe(false);
    expect(canUndo(run([a, b]), b)).toBe(true);
    expect(canUndo(run([a, auto]), a)).toBe(true);
    expect(canUndo(run([a, saved]), a)).toBe(false);
    expect(canUndo(run([a], false), a)).toBe(false);
  });
  it("돌아올 곳과 남은 날", () => {
    expect(withBack("/accounting?tab=export", { id: "x", title: "12월 마감" })).toBe("/accounting?tab=export&back=x&backTitle=12%EC%9B%94+%EB%A7%88%EA%B0%90");
    expect(dueText("2027-01-10", "2027-01-10")).toBe("오늘까지");
    expect(dueText("2027-01-10", "2027-01-07")).toBe("3일 남음");
    expect(dueText("2027-01-10", "2027-01-12")).toBe("2일 지남");
    expect(dueText(null, "2027-01-12")).toBeNull();
  });
});
