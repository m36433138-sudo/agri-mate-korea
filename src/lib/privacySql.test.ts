import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { todayKst } from "@/lib/kstDate";
import { addDays } from "@/lib/due";

const today = todayKst();
const plus = (n: number) => addDays(today, n);

describe.skipIf(!hasFullDb)("개인정보 정리 (0153)", () => {
  let db: FullDb;
  const call = async (u: string, fn: string, ...a: unknown[]) => (await db.as(u, `SELECT ${fn}(${a.map((_, i) => `$${i + 1}`).join(", ")}) r`, a))[0].r as Row;
  const list = async (k: string) => (await call(ADMIN, "privacy_list", k)) as unknown as Row[];
  const purge = (k: string, ids: string[], n = ids.length, why = "기간이 지남") => call(ADMIN, "privacy_purge", k, ids, n, why);
  const past = async (k: string) => ((await call(ADMIN, "privacy_home")).items as Row[]).find((i) => i.key === k)!.past as number;
  const count = async (t: string) => Number((await db.q(`SELECT count(*) n FROM ${t}`))[0].n);

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_documents", "manage_documents");
    await db.q(`INSERT INTO technician_locations (technician_name, action, latitude, longitude, created_at) SELECT '직원C', 'clock_in', 34.6, 126.9, d FROM (VALUES (now() - interval '200 days'), (now() - interval '200 days'), (now() - interval '5 days')) v(d)`);
    await db.q("INSERT INTO customers (id, name, phone) VALUES ($1, '고객가', '010-0000-1111'), ($2, '고객나', '010-0000-2222')", [uid(901), uid(902)]);
    await db.q("INSERT INTO customer_private (customer_id, resident_enc, resident_masked) VALUES ($1, 'x'::bytea, '900101-1******'), ($2, 'x'::bytea, '900101-1******')", [uid(901), uid(902)]);
    await db.q("INSERT INTO ai_chats (id, user_id, user_name, title, last_at) VALUES ($1, $2, '직원C', '옛 질문', now() - interval '400 days'), ($3, $2, '직원C', '새 질문', now())", [uid(911), STAFF, uid(912)]);
    await db.q("INSERT INTO fingerprint_days (employee_name, branch, work_date, stamps) VALUES ('직원C', '장흥', $1, '{08:00}'), ('옛사람', '장흥', $1, '{08:00}'), ('옛사람', '장흥', $2, '{08:00}')", [plus(-1500), plus(-10)]);
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("관리자만 보고 지운다. 아무것도 저절로 지워지지 않는다", async () => {
    for (const u of [CLERK, STAFF, GONE, GUEST]) {
      for (const f of [() => call(u, "privacy_home"), () => call(u, "privacy_list", "location_old"), () => call(u, "privacy_purge", "location_old", ["x"], 1, "이유"), () => call(u, "set_privacy_item", "location_old", 30, "대표"), () => call(u, "set_resident_purpose", uid(901), "x")])
        expect(await db.refused(f)).toContain("관리자만");
    }
    for (const t of ["privacy_items", "privacy_runs", "privacy_processors"]) expect(await db.refused(() => db.as(ADMIN, `SELECT * FROM ${t}`)), t).toContain("permission denied");
    const before = await count("technician_locations");
    const h = await call(ADMIN, "privacy_home");
    expect(h.items).toHaveLength(21);
    expect((h.items as Row[]).every((i) => i.action !== "pick" || typeof i.past === "number")).toBe(true);
    expect(await count("technician_locations")).toBe(before);
    expect((await db.q("SELECT count(*) n FROM cron.job WHERE command ~ 'privacy|_doc_destroy'").catch(() => [{ n: 0 }]))[0].n == 0).toBe(true);
  });

  it("고른 개수를 다시 적고 이유를 적어야 지워지고, 기간이 안 지난 것은 남는다", async () => {
    const rows = await list("location_old");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: "직원C", n: 2, ok: true });
    expect(await db.refused(() => purge("location_old", [rows[0].id], 3))).toContain("개수가 고른 개수와 달라요");
    expect(await db.refused(() => purge("location_old", [rows[0].id], 1, ""))).toContain("왜 지우는지");
    expect(await db.refused(() => purge("location_old", []))).toContain("골라 주세요");
    expect(await db.refused(() => purge("location_old", ["직원C|" + today.slice(0, 7)]))).toContain("지울 수 있는 것이 없어요");
    expect(await db.refused(() => purge("customers", [uid(901)]))).toContain("여기서는 지울 수 없는");
    expect(await db.refused(() => purge("audit", ["1"]))).toContain("여기서는 지울 수 없는");
    expect((await purge("location_old", [rows[0].id])).removed).toBe(2);
    expect(await count("technician_locations")).toBe(1);
    expect(await past("location_old")).toBe(0);
    const run = ((await call(ADMIN, "privacy_home")).runs as Row[])[0];
    expect(run).toMatchObject({ title: "옛 출퇴근 위치", removed: 2, reason: "기간이 지남" });
    expect(JSON.stringify(run)).not.toContain("직원C"); // 지운 기록에 누구 것인지 남기지 않는다
  });

  it("주민번호: 쓰는 까닭을 적은 것은 못 지우고, 지우면 휴지통·변경 기록에도 안 남는다", async () => {
    expect(await past("customer_resident")).toBe(2);
    await call(ADMIN, "set_resident_purpose", uid(902), "보조사업 서류");
    expect(await past("customer_resident")).toBe(1);
    const trash = await count("deleted_rows");
    expect((await purge("customer_resident", [uid(901), uid(902)])).skipped).toBe(1);
    expect((await db.q("SELECT customer_id FROM customer_private")).map((r) => r.customer_id)).toEqual([uid(902)]);
    expect((await db.q("SELECT action FROM customer_private_access_log WHERE customer_id = $1", [uid(901)]))[0].action).toBe("clear");
    expect(await count("deleted_rows")).toBe(trash);
    expect((await list("customer_resident")).map((r) => `${r.label} ${r.sub}`).join()).not.toMatch(/\d{6}-\d/);
  });

  it("다니는 직원의 지문 도장은 안 나오고, 퇴사한 사람의 3년 지난 것만 나온다", async () => {
    expect((await list("fingerprint")).map((r) => r.label)).toEqual(["옛사람"]);
    expect((await purge("fingerprint", (await list("fingerprint")).map((r) => r.id))).removed).toBe(1);
    expect(await count("fingerprint_days")).toBe(2);
  });

  it("기간은 법에서 정한 것보다 짧게 못 정한다", async () => {
    expect(await db.refused(() => call(ADMIN, "set_privacy_item", "fingerprint", 365, "대표"))).toContain("1095일보다 짧게는");
    expect(await db.refused(() => call(ADMIN, "set_privacy_item", "quote_resident", 365, "대표"))).toContain("기간을 정할 수 없는");
    expect(await db.refused(() => call(ADMIN, "set_privacy_item", "ai_chats", 100, ""))).toContain("누가 정했는지");
    expect((await call(ADMIN, "set_privacy_item", "ai_chats", 500, "대표")).keep_days).toBe(500);
    expect(await past("ai_chats")).toBe(0);
    await call(ADMIN, "set_privacy_item", "ai_chats", 365, "대표");
    expect((await purge("ai_chats", [uid(911), uid(912)])).removed).toBe(1);
  });

  it("보관 기간이 지난 서류·서명 문서만 나오고, 지우면 파일 자리를 돌려준다", async () => {
    await db.q("INSERT INTO companies (company_name, is_default) VALUES ('법인가(주)', true)");
    const company = (await db.q("SELECT id FROM companies LIMIT 1"))[0].id;
    await db.q("INSERT INTO company_documents (id, kind, title, issued_on, closed_on) VALUES ($1, 'rent', '옛 계약', '2000-01-01', '2005-01-01'), ($2, 'rent', '요즘 계약', '2025-01-01', '2026-01-01'), ($3, 'rent', '다툼 계약', '2000-01-01', '2005-01-01')", [uid(921), uid(922), uid(923)]);
    await db.q("UPDATE company_documents SET legal_hold = true, hold_reason = '다툼' WHERE id = $1", [uid(923)]);
    const path = `d/${uid(921)}/${uid(5921)}.pdf`;
    await db.q("INSERT INTO storage.objects (bucket_id, name, created_at) VALUES ('company-docs', $1, now() - interval '9 days')", [path]);
    await db.q("INSERT INTO doc_files (owner_type, owner_id, path) VALUES ('doc', $1, $2)", [uid(921), path]);
    expect((await list("staff_docs")).map((r) => r.label)).toEqual(["옛 계약"]);
    expect(await past("orphan_files")).toBe(0);
    expect((await purge("staff_docs", [uid(921), uid(922), uid(923)])).paths).toEqual([path]);
    expect(await count("company_documents")).toBe(2);
    expect(await past("orphan_files")).toBe(1); // 화면이 파일을 못 지웠으면 여기에 다시 나온다
    // 서명 문서: 10년이 지난 것만
    const png = "data:image/png;base64," + "A".repeat(400);
    for (const n of [931, 932]) {
      await db.as(ADMIN, "SELECT save_signed_doc($1)", [JSON.stringify({ id: uid(n), template: "keep", company_id: company, customer_id: uid(901), data: { "맡은 물건": "트랙터", "맡은 까닭": "수리", "맡은 날": today } })]);
      await db.as(ADMIN, "SELECT sign_doc($1)", [JSON.stringify({ id: uid(n), rev: 1, how: "화면", read: 9, signer_name: "고객가", signature: png })]);
    }
    await db.exec("ALTER TABLE signed_docs DISABLE TRIGGER signed_docs_lock");
    await db.q("UPDATE signed_docs SET signed_at = now() - interval '11 years' WHERE id = $1", [uid(931)]);
    await db.exec("ALTER TABLE signed_docs ENABLE TRIGGER signed_docs_lock");
    expect((await purge("signed_docs", [uid(931), uid(932)])).removed).toBe(1);
    expect((await db.q("SELECT id FROM signed_docs")).map((r) => r.id)).toEqual([uid(932)]);
    expect(await db.refused(() => db.q("DELETE FROM signed_docs"))).toContain("지울 수 없어요"); // 잠금은 그 한 번만 풀린다
  });

  it("맡긴 곳 목록을 고친다", async () => {
    await call(ADMIN, "save_privacy_processor", JSON.stringify({ id: uid(941), name: "노무사 사무실", work: "계약서 검토", data: "직원 이름", place: "국내", contract: true }));
    expect(((await call(ADMIN, "privacy_home")).processors as Row[]).map((p) => p.name)).toContain("노무사 사무실");
    expect(await db.refused(() => call(ADMIN, "save_privacy_processor", JSON.stringify({ id: uid(942), name: "가" })))).toContain("맡긴 곳");
  });
});
