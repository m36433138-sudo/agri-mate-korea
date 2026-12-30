/** 0159 작업 챙기기(약속·진단·부품 기다림·나가기 전 확인·손님께 알림) SQL. 구조 묶음이 있을 때만 돈다 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb } from "@/test/fullDb";

describe.skipIf(!hasFullDb)("작업 챙기기 SQL", () => {
  let db: FullDb;
  const [A, B, S, S2, NEW, USED] = [uid(901), uid(902), uid(903), uid(904), uid(911), uid(912)];
  const save = async (who: string, id: string, p: Record<string, unknown>) => (await db.as(who, "SELECT public.save_board_job($1, $2) r", [id, JSON.stringify(p)]))[0].r;
  const row = async (id: string) => (await db.q("SELECT *, promised_on::text AS due, plan_on::text AS plan FROM public.operation_rows WHERE id = $1", [id]))[0];
  const day = async (n: number) => (await db.q("SELECT ((now() AT TIME ZONE 'Asia/Seoul')::date + $1::int)::text d", [n]))[0].d as string;

  beforeAll(async () => {
    db = await openFullDb();
    await db.q("INSERT INTO public.board_prep_templates (kind, items) VALUES ('new', '{점검,세차}'), ('used', '{정비,세차}') ON CONFLICT (kind) DO NOTHING");
    await db.q(`INSERT INTO public.machines (id, model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, sale_price) VALUES
      ($1, 'YR8D', 'T-1', '얀마', '이앙기', '새기계', '재고중', '2026-03-10', 0, 0), ($2, 'YT490', 'T-2', '얀마', '트랙터', '중고기계', '재고중', '2026-03-10', 0, 0)`, [NEW, USED]);
    await db.q(`INSERT INTO public.operation_rows (id, branch, row_index, source_tab, status_label, customer_name, machine, model, phone, requirements, machine_id, created_by) VALUES
      ($1, '장흥', 901, 'active', '수리대기', '고객가', '이앙기', 'YR6D', '010-0000-0001', '시동이 안 걸림', NULL, $5),
      ($2, '강진', 902, 'active', '수리중', '고객나', '콤바인', 'YH6115', NULL, '소리가 남', NULL, $5),
      ($3, '장흥', 903, 'active', '수리대기', '재고 중고', '농업용 트랙터', 'YT490', NULL, NULL, $6, $5),
      ($4, '장흥', 904, 'active', '수리대기', '고객다', '이앙기', 'YR8D', NULL, NULL, NULL, $5)`, [A, B, S, S2, CLERK, USED]);
    await db.grant(CLERK, "view_operations", "manage_operations"); await db.grant(STAFF, "view_operations");
  }, 120_000);
  afterAll(() => db?.close());

  it("보낸 칸만 바뀌고, 모르는 칸·없는 작업·손님·퇴사자는 거절한다", async () => {
    const d = await day(2);
    await save(CLERK, A, { promised_on: d, technician: "직원C" });
    await save(STAFF, A, { diagnosis: " 연료 필터 막힘 " });
    expect(await row(A)).toMatchObject({ due: d, technician: "직원C", diagnosis: "연료 필터 막힘", status_label: "수리대기", requirements: "시동이 안 걸림" });
    expect(await db.refused(() => save(CLERK, A, { status_label: "수리중" }))).toMatch(/모르는 칸/);
    expect(await db.refused(() => save(CLERK, uid(999), { plan_on: d }))).toMatch(/찾지 못했어요/);
    for (const who of [GUEST, GONE]) expect(await db.refused(() => save(who, A, { diagnosis: "x" }))).toBeTruthy();
    expect((await row(A)).diagnosis).toBe("연료 필터 막힘");
  });

  it("0163 사용시간은 수리내역과 서로 따라가고, 하는 일과 기다리는 부품은 정해진 값만 받는다", async () => {
    await save(STAFF, B, { machine_hours: 606, work_kind: "분해수리", waiting_for: " 약제살포기 " });
    expect(await row(B)).toMatchObject({ machine_hours: 606, work_kind: "분해수리", waiting_for: "약제살포기" });
    expect(await db.refused(() => save(STAFF, B, { work_kind: "아무거나" }))).toBeTruthy();
    expect(await db.refused(() => save(STAFF, B, { machine_hours: 100000 }))).toBeTruthy();
    await db.as(CLERK, "INSERT INTO public.operation_repair_drafts (branch, row_index, customer_name, operating_hours) VALUES ('강진', 902, '고객나', 610)");
    expect((await row(B)).machine_hours).toBe(610);
    const draft = async () => (await db.q("SELECT operating_hours h FROM public.operation_repair_drafts WHERE branch = '강진' AND row_index = 902"))[0].h;
    await save(STAFF, B, { machine_hours: 612 });
    expect(await draft()).toBe(612);
    // 앞 손님이 남긴 수리내역과는 섞이지 않고, 수리내역에서 비워도 현황판은 그대로다
    await db.q("UPDATE public.operation_repair_drafts SET operating_hours = NULL WHERE branch = '강진' AND row_index = 902");
    await db.q("UPDATE public.operation_repair_drafts SET customer_name = '옛고객', operating_hours = 99 WHERE branch = '강진' AND row_index = 902");
    expect((await row(B)).machine_hours).toBe(612);
    await save(STAFF, B, { waiting_for: "" });
    expect((await row(B)).waiting_for).toBeNull();
  });

  it("손님 답은 금액이 있어야 적히고, 금액이 바뀌면 다시 여쭤 보게 지워진다", async () => {
    expect(await db.refused(() => save(CLERK, A, { consent: "동의" }))).toMatch(/예상 금액을 먼저/);
    await save(CLERK, A, { quote_amount: 150000 });
    await save(CLERK, A, { consent: "동의", consent_how: "전화" });
    expect(await row(A)).toMatchObject({ quote_consent: "동의", quote_consent_how: "전화", quote_consent_by: "직원B" });
    await save(STAFF, A, { quote_amount: 150000, diagnosis: "연료 필터" });
    expect((await row(A)).quote_consent).toBe("동의");
    await save(STAFF, A, { quote_amount: 200000 });
    expect(await row(A)).toMatchObject({ quote_consent: null, quote_consent_how: null, quote_consent_at: null, quote_consent_by: null });
    await save(STAFF, A, { quote_amount: 210000, consent: "동의", consent_how: "만나서" });
    expect(await row(A)).toMatchObject({ quote_consent: "동의", quote_consent_by: "직원C" });
    // 이름을 지어 보내도 서버가 적은 사람은 안 바뀐다
    await db.as(CLERK, "UPDATE public.operation_rows SET quote_consent_by = '아무개', told_by = '아무개' WHERE id = $1", [A]);
    expect(await row(A)).toMatchObject({ quote_consent_by: "직원C", told_by: null });
    await save(STAFF, A, { quote_amount: null });
    expect(await row(A)).toMatchObject({ quote_amount: null, quote_consent: null });
  });

  it("손님께 알린 것은 누가 언제인지 남고, 취소할 수 있다", async () => {
    await save(CLERK, A, { told: "접수" });
    const first = await row(A);
    expect(first).toMatchObject({ told_what: "접수", told_by: "직원B" });
    await save(STAFF, A, { told: "다 됨" });
    expect(await row(A)).toMatchObject({ told_what: "다 됨", told_by: "직원C" });
    await save(STAFF, A, { told: null });
    expect(await row(A)).toMatchObject({ told_what: null, told_at: null, told_by: null });
  });

  it("나가기 전 확인: 기본 목록으로 한 번만 시작하고, 두 번 눌러도 체크가 안 지워진다. 재고 기계는 출고 준비 그대로", async () => {
    const start = async (id: string) => (await db.as(STAFF, "SELECT public.start_board_check($1) r", [id]))[0].r as { k: string; label: string; done_by: string | null }[];
    const list = await start(A);
    expect(list).toHaveLength(5);
    await db.as(STAFF, "SELECT public.set_prep_check($1, $2, true)", [A, list[0].k]);
    expect((await start(A))[0]).toMatchObject({ k: list[0].k, done_by: "직원C" });
    const stock = (await row(S)).prep_checks;
    expect(stock.length).toBeGreaterThan(0);
    expect(await start(S)).toEqual(stock);
    expect(await db.refused(() => db.as(GUEST, "SELECT public.start_board_check($1)", [A]))).toBeTruthy();
    expect(await db.refused(() => db.as(CLERK, "INSERT INTO public.board_prep_templates (kind, items) VALUES ('customer', '{}') ON CONFLICT (kind) DO UPDATE SET items = '{}'"))).toBeTruthy();
    // 손님 줄을 재고 기계로 바꾸면 재고 목록으로
    await start(S2);
    await db.as(CLERK, "UPDATE public.operation_rows SET machine_id = $2, customer_name = '재고 새 기계' WHERE id = $1", [S2, NEW]);
    const tpl = (await db.q("SELECT items FROM public.board_prep_templates WHERE kind = 'new'"))[0].items;
    expect((await row(S2)).prep_checks.map((x: { label: string }) => x.label)).toEqual(tpl);
  });

  it("시트 가져오기로 다른 손님 일이 들어오면 앞 손님 것을 지우고, 이름만 고친 것은 그대로 둔다", async () => {
    await save(CLERK, B, { promised_on: await day(1), diagnosis: "체인 늘어남", quote_amount: 100000, consent: "동의" });
    await db.as(CLERK, "SELECT public.start_board_check($1)", [B]);
    await db.as(CLERK, "UPDATE public.operation_rows SET customer_name = '고객나(강진)' WHERE id = $1", [B]);
    await db.as(CLERK, "UPDATE public.operation_rows SET customer_name = '고객마' WHERE id = $1", [B]);
    expect(await row(B)).toMatchObject({ diagnosis: "체인 늘어남", quote_consent: "동의" });
    await db.as(ADMIN, "UPDATE public.operation_rows SET customer_name = '고객바', model = 'YT488', machine = '농업용 트랙터', requirements = '오일 교환' WHERE id = $1", [B]);
    expect(await row(B)).toMatchObject({ machine_hours: null, work_kind: null, waiting_for: null, due: null, diagnosis: null, quote_amount: null, quote_consent: null, prep_checks: null });
  });

  it("지운 작업을 되살리면 약속·답·확인도 돌아온다", async () => {
    const d = await day(3);
    await save(CLERK, A, { promised_on: d, plan_on: d, quote_amount: 90000, consent: "동의", consent_how: "문자", told: "예상 금액", machine_hours: 33, work_kind: "세팅", waiting_for: "묘매트" });
    const before = await row(A);
    await db.as(CLERK, "DELETE FROM public.operation_rows WHERE id = $1", [A]);
    const log = (await db.q("SELECT id FROM public.audit_log WHERE table_name = 'operation_rows' AND action = '삭제' AND row_id = $1", [A]))[0].id;
    await db.as(ADMIN, "SELECT public.restore_operation_row($1, 950)", [log]);
    const after = await row(A);
    for (const k of ["due", "plan", "diagnosis", "quote_amount", "quote_consent", "quote_consent_how", "quote_consent_by", "told_what", "told_by", "prep_checks", "machine_hours", "work_kind", "waiting_for"]) expect(after[k], k).toEqual(before[k]);
    expect(String(after.told_at)).toBe(String(before.told_at));
  });

  it("다가오는 기한에는 맡은 기사에게만, 금액 없이 보이고 수리가 끝나면 빠진다", async () => {
    const mine = async (who: string) => (await db.as(who, "SELECT * FROM public.due_feed(14) WHERE source = 'board'"));
    expect(await mine(STAFF)).toMatchObject([{ source_id: A, title: "수리 약속 · 고객가 YR6D", url: `/dashboard/operations?job=${A}` }]);
    expect(await mine(CLERK)).toEqual([]);
    await save(CLERK, A, { technician: null });
    expect(await mine(CLERK)).toHaveLength(1);
    expect(await mine(STAFF)).toEqual([]);
    await db.q("UPDATE public.operation_rows SET status_label = '수리완료' WHERE id = $1", [A]);
    expect(await mine(CLERK)).toEqual([]);
  });

  it("부품: 시킨 날·오는 날, 시킨 사람은 서버가 적는다. 출고한 작업은 못 고친다", async () => {
    const [n] = await db.as(CLERK, "INSERT INTO public.repair_notes (branch, row_index, content) VALUES ('장흥', 950, '벨트 ×1') RETURNING id, ordered_by");
    expect(await db.refused(() => db.as(CLERK, "UPDATE public.repair_notes SET expected_on = '2027-01-05' WHERE id = $1", [n.id]))).toBeTruthy();
    await db.as(CLERK, "UPDATE public.repair_notes SET ordered_on = '2027-01-02', expected_on = '2027-01-05', ordered_by = '아무개' WHERE id = $1", [n.id]);
    await db.as(STAFF, "UPDATE public.repair_notes SET expected_on = '2027-01-07' WHERE id = $1", [n.id]);
    expect((await db.q("SELECT ordered_by, expected_on::text e FROM public.repair_notes WHERE id = $1", [n.id]))[0]).toEqual({ ordered_by: "직원B", e: "2027-01-07" });
    await db.as(CLERK, "UPDATE public.repair_notes SET ordered_on = NULL, expected_on = NULL WHERE id = $1", [n.id]);
    expect((await db.q("SELECT ordered_by FROM public.repair_notes WHERE id = $1", [n.id]))[0].ordered_by).toBeNull();
    await db.q("UPDATE public.operation_rows SET is_completed = true WHERE id = $1", [A]);
    expect(await db.refused(() => save(CLERK, A, { diagnosis: "x" }))).toMatch(/이미 출고/);
  });
});
