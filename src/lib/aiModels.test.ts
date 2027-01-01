import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { AI_FEATURES, AI_LEVELS, levelOf, lowerOf, modelName, usageCostUsd } from "./aiModels";
import { featurePlans, type AiUsageRow } from "./aiUsage";

const u = (input: number, output: number, read = 0, write = 0) => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write });

describe("기능마다 쓰는 AI", () => {
  it("돈·장부 서류와 스스로 찾아 엮는 물어보기는 최고 AI, 대조해 걸러지는 읽기는 꼼꼼 AI, 쪽 수가 많은 책은 기본 AI", () => {
    for (const f of ["read-receipt", "read-yanmar-settlement", "parse-billing-pdf", "read-machine-plate", "chat"]) expect(levelOf(f)).toBe("best");
    for (const f of ["help-chat", "read-part-label"]) expect(levelOf(f)).toBe("careful");
    expect(levelOf("ingest-document")).toBe("basic");
    expect(levelOf("없는-기능")).toBe("basic");
    expect(AI_FEATURES["read-receipt"].recheck).toBe("top");
    // 가장 비싼 AI를 늘 쓰는 기능은 한 사람 하루 횟수를 따로 건다
    for (const f of ["chat-best", "find-part-by-photo"]) expect(levelOf(f)).toBe("top");
    expect(Object.values(AI_FEATURES).filter((f) => f.level === "top" && !f.personDaily)).toEqual([]);
    expect(lowerOf("top")).toBe("best");
    expect(lowerOf("basic")).toBeNull();
  });

  it("서버 함수가 부르는 기능 이름은 모두 표에 있다", () => {
    const dir = join(process.cwd(), "supabase/functions");
    const used = new Set<string>();
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (!d.isDirectory() || d.name.startsWith("_")) continue;
      const src = readFileSync(join(dir, d.name, "index.ts"), "utf8");
      for (const m of src.matchAll(/(?:runAi|startAi)\([^,]+,\s*"([a-z-]+)"/g)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(8);
    expect([...used].filter((f) => !AI_FEATURES[f])).toEqual([]);
  });
});

describe("요금", () => {
  it("모델마다 다른 요금으로 계산한다", () => {
    expect(usageCostUsd(AI_LEVELS.basic.model, u(1_000, 1_000))).toBeCloseTo(0.0006, 8);
    expect(usageCostUsd(AI_LEVELS.careful.model, u(1_000, 1_000))).toBeCloseTo(0.012, 8);
    expect(usageCostUsd(AI_LEVELS.best.model, u(1_000, 1_000))).toBeCloseTo(0.024, 8);
    expect(usageCostUsd(AI_LEVELS.top.model, u(1_000, 1_000))).toBeCloseTo(0.048, 8);
  });
  it("기본 AI는 10만 토큰을 넘으면 비싼 요금표", () => {
    expect(usageCostUsd(AI_LEVELS.basic.model, u(100_000, 0))).toBeCloseTo(0.01, 8);
    expect(usageCostUsd(AI_LEVELS.basic.model, u(100_001, 0))).toBeCloseTo(0.0500005, 8);
    // 2026-12-10에 실제로 적힌 값: 캐시에 12.45만 토큰을 쓰고 읽은 질문
    expect(usageCostUsd(AI_LEVELS.basic.model, u(10, 326, 0, 124_521))).toBeCloseTo(0.078646, 5);
    expect(usageCostUsd(AI_LEVELS.basic.model, u(340, 272, 124_521, 0))).toBeCloseTo(0.007076, 5);
  });
  it("1시간 보관 캐시는 두 배로 센다", () => {
    const m = AI_LEVELS.careful.model;
    expect(usageCostUsd(m, u(0, 0, 0, 1_000))).toBeCloseTo(0.0025, 8);
    expect(usageCostUsd(m, { ...u(0, 0, 0, 1_000), cache_creation: { ephemeral_1h_input_tokens: 600 } })).toBeCloseTo(0.0034, 8);
  });
  it("모르는 모델은 가장 비싼 요금으로 센다", () => {
    expect(usageCostUsd("claude-모름", u(1_000, 0))).toBeCloseTo(0.008, 8);
  });
  it("이름은 사람이 읽게", () => {
    expect(modelName(AI_LEVELS.careful.model)).toMatch(/^[A-Z][a-z]+ \d+\.\d+$/);
    expect(modelName(`${AI_LEVELS.careful.model}+${AI_LEVELS.best.model}`)).toContain(" + ");
    expect(modelName(null)).toBe("");
  });
});

describe("featurePlans", () => {
  const row = (p: Partial<AiUsageRow>): AiUsageRow => ({
    id: "1", created_at: "", day: "2026-12-23", user_id: null, user_name: null, feature: "read-receipt", status: "ok",
    model: AI_LEVELS.best.model, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0.02, error: null, ...p,
  });
  it("지금 정해 둔 AI로 쓴 기록만 평균을 낸다 (예전 AI·실패는 뺀다)", () => {
    const g = featurePlans([
      row({}), row({ cost_usd: "0.06", model: `${AI_LEVELS.best.model}+${AI_LEVELS.top.model}` }),
      row({ cost_usd: 0.0008, model: AI_LEVELS.basic.model }), row({ status: "error", cost_usd: 9 }),
    ], 1000);
    expect(g.map((x) => x.level)).toEqual(["top", "best", "careful", "basic"]);
    const r = g[1].items.find((f) => f.key === "read-receipt")!;
    expect(r.calls).toBe(2);
    expect(r.avgKrw).toBeCloseTo(40);
    expect(g[1].items.find((f) => f.key === "parse-billing-pdf")!.avgKrw).toBeNull();
    expect(g.flatMap((x) => x.items).some((f) => f.unused)).toBe(false);
  });
});
