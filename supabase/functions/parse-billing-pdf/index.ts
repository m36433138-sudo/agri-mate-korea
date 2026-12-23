import { requireCaller } from "../_shared/auth.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { askClaude, imageBlock, jsonFormat, jsonOf, pdfBlock, runAi } from "../_shared/claude.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SYSTEM_PROMPT = `당신은 한국 농기계 대리점(광문농기)의 "청구서" PDF를 수리이력 데이터로 변환하는 파서입니다.

청구서 표 컬럼: 월일 / 품명 / 수량 / 단위 / 단가 / 합계액 / 입금액 / 잔액
- 월일이 " 인 행은 바로 위 행과 같은 날짜입니다.
- 헤더의 기간(예: 2026-01-01 ~ 2026-12-31)에서 연도를 구해 날짜를 YYYY-MM-DD 로 만듭니다.

한 건(그룹)으로 묶는 규칙:
- "콤바인수리-YH1150(H3099)", "YH1150/", "YT470/1213H" 처럼 기계/모델이 적힌 줄이 나오면 그 지점부터 새 그룹을 시작합니다.
- 기계 줄이 없는 상태에서 부품이 나오면 그 날짜로 그룹을 만듭니다(machine_label 은 빈 값).
- 이후 나오는 부품/공임/메모 줄은 현재 그룹에 속합니다.

행 분류:
- 품명이 "부품명(부품코드)" 형태이고 단위가 EA 인 경우 → 부품(parts). part_code 는 괄호 안의 코드(대문자로 정리), part_name 은 괄호 앞 이름, quantity 는 수량, unit_price 는 단가.
- 품명에 "공임" 이 포함되면 → labor_cost 에 합계액을 더하고, 괄호 안 이름은 technician 으로.
- "[이월]", "[합계]", "[입금]" 행은 그룹에 넣지 않습니다.
- total 에는 표 맨 아래 "[합계]" 행의 "합계액" 숫자를 그대로 적습니다(이월·입금·잔액이 아님). 합계 행이 없으면 null.
- 그 밖에 금액이 0인 설명 줄(예: "-본인꺼에서장착", "보험사 연락처 - 010-...")은 notes 에 한 줄씩 모읍니다.
- 금액이 있지만 부품 코드가 없는 작업 항목(예: "하부용접", "탈곡통교체(본인꺼이설)비", "탈곡통에대해세금발생")은 labor_cost 에 합계액을 더하고 description 에 그 이름을 적습니다.

기계 줄 해석:
- "콤바인수리-YH1150(H3099)" → machine_type "콤바인", model "YH1150", serial "H3099"
- "YT470/1213H" → model "YT470", operating_hours 1213
- "YH1150/" → model "YH1150"

출력 예시:
{
  "customer_name": "고객명",
  "period": "2026",
  "total": 2875000,
  "groups": [
    {
      "date": "2026-01-22",
      "machine_type": "콤바인",
      "model": "YH1150",
      "serial": "H3099",
      "operating_hours": null,
      "technician": "마성수",
      "labor_cost": 1500000,
      "description": "수리 요약",
      "notes": "메모 줄들",
      "parts": [{ "part_code": "1E9110-32153", "part_name": "플레이트,인렛피", "quantity": 1, "unit_price": 1375000 }]
    }
  ]
}

답하기 전에 검산합니다: 모든 그룹의 labor_cost 와 (quantity × unit_price)를 더한 값이 total 과 같은지. 안 맞으면 빠뜨린 줄이나 잘못 읽은 숫자를 다시 찾되, 맞추려고 숫자를 지어내지 않습니다.`;

const N = (type: string) => ({ anyOf: [{ type }, { type: "null" }] });
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const SCHEMA = obj({
  customer_name: { type: "string" },
  period: { type: "string" },
  total: N("number"),
  groups: { type: "array", items: obj({
    date: { type: "string" }, machine_type: { type: "string" }, model: { type: "string" }, serial: { type: "string" },
    operating_hours: N("number"), technician: { type: "string" }, labor_cost: { type: "number" },
    description: { type: "string" }, notes: { type: "string" },
    parts: { type: "array", items: obj({ part_code: { type: "string" }, part_name: { type: "string" }, quantity: { type: "number" }, unit_price: { type: "number" } }) },
  }) },
});

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await requireCaller(req, corsHeaders, { staff: true });
  if (caller instanceof Response) return caller;


  const { file, mime } = await req.json().catch(() => ({}));
  if (!file || typeof file !== "string") {
    return new Response(JSON.stringify({ error: "파일을 올려 주세요." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  return await runAi(caller.userId, "parse-billing-pdf", corsHeaders, async (run) => {
    const base64 = file.includes(",") ? file.split(",")[1] : file;
    const fileMime = typeof mime === "string" && mime ? mime : "application/pdf";
    const block = fileMime.startsWith("image/") ? imageBlock(`data:${fileMime};base64,${base64}`) : pdfBlock(base64);
    const msg = await askClaude(run, {
      max_tokens: 48000,
      output_config: { effort: "medium", ...jsonFormat(SCHEMA) },
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: [block, { type: "text", text: "이 청구서를 규칙에 따라 JSON 으로 변환해 주세요." }] }],
    }, req.signal);
    const parsed: any = jsonOf(msg);

    const groups = Array.isArray(parsed.groups) ? parsed.groups : [];
    const normalized = groups.map((g: any) => ({
      date: typeof g.date === "string" ? g.date : "",
      machine_type: g.machine_type || "",
      model: g.model || "",
      serial: g.serial || "",
      operating_hours: Number(g.operating_hours) || null,
      technician: g.technician || "",
      labor_cost: Number(g.labor_cost) || 0,
      description: g.description || "",
      notes: g.notes || "",
      parts: (Array.isArray(g.parts) ? g.parts : []).map((p: any) => ({
        part_code: String(p.part_code || "").toUpperCase().trim(),
        part_name: String(p.part_name || "").trim(),
        quantity: Number(p.quantity) || 1,
        unit_price: Number(p.unit_price) || 0,
      })),
    }));

    return {
      customer_name: parsed.customer_name || "", period: parsed.period || "", groups: normalized,
      total: typeof parsed.total === "number" ? parsed.total : null, degraded: run.degraded || undefined,
    };
  }, "청구서를 분석하지 못했습니다.");
});
