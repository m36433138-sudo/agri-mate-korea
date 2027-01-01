import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import type { VatDetail, VatReady } from "@/lib/vatPrep";
import { boxOf, boxTrades, buildForm, cardSheet, noDeductSheet, sumMatches, taxSum, type InvRow } from "@/lib/vatForm";

const [A, B] = [uid(21), uid(22)];
const [TAXED, ZERO] = [uid(101), uid(102)];
const K = "2026h2";

/** 신고서 서식의 숫자가 부가세 준비(vat_ready · vat_detail, 0144)와 늘 같은지: 진짜 함수가 내놓은 값으로 서식을 만들어 맞춰 본다 */
describe.skipIf(!hasFullDb)("부가세 서식 = 부가세 준비 (0144)", () => {
  let db: FullDb;
  const slip = async (customer: string, lines: Row[], on = "2026-08-10") => (await db.as(ADMIN, "SELECT post_ledger_slip($1) id", [JSON.stringify({ customer_id: customer, entry_date: on, branch: "장흥", lines })]))[0].id as string;
  const invoice = async (v: Row) => (await db.q(`INSERT INTO tax_invoices (company_id, direction, tax_type, write_date, counterparty_name, counterparty_biz_no, counterparty_id_type, customer_id, supply_amount, vat_amount, total_amount, nts_confirm_num) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10::bigint,$9::bigint+$10::bigint,$11) RETURNING id`,
    [v.co ?? A, v.dir ?? "purchase", v.tax ?? "과세", v.on ?? "2026-09-10", v.name ?? "거래처", v.no ?? null, v.no ? "biz_no" : "other", v.customer ?? null, v.supply, v.vat ?? 0, v.num ?? null]))[0].id as string;
  const expense = async (v: Row) => (await db.q(`INSERT INTO expenses (expense_date, vendor, category, description, amount, vat, payment_method, branch) VALUES ($1, $7, $2, '시험', $3, $4, $5, $6) RETURNING id`,
    [v.on ?? "2026-08-05", v.category ?? "소모품", v.amount, v.vat, v.method ?? "법인카드", v.branch ?? "장흥", v.vendor ?? "가게"]))[0].id as string;
  const both = async () => {
    const r = (await db.as(CLERK, "SELECT vat_ready($1, $2) j", [A, K]))[0].j as VatReady, d = (await db.as(CLERK, "SELECT vat_detail($1, $2) j", [A, K]))[0].j as VatDetail;
    return { r, d, f: buildForm(r, d) };
  };
  const same = ({ r, d, f }: Awaited<ReturnType<typeof both>>) => {
    const at = (id: string) => boxOf(f, id)!;
    expect(at("9").tax).toBe(r.out_vat); expect(at("18").tax).toBe(r.in_vat); expect(at("tax").tax).toBe(r.diff);
    expect(at("1").tax! + at("3+4").tax!).toBe(r.out_vat);
    expect(at("10").tax).toBe(r.buys.invoice.vat);
    expect(at("16").tax! - at("17").tax!).toBe(r.in_vat);
    expect(at("1").amount).toBe(d.sales.filter((x) => x.tax_type === "과세").reduce((a, x) => a + x.supply, 0));
    expect(cardSheet(d).lines[0].vat).toBe(at("44").tax); expect(noDeductSheet(d).total.vat).toBe(at("53").tax);
    for (const id of ["1", "5", "10", "15", "17"]) expect(boxTrades(id, d).reduce((a, x) => a + (x.vat ?? 0), 0), id).toBe(at(id).tax ?? 0);
  };

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_accounting", "manage_purchases", "manage_expenses");
    await db.exec(`INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-07-01') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-07-01';
      INSERT INTO companies (id, company_name, business_number, sort_order, entity_type) VALUES ('${A}', '법인가(주)', '123-81-00012', 1, 'corp'), ('${B}', '법인나(주)', '123-81-00020', 2, 'corp');
      INSERT INTO customers (id, name, phone, branch, tax_type) VALUES ('${TAXED}', '과세가', '010-0000-0101', '장흥', '과세'), ('${ZERO}', '영세나', '010-0000-0102', '장흥', '영세');`);
    await db.as(ADMIN, "SELECT save_company_rules($1)", [JSON.stringify({ rows: ["부품 판매", "수리", "매입", "지출"].flatMap((scope) => [{ scope, branch: "장흥", company_id: A }, { scope, branch: "강진", company_id: B }]) })]);
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("아무것도 없을 때도 같다(모두 0)", async () => { const x = await both(); same(x); expect(boxOf(x.f, "tax")!.tax).toBe(0); });

  it("매출·매입·카드·접대가 섞여도 서식의 칸이 부가세 준비와 같다", async () => {
    await slip(TAXED, [{ name: "기대", qty: 1, unit_price: 22_000_000, part_code: "T-1" }]);
    await slip(TAXED, [{ name: "부품", qty: 1, unit_price: 11_000_000, part_code: "T-2" }], "2026-11-02");
    await slip(ZERO, [{ name: "부품", qty: 2, unit_price: 400_000, part_code: "T-3" }, { name: "공임", qty: 1, unit_price: 200_000 }]);
    await invoice({ dir: "sales", name: "과세가", customer: TAXED, supply: 20_000_000, vat: 2_000_000, num: "20260910410000120000AA01" });
    await invoice({ supply: 52_000_000, vat: 5_200_000, no: "1238100039", num: "20260910410000120000AA02" });
    await invoice({ supply: -1_000_000, vat: -100_000, no: "1238100039", num: "20260910410000120000AA03" });
    await invoice({ tax: "면세", supply: 300_000 });
    await invoice({ co: B, supply: 9_000_000, vat: 900_000 });
    await expense({ amount: 770_000, vat: 70_000 });
    await expense({ amount: 880_000, vat: 80_000, category: "접대" });
    await expense({ amount: 550_000, vat: 50_000, category: "유류비" });
    await expense({ amount: 1_100_000, vat: 100_000, method: "계좌이체" });
    const x = await both(), at = (id: string) => boxOf(x.f, id)!;
    same(x);
    expect([at("1").amount, at("1").tax, at("3+4").amount, at("3+4").tax, at("9").tax]).toEqual([20_000_000, 2_000_000, 10_000_000, 1_000_000, 3_000_000]);
    expect([at("5").amount, at("6").amount]).toEqual([0, 1_000_000]);
    expect([at("10").amount, at("10").tax]).toEqual([51_000_000, 5_100_000]);
    expect([at("15").amount, at("15").tax, at("17").tax, at("18").tax]).toEqual([700_000, 70_000, 0, 5_170_000]);
    expect(at("89").amount).toBe(300_000);
    // 카드 접대·안 정한 기름값은 수령명세서에 적지 않는다
    expect(cardSheet(x.d).left.map((b) => [b.state, b.vat]).sort()).toEqual([["공제 안 됨", 80_000], ["확인 필요", 50_000]]);
  });

  it("계산서와 이은 지출이 접대면 (53)으로 가고, 합계표는 신고서와 맞는다", async () => {
    const inv = await invoice({ supply: 2_000_000, vat: 200_000, name: "식당가", no: "1238100047", num: "20260920410000120000AA04" });
    const e = await expense({ amount: 2_200_000, vat: 200_000, method: "계좌이체", category: "접대", vendor: "식당가", on: "2026-09-20" });
    await db.q("INSERT INTO tax_invoice_links (invoice_id, target_type, target_id, allocated_amount) VALUES ($1, 'expense', $2, 2200000)", [inv, e]);
    const x = await both(), at = (id: string) => boxOf(x.f, id)!;
    same(x);
    expect([at("10").tax, at("17").amount, at("17").tax, at("18").tax]).toEqual([5_300_000, 2_000_000, 200_000, 5_170_000]);
    expect(noDeductSheet(x.d).lines.find((l) => l.no === "④")).toMatchObject({ n: 1, supply: 2_000_000, vat: 200_000 });
    const rows = await db.as(CLERK, "SELECT id, direction, tax_type, write_date::text, counterparty_name, counterparty_biz_no, counterparty_id_type, supply_amount::int, vat_amount::int, nts_confirm_num FROM tax_invoices WHERE company_id = $1 AND write_date BETWEEN '2026-07-01' AND '2026-12-31'", [A]) as unknown as InvRow[];
    for (const dir of ["sales", "purchase"] as const) expect(sumMatches(taxSum(rows, dir), x.r, dir).map((m) => m.ok), dir).not.toContain(false);
    expect(taxSum(rows, "purchase").parties.map((p) => [p.name, p.n, p.vat])).toEqual([["거래처", 2, 5_100_000], ["식당가", 1, 200_000]]);
  });
});
