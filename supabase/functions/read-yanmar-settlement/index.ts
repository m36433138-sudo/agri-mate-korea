import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { askClaude, imageBlock, jsonFormat, jsonOf, runAi } from "../_shared/claude.ts";

/**
 * 얀마 「○○대리점 판매 정산서」 그림(PDF 1쪽을 화면에서 그림으로 바꾼 것) → 줄별 숫자.
 * 읽기만 한다: 저장은 화면에서 세무·마감 권한이 있는 직원이 확인하고 save_yanmar_settlement로 한다.
 * images: [쪽 전체, 왼쪽 절반, 오른쪽 절반] (작은 숫자를 또렷하게 읽으려고 절반을 크게 같이 보낸다)
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const nullable = (type: string, description?: string) => ({ anyOf: [{ type }, { type: "null" }], ...(description ? { description } : {}) });
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["is_settlement", "month", "dealer", "carry_over", "bill_cash_fee", "e_bill_issue_on", "cash_due_on", "adjustments", "lines"],
  properties: {
    is_settlement: { type: "boolean", description: "얀마 대리점 판매 정산서이면 true" },
    month: nullable("string", "제목의 정산 달 YYYY-MM"),
    dealer: nullable("string", "제목의 대리점 이름 (예: 장흥대리점)"),
    carry_over: nullable("number", "참고 정보 「전월 이월금」"),
    bill_cash_fee: nullable("number", "참고 정보 「15일 어음 현금 결제 수수료」"),
    e_bill_issue_on: nullable("string", "「전자어음 발행시 YYYY년 MM월 DD일 발행 요망」의 날짜 YYYY-MM-DD"),
    cash_due_on: nullable("string", "표 머리 「현금결제시」 밑 괄호 날짜 그대로 (예: 26.05.15)"),
    adjustments: {
      type: "array",
      description: "「대리점 지급 및 공제 대상」 상자의 항목들. 합계 줄은 넣지 않는다",
      items: {
        type: "object", additionalProperties: false, required: ["label", "amount", "side"],
        properties: {
          label: { type: "string", description: "항목 이름 그대로 (조기결제수수료, 과입금, 50시간비용, 클레임, 융자금잔액, 판매금융잔액 …)" },
          amount: { type: "number", description: "적힌 금액 그대로 (- 부호 포함)" },
          side: { type: "string", enum: ["pay", "collect"], description: "[지급 대상] 칸이면 pay, [수금 대상] 칸이면 collect" },
        },
      },
    },
    lines: {
      type: "array",
      description: "표의 줄을 위에서부터. 맨 아래 「매출 총 합계」 줄은 넣지 않는다",
      items: {
        type: "object", additionalProperties: false,
        required: ["label", "unit_price", "qty", "supply", "vat_incl", "incentives", "cash_fee", "deduct_bill", "deduct_cash", "due_bill", "due_bill_on", "due_cash", "extra", "note"],
        properties: {
          label: { type: "string", description: "형식 칸 첫 줄 (모델명, 부품매출, 유상수리, 판촉물매출, 외상매출금 …)" },
          unit_price: nullable("number", "형식 밑 괄호 (₩ …) 금액. ₩ - 이면 null"),
          qty: nullable("number", "수량. - 이면 null"),
          supply: { type: "number", description: "판매 공급가액" },
          vat_incl: { type: "number", description: "판매 VAT포함" },
          incentives: {
            type: "array", description: "「판매 장려금」 묶음의 칸마다 (기본장려금, 대리점평가, 오일 대, 특별장려금 …). - 이거나 빈 칸은 넣지 않는다",
            items: {
              type: "object", additionalProperties: false, required: ["name", "amount", "rate"],
              properties: { name: { type: "string", description: "칸 머리 이름" }, amount: { type: "number" }, rate: nullable("number", "괄호 비율. 5%면 0.05") },
            },
          },
          cash_fee: nullable("number", "현금결제 수수료"),
          deduct_bill: nullable("number", "「판매장려금 및 수수료」 어음결제시"),
          deduct_cash: nullable("number", "「판매장려금 및 수수료」 현금결제시"),
          due_bill: nullable("number", "「수금대상금액」 어음결제시. - 이면 null"),
          due_bill_on: nullable("string", "그 줄 어음결제 만기일 (머리 괄호 날짜, 줄마다 다르면 그 줄 날짜) 예: 26.08.31"),
          due_cash: nullable("number", "「수금대상금액」 현금결제시"),
          extra: {
            type: "array", description: "위에 없는 다른 칸(예: 당좌미개설 수금기한외 수수료·공제·수금대상)이 있으면 칸 이름과 금액",
            items: { type: "object", additionalProperties: false, required: ["name", "amount"], properties: { name: { type: "string" }, amount: nullable("number") } },
          },
          note: nullable("string", "비고 칸 글"),
        },
      },
    },
  },
} as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return json({ error: "로그인이 필요합니다." }, 401);
    const { data: ok } = await userClient.rpc("_can_view_accounting");
    if (!ok) return json({ error: "세무·마감 권한이 있어야 정산서를 읽을 수 있어요." }, 403);

    const body = await req.json().catch(() => ({}));
    const images: string[] = (Array.isArray(body.images) ? body.images : []).filter((s: unknown): s is string => typeof s === "string" && s.startsWith("data:image/"));
    if (!images.length || images.length > 3 || images.some((s) => s.length > 7_000_000)) return json({ error: "정산서 그림(1~3장)이 올바르지 않아요." }, 400);
    const labels = ["쪽 전체", "왼쪽 절반 (크게)", "오른쪽 절반 (크게)"];

    return await runAi(u.user.id, "read-yanmar-settlement", corsHeaders, async (run) => {
      const msg = await askClaude(run, {
        max_tokens: 24000,
        output_config: { effort: "medium", ...jsonFormat(SCHEMA) },
        system:
          "You transcribe a Yanmar Korea monthly dealer sales settlement sheet (「YYYY년 MM월 ○○대리점 판매 정산서」) into JSON. Copy every number exactly as printed; never round, never compute a missing value, never guess digits — use null when a cell is '-' or blank or unreadable.\n" +
          "Layout: a title with month and dealer; a 「참고 정보」 box (전월 이월금, 15일 어음 현금 결제 수수료); a 「대리점 지급 및 공제 대상」 box with a left column [지급 대상] (side pay) and a right column [수금 대상] (side collect), each with label/amount rows and a 합계 row you must skip; a notice 「전자어음 발행시 YYYY년 MM월 DD일 발행 요망」; then a table.\n" +
          "Table columns from left: 형식 (model name with the unit supply price in parentheses (₩ …) under it), 판매 group (수량, 공급가액, VAT포함), 판매 장려금 group (two to four named columns such as 기본장려금, 대리점평가, 오일 대, with the rate in parentheses under the amount), 현금결제 수수료 (3%), 판매장려금 및 수수료 group (어음결제시 with a percent under it, 현금결제시), 수금대상금액 group (어음결제시 with the maturity date in parentheses in the header, 현금결제시 with the cash due date in parentheses), then 비고. Some months add extra columns (e.g. 당좌미개설 수금기한외 …) — put those in extra. Some months show two different maturity dates on different rows; use the date that applies to that row.\n" +
          "Rows: machine models (e.g. YH6115-P, YNK-RW200), then 부품매출, 유상수리, and rows such as 판촉물매출, ODM 정산금, 외상매출금. Skip the 매출 총 합계 row.\n" +
          "You get the whole page and, when sent, its left and right halves enlarged; use the halves to read small digits and the whole page to keep the rows aligned (the right half has no 형식 column, so match rows by their order and by the 현금결제 수수료 column that both halves show).\n" +
          "Self-check before answering: on every row, the 판매 장려금 amounts add up to 어음결제시 장려금 및 수수료, that plus 현금결제 수수료 equals 현금결제시, VAT포함 minus each of those equals the 수금대상금액. If a check fails, look at the digits again.\n" +
          "If the image is not such a settlement sheet, set is_settlement false and leave the lists empty.",
        messages: [{
          role: "user",
          content: [
            ...images.flatMap((i, n) => [{ type: "text" as const, text: `그림 ${n + 1}: ${labels[n] ?? ""}` }, imageBlock(i)]),
            { type: "text", text: "이 정산서를 줄별로 옮겨 주세요." },
          ],
        }],
      }, req.signal);
      return { read: jsonOf(msg), degraded: run.degraded || undefined };
    }, "정산서를 읽지 못했어요.");
  } catch (e) {
    console.error("read-yanmar-settlement", e);
    return json({ error: "사진을 읽지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
});
