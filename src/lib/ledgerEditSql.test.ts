/** 0128 원장 줄 고치기 · 천년경영 줄 지우기 SQL을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { A, B, BOSS, C, hasPglite, id, NOBODY, openTradeDb, type Q } from "@/test/ledgerSql";

describe.skipIf(!hasPglite)("원장 줄 고치기 SQL (임시 Postgres)", () => {
  let q: Q;
  type Carry = { date: string; before: number; after: number; how: string };
  type Res = { edit_id: string; delete_id: string; before: number; after: number; amount: number; carry: Carry[]; ask: boolean; dry?: boolean; old: Record<string, unknown>; new: Record<string, unknown> };
  type Mj = { key: string; date: string; kind: string; amount: number; code?: string; c?: string; name?: string };
  const one = async <T,>(sql: string, p?: unknown[]) => (await q<{ r: T }>(sql, p))[0].r;
  const edit = (key: string, set: Record<string, unknown>, p: Record<string, unknown> = {}) => one<Res>("SELECT public.edit_ledger_line($1) AS r", [JSON.stringify({ customer_id: A, key, set, ...p })]);
  const del = (keys: string[], p: Record<string, unknown> = {}) => one<Res>("SELECT public.delete_ledger_lines($1) AS r", [JSON.stringify({ customer_id: A, keys, ...p })]);
  const move = (keys: string[], to = B, from = A) => one<{ move_id: string }>("SELECT public.move_ledger_lines($1) AS r", [JSON.stringify({ from_customer: from, to_customer: to, keys })]);
  const undo = (d: string) => one<{ restored: number; skipped: number }>("SELECT public.undo_ledger_delete($1) AS r", [d]);
  const undoMove = (m: string) => one("SELECT public.undo_ledger_move($1) AS r", [m]);
  const bal = async (c = A) => { await q("SELECT public._refresh_customer_account($1)", [c]); return Number(await one("SELECT public._ledger_balance($1) AS r", [c])); };
  const line = (key: string) => q("SELECT customer_id, entry_date::text AS d, item_name, quantity, unit_price, supply_amount, vat_amount, total_amount, paid_amount, discount_amount FROM public.ledger_entries WHERE source_key = $1", [key]).then((r) => r[0]);
  const all = () => q("SELECT source_key, customer_id, for_customer_id, legacy_customer_code, entry_date::text, kind, item_name, spec, quantity, unit_price, supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free FROM public.ledger_entries ORDER BY source_key");
  const put = (m: Mj) => q(`INSERT INTO public.ledger_entries (customer_id, legacy_customer_code, source_key, entry_date, kind, item_name, quantity, unit_price, supply_amount, vat_amount, total_amount, paid_amount)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (source_key) DO NOTHING`,
    [m.c ?? A, m.code ?? "a1", m.key, m.date, m.kind, m.name ?? `품목 ${m.key}`, m.kind === "sale" ? 1 : null, m.kind === "sale" ? m.amount : 0, m.kind === "sale" ? Math.round(m.amount / 1.1) : 0, m.kind === "sale" ? m.amount - Math.round(m.amount / 1.1) : 0,
      m.kind === "payment" ? 0 : m.amount, m.kind === "payment" ? m.amount : 0]);
  /** 천년경영 원장 가져오기와 같은 차례: 기간 비우기 → 넣기 → 전체 다시 계산 */
  const load = async (from: string, to: string, lines: Mj[], codes = ["a1", "b1"]) => {
    await q("SELECT public.clear_ledger_period('new', $1, $2, $3)", [from, to, codes]);
    for (const m of lines) await put(m);
    return one<{ carry_followed: number }>("SELECT public.refresh_all_customer_accounts() AS r");
  };
  const P1: Mj[] = [
    { key: "c1", date: "2026-07-01", kind: "carry", amount: 1000 }, { key: "s1", date: "2026-07-10", kind: "sale", amount: 1100 },
    { key: "s2", date: "2026-08-10", kind: "sale", amount: 220 }, { key: "p1", date: "2026-08-20", kind: "payment", amount: 500 },
  ];
  const P2: Mj[] = [{ key: "c2", date: "2026-09-01", kind: "carry", amount: 1820 }, { key: "s3", date: "2026-09-05", kind: "sale", amount: 330 }];
  const first = () => load("2026-07-01", "2026-08-31", P1), second = (l = P2) => load("2026-09-01", "2026-10-31", l);

  beforeAll(async () => { ({ q } = await openTradeDb()); });
  beforeEach(async () => {
    await q("SELECT set_config('app.uid', $1, false), set_config('app.no_used', '', false)", [BOSS]);
    for (const t of ["ledger_deletes", "ledger_moves", "finance_payments", "part_sale_items", "part_sales", "machine_sale_costs", "machine_sales_history", "used_listings", "machines", "bank_deposits", "ledger_entries",
      "finance_records", "customer_merge_log", "customer_legacy_codes", "customers", "deleted_rows", "inventory", "inventory_adjustments"]) await q(`DELETE FROM public.${t}`);
    await q("INSERT INTO public.customers (id, name, phone) VALUES ($1, '고객가', '1'), ($2, '법인나', '2'), ($3, '고객다', '3')", [A, B, C]);
    await q("INSERT INTO public.customer_legacy_codes VALUES ('new', 'a1', $1, ''), ('new', 'b1', $2, '')", [A, B]);
  });

  it("천년경영 줄의 수량·단가를 고치면 부가세와 잔액, 뒤 이월까지 따라가고, 되돌리면 그대로다", async () => {
    await first(); await second();
    expect(await bal()).toBe(2150);
    const before = await all();
    const dry = await edit("s1", { quantity: 2, unit_price: 1100 }, { dry: true });
    expect(dry).toMatchObject({ dry: true, before: 2150, after: 3250, amount: 1100, carry: [{ date: "2026-09-01", before: 1820, after: 2920, how: "adjusted" }] });
    expect([await all(), (await q("SELECT 1 FROM public.ledger_deletes")).length]).toEqual([before, 0]); // 미리보기는 아무것도 안 바꾼다
    const r = await edit("s1", { quantity: 2, unit_price: 1100 }, { note: "수량 잘못" });
    expect(await line("s1")).toMatchObject({ total_amount: 2200, supply_amount: 2000, vat_amount: 200 });
    expect(await bal()).toBe(3250);
    expect((await q("SELECT action, amount, line_count, note, items->0->'before'->>'total' AS b, items->0->'after'->>'total' AS a FROM public.ledger_deletes"))[0]).toEqual({ action: "edit", amount: 1100, line_count: 1, note: "수량 잘못", b: "1100", a: "2200" });
    await undo(r.edit_id);
    expect(await all()).toEqual(before);
    await expect(undo(r.edit_id)).rejects.toThrow("이미 되살린");
  });

  it("이름·날짜만 바꾸면 잔액은 그대로, 이월을 넘어 날짜를 옮기면 이월도 맞춘다. 영세율 줄은 공급가 = 합계", async () => {
    await first(); await second();
    const n = await edit("s1", { name: "엔진오일", date: "2026-07-11" });
    expect([n.before, n.after, n.carry]).toEqual([2150, 2150, []]);
    expect(await line("s1")).toMatchObject({ item_name: "엔진오일", d: "2026-07-11", total_amount: 1100 });
    const d = await edit("s2", { date: "2026-09-10" }); // 8월 → 9월: 8월 말 이월에서는 빠지고 지금 잔액은 같다
    expect(d.carry).toMatchObject([{ before: 1820, after: 1600, how: "adjusted" }]);
    expect(await bal()).toBe(2150);
    await undo(d.edit_id);
    expect((await line("c2")).total_amount).toBe(1820);
    await q("UPDATE public.ledger_entries SET supply_amount = 330, vat_amount = 0 WHERE source_key = 's3'");
    await edit("s3", { total: 440 });
    expect(await line("s3")).toMatchObject({ supply_amount: 440, vat_amount: 0 });
    const p = await edit("p1", { paid: 600 });
    expect([p.amount, await bal()]).toEqual([-100, 2160]);
  });

  it("천년경영 줄을 지우면 뒤 이월까지 빠지고, 되살리면 그대로다", async () => {
    await first(); await second();
    const before = await all();
    expect(await del(["s1", "s2"], { dry: true })).toMatchObject({ before: 2150, after: 830, carry: [{ before: 1820, after: 500, how: "adjusted" }], ask: false });
    expect(await all()).toEqual(before);
    const r = await del(["s1", "s2"]);
    expect([await bal(), (await all()).length]).toEqual([830, 4]);
    await undo(r.delete_id);
    expect([await all(), await bal()]).toEqual([before, 2150]);
  });

  it("이월이 어느 쪽과도 안 맞으면 묻고, 대답대로 한다. 천년경영에서 이미 고쳤으면 이월은 그대로다", async () => {
    await first(); await second([{ ...P2[0], amount: 5000 }, P2[1]]);
    expect((await del(["s1"], { dry: true })).ask).toBe(true);
    await expect(del(["s1"])).rejects.toThrow("이미 지웠는지");
    await expect(edit("s1", { total: 900 })).rejects.toThrow("이미 고쳤는지");
    expect((await q("SELECT 1 FROM public.ledger_deletes")).length).toBe(0);
    const no = await del(["s1"], { mj_state: "not_done" });
    expect(await bal()).toBe(5000 - 1100 + 330);
    await undo(no.delete_id);
    await edit("s1", { total: 900 }, { mj_state: "done" });
    expect(await bal()).toBe(5330);
    // 이미 고친 이월
    await q("DELETE FROM public.ledger_deletes"); await first(); await second([{ ...P2[0], amount: 720 }, P2[1]]);
    const r = await del(["s1"]);
    expect([r.carry[0].how, await bal()]).toEqual(["already", 1050]);
  });

  it("같은 기간을 다시 가져와도 고치고 지운 것이 이어지고, 천년경영에서 고친 줄은 천년경영 것을 따른다", async () => {
    await first(); await second();
    await edit("s1", { total: 1000 }); await del(["s2"]); await edit("p1", { date: "2026-08-21", paid: 400 });
    const fixed = await all(), b = await bal();
    expect(b).toBe(1000 + 1000 - 400 + 330);
    await first(); await second();
    expect([await all(), await bal()]).toEqual([fixed, b]);
    // 천년경영에서도 같게 고쳐서 올린 파일: 두 번 고쳐지지 않는다
    await load("2026-07-01", "2026-08-31", [P1[0], { ...P1[1], amount: 1000 }, { ...P1[3], amount: 400, date: "2026-08-21" }]); await second([{ ...P2[0], amount: 1600 }, P2[1]]);
    expect(await bal()).toBe(b);
    // 천년경영에서 다르게 고친 줄은 천년경영 것
    await load("2026-07-01", "2026-08-31", [P1[0], { ...P1[1], amount: 1111 }, P1[2], P1[3]]);
    expect((await line("s1")).total_amount).toBe(1111);
  });

  it("고친 뒤에 다음 기간을 처음 가져오면 그 이월도 고친 만큼 맞추고, 되돌리면 이월까지 되돌아간다", async () => {
    await first();
    const e = await edit("s1", { total: 1000 }), d = await del(["s2"]);
    expect((await second()).carry_followed).toBe(1);
    expect([(await line("c2")).total_amount, await bal()]).toEqual([1500, 1830]);
    expect((await load("2026-11-01", "2026-11-30", [{ key: "c3", date: "2026-11-01", kind: "carry", amount: 2150 }])).carry_followed).toBe(1);
    expect(await bal()).toBe(1830);
    // 다시 가져와도 한 번만
    expect((await second()).carry_followed).toBe(0);
    expect(await bal()).toBe(1830);
    await undo(e.edit_id); // 먼저 한 것부터 되돌려도 이월은 그만큼만
    expect([(await line("c2")).total_amount, (await line("c3")).total_amount, await bal()]).toEqual([1600, 1930, 1930]);
    await undo(d.delete_id);
    expect([(await line("c2")).total_amount, (await line("c3")).total_amount, await bal()]).toEqual([1820, 2150, 2150]);
    // 천년경영에서도 고친 이월이면 안 건드린다
    await q("DELETE FROM public.ledger_deletes"); await q("DELETE FROM public.ledger_entries"); await first(); await edit("s1", { total: 1000 });
    expect((await second([{ ...P2[0], amount: 1720 }, P2[1]])).carry_followed).toBe(0);
    expect(await bal()).toBe(2050);
    // 다른 까닭으로 어긋난 이월도 안 건드린다
    expect((await second([{ ...P2[0], amount: 9999 }, P2[1]])).carry_followed).toBe(0);
  });

  it("날짜를 다른 기간으로 고친 줄은 그 기간을 다시 가져와도 남는다", async () => {
    await first(); await second();
    await edit("s2", { date: "2026-09-10" });
    await second();
    expect((await line("s2")).d).toBe("2026-09-10");
    expect(await bal()).toBe(2150);
    await first();
    expect([(await line("s2")).d, await bal()]).toEqual(["2026-09-10", 2150]);
  });

  it("옮긴 줄을 고치고 지워도 차례대로 이어지고, 나중에 한 것부터 되돌린다", async () => {
    await first(); await load("2026-07-01", "2026-08-31", [...P1, { key: "cb", date: "2026-07-01", kind: "carry", amount: 0, c: B, code: "b1" }]);
    const m = await move(["s1", "s2"]);
    expect([await bal(), await bal(B)]).toEqual([500, 1320]);
    const e = await edit("s1", { total: 1000 }, { customer_id: B }), d = await del(["s2"], { customer_id: B });
    expect(await bal(B)).toBe(1000);
    await load("2026-07-01", "2026-08-31", [...P1, { key: "cb", date: "2026-07-01", kind: "carry", amount: 0, c: B, code: "b1" }]);
    expect([await bal(), await bal(B)]).toEqual([500, 1000]);
    // 두 고객의 다음 이월이 천년경영 그대로여도 옮긴 것·고친 것 모두 맞춘다
    expect((await load("2026-09-01", "2026-10-31", [P2[0], { key: "cb2", date: "2026-09-01", kind: "carry", amount: 0, c: B, code: "b1" }])).carry_followed).toBe(2);
    expect([await bal(), await bal(B)]).toEqual([500, 1000]);
    await expect(undoMove(m.move_id)).rejects.toThrow("나중에 한 것부터");
    await undo(d.delete_id); await undo(e.edit_id);
    expect([await bal(), await bal(B)]).toEqual([500, 1320]);
    await undoMove(m.move_id);
    expect([await bal(), await bal(B), (await line("s1")).customer_id]).toEqual([1820, 0, A]);
    // 고친 줄을 옮긴 뒤에는 옮기기부터
    const e2 = await edit("s1", { total: 900 }), m2 = await move(["s1"]);
    await expect(undo(e2.edit_id)).rejects.toThrow("나중에 한 것부터");
    await undoMove(m2.move_id); await undo(e2.edit_id);
    expect(await bal()).toBe(1820);
  });

  it("같은 줄을 두 번 고치면 차례대로 이어지고, 고객을 합쳐도 기록이 따라간다", async () => {
    await first(); await second();
    const e1 = await edit("s1", { total: 1000 }), e2 = await edit("s1", { total: 800 });
    await first(); await second();
    expect([(await line("s1")).total_amount, await bal()]).toEqual([800, 1850]);
    await expect(undo(e1.edit_id)).rejects.toThrow("나중에 한 것부터");
    const d = await del(["s2"]);
    await q("UPDATE public.ledger_entries SET customer_id = $1", [C]);
    await q("INSERT INTO public.customer_merge_log (src_id, dst_id) VALUES ($1, $2)", [A, C]);
    await undo(d.delete_id); await undo(e2.edit_id); await undo(e1.edit_id);
    expect([await bal(C), (await line("s2")).customer_id]).toEqual([2150, C]);
  });

  it("되돌릴 때 그사이 천년경영에서 새로 온 줄은 그대로 둔다", async () => {
    await first(); await second();
    const e = await edit("s1", { total: 1000 });
    await load("2026-07-01", "2026-08-31", [P1[0], { ...P1[1], amount: 1500 }, P1[2], P1[3]]);
    await second([{ ...P2[0], amount: 2220 }, P2[1]]);
    expect(await undo(e.edit_id)).toMatchObject({ restored: 0, skipped: 1 });
    expect([(await line("s1")).total_amount, await bal()]).toEqual([1500, 2550]);
  });

  it("거래 입력: 수량을 고치면 재고도 따라가고, 날짜는 전표째 바뀐다. 되돌리면 재고까지", async () => {
    await q("INSERT INTO public.inventory VALUES ('장흥', 'P-1', '벨트', 10)");
    await one("SELECT public.post_ledger_slip($1) AS r", [JSON.stringify({ customer_id: A, entry_date: "2026-12-07", branch: "장흥", paid: 50, method: "현금",
      lines: [{ name: "벨트", part_code: "P-1", qty: 3, unit_price: 110 }, { name: "공임", qty: 1, unit_price: 200 }] })]);
    const [k1, k2] = (await q<{ k: string }>("SELECT source_key AS k FROM public.ledger_entries WHERE origin_type = 'slip' ORDER BY source_key")).map((x) => x.k), before = await all();
    expect(await bal()).toBe(480);
    const r = await edit(k1, { quantity: 5, date: "2026-12-09" });
    expect([r.after, await bal()]).toEqual([700, 700]);
    expect(await line(k1)).toMatchObject({ total_amount: 550, supply_amount: 500, vat_amount: 50, d: "2026-12-09" });
    expect([(await line(k2)).d, await one("SELECT paid_date::text AS r FROM public.finance_payments")]).toEqual(["2026-12-09", "2026-12-09"]);
    expect(await one("SELECT quantity AS r FROM public.inventory")).toBe(5);
    expect((await q("SELECT adjustment_qty, previous_qty, new_qty, reason FROM public.inventory_adjustments ORDER BY previous_qty DESC"))[1]).toEqual({ adjustment_qty: -2, previous_qty: 7, new_qty: 5, reason: "거래 입력 고침" });
    await expect(edit(k1, { quantity: 1.5 })).rejects.toThrow("정수");
    await expect(edit(k2, { date: "2026-11-30" })).rejects.toThrow("장부 전환일");
    await undo(r.edit_id);
    expect([await all(), await one("SELECT quantity AS r FROM public.inventory")]).toEqual([before, 7]);
    await edit(k2, { name: "출장비", total: 300 });
    expect(await line(k2)).toMatchObject({ item_name: "출장비", total_amount: 300 });
    await expect(undo(r.edit_id)).rejects.toThrow("이미 되살린");
  });

  it("고친 뒤 또 바뀐 CSGM 거래는 되돌리기를 막는다", async () => {
    await one("SELECT public.post_ledger_slip($1) AS r", [JSON.stringify({ customer_id: A, entry_date: "2026-12-07", branch: "장흥", lines: [{ name: "공임", qty: 1, unit_price: 200 }] })]);
    const k = await one<string>("SELECT source_key AS r FROM public.ledger_entries WHERE origin_type = 'slip'");
    const e1 = await edit(k, { total: 300 }), e2 = await edit(k, { total: 400 });
    await expect(undo(e1.edit_id)).rejects.toThrow("또 바뀌어서");
    await undo(e2.edit_id); await undo(e1.edit_id);
    expect(await bal()).toBe(200);
  });

  it("입금: 금액·날짜·방법을 고치고, 받을 돈보다 많거나 문자에서 온 입금이면 막는다", async () => {
    await one("SELECT public.post_ledger_slip($1) AS r", [JSON.stringify({ customer_id: A, entry_date: "2026-12-07", branch: "장흥", lines: [{ name: "공임", qty: 1, unit_price: 1000 }] })]);
    const acc = await one("SELECT public._refresh_customer_account($1, true) AS r", [A]);
    await q("INSERT INTO public.finance_payments (id, finance_id, amount, paid_date, method, is_discount, batch_id) VALUES ($1, $2, 600, '2026-12-09', '현금', false, $4), ($3, $2, 5, '2026-12-09', '할인', true, $4)", [id(16), acc, id(17), id(18)]);
    const pay = `payment:${id(16)}:1`, before = await all();
    expect(await bal()).toBe(395);
    await expect(edit(pay, { paid: 1000 })).rejects.toThrow("받을 돈");
    await expect(edit(pay, { paid: 0 })).rejects.toThrow("지우기");
    const r = await edit(pay, { paid: 900, date: "2026-12-10", method: "계좌이체", pay_note: "아들이 냄" });
    expect(await bal()).toBe(95);
    expect(await q("SELECT amount, paid_date::text AS d, method, notes FROM public.finance_payments ORDER BY amount DESC")).toEqual([{ amount: 900, d: "2026-12-10", method: "계좌이체", notes: "아들이 냄" }, { amount: 5, d: "2026-12-10", method: "할인", notes: null }]);
    await undo(r.edit_id);
    expect([await all(), await bal()]).toEqual([before, 395]);
    await q("INSERT INTO public.bank_deposits (status, deposited_at, allocations) VALUES ('approved', now(), $1)", [JSON.stringify([{ payment_id: id(16), amount: 600 }])]);
    await expect(edit(pay, { paid: 500 })).rejects.toThrow("입금 문자");
  });

  it("직접 입력 미수: 금액·날짜·이름이 원장과 미수에 같이 바뀐다", async () => {
    await q("INSERT INTO public.finance_records (id, record_type, source_type, customer_id, amount, notes, created_at) VALUES ($1, 'receivable', 'manual', $2, 30, '예전 미수', '2026-12-08T03:00:00Z')", [id(14), A]);
    const k = `manual:${id(14)}:1`, before = await all();
    const r = await edit(k, { total: 50, date: "2026-12-10", name: "작년 외상" });
    expect(await line(k)).toMatchObject({ total_amount: 50, d: "2026-12-10", item_name: "작년 외상" });
    expect([await bal(), await one("SELECT amount AS r FROM public.finance_records WHERE id = $1", [id(14)])]).toEqual([50, 50]);
    await undo(r.edit_id);
    expect([await all(), await bal()]).toEqual([before, 30]);
    await expect(edit(k, { total: 0 })).rejects.toThrow("지우기");
  });

  it("부품 판매: 수량·단가·할인·날짜를 고치면 재고와 판매 합계도 따라가고 줄 차례가 그대로다", async () => {
    await q("INSERT INTO public.inventory VALUES ('장흥', 'P-1', '벨트', 10), ('장흥', 'P-2', '볼트', 10)");
    await q("INSERT INTO public.part_sales (id, sale_date, customer_id, discount, subtotal, total_amount) VALUES ($1, '2026-12-06', $2, 10, 500, 490)", [id(12), A]);
    await q("INSERT INTO public.part_sale_items (id, sale_id, branch, part_code, part_name, quantity, unit_price) VALUES ($1, $3, '장흥', 'P-1', '벨트', 2, 100), ($2, $3, '장흥', 'P-2', '볼트', 3, 100)", [id(41), id(42), id(12)]);
    const before = await all(), stock = () => q("SELECT part_code, quantity FROM public.inventory ORDER BY 1");
    expect(await bal()).toBe(490);
    const k = (n: number) => `part_sale:${id(12)}:${n}`;
    const r = await edit(k(1), { quantity: 4, unit_price: 90 });
    expect([await bal(), (await line(k(1))).total_amount, (await line(k(2))).item_name]).toEqual([650, 360, "볼트"]);
    expect([await stock(), (await q("SELECT subtotal, total_amount FROM public.part_sales"))[0]]).toEqual([[{ part_code: "P-1", quantity: 6 }, { part_code: "P-2", quantity: 7 }], { subtotal: 660, total_amount: 650 }]);
    const d = await edit(k(3), { discount: 60, date: "2026-12-08" });
    expect([await bal(), (await line(k(1))).d]).toEqual([600, "2026-12-08"]);
    await expect(edit(k(3), { discount: 9999 })).rejects.toThrow("할인이 합계");
    await undo(d.edit_id); await undo(r.edit_id);
    expect([await all(), await stock()]).toEqual([before, [{ part_code: "P-1", quantity: 8 }, { part_code: "P-2", quantity: 7 }]]);
    expect((await q("SELECT 1 FROM public.deleted_rows")).length).toBe(0); // 휴지통에는 안 들어간다
  });

  it("기계 판매: 판매가·판매일을 고치면 기계도 같이 바뀌고, 반납한 판매·보상 중고는 막는다", async () => {
    await q("INSERT INTO public.machines (id, model_name, serial_number, manufacturer, classification, machine_type, status, entry_date) VALUES ($1, 'YT6145', 'S1', '얀마', '농업용트랙터', '새기계', '재고중', '2026-11-30')", [id(50)]);
    await one("SELECT public.sell_machine($1) AS r", [JSON.stringify({ machine_id: id(50), sale_date: "2026-12-05", sale_price: 5000, buyer: { mode: "existing", customer_id: A }, trade_in: { mode: "new", model_name: "JD6110", manufacturer: "존디어", price: 100 } })]);
    const k = await one<string>("SELECT source_key AS r FROM public.ledger_entries WHERE item_name LIKE '기계 판매%'"), before = await all();
    const r = await edit(k, { total: 4500, date: "2026-12-08" });
    expect([r.after, await bal()]).toEqual([4400, 4400]);
    expect((await q("SELECT sale_price, sale_date::text AS d FROM public.machines WHERE id = $1", [id(50)]))[0]).toEqual({ sale_price: 4500, d: "2026-12-08" });
    await undo(r.edit_id);
    expect(await all()).toEqual(before);
    const t = await one<string>("SELECT source_key AS r FROM public.ledger_entries WHERE item_name LIKE '보상 중고%'");
    await expect(edit(t, { total: 1, paid: 1 })).rejects.toThrow("기계 화면");
    await q("SELECT set_config('app.no_used', 'on', false)");
    await expect(edit(k, { total: 1 })).rejects.toThrow("기계 등록·수정 권한");
    await q("SELECT set_config('app.no_used', '', false)");
    await one("SELECT public.cancel_machine_sale($1) AS r", [JSON.stringify({ machine_id: id(50), return_date: "2026-12-09", refund_amount: 0, reason: "취소", trade_ins: [{ machine_id: await one("SELECT id AS r FROM public.machines WHERE model_name = 'JD6110'"), action: "keep" }] })]);
    await expect(edit(k, { total: 1 })).rejects.toThrow("반납");
  });

  it("막는 것: 권한, 이월·구천년·비교용 줄, 빈 이름, 오늘 뒤 날짜, 바뀐 것 없음, 전환일 뒤로 옮기기", async () => {
    await first(); await put({ key: "late", date: "2026-12-10", kind: "sale", amount: 5 });
    await q("INSERT INTO public.ledger_entries (customer_id, source_key, entry_date, kind, book, total_amount) VALUES ($1, 'old', '2025-05-01', 'sale', 'old-jh', 5)", [A]);
    await expect(edit("c1", { total: 1 })).rejects.toThrow("전기이월");
    await expect(edit("old", { total: 1 })).rejects.toThrow("구천년");
    await expect(edit("late", { total: 1 })).rejects.toThrow("비교용");
    await expect(edit("s1", { name: " " })).rejects.toThrow("품목 이름");
    await expect(edit("s1", { date: "2099-01-01" })).rejects.toThrow("오늘 뒤");
    await expect(edit("s1", { total: 1100 })).rejects.toThrow("바뀐 것이 없어요");
    await expect(edit("s1", { date: "2026-12-05" })).rejects.toThrow("전환일");
    await expect(edit("s1", { date: "2026-06-01" })).rejects.toThrow("부터예요");
    await expect(edit("s1", { quantity: 0 })).rejects.toThrow("지우기");
    await expect(edit("p1", { paid: 0 })).rejects.toThrow("지우기");
    await expect(edit("s1", { total: 1 }, { customer_id: B })).rejects.toThrow("바뀌었어요");
    const r = await edit("s1", { total: 1 });
    await q("SELECT set_config('app.uid', $1, false)", [NOBODY]);
    await expect(edit("s1", { total: 2 })).rejects.toThrow("권한");
    await expect(undo(r.edit_id)).rejects.toThrow("권한"); // 기계 권한만으로는 원장 줄을 되돌리지 못한다
    await expect(q("SELECT public.clear_ledger_period('new', '2026-07-01', '2026-08-31', '{a1}')")).rejects.toThrow("관리자");
    expect(await one("SELECT has_table_privilege('authenticated', 'public.ledger_line_fixes', 'SELECT') AS r")).toBe(false);
    expect(await one("SELECT has_column_privilege('authenticated', 'public.ledger_deletes', 'action', 'SELECT') AS r")).toBe(true);
    for (const f of ["_ledger_edit(jsonb)", "_ledger_app_set(text, jsonb, jsonb)", "_ledger_app_snap(text)", "_ledger_carry_follow()", "_ledger_carry_adjust(uuid, text, jsonb, text)", "_ledger_delete(jsonb)"]) {
      expect(await one("SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS r", [`public.${f}`])).toBe(false);
    }
  });
});
