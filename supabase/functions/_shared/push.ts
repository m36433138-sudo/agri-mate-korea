// 직원 휴대폰 알림 보내기 (send-push 함수와 deposit-sms 함수가 같이 쓴다)
import { sendWebPush, type PushMessage, type VapidKeys } from "./webpush.ts";
import { parseServiceAccount, sendFcm } from "./fcm.ts";

/** 브라우저가 구독할 때 쓰는 공개키 (앱 화면도 이 값을 쓴다). 짝이 되는 비밀키는 DB 금고(vault)에만 있다. */
export const VAPID_PUBLIC_KEY = "BG4q_mIOljfWY8r6K-egq5Zh8iAtkNp2lYZBeEH1WKOk47l1-HuOhaVnJ3YXYPnHhFi_33JF4Ot3Jnvt03wiLpA";
export const PUSH_TOPICS = ["onsite", "chat", "deposit", "general", "repair"] as const;
export type PushTopic = (typeof PUSH_TOPICS)[number];

// 이 파일은 앱 화면 빌드에도 (공개키 때문에) 들어가므로 Deno 를 직접 부르지 않는다
const envVar = (k: string) => (globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k);

let cachedVapid: VapidKeys | null = null;
// deno-lint-ignore no-explicit-any
async function vapid(admin: any): Promise<VapidKeys | null> {
  if (cachedVapid) return cachedVapid;
  const { data, error } = await admin.rpc("push_vapid_private");
  if (error || !data) { console.error("VAPID 비밀키 없음", error?.message); return null; }
  cachedVapid = { publicKey: VAPID_PUBLIC_KEY, privateJwk: JSON.parse(data), subject: "mailto:push@agrimate.app" };
  return cachedVapid;
}

/** 사람(로그인 계정)들에게 알림. 그 사람이 켜 둔 주제만 보내고, 없어진 구독은 지운다. */
// deno-lint-ignore no-explicit-any
/** 배포된 함수가 어느 판인지 화면에서 알 수 있게 (새 판이 안 올라갔는지 확인용) */
export const PUSH_VERSION = "push-3";

export async function pushToUsers(admin: any, userIds: string[], topic: PushTopic, msg: PushMessage) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return { sent: 0, failed: 0, devices: 0, errors: [] as string[], version: PUSH_VERSION };
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth, topics, kind, fail_count").in("user_id", ids);
  const targets = (subs ?? []).filter((s: { topics: string[] | null }) => !s.topics || s.topics.includes(topic));
  // 웹 푸시(홈 화면 앱·브라우저)와 안드로이드 설치 앱(FCM)을 기기 종류대로 나눠 보낸다
  const errors = new Set<string>();
  const keys = targets.some((s: { kind?: string }) => s.kind !== "fcm") ? await vapid(admin) : null;
  const rawSa = envVar("FCM_SERVICE_ACCOUNT");
  const sa = targets.some((s: { kind?: string }) => s.kind === "fcm") ? parseServiceAccount(rawSa) : null;
  if (targets.some((s: { kind?: string }) => s.kind === "fcm") && !sa) {
    errors.add(rawSa ? "FCM_SERVICE_ACCOUNT 비밀값을 읽지 못했어요 (JSON 전체를 그대로 붙여 넣어 주세요)" : "FCM_SERVICE_ACCOUNT 비밀값이 함수에 없어요");
  }
  if (targets.some((s: { kind?: string }) => s.kind !== "fcm") && !keys) errors.add("웹 알림 키(VAPID)를 읽지 못했어요");
  let sent = 0, failed = 0;
  // 실패 이유는 기기 줄에도 남겨 「연결 시험」 없이도 나중에 볼 수 있게 한다
  const markFail = async (s: { id: string; fail_count?: number | null }, why: string) => {
    errors.add(why);
    await admin.from("push_subscriptions").update({ fail_count: (s.fail_count ?? 0) + 1, last_error: why.slice(0, 300), last_error_at: new Date().toISOString() }).eq("id", s.id);
  };
  await Promise.all(targets.map(async (s: { id: string; endpoint: string; p256dh: string; auth: string; kind?: string; fail_count?: number | null }) => {
    try {
      const r: { ok: boolean; status: number; gone: boolean; error?: string } = s.kind === "fcm"
        ? (sa ? await sendFcm(sa, s.endpoint.replace(/^fcm:/, ""), msg) : { ok: false, status: 0, gone: false, error: "FCM 비밀값 없음" })
        : (keys ? await sendWebPush(s, msg, keys) : { ok: false, status: 0, gone: false, error: "VAPID 키 없음" });
      if (r.ok) { sent++; await admin.from("push_subscriptions").update({ last_success_at: new Date().toISOString(), fail_count: 0, last_error: null }).eq("id", s.id); }
      else if (r.gone) { failed++; errors.add("앱이 지워졌거나 알림 등록이 만료된 기기를 정리했어요. 앱에서 알림을 다시 켜 주세요."); await admin.from("push_subscriptions").delete().eq("id", s.id); }
      else { failed++; console.error("push 실패", r.status, r.error); await markFail(s, r.error ?? `발송 실패 ${r.status}`); }
    } catch (e) {
      failed++;
      const why = e instanceof Error ? e.message : String(e);
      console.error("push 오류", why);
      await markFail(s, why);
    }
  }));
  return { sent, failed, devices: targets.length, errors: [...errors].slice(0, 3), version: PUSH_VERSION };
}
