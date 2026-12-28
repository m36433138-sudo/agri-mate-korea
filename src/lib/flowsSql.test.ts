import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";

const states = (r: Row) => Object.fromEntries(r.steps.map((s: Row) => [s.key, s.state]));
const step = (r: Row, k: string) => r.steps.find((s: Row) => s.key === k);

describe.skipIf(!hasFullDb)("순서대로 하기 · 기한 모으기 바탕 (0138)", () => {
  let db: FullDb;
  let run: string;
  const state = async (u = CLERK) => (await db.as(u, "SELECT flow_refresh($1) s", [run]))[0].s as Row;
  const mark = async (key: string, opts: { mark?: string; note?: string; on?: string; hash?: string } = {}) =>
    (await db.as(CLERK, "SELECT flow_mark($1, $2, $3, $4, $5, $6) s", [run, key, opts.hash ?? step(await state(), key).hash, opts.mark ?? "confirm", opts.note ?? null, opts.on ?? null]))[0].s as Row;

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "view_accounting");
    await db.exec("UPDATE ledger_settings SET switch_date = '2026-01-01' WHERE id = 1; INSERT INTO ledger_settings (id, switch_date) SELECT 1, '2026-01-01' WHERE NOT EXISTS (SELECT 1 FROM ledger_settings);");
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("같은 일은 하나만 생기고, 권한 없는 사람은 못 열고 못 본다", async () => {
    run = (await db.as(CLERK, "SELECT flow_open('month_close', '2026-02', '2026년 2월 마감') id"))[0].id;
    expect((await db.as(ADMIN, "SELECT flow_open('month_close', '2026-02', '또') id"))[0].id).toBe(run);
    expect(await db.refused(() => db.as(STAFF, "SELECT flow_open('month_close', '2026-02', 'x')"))).toContain("권한");
    expect(await db.refused(() => db.as(STAFF, "SELECT flow_state($1)", [run]))).toContain("권한");
    expect(await db.refused(() => db.as(ADMIN, "SELECT * FROM flow_marks"))).toContain("permission denied");
    expect(await db.refused(() => db.as(ADMIN, "SELECT _flow_facts('month_close', '2026-02', null)"))).toContain("permission denied");
    expect(await db.refused(() => db.as(CLERK, "SELECT flow_open('month_close', '2월', 'x')"))).toContain("몇 월");
    expect(await db.refused(() => db.as(ADMIN, "SELECT flow_open('nothing', '1', 'x')"))).toContain("권한");
  });

  it("남은 것이 없으면 저절로 끝나고, 사람은 순서대로 확인한다", async () => {
    expect(states(await state())).toEqual({ bank: "done", missing: "ready", papers: "waiting", close: "waiting", send: "waiting" });
    expect(await db.refused(() => mark("papers"))).toContain("앞 단계");
    expect(await db.refused(() => mark("missing", { hash: "옛날" }))).toContain("숫자가 바뀌었어요");
    expect(states(await mark("missing"))).toMatchObject({ missing: "done", papers: "ready" });
    expect(step(await state(), "missing").mark.by).toBe("직원B");
  });

  it("확인한 뒤 숫자가 바뀌면 다시 묻는다", async () => {
    await db.exec("INSERT INTO onsite_visits (id, customer_name, status, scheduled_on, completed_on) VALUES ('" + uid(71) + "', '고객가', '완료', '2026-02-10', '2026-02-10')");
    const s = await state();
    expect(step(s, "missing").state).toBe("stale");
    expect(step(s, "missing").facts.onsite).toBe(1);
    expect(states(await mark("missing"))).toMatchObject({ missing: "done", papers: "ready" });
  });

  it("마감은 관리자만, 마감하면 저절로 끝나고 마지막은 날짜와 함께 적는다", async () => {
    await mark("papers");
    expect(step(await state(), "close").state).toBe("blocked");
    expect(step(await state(ADMIN), "close").state).toBe("ready");
    const close = step(await state(ADMIN), "close").hash;
    expect(await db.refused(() => db.as(ADMIN, "SELECT flow_mark($1, 'close', $2)", [run, close]))).toContain("저절로");
    await db.as(ADMIN, "SELECT set_accounting_close('2026-02-28', null)");
    expect(states(await state())).toMatchObject({ close: "done", send: "ready" });
    const done = await mark("send", { mark: "outside", on: "2026-03-05", note: "이메일로 보냄" });
    expect(done.status).toBe("done");
    expect(step(done, "send").mark.done_on).toBe("2026-03-05");
  });

  it("되돌리기는 이유가 있어야 하고 뒤에서부터 한다", async () => {
    const undo = (k: string, why: string) => db.as(CLERK, "SELECT flow_undo($1, $2, $3) s", [run, k, why]);
    expect(await db.refused(() => undo("send", ""))).toContain("이유");
    expect(((await undo("send", "다른 파일을 보냄"))[0].s as Row).status).toBe("doing");
    expect(await db.refused(() => undo("missing", "다시 볼게요"))).toContain("flow_later:close");
    expect(await db.refused(() => undo("close", "다시 볼게요"))).toContain("그 화면에서");
    // 그 화면에서 다시 열면 순서도 따라온다
    await db.as(ADMIN, "SELECT set_accounting_close(null, '고칠 것이 있어요')");
    expect(states(await state(ADMIN)).close).toBe("ready");
  });

  it("첫 화면은 하던 것과 시작할 것을 나눠 보여 주고, 그만둔 것은 다시 열 수 있다", async () => {
    const board = async () => (await db.as(CLERK, "SELECT flow_board() b"))[0].b as Row[];
    let k = (await board()).find((x) => x.key === "month_close")!;
    expect(k.runs.map((r: Row) => r.subject)).toEqual(["2026-02"]);
    expect(k.suggest[0].subject).toBe("2026-01");
    expect(k.suggest.some((s: Row) => s.subject === "2026-02")).toBe(false);
    expect(await db.refused(() => db.as(CLERK, "SELECT flow_cancel($1, '')", [run]))).toContain("이유");
    await db.as(CLERK, "SELECT flow_cancel($1, '잘못 열었어요')", [run]);
    k = (await board()).find((x) => x.key === "month_close")!;
    expect(k.runs).toHaveLength(0);
    expect(k.suggest.some((s: Row) => s.subject === "2026-02")).toBe(true);
    expect(((await db.as(STAFF, "SELECT flow_board() b"))[0].b as Row[])).toHaveLength(0);
  });

  it("기한은 볼 수 있는 사람에게만 모이고, 아침 알림은 사람마다 한 통", async () => {
    // 다른 업무가 나중에 더한 기한(세무 달력 등)은 그 업무의 시험에서 본다
    await db.exec("UPDATE due_sources SET is_active = false WHERE key NOT IN ('item', 'vehicle', 'loan', 'loan_interest', 'purchase', 'bill', 'promise')");
    await db.exec(`INSERT INTO assets_vehicles (name, status, inspection_due) VALUES ('차량가', '사용중', (now() AT TIME ZONE 'Asia/Seoul')::date + 3);
      INSERT INTO due_items (title, area, audience, legal_on, due_on) VALUES ('서류 내기', '사내', 'staff', current_date, (now() AT TIME ZONE 'Asia/Seoul')::date + 1),
        ('대표만 볼 것', '사내', 'admin', current_date, (now() AT TIME ZONE 'Asia/Seoul')::date + 1)`);
    const feed = async (u: string) => (await db.as(u, "SELECT title, days FROM due_feed(14)")).map((r) => r.title);
    expect(await feed(ADMIN)).toEqual(["대표만 볼 것", "서류 내기", "정기검사 · 차량가"]);
    expect(await feed(STAFF)).toEqual(["서류 내기"]);
    expect(await db.refused(() => db.as(ADMIN, "SELECT * FROM claim_due_digest()"))).toContain("permission denied");
    const digest = await db.as(null, "SELECT * FROM claim_due_digest()", [], "service_role");
    expect(digest.find((d) => d.user_id === ADMIN)?.n).toBe(2); // 차량은 아직 예전 알림이 맡는다
    expect(digest.find((d) => d.user_id === STAFF)?.titles).toEqual(["서류 내기"]);
    expect(await db.as(null, "SELECT * FROM claim_due_digest()", [], "service_role")).toHaveLength(0);
  });
});
