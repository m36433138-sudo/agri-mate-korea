import { it } from "vitest";
import { openFullDb } from "@/test/fullDb";
import { writeFileSync } from "node:fs";
it("dump", async () => {
  const db = await openFullDb();
  const names = (process.env.FN ?? "").split(",");
  let out = "";
  for (const n of names) for (const r of await db.q("select pg_get_functiondef(p.oid) d, p.proacl::text acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname like $1", [n])) out += r.d + ";\n-- ACL " + r.acl + "\n\n";
  const tabs = (process.env.TB ?? "").split(",").filter(Boolean);
  for (const t of tabs) {
    out += `\n== ${t}\n`;
    for (const r of await db.q("select a.attname, format_type(a.atttypid,a.atttypmod) t, a.attnotnull nn, pg_get_expr(d.adbin,d.adrelid) df from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=$1::regclass and a.attnum>0 and not a.attisdropped order by a.attnum", ["public."+t])) out += `${r.attname} ${r.t}${r.nn?" NN":""}${r.df?" = "+r.df:""}\n`;
    for (const r of await db.q("select conname, pg_get_constraintdef(oid) d from pg_constraint where conrelid=$1::regclass", ["public."+t])) out += `  C ${r.conname}: ${r.d}\n`;
    for (const r of await db.q("select pg_get_triggerdef(oid) d from pg_trigger where tgrelid=$1::regclass and not tgisinternal", ["public."+t])) out += `  T ${r.d}\n`;
    for (const r of await db.q("select indexdef d from pg_indexes where schemaname='public' and tablename=$1", [t])) out += `  I ${r.d}\n`;
    for (const r of await db.q("select policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname='public' and tablename=$1", [t])) out += `  P ${r.policyname} ${r.cmd} ${r.roles} USING ${r.qual} CHECK ${r.with_check}\n`;
    for (const r of await db.q("select c.relacl::text a from pg_class c where oid=$1::regclass", ["public."+t])) out += `  ACL ${r.a}\n`;
  }
  if (process.env.SQ) for (const r of await db.q(process.env.SQ)) out += JSON.stringify(r) + "\n";
  writeFileSync(process.env.OUT!, out);
  await db.close();
}, 60000);
