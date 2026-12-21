// @vitest-environment node
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";

/** 현금 출납부 SQL(0114)을 메모리 Postgres 에서 돌린다. PGlite 를 깔지 않은 곳에서는 건너뛴다 (방법은 scripts/test-bank-sql.mjs 위쪽) */
const dir = process.env.PGLITE_DIR ?? "/tmp/pglite";

describe.skipIf(!existsSync(`${dir}/node_modules/@electric-sql/pglite`))("현금 출납부 SQL", () => {
  it("1회 이관·월마감·기초 잔액·권한 규칙이 DB에서 지켜진다", async () => {
    const { result } = await import("../../scripts/test-cash-book-sql.mjs");
    expect(result.failed).toEqual([]);
    expect(result.pass).toBeGreaterThan(45);
  }, 60_000);
});
