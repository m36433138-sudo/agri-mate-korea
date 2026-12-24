/** 0131 중고 인수 ↔ 새 기계 판매 잇기 SQL을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { A, B, BOSS, hasPglite, id, openTradeDb, type Q } from "@/test/ledgerSql";

const [NEW, OLD, USED, PAST] = [id(50), id(51), id(52), id(53)];

describe.skipIf(!hasPglite)("보상 중고 잇기 SQL (임시 Postgres)", () => {
  let q: Q;
  const one = async <T,>(sql: string, p?: unknown[]) => (await q<{ r: T }>(sql, p))[0].r;
  const rpc = <T,>(fn: string, p: Record<string, unknown>) => one<T>(`SELECT public.${fn}($1) AS r`, [JSON.stringify(p)]);
  const takeIn = (p: Record<string, unknown> = {}) => rpc<string>("trade_in_machine", { machine_id: OLD, date: "2026-12-05", price: 700, ...p });
  const sell = (p: Record<string, unknown> = {}) => rpc<{ sale_history_id: string; trade_in_machine_id: string | null }>("sell_machine",
    { machine_id: NEW, sale_date: "2026-12-20", sale_price: 5000, buyer: { mode: "existing", customer_id: A }, ...p });
  type Link = { trade_in_id: string; before: number; after: number; ledger_date: string | null; dry?: boolean };
  const link = (p: Record<string, unknown>) => rpc<Link>("link_trade_in", p);
  type Opt = { sales: { sale_id: string | null; machine_id: string; model: string; price: number; trade_ins: { model: string }[] }[]; trade_ins: { trade_in_id: string | null; machine_id: string; model: string; price: number | null }[] };
  const options = (c = A) => one<Opt>("SELECT public.trade_link_options($1) AS r", [c]);
  const bal = async (c = A) => Number(await one("SELECT public._ledger_balance($1) AS r", [c]));
  const lines = () => q<{ d: string; kind: string; paid: number; total: number }>("SELECT entry_date::text AS d, kind, paid_amount AS paid, total_amount AS total FROM public.ledger_entries WHERE origin_type = 'machine' ORDER BY kind DESC, entry_date");
  const machine = (m: string) => one<Record<string, unknown>>("SELECT jsonb_build_object('status', status, 'type', machine_type, 'customer', customer_id, 'cost', purchase_price, 'entry', entry_date) AS r FROM public.machines WHERE id = $1", [m]);
  const row = (h: string) => one<Record<string, unknown>>("SELECT jsonb_build_object('related', related_machine_id, 'sale', sale_history_id, 'price', price, 'date', event_date, 'from', from_customer_id) AS r FROM public.machine_sales_history WHERE id = $1", [h]);
  const setSwitch = (d: string) => q("UPDATE public.ledger_settings SET switch_date = $1 WHERE id = 1", [d]);

  beforeAll(async () => { ({ q } = await openTradeDb()); });
  beforeEach(async () => {
    await q("SELECT set_config('app.uid', $1, false), set_config('app.no_used', '', false)", [BOSS]);
    for (const t of ["ledger_deletes", "ledger_moves", "finance_payments", "machine_sale_costs", "machine_sales_history", "used_listings", "machines", "ledger_entries", "finance_records", "customers", "deleted_rows"]) await q(`DELETE FROM public.${t}`);
    await setSwitch("2026-12-01");
    await q("INSERT INTO public.customers (id, name, phone) VALUES ($1, '고객가', '010-1111-2222'), ($2, '법인나', '2')", [A, B]);
    await q(`INSERT INTO public.machines (id, model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, customer_id, sale_date, sale_price, created_at) VALUES
      ($1, 'YR08G-F', 'N1', '얀마', '이앙기', '새기계', '재고중', '2026-11-30', NULL, NULL, NULL, NULL, '2026-11-30'),
      ($2, 'YR8D', 'N2', '얀마', '이앙기', '새기계', '판매완료', '2020-04-01', 900, $5, '2020-05-01', 1200, '2020-04-01'),
      ($3, 'VP60', 'N3', '얀마', '이앙기', '중고기계', '재고중', '2026-12-10', 300, NULL, NULL, NULL, '2026-12-10'),
      ($4, 'YT6145', 'N4', '얀마', '농업용트랙터', '새기계', '판매완료', '2026-03-01', 3000, $5, '2026-04-01', 4000, '2026-03-01')`, [NEW, OLD, USED, PAST, A]);
  });

  it("먼저 받아 둔 중고를 판매 처리에서 골라 잇는다: 대물은 판매한 날 빠지고, 받은 날·입고일은 그대로다", async () => {
    const t = await takeIn({ price: null });
    expect(await bal()).toBe(0);
    expect((await options()).trade_ins).toMatchObject([{ trade_in_id: t, machine_id: OLD, model: "YR8D", price: null }]);
    const s = await sell({ trade_in: { mode: "taken", trade_in_id: t, price: 800 } });
    expect(s.trade_in_machine_id).toBe(OLD);
    expect(await row(t)).toEqual({ related: NEW, sale: s.sale_history_id, price: 800, date: "2026-12-05", from: A });
    expect(await machine(OLD)).toMatchObject({ status: "재고중", type: "중고기계", customer: null, cost: 800, entry: "2026-12-05" });
    expect(await lines()).toEqual([{ d: "2026-12-20", kind: "sale", paid: 0, total: 5000 }, { d: "2026-12-20", kind: "payment", paid: 800, total: 0 }]);
    expect(await bal()).toBe(4200);
    expect((await options()).trade_ins).toEqual([]);
    expect((await options()).sales.find((x) => x.sale_id === s.sale_history_id)).toMatchObject({ trade_ins: [{ model: "YR8D" }] });
  });

  it("받은 날이 장부 전환일 전이어도 판매가 뒤면 대물이 빠지고, 전환일을 다시 만들어도 그대로다", async () => {
    const t = await takeIn({ date: "2026-06-01" });
    await sell({ trade_in: { mode: "taken", trade_in_id: t, price: 700 } });
    expect(await bal()).toBe(4300);
    await one("SELECT public._ledger_rebuild() AS r");
    expect(await bal()).toBe(4300);
    // 판매도 전환일 전이 되면 둘 다 원장에서 빠진다 (그때 장부는 천년경영)
    await setSwitch("2026-12-24");
    await one("SELECT public._ledger_rebuild() AS r");
    expect(await lines()).toEqual([]);
  });

  it("이미 판 기계에 중고 인수를 바로 잇거나, 저장한 뒤에 잇고 값 고치고 뗀다. 미리보기는 아무것도 안 바꾼다", async () => {
    const s = await sell();
    const t = await takeIn({ sale_id: s.sale_history_id, date: "2026-12-22" });
    expect(await bal()).toBe(4300);
    expect((await lines())[1]).toMatchObject({ d: "2026-12-22", paid: 700 }); // 판 뒤에 받았으면 받은 날
    const off = await link({ trade_in_id: t, unlink: true });
    expect(off).toMatchObject({ before: 4300, after: 5000, ledger_date: null });
    expect(await row(t)).toMatchObject({ related: null, sale: null, price: 700 });
    const dry = await link({ trade_in_id: t, sale_id: s.sale_history_id, price: 900, dry: true });
    expect(dry).toMatchObject({ dry: true, before: 5000, after: 4100, ledger_date: "2026-12-22" });
    expect(await bal()).toBe(5000);
    await link({ trade_in_id: t, sale_id: s.sale_history_id, price: 900 });
    await link({ trade_in_id: t, sale_id: s.sale_history_id, price: 1000 });
    expect(await bal()).toBe(4000);
    expect(await machine(OLD)).toMatchObject({ cost: 1000 });
    await q("UPDATE public.machines SET purchase_price = 555 WHERE id = $1", [OLD]); // 따로 고쳐 둔 매입가는 그대로
    await link({ trade_in_id: t, sale_id: s.sale_history_id, price: 1100 });
    expect(await machine(OLD)).toMatchObject({ cost: 555 });
  });

  it("중고 입고로 넣은 재고도 전 주인이 같으면 잇는다. 판매 기록이 없는 예전 판매에도 잇는다", async () => {
    await q("UPDATE public.used_listings SET prev_owner_name = '고객 가', prev_owner_phone = '01011112222' WHERE machine_id = $1", [USED]);
    const o = await options();
    expect(o.trade_ins).toMatchObject([{ trade_in_id: null, machine_id: USED, price: 300 }]);
    expect(o.sales).toMatchObject([{ sale_id: null, machine_id: PAST, price: 4000 }]);
    const r = await link({ machine_id: USED, sale_machine_id: PAST, price: 350 });
    // 판매는 전환일 전(천년경영 장부)이지만 중고는 전환일 뒤에 받았으니 그날 대물로 빠진다
    expect(r).toMatchObject({ before: 0, after: -350, ledger_date: "2026-12-10" });
    expect(await row(r.trade_in_id)).toMatchObject({ related: PAST, price: 350, date: "2026-12-10", from: A });
    expect(await machine(USED)).toMatchObject({ status: "재고중", cost: 350 });
    expect(await one("SELECT prev_owner_customer_id AS r FROM public.used_listings WHERE machine_id = $1", [USED])).toBe(A);
    await expect(link({ machine_id: USED, sale_machine_id: PAST, price: 1 })).rejects.toThrow("이을 판매를 찾지 못했어요"); // 이제 기록이 있어 id로만
  });

  it("손님이 다르거나, 반납된 판매거나, 값이 없으면 막는다", async () => {
    const t = await takeIn({ price: null });
    const other = await sell({ buyer: { mode: "existing", customer_id: B } });
    await expect(link({ trade_in_id: t, sale_id: other.sale_history_id, price: 1 })).rejects.toThrow("손님이 달라요: 중고는 고객가님에게서 받았고, 판매는 법인나님이에요");
    await rpc("cancel_machine_sale", { machine_id: NEW, return_date: "2026-12-21", refund_amount: 0, reason: "잘못" });
    await expect(link({ trade_in_id: t, sale_id: other.sale_history_id, price: 1 })).rejects.toThrow("판매 취소(반납)된");
    const s = await sell();
    await expect(link({ trade_in_id: t, sale_id: s.sale_history_id })).rejects.toThrow("보상가");
    await expect(link({ trade_in_id: t, sale_id: s.sale_history_id, price: -1 })).rejects.toThrow("0원 이상");
    await q("SELECT set_config('app.no_used', 'on', false)");
    await expect(link({ trade_in_id: t, sale_id: s.sale_history_id, price: 1 })).rejects.toThrow("권한");
    expect(await options()).toEqual({ sales: [], trade_ins: [] });
  });

  it("잘못 넣은 판매를 지우면 중고는 재고에 그대로 두고 잇기만 풀리고, 되살리면 다시 이어진다", async () => {
    const t = await takeIn();
    const s = await sell({ trade_in: { mode: "taken", trade_in_id: t, price: 700 } });
    const d = await rpc<{ delete_id: string; before: number; after: number; machines: { model: string; act: string }[]; together: unknown[] }>("delete_machine_trade", { history_id: s.sale_history_id });
    expect(d).toMatchObject({ before: 4300, after: 0, together: [] });
    expect(d.machines.map((m) => `${m.model} ${m.act}`)).toEqual(["YR08G-F stock", "YR8D unlink"]);
    expect(await row(t)).toMatchObject({ related: null, sale: null, price: 700 });
    expect(await machine(OLD)).toMatchObject({ status: "재고중", type: "중고기계" });
    expect((await options()).trade_ins).toMatchObject([{ trade_in_id: t }]);
    await one("SELECT public.undo_ledger_delete($1) AS r", [d.delete_id]);
    expect(await row(t)).toMatchObject({ related: NEW, sale: s.sale_history_id });
    expect(await bal()).toBe(4300);
    expect(await one("SELECT prev_state ? 'unlinked_sale' AS r FROM public.machine_sales_history WHERE id = $1", [t])).toBe(false);
  });

  it("판매를 다른 손님으로 옮기면 이어 둔 중고도 같이 가고, 판매일을 고치면 대물 날짜가 따라간다", async () => {
    const t = await takeIn();
    const s = await sell({ trade_in: { mode: "taken", trade_in_id: t, price: 700 } });
    await rpc("move_machine_trade", { history_id: s.sale_history_id, to_customer: B });
    expect(await row(t)).toMatchObject({ from: B, related: NEW });
    expect([await bal(A), await bal(B)]).toEqual([0, 4300]);
    await one("SELECT public.set_machine_sale_date($1, $2) AS r", [s.sale_history_id, "2026-12-15"]);
    expect((await lines()).map((l) => l.d)).toEqual(["2026-12-15", "2026-12-15"]);
    expect(await row(t)).toMatchObject({ date: "2026-12-05" });
  });

  it("판매 취소(반납) 때 이어 둔 중고를 돌려주면 그 손님 기계로 돌아가고, 두 번째 판매 취소에는 안 끼어든다", async () => {
    const t = await takeIn();
    await sell({ trade_in: { mode: "taken", trade_in_id: t, price: 700 } });
    const cancel = (p: Record<string, unknown>) => rpc<{ trade_ins_back: string[]; trade_ins_kept: string[] }>("cancel_machine_sale", { machine_id: NEW, return_date: "2026-12-22", refund_amount: 0, reason: "마음 바뀜", ...p });
    await expect(cancel({})).rejects.toThrow("보상 중고 YR8D을(를) 돌려줄지");
    const r = await cancel({ trade_ins: [{ machine_id: OLD, action: "keep" }] });
    expect(r).toMatchObject({ trade_ins_kept: [OLD], trade_ins_back: [] });
    await sell({ sale_date: "2026-12-22" });
    expect(await cancel({})).toMatchObject({ trade_ins_kept: [], trade_ins_back: [] });
  });

  it("돌려주기: 받기 전 손님 기계로 돌아가고 원장도 맞는다", async () => {
    const t = await takeIn();
    await sell({ trade_in: { mode: "taken", trade_in_id: t, price: 700 } });
    await rpc("cancel_machine_sale", { machine_id: NEW, return_date: "2026-12-22", refund_amount: 0, reason: "마음 바뀜", trade_ins: [{ machine_id: OLD, action: "back" }] });
    expect(await machine(OLD)).toMatchObject({ status: "판매완료", type: "새기계", customer: A, cost: 900 });
    expect(await bal()).toBe(0);
    await expect(link({ trade_in_id: t, unlink: true })).rejects.toThrow("돌려준 중고");
  });
});
