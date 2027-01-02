import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";

const [CORP, ACC, VENDOR, T1, T2, T3, T4, E1, E2, E3, E4, E5] = [21, 401, 301, 601, 602, 603, 604, 701, 702, 703, 704, 705].map(uid);

describe.skipIf(!hasFullDb)("AI 경리 (0169)", () => {
  let db: FullDb;
  const rpc = async (u: string, call: string, p: unknown[] = []) => (await db.as(u, `SELECT ${call} r`, p))[0].r;
  const store = (target: string, rows: Row[]) => db.as(null, "SELECT ai_books_store($1, $2, $3::jsonb) r", [target, CLERK, JSON.stringify(rows)], "service_role");
  const one = async (sql: string, p: unknown[] = []) => (await db.q(sql, p))[0];
  const exp = (id: string) => one("SELECT category, vat_deductible ok, no_deduct_reason why, proof_type proof, proof_checked_by who FROM expenses WHERE id = $1", [id]);

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_bank", "manage_bank", "view_expenses", "manage_expenses", "view_accounting");
    await db.grant(STAFF, "view_bank", "view_expenses");
    await db.exec(`
      INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-01-01') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-01-01';
      INSERT INTO companies (id, company_name, ceo_name, business_number, address, entity_type) VALUES ('${CORP}', '법인가(주)', '대표가', '000-00-00001', '주소', 'corp');
      INSERT INTO bank_accounts (id, company_id, branch, nickname, bank_code, bank_name, account_number_masked, account_number_hash, opening_balance, opening_date) VALUES ('${ACC}', '${CORP}', '장흥', '장흥 통장', '0011', '농협은행', '000-****-0001', 'h1', 0, '2026-01-01');
      INSERT INTO vendors (id, name, representative) VALUES ('${VENDOR}', '부품상사바', '사장바');
      INSERT INTO tax_invoices (company_id, direction, write_date, counterparty_name, counterparty_ceo, supply_amount, vat_amount, total_amount) VALUES ('${CORP}', 'purchase', '2026-11-20', '부품상사바', '사장바', 100000, 10000, 110000);
      SELECT set_config('app.bank_ingest', 'on', false);
      INSERT INTO bank_transactions (id, bank_account_id, direction, amount, occurred_at, tx_date, counterparty, description, source, tx_fingerprint) VALUES
        ('${T1}', '${ACC}', 'out', 110000, '2026-12-01 10:00+09', '2026-12-01', '사장바(부품상사바)', '인터넷', 'excel', 'f1'), ('${T2}', '${ACC}', 'out', 3000000, '2026-12-02 10:00+09', '2026-12-02', '직원C', '인터넷', 'excel', 'f2'),
        ('${T3}', '${ACC}', 'out', 5000000, '2026-12-03 10:00+09', '2026-12-03', '대표가', '인터넷', 'excel', 'f3'), ('${T4}', '${ACC}', 'out', 2000000, '2026-12-04 10:00+09', '2026-12-04', '모르는이름', '12월 급여', 'excel', 'f4');
      SELECT set_config('app.bank_ingest', '', false);
      INSERT INTO expenses (id, expense_date, vendor, category, description, amount, vat, payment_method, source) VALUES ('${E1}', '2026-12-05', '주유소사', '유류비', '경유', 55000, 5000, '카드', 'ai'), ('${E2}', '2026-12-06', '마트', '소모품', '치약', 9900, 900, '카드', 'ai'),
        ('${E3}', '2026-12-07', '얀마', '부품 매입', '필터', 9900, 900, '외상', 'yanmar'), ('${E4}', '2026-12-08', '업체', '기계 매입', '기계', 100, 0, null, 'purchase'), ('${E5}', '2026-12-09', '마트', '식대', '김밥', 8000, 0, '카드', 'ai');`);
  }, 240_000);
  afterAll(async () => { await db?.close(); });

  it("직원·대표 이름과 월급 줄은 AI에게 가지 않고, 거래처와 계산서가 같이 나온다", async () => {
    const r = await rpc(CLERK, "ai_books_bank($1)", [[T1, T2, T3, T4]]);
    expect(r.rows.map((x: Row) => x.id)).toEqual([T1]);
    expect(r.rows[0]).toMatchObject({ amount: 110000, branch: "장흥", vendors: [{ id: VENDOR, name: "부품상사바" }], invoices: [{ total: 110000, same: true }] });
    expect(r.accounts).toHaveLength(1);
  });
  it("권한: 정리 권한이 없으면 아무것도 못 보고, 적는 것은 서버만", async () => {
    for (const q of [`ai_books_bank(ARRAY['${T1}']::uuid[])`, "ai_books_state()", "ai_books_expenses('2026-12-01', '2026-12-31')", `ai_books_mark('${T1}', true, 'x')`, `ai_books_expense_save('{"ids":["${E1}"],"category":"식대"}')`, `ai_books_expense_undo(ARRAY['${E1}']::uuid[])`])
      expect(await db.refused(() => rpc(STAFF, q)), q).toContain("권한");
    expect(await db.refused(() => rpc(ADMIN, "ai_books_store('bank', null, '[]')"))).toContain("denied");
    expect(await db.refused(() => db.as(ADMIN, "SELECT * FROM ai_book_tips"))).toContain("denied");
  });
  it("AI가 적은 것은 추천일 뿐이고, 정리한 뒤에만 맞았는지 센다", async () => {
    await store("bank", [{ id: T1, tip: { say: "부품값 같아요" } }, { id: uid(999), tip: { say: "없는 것" } }]);
    expect((await rpc(CLERK, "ai_books_state()")).bank).toEqual({ [T1]: { say: "부품값 같아요" } });
    expect((await one("SELECT match_status s FROM bank_transactions WHERE id = $1", [T1])).s).toBe("pending");
    await rpc(CLERK, "ai_books_mark($1, true, '부품값')", [T1]); // 아직 정리 전
    expect((await rpc(CLERK, "ai_books_state()")).same).toBe(0);
    await rpc(CLERK, "approve_bank_outflow_vendor($1::jsonb)", [JSON.stringify({ tx_id: T1, allocations: [{ vendor_id: VENDOR, amount: 110000 }] })]);
    await rpc(CLERK, "ai_books_mark($1, true, '부품값')", [T1]);
    expect(await rpc(CLERK, "ai_books_state()")).toMatchObject({ bank: {}, same: 1, changed: 0 });
    expect((await store("bank", [{ id: T1, tip: { say: "다시" } }]))[0].r).toBe(0);
  });
  it("지출: 매입에서 온 줄은 빠지고, 고른 대로 저장하고 되돌리면 처음과 같다", async () => {
    const list = async () => (await rpc(CLERK, "ai_books_expenses('2026-12-01', '2026-12-31')")) as Row[];
    expect((await list()).map((x) => x.id)).toEqual([E5, E2, E1]);
    expect((await list())[2]).toMatchObject({ category: "유류비", ok: null, proof: "카드", tip: null });
    await store("expense", [{ id: E1, tip: { say: "차 기름값" } }]);
    const was = [await exp(E1), await exp(E2)];
    await rpc(CLERK, "ai_books_expense_save($1::jsonb)", [JSON.stringify({ ids: [E1], deductible: false, reason: "승용차", same: true, picked: "승용차예요" })]);
    expect(await exp(E1)).toMatchObject({ category: "유류비", ok: false, why: "승용차", who: "직원B" });
    await rpc(CLERK, "ai_books_expense_save($1::jsonb)", [JSON.stringify({ ids: [E2], category: "복리후생", picked: "직원이 써요" })]);
    expect(await exp(E2)).toMatchObject({ category: "복리후생", ok: true, who: null });
    expect((await list()).map((x) => [x.id, x.how])).toEqual([[E5, null], [E2, "changed"]]);
    expect(await rpc(CLERK, "ai_books_state()")).toMatchObject({ same: 2, changed: 1 });
    expect(await rpc(CLERK, "ai_books_expense_undo($1)", [[E1, E2]])).toBe(2);
    expect([await exp(E1), await exp(E2)]).toEqual(was);
    expect((await list())).toHaveLength(3);
  });
  it("지출: 까닭 없이 공제 안 됨, 매입 분류, 마감한 달은 막는다", async () => {
    const save = (p: Row) => db.refused(() => rpc(CLERK, "ai_books_expense_save($1::jsonb)", [JSON.stringify({ ids: [E1], ...p })]));
    expect(await save({ deductible: false })).toContain("까닭");
    expect(await save({ category: "부품 매입" })).toContain("매입 관리");
    await db.exec("UPDATE ledger_settings SET closed_through = '2026-12-31'");
    expect(await rpc(CLERK, "ai_books_expenses('2026-12-01', '2026-12-31')")).toEqual([]);
    expect(await save({ category: "식대" })).toContain("마감");
    await db.exec("UPDATE ledger_settings SET closed_through = NULL");
  });
});
