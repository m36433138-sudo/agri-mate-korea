// @vitest-environment node
/** 회계 장부(0164): 손 전표, 기초 잔액, 더한 계정, 잔액과 원장. 이름과 금액은 모두 꾸민 것 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import type { Balances, Book, ManualList, ManualVoucher, Opening } from "@/lib/ledgerBooks";

const [A, B, C1] = [21, 22, 101].map(uid);
const J = JSON.stringify;
const D = (k: string, a: number, more: Row = {}) => ({ k: `acc:${k}`, s: "D", a, ...more });
const C = (k: string, a: number, more: Row = {}) => ({ k: `acc:${k}`, s: "C", a, ...more });

describe.skipIf(!hasFullDb)("회계 장부 (0164)", () => {
  let db: FullDb;
  const one = async (sql: string, p: unknown[] = []) => (await db.q(sql, p))[0];
  const call = async <T = Row>(who: string, fn: string, ...a: unknown[]) => (await db.as(who, `SELECT public.${fn}(${a.map((_, i) => `$${i + 1}`).join(", ")}) r`, a.map((x) => (x !== null && typeof x === "object" ? J(x) : x))))[0].r as T;
  const no = (who: string, fn: string, ...a: unknown[]) => db.refused(() => call(who, fn, ...a));
  const save = (who: string, p: Row) => call<ManualVoucher & { replayed?: boolean }>(who, "gl_manual_save", { company_id: A, branch: "장흥", memo: "시험 전표", submit: false, ...p });
  const decide = (id: string, rev: number, act: string, reason?: string, who = ADMIN) => call<ManualVoucher>(who, "gl_manual_decide", { id, rev, act, reason });
  const bal = (p: Row, who = ADMIN) => call<Balances & { by: string }>(who, "gl_balances", { from: "2026-07-01", to: "2026-07-31", ...p });
  const book = (p: Row, who = ADMIN) => call<Book & { rows: (Book["rows"][number] & { i: number })[] }>(who, "gl_book", { from: "2026-07-01", to: "2026-07-31", ...p });
  const of = (b: Balances, k: string, f: (r: Balances["rows"][number]) => boolean = () => true) => b.rows.filter((r) => r.k === k && f(r)).reduce((x, r) => ({ open: x.open + r.open, dr: x.dr + r.dr, cr: x.cr + r.cr }), { open: 0, dr: 0, cr: 0 });
  const stored = (id: string) => db.q("SELECT kind, grp, source, d::text, frozen, lines, hash FROM gl_vouchers WHERE key = $1", [`manual|${id}`]);
  const rebuild = (all = false) => call(CLERK, "gl_rebuild", 0, all);
  /** 저절로 만든 전표를 흉내 낸 줄 (원본 없이 표에 바로) */
  const auto = (key: string, d: string, lines: Row[], more: Row = {}) => db.q(
    "INSERT INTO gl_vouchers (key, grp, source, d, company_id, branch, partner, memo, lines, secret, hash) VALUES ($1, 'trade', $2, $3, $4, $5, $6, $7, $8, $9, md5($1))",
    [key, more.source ?? "매출", d, "company" in more ? more.company : A, more.branch ?? "장흥", more.partner ?? null, more.memo ?? null, J(lines), more.secret ?? false]);

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_accounting", "manage_accounting");
    await db.grant(STAFF, "view_accounting");
    await db.grant(GONE, "view_accounting", "manage_accounting");
    await db.grant(GUEST, "view_accounting", "manage_accounting");
    await db.exec(`INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-07-01') ON CONFLICT (id) DO UPDATE SET switch_date = '2026-07-01';
      INSERT INTO companies (id, company_name, business_number, sort_order, entity_type) VALUES ('${A}', '법인가(주)', '123-81-00012', 1, 'corp'), ('${B}', '법인나(주)', '123-81-00020', 2, 'corp');
      INSERT INTO customers (id, name, phone, branch, tax_type) VALUES ('${C1}', '고객가', '010-0000-0101', '장흥', '과세');
      INSERT INTO payroll_viewers (user_id, level) VALUES ('${ADMIN}', 'owner');`);
    await call(ADMIN, "save_company_rules", { rows: ["부품 판매", "수리", "기계 판매", "매입", "지출", "재고"].map((scope) => ({ scope, branch: "장흥", company_id: A })) });
    await call(ADMIN, "post_ledger_slip", { customer_id: C1, entry_date: "2026-07-05", branch: "장흥", method: "현금", lines: [{ name: "부품가", qty: 10, unit_price: 11_000 }] });
    await rebuild();
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("권한: 보기만 하는 사람은 못 쓰고, 전표 입력만 있고 세무·마감이 없으면 아무것도 못 한다", async () => {
    const v = { d: "2026-07-10", lines: [D("101", 1000), C("401", 1000)] };
    expect(await no(STAFF, "gl_manual_save", { company_id: A, ...v })).toContain("전표 입력 권한");
    expect(await no(STAFF, "gl_opening_save", { company_id: A, rev: 0, as_of: "2026-06-30", lines: [] })).toContain("전표 입력 권한");
    expect(await no(STAFF, "gl_account_save", { code: "8990", name: "시험" })).toContain("전표 입력 권한");
    expect((await call<ManualList>(STAFF, "gl_manual_list", {})).can_write).toBe(false);
    expect(await call<ManualList>(CLERK, "gl_manual_list", {})).toMatchObject({ can_write: true, can_approve: false });
    expect(await call<ManualList>(ADMIN, "gl_manual_list", {})).toMatchObject({ can_write: true, can_approve: true });
    // 퇴사한 사람, 손님 계정: 권한 줄이 남아 있어도 안 된다
    for (const who of [GONE, GUEST]) for (const q of ["gl_manual_list('{}')", "gl_balances('{\"from\":\"2026-07-01\",\"to\":\"2026-07-31\"}')", "gl_book('{\"from\":\"2026-07-01\",\"to\":\"2026-07-31\"}')", `gl_opening_get('${A}')`, "gl_account_list()", "gl_book_history('{\"what\":\"manual\"}')",
      `gl_manual_save('${J({ company_id: A, ...v })}')`, "gl_manual_decide('{}')", "gl_manual_delete('{}')", "gl_opening_save('{}')", "gl_account_save('{}')"]) expect(await db.refused(() => db.as(who, `SELECT public.${q}`)), q).toMatch(/권한/);
    // 표와 안쪽 함수는 누구도 직접 못 건드린다
    for (const t of ["gl_manual", "gl_openings", "gl_accounts", "gl_book_log"]) expect(await db.refused(() => db.as(ADMIN, `SELECT * FROM public.${t}`)), t).toContain("permission denied");
    for (const f of ["_gl_manual_post(gen_random_uuid())", "_gl_flat('2026-07-31', NULL, NULL, NULL)", "_can_write_books()", "_gl_log('manual', 'x', 'x', NULL, NULL)"]) expect(await db.refused(() => db.as(ADMIN, `SELECT public.${f}`)), f).toContain("permission denied");
  });

  it("쓰는 중은 안 맞아도 저장되고, 올릴 때는 맞아야 하며, 승인돼야 장부에 든다", async () => {
    const draft = await save(CLERK, { d: "2026-07-10", lines: [D("101", 5000), { k: "", s: "C", a: 0 }] });
    expect(draft).toMatchObject({ status: "draft", rev: 1, no: 1, total: 5000, mine: true, closed: false, created_by_name: "직원B" });
    expect(await no(CLERK, "gl_manual_save", { ...draft, submit: true })).toContain("계정이 없어요");
    expect(await no(CLERK, "gl_manual_save", { ...draft, lines: [D("101", 5000), C("401", 4000)], submit: true })).toContain("차변 합과 대변 합이 달라요");
    expect(await no(CLERK, "gl_manual_save", { ...draft, lines: [D("101", 5000), { k: "sales_goods", s: "C", a: 5000 }] })).toContain("계정을 목록에서");
    expect(await no(CLERK, "gl_manual_save", { ...draft, lines: [D("101", 5000), C("401", 5000, { m: "900101-1234567" })] })).toContain("주민등록번호");
    expect(await no(CLERK, "gl_manual_save", { ...draft, lines: [D("101", 1.5), C("401", 1.5)] })).toContain("원 단위");
    const sent = await save(CLERK, { ...draft, lines: [D("101", 5000, { p: "고객가", m: "현금 받음", junk: 1 }), C("401", 5000, { p: " 고객가 " })], submit: true });
    expect(sent).toMatchObject({ status: "waiting", rev: 2, no: 1 });
    expect(sent.lines).toEqual([{ k: "acc:101", s: "D", a: 5000, p: "고객가", m: "현금 받음" }, { k: "acc:401", s: "C", a: 5000, p: "고객가" }]);
    expect(await stored(sent.id)).toEqual([]);
    expect(of(await bal({}), "acc:101").dr).toBe(0);
    // 직원은 승인하지 못한다
    expect(await no(CLERK, "gl_manual_save", { ...sent, approve: true })).toContain("관리자만");
    expect(await no(CLERK, "gl_manual_decide", { id: sent.id, rev: 2, act: "approve" })).toContain("관리자만");
    // 옛 화면(rev 1)으로는 승인도 고치기도 안 된다
    expect(await no(ADMIN, "gl_manual_decide", { id: sent.id, rev: 1, act: "approve" })).toContain("[gl_stale]");
    expect(await no(CLERK, "gl_manual_save", { ...draft, memo: "옛 화면" })).toContain("[gl_stale]");
    const ok = await decide(sent.id, 2, "approve");
    expect(ok).toMatchObject({ status: "approved", rev: 3, decided_by_name: "관리자A", mine: false });
    expect(await stored(sent.id)).toMatchObject([{ kind: "manual", grp: "trade", source: "직접 입력", d: "2026-07-10", frozen: false }]);
    expect(of(await bal({}), "acc:101")).toEqual({ open: 0, dr: 5000, cr: 0 });
    // 승인된 것은 고치거나 지울 수 없다
    expect(await no(CLERK, "gl_manual_save", { ...ok, memo: "고침" })).toContain("[gl_approved]");
    expect(await no(ADMIN, "gl_manual_delete", { id: ok.id, rev: ok.rev })).toContain("[gl_approved]");
    // 승인 풀기 → 장부에서 빠지고 다시 고칠 수 있다
    const back = await decide(ok.id, 3, "reopen", "금액 다시 확인");
    expect(back).toMatchObject({ status: "waiting", rev: 4, decided_at: null });
    expect(await stored(ok.id)).toEqual([]);
    expect(of(await bal({}), "acc:101").dr).toBe(0);
    // 돌려보내기는 까닭이 있어야 한다
    expect(await no(ADMIN, "gl_manual_decide", { id: ok.id, rev: 4, act: "reject" })).toContain("까닭");
    const rej = await decide(ok.id, 4, "reject", "증빙을 붙여 주세요");
    expect(rej).toMatchObject({ status: "rejected", reason: "증빙을 붙여 주세요" });
    expect(await no(ADMIN, "gl_manual_decide", { id: ok.id, rev: rej.rev, act: "approve" })).toContain("기다리는 전표만");
    const again = await save(CLERK, { ...rej, lines: [D("101", 7000), C("401", 7000)], submit: true });
    expect(again).toMatchObject({ status: "waiting", reason: null, no: 1 });
    const fin = await decide(again.id, again.rev, "approve");
    expect((await stored(fin.id))[0].lines).toEqual([{ k: "acc:101", s: "D", a: 7000 }, { k: "acc:401", s: "C", a: 7000 }]);
    // 누가 무엇을 했는지 남는다
    const log = await call<Row[]>(STAFF, "gl_book_history", { what: "manual", ref: fin.id });
    expect(log.map((l) => l.act).reverse()).toEqual(["create", "update+submit", "approve", "reopen", "reject", "update+submit", "approve"]);
    expect(log.at(-1)).toMatchObject({ actor_name: "직원B" });
  });

  it("같은 저장을 두 번 눌러도 한 장, 번호는 해·사업자마다, 지우기는 자기 것이나 관리자", async () => {
    const p = { d: "2026-07-12", lines: [D("811", 3000), C("101", 3000)], submit: true, client_key: "k-1" };
    const a = await save(CLERK, p), b = await save(CLERK, p);
    expect(b).toMatchObject({ id: a.id, replayed: true });
    expect(a.no).toBe(2);
    expect((await save(CLERK, { d: "2026-07-12", company_id: B, lines: [] })).no).toBe(1);
    const y = await save(ADMIN, { d: "2026-12-29", lines: [] });
    expect(y.no).toBe(3);
    // 사업자를 바꾸면 그 사업자의 다음 번호
    expect((await save(ADMIN, { ...y, company_id: B })).no).toBe(2);
    // 관리자는 바로 승인
    const now = await save(ADMIN, { d: "2026-07-13", lines: [D("103", 900), C("901", 900)], approve: true });
    expect(now).toMatchObject({ status: "approved", decided_by_name: "관리자A" });
    expect(await stored(now.id)).toHaveLength(1);
    await decide(now.id, now.rev, "reopen");
    // 남의 것은 직원이 못 지운다
    expect(await no(CLERK, "gl_manual_delete", { id: now.id, rev: now.rev + 1 })).toContain("관리자만");
    expect(await no(ADMIN, "gl_manual_delete", { id: now.id, rev: 1 })).toContain("[gl_stale]");
    expect(await call(ADMIN, "gl_manual_delete", { id: now.id, rev: now.rev + 1 })).toEqual({ deleted: true });
    expect(await call(CLERK, "gl_manual_delete", { id: a.id, rev: a.rev })).toEqual({ deleted: true });
    expect(await call(CLERK, "gl_manual_delete", { id: a.id, rev: a.rev })).toEqual({ deleted: false });
    const list = await call<ManualList>(STAFF, "gl_manual_list", { from: "2026-07-01", to: "2026-07-31", company: A });
    expect(list.rows.map((r) => [r.no, r.status])).toEqual([[1, "approved"]]);
    expect((await call<ManualList>(STAFF, "gl_manual_list", { q: "7,000" })).n).toBe(1);
    expect((await call<ManualList>(STAFF, "gl_manual_list", { status: "draft" })).rows.map((r) => r.company_id)).toEqual([B, B]);
  });

  it("날짜: 장부 시작일 전과 틀린 날짜는 거절", async () => {
    expect(await no(CLERK, "gl_manual_save", { company_id: A, d: "2026-06-30", lines: [] })).toContain("[gl_before_start]");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, d: "2026-02-31", lines: [] })).toContain("전표 날짜");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, d: "", lines: [] })).toContain("전표 날짜");
    expect(await no(CLERK, "gl_manual_save", { d: "2026-07-10", lines: [] })).toContain("사업자");
  });

  it("다시 셈하기는 손 전표를 건드리지 않고, 견주는 숫자와 전표 목록도 그대로 돈다", async () => {
    const m = (await db.q("SELECT key, hash, updated_at FROM gl_vouchers WHERE kind = 'manual'"));
    expect(m).toHaveLength(1);
    const n = (await one("SELECT count(*)::int c FROM gl_vouchers WHERE kind = 'auto'")).c;
    expect(n).toBeGreaterThan(0);
    expect(await rebuild(true)).toMatchObject({ added: 0, changed: 0, removed: 0, adjusts: 0 });
    expect(await db.q("SELECT key, hash, updated_at FROM gl_vouchers WHERE kind = 'manual'")).toEqual(m);
    // 화면 숫자와 견주기: 손 전표는 견줌에서 빠져 있어 차이가 생기지 않는다
    const c = await call<Row>(ADMIN, "gl_check", "2026-07-01", "2026-07-31");
    for (const r of c.rows as Row[]) if (!r.soft) expect(r.mine, r.label).toBe(r.theirs);
    const l = await call<Row>(ADMIN, "gl_list", { from: "2026-07-01", to: "2026-07-31", source: "직접 입력" });
    expect(l.rows).toMatchObject([{ kind: "manual", origin_type: "gl_manual", total: 7000 }]);
    const s = await call<Row>(ADMIN, "gl_sums", "2026-07-01", "2026-07-31");
    expect((s.rows as Row[]).filter((r) => r.k.startsWith("acc:"))).toEqual([{ ym: "2026-07", grp: "trade", k: "acc:101", dr: 7000, cr: 0 }, { ym: "2026-07", grp: "trade", k: "acc:401", dr: 0, cr: 7000 }]);
  });

  it("세무사 꾸러미에 손 전표가 들고, 승인을 풀면 새 묶음이 된다", async () => {
    const make = () => call<Row>(CLERK, "tax_package_make", { company_id: A, from: "2026-07-01", to: "2026-07-31" });
    const id = (await one("SELECT origin_id FROM gl_vouchers WHERE kind = 'manual'")).origin_id as string, key = `manual|${id}@2026-07-10`;
    const p1 = await make();
    expect((await one("SELECT snapshot FROM tax_packages WHERE id = $1", [p1.pack.id])).snapshot[key].slice(1, 4)).toEqual(["2026-07-10", "직접 입력", 7000]);
    expect((await make()).new).toBe(false);
    const rev = (await one("SELECT rev FROM gl_manual WHERE id = $1", [id])).rev;
    await decide(id, rev, "reopen");
    const p2 = await make();
    expect(p2.new).toBe(true);
    expect(p2.pack.version).toBe(p1.pack.version + 1);
    expect((await one("SELECT snapshot FROM tax_packages WHERE id = $1", [p2.pack.id])).snapshot[key]).toBeUndefined();
    await decide(id, rev + 1, "approve");
  });

  it("기초 잔액: 사업자마다 하나, 차·대가 맞아야 하고, 기준일 규칙을 지킨다", async () => {
    const o0 = await call<Opening>(STAFF, "gl_opening_get", A);
    expect(o0).toMatchObject({ company_id: A, rev: 0, as_of: null, lines: [], can_write: false });
    const lines = [{ k: "acc:101", dr: 100_000, cr: 0 }, { k: "acc:108", p: "고객가", dr: 50_000, cr: 0 }, { k: "acc:108", p: "고객나", dr: 30_000 }, { k: "acc:331", dr: 0, cr: 180_000 }, { k: "acc:999", dr: 0, cr: 0 }];
    const put = (p: Row, who = CLERK) => call<Opening>(who, "gl_opening_save", { company_id: A, rev: 0, as_of: "2026-06-30", lines, ...p });
    expect(await db.refused(() => put({ lines: lines.slice(0, 3) }))).toContain("[gl_unbalanced]");
    expect(await db.refused(() => put({ as_of: "2026-06-29" }))).toContain("하루 전");
    expect(await db.refused(() => put({ as_of: "2099-01-01" }))).toContain("오늘보다 뒤");
    expect(await db.refused(() => put({ as_of: null }))).toContain("기준일");
    expect(await db.refused(() => put({ lines: [{ k: "receivable", dr: 1, cr: 0 }, { k: "acc:331", cr: 1 }] }))).toContain("계정을 목록에서");
    expect(await db.refused(() => put({ rev: 3 }))).toContain("[gl_stale]");
    const o1 = await put({});
    expect(o1).toMatchObject({ rev: 1, as_of: "2026-06-30", saved_by_name: "직원B", can_write: true });
    expect(o1.lines).toHaveLength(4); // 0원 줄은 뺀다
    expect(await db.refused(() => put({}))).toContain("[gl_stale]"); // 옛 화면
    // 잔액: 기초 + 7월 전표 (판매 전표 한 장과 손 전표 한 장)
    const b = await bal({ company: A });
    expect(b.openings).toEqual([{ company_id: A, name: "법인가(주)", as_of: "2026-06-30" }]);
    expect(of(b, "acc:101")).toEqual({ open: 100_000, dr: 7000, cr: 0 });
    expect(of(b, "acc:331")).toEqual({ open: -180_000, dr: 0, cr: 0 });
    // 차변 합 = 대변 합 (기초도, 움직임도)
    const sum = b.rows.reduce((x, r) => ({ open: x.open + r.open, dr: x.dr + r.dr, cr: x.cr + r.cr }), { open: 0, dr: 0, cr: 0 });
    expect(sum.open).toBe(0); expect(sum.dr).toBe(sum.cr);
    // 거래처마다
    const bp = await bal({ company: A, by: "partner", keys: ["acc:108"] });
    expect(bp.rows).toEqual([{ k: "acc:108", p: "고객가", open: 50_000, dr: 0, cr: 0 }, { k: "acc:108", p: "고객나", open: 30_000, dr: 0, cr: 0 }]);
    // 기초 잔액은 지점이 없다: 지점을 고르면 빠지고 「공통」에 든다
    expect(of(await bal({ company: A, branch: "장흥" }), "acc:101")).toEqual({ open: 0, dr: 7000, cr: 0 });
    expect(of(await bal({ company: A, branch: "none" }), "acc:101")).toEqual({ open: 100_000, dr: 0, cr: 0 });
    // 다른 사업자에는 들지 않는다. 전체에서는 든다
    expect(of(await bal({ company: B }), "acc:101")).toEqual({ open: 0, dr: 0, cr: 0 });
    expect(of(await bal({}), "acc:101").open).toBe(100_000);
    expect((await bal({})).openings.map((x) => x.as_of)).toEqual(["2026-06-30", null]);
  });

  it("기준일이 기간 안이면 그날까지는 기초로 치고 다음 날부터가 움직임이다", async () => {
    await auto("t|1", "2026-07-08", [{ k: "cash", s: "D", a: 400 }, { k: "sales_goods", s: "C", a: 400 }], { partner: "고객다" });
    await auto("t|2", "2026-07-20", [{ k: "cash", s: "D", a: 600 }, { k: "sales_goods", s: "C", a: 600 }], { partner: "고객다" });
    await auto("t|3", "2026-07-21", [{ k: "cash", s: "D", a: 50 }, { k: "sales_goods", s: "C", a: 50 }], { company: B, branch: "강진" });
    await auto("t|4", "2026-07-22", [{ k: "cash", s: "D", a: 70 }, { k: "sales_goods", s: "C", a: 70 }], { company: null, branch: null });
    expect(of(await bal({ company: A }), "cash")).toMatchObject({ open: 0, dr: 1000 + (await one("SELECT coalesce(sum((l->>'a')::bigint), 0)::int c FROM gl_vouchers v, jsonb_array_elements(v.lines) l WHERE v.kind = 'auto' AND v.key NOT LIKE 't|%' AND l->>'k' = 'cash' AND l->>'s' = 'D'")).c });
    const o = await call<Opening>(CLERK, "gl_opening_get", B);
    await call(CLERK, "gl_opening_save", { company_id: B, rev: o.rev, as_of: "2026-07-21", lines: [{ k: "acc:101", dr: 900 }, { k: "acc:331", cr: 900 }] });
    // 법인나: 7.21 전표(50)는 기초 잔액에 이미 든 것으로 본다
    const b = await bal({ company: B });
    expect(of(b, "cash")).toEqual({ open: 0, dr: 0, cr: 0 });
    expect(of(b, "acc:101")).toEqual({ open: 900, dr: 0, cr: 0 });
    // 기간이 기준일보다 앞에서 끝나면 그 사업자는 알 수 없다 (기준일로 화면이 알린다)
    const early = await bal({ company: B, to: "2026-07-15" });
    expect(early.rows).toEqual([]);
    expect(early.openings[0].as_of).toBe("2026-07-21");
    // 법인가를 7.10 기준으로 옮기면 7.8 전표는 빠지고 7.20 전표만 움직임
    const oa = await call<Opening>(CLERK, "gl_opening_get", A);
    await call(CLERK, "gl_opening_save", { company_id: A, rev: oa.rev, as_of: "2026-07-10", lines: [{ k: "acc:101", dr: 100_000 }, { k: "acc:331", cr: 100_000 }] });
    const a = await bal({ company: A });
    expect(of(a, "cash")).toEqual({ open: 0, dr: 600, cr: 0 });
    expect(of(a, "acc:101")).toEqual({ open: 100_000, dr: 0, cr: 0 }); // 7.10 손 전표도 기초에 든 것으로
    // 날마다, 달마다: 움직임 줄과 기간 앞 잔액 줄
    const day = await bal({ company: A, by: "day", keys: ["cash", "acc:101"] });
    expect(day.rows).toEqual([{ k: "acc:101", t: null, open: 100_000, dr: 0, cr: 0 }, { k: "cash", t: "2026-07-20", open: 0, dr: 600, cr: 0 }]);
    expect((await bal({ by: "month", keys: ["cash"] })).rows).toEqual([{ k: "cash", t: "2026-07", open: 0, dr: 670, cr: 0 }]);
    // 사업자를 모르는 전표는 따로 센다
    expect(await bal({ company: A })).toMatchObject({ no_company: (await one("SELECT count(*)::int c FROM gl_vouchers WHERE company_id IS NULL AND lines <> '[]'")).c, hidden: 0 });
    expect((await bal({ company: A, to: "2026-07-21" })).no_company).toBe((await bal({ company: A })).no_company - 1);
    expect(of(await bal({ company: "none" }), "cash").dr).toBe(70);
    // 줄이 없으면 비운다 → 시작일부터 다시
    const ob = await call<Opening>(CLERK, "gl_opening_get", B);
    expect(await call<Opening>(CLERK, "gl_opening_save", { company_id: B, rev: ob.rev, lines: [] })).toMatchObject({ as_of: null, lines: [], rev: ob.rev + 1 });
    expect(of(await bal({ company: B }), "cash")).toEqual({ open: 0, dr: 50, cr: 0 });
    expect((await call<Row[]>(ADMIN, "gl_book_history", { what: "opening", ref: B })).map((x) => x.act)).toEqual(["clear", "save"]);
  });

  it("원장: 잔액이 쪽을 넘겨도 이어지고, 합계와 시산이 서로 맞는다", async () => {
    await db.exec(`INSERT INTO gl_vouchers (key, grp, source, d, company_id, branch, partner, memo, lines, hash)
      SELECT 'pg|' || g, 'trade', CASE WHEN g % 3 = 0 THEN '입금' ELSE '매출' END, DATE '2026-08-01' + (g % 30), '${A}', '장흥', '고객' || (g % 7), '줄 ' || g,
             CASE WHEN g % 3 = 0 THEN jsonb_build_array(jsonb_build_object('k', 'cash', 's', 'D', 'a', g * 10), jsonb_build_object('k', 'receivable', 's', 'C', 'a', g * 10))
                  ELSE jsonb_build_array(jsonb_build_object('k', 'receivable', 's', 'D', 'a', g * 11), jsonb_build_object('k', 'sales_goods', 's', 'C', 'a', g * 10), jsonb_build_object('k', 'vat_out', 's', 'C', 'a', g)) END, md5(g::text)
        FROM generate_series(1, 250) g`);
    const p = { from: "2026-08-01", to: "2026-08-31", company: A, keys: ["receivable", "acc:108"] };
    const all = await book({ ...p, limit: 1000 });
    expect(all.n).toBe(250);
    const b = of(await bal(p), "receivable");
    expect([all.open, all.dr, all.cr]).toEqual([b.open, b.dr, b.cr]);
    let run = all.open;
    for (const r of all.rows) { run += r.dr - r.cr; expect(r.bal).toBe(run); }
    expect(run).toBe(b.open + b.dr - b.cr);
    expect(all.rows.map((r) => r.d)).toEqual([...all.rows.map((r) => r.d)].sort());
    // 100줄씩 세 쪽을 이으면 한꺼번에 받은 것과 같다
    const pages = [await book(p), await book({ ...p, offset: 100 }), await book({ ...p, offset: 200 })];
    expect(pages.map((x) => x.rows.length)).toEqual([100, 100, 50]);
    expect(pages.flatMap((x) => x.rows)).toEqual(all.rows);
    expect(all.rows[0]).toMatchObject({ source: expect.any(String), kind: "auto", others: expect.any(Array), k: "receivable" });
    expect(all.rows.find((r) => r.source === "매출")!.others.sort()).toEqual(["sales_goods", "vat_out"]);
    // 거래처 하나만: 그 거래처의 잔액으로 이어진다
    const one7 = await book({ ...p, partner: "고객3", limit: 1000 });
    const bp = (await bal({ ...p, by: "partner" })).rows.find((r) => r.p === "고객3")!;
    expect([one7.open, one7.dr, one7.cr]).toEqual([bp.open, bp.dr, bp.cr]);
    expect(one7.rows.at(-1)!.bal).toBe(bp.open + bp.dr - bp.cr);
    expect(new Set(one7.rows.map((r) => r.partner))).toEqual(new Set(["고객3"]));
    // 찾는 말: 걸린 줄만 세지만 잔액은 그대로
    const q = await book({ ...p, q: "줄 77", limit: 1000 });
    expect(q.n).toBe(1);
    expect(q.rows[0].bal).toBe(all.rows.find((r) => r.memo === "줄 77")!.bal);
    // 기초 잔액이 있으면 원장의 앞 잔액에도 든다 (법인가 기준일 7.10, 108 은 없음 → 그대로 / 101 은 10만)
    const cash = await book({ from: "2026-08-01", to: "2026-08-31", company: A, keys: ["cash", "acc:101"], limit: 5 });
    expect(cash.open).toBe(100_000 + 600);
    expect(cash.rows[0].bal).toBe(cash.open + cash.rows[0].dr);
    // 기간은 400일까지
    expect(await no(ADMIN, "gl_book", { from: "2026-01-01", to: "2027-12-31" })).toContain("기간");
    expect(await no(ADMIN, "gl_balances", { from: "2026-08-31", to: "2026-08-01" })).toContain("기간");
    expect(await no(ADMIN, "gl_balances", { from: "2026-08-01", to: "2026-08-31", by: "x" })).toContain("묶는 방법");
  });

  it("몇 사람 안 되는 급여 전표는 급여를 못 보는 사람에게 통째로 빠지고 숫자로만 알린다", async () => {
    await auto("sec|1", "2026-08-25", [{ k: "pay:wage", s: "D", a: 3_000_000 }, { k: "cash", s: "C", a: 3_000_000 }], { source: "급여", secret: true, branch: null });
    const p = { from: "2026-08-01", to: "2026-08-31", company: A };
    const mine = await bal(p, ADMIN), theirs = await bal(p, STAFF);
    expect(mine.hidden).toBe(0); expect(of(mine, "pay:wage").dr).toBe(3_000_000);
    expect(theirs.hidden).toBe(1); expect(of(theirs, "pay:wage").dr).toBe(0);
    expect(of(mine, "cash").cr - of(theirs, "cash").cr).toBe(3_000_000);
    const bk = await book({ ...p, keys: ["pay:wage"] }, STAFF);
    expect(bk).toMatchObject({ n: 0, hidden: 1, rows: [] });
    expect((await book({ ...p, keys: ["pay:wage"] }, ADMIN)).n).toBe(1);
    // 9월에서 보는 앞 잔액에서도 빠진다
    expect(of(await bal({ from: "2026-09-01", to: "2026-09-30", company: A }, STAFF), "pay:wage").open).toBe(0);
    expect(of(await bal({ from: "2026-09-01", to: "2026-09-30", company: A }, ADMIN), "pay:wage").open).toBe(3_000_000);
  });

  it("마감한 달: 손 전표가 굳고, 넣기·고치기·승인 풀기가 막히며, 다시 열면 그대로 풀린다", async () => {
    await db.q("DELETE FROM gl_vouchers WHERE key LIKE 't|%' OR key LIKE 'pg|%' OR key LIKE 'sec|%'");
    const wait = await save(CLERK, { d: "2026-07-25", lines: [D("101", 100), C("401", 100)], submit: true });
    const id = (await one("SELECT origin_id FROM gl_vouchers WHERE kind = 'manual'")).origin_id as string;
    const before = await stored(id);
    await call(ADMIN, "set_accounting_close", "2026-07-31", null); await rebuild();
    expect(await stored(id)).toEqual([{ ...before[0], frozen: true }]);
    expect((await one("SELECT count(*)::int c FROM gl_vouchers WHERE kind = 'adjust'")).c).toBe(0);
    const m = (await call<ManualList>(ADMIN, "gl_manual_list", { status: "approved" })).rows[0];
    expect(m).toMatchObject({ id, closed: true });
    expect(await no(ADMIN, "gl_manual_decide", { id, rev: m.rev, act: "reopen" })).toContain("[accounting_closed]");
    expect(await no(ADMIN, "gl_manual_decide", { id: wait.id, rev: wait.rev, act: "approve" })).toContain("[accounting_closed]");
    expect(await no(CLERK, "gl_manual_save", { company_id: A, d: "2026-07-31", lines: [] })).toContain("[accounting_closed]");
    expect(await no(CLERK, "gl_manual_save", { ...wait, memo: "고침" })).toContain("[accounting_closed]");
    // 기다리던 전표는 날짜를 열린 달로 옮기면 살릴 수 있고, 돌려보낼 수도 있다
    const moved = await save(CLERK, { ...wait, d: "2026-08-01", submit: true });
    expect(moved).toMatchObject({ status: "waiting", closed: false, no: wait.no });
    // 기초 잔액: 마감한 기간 안의 날짜로는 못 두고, 마감한 기간 안에 있던 기준일(7.10)은 못 옮긴다
    const oa = await call<Opening>(CLERK, "gl_opening_get", A);
    expect(oa.as_of).toBe("2026-07-10");
    const ln = [{ k: "acc:101", dr: 5 }, { k: "acc:331", cr: 5 }], rb = (await call<Opening>(CLERK, "gl_opening_get", B)).rev;
    expect(await no(CLERK, "gl_opening_save", { company_id: A, rev: oa.rev, as_of: "2026-08-05", lines: ln })).toContain("[accounting_closed]");
    expect(await no(CLERK, "gl_opening_save", { company_id: B, rev: rb, as_of: "2026-07-15", lines: ln })).toContain("[accounting_closed]");
    // 시작일 하루 전이나 마감 뒤 날짜는 된다 (자료를 나중에 받아 넣을 수 있게)
    expect(await call<Opening>(CLERK, "gl_opening_save", { company_id: B, rev: rb, as_of: "2026-06-30", lines: ln })).toMatchObject({ as_of: "2026-06-30" });
    // 마감한 달이 원본과 달라져 정정 전표가 생겨도 손 전표는 그 셈에 들지 않는다
    await call(ADMIN, "set_accounting_close", "2026-08-31", null);
    expect(await rebuild()).toMatchObject({ adjusts: 0 });
    expect(await stored(id)).toEqual([{ ...before[0], frozen: true }]);
    // 다시 열기 → 손 전표는 한 장 그대로, 굳은 것만 풀린다
    await call(ADMIN, "set_accounting_close", null, "다시 열기"); await rebuild();
    expect(await stored(id)).toEqual(before);
    const r = await decide(id, m.rev, "reopen");
    expect(r.status).toBe("waiting");
    expect(await stored(id)).toEqual([]);
    // 다시 열었지만 아직 다시 셈하지 않은 틈에 승인을 풀어도 남는 줄이 없다
    await decide(id, r.rev, "approve");
    await call(ADMIN, "set_accounting_close", "2026-07-31", null); await rebuild();
    await call(ADMIN, "set_accounting_close", null, "다시 열기");
    expect((await stored(id))[0].frozen).toBe(true);
    await decide(id, r.rev + 1, "reopen");
    expect(await stored(id)).toEqual([]);
    await rebuild();
    expect((await one("SELECT count(*)::int c FROM gl_vouchers WHERE frozen OR kind <> 'auto'")).c).toBe(0);
  });

  it("더한 계정: 쓰인 계정은 못 지우고 끄며, 꺼 둔 계정으로는 올리지 못한다", async () => {
    expect(await no(CLERK, "gl_account_save", { code: "12", name: "짧음" })).toContain("3~6자리");
    expect(await no(CLERK, "gl_account_save", { code: "8451", name: "시험비", grp: "없는묶음" })).toContain("묶음");
    expect(await call(CLERK, "gl_account_save", { code: "8451", name: " 시험비 ", grp: "판매비와관리비" })).toEqual({ code: "8451", name: "시험비", grp: "판매비와관리비", is_active: true });
    await call(CLERK, "gl_account_save", { code: "1039", name: "모임 통장" });
    expect(await call(STAFF, "gl_account_list")).toEqual({ can_write: false, rows: [{ code: "1039", name: "모임 통장", grp: null, is_active: true }, { code: "8451", name: "시험비", grp: "판매비와관리비", is_active: true }] });
    const v = await save(CLERK, { d: "2026-09-01", lines: [D("8451", 10), C("1039", 10)], submit: true });
    expect(await no(CLERK, "gl_account_save", { code: "8451", remove: true })).toContain("[gl_account_used]");
    await call(CLERK, "gl_account_save", { code: "8451", name: "시험비", grp: "판매비와관리비", is_active: false });
    expect(await no(ADMIN, "gl_manual_decide", { id: v.id, rev: v.rev, act: "approve" })).toContain("쓰지 않기로 한 계정(8451 시험비)");
    expect(await no(CLERK, "gl_manual_save", { ...v, submit: true })).toContain("쓰지 않기로 한 계정");
    expect((await save(CLERK, { ...v, submit: false })).status).toBe("draft"); // 쓰는 중으로는 둘 수 있다
    await call(CLERK, "gl_manual_delete", { id: v.id, rev: v.rev + 1 });
    expect(await call(CLERK, "gl_account_save", { code: "8451", remove: true })).toEqual({ removed: true });
    expect((await call<Row[]>(ADMIN, "gl_book_history", { what: "account", ref: "8451" })).map((x) => x.act)).toEqual(["delete", "update", "create"]);
  });

  it("빠르기: 전표 2만 장(한 해)에서 시산과 원장이 금방 나온다", async () => {
    await db.q("DELETE FROM gl_openings WHERE company_id = $1", [A]); // 법인나에는 기초 잔액이 남아 있다
    await db.exec(`INSERT INTO gl_vouchers (key, grp, source, d, company_id, branch, partner, memo, lines, hash)
      SELECT 'sp|' || g, 'trade', '매출', DATE '2026-07-01' + (g % 365), CASE WHEN g % 2 = 0 THEN '${A}'::uuid ELSE '${B}'::uuid END, CASE WHEN g % 2 = 0 THEN '장흥' ELSE '강진' END, '고객' || (g % 400), '부품 ' || g,
             jsonb_build_array(jsonb_build_object('k', 'receivable', 's', 'D', 'a', g * 11), jsonb_build_object('k', CASE WHEN g % 5 = 0 THEN 'sales_labor' ELSE 'sales_goods' END, 's', 'C', 'a', g * 10), jsonb_build_object('k', 'vat_out', 's', 'C', 'a', g)), md5(g::text)
        FROM generate_series(1, 20000) g; ANALYZE gl_vouchers;`);
    const p = { from: "2026-07-01", to: "2027-06-30" };
    const time = async (f: () => Promise<unknown>) => { await f(); const t = performance.now(); await f(); return performance.now() - t; };
    const took = {
      trial: await time(() => bal(p)), partner: await time(() => bal({ ...p, by: "partner", keys: ["receivable"] })), day: await time(() => bal({ ...p, by: "day" })),
      book: await time(() => book({ ...p, keys: ["receivable"] })), last: await time(() => book({ ...p, keys: ["receivable"], offset: 19900 })),
    };
    console.info("장부 빠르기(ms, PGlite)", Object.fromEntries(Object.entries(took).map(([k, v]) => [k, Math.round(v)])));
    const b = await bal(p), bk = await book({ ...p, keys: ["receivable"], offset: 19990 });
    expect(of(b, "receivable").dr).toBe(11 * (20000 * 20001) / 2 + 110_000); // + 처음에 넣은 판매 한 장
    expect(bk.rows.at(-1)!.bal).toBe(of(b, "receivable").open + of(b, "receivable").dr - of(b, "receivable").cr);
    for (const [k, v] of Object.entries(took)) expect(v, k).toBeLessThan(1500);
    await db.q("DELETE FROM gl_vouchers WHERE key LIKE 'sp|%'");
  }, 120_000);
});
