/** 재고 실사와 얀마 파일 기록 (0140). 운영과 같은 구조의 임시 데이터베이스에서 시험한다. 부품·이름은 꾸민 것 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, type FullDb, type Row } from "@/test/fullDb";

const SAVE = "SELECT public.stock_count_save($1::jsonb) AS r";
type Item = Record<string, unknown>;

describe.skipIf(!hasFullDb)("재고 실사 (SQL)", () => {
  let db: FullDb;
  let count = "";
  const start = async (user: string, p: Item) => (await db.as(user, "SELECT public.save_stock_count($1::jsonb) AS r", [JSON.stringify({ title: "2026년 하반기 재고 실사", starts_on: "2026-12-01", ends_on: "2026-12-20", ...p })]))[0].r as string[];
  const save = async (user: string, items: Item[], key = randomUUID() as string, id = count) => (await db.as(user, SAVE, [JSON.stringify({ count_id: id, key, items })]))[0].r as { items: Row[] };
  const undo = (user: string, key: string) => db.as(user, "SELECT public.stock_count_undo($1, $2) AS r", [count, key]);
  const load = async (user = STAFF, since: string | null = null, id = count) => (await db.as(user, "SELECT public.stock_count_load($1, $2) AS r", [id, since]))[0].r as Row;
  const inv = async (code: string, branch = "강진") => (await db.q("SELECT quantity, location_main, location_sub, part_name, part_name_en, sales_price FROM inventory WHERE branch = $1 AND part_code = $2", [branch, code]))[0];
  const moves = (code: string) => db.q("SELECT qty, qty_after, kind, reason, public._inv_group(kind, op) AS grp FROM inventory_moves WHERE part_code = $1 AND branch = '강진' ORDER BY id", [code]);
  const it1 = (code: string, q: number, m: string | null, qty = q, main = m, more: Item = {}): Item => ({ code, seen: { q, m, s: null }, qty, main, sub: null, spot: m, ...more });

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_parts", "adjust_inventory");
    await db.grant(STAFF, "view_parts");
    await db.grant(GONE, "view_parts", "adjust_inventory");
    await db.exec(`
      INSERT INTO public.inventory (branch, part_code, part_name, part_name_en, quantity, sales_price, purchase_price, location_main) VALUES
        ('강진', '111111-10001', '볼트', 'BOLT', 5, 1000, 600, 'Q1-4'), ('강진', '111111-10002', '너트', 'NUT', 2, 500, NULL, 'Q1-4'),
        ('강진', '111111-10003', '와셔', NULL, 0, 200, NULL, 'Q1-5'), ('강진', '120252', '앞치마', NULL, 1, 0, NULL, 'Q1-10'),
        ('강진', '111111-10004', '벨트', 'BELT', -2, 9000, NULL, NULL), ('강진', '111111-10005', '필터', 'FILTER', 3, 7000, NULL, 'S3-2'),
        ('강진', '111111-10006', '키', 'KEY', 4, 100, NULL, 'Q2-1'), ('강진', '111111-10007', '핀', 'PIN', 0, 100, NULL, NULL),
        ('장흥', '222222-20001', '실', 'SEAL', 6, 3000, 1500, 'JA1-1'), ('장흥', '111111-10001', '볼트', 'BOLT', 9, 1000, 600, 'JB1-1');
      INSERT INTO public.yanmar_supply_prices (part_code, part_name, supply_price, effective_date) VALUES ('333333-30001', 'SPRING', 1000, '2026-01-01');
    `);
    count = (await start(CLERK, { branches: ["강진"], people: [{ name: "직원C", columns: ["Q"] }], key: randomUUID() }))[0];
  }, 120_000);
  afterAll(() => db?.close());

  it("계획은 관리자나 재고 조정 권한만 만들고, 창고마다 하나만 열린다", async () => {
    expect(await db.refused(() => start(STAFF, { branches: ["장흥"] }))).toContain("재고 조정");
    expect(await db.refused(() => start(GONE, { branches: ["장흥"] }))).toContain("재고 조정");
    expect(await db.refused(() => start(GUEST, { branches: ["장흥"] }))).toContain("재고 조정");
    expect(await db.refused(() => start(CLERK, { branches: ["장흥", "강진"] }))).toContain("[count_open]");
    expect((await db.q("SELECT count(*)::int AS n FROM stock_counts"))[0].n).toBe(1); // 둘 다가 막히면 장흥도 안 생긴다
    expect(await db.refused(() => start(CLERK, { branches: ["장흥"], people: [{ name: "퇴사D" }] }))).toContain("퇴사D");
    expect(await db.refused(() => start(CLERK, { branches: ["장흥"], starts_on: "2026-12-20", ends_on: "2026-12-01" }))).toContain("빨라요");
  });
  it("시작을 두 번 눌러도 하나만 생긴다", async () => {
    const key = randomUUID();
    const a = await start(ADMIN, { branches: ["장흥"], key }), b = await start(ADMIN, { branches: ["장흥"], key });
    expect(b).toEqual(a);
    await db.as(ADMIN, "SELECT public.delete_stock_count($1)", [a[0]]);
    expect((await db.q("SELECT count(*)::int AS n FROM stock_counts"))[0].n).toBe(1);
  });
  it("표에 직접 쓰지 못하고, 손님은 읽지도 못한다", async () => {
    expect(await db.refused(() => db.as(ADMIN, "INSERT INTO stock_counts (branch, title, starts_on, ends_on) VALUES ('장흥','x','2026-12-01','2026-12-02')"))).toContain("permission denied");
    expect(await db.refused(() => db.as(ADMIN, "SELECT * FROM stock_count_entries"))).toContain("permission denied");
    expect(await db.as(GUEST, "SELECT * FROM stock_counts")).toEqual([]);
    expect(await db.refused(() => load(GUEST))).toContain("직원만");
    expect(await db.refused(() => db.as(null, "SELECT public.stock_count_board()", [], "anon"))).toContain("permission denied");
  });

  it("맡은 사람은 재고 조정 권한 없이 세고, 수량이 바로 맞춰지며 수불부에 「재고 실사」로 남는다", async () => {
    const r = await save(STAFF, [it1("111111-10001", 5, "Q1-4", 3)]);
    expect(r.items[0]).toMatchObject({ status: "saved", part: ["111111-10001", "볼트", 3, "Q1-4", null, null] });
    expect((await inv("111111-10001")).quantity).toBe(3);
    expect((await moves("111111-10001")).at(-1)).toMatchObject({ qty: -2, qty_after: 3, kind: "조정", reason: "재고 실사", grp: "조정" });
    expect(await db.q("SELECT previous_qty, new_qty, adjustment_qty, reason, adjusted_by FROM inventory_adjustments WHERE part_code = '111111-10001'")).toEqual([{ previous_qty: 5, new_qty: 3, adjustment_qty: -2, reason: "재고 실사", adjusted_by: "직원C" }]);
    expect((await inv("111111-10001", "장흥")).quantity).toBe(9);
  });
  it("맞으면 재고는 그대로 두고 기록만 남긴다", async () => {
    const before = (await db.q("SELECT count(*)::int AS n FROM inventory_adjustments"))[0].n;
    const r = await save(STAFF, [it1("111111-10002", 2, "Q1-4"), it1("111111-10003", 0, "Q1-5")]);
    expect(r.items.map((x) => x.status)).toEqual(["saved", "saved"]);
    expect((await db.q("SELECT count(*)::int AS n FROM inventory_adjustments"))[0].n).toBe(before);
  });
  it("같은 요청이 두 번 와도 한 번만", async () => {
    const key = randomUUID(), item = [it1("111111-10006", 4, "Q2-1", 7)];
    const a = await save(STAFF, item, key), b = await save(STAFF, item, key);
    expect(b.items[0]).toEqual(a.items[0]);
    expect((await inv("111111-10006")).quantity).toBe(7);
    expect(await moves("111111-10006")).toHaveLength(2); // 처음 넣은 것 + 실사
  });
  it("그 사이 재고가 바뀌면 고치지 않고 지금 값을 돌려준다", async () => {
    await db.exec("UPDATE inventory SET quantity = 2 WHERE branch = '강진' AND part_code = '111111-10005'"); // 하나 팔림
    const r = await save(STAFF, [it1("111111-10005", 3, "S3-2", 5)]);
    expect(r.items[0]).toEqual({ code: "111111-10005", status: "changed", part: ["111111-10005", "필터", 2, "S3-2", null, null] });
    expect((await inv("111111-10005")).quantity).toBe(2);
    // 다른 사람이 자리를 옮긴 것도 알려 준다
    expect((await save(STAFF, [it1("111111-10005", 2, "S3-1", 2)])).items[0].status).toBe("changed");
  });
  it("위치 옮기기와 0개, 8자 넘는 위치는 거절", async () => {
    await save(STAFF, [it1("111111-10005", 2, "S3-2", 0, " Q1-4 ")]);
    expect(await inv("111111-10005")).toMatchObject({ quantity: 0, location_main: "Q1-4" });
    expect(await db.refused(() => save(STAFF, [it1("111111-10005", 0, "Q1-4", 0, "Q1-4-55-6")]))).toContain("8자");
    expect(await db.refused(() => save(STAFF, [it1("111111-10005", 0, "Q1-4", -1)]))).toContain("0개부터");
  });
  it("위치 없고 마이너스인 부품을 찾으면 위치와 수량을 넣는다", async () => {
    await save(STAFF, [it1("111111-10004", -2, null, 1, "Q3-1")]);
    expect(await inv("111111-10004")).toMatchObject({ quantity: 1, location_main: "Q3-1" });
    expect((await moves("111111-10004")).at(-1)).toMatchObject({ qty: 3, reason: "재고 실사" });
  });

  it("목록에 없던 부품: 이름·판매가를 다른 창고나 공급가 표에서 채운다", async () => {
    const a = await save(STAFF, [{ code: "222222-20001", qty: 2, main: "Q1-4", sub: null, spot: "Q1-4", create: {} }]);
    expect(a.items[0].status).toBe("saved");
    expect(await inv("222222-20001")).toMatchObject({ part_name: "실", part_name_en: "SEAL", quantity: 2, sales_price: 3000, location_main: "Q1-4" });
    expect((await moves("222222-20001")).at(-1)).toMatchObject({ qty: 2, kind: "조정", reason: "재고 실사" });
    const look = (await db.as(STAFF, "SELECT public.stock_count_lookup('강진', ' 333333-30001 ') AS r"))[0].r;
    expect(look).toMatchObject({ code: "333333-30001", name: "SPRING", price: 1500, other: null, supply: true });
    await save(STAFF, [{ code: "333333-30001", qty: 1, main: "Q1-4", spot: "Q1-4", create: {} }]);
    expect(await inv("333333-30001")).toMatchObject({ part_name: "SPRING", part_name_en: "SPRING", sales_price: 1500 });
    expect(await db.refused(() => save(STAFF, [{ code: "x-1", qty: 1, main: "Q1-4", create: {} }]))).toContain("[part_name]");
    await save(STAFF, [{ code: "ab 12", qty: 1, main: "Q1-4", create: { name: "꾸민 부품", price: 700 } }]);
    expect(await inv("AB12")).toMatchObject({ part_name: "꾸민 부품", quantity: 1, sales_price: 700 });
    // 이미 있는 품번이면 새로 만들지 않고 지금 자리를 알려 준다
    expect((await save(STAFF, [{ code: "111111-10006", qty: 1, main: "Q1-4", create: {} }])).items[0]).toMatchObject({ status: "changed", part: ["111111-10006", "키", 7, "Q2-1", null, null] });
  });

  it("되돌리면 원래대로, 그 뒤 재고가 바뀌었으면 거절", async () => {
    const key = randomUUID();
    await save(STAFF, [it1("111111-10002", 2, "Q1-4", 6, "Q9-9")], key);
    await undo(STAFF, key);
    expect(await inv("111111-10002")).toMatchObject({ quantity: 2, location_main: "Q1-4" });
    expect((await moves("111111-10002")).slice(-2).map((m) => [m.qty, m.reason])).toEqual([[4, "재고 실사"], [-4, "재고 실사 되돌리기"]]);
    await undo(STAFF, key); // 두 번 눌러도 그대로
    expect((await inv("111111-10002")).quantity).toBe(2);

    const k2 = randomUUID();
    await save(STAFF, [it1("111111-10002", 2, "Q1-4", 5)], k2);
    await db.exec("UPDATE inventory SET quantity = 4 WHERE branch = '강진' AND part_code = '111111-10002'");
    expect(await db.refused(() => undo(STAFF, k2))).toMatch(/지금 4개.*\[count_moved\]/);
    expect((await inv("111111-10002")).quantity).toBe(4);
  });
  it("새로 넣은 부품을 되돌리면 줄이 사라지고 휴지통에는 안 남는다", async () => {
    const key = randomUUID();
    await save(STAFF, [{ code: "444444-40001", qty: 3, main: "Q1-4", create: { name: "잘못 넣은 것" } }], key);
    await undo(STAFF, key);
    expect(await inv("444444-40001")).toBeUndefined();
    expect((await moves("444444-40001")).map((m) => [m.qty, m.reason])).toEqual([[3, "재고 실사"], [-3, "재고 실사 되돌리기"]]);
    expect(await db.q("SELECT 1 FROM deleted_rows WHERE data->>'part_code' = '444444-40001'")).toEqual([]);
  });
  it("다른 사람이 센 것은 권한이 있어야 되돌린다", async () => {
    const key = randomUUID();
    await save(CLERK, [it1("111111-10006", 7, "Q2-1", 8)], key);
    expect(await db.refused(() => undo(STAFF, key))).toContain("다른 사람");
    await undo(ADMIN, key);
    expect((await inv("111111-10006")).quantity).toBe(7);
  });

  it("두 사람이 세면 서로의 기록이 바뀐 것만 넘어온다", async () => {
    const full = await load();
    expect(full).toMatchObject({ full: true, can_run: false, can_count: true });
    expect(full.parts).toHaveLength(full.rows);
    await db.exec("UPDATE stock_count_entries SET at = at - interval '1 hour', undone_at = undone_at - interval '1 hour'; ALTER TABLE inventory DISABLE TRIGGER trg_set_last_modifier; UPDATE inventory SET updated_at = now() - interval '1 hour'; ALTER TABLE inventory ENABLE TRIGGER trg_set_last_modifier;");
    expect((await load(CLERK, full.now)).parts).toHaveLength(0);
    await save(STAFF, [it1("120252", 1, "Q1-10")]);
    const d = await load(CLERK, full.now);
    expect(d.entries.map((e: unknown[]) => [e[1], e[12]])).toEqual([["120252", "직원C"]]);
    await db.exec("UPDATE inventory SET quantity = 6 WHERE branch = '강진' AND part_code = '111111-10006'");
    expect((await load(CLERK, full.now)).parts.map((p: unknown[]) => [p[0], p[2]])).toEqual([["111111-10006", 6]]);
  });
  it("빼놓은 부품과 입고 대기를 같이 알려 준다", async () => {
    await db.exec(`WITH h AS (INSERT INTO part_holds (branch, purpose, status) VALUES ('강진', '수리', 'held') RETURNING id)
      INSERT INTO part_hold_items (hold_id, part_code, part_name, quantity) SELECT id, '111111-10006', '키', 2 FROM h`);
    expect((await load()).holds).toEqual({ "111111-10006": 2 });
  });

  it("결과: 부품마다 한 줄, 원가는 볼 수 있는 사람만", async () => {
    const mine = (await db.as(STAFF, "SELECT public.stock_count_result($1) AS r", [count]))[0].r, admin = (await db.as(ADMIN, "SELECT public.stock_count_result($1) AS r", [count]))[0].r;
    const row = (r: Row, code: string) => r.rows.find((x: unknown[]) => x[0] === code);
    expect(mine.cost).toBe(false);
    expect(row(mine, "111111-10001").slice(0, 8)).toEqual(["111111-10001", "볼트", "Q1-4", 5, 3, -2, "Q1-4", "Q1-4"]);
    expect(row(mine, "111111-10001")[15]).toBeNull();
    expect(row(admin, "111111-10001").slice(14)).toEqual([1000, 600]);
    expect(row(admin, "444444-40001")).toBeUndefined(); // 되돌린 것
  });

  it("얀마 파일: 창고 코드가 있어야 하고, 만드는 순간의 수량으로 남고, 마이너스는 빠진다", async () => {
    const make = (user: string, codes: string[], key = randomUUID() as string) => db.as(user, "SELECT public.yanmar_file_make($1::jsonb) AS r", [JSON.stringify({ count_id: count, key, label: "Q", columns: ["Q"], codes })]);
    expect(await db.refused(() => make(STAFF, ["111111-10001"]))).toContain("재고 조정");
    expect(await db.refused(() => make(CLERK, ["111111-10001"]))).toContain("[yanmar_code]");
    expect(await db.refused(() => db.as(STAFF, "SELECT public.save_yanmar_warehouse_code('강진', '07')"))).toContain("권한");
    expect(await db.refused(() => db.as(CLERK, "SELECT public.save_yanmar_warehouse_code('강진', '7')"))).toContain("두 자리");
    await db.as(CLERK, "SELECT public.save_yanmar_warehouse_code('강진', '07')");
    expect(await db.refused(() => db.as(CLERK, "SELECT public.save_yanmar_warehouse_code('장흥', '07')"))).toContain("달라야");
    await db.exec("UPDATE inventory SET quantity = -1 WHERE branch = '강진' AND part_code = '111111-10002'; UPDATE inventory SET quantity = 2 WHERE branch = '강진' AND part_code = '111111-10001'");
    const key = randomUUID();
    const a = (await make(CLERK, ["111111-10001", "120252", "111111-10002", "없는품번"], key))[0].r;
    expect(a.rows).toEqual([["111111-10001", "볼트", "BOLT", 1000, 2, "Q1-4", null], ["120252", "앞치마", null, 0, 1, "Q1-10", null]]);
    expect(a.skipped.sort()).toEqual(["111111-10002", "없는품번"]);
    expect(a.file).toMatchObject({ warehouse: "07", row_count: 2, label: "Q", uploaded_at: null, created_by_name: "직원B" });
    expect((await make(CLERK, ["111111-10001"], key))[0].r.file.id).toBe(a.file.id); // 두 번 눌러도 하나
    expect((await load()).drift).toEqual([]);
    await db.as(CLERK, "SELECT public.yanmar_file_uploaded($1, true)", [a.file.id]);
    expect(await db.refused(() => db.as(CLERK, "SELECT public.delete_yanmar_file($1)", [a.file.id]))).toContain("지울 수 없어요");
    await db.exec("UPDATE inventory SET quantity = 1 WHERE branch = '강진' AND part_code = '111111-10001'");
    expect((await load()).drift).toEqual(["111111-10001"]);
    expect((await db.as(CLERK, "SELECT public.yanmar_file_get($1) AS r", [a.file.id]))[0].r.rows[0][4]).toBe(2); // 다시 받으면 그때 그대로
  });

  it("기한 모으기: 맡은 사람에게, 마치면 사라진다", async () => {
    await db.exec("UPDATE stock_counts SET ends_on = (now() AT TIME ZONE 'Asia/Seoul')::date + 3, starts_on = (now() AT TIME ZONE 'Asia/Seoul')::date");
    const due = async (u: string) => (await db.as(u, "SELECT source, title, days, url FROM public.due_feed(14)")).filter((x) => x.source === "stock_count");
    expect(await due(STAFF)).toEqual([{ source: "stock_count", title: "재고 실사 · 강진", days: 3, url: `/parts?tab=count&count=${count}` }]);
    expect(await due(CLERK)).toEqual([]);
  });

  it("마치기: 남은 것이 있으면 이유가 필요하고, 마치면 세지 못하며, 다시 열 수 있다", async () => {
    const close = (user: string, p: Item) => db.as(user, "SELECT public.close_stock_count($1::jsonb)", [JSON.stringify({ id: count, ...p })]);
    await db.exec("INSERT INTO public.inventory (branch, part_code, part_name, quantity, location_main) VALUES ('강진', '111111-10009', '남은 것', 1, 'Z1-1')");
    expect(await db.refused(() => close(STAFF, { left: 0 }))).toContain("권한");
    expect(await db.refused(() => close(CLERK, { left: 0, total: 9 }))).toMatch(/안 센 부품이 \d+개.*\[count_left\]/); // 화면이 0이라 해도 서버가 센다
    await close(CLERK, { left: 1, total: 9, note: "Z열은 다음에", left_columns: [{ col: "Z", left: 1 }] });
    expect(await db.refused(() => save(ADMIN, [it1("120252", 1, "Q1-10")]))).toContain("[count_closed]");
    expect(await db.refused(() => undo(ADMIN, randomUUID()))).toContain("[count_closed]");
    expect((await load()).can_count).toBe(false);
    expect((await db.as(STAFF, "SELECT * FROM public.due_feed(14)")).filter((x) => x.source === "stock_count")).toEqual([]);
    expect(await db.refused(() => db.as(STAFF, "SELECT public.reopen_stock_count($1)", [count]))).toContain("권한");
    await db.as(CLERK, "SELECT public.reopen_stock_count($1)", [count]);
    expect((await load()).can_count).toBe(true);
    expect(await db.refused(() => db.as(CLERK, "SELECT public.delete_stock_count($1)", [count]))).toContain("지울 수 없어요");
  });
  it("맡은 사람에서 빠지면 더 못 센다", async () => {
    await start(CLERK, { id: count, people: [] });
    expect(await db.refused(() => save(STAFF, [it1("120252", 1, "Q1-10")]))).toContain("[count_denied]");
    expect((await load()).can_count).toBe(false);
  });
  it("마이그레이션 파일은 한 번 더 돌려도 된다 (자료는 그대로)", async () => {
    const all = async () => (await db.q("SELECT (SELECT count(*) FROM stock_counts)::int AS c, (SELECT count(*) FROM stock_count_entries)::int AS e, (SELECT count(*) FROM yanmar_stock_files)::int AS f, (SELECT count(*) FROM due_sources WHERE key = 'stock_count')::int AS d, (SELECT count(*) FROM pg_policies WHERE tablename LIKE 'stock_count%' OR tablename LIKE 'yanmar_stock%' OR tablename = 'yanmar_warehouse_codes')::int AS p"))[0];
    const was = await all();
    await db.exec(readFileSync("drizzle/migrations/0140_stock_count.sql", "utf8"));
    expect(await all()).toEqual(was);
    expect([was.d, was.e > 0]).toEqual([1, true]);
    expect((await load()).parts.length).toBeGreaterThan(0);
  });
});
