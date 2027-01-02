// @vitest-environment node
/**
 * 0156 한 번에 저장 — 수리.
 * 앞: 화면이 전에 하던 대로(요청 하나하나를 따로 보내는 순서 그대로) 저장한 데이터베이스와 save_repair 로 저장한 데이터베이스가
 *     수리·부품·재고·수불부·원장·받은 돈·변경 기록·휴지통까지 같은지 차례로 견준다. (옛 화면이 열려 있어도 저장된다는 확인도 된다)
 * 뒤: 하나라도 거절되면 아무것도 남지 않는지, 같은 저장이 두 번 와도 한 번인지.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, hasFullDb, openFullDb, STAFF, uid, type FullDb, type Row } from "@/test/fullDb";

const [CUST, CORP] = [uid(101), uid(102)];
const [M1, STOCK] = [uid(201), uid(202)];
const [PART_A] = [uid(301)];
const [DRAFT, DRAFT2, VISIT, VISIT2] = [uid(401), uid(402), uid(411), uid(412)];
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

type Part = { part_id: string | null; number: string; name: string; unit?: string; quantity: number; unit_price: number; branch: string };
type Save = {
  id?: string; repair: Row; parts?: Part[]; imported?: boolean; codes?: Row[]; paid?: number;
  draft_id?: string; visit_id?: string; visit_customer_id?: string; client_key?: string;
};

async function setup() {
  const db = await openFullDb();
  await db.exec(`
    INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-03-01') ON CONFLICT (id) DO UPDATE SET switch_date = excluded.switch_date;
    INSERT INTO customers (id, name, phone, tax_type) VALUES ('${CUST}', '고객가', '010-0000-0001', '과세'), ('${CORP}', '법인가(주)', '010-0000-0002', '영세');
    INSERT INTO machines (id, model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, customer_id, sale_date) VALUES
      ('${M1}', 'YT490', 'S-1', '얀마', '농업용트랙터', '새기계', '판매완료', '2026-01-02', 5000000, '${CUST}', '2026-01-03'),
      ('${STOCK}', 'YT470', 'S-2', '얀마', '농업용트랙터', '중고기계', '재고중', '2026-01-02', 3000000, NULL, NULL);
    INSERT INTO parts (id, part_number, part_name, unit) VALUES ('${PART_A}', 'AAA-1', '부품가', '개');
    INSERT INTO inventory (branch, part_code, part_name, quantity, purchase_price, sales_price) VALUES
      ('장흥', 'AAA-1', '부품가', 10, 10000, 15000), ('강진', 'AAA-1', '부품가', 1, 10000, 15000), ('장흥', 'BBB-1', '부품나', 10, 5000, 9000);
    INSERT INTO operation_repair_drafts (id, branch, row_index, customer_name) VALUES ('${DRAFT}', '장흥', 3, '고객가'), ('${DRAFT2}', '장흥', 4, '고객가');
    INSERT INTO onsite_visits (id, customer_name, status) VALUES ('${VISIT}', '고객가', '완료'), ('${VISIT2}', '고객가', '완료');
    DELETE FROM audit_log;`);
  await db.grant(CLERK, "manage_repairs", "view_repairs", "manage_onsite", "view_onsite");
  await db.grant(STAFF, "manage_repairs", "view_repairs");
  return db;
}

const cols = (r: Row) => Object.keys(r);
const insert = (t: string, r: Row) => `INSERT INTO public.${t} (${cols(r).join(", ")}) VALUES (${cols(r).map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`;

/** 전에 화면이 보내던 요청을 그 순서 그대로, 하나씩 따로 */
async function oldSave(db: FullDb, who: string, s: Save): Promise<string> {
  const run = (sql: string, p: unknown[] = []) => db.as(who, sql, p);
  let id = s.id!;
  if (!s.id) id = (await run(insert("repairs", s.repair), Object.values(s.repair)))[0].id;
  else {
    const k = cols(s.repair);
    await run(`UPDATE public.repairs SET ${k.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...Object.values(s.repair)]);
  }
  if (s.draft_id) await run("UPDATE public.operation_repair_drafts SET repair_id = $1, is_finalized = true, updated_at = now() WHERE id = $2", [id, s.draft_id]);
  for (const c of s.codes ?? []) await run(insert("repair_error_codes", { repair_id: id, ...c, notes: null, photo_paths: [] }), [id, ...Object.values(c), null, []]);
  if (s.parts) {
    const rows: unknown[][] = [];
    for (const p of s.parts) {
      let pid = p.part_id;
      if (!pid) {
        pid = (await run(`SELECT id FROM public.parts WHERE ${p.number ? "part_number" : "part_name"} = $1 LIMIT 1`, [p.number || p.name]))[0]?.id;
        pid ??= (await run("INSERT INTO public.parts (part_number, part_name, unit) VALUES ($1, $2, $3) RETURNING id", [p.number || "MANUAL-1-abcd", p.name, p.unit ?? "개"]))[0].id;
      }
      rows.push([id, pid, p.quantity, p.unit_price, p.branch, null, !!s.imported]);
    }
    if (s.id) await run("DELETE FROM public.repair_parts WHERE repair_id = $1", [id]);
    if (rows.length) await run(`INSERT INTO public.repair_parts (repair_id, part_id, quantity, unit_price, branch, notes, is_imported) VALUES ${rows.map((r, i) => `(${r.map((_, j) => `$${i * 7 + j + 1}`).join(", ")})`).join(", ")}`, rows.flat());
  }
  const posted = Number((await run("SELECT count(*) n FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = $1", [id]))[0].n);
  if (s.paid && posted) await run("SELECT public.record_sale_payment($1)", [{ origin_type: "repair", origin_id: id, amount: s.paid }]);
  if (s.visit_id) {
    const v = (await run("SELECT customer_id FROM public.onsite_visits WHERE id = $1", [s.visit_id]))[0];
    const m = (await run("SELECT m.customer_id FROM public.repairs r JOIN public.machines m ON m.id = r.machine_id WHERE r.id = $1", [id]))[0];
    await run("UPDATE public.onsite_visits SET repair_id = $1, no_repair_reason = NULL, customer_id = $2 WHERE id = $3", [id, v.customer_id ?? m.customer_id ?? s.visit_customer_id ?? null, s.visit_id]);
  }
  return id;
}
const newSave = async (db: FullDb, who: string, s: Save) => (await db.as(who, "SELECT public.save_repair($1) r", [s]))[0].r as Row;

const TABLES: Record<string, string> = {
  repairs: "id, search_vec", repair_parts: "id", parts: "id", inventory: "id", inventory_adjustments: "id", ledger_entries: "id, source_key", finance_records: "id", finance_payments: "id",
  repair_error_codes: "id", operation_repair_drafts: "id", onsite_visits: "id", inventory_moves: "id, tx", audit_log: "id, row_id", deleted_rows: "id, tx, row_id", machine_sale_costs: "id",
};
/** 표 전부를 견줄 수 있는 글로: 새로 생긴 번호와 시각만 가리고, 수리·부품 번호는 이름으로 바꾼다. 줄은 가나다순 */
async function dump(db: FullDb) {
  const name = new Map<string, string>();
  for (const r of await db.q("SELECT id, repair_content c FROM repairs UNION ALL SELECT id, 'part ' || CASE WHEN part_number LIKE 'MANUAL-%' THEN part_name ELSE part_number END FROM parts UNION ALL SELECT (data->>'id')::uuid, data->>'repair_content' FROM deleted_rows WHERE table_name = 'repairs'")) name.set(r.id, `«${r.c}»`);
  const out: Record<string, string[]> = {};
  for (const [t, drop] of Object.entries(TABLES)) {
    const rows = await db.q(`SELECT (to_jsonb(x) - ARRAY[${drop.split(", ").map((d) => `'${d}'`).join(", ")}])::text j FROM public.${t} x`);
    out[t] = rows.map((r) => (r.j as string)
      .replace(UUID, (u) => name.get(u) ?? (u.startsWith("00000000") ? u : "«id»"))
      .replace(/MANUAL-\d+-\w+/g, "MANUAL").replace(/\d{4}-\d\d-\d\dT[\d:.]+(\+00:00|Z)?/g, "«t»")).sort();
  }
  return out;
}

const base = (x: Row = {}): Row => ({
  machine_id: M1, repair_date: "2026-04-10", repair_content: "오일 교환", technician: "직원B", labor_cost: 30000, total_cost: 60000, is_free_service: false, free_reason: null,
  waived_amount: 0, notes: null, operating_hours: 120, accounting_posted: false, yds_posted: false, bill_customer_id: null, ...x,
});
const A = (q: number, x: Partial<Part> = {}): Part => ({ part_id: null, number: "AAA-1", name: "부품가", quantity: q, unit_price: 15000, branch: "장흥", ...x });
const edit = (x: Row = {}): Row => ({
  repair_date: "2026-04-10", labor_cost: 30000, total_cost: 60000, is_free_service: false, waived_amount: 0, stock_repair: false, repair_content: "오일 교환", technician: "직원B",
  free_reason: null, operating_hours: 120, notes: null, accounting_posted: false, ...x,
});

describe.skipIf(!hasFullDb)("수리 저장: 전과 같은 결과", () => {
  let old: FullDb, now: FullDb;
  const ids = new Map<string, [string, string]>();
  beforeAll(async () => { old = await setup(); now = await setup(); }, 240_000);
  afterAll(async () => { await old?.close(); await now?.close(); });

  /** 두 데이터베이스에 같은 것을 저장하고 전부 견준다. of = 앞서 저장한 어느 수리를 고칠지 */
  async function both(key: string, s: Save, of?: string, who = CLERK) {
    const pair = of ? ids.get(of)! : null;
    const a = await oldSave(old, who, { ...s, id: pair?.[0] });
    const b = await newSave(now, who, { ...s, id: pair?.[1], client_key: crypto.randomUUID() });
    if (!pair) ids.set(key, [a, b.id]);
    const [x, y] = [await dump(old), await dump(now)];
    for (const t of Object.keys(TABLES)) expect({ [t]: y[t] }, `${key}: ${t}`).toEqual({ [t]: x[t] });
    return { x, r: b };
  }

  it("외상: 부품 둘(재고에 있는 것·새 번호)과 공임", async () => {
    const { x, r } = await both("외상", { repair: base({ total_cost: 67000 }), parts: [A(2), { ...A(1), number: "NEW-9", name: "새 부품", unit_price: 7000 }] });
    expect(r).toMatchObject({ posted: true, negatives: [], missing: [{ branch: "장흥", part_code: "NEW-9" }], code_error: null, visit_linked: null });
    expect(x.ledger_entries.length).toBeGreaterThanOrEqual(3);
    expect(x.inventory_moves.some((m) => m.includes('"kind": "수리"'))).toBe(true);
  });
  it("완납과 일부 입금: 받은 돈이 고객 계정에 남는다", async () => {
    const a = await both("완납", { repair: base({ repair_content: "벨트", repair_date: "2026-04-11", total_cost: 45000 }), parts: [A(1)], paid: 45000 });
    expect(a.x.finance_payments).toHaveLength(1);
    const b = await both("일부", { repair: base({ repair_content: "필터", total_cost: 30000 }), parts: [], paid: 10000 });
    expect(b.x.finance_payments).toHaveLength(2);
  });
  it("무상과 재고 기계 수리: 청구 없이 부품만 나간다", async () => {
    await both("무상", { repair: base({ repair_content: "무상 점검", total_cost: 0, is_free_service: true, free_reason: "보증", waived_amount: 45000 }), parts: [A(1)] });
    const { r } = await both("재고", { repair: base({ repair_content: "재고 정비", machine_id: STOCK, total_cost: 45000 }), parts: [A(1)], paid: 45000 });
    expect(r.posted).toBe(false);
  });
  it("관계 고객에게 청구, 마이너스 재고, 같은 부품 두 줄, 부품 목록 번호로", async () => {
    const { r } = await both("청구", { repair: base({ repair_content: "법인 청구", bill_customer_id: CORP, total_cost: 90000 }), parts: [A(2, { branch: "강진", part_id: PART_A }), A(1, { branch: "강진" }), A(1)] });
    expect(r.negatives).toEqual([{ branch: "강진", part_code: "AAA-1", part_name: "부품가", quantity: -2 }]);
  });
  it("에러코드·작업현황판·방문수리 연결", async () => {
    const code = { error_code: "E01", symptom: "센서", action_taken: "교체", parts_used: null, technician: "직원B", is_resolved: true, resolved_at: "2026-04-12" };
    const { x, r } = await both("연결", { repair: base({ repair_content: "현황판 작업", total_cost: 30000 }), parts: [], codes: [code, { ...code, error_code: "E02" }], draft_id: DRAFT, visit_id: VISIT });
    expect(r.visit_linked).toBe(true);
    expect(x.repair_error_codes).toHaveLength(2);
    expect(x.onsite_visits.some((v) => v.includes("«현황판 작업»") && v.includes(CUST))).toBe(true);
  });
  it("천년경영 청구서 가져오기: 재고를 안 건드린다", async () => {
    await both("청구서", { repair: base({ repair_content: "가져온 수리", accounting_posted: true, repair_date: "2026-02-10", total_cost: 45000 }), parts: [A(1, { unit: "EA" }), { ...A(1), number: "OLD-1", name: "옛 부품", unit: "EA" }], imported: true });
  });
  it("수정(가져온 수리): 예전에 쓴 부품은 그대로 두고 새로 늘린 만큼만 재고에서 뺀다", async () => {
    const db = await setup(), stock = async () => (await db.q("SELECT branch || ' ' || part_code k, quantity q FROM inventory ORDER BY 1")).map((r) => `${r.k} ${r.q}`);
    try {
      const { id } = await newSave(db, CLERK, { repair: base({ repair_content: "가져온 수리", repair_date: "2026-03-10", total_cost: 45000 }), parts: [A(2)], imported: true });
      const parts = () => db.q("SELECT p.part_number no, r.quantity::int q, r.is_imported imp FROM repair_parts r JOIN parts p ON p.id = r.part_id WHERE repair_id = $1 ORDER BY 1, 3 DESC", [id]);
      const start = await stock();
      const save = (list: Part[]) => newSave(db, CLERK, { id, repair: edit({ repair_content: "가져온 수리", repair_date: "2026-03-10" }), parts: list, client_key: crypto.randomUUID() });
      // 단가만 고침, 지점만 고침: 재고 그대로
      await save([A(2, { unit_price: 20000 })]); expect(await stock()).toEqual(start);
      await save([A(2, { branch: "강진" })]); expect(await stock()).toEqual(start);
      // 1개 늘리고 다른 부품 추가: 늘린 것만 빠진다. 없는 번호 알림도 새로 넣은 것만
      await save([A(3), { ...A(1), number: "BBB-1", name: "부품나" }]);
      expect(await parts()).toEqual([{ no: "AAA-1", q: 2, imp: true }, { no: "AAA-1", q: 1, imp: false }, { no: "BBB-1", q: 1, imp: false }]);
      expect(await stock()).toEqual(["강진 AAA-1 1", "장흥 AAA-1 9", "장흥 BBB-1 9"]);
      // 화면에 보이는 두 줄 그대로 다시 저장해도 그대로
      await save([A(2), A(1), { ...A(1), number: "BBB-1", name: "부품나" }]);
      expect(await stock()).toEqual(["강진 AAA-1 1", "장흥 AAA-1 9", "장흥 BBB-1 9"]);
      // 다 빼면 우리 재고에서 나간 것만 돌아온다
      await save([]); expect(await stock()).toEqual(start);
      // 가져온 것(장흥 2)과 실제로 나간 것(강진 1)이 섞인 수리: 줄 차례가 바뀌어도, 가져온 줄만 빼도 지점 재고 그대로
      const mix = (await newSave(db, CLERK, { repair: base({ repair_content: "섞인 수리", repair_date: "2026-03-11", total_cost: 45000 }), parts: [A(2)], imported: true })).id;
      const again = (list: Part[]) => newSave(db, CLERK, { id: mix, repair: edit({ repair_content: "섞인 수리", repair_date: "2026-03-11" }), parts: list, client_key: crypto.randomUUID() });
      const gj = ["강진 AAA-1 0", "장흥 AAA-1 10", "장흥 BBB-1 10"];
      await again([A(2), A(1, { branch: "강진" })]); expect(await stock()).toEqual(gj);
      await again([A(1, { branch: "강진", unit_price: 20000 }), A(2)]); expect(await stock()).toEqual(gj);
      await again([A(1, { branch: "강진" })]); expect(await stock()).toEqual(gj);
      await again([]); expect(await stock()).toEqual(start);
    } finally { await db.close(); }
  }, 240_000);
  it("수정: 부품 바꾸기, 이름만 있는 부품, 다 빼기", async () => {
    await both("", { repair: edit({ total_cost: 95000, notes: "부품 바꿈" }), parts: [A(1, { part_id: PART_A }), { ...A(2), number: "BBB-1", name: "부품나", unit_price: 9000 }, { ...A(1), number: "", name: "손으로 적은 것", unit_price: 32000 }] }, "외상");
    await both("", { repair: edit({ total_cost: 30000 }), parts: [] }, "외상");
  });
  it("수정: 부품은 그대로, 금액·날짜·무상·기표·청구 고객", async () => {
    await both("", { repair: edit({ repair_content: "벨트", labor_cost: 50000, total_cost: 65000, repair_date: "2026-04-12", yds_posted: true, accounting_posted: true }) }, "완납");
    await both("", { repair: edit({ repair_content: "필터", total_cost: 0, labor_cost: 30000, is_free_service: true, waived_amount: 30000, free_reason: "보증" }) }, "무상");
    await both("", { repair: edit({ repair_content: "법인 청구", total_cost: 90000, bill_customer_id: null }) }, "청구");
    await both("", { repair: edit({ repair_content: "법인 청구", total_cost: 90000, bill_customer_id: CORP }) }, "청구");
    await both("", { repair: edit({ repair_content: "재고 정비", total_cost: 45000, stock_repair: true, notes: "메모" }) }, "재고", STAFF);
  });
  it("마감한 기간: 메모만 고치면 저장되고 금액은 둘 다 거절한다", async () => {
    for (const db of [old, now]) await db.exec("UPDATE ledger_settings SET closed_through = '2026-04-30', closed_at = now() WHERE id = 1");
    const memo = { repair_content: "벨트", technician: "직원C", free_reason: null, operating_hours: 130, notes: "마감 뒤 메모", accounting_posted: true };
    await both("", { repair: memo }, "완납");
    const [a, b] = ids.get("완납")!;
    const x = await old.refused(() => oldSave(old, CLERK, { id: a, repair: edit({ labor_cost: 1 }) }));
    expect(x).toContain("마감한 기간");
    expect(await now.refused(() => newSave(now, CLERK, { id: b, repair: edit({ labor_cost: 1 }) }))).toBe(x);
    const add = { repair: base({ repair_content: "마감 뒤 등록" }), parts: [A(1)] };
    expect(await now.refused(() => newSave(now, CLERK, add))).toBe(await old.refused(() => oldSave(old, CLERK, add)));
    for (const db of [old, now]) await db.exec("UPDATE ledger_settings SET closed_through = NULL, closed_at = NULL WHERE id = 1");
    expect(await dump(now)).toEqual(await dump(old));
  });
  it("지웠다 되살려도 같다", async () => {
    const [a, b] = ids.get("완납")!;
    for (const [db, id] of [[old, a], [now, b]] as const) {
      await db.as(CLERK, "DELETE FROM public.repairs WHERE id = $1", [id]);
      const [t] = await db.q("SELECT tx FROM public.deleted_rows WHERE row_id = $1", [id]);
      await db.as(CLERK, "SELECT public.restore_deleted($1)", [t.tx]);
    }
    expect(await dump(now)).toEqual(await dump(old));
  });
});

describe.skipIf(!hasFullDb)("수리 저장: 다 되거나 하나도 안 되거나, 두 번 눌러도 한 번", () => {
  let db: FullDb;
  beforeAll(async () => { db = await setup(); }, 120_000);
  afterAll(() => db?.close());
  const same = async (f: () => Promise<unknown>) => {
    const before = await dump(db); const said = await db.refused(f);
    expect(await dump(db)).toEqual(before);
    return said;
  };

  it("부품이나 받은 돈이 거절되면 수리도 남지 않는다 (전에는 수리만 남았다)", async () => {
    const bad: Save = { repair: base(), parts: [A(1), A(1, { part_id: uid(999) })] };
    expect(await same(() => newSave(db, CLERK, bad))).toContain("foreign key");
    expect(await same(() => newSave(db, CLERK, { repair: base(), parts: [], paid: 99_000_000 }))).toContain("받은 돈을 적지 못해서 수리도 저장하지 않았어요");
    // 전에는: 부품이 거절돼도 수리 한 줄과 새 부품 이름이 남았다
    expect(await db.refused(() => oldSave(db, CLERK, { ...bad, repair: base({ repair_content: "반만" }) }))).toContain("foreign key");
    expect(await db.q("SELECT 1 FROM repairs WHERE repair_content = '반만'")).toHaveLength(1);
    await db.as(CLERK, "DELETE FROM repairs WHERE repair_content = '반만'");
  });
  it("수정에서 부품이 거절되면 원래 부품이 그대로 있다", async () => {
    const { id } = await newSave(db, CLERK, { repair: base({ repair_content: "고칠 것" }), parts: [A(2)] });
    await same(() => newSave(db, CLERK, { id, repair: edit({ total_cost: 1 }), parts: [A(1, { part_id: uid(999) })] }));
    expect(await db.q("SELECT quantity::int q FROM repair_parts WHERE repair_id = $1", [id])).toEqual([{ q: 2 }]);
  });
  it("같은 열쇠로 다시 오면 한 번만 들어가고 같은 답을 준다", async () => {
    const s: Save = { client_key: crypto.randomUUID(), repair: base({ repair_content: "두 번 누름" }), parts: [A(1)], paid: 45000 };
    const a = await newSave(db, CLERK, s); const before = await dump(db);
    const b = await newSave(db, CLERK, s);
    expect(b).toEqual({ ...a, replayed: true });
    expect(await dump(db)).toEqual(before);
    // 내용을 바꿔 다시 누르면: 이미 들어갔다고 알리고 아무것도 안 바꾼다
    expect(await same(() => newSave(db, CLERK, { ...s, paid: 0 }))).toMatch(/이미 들어갔어요.*save_already/);
    // 남의 열쇠는 못 쓰고 못 본다
    expect(await same(() => newSave(db, STAFF, s))).toContain("save_already");
    expect(await db.as(STAFF, "SELECT key FROM save_keys")).toEqual([]);
    await db.as(CLERK, "DELETE FROM repairs WHERE id = $1", [a.id]);
    expect(await same(() => newSave(db, CLERK, s))).toContain("save_gone");
  });
  it("거절된 저장은 열쇠를 쓰지 않는다: 고쳐서 다시 누르면 들어간다", async () => {
    const key = crypto.randomUUID();
    await db.refused(() => newSave(db, CLERK, { client_key: key, repair: base(), parts: [A(1, { part_id: uid(999) })] }));
    expect((await newSave(db, CLERK, { client_key: key, repair: base({ repair_content: "고쳐서" }), parts: [A(1)] })).replayed).toBeUndefined();
  });
  it("작업현황판 임시 수리와 방문 건은 한 번만 올라간다", async () => {
    await newSave(db, CLERK, { repair: base({ repair_content: "첫 번째" }), parts: [], draft_id: DRAFT, visit_id: VISIT });
    expect(await same(() => newSave(db, CLERK, { repair: base(), parts: [], draft_id: DRAFT }))).toContain("이미 2026-04-10 수리이력으로 올렸어요");
    expect(await same(() => newSave(db, CLERK, { repair: base(), parts: [], visit_id: VISIT }))).toContain("이미 다른 수리 이력과 이어져");
    await db.exec(`UPDATE operation_repair_drafts SET is_finalized = true WHERE id = '${DRAFT2}'`);
    expect(await same(() => newSave(db, CLERK, { repair: base(), parts: [], draft_id: DRAFT2 }))).toContain("이미 수리이력으로 올린 작업이에요");
  });
  it("방문수리를 고칠 권한이 없으면 수리는 저장하고 못 이었다고 알린다", async () => {
    expect(await newSave(db, STAFF, { repair: base({ repair_content: "권한 없는 연결" }), parts: [], visit_id: VISIT2 })).toMatchObject({ posted: true, visit_linked: false });
  });
  it("에러코드가 거절돼도 수리는 저장하고 까닭을 준다", async () => {
    const r = await newSave(db, CLERK, { repair: base({ repair_content: "코드 실패" }), parts: [A(1)], codes: [{ error_code: null }] });
    expect(r.code_error).toContain("error_code");
    expect(await db.q("SELECT 1 FROM repair_parts WHERE repair_id = $1", [r.id])).toHaveLength(1);
  });
  it("권한이 없으면 등록도 수정도 안 된다", async () => {
    const [r] = await db.q("SELECT id FROM repairs LIMIT 1");
    await db.exec(`DELETE FROM employee_permissions WHERE employee_id = '${STAFF}'`);
    expect(await same(() => newSave(db, STAFF, { repair: base(), parts: [] }))).toContain("row-level security");
    expect(await same(() => newSave(db, STAFF, { id: r.id, repair: edit() }))).toContain("고칠 권한이 없어요");
    expect(await same(() => newSave(db, ADMIN, { id: uid(998), repair: edit() }))).toContain("찾지 못했어요");
  });
});
