/** 0136 재고 기계 수리 ↔ 작업현황판 SQL을 임시 Postgres(PGlite)에서 돌려 보는 시험 (.pgtmp 에 받아 두었을 때만) */
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BOSS, fn, hasPglite, id, openTradeDb, type Q } from "@/test/ledgerSql";

const [M, OTHER, ROW, ROW2, R1, R2] = [id(50), id(51), id(60), id(61), id(70), id(71)];
const EXTRA = `
ALTER TABLE public.repairs ADD technician text, ADD operating_hours int, ADD created_at timestamptz DEFAULT now();
CREATE TABLE public.profiles (id uuid, user_id uuid, full_name text, display_name text, name text);
CREATE TABLE public.operation_rows (id uuid PRIMARY KEY, branch text, row_index int, customer_name text, machine text, model text, technician text, machine_id uuid, prep_checks jsonb);
CREATE TABLE public.operation_repair_drafts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch text, row_index int, customer_name text, machine_type text, model text, technician text, description text,
  labor_cost int, operating_hours int, is_finalized boolean DEFAULT false, repair_id uuid UNIQUE REFERENCES public.repairs(id) ON DELETE SET NULL, converted_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  UNIQUE (branch, row_index));
`;

describe.skipIf(!hasPglite)("재고 기계 수리 확인 SQL (임시 Postgres)", () => {
  let q: Q;
  const one = async <T,>(sql: string, p?: unknown[]) => (await q<{ r: T }>(sql, p))[0].r;
  const confirm = (p: Record<string, unknown>) => one<{ repair_id: string; filled: boolean; fill_skipped: boolean }>("SELECT public.confirm_board_repair($1) AS r", [JSON.stringify(p)]);
  const saleOf = (d: string, at: string) => one<string | null>("SELECT public._stock_repair_sale($1, $2, $3) AS r", [M, d, at]);
  const hist = (n: number, type: string, date: string, at: string) => q("INSERT INTO public.machine_sales_history (id, machine_id, event_type, event_date, price, created_at) VALUES ($1, $2, $3, $4, 1, $5)", [id(n), M, type, date, at]);

  beforeAll(async () => {
    const db = await openTradeDb(); q = db.q;
    await db.exec(EXTRA);
    for (const [f, n] of [["0077_machine_cost_sheet", "_sale_cancelled"], ["0091_board_delivery_prep", "set_prep_check"]] as const) await db.exec(`SET check_function_bodies = off; ${fn(f, n)}`);
    await db.exec(readFileSync("drizzle/migrations/0136_stock_repair_board_link.sql", "utf8"));
  });
  beforeEach(async () => {
    await q("SELECT set_config('app.uid', $1, false)", [BOSS]);
    for (const t of ["operation_repair_drafts", "operation_rows", "repair_parts", "repairs", "machine_sale_costs", "machine_sales_history", "used_listings", "machines"]) await q(`DELETE FROM public.${t}`);
    for (const [m, s] of [[M, "S1"], [OTHER, "S2"]]) await q("INSERT INTO public.machines (id, model_name, serial_number, manufacturer, classification, machine_type, status, entry_date) VALUES ($1, 'YR8D', $2, '얀마', '이앙기', '중고기계', '재고중', '2026-03-10')", [m, s]);
    await q(`INSERT INTO public.operation_rows VALUES ($1, '강진', 10, '재고 중고', '이앙기', 'YR8D', '직원가', $3, '[{"k":"check","label":"점검·정비","done_at":null,"done_by":null},{"k":"wash","label":"세차","done_at":null,"done_by":null}]'),
      ($2, '강진', 11, '재고 중고', '이앙기', 'YR8D', '직원나', $3, NULL)`, [ROW, ROW2, M]);
    await q(`INSERT INTO public.repairs (id, machine_id, repair_date, repair_content, labor_cost, total_cost, stock_repair, technician, operating_hours, created_at)
      VALUES ($1, $3, '2026-12-28', '시일 교체', 100, 100, true, NULL, NULL, '2026-12-28 17:00+09'), ($2, $3, '2026-12-28', '오일 교환', 50, 50, true, '직원다', 600, '2026-12-28 18:00+09')`, [R1, R2, M]);
  });

  it("같은 날 팔았다 다시 들인 기계: 들인 뒤에 적은 수리는 지금 재고의 원가다", async () => {
    await hist(80, "trade_in", "2026-03-10", "2026-12-23 09:00+09");
    await hist(81, "sale", "2026-12-28", "2026-12-28 08:17:27+09");
    expect(await saleOf("2026-12-28", "2026-12-28 17:00+09")).toBe(id(81));
    await hist(82, "trade_in", "2026-12-28", "2026-12-28 08:17:58+09");
    expect(await saleOf("2026-12-28", "2026-12-28 17:00+09")).toBeNull();
    // 팔기 전에 적은 수리, 다시 들이기 전 날짜의 수리는 그 판매의 원가 그대로
    expect(await saleOf("2026-12-28", "2026-12-28 08:00+09")).toBe(id(81));
    expect(await saleOf("2026-12-20", "2026-12-28 17:00+09")).toBe(id(81));
    const sums = await q<{ n: number; labor: number }>("SELECT n, labor FROM public._stock_repair_sums($1, NULL, NULL)", [M]);
    expect(sums.map((x) => [x.n, Number(x.labor)])).toEqual([[2, 150]]);
    // 다시 판 뒤에는 새 판매의 원가
    await hist(83, "sale", "2026-12-30", "2026-12-30 09:00+09");
    expect(await saleOf("2026-12-28", "2026-12-28 17:00+09")).toBe(id(83));
  });

  it("확인하면 한 번에: 잇기 · 빈 기사와 시간 채우기 · 점검·정비 체크", async () => {
    expect(await confirm({ row_id: ROW, repair_id: R1, technician: " 직원가 ", hours: 606, prep_key: "check" })).toEqual({ repair_id: R1, filled: true, fill_skipped: false });
    expect((await q("SELECT technician, operating_hours AS h FROM public.repairs WHERE id = $1", [R1]))[0]).toEqual({ technician: "직원가", h: 606 });
    expect((await q("SELECT repair_id, is_finalized AS f, converted_at IS NOT NULL AS c, customer_name AS n FROM public.operation_repair_drafts"))).toEqual([{ repair_id: R1, f: true, c: true, n: "재고 중고" }]);
    const prep = await one<{ k: string; done_at: string | null }[]>("SELECT prep_checks AS r FROM public.operation_rows WHERE id = $1", [ROW]);
    expect(prep.map((x) => [x.k, !!x.done_at])).toEqual([["check", true], ["wash", false]]);
    // 한 번 더 눌러도 그대로
    expect((await confirm({ row_id: ROW, repair_id: R1 })).filled).toBe(false);
  });

  it("이미 적힌 기사·시간은 바꾸지 않고, 현황판에 적어 둔 내용도 지우지 않는다", async () => {
    await q("INSERT INTO public.operation_repair_drafts (branch, row_index, customer_name, description, operating_hours) VALUES ('강진', 10, '재고 중고', '메모', 606)");
    expect(await confirm({ row_id: ROW, repair_id: R2, technician: "직원가", hours: 606 })).toEqual({ repair_id: R2, filled: false, fill_skipped: false });
    expect((await q("SELECT technician, operating_hours AS h FROM public.repairs WHERE id = $1", [R2]))[0]).toEqual({ technician: "직원다", h: 600 });
    expect((await q("SELECT description, repair_id FROM public.operation_repair_drafts"))).toEqual([{ description: "메모", repair_id: R2 }]);
  });

  it("다른 기계의 수리, 손님 수리, 이미 다른 데 이어진 수리는 거절한다", async () => {
    await q("UPDATE public.repairs SET machine_id = $1 WHERE id = $2", [OTHER, R2]);
    await expect(confirm({ row_id: ROW, repair_id: R2 })).rejects.toThrow("이 작업의 기계에 한 재고 수리가 아니에요");
    await q("UPDATE public.repairs SET machine_id = $1 WHERE id = $2", [M, R2]);
    await confirm({ row_id: ROW, repair_id: R1 });
    await expect(confirm({ row_id: ROW, repair_id: R2 })).rejects.toThrow("이미 다른 수리로 확인했어요");
    await expect(confirm({ row_id: ROW2, repair_id: R1 })).rejects.toThrow("다른 작업과 이미 이어져 있어요");
    await q("UPDATE public.operation_rows SET machine_id = NULL WHERE id = $1", [ROW2]);
    await expect(confirm({ row_id: ROW2, repair_id: R2 })).rejects.toThrow("재고 기계와 이어진 작업이 아니에요");
    await q("UPDATE public.repairs SET stock_repair = false WHERE id = $1", [R2]);
  });

  it("이어 둔 수리를 지우면 확인도 풀린다", async () => {
    await confirm({ row_id: ROW, repair_id: R1 });
    await q("DELETE FROM public.repairs WHERE id = $1", [R1]);
    expect(await one("SELECT repair_id AS r FROM public.operation_repair_drafts")).toBeNull();
  });
});
