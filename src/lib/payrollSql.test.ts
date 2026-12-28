// 급여 (0148·0149): 조건·요율 → 계산 → 확정 → 명세서 → 이체 → 세금·보험. 금액·이름은 모두 꾸민 것.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "../test/fullDb";

const j = JSON.stringify;
type Work = Partial<Record<"ot" | "night" | "hol" | "hol_over" | "extra" | "absent" | "legacy" | "over52", number>>;

describe.skipIf(!hasFullDb)("급여 SQL", () => {
  let db: FullDb; const id: Record<string, string> = {}; const CO = uid(901), CO2 = uid(902), OFFICE = CLERK;   // 급여 담당은 관리자가 아닌 직원B
  const one = async (who: string | null, sql: string, p: unknown[] = []) => (await db.as(who, sql, p))[0]?.r;
  const month = (m: string, co = CO, who = OFFICE) => one(who, "SELECT public.payroll_month($1, $2) AS r", [co, m]) as Promise<Row>;
  const slipOf = (v: Row, name: string) => v.slips.find((s: Row) => s.emp_name === name) as Row;
  const line = (s: Row, code: string) => s.lines.find((l: Row) => l.item_code === code) as Row | undefined;
  const amounts = (s: Row) => Object.fromEntries(s.lines.map((l: Row) => [l.item_code, l.amount]));
  const prepare = (m: string, co = CO, basis: string | null = null, day: string | null = null) => one(OFFICE, "SELECT public.prepare_payroll($1, $2, $3, $4) AS r", [co, m, day, basis]);
  const edit = async (v: Row, p: Row) => one(OFFICE, "SELECT public.edit_payroll($1, $2, $3::jsonb) AS r", [v.run.id, v.run.rev, j(p)]);
  const confirm = (v: Row) => one(OFFICE, "SELECT public.confirm_payroll($1, $2) AS r", [v.run.id, v.run.rev]);
  const terms = (name: string, p: Row) => one(OFFICE, "SELECT public.save_pay_terms($1::jsonb) AS r", [j({ employee_id: id[name], company_id: CO, starts_on: "2026-12-01", job: "정비", ...p })]);
  const work = async (m: string, from: string, to: string, who: Record<string, Work>) => {
    const c = (await db.q("INSERT INTO public.work_closings (pay_month, period_from, period_to, rules, engine_version) VALUES ($1, $2, $3, '[]', '1') ON CONFLICT (pay_month) DO UPDATE SET rev = public.work_closings.rev + 1, status = '확정' RETURNING id", [m, from, to]))[0].id;
    await db.q("DELETE FROM public.work_people WHERE closing_id = $1", [c]);
    for (const [n, w] of Object.entries(who)) await db.q("INSERT INTO public.work_people (closing_id, employee_id, source_hash, work_days, real_min, ot_min, night_min, hol_min, hol_over_min, extra_min, absent_min, legacy_ot_min, over52_weeks) VALUES ($1, $2, 'x', 21, 10080, $3, $4, $5, $6, $7, $8, $9, $10)",
      [c, id[n], w.ot ?? 0, w.night ?? 0, w.hol ?? 0, w.hol_over ?? 0, w.extra ?? 0, w.absent ?? 0, w.legacy ?? 0, w.over52 ?? 0]);
  };
  const taxes = async (m: string, won: Record<string, number>, co = CO) => { for (const [n, a] of Object.entries(won)) { const v = await month(m, co); await edit(v, { op: "itax", slip_id: slipOf(v, n).id, amount: a }); } };
  const blocks = (v: Row) => (v.checks as Row[]).filter((c) => c.level === "block").map((c) => c.key);

  beforeAll(async () => {
    db = await openFullDb({ upTo: 149 });
    await db.q("INSERT INTO public.companies (id, company_name, ceo_name, entity_type) VALUES ($1, '법인가(주)', '대표가', 'corp'), ($2, '개인상사다', '대표나', 'sole')", [CO, CO2]);
    await db.q("INSERT INTO public.employees (name, is_active) VALUES ('직원E', true), ('직원F', true)");
    for (const r of await db.q("SELECT id, name FROM public.employees")) id[r.name] = r.id;
    await db.q("UPDATE public.employees SET join_date = '2021-04-01', branch = '장흥', birth_date = '1990-01-01'");
    await db.q("UPDATE public.employees SET resigned_at = '2026-10-31' WHERE name = '퇴사D'");
    await db.q("UPDATE public.employees SET join_date = '2027-01-11' WHERE name = '직원E'");
    await db.q("INSERT INTO public.payroll_viewers (user_id, level) VALUES ($1, 'owner')", [OFFICE]);
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("명단에 없는 관리자·직원·손님은 아무것도 못 본다", async () => {
    for (const u of [ADMIN, STAFF, GUEST]) {
      for (const f of ["payroll_setup()", "payroll_months()", `payroll_month('${CO}', '2027-01')`, `prepare_payroll('${CO}', '2027-01')`, `payroll_transfer_list('${CO}')`, `payslip_view('${CO}')`, `reveal_pay_account('${id.직원C}')`, "payroll_viewer_list()"])
        expect(await db.refused(() => db.as(u, `SELECT public.${f}`)), `${u} ${f}`).toMatch(/볼 사람|명단|대표|급여/);
      for (const t of ["payroll_runs", "payroll_slips", "payroll_slip_lines", "payroll_remits", "payroll_payments", "payroll_compare", "employee_pay_terms", "employee_pay_accounts", "payroll_rates", "payroll_company_settings", "pay_items", "payroll_skips"])
        expect(await db.refused(() => db.as(u, `SELECT * FROM public.${t}`)), t).toMatch(/permission denied/);
    }
    expect(await db.refused(() => db.as(OFFICE, "SELECT * FROM public.payroll_slips"))).toMatch(/permission denied/);
    expect(await one(ADMIN, "SELECT public.payroll_access() AS r")).toBeNull(); expect(await one(OFFICE, "SELECT public.payroll_access() AS r")).toBe("owner");
    expect(await db.refused(() => db.as(ADMIN, "SELECT public.set_payroll_viewer($1, 'owner')", [ADMIN]))).toMatch(/급여/);
  });

  it("조건·설정: 월급날이 쉬는 날이면 앞으로, 같은 날짜 조건은 하나", async () => {
    expect(await db.refused(() => prepare("2027-01"))).toMatch(/월급날을 먼저/);
    await one(OFFICE, "SELECT public.save_payroll_settings($1::jsonb) AS r", [j({ company_id: CO, first_month: "2026-12", pay_day: 10 })]);
    expect((await db.q("SELECT public._payroll_pay_date($1, '2026-12')::text AS a, public._payroll_pay_date($1, '2027-01')::text AS b", [CO]))[0]).toEqual({ a: "2027-01-08", b: "2027-02-10" });
    await terms("직원C", { base_pay: 2900000, items: [{ code: "meal", amount: 200000 }], np_base: 2900000, hi_base: 2900000, old_hourly: 15000, dependents: 2, children_8_20: 1 });
    expect(await db.refused(() => terms("직원C", { base_pay: 1 }))).toMatch(/같은 날짜부터/);
    expect(await db.refused(() => terms("직원C", { starts_on: "2026-11-01", base_pay: 1, items: [{ code: "np", amount: 1 }] }))).toMatch(/매달 주는 수당이 아닌/);
    expect(await db.refused(() => terms("직원C", { starts_on: "2026-11-01", base_pay: 1, fixed_ot_hours: 10 }))).toMatch(/둘 다/);
    await terms("직원B", { base_pay: 2500000, items: [{ code: "meal", amount: 200000 }], fixed_ot_hours: 20, fixed_ot_pay: 387560, np_base: 2500000, hi_base: 2500000, old_hourly: 13000 });
    for (const n of ["관리자A", "직원F"]) await one(OFFICE, "SELECT public.set_payroll_skip($1, '세무사가 따로 처리') AS r", [id[n]]);
    expect(await one(OFFICE, "SELECT public.save_pay_account($1, '가나은행', '직원C', '123-4567-890123') AS r", [id.직원C])).toBe("*********0123");
    expect(await one(OFFICE, "SELECT public.reveal_pay_account($1) AS r", [id.직원C])).toBe("1234567890123");
    expect(j((await db.q("SELECT * FROM public.employee_pay_accounts"))[0])).not.toContain("4567890");
  });

  it("보고서 예시와 1원까지 같다: 지급 3,570,936 · 공제 379,870 · 줄 돈 3,191,066 · 회사 331,480", async () => {
    expect(await db.refused(() => prepare("2027-01"))).toMatch(/1월 근태가 아직 확정 전/);
    await work("2027-01", "2026-12-28", "2027-01-31", { 직원C: { ot: 600, hol: 480, hol_over: 120, night: 90, legacy: 900 }, 직원B: { ot: 28 * 60, legacy: 28 * 60 }, 직원E: {} });
    await one(OFFICE, "SELECT public.save_payroll_rate($1::jsonb) AS r", [j({ kind: "산재", company_id: CO, starts_on: "2027-01-01", co_rate: 0.0086 })]);
    await prepare("2027-01"); let v = await month("2027-01"); const s = slipOf(v, "직원C");
    expect(s).toMatchObject({ hourly_wage: 14832.5359, gross: 3570936, tax_free: 200000, period_from: "2026-12-28", period_to: "2027-01-31", ot_min: 600 });
    expect(amounts(s)).toMatchObject({ base: 2900000, meal: 200000, ot: 222489, hol: 177991, hol_over: 59331, night: 11125, np: 145000, hi: 104250, ltc: 14490, ei: 30330 });
    expect(line(s, "ot")!.formula).toBe("통상시급 14,832.54원 × 1.5 × 10시간"); expect(line(s, "night")!.qty).toBe(1.5);
    expect(blocks(v)).toEqual(["rate", "terms", "itax", "itax"]);   // 고용보험 새 요율이 아직 예정 · 새로 온 직원E 의 조건
    await edit(v, { op: "itax", slip_id: s.id, amount: 78000 }); v = await month("2027-01");
    expect(slipOf(v, "직원C")).toMatchObject({ deducted: 379870, net: 3191066, company_cost: 331480 });
    expect(amounts(slipOf(v, "직원C"))).toMatchObject({ itax: 78000, ltax: 7800, np_co: 145000, hi_co: 104250, ltc_co: 14490, ei_co: 38750, wc_co: 28990 });
  });

  it("고정연장: 더 일하면 차액만 얹고, 적게 일해도 안 깎는다", async () => {
    let s = slipOf(await month("2027-01"), "직원B");
    expect(amounts(s)).toMatchObject({ fixed_ot: 387560, ot_gap: 155024 }); expect(line(s, "ot")).toBeUndefined();
    await work("2027-01", "2026-12-28", "2027-01-31", { 직원C: { ot: 600, hol: 480, hol_over: 120, night: 90, legacy: 900 }, 직원B: { ot: 300, legacy: 300 }, 직원E: {} });
    expect(blocks(await month("2027-01"))).toContain("stale");
    await prepare("2027-01"); s = slipOf(await month("2027-01"), "직원B");
    expect(amounts(s).fixed_ot).toBe(387560); expect(line(s, "ot_gap")).toBeUndefined();
    expect(line(slipOf(await month("2027-01"), "직원C"), "itax")).toMatchObject({ amount: 78000, filled: true });   // 다시 계산해도 넣은 소득세는 남는다
  });

  it("지금 방식·큰 쪽: 법 기준과 나란히 셈하고, 회사가 고른 쪽으로 준다", async () => {
    await prepare("2027-01", CO, "지금 방식"); let v = await month("2027-01"); let s = slipOf(v, "직원C");
    expect(s).toMatchObject({ old_pay: 15000 * 15, law_pay: 222489 + 177991 + 59331 + 11125 }); expect(amounts(s).ot_old).toBe(225000); expect(line(s, "hol")).toBeUndefined();
    expect(v.checks.find((c: Row) => c.key === "law")).toMatchObject({ level: "warn", text: "직원C님 연장·휴일 수당이 법 기준보다 적어요" });
    await prepare("2027-01", CO, "큰 쪽"); v = await month("2027-01"); s = slipOf(v, "직원C"); expect(line(s, "ot_old")).toBeUndefined(); expect(amounts(s).hol).toBe(177991);
    await prepare("2027-01", CO, "법");
  });

  it("중간 입사: 날수로 나누고 국민연금·건강보험은 그 달 0원, 식대 25만원은 5만원이 과세", async () => {
    await terms("직원E", { starts_on: "2027-01-11", base_pay: 3100000, items: [{ code: "meal", amount: 250000 }], np_base: 3100000, hi_base: 3100000 });
    await prepare("2027-01"); const v = await month("2027-01"), s = slipOf(v, "직원E");
    expect(line(s, "base")).toMatchObject({ amount: Math.ceil(3100000 * 21 / 31), formula: "3,100,000원 × 21일 ÷ 31일" });
    expect(line(s, "np")).toBeUndefined(); expect(line(s, "hi")).toBeUndefined(); expect(line(s, "meal")!.tax_free_amount).toBe(Math.ceil(250000 * 21 / 31));
    expect(v.checks.some((c: Row) => c.key === "mid" && c.level === "warn")).toBe(true);
    await db.q("UPDATE public.employees SET join_date = '2027-01-01' WHERE name = '직원E'"); await terms("직원E", { starts_on: "2027-01-01", base_pay: 3100000, items: [{ code: "meal", amount: 250000 }], np_base: 3100000, hi_base: 3100000 });
    await one(OFFICE, "SELECT public.delete_pay_terms($1) AS r", [(await db.q("SELECT id FROM public.employee_pay_terms WHERE employee_id = $1 AND starts_on = '2027-01-11'", [id.직원E]))[0].id]);
    expect(blocks(await month("2027-01"))).toContain("stale"); await prepare("2027-01");
    expect(line(slipOf(await month("2027-01"), "직원E"), "meal")).toMatchObject({ amount: 250000, tax_free_amount: 200000 });
  });

  it("최저임금보다 적거나, 뗄 돈이 더 많거나, 새 요율이 예정이면 확정이 막힌다", async () => {
    const t = (await db.q("SELECT id FROM public.employee_pay_terms WHERE employee_id = $1", [id.직원E]))[0].id;
    await terms("직원E", { id: t, starts_on: "2027-01-01", base_pay: 2200000, np_base: 2200000, hi_base: 2200000 }); await prepare("2027-01");
    await taxes("2027-01", { 직원B: 40000, 직원E: 20000 }); let v = await month("2027-01");
    expect(blocks(v)).toEqual(["rate", "min"]); expect(await db.refused(() => confirm(v))).toMatch(/고용보험 새 요율이 아직 「예정」/);
    await terms("직원E", { id: t, starts_on: "2027-01-01", base_pay: 2200000, np_base: 2200000, hi_base: 2200000, min_wage_note: "수습 석 달" }); await prepare("2027-01"); v = await month("2027-01");
    expect(blocks(v)).toEqual(["rate"]);
    await edit(v, { op: "add", slip_id: slipOf(v, "직원E").id, code: "other_ded", name: "가불금 갚음", amount: 9000000 }); v = await month("2027-01"); expect(blocks(v)).toEqual(["rate", "net"]);
    await edit(v, { op: "remove", line_id: line(slipOf(v, "직원E"), "other_ded")!.id });
    await terms("직원E", { id: t, starts_on: "2027-01-01", base_pay: 2600000, np_base: 2600000, hi_base: 2600000 });
    const next = (await db.q("SELECT to_jsonb(r) AS r FROM public.payroll_rates r WHERE kind = '고용_실업' AND starts_on = '2027-01-01'"))[0].r;
    await one(OFFICE, "SELECT public.save_payroll_rate($1::jsonb) AS r", [j({ ...next, status: "안 바뀜" })]);
    await prepare("2027-01"); expect(blocks(await month("2027-01"))).toEqual([]);
  });

  it("줄 고치기: 이유가 있어야 하고, 다시 계산해도 남고, 계산값으로 돌릴 수 있다. 보는 사이 바뀌면 거절", async () => {
    let v = await month("2027-01"); const old = v, l = line(slipOf(v, "직원C"), "night")!;
    expect(await db.refused(() => edit(v, { op: "fix", line_id: l.id, amount: 20000 }))).toMatch(/이유/);
    await edit(v, { op: "fix", line_id: l.id, amount: 20000, reason: "당직비로 맞춤" });
    expect(await db.refused(() => edit(old, { op: "memo", slip_id: slipOf(v, "직원C").id, memo: "x" }))).toMatch(/다른 사람이 고쳤어요/);
    await prepare("2027-01"); v = await month("2027-01"); expect(line(slipOf(v, "직원C"), "night")).toMatchObject({ amount: 20000, calc_amount: 11125, fix_reason: "당직비로 맞춤" });
    await edit(v, { op: "calc", line_id: line(slipOf(v, "직원C"), "night")!.id }); v = await month("2027-01"); expect(line(slipOf(v, "직원C"), "night")).toMatchObject({ amount: 11125, fix_reason: null });
    await edit(v, { op: "add", slip_id: slipOf(v, "직원C").id, code: "leave_pay", days: 3 }); v = await month("2027-01");
    expect(line(slipOf(v, "직원C"), "leave_pay")).toMatchObject({ amount: 355981, qty: 3, unit: "일", formula: "통상시급 14,832.54원 × 8시간 × 3일" });
    await edit(v, { op: "remove", line_id: line(slipOf(v, "직원C"), "leave_pay")!.id });
    expect(slipOf(await month("2027-01"), "직원C")).toMatchObject({ gross: 3570936, net: 3191066 });
  });

  it("확정은 한 번만, 확정 뒤에는 조건·근태를 바꿔도 명세서가 그대로", async () => {
    const v = await month("2027-01");
    expect(await db.refused(() => db.as(OFFICE, "SELECT public.confirm_payroll($1, $2)", [v.run.id, v.run.rev - 1]))).toMatch(/금액이 바뀌었어요/);
    expect(await confirm(v)).toEqual({ already: false }); expect(await confirm(v)).toEqual({ already: true });
    const a = await month("2027-01"); expect(a.remits.map((r: Row) => [r.kind, r.base_month, r.due_on])).toEqual([["국민연금", "2027-01", "2027-02-10"], ["건강보험", "2027-01", "2027-02-10"], ["고용보험", "2027-01", "2027-02-10"], ["산재보험", "2027-01", "2027-02-10"], ["소득세", "2027-02", "2027-03-10"], ["지방소득세", "2027-02", "2027-03-10"]]);
    const np = a.remits[0]; expect(np.employee_part).toBe(a.slips.reduce((n: number, s: Row) => n + amounts(s).np, 0)); expect(np.employee_part).toBe(np.company_part);
    const t = (await db.q("SELECT id FROM public.employee_pay_terms WHERE employee_id = $1", [id.직원C]))[0].id;
    expect(await db.refused(() => terms("직원C", { id: t, base_pay: 1 }))).toMatch(/이미 확정한 급여/); expect(await db.refused(() => db.as(OFFICE, "SELECT public.delete_pay_terms($1)", [t]))).toMatch(/지울 수 없어요/);
    await terms("직원C", { starts_on: "2027-02-01", base_pay: 3500000, np_base: 2900000, hi_base: 2900000 });
    await prepare("2027-01"); expect(slipOf(await month("2027-01"), "직원C").gross).toBe(3570936);
    expect(await db.refused(() => edit(a, { op: "memo", slip_id: a.slips[0].id, memo: "x" }))).toMatch(/이미 확정한/);
    await db.exec(`SELECT set_config('app.uid', '${ADMIN}', false)`);
    expect((await db.q("SELECT public._work_month_locked('2027-01') AS r"))[0].r).toMatch(/다시 열 수 없어요/); await db.exec("SELECT set_config('app.uid', '', false)");
  });

  it("명세서: 보내기 전에는 본인도 못 보고, 다른 직원 것은 주소를 알아도 못 연다. 연 때를 남긴다", async () => {
    const v = await month("2027-01"), mine = slipOf(v, "직원C").id;
    expect(await one(STAFF, "SELECT public.my_payslips() AS r")).toEqual([]); expect(await db.refused(() => db.as(STAFF, "SELECT public.my_payslip($1)", [mine]))).toMatch(/내 명세서가 아니거나/);
    const sent = await one(OFFICE, "SELECT public.issue_payslips($1) AS r", [v.run.id]); expect(sent).toEqual({ count: 2, names: ["직원B", "직원C"], left: 1 });   // 직원E 는 로그인 계정이 없다
    expect((await one(OFFICE, "SELECT public.issue_payslips($1) AS r", [v.run.id])).count).toBe(0);
    await one(OFFICE, "SELECT public.issue_payslips($1, $2, '종이') AS r", [v.run.id, [slipOf(v, "직원E").id]]);
    for (const u of [ADMIN, GUEST, OFFICE]) expect(await db.refused(() => db.as(u, "SELECT public.my_payslip($1)", [mine]))).toMatch(/내 명세서가 아니거나/);
    const list = await one(STAFF, "SELECT public.my_payslips() AS r"); expect(list).toHaveLength(1); expect(j(list)).not.toMatch(/3191066|gross|net/);
    const d = await one(STAFF, "SELECT public.my_payslip($1) AS r", [mine]);
    expect(d).toMatchObject({ name: "직원C", birth: "1990-01-01", pay_date: "2027-02-10", gross: 3570936, deducted: 379870, net: 3191066, period_from: "2026-12-28", ot_min: 600, night_min: 90, hol_min: 480, company: "법인가(주)" });
    expect(d.lines.find((l: Row) => l.code === "hol")).toMatchObject({ side: "지급", qty: 8, unit: "시간", formula: "통상시급 14,832.54원 × 1.5 × 8시간" }); expect(d.lines.some((l: Row) => l.side === "회사부담")).toBe(false);
    expect(slipOf(await month("2027-01"), "직원C").first_viewed_at).not.toBeNull();
    await db.as(STAFF, "SELECT public.send_payslip_question($1, '야간이 왜 1시간 30분이에요?')", [mine]); expect(await db.refused(() => db.as(ADMIN, "SELECT public.send_payslip_question($1, '남의 것')", [mine]))).toMatch(/내 명세서가 아니에요/);
    expect((await one(OFFICE, "SELECT public.payroll_months() AS r")).runs[0].questions).toBe(1);
    expect(await one(OFFICE, "SELECT public.answer_payslip($1, '22시 뒤에 1시간 30분 계셨어요') AS r", [mine])).toBe("직원C");
  });

  it("본 뒤에는 거두기·확정 풀기가 막히고, 정정 명세서는 원래 것 + 차이", async () => {
    const v = await month("2027-01"), s = slipOf(v, "직원C");
    expect(await db.refused(() => db.as(OFFICE, "SELECT public.recall_payslips($1, '틀렸어요')", [v.run.id]))).toMatch(/이미 받아 봤어요/);
    expect(await db.refused(() => db.as(OFFICE, "SELECT public.reopen_payroll($1, '틀렸어요')", [v.run.id]))).toMatch(/이미 보냈어요/);
    const fix = (dry: boolean) => one(OFFICE, "SELECT public.correct_payslip($1, $2::jsonb, '휴일수당을 더 넣음', '2027-02-25', $3) AS r", [s.id, j([{ code: "hol", amount: 200000 }, { code: "ei", amount: 30530 }]), dry]);
    expect(await fix(true)).toMatchObject({ before: { net: 3191066 }, after: { gross: 3570936 + 22009, deducted: 380070, net: 3191066 + 22009 - 200 }, diff: 21809, slip_id: null });
    expect((await month("2027-01")).fixes).toEqual([]);
    const done = await fix(false); expect(done).toMatchObject({ diff: 21809, how: "사내 전산", name: "직원C" }); expect(await db.refused(() => fix(false))).toMatch(/바뀐 금액이 없어요/);
    const d = await one(STAFF, "SELECT public.my_payslip($1) AS r", [done.slip_id]);
    expect(d).toMatchObject({ kind: "정정", parent_id: s.id, reason: "휴일수당을 더 넣음", net: 3191066 + 21809, diff: 21809, gross: 3570936 + 22009 });
    expect(d.lines.find((l: Row) => l.code === "hol")).toMatchObject({ was: 177991, amount: 200000 }); expect(d.lines.find((l: Row) => l.code === "base")).toMatchObject({ was: 2900000, amount: 2900000 });
    const o = await one(STAFF, "SELECT public.my_payslip($1) AS r", [s.id]); expect(o.net).toBe(3191066); expect(o.corrections).toHaveLength(1);
    expect((await month("2027-01")).remits.find((r: Row) => r.kind === "고용보험").employee_part - v.remits.find((r: Row) => r.kind === "고용보험").employee_part).toBe(200);
    expect(await db.refused(() => db.as(OFFICE, "SELECT public.correct_payslip($1, '[]'::jsonb, '더', '2027-02-25')", [done.slip_id]))).toMatch(/원래 명세서/);
  });

  it("이체: 보낸 표시는 한 번만, 풀 수 있고, 마감한 날은 거절. 세금·보험은 고지서 금액과 함께", async () => {
    const v = await month("2027-01"); await db.q("UPDATE public.payroll_runs SET pay_date = '2026-12-24' WHERE id = $1", [v.run.id]);
    const list = await one(OFFICE, "SELECT public.payroll_transfer_list($1) AS r", [v.run.id]); expect(list.map((x: Row) => [x.name, x.number])).toEqual([["직원B", null], ["직원C", "1234567890123"], ["직원E", null]]);
    const pay = (day: string) => one(OFFICE, "SELECT public.mark_payroll_paid($1, NULL, $2) AS r", [v.run.id, day]);
    expect(await db.refused(() => pay("2030-01-01"))).toMatch(/아직 안 보낸 날/);
    await db.q("INSERT INTO public.ledger_settings (id, switch_date, closed_through) VALUES (1, '2026-01-01', '2026-11-30') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-01-01', closed_through = '2026-11-30'"); expect(await db.refused(() => pay("2026-11-30"))).toMatch(/마감/);
    expect(await pay("2026-12-24")).toBe(3); expect(await pay("2026-12-24")).toBe(0);
    expect(await one(OFFICE, "SELECT public.payroll_transfer_list($1) AS r", [v.run.id])).toEqual([]);
    expect(await one(OFFICE, "SELECT public.unmark_payroll_paid($1, NULL, '잘못 눌렀어요') AS r", [v.run.id])).toBe(3); expect(await pay("2026-12-24")).toBe(3);
    const np = v.remits[0]; await one(OFFICE, "SELECT public.save_payroll_remit($1::jsonb) AS r", [j({ id: np.id, billed: np.employee_part * 2 + 10, diff_note: "단수 차이", paid_on: "2026-12-24" })]);
    expect((await month("2027-01")).remits.find((r: Row) => r.kind === "국민연금")).toMatchObject({ paid_on: "2026-12-24", paid_amount: np.employee_part * 2 + 10, diff_note: "단수 차이" });
  });

  it("통장 짝: 제목에 이름·금액이 없고, 급여 명단에 없으면 한 사람 몫은 안 보인다. 짝을 풀면 손으로 한 표시로 돌아간다", async () => {
    const targets = async (who: string) => { await db.exec(`SELECT set_config('app.uid', '${who}', false)`); const r = await db.q("SELECT * FROM public._bank_targets_payroll()"); await db.exec("SELECT set_config('app.uid', '', false)"); return r; };
    const all = await targets(OFFICE), few = await targets(ADMIN); expect(j(all.map((x) => x.title))).not.toMatch(/직원|\d{4,}/); expect(few.filter((x) => /한 사람/.test(x.title))).toEqual([]); expect(all.filter((x) => /한 사람/.test(x.title))).toHaveLength(4);
    const run = all.find((x) => x.title === "1월 월급 한 번에")!;
    const tx = (await db.q("INSERT INTO public.bank_accounts (company_id, bank_name, nickname, account_number_masked, account_number_hash, opening_balance, opening_date) VALUES ($1, '가나은행', '급여', '***1', 'x', 0, '2026-01-01') RETURNING id", [CO]))[0].id;
    const t = (await db.q("INSERT INTO public.bank_transactions (bank_account_id, occurred_at, tx_date, direction, amount, source, tx_fingerprint) VALUES ($1, '2026-12-23T01:00:00Z', '2026-12-23', 'out', $2, 'excel', 'pay-1') RETURNING id", [tx, run.amount]))[0].id;
    expect(await db.refused(() => db.q("SELECT public._bank_target_apply_payroll($1, $2, $3, false)", [run.ref_id, t, Number(run.amount) - 1]))).toMatch(/합계와 달라요/);
    await db.q("SELECT public._bank_target_apply_payroll($1, $2, $3, false)", [run.ref_id, t, run.amount]);
    expect((await month("2027-01")).slips.map((s: Row) => s.paid)).toEqual(Array(3).fill({ on: "2026-12-23", method: "은행", bank: true }));
    expect(await db.refused(() => db.as(OFFICE, "SELECT public.unmark_payroll_paid($1, NULL, '풀래요')", [run.ref_id]))).toMatch(/통장·자금에서/);
    expect((await targets(OFFICE)).some((x) => x.ref_id === run.ref_id)).toBe(false);
    await db.q("SELECT public._bank_target_apply_payroll($1, $2, $3, true)", [run.ref_id, t, run.amount]);
    expect((await month("2027-01")).slips[0].paid).toMatchObject({ bank: false });
  });

  it("이름 없는 합계: 세무 담당은 합계만, 3명보다 적은 지점은 나누지 않는다", async () => {
    await db.q("UPDATE public.payroll_slips SET branch = '강진' WHERE emp_name = '직원E'");
    const rows = async (who: string) => db.as(who, "SELECT * FROM public.payroll_totals('2026-12-01', '2027-12-31')");
    expect(await db.refused(() => rows(STAFF))).toMatch(/권한/); const r = await rows(ADMIN); expect(r).toHaveLength(2);
    const main = r.find((x) => x.headcount === 3)!, v = await month("2027-01"); expect(main).toMatchObject({ branch: null }); expect(Number(main.net)).toBe(v.run.net);
    expect(Number(main.gross) - Number(main.income_tax) - Number(main.local_tax) - Number(main.emp_insurance) - Number(main.other_deduct)).toBe(Number(main.net));
  });

  it("1월 1일에 바뀌는 요율: 12월분을 1월에 줘도 보험은 12월 요율, 소득세는 준 달로", async () => {
    await work("2026-12", "2026-11-30", "2026-12-27", { 직원C: {}, 직원B: {} }); await db.q("UPDATE public.ledger_settings SET closed_through = NULL WHERE id = 1");
    await prepare("2026-12"); await taxes("2026-12", { 직원B: 0, 직원C: 0 }); const v = await month("2026-12"), a = amounts(slipOf(v, "직원C"));
    expect(v.run.pay_date).toBe("2027-01-08"); expect(a).toMatchObject({ np: 137750, hi: 104250, ltc: Math.floor(104250 * 0.1314 / 10) * 10, itax: 0 }); expect(v.slips.map((s: Row) => s.emp_name)).toEqual(["직원B", "직원C"]);
    expect(blocks(v)).toEqual([]); await confirm(v); expect((await month("2026-12")).remits.map((r: Row) => [r.kind, r.base_month])).toEqual([["국민연금", "2026-12"], ["건강보험", "2026-12"], ["고용보험", "2026-12"]]);
    expect((await month("2026-12")).remits[0].due_on).toBe("2027-01-11");   // 10일이 일요일
  });

  it("확정 풀기: 보내거나 이체하기 전이면 이유를 적고 풀 수 있고, 마감한 달이면 거절", async () => {
    let v = await month("2026-12"); expect(await db.refused(() => db.as(OFFICE, "SELECT public.reopen_payroll($1, '')", [v.run.id]))).toMatch(/이유/);
    await db.q("UPDATE public.ledger_settings SET closed_through = '2027-01-31' WHERE id = 1"); expect(await db.refused(() => db.as(OFFICE, "SELECT public.reopen_payroll($1, '식대가 빠졌어요')", [v.run.id]))).toMatch(/마감/);
    await db.q("UPDATE public.ledger_settings SET closed_through = NULL WHERE id = 1"); await db.as(OFFICE, "SELECT public.reopen_payroll($1, '식대가 빠졌어요')", [v.run.id]); v = await month("2026-12");
    expect(v.run.status).toBe("작성중"); expect(v.remits).toEqual([]);
    await db.q("UPDATE public.ledger_settings SET closed_through = '2027-01-31' WHERE id = 1"); expect(blocks(await month("2026-12"))).toEqual(["closed"]); expect(await db.refused(() => confirm(v))).toMatch(/마감/);
    await db.q("UPDATE public.ledger_settings SET closed_through = NULL WHERE id = 1"); await confirm(await month("2026-12"));
  });

  it("세무사 금액 맞춰 보기: 확정 전이면 소득세를 그대로 채운다", async () => {
    await work("2027-02", "2027-02-01", "2027-02-28", { 직원C: {}, 직원B: {}, 직원E: {} }); await prepare("2027-02"); let v = await month("2027-02");
    expect(v.prev_month).toBe("2027-01"); expect(slipOf(v, "직원C").changed).toBe(true);
    await one(OFFICE, "SELECT public.save_payroll_compare($1, $2::jsonb, true) AS r", [v.run.id, j([{ employee_id: id.직원C, amounts: { gross: 3500000, itax: 99000 } }])]);
    v = await month("2027-02"); expect(slipOf(v, "직원C").compare.amounts.gross).toBe(3500000); expect(amounts(slipOf(v, "직원C"))).toMatchObject({ itax: 99000, ltax: 9900 });
    expect(await db.refused(() => edit(v, { op: "itax_all", rows: [{ slip_id: slipOf(v, "직원B").id, amount: -1 }] }))).toMatch(/0원 이상/);
    expect(await db.refused(() => edit(v, { op: "itax_all", rows: [{ slip_id: v.run.id, amount: 1 }] }))).toMatch(/찾지 못했어요/);
    await edit(v, { op: "itax_last" }); expect(amounts(slipOf(await month("2027-02"), "직원E")).itax).toBe(20000);   // 과세 급여가 지난달과 같은 사람만
    v = await month("2027-02"); await edit(v, { op: "itax_all", rows: [{ slip_id: slipOf(v, "직원E").id, amount: 21000 }] }); expect(amounts(slipOf(await month("2027-02"), "직원E"))).toMatchObject({ itax: 21000, ltax: 2100 });
    v = await month("2027-02"); await edit(v, { op: "itax_all", rows: [{ slip_id: slipOf(v, "직원E").id, amount: 20000 }] });
    expect(line(slipOf(await month("2027-02"), "직원B"), "itax")!.filled).toBe(true);
  });

  it("월급날 순서: 관리자에게는 순서도 기한도 안 보이고, 단계가 자료대로 선다", async () => {
    await db.exec("SELECT set_config('app.uid', '', false)");
    const board = (who: string) => one(who, "SELECT public.flow_board() AS r");
    expect(j(await board(ADMIN))).not.toMatch(/월급|payday/); expect(await db.refused(() => db.as(ADMIN, "SELECT public.flow_open('payday', '2027-01', 'x', $1)", [CO]))).toMatch(/권한|순서/);
    const f = (await db.q("SELECT public._flow_facts_payday('2027-01', $1) AS r", [CO]))[0].r as Row[]; expect(f.map((x) => [x.key, x.done ?? null])).toEqual([["work", true], ["lines", true], ["confirm", true], ["issue", true], ["pay", true], ["remit", null]]);
    expect(j(f)).not.toMatch(/\d{5,}/);
    const g = (await db.q("SELECT public._flow_facts_payday('2027-02', $1) AS r", [CO]))[0].r as Row[]; expect(g.map((x) => x.done ?? null)).toEqual([true, false, false, false, false, null]); expect(g[1].facts).toMatchObject({ people: 3, made: true });
    const h = (await db.q("SELECT public._flow_facts_payday('2027-03', $1) AS r", [CO]))[0].r as Row[]; expect(h[0].done).toBe(false); expect(h[1].blocked[0].text).toMatch(/계산하기 전/);
    const due = await db.q("SELECT * FROM public._due_feed_payroll('2027-02-01', '2027-03-31')"); expect(due.length).toBeGreaterThan(2); expect(due.every((x) => x.audience === "staff" && x.people.length === 1 && x.people[0] === OFFICE)).toBe(true); expect(j(due.map((x) => x.title))).not.toMatch(/\d{3,}원|직원/);
  });

  it("급여는 변경 기록·휴지통에 한 줄도 안 남는다", async () => {
    const all = j(await db.q("SELECT * FROM public.audit_log")) + j(await db.q("SELECT * FROM public.deleted_rows")); expect(all).not.toMatch(/payroll|pay_terms|3570936|2900000|3191066/);
    expect(await db.q("SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relname ~ '^(payroll_|pay_items|employee_pay_|work_)'")).toEqual([]);
    expect(await db.q("SELECT 1 FROM public.payroll_log WHERE note ~ '[0-9]{5,}'")).toEqual([]);
    await db.as(OFFICE, "SELECT public.set_payroll_viewer($1, 'view')", [ADMIN]); expect((await month("2027-01", CO, ADMIN)).can).toBe(false); expect(await db.refused(() => db.as(ADMIN, "SELECT public.prepare_payroll($1, '2027-02')", [CO]))).toMatch(/보기만/);
    await db.as(OFFICE, "SELECT public.set_payroll_viewer($1, NULL)", [ADMIN]); expect(await db.refused(() => month("2027-01", CO, ADMIN))).toMatch(/볼 사람/);
  });

  it("회사가 둘이면 직원은 자기 회사 급여에만 들어간다", async () => {
    await one(OFFICE, "SELECT public.save_payroll_settings($1::jsonb) AS r", [j({ company_id: CO2, first_month: "2027-02", pay_day: 31, pay_month_offset: 0 })]);
    await one(OFFICE, "SELECT public.save_pay_terms($1::jsonb) AS r", [j({ employee_id: id.직원F, company_id: CO2, starts_on: "2027-02-01", job: "사무", base_pay: 2400000, overtime: false, np_base: 2400000, hi_base: 2400000 })]);
    expect(await db.refused(() => prepare("2027-01", CO2))).toMatch(/2027-02부터/); await prepare("2027-02", CO2); const v = await month("2027-02", CO2);
    expect(v.slips.map((s: Row) => s.emp_name)).toEqual(["직원F"]); expect(v.run.pay_date).toBe("2027-02-26"); expect((await month("2027-02")).slips.map((s: Row) => s.emp_name)).toEqual(["직원B", "직원C", "직원E"]);
  });

  it("그만둔 달: 다닌 날만큼, 지난달에 그만뒀어도 계산 기간에 일한 시간은 준다", async () => {
    await db.q("UPDATE public.employees SET resigned_at = '2027-02-14', is_active = false WHERE name = '직원E'"); await prepare("2027-02"); let v = await month("2027-02");
    expect(line(slipOf(v, "직원E"), "base")!.amount).toBe(Math.ceil(2600000 * 14 / 28)); expect(amounts(slipOf(v, "직원E")).np).toBe(130000); expect(v.checks.some((c: Row) => c.key === "quit")).toBe(true);
    await db.q("UPDATE public.employees SET resigned_at = '2027-01-31' WHERE name = '직원E'"); await work("2027-02", "2027-02-01", "2027-02-28", { 직원C: {}, 직원B: {}, 직원E: { ot: 120 } }); await prepare("2027-02"); v = await month("2027-02");
    expect(amounts(slipOf(v, "직원E"))).toEqual({ ot: Math.ceil(Math.round(2600000 / 209 * 1e4) / 1e4 * 1.5 * 2), ei: Math.floor(37321 * 0.009 / 10) * 10, ei_co: Math.floor(37321 * 0.009 / 10) * 10 + 90, wc_co: Math.floor(37321 * 0.0086 / 10) * 10, itax: 20000, ltax: 2000 });
  });
});
