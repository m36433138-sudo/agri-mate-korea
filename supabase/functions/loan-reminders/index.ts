// 매일 아침(08:20 KST) DB 예약(pg_cron)이 부르는 함수: 대출 만기가 다가오거나 지났을 때, 이자 자동이체 0~2일 전에
// 관리자와 그 대출 「알림 받을 사람」(통장·자금을 볼 수 있는 직원만)에게 휴대폰 알림을 보낸다.
// 같은 (대출, 종류, 날짜, 단계)는 한 번만 보낸다. 알림 글에 금액·금리·계좌번호는 넣지 않는다.
// 부르는 쪽 확인은 x-cron-secret 헤더 → DB 금고(vault)의 값과 맞는지만 check_cron_secret 으로 묻는다 (값은 코드에 없다).
import { createClient } from "npm:@supabase/supabase-js@2";
import { pushToUsers } from "../_shared/push.ts";
import { loanAlertMessage, type LoanAlertRow } from "../_shared/loanAlerts.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type ClaimRow = LoanAlertRow & { recipients: string[] | null };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const secret = req.headers.get("x-cron-secret") ?? "";
  if (secret.length < 32) return json({ error: "unauthorized" }, 401);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: ok, error: authErr } = await admin.rpc("check_cron_secret", { p_name: "loan_reminders", p_secret: secret });
    if (authErr) throw authErr;
    if (ok !== true) return json({ error: "unauthorized" }, 401);

    const { data, error } = await admin.rpc("claim_loan_alerts");
    if (error) throw error;
    const rows = (data ?? []) as ClaimRow[];
    let delivered = 0;
    const failed: string[] = [];
    for (const r of rows) {
      const key = { loan_id: r.loan_id, kind: r.kind, due: r.due, stage: r.stage };
      try {
        const res = await pushToUsers(admin, r.recipients ?? [], "general", loanAlertMessage(r));
        delivered += res.sent;
        await admin.from("loan_alerts")
          .update({ devices: res.devices, delivered: res.sent, error: res.errors.length ? res.errors.join(" / ").slice(0, 500) : null })
          .match(key);
      } catch (e) {
        // 보내다 멈췄으면 기록을 지워 다음 날 같은 단계를 다시 보낸다
        console.error("loan-reminders push", r.loan_id, e);
        failed.push(`${r.kind}:${r.stage}`);
        await admin.from("loan_alerts").delete().match(key);
      }
    }
    return json({ ok: true, alerts: rows.length, delivered, failed: failed.length });
  } catch (e) {
    console.error("loan-reminders", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
