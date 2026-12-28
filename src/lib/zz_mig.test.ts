import { it } from "vitest";
import { readFileSync } from "node:fs";
import { appendFileSync, writeFileSync } from "node:fs";
const F = "/tmp/claude-0/s/444237968575/scratchpad/bankpkg/mig.txt";
const out = (...a: unknown[]) => appendFileSync(F, a.map(String).join(" | ") + "\n");
import { openFullDb } from "@/test/fullDb";
it("m", async () => {
  writeFileSync(F, "");
  const db = await openFullDb({ upTo: 142 });
  const s = readFileSync("drizzle/migrations/0143_bank_money_places.sql", "utf8");
  try { await db.exec(s); out("OK"); } catch (e) { const x = e as any; out(x.message, x.where, x.position, x.internalPosition, x.internalQuery?.slice(0, 300)); if (x.position) out(s.slice(Math.max(0, x.position - 300), +x.position + 200)); }
  await db.close();
}, 120000);
