// @vitest-environment node
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";

/** 지식베이스 책 SQL(0119)을 메모리 Postgres 에서 돌린다. PGlite·pgvector 를 깔지 않은 곳에서는 건너뛴다 (방법은 scripts/test-knowledge-sql.mjs 위쪽) */
const dir = process.env.PGLITE_DIR ?? "/tmp/pglite";

describe.skipIf(!existsSync(`${dir}/node_modules/@electric-sql/pglite-pgvector`))("지식베이스 책 SQL", () => {
  it("권한·찾기·AI 읽기 순서·원래 파일 가리기가 DB에서 지켜진다", async () => {
    const { result } = await import("../../scripts/test-knowledge-sql.mjs");
    expect(result.failed).toEqual([]);
    expect(result.pass).toBeGreaterThan(24);
  }, 60_000);
});
