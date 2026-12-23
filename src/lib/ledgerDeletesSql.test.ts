/** 0126 기계 판매 옮기기·잘못 넣은 거래 지우기 SQL을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { A, B, BOSS, C, fn, hasPglite, id, NOBODY, openLedgerDb, type Q } from "@/test/ledgerSql";

/** 기계 판매에 필요한 표 (운영과 같은 칸 가운데 함수들이 쓰는 것만) */
const TABLES = `
CREATE TYPE public.app_role AS ENUM ('admin', 'employee');
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${BOSS}' $$;
CREATE FUNCTION public.has_permission(u uuid, p text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${BOSS}' $$;
CREATE FUNCTION public.can_manage_used() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.no_used', true), '') <> 'on' $$;
CREATE FUNCTION public._trash_block_reason(p bigint) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
CREATE SCHEMA storage; CREATE TABLE storage.objects (bucket_id text, name text);
ALTER TABLE public.customers ADD phone text, ADD address text;
ALTER TABLE public.machines ADD serial_number text UNIQUE, ADD manufacturer text, ADD classification text, ADD machine_type text, ADD status text, ADD entry_date date, ADD purchase_price int,
  ADD sale_price int, ADD sale_date date, ADD notes text, ADD storage_location text, ADD kind text, ADD mounted_on uuid REFERENCES public.machines(id) ON DELETE SET NULL,
  ADD created_at timestamptz DEFAULT now(), ALTER id SET DEFAULT gen_random_uuid();
CREATE TABLE public.used_listings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), machine_id uuid NOT NULL UNIQUE REFERENCES public.machines(id) ON DELETE CASCADE, public_id text DEFAULT 'p',
  status text NOT NULL DEFAULT 'preparing', publish_market boolean NOT NULL DEFAULT false, asking_price bigint, listed_at timestamptz, sold_at timestamptz, fuel_card_status text NOT NULL DEFAULT 'pending',
  prev_owner_customer_id uuid, prev_owner_name text, prev_owner_phone text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid);
CREATE TABLE public.machine_sales_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), machine_id uuid NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE, event_type text NOT NULL, event_date date NOT NULL,
  from_customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL, to_customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL, price int, notes text,
  created_at timestamptz NOT NULL DEFAULT now(), deduction int, related_machine_id uuid, prev_state jsonb);
CREATE TABLE public.machine_sale_costs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), history_id uuid UNIQUE REFERENCES public.machine_sales_history(id) ON DELETE CASCADE, machine_id uuid NOT NULL,
  purchase_cost bigint, parts_cost bigint NOT NULL DEFAULT 0, labor_cost bigint NOT NULL DEFAULT 0, transport_cost bigint NOT NULL DEFAULT 0, other_cost bigint NOT NULL DEFAULT 0, memo text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), updated_by uuid);
CREATE UNIQUE INDEX ON public.machine_sale_costs (machine_id) WHERE history_id IS NULL;
CREATE TABLE public.deleted_rows (id bigserial PRIMARY KEY, tx bigint NOT NULL DEFAULT txid_current(), table_name text NOT NULL, row_id text, data jsonb NOT NULL, deleted_by uuid DEFAULT auth.uid(),
  deleted_at timestamptz NOT NULL DEFAULT now(), legacy boolean NOT NULL DEFAULT false, restored_at timestamptz, restored_by uuid);
CREATE TABLE public.inventory (branch text, part_code text, part_name text, quantity int, PRIMARY KEY (branch, part_code));
CREATE TABLE public.inventory_adjustments (branch text, part_code text, part_name text, previous_qty int, new_qty int, adjustment_qty int, reason text, adjusted_by text);
ALTER TABLE public.finance_records ADD source_id uuid;
ALTER TABLE public.finance_payments ADD created_by uuid;
`;
const TRIGGERS = `
CREATE TRIGGER m1 BEFORE INSERT OR UPDATE ON public.machines FOR EACH ROW EXECUTE FUNCTION public.machines_kind_mount();
CREATE TRIGGER m2 AFTER UPDATE OF kind, customer_id, status ON public.machines FOR EACH ROW EXECUTE FUNCTION public.machines_units_follow();
CREATE TRIGGER m3 AFTER INSERT OR UPDATE OF status, machine_type, customer_id ON public.machines FOR EACH ROW EXECUTE FUNCTION public.machines_used_listing();
CREATE TRIGGER m4 BEFORE INSERT OR UPDATE OF status, storage_location ON public.machines FOR EACH ROW EXECUTE FUNCTION public.machines_storage_location_clear();
CREATE TRIGGER u1 BEFORE INSERT OR UPDATE ON public.used_listings FOR EACH ROW EXECUTE FUNCTION public.used_listings_stamp();
CREATE TRIGGER f1 AFTER INSERT ON public.finance_records FOR EACH ROW EXECUTE FUNCTION public.finance_records_into_account_trg();
CREATE TRIGGER f2 AFTER DELETE ON public.finance_records FOR EACH ROW WHEN (OLD.source_type IS DISTINCT FROM 'ledger') EXECUTE FUNCTION public.finance_records_manual_sync_trg();
CREATE TRIGGER h1 AFTER INSERT OR UPDATE OR DELETE ON public.machine_sales_history FOR EACH ROW EXECUTE FUNCTION public.machine_history_ledger_trg();
CREATE TRIGGER h2 AFTER INSERT ON public.machine_sales_history FOR EACH ROW WHEN (NEW.event_type = 'return') EXECUTE FUNCTION public.machine_sale_costs_on_return();
${["repairs", "part_sales", "finance_payments", "finance_records", "machines", "used_listings", "machine_sales_history", "machine_sale_costs"]
    .map((t) => `CREATE TRIGGER trg_trash_capture AFTER DELETE ON public.${t} FOR EACH ROW EXECUTE FUNCTION public.trash_capture();`).join("\n")}
`;
const [TRACTOR, UNIT, OLD, USED] = [id(50), id(51), id(52), id(53)];

