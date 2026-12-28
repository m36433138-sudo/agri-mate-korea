import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { askClaude, imageBlock, jsonFormat, jsonOf, runAi } from "../_shared/claude.ts";

/**
 * 제조번호판(명판) 사진 → 제조사·모델(형식)·제조번호·엔진·연식.
 * 읽기만 한다: 기계 등록은 화면에서 직원이 확인하고 저장한다.
 * 같은 제조번호 기계가 이미 있으면 그 기계도 알려 준다 (두 번 등록하지 않게).
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const nullable = (type: string, description?: string) => ({ anyOf: [{ type }, { type: "null" }], ...(description ? { description } : {}) });
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["is_plate", "manufacturer", "model_name", "serial_number", "engine_model", "engine_serial", "made", "horsepower", "kind", "other_lines"],
  properties: {
    is_plate: { type: "boolean", description: "기계 명판·제조번호판이 보이면 true" },
    manufacturer: nullable("string", "제조사. 얀마/구보다/LS/TYM/대동/국제/존디어/기타 중 하나로"),
    model_name: nullable("string", "형식(MODEL/TYPE) 그대로"),
    serial_number: nullable("string", "제조번호(SERIAL No./기번/차대번호) 그대로. '/' 뒤에 붙은 작업기 번호도 그대로"),
    engine_model: nullable("string"),
    engine_serial: nullable("string"),
    made: nullable("string", "제조년월 YYYY-MM 또는 YYYY"),
    horsepower: nullable("number", "마력(PS)"),
    kind: { anyOf: [{ type: "string", enum: ["트랙터", "콤바인", "이앙기", "기타"] }, { type: "null" }] },
    other_lines: { type: "array", items: { type: "string" }, description: "그 밖에 명판에 적힌 줄 (최대 6줄)" },
  },
} as const;

type Plate = {
  is_plate: boolean; manufacturer: string | null; model_name: string | null; serial_number: string | null;
  engine_model: string | null; engine_serial: string | null; made: string | null; horsepower: number | null;
  kind: "트랙터" | "콤바인" | "이앙기" | "기타" | null; other_lines: string[];
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return json({ error: "로그인이 필요합니다." }, 401);
    const { data: staff } = await userClient.rpc("is_staff", { _user_id: u.user.id });
    if (!staff) return json({ error: "권한이 없습니다." }, 403);

    const body = await req.json().catch(() => ({}));
    const images: string[] = (Array.isArray(body.images) ? body.images : [body.image]).filter((s: unknown): s is string => typeof s === "string" && s.startsWith("data:image/"));
    if (!images.length || images.length > 3 || images.some((s) => s.length > 8_000_000)) return json({ error: "명판 사진(1~3장)이 올바르지 않습니다." }, 400);

    return await runAi(u.user.id, "read-machine-plate", corsHeaders, async (run) => {
      const msg = await askClaude(run, {
        max_tokens: 6000,
        output_config: { effort: "low", ...jsonFormat(SCHEMA) },
        system:
          "You read identification plates (명판, 제조번호판) of agricultural machines sold in Korea: tractors, combines, rice transplanters and implements from Yanmar (얀마), Kubota (구보다), LS, TYM, Daedong (대동), Kukje (국제), John Deere (존디어). " +
          "Copy the model (형식/MODEL/TYPE) and serial number (제조번호/SERIAL No./기번/차대번호) exactly as printed, keeping letters, digits, hyphens and slashes. " +
          "Yanmar rice transplanters may print a combined serial such as YMJN0012KTF600061/TFT08500150 — keep the whole string. " +
          "Do not confuse the engine number (엔진번호) with the machine serial. If a field is not readable, return null. Never guess digits. " +
          "kind: 트랙터 for tractors (YT, EF, LT…), 콤바인 for combines (YH, AW…), 이앙기 for rice transplanters (YR, VP…), else 기타. " +
          "If the photo is not a machine plate, set is_plate false.",
        messages: [{
          role: "user",
          content: [...images.map((i) => imageBlock(i)), { type: "text", text: "이 기계 명판에서 제조사·형식·제조번호를 읽어 주세요." }],
        }],
      }, req.signal);
      const plate = jsonOf<Plate>(msg);
      const serial = (plate.serial_number ?? "").trim();
      // 이미 등록된 기계인지 (제조번호 그대로, 또는 '/' 앞 본체 번호)
      let existing: { id: string; model_name: string; serial_number: string; status: string | null; machine_type: string | null; customer: string | null }[] = [];
      if (serial) {
        const head = serial.split("/")[0].trim();
        // 필터 문법·와일드카드가 섞이지 않게 영문·숫자·하이픈·점·슬래시만 남긴다
        const safe = (s: string) => s.replace(/[^A-Za-z0-9\-./]/g, "");
        const cands = [...new Set([safe(serial), safe(head)].filter((s) => s.length >= 4))];
        const orExpr = cands.flatMap((c) => [`serial_number.eq."${c}"`, `serial_number.ilike."${c}/*"`]).join(",");
        const { data } = cands.length
          ? await userClient.from("machines").select("id, model_name, serial_number, status, machine_type, customers(name)").or(orExpr).limit(5)
          : { data: [] };
        existing = (data ?? []).map((m: any) => ({ id: m.id, model_name: m.model_name, serial_number: m.serial_number, status: m.status, machine_type: m.machine_type, customer: m.customers?.name ?? null }));
      }
      return { plate, existing, degraded: run.degraded || undefined };
    }, "명판을 읽지 못했습니다.");
  } catch (e) {
    console.error("read-machine-plate", e);
    return json({ error: "사진을 읽지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
});
