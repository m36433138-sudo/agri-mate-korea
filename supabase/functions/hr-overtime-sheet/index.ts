// 「인사관리」 시트의 달별 초과수당 탭. 직원에게는 본인 줄만, 관리자에게는 모두 (규칙은 _shared/payoutSheet.ts).
import { requireCaller } from "../_shared/auth.ts";
import { nameKey, payoutAction, type Person, type SheetIO } from "../_shared/payoutSheet.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.99.1";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

let _cachedToken: string | null = null;
let _tokenExpiresAt = 0;

async function getAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (_cachedToken && now < _tokenExpiresAt - 300) return _cachedToken;

  const saJson = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");
  if (!saJson) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not configured");
  const sa = JSON.parse(saJson);

  const encode = (obj: unknown) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const headerB64 = encode({ alg: "RS256", typ: "JWT" });
  const claimB64 = encode({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
  });
  const signInput = `${headerB64}.${claimB64}`;

  const pemContent = sa.private_key
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\n/g, "");
  const binaryKey = Uint8Array.from(atob(pemContent), (c) => c.charCodeAt(0));
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    binaryKey,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", cryptoKey, new TextEncoder().encode(signInput));
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const jwt = `${signInput}.${sigB64}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });
  if (!tokenRes.ok) throw new Error(`OAuth token error: ${await tokenRes.text()}`);
  const tokenData = await tokenRes.json();
  _cachedToken = tokenData.access_token;
  _tokenExpiresAt = now + (tokenData.expires_in ?? 3600);
  return _cachedToken!;
}

function hrSheetId(): string {
  const raw = Deno.env.get("HR_GOOGLE_SHEETS_ID") || "";
  const cleaned = raw
    .replace(/^https?:\/\/docs\.google\.com\/spreadsheets\/d\//, "")
    .replace(/\/.*$/, "")
    .trim();
  if (!cleaned) throw new Error("HR_GOOGLE_SHEETS_ID is not configured");
  return cleaned;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** 이 계정의 직원 정보. 이름은 요청에서 받지 않고 employees 에서 직접 읽는다 */
async function personOf(userId: string): Promise<Person | null> {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await admin.from("employees").select("id, name, branch, user_id, is_active").order("created_at");
  if (error) throw new Error("직원 정보를 읽지 못했어요. 잠시 뒤 다시 해 주세요");
  const all = data ?? [];
  const me = all.find((e) => e.user_id === userId && e.is_active);
  if (!me) return null;
  return { name: me.name, branch: me.branch, namesake: all.some((e) => e.id !== me.id && nameKey(e.name) === nameKey(me.name)) };
}

function sheetIO(sheetId: string, token: string): SheetIO {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}`;
  const call = async (url: string, init: RequestInit = {}) => {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
    if (!res.ok) {
      // 구글의 자세한 글에는 시트 주소가 섞여 있어 로그에만 남긴다
      console.error("hr-overtime-sheet google:", res.status, (await res.text()).slice(0, 500));
      throw new Error(res.status === 403 || res.status === 404
        ? "인사관리 시트를 열 수 없어요. 시트를 서비스 계정에 공유했는지 확인해 주세요"
        : `구글 시트가 답하지 않아요 (${res.status}). 잠시 뒤 다시 해 주세요`);
    }
    return res.json();
  };
  return {
    titles: async () => {
      const d = await call(`${base}?fields=sheets.properties(title,sheetType)`);
      return ((d.sheets ?? []) as { properties?: { title?: string; sheetType?: string } }[])
        .filter((s) => (s.properties?.sheetType ?? "GRID") === "GRID").map((s) => s.properties?.title ?? "").filter(Boolean);
    },
    read: async (ranges) => {
      const qs = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&");
      const d = await call(`${base}/values:batchGet?valueRenderOption=FORMATTED_VALUE&${qs}`);
      return ranges.map((_, i) => (d.valueRanges?.[i]?.values ?? []) as unknown[][]);
    },
    write: async (range, values) => {
      await call(`${base}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, { method: "PUT", body: JSON.stringify({ values }) });
    },
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await requireCaller(req, corsHeaders, { staff: true });
  if (caller instanceof Response) return caller;
  try {
    const body = await req.json();
    const { data: isAdmin } = await caller.userClient.rpc("has_role", { _user_id: caller.userId, _role: "admin" });
    const admin = isAdmin === true;

    // 시트를 어느 서비스 계정에 공유해야 하는지 (설정 확인용, 관리자만)
    if (body?.action === "whoami") {
      if (!admin) return json(403, { error: "관리자만 볼 수 있어요" });
      const saJson = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");
      return json(200, { clientEmail: saJson ? JSON.parse(saJson).client_email : null, sheetId: hrSheetId() });
    }
    const me = await personOf(caller.userId);
    const out = await payoutAction(body ?? {}, { admin, me }, sheetIO(hrSheetId(), await getAccessToken()));
    return json(out.status, out.body);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류";
    console.error("hr-overtime-sheet error:", message);
    return json(500, { error: message });
  }
});