describe.skipIf(!hasPglite)("거래 지우기 · 기계 판매 옮기기 SQL (임시 Postgres)", () => {
  let q: Q;
  type Del = { delete_id: string; line_count: number; before: number; after: number; together: { label: string; amount: number }[]; machines: { model: string; status: string; act: string }[] };
  const one = async <T,>(sql: string, p?: unknown[]) => (await q<{ r: T }>(sql, p))[0].r;
  const del = (keys: string[], p: Record<string, unknown> = {}) => one<Del>("SELECT public.delete_ledger_lines($1) AS r", [JSON.stringify({ customer_id: A, keys, ...p })]);
  const undo = (d: string) => one("SELECT public.undo_ledger_delete($1) AS r", [d]);
  const sell = (p: Record<string, unknown>) => one<{ sale_history_id: string; trade_in_machine_id: string }>("SELECT public.sell_machine($1) AS r",
    [JSON.stringify({ machine_id: TRACTOR, sale_date: "2026-12-23", buyer: { mode: "existing", customer_id: A }, ...p })]);
  const cancel = (p: Record<string, unknown> = {}) => one("SELECT public.cancel_machine_sale($1) AS r", [JSON.stringify({ machine_id: TRACTOR, return_date: "2026-12-23", refund_amount: 0, reason: "잘못", ...p })]);
  const bal = async (c: string) => Number(await one("SELECT public._ledger_balance($1) AS r", [c]));
  const keys = async (like: string, c = A) => (await q<{ k: string }>("SELECT source_key AS k FROM public.ledger_entries WHERE customer_id = $1 AND item_name LIKE $2 ORDER BY recorded_at, source_key", [c, like])).map((r) => r.k);
  /** 되살린 뒤 비교할 모든 것 */
  const snap = async () => ({
    ledger: await q("SELECT customer_id, for_customer_id, entry_date::text, kind, item_name, total_amount, paid_amount, origin_type, origin_id FROM public.ledger_entries ORDER BY origin_id, source_key"),
    machines: await q("SELECT id, customer_id, status, machine_type, sale_price, sale_date::text, entry_date::text, purchase_price, notes, mounted_on, storage_location FROM public.machines ORDER BY id"),
    listings: await q("SELECT machine_id, status, fuel_card_status, prev_owner_customer_id, prev_owner_name FROM public.used_listings ORDER BY machine_id"),
    history: await q("SELECT id, event_type, price, from_customer_id, to_customer_id FROM public.machine_sales_history ORDER BY id"),
    costs: await q("SELECT id, history_id, purchase_cost FROM public.machine_sale_costs ORDER BY id"),
    stock: await q("SELECT * FROM public.inventory ORDER BY 1, 2"),
    money: await q("SELECT id, amount FROM public.finance_payments ORDER BY id"),
  });
  const machine = (m: string) => one<Record<string, unknown>>("SELECT jsonb_build_object('status', status, 'type', machine_type, 'customer', customer_id, 'price', sale_price, 'entry', entry_date, 'cost', purchase_price, 'on', mounted_on) AS r FROM public.machines WHERE id = $1", [m]);

  beforeAll(async () => {
    const db = await openLedgerDb();
    q = db.q;
    await db.exec(TABLES);
    for (const [f, names] of Object.entries({
      "0099_machine_kind_mount_merge": ["machine_kind_for", "machines_kind_mount", "machines_units_follow", "used_listings_stamp", "sell_machine", "cancel_machine_sale"],
      "0064_used_prev_owner": ["machines_used_listing"], "0083_stock_machine_board_location": ["machines_storage_location_clear"], "0077_machine_cost_sheet": ["machine_sale_costs_on_return"],
      "0097_audit_urgent_fixes": ["trade_in_machine"], "0067_ledger_book": ["ledger_post_history", "machine_history_ledger_trg", "delete_ledger_slip", "delete_customer_payment"],
      "0071_customer_family": ["post_ledger_slip", "finance_records_into_account_trg"], "0075_manual_receivable_delete": ["delete_manual_receivable"], "0086_mount_stock_attachment": ["trash_capture"],
      "0116_loans": ["_trash_priority"], "0080_trash_restore": ["restore_deleted"],
    })) for (const n of names) await db.exec(`SET check_function_bodies = off; ${fn(f, n)}`);
    await db.exec(TRIGGERS);
    await db.exec(readFileSync("drizzle/migrations/0126_ledger_deletes.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0127_machine_trade_fix.sql", "utf8"));
  });
  beforeEach(async () => {
    await q("SELECT set_config('app.uid', $1, false), set_config('app.no_used', '', false)", [BOSS]);
    for (const t of ["ledger_deletes", "ledger_moves", "finance_payments", "repairs", "part_sales", "part_sale_items", "machine_sale_costs", "machine_sales_history", "used_listings", "machines", "bank_deposits", "ledger_entries",
      "finance_records", "customer_merge_log", "customers", "deleted_rows", "inventory", "inventory_adjustments"]) await q(`DELETE FROM public.${t}`);
    await q("INSERT INTO public.customers (id, name, phone) VALUES ($1, '고객가', '1'), ($2, '법인나', '2'), ($3, '고객다', '3')", [A, B, C]);
    await q(`INSERT INTO public.machines (id, model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, customer_id, storage_location) VALUES
      ($1, 'YT6145', 'S1', '얀마', '농업용트랙터', '새기계', '재고중', '2026-11-30', NULL, NULL, '강진 축사'), ($2, 'FT08', 'S2', '얀마', '측조시비기', '새기계', '재고중', '2026-11-30', 100, NULL, NULL),
      ($3, 'YT357', 'S3', '얀마', '농업용트랙터', '새기계', '판매완료', '2015-04-13', 900, $5, NULL), ($4, 'YR8D', 'S4', '얀마', '이앙기', '중고기계', '재고중', '2026-10-01', 500, NULL, NULL)`, [TRACTOR, UNIT, OLD, USED, A]);
  });

  it("잘못 넣은 판매를 지우면 기계는 재고로, 원가는 재고 원가로 돌아가고, 되살리면 그대로다", async () => {
    await sell({ sale_price: 5000, costs: { purchase_cost: 3000 } });
    const before = await snap(), k = await keys("기계 판매%");
    expect(await bal(A)).toBe(5000);
    const dry = await del(k, { dry: true });
    expect(dry).toMatchObject({ dry: true, before: 5000, after: 0, line_count: 1, together: [], machines: [{ model: "YT6145", status: "재고중", act: "stock" }] });
    expect(await snap()).toEqual(before); // 미리보기는 아무것도 안 바꾼다
    const r = await del(k, { note: "두 번 넣음" });
    expect(await bal(A)).toBe(0);
    expect(await machine(TRACTOR)).toMatchObject({ status: "재고중", type: "새기계", customer: null, price: null, entry: "2026-11-30", cost: 3000 });
    expect((await q("SELECT history_id, purchase_cost FROM public.machine_sale_costs"))).toEqual([{ history_id: null, purchase_cost: 3000 }]);
    expect((await q("SELECT 1 FROM public.machine_sales_history")).length).toBe(0);
    expect((await q("SELECT line_count, note, tx FROM public.ledger_deletes"))[0]).toEqual({ line_count: 1, note: "두 번 넣음", tx: null }); // 휴지통에는 안 들어간다
    await undo(r.delete_id);
    expect(await snap()).toEqual(before);
    await expect(undo(r.delete_id)).rejects.toThrow("이미 되살린");
    await expect(del(["없는 줄"])).rejects.toThrow("바뀌었어요");
  });

  it("판매 → 중고 인수 → 다시 판매 → 반납(환불 잘못)으로 꼬인 기계도 고른 판매마다 딸린 기록까지 지운다", async () => {
    await sell({ sale_price: 160_000 });
    await one("SELECT public.trade_in_machine($1) AS r", [JSON.stringify({ machine_id: TRACTOR, date: "2026-12-23", price: 40_000, notes: "다른 기계" })]);
    await q("UPDATE public.machines SET machine_type = '새기계', purchase_price = NULL WHERE id = $1", [TRACTOR]);
    await sell({ sale_price: 30_000 });
    await cancel({ refund_amount: 30_000 });
    expect(await bal(A)).toBe(190_000);
    const before = await snap();
    const [first, second] = await keys("기계 판매%");
    // 취소한 판매만: 반납과 환불 지급이 같이 지워진다
    const r2 = await del([second]);
    expect(r2.together.map((t) => t.label)).toEqual(["매출 취소(반납) · 얀마 YT6145"]);
    expect([r2.after, r2.line_count, r2.machines[0].act]).toEqual([160_000, 2, "kept"]);
    // 첫 판매: 같은 날 잘못 누른 중고 인수도 지우고, 바뀐 입고일을 되돌린다
    const r1 = await del([first]);
    expect(r1.together.map((t) => t.label)).toEqual(["중고 인수 · YT6145 40,000원"]);
    expect(await bal(A)).toBe(0);
    expect(await machine(TRACTOR)).toMatchObject({ status: "재고중", type: "새기계", entry: "2026-11-30", cost: null });
    expect(await q("SELECT 1 FROM public.used_listings WHERE machine_id = $1", [TRACTOR])).toEqual([]);
    await undo(r1.delete_id); await undo(r2.delete_id);
    expect(await snap()).toEqual(before);
    // 한 번에 골라도 같다
    const all = await del([first, second], {});
    expect([all.after, all.line_count]).toEqual([0, 4]);
    await undo(all.delete_id);
    expect(await snap()).toEqual(before);
  });

  it("작업기와 보상 중고가 딸린 판매: 작업기는 다시 달린 재고로, 보상 중고는 받기 전 손님 기계로", async () => {
    await q("UPDATE public.machines SET mounted_on = $1 WHERE id = $2", [TRACTOR, UNIT]);
    await sell({ sale_price: 5000, attachments: [{ machine_id: UNIT, action: "sell", price: 700 }], trade_in: { mode: "existing", machine_id: OLD, price: 1200 } });
    expect(await bal(A)).toBe(5000 + 700 - 1200);
    const before = await snap();
    const [k] = await keys("기계 판매 · 얀마 YT6145");
    const r = await del([k]);
    expect(r.together.map((t) => t.amount).sort((a, b) => a - b)).toEqual([-1200, 700]);
    expect(await machine(UNIT)).toMatchObject({ status: "재고중", customer: null, price: null, on: TRACTOR });
    expect(await machine(OLD)).toMatchObject({ status: "판매완료", type: "새기계", customer: A, entry: "2015-04-13", cost: 900 });
    expect(await q("SELECT machine_id FROM public.used_listings")).toEqual([{ machine_id: USED }]);
    await undo(r.delete_id);
    expect(await snap()).toEqual(before);
    // 보상 중고만 지우면 판매는 그대로
    const t = await del(await keys("보상 중고%"));
    expect([t.after, (await machine(OLD)).customer, (await machine(TRACTOR)).status]).toEqual([5700, A, "판매완료"]);
    await undo(t.delete_id);
    expect(await snap()).toEqual(before);
    // 보상 중고를 그 뒤에 팔았으면 같이 지울 수 없다
    await sell({ machine_id: OLD, sale_price: 2000, buyer: { mode: "existing", customer_id: C } });
    await expect(del([k])).rejects.toThrow("보상으로 받은 YT357");
  });

  it("새로 등록한 보상 중고는 손님 타사기계로 남고, 중고 매물의 전 주인은 팔기 전 그대로다", async () => {
    await q("UPDATE public.used_listings SET prev_owner_customer_id = $1, prev_owner_name = '고객다', fuel_card_status = 'done' WHERE machine_id = $2", [C, USED]);
    await sell({ machine_id: USED, sale_price: 900, trade_in: { mode: "new", model_name: "JD6110", manufacturer: "존디어", price: 100 } });
    const before = await snap();
    const r = await del(await keys("기계 판매%"));
    expect(await q("SELECT status, prev_owner_customer_id, fuel_card_status FROM public.used_listings")).toEqual([{ status: "preparing", prev_owner_customer_id: C, fuel_card_status: "done" }]);
    expect((await q("SELECT machine_type, status, customer_id FROM public.machines WHERE model_name = 'JD6110'"))[0]).toEqual({ machine_type: "타사기계", status: "판매완료", customer_id: A });
    await undo(r.delete_id);
    expect(await snap()).toEqual(before);
  });

  it("반납만 지우면 다시 판 상태가 되고(작업기·원가까지), 그 뒤 다시 팔았으면 기계는 그대로 둔다", async () => {
    await q("UPDATE public.machines SET mounted_on = $1 WHERE id = $2", [TRACTOR, UNIT]);
    await sell({ sale_price: 5000, costs: { purchase_cost: 3000 }, attachments: [{ machine_id: UNIT, action: "sell", price: 0 }] });
    const sold = await snap();
    await cancel({ refund_amount: 5000 });
    const returned = await snap();
    const r = await del(await keys("환불 지급%"));
    expect(r.machines.map((m) => m.act)).toEqual(["sold", "sold"]);
    expect(await snap()).toEqual({ ...sold, machines: (sold.machines as Record<string, unknown>[]) });
    await undo(r.delete_id);
    expect(await snap()).toEqual(returned);
    // 다른 손님에게 다시 판 뒤에 예전 판매를 지운다
    await sell({ sale_price: 6000, buyer: { mode: "existing", customer_id: C }, attachments: [{ machine_id: UNIT, action: "detach" }] });
    const d = await del(await keys("기계 판매%"));
    expect(d.machines.find((m) => m.model === "YT6145")).toMatchObject({ act: "kept", status: "판매완료" });
    expect([await bal(A), await bal(C), (await machine(TRACTOR)).customer]).toEqual([0, 6000, C]);
    await undo(d.delete_id); // 기계는 안 바꿨으니 되살릴 수 있다
    expect(await bal(A)).toBe(5000);
  });

  it("지운 뒤 그 기계를 다시 팔았으면 되살리기를 막는다", async () => {
    await sell({ sale_price: 5000 });
    const r = await del(await keys("기계 판매%"));
    await sell({ sale_price: 5500, buyer: { mode: "existing", customer_id: C } });
    await expect(undo(r.delete_id)).rejects.toThrow("다시 팔거나 고쳐서");
    expect([await bal(A), await bal(C)]).toEqual([0, 5500]);
  });

  it("수리·부품 판매·거래 입력·직접 입력·입금을 한 번에 지우고 되살린다 (재고와 받은 돈까지)", async () => {
    await q("INSERT INTO public.inventory VALUES ('장흥', 'P-1', '벨트', 10)");
    await q("INSERT INTO public.repairs (id, machine_id, repair_date, repair_content, labor_cost, total_cost) VALUES ($1, $2, '2026-12-05', '오일', 500, 500)", [id(11), OLD]);
    await q("INSERT INTO public.part_sales (id, sale_date, customer_id) VALUES ($1, '2026-12-06', $2)", [id(12), A]);
    await q("INSERT INTO public.part_sale_items (sale_id, part_code, part_name, quantity, unit_price) VALUES ($1, 'P-9', '볼트', 2, 100)", [id(12)]);
    await q("UPDATE public.part_sales SET discount = 0 WHERE id = $1", [id(12)]);
    await one("SELECT public.post_ledger_slip($1) AS r", [JSON.stringify({ customer_id: A, entry_date: "2026-12-07", branch: "장흥", paid: 50, method: "현금", lines: [{ name: "벨트", part_code: "P-1", qty: 3, unit_price: 100 }] })]);
    await q("INSERT INTO public.finance_records (id, record_type, source_type, customer_id, amount, created_at) VALUES ($1, 'receivable', 'manual', $2, 30, '2026-12-08T03:00:00Z')", [id(14), A]);
    const acc = await one("SELECT public._refresh_customer_account($1, true) AS r", [A]);
    await q("INSERT INTO public.finance_payments (id, finance_id, amount, paid_date, method, origin_type, origin_id) VALUES ($1, $2, 200, '2026-12-05', '현금', 'repair', $3)", [id(15), acc, id(11)]);
    await q("INSERT INTO public.finance_payments (id, finance_id, amount, paid_date, batch_id) VALUES ($1, $2, 60, '2026-12-09', $4), ($3, $2, 5, '2026-12-09', $4)", [id(16), acc, id(17), id(18)]);
    expect(await bal(A)).toBe(500 + 200 + 300 + 30 - 50 - 200 - 65);
    const before = await snap();
    // 수리만: 그때 받은 돈도 같이
    const rep = await del([(await q<{ k: string }>("SELECT source_key AS k FROM public.ledger_entries WHERE origin_type = 'repair'"))[0].k]);
    expect([rep.after, rep.together]).toEqual([415, [{ label: "입금(현금)", amount: -200 }]]);
    await undo(rep.delete_id);
    expect(await snap()).toEqual(before);
    const r = await del((await q<{ k: string }>("SELECT source_key AS k FROM public.ledger_entries WHERE origin_id <> ALL ($1)", [[id(17)]])).map((x) => x.k));
    expect([r.after, await bal(A), r.line_count]).toEqual([0, 0, 8]);
    expect(await q("SELECT quantity FROM public.inventory")).toEqual([{ quantity: 10 }]);
    await undo(r.delete_id);
    expect(await snap()).toEqual(before);
    expect((await q<{ a: number; reason: string }>("SELECT adjustment_qty AS a, reason FROM public.inventory_adjustments")).map((x) => [x.a, x.reason])).toEqual([[-3, "거래 입력"], [3, "거래 입력 취소"], [-3, "거래 입력"]]);
    // 직접 입력 미수는 휴지통에서 되살려도 원장 줄이 돌아온다
    await one("SELECT public.delete_manual_receivable($1) AS r", [id(14)]);
    expect(await bal(A)).toBe(685);
    await one("SELECT public.restore_deleted((SELECT max(tx) FROM public.deleted_rows)) AS r");
    expect(await bal(A)).toBe(715);
    // 휴지통에서 먼저 되살렸으면 나머지만 되살린다
    const p = await del(await keys("입금%"));
    await one("SELECT public.restore_deleted((SELECT max(tx) FROM public.deleted_rows)) AS r");
    await undo(p.delete_id);
    expect(await bal(A)).toBe(715);
  });

  it("막는 것: 권한, 천년경영 줄, 입금 문자에서 온 입금, 다른 고객 줄", async () => {
    await sell({ sale_price: 5000 });
    await q("INSERT INTO public.ledger_entries (customer_id, source_key, entry_date, kind, total_amount) VALUES ($1, 'new:1', '2026-07-01', 'sale', 5)", [A]);
    const acc = await one("SELECT public._refresh_customer_account($1, true) AS r", [A]);
    await q("INSERT INTO public.finance_payments (id, finance_id, amount, paid_date) VALUES ($1, $2, 9, '2026-12-05')", [id(21), acc]);
    await q("INSERT INTO public.bank_deposits (status, deposited_at, allocations) VALUES ('approved', now(), $1)", [JSON.stringify([{ payment_id: id(21), amount: 9 }])]);
    const k = await keys("기계 판매%");
    await expect(del(["new:1"])).rejects.toThrow("잘못된 거래 빼기");
    await expect(del([`payment:${id(21)}:1`])).rejects.toThrow("입금 문자");
    await expect(del(k, { customer_id: B })).rejects.toThrow("바뀌었어요");
    await expect(del([])).rejects.toThrow("골라 주세요");
    await q("SELECT set_config('app.no_used', 'on', false)");
    await expect(del(k)).rejects.toThrow("기계 등록·수정 권한");
    await q("SELECT set_config('app.uid', $1, false)", [NOBODY]);
    await expect(del(k)).rejects.toThrow("미수금 관리 권한");
    expect((await q("SELECT 1 FROM public.ledger_deletes")).length).toBe(0);
    // 원래 값(매입가·원가)은 화면에서 읽을 수 없다
    expect(await one("SELECT has_column_privilege('authenticated', 'public.ledger_deletes', 'data', 'SELECT') AS r")).toBe(false);
    expect(await one("SELECT has_column_privilege('authenticated', 'public.ledger_deletes', 'items', 'SELECT') AS r")).toBe(true);
    for (const f of ["_ledger_delete(jsonb)", "_machine_trades_delete(uuid[])", "_machine_trades_restore(jsonb)", "_machine_trades_move(uuid, uuid[], uuid, uuid)", "_ledger_move(jsonb)"]) {
      expect(await one("SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS r", [`public.${f}`])).toBe(false);
    }
  });

  it("기계 판매를 다른 고객으로: 작업기·보상 중고·반납까지 한 덩어리로 가고, 기계 주인도 바뀌고, 되돌아온다", async () => {
    const move = (ks: string[], p: Record<string, unknown> = {}) => one<{ move_id: string; amount: number; line_count: number; together: string[] }>("SELECT public.move_ledger_lines($1) AS r",
      [JSON.stringify({ from_customer: A, to_customer: B, keys: ks, ...p })]);
    await q("UPDATE public.machines SET mounted_on = $1 WHERE id = $2", [TRACTOR, UNIT]);
    await sell({ sale_price: 5000, attachments: [{ machine_id: UNIT, action: "sell", price: 700 }], trade_in: { mode: "existing", machine_id: OLD, price: 1200 } });
    const before = await snap();
    const r = await move(await keys("보상 중고%")); // 하나만 골라도 판매 전체
    expect(r).toMatchObject({ amount: 4500, line_count: 3 });
    expect(r.together.sort()).toEqual(["기계 판매 · FT08 700원", "기계 판매 · YT6145 5,000원"]);
    expect([await bal(A), await bal(B)]).toEqual([0, 4500]);
    expect([(await machine(TRACTOR)).customer, await machine(UNIT)]).toMatchObject([B, { customer: B, on: TRACTOR }]);
    expect((await q("SELECT prev_owner_customer_id AS p FROM public.used_listings WHERE machine_id = $1", [OLD]))[0]).toEqual({ p: B });
    await one("SELECT public.undo_ledger_move($1) AS r", [r.move_id]);
    expect(await snap()).toEqual(before);
    // 반납한 판매도 판매와 함께 간다 (따로 가면 매출 취소 금액을 못 찾는다)
    await cancel({ refund_amount: 0, trade_ins: [{ machine_id: OLD, action: "back" }] });
    const canceled = await snap();
    expect(await bal(A)).toBe(0);
    const m = await move(await keys("매출 취소(반납) · 얀마 YT6145"));
    expect([await bal(A), await bal(B), (await keys("%")).length]).toEqual([0, 0, 0]);
    expect((await keys("매출 취소(반납) · 얀마 YT6145", B)).length).toBe(1);
    await one("SELECT public.undo_ledger_move($1) AS r", [m.move_id]);
    expect(await snap()).toEqual(canceled);
  });

  it("고객을 합쳐도 지운 기록이 따라가고, 지운 거래를 합친 고객 장부로 되살린다", async () => {
    await sell({ sale_price: 5000 });
    const r = await del(await keys("기계 판매%"));
    await q("INSERT INTO public.customer_merge_log (src_id, dst_id) VALUES ($1, $2)", [A, C]);
    await undo(r.delete_id);
    expect([await bal(A), await bal(C), (await machine(TRACTOR)).customer]).toEqual([0, 5000, C]);
  });

  it("원장에 줄이 없는 판매(장부 전환일 전)도 기계 화면 판매 이력에서 지우고, 옮기고, 되돌린다", async () => {
    await q("UPDATE public.ledger_settings SET switch_date = '2026-12-24'");
    try {
      const s1 = await sell({ sale_price: 16000, costs: { purchase_cost: 9000 } });
      await one("SELECT public.trade_in_machine($1) AS r", [JSON.stringify({ machine_id: TRACTOR, date: "2026-12-23", price: 4000 })]);
      expect((await q("SELECT 1 FROM public.ledger_entries")).length).toBe(0);
      const before = await snap(), trade = (f: string, p: Record<string, unknown>) => one<Del & { move_id: string; together: unknown }>(`SELECT public.${f}($1) AS r`, [JSON.stringify(p)]);
      expect(await trade("delete_machine_trade", { history_id: s1.sale_history_id, dry: true })).toMatchObject({ dry: true, before: 0, after: 0, line_count: 2, machines: [{ act: "kept", status: "재고중" }] });
      expect(await snap()).toEqual(before);
      // 미수금 권한이 없어도 기계 권한만으로 지우고 되살린다
      await q("SELECT set_config('app.uid', $1, false)", [NOBODY]);
      const r = await trade("delete_machine_trade", { history_id: s1.sale_history_id, note: "잘못 넣음" });
      expect(await machine(TRACTOR)).toMatchObject({ status: "재고중", type: "새기계", entry: "2026-11-30" });
      expect(await q("SELECT machine_ids, customer_id FROM public.ledger_deletes")).toEqual([{ machine_ids: [TRACTOR], customer_id: A }]);
      await undo(r.delete_id);
      expect(await snap()).toEqual(before);
      // 옮기기: 판매 이력의 고객과 지금 기계 주인
      const s2 = await sell({ sale_price: 7000 });
      const b2 = await snap();
      const mv = await trade("move_machine_trade", { history_id: s2.sale_history_id, to_customer: B });
      expect([(await machine(TRACTOR)).customer, mv.line_count]).toEqual([B, 1]);
      await one("SELECT public.undo_ledger_move($1) AS r", [mv.move_id]);
      expect(await snap()).toEqual(b2);
      await expect(trade("move_machine_trade", { history_id: s2.sale_history_id, to_customer: A })).rejects.toThrow("같은 손님");
      await q("SELECT set_config('app.no_used', 'on', false)");
      await expect(trade("delete_machine_trade", { history_id: s2.sale_history_id })).rejects.toThrow("기계 등록·수정 권한");
      await expect(trade("move_machine_trade", { history_id: s2.sale_history_id, to_customer: B })).rejects.toThrow("기계 등록·수정 권한");
    } finally { await q("UPDATE public.ledger_settings SET switch_date = '2026-12-01'"); }
  });

  it("구매자를 모르는 판매도 지우고 되살린다", async () => {
    const s = await sell({ sale_price: 3000, buyer: { mode: "unknown", name: "지나가던 분" } });
    const before = await snap();
    const r = await one<Del>("SELECT public.delete_machine_trade($1) AS r", [JSON.stringify({ history_id: s.sale_history_id })]);
    expect([r.before, r.after, (await machine(TRACTOR)).status]).toEqual([null, null, "재고중"]);
    await undo(r.delete_id);
    expect(await snap()).toEqual(before);
  });
});
