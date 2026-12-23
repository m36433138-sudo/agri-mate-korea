/** 0125 거래 옮기기·전환일 미리보기 SQL을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { A, B, BOSS, C, hasPglite, id, NOBODY, openLedgerDb, type Q } from "@/test/ledgerSql";

describe.skipIf(!hasPglite)("거래 옮기기 SQL (임시 Postgres)", () => {
  let q: Q;
  type Move = { move_id: string; amount: number; line_count: number; from: { before: number; after: number }; to: { before: number; after: number }; carry: { side: string; how: string; before: number; after: number }[]; ask: boolean };
  const move = async (p: Record<string, unknown>) => (await q<{ r: Move }>("SELECT public.move_ledger_lines($1) AS r", [JSON.stringify(p)]))[0].r;
  const undo = (m: string) => q("SELECT public.undo_ledger_move($1)", [m]);
  const bal = async (c: string) => Number((await q<{ b: string }>("SELECT public._ledger_balance(public.customers.id) AS b FROM public.customers WHERE id = $1", [c]))[0].b);
  const refresh = (...cs: string[]) => Promise.all(cs.map((c) => q("SELECT public._refresh_customer_account($1)", [c])));
  let seq = 0;
  /** 천년경영 줄 */
  const mj = async (c: string, code: string, date: string, kind: string, amount: number, key = `new:mj:${++seq}`) => {
    await q(`INSERT INTO public.ledger_entries (customer_id, legacy_customer_code, source_key, entry_date, kind, item_name, total_amount, paid_amount)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (source_key) DO NOTHING`, [c, code, key, date, kind, `품목 ${key}`, kind === "payment" ? 0 : amount, kind === "payment" ? amount : 0]);
    return key;
  };
  const rows = (c: string) => q<{ source_key: string; code: string; f: string | null; total: string }>(
    "SELECT source_key, legacy_customer_code AS code, for_customer_id AS f, total_amount AS total FROM public.ledger_entries WHERE customer_id = $1 ORDER BY entry_date, source_key", [c]);

  beforeAll(async () => {
    ({ q } = await openLedgerDb());
  });
  beforeEach(async () => {
    await q("SELECT set_config('app.uid', $1, false)", [BOSS]);
    for (const t of ["ledger_moves", "finance_payments", "repairs", "part_sales", "part_sale_items", "machines", "bank_deposits", "ledger_entries", "finance_records", "customer_legacy_codes", "customers"]) await q(`DELETE FROM public.${t}`);
    await q("INSERT INTO public.customers (id, name) VALUES ($1, '고객가'), ($2, '법인나'), ($3, '고객다')", [A, B, C]);
    await q("INSERT INTO public.customer_legacy_codes VALUES ('new', 'a1', $1, ''), ('new', 'b1', $2, '')", [A, B]);
  });

  it("그 뒤 전기이월이 없으면 잔액이 그만큼 옮겨 가고, 이름표와 받는 분 계정이 붙는다", async () => {
    await mj(A, "a1", "2026-01-01", "carry", 100); await mj(B, "b1", "2026-01-01", "carry", 1000);
    const k = [await mj(A, "a1", "2026-07-27", "sale", 300), await mj(A, "a1", "2026-07-27", "memo", 0)];
    await mj(A, "a1", "2026-08-01", "sale", 50); await refresh(A, B);
    const dry = await move({ from_customer: A, to_customer: B, keys: k, dry: true });
    expect(dry).toMatchObject({ dry: true, amount: 300, line_count: 2, from: { before: 450, after: 150 }, to: { before: 1000, after: 1300 }, carry: [], ask: false });
    expect(await bal(A)).toBe(450); // 미리보기는 아무것도 안 바꾼다
    expect((await q("SELECT 1 FROM public.ledger_moves")).length).toBe(0);
    const r = await move({ from_customer: A, to_customer: B, keys: k, note: "대신 계산" });
    expect([await bal(A), await bal(B)]).toEqual([150, 1300]);
    const moved = (await rows(B)).filter((x) => k.includes(x.source_key));
    expect(moved.map((x) => [x.code, x.f])).toEqual([["b1", A], ["b1", A]]);
    await undo(r.move_id);
    expect([await bal(A), await bal(B)]).toEqual([450, 1000]);
    expect((await rows(A)).filter((x) => k.includes(x.source_key)).map((x) => [x.code, x.f])).toEqual([["a1", null], ["a1", null]]);
    await expect(undo(r.move_id)).rejects.toThrow("이미 되돌린");
  });

  it("천년경영에서도 이미 옮긴 거래면 이월을 건드리지 않아 잔액이 그대로다", async () => {
    await mj(A, "a1", "2026-01-01", "carry", 100); await mj(B, "b1", "2026-01-01", "carry", 1000);
    const k = [await mj(A, "a1", "2026-07-27", "sale", 300)];
    await mj(A, "a1", "2026-11-27", "carry", 100); await mj(B, "b1", "2026-11-27", "carry", 1300); await refresh(A, B);
    const r = await move({ from_customer: A, to_customer: B, keys: k });
    expect(r.carry.map((c) => [c.side, c.how])).toEqual([["from", "already"], ["to", "already"]]);
    expect([await bal(A), await bal(B)]).toEqual([100, 1300]);
  });

  it("천년경영이 아직 그대로면 뒤 이월(여러 번)까지 고치고, 다시 가져와도 이어진다", async () => {
    await mj(A, "a1", "2026-01-01", "carry", 100); await mj(B, "b1", "2026-01-01", "carry", 1000);
    const k = await mj(A, "a1", "2026-07-27", "sale", 300);
    const ca = await mj(A, "a1", "2026-10-01", "carry", 400), cb = await mj(B, "b1", "2026-10-01", "carry", 1000);
    await mj(A, "a1", "2026-10-05", "payment", 40);
    const ca2 = await mj(A, "a1", "2026-11-27", "carry", 360); await refresh(A, B);
    const r = await move({ from_customer: A, to_customer: B, keys: [k], keep_tag: false });
    expect(r.carry).toMatchObject([{ side: "from", before: 400, after: 100, how: "adjusted" }, { side: "from", before: 360, after: 60, how: "adjusted" }, { side: "to", before: 1000, after: 1300, how: "adjusted" }]);
    expect([await bal(A), await bal(B)]).toEqual([60, 1300]);
    // 같은 파일을 다시 가져오기: 기간 줄을 지우고 원래 고객으로 다시 넣는다
    await q("DELETE FROM public.ledger_entries WHERE source_key = ANY ($1)", [[k, ca, cb, ca2]]);
    await mj(A, "a1", "2026-07-27", "sale", 300, k); await mj(A, "a1", "2026-10-01", "carry", 400, ca); await mj(B, "b1", "2026-10-01", "carry", 1000, cb); await mj(A, "a1", "2026-11-27", "carry", 360, ca2);
    await refresh(A, B);
    expect([await bal(A), await bal(B)]).toEqual([60, 1300]);
    expect((await rows(B)).find((x) => x.source_key === k)).toMatchObject({ code: "b1", f: null });
    // 천년경영에서도 고친 파일이면 이월을 또 고치지 않는다
    await q("DELETE FROM public.ledger_entries WHERE source_key = ANY ($1)", [[ca, cb, ca2]]);
    await mj(A, "a1", "2026-10-01", "carry", 100, ca); await mj(B, "b1", "2026-10-01", "carry", 1300, cb); await mj(A, "a1", "2026-11-27", "carry", 60, ca2);
    await refresh(A, B);
    expect([await bal(A), await bal(B)]).toEqual([60, 1300]);
  });

  it("이월이 어느 쪽과도 안 맞으면 묻고, 대답대로 한다", async () => {
    await mj(A, "a1", "2026-01-01", "carry", 100);
    const k = await mj(A, "a1", "2026-07-27", "sale", 300);
    await mj(A, "a1", "2026-11-27", "carry", 777); await refresh(A);
    expect((await move({ from_customer: A, to_customer: C, keys: [k], dry: true })).ask).toBe(true);
    await expect(move({ from_customer: A, to_customer: C, keys: [k] })).rejects.toThrow("이미 옮겼는지");
    expect(await bal(A)).toBe(777);
    const done = await move({ from_customer: A, to_customer: C, keys: [k], mj_state: "done" });
    expect([await bal(A), await bal(C)]).toEqual([777, 300]); // 천년경영 계정이 없는 고객은 원래 코드로 둔다
    await undo(done.move_id);
    await move({ from_customer: A, to_customer: C, keys: [k], mj_state: "not_done" });
    expect([await bal(A), await bal(C)]).toEqual([477, 300]);
  });

  it("CSGM 거래(수리·부품 판매·거래 입력·직접 입력)는 그 거래와 받은 돈이 함께 옮겨지고 되돌아온다", async () => {
    await q("INSERT INTO public.machines VALUES ($1, $2, 'YT1')", [id(10), A]);
    await q("INSERT INTO public.repairs (id, machine_id, repair_date, repair_content, labor_cost, total_cost) VALUES ($1, $2, '2026-12-05', '오일', 500, 500)", [id(11), id(10)]);
    await q("INSERT INTO public.part_sale_items (sale_id, part_code, part_name, quantity, unit_price) VALUES ($1, 'P-1', '벨트', 2, 100)", [id(12)]);
    await q("INSERT INTO public.part_sales (id, sale_date, customer_id) VALUES ($1, '2026-12-06', $2)", [id(12), A]);
    await q("SELECT public._ledger_line($1, 'slip', $2, 1, '2026-12-07', 'sale', NULL, '공임', NULL, 1, 70, 70, 0, 0, false)", [A, id(13)]);
    await q("INSERT INTO public.finance_records (id, record_type, source_type, customer_id, amount) VALUES ($1, 'receivable', 'manual', $2, 30)", [id(14), A]);
    await q("SELECT public._ledger_line($1, 'manual', $2, 1, '2026-12-08', 'sale', NULL, '직접', NULL, NULL, 0, 30, 0, 0, false)", [A, id(14)]);
    const acc = (await q<{ r: string }>("SELECT public._refresh_customer_account($1, true) AS r", [A]))[0].r;
    await q("INSERT INTO public.finance_payments (id, finance_id, amount, paid_date, method, origin_type, origin_id) VALUES ($1, $2, 200, '2026-12-05', '현금', 'repair', $3)", [id(15), acc, id(11)]);
    await q("INSERT INTO public.finance_payments (id, finance_id, amount, paid_date, batch_id) VALUES ($1, $2, 60, '2026-12-09', $4), ($3, $2, 5, '2026-12-09', $4)", [id(16), acc, id(17), id(18)]);
    expect(await bal(A)).toBe(500 + 200 + 70 + 30 - 200 - 65);
    const all = (await rows(A)).map((r) => r.source_key);
    // 거래할 때 받은 돈만 따로는 못 옮긴다
    await expect(move({ from_customer: A, to_customer: B, keys: [`payment:${id(15)}:1`] })).rejects.toThrow("그 거래와 같이");
    const one = await move({ from_customer: A, to_customer: B, keys: [all.find((k) => k.startsWith("repair:"))!] });
    expect([one.amount, await bal(A), await bal(B)]).toEqual([300, 235, 300]);
    expect((await q("SELECT bill_customer_id FROM public.repairs"))[0]).toEqual({ bill_customer_id: B });
    await undo(one.move_id);
    expect([await bal(A), await bal(B)]).toEqual([535, 0]);
    expect((await q("SELECT bill_customer_id FROM public.repairs"))[0]).toEqual({ bill_customer_id: null });
    // 전부: 입금전표는 한 줄만 골라도 같이
    const r = await move({ from_customer: A, to_customer: B, keys: (await rows(A)).map((x) => x.source_key).filter((k) => k !== `payment:${id(17)}:1`) });
    expect([await bal(A), await bal(B), r.amount]).toEqual([0, 535, 535]);
    expect((await q("SELECT customer_id FROM public.part_sales"))[0]).toEqual({ customer_id: B });
    await undo(r.move_id);
    expect([await bal(A), await bal(B)]).toEqual([535, 0]);
    expect(await rows(B)).toEqual([]);
  });

  it("막는 것: 권한 없음, 같은 고객, 미수 함께인 고객, 이월·구천년·비교용·기계 판매 줄, 입금 문자에서 온 입금, 바뀐 줄", async () => {
    const sale = await mj(A, "a1", "2026-07-27", "sale", 300), carry = await mj(A, "a1", "2026-01-01", "carry", 0), late = await mj(A, "a1", "2026-12-10", "sale", 10);
    await q("INSERT INTO public.ledger_entries (customer_id, source_key, entry_date, kind, book, total_amount) VALUES ($1, 'old', '2025-05-01', 'sale', 'old-jh', 5)", [A]);
    await q("SELECT public._ledger_line($1, 'machine', $2, 1, '2026-12-07', 'sale', NULL, '트랙터', NULL, 1, 70, 70, 0, 0, false)", [A, id(20)]);
    const acc = (await q<{ r: string }>("SELECT public._refresh_customer_account($1, true) AS r", [A]))[0].r;
    await q("INSERT INTO public.finance_payments (id, finance_id, amount, paid_date) VALUES ($1, $2, 9, '2026-12-05')", [id(21), acc]);
    await q("INSERT INTO public.bank_deposits (status, deposited_at, allocations) VALUES ('approved', now(), $1)", [JSON.stringify([{ payment_id: id(21), amount: 9 }])]);
    const go = (keys: string[], to = B) => move({ from_customer: A, to_customer: to, keys });
    await expect(go([sale], A)).rejects.toThrow("같은 고객");
    await expect(go([])).rejects.toThrow("옮길 거래");
    await expect(go([carry])).rejects.toThrow("전기이월");
    await expect(go([late])).rejects.toThrow("비교용");
    await expect(go(["old"])).rejects.toThrow("구천년");
    await expect(go([`machine:${id(20)}:1`])).rejects.toThrow("기계 판매");
    await expect(go([`payment:${id(21)}:1`])).rejects.toThrow("입금 문자");
    await expect(go([sale, "없는 줄"])).rejects.toThrow("바뀌었어요");
    await q("UPDATE public.customers SET bill_to = $1 WHERE id = $2", [B, C]);
    await expect(go([sale], C)).rejects.toThrow("미수 함께");
    await q("SELECT set_config('app.uid', $1, false)", [NOBODY]);
    await expect(go([sale])).rejects.toThrow("권한");
    await expect(q("SELECT public.ledger_switch_preview('2026-12-24')")).rejects.toThrow("권한");
    expect((await q("SELECT 1 FROM public.ledger_moves")).length).toBe(0);
  });

  it("두 번 옮긴 거래는 나중 것부터 되돌리고, 고객을 합쳐도 기록이 따라간다", async () => {
    const k = await mj(A, "a1", "2026-07-27", "sale", 300);
    const m1 = await move({ from_customer: A, to_customer: B, keys: [k] });
    const m2 = await move({ from_customer: B, to_customer: C, keys: [k] });
    await expect(undo(m1.move_id)).rejects.toThrow("나중에 옮긴");
    // 다시 가져오면 두 번 다 이어서 적용
    await q("DELETE FROM public.ledger_entries"); await mj(A, "a1", "2026-07-27", "sale", 300, k);
    expect((await rows(C)).map((r) => [r.source_key, r.f])).toEqual([[k, A]]);
    await undo(m2.move_id);
    await q("INSERT INTO public.customer_merge_log (src_id, dst_id) VALUES ($1, $2)", [A, C]);
    expect((await q("SELECT from_customer, to_customer FROM public.ledger_moves WHERE undone_at IS NULL"))[0]).toEqual({ from_customer: C, to_customer: B });
    await undo(m1.move_id);
    expect(await bal(C)).toBe(300);
  });

  it("전환일 미리보기: 바뀌는 잔액과 CSGM에만 있는 거래를 알려 주고 아무것도 안 바꾼다", async () => {
    await mj(A, "a1", "2026-11-27", "carry", 100);
    await mj(A, "a1", "2026-12-10", "sale", 540); await mj(A, "a1", "2026-12-14", "sale", 20); await mj(A, "a1", "2026-12-14", "sale", 5);
    await q("SELECT public._ledger_line($1, 'slip', $2, 1, '2026-12-15', 'sale', NULL, '오일', NULL, 1, 25, 25, 0, 0, false)", [A, id(30)]); // 천년경영 14일 합계와 같다
    await q("SELECT public._ledger_line($1, 'slip', $2, 1, '2026-12-03', 'sale', NULL, '유리', NULL, 1, 700, 700, 0, 0, false)", [B, id(31)]); // 천년경영에 없다
    await q("SELECT public._ledger_line($1, 'slip', $2, 1, '2026-12-24', 'sale', NULL, '새 거래', NULL, 1, 9, 9, 0, 0, false)", [A, id(32)]); // 전환일 뒤는 그대로 장부
    await q("INSERT INTO public.bank_deposits (deposited_at) VALUES ('2026-12-20T01:00:00Z'), ('2026-12-23T16:00:00Z')");
    await refresh(A, B);
    const p = (await q<{ r: Record<string, unknown> }>("SELECT public.ledger_switch_preview('2026-12-24') AS r"))[0].r;
    expect(p).toMatchObject({
      switch_date: "2026-12-01", mj_last: "2026-12-14", mj_lines: 3, deposits: 1, change_count: 2,
      now: { customers: 2, outstanding: 100 + 25 + 9 + 700 }, after: { customers: 1, outstanding: 100 + 565 + 9 },
      changes: [{ name: "법인나", now: 700, after: 0 }, { name: "고객가", now: 134, after: 674 }],
      dropped: [{ name: "법인나", amount: 700, date: "2026-12-03", type: "slip" }],
    });
    // 실제로 바꾸면 미리보기와 같은 잔액
    await q("UPDATE public.ledger_settings SET switch_date = '2026-12-24'"); await refresh(A, B);
    expect([await bal(A), await bal(B)]).toEqual([674, 0]);
    await q("UPDATE public.ledger_settings SET switch_date = '2026-12-01'");
    expect((await q<{ r: Record<string, unknown> }>("SELECT public.ledger_switch_preview('2026-11-01') AS r"))[0].r).not.toHaveProperty("after");
  });
});
