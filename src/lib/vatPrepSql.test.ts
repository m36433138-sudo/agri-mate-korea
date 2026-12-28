import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";

const [A, B, C] = [uid(21), uid(22), uid(23)];
const [TAXED, ZERO] = [uid(101), uid(102)];
const K = "2026h2";

describe.skipIf(!hasFullDb)("부가세 준비 · 세무 달력 (0149)", () => {
  let db: FullDb;
  const slip = async (customer: string, lines: Row[], on = "2026-08-10") =>
    (await db.as(ADMIN, "SELECT post_ledger_slip($1) id", [JSON.stringify({ customer_id: customer, entry_date: on, branch: "장흥", lines })]))[0].id as string;
  const invoice = async (v: Row) => (await db.q(`INSERT INTO tax_invoices (company_id, direction, tax_type, write_date, counterparty_name, counterparty_biz_no, customer_id, supply_amount, vat_amount, total_amount) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::bigint,$9::bigint,$8::bigint+$9::bigint) RETURNING id`,
    [v.co ?? A, v.dir ?? "purchase", v.tax ?? "과세", v.on ?? "2026-09-10", v.name ?? "거래처", v.no ?? null, v.customer ?? null, v.supply, v.vat ?? 0]))[0].id as string;
  const expense = async (v: Row) => (await db.q(`INSERT INTO expenses (expense_date, vendor, category, description, amount, vat, payment_method, branch) VALUES ($1, '가게', $2, '시험', $3, $4, $5, $6) RETURNING id`,
    [v.on ?? "2026-08-05", v.category ?? "소모품", v.amount, v.vat, v.method ?? "법인카드", v.branch ?? "장흥"]))[0].id as string;
  const ready = async (co = A, who = CLERK) => (await db.as(who, "SELECT vat_ready($1, $2) j", [co, K]))[0].j as Row;
  const cal = async (a: string, b: string) => (await db.as(CLERK, "SELECT tax_calendar($1, $2) j", [a, b]))[0].j as Row;
  const profile = (v: Row) => db.as(CLERK, "SELECT save_tax_profile($1)", [JSON.stringify(v)]);
  const task = (v: Row, who = CLERK) => db.as(who, "SELECT save_tax_task($1) id", [JSON.stringify(v)]);

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_accounting", "manage_purchases", "manage_expenses");
    await db.exec(`INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-07-01') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-07-01';
      INSERT INTO companies (id, company_name, business_number, sort_order, entity_type) VALUES ('${A}', '법인가(주)', '123-81-00012', 1, 'corp'), ('${B}', '법인나(주)', '123-81-00020', 2, 'corp'), ('${C}', '개인상사다', '123-04-00039', 3, 'sole');
      INSERT INTO customers (id, name, phone, branch, tax_type) VALUES ('${TAXED}', '과세가', '010-0000-0101', '장흥', '과세'), ('${ZERO}', '영세나', '010-0000-0102', '장흥', '영세');
      INSERT INTO bank_accounts (id, company_id, branch, nickname, account_number_masked, account_number_hash, opening_date) VALUES ('${uid(401)}', '${A}', '장흥', '장흥 통장', '301-****-01', 'h1', '2026-07-01');`);
    await db.as(ADMIN, "SELECT save_company_rules($1)", [JSON.stringify({ rows: ["부품 판매", "수리", "매입", "지출"].flatMap((scope) => [{ scope, branch: "장흥", company_id: A }, { scope, branch: "강진", company_id: B }]) })]);
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("손으로 계산한 값과 같다: 3,000,000 − (5,200,000 + 150,000 − 80,000) = −2,270,000", async () => {
    // 과세 매출 공급가 3천만 = 계산서 끊은 2천만 + 안 끊은 1천만
    await slip(TAXED, [{ name: "기대", qty: 1, unit_price: 22_000_000, part_code: "T-1" }]);
    await slip(TAXED, [{ name: "부품", qty: 1, unit_price: 11_000_000, part_code: "T-2" }], "2026-11-02");
    await slip(ZERO, [{ name: "부품", qty: 2, unit_price: 400_000, part_code: "T-3" }, { name: "공임", qty: 1, unit_price: 200_000 }]);
    await invoice({ dir: "sales", name: "과세가", customer: TAXED, supply: 20_000_000, vat: 2_000_000 });
    await invoice({ supply: 52_000_000, vat: 5_200_000 });
    await invoice({ co: B, supply: 9_000_000, vat: 900_000 }); // 다른 사업자 것은 안 섞인다
    await expense({ amount: 770_000, vat: 70_000 });
    await expense({ amount: 880_000, vat: 80_000, category: "접대" });
    const j = await ready();
    expect(j).toMatchObject({ out_vat: 3_000_000, in_vat: 5_270_000, diff: -2_270_000, has_rules: true, unknown: 0, zero_book: 1_000_000, farm_n: 1 });
    expect(j.sales.tax).toEqual({ n: 1, supply: 20_000_000, vat: 2_000_000 });
    expect(j.loose).toMatchObject({ n: 1, supply: 10_000_000, vat: 1_000_000 });
    expect(j.buys).toMatchObject({ card: { n: 2, vat: 150_000 }, no_deduct: 80_000, no_deduct_n: 1, ask_n: 0, open: 1 });
  });

  it("계산서 없는 매입은 공제에서 빠지고 따로 보인다. 음수 수정 계산서는 줄인다", async () => {
    await expense({ amount: 1_100_000, vat: 100_000, method: "계좌이체" });
    let j = await ready();
    expect(j.in_vat).toBe(5_270_000);
    expect(j.buys.only_book).toEqual({ n: 1, vat: 100_000 });
    const minus = await invoice({ supply: -1_000_000, vat: -100_000 });
    j = await ready();
    expect(j.in_vat).toBe(5_170_000);
    await db.q("DELETE FROM tax_invoices WHERE id = $1", [minus]);
  });

  it("계산서와 이은 지출은 한 번만 세고, 접대로 고치면 그만큼 공제에서 빠진다", async () => {
    const i = await invoice({ supply: 1_000_000, vat: 100_000, name: "식당" }), e = await expense({ amount: 1_100_000, vat: 100_000, method: "계좌이체", on: "2026-09-10" });
    await db.q("INSERT INTO tax_invoice_links (invoice_id, target_type, target_id, allocated_amount) VALUES ($1, 'expense', $2, 1100000)", [i, e]);
    expect(await ready()).toMatchObject({ in_vat: 5_370_000 });
    await db.as(CLERK, "SELECT set_expense_proof($1)", [JSON.stringify({ ids: [e], deductible: false, reason: "접대" })]);
    const j = await ready();
    expect(j.in_vat).toBe(5_270_000);
    expect(j.buys).toMatchObject({ no_deduct: 180_000, no_deduct_n: 2 });
    await db.q("DELETE FROM tax_invoice_links WHERE invoice_id = $1", [i]); await db.q("DELETE FROM expenses WHERE id = $1", [e]); await db.q("DELETE FROM tax_invoices WHERE id = $1", [i]);
    expect(await ready()).toMatchObject({ in_vat: 5_270_000 });
  });

  it("사업자끼리 끊은 계산서는 세액에는 넣고 고객 비교에서는 뺀다", async () => {
    const i = await invoice({ dir: "sales", supply: 500_000, vat: 50_000, name: "법인나(주)", no: "1238100020" });
    const j = await ready();
    expect(j.out_vat).toBe(3_050_000);
    expect(j.sales.inter).toEqual({ n: 1, supply: 500_000, vat: 50_000 });
    expect(j.sales.no_customer).toBe(0);
    await db.q("DELETE FROM tax_invoices WHERE id = $1", [i]);
  });

  it("권한 없는 사람은 못 본다", async () => {
    for (const sql of [`vat_ready('${A}', '${K}')`, `vat_detail('${A}', '${K}')`, "zero_rate_sales(null, '2026-07-01', '2026-12-31')", "tax_calendar('2027-01-01', '2027-02-01')"]) expect(await db.refused(() => db.as(STAFF, `SELECT ${sql}`))).toContain("권한");
    expect(await db.as(STAFF, "SELECT * FROM customer_farm_proofs")).toEqual([]);
    expect(await db.refused(() => task({ company_id: A, rule_key: "vat", period_key: K, state: "신고됨", amount: 1 }, STAFF))).toContain("권한");
    expect(await db.refused(() => db.as(ADMIN, "SELECT _vat_ready($1, '2026-07-01', '2026-12-31', $2)", [A, K]))).toContain("permission denied");
  });

  describe("영세율", () => {
    const lines = async () => (await db.q("SELECT item_name, tax_type, vat_amount::int v FROM ledger_entries WHERE customer_id = $1 AND kind = 'sale' ORDER BY entry_date, item_name", [ZERO]));
    const rule = (v: Row, who = ADMIN) => db.as(who, "SELECT save_zero_rate_rule($1) n", [JSON.stringify(v)]);
    it("처음에는 지금과 똑같고 세무사 확인 전이다", async () => {
      expect(await lines()).toEqual([{ item_name: "공임", tax_type: "영세", v: 0 }, { item_name: "부품", tax_type: "영세", v: 0 }]);
      expect((await ready()).zero_unconfirmed).toBe(6);
      await rule({ item_class: "부품 판매", zero_ok: true, basis: "세무사 확인" }); // 값이 그대로면 근거만 적힌다
      expect((await ready()).zero_unconfirmed).toBe(5);
    });
    it("공임을 과세로 바꾸면 그날부터만 바뀌고, 다시 바꾸면 처음과 같다", async () => {
      await slip(ZERO, [{ name: "공임", qty: 1, unit_price: 110_000 }, { name: "부품", qty: 1, unit_price: 50_000, part_code: "T-9" }], "2026-10-05");
      expect(await db.refused(() => rule({ item_class: "공임", zero_ok: false, basis: "세무사 확인", valid_from: "2026-10-01" }, CLERK))).toContain("관리자");
      expect(await db.refused(() => rule({ item_class: "공임", zero_ok: false, valid_from: "2026-10-01" }))).toContain("확인한 내용");
      await rule({ item_class: "공임", zero_ok: false, basis: "세무사 확인", valid_from: "2026-10-01" });
      expect(await lines()).toEqual([{ item_name: "공임", tax_type: "영세", v: 0 }, { item_name: "부품", tax_type: "영세", v: 0 }, { item_name: "공임", tax_type: "과세", v: 10_000 }, { item_name: "부품", tax_type: "영세", v: 0 }]);
      await slip(ZERO, [{ name: "공임", qty: 1, unit_price: 220_000 }], "2026-10-06"); // 새 줄도 규칙대로
      expect((await lines()).at(-1)).toEqual({ item_name: "공임", tax_type: "과세", v: 20_000 });
      await rule({ item_class: "공임", zero_ok: true, basis: "다시 확인", valid_from: "2026-10-01" });
      expect((await lines()).every((l) => l.tax_type === "영세" && l.v === 0)).toBe(true);
    });
    it("마감한 날부터로는 못 바꾼다", async () => {
      await db.as(ADMIN, "SELECT set_accounting_close('2026-10-31', null)");
      expect(await db.refused(() => rule({ item_class: "출장비", zero_ok: false, basis: "세무사 확인", valid_from: "2026-10-15" }))).toContain("accounting_closed");
      await db.as(ADMIN, "SELECT set_accounting_close(null, '시험 되돌리기')");
    });
    it("농민 확인: 넣으면 빠지고, 고객을 합치면 따라가고, 번호는 가려진다", async () => {
      const add = async (id: string, v: Row = {}) => (await db.as(CLERK, "SELECT save_farm_proof($1) id", [JSON.stringify({ customer_id: id, kind: "농업경영체 등록", checked_on: "2026-07-01", ...v })]))[0].id;
      const old = await add(ZERO, { valid_until: "2026-07-31", memo: "번호 900101-1234567 적힌 등록증" });
      expect((await db.q("SELECT memo FROM customer_farm_proofs WHERE id = $1", [old]))[0].memo).not.toContain("1234567");
      expect((await ready()).farm_n).toBe(1); // 유효기간이 지났다
      await db.exec(`INSERT INTO customers (id, name, phone, branch, tax_type) VALUES ('${uid(109)}', '영세나', '010-0000-0109', '장흥', '영세')`);
      await add(uid(109));
      await db.as(null, "SELECT merge_customers($1, $2)", [uid(109), ZERO], "service_role");
      expect((await ready()).farm_n).toBe(0);
      const z = (await db.as(CLERK, "SELECT zero_rate_sales($1, '2026-07-01', '2026-12-31') j", [A]))[0].j;
      expect(z.people).toEqual([expect.objectContaining({ id: ZERO, proof: true, supply: 1_380_000 })]);
      expect(z.monthly.find((m: Row) => m.ym === "2026-08" && m.cls === "부품 판매")).toMatchObject({ n: 1, qty: 2, supply: 800_000 });
      expect(z.proofs).toHaveLength(2);
      expect((await db.as(CLERK, "SELECT delete_farm_proof($1) p", [old]))[0].p).toBeNull();
      expect(await db.refused(() => db.as(CLERK, "SELECT delete_farm_proof($1)", [old]))).toContain("이미");
    });
  });

  describe("세무 달력", () => {
    const due = (j: Row, rule: string, co: string | null = A) => j.items.filter((i: Row) => i.rule_key === rule && i.company_id === co).map((i: Row) => i.due_on);
    it("2027년 기한이 국세청 일정과 같다 (휴일이면 다음 영업일)", async () => {
      for (const co of [A, B]) await profile({ company_id: co, vat_prelim: "예정신고", withholding: "매월", sincere: false });
      await profile({ company_id: C, withholding: "반기", sincere: true });
      const j = await cal("2027-01-01", "2027-12-31");
      expect(due(j, "withholding")).toEqual(["2027-01-11", "2027-02-10", "2027-03-10", "2027-04-12", "2027-05-10", "2027-06-10", "2027-07-12", "2027-08-10", "2027-09-10", "2027-10-12", "2027-11-10", "2027-12-10"]);
      expect(due(j, "withholding", C)).toEqual(["2027-01-11", "2027-07-12"]);
      expect(due(j, "vat")).toEqual(["2027-01-25", "2027-07-26"]);
      expect(due(j, "vat_pre")).toEqual(["2027-04-26", "2027-10-25"]);
      expect(due(j, "simple_wage").slice(0, 7)).toEqual(["2027-02-01", "2027-03-02", "2027-03-31", "2027-04-30", "2027-05-31", "2027-06-30", "2027-08-02"]);
      expect(due(j, "wage_report")).toEqual(["2027-03-10"]);
      expect([due(j, "corp_tax"), due(j, "corp_local"), due(j, "corp_mid")]).toEqual([["2027-03-31"], ["2027-04-30"], ["2027-08-31"]]);
      expect([due(j, "sole_income", C), due(j, "sole_mid", C), due(j, "corp_tax", C)]).toEqual([["2027-06-30"], ["2027-11-30"], []]);
      expect(due(j, "invoice_issue", null)[0]).toBe("2027-01-11");
      expect(j.items.find((i: Row) => i.rule_key === "vat" && i.company_id === A)).toMatchObject({ period_key: "2026q4", period_from: "2026-10-01", state: "할 일", amount: null });
      expect(j.items.find((i: Row) => i.rule_key === "vat" && i.company_id === C)).toMatchObject({ period_key: "2026h2", period_from: "2026-07-01" });
    });
    it("모름이면 두 경우를 다 보이고 고르라고 하고, 안 하는 일은 끈다", async () => {
      await profile({ company_id: A, flags: { wage_report: false } });
      const j = await cal("2027-01-01", "2027-03-31");
      expect(j.items.filter((i: Row) => i.rule_key === "withholding" && i.company_id === A && i.due_on === "2027-01-11").map((i: Row) => i.title)).toEqual(["12월 지급분 원천세 · 지방소득세 (매달 내면)", "2026년 하반기 원천세 · 지방소득세 (반기로 내면)"]);
      expect(due(j, "wage_report")).toEqual([]);
      expect(j.items.find((i: Row) => i.rule_key === "vat" && i.company_id === A)).toMatchObject({ period_key: K, ask: "vat_prelim" });
    });
    it("금액 없이 끝낼 수 없고, 다른 사람이 고친 것을 덮어쓰지 않는다", async () => {
      const base = { company_id: A, rule_key: "corp_tax", period_key: "2026" };
      expect(await db.refused(() => task({ ...base, state: "신고됨" }))).toContain("금액");
      await task({ ...base, state: "자료 보냄", memo: "메일로" });
      expect(await db.refused(() => task({ ...base, state: "신고됨", amount: 1000 }))).toContain("tax_changed");
      const [{ updated_at }] = (await db.q("SELECT to_json(updated_at) updated_at FROM tax_tasks WHERE rule_key = 'corp_tax'"));
      await task({ ...base, state: "신고됨", amount: 1_000_000, updated_at });
      expect((await db.q("SELECT count(*)::int n FROM tax_tasks WHERE rule_key = 'corp_tax'"))[0].n).toBe(1);
      expect(await db.refused(() => task({ company_id: A, rule_key: "nothing", period_key: "x", state: "할 일" }))).toContain("달력에 없는");
    });
    it("통장 출금과 짝: 나눠 내도 되고, 되돌리면 처음과 같다", async () => {
      const targets = () => db.q("SELECT * FROM _bank_targets_tax()");
      const [t] = await targets();
      expect(t).toMatchObject({ kind: "tax", amount: 1_000_000, company_id: A });
      for (const [i, amount] of [[1, 400_000], [2, 600_000]]) await db.q(`INSERT INTO bank_transactions (id, bank_account_id, direction, amount, occurred_at, tx_date, source, tx_fingerprint) VALUES ($1, $2, 'out', $3, '2027-03-31 01:00+00', '2027-03-31', 'sms', $4)`, [uid(700 + i), uid(401), amount, `f${i}`]);
      const apply = (tx: string, amount: number, undo = false) => db.q("SELECT _bank_target_apply_tax($1, $2, $3, $4)", [t.ref_id, tx, amount, undo]);
      await apply(uid(701), 400_000); await apply(uid(701), 400_000); // 두 번 눌러도 한 번
      expect((await targets())[0].amount).toBe(600_000);
      expect(await db.refused(() => apply(uid(702), 700_000))).toContain("금액보다 많아요");
      await apply(uid(702), 600_000);
      const state = async () => (await db.q("SELECT state, done_on::text FROM tax_tasks WHERE id = $1", [t.ref_id]))[0];
      expect(await state()).toEqual({ state: "냄", done_on: "2027-03-31" });
      expect(await targets()).toEqual([]);
      const [{ updated_at }] = await db.q("SELECT to_json(updated_at) updated_at FROM tax_tasks WHERE id = $1", [t.ref_id]);
      expect(await db.refused(() => task({ company_id: A, rule_key: "corp_tax", period_key: "2026", state: "할 일", updated_at }))).toContain("통장 출금과");
      await apply(uid(702), 0, true); await apply(uid(701), 0, true);
      expect((await state()).state).toBe("신고됨");
      expect((await targets())[0].amount).toBe(1_000_000);
    });
    it("기한 모으기에는 같은 일을 묶어 금액 없이 올린다", async () => {
      const rows = await db.q("SELECT source_id, title, due_on::text, audience FROM _due_feed_tax('2027-01-05', '2027-01-31') ORDER BY due_on, title");
      expect(rows.filter((r) => r.source_id.startsWith("vat:"))).toEqual([{ source_id: "vat:2027-01-25", title: "2026년 2기 부가세 확정신고 · 납부 (사업자 3곳)", due_on: "2027-01-25", audience: "view_accounting" }]);
      expect(rows.filter((r) => r.source_id.startsWith("withholding:"))).toHaveLength(1);
      const all = (await db.as(CLERK, "SELECT due_board(30) j").catch(() => [{ j: null }]))[0].j;
      if (all) expect(JSON.stringify(all)).not.toContain("1000000");
      const custom = (await task({ rule_key: "custom", title: "세무사 만나기", due_on: "2027-01-08" }))[0].id;
      expect((await db.q("SELECT title FROM _due_feed_tax('2027-01-05', '2027-01-31') WHERE source_id LIKE 'custom:%'"))[0].title).toBe("세무사 만나기");
      await db.as(CLERK, "SELECT delete_tax_task($1)", [custom]);
      const [{ id }] = await db.q("SELECT id FROM tax_tasks WHERE rule_key = 'corp_tax'");
      expect(await db.refused(() => db.as(CLERK, "SELECT delete_tax_task($1)", [id]))).toContain("직접 더한");
    });
  });

  describe("부가세 준비 순서", () => {
    let run: string;
    const st = async (who = CLERK) => (await db.as(who, "SELECT flow_refresh($1) s", [run]))[0].s as Row;
    const states = (r: Row) => Object.fromEntries(r.steps.map((s: Row) => [s.key, s.state]));
    const mark = async (key: string, mark = "confirm", note: string | null = null) => (await db.as(CLERK, "SELECT flow_mark($1, $2, $3, $4, $5, $6) s", [run, key, (await st()).steps.find((s: Row) => s.key === key).hash, mark, note, mark === "outside" ? "2027-01-15" : null]))[0].s as Row;
    it("처음부터 끝까지: 홈택스 → 빠진 매입 → 농민 → 공제 → 차이 → 보내기 → 결과", async () => {
      run = (await db.as(CLERK, "SELECT flow_open('vat_prep', $1, '법인가(주) 2026년 2기 부가세', $2, '2027-01-25') id", [K, A]))[0].id;
      expect((await db.as(CLERK, "SELECT flow_open('vat_prep', $1, 'x', $2) id", [K, A]))[0].id).toBe(run);
      expect(await db.refused(() => db.as(CLERK, "SELECT flow_open('vat_prep', $1, 'x', null)", [K]))).toContain("사업자");
      const fuel = await expense({ amount: 55_000, vat: 5_000, category: "유류비" });
      await mark("period"); await mark("hometax");
      expect(states(await st())).toMatchObject({ purchases: "ready", farm: "done", deduct: "waiting" });
      await mark("purchases", "skip", "얀마 기계 매입은 정산서로 확인함");
      expect(states(await st()).deduct).toBe("ready");
      await db.as(CLERK, "SELECT set_expense_proof($1)", [JSON.stringify({ ids: [fuel], deductible: true })]);
      let s = await st();
      expect(s.steps.find((x: Row) => x.key === "compare")).toMatchObject({ state: "ready", facts: { ask: 1, unknown: 1, refund: true } });
      // 부품 번호 없이 공임만 적은 전표는 지점을 몰라 확인 필요로 남는다
      const d = (await db.as(CLERK, "SELECT vat_detail($1, $2) j", [A, K]))[0].j;
      expect(d.diffs).toEqual([expect.objectContaining({ name: "과세가", book_vat: 3_000_000, inv_vat: 2_000_000, reason: null })]);
      expect(d.buys.filter((b: Row) => b.state === "장부에만")).toHaveLength(1);
      await db.as(CLERK, "SELECT set_vat_diff_reason($1)", [JSON.stringify({ company_id: A, period_key: K, customer_id: TAXED, diff: 1_000_000, reason: "카드·현금영수증으로 받음" })]);
      expect((await st()).steps.find((x: Row) => x.key === "compare").facts.ask).toBe(0);
      await mark("compare"); await mark("send", "outside");
      expect(states(await st()).result).toBe("ready");
      await task({ company_id: A, rule_key: "vat", period_key: K, state: "신고됨", amount: -2_275_000, done_on: "2027-01-22" });
      s = await st();
      expect(s.status).toBe("done");
      expect(JSON.stringify(s)).not.toContain("2275000"); // 순서 기록에는 금액이 남지 않는다
    });
    it("신고한 기간의 공제는 못 고치고, 표시를 풀면 고친다", async () => {
      const [{ id }] = await db.q("SELECT id FROM expenses WHERE category = '유류비' LIMIT 1");
      const set = () => db.as(CLERK, "SELECT set_expense_proof($1)", [JSON.stringify({ ids: [id], deductible: false, reason: "승용차" })]);
      expect(await db.refused(set)).toContain("vat_filed");
      expect(await db.refused(() => db.as(ADMIN, "SELECT save_zero_rate_rule($1)", [JSON.stringify({ item_class: "공임", zero_ok: false, basis: "세무사 확인", valid_from: "2026-12-01" })]))).toContain("vat_filed");
      const [{ updated_at }] = await db.q("SELECT to_json(updated_at) updated_at FROM tax_tasks WHERE rule_key = 'vat' AND company_id = $1", [A]);
      await task({ company_id: A, rule_key: "vat", period_key: K, state: "할 일", updated_at });
      await set();
      expect((await st()).status).toBe("doing");
    });
    it("다른 사업자 신고는 막지 않는다", async () => {
      await task({ company_id: B, rule_key: "vat", period_key: K, state: "신고됨", amount: 0 });
      const [{ id }] = await db.q("SELECT id FROM expenses WHERE category = '유류비' LIMIT 1");
      await db.as(CLERK, "SELECT set_expense_proof($1)", [JSON.stringify({ ids: [id], deductible: true })]);
    });
    it("시작할 것을 추천하고, 화면이 열린다", async () => {
      const [{ j }] = await db.as(CLERK, "SELECT flow_board() j");
      expect(j.find((k: Row) => k.key === "vat_prep").can).toBe(true);
      const [{ j: mine }] = await db.as(STAFF, "SELECT flow_board() j");
      expect(mine.some((k: Row) => k.key === "vat_prep")).toBe(false);
    });
  });
});
