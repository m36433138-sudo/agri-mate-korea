// 근태 확정 (0145): 도장 → 하루하루 → 확정·다시 열기. 화면이 쓰는 계산(workRules.ts)을 그대로 돌려 서버 검사와 맞는지 본다.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GUEST, STAFF, hasFullDb, openFullDb, type FullDb, type Row } from "../test/fullDb";
import { addDaysIso, computeWorkMonth, dowOf, toRows, WORK_ENGINE, type OffDay, type PersonInput, type WorkRule } from "./workRules";

const MONTH = "2026-11", FROM = "2026-10-26", TO = "2026-11-29";
type Src = { from: string; to: string; rules: WorkRule[]; off_days: OffDay[]; unknown: Row[]; people: (PersonInput & { id: string; name: string; hash: string; skip: string | null })[]; saved: Row[] | null; sums: Row[] | null; closing: Row | null; log: Row[] };

export const payloadOf = (s: Src, month: string) => ({
  month, engine: WORK_ENGINE, rules: s.rules,
  people: s.people.filter((p) => !p.skip).map((p) => { const m = computeWorkMonth(p, s.from, s.to, s.rules, s.off_days); return { id: p.id, hash: p.hash, legacy_ot_min: m.legacyOt, over52: m.over52.length, days: toRows(m.days) }; }),
});

