import { requireCaller, type Caller } from "../_shared/auth.ts";
import { ownersOfTab, personalTabRefusal, type TabPerson } from "../_shared/personalTabs.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// OAuth 토큰 캐시 (Edge Function warm 상태 동안 재사용 - 최대 1시간 유효)
let _cachedToken: string | null = null;
let _tokenExpiresAt = 0; // unix timestamp (seconds)

// Get OAuth2 access token from service account
async function getAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  // 만료 5분 전까지 캐시 재사용
  if (_cachedToken && now < _tokenExpiresAt - 300) {
    return _cachedToken;
  }
  const saJson = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");
  if (!saJson) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not configured");

  const sa = JSON.parse(saJson);

  // Build JWT header and claim
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
  };

  const encode = (obj: unknown) => btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const headerB64 = encode(header);
  const claimB64 = encode(claim);
  const signInput = `${headerB64}.${claimB64}`;

  // Import the private key and sign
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
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(signInput)
  );

  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const jwt = `${signInput}.${sigB64}`;

  // Exchange JWT for access token
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.text();
    throw new Error(`OAuth token error: ${err}`);
  }

  const tokenData = await tokenRes.json();
  // 캐시에 저장 (expires_in은 보통 3600초)
  _cachedToken = tokenData.access_token;
  _tokenExpiresAt = now + (tokenData.expires_in ?? 3600);
  return _cachedToken!;
}

