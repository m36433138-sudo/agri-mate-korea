import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";

const [CORP, SOLE, ACC, ACC2, KIM, LEE, VENDOR, OIL, CARD] = [21, 23, 401, 402, 101, 102, 301, 303, 501].map(uid);

describe.skipIf(!hasFullDb)("통장 돈 제자리 찾기 (0146)", () => {
  let db: FullDb;
  let n = 600;
  /** 출금/입금 한 줄 (입금은 입금 확인에도) */
  const tx = async (dir: "in" | "out", amount: number, on: string, party: string, account = ACC): Promise<{ id: string; dep: string | null }> => {
    const id = uid(++n);
    await db.exec(`SELECT set_config('app.bank_ingest', 'on', false);
      INSERT INTO bank_transactions (id, bank_account_id, direction, amount, occurred_at, tx_date, counterparty, source, tx_fingerprint) VALUES ('${id}', '${account}', '${dir}', ${amount}, '${on} 10:00+09', '${on}', '${party}', 'excel', 'f${id}');`);
    let dep: string | null = null;
    if (dir === "in") {
      dep = uid(++n);
      await db.exec(`INSERT INTO bank_deposits (id, source, bank, depositor_name, amount, deposited_at, raw_text, dedupe_key, bank_account_id, bank_transaction_id)
        VALUES ('${dep}', 'excel', '농협', '${party}', ${amount}, '${on} 10:00+09', '입금', 'd${dep}', '${account}', '${id}');`);
    }
    await db.exec("SELECT set_config('app.bank_ingest', '', false);");
    return { id, dep };
  };
  const mix = (u: string, id: string, rows: Row[], extra: Row = {}) => db.as(u, "SELECT approve_bank_outflow_mix($1::jsonb) r", [JSON.stringify({ tx_id: id, rows, ...extra })]);
  const settle = (u: string, dep: string, rows: Row[], extra: Row = {}) => db.as(u, "SELECT settle_bank_deposit($1::jsonb) r", [JSON.stringify({ deposit_id: dep, rows, ...extra })]);
  const revert = (id: string, u = CLERK) => db.as(u, "SELECT revert_bank_outflow($1)", [id]);
  const has = async (table: string) => !!(await one("SELECT to_regclass('public.' || $1) t", [table])).t;
  const one = async (sql: string, p: unknown[] = []) => (await db.q(sql, p))[0];
  const owe = async (c: string) => Number((await one("SELECT coalesce(sum(amount - paid_amount), 0) v FROM finance_records WHERE customer_id = $1 AND record_type = 'receivable' AND merged_into IS NULL", [c])).v);
  const advances = async (c: string | null = KIM) => (await db.as(CLERK, "SELECT customer_advance_list($1) r", [c]))[0].r as Row[];
  const slip = (c: string, amount: number, on: string) => db.as(CLERK, "SELECT post_ledger_slip($1::jsonb)", [JSON.stringify({ customer_id: c, entry_date: on, branch: "장흥", method: "현금", paid: 0, refund: 0, lines: [{ name: "부품가", qty: 1, unit_price: amount }] })]);

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_bank", "manage_bank", "view_receivables", "manage_receivables", "view_accounting", "view_purchases");
    await db.exec(`
      INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-01-01') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-01-01';
      INSERT INTO companies (id, company_name, ceo_name, business_number, address, entity_type) VALUES ('${CORP}', '법인가(주)', '대표가', '000-00-00001', '주소', 'corp'), ('${SOLE}', '개인상사나', '대표가', '000-00-00002', '주소', 'sole');
      INSERT INTO bank_accounts (id, company_id, branch, nickname, bank_code, bank_name, account_number_masked, account_number_hash, opening_balance, opening_date) VALUES
        ('${ACC}', '${CORP}', '장흥', '장흥 통장', '0011', '농협은행', '000-****-0001', 'h1', 0, '2026-01-01'), ('${ACC2}', '${SOLE}', '강진', '강진 통장', '0011', '농협은행', '000-****-0002', 'h2', 0, '2026-01-01');
      INSERT INTO customers (id, name, phone) VALUES ('${KIM}', '고객가', '010-0000-0001'), ('${LEE}', '고객나', '010-0000-0002');
      INSERT INTO vendors (id, name) VALUES ('${VENDOR}', '부품상사바'), ('${OIL}', '주유소사');
      INSERT INTO company_cards (id, name, issuer, last4) VALUES ('${CARD}', '법인카드1', '카드사', '1234');`);
    // 급여(0149)가 들어간 전산에서는 관리자도 급여 명단에 있어야 월급이 보인다
    if (await has("payroll_viewers")) await db.exec(`INSERT INTO payroll_viewers (user_id, level) VALUES ('${ADMIN}', 'owner')`);
  }, 240_000);
  afterAll(async () => { await db?.close(); });

  const loan = async (principal = 10_000_000) => (await db.as(CLERK, "SELECT save_loan($1::jsonb) id", [JSON.stringify({ company_id: CORP, lender: "은행가", loan_kind: "운전자금", nickname: "운전자금 1", principal, start_date: "2026-03-02", first_maturity: "2029-03-02",
    repayment_type: "원금균등", interest_day: 10, interest_cycle_months: 1, pay_account_id: ACC, applied_rate: 4.5 })]))[0].id as string;

  it("대출: 원금과 이자로 나누면 대출 기록이 생기고, 되돌리면 처음과 같다", async () => {
    const L = await loan();
    const bal = async () => Number((await one("SELECT balance b FROM loans WHERE id = $1", [L])).b);
    const t = await tx("out", 1_050_000, "2026-11-10", "은행가 대출");
    expect(await db.refused(() => mix(CLERK, t.id, [{ kind: "loan_principal", loan_id: L, amount: 1_000_000 }]))).toContain("합계");
    expect(await bal()).toBe(10_000_000);
    await mix(CLERK, t.id, [{ kind: "loan_principal", loan_id: L, amount: 1_000_000 }, { kind: "loan_interest", loan_id: L, amount: 50_000 }]);
    expect(await bal()).toBe(9_000_000);
    const row = await one("SELECT match_status, match_type, match_kinds, habit_id FROM bank_transactions WHERE id = $1", [t.id]);
    expect(row).toMatchObject({ match_status: "matched", match_type: "other_out", match_kinds: ["loan_principal", "loan_interest"] });
    // 이어진 대출 기록은 대출 화면에서 못 지운다
    const ev = await one("SELECT id FROM loan_events WHERE loan_id = $1 AND kind = '상환'", [L]);
    expect(await db.refused(() => db.as(CLERK, "SELECT delete_loan_event($1)", [ev.id]))).toContain("먼저 되돌려");
    expect(await db.refused(() => db.as(CLERK, "SELECT delete_loan($1)", [L]))).toContain("먼저 되돌려");
    // 두 번 눌러도 한 번
    expect(await db.refused(() => mix(CLERK, t.id, [{ kind: "loan_interest", loan_id: L, amount: 1_050_000 }]))).toContain("이미 정리한");
    // 다음부터 같은 이름이면 이 대출을 추천한다
    const opt = async () => (await db.as(CLERK, "SELECT bank_outflow_options() r"))[0].r as Row;
    expect((await opt()).habits).toMatchObject([{ kind: "loan", ref: L, hits: 1 }]);
    await revert(t.id);
    expect(await bal()).toBe(10_000_000);
    expect((await one("SELECT count(*)::int c FROM loan_events WHERE loan_id = $1 AND kind <> '금리변경'", [L])).c).toBe(0);
    expect((await opt()).habits).toEqual([]);
    expect(await one("SELECT match_status, match_type, match_kinds, note, habit_id FROM bank_transactions WHERE id = $1", [t.id])).toEqual({ match_status: "pending", match_type: null, match_kinds: [], note: null, habit_id: null });
    expect((await one("SELECT count(*)::int c FROM bank_tx_allocations WHERE transaction_id = $1", [t.id])).c).toBe(0);
  });

  it("손으로 적어 둔 대출 기록이 있으면 알려 주고, 이으면 되돌릴 때 기록은 남는다", async () => {
    const L = (await one("SELECT id FROM loans LIMIT 1")).id;
    const e = (await db.as(CLERK, "SELECT add_loan_event($1::jsonb) id", [JSON.stringify({ loan_id: L, kind: "이자", event_date: "2026-10-10", amount: 37_500 })]))[0].id;
    const t = await tx("out", 37_500, "2026-10-12", "대출이자");
    const cand = (await db.as(CLERK, "SELECT bank_outflow_candidates(ARRAY[$1]::uuid[]) r", [t.id]))[0].r[t.id];
    expect(cand.loan_events).toMatchObject([{ id: e, kind: "이자" }]);
    expect(await db.refused(() => mix(CLERK, t.id, [{ kind: "loan_interest", loan_id: L, amount: 37_500 }]))).toContain("bank_duplicate");
    await mix(CLERK, t.id, [{ kind: "loan_interest", loan_event_id: e, amount: 37_500 }]);
    expect((await one("SELECT count(*)::int c FROM loan_events WHERE loan_id = $1 AND kind = '이자'", [L])).c).toBe(1);
    await revert(t.id);
    expect(await one("SELECT bank_transaction_id b FROM loan_events WHERE id = $1", [e])).toEqual({ b: null });
  });

  it("어음: 남은 돈과 같아야 갚은 것으로 되고, 되돌리면 다시 남은 어음", async () => {
    const b = uid(701);
    await db.exec(`INSERT INTO yanmar_bills (id, branch, amount, bill_no, due_on) VALUES ('${b}', '장흥', 5000000, 'B-0001', '2026-11-20')`);
    const t = await tx("out", 5_000_000, "2026-11-20", "어음결제");
    const cand = (await db.as(CLERK, "SELECT bank_outflow_candidates(ARRAY[$1]::uuid[]) r", [t.id]))[0].r[t.id];
    expect(cand.bills).toMatchObject([{ id: b }]);
    expect(await db.refused(() => mix(CLERK, t.id, [{ kind: "bill", bill_id: b, amount: 4_000_000 }, { kind: "other", note: "나머지", amount: 1_000_000 }]))).toContain("남은 돈");
    await mix(CLERK, t.id, [{ kind: "bill", bill_id: b, amount: 5_000_000 }]);
    expect(await one("SELECT settled_on::text s FROM yanmar_bills WHERE id = $1", [b])).toEqual({ s: "2026-11-20" });
    expect(await db.refused(() => db.as(CLERK, "SELECT set_yanmar_bill_settled($1, NULL)", [b]))).toContain("먼저 되돌려");
    await revert(t.id);
    expect(await one("SELECT settled_on s, settled_note n, bank_transaction_id b FROM yanmar_bills WHERE id = $1", [b])).toEqual({ s: null, n: null, b: null });
  });

  it("월급은 급여 권한이 없으면 이름도 금액도 안 보이고, 지출로도 안 들어간다", async () => {
    const t = await tx("out", 2_700_000, "2026-11-25", "직원C");
    await mix(CLERK, t.id, [{ kind: "payroll", amount: 2_700_000, period: "2026-11" }]);
    expect((await one("SELECT count(*)::int c FROM expenses")).c).toBe(0);
    expect(await db.as(CLERK, "SELECT id FROM bank_transactions WHERE id = $1", [t.id])).toEqual([]);
    expect(await db.as(CLERK, "SELECT id FROM bank_tx_allocations WHERE transaction_id = $1", [t.id])).toEqual([]);
    const hidden = (await db.as(CLERK, "SELECT bank_hidden_payroll('2026-11-01', '2026-11-30') r"))[0].r;
    expect(hidden).toHaveLength(1);
    expect(JSON.stringify(hidden)).not.toMatch(/2700000|직원C/);
    expect((await db.as(ADMIN, "SELECT amount FROM bank_transactions WHERE id = $1", [t.id]))).toHaveLength(1);
    expect((await db.as(CLERK, "SELECT bank_outflow_options() r"))[0].r.habits.filter((h: Row) => h.kind === "payroll")).toEqual([]);
    const out = (await db.as(CLERK, "SELECT bank_flow_export('2026-11-01', '2026-11-30') r"))[0].r;
    expect(JSON.stringify(out)).not.toMatch(/2700000|직원C/); // 그날 한 사람뿐이면 합계가 곧 그 사람 월급
    expect(out.payroll_hidden).toBe(1);
    const full = (await db.as(ADMIN, "SELECT bank_flow_export('2026-11-01', '2026-11-30') r"))[0].r;
    expect(full.rows.find((r: Row) => r.kind === "payroll")).toMatchObject({ amount: 2_700_000, party: "", n: 1 });
    expect(full.payroll_hidden).toBe(0);
    // 같은 이름이 다시 나오면 추천은 해 준다 (그 줄에 이미 이름이 보이므로)
    const t2 = await tx("out", 2_700_000, "2026-12-24", "직원C");
    expect((await db.as(CLERK, "SELECT bank_outflow_options() r"))[0].r.habits.filter((h: Row) => h.kind === "payroll")).toHaveLength(1);
    expect((await db.as(CLERK, "SELECT bank_outflow_candidates(ARRAY[$1]::uuid[]) r", [t2.id]))[0].r[t2.id].staff).toBe(true);
    // 같은 달 같은 사람에게 두 번이면 알려 준다
    expect(await db.refused(() => mix(CLERK, t2.id, [{ kind: "payroll", amount: 2_700_000, period: "2026-11" }]))).toContain("bank_duplicate");
    // 남이 월급으로 정리한 줄은 급여 권한 없이 되돌려 볼 수 없다
    await mix(ADMIN, t2.id, [{ kind: "payroll", amount: 2_700_000, period: "2026-12" }]);
    expect(await db.refused(() => revert(t2.id))).toContain("급여를 보는 사람");
    await revert(t2.id, ADMIN);
    await revert(t.id);
    expect(await db.as(CLERK, "SELECT id FROM bank_transactions WHERE id = $1", [t.id])).toHaveLength(1);
  });

  it("세금은 무엇인지 골라야 하고, 이미 지출로 적은 돈이면 알려 준다", async () => {
    const t = await tx("out", 880_000, "2026-11-10", "국민연금공단");
    expect(await db.refused(() => mix(CLERK, t.id, [{ kind: "tax", amount: 880_000, period: "2026-10" }]))).toContain("무슨 세금");
    await db.exec("INSERT INTO expenses (id, expense_date, vendor, category, description, amount, payment_method, source) VALUES ('" + uid(801) + "', '2026-11-11', '국민연금', '보험료', '10월분', 880000, '계좌이체', 'manual')");
    expect(await db.refused(() => mix(CLERK, t.id, [{ kind: "tax", label: "국민연금", amount: 880_000, period: "2026-10" }]))).toContain("bank_duplicate");
    await mix(CLERK, t.id, [{ kind: "tax", label: "국민연금", amount: 880_000, period: "2026-10" }], { force: true });
    expect((await one("SELECT label, period FROM bank_tx_allocations WHERE transaction_id = $1", [t.id]))).toEqual({ label: "국민연금", period: "2026-10" });
    await revert(t.id);
    // 그 지출과 잇기
    await mix(CLERK, t.id, [{ kind: "expense", expense_ids: [uid(801)] }]);
    expect((await one("SELECT match_type FROM bank_transactions WHERE id = $1", [t.id])).match_type).toBe("expense");
    await revert(t.id);
    expect((await one("SELECT count(*)::int c FROM expenses WHERE id = $1 AND bank_transaction_id IS NULL", [uid(801)])).c).toBe(1);
  });

  it("급여·세금 쪽 「낼 것」이 있으면 골라 잇고, 되돌리면 그쪽도 풀린다", async () => {
    await db.exec(`CREATE TABLE zz_pay (id uuid primary key, amount bigint, paid uuid);
      INSERT INTO zz_pay VALUES ('${uid(901)}', 1230000, NULL);
      CREATE FUNCTION _bank_targets_zzpay() RETURNS TABLE(ref_id uuid, kind text, title text, amount bigint, due_on date, company_id uuid) LANGUAGE sql STABLE AS $f$ SELECT id, 'payroll', '11월 월급 (직원C)', amount, DATE '2026-11-25', NULL::uuid FROM public.zz_pay WHERE paid IS NULL $f$;
      CREATE FUNCTION _bank_target_apply_zzpay(p_ref uuid, p_tx uuid, p_amount bigint, p_undo boolean) RETURNS void LANGUAGE sql AS $f$ UPDATE public.zz_pay SET paid = CASE WHEN p_undo THEN NULL ELSE p_tx END WHERE id = p_ref $f$;
      INSERT INTO bank_target_sources (key, label) VALUES ('zzpay', '월급'), ('zznone', '아직 없음');`);
    const t = await tx("out", 1_230_000, "2026-11-25", "직원C 급여");
    const c = (await db.as(CLERK, "SELECT bank_outflow_candidates(ARRAY[$1]::uuid[]) r", [t.id]))[0].r[t.id];
    expect(c.targets).toMatchObject([{ source: "zzpay", ref: uid(901), kind: "payroll", title: "월급" }]);
    const list = (await db.as(CLERK, "SELECT bank_outflow_targets($1) r", [t.id]))[0].r;
    expect(list.targets).toMatchObject([{ same: true, amount: null, title: "월급" }]);
    await mix(CLERK, t.id, [{ kind: "payroll", amount: 1_230_000, target_source: "zzpay", target_ref: uid(901) }]);
    expect((await one("SELECT paid FROM zz_pay")).paid).toBe(t.id);
    expect(await db.refused(() => db.as(CLERK, "SELECT _bank_target_apply('zzpay', $1, $1, 1, true)", [uid(901)]))).toContain("permission denied");
    await revert(t.id);
    expect((await one("SELECT paid FROM zz_pay")).paid).toBeNull();
    await db.exec("DELETE FROM bank_target_sources");
  });

  it("세무 달력의 낼 돈과 이으면 거기도 「냄」이 되고, 되돌리면 같이 풀린다", async () => {
    await db.exec("INSERT INTO bank_target_sources (key, label) VALUES ('tax', '세금') ON CONFLICT DO NOTHING");
    const task = (await one("INSERT INTO tax_tasks (rule_key, period_key, title, due_on, state, amount) VALUES ('vat_test', '2026-2', '부가세 확정신고', '2026-11-25', '신고됨', 880000) RETURNING id")).id;
    const state = async () => (await one("SELECT state FROM tax_tasks WHERE id = $1", [task])).state;
    const t = await tx("out", 880_000, "2026-11-24", "국세청");
    const c = (await db.as(CLERK, "SELECT bank_outflow_candidates(ARRAY[$1]::uuid[]) r", [t.id]))[0].r[t.id];
    expect(c.targets).toMatchObject([{ source: "tax", ref: task, kind: "tax", title: "부가세 확정신고" }]);
    await mix(CLERK, t.id, [{ kind: "tax", label: "부가세", amount: 880_000, target_source: "tax", target_ref: task }]);
    expect(await state()).toBe("냄");
    await revert(t.id);
    expect(await state()).toBe("신고됨");
    await db.exec("DELETE FROM tax_tasks; DELETE FROM bank_target_sources");
  });

  it("급여가 들어간 전산이면 월급 이체 한 번을 급여대장과 잇고, 되돌리면 같이 풀린다", async (ctx) => {
    if (!(await has("payroll_runs"))) return ctx.skip();
    await db.exec("INSERT INTO bank_target_sources (key, label) VALUES ('payroll', '월급·세금보험') ON CONFLICT DO NOTHING");
    const run = (await one("INSERT INTO payroll_runs (company_id, pay_month, pay_date, status) VALUES ($1, '2026-10', '2026-11-02', '확정') RETURNING id", [CORP])).id;
    await db.q("INSERT INTO payroll_slips (run_id, employee_id, emp_name, emp_no, gross, net) SELECT $1, id, name, '00', 2000000, 2000000 FROM (SELECT id, name FROM employees ORDER BY id LIMIT 2) e", [run]);
    const remit = (await one("INSERT INTO payroll_remits (company_id, kind, base_month, due_on, employee_part, company_part) VALUES ($1, '국민연금', '2026-10', '2026-11-10', 180000, 180000) RETURNING id", [CORP])).id;
    const paid = async () => Number((await one("SELECT count(*) c FROM payroll_payments WHERE bank_transaction_id IS NOT NULL")).c);
    const t = await tx("out", 4_000_000, "2026-11-02", "급여이체"), t2 = await tx("out", 360_000, "2026-11-10", "국민연금공단");
    const c = (await db.as(CLERK, "SELECT bank_outflow_candidates(ARRAY[$1, $2]::uuid[]) r", [t.id, t2.id]))[0].r;
    expect(c[t.id].targets).toMatchObject([{ source: "payroll", ref: run, kind: "payroll", title: "월급" }]); // 급여를 못 보면 제목도 「월급」까지만
    expect(c[t2.id].targets).toMatchObject([{ source: "payroll", ref: remit, kind: "tax", title: "10월분 국민연금" }]);
    // 급여를 못 보는 사람에게 한 사람 몫은 고를 목록에도 없다
    expect(JSON.stringify((await db.as(CLERK, "SELECT bank_outflow_targets($1) r", [t.id]))[0].r)).not.toContain("한 사람 몫");
    await mix(CLERK, t.id, [{ kind: "payroll", amount: 4_000_000, period: "2026-10", target_source: "payroll", target_ref: run }]);
    await mix(CLERK, t2.id, [{ kind: "tax", label: "국민연금", period: "2026-10", amount: 360_000, target_source: "payroll", target_ref: remit }]);
    expect(await paid()).toBe(3);
    // 한꺼번에 보낸 이체는 한 사람 금액이 아니므로 세무사 자료에 합계로 나간다
    expect((await db.as(CLERK, "SELECT bank_flow_export('2026-11-02', '2026-11-02') r"))[0].r).toMatchObject({ rows: [{ kind: "payroll", amount: 4_000_000, party: "" }], payroll_hidden: 0 });
    await revert(t.id); await revert(t2.id);
    expect(await paid()).toBe(0);
    await db.exec("DELETE FROM payroll_remits; DELETE FROM payroll_runs; DELETE FROM bank_target_sources");
  });

  it("새 지출을 만들기 전에 한 달 안의 같은 거래처 매입을 알려 준다", async () => {
    await db.as(ADMIN, "SELECT create_purchase($1::jsonb)", [JSON.stringify({ vendor_id: OIL, purchase_date: "2026-10-28", payment_method: "외상", branch: "장흥", source: "manual", items: [{ kind: "기타", name: "경유", quantity: 1, unit_price: 330_000, amount: 330_000 }], total_amount: 330_000 })]);
    const t = await tx("out", 330_000, "2026-11-15", "주유소사");
    const c = (await db.as(CLERK, "SELECT bank_outflow_candidates(ARRAY[$1]::uuid[]) r", [t.id]))[0].r[t.id];
    expect(c.near).toMatchObject([{ type: "purchase", vendor: "주유소사", same: true, method: "외상" }]);
    expect(await db.refused(() => mix(CLERK, t.id, [{ kind: "expense", category: "유류비", vendor: "주유소사", amount: 330_000 }]))).toContain("bank_duplicate");
    await mix(CLERK, t.id, [{ kind: "vendor", vendor_id: OIL, amount: 330_000 }]);
    expect((await one("SELECT match_type FROM bank_transactions WHERE id = $1", [t.id])).match_type).toBe("vendor");
    await revert(t.id);
    expect((await one("SELECT count(*)::int c FROM vendor_payments")).c).toBe(0);
  });

  it("한 출금을 거래처·지출·카드·그 밖으로 섞어 나눈다", async () => {
    const t = await tx("out", 1_000_500, "2026-11-16", "부품상사바");
    await mix(CLERK, t.id, [{ kind: "vendor", vendor_id: VENDOR, amount: 700_000 }, { kind: "expense", category: "수수료", description: "이체 수수료", vendor: "은행가", amount: 500 },
      { kind: "card_settlement", card_id: CARD, amount: 200_000 }, { kind: "owner", amount: 100_000, note: "대표 개인 물품값" }]);
    expect((await one("SELECT match_type, match_kinds FROM bank_transactions WHERE id = $1", [t.id]))).toEqual({ match_type: "other_out", match_kinds: ["vendor", "card_settlement", "owner", "expense"] });
    await revert(t.id);
    expect((await one("SELECT (SELECT count(*) FROM vendor_payments)::int v, (SELECT count(*) FROM expenses WHERE source = 'bank')::int e"))).toEqual({ v: 0, e: 0 });
    expect(await db.refused(() => mix(CLERK, t.id, [{ kind: "owner", amount: 1_000_500 }]))).toContain("무엇 때문인지");
    expect(await db.refused(() => mix(CLERK, t.id, [{ kind: "nope", amount: 1_000_500 }]))).toContain("어떤 돈인지");
  });

  it("계약금: 통장으로 받아 일부만 쓰고, 돌려주고, 되돌린다. 미수금은 쓸 때만 준다", async () => {
    await slip(KIM, 1_500_000, "2026-11-01");
    const before = await owe(KIM);
    const t = await tx("in", 1_000_000, "2026-11-03", "고객가");
    expect(await db.refused(() => settle(CLERK, t.dep!, [{ kind: "advance", customer_id: KIM, amount: 1_000_000 }]))).toContain("무엇을 위한");
    await settle(CLERK, t.dep!, [{ kind: "advance", customer_id: KIM, amount: 1_000_000, purpose: "이앙기 계약금" }]);
    expect(await owe(KIM)).toBe(before);
    expect((await one("SELECT match_type, match_kinds FROM bank_transactions WHERE id = $1", [t.id]))).toEqual({ match_type: "other_in", match_kinds: ["advance"] });
    const [a] = await advances();
    expect(a).toMatchObject({ amount: 1_000_000, left: 1_000_000, bank: true, purpose: "이앙기 계약금" });
    expect(await db.refused(() => db.as(CLERK, "SELECT delete_customer_advance($1)", [a.id]))).toContain("입금 확인");

    const use = (amount: number, extra: Row = {}) => db.as(CLERK, "SELECT use_customer_advance($1::jsonb) r", [JSON.stringify({ customer_id: KIM, amount, on: "2026-11-05", ...extra })]);
    expect(await db.refused(() => use(100, { on: "2026-11-02" }))).toContain("앞선 날");
    await use(600_000, { expect_left: 1_000_000 });
    expect(await db.refused(() => use(600_000, { expect_left: 1_000_000 }))).toContain("advance_changed"); // 두 번 눌림
    expect(await owe(KIM)).toBe(before - 600_000);
    expect((await advances())[0]).toMatchObject({ left: 400_000 });
    expect(await db.refused(() => use(500_000))).toContain("남은 400,000원");
    // 이미 쓴 계약금은 입금을 되돌릴 수 없다
    expect(await db.refused(() => db.as(CLERK, "SELECT revert_bank_deposit($1)", [t.dep]))).toContain("이미 쓰거나 돌려줬어요");

    // 40만 원은 통장에서 돌려준다
    const o = await tx("out", 400_000, "2026-11-08", "고객가"), boss = await tx("out", 300_000, "2026-11-08", "대표가");
    // 받는 사람 이름으로 맡아 둔 계약금·대표 이름을 알아본다
    const cand = (await db.as(CLERK, "SELECT bank_outflow_candidates($1) r", [[o.id, boss.id]]))[0].r;
    expect(cand[o.id]).toMatchObject({ owner: false, advances: [{ id: a.id, customer: "고객가", same: true, refund: null }] });
    expect(cand[boss.id]).toMatchObject({ owner: true, advances: [] });
    expect(await db.refused(() => mix(CLERK, o.id, [{ kind: "advance", advance_id: a.id, amount: 300_000 }]))).toContain("합계");
    await mix(CLERK, o.id, [{ kind: "advance", advance_id: a.id, amount: 400_000 }]);
    const after = (await advances())[0];
    expect(after.left).toBe(0);
    expect(after.moves.map((m: Row) => [m.type, m.amount, m.bank ?? null])).toEqual([["use", 600_000, null], ["refund", 400_000, true]]);
    const refund = after.moves.find((m: Row) => m.type === "refund");
    expect(await db.refused(() => db.as(CLERK, "SELECT undo_advance_refund($1)", [refund.id]))).toContain("먼저 되돌려");
    await revert(o.id);
    expect((await advances())[0].left).toBe(400_000);

    // 쓴 입금을 지우면 저절로 다시 맡아 둔 돈
    const pay = (await advances())[0].moves[0].id;
    await db.as(CLERK, "SELECT delete_customer_payment($1)", [pay]);
    expect(await owe(KIM)).toBe(before);
    expect((await advances())[0].left).toBe(1_000_000);
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [t.dep]);
    expect(await advances()).toEqual([]);
    expect(await one("SELECT match_status s, match_kinds k FROM bank_transactions WHERE id = $1", [t.id])).toEqual({ s: "pending", k: [] });
    expect(await one("SELECT status, others, allocations, customer_id FROM bank_deposits WHERE id = $1", [t.dep])).toEqual({ status: "pending", others: [], allocations: [], customer_id: null });
  });

  it("입금 승인하며 할인: 한 묶음으로 저장되고, 통장에는 받은 돈만, 되돌리면 둘 다 지워진다", async () => {
    await slip(LEE, 1_231_600, "2026-11-12");
    const before = await owe(LEE), t = await tx("in", 1_000_000, "2026-11-13", "고객나");
    const f = (await one("SELECT id FROM finance_records WHERE customer_id = $1 AND source_type = 'ledger' AND merged_into IS NULL", [LEE])).id;
    const approve = (rows: Row[]) => db.as(CLERK, "SELECT approve_bank_deposit($1, $2::jsonb)", [t.dep, JSON.stringify(rows)]);
    expect(await db.refused(() => approve([{ finance_id: f, amount: 1_000_000, discount: before }]))).toContain("입금과 할인을 더해");
    expect(await db.refused(() => approve([{ finance_id: f, amount: 1_000_000, discount: -1 }]))).toContain("할인금액");
    expect(await db.refused(() => approve([{ finance_id: f, amount: 0, discount: 1_000 }]))).toContain("받은 돈");
    await approve([{ finance_id: f, amount: 1_000_000, discount: 231_600 }]);
    expect(await owe(LEE)).toBe(before - 1_231_600);
    const pays = await db.q("SELECT amount::int a, is_discount d, method m, batch_id b, id FROM finance_payments WHERE finance_id = $1 AND paid_date = '2026-11-13' ORDER BY amount DESC", [f]);
    expect(pays.map((p) => [p.a, p.d, p.m])).toEqual([[1_000_000, false, "계좌이체"], [231_600, true, "할인"]]);
    expect(pays[0].b).toBeTruthy(); expect(pays[0].b).toBe(pays[1].b);
    expect(await one("SELECT count(*)::int n, sum(amount)::int s FROM bank_tx_allocations WHERE transaction_id = $1", [t.id])).toEqual({ n: 1, s: 1_000_000 });
    expect(await one("SELECT unallocated_amount::int u, status s FROM bank_deposits WHERE id = $1", [t.dep])).toEqual({ u: 0, s: "approved" });
    expect((await one("SELECT sum(discount_amount)::int s FROM ledger_entries WHERE customer_id = $1 AND kind = 'discount'", [LEE])).s).toBe(231_600);
    // 할인만 따로 지울 수 없다
    expect(await db.refused(() => db.as(CLERK, "SELECT delete_customer_payment($1)", [pays[1].id]))).toContain("입금 확인");
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [t.dep]);
    expect(await owe(LEE)).toBe(before);

    // 나눠 넣을 때도 (일부는 계약금)
    await settle(CLERK, t.dep!, [{ kind: "customer", finance_id: f, amount: 900_000, discount: 1_600 }, { kind: "advance", customer_id: LEE, amount: 100_000, purpose: "계약금" }]);
    expect(await owe(LEE)).toBe(before - 901_600);
    expect((await one("SELECT sum(amount)::int s FROM bank_tx_allocations WHERE transaction_id = $1", [t.id])).s).toBe(1_000_000);
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [t.dep]);
    expect(await owe(LEE)).toBe(before);
    // 예전처럼 할인 없이 보내면 묶음 없이 한 줄
    await approve([{ finance_id: f, amount: 1_000_000 }]);
    expect(await one("SELECT count(*)::int n, count(batch_id)::int b FROM finance_payments WHERE finance_id = $1 AND paid_date = '2026-11-13'", [f])).toEqual({ n: 1, b: 0 });
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [t.dep]);
    await db.as(CLERK, "SELECT delete_ledger_lines($1::jsonb)", [JSON.stringify({ customer_id: LEE, keys: (await db.q("SELECT source_key k FROM ledger_entries WHERE customer_id = $1 AND entry_date = '2026-11-12'", [LEE])).map((r) => r.k), dry: false })]);
  });

  it("입금 후보: 우리 통장끼리 옮긴 돈, 적요에 「계약금」이 있는 고객, 대표 이름을 알아본다", async () => {
    const out = await tx("out", 910_000, "2026-11-20", "개인상사나"), got = await tx("in", 910_000, "2026-11-20", "법인가(주)", ACC2), deal = await tx("in", 910_000, "2026-11-21", "고객가", ACC2), boss = await tx("in", 920_000, "2026-11-21", "대표가");
    await db.q("UPDATE bank_deposits SET raw_text = '계약금' WHERE id = $1", [deal.dep]);
    const cand = async () => (await db.as(CLERK, "SELECT bank_deposit_candidates($1::uuid[]) r", [[got.dep, deal.dep, boss.dep]]))[0].r;
    const c = await cand();
    expect(c[got.dep!]).toMatchObject({ own: "장흥 통장", owner: false, customers: [] });
    expect(c[deal.dep!]).toMatchObject({ customers: [{ id: KIM, name: "고객가" }] });
    expect(c[boss.dep!]).toMatchObject({ own: null, owner: true });
    // 출금 쪽에서 정리하면 입금 줄도 같이 정리된다
    await db.as(CLERK, "SELECT approve_bank_outflow_transfer($1::jsonb)", [JSON.stringify({ tx_id: out.id, pair_tx_id: got.id })]);
    expect((await cand())[got.dep!]).toBeUndefined();
  });

  it("현금 계약금: 같은 금액을 두 번 적으면 알려 주고, 휴지통에서 되살린 입금도 남은 돈을 지킨다", async () => {
    const add = (extra: Row = {}) => db.as(CLERK, "SELECT add_customer_advance($1::jsonb) id", [JSON.stringify({ customer_id: KIM, amount: 500_000, received_on: "2026-11-10", method: "현금", purpose: "트랙터 계약금", ...extra })]);
    const id = (await add())[0].id;
    expect(await db.refused(() => add())).toContain("bank_duplicate");
    expect(await db.refused(() => db.as(STAFF, "SELECT add_customer_advance('{}')"))).toContain("권한");
    expect(await db.refused(() => db.as(CLERK, "INSERT INTO customer_advances (customer_id, received_on, amount, method, purpose) VALUES ($1, '2026-11-10', 1, '현금', 'x')", [KIM]))).toContain("permission denied");
    await db.as(CLERK, "SELECT use_customer_advance($1::jsonb)", [JSON.stringify({ advance_id: id, amount: 500_000, on: "2026-11-12" })]);
    const pay = (await advances())[0].moves[0].id;
    // 방법·금액을 다른 화면에서 바꾸지 못한다
    expect(await db.refused(() => db.q("UPDATE finance_payments SET amount = 600000 WHERE id = $1", [pay]))).toContain("많이 쓸 수 없어요");
    expect(await db.refused(() => db.q("UPDATE finance_payments SET method = '현금' WHERE id = $1", [pay]))).toContain("방법을 바꿀 수 없어요");
    await db.as(CLERK, "SELECT delete_customer_payment($1)", [pay]);
    await db.as(CLERK, "SELECT refund_customer_advance($1::jsonb)", [JSON.stringify({ advance_id: id, amount: 200_000, on: "2026-11-13", method: "현금" })]);
    expect(await db.refused(() => db.as(CLERK, "SELECT restore_last_deleted('finance_payments', $1)", [pay]))).toContain("남은 300,000원");
    await db.as(CLERK, "SELECT undo_advance_refund($1)", [(await advances())[0].moves[0].id]);
    await db.as(CLERK, "SELECT restore_last_deleted('finance_payments', $1)", [pay]);
    expect((await advances())[0].left).toBe(0);
    await db.as(CLERK, "SELECT delete_customer_payment($1)", [pay]);
    await db.as(CLERK, "SELECT delete_customer_advance($1)", [id]);
    expect(await advances()).toEqual([]);
  });

  it("기계 판매에서 계약금 쓰기: 판매와 한 번에 저장되고, 계약금이 모자라면 판매도 안 된다", async () => {
    const m = uid(203), c = uid(105);
    await db.grant(CLERK, "add_machines", "edit_machines");
    await db.exec(`INSERT INTO customers (id, name, phone) VALUES ('${c}', '고객라', '010-0000-0005'); INSERT INTO machines (id, model_name, serial_number, entry_date, machine_type, classification, status, manufacturer) VALUES ('${m}', 'YR8D', 'S-0001', '2026-10-01', '새기계', '이앙기', '재고중', '얀마')`);
    await db.as(CLERK, "SELECT add_customer_advance($1::jsonb)", [JSON.stringify({ customer_id: c, amount: 2_000_000, received_on: "2026-11-01", method: "현금", purpose: "이앙기 계약금", machine_id: m })]);
    const sell = (amount: number) => db.as(CLERK, "SELECT sell_machine_with_advance($1::jsonb) r", [JSON.stringify({ machine_id: m, buyer: { mode: "existing", customer_id: c }, sale_price: 30_000_000, sale_date: "2026-11-20", advance: { amount } })]);
    expect(await db.refused(() => sell(3_000_000))).toContain("남은 2,000,000원");
    expect((await one("SELECT status FROM machines WHERE id = $1", [m])).status).toBe("재고중");
    expect((await sell(2_000_000))[0].r.advance).toMatchObject({ amount: 2_000_000, left: 0 });
    expect(await owe(c)).toBe(28_000_000);
  });

  it("이름을 바꿔 적어도 가까운 매입을 찾고, 고객을 골라 이미 적은 입금을 찾는다", async () => {
    const P = uid(106);
    await db.exec(`INSERT INTO customers (id, name, phone) VALUES ('${P}', '고객바', '010-0000-0006')`);
    const o = await tx("out", 330_000, "2026-11-15", "홍보용 이름");
    expect((await db.as(CLERK, "SELECT bank_near_records($1, '주유소사', 330000) r", [o.id]))[0].r).toMatchObject([{ type: "purchase", same: true }]);
    await slip(P, 90_000, "2026-11-02");
    await db.as(CLERK, "SELECT record_customer_payment($1::jsonb)", [JSON.stringify({ customer_id: P, amount: 90_000, paid_date: "2026-11-20", method: "계좌이체" })]);
    const t = await tx("in", 91_000, "2026-11-20", "고객나");
    const list = (await db.as(CLERK, "SELECT bank_deposit_payments_of($1, $2) r", [t.dep, P]))[0].r;
    expect(list[0]).toMatchObject({ amount: 90_000 });
    await settle(CLERK, t.dep!, [{ kind: "customer", payment_ids: list[0].ids }, { kind: "other", amount: 1_000, note: "더 보낸 돈" }]);
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [t.dep]);
  });

  it("고객을 합치면 맡아 둔 계약금도 같이 옮겨 간다", async () => {
    const S = uid(103), D = uid(104);
    await db.exec(`INSERT INTO customers (id, name, phone) VALUES ('${S}', '고객다', '010-0000-0003'), ('${D}', '고객다', '010-0000-0004')`);
    await db.as(CLERK, "SELECT add_customer_advance($1::jsonb)", [JSON.stringify({ customer_id: S, amount: 300_000, received_on: "2026-11-10", method: "현금", purpose: "콤바인 계약금" })]);
    await db.as(ADMIN, "SELECT merge_customers_named($1::jsonb)", [JSON.stringify({ src: S, dst: D, name: "고객다" })]);
    expect(await advances(D)).toMatchObject([{ left: 300_000 }]);
  });

  it("이미 적은 입금: 새로 만들지 않고 잇고, 되돌리면 짝만 끊긴다", async () => {
    await slip(LEE, 700_000, "2026-11-01");
    const start = await owe(LEE);
    await db.as(CLERK, "SELECT record_customer_payment($1::jsonb)", [JSON.stringify({ customer_id: LEE, amount: 700_000, paid_date: "2026-11-04", method: "계좌이체" })]);
    const t = await tx("in", 700_000, "2026-11-04", "고객나");
    const c = (await db.as(CLERK, "SELECT bank_deposit_candidates(ARRAY[$1]::uuid[]) r", [t.dep]))[0].r[t.dep!];
    expect(c.payments).toMatchObject([{ customer: "고객나", amount: 700_000 }]);
    expect(c).toMatchObject({ customers: [], owner: false, own: null });
    const ids = c.payments[0].ids;
    await settle(CLERK, t.dep!, [{ kind: "customer", payment_ids: ids }]);
    expect((await one("SELECT count(*)::int c FROM finance_payments WHERE finance_id IN (SELECT id FROM finance_records WHERE customer_id = $1)", [LEE])).c).toBe(1);
    expect(await one("SELECT status, allocations->0->>'existing' e FROM bank_deposits WHERE id = $1", [t.dep])).toEqual({ status: "approved", e: "true" });
    expect((await one("SELECT created_record r FROM bank_tx_allocations WHERE transaction_id = $1", [t.id])).r).toBe(false);
    // 이어진 입금은 어디서도 그냥 못 지운다
    expect(await db.refused(() => db.as(CLERK, "SELECT delete_customer_payment($1)", [ids[0]]))).toContain("입금 확인");
    expect(await db.refused(() => db.as(CLERK, "DELETE FROM finance_payments WHERE id = $1", [ids[0]]))).toContain("먼저 되돌려");
    // 같은 입금을 다른 통장 줄과 또 이을 수 없다
    const t2 = await tx("in", 700_000, "2026-11-05", "고객나");
    expect(await db.refused(() => settle(CLERK, t2.dep!, [{ kind: "customer", payment_ids: ids }]))).toContain("이미 다른 통장 입금과");
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [t.dep]);
    expect((await one("SELECT count(*)::int c FROM finance_payments WHERE id = $1", [ids[0]])).c).toBe(1);
    expect(await owe(LEE)).toBe(start - 700_000);
  });

  it("미수금과 계약금을 한 입금에서 나누고, 거래처 환불·대출금·카드사 입금을 정리한다", async () => {
    await slip(LEE, 400_000, "2026-11-06");
    const fin = (await one("SELECT id FROM finance_records WHERE customer_id = $1 AND source_type = 'ledger'", [LEE])).id;
    const t = await tx("in", 500_000, "2026-11-07", "고객나 아들");
    await settle(CLERK, t.dep!, [{ kind: "customer", finance_id: fin, amount: 400_000 }, { kind: "advance", customer_id: LEE, amount: 100_000, purpose: "더 보낸 돈" }]);
    expect(await owe(LEE)).toBe(0);
    expect((await one("SELECT status FROM bank_deposits WHERE id = $1", [t.dep])).status).toBe("other");
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [t.dep]);
    expect(await owe(LEE)).toBe(400_000);

    const v = await tx("in", 90_000, "2026-11-09", "부품상사바");
    await settle(CLERK, v.dep!, [{ kind: "vendor_refund", vendor_id: VENDOR, amount: 90_000, post: true }]);
    expect((await one("SELECT amount::int a, bank_transaction_id b FROM vendor_payments"))).toEqual({ a: -90_000, b: v.id });
    expect(await db.refused(() => db.as(ADMIN, "DELETE FROM vendor_payments"))).toContain("통장");
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [v.dep]);
    expect((await one("SELECT count(*)::int c FROM vendor_payments")).c).toBe(0);

    const L = (await one("SELECT id FROM loans LIMIT 1")).id;
    const m = await tx("in", 2_000_000, "2026-11-11", "은행가");
    await settle(CLERK, m.dep!, [{ kind: "loan_in", loan_id: L, amount: 2_000_000, more: true }]);
    expect(Number((await one("SELECT balance b FROM loans WHERE id = $1", [L])).b)).toBe(12_000_000);
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [m.dep]);
    expect(Number((await one("SELECT balance b FROM loans WHERE id = $1", [L])).b)).toBe(10_000_000);

    const k = await tx("in", 98_000, "2026-11-12", "카드사");
    await settle(CLERK, k.dep!, [{ kind: "card_payout", amount: 98_000, fee: 2_000 }]);
    expect((await db.as(CLERK, "SELECT bank_deposit_options() r"))[0].r.habits).toMatchObject([{ kind: "card_payout" }]);
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [k.dep]);
    expect((await db.as(CLERK, "SELECT bank_deposit_options() r"))[0].r.habits).toEqual([]);
  });

  it("「미수금 아님」은 이유가 있어야 하고, 종류는 화면에서 직접 못 바꾼다", async () => {
    const t = await tx("in", 1_000, "2026-11-13", "모르는분");
    expect(await db.refused(() => db.as(CLERK, "SELECT ignore_bank_deposit($1, '')", [t.dep]))).toContain("이유");
    expect(await db.refused(() => db.as(CLERK, "UPDATE bank_deposits SET status = 'ignored' WHERE id = $1", [t.dep]))).toContain("이유");
    expect(await db.refused(() => db.as(CLERK, "UPDATE bank_deposits SET status = 'other', others = '[{\"kind\":\"other\",\"amount\":1000}]' WHERE id = $1", [t.dep]))).toContain("입금 확인");
    expect(await db.refused(() => settle(CLERK, t.dep!, [{ kind: "other", amount: 1_000 }]))).toContain("무슨 돈인지");
    await db.as(CLERK, "SELECT ignore_bank_deposit($1, '은행 계좌 확인 1원')", [t.dep]);
    expect((await one("SELECT match_type FROM bank_transactions WHERE id = $1", [t.id])).match_type).toBe("none");
    await db.as(CLERK, "SELECT revert_bank_deposit($1)", [t.dep]);
  });

  it("권한이 없거나 마감한 날짜면 막힌다", async () => {
    const o = await tx("out", 10_000, "2026-02-03", "세무서"), i = await tx("in", 10_000, "2026-02-03", "보험사");
    expect(await db.refused(() => mix(STAFF, o.id, [{ kind: "other", amount: 10_000, note: "모름" }]))).toContain("권한");
    expect(await db.refused(() => settle(STAFF, i.dep!, [{ kind: "insurance", amount: 10_000 }]))).toContain("권한");
    expect(await db.refused(() => db.as(STAFF, "SELECT revert_bank_deposit($1)", [i.dep]))).toContain("권한");
    expect(await db.refused(() => db.as(STAFF, "SELECT bank_flow_export('2026-01-01', '2026-02-01')"))).toContain("권한");
    expect(await db.refused(() => db.as(STAFF, "SELECT bank_outflow_targets($1)", [o.id]))).toContain("권한");
    const adv = (await db.as(CLERK, "SELECT add_customer_advance($1::jsonb) id", [JSON.stringify({ customer_id: KIM, amount: 70_000, received_on: "2026-02-04", method: "현금", purpose: "예약금" })]))[0].id;
    await db.exec("UPDATE ledger_settings SET closed_through = '2026-02-28', closed_at = now() WHERE id = 1");
    expect(await db.refused(() => mix(CLERK, o.id, [{ kind: "other", amount: 10_000, note: "모름" }]))).toContain("accounting_closed");
    expect(await db.refused(() => settle(CLERK, i.dep!, [{ kind: "insurance", amount: 10_000 }]))).toContain("accounting_closed");
    expect(await db.refused(() => db.as(CLERK, "SELECT ignore_bank_deposit($1, '이유')", [i.dep]))).toContain("accounting_closed");
    expect(await db.refused(() => db.as(CLERK, "SELECT delete_customer_advance($1)", [adv]))).toContain("accounting_closed");
    expect(await db.refused(() => db.as(CLERK, "SELECT add_customer_advance($1::jsonb)", [JSON.stringify({ customer_id: LEE, amount: 1_000, received_on: "2026-02-05", method: "현금", purpose: "예약금" })]))).toContain("accounting_closed");
    await db.exec("UPDATE ledger_settings SET closed_through = NULL, closed_at = NULL WHERE id = 1");
  });

  it("월말 마감이 새 종류를 알고, 세무사 자료에 새 줄이 나간다", async () => {
    const t = await tx("out", 55_000, "2026-03-03", "모름");
    await mix(CLERK, t.id, [{ kind: "other", amount: 25_000, note: "확인 중" }, { kind: "loan_interest", amount: 30_000 }]);
    const p = (await db.as(CLERK, "SELECT accounting_close_preview('2026-06-30') r"))[0].r.checks;
    expect(p).toMatchObject({ bank_ask: 1, bank_loose: 1, advances_old: 1 });
    const f = (await db.as(CLERK, "SELECT flow_open('month_close', '2026-06', '6월') id"))[0].id;
    const s = (await db.as(CLERK, "SELECT flow_state($1) s", [f]))[0].s.steps[0];
    expect(s.warn.map((w: Row) => w.url)).toEqual(["/bank?tab=tx", "/bank?tab=tx", "/receivables?tab=advance"]);
    const out = (await db.as(CLERK, "SELECT bank_flow_export('2026-02-01', '2026-03-31') r"))[0].r;
    expect(out.rows.map((r: Row) => [r.kind, r.amount])).toEqual([["loan_interest", 30_000], ["other", 25_000]]);
    expect(out.advances).toMatchObject([{ customer: "고객가", amount: 70_000, method: "현금" }]);
  });

  it("같은 마이그레이션을 다시 돌려도 자료가 그대로다", async () => {
    const { readFileSync } = await import("node:fs");
    const snap = () => one("SELECT (SELECT count(*) FROM bank_tx_allocations)::int a, (SELECT count(*) FROM customer_advances)::int c, (SELECT count(*) FROM bank_party_habits)::int h");
    const before = await snap();
    await db.exec(readFileSync("drizzle/migrations/0146_bank_money_places.sql", "utf8"));
    await db.exec("SET search_path = public, extensions;");
    expect(await snap()).toEqual(before);
  });
});
