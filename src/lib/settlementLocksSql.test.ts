// @vitest-environment node
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";

/** 얀마 정산서·조기결제·세금계산서 연결 지키기 SQL(0120)을 메모리 Postgres 에서 돌린다. PGlite 를 깔지 않은 곳에서는 건너뛴다 (방법은 scripts/test-bank-sql.mjs 위쪽) */
const dir = process.env.PGLITE_DIR ?? "/tmp/pglite";

describe.skipIf(!existsSync(`${dir}/node_modules/@electric-sql/pglite`))("정산서·어음·계산서 연결 지키기 SQL", () => {
  it("원본만 붙이기·덮어쓰기 막기·대수·매입 합계·조기결제 한 벌·이은 기록 거래처가 지켜진다", async () => {
    const { result } = await import("../../scripts/test-settlement-locks-sql.mjs");
    expect(result.failed).toEqual([]);
    expect(result.pass).toBeGreaterThan(40);
  }, 60_000);
});
