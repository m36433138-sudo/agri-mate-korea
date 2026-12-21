// @vitest-environment node
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";

/** 통장·자금 SQL(0107 + 0110 + 0111)을 메모리 Postgres 에서 돌린다. PGlite 를 깔지 않은 곳에서는 건너뛴다 (방법은 scripts/test-bank-sql.mjs 위쪽) */
const dir = process.env.PGLITE_DIR ?? "/tmp/pglite";

describe.skipIf(!existsSync(`${dir}/node_modules/@electric-sql/pglite`))("통장·자금 SQL", () => {
  it("중복·마감·병합·가리기·이체·권한 규칙이 DB에서 지켜진다", async () => {
    const { result } = await import("../../scripts/test-bank-sql.mjs");
    expect(result.failed).toEqual([]);
    expect(result.pass).toBeGreaterThan(80);
  }, 60_000);
});
