import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { todayKst } from "@/lib/kstDate";
import { addDays } from "@/lib/due";

const today = todayKst();
const plus = (n: number) => addDays(today, n);
const PNG = "data:image/png;base64," + "A".repeat(400);

describe.skipIf(!hasFullDb)("문서함 · 서명 문서 (0151)", () => {
  let db: FullDb;
  let company = "", staffEmp = "", clerkEmp = "";
  const call = async (u: string, fn: string, ...a: unknown[]) => (await db.as(u, `SELECT ${fn}(${a.map((_, i) => `$${i + 1}`).join(", ")}) r`, a.map((x) => (x !== null && typeof x === "object" ? JSON.stringify(x) : x))))[0].r as Row;
  const put = async (path: string) => { await db.q("INSERT INTO storage.objects (bucket_id, name) VALUES ('company-docs', $1) ON CONFLICT DO NOTHING", [path]); return { path, name: "scan.pdf", mime: "application/pdf", size: 1000 }; };
  const doc = async (n: number, x: Row = {}) => ({ id: uid(n), kind: "rent", title: `서류 ${n}`, company_id: company, issued_on: "2026-01-01", valid_until: plus(5), files: [await put(`d/${uid(n)}/${uid(n + 5000)}.pdf`)], ...x });
  const home = async (u: string) => ((await call(u, "documents_home")).rows as Row[]).map((r) => r.id);
  const feed = async (u: string) => (await db.as(u, "SELECT * FROM due_feed(60)")) as Row[];

  beforeAll(async () => {
    db = await openFullDb();
    await db.q("INSERT INTO companies (company_name, ceo_name, is_default) VALUES ('법인가(주)', '대표가', true)");
    company = (await db.q("SELECT id FROM companies LIMIT 1"))[0].id as string;
    staffEmp = (await db.q("SELECT id FROM employees WHERE user_id = $1", [STAFF]))[0].id as string;
    clerkEmp = (await db.q("SELECT id FROM employees WHERE user_id = $1", [CLERK]))[0].id as string;
    await db.q("INSERT INTO customers (id, name, phone) VALUES ($1, '고객가', '010-0000-0001'), ($2, '고객나', '010-0000-0002')", [uid(901), uid(902)]);
    await db.grant(CLERK, "view_documents", "manage_documents");
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("표는 직접 못 열고, 권한 없는 사람은 문서함을 못 본다", async () => {
    for (const t of ["company_documents", "doc_files", "doc_log", "signed_docs", "doc_templates", "doc_kinds"]) expect(await db.refused(() => db.as(ADMIN, `SELECT * FROM ${t}`)), t).toContain("permission denied");
    for (const u of [STAFF, GONE, GUEST]) {
      expect(await db.refused(() => home(u))).toContain("권한이 없어요");
      const d = await doc(101);
      expect(await db.refused(() => call(u, "save_company_document", d))).toContain("권한이 없어요");
    }
    for (const u of [GONE, GUEST]) expect(await db.refused(() => call(u, "doc_templates_list", false))).toContain("직원만");
    for (const f of ["_doc_destroy(null, 'x')", "_doc_log_add('doc', null, '', '')", "_due_feed_document(current_date, current_date)"]) expect(await db.refused(() => db.as(ADMIN, `SELECT ${f}`)), f).toContain("permission denied");
  });

  it("두 번 저장해도 한 장이고, 파일이 없거나 주민번호가 있으면 거절한다", async () => {
    const d = await doc(110);
    await call(CLERK, "save_company_document", d);
    // 화면은 빈 날짜를 "" 로 보낸다
    expect((await call(CLERK, "save_company_document", { ...(await doc(119)), valid_until: "", issued_on: "", no_expiry: true })).id).toBeTruthy();
    expect((await call(CLERK, "save_company_document", d)).already).toBe(true);
    expect((await home(CLERK)).filter((x) => x === uid(110))).toHaveLength(1);
    expect(await db.refused(async () => call(CLERK, "save_company_document", { ...(await doc(111)), files: [] }))).toContain("한 장은");
    expect(await db.refused(async () => call(CLERK, "save_company_document", { ...(await doc(111)), files: [{ path: `d/${uid(111)}/${uid(7)}.pdf` }] }))).toContain("다 올라가지");
    expect(await db.refused(async () => call(CLERK, "save_company_document", { ...(await doc(111)), files: [await put(`d/${uid(110)}/${uid(8)}.pdf`)] }))).toContain("자리가 맞지");
    expect(await db.refused(async () => call(CLERK, "save_company_document", await doc(111, { note: "900101-1234567" })))).toContain("주민등록번호");
    expect(await db.refused(async () => call(CLERK, "save_company_document", await doc(111, { valid_until: "2025-01-01" })))).toContain("빨라요");
    expect(await db.refused(async () => call(CLERK, "save_company_document", await doc(110, { rev: 9 })))).toContain("다른 사람이 고쳤어요");
  });

  it("직원 서류·관리자만 보는 서류·급여가 적힌 서류는 볼 사람만 본다", async () => {
    expect(await db.refused(async () => call(CLERK, "save_company_document", await doc(120, { kind: "license", employee_id: staffEmp })))).toContain("관리자만");
    expect(await db.refused(async () => call(ADMIN, "save_company_document", await doc(121, { kind: "labor", employee_id: staffEmp })))).toContain("급여를 볼 수 있는 사람만");
    expect(await db.refused(async () => call(CLERK, "save_company_document", await doc(122, { secret: true })))).toContain("관리자만");
    await call(ADMIN, "save_company_document", await doc(120, { kind: "license", employee_id: staffEmp }));
    await call(ADMIN, "save_company_document", await doc(122, { secret: true, title: "비밀 계약" }));
    expect(await home(CLERK)).not.toEqual(expect.arrayContaining([uid(120)]));
    expect(await home(CLERK)).not.toContain(uid(122));
    expect(await home(ADMIN)).toEqual(expect.arrayContaining([uid(120), uid(122)]));
    // 급여 담당(직원B)이 올린 계약서는 관리자도 못 연다. 본인은 연다
    await db.q("INSERT INTO payroll_viewers (user_id, level) VALUES ($1, 'owner')", [CLERK]);
    await call(CLERK, "save_company_document", await doc(123, { kind: "labor", employee_id: staffEmp, title: "계약서" }));
    expect(await home(ADMIN)).not.toContain(uid(123));
    expect(await db.refused(() => call(ADMIN, "open_company_document", uid(123)))).toContain("볼 수 없는");
    expect((await call(STAFF, "open_company_document", uid(123))).files).toHaveLength(1);
    expect(await db.refused(() => call(STAFF, "open_company_document", uid(110)))).toContain("볼 수 없는");
    const see = async (u: string, n: number) => (await db.as(u, "SELECT DISTINCT name FROM storage.objects WHERE bucket_id = 'company-docs' AND name LIKE $1", [`d/${uid(n)}/%`])).length;
    expect([await see(ADMIN, 123), await see(STAFF, 123), await see(CLERK, 123)]).toEqual([0, 1, 1]);
    expect([await see(ADMIN, 122), await see(CLERK, 122), await see(STAFF, 120), await see(GUEST, 110), await see(GONE, 110)]).toEqual([1, 0, 1, 0, 0]);
    const log = (await call(ADMIN, "open_company_document", uid(122))).log as Row[];
    expect(log.map((l) => l.action)).toContain("넣음");
    expect(((await call(ADMIN, "open_company_document", uid(122))).log as Row[]).filter((l) => l.action === "열어 봄")).toHaveLength(1);
  });

  it("보관함에는 정해진 자리에만 올리고, 문서에 붙은 파일은 바로 못 지운다", async () => {
    const add = (u: string, name: string) => db.as(u, "INSERT INTO storage.objects (bucket_id, name) VALUES ('company-docs', $1)", [name]);
    await add(CLERK, `d/${uid(130)}/${uid(131)}.jpg`);
    expect(await db.refused(() => add(STAFF, `d/${uid(130)}/${uid(132)}.jpg`))).toContain("row-level security");
    expect(await db.refused(() => add(CLERK, `d/${uid(130)}/${uid(132)}.exe`))).toContain("row-level security");
    expect(await db.refused(() => add(CLERK, "아무데나.jpg"))).toContain("row-level security");
    expect(await db.refused(() => add(CLERK, `d/${uid(122)}/${uid(133)}.jpg`))).toContain("row-level security");
    const drop = async (u: string, name: string) => (await db.as(u, "DELETE FROM storage.objects WHERE bucket_id = 'company-docs' AND name = $1 RETURNING name", [name])).length;
    expect(await drop(ADMIN, `d/${uid(110)}/${uid(5110)}.pdf`)).toBe(0);
    expect(await drop(STAFF, `d/${uid(130)}/${uid(131)}.jpg`)).toBe(0);
    expect(await drop(CLERK, `d/${uid(130)}/${uid(131)}.jpg`)).toBe(1);
  });

  it("만기는 볼 수 있는 사람에게만 가고, 새 서류로 바꾸면 옛 알림이 멈춘다", async () => {
    const mine = async (u: string) => (await feed(u)).filter((r) => r.source === "document").map((r) => r.title as string);
    expect(await mine(CLERK)).toContain("서류 110 끝나는 날");
    expect((await mine(CLERK)).join()).not.toMatch(/비밀|직원 서류/);
    expect(await mine(ADMIN)).toEqual(expect.arrayContaining(["직원 서류 · 자격증·면허 끝나는 날", "관리자 서류 · 땅·건물 빌린 계약 끝나는 날"]));
    expect((await mine(ADMIN)).join()).not.toMatch(/비밀 계약|직원C/);
    expect(await mine(STAFF)).toEqual(["내 자격증·면허 끝나는 날"]);
    // 받을 사람을 고르면 그 사람만
    await call(CLERK, "save_company_document", await doc(140, { notify: [CLERK, GONE, STAFF] }));
    expect(await mine(CLERK)).toContain("서류 140 끝나는 날");
    expect(await mine(ADMIN)).not.toContain("서류 140 끝나는 날");
    await call(CLERK, "save_company_document", await doc(141, { replaces: uid(110), valid_until: plus(400) }));
    expect(await mine(CLERK)).not.toContain("서류 110 끝나는 날");
    expect(await db.refused(async () => call(CLERK, "save_company_document", await doc(142, { replaces: uid(110) })))).toContain("이미 새 서류로");
    // 방금 올린 새 서류를 거두면 지난 서류가 되살아난다
    const back = await call(CLERK, "delete_company_document", uid(141), "잘못 올림");
    expect(back.paths).toEqual([`d/${uid(141)}/${uid(5141)}.pdf`]);
    expect(await mine(CLERK)).toContain("서류 110 끝나는 날");
    // 갱신 준비 알림은 정한 날 한 번 (쉬는 날이면 다음 일하는 날)
    const [{ t }] = await db.q("SELECT _loan_business_day($1::date - 90)::text t", [plus(5)]);
    const prep = await db.q("SELECT title FROM _due_feed_document($1::date, $1::date + 60) WHERE source_id = $2 || '|prep'", [t, uid(110)]);
    expect(prep[0].title).toMatch(/서류 110 · \d+일 뒤 끝나요/);
  });

  it("보관 기간이 남았거나 다툼 중이면 관리자도 못 지운다", async () => {
    await db.q("UPDATE company_documents SET created_at = now() - interval '3 days' WHERE id = $1", [uid(110)]);
    expect(await db.refused(() => call(ADMIN, "delete_company_document", uid(110), "정리"))).toContain("아직 끝나지 않은");
    await call(CLERK, "close_company_document", uid(110), today, "계약 끝남");
    expect(await db.refused(() => call(ADMIN, "delete_company_document", uid(110), "정리"))).toContain("까지 보관해요");
    await call(CLERK, "close_company_document", uid(110), null, null, true);
    await db.q("UPDATE company_documents SET closed_on = '2010-01-01' WHERE id = $1", [uid(110)]);
    expect(await db.refused(() => call(CLERK, "delete_company_document", uid(110), "정리"))).toContain("관리자만 지울");
    await db.q("UPDATE company_documents SET legal_hold = true, hold_reason = '다툼 중' WHERE id = $1", [uid(110)]);
    expect(await db.refused(() => call(ADMIN, "delete_company_document", uid(110), "정리"))).toContain("다툼");
    await db.q("UPDATE company_documents SET legal_hold = false, hold_reason = null WHERE id = $1", [uid(110)]);
    expect((await call(ADMIN, "delete_company_document", uid(110), "기간 지남")).paths).toHaveLength(1);
    expect((await call(ADMIN, "delete_company_document", uid(110), "기간 지남")).already).toBe(true);
  });

  const DATA = { "맡은 물건": "트랙터", "맡은 까닭": "수리", "맡은 날": today };
  const draft = (n: number, x: Row = {}) => ({ id: uid(n), template: "keep", company_id: company, customer_id: uid(901), data: DATA, ...x });
  const sign = (n: number, rev: number, x: Row = {}) => ({ id: uid(n), rev, how: "화면", read: 9, signer_name: "고객가", relation: "본인", signature: PNG, device: "test", ...x });

  it("읽고 서명하면 번호가 붙고, 두 번 눌러도 한 번이며, 그 뒤로는 못 고친다", async () => {
    const d = await call(STAFF, "save_signed_doc", draft(201));
    expect(d.body).toContain("- 물건: 트랙터");
    expect(d.body).toContain("- 제조번호: (안 적음)");
    expect(d.body).not.toContain("{{");
    expect(d.practice).toBe(true);
    expect(await db.refused(() => call(STAFF, "sign_doc", sign(201, 1, { read: 0 })))).toContain("하나씩 눌러");
    expect(await db.refused(() => call(STAFF, "sign_doc", sign(201, 1, { signature: "" })))).toContain("서명이 비어");
    expect(await db.refused(() => call(STAFF, "sign_doc", sign(201, 5)))).toContain("다시 읽고");
    const s = await call(STAFF, "sign_doc", sign(201, 1));
    expect(s.doc_no).toMatch(/^\d{4}-0001$/);
    expect((await call(STAFF, "sign_doc", sign(201, 1))).already).toBe(true);
    expect(await db.refused(() => call(STAFF, "save_signed_doc", draft(201, { data: { ...DATA, "맡은 물건": "콤바인" } })))).toContain("이미 서명한");
    for (const x of ["body = 'x'", "signature = 'x'", "data = '{}'", "signer_name = '나'", "practice = false", "content_hash = 'x'", "status = '작성 중'"]) expect(await db.refused(() => db.q(`UPDATE signed_docs SET ${x} WHERE id = $1`, [uid(201)])), x).toContain("고칠 수 없어요");
    expect(await db.refused(() => db.q("DELETE FROM signed_docs WHERE id = $1", [uid(201)]))).toContain("지울 수 없어요");
    expect((await call(STAFF, "signed_doc", uid(201))).hash_ok).toBe(true);
    // 잠금을 풀고 몰래 고치면 지문이 달라진다
    await db.exec("ALTER TABLE signed_docs DISABLE TRIGGER signed_docs_lock");
    await db.q("UPDATE signed_docs SET body = replace(body, '트랙터', '콤바인') WHERE id = $1", [uid(201)]);
    expect((await call(STAFF, "signed_doc", uid(201))).hash_ok).toBe(false);
    await db.q("UPDATE signed_docs SET body = replace(body, '콤바인', '트랙터') WHERE id = $1", [uid(201)]);
    await db.exec("ALTER TABLE signed_docs ENABLE TRIGGER signed_docs_lock");
  });

  it("새로 써서 서명하면 앞 문서는 무효가 되고, 무효로 하려면 까닭이 필요하다", async () => {
    await call(STAFF, "save_signed_doc", draft(202, { replaces: uid(201), data: { ...DATA, "맡은 물건": "콤바인" } }));
    await call(STAFF, "sign_doc", sign(202, 1));
    expect((await call(STAFF, "signed_doc", uid(201))).status).toBe("무효");
    expect((await call(STAFF, "signed_doc", uid(201))).hash_ok).toBe(true);
    expect(await db.refused(() => call(STAFF, "void_signed_doc", uid(202), ""))).toContain("왜 무효");
    expect(await db.refused(() => call(CLERK, "void_signed_doc", uid(202), "잘못"))).toContain("서명을 받은 사람이나 관리자만");
    await call(STAFF, "void_signed_doc", uid(202), "이름을 잘못 적음");
    expect((await call(STAFF, "void_signed_doc", uid(202), "이름을 잘못 적음")).already).toBe(true);
    await call(STAFF, "save_signed_doc", draft(203));
    expect((await call(STAFF, "void_signed_doc", uid(203), null)).dropped).toBe(true);
  });

  it("팔 권한이 없으면 계약서를 못 만들고, 보증서는 종이로만, 모르는 칸과 주민번호는 받지 않는다", async () => {
    expect(await db.refused(() => call(STAFF, "save_signed_doc", draft(210, { template: "sale" })))).toContain("권한이 없어요");
    const g = await call(ADMIN, "save_signed_doc", draft(211, { template: "guarantee", data: { "빚진 사람": "고객나", "무슨 돈인지": "잔금", "보증하는 가장 큰 금액": "1000", "보증 끝나는 날": today } }));
    expect(g.body).toContain("1,000원");
    expect(await db.refused(() => call(ADMIN, "sign_doc", sign(211, 1)))).toContain("종이에 직접");
    expect(await db.refused(() => call(ADMIN, "sign_doc", sign(211, 1, { how: "종이", files: [] })))).toContain("종이 사진");
    await call(ADMIN, "sign_doc", sign(211, 1, { how: "종이", files: [await put(`s/${uid(211)}/${uid(5211)}.jpg`)] }));
    expect((await call(ADMIN, "signed_doc", uid(211))).hash_ok).toBe(true);
    const odd = await call(STAFF, "save_signed_doc", draft(212, { data: { ...DATA, "월급": "3000000", "보관 장소": "{{이름}}" } }));
    expect(JSON.stringify(odd.data)).not.toContain("월급");
    expect(odd.body).toContain("- 보관 장소: 이름");
    expect(await db.refused(() => call(STAFF, "save_signed_doc", draft(213, { data: { ...DATA, "보관 장소": "9001011234567" } })))).toContain("주민등록번호");
    // 급여 금액을 적는 칸은 직원 문서 어디에도 없다
    const money = await db.q("SELECT key FROM doc_templates t, jsonb_array_elements(t.fields) f WHERE t.who = 'staff' AND (f->>'type' = 'money' OR f->>'key' ~ '급여|월급|시급|연봉')");
    expect(money).toEqual([]);
  });

  it("직원 문서는 관리자가 만들고 본인만 본다. 본인 이름으로만 서명한다", async () => {
    expect(await db.refused(() => call(CLERK, "save_signed_doc", { id: uid(220), template: "consent_location", company_id: company, employee_id: staffEmp, data: {} }))).toContain("권한이 없어요");
    await call(ADMIN, "save_signed_doc", { id: uid(220), template: "consent_location", company_id: company, employee_id: staffEmp, data: {} });
    expect(await db.refused(() => call(CLERK, "signed_doc", uid(220)))).toContain("볼 수 없는");
    expect((await feed(STAFF)).filter((r) => r.source === "sign").map((r) => r.title)).toEqual(["서명할 문서 · 출장 위치 공유 동의서"]);
    expect((await feed(CLERK)).filter((r) => r.source === "sign")).toHaveLength(0);
    expect(await db.refused(() => call(STAFF, "sign_doc", sign(220, 1, { signer_name: "다른 사람" })))).toContain("본인이 서명");
    await call(STAFF, "sign_doc", sign(220, 1, { signer_name: "직원C" }));
    expect((await feed(STAFF)).filter((r) => r.source === "sign")).toHaveLength(0);
    expect(((await call(CLERK, "signed_docs_list", {})) as unknown as Row[]).map((r) => r.id)).not.toContain(uid(220));
    expect(await db.refused(() => db.q("DELETE FROM employees WHERE id = $1", [staffEmp]))).toBeTruthy();
    expect(clerkEmp).toBeTruthy();
  });

  it("틀을 고치면 새 판이 되고 검토 표시가 없어지며, 이미 쓴 문서는 그대로다", async () => {
    const t = ((await call(ADMIN, "doc_templates_list", false)) as unknown as Row[]).find((x) => x.key === "keep")!;
    expect(await db.refused(() => call(CLERK, "save_doc_template", { key: "keep", version: 1, body: t.body }))).toContain("관리자만");
    expect(await db.refused(() => call(ADMIN, "save_doc_template", { key: "keep", version: 1, body: t.body + "\n{{주민번호}}" }))).toContain("모르는 빈칸");
    await call(ADMIN, "save_doc_template", { key: "keep", version: 1, reviewed_by: "변호사", reviewed_on: today });
    expect((await call(STAFF, "save_signed_doc", draft(230))).practice).toBe(false);
    expect((await call(ADMIN, "save_doc_template", { key: "keep", version: 1, body: t.body + "\n고친 줄" })).version).toBe(2);
    expect((await call(STAFF, "save_signed_doc", draft(231))).practice).toBe(true);
    expect((await call(STAFF, "signed_doc", uid(201))).version).toBe(1);
  });

  it("고객을 합치면 따라가고, 서명 문서가 있는 고객은 지울 수 없다", async () => {
    expect(await db.refused(() => db.as(ADMIN, "DELETE FROM customers WHERE id = $1", [uid(901)]))).toContain("서명 문서");
    await db.q("SELECT merge_customers($1, $2, '같은 사람')", [uid(901), uid(902)]);
    const d = await call(STAFF, "signed_doc", uid(202));
    expect(d.customer_id).toBe(uid(902));
    expect(d.party_name).toBe("고객가");
    expect(d.hash_ok).toBe(true);
  });
});
