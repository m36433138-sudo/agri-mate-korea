import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { todayKst } from "@/lib/kstDate";
import { addDays } from "@/lib/due";

const today = todayKst();
const plus = (n: number) => addDays(today, n);
const PNG = "data:image/png;base64," + "A".repeat(400);

describe.skipIf(!hasFullDb)("직원 서류 · 입사/퇴사 · 안전교육 (0152)", () => {
  let db: FullDb;
  let company = "", staffEmp = "", clerkEmp = "", adminEmp = "";
  const call = async (u: string, fn: string, ...a: unknown[]) => (await db.as(u, `SELECT ${fn}(${a.map((_, i) => `$${i + 1}`).join(", ")}) r`, a.map((x) => (x !== null && typeof x === "object" ? JSON.stringify(x) : x))))[0].r as Row;
  const move = (id: string) => call(ADMIN, "hr_move", id);
  const task = async (id: string, key: string) => ((await move(id)).tasks as Row[]).find((t) => t.key === key)!;
  const emp = async (u: string) => (await db.q("SELECT id FROM employees WHERE user_id = $1", [u]))[0].id as string;
  const signFor = async (n: number, employee: string, name: string, template: string, data: Row = {}) => {
    await call(ADMIN, "save_signed_doc", { id: uid(n), template, company_id: company, employee_id: employee, data });
    await call(ADMIN, "sign_doc", { id: uid(n), rev: 1, how: "화면", read: 9, signer_name: name, relation: "본인", signature: PNG });
  };

  beforeAll(async () => {
    db = await openFullDb();
    await db.q("INSERT INTO companies (company_name, ceo_name, is_default) VALUES ('법인가(주)', '대표가', true)");
    company = (await db.q("SELECT id FROM companies LIMIT 1"))[0].id as string;
    [staffEmp, clerkEmp, adminEmp] = [await emp(STAFF), await emp(CLERK), await emp(ADMIN)];
    await db.grant(CLERK, "view_documents", "manage_documents");
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("관리자만 하고, 두 번 눌러도 하나만 생긴다", async () => {
    const p = { id: uid(301), kind: "in", employee_id: staffEmp, on_date: today };
    for (const u of [CLERK, STAFF, GONE, GUEST]) for (const f of [() => call(u, "start_hr_move", p), () => call(u, "hr_papers"), () => call(u, "hr_move", uid(301))]) expect(await db.refused(f)).toContain("관리자만");
    for (const t of ["hr_moves", "hr_tasks", "safety_sessions", "safety_attendees", "safety_targets"]) expect(await db.refused(() => db.as(ADMIN, `SELECT * FROM ${t}`)), t).toContain("permission denied");
    await call(ADMIN, "start_hr_move", p);
    expect((await call(ADMIN, "start_hr_move", p)).already).toBe(true);
    expect((await call(ADMIN, "start_hr_move", { ...p, id: uid(302) })).id).toBe(uid(301));
    expect((await move(uid(301))).tasks).toHaveLength(12);
    expect((await db.q("SELECT join_date::text d FROM employees WHERE id = $1", [staffEmp]))[0].d).toBe(today);
  });

  it("기한은 입사일에서 셈하고, 제목에 이름이 없으며, 관리자에게만 간다", async () => {
    const [{ n }] = await db.q("SELECT (date_trunc('month', $1::date) + interval '1 month 14 days')::date::text n", [today]);
    expect((await task(uid(301), "nhis_on")).due_on).toBe(plus(13));
    expect((await task(uid(301), "nps_on")).due_on).toBe(n);
    const feed = async (u: string) => ((await db.as(u, "SELECT * FROM due_feed(60)")) as Row[]).filter((r) => r.source === "staff_move");
    expect((await feed(ADMIN)).map((r) => r.title)).toContain("새 직원 · 건강보험 가입 신고");
    expect((await feed(ADMIN)).map((r) => r.title).join()).not.toContain("직원C");
    expect(await feed(STAFF)).toEqual([]);
    expect(await feed(CLERK)).toEqual([]);
    await call(ADMIN, "set_hr_task", (await task(uid(301), "nhis_on")).id, "끝", today, null);
    expect((await feed(ADMIN)).map((r) => r.title)).not.toContain("새 직원 · 건강보험 가입 신고");
    await call(ADMIN, "set_hr_task", (await task(uid(301), "nhis_on")).id, "할 일", null, null);
    expect((await feed(ADMIN)).map((r) => r.title)).toContain("새 직원 · 건강보험 가입 신고");
  });

  it("서명·정보·계정이 있으면 저절로 끝나고, 금액과 이유 없는 「해당 없음」은 받지 않는다", async () => {
    expect((await task(uid(301), "labor")).done).toBe(false);
    await signFor(310, staffEmp, "직원C", "labor", { "일 시작하는 날": today, "일하는 곳": "장흥", "하는 일": "수리", "일하는 요일": "월~금", "일하는 시간": "08:30~17:30", "쉬는 시간": "12:00~13:00", "쉬는 날": "일요일", "임금 조건서 준 날": today });
    expect((await task(uid(301), "labor")).done).toBe(true);
    expect((await task(uid(301), "account")).done).toBe(true);
    expect((await task(uid(301), "info")).more).toEqual(expect.arrayContaining(["전화", "주소"]));
    await db.q("UPDATE employees SET phone='010', address='장흥', birth_date='1990-01-01', team='기사팀', branch='장흥', emergency_contact='가족', company_id=$2 WHERE id=$1", [staffEmp, company]);
    expect((await task(uid(301), "info")).done).toBe(true);
    const finger = (await task(uid(301), "consent_finger")).id;
    expect(await db.refused(() => call(ADMIN, "set_hr_task", finger, "해당 없음", null, ""))).toContain("왜 안 해도");
    expect(await db.refused(() => call(ADMIN, "set_hr_task", finger, "끝", plus(1), null))).toContain("오늘까지만");
    expect(await db.refused(() => call(ADMIN, "set_hr_task", finger, "끝", null, "월급 3,000,000원"))).toContain("금액을 적지");
    expect((await call(ADMIN, "set_hr_task", finger, "해당 없음", null, "시트에 직접 적기로 함")).done).toBe(true);
  });

  it("순서대로 하기: 남은 일이 없는 단계는 저절로 넘어간다", async () => {
    const sug = ((await db.as(ADMIN, "SELECT flow_board() b"))[0].b as Row[]).find((k) => k.key === "hire")!;
    expect(sug.suggest.map((s: Row) => s.subject)).toEqual([uid(301)]);
    expect(((await db.as(CLERK, "SELECT flow_board() b"))[0].b as Row[]).map((k) => k.key)).not.toContain("hire");
    const run = (await db.as(ADMIN, "SELECT flow_open('hire', $1, '직원C 님 입사') id", [uid(301)]))[0].id;
    const st = async () => Object.fromEntries(((await db.as(ADMIN, "SELECT flow_refresh($1) s", [run]))[0].s.steps as Row[]).map((s) => [s.key, s.state]));
    expect(await st()).toMatchObject({ info: "done", contract: "ready", papers: "waiting" });
    await call(ADMIN, "set_hr_task", (await task(uid(301), "pay_paper")).id, "끝", null, null);
    expect(await st()).toMatchObject({ contract: "done", papers: "ready" });
    expect((await move(uid(301))).run_id).toBe(run);
    // 필수가 아닌 자격증은 남아 있어도 막지 않는다
    for (const k of ["consent_staff", "secrecy", "bank_copy"]) await call(ADMIN, "set_hr_task", (await task(uid(301), k)).id, "끝", null, null);
    expect(await st()).toMatchObject({ papers: "done", insurance: "ready" });
  });

  it("교육: 서명해야 받은 것으로 세고, 서명한 뒤 내용을 바꾸면 다시 서명받는다", async () => {
    const p = { id: uid(320), kind: "채용 때", held_on: today, minutes: 60, branch: "장흥", topic: "예취날·리프트 조심", people: [staffEmp, clerkEmp] };
    expect(await db.refused(() => call(STAFF, "save_safety_session", p))).toContain("권한");
    expect(await db.refused(() => call(CLERK, "save_safety_session", { ...p, held_on: plus(1) }))).toContain("오늘까지만");
    await call(CLERK, "save_safety_session", p);
    expect((await call(CLERK, "save_safety_session", p)).already).toBe(true);
    expect(await db.refused(() => call(CLERK, "close_safety_session", uid(320), false))).toContain("한 명도");
    expect((await task(uid(301), "safety")).done).toBe(false);
    expect(await db.refused(() => call(STAFF, "sign_safety", uid(320), clerkEmp, PNG))).toContain("권한");
    await call(STAFF, "sign_safety", uid(320), staffEmp, PNG);
    expect((await call(STAFF, "sign_safety", uid(320), staffEmp, PNG)).already).toBe(true);
    expect((await task(uid(301), "safety")).done).toBe(true);
    const h = await call(CLERK, "safety_home", null);
    expect((h.people as Row[]).find((x) => x.id === staffEmp)!.done).toEqual([{ kind: "채용 때", held_on: today, minutes: 60 }]);
    expect((h.people as Row[]).find((x) => x.id === clerkEmp)!.done).toEqual([]);
    expect(await db.refused(() => call(CLERK, "save_safety_session", { ...p, rev: 1, minutes: 480 }))).toContain("서명을 다시");
    expect(await db.refused(() => call(CLERK, "save_safety_session", { ...p, rev: 1, people: [clerkEmp] }))).toContain("뺄 수 없어요");
    expect(await db.refused(() => call(ADMIN, "delete_safety_session", uid(320), "잘못"))).toContain("3년 동안");
    await call(CLERK, "save_safety_session", { ...p, rev: 1, minutes: 480, clear_signs: true });
    expect((await task(uid(301), "safety")).done).toBe(false);
    await call(CLERK, "sign_safety", uid(320), staffEmp, PNG);
    await call(CLERK, "close_safety_session", uid(320), false);
    expect(await db.refused(() => call(CLERK, "sign_safety", uid(320), clerkEmp, PNG))).toContain("마친 교육");
    expect(await db.refused(() => call(CLERK, "save_safety_session", { ...p, rev: 3 }))).toContain("마친 교육");
    await call(CLERK, "close_safety_session", uid(320), true);
    expect(await db.refused(() => call(CLERK, "set_safety_target", "safety_field", 360, true, "노무사", today))).toContain("관리자만");
    expect((await call(ADMIN, "set_safety_target", "safety_field", 360, true, "노무사", today)).confirmed_on).toBe(today);
  });

  it("내 서류: 본인 것만, 급여 없이", async () => {
    const mine = await call(STAFF, "my_docs");
    expect((mine.signed as Row[]).map((s) => s.title)).toEqual(["근로계약서"]);
    expect(mine.lessons).toHaveLength(1);
    expect((await call(CLERK, "my_docs")).signed).toEqual([]);
    for (const u of [GONE, GUEST]) expect(await db.refused(() => call(u, "my_docs"))).toContain("직원만");
  });

  it("퇴사: 지문·계정을 닫지 않으면 끝나지 않고, 닫으면 바로 전산에 못 들어온다", async () => {
    const p = { id: uid(330), kind: "out", employee_id: staffEmp, last_day: today, reason_kind: "스스로 그만둠" };
    expect(await db.refused(() => call(ADMIN, "start_hr_move", { ...p, reason_kind: "" }))).toContain("왜 그만두는지");
    expect(await db.refused(() => call(ADMIN, "start_hr_move", { ...p, last_day: plus(-3) }))).toContain("입사일보다");
    await call(ADMIN, "start_hr_move", p);
    const m = await move(uid(330));
    expect(m.on_date).toBe(plus(1));
    expect((await task(uid(330), "settle")).due_on).toBe(plus(14));
    await signFor(331, staffEmp, "직원C", "consent_finger", { "지문 대신 할 수 있는 방법": "시트" });
    expect(await db.refused(async () => call(ADMIN, "set_hr_task", (await task(uid(330), "finger_off")).id, "해당 없음", null, "안 씀"))).toContain("단말기에서 지우고");
    expect(await db.refused(async () => call(ADMIN, "set_hr_task", (await task(uid(330), "account_off")).id, "끝", null, null))).toContain("계정 닫기");
    await db.q("INSERT INTO operation_rows (branch, row_index, source_tab, customer_name, technician, is_completed) VALUES ('장흥', 1, 'active', '고객가', '직원C, 직원B', false)");
    expect((await task(uid(330), "work")).more).toMatchObject({ board: 1, visits: 0 });
    expect(await db.refused(() => call(STAFF, "close_hr_account", uid(330), false))).toContain("관리자만");
    await call(ADMIN, "close_hr_account", uid(330), false);
    expect((await db.q("SELECT is_staff($1) s", [STAFF]))[0].s).toBe(false);
    expect(await db.refused(() => call(STAFF, "my_docs"))).toContain("직원만");
    expect((await task(uid(330), "account_off")).done).toBe(true);
    expect(await db.refused(() => call(ADMIN, "cancel_hr_move", uid(330), "마음을 바꿈"))).toContain("계정을 먼저");
    await call(ADMIN, "close_hr_account", uid(330), true);
    expect((await db.q("SELECT is_staff($1) s", [STAFF]))[0].s).toBe(true);
    await call(ADMIN, "cancel_hr_move", uid(330), "마음을 바꿈");
    expect(((await call(ADMIN, "hr_papers")).moves as Row[]).map((x) => x.id)).toEqual([uid(301)]);
    // 내 계정은 내가 못 닫는다
    await call(ADMIN, "start_hr_move", { id: uid(340), kind: "out", employee_id: adminEmp, last_day: today, reason_kind: "정년" });
    expect(await db.refused(() => call(ADMIN, "close_hr_account", uid(340), false))).toContain("내 계정은");
  });

  it("급여 금액을 담는 칸이 없다", async () => {
    const cols = await db.q("SELECT table_name || '.' || column_name c FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('hr_moves','hr_tasks','safety_sessions','safety_attendees','company_documents','signed_docs') AND column_name ~ 'pay_|salary|wage|amount'");
    expect(cols).toEqual([]);
  });
});
