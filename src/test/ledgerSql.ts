/** 거래 원장 SQL 시험 공통: 임시 Postgres(PGlite)에 까는 최소한의 표와, 마이그레이션에서 꺼낸 진짜 함수 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const LIB = resolve(".pgtmp/node_modules/@electric-sql/pglite/dist/index.js");
export const hasPglite = existsSync(LIB);
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const [A, B, C, BOSS, NOBODY] = [id(1), id(2), id(3), id(90), id(91)]; // 고객가, 법인나, 고객다, 직원
/** 마이그레이션에 있는 함수 본문을 그대로 꺼낸다 (마지막 정의) */
export const fn = (file: string, name: string) => {
  const sql = readFileSync(`drizzle/migrations/${file}.sql`, "utf8");
  const m = [...sql.matchAll(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${name}\\([\\s\\S]*?AS (\\$[a-z]*\\$)[\\s\\S]*?\\1;?`, "gi"))].pop();
  if (!m) throw new Error(`${file} ${name}`);
  return m[0].endsWith(";") ? m[0] : `${m[0]};`;
};
const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
CREATE FUNCTION public.is_staff(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u IS NOT NULL $$;
CREATE FUNCTION public._can_manage_receivables() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() = '${BOSS}' $$;
CREATE FUNCTION public._actor_name(u uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT '직원A'::text $$;
CREATE FUNCTION public.my_employee_name() RETURNS text LANGUAGE sql STABLE AS $$ SELECT '직원A'::text $$;
CREATE TABLE public.customers (id uuid PRIMARY KEY, name text, bill_to uuid, tax_type text NOT NULL DEFAULT '과세');
CREATE TABLE public.customer_legacy_codes (book text, code text, customer_id uuid, legacy_name text, PRIMARY KEY (book, code));
CREATE TABLE public.customer_merge_log (id uuid DEFAULT gen_random_uuid(), src_id uuid, dst_id uuid);
CREATE TABLE public.ledger_settings (id int PRIMARY KEY, switch_date date);
INSERT INTO public.ledger_settings VALUES (1, '2026-12-01');
CREATE TABLE public.ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE, source text NOT NULL DEFAULT 'mjsoft',
  source_key text NOT NULL UNIQUE, legacy_customer_code text, entry_date date NOT NULL, kind text NOT NULL, item_code text, item_name text NOT NULL DEFAULT '', spec text,
  quantity numeric, unit text, unit_price bigint NOT NULL DEFAULT 0, supply_amount bigint NOT NULL DEFAULT 0, vat_amount bigint NOT NULL DEFAULT 0, total_amount bigint NOT NULL DEFAULT 0,
  paid_amount bigint NOT NULL DEFAULT 0, discount_amount bigint NOT NULL DEFAULT 0, is_free boolean NOT NULL DEFAULT false, staff text, recorded_at timestamptz, imported_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(), book text NOT NULL DEFAULT 'new', origin_type text, origin_id uuid, stock_branch text, for_customer_id uuid, tax_type text);
CREATE TABLE public.finance_records (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), record_type text, source_type text, customer_id uuid, amount bigint DEFAULT 0, paid_amount bigint DEFAULT 0,
  is_paid boolean DEFAULT false, paid_date date, notes text, mj_balance bigint, merged_into uuid, created_at timestamptz DEFAULT now());
CREATE UNIQUE INDEX ON public.finance_records (customer_id) WHERE source_type = 'ledger';
CREATE TABLE public.finance_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), finance_id uuid, amount bigint, paid_date date, method text, notes text, is_discount boolean DEFAULT false,
  bank_account text, batch_id uuid, origin_type text, origin_id uuid);
CREATE TABLE public.bank_deposits (id uuid DEFAULT gen_random_uuid(), status text DEFAULT 'pending', deposited_at timestamptz, allocations jsonb);
CREATE TABLE public.machines (id uuid PRIMARY KEY, customer_id uuid, model_name text);
CREATE TABLE public.parts (id uuid PRIMARY KEY, part_number text, part_name text);
CREATE TABLE public.repairs (id uuid PRIMARY KEY, machine_id uuid, repair_date date, repair_content text, labor_cost int, total_cost int, is_free_service boolean, free_reason text,
  waived_amount bigint, stock_repair boolean DEFAULT false, bill_customer_id uuid);
CREATE TABLE public.repair_parts (id uuid DEFAULT gen_random_uuid(), repair_id uuid, part_id uuid, quantity numeric, unit_price numeric, updated_at timestamptz DEFAULT now());
CREATE TABLE public.part_sales (id uuid PRIMARY KEY, sale_date date, customer_id uuid, discount bigint DEFAULT 0);
CREATE TABLE public.part_sale_items (id uuid DEFAULT gen_random_uuid(), sale_id uuid, part_code text, part_name text, quantity int, unit_price bigint, created_at timestamptz DEFAULT now());
`;
const TRG = `
CREATE TRIGGER t1 AFTER INSERT OR UPDATE OR DELETE ON public.repairs FOR EACH ROW EXECUTE FUNCTION public.repairs_ledger_trg();
CREATE TRIGGER t2 BEFORE INSERT OR UPDATE ON public.repairs FOR EACH ROW EXECUTE FUNCTION public.repairs_bill_customer_norm();
CREATE TRIGGER t3 AFTER INSERT OR UPDATE OR DELETE ON public.part_sales FOR EACH ROW EXECUTE FUNCTION public.part_sales_ledger_trg();
CREATE TRIGGER t4 BEFORE INSERT ON public.finance_payments FOR EACH ROW EXECUTE FUNCTION public.finance_payments_before_trg();
CREATE TRIGGER t5 AFTER INSERT OR UPDATE OR DELETE ON public.finance_payments FOR EACH ROW EXECUTE FUNCTION public.finance_payments_after_trg();
CREATE TRIGGER t6 AFTER UPDATE ON public.finance_records FOR EACH ROW WHEN (OLD.source_type IS DISTINCT FROM 'ledger' AND OLD.customer_id IS DISTINCT FROM NEW.customer_id) EXECUTE FUNCTION public.finance_records_manual_sync_trg();
CREATE TRIGGER trg_ledger_entries_tax BEFORE INSERT OR UPDATE ON public.ledger_entries FOR EACH ROW EXECUTE FUNCTION public.ledger_entries_tax();
`;

export type Q = <T = Record<string, unknown>>(sql: string, p?: unknown[]) => Promise<T[]>;
/** 0125까지 깔린 임시 DB */
export async function openLedgerDb(): Promise<{ q: Q; exec: (sql: string) => Promise<unknown> }> {
  const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(LIB).href);
  const db = new PGlite();
  await db.exec(BASE);
  for (const [f, names] of Object.entries({
    "0067_ledger_book": ["ledger_switch_date", "mj_balances_before", "finance_payments_before_trg", "ledger_post_part_sale", "part_sales_ledger_trg", "finance_payments_after_trg"],
    "0071_customer_family": ["_bill_customer", "_ledger_line", "_refresh_customer_account", "ledger_post_payment"],
    "0075_manual_receivable_delete": ["finance_records_manual_sync_trg"],
    "0090_repair_bill_customer": ["ledger_post_repair", "repairs_ledger_trg", "repairs_bill_customer_norm"],
    "0101_tax_type": ["ledger_entries_tax"],
  })) for (const n of names) await db.exec(`SET check_function_bodies = off; ${fn(f, n)}`);
  await db.exec(TRG);
  await db.exec(readFileSync("drizzle/migrations/0125_ledger_moves.sql", "utf8"));
  return { q: async (sql, p) => (await db.query(sql, p)).rows, exec: (sql) => db.exec(sql) };
}
