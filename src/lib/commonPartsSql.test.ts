// 자주 나가는 부품 (0162): 부품책의 번호 가운데 거래 원장에서 나간 것을 센다
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GUEST, hasFullDb, openFullDb, STAFF, uid, type FullDb } from "@/test/fullDb";
import type { CommonParts } from "./commonParts";

const [D1, D2, C1, C2] = [901, 902, 911, 912].map(uid);
describe.skipIf(!hasFullDb)("common_parts", () => {
  let db: FullDb;
  beforeAll(async () => {
    db = await openFullDb();
    await db.exec(`INSERT INTO public.diagrams (id, title, model_name, image_path, kind, sort_order) VALUES ('${D1}', 'Fig.1. 가', 'ZZ8', 'a', 'diagram', 1), ('${D2}', 'Fig.2. 나', 'ZZ8 / ZZ9', 'b', 'diagram', 2);
      INSERT INTO public.diagram_hotspots (diagram_id, part_code, part_name, x, y, w, h) VALUES ('${D1}', '1X9100-20010', '책이름', 1, 1, 1, 1), ('${D2}', '1X9100-20010', '책이름', 1, 1, 1, 1), ('${D2}', '1X9100-30011', '바뀐것', 1, 1, 1, 1), ('${D2}', '24104-063044', '베어링', 1, 1, 1, 1), ('${D2}', '1X9100-40000', '소모품', 1, 1, 1, 1), ('${D2}', '1X9100-50000', '안나감', 1, 1, 1, 1);
      INSERT INTO public.customers (id, name, phone, address) VALUES ('${C1}', '고객가', '', ''), ('${C2}', '고객나', '', '');
      INSERT INTO public.part_code_links (old_code, new_code, kind) VALUES ('1X9100-30010', '1X9100-30011', '설계변경'), ('24104-062044', '24104-063044', '설계변경');
      INSERT INTO public.service_notes (source_key, book, page_label, page_no, kind, title, body, places, part_codes, models, sort) VALUES ('t1', 'zz', '1', 1, '점검', '가는 때 시험', '글', '{}', '{1X9100-40000}', '{ZZ9}', 1);`);
    const line = (n: number, c: string, day: string, code: string, book = "new") => `('${c}', 'mj', 'k${n}', '${day}', 'sale', ${book === "app" ? `'${code}', null` : `'000123', '${code}'`}, '장부이름', 1, 100, 100, '${book}')`;
    await db.exec(`INSERT INTO public.ledger_entries (customer_id, source, source_key, entry_date, kind, item_code, spec, item_name, quantity, unit_price, total_amount, book) VALUES
      ${[line(1, C1, "2026-01-02", "1X9100-20010"), line(2, C1, "2026-01-02", "1X9100-20010"), line(3, C2, "2026-02-02", "1X9100-20010-YNK"), line(4, C2, "2026-12-25", "1X9100-20010", "app"),
        line(5, C1, "2026-03-01", "1X9100-30010"), line(6, C2, "2026-03-01", "1X9100-30010"), line(7, C1, "2026-04-01", "24104-062044"), line(8, C2, "2026-04-01", "24104-062044"), line(9, C1, "2026-04-02", "1X9100-50000")].join(",")};`);
  }, 300_000);
  afterAll(() => db?.close());
  const ask = async (who: string, models = "{ZZ8,ZZ8 / ZZ9}") => (await db.as(who, "SELECT public.common_parts($1::text[]) AS r", [models]))[0].r as CommonParts;

  it("하루에 한 손님은 한 번으로 세고, 호환 번호와 설계 변경 앞 번호까지 합친다", async () => {
    const { rows, since } = await ask(STAFF);
    expect(since).toBe("2026-01-02");
    expect(rows.map((r) => [r.code, r.n])).toEqual([["1X9100-20010", 3], ["1X9100-30011", 2], ["1X9100-40000", 0]]);
    expect(rows[0]).toMatchObject({ name: "장부이름", book_name: "책이름", diagram_id: D1, sheets: 2, last_on: "2026-12-25", forms: [{ code: "1X9100-20010", n: 2 }, { code: "1X9100-20010-YNK", n: 1 }] });
    expect(rows[2]).toMatchObject({ note: "가는 때 시험", name: "소모품" });
  });
  it("손님 계정은 아무것도 못 본다", async () => {
    expect((await ask(GUEST)).rows).toEqual([]);
  });
});
