// @ts-nocheck -- Uint8Array<ArrayBufferLike> vs BufferSource lib typing mismatch; runtime is correct
import { describe, expect, it } from "vitest";
import { b64urlDecode } from "../../supabase/functions/_shared/webpush";
import { fcmMessage, fcmTokenGone, serviceAccountJwt } from "../../supabase/functions/_shared/fcm";

async function testAccount() {
  const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
  const b64 = btoa(String.fromCharCode(...pkcs8)).replace(/(.{64})/g, "$1\n");
  return { kp, sa: { project_id: "p", client_email: "bot@p.iam.gserviceaccount.com", private_key: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n` } };
}

describe("FCM 보내기", () => {
  it("서비스 계정 키로 서명한 JWT가 공개키로 검증된다", async () => {
    const { kp, sa } = await testAccount();
    const jwt = await serviceAccountJwt(sa, 1_700_000_000_000);
    const [h, c, s] = jwt.split(".");
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(c)));
    expect(claims).toMatchObject({ iss: sa.client_email, aud: "https://oauth2.googleapis.com/token", iat: 1_700_000_000, exp: 1_700_003_600 });
    expect(claims.scope).toContain("firebase.messaging");
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", kp.publicKey, b64urlDecode(s), new TextEncoder().encode(`${h}.${c}`));
    expect(ok).toBe(true);
  });
  it("알림 본문: 제목·내용, 누르면 열 주소는 data 문자열로", () => {
    const m = fcmMessage("tok", { title: "수리 완료", body: "김영수 YT5113A", url: "/repairs", tag: "r1" });
    expect(m.message.token).toBe("tok");
    expect(m.message.notification).toEqual({ title: "수리 완료", body: "김영수 YT5113A" });
    expect(m.message.data).toEqual({ url: "/repairs", tag: "r1" });
    expect(m.message.android.priority).toBe("HIGH");
  });
  it("앱이 지워진 토큰이면 지운다", () => {
    expect(fcmTokenGone(404, "")).toBe(true);
    expect(fcmTokenGone(400, '{"error":{"status":"INVALID_ARGUMENT","details":[{"errorCode":"UNREGISTERED"}]}}')).toBe(true);
    expect(fcmTokenGone(500, "")).toBe(false);
  });
});

describe("FCM 서비스 계정 읽기", () => {
  it("필요한 값이 다 있어야 쓴다", async () => {
    const { parseServiceAccount } = await import("../../supabase/functions/_shared/fcm");
    expect(parseServiceAccount(JSON.stringify({ project_id: "p", client_email: "e", private_key: "k", type: "service_account" }))?.project_id).toBe("p");
    expect(parseServiceAccount(JSON.stringify({ project_id: "p" }))).toBeNull();
    expect(parseServiceAccount("not json")).toBeNull();
    expect(parseServiceAccount(undefined)).toBeNull();
  });
});

describe("FCM 비밀값을 붙여 넣다 깨진 경우", () => {
  it("키 안 줄바꿈이 진짜 줄바꿈이 되어 JSON이 깨져도 세 값을 읽고, 서명도 된다", async () => {
    const { parseServiceAccount, fcmConfigState } = await import("../../supabase/functions/_shared/fcm");
    const { kp, sa } = await testAccount();
    const broken = `{\n  "type": "service_account",\n  "project_id": "gwangmun-cs",\n  "private_key": "${sa.private_key}",\n  "client_email": "${sa.client_email}"\n}`;
    expect(() => JSON.parse(broken)).toThrow();
    const got = parseServiceAccount(broken);
    expect(got?.project_id).toBe("gwangmun-cs");
    expect(got?.client_email).toBe(sa.client_email);
    const jwt = await serviceAccountJwt(got, 1_700_000_000_000);
    const [h, c, s] = jwt.split(".");
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", kp.publicKey, b64urlDecode(s), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
    expect(fcmConfigState(broken)).toBe("ok");
    expect(fcmConfigState("")).toBe("missing");
    expect(fcmConfigState("{}")).toBe("invalid");
  });
  it("줄바꿈이 「\\n」 글자 그대로 두 번 이스케이프된 키도 서명된다", async () => {
    const { kp, sa } = await testAccount();
    const doubled = { ...sa, private_key: sa.private_key.replace(/\n/g, "\\n") };
    const jwt = await serviceAccountJwt(doubled, 1_700_000_000_000);
    const [h, c, s] = jwt.split(".");
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", kp.publicKey, b64urlDecode(s), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
  });
  it("구글 오류를 짧게", async () => {
    const { googleError } = await import("../../supabase/functions/_shared/fcm");
    expect(googleError(403, '{"error":{"code":403,"status":"PERMISSION_DENIED","message":"SenderId mismatch"}}')).toBe("403 PERMISSION_DENIED: SenderId mismatch");
    expect(googleError(400, '{"error":"invalid_grant","error_description":"Invalid JWT Signature."}')).toBe("400 invalid_grant: Invalid JWT Signature.");
  });
});

describe("시험 알림 결과 안내", () => {
  it("기기 없음 / 기기는 있는데 실패 / 성공", async () => {
    const { testResultToast } = await import("../pages/AppSettings");
    expect(testResultToast({ sent: 0, failed: 0, devices: 0 }).title).toBe("보낼 기기가 없어요");
    expect(testResultToast({ sent: 0, failed: 1, devices: 1, errors: ["FCM 발송 403 PERMISSION_DENIED"] })).toMatchObject({ title: "기기 1대가 등록돼 있는데 보내지 못했어요", description: "FCM 발송 403 PERMISSION_DENIED" });
    expect(testResultToast({ sent: 0, failed: 1, devices: 1 }).description).toContain("이전 버전");
    expect(testResultToast({ sent: 1, failed: 0, devices: 1 }).title).toBe("알림을 보냈어요 (1대)");
  });
});
