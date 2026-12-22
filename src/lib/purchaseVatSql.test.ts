// @vitest-environment node
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";

/** 매입 부가세 구분 고치기·홈택스 매입 업체 맞추기 SQL(0118)을 메모리 Postgres 에서 돌린다. PGlite 를 깔지 않은 곳에서는 건너뛴다 (방법은 scripts/test-bank-sql.mjs 위쪽) */
const dir = process.env.PGLITE_DIR ?? "/tmp/pglite";

describe.skipIf(!existsSync(`${dir}/node_modules/@electric-sql/pglite`))("매입 부가세·업체 맞추기 SQL", () => {
  it("합계·지출·입고 대기·재고 매입가가 같이 바뀌고, 업체관리 번호 채우기·등록·계산서 잇기가 지켜진다", async () => {
    const { result } = await import("../../scripts/test-purchase-vat-sql.mjs");
    expect(result.failed).toEqual([]);
    expect(result.pass).toBeGreaterThan(30);
  }, 60_000);
});
