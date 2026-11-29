import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createOpenAI } from "npm:@ai-sdk/openai@2";
import { streamText, Output, jsonSchema } from "npm:ai@5";
import { createLovableAiGatewayRunIdFetch, getLovableAiGatewayRunId } from "../_shared/run-id.ts";
import { aiErrorMessage, aiStatusOf } from "../_shared/aiError.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

export const EXPENSE_CATEGORIES = [
  "부품 매입", "유류비", "차량 유지", "공구·장비", "소모품", "식대", "운송·택배",
  "통신비", "전기·수도·가스", "임대료", "보험료", "세금·수수료", "광고·인쇄", "기타",
];

const nullable = (type: string) => ({ type: [type, "null"] });
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["doc_type", "vendor", "business_number", "date", "payment_method", "card_last4", "total", "vat", "statement_balance", "items"],
  properties: {
    doc_type: { type: "string", enum: ["영수증", "거래명세서", "세금계산서", "카드명세서", "기타"] },
    vendor: nullable("string"),
    business_number: nullable("string"),
    date: { ...nullable("string"), description: "YYYY-MM-DD" },
    payment_method: { ...nullable("string"), description: "카드, 현금, 계좌이체 등" },
    card_last4: { ...nullable("string"), description: "카드번호 끝 4자리 숫자" },
    total: nullable("number"),
    vat: nullable("number"),
    statement_balance: { ...nullable("number"), description: "명세서에 찍힌 남은 미수·잔액(이번 금액 포함)" },
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date", "merchant", "description", "quantity", "unit_price", "amount", "category"],
        properties: {
          date: { ...nullable("string"), description: "카드명세서의 이용일 YYYY-MM-DD (아니면 null)" },
          merchant: { ...nullable("string"), description: "카드명세서의 가맹점 (아니면 null)" },
          description: { type: "string" },
          quantity: nullable("number"),
          unit_price: nullable("number"),
          amount: { type: "number" },
          category: { type: "string", enum: EXPENSE_CATEGORIES },
        },
      },
    },
  },
} as const;

