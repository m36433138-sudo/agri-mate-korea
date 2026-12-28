// 0140: 본인 지문 도장, 수당 서명·지급 나누기, 위치 권한과 정리, 직원·고객 지우기 막기, 변경 기록의 월급
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";

const PNG = `data:image/png;base64,${"A".repeat(400)}`;
const row = (o: Row = {}) => ({ tab: "2026.10", row_index: 3, name: "직원B", period_start: "2026.09.28", period_end: "2026.10.25", hours: 10, amount: 100000, bonus: 0, total: 100000, signature: PNG, ...o });

describe.skipIf(!hasFullDb)("0140 출퇴근·개인정보", () => {
  let d: FullDb;
  const mine = async (user: string, from = "2026-10-01", to = "2026-10-31") => (await d.as(user, "SELECT my_fingerprint($1::date, $2::date) r", [from, to]))[0].r;
  const sign = async (user: string, o: Row = {}) => (await d.as(user, "SELECT sign_overtime_payout($1::jsonb) r", [JSON.stringify(row(o))]))[0].r;
  const pay = async (user: string, o: Row = {}) => (await d.as(user, "SELECT set_overtime_payout_paid($1::jsonb) r", [JSON.stringify({ paid: true, ...row(o) })]))[0].r;
  const sigs = () => d.q("SELECT row_index, employee_name, period_start, total_amount::int t, signed_at IS NOT NULL signed, is_paid, paid_by_name, paid_amount::int p, jsonb_array_length(previous) prev FROM overtime_payout_signatures WHERE sheet_tab = '2026.10' ORDER BY employee_name, period_start");

  beforeAll(async () => {
    d = await openFullDb();
    await d.q("UPDATE employees SET branch = '강진' WHERE user_id = $1", [CLERK]);
    await d.q("UPDATE employees SET branch = '장흥' WHERE user_id = $1", [STAFF]);
    await d.q(`INSERT INTO fingerprint_days (employee_name, branch, work_date, stamps) VALUES
      ('직원B','강진','2026-10-05','{08:20,19:00}'), ('직원B','장흥','2026-10-06','{08:25,17:40}'), ('직원B','강진','2026-11-02','{08:20,17:40}'),
      ('직원C','장흥','2026-10-05','{08:00,20:00}')`);
    await d.q("INSERT INTO fingerprint_fixes (employee_name, work_date, in_at, out_at, note) VALUES ('직원B','2026-10-07','08:30','18:30','퇴근 도장 빠짐'), ('직원C','2026-10-07','08:30','19:30', null)");
  }, 60_000);
  afterAll(() => d?.close());

  it("다시 부어도 된다 (있는 것을 지우거나 고치지 않는다)", async () => {
    await d.exec(readFileSync("drizzle/migrations/0140_clock_privacy.sql", "utf8"));
    expect(await d.q("SELECT count(*)::int n FROM fingerprint_days")).toEqual([{ n: 4 }]);
  });

  describe("본인 지문 도장", () => {
    it("자기 줄만, 두 지점에서 찍은 것도 함께, 고친 시각과 올린 날까지", async () => {
      const r = await mine(CLERK);
      expect(r).toMatchObject({ state: "ok", name: "직원B", branch: "강진", ever: true, fixes_hidden: 0, uploaded: { 강진: "2026-11-02", 장흥: "2026-10-06" } });
      expect(r.days.map((x: Row) => [x.work_date, x.branch])).toEqual([["2026-10-05", "강진"], ["2026-10-06", "장흥"]]);
      expect(r.fixes).toEqual([{ employee_name: "직원B", work_date: "2026-10-07", in_at: "08:30", out_at: "18:30", note: "퇴근 도장 빠짐" }]);
      expect(JSON.stringify(r)).not.toContain("직원C");
      expect((await mine(STAFF)).days).toHaveLength(1);
    });
    it("표는 여전히 관리자만 읽는다", async () => {
      expect(await d.as(CLERK, "SELECT * FROM fingerprint_days")).toEqual([]);
      expect(await d.as(CLERK, "SELECT * FROM fingerprint_fixes")).toEqual([]);
      expect(await d.as(ADMIN, "SELECT * FROM fingerprint_days")).toHaveLength(4);
    });
    it("퇴사자·손님·로그인 안 한 사람은 못 본다", async () => {
      for (const u of [GONE, GUEST]) expect(await d.refused(() => mine(u))).toContain("직원만");
      expect(await d.refused(() => d.as(null, "SELECT my_fingerprint('2026-10-01','2026-10-31')", [], "anon"))).toContain("permission denied");
      expect(await d.refused(() => mine(CLERK, "2026-01-01", "2026-12-31"))).toContain("100일");
    });
    it("같은 이름: 지점이 다르면 자기 지점 것만, 지점까지 같으면 아무것도 안 준다", async () => {
      await d.q("INSERT INTO employees (id, name, branch, is_active) VALUES ($1, '직원 B', '장흥', true)", [uid(90)]);
      const r = await mine(CLERK);
      expect(r).toMatchObject({ state: "branch_only", fixes: [], fixes_hidden: 1 });
      expect(r.days.map((x: Row) => x.branch)).toEqual(["강진"]);
      await d.q("UPDATE employees SET branch = '강진' WHERE id = $1", [uid(90)]);
      expect(await mine(CLERK)).toMatchObject({ state: "same_name", days: [], fixes: [] });
      // 그 기간 전에 그만둔 사람은 섞일 일이 없다
      await d.q("UPDATE employees SET is_active = false, resigned_at = '2025-01-31' WHERE id = $1", [uid(90)]);
      expect((await mine(CLERK)).state).toBe("ok");
      await d.q("DELETE FROM employees WHERE id = $1", [uid(90)]);
    });
    it("도장이 없는 사람과 직원 줄이 없는 계정", async () => {
      await d.q("UPDATE employees SET name = '직원비' WHERE user_id = $1", [CLERK]);
      expect(await mine(CLERK)).toMatchObject({ state: "ok", ever: false, days: [] });
      await d.q("UPDATE employees SET name = '직원B', user_id = null WHERE name = '직원비'");
      expect(await mine(CLERK)).toMatchObject({ state: "no_employee", days: [] });
      await d.q("UPDATE employees SET user_id = $1 WHERE name = '직원B'", [CLERK]);
    });
  });

  describe("초과수당 서명과 지급", () => {
    it("서명은 본인만, 서명해도 지급이 켜지지 않고 두 번 눌러도 한 번", async () => {
      const a = await sign(CLERK);
      expect(a).toMatchObject({ already: false, again: false });
      expect(await sign(CLERK)).toMatchObject({ id: a.id, already: true });
      expect(await sigs()).toEqual([{ row_index: 3, employee_name: "직원B", period_start: "2026.09.28", t: 100000, signed: true, is_paid: false, paid_by_name: null, p: null, prev: 0 }]);
      for (const u of [STAFF, ADMIN]) expect(await d.refused(() => sign(u))).toContain("본인만");
      for (const u of [GONE, GUEST]) expect(await d.refused(() => sign(u))).toContain("직원만");
      expect(await d.refused(() => sign(CLERK, { signature: "data:text/html;base64,AAAA" }))).toContain("다시 그려");
    });
    it("지급은 관리자만, 서명은 그대로 남고 풀 수 있다", async () => {
      expect(await d.refused(() => pay(CLERK))).toContain("관리자만");
      expect(await pay(ADMIN)).toMatchObject({ paid: true, already: false });
      expect(await pay(ADMIN)).toMatchObject({ already: true });
      expect((await sigs())[0]).toMatchObject({ signed: true, is_paid: true, paid_by_name: "관리자A", p: 100000 });
      await pay(ADMIN, { paid: false });
      expect((await sigs())[0]).toMatchObject({ signed: true, is_paid: false, paid_by_name: null, p: null });
      await pay(ADMIN);
    });
    it("금액이 바뀐 뒤 다시 서명하면 그 전 서명이 남고 지급 표시는 그대로", async () => {
      expect(await sign(CLERK, { total: 120000, amount: 120000 })).toMatchObject({ already: false, again: true });
      expect((await sigs())[0]).toMatchObject({ t: 120000, is_paid: true, p: 100000, prev: 1 });
    });
    it("시트에 줄이 끼어들어 번호가 밀려도 서명이 남의 것이 되지 않는다", async () => {
      // 직원C 줄이 3행에 새로 들어와 직원B 는 4행이 됨
      await pay(ADMIN, { name: "직원C", row_index: 3, total: 50000 });
      expect((await sigs()).map((x) => [x.employee_name, x.row_index, x.signed, x.is_paid])).toEqual([["직원B", -1, true, true], ["직원C", 3, false, true]]);
      expect(await sign(CLERK, { row_index: 4, total: 120000, amount: 120000 })).toMatchObject({ already: true });
      expect((await sigs()).map((x) => [x.employee_name, x.row_index])).toEqual([["직원B", 4], ["직원C", 3]]);
      const id = (await d.q("SELECT id FROM overtime_payout_signatures WHERE employee_name = '직원B'"))[0].id;
      expect(await d.refused(() => pay(ADMIN, { id, name: "직원C", row_index: 3 }))).toContain("새로고침");
    });
    it("본인·관리자만 읽고, 아무도 표를 바로 고치지 못한다", async () => {
      const count = async (u: string) => (await d.as(u, "SELECT employee_name FROM overtime_payout_signatures")).map((x) => x.employee_name);
      expect(await count(CLERK)).toEqual(["직원B"]);
      expect(await count(STAFF)).toEqual(["직원C"]);
      expect(await count(ADMIN)).toHaveLength(2);
      for (const u of [GONE, GUEST]) expect(await count(u)).toEqual([]);
      for (const u of [CLERK, ADMIN]) {
        expect(await d.refused(() => d.as(u, "UPDATE overtime_payout_signatures SET is_paid = true"))).toContain("permission denied");
        expect(await d.refused(() => d.as(u, "INSERT INTO overtime_payout_signatures (sheet_tab, row_index, employee_name) VALUES ('x', 1, '직원B')"))).toContain("permission denied");
      }
    });
    it("같은 이름의 직원이 있으면 이름만으로는 못 보고 못 서명한다 (시트에 지점을 붙이면 된다)", async () => {
      await d.q("INSERT INTO overtime_payout_signatures (sheet_tab, row_index, employee_name, is_paid) VALUES ('옛탭', 2, '직원B', true)");
      await d.q("INSERT INTO employees (id, name, branch, is_active) VALUES ($1, '직원B', '장흥', true)", [uid(91)]);
      expect(await d.as(CLERK, "SELECT 1 FROM overtime_payout_signatures WHERE sheet_tab = '옛탭'")).toEqual([]);
      expect(await d.refused(() => sign(CLERK, { tab: "2026.11" }))).toContain("같은 이름");
      expect(await sign(CLERK, { tab: "2026.11", name: "직원B(강진)" })).toMatchObject({ already: false });
      expect(await d.refused(() => sign(CLERK, { tab: "2026.11", name: "직원B(장흥)", row_index: 9 }))).toContain("본인만");
      await d.q("DELETE FROM employees WHERE id = $1", [uid(91)]);
      expect(await d.as(CLERK, "SELECT 1 FROM overtime_payout_signatures WHERE sheet_tab = '옛탭'")).toHaveLength(1);
    });
  });

  describe("위치", () => {
    it("출퇴근 위치는 관리자와 본인만 읽고, 직원은 적거나 고치지 못한다", async () => {
      await d.q("INSERT INTO technician_locations (technician_name, action, latitude, longitude, created_at) VALUES ('직원B','clock_in',34.7,126.9, now() - interval '200 days'), ('직원C','clock_in',34.6,126.8, now() - interval '5 days')");
      expect((await d.as(CLERK, "SELECT technician_name FROM technician_locations")).map((x) => x.technician_name)).toEqual(["직원B"]);
      expect(await d.as(ADMIN, "SELECT 1 FROM technician_locations")).toHaveLength(2);
      for (const u of [GONE, GUEST]) expect(await d.as(u, "SELECT 1 FROM technician_locations")).toEqual([]);
      expect(await d.refused(() => d.as(CLERK, "INSERT INTO technician_locations (technician_name, action, latitude, longitude) VALUES ('직원B','clock_in',1,1)"))).toContain("row-level security");
      expect(await d.as(CLERK, "DELETE FROM technician_locations RETURNING 1")).toEqual([]);
    });
    it("정리는 서버만 부를 수 있고, 세어 보기만 할 때는 아무것도 바꾸지 않는다", async () => {
      const emp = (await d.q("SELECT id FROM employees WHERE user_id = $1", [CLERK]))[0].id;
      const emp2 = (await d.q("SELECT id FROM employees WHERE user_id = $1", [STAFF]))[0].id;
      await d.q("INSERT INTO attendance_records (employee_id, date, latitude_in, longitude_in, overtime_minutes) VALUES ($1, current_date - 200, 34.7, 126.9, 30), ($1, current_date - 3, 34.7, 126.9, 40)", [emp]);
      await d.q("INSERT INTO staff_live_locations (employee_id, user_id, name, lat, lng, sharing, share_until, updated_at) VALUES ($1, $2, '직원B', 34.7, 126.9, false, now() - interval '3 days', now() - interval '3 days'), ($3, $4, '직원C', 34.7, 126.9, true, now() + interval '1 hour', now())", [emp, CLERK, emp2, STAFF]);
      for (const u of [CLERK, ADMIN]) expect(await d.refused(() => d.as(u, "SELECT prune_locations(90, false)"))).toContain("permission denied");
      expect((await d.q("SELECT prune_locations(90) r"))[0].r).toEqual({ dry: true, days: 90, technician_locations: 1, attendance_coords: 1, live_locations: 1 });
      expect(await d.q("SELECT 1 FROM technician_locations")).toHaveLength(2);
      const before = (await d.q("SELECT count(*)::int n FROM audit_log WHERE table_name = 'attendance_records'"))[0].n;
      await d.q("SELECT prune_locations(90, false)");
      expect((await d.q("SELECT technician_name FROM technician_locations")).map((x) => x.technician_name)).toEqual(["직원C"]);
      expect(await d.q("SELECT latitude_in, overtime_minutes FROM attendance_records ORDER BY date")).toEqual([{ latitude_in: null, overtime_minutes: 30 }, { latitude_in: 34.7, overtime_minutes: 40 }]);
      expect(await d.q("SELECT name, lat, sharing FROM staff_live_locations ORDER BY name")).toEqual([{ name: "직원B", lat: null, sharing: false }, { name: "직원C", lat: 34.7, sharing: true }]);
      // 지운 좌표가 변경 기록에 다시 남지 않는다
      expect((await d.q("SELECT count(*)::int n FROM audit_log WHERE table_name = 'attendance_records'"))[0].n).toBe(before);
      expect(await d.refused(() => d.q("SELECT prune_locations(1, true)"))).toContain("7일");
    });
    it("출장 위치 공유는 그대로: 본인이 켜고 끄고, 직원끼리 본다", async () => {
      expect(await d.as(CLERK, "UPDATE staff_live_locations SET sharing = true, share_until = now() + interval '2 hours', lat = 34.71, lng = 126.91, updated_at = now() WHERE user_id = $1 RETURNING sharing", [CLERK])).toEqual([{ sharing: true }]);
      expect(await d.as(STAFF, "SELECT name FROM staff_live_locations WHERE sharing ORDER BY name")).toHaveLength(2);
      expect(await d.as(CLERK, "UPDATE staff_live_locations SET sharing = false WHERE user_id = $1 RETURNING sharing", [CLERK])).toEqual([{ sharing: false }]);
      expect(await d.as(GUEST, "SELECT name FROM staff_live_locations")).toEqual([]);
    });
  });

  describe("직원 지우기", () => {
    it("기록이 있는 직원은 관리자도 못 지우고, 이유를 미리 알려 준다", async () => {
      const emp = (await d.q("SELECT id FROM employees WHERE user_id = $1", [CLERK]))[0].id;
      const c = (await d.as(ADMIN, "SELECT employee_delete_check($1) r", [emp]))[0].r;
      expect(c.ok).toBe(false);
      expect(c.reasons).toEqual(expect.arrayContaining(["로그인 계정이 이어져 있음", "출퇴근 기록 2건", "지문 도장 3일"]));
      expect(await d.refused(() => d.as(ADMIN, "DELETE FROM employees WHERE id = $1", [emp]))).toMatch(/퇴사 처리.*employee_has_records/s);
      expect(await d.q("SELECT 1 FROM attendance_records WHERE employee_id = $1", [emp])).toHaveLength(2);
      expect(await d.refused(() => d.as(CLERK, "SELECT employee_delete_check($1)", [emp]))).toContain("관리자만");
      expect(await d.as(CLERK, "DELETE FROM employees RETURNING 1")).toEqual([]);
    });
    it("휴가 한 건만 있어도, 나중에 생긴 표의 기록도 막는다", async () => {
      await d.q("INSERT INTO employees (id, name, is_active) VALUES ($1, '직원F', true), ($2, '직원G', true)", [uid(92), uid(93)]);
      await d.q("INSERT INTO leave_adjustments (employee_id, period_start, days, reason) VALUES ($1, '2026-01-01', 1, '시험')", [uid(92)]);
      expect(await d.refused(() => d.as(ADMIN, "DELETE FROM employees WHERE id = $1", [uid(92)]))).toContain("휴가 조정 1건");
      await d.exec("CREATE TABLE public.later_table (id int, employee_id uuid REFERENCES employees(id) ON DELETE CASCADE)");
      await d.q("INSERT INTO later_table VALUES (1, $1)", [uid(93)]);
      expect(await d.refused(() => d.as(ADMIN, "DELETE FROM employees WHERE id = $1", [uid(93)]))).toContain("later_table");
      await d.exec("DROP TABLE later_table");
    });
    it("잘못 만든(기록 없는) 직원은 지워진다", async () => {
      expect((await d.as(ADMIN, "SELECT employee_delete_check($1) r", [uid(93)]))[0].r).toEqual({ ok: true, reasons: [] });
      expect(await d.as(ADMIN, "DELETE FROM employees WHERE id = $1 RETURNING name", [uid(93)])).toEqual([{ name: "직원G" }]);
    });
    it("퇴사 처리·복직은 지금처럼, 퇴사자의 계정은 역할을 바꾸기 전에는 못 뗀다", async () => {
      expect(await d.refused(() => d.as(ADMIN, "UPDATE employees SET user_id = NULL WHERE user_id = $1", [GONE]))).toMatch(/다시 들어올 수/);
      expect(await d.as(ADMIN, "UPDATE employees SET is_active = false, resigned_at = '2026-10-31' WHERE user_id = $1 RETURNING is_active", [STAFF])).toEqual([{ is_active: false }]);
      expect((await d.q("SELECT is_staff($1) s", [STAFF]))[0].s).toBe(false);
      await d.as(ADMIN, "UPDATE employees SET is_active = true, resigned_at = NULL WHERE user_id = $1", [STAFF]);
      expect((await d.q("SELECT is_staff($1) s", [STAFF]))[0].s).toBe(true);
      await d.q("UPDATE user_roles SET role = 'customer' WHERE user_id = $1", [GONE]);
      expect(await d.as(ADMIN, "UPDATE employees SET user_id = NULL WHERE user_id = $1 RETURNING user_id", [GONE])).toEqual([{ user_id: null }]);
    });
    it("퇴사자의 로그인 계정 자체를 지우는 것은 막지 않는다 (직원 줄은 남는다)", async () => {
      const u = uid(77);
      await d.q("INSERT INTO auth.users (id, email) VALUES ($1, 'left@test.local')", [u]);
      await d.q("DELETE FROM user_roles WHERE user_id = $1", [u]);
      await d.q("INSERT INTO user_roles (user_id, role) VALUES ($1, 'employee')", [u]);
      await d.q("INSERT INTO employees (name, user_id, is_active) VALUES ('퇴사G', $1, false)", [u]);
      await d.q("DELETE FROM auth.users WHERE id = $1", [u]);
      expect(await d.q("SELECT user_id, is_active FROM employees WHERE name = '퇴사G'")).toEqual([{ user_id: null, is_active: false }]);
    });
  });

  describe("고객 지우기", () => {
    it("잔액이 0이어도 거래 원장이 있으면 못 지우고 이유를 말한다", async () => {
      await d.q("INSERT INTO customers (id, name, phone) VALUES ($1, '고객가', '010-0000-0001'), ($2, '고객나', '010-0000-0002'), ($3, '고객다', '010-0000-0003')", [uid(101), uid(102), uid(103)]);
      await d.q(`INSERT INTO ledger_entries (customer_id, book, entry_date, kind, item_name, quantity, unit_price, supply_amount, vat_amount, total_amount, paid_amount, discount_amount, source_key)
        VALUES ($1, 'new', '2026-05-01', 'sale', '오일 필터', 1, 10000, 10000, 0, 10000, 10000, 0, 'new:t:1')`, [uid(101)]);
      expect(await d.q("SELECT 1 FROM finance_records WHERE customer_id = $1", [uid(101)])).toEqual([]);
      expect(await d.refused(() => d.as(ADMIN, "DELETE FROM customers WHERE id = $1", [uid(101)]))).toMatch(/거래 원장 1줄.*customer_has_books/s);
      expect(await d.q("SELECT 1 FROM ledger_entries WHERE customer_id = $1", [uid(101)])).toHaveLength(1);
    });
    it("기록 없는 고객은 지우고 휴지통에서 되살릴 수 있다", async () => {
      await d.as(ADMIN, "DELETE FROM customers WHERE id = $1", [uid(103)]);
      await d.as(ADMIN, "SELECT restore_last_deleted('customers', $1)", [uid(103)]);
      expect(await d.q("SELECT name FROM customers WHERE id = $1", [uid(103)])).toEqual([{ name: "고객다" }]);
    });
    it("다른 기록만 있어도 막는다", async () => {
      await d.q("INSERT INTO receivable_promises (customer_id, amount, promised_on) VALUES ($1, 5000, '2026-12-31')", [uid(103)]);
      expect(await d.refused(() => d.as(ADMIN, "DELETE FROM customers WHERE id = $1", [uid(103)]))).toContain("입금 약속 1건");
    });
    it("고객 합치기는 그대로 된다 (원장·미수금·기계·약속이 있어도)", async () => {
      await d.q("INSERT INTO machines (id, customer_id, model_name, serial_number, machine_type, status, entry_date) VALUES ($1, $2, 'YT490', 'T-1', '새기계', '판매완료', '2026-03-01')", [uid(201), uid(101)]);
      await d.q("INSERT INTO finance_records (customer_id, amount) VALUES ($1, 30000)", [uid(101)]);
      await d.q("INSERT INTO receivable_promises (customer_id, amount, promised_on) VALUES ($1, 5000, '2026-12-31')", [uid(101)]);
      expect(await d.refused(() => d.as(ADMIN, "DELETE FROM customers WHERE id = $1", [uid(101)]))).toMatch(/기계 1건.*미수금 2건.*입금 약속 1건/s);
      await d.as(ADMIN, "SELECT merge_customers_named($1::jsonb)", [JSON.stringify({ src: uid(101), dst: uid(102), reason: "시험" })]);
      expect(await d.q("SELECT customer_id FROM ledger_entries WHERE source_key = 'new:t:1'")).toEqual([{ customer_id: uid(102) }]);
      expect(await d.q("SELECT 1 FROM customers WHERE id = $1", [uid(101)])).toEqual([]);
    });
  });

  it("월급·시급은 바뀐 사실만 남고 값은 안 남는다", async () => {
    await d.q("DELETE FROM audit_log WHERE table_name = 'employees'");
    await d.as(ADMIN, "UPDATE employees SET salary = 3210000, overtime_hourly_rate = 15430, position = '과장' WHERE user_id = $1", [CLERK]);
    await d.as(ADMIN, "INSERT INTO employees (id, name, salary) VALUES ($1, '직원H', 2220000)", [uid(94)]);
    await d.as(ADMIN, "DELETE FROM employees WHERE id = $1", [uid(94)]);
    const log = await d.q("SELECT action, changed FROM audit_log WHERE table_name = 'employees' ORDER BY id");
    expect(log.map((x) => x.action)).toEqual(["수정", "등록", "삭제"]);
    expect(log[0].changed).toEqual({ salary: "바뀜", overtime_hourly_rate: "바뀜", position: [null, "과장"] });
    expect(JSON.stringify(log)).not.toMatch(/3210000|15430|2220000/);
  });
});
