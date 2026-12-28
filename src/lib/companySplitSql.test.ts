import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { PROOFS, guessDeduct, guessProof } from "./expenseProof";

const [A, B, C] = [uid(21), uid(22), uid(23)];
const [TAXED, ZERO] = [uid(101), uid(102)];

describe.skipIf(!hasFullDb)("사업자 나누기 · 지출 증빙 (0143)", () => {
  let db: FullDb;
  const of = async (origin: string, id: string) => (await db.q("SELECT * FROM _company_of($1, $2)", [origin, id]))[0];
  const rules = (rows: unknown[], valid_from?: string, who = ADMIN) => db.as(who, "SELECT save_company_rules($1) n", [JSON.stringify({ valid_from, rows })]);
  const slip = async (customer: string, total: number, on = "2026-08-10", name = "부품") =>
    (await db.as(ADMIN, "SELECT post_ledger_slip($1) id", [JSON.stringify({ customer_id: customer, entry_date: on, branch: "장흥", lines: [{ name, qty: 1, unit_price: total, part_code: "TST-1" }] })]))[0].id as string;
  const expense = async (v: Row) => (await db.q(`INSERT INTO expenses (expense_date, vendor, category, description, amount, vat, payment_method, branch, card_id, bank_account_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [v.on ?? "2026-08-05", v.vendor ?? "가게", v.category ?? "소모품", "시험", v.amount ?? 11000, v.vat ?? 1000, v.method ?? null, v.branch ?? "장흥", v.card ?? null, v.bank ?? null]))[0];

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_accounting", "manage_purchases", "manage_expenses");
    await db.exec(`INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-07-01') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-07-01';
      INSERT INTO companies (id, company_name, business_number, sort_order, entity_type) VALUES ('${A}', '법인가(주)', '123-81-00012', 1, 'corp'), ('${B}', '법인나(주)', '123-81-00020', 2, 'corp'), ('${C}', '개인상사다', '123-04-00039', 3, 'sole');
      INSERT INTO customers (id, name, phone, branch, tax_type) VALUES ('${TAXED}', '과세가', '010-0000-0101', '장흥', '과세'), ('${ZERO}', '영세나', '010-0000-0102', '강진', '영세');
      INSERT INTO bank_accounts (id, company_id, branch, nickname, account_number_masked, account_number_hash, opening_date) VALUES ('${uid(401)}', '${A}', '장흥', '장흥 통장', '301-****-01', 'h1', '2026-07-01'), ('${uid(402)}', '${B}', '강진', '강진 통장', '301-****-02', 'h2', '2026-07-01');
      INSERT INTO company_cards (id, name, last4, company_id) VALUES ('${uid(501)}', '카드1', '1234', '${B}'), ('${uid(502)}', '카드2', '5678', NULL);`);
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("규칙을 하나도 안 정해도 돌고, 모르는 것은 확인 필요로 남는다", async () => {
    const id = await slip(TAXED, 1_100_000);
    expect(await of("slip", id)).toEqual({ company_id: null, how: "확인 필요" });
    const s = (await db.as(CLERK, "SELECT company_split('2026-07-01', '2026-12-31') j"))[0].j;
    expect(s).toMatchObject({ has_rules: false, unknown_n: 1 });
    expect(s.unknown[0]).toMatchObject({ origin: "slip", id, amount: 1_100_000, party: "과세가", scope: "부품 판매", branch: "장흥", guess: null });
    // 추천은 통장 주인으로 (계산서가 아직 없다)
    const b = (await db.as(CLERK, "SELECT company_rules_board() j"))[0].j;
    expect(b.suggest.find((x: Row) => x.scope === "부품 판매" && x.branch === "장흥")).toMatchObject({ company_id: A, why: "이 지점 통장의 사업자" });
    expect(b.rules).toEqual([]);
  });

  it("규칙은 관리자만, 권한 없는 사람은 못 본다", async () => {
    expect(await db.refused(() => rules([{ scope: "수리", branch: null, company_id: A }], undefined, CLERK))).toContain("관리자");
    expect(await db.refused(() => db.as(STAFF, "SELECT company_rules_board()"))).toContain("권한");
    expect(await db.refused(() => db.as(STAFF, "SELECT company_split('2026-07-01', '2026-07-31')"))).toContain("권한");
    expect(await db.as(STAFF, "SELECT * FROM company_rules")).toEqual([]);
    expect(await db.refused(() => db.as(ADMIN, "INSERT INTO company_rules (scope, company_id) VALUES ('수리', $1)", [A]))).toContain("permission denied");
    expect(await db.refused(() => db.as(ADMIN, "SELECT _company_of('slip', $1)", [A]))).toContain("permission denied");
  });

  it("지점 규칙 → 모든 지점 순서이고, 날짜 전·후가 다르고, 두 번 저장해도 한 줄이다", async () => {
    await rules([{ scope: "부품 판매", branch: "장흥", company_id: A }, { scope: "부품 판매", branch: "강진", company_id: B }, { scope: "수리", branch: null, company_id: A }]);
    await rules([{ scope: "부품 판매", branch: "장흥", company_id: A }]);
    expect((await db.q("SELECT count(*)::int n FROM company_rules"))[0].n).toBe(3);
    await rules([{ scope: "부품 판매", branch: "장흥", company_id: C }], "2026-10-01");
    const rule = async (s: string, b: string | null, d: string) => (await db.q("SELECT _company_rule($1, $2, $3) c", [s, b, d]))[0].c;
    expect(await rule("부품 판매", "장흥", "2026-09-30")).toBe(A);
    expect(await rule("부품 판매", "장흥", "2026-10-01")).toBe(C);
    expect(await rule("부품 판매", null, "2026-09-30")).toBeNull(); // 지점을 모르는데 두 지점이 다르다
    expect(await rule("수리", null, "2026-09-30")).toBe(A);
    expect(await rule("매입", "장흥", "2026-09-30")).toBeNull();
    await rules([{ scope: "부품 판매", branch: "장흥", company_id: null }], "2026-10-01");
    expect(await rule("부품 판매", "장흥", "2026-10-01")).toBe(A);
  });

  it("직접 고른 것 → 계산서 → 규칙 순서", async () => {
    const id = await slip(TAXED, 2_200_000, "2026-08-20");
    expect(await of("slip", id)).toEqual({ company_id: A, how: "규칙" });
    await db.q("INSERT INTO tax_invoices (company_id, direction, write_date, counterparty_name, customer_id, supply_amount, vat_amount, total_amount) VALUES ($1, 'sales', '2026-08-31', '과세가', $2, 2000000, 200000, 2200000)", [B, TAXED]);
    expect(await of("slip", id)).toEqual({ company_id: B, how: "계산서" });
    const pick = (who: string, company: string | null) => db.as(who, "SELECT set_company_pick($1) n", [JSON.stringify({ items: [{ origin: "slip", id }], company_id: company })]);
    expect(await db.refused(() => pick(STAFF, C))).toContain("권한");
    await pick(CLERK, C); await pick(CLERK, C);
    expect(await of("slip", id)).toEqual({ company_id: C, how: "직접" });
    expect((await db.q("SELECT picked_by_name FROM company_picks"))).toEqual([{ picked_by_name: "직원B" }]);
    await pick(CLERK, null); // 되돌리면 처음과 같다
    expect(await of("slip", id)).toEqual({ company_id: B, how: "계산서" });
  });

  it("지출은 통장 → 카드 → 규칙", async () => {
    await rules([{ scope: "지출", branch: null, company_id: C }]);
    expect(await of("expense", (await expense({ bank: uid(401), card: uid(501) })).id)).toEqual({ company_id: A, how: "통장" });
    expect(await of("expense", (await expense({ card: uid(501) })).id)).toEqual({ company_id: B, how: "카드" });
    expect(await of("expense", (await expense({ card: uid(502) })).id)).toEqual({ company_id: C, how: "규칙" });
  });

  it("규칙에 쓴 사업자는 지울 수 없다", async () => {
    expect(await db.refused(() => db.q("DELETE FROM companies WHERE id = $1", [C]))).toBeTruthy();
  });

  it("마감한 달: 정해진 사업자는 못 바꾸고, 모르던 것을 채우는 것은 된다", async () => {
    const known = await slip(TAXED, 330_000, "2026-08-25"), unknown = (await db.as(ADMIN, "SELECT post_ledger_slip($1) id", [JSON.stringify({ customer_id: ZERO, entry_date: "2026-08-25", lines: [{ name: "잡품", qty: 1, unit_price: 5000 }] })]))[0].id;
    await db.as(ADMIN, "SELECT set_accounting_close('2026-08-31', null)");
    const pick = (id: string, c: string | null) => db.as(CLERK, "SELECT set_company_pick($1)", [JSON.stringify({ items: [{ origin: "slip", id }], company_id: c })]);
    expect(await db.refused(() => pick(known, B))).toContain("accounting_closed");
    await pick(unknown, B);
    expect((await of("slip", unknown)).company_id).toBe(B);
    expect(await db.refused(() => pick(unknown, A))).toContain("accounting_closed");
    expect(await db.refused(() => rules([{ scope: "부품 판매", branch: "장흥", company_id: B }]))).toContain("accounting_closed");
    await rules([{ scope: "부품 판매", branch: "장흥", company_id: B }], "2026-09-01"); // 마감 뒤 날짜부터는 된다
    await rules([{ scope: "매입", branch: null, company_id: A }]); // 처음 정하는 것도 된다
    await rules([{ scope: "부품 판매", branch: "장흥", company_id: null }], "2026-09-01");
    await db.as(ADMIN, "SELECT set_accounting_close(null, '시험 되돌리기')");
  });

  it("고객을 합쳐도 사업자별 합계가 그대로다", async () => {
    const sums = async () => (await db.q("SELECT company_id, sum(total)::bigint t FROM _company_sales('2026-07-01', '2026-12-31') GROUP BY 1 ORDER BY 1"));
    await db.exec(`INSERT INTO customers (id, name, phone, branch, tax_type) VALUES ('${uid(109)}', '과세가', '010-0000-0109', '장흥', '과세')`);
    await slip(uid(109), 440_000);
    const before = await sums();
    await db.as(null, "SELECT merge_customers($1, $2)", [uid(109), TAXED], "service_role");
    expect(await sums()).toEqual(before);
  });

  it("한꺼번에 낸 답이 하나씩 물은 답과 같다 (수리 · 카운터 판매 · 기계 판매까지)", async () => {
    await db.exec(`INSERT INTO employees (name, branch) VALUES ('기사가', '강진'), ('판매가', '장흥');
      INSERT INTO machines (id, model_name, serial_number, machine_type, status, entry_date, customer_id, salesperson) VALUES ('${uid(201)}', 'YT', 'S1', '새기계', '판매완료', '2026-07-01', '${TAXED}', '판매가'), ('${uid(202)}', 'YT', 'S2', '새기계', '판매완료', '2026-07-01', '${TAXED}', NULL);
      INSERT INTO machine_sales_history (id, machine_id, event_type, event_date, to_customer_id, price) VALUES ('${uid(301)}', '${uid(201)}', 'sale', '2026-08-03', '${TAXED}', 5000000), ('${uid(302)}', '${uid(202)}', 'sale', '2026-08-04', '${TAXED}', 6000000);
      INSERT INTO repairs (id, machine_id, repair_date, technician, labor_cost, total_cost, repair_content) VALUES ('${uid(311)}', '${uid(201)}', '2026-08-06', '기사가', 100000, 100000, '시험'), ('${uid(312)}', '${uid(201)}', '2026-08-07', '없는기사', 50000, 50000, '시험');`);
    await db.as(ADMIN, "SELECT save_company_rules($1)", [JSON.stringify({ rows: [{ scope: "수리", branch: "강진", company_id: B }, { scope: "수리", branch: "장흥", company_id: A }, { scope: "기계 판매", branch: "장흥", company_id: C }] })]);
    await db.q("INSERT INTO inventory (part_code, part_name, branch, quantity, sales_price) VALUES ('TST-5', '시험품', '강진', 9, 1000)");
    await db.as(ADMIN, "SELECT create_part_sale($1, $2)", [JSON.stringify({ sale_date: "2026-08-08", branch: "강진", customer_id: ZERO, discount: 0, paid_amount: 0 }), JSON.stringify([{ part_code: "TST-5", part_name: "시험품", quantity: 1, unit_price: 1000, branch: "강진" }])]);
    const rows = await db.q(`SELECT s.origin, s.origin_id, s.company_id, s.how, c.company_id c2, c.how h2 FROM (SELECT DISTINCT origin, origin_id, company_id, how FROM _company_sales('2026-07-01', '2026-12-31')) s, LATERAL _company_of(s.origin, s.origin_id) c`);
    for (const r of rows) expect([r.origin, r.company_id, r.how]).toEqual([r.origin, r.c2, r.h2]);
    const by = Object.fromEntries(rows.map((r) => [r.origin_id, [r.company_id, r.how]]));
    expect(by[uid(311)]).toEqual([B, "규칙"]); // 부품이 없으면 기사 지점
    expect(by[uid(312)]).toEqual([null, "확인 필요"]);
    expect(by[uid(301)]).toEqual([C, "규칙"]);
    expect(by[uid(302)]).toEqual([null, "확인 필요"]); // 판매 직원을 안 적었다
    expect(new Set(rows.map((r) => r.origin))).toEqual(new Set(["slip", "repair", "machine", "part_sale"]));
  });

  it("대신 받은 돈 · 대신 낸 돈 · 다른 창고로 간 부품을 보여 준다", async () => {
    await db.exec(`INSERT INTO part_transfers (id, from_branch, to_branch, created_at) VALUES ('${uid(601)}', '장흥', '강진', '2026-08-12 03:00+00');
      INSERT INTO inventory (part_code, part_name, branch, quantity, purchase_price) VALUES ('TST-1', '시험품', '강진', 5, 3000) ON CONFLICT DO NOTHING;
      INSERT INTO part_transfer_items (transfer_id, part_code, part_name, quantity) VALUES ('${uid(601)}', 'TST-1', '시험품', 4);`);
    const e = await expense({ bank: uid(402), amount: 55_000, vendor: "사무용품점" });
    await db.as(CLERK, "SELECT set_company_pick($1)", [JSON.stringify({ items: [{ origin: "expense", id: e.id }], company_id: A })]);
    const get = async () => (await db.as(CLERK, "SELECT company_between('2026-07-01', '2026-12-31') j"))[0].j;
    let j = await get();
    expect(j.rows.filter((r: Row) => r.kind === "대신 낸 돈")).toEqual([expect.objectContaining({ from: A, to: B, amount: 55_000, note: "사무용품점" })]);
    expect(j.rows.some((r: Row) => r.kind === "부품 이동")).toBe(false);
    await rules([{ scope: "재고", branch: "장흥", company_id: A }, { scope: "재고", branch: "강진", company_id: B }]);
    j = await get();
    expect(j.rows.filter((r: Row) => r.kind === "부품 이동")).toEqual([expect.objectContaining({ from: B, to: A, amount: 12_000 })]); // 받은 쪽이 줄 돈
  });

  describe("지출 증빙", () => {
    const proof = async (v: Row) => { const e = await expense(v); return [e.proof_type, e.vat_deductible, e.no_deduct_reason]; };
    it("저장할 때 저절로 채운다", async () => {
      expect(await proof({ card: uid(501) })).toEqual(["카드", true, null]);
      expect(await proof({ method: "법인카드", category: "접대" })).toEqual(["카드", false, "접대"]);
      expect(await proof({ method: "법인카드", category: "유류비" })).toEqual(["카드", null, null]); // 트럭인지 승용차인지 묻는다
      expect(await proof({ method: "현금" })).toEqual([null, null, null]);
    });
    it("사람이 고치면 그대로 두고, 같은 카드는 다음부터 안 묻는다", async () => {
      const e = await expense({ card: uid(501), category: "유류비" });
      const set = (who: string, v: Row) => db.as(who, "SELECT set_expense_proof($1) n", [JSON.stringify({ ids: [e.id], ...v })]);
      expect(await db.refused(() => set(STAFF, { deductible: true }))).toContain("권한");
      expect(await db.refused(() => set(CLERK, { deductible: false }))).toContain("까닭");
      await set(CLERK, { deductible: false, reason: "승용차" });
      expect(await proof({ card: uid(501), category: "유류비" })).toEqual(["카드", false, "승용차"]);
      expect(await proof({ card: uid(502), category: "유류비" })).toEqual(["카드", null, null]);
      await db.q("UPDATE expenses SET category = '소모품' WHERE id = $1", [e.id]);
      expect((await db.q("SELECT vat_deductible ok, no_deduct_reason why, proof_checked_by who FROM expenses WHERE id = $1", [e.id]))[0]).toEqual({ ok: false, why: "승용차", who: "직원B" });
    });
    it("부가세 칸을 채우되 11분의 1을 넘거나 여러 줄이면 막는다", async () => {
      const e = await expense({ card: uid(501), amount: 33_000 }), e2 = await expense({ card: uid(501), amount: 33_000 });
      const set = (ids: string[], vat: number) => db.as(CLERK, "SELECT set_expense_proof($1) n", [JSON.stringify({ ids, vat })]);
      await set([e.id], 3_000);
      expect(Number((await db.q("SELECT vat FROM expenses WHERE id = $1", [e.id]))[0].vat)).toBe(3_000);
      expect(await db.refused(() => set([e.id], 4_000))).toContain("11분의 1");
      expect(await db.refused(() => set([e.id, e2.id], 3_000))).toBeTruthy();
      expect(Number((await db.q("SELECT vat FROM expenses WHERE id = $1", [e.id]))[0].vat)).toBe(3_000);
    });
    it("화면(expenseProof.ts)과 SQL 의 추정 규칙이 같다", async () => {
      for (const [source, method, card] of [["tax_invoice", null, null], [null, "법인카드", null], [null, "현금영수증", null], [null, "현금", null], [null, null, uid(501)]] as const)
        expect((await db.q("SELECT _proof_guess($1, $2, $3) v", [source, method, card]))[0].v).toBe(guessProof({ source, payment_method: method, card_id: card }));
      for (const category of ["접대", "유류비", "차량 유지", "소모품"]) for (const proof of [...PROOFS, null])
        expect([category, proof, (await db.q("SELECT ok, reason FROM _deduct_guess($1, $2)", [category, proof]))[0]]).toEqual([category, proof, guessDeduct(category, proof)]);
    });
    it("전산이 채운 값은 분류를 바꾸면 다시 채운다", async () => {
      const e = await expense({ card: uid(501) });
      expect((await db.q("UPDATE expenses SET category = '접대' WHERE id = $1 RETURNING vat_deductible ok, no_deduct_reason why", [e.id]))[0]).toEqual({ ok: false, why: "접대" });
      expect((await db.q("UPDATE expenses SET category = '소모품' WHERE id = $1 RETURNING vat_deductible ok, no_deduct_reason why", [e.id]))[0]).toEqual({ ok: true, why: null });
    });
    it("예전 줄은 저장하지 않고 읽을 때 같은 규칙으로 계산한다", async () => {
      const e = await expense({ card: uid(501), category: "접대", on: "2026-07-03" });
      await db.exec(`ALTER TABLE expenses DISABLE TRIGGER USER; UPDATE expenses SET proof_type = NULL, vat_deductible = NULL, no_deduct_reason = NULL WHERE id = '${e.id}'; ALTER TABLE expenses ENABLE TRIGGER USER;`);
      expect((await db.q("SELECT proof, ok, reason FROM _expense_vat('2026-07-03', '2026-07-03')"))[0]).toEqual({ proof: "카드", ok: false, reason: "접대" });
      expect((await db.q("SELECT proof_type FROM expenses WHERE id = $1", [e.id]))[0].proof_type).toBeNull();
    });
  });
});
