// @vitest-environment node
/** 못 받은 돈의 시효 어림 (0155): 표의 숫자, 되살아나지 않는 것, 취소·임대·확정, 합계 = 장부 잔액, 권한 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { addDaysKst, todayKst } from "@/lib/kstDate";

const ON = "2026-12-28", SWITCH = "2026-11-01";
describe.skipIf(!hasFullDb)("시효 어림과 못 받은 돈 기록 (0155)", () => {
  let db: FullDb, n = 700;
  const cust = async (name = "고객가") => { const id = uid(++n); await db.q("INSERT INTO customers (id, name, phone, address) VALUES ($1, $2, '010-0000-0002', '전남')", [id, name]); return id; };
  /** 천년경영(전환 전) 줄 */
  const mj = (c: string, on: string, kind: string, total: number, item = "부품", paid = 0, book = "new") =>
    db.q("INSERT INTO ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_name, total_amount, paid_amount, discount_amount, legacy_customer_code) VALUES ($1, 'mj', $2, $3, $4, $5, $6, $7, $8, 0, '1')", [c, `${book}:${++n}`, book, on, kind, item, total, paid]);
  const slip = async (c: string, on: string, amount: number, name = "부품") =>
    (await db.as(CLERK, "SELECT post_ledger_slip($1::jsonb) r", [JSON.stringify({ customer_id: c, entry_date: on, lines: [{ name, qty: amount < 0 ? -1 : 1, unit_price: Math.abs(amount) }] })]))[0].r;
  const pay = (c: string, on: string, amount: number, method = "현금") => db.as(CLERK, "SELECT record_customer_payment($1::jsonb) r", [JSON.stringify({ customer_id: c, amount, paid_date: on, method })]);
  const refresh = () => db.as(ADMIN, "SELECT refresh_all_customer_accounts()");
  const limits = (c: string | null, on = ON) => db.q("SELECT debtor_id, claim_on::text, title, open_amount::int, years, book_until::text, proof_until::text FROM _receivable_limits($1, $2) ORDER BY claim_on DESC NULLS LAST", [on, c]);
  const ev = (u: string, p: Row) => db.as(u, "SELECT save_debt_event($1::jsonb) r", [JSON.stringify({ on_date: todayKst(), ...p })]);
  const same = async () => expect(await db.q(`SELECT f.customer_id, sum(f.amount - f.paid_amount)::int o, (SELECT sum(l.open_amount)::int FROM _receivable_limits('${ON}', f.customer_id) l) t FROM finance_records f JOIN customers c ON c.id = f.customer_id
    WHERE f.source_type = 'ledger' AND c.account_kind IS DISTINCT FROM 'walkin' GROUP BY 1 HAVING sum(f.amount - f.paid_amount) > 0 AND sum(f.amount - f.paid_amount) <> (SELECT coalesce(sum(l.open_amount), 0) FROM _receivable_limits('${ON}', f.customer_id) l)`)).toEqual([]);

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "manage_receivables", "view_receivables", "add_machines", "edit_machines");
    await db.exec(`INSERT INTO ledger_settings (id, switch_date) VALUES (1, '${SWITCH}') ON CONFLICT (id) DO UPDATE SET switch_date = excluded.switch_date`);
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("기준 표: 잔액을 최근 거래부터 채우고, 장부 기준과 증거 기준을 따로 센다", async () => {
    const c = await cust();
    await mj(c, "2024-03-10", "sale", 800_000, "공임"); await mj(c, "2025-06-01", "sale", 700_000); await mj(c, "2024-05-01", "payment", 0, "입금", 400_000);
    await refresh(); await slip(c, "2026-12-25", 1_200_000); await pay(c, "2026-12-27", 300_000);
    expect((await limits(c)).map((r) => [r.claim_on, r.open_amount, r.book_until, r.proof_until])).toEqual([
      ["2026-12-25", 1_200_000, "2029-12-27", "2029-12-25"], ["2025-06-01", 700_000, "2029-12-27", "2028-06-01"], ["2024-03-10", 100_000, "2029-12-27", "2027-03-10"]]);
    // 잔액 확인서에 서명받으면 증거 기준도 그날부터
    const id = (await ev(CLERK, { customer_id: c, kind: "잔액 확인서", on_date: "2026-12-28", amount: 2_000_000 }))[0].r;
    expect((await limits(c)).map((r) => r.proof_until)).toEqual(["2029-12-28", "2029-12-28", "2029-12-28"]);
    await db.as(CLERK, "SELECT delete_debt_event($1)", [id]);
    expect((await limits(c))[2].proof_until).toBe("2027-03-10");
    await same();
  });
  it("이미 지난 뒤에 받은 돈은 되살린 것으로 세지 않는다", async () => {
    const c = await cust("고객나");
    await mj(c, "2022-01-05", "sale", 500_000); await refresh(); await pay(c, "2026-12-01", 100_000);
    expect(await limits(c)).toMatchObject([{ open_amount: 400_000, book_until: "2025-01-05", proof_until: "2025-01-05" }]);
  });
  it("같은 금액 취소 줄은 지우고, 임대료는 1년, 확정되면 10년", async () => {
    const c = await cust("고객다");
    await slip(c, "2026-11-10", 300_000, "부품 갑"); await slip(c, "2026-11-20", 550_000, "이앙기 임대료"); await slip(c, "2026-12-01", -300_000, "반품");
    expect(await limits(c)).toMatchObject([{ open_amount: 550_000, years: 1, book_until: "2027-11-20" }]);
    await ev(CLERK, { customer_id: c, kind: "확정", on_date: "2026-12-20", proof: "법원" });
    expect(await limits(c)).toMatchObject([{ years: 10, proof_until: "2036-12-20" }]);
    await same();
  });
  it("전기이월만 있어 언제 것인지 모르면 모른다고 한다", async () => {
    const c = await cust("고객라");
    await mj(c, "2025-11-01", "carry", 900_000, "전기이월"); await refresh();
    expect(await limits(c)).toMatchObject([{ claim_on: null, title: "언제 생겼는지 모르는 이월", open_amount: 900_000, proof_until: null }]);
    await mj(c, "2023-05-05", "sale", 600_000, "부품", 0, "old-jh");
    expect((await limits(c)).map((r) => [r.claim_on, r.open_amount])).toEqual([["2023-05-05", 600_000], [null, 300_000]]);
  });
  it("융자금·계약금·할인은 인정한 것으로 세지 않고, 현금은 장부 기준만 늘린다", async () => {
    const c = await cust("고객마");
    await slip(c, "2026-11-05", 1_000_000);
    await pay(c, "2026-12-10", 100_000, "융자금");
    expect((await limits(c))[0]).toMatchObject({ book_until: "2029-11-05", proof_until: "2029-11-05" });
    await pay(c, "2026-12-11", 100_000, "현금");
    expect((await limits(c))[0]).toMatchObject({ book_until: "2029-12-11", proof_until: "2029-11-05" });
  });
  it("미수 함께: 대표가 낸 돈은 거래한 사람의 증거로 세지 않는다", async () => {
    const head = await cust("고객바"), kid = await cust("고객사");
    await slip(kid, "2026-11-05", 1_000_000);
    await db.as(CLERK, "SELECT set_customer_bill_to($1, $2)", [kid, head]);
    await pay(head, "2026-12-15", 200_000);
    const [r] = await limits(head);
    expect(r).toMatchObject({ debtor_id: kid, open_amount: 800_000, book_until: "2029-12-15", proof_until: "2029-11-05" });
    const d = (await db.as(CLERK, "SELECT debt_detail($1) r", [head]))[0].r as Row;
    expect(d.people.map((p: Row) => p.name).sort()).toEqual(["고객바", "고객사"]);
  });
  it("보상 중고 값은 그 판매에서 바로 뺀다", async () => {
    const c = await cust("고객아"), m = uid(990);
    await slip(c, "2026-11-02", 2_000_000);
    await db.q("INSERT INTO machines (id, model_name, serial_number, machine_type, classification, entry_date, manufacturer) VALUES ($1, 'YR08', 'S-990', '새기계', '이앙기', '2026-11-01', '얀마')", [m]);
    await db.as(CLERK, "SELECT sell_machine($1::jsonb)", [JSON.stringify({ machine_id: m, sale_date: "2026-12-20", sale_price: 20_000_000, buyer: { mode: "existing", customer_id: c }, trade_in: { mode: "new", model_name: "YR6D", serial_number: "T-990", classification: "이앙기", manufacturer: "얀마", price: 5_000_000 } })]);
    expect((await limits(c)).map((r) => r.open_amount)).toEqual([15_000_000, 2_000_000]);
    await same();
  });
  it("기록은 두 번 눌러도 한 줄, 앞날은 거절, 합치면 따라간다", async () => {
    const a = await cust("고객자"), b = await cust("고객자"), id = uid(980);
    await slip(a, "2026-11-05", 50_000);
    for (let i = 0; i < 2; i++) await ev(CLERK, { id, customer_id: a, kind: "연락", note: "월말에 준대요", promised_on: addDaysKst(3) });
    expect((await db.q("SELECT count(*)::int c FROM debt_events WHERE customer_id = $1", [a]))[0].c).toBe(1);
    expect(await db.refused(() => ev(CLERK, { customer_id: a, kind: "연락", on_date: addDaysKst(1) }))).toContain("오늘까지");
    expect(await db.refused(() => ev(CLERK, { customer_id: a, kind: "아무거나" }))).toContain("골라 주세요");
    await db.as(ADMIN, "SELECT merge_customers($1, $2)", [a, b]);
    expect((await db.q("SELECT customer_id FROM debt_events WHERE id = $1", [id]))[0].customer_id).toBe(b);
  });
  it("내용증명 뒤 6개월과 가까운 시효가 기한에 이름 없이 뜬다", async () => {
    const c = await cust("고객차"); await slip(c, "2026-11-05", 70_000);
    await ev(CLERK, { customer_id: c, kind: "내용증명", on_date: addDaysKst(-150), ref_no: "R-1" });
    await mj(c, addDaysKst(-3 * 365 + 20), "sale", 10_000); await refresh();
    const rows = await db.as(CLERK, "SELECT source_id, title FROM due_feed(120) WHERE source = 'debt' ORDER BY 1");
    expect(rows.map((r) => r.source_id)).toEqual(["court", "limit"]);
    for (const r of rows) expect(r.title).not.toMatch(/고객[가-하]|원/);
    expect(await db.as(STAFF, "SELECT * FROM due_feed(120) WHERE source = 'debt'")).toEqual([]);
    const l = (await db.as(CLERK, "SELECT debt_list() r"))[0].r as Row;
    expect(l.items.find((x: Row) => x.id === c)).toMatchObject({ name: "고객차", mail: addDaysKst(-150) });
  });
  it("보기만 되는 직원은 못 적고, 권한 없는 사람은 못 본다", async () => {
    const c = await cust("고객카");
    await db.grant(STAFF, "view_receivables");
    expect(((await db.as(STAFF, "SELECT debt_list() r"))[0].r as Row).can).toBe(false);
    expect(await db.refused(() => ev(STAFF, { customer_id: c, kind: "연락" }))).toContain("권한");
    expect(await db.refused(() => db.as(STAFF, "SELECT delete_debt_event($1)", [uid(980)]))).toContain("권한");
    for (const u of [GONE, GUEST]) { expect(await db.refused(() => db.as(u, "SELECT debt_list()"))).toContain("권한"); expect(await db.refused(() => db.as(u, "SELECT debt_detail($1)", [c]))).toContain("권한"); }
    expect(await db.refused(() => db.as(ADMIN, "SELECT * FROM debt_events"))).toContain("permission denied");
    expect(await db.refused(() => db.as(ADMIN, "SELECT * FROM _receivable_limits(current_date)"))).toContain("permission denied");
  });
  it("줄이 많아도 빨리 센다", async () => {
    await db.exec(`INSERT INTO customers (id, name, phone) SELECT ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '손님' || g, '' FROM generate_series(1, 400) g;
      SET session_replication_role = replica;
      INSERT INTO ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_name, total_amount, paid_amount, discount_amount, legacy_customer_code)
      SELECT ('10000000-0000-4000-8000-' || lpad((g % 400 + 1)::text, 12, '0'))::uuid, 'mj', 'bulk:' || g, 'old-jh', DATE '2018-01-01' + (g % 2800), CASE WHEN g % 3 = 0 THEN 'payment' ELSE 'sale' END, '부품', CASE WHEN g % 3 = 0 THEN 0 ELSE 1000 + g % 777 END, CASE WHEN g % 3 = 0 THEN 1500 ELSE 0 END, 0, 'x' FROM generate_series(1, 80000) g;
      INSERT INTO finance_records (customer_id, record_type, source_type, amount, paid_amount) SELECT ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'receivable', 'ledger', 30000 + g, 0 FROM generate_series(1, 400) g;
      SET session_replication_role = origin; ANALYZE ledger_entries; ANALYZE finance_records;`);
    const t = Date.now(); const r = await db.q(`SELECT count(DISTINCT account_id)::int c FROM _receivable_limits('${ON}')`); const ms = Date.now() - t;
    console.info(`시효 계산 8만 줄 ${ms}ms`);
    expect(r[0].c).toBeGreaterThan(399); expect(ms).toBeLessThan(5000); await same();
  });
  it("할 일 목록은 추려서 세도 전부 센 것과 같다 (0170, 0171)", async () => {
    // 1·3·10년 전 무렵의 거래, 입금, 임대료를 고루 둔다. 좁은 기간은 추려서, 넓은 기간은 전부 세는 길로 간다
    for (let i = 0; i < 36; i++) {
      const c = await cust(`비교${i}`), on = addDaysKst(i * 4, new Date(`${[2023, 2023, 2025][i % 3]}-12-20T12:00:00+09:00`));
      await mj(c, on, "sale", 100_000 + i * 1000, i % 3 === 2 ? "트랙터 임대료" : "부품", 0, on < "2025-11-01" ? "old-jh" : "new");
      if (i % 4 === 0) await ev(CLERK, { customer_id: c, kind: "일부 변제", on_date: addDaysKst(i, new Date("2024-01-05T12:00:00+09:00")), proof: "통장", amount: 1000 });
      if (i % 9 === 0) await ev(CLERK, { customer_id: c, kind: "확정", on_date: addDaysKst(i, new Date("2016-12-22T12:00:00+09:00")), proof: "법원" });
      await db.q("INSERT INTO finance_records (customer_id, source_type, record_type, amount, paid_amount) SELECT $1, 'ledger', 'receivable', 90000, 0 WHERE NOT EXISTS (SELECT 1 FROM finance_records WHERE customer_id = $1 AND source_type = 'ledger')", [c]);
    }
    let found = 0;
    for (const [from, days] of [["2026-12-20", 0], ["2026-12-20", 14], ["2026-12-28", 14], ["2027-01-10", 7], ["2027-02-01", 30], ["2026-12-25", 3], ["2026-12-20", 120], ["2028-02-29", 14]] as [string, number][]) {
      const [{ n: all, d }] = await db.q("SELECT count(*)::int n, min(x.d)::text d FROM (SELECT min(proof_until) d FROM _receivable_limits($1::date) WHERE proof_until BETWEEN $1::date AND $1::date + $2::int GROUP BY account_id) x", [from, days]);
      const got = await db.q("SELECT title, due_on::text d FROM _due_feed_debt($1::date, $1::date + $2::int) WHERE source_id = 'limit'", [from, days]);
      expect(got, `${from} +${days}`).toEqual(all ? [{ title: `받을 돈 시효가 가까운 고객 ${all}명 (참고)`, d }] : []); found += all as number;
    }
    expect(found).toBeGreaterThan(20);
  });
});
