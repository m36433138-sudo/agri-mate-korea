// @vitest-environment node
/** 기계 판매 마무리 (0154): 신고 줄 만들기, 판매 취소·되살리기, 권한, 두 번 누르기, 순서 틀 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, STAFF, hasFullDb, openFullDb, uid, type FullDb, type Row } from "@/test/fullDb";
import { addDaysKst, todayKst } from "@/lib/kstDate";

const T = todayKst(), D = (n: number) => addDaysKst(n);
const C = uid(501);
describe.skipIf(!hasFullDb)("기계 판매 마무리 (0154)", () => {
  let db: FullDb;
  const call = async (u: string, f: string, p: Row) => (await db.as(u, `SELECT ${f}($1::jsonb) r`, [JSON.stringify(p)]))[0].r as Row;
  const get = async (u: string, id: string) => (await db.as(u, "SELECT sale_closing($1) r", [id]))[0].r as Row;
  const machine = (id: string, model: string, cls = "이앙기", type = "새기계", more: Row = {}) =>
    db.q("INSERT INTO machines (id, model_name, serial_number, machine_type, classification, entry_date, manufacturer) VALUES ($1, $2, $3, $4, $5, $6, '얀마')", [id, model, more.serial ?? `S-${id.slice(-3)}`, type, cls, more.entry ?? D(-100)]);
  const sell = async (m: string, p: Row = {}) => call(CLERK, "sell_machine", { machine_id: m, sale_date: T, sale_price: 20_000_000, buyer: { mode: "existing", customer_id: C }, ...p });
  const hist = async (m: string, t = "sale") => (await db.q("SELECT id FROM machine_sales_history WHERE machine_id = $1 AND event_type = $2 ORDER BY created_at DESC LIMIT 1", [m, t]))[0]?.id as string;
  const filings = (m: string) => db.q("SELECT kind, status, event_on::text, due_on::text, history_id, filed_on::text, receipt_no FROM machine_filings WHERE machine_id = $1 ORDER BY kind", [m]);

  beforeAll(async () => {
    db = await openFullDb();
    await db.grant(CLERK, "add_machines", "edit_machines", "manage_receivables", "view_receivables", "manage_repairs");
    await db.exec("INSERT INTO ledger_settings (id, switch_date) VALUES (1, '2026-11-01') ON CONFLICT (id) DO UPDATE SET switch_date = excluded.switch_date");
    await db.q("INSERT INTO customers (id, name, phone, address) VALUES ($1, '고객가', '010-0000-0001', '전남 장흥군')", [C]);
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("새 기계는 10일, 보상 중고 매입은 15일 기한으로 한 줄씩 생긴다", async () => {
    await machine(uid(601), "YR08");
    await sell(uid(601), { trade_in: { mode: "new", model_name: "YR6D", serial_number: "T-1", classification: "이앙기", manufacturer: "얀마", price: 3_000_000 } });
    const own = await filings(uid(601));
    expect(own).toMatchObject([{ kind: "신품 판매", status: "할 일", event_on: T, due_on: D(10), history_id: await hist(uid(601)) }]);
    const traded = (await db.q("SELECT machine_id FROM machine_sales_history WHERE event_type = 'trade_in' AND related_machine_id = $1", [uid(601)]))[0].machine_id;
    expect(await filings(traded)).toMatchObject([{ kind: "중고 매입", status: "할 일", due_on: D(15), history_id: await hist(traded, "trade_in") }]);
    const s = await get(CLERK, await hist(uid(601)));
    expect(s.filings.map((f: Row) => f.kind).sort()).toEqual(["신품 판매", "중고 매입"]);
    expect(s.fuel).toMatchObject([{ machine_id: traded, sold: false }]);
    expect(s.buyer.name).toBe("고객가");
  });
  it("중고 입고만 해도 매입 한 줄, 팔면 판매 한 줄", async () => {
    await machine(uid(602), "YH6115", "콤바인", "중고기계", { entry: D(-2) });
    expect(await filings(uid(602))).toMatchObject([{ kind: "중고 매입", event_on: D(-2), due_on: D(13), history_id: null }]);
    await sell(uid(602));
    expect((await filings(uid(602))).map((f) => f.kind)).toEqual(["중고 매입", "중고 판매"]);
  });
  it("작업기, 관리기, 타사기계, 오래된 판매는 만들지 않는다", async () => {
    await machine(uid(603), "PS8D", "약제살포기"); await machine(uid(604), "관리기A", "관리기"); await machine(uid(605), "YT5113", "농업용트랙터");
    await sell(uid(603)); await sell(uid(604)); await sell(uid(605), { sale_date: D(-40) });
    for (const m of [603, 604, 605]) expect(await filings(uid(m)), String(m)).toEqual([]);
    await db.q("INSERT INTO machines (id, model_name, serial_number, machine_type, classification, entry_date, status, customer_id) VALUES ($1, 'X', 'X-1', '타사기계', '콤바인', $2, '판매완료', $3)", [uid(606), T, C]);
    expect(await filings(uid(606))).toEqual([]);
    // 관리자는 지난 판매를 찾아 넣을 수 있다
    expect(await db.refused(() => db.as(CLERK, "SELECT machine_filing_missing(365)"))).toContain("관리자만");
    const miss = (await db.as(ADMIN, "SELECT machine_filing_missing(365) r"))[0].r as Row[];
    expect(miss.map((x) => x.machine_id)).toEqual([uid(605)]);
    await db.as(ADMIN, "SELECT add_machine_filing($1)", [miss[0].history_id]);
    await db.as(ADMIN, "SELECT add_machine_filing($1)", [miss[0].history_id]);
    expect(await filings(uid(605))).toMatchObject([{ kind: "신품 판매", due_on: D(-30) }]);
  });
  it("판매를 지우면 할 일은 사라지고, 되살리면 한 줄만 다시 생긴다", async () => {
    await machine(uid(607), "YR06"); await sell(uid(607));
    const h = await hist(uid(607));
    const r = await call(CLERK, "cancel_sale_mistake", { machine_id: uid(607), note: "잘못 누름" });
    expect(await filings(uid(607))).toEqual([]);
    const del = (await db.q("SELECT id FROM ledger_deletes ORDER BY deleted_at DESC LIMIT 1"))[0].id;
    expect(r).toBeTruthy();
    await db.as(CLERK, "SELECT undo_ledger_delete($1)", [del]);
    expect(await filings(uid(607))).toMatchObject([{ status: "할 일", history_id: h }]);
    // 신고한 뒤 지우면 남고, 판매가 지워졌다고 알린다
    const f = (await get(CLERK, h)).filings[0];
    await call(CLERK, "file_machine", { id: f.id, status: "신고함", filed_on: T, receipt_no: "R-1" });
    await call(CLERK, "cancel_sale_mistake", { machine_id: uid(607), note: "다시" });
    const left = ((await db.as(CLERK, "SELECT machine_filing_list() r"))[0].r as Row).items.find((x: Row) => x.id === f.id);
    expect(left).toMatchObject({ status: "신고함", gone: true, receipt_no: "R-1" });
  });
  it("판매일을 고치면 기한도 따라간다", async () => {
    await machine(uid(608), "YR06"); await sell(uid(608));
    await db.as(CLERK, "SELECT set_machine_sale_date($1, $2)", [uid(608), D(-3)]).catch(async () => { await db.q("UPDATE machine_sales_history SET event_date = $2 WHERE machine_id = $1 AND event_type = 'sale'", [uid(608), D(-3)]); });
    expect(await filings(uid(608))).toMatchObject([{ event_on: D(-3), due_on: D(7) }]);
  });
  it("신고 표시: 이유·날짜를 살피고, 두 번 눌러도 한 줄, 되돌릴 수 있다", async () => {
    const f = (await get(CLERK, await hist(uid(608)))).filings[0];
    expect(await db.refused(() => call(CLERK, "file_machine", { id: f.id, status: "신고함", filed_on: D(1) }))).toContain("오늘까지");
    expect(await db.refused(() => call(CLERK, "file_machine", { id: f.id, status: "대상 아님", reason: " " }))).toContain("왜 대상이");
    for (let i = 0; i < 2; i++) await call(CLERK, "file_machine", { id: f.id, status: "신고함", filed_on: T, receipt_no: "R-2" });
    expect(await filings(uid(608))).toMatchObject([{ status: "신고함", filed_on: T, receipt_no: "R-2" }]);
    const b = await call(CLERK, "file_machine", { id: f.id, status: "할 일" });
    expect(b).toMatchObject({ status: "할 일", filed_on: null, receipt_no: null, done_by_name: null });
  });
  it("본사가 한다고 정하면 새 판매부터 할 일이 안 생긴다", async () => {
    expect(await db.refused(() => db.as(CLERK, "SELECT set_filing_rule('신품 판매', '본사')"))).toContain("관리자만");
    await db.as(ADMIN, "SELECT set_filing_rule('신품 판매', '본사')");
    await machine(uid(609), "YR06"); await sell(uid(609));
    expect(await filings(uid(609))).toMatchObject([{ status: "본사가 신고" }]);
    await db.as(ADMIN, "SELECT set_filing_rule('신품 판매', '모름')");
  });
  it("순서: 흠 → 인수증 → 설명 → 신고 → 면세유, 끝나면 done", async () => {
    await machine(uid(610), "YH6115", "콤바인", "중고기계");
    await db.q("INSERT INTO repairs (id, machine_id, repair_date, repair_content, stock_repair) VALUES ($1, $2, $3, '벨트 교환', true)", [uid(611), uid(610), D(-5)]);
    await sell(uid(610)); const h = await hist(uid(610));
    const sug = ((await db.as(CLERK, "SELECT flow_board() b"))[0].b as Row[]).find((x) => x.key === "sale_close")!.suggest as Row[];
    expect(sug.find((x) => x.subject === h)).toMatchObject({ title: "YH6115 · 고객가", due_on: D(15) });
    const open = async () => (await db.as(CLERK, "SELECT flow_open('sale_close', $1, '마무리') r", [h]))[0].r as string;
    const run = await open(); expect(await open()).toBe(run);
    const st = async () => (await db.as(CLERK, "SELECT flow_refresh($1) r", [run]))[0].r as Row;
    expect((await st()).steps.map((x: Row) => x.key)).toEqual(["flaws", "handover", "safety", "filing", "fuel"]);
    expect((await st()).steps[0].facts).toMatchObject({ repairs: 1, returns: 0 });
    await call(CLERK, "save_sale_closing", { history_id: h, part: "flaws", text: "벨트를 바꿨어요" });
    expect(await db.refused(() => call(CLERK, "save_sale_closing", { history_id: h, part: "handover", delivered_on: T, receiver_name: "" , receiver_rel: "본인" }))).toContain("받은 분");
    await call(CLERK, "save_sale_closing", { history_id: h, part: "handover", delivered_on: T, receiver_name: "고객가", receiver_rel: "본인" });
    const s = (await st()).steps[2]; expect(s.state).toBe("ready");
    await db.as(CLERK, "SELECT flow_mark($1, 'safety', $2, 'outside', '시동·비상정지', $3)", [run, s.hash, T]);
    expect((await st()).now).toBe("filing");
    for (const f of (await get(CLERK, h)).filings) await call(CLERK, "file_machine", { id: f.id, status: "신고함", filed_on: T });
    expect((await st()).now).toBe("fuel");
    await call(CLERK, "save_sale_closing", { history_id: h, part: "fuel", machine_id: uid(610), status: "done" });
    expect(await st()).toMatchObject({ now: null, status: "done", done: 5 });
    // 되돌리기: 비우면 처음으로
    await call(CLERK, "save_sale_closing", { history_id: h, part: "handover", clear: true });
    expect(await st()).toMatchObject({ now: "handover", status: "doing" });
  });
  it("돌아왔던 기계는 이유를 적어야 넘어가고, 지워진 판매의 순서는 막혔다고 말한다", async () => {
    await machine(uid(612), "YR08"); await sell(uid(612));
    await call(CLERK, "cancel_machine_sale", { machine_id: uid(612), date: T, refund_amount: 0, reason: "시동이 안 걸림" });
    await sell(uid(612)); const h = await hist(uid(612));
    expect(await db.refused(() => call(CLERK, "save_sale_closing", { history_id: h, part: "flaws", none: true }))).toContain("sale_returned");
    const run = (await db.as(CLERK, "SELECT flow_open('sale_close', $1, '마무리') r", [h]))[0].r as string;
    await call(CLERK, "cancel_sale_mistake", { machine_id: uid(612), note: "잘못" });
    const s = (await db.as(CLERK, "SELECT flow_state($1) r", [run]))[0].r as Row;
    expect(s.steps[0]).toMatchObject({ state: "blocked" }); expect(s.steps[0].blocked[0].text).toContain("지워졌어요");
  });
  it("기계를 합치면 신고 줄도 남는 기계로 간다", async () => {
    await machine(uid(613), "YR06", "이앙기", "중고기계", { entry: D(-1), serial: "미확인-613" }); await machine(uid(614), "YR06", "이앙기", "중고기계", { entry: D(-100) });
    await call(ADMIN, "merge_machines", { src_id: uid(613), dst_id: uid(614) });
    expect(await filings(uid(614))).toMatchObject([{ kind: "중고 매입", event_on: D(-1) }]);
  });
  it("기한 모으기에는 이름·금액 없이 뜬다", async () => {
    const rows = await db.as(CLERK, "SELECT * FROM due_feed(30) WHERE source = 'filing'");
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) { expect(r.title).not.toContain("고객가"); expect(r.url).toBe("/machines?filing=1"); }
    expect(await db.as(STAFF, "SELECT * FROM due_feed(30) WHERE source = 'filing'")).toEqual([]);
  });
  it("권한 없는 직원·퇴사자·손님은 아무것도 못 하고, 표는 직접 못 연다", async () => {
    const h = await hist(uid(601)), f = (await db.q("SELECT id FROM machine_filings LIMIT 1"))[0].id;
    for (const u of [STAFF, GONE, GUEST]) {
      expect(await db.refused(() => get(u, h))).toContain("권한");
      expect(await db.refused(() => db.as(u, "SELECT machine_filing_list()"))).toContain("권한");
      expect(await db.refused(() => call(u, "file_machine", { id: f, status: "신고함", filed_on: T }))).toContain("권한");
      expect(await db.refused(() => call(u, "save_sale_closing", { history_id: h, part: "flaws", none: true }))).toContain("권한");
      expect(await db.refused(() => db.as(u, "SELECT flow_open('sale_close', $1, '마무리')", [h]))).toContain("권한");
    }
    for (const t of ["machine_filings", "machine_filing_rules", "machine_sale_closings"]) expect(await db.refused(() => db.as(ADMIN, `SELECT * FROM ${t}`))).toContain("permission denied");
  });
});
