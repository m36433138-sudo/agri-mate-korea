// 일하는 날 아침(08:20 KST) DB 예약(pg_cron)이 부르는 함수: 새로 다가온 기한을 사람마다 한 통으로 모아 휴대폰 알림을 보낸다.
// 무엇을 누구에게 보낼지는 DB 함수 claim_due_digest 가 정한다 (볼 권한이 있는 것만, 같은 기한·단계는 한 번만, 알림을 끈 사람은 빼고).
// 차량 정기검사와 대출은 예전 함수(vehicle-reminders, loan-reminders)가 따로 보내므로 여기서는 뺀다.
// 부르는 쪽 확인은 x-cron-secret 헤더 → DB 금고(vault)의 값과 맞는지만 check_cron_secret 으로 묻는다 (값은 코드에 없다).
import { createClient } from "npm:@supabase/supabase-js@2";
import { pushToUsers } from "../_shared/push.ts";
import { digestMessage, type DigestRow } from "../_shared/dueDigest.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const secret = req.headers.get("x-cron-secret") ?? "";
  if (secret.length < 32) return json({ error: "unauthorized" }, 401);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: ok, error: authErr } = await admin.rpc("check_cron_secret", { p_name: "due_digest", p_secret: secret });
    if (authErr) throw authErr;
    if (ok !== true) return json({ error: "unauthorized" }, 401);

    // 쉬는 날에는 안 보낸다. 그사이 다가온 것은 다음 일하는 날에 모아 보낸다
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const { data: off, error: offErr } = await admin.rpc("kr_is_holiday", { _d: today });
    if (offErr) throw offErr;
    if (off === true || [0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay())) return json({ ok: true, skipped: "holiday" });

    // 회사 기한(신고·납부 등)을 앞으로 한 해 치 만들어 둔다. 못 만들어도 이미 있는 것은 보낸다
    const until = new Date(Date.parse(today) + 400 * 86_400_000).toISOString().slice(0, 10);
    const fill = await admin.rpc("due_items_fill", { p_from: today, p_to: until });
    if (fill.error) console.error("due_items_fill", fill.error.message);

    const { data, error } = await admin.rpc("claim_due_digest");
    if (error) throw error;
    const rows = (data ?? []) as DigestRow[];
    let delivered = 0, failed = 0;
    for (const r of rows) {
      try {
        const res = await pushToUsers(admin, [r.user_id], "general", digestMessage(r));
        delivered += res.sent;
        await admin.rpc("finish_due_digest", { p_user: r.user_id, p_delivered: res.sent, p_error: res.errors.length ? res.errors.join(" / ") : res.devices ? null : "받을 기기가 없어요" });
      } catch (e) {
        // 보내다 멈췄으면 기록을 지워 다음 날 다시 보낸다
        console.error("due-digest push", e);
        failed++;
        await admin.rpc("finish_due_digest", { p_user: r.user_id, p_delivered: 0, p_retry: true });
      }
    }
    return json({ ok: true, people: rows.length, delivered, failed });
  } catch (e) {
    console.error("due-digest", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