// 직원 이름 목록 (개인 탭이 누구 것인지 가리는 데만 쓴다). 5분 동안 다시 읽지 않는다.
let _people: (TabPerson & { is_active: boolean })[] | null = null;
let _peopleAt = 0;
async function tabPeople(): Promise<(TabPerson & { is_active: boolean })[]> {
  if (_people && Date.now() - _peopleAt < 5 * 60_000) return _people;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/employees?select=name,user_id,is_active`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error("직원 정보를 읽지 못했어요. 잠시 뒤 다시 해 주세요");
  _people = await res.json(); _peopleAt = Date.now();
  return _people!;
}
async function callerIsAdmin(caller: Caller): Promise<boolean> {
  const { data } = await caller.userClient.rpc("has_role", { _user_id: caller.userId, _role: "admin" });
  return data === true;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  const caller = await requireCaller(req, corsHeaders, { staff: true });
  if (caller instanceof Response) return caller;


  try {
    const rawId = Deno.env.get("GOOGLE_SHEETS_ID") || "";
    const sheetId = rawId.replace(/^\/d\//, "").replace(/\/$/, "").trim();
    const apiKey = Deno.env.get("GOOGLE_SHEETS_API_KEY");

    if (!sheetId) throw new Error("GOOGLE_SHEETS_ID is not configured");

    const body = await req.json();
    const { tab, action, rowIndex } = body;
    let sheetName: string | undefined = body.sheetName;

    // 탭 이름의 공백/대소문자 차이를 실제 탭 이름으로 보정 (읽기·쓰기 모두)
    let tabTitles: string[] | null = null;
    const resolveTab = async (name: string, strict: boolean): Promise<string> => {
      try {
        if (!tabTitles) {
          const tok = await getAccessToken();
          const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties.title`, {
            headers: { Authorization: `Bearer ${tok}` },
          });
          if (!metaRes.ok) return name;
          const meta = await metaRes.json();
          tabTitles = (meta.sheets || []).map((s: any) => s.properties.title);
        }
        const titles = tabTitles!;
        const norm = (x: string) => x.replace(/\s+/g, "").toLowerCase();
        const hit = titles.find(t => t === name) || titles.find(t => norm(t) === norm(name));
        if (hit) return hit;
        if (strict) throw new Error(`시트에 '${name}' 탭이 없습니다. 현재 탭: ${titles.join(", ")}`);
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("시트에")) throw e;
      }
      return name;
    };
    if (sheetName && action) {
      sheetName = await resolveTab(sheetName, action === "addRow" || action === "updateCell");
    }
    const reply = (status: number, out: unknown) =>
      new Response(JSON.stringify(out), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    // 앱의 출근·퇴근 버튼은 없앴다 (2026-12). 출퇴근은 지문 도장과 직원이 시트에 직접 적은 시각으로만 본다.
    if (action === "clockIn" || action === "clockOut") {
      return reply(410, { error: "앱의 출근·퇴근 버튼은 없앤 기능이에요. 지문 도장을 찍고, 시트에는 직접 적어 주세요." });
    }

    // 직원 이름으로 된 개인 탭(출퇴근 시각)은 본인과 관리자만
    const targets = [tab, sheetName].filter(Boolean).map(String);
    if (targets.length && action !== "importCustomersAndMachines") {
      const people = await tabPeople();
      if (targets.some((t) => ownersOfTab(t, people).length)) {
        const me = { userId: caller.userId, admin: await callerIsAdmin(caller) };
        const why = targets.map((t) => personalTabRefusal(t, people, me)).find(Boolean);
        if (why) return reply(403, { error: why });
      }
    }
    // 내 개인 탭으로 바로 가는 주소 (관리자는 시트 첫 화면). 시트 자체의 열람 권한은 구글이 정한다.
    if (action === "personTabLink") {
      const base = `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
      const mine = (await tabPeople()).find((p) => p.user_id === caller.userId && p.is_active);
      if (!mine) return reply(200, (await callerIsAdmin(caller)) ? { url: base, tab: null } : { url: null, tab: null });
      const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties(title,sheetId)`, {
        headers: { Authorization: `Bearer ${await getAccessToken()}` },
      });
      if (!res.ok) throw new Error(`시트 목록을 읽지 못했어요 (${res.status})`);
      const tabs = ((await res.json()).sheets ?? []) as { properties: { title: string; sheetId: number } }[];
      const hit = tabs.find((s) => ownersOfTab(s.properties.title, [mine]).length > 0);
      if (hit) return reply(200, { url: `${base}#gid=${hit.properties.sheetId}`, tab: hit.properties.title });
      return reply(200, { url: (await callerIsAdmin(caller)) ? base : null, tab: null });
    }

    // WRITE operation — mark row as complete
    if (action === "markComplete") {
      if (!rowIndex || !sheetName) throw new Error("rowIndex and sheetName are required for markComplete");
      const col = body.col || "P";
      const accessToken = await getAccessToken();
      const range = encodeURIComponent(`'${sheetName}'!${col}${rowIndex}`);
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}?valueInputOption=USER_ENTERED`;

      const writeRes = await fetch(url, {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ values: [["TRUE"]] }),
      });

      if (!writeRes.ok) {
        const errBody = await writeRes.text();
        throw new Error(`Google Sheets write error [${writeRes.status}]: ${errBody}`);
      }

      const result = await writeRes.json();
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Utility: copy formulas from one row to another
    if (action === "copyFormulas") {
      const { fromRow, toRow, cols } = body;
      if (!sheetName || !fromRow || !toRow || !cols) throw new Error("sheetName, fromRow, toRow, cols required");
      const accessToken = await getAccessToken();
      const colRange = `${cols[0]}${fromRow}:${cols[cols.length-1]}${fromRow}`;
      const fmtRange = encodeURIComponent(`'${sheetName}'!${colRange}`);
      const fmtUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${fmtRange}?valueRenderOption=FORMULA`;
      const fmtRes = await fetch(fmtUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (!fmtRes.ok) throw new Error(`Failed to read formulas: ${await fmtRes.text()}`);
      const fmtData = await fmtRes.json();
      const formulas = fmtData.values?.[0] || [];
      const adjusted = formulas.map((f: unknown) => {
        const s = String(f ?? "");
        if (!s || !s.startsWith("=")) return s;
        return s.replace(new RegExp(String(fromRow), "g"), String(toRow));
      });
      const writeRange = encodeURIComponent(`'${sheetName}'!${cols[0]}${toRow}:${cols[cols.length-1]}${toRow}`);
      const writeUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${writeRange}?valueInputOption=USER_ENTERED`;
      const writeRes = await fetch(writeUrl, {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ values: [adjusted] }),
      });
      if (!writeRes.ok) throw new Error(`Formula copy error: ${await writeRes.text()}`);
      const result = await writeRes.json();
      return new Response(JSON.stringify({ success: true, formulas: adjusted, result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "updateCell") {
      const { col, value } = body;
      if (!sheetName || !rowIndex || !col) throw new Error("sheetName, rowIndex, and col are required for updateCell");
      const accessToken = await getAccessToken();
      const range = encodeURIComponent(`'${sheetName}'!${col}${rowIndex}`);
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}?valueInputOption=USER_ENTERED`;

      const writeRes = await fetch(url, {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ values: [[value ?? ""]] }),
      });

      if (!writeRes.ok) {
        const errBody = await writeRes.text();
        throw new Error(`Google Sheets updateCell error [${writeRes.status}]: ${errBody}`);
      }

      const result = await writeRes.json();
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // WRITE operation — add a new row to sheet
    if (action === "addRow") {
      if (!sheetName || !body.values) throw new Error("sheetName and values are required for addRow");
      const accessToken = await getAccessToken();
      const range = encodeURIComponent(`'${sheetName}'!A:R`);
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

      const writeRes = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ values: [body.values] }),
      });

      if (!writeRes.ok) {
        const errBody = await writeRes.text();
        throw new Error(`Google Sheets append error [${writeRes.status}]: ${errBody}`);
      }

      const result = await writeRes.json();
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // WRITE operation — update specific cells in a row
    if (action === "updateRow") {
      if (!sheetName || !rowIndex || !body.values) throw new Error("sheetName, rowIndex, and values are required for updateRow");
      const accessToken = await getAccessToken();
      const range = encodeURIComponent(`'${sheetName}'!A${rowIndex}:R${rowIndex}`);
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}?valueInputOption=USER_ENTERED`;

      const writeRes = await fetch(url, {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ values: [body.values] }),
      });

      if (!writeRes.ok) {
        const errBody = await writeRes.text();
        throw new Error(`Google Sheets update error [${writeRes.status}]: ${errBody}`);
      }

      const result = await writeRes.json();
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Update an operation row without reading or writing column J.
    // Column J is deliberately excluded because S/N is app-only.
    if (action === "updateRowWithoutSerial") {
      if (!sheetName || !rowIndex || !body.values) throw new Error("sheetName, rowIndex, and values are required for updateRowWithoutSerial");
      const accessToken = await getAccessToken();
      const values = body.values as unknown[];
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchUpdate`;
      const writeRes = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          valueInputOption: "USER_ENTERED",
          data: [
            { range: `'${sheetName}'!A${rowIndex}:I${rowIndex}`, values: [values.slice(0, 9)] },
            { range: `'${sheetName}'!K${rowIndex}:R${rowIndex}`, values: [values.slice(10, 18)] },
          ],
        }),
      });

      if (!writeRes.ok) {
        const errBody = await writeRes.text();
        throw new Error(`Google Sheets update error [${writeRes.status}]: ${errBody}`);
      }

      const result = await writeRes.json();
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // WRITE operation — clear a row (행 내용 비우기 = 삭제)
    if (action === "clearRow") {
      if (!sheetName || !rowIndex) throw new Error("sheetName and rowIndex are required for clearRow");
      const accessToken = await getAccessToken();
      const range = encodeURIComponent(`'${sheetName}'!A${rowIndex}:R${rowIndex}`);
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}:clear`;

      const clearRes = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      });

      if (!clearRes.ok) {
        const errBody = await clearRes.text();
        throw new Error(`Google Sheets clear error [${clearRes.status}]: ${errBody}`);
      }

      const result = await clearRes.json();
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // IMPORT operation — sync customers & machines from sheets to Supabase
    if (action === "importCustomersAndMachines") {
      const accessToken = await getAccessToken();
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!supabaseUrl || !serviceRoleKey) throw new Error("Supabase config missing");

      // 1. Read 고객목록
      const custRange = encodeURIComponent(`'${await resolveTab("고객목록", true)}'`) + "!A:D";
      const custUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${custRange}`;
      const custRes = await fetch(custUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (!custRes.ok) throw new Error(`Failed to read 고객목록: ${await custRes.text()}`);
      const custData = await custRes.json();
      const custRows = (custData.values || []).slice(1); // skip header

      // 2. Read 보유기계
      const machRange = encodeURIComponent(`'${await resolveTab("보유기계", true)}'`) + "!A:I";
      const machUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${machRange}`;
      const machRes = await fetch(machUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (!machRes.ok) throw new Error(`Failed to read 보유기계: ${await machRes.text()}`);
      const machData = await machRes.json();
      const machRows = (machData.values || []).slice(1); // skip header

      const headers = {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${serviceRoleKey}`,
        "apikey": serviceRoleKey,
      };

      // Helper: paginated fetch from Supabase REST API
      async function fetchAll(endpoint: string): Promise<any[]> {
        const all: any[] = [];
        let offset = 0;
        const limit = 1000;
        while (true) {
          const res = await fetch(`${supabaseUrl}/rest/v1/${endpoint}${endpoint.includes('?') ? '&' : '?'}limit=${limit}&offset=${offset}`, { headers });
          const data = await res.json();
          if (!Array.isArray(data)) break;
          all.push(...data);
          if (data.length < limit) break;
          offset += limit;
        }
        return all;
      }

      // 3. Upsert customers — use name+phone as unique key
      const existingCustomers = await fetchAll("customers?select=id,name,phone");
      const custMap = new Map<string, string>(); // "name|phone" -> id
      for (const c of existingCustomers) {
        custMap.set(`${c.name}|${c.phone}`, c.id);
      }

      // Sheet 고객ID -> Supabase UUID mapping
      const sheetIdToUuid = new Map<string, string>();

      let custInserted = 0;
      let custSkipped = 0;
      const batchSize = 200;

      for (let i = 0; i < custRows.length; i += batchSize) {
        const batch = custRows.slice(i, i + batchSize);
        const toInsert: { name: string; phone: string; address: string | null }[] = [];
        
        for (const row of batch) {
          const sheetCustId = String(row[0] || "").trim();
          const name = String(row[1] || "").trim();
          const phone = String(row[2] || "").trim();
          const address = row[3] ? String(row[3]).trim() : null;
          if (!name || !phone) { custSkipped++; continue; }

          const key = `${name}|${phone}`;
          if (custMap.has(key)) {
            sheetIdToUuid.set(sheetCustId, custMap.get(key)!);
            custSkipped++;
          } else {
            toInsert.push({ name, phone, address });
          }
        }

        if (toInsert.length > 0) {
          const insRes = await fetch(`${supabaseUrl}/rest/v1/customers`, {
            method: "POST",
            headers: { ...headers, "Prefer": "return=representation" },
            body: JSON.stringify(toInsert),
          });
          if (!insRes.ok) {
            const errText = await insRes.text();
            console.error("Customer insert error:", errText);
          } else {
            const inserted: { id: string; name: string; phone: string }[] = await insRes.json();
            for (const c of inserted) {
              custMap.set(`${c.name}|${c.phone}`, c.id);
            }
            custInserted += inserted.length;
          }
        }
      }

      // Re-map sheet IDs for all customers
      for (const row of custRows) {
        const sheetCustId = String(row[0] || "").trim();
        const name = String(row[1] || "").trim();
        const phone = String(row[2] || "").trim();
        const key = `${name}|${phone}`;
        if (custMap.has(key)) {
          sheetIdToUuid.set(sheetCustId, custMap.get(key)!);
        }
      }

      // 4. Insert machines — skip duplicates by serial_number
      const existingMachines = await fetchAll("machines?select=id,serial_number,model_name,customer_id,sale_date,entry_date");
      const existSerials = new Set(existingMachines.map((m: any) => m.serial_number));
      // 작업기(이앙기용 약제살포기 PS6D·PS8D, 묘매트살포기 TS6DH·TS8DH)도 기계 한 대(kind 작업기)로 넣고,
      // 같은 고객의 같은 조 이앙기(YR6D·YR8D)에 단다 (machines.mounted_on, migration 0099·0100)
      const attachKind = (model: string) => {
        const m = model.trim().toUpperCase().match(/^(PS|TS)([68])D/);
        return m ? { name: m[1] === "PS" ? "약제살포기" : "묘매트살포기", rows: m[2] } : null;
      };
      const ricePlanters = new Map<string, any[]>();
      for (const m of existingMachines) {
        if (!m.customer_id || !/^YR[68]D/i.test(m.model_name ?? "")) continue;
        ricePlanters.set(m.customer_id, [...(ricePlanters.get(m.customer_id) ?? []), m]);
      }
      const pickHost = (customerId: string | null, rows: string, date: string | null) => {
        const hosts = (customerId ? ricePlanters.get(customerId) ?? [] : []).filter((m: any) => new RegExp(`^YR${rows}D`, "i").test(m.model_name));
        const t = date ? Date.parse(date) : NaN;
        const gap = (m: any) => { const v = Math.abs(Date.parse(m.sale_date ?? m.entry_date ?? "") - t); return Number.isFinite(v) ? v : Infinity; };
        return [...hosts].sort((x, y) => gap(x) - gap(y))[0]?.id ?? null;
      };
      const attachToInsert: any[] = [];

      let machInserted = 0;
      let machSkipped = 0;

      for (let i = 0; i < machRows.length; i += batchSize) {
        const batch = machRows.slice(i, i + batchSize);
        const toInsert: any[] = [];

        for (const row of batch) {
          const sheetCustId = String(row[0] || "").trim();
          const machineType = String(row[3] || "").trim();
          const modelName = String(row[4] || "").trim();
          const engineNumber = String(row[5] || "").trim() || null;
          const serialNumber = String(row[6] || "").trim();
          const saleDate = String(row[7] || "").trim() || null;
          const classification = String(row[8] || "").trim() || null;

          if (!serialNumber || !modelName) { machSkipped++; continue; }
          if (existSerials.has(serialNumber)) { machSkipped++; continue; }

          const customerId = sheetIdToUuid.get(sheetCustId) || null;

          const kind = attachKind(modelName);
          const hostId = kind ? pickHost(customerId, kind.rows, saleDate) : null;
          if (kind && hostId) {
            attachToInsert.push({
              customer_id: customerId,
              model_name: modelName.toUpperCase(),
              serial_number: serialNumber,
              machine_type: "새기계",
              entry_date: saleDate || new Date().toISOString().split("T")[0],
              sale_date: saleDate || null,
              status: "판매완료",
              classification: kind.name,
              manufacturer: "얀마",
              kind: "작업기",
              mounted_on: hostId,
            });
            existSerials.add(serialNumber);
            continue;
          }

          toInsert.push({
            customer_id: customerId,
            model_name: modelName,
            serial_number: serialNumber,
            machine_type: machineType || "기타",
            entry_date: saleDate || new Date().toISOString().split("T")[0],
            purchase_price: 0,
            sale_date: saleDate || null,
            sale_price: null,
            status: "판매완료",
            engine_number: engineNumber,
            classification: classification,
          });
          existSerials.add(serialNumber);
        }

        if (toInsert.length > 0) {
          const insRes = await fetch(`${supabaseUrl}/rest/v1/machines`, {
            method: "POST",
            headers: { ...headers, "Prefer": "return=minimal" },
            body: JSON.stringify(toInsert),
          });
          if (!insRes.ok) {
            const errText = await insRes.text();
            console.error("Machine insert error:", errText);
          } else {
            machInserted += toInsert.length;
          }
        }
      }

      let attachInserted = 0;
      if (attachToInsert.length > 0) {
        const post = (rows: any[]) => fetch(`${supabaseUrl}/rest/v1/machines`, {
          method: "POST",
          headers: { ...headers, "Prefer": "return=minimal" },
          body: JSON.stringify(rows),
        });
        let attRes = await post(attachToInsert);
        if (!attRes.ok) {
          // 달 수 없는 이앙기(작업기로 적힌 것 등)가 섞여 있으면 달지 않고 작업기 한 대로만 넣는다
          console.error("Attachment mount error:", await attRes.text());
          attRes = await post(attachToInsert.map(({ mounted_on: _m, ...r }) => r));
        }
        if (attRes.ok) attachInserted = attachToInsert.length;
        else console.error("Attachment insert error:", await attRes.text());
      }

      return new Response(JSON.stringify({
        success: true,
        attachments: { inserted: attachInserted },
        customers: { inserted: custInserted, skipped: custSkipped, total: custRows.length },
        machines: { inserted: machInserted, skipped: machSkipped, total: machRows.length },
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 시트 → 재고 덮어쓰기(syncInventory)는 없앴다 (2026-12-17). 옛 시트 값으로 재고·가격을 덮어써서
    // (쉼표 있는 가격 「366,700」을 366으로 읽음) 되돌렸고, DB 트리거도 서버 키의 재고 직접 쓰기를 막는다.
    if (action === "syncInventory") {
      return new Response(JSON.stringify({ error: "시트 동기화는 없앤 기능이에요. 재고는 앱에서 직접 고쳐 주세요." }), {
        status: 410,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // WRITE operation — clear a row (delete content)
    if (action === "clearRow") {
      if (!sheetName || !rowIndex) throw new Error("sheetName and rowIndex are required for clearRow");
      const accessToken = await getAccessToken();
      const range = encodeURIComponent(`'${sheetName}'!A${rowIndex}:R${rowIndex}`);
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}?valueInputOption=USER_ENTERED`;

      const writeRes = await fetch(url, {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ values: [["", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""]] }),
      });

      if (!writeRes.ok) {
        const errBody = await writeRes.text();
        throw new Error(`Google Sheets clearRow error [${writeRes.status}]: ${errBody}`);
      }

      const result = await writeRes.json();
      return new Response(JSON.stringify({ success: true, result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // READ operation — use service account OAuth for restricted sheets
    if (!tab) throw new Error("Tab name is required");

    const realTab = await resolveTab(String(tab), true);
    const accessToken = await getAccessToken();
    const range = encodeURIComponent(`'${realTab}'!A:R`);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}`;
    console.log("Fetching URL (OAuth):", url);

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Google Sheets API error [${response.status}]: ${errorBody}`);
    }

    const data = await response.json();

    return new Response(JSON.stringify(data), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    console.error("Google Sheets error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
