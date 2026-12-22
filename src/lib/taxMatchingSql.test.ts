/**
 * 0121_tax_matching.sql 을 임시 Postgres(PGlite)에서 돌려 보는 시험 (taxInvoicesSql.test.ts 와 같이 .pgtmp 에 받아 두었을 때만).
 * 표는 함수가 읽는 칸만 만들고, 이름·번호는 모두 지어낸 것.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const LIB = resolve(".pgtmp/node_modules/@electric-sql/pglite/dist/index.js");
const DIR = "drizzle/migrations";
const read = (n: string) => readFileSync(`${DIR}/${readdirSync(DIR).find((f) => f.startsWith(n))}`, "utf8");
const fn = (file: string, name: string) => read(file).match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?AS \\$\\$[\\s\\S]*?\\$\\$;`))![0];
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const NAMES: Record<number, string> = { 1: "고객가", 2: "고객나(가마을)", 3: "고객나(나마을)", 4: "대표다", 5: "고객라(돌산)", 6: "고객마", 7: "고객바", 8: "고객사" };

const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT ''${id(99)}''::uuid';
CREATE TABLE public.flags (acc boolean, bank boolean, closed date); INSERT INTO public.flags VALUES (true, true, NULL);
CREATE FUNCTION public._can_view_accounting() RETURNS boolean LANGUAGE sql AS 'SELECT acc FROM public.flags';
CREATE FUNCTION public._can_manage_tax_invoices() RETURNS boolean LANGUAGE sql AS 'SELECT acc FROM public.flags';
CREATE FUNCTION public._can_view_bank() RETURNS boolean LANGUAGE sql AS 'SELECT bank FROM public.flags';
CREATE FUNCTION public.ledger_switch_date() RETURNS date LANGUAGE sql AS 'SELECT date ''2026-12-01''';
CREATE FUNCTION public._tax_open_check(p_date date, p_what text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF p_date <= (SELECT closed FROM public.flags) THEN RAISE EXCEPTION '마감한 기간이에요'; END IF; END $$;
CREATE TABLE public.companies (id uuid, company_name text, business_number text);
CREATE TABLE public.customers (id uuid PRIMARY KEY, name text, address text, email text, business_number text, bill_to uuid);
CREATE TABLE public.vendors (id uuid PRIMARY KEY, name text, representative text);
CREATE TABLE public.employees (name text);
CREATE TABLE public.counterparty_aliases (alias_norm text, customer_id uuid, vendor_id uuid);
CREATE TABLE public.ledger_entries (customer_id uuid, for_customer_id uuid, book text, entry_date date, kind text, item_name text, total_amount bigint DEFAULT 0, paid_amount bigint DEFAULT 0, supply_amount bigint, vat_amount bigint, tax_type text);
CREATE TABLE public.bank_transactions (id uuid PRIMARY KEY, direction text, tx_date date, amount bigint, counterparty text, description text, memo text, match_status text DEFAULT 'pending', match_type text);
CREATE TABLE public.bank_tx_allocations (transaction_id uuid, customer_id uuid, vendor_id uuid);
CREATE TABLE public.tax_invoices (id uuid PRIMARY KEY, direction text, tax_type text DEFAULT '영세', write_date date, counterparty_name text, counterparty_ceo text, counterparty_id_type text DEFAULT 'resident_masked', counterparty_biz_no text,
  customer_id uuid, vendor_id uuid, supply_amount bigint DEFAULT 0, vat_amount bigint DEFAULT 0, total_amount bigint, is_modified boolean DEFAULT false, reconcile_status text DEFAULT 'unmatched');
INSERT INTO public.companies VALUES ('${id(90)}', '우리회사', '111-11-11111'), ('${id(91)}', '우리회사지점', '222-22-22222');
INSERT INTO public.employees VALUES ('직원가');
INSERT INTO public.vendors VALUES ('${id(31)}', '업체가', '사장가'), ('${id(32)}', '아주긴이름의업체나주식회사', NULL);
${Object.entries(NAMES).map(([n, name]) => `INSERT INTO public.customers (id, name) VALUES ('${id(Number(n))}', '${name}');`).join("\n")}
`;
type Cand = { id: string; via: string[]; active: number; same: number; deposits: number; pay_on: string | null };
type Hint = { name: string; level: string; pick: string | null; n: number; total: number; invoices: { id: string }[]; cands: Cand[] };
type Cash = { parties: { key: string; name: string; customer_id: string | null; invoices: { total: number }[] }[]; txs: { id: string; key: string; how: string; many: boolean; staff: boolean; own: boolean }[] };

describe.skipIf(!existsSync(LIB))("0121 세금계산서 맞추기 SQL (임시 Postgres)", () => {
  let q: (sql: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
  const inv = (n: number, dir: string, on: string, name: string, total: number, extra: Record<string, unknown> = {}) => {
    const row = { id: id(1000 + n), direction: dir, write_date: on, counterparty_name: name, total_amount: total, ...extra };
    return q(`INSERT INTO public.tax_invoices (${Object.keys(row).join(",")}) VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
  };
  const led = (c: number, on: string, kind: "sale" | "payment", amt: number) => q(`INSERT INTO public.ledger_entries (customer_id, book, entry_date, kind, ${kind === "sale" ? "total_amount" : "paid_amount"}) VALUES ($1,'new',$2,$3,$4)`, [id(c), on, kind, amt]);
  const tx = (n: number, dir: string, on: string, name: string, amt: number, type: string | null = null) => q("INSERT INTO public.bank_transactions (id, direction, tx_date, counterparty, amount, match_type) VALUES ($1,$2,$3,$4,$5,$6)", [id(2000 + n), dir, on, name, amt, type]);
  const hints = async () => new Map(((await q("SELECT public.tax_customer_hints('2026-01-01','2026-11-30') j"))[0].j as Hint[]).map((h) => [h.invoices[0].id, h]));
  const cash = async () => (await q("SELECT public.tax_cash_match('2026-01-01','2026-12-31') j"))[0].j as Cash | null;

  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(LIB).href);
    const db = new PGlite();
    q = async (sql, p) => (await db.query(sql, p)).rows;
    await db.exec(BASE + fn("0107", "_bank_norm_name") + fn("0114", "_tax_biz_digits"));
    await db.exec(read("0121"));
    await db.exec(read("0121")); // 두 번 돌려도 같아야 한다
    await inv(1, "sales", "2026-05-01", "고객가", 1000000);
    await inv(2, "sales", "2026-05-01", "고객나", 2000000);
    await inv(3, "sales", "2026-05-01", "다라영농조합법인", 3000000, { counterparty_ceo: "대표다", counterparty_id_type: "biz_no", counterparty_biz_no: "3333333333" });
    await inv(4, "sales", "2026-05-01", "농업회사법인돌산", 4000000, { counterparty_id_type: "biz_no", counterparty_biz_no: "4444444444" });
    await inv(5, "sales", "2026-05-01", "가족마", 5000000);
    await inv(6, "sales", "2026-05-01", "우리회사(지점)", 6000000, { counterparty_id_type: "biz_no", counterparty_biz_no: "2222222222" });
    await inv(7, "sales", "2026-05-01", "모르는사람", 7000000);
    await led(1, "2026-04-20", "sale", 1000000); await led(3, "2026-05-10", "payment", 2000000);
    await led(6, "2026-05-21", "payment", 5000000); await led(8, "2026-05-02", "sale", 7000000);
    await tx(1, "in", "2026-05-20", "가족마", 5000000);
    await tx(2, "in", "2026-05-20", "007-고객가", 1000000);
  });

  it("이름·괄호 속 이름·대표자·입금·금액으로 고객을 추천한다", async () => {
    const h = await hints();
    const pick = (n: number) => h.get(id(1000 + n))!.cands.map((c) => [c.id, c.via.join()]).sort();
    expect(pick(1)).toEqual([[id(1), "amount,name"]]);
    expect(pick(2)).toEqual([[id(2), "name"], [id(3), "name"]]);
    expect(h.get(id(1002))!.cands.find((c) => c.id === id(3))).toMatchObject({ active: 1, pay_on: "2026-05-10" });
    expect(pick(3)).toEqual([[id(4), "ceo"]]);
    expect(pick(4)).toEqual([[id(5), "part"]]);
    expect(pick(5)).toEqual([[id(6), "deposit"]]);
    expect(pick(7)).toEqual([[id(8), "amount"]]);
    const level = (n: number) => [h.get(id(1000 + n))!.level, h.get(id(1000 + n))!.pick];
    expect(level(1)).toEqual(["sure", id(1)]);
    expect(level(2)).toEqual(["sure", id(3)]); // 같은 이름 둘 중 입금 금액이 맞는 쪽
    expect(level(3)).toEqual(["likely", id(4)]);
    expect(level(5)).toEqual(["likely", id(6)]); // 이름이 다르면 입금이 맞아도 사람이 확인
    expect(level(7)).toEqual(["check", null]);
    expect(h.has(id(1006))).toBe(false); // 우리 사업장끼리
  });

  it("한꺼번에 정하면 빈 계산서만 채우고, 정한 고객은 같은 상대의 다음 계산서에 이어진다", async () => {
    const set = (rows: [number, number][]) => q("SELECT public.set_tax_invoice_customers($1::jsonb) n", [JSON.stringify(rows.map(([i, c]) => ({ invoice: id(1000 + i), customer: id(c) })))]);
    await expect(set([[1, 1], [1, 2]])).rejects.toThrow("두 번");
    await expect(set([[1, 77]])).rejects.toThrow("고객을 찾지 못했어요");
    expect((await set([[1, 1], [5, 6]]))[0].n).toBe(2);
    expect((await set([[1, 2], [4, 5]]))[0].n).toBe(1);
    expect((await q("SELECT customer_id FROM public.tax_invoices WHERE id = $1", [id(1001)]))[0].customer_id).toBe(id(1));
    await inv(8, "sales", "2026-08-01", "가족마", 500000);
    expect((await hints()).get(id(1008))!.cands.map((c) => [c.id, c.via.join()])).toEqual([[id(6), "known"]]);
    await q("UPDATE public.flags SET closed = '2026-05-31'");
    await expect(set([[3, 4]])).rejects.toThrow("마감");
    await q("UPDATE public.flags SET closed = NULL");
  });

  it("생년월일이 다른 같은 이름은 거래만으로 정하지 않는다", async () => {
    for (const [n, no] of [[30, "500101-1******"], [31, "800101-1******"]] as const) await inv(n, "sales", "2026-05-03", "고객바", 10000 + n, { counterparty_biz_no: no });
    await led(7, "2026-05-05", "sale", 1);
    const h = await hints();
    expect([h.get(id(1030))!.level, h.get(id(1031))!.level]).toEqual(["likely", "likely"]);
    await inv(32, "sales", "2026-05-04", "고객바", 555, { counterparty_biz_no: "500101-1******" });
    const g = (await hints()).get(id(1032))!;
    expect([g.n, g.total, g.pick]).toEqual([2, 10585, id(7)]);
    await q("DELETE FROM public.tax_invoices WHERE counterparty_name = '고객바'");
  });

  it("입금·출금의 상대를 찾아 계산서와 잇는다", async () => {
    await inv(20, "purchase", "2026-06-01", "업체가", 300000, { vendor_id: id(31), counterparty_id_type: "biz_no", counterparty_biz_no: "5555555555" });
    await inv(21, "purchase", "2026-06-01", "아주긴이름의업체나주식회사", 400000, { vendor_id: id(32) });
    await led(1, "2026-07-01", "payment", 123000);
    await tx(3, "in", "2026-07-01", "배우자가", 123000);
    await tx(4, "out", "2026-06-10", "사장가(업체가)", 300000);
    await tx(5, "out", "2026-06-10", "아주긴이름의업체", 400000);
    await tx(6, "out", "2026-06-10", "직원가", 100);
    await tx(7, "out", "2026-06-10", "우리회사", 100);
    await tx(8, "out", "2026-06-10", "업체가", 999, "internal_transfer");
    const r = (await cash())!;
    const t = new Map(r.txs.map((x) => [x.id, x]));
    expect(t.get(id(2002))).toMatchObject({ key: `c:${id(1)}`, how: "name", many: false });
    expect(t.get(id(2003))).toMatchObject({ key: `c:${id(1)}`, how: "ledger" });
    expect(t.get(id(2004))).toMatchObject({ key: `v:${id(31)}`, how: "name" });
    expect(t.get(id(2005))).toMatchObject({ key: `v:${id(32)}`, how: "cut" });
    expect(t.get(id(2006))).toMatchObject({ how: "none", staff: true, own: false });
    expect(t.get(id(2007))).toMatchObject({ how: "none", own: true });
    expect(t.has(id(2008))).toBe(false);
    expect(r.parties.find((p) => p.key === `v:${id(31)}`)).toMatchObject({ name: "업체가", invoices: [{ total: 300000 }] });
    expect(r.parties.some((p) => p.invoices.some((i) => i.total === 6000000))).toBe(false);
  });

  it("권한이 없으면 추천·저장은 막고, 통장 비교는 빈 값으로 숨긴다", async () => {
    await q("UPDATE public.flags SET acc = false");
    await expect(hints()).rejects.toThrow("권한");
    await expect(q("SELECT public.set_tax_invoice_customers('[]'::jsonb)")).rejects.toThrow("권한");
    expect(await cash()).toBeNull();
    await q("UPDATE public.flags SET acc = true");
  });
});
