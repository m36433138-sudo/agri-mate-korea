// @vitest-environment node
/**
 * 새 마이그레이션이 보안 약속을 깨면 여기서 걸린다.
 * 모든 마이그레이션을 거친 데이터베이스에서 규칙 없는 표, 누구나 통과하는 규칙, 로그인 전에 부를 수 있는 함수, 이름을 이어 붙이는 함수를 센다.
 * 뒤쪽은 0150 이 막은 것이 「전에는 됐고 이제 막히는지」, 하던 일은 그대로 되는지를 두 데이터베이스에서 견준다.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CLERK, GONE, GUEST, hasFullDb, openFullDb, STAFF, uid, type FullDb } from "@/test/fullDb";

const OURS = "p.pronamespace = 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')";
const names = async (db: FullDb, sql: string) => (await db.q(sql)).map((r) => Object.values(r).join(" "));
const ROOM = uid(901), MINE = uid(902), FILE = `${ROOM}/a.pdf`;

async function people(db: FullDb) {
  await db.exec(`
    INSERT INTO public.chat_rooms (id, room_type, name, created_by) VALUES ('${ROOM}', 'group', '관리자방', '${ADMIN}'), ('${MINE}', 'group', '우리방', '${CLERK}');
    INSERT INTO public.chat_room_members (room_id, user_id) VALUES ('${ROOM}', '${ADMIN}'), ('${MINE}', '${STAFF}'), ('${MINE}', '${CLERK}');
    INSERT INTO public.chat_messages (id, room_id, sender_id, content, file_path) VALUES ('${uid(911)}', '${ROOM}', '${ADMIN}', '관리자끼리 한 말', '${FILE}'), ('${uid(912)}', '${MINE}', '${STAFF}', '내 말', NULL);
    INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('chat-files', '${FILE}', '${ADMIN}'), ('chat-files', '${MINE}/b.jpg', '${CLERK}');
    INSERT INTO public.price_book_viewers (user_id) VALUES ('${GONE}'), ('${CLERK}');
    INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, kind) VALUES ('${STAFF}', 'https://fcm.googleapis.com/fcm/send/c', 'k', 'a', 'web');`);
  await db.grant(GUEST, "view_receivables");
}

describe.skipIf(!hasFullDb)("데이터베이스 보안 약속", () => {
  let now: FullDb, old: FullDb;
  beforeAll(async () => {
    now = await openFullDb(); old = await openFullDb({ upTo: 149 });
    await people(now); await people(old);
  }, 240_000);
  afterAll(async () => { await now?.close(); await old?.close(); });

  it("모든 표에 줄 규칙(RLS)이 켜져 있다", async () => {
    expect(await names(now, "SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') AND NOT relrowsecurity")).toEqual([]);
  });
  it("누구나 통과하는 규칙이 없다", async () => {
    expect(await names(now, "SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname IN ('public', 'storage') AND (btrim(coalesce(qual, ''), '() ') = 'true' OR btrim(coalesce(with_check, ''), '() ') = 'true')")).toEqual([]);
  });
  it("로그인 전(anon)에는 함수도 표도 쓰지 못한다", async () => {
    expect(await names(now, `SELECT p.proname FROM pg_proc p WHERE ${OURS} AND has_function_privilege('anon', p.oid, 'EXECUTE')`)).toEqual([]);
    expect(await names(now, "SELECT relname FROM pg_class c WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p', 'v', 'm') AND has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')")).toEqual([]);
  });
  it("트리거 함수는 아무도 직접 부르지 못한다", async () => {
    expect(await names(now, `SELECT p.proname FROM pg_proc p WHERE ${OURS} AND p.prorettype = 'trigger'::regtype AND has_function_privilege('authenticated', p.oid, 'EXECUTE')`)).toEqual([]);
  });
  it("모든 함수에 검색 자리(search_path)가 정해져 있다", async () => {
    expect(await names(now, `SELECT p.proname FROM pg_proc p WHERE ${OURS} AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')`)).toEqual([]);
  });
  it("화면이 부르는 DEFINER 함수에 EXECUTE(이어 붙인 SQL)가 없다", async () => {
    expect(await names(now, `SELECT p.proname FROM pg_proc p WHERE ${OURS} AND p.prosecdef AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND p.prosrc ~* '\\mexecute\\M'`)).toEqual([]);
    expect((await names(old, `SELECT p.proname FROM pg_proc p WHERE ${OURS} AND p.prosecdef AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND p.prosrc ~* '\\mexecute\\M'`)).sort()).toEqual(["_bank_sees_payroll", "ask_diagram_parts", "flow_board", "management_overview", "restore_deleted"]);
  });
  it("보관함마다 파일 크기 한도가 있고, 공개 보관함은 사진만 받는다", async () => {
    expect(await names(now, "SELECT id FROM storage.buckets WHERE file_size_limit IS NULL OR (public AND allowed_mime_types IS NULL)")).toEqual([]);
  });

  it("대화방: 내 참여 줄을 남의 방으로 옮겨 읽던 것이 막힌다", async () => {
    const move = `UPDATE public.chat_room_members SET room_id = '${ROOM}' WHERE user_id = '${STAFF}' RETURNING room_id`;
    expect(await old.as(STAFF, move)).toHaveLength(1);
    expect(await old.as(STAFF, `SELECT content FROM public.chat_messages WHERE room_id = '${ROOM}'`)).toHaveLength(1);
    expect(await now.refused(() => now.as(STAFF, move))).toContain("permission denied");
    expect(await now.as(STAFF, `SELECT content FROM public.chat_messages WHERE room_id = '${ROOM}'`)).toHaveLength(0);
  });
  it("대화방: 들어 있지 않은 방에 글을 옮겨 넣거나 방 주인을 바꾸지 못한다", async () => {
    const put = `UPDATE public.chat_messages SET room_id = '${ROOM}'`; // 내 글은 하나뿐
    await old.q(`DELETE FROM public.chat_room_members WHERE room_id = '${ROOM}' AND user_id = '${STAFF}'`);
    await old.q(`INSERT INTO public.chat_room_members (room_id, user_id) VALUES ('${MINE}', '${STAFF}')`);
    expect(await old.refused(() => old.as(STAFF, put))).toBeNull();
    expect(await now.refused(() => now.as(STAFF, put))).toContain("row-level security");
    const own = `UPDATE public.chat_rooms SET created_by = '${STAFF}' WHERE id = '${MINE}'`;
    expect(await now.refused(() => now.as(STAFF, own))).toContain("permission denied");
  });
  it("대화방 파일은 그 방 사람만 연다", async () => {
    const files = "SELECT name FROM storage.objects WHERE bucket_id = 'chat-files' ORDER BY 1";
    expect(await old.as(CLERK, files)).toHaveLength(2);
    expect((await now.as(CLERK, files)).map((r) => r.name)).toEqual([`${MINE}/b.jpg`]);
    expect((await now.as(STAFF, files)).map((r) => r.name)).toEqual([`${MINE}/b.jpg`]);
    expect((await now.as(ADMIN, files)).map((r) => r.name)).toEqual([FILE]);
    const add = (room: string) => `INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('chat-files', '${room}/c.jpg', '${STAFF}')`;
    expect(await now.refused(() => now.as(STAFF, add(ROOM)))).toContain("row-level security");
    expect(await now.refused(() => now.as(STAFF, add(MINE)))).toBeNull();
  });
  it("대화방에서 하던 일은 그대로: 읽음 표시, 글 쓰기, 새 방 만들고 부르기", async () => {
    expect(await now.as(STAFF, `UPDATE public.chat_room_members SET last_read_at = now() WHERE room_id = '${MINE}' AND user_id = '${STAFF}' RETURNING room_id`)).toHaveLength(1);
    await now.as(STAFF, `INSERT INTO public.chat_messages (room_id, sender_id, content) VALUES ('${MINE}', '${STAFF}', '새 글')`);
    expect((await now.q(`SELECT last_message_preview p FROM public.chat_rooms WHERE id = '${MINE}'`))[0].p).toBe("새 글");
    const [r] = await now.as(STAFF, `INSERT INTO public.chat_rooms (room_type, name, created_by) VALUES ('group', '새 방', '${STAFF}') RETURNING id`);
    await now.as(STAFF, `INSERT INTO public.chat_room_members (room_id, user_id) VALUES ('${r.id}', '${STAFF}'), ('${r.id}', '${CLERK}')`);
    expect(await now.as(CLERK, `SELECT user_id FROM public.chat_room_members WHERE room_id = '${r.id}'`)).toHaveLength(2);
  });

  it("직원이 아니게 된 계정은 남은 권한을 쓰지 못한다", async () => {
    const ask = `SELECT public.has_permission('${GUEST}', 'view_receivables') ok`;
    expect((await old.as(GUEST, ask))[0].ok).toBe(true);
    expect((await now.as(GUEST, ask))[0].ok).toBe(false);
    await now.grant(CLERK, "view_receivables");
    expect((await now.as(CLERK, `SELECT public.has_permission('${CLERK}', 'view_receivables') ok`))[0].ok).toBe(true);
  });
  it("공급가·원가표: 퇴사한 사람은 목록에 남아 있어도 못 본다", async () => {
    const ask = "SELECT public.can_view_price_book() ok";
    expect((await old.as(GONE, ask))[0].ok).toBe(true);
    expect((await now.as(GONE, ask))[0].ok).toBe(false);
    expect((await now.as(CLERK, ask))[0].ok).toBe(true);
  });
  it("알림 기기: 알림 서버가 아닌 주소는 등록도 고치기도 안 된다", async () => {
    const reg = (u: string) => `SELECT public.register_push_subscription('${u}', 'k', 'a', 'x', NULL) id`;
    for (const u of ["https://x.test/hook", "https://169.254.169.254/", "https://fcm.googleapis.com.x.test/a"]) {
      expect(await old.refused(() => old.as(STAFF, reg(u)))).toBeNull();
      expect(await now.refused(() => now.as(STAFF, reg(u)))).toContain("올바르지 않아요");
    }
    for (const u of ["https://fcm.googleapis.com/fcm/send/z", "https://updates.push.services.mozilla.com/wpush/v2/z", "https://web.push.apple.com/z", "https://wns2-sg2p.notify.windows.com/w/?token=z"]) expect((await now.as(STAFF, reg(u)))[0].id).toBeTruthy();
    const change = `UPDATE public.push_subscriptions SET endpoint = 'https://x.test/' || id WHERE user_id = '${STAFF}'`;
    expect(await old.refused(() => old.as(STAFF, change))).toBeNull();
    expect(await now.refused(() => now.as(STAFF, change))).toContain("permission denied");
    expect((await now.as(STAFF, `UPDATE public.push_subscriptions SET topics = ARRAY['chat'] WHERE user_id = '${STAFF}' RETURNING id`)).length).toBeGreaterThan(0);
  });
  it("표를 통째로 비우는 권한이 없다 (줄 규칙을 지나치는 일)", async () => {
    expect(await old.refused(() => old.as(STAFF, "TRUNCATE public.app_updates"))).toBeNull();
    expect(await now.refused(() => now.as(STAFF, "TRUNCATE public.app_updates"))).toContain("permission denied");
  });

  it("안쪽 함수는 아무도 직접 부르지 못하고, 없는 이름은 거절한다", async () => {
    for (const f of ["_flow_suggest('sale')", "_restore_row('user_roles', '{}')", "_mg_payroll('2026-01-01', '2026-12-31')"]) expect(await now.refused(() => now.as(ADMIN, `SELECT public.${f}`))).toContain("permission denied");
    expect(await now.refused(() => now.q("SELECT public._flow_suggest('x()--')"))).toContain("없는 흐름");
    expect(await now.refused(() => now.q("SELECT public._restore_row('no_such_table', '{}')"))).toContain("되살릴 수 없는");
  });
  it("순서대로 하기: 새 흐름을 더하는 방법이 그대로다", async () => {
    for (const db of [old, now]) {
      await db.exec(`INSERT INTO public.flow_kinds (key, title, sort) VALUES ('sectest', '시험 흐름', 999) ON CONFLICT DO NOTHING;
        CREATE OR REPLACE FUNCTION public._flow_can_sectest(p_write boolean) RETURNS boolean LANGUAGE sql SET search_path = '' AS $$ SELECT true $$;
        CREATE OR REPLACE FUNCTION public._flow_suggest_sectest() RETURNS jsonb LANGUAGE sql SET search_path = '' AS $$ SELECT '[{"subject":"가","title":"해 볼 일"}]'::jsonb $$;`);
    }
    const board = async (db: FullDb) => (await db.as(ADMIN, "SELECT public.flow_board() b"))[0].b as { key: string; suggest: unknown[] }[];
    const [a, b] = [await board(old), await board(now)];
    // 0150 뒤에 더한 업무(기계 판매 마무리 …)는 옛 화면에 없으니 빼고 견준다
    expect(b.filter((x) => a.some((y) => y.key === x.key))).toEqual(a);
    expect(b.find((x) => x.key === "sectest")?.suggest).toHaveLength(1);
  });
  it("휴지통에서 되살리기와 경영 현황이 전과 같다", async () => {
    for (const db of [old, now]) {
      const [c] = await db.q("INSERT INTO public.customers (name, phone) VALUES ('고객가', '010-0000-0000') RETURNING id");
      await db.q("INSERT INTO public.machines (customer_id, model_name, serial_number, machine_type, entry_date, status) VALUES ($1, 'YT', '시험-1', '타사기계', '2026-12-01', '판매완료')", [c.id]);
      await db.as(ADMIN, "DELETE FROM public.machines WHERE serial_number = '시험-1'");
      const [t] = await db.q("SELECT tx FROM public.deleted_rows WHERE table_name = 'machines' ORDER BY id DESC LIMIT 1");
      expect(await db.refused(() => db.as(STAFF, "SELECT public.restore_deleted($1)", [t.tx]))).toContain("내가 지운 것만");
      expect((await db.as(ADMIN, "SELECT public.restore_deleted($1) r", [t.tx]))[0].r).toMatchObject({ restored: expect.any(Number) });
      expect(await db.q("SELECT 1 FROM public.machines WHERE serial_number = '시험-1' AND customer_id = $1", [c.id])).toHaveLength(1);
      // 이어진 자료가 없으면 까닭을 말하며 거절한다 (안쪽 함수의 오류가 그대로 올라온다)
      await db.as(ADMIN, "DELETE FROM public.machines WHERE serial_number = '시험-1'");
      await db.as(ADMIN, "DELETE FROM public.customers WHERE id = $1", [c.id]);
      const [t2] = await db.q("SELECT tx FROM public.deleted_rows WHERE table_name = 'machines' ORDER BY id DESC LIMIT 1");
      expect(await db.refused(() => db.as(ADMIN, "SELECT public.restore_deleted($1)", [t2.tx]))).toContain("연결된 자료");
      if (!(await db.q("SELECT to_regprocedure('public.payroll_totals(date, date)') f"))[0].f)
        await db.exec("CREATE FUNCTION public.payroll_totals(p_from date, p_to date) RETURNS TABLE (pay_month date, headcount int, gross bigint, co_insurance bigint) LANGUAGE sql SET search_path = '' AS $$ SELECT date '2026-12-01', 6, 100::bigint, 10::bigint $$");
    }
    const mg = async (db: FullDb) => (await db.as(ADMIN, "SELECT public.management_overview() r"))[0].r;
    const [a, b] = [await mg(old), await mg(now)];
    expect(b).toEqual(a);
    expect("payroll" in b).toBe(true);
  });
});
