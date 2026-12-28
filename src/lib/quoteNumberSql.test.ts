// @vitest-environment node
/** 0161 견적번호: 한국 날짜 + 그날 가장 큰 번호 다음. 앞 견적을 지워도 이미 있는 번호가 다시 나오지 않는다. */
import { expect, it } from "vitest";
import { CLERK, hasFullDb, openFullDb } from "@/test/fullDb";
import { todayKst } from "@/lib/kstDate";

it.skipIf(!hasFullDb)("앞 견적을 지워도 번호가 겹치지 않는다", async () => {
  const db = await openFullDb();
  const next = async () => (await db.as(CLERK, "SELECT public.next_quote_number() n"))[0].n as string;
  const day = todayKst().slice(2).replace(/-/g, "");
  const add = (no: string) => db.exec(`INSERT INTO quotes (quote_number, quote_date) VALUES ('${no}', '2026-01-05')`);
  expect(await next()).toBe(`${day}-001`);
  await add(`${day}-001`); await add(`${day}-002`);
  await db.exec(`DELETE FROM quotes WHERE quote_number = '${day}-001'`);
  expect(await next()).toBe(`${day}-003`);
  await add(`${day}-직접`); // 손으로 적은 번호는 세지 않는다
  expect(await next()).toBe(`${day}-003`);
  await add(`${day}-999`);
  expect(await next()).toBe(`${day}-1000`);
  await db.close?.();
});
