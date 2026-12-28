import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { evaluatePromises, payEvents } from "@/lib/promises";
import { isYanmarHq } from "@/lib/partReceipts";
import { todayKst } from "@/lib/kstDate";
import { addDays } from "@/lib/due";

const today = todayKst();
const plus = (n: number) => addDays(today, n);

describe.skipIf(!hasFullDb)("다가오는 기한 · 아침 알림 (0142)", () => {
  let db: FullDb;
  const list = async (u: string, all = false) => (await db.as(u, "SELECT due_list(400, $1) d", [all]))[0].d as Row;
  const titles = async (u: string) => ((await list(u)).items as Row[]).filter((i) => i.kind === "own").map((i) => i.title);
  const save = async (u: string, p: Row) => (await db.as(u, "SELECT save_due_item($1::jsonb) r", [JSON.stringify(p)]))[0].r as Row;
  const status = async (u: string, id: string, s: string, note: string | null = null) => (await db.as(u, "SELECT set_due_status($1, $2, $3) r", [id, s, note]))[0].r as Row;
  const move = async (u: string, id: string, to: string) => (await db.as(u, "SELECT move_due_item($1, $2, '까닭') r", [id, to]))[0].r as Row;
  const claim = (day: string | null = null) => db.as(null, "SELECT * FROM claim_due_digest($1)", [day], "service_role");
  const item = (n: number, x: Row = {}) => ({ id: uid(n), title: `할 일 ${n}`, due_on: plus(3), audience: "staff", people: null, notify_days: 3, ...x });

  beforeAll(async () => {
    db = await openFullDb();
    await db.exec("UPDATE ledger_settings SET switch_date = '2026-11-01' WHERE id = 1; INSERT INTO ledger_settings (id, switch_date) SELECT 1, '2026-11-01' WHERE NOT EXISTS (SELECT 1 FROM ledger_settings);");
    // 세무 달력(0144)이 켜져 있으면 여기 세금 줄은 숨는다. 숨기기 전의 모습과 숨는 것을 여기서 따로 본다
    await db.exec("UPDATE due_sources SET is_active = false WHERE key = 'tax'");
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("표는 직접 못 열고, 퇴사한 사람과 손님은 아무것도 못 한다", async () => {
    for (const t of ["due_items", "due_rules", "due_prefs", "due_alerts"]) expect(await db.refused(() => db.as(ADMIN, `SELECT * FROM ${t}`))).toContain("permission denied");
    for (const u of [GONE, GUEST]) {
      expect(await db.refused(() => list(u))).toContain("직원만");
      expect(await db.refused(() => save(u, item(100)))).toContain("직원만");
      expect(await db.refused(() => db.as(u, "SELECT set_due_digest(false)"))).toContain("직원만");
    }
    for (const f of ["_due_fill(current_date, current_date)", "_promise_views(current_date)", "_mg_sales(current_date)", "claim_due_digest()", "finish_due_digest(null, 0)"]) expect(await db.refused(() => db.as(ADMIN, `SELECT ${f}`)), f).toContain("permission denied");
    expect(await db.refused(() => db.as(CLERK, "SELECT due_rules_list()"))).toContain("관리자만");
    expect(await db.refused(() => db.as(CLERK, "SELECT set_due_rule('vat_final', false)"))).toContain("관리자만");
  });

  it("고른 사람에게만 보이고, 두 번 저장해도 한 줄이다", async () => {
    await save(CLERK, item(101, { title: "나만", people: [CLERK] }));
    await save(CLERK, item(101, { title: "나만 할 일", people: [CLERK] }));
    await save(CLERK, item(102, { title: "직원C가 할 일", people: [STAFF] }));
    await save(CLERK, item(103, { title: "모두 할 일" }));
    expect(await titles(CLERK)).toEqual(expect.arrayContaining(["나만 할 일", "직원C가 할 일", "모두 할 일"])); // 맡긴 것도 적은 사람에게 보인다
    expect(await titles(STAFF)).toEqual(expect.arrayContaining(["직원C가 할 일", "모두 할 일"]));
    expect(await titles(STAFF)).not.toContain("나만 할 일");
    expect(await titles(ADMIN)).toEqual(["모두 할 일"]);
    expect(((await list(ADMIN, true)).items as Row[]).map((i) => i.title)).toContain("나만 할 일");
    expect(((await list(STAFF, true)).items as Row[]).map((i) => i.title)).not.toContain("나만 할 일");
  });

  it("적은 사람과 관리자만 고치고 지우며, 이상한 값은 거절한다", async () => {
    expect(await db.refused(() => save(STAFF, item(103, { title: "바꿈" })))).toContain("적은 사람이나 관리자만");
    expect(await db.refused(() => db.as(STAFF, "SELECT delete_due_item($1)", [uid(103)]))).toContain("적은 사람이나 관리자만");
    expect(await db.refused(() => save(STAFF, item(104, { audience: "admin" })))).toContain("관리자만");
    expect(await db.refused(() => save(CLERK, item(104, { people: [GONE] })))).toContain("일하는 직원만");
    expect(await db.refused(() => save(CLERK, item(104, { title: "  " })))).toContain("100자");
    expect(await db.refused(() => save(CLERK, item(104, { url: "https://evil.example" })))).toContain("전산 화면 주소만");
    expect(await db.refused(() => status(STAFF, uid(101), "done"))).toContain("찾지 못했거나");
    await save(ADMIN, item(103, { title: "모두 할 일(고침)" }));
    await db.as(CLERK, "SELECT delete_due_item($1)", [uid(103)]);
    expect(await titles(STAFF)).toEqual(["직원C가 할 일"]);
  });

  it("매달 되풀이는 끝낼 때 다음 달 것이 생기고(31일은 말일로), 되돌리면 처음과 같다", async () => {
    await db.q("INSERT INTO due_items (id, title, area, audience, legal_on, due_on, repeat, repeat_day, series_id, created_by) VALUES ($1, '월세', '거래처', 'staff', '2099-01-31', '2099-01-31', 'monthly', 31, $1, $2)", [uid(110), CLERK]);
    const before = await db.q("SELECT id, legal_on::text, status, done_on, moves FROM due_items WHERE series_id = $1 ORDER BY legal_on", [uid(110)]);
    const r = await status(CLERK, uid(110), "done", "보냄");
    expect(r).toMatchObject({ status: "done", done_by: "직원B", next_on: "2099-02-28" });
    expect((await status(CLERK, uid(110), "done")).next_on).toBeUndefined(); // 두 번 눌러도 하나
    const rows = await db.q("SELECT id, legal_on::text d, status FROM due_items WHERE series_id = $1 ORDER BY legal_on", [uid(110)]);
    expect(rows.map((x) => [x.d, x.status])).toEqual([["2099-01-31", "done"], ["2099-02-28", "todo"]]);
    // 다음 달 것도 끝내면 31일로 돌아온다
    expect((await status(CLERK, rows[1].id, "done")).next_on).toBe("2099-03-31");
    await status(CLERK, rows[1].id, "todo");
    await status(CLERK, uid(110), "todo");
    expect(await db.q("SELECT id, legal_on::text, status, done_on, moves FROM due_items WHERE series_id = $1 ORDER BY legal_on", [uid(110)])).toEqual(before);
    await db.q("DELETE FROM due_items WHERE series_id = $1", [uid(110)]);
  });

  it("미루고, 바로 앞 날짜로 되돌리면 처음과 같다. 세금은 못 미룬다", async () => {
    const get = async () => (await db.q("SELECT due_on::text d, legal_on::text l, moves FROM due_items WHERE id = $1", [uid(102)]))[0];
    const before = await get();
    expect((await move(STAFF, uid(102), plus(9))).moved).toBe(1);
    expect((await get()).moves[0]).toMatchObject({ from: plus(3), to: plus(9), by: "직원C", why: "까닭" });
    expect(await db.refused(() => move(STAFF, uid(102), plus(5)))).toContain("지금 날짜보다 뒤");
    await move(STAFF, uid(102), plus(3));
    expect(await get()).toEqual(before);
    await db.q("INSERT INTO companies (id, company_name, entity_type) VALUES ($1, '법인가(주)', 'corp'), ($2, '개인상사나', 'sole')", [uid(120), uid(121)]);
    const vat = ((await list(ADMIN)).items as Row[]).find((i) => i.title.startsWith("부가세"))!;
    expect(vat).toMatchObject({ kind: "rule", can_move: false, can_edit: false });
    expect(await db.refused(() => move(ADMIN, vat.id, addDays(vat.due_on, 7)))).toContain("법으로 정한 날");
    expect(await db.refused(() => status(ADMIN, vat.id, "skip", ""))).toContain("왜 안 해도");
    expect((await status(ADMIN, vat.id, "skip", "고지서가 안 옴")).status).toBe("skip");
    await status(ADMIN, vat.id, "todo");
  });

  it("쉬는 날이면 다음 영업일로, 법인·개인에 맞는 것만, 정한 기간에만 만든다", async () => {
    await db.as(ADMIN, "SELECT set_due_rule('withholding_monthly', true)");
    await db.as(null, "SELECT due_items_fill('2026-12-28', '2028-12-31')", [], "service_role");
    const at = async (key: string, from: string, to: string) => (await db.q("SELECT title, legal_on::text l, due_on::text d FROM due_items WHERE rule_key = $1 AND legal_on BETWEEN $2 AND $3 ORDER BY legal_on, title", [key, from, to])).map((r) => [r.l, r.d]);
    expect(await at("insurance_monthly", "2027-01-01", "2027-01-31")).toEqual([["2027-01-10", "2027-01-11"]]); // 일요일
    expect(await at("insurance_monthly", "2027-10-01", "2027-10-31")).toEqual([["2027-10-10", "2027-10-12"]]); // 일요일 + 한글날 대체공휴일
    expect(await at("withholding_wage_h2", "2027-01-01", "2028-12-31")).toEqual([["2027-01-31", "2027-02-01"]]);
    expect((await at("withholding_wage_month", "2027-01-01", "2027-03-31")).slice(0, 2)).toEqual([["2027-02-28", "2027-03-02"], ["2027-03-31", "2027-03-31"]]); // 삼일절
    expect(await at("insurance_total_pay", "2027-01-01", "2028-12-31")).toEqual([["2027-03-15", "2027-03-15"]]); // 2028년부터는 없다
    expect(await at("holiday_table", "2027-01-01", "2028-12-31")).toEqual([["2028-07-01", "2028-07-03"]]);
    const names = (await db.q("SELECT DISTINCT rule_key k, title t FROM due_items WHERE rule_key IN ('vat_final', 'income_tax')")).map((r) => r.t).sort();
    expect(names).toEqual(["부가세 확정신고·납부 · 개인상사나", "부가세 확정신고·납부 · 법인가(주)", "종합소득세 신고·납부 · 개인상사나"]);
    // 같은 규칙이 한 해 치 줄줄이 나오지 않는다: 45일 안 + 그다음 하나
    const seen = ((await list(ADMIN)).items as Row[]).filter((i) => i.title === "4대보험료 납부").map((i) => i.days);
    expect(seen.length).toBeLessThanOrEqual(3);
    expect(seen.slice(1).every((d) => d <= 45)).toBe(true);
  });

  it("원천세는 매달과 반기 중 하나만 켜지고, 끝낸 기록은 끄고 켜도 남는다", async () => {
    const on = async () => ((await db.as(ADMIN, "SELECT due_rules_list() r"))[0].r as Row[]).filter((r) => r.pick_one === "withholding" && r.on).map((r) => r.key);
    expect(await on()).toEqual(["withholding_monthly"]);
    const first = (await db.q("SELECT id FROM due_items WHERE rule_key = 'withholding_monthly' AND due_on >= $1 ORDER BY due_on LIMIT 1", [today]))[0].id;
    await status(ADMIN, first, "done");
    await db.as(ADMIN, "SELECT set_due_rule('withholding_half', true)");
    expect(await on()).toEqual(["withholding_half"]);
    expect((await db.q("SELECT id, status FROM due_items WHERE rule_key = 'withholding_monthly'")).map((r) => r.id)).toEqual([first]);
    expect((await list(ADMIN)).to_pick).toBe(0);
    await db.as(ADMIN, "SELECT set_due_rule('withholding_half', false)");
    expect((await list(ADMIN)).to_pick).toBe(1);
  });

  it("다른 꾸러미가 세무 달력을 켜면 여기 세금 줄은 숨는다", async () => {
    const tax = async () => ((await list(ADMIN)).items as Row[]).filter((i) => i.area === "세금").length;
    expect(await tax()).toBeGreaterThan(0);
    await db.exec(`CREATE FUNCTION _due_feed_tax_calendar(p_today date, p_until date) RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text) LANGUAGE sql AS $$ SELECT 'x', 'admin', NULL::uuid[], '세금', '세무 달력 것', p_today + 1, '/accounting' $$;
      INSERT INTO due_sources (key, sort) VALUES ('tax_calendar', 5)`);
    expect(((await list(ADMIN)).items as Row[]).filter((i) => i.area === "세금").map((i) => i.title)).toEqual(["세무 달력 것"]);
    await db.exec("DELETE FROM due_sources WHERE key = 'tax_calendar'");
    expect(await tax()).toBeGreaterThan(1);
  });

  it("아침 알림: 며칠 전부터·끈 사람·한 번만·다시 보내기", async () => {
    await db.exec("DELETE FROM due_alerts; DELETE FROM due_items; UPDATE due_rules SET is_active = false; DELETE FROM assets_vehicles;");
    await save(CLERK, item(130, { title: "하루 전부터", due_on: "2027-03-10", notify_days: 1 }));
    await save(CLERK, item(131, { title: "한 달 전부터", due_on: "2027-03-30", notify_days: 30, people: [STAFF] }));
    const got = (rows: Row[], u: string) => rows.find((r) => r.user_id === u);
    let rows = await claim("2027-03-02");
    expect(got(rows, STAFF)).toMatchObject({ n: 1, overdue: 0, today_n: 0, titles: ["한 달 전부터"], lines: [{ title: "한 달 전부터", days: 28 }] });
    expect(got(rows, CLERK)).toBeUndefined();
    expect(rows.some((r) => r.user_id === GONE || r.user_id === GUEST)).toBe(false);
    expect(await claim("2027-03-03")).toHaveLength(0); // 같은 단계는 한 번만
    await db.as(CLERK, "SELECT set_due_digest(false)");
    expect((await list(CLERK)).digest).toBe(false);
    rows = await claim("2027-03-09");
    expect(got(rows, STAFF)?.titles).toEqual(["하루 전부터"]);
    expect(got(rows, CLERK)).toBeUndefined();
    // 보내다 멈춘 사람은 지우고, 다음 날 다시 보낸다
    await db.as(null, "SELECT finish_due_digest($1, 0, NULL, true)", [STAFF], "service_role");
    await db.as(null, "SELECT finish_due_digest($1, 1)", [ADMIN], "service_role");
    expect(got(await claim("2027-03-09"), ADMIN)).toBeUndefined();
    await db.as(CLERK, "SELECT set_due_digest(true)");
    rows = await claim("2027-03-10");
    expect(got(rows, CLERK)).toMatchObject({ today_n: 1 });
    expect(got(await claim("2027-03-12"), CLERK)).toMatchObject({ overdue: 1 });
  });

  it("입금 약속 셈은 미수금 화면(promises.ts)과 똑같다", async () => {
    await db.exec(`INSERT INTO customers (id, name, phone) SELECT ('00000000-0000-4000-8000-' || lpad((200 + g)::text, 12, '0'))::uuid, '고객' || g, '' FROM generate_series(0, 5) g`);
    const P = (id: number, c: number, on: string, amount: number, made: string, st = "open") => db.q("INSERT INTO receivable_promises (id, customer_id, promised_on, amount, status, made_on, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)", [uid(id), uid(c), on, amount, st, made, `${made} 10:00+09`]);
    await P(300, 200, "2026-10-10", 100, "2026-10-01"); await P(301, 200, "2026-10-20", 200, "2026-10-01"); await P(302, 200, plus(5), 500, "2026-11-02");
    await P(303, 201, "2026-10-15", 100, "2026-10-15"); await P(304, 201, "2026-10-25", 100, "2026-10-15"); await P(305, 202, "2026-11-10", 300, "2026-11-05");
    await P(306, 203, "2026-10-05", 50, "2026-10-01", "cancelled"); await P(307, 203, "2026-10-28", 70, "2026-10-10"); await P(308, 204, plus(0), 90, "2026-11-20"); await P(309, 202, "2026-11-10", 100, "2026-11-04");
    const L = (n: number, c: number, on: string, amt: number) => db.q("INSERT INTO ledger_entries (source_key, book, customer_id, entry_date, kind, item_name, paid_amount) VALUES ($1, 'new', $2, $3, 'payment', '입금', $4)", [`new:t:${n}`, uid(c), on, amt]);
    await L(1, 200, "2026-10-09", 150); await L(2, 200, "2026-10-25", 100); await L(3, 201, "2026-10-15", 120); await L(4, 203, "2026-10-09", 70); await L(5, 200, "2026-12-01", 999); // 전환일 뒤 천년경영 줄은 안 센다
    await db.exec(`INSERT INTO finance_records (id, record_type, customer_id, amount, source_type) SELECT ('00000000-0000-4000-8000-' || lpad((400 + g)::text, 12, '0'))::uuid, 'receivable', ('00000000-0000-4000-8000-' || lpad((200 + g)::text, 12, '0'))::uuid, 100000, 'manual' FROM generate_series(0, 4) g`);
    const acc = async (c: number) => (await db.q("SELECT id FROM finance_records WHERE customer_id = $1 AND record_type = 'receivable' ORDER BY created_at LIMIT 1", [uid(c)]))[0].id;
    const F = async (c: number, on: string, amt: number, at: string, disc = false) => db.q("INSERT INTO finance_payments (finance_id, amount, paid_date, method, is_discount, created_at) VALUES ($1, $2, $3, $4, $5, $6)", [await acc(c), amt, on, disc ? "할인" : "현금", disc, at]);
    await F(200, "2026-11-20", 120, "2026-11-20T03:00:00Z"); await F(202, "2026-11-05", 80, "2026-11-05T00:30:00Z"); await F(202, "2026-11-05", 60, "2026-11-05T05:00:00Z"); await F(202, "2026-11-15", 500, "2026-11-15T05:00:00Z", true); await F(204, today, 90, new Date().toISOString());

    const promises = await db.q("SELECT id, customer_id, promised_on::text, amount::int, status, made_on::text, created_at FROM receivable_promises");
    const ledger = await db.q("SELECT customer_id, entry_date::text, paid_amount::int FROM ledger_entries WHERE book = 'new' AND kind = 'payment' AND paid_amount > 0");
    const app = await db.q("SELECT r.customer_id, p.paid_date::text, p.amount::int, p.created_at FROM finance_payments p JOIN finance_records r ON r.id = p.finance_id WHERE NOT p.is_discount");
    const iso = (r: Row) => ({ ...r, created_at: new Date(r.created_at).toISOString() });
    const ts = evaluatePromises(promises.map(iso) as never, payEvents(ledger as never, app.map(iso) as never, "2026-10-31"), today, "2026-10-31").filter((v) => v.status === "open")
      .map((v) => [v.id, v.received, v.doneOn, v.state]).sort();
    const sql = (await db.q("SELECT id, received::int r, done_on::text d, state FROM _promise_views($1)", [today])).map((v) => [v.id, v.r, v.d, v.state]).sort();
    expect(sql).toEqual(ts);
    expect(new Set(ts.map((v) => v[3])).size).toBeGreaterThanOrEqual(5); // 여러 상태를 다 거친다
    // 다 받은 약속은 기한 목록에 안 나온다
    await db.grant(CLERK, "view_receivables");
    const due = ((await list(CLERK)).items as Row[]).filter((i) => i.source === "promise").map((i) => i.id);
    expect(due).toContain(uid(302)); expect(due).not.toContain(uid(308));
  });

  it("얀마 본사 이름 가르기는 화면과 같다", async () => {
    const names = ["얀마", "얀마농기코리아(주)", "주식회사 얀마코리아", "한국얀마부품", "얀마농기 가나대리점", "가나얀마", "YANMAR KOREA", "㈜얀마농기 부품", "", "부품상사바"];
    for (const n of names) expect((await db.q("SELECT _is_yanmar_hq($1) y", [n]))[0].y, n).toBe(isYanmarHq(n));
  });
});
