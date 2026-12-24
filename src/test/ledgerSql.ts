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

/** 기계 판매에 필요한 표 (운영과 같은 칸 가운데 함수들이 쓰는 것만) */
const TABLES = `
CREATE TYPE public.app_role AS ENUM ('admin', 'employee');
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${BOSS}' $$;
CREATE FUNCTION public.has_permission(u uuid, p text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${BOSS}' $$;
CREATE FUNCTION public.can_manage_used() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.no_used', true), '') <> 'on' $$;
CREATE FUNCTION public._trash_block_reason(p bigint) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
CREATE SCHEMA storage; CREATE TABLE storage.objects (bucket_id text, name text);
ALTER TABLE public.customers ADD phone text, ADD phone2 text, ADD address text;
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
ALTER TABLE public.part_sales ADD branch text DEFAULT '장흥', ADD subtotal bigint DEFAULT 0, ADD total_amount bigint DEFAULT 0, ADD payment_mode text DEFAULT 'unpaid', ADD paid_amount bigint DEFAULT 0;
ALTER TABLE public.part_sale_items ADD branch text DEFAULT '장흥', ALTER id SET NOT NULL;
ALTER TABLE public.inventory ADD updated_at timestamptz DEFAULT now();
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
CREATE TRIGGER f3 AFTER UPDATE OF amount ON public.finance_records FOR EACH ROW WHEN (OLD.source_type IS DISTINCT FROM 'ledger' AND OLD.customer_id IS NOT DISTINCT FROM NEW.customer_id AND OLD.amount IS DISTINCT FROM NEW.amount) EXECUTE FUNCTION public.finance_records_manual_sync_trg();
CREATE TRIGGER part_sale_items_inventory AFTER INSERT OR DELETE ON public.part_sale_items FOR EACH ROW EXECUTE FUNCTION public.apply_part_sale_item_to_inventory();
CREATE TRIGGER trg_part_sale_items_ledger AFTER INSERT OR UPDATE OR DELETE ON public.part_sale_items FOR EACH ROW EXECUTE FUNCTION public.part_sale_items_ledger_trg();
CREATE TRIGGER h2 AFTER INSERT ON public.machine_sales_history FOR EACH ROW WHEN (NEW.event_type = 'return') EXECUTE FUNCTION public.machine_sale_costs_on_return();
${["repairs", "part_sales", "finance_payments", "finance_records", "machines", "used_listings", "machine_sales_history", "machine_sale_costs"]
    .map((t) => `CREATE TRIGGER trg_trash_capture AFTER DELETE ON public.${t} FOR EACH ROW EXECUTE FUNCTION public.trash_capture();`).join("\n")}
`;

/** 기계 판매·부품 판매·재고까지, 0131까지 깔린 임시 DB */
export async function openTradeDb(): Promise<{ q: Q; exec: (sql: string) => Promise<unknown> }> {
  const db = await openLedgerDb();
  await db.exec(TABLES);
  for (const [f, names] of Object.entries({
    "0099_machine_kind_mount_merge": ["machine_kind_for", "machines_kind_mount", "machines_units_follow", "used_listings_stamp", "sell_machine", "cancel_machine_sale", "set_machine_sale_date"],
    "0064_used_prev_owner": ["machines_used_listing"], "0083_stock_machine_board_location": ["machines_storage_location_clear"], "0077_machine_cost_sheet": ["machine_sale_costs_on_return"],
    "0097_audit_urgent_fixes": ["trade_in_machine"], "0067_ledger_book": ["ledger_post_history", "machine_history_ledger_trg", "delete_ledger_slip", "delete_customer_payment", "part_sale_items_ledger_trg", "_refresh_all_customer_accounts"], "0018_create_part_sales": ["apply_part_sale_item_to_inventory"],
    "0071_customer_family": ["post_ledger_slip", "finance_records_into_account_trg"], "0075_manual_receivable_delete": ["delete_manual_receivable"], "0086_mount_stock_attachment": ["trash_capture"],
    "0116_loans": ["_trash_priority"], "0080_trash_restore": ["restore_deleted"],
  })) for (const n of names) await db.exec(`SET check_function_bodies = off; ${fn(f, n)}`);
  await db.exec(TRIGGERS);
  await db.exec(readFileSync("drizzle/migrations/0126_ledger_deletes.sql", "utf8"));
  await db.exec(readFileSync("drizzle/migrations/0127_machine_trade_fix.sql", "utf8"));
  await db.exec(readFileSync("drizzle/migrations/0128_ledger_line_edit.sql", "utf8"));
  await db.exec(readFileSync("drizzle/migrations/0131_trade_in_links.sql", "utf8"));
  return db;
}
