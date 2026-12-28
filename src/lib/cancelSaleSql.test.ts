/** 0137 판매 잘못 눌렀을 때 한 번에 취소 SQL을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { A, BOSS, fn, hasPglite, id, openTradeDb, type Q } from "@/test/ledgerSql";

const RICE = id(60);
type Cancel = { dry?: boolean; delete_id?: string; line_count: number; restored: Record<string, unknown>; sale: { date: string; price: number }; machines: { act: string; status: string }[] };

describe.skipIf(!hasPglite)("판매 취소(잘못 눌렀을 때) SQL (임시 Postgres)", () => {
  let q: Q;
  const one = async <T,>(sql: string, p?: unknown[]) => (await q<{ r: T }>(sql, p))[0].r;
  const cancel = (p: Record<string, unknown> = {}) => one<Cancel>("SELECT public.cancel_sale_mistake($1) AS r", [JSON.stringify({ machine_id: RICE, ...p })]);
  const sell = (p: Record<string, unknown> = {}) => one("SELECT public.sell_machine($1) AS r", [JSON.stringify({ machine_id: RICE, sale_date: "2026-12-28", sale_price: 1, buyer: { mode: "unknown" }, ...p })]);
  const takeBack = () => one("SELECT public.trade_in_machine($1) AS r", [JSON.stringify({ machine_id: RICE, date: "2026-12-28" })]);
  const machine = () => one<Record<string, unknown>>("SELECT jsonb_build_object('status', status, 'customer', customer_id, 'price', sale_price, 'entry', entry_date, 'cost', purchase_price, 'loc', storage_location, 'notes', notes) AS r FROM public.machines WHERE id = $1", [RICE]);
  const START = { status: "재고중", customer: null, price: null, entry: "2026-03-10", cost: 17000, loc: "강진 얀마", notes: "키 두 개" };

  beforeAll(async () => {
    const db = await openTradeDb();
    q = db.q;
    await db.exec(`CREATE TABLE public.audit_log (id bigserial PRIMARY KEY, table_name text NOT NULL, row_id text, action text NOT NULL, changed jsonb, user_id uuid, at timestamptz NOT NULL DEFAULT now());
      SET check_function_bodies = off; ${fn("0040_audit_log", "audit_row")}
      CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.machines FOR EACH ROW EXECUTE FUNCTION public.audit_row();`);
    await db.exec(readFileSync("drizzle/migrations/0137_cancel_sale_mistake.sql", "utf8"));
  });
  beforeEach(async () => {
    await q("SELECT set_config('app.uid', $1, false), set_config('app.no_used', '', false)", [BOSS]);
    for (const t of ["ledger_deletes", "machine_sale_costs", "machine_sales_history", "used_listings", "machines", "ledger_entries", "finance_records", "customers", "deleted_rows", "audit_log"]) await q(`DELETE FROM public.${t}`);
    await q("INSERT INTO public.customers (id, name, phone) VALUES ($1, '고객가', '1')", [A]);
    await q(`INSERT INTO public.machines (id, model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, storage_location, notes)
      VALUES ($1, 'YR8D', 'S9', '얀마', '이앙기', '중고기계', '재고중', '2026-03-10', 17000, '강진 얀마', '키 두 개')`, [RICE]);
  });

  it("1원에 팔고 바로 다시 들인 기계: 두 기록을 지우고 입고일·매입가·보관 위치·특이사항이 그대로 돌아온다", async () => {
    await sell(); await takeBack();
    expect(await machine()).toMatchObject({ status: "재고중", entry: "2026-12-28", cost: null, loc: null });
    const before = await machine();
    const dry = await cancel({ dry: true });
    expect(dry).toMatchObject({ dry: true, line_count: 2, sale: { price: 1 }, restored: { storage_location: "강진 얀마", purchase_price: 17000 } });
    expect(await machine()).toEqual(before);
    const r = await cancel({ note: "잘못 누름" });
    expect(await machine()).toEqual(START);
    expect((await q("SELECT 1 FROM public.machine_sales_history")).length).toBe(0);
    await one("SELECT public.undo_ledger_delete($1) AS r", [r.delete_id]);
    expect(await machine()).toMatchObject({ status: "재고중", entry: "2026-12-28", cost: null });
    expect((await q("SELECT 1 FROM public.machine_sales_history")).length).toBe(2);
  });

  it("팔린 상태에서 취소하면 재고로 돌아오고, 손님 판매도 원장에서 빠진다. 되살리면 다시 팔린 상태", async () => {
    await sell({ sale_price: 5000, buyer: { mode: "existing", customer_id: A }, costs: { purchase_cost: 17000 } });
    expect((await cancel({ dry: true })).restored).toMatchObject({ storage_location: "강진 얀마" });
    const r = await cancel();
    expect(r.machines).toMatchObject([{ act: "stock", status: "재고중" }]);
    expect(await machine()).toEqual(START);
    expect((await q("SELECT 1 FROM public.ledger_entries WHERE book = 'app' AND customer_id = $1", [A])).length).toBe(0);
    expect(await q("SELECT history_id, purchase_cost FROM public.machine_sale_costs")).toEqual([{ history_id: null, purchase_cost: 17000 }]);
    await one("SELECT public.undo_ledger_delete($1) AS r", [r.delete_id]);
    expect(await machine()).toMatchObject({ status: "판매완료", customer: A, price: 5000, loc: null });
  });

  it("판매 뒤에 고친 칸은 건드리지 않고, 다른 거래가 더 있거나 권한·기록이 없으면 막는다", async () => {
    await expect(cancel()).rejects.toThrow("판매 처리한 기록이 없어요");
    await sell(); await takeBack();
    await q("UPDATE public.machines SET storage_location = '장흥 얀마', purchase_price = 9000, notes = '새로 적음' WHERE id = $1", [RICE]);
    expect((await cancel()).restored).toEqual({});
    expect(await machine()).toMatchObject({ loc: "장흥 얀마", cost: 9000, notes: "새로 적음", entry: "2026-03-10" });
    await sell();
    await q("INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, created_at) VALUES ($1, 'trade_in', '2026-12-30', now() + interval '1 day')", [RICE]);
    await expect(cancel()).rejects.toThrow("다른 거래가 더 있어요");
    await q("SELECT set_config('app.no_used', 'on', false)");
    await expect(cancel()).rejects.toThrow("권한이 있어야");
  });
});