const INSTRUCTIONS = `당신은 한국 농기계 대리점(광문농기)의 경리 담당입니다. 첨부된 영수증·청구서·세금계산서를 읽어 지출 항목을 뽑습니다.
- 품목(줄)마다 하나씩 items에 넣고, 금액은 원 단위 숫자(쉼표 없이). 줄 구분이 없으면 전체를 한 항목으로.
- category는 목록 중 가장 알맞은 것: 농기계 부품·오일·필터는 「부품 매입」, 주유소 경유·휘발유는 「유류비」, 차량 정비·세차·통행료는 「차량 유지」, 식당·카페는 「식대」.
- 날짜는 YYYY-MM-DD. 상호(vendor), 사업자번호, 결제수단, 합계(total), 부가세(vat)를 읽을 수 없으면 null.
- 부품번호(예: 1A1040-26060, 12345-67890)가 보이면 그 줄의 description 맨 앞에 그대로 적고, 부품 매입 줄은 수량·단가를 꼭 채울 것.
- doc_type: 가게 영수증·카드 전표는 「영수증」, 품목이 줄줄이 있는 거래처 명세서·청구서는 「거래명세서」, 세금계산서는 「세금계산서」, 카드사 이용대금 명세서(여러 가맹점 결제 목록)는 「카드명세서」.
- 거래명세서·청구서에 「전잔액/전미수/미수금/총잔액/외상잔액/잔액」처럼 거래처가 받을 남은 돈이 찍혀 있으면 이번 금액까지 더한 최종 잔액을 statement_balance 에 (없으면 null).
- 카드번호가 보이면(예: 1234-****-****-5678) 끝 4자리를 card_last4 에.
- 카드명세서는 결제 한 건이 한 줄: date(이용일), merchant(가맹점), description(가맹점명 또는 내용), amount, category(가맹점 종류로 판단). 취소·할인 줄은 금액을 음수로.
- 카드명세서가 아니면 줄마다 date·merchant 는 null.
- 보이지 않는 값은 지어내지 말 것.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return json({ error: "로그인이 필요합니다." }, 401);
    const [{ data: admin }, { data: perm }] = await Promise.all([
      userClient.rpc("has_role", { _user_id: u.user.id, _role: "admin" }),
      userClient.rpc("has_permission", { _user_id: u.user.id, _permission: "manage_expenses" }),
    ]);
    if (!admin && !perm) return json({ error: "지출 등록 권한이 없습니다." }, 403);

    const body = await req.json().catch(() => ({}));
    const file = typeof body.file === "string" ? body.file : "";
    const filename = typeof body.filename === "string" && body.filename ? body.filename.slice(0, 120) : "receipt.pdf";
    const isImage = file.startsWith("data:image/");
    const isPdf = file.startsWith("data:application/pdf;base64,");
    if ((!isImage && !isPdf) || file.length > 14_000_000) return json({ error: "사진(JPG·PNG) 또는 PDF만 올릴 수 있습니다. (10MB 이하)" }, 400);

    const apiKey = Deno.env.get("LOVABLE_API_KEY");
    if (!apiKey) return json({ error: "AI 설정이 없습니다." }, 500);

    const runIdFetch = createLovableAiGatewayRunIdFetch(getLovableAiGatewayRunId(req));
    const provider = createOpenAI({
      baseURL: "https://ai.gateway.lovable.dev/v1",
      apiKey,
      headers: { "Lovable-API-Key": apiKey, "X-Lovable-AIG-SDK": "vercel-ai-sdk" },
      fetch: runIdFetch.fetch,
    });
    const media = isImage
      ? { type: "image" as const, image: new URL(file) }
      : { type: "file" as const, data: file.slice("data:application/pdf;base64,".length), mediaType: "application/pdf", filename };
    // streamText는 AI 호출 실패를 onError로만 넘기고 result.text는 다른 오류로 끝나서,
    // 진짜 원인(402 크레딧 부족 등)을 여기서 잡아 둔다.
    let aiError: unknown = null;
    const result = streamText({
      onError: ({ error }) => { aiError = error; console.error("[read-receipt] AI error", error); },
      model: provider.responses("openai/gpt-6.1-sol"),
      system: INSTRUCTIONS,
      messages: [{ role: "user", content: [{ type: "text", text: "이 영수증/청구서의 지출 항목을 JSON으로 정리해 주세요." }, media] }],
      experimental_output: Output.object({ schema: jsonSchema(SCHEMA as any) }),
      abortSignal: req.signal,
      providerOptions: {
        openai: {
          store: false,
          strictJsonSchema: true,
          forceReasoning: true,
          reasoningEffort: "low",
          reasoningSummary: "auto",
          include: ["reasoning.encrypted_content"],
        },
      },
    });
    let text = "";
    try {
      text = await result.text;
    } catch (e) {
      const status = aiStatusOf(aiError) ?? aiStatusOf(e) ?? 502;
      const msg = aiErrorMessage(status) ?? "영수증을 읽지 못했습니다.";
      return json({ error: msg }, status);
    }
    if (!text.trim()) return json({ error: "영수증 내용을 읽지 못했습니다. 더 밝고 반듯하게 찍어 주세요." }, 422);
    let parsed: any;
    try { parsed = JSON.parse(text); } catch { return json({ error: "AI 응답을 해석하지 못했습니다." }, 502); }
    const items = (Array.isArray(parsed.items) ? parsed.items : [])
      .filter((i: any) => i && typeof i.amount === "number")
      .map((i: any) => ({ ...i, category: EXPENSE_CATEGORIES.includes(i.category) ? i.category : "기타" }));
    const last4 = typeof parsed.card_last4 === "string" ? (parsed.card_last4.match(/\d{4}$/)?.[0] ?? null) : null;
    return json({ ...parsed, card_last4: last4, items });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "판독 실패" }, 500);
  }
});