describe.skipIf(!hasFullDb)("근태 확정 SQL", () => {
  let db: FullDb; const id: Record<string, string> = {};
  const src = async (who = ADMIN, month = MONTH) => (await db.as(who, "SELECT public.work_month_source($1) AS r", [month]))[0].r as Src;
  const confirm = async (who = ADMIN, edit?: (p: ReturnType<typeof payloadOf>) => void) => {
    const p = payloadOf(await src(ADMIN), MONTH); edit?.(p);
    return (await db.as(who, "SELECT public.confirm_work_month($1::jsonb) AS r", [JSON.stringify(p)]))[0].r as Row;
  };
  const answer = (who: string, rows: Row[]) => db.as(who, "SELECT public.save_work_answers($1::jsonb) AS n", [JSON.stringify(rows)]);
  beforeAll(async () => {
    db = await openFullDb({ upTo: 145 });
    await db.q("UPDATE public.employees SET join_date = '2021-04-01', branch = '장흥'");
    for (const r of await db.q("SELECT id, name FROM public.employees")) id[r.name] = r.id;
    for (let d = FROM; d <= TO; d = addDaysIso(d, 1)) {
      const work = dowOf(d) >= 1 && dowOf(d) <= 5;
      for (const n of ["직원B", "직원C"]) await db.q("INSERT INTO public.fingerprint_days (employee_name, branch, work_date, stamps) VALUES ($1, '장흥', $2, $3)", [n, d, work ? ["08:30", d === "2026-11-03" ? "20:00" : "17:30"] : []]);
    }
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("관리자가 아니고 급여 담당도 아니면 못 본다, 손님도", async () => {
    for (const u of [STAFF, CLERK, GUEST]) {
      expect(await db.refused(() => src(u))).toMatch(/권한이 없어요/);
      expect(await db.refused(() => answer(u, [{ employee_id: id.직원B, date: "2026-11-02", kind: "absent" }]))).toMatch(/관리자나 급여 담당만/);
      for (const t of ["work_day_answers", "work_closings", "work_day_results", "payroll_viewers", "payroll_log", "work_rules"]) expect(await db.refused(() => db.as(u, `SELECT * FROM public.${t}`))).toMatch(/permission denied/);
    }
    expect(await db.refused(() => db.as(ADMIN, "SELECT * FROM public.work_people"))).toMatch(/permission denied/);
    expect(await db.refused(() => db.as(ADMIN, "SELECT public._work_person($1, $2, $3)", [id.직원B, FROM, TO]))).toMatch(/permission denied/);
  });
  it("계산 기간은 마지막 일요일에서 끊고, 도장 없는 관리자는 확인을 기다린다", async () => {
    const s = await src(); expect([s.from, s.to]).toEqual([FROM, TO]); expect(s.people.map((p) => p.name).sort()).toEqual(["관리자A", "직원B", "직원C"]);
    expect(await db.refused(() => confirm(ADMIN, (p) => { p.people = p.people.filter((x) => x.id !== id.관리자A); }))).toMatch(/관리자A님 근태가 빠졌어요.*work_changed/);
    await db.as(ADMIN, "SELECT public.set_work_skip($1, '도장을 안 찍는 분')", [id.관리자A]);
    expect((await src()).people.find((p) => p.name === "관리자A")!.skip).toBe("도장을 안 찍는 분");
  });
  it("누구인지 모르는 지문 이름이 있으면 막고, 이으면 도장이 합쳐진다", async () => {
    await db.q("INSERT INTO public.fingerprint_days (employee_name, branch, work_date, stamps) VALUES ('직원비', '강진', '2026-11-07', '{08:30,12:30}')");
    expect((await src()).unknown).toEqual([{ fp_name: "직원비", branch: "강진", days: 1 }]);
    expect(await db.refused(() => confirm())).toMatch(/「직원비」가 누구인지/);
    await db.as(ADMIN, "SELECT public.set_fingerprint_name('직원비', '강진', $1)", [id.직원B]);
    const s = await src(); expect(s.unknown).toEqual([]); expect(s.people.find((p) => p.name === "직원B")!.stamps["2026-11-07"]).toEqual(["08:30", "12:30"]);
  });
  it("답: 시각은 「지문 근태」에도 맞춰 적고, 지우면 고쳐 둔 시각으로 돌아온다", async () => {
    await db.as(ADMIN, "INSERT INTO public.fingerprint_fixes (employee_name, work_date, in_at, out_at, note) VALUES ('직원B', '2026-11-04', '08:30', '18:30', '전에 고침')");
    await answer(ADMIN, [{ employee_id: id.직원B, date: "2026-11-04", kind: "time", in: 510, out: 1140 }]);
    expect((await db.q("SELECT in_at, out_at FROM public.fingerprint_fixes WHERE work_date = '2026-11-04'"))[0]).toEqual({ in_at: "08:30", out_at: "19:00" });
    const s = await src(), p = s.people.find((x) => x.name === "직원B")!;
    expect(computeWorkMonth(p, s.from, s.to, s.rules).days.find((d) => d.work_date === "2026-11-04")).toMatchObject({ source: "답", out_min: 1140, ot_min: 60 });
    await db.as(ADMIN, "SELECT public.clear_work_answer($1, '2026-11-04')", [id.직원B]);
    expect((await db.q("SELECT out_at, note FROM public.fingerprint_fixes WHERE work_date = '2026-11-04'"))[0]).toEqual({ out_at: "18:30", note: "전에 고침" });
    await answer(ADMIN, [{ employee_id: id.직원B, date: "2026-11-05", kind: "time", in: 510, out: 1500 }]);
    expect(await db.q("SELECT 1 FROM public.fingerprint_fixes WHERE work_date = '2026-11-05'")).toHaveLength(0);
    expect(await db.refused(() => answer(ADMIN, [{ employee_id: id.직원B, date: "2026-11-05", kind: "time", in: 600, out: 500 }]))).toMatch(/퇴근이 출근보다/);
  });
  it("답: 휴가는 휴가 표에 승인으로 들어가고, 지우면 취소된다", async () => {
    await answer(ADMIN, [{ employee_id: id.직원C, date: "2026-11-10", kind: "leave", leave_kind: "연차" }]);
    expect(await db.q("SELECT kind, days::float, status FROM public.leave_requests WHERE employee_id = $1", [id.직원C])).toEqual([{ kind: "연차", days: 1, status: "승인" }]);
    expect(await db.refused(() => answer(ADMIN, [{ employee_id: id.직원C, date: "2026-11-14", kind: "leave", leave_kind: "연차" }]))).toMatch(/쉬는 날에는/);
    await db.as(ADMIN, "SELECT public.clear_work_answer($1, '2026-11-10')", [id.직원C]);
    expect((await db.q("SELECT status FROM public.leave_requests WHERE employee_id = $1", [id.직원C]))[0].status).toBe("취소");
  });
  it("직원은 자기 근태만 보고, 다른 날이면 알린다. 답하기 전에는 확정이 막힌다", async () => {
    const mine = (await db.as(STAFF, "SELECT public.my_work_month($1) AS r", [MONTH]))[0].r;
    expect(mine).toMatchObject({ name: "직원C", confirmed: false, days: [], sum: null }); expect(Object.keys(mine.stamps)).toHaveLength(35);
    expect((await db.as(GUEST, "SELECT public.my_work_month($1) AS r", [MONTH]))[0].r).toBeNull();
    const rep = (await db.as(STAFF, "SELECT public.report_work_day('2026-11-12', '저녁 7시까지 있었어요', 510, 1140) AS id"))[0].id;
    expect(await db.refused(() => confirm())).toMatch(/직원C님이 알린/);
    expect(await db.refused(() => db.as(CLERK, "SELECT public.cancel_work_report($1)", [rep]))).toMatch(/취소할 수 있는/);
    await answer(ADMIN, [{ employee_id: id.직원C, date: "2026-11-12", kind: "time", in: 510, out: 1140 }]);
    expect((await db.as(ADMIN, "SELECT public.answer_work_report($1, true, '고쳤어요') AS n", [rep]))[0].n).toBe("직원C");
    expect(await db.refused(() => db.as(ADMIN, "SELECT public.answer_work_report($1, true)", [rep]))).toMatch(/이미 답했거나/);
  });
  it("확정: 보는 사이 바뀌었거나 셈이 틀리면 막고, 맞으면 한 번만 들어간다", async () => {
    const old = payloadOf(await src(), MONTH);
    await db.q("UPDATE public.fingerprint_days SET stamps = '{08:30,18:40}' WHERE employee_name = '직원C' AND work_date = '2026-11-13'");
    expect(await db.refused(() => db.as(ADMIN, "SELECT public.confirm_work_month($1::jsonb)", [JSON.stringify(old)]))).toMatch(/직원C님 도장이나 휴가가 바뀌었어요.*work_changed/);
    expect(await db.refused(() => confirm(ADMIN, (p) => { p.people[0].days.pop(); }))).toMatch(/아직 안 정한 날이 1일/);
    expect(await db.refused(() => confirm(ADMIN, (p) => { p.people[0].days[1].ot_min += 60; }))).toMatch(/시간 계산이 맞지 않아요/);
    expect(await db.refused(() => confirm(ADMIN, (p) => { p.people[0].days.find((d) => d.day_kind === "휴무일")!.week_ot_min = 30; }))).toMatch(/맞지 않아요/);
    expect(await db.refused(() => confirm(ADMIN, (p) => { p.engine = "0"; }))).toMatch(/화면을 새로 연 뒤/);
    expect(await db.refused(() => confirm(CLERK))).toMatch(/관리자나 급여 담당만/);
    expect(await confirm()).toMatchObject({ already: false }); expect(await confirm()).toMatchObject({ already: true });
    const s = await src(), b = s.sums!.find((x) => x.employee_id === id.직원B)!, c = s.sums!.find((x) => x.employee_id === id.직원C)!;
    // 직원B: 11-03 2시간 + 11-04 30분(18:30) + 11-05 다음 날 01:00 (17:30~18:00 빼고 7시간, 야간 3시간) + 토 3시간 30분(점심 겹친 30분 뺌) / 직원C: 2시간 + 1시간 + 40분
    expect([b.ot_min, b.night_min]).toEqual([120 + 30 + 420 + 210, 180]); expect([c.ot_min, c.night_min, c.work_days]).toEqual([220, 0, 25]);
    expect(s.closing).toMatchObject({ status: "확정", by: "관리자A", rev: 1 }); expect(s.saved).toHaveLength(70);
  });
  it("확정한 달은 답도 규칙도 못 바꾸고, 다시 열면 그대로 이어서 한다", async () => {
    expect(await db.refused(() => answer(ADMIN, [{ employee_id: id.직원B, date: "2026-11-06", kind: "absent" }]))).toMatch(/이미 확정했어요.*work_closed/);
    const rule = (await db.as(ADMIN, "SELECT public.work_rule_list() AS r"))[0].r.rules[0];
    const save = (p: Row) => db.as(ADMIN, "SELECT public.save_work_rule($1::jsonb) AS id", [JSON.stringify(p)]);
    expect(await db.refused(() => save({ ...rule, rest2_from: null, rest2_to: null }))).toMatch(/새 규칙을 만들어.*work_rule_used/);
    await save({ ...rule, unchecked: ["off"], note: "노무사에게 물어봄" });
    expect(await db.refused(() => save({ ...rule, id: null, valid_from: "2026-11-15" }))).toMatch(/그 다음 날부터/);
    await save({ ...rule, id: null, valid_from: "2026-11-30", rest2_from: null, rest2_to: null });
    const before = (await src()).saved;
    expect(await db.refused(() => db.as(ADMIN, "SELECT public.reopen_work_month($1, '')", [MONTH]))).toMatch(/이유를/);
    expect(await db.refused(() => db.as(CLERK, "SELECT public.reopen_work_month($1, '실수')", [MONTH]))).toMatch(/관리자나 급여/);
    await db.as(ADMIN, "SELECT public.reopen_work_month($1, '직원B 도장 다시 확인')", [MONTH]);
    const s = await src(); expect(s.closing).toMatchObject({ status: "다시 엶" }); expect(s.saved).toBeNull();
    expect(await confirm()).toMatchObject({ already: false }); expect((await src()).saved).toEqual(before);
    expect((await src()).log.map((l) => l.action)).toEqual(["확정", "다시 엶", "확정"]);
    const mine = (await db.as(STAFF, "SELECT public.my_work_month($1) AS r", [MONTH]))[0].r;
    expect(mine.confirmed).toBe(true); expect(mine.days).toHaveLength(35); expect(mine.sum).toMatchObject({ ot_min: 220 }); expect(mine.sum).not.toHaveProperty("legacy_ot_min");
  });
  it("다음 달은 확정한 다음 날부터, 아직 안 지난 달은 확정하지 못한다", async () => {
    const s = await src(ADMIN, "2026-12"); expect(s.from).toBe("2026-11-30"); expect(s.rules.map((r) => r.valid_from)).toEqual(["2026-11-30"]);
    expect(await db.refused(() => db.as(ADMIN, "SELECT public.confirm_work_month($1::jsonb)", [JSON.stringify({ month: "2031-01", engine: "1", rules: [], people: [] })]))).toMatch(/지나지 않았어요/);
  });
  it("급여를 볼 사람: 관리자도 명단에 없으면 모르고, 주인만 바꾸며, 마지막 주인은 못 뺀다", async () => {
    const lvl = async (u: string) => (await db.as(u, "SELECT public.payroll_access() AS l"))[0].l;
    expect(await lvl(ADMIN)).toBeNull(); expect(await db.refused(() => db.as(ADMIN, "SELECT public.payroll_viewer_list()"))).toMatch(/주인만|대표/);
    expect(await db.refused(() => db.as(ADMIN, "SELECT public.set_payroll_viewer($1, 'owner')", [ADMIN]))).toMatch(/대표/);
    await db.q("INSERT INTO public.payroll_viewers (user_id, level) VALUES ($1, 'owner')", [CLERK]);
    expect(await lvl(CLERK)).toBe("owner"); await db.as(CLERK, "SELECT public.set_payroll_viewer($1, 'edit')", [STAFF]);
    expect(await lvl(STAFF)).toBe("edit"); expect((await src(STAFF)).people.length).toBe(3);
    expect(await db.refused(() => db.as(CLERK, "SELECT public.set_payroll_viewer($1, 'edit')", [CLERK]))).toMatch(/적어도 한 사람/);
    expect(await db.refused(() => db.as(CLERK, "SELECT public.set_payroll_viewer($1, 'view')", [GUEST]))).toMatch(/직원 계정만/);
    const list = (await db.as(CLERK, "SELECT public.payroll_viewer_list() AS r"))[0].r; expect(list.viewers).toHaveLength(2); expect(list.log[0].note).toMatch(/직원C: 없음 → edit/);
    await db.as(CLERK, "SELECT public.set_payroll_viewer($1, NULL)", [STAFF]); expect(await lvl(STAFF)).toBeNull();
    expect(await db.q("SELECT count(*)::int AS n FROM public.audit_log WHERE table_name LIKE 'payroll%' OR table_name LIKE 'work%'")).toEqual([{ n: 0 }]);
  });
});
