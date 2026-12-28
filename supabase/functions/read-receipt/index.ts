import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { AI_FEATURES } from "../_shared/aiModels.ts";
import { askClaude, imageBlock, jsonFormat, jsonOf, pdfBlock, runAi } from "../_shared/claude.ts";
import { pickReading, receiptProblems, sumMatches, validBizNo, type ReceiptCheck } from "../_shared/receiptCheck.ts";

/** 다시 읽기는 처음 읽기가 이보다 빨리 끝났을 때만, 전체가 이 안에 끝나게 (함수 응답 제한 150초) */
const REREAD_START_MS = 60_000;
const TOTAL_MS = 135_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

export const EXPENSE_CATEGORIES = [
  "부품 매입", "유류비", "차량 유지", "공구·장비", "소모품", "식대", "복리후생", "접대", "여비·교통", "운송·택배",
  "통신비", "전기·수도·가스", "임대료", "보험료", "세금·공과금", "수수료", "수선", "교육", "이자", "경조사", "광고·인쇄", "기타", "세금·수수료",
];

const nullable = (type: string) => ({ anyOf: [{ type }, { type: "null" }] });
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["doc_type", "vendor", "business_number", "date", "payment_method", "card_last4", "total", "vat", "statement_balance", "items"],
  properties: {
    doc_type: { type: "string", enum: ["영수증", "거래명세서", "세금계산서", "카드명세서", "기타"] },
    vendor: { ...nullable("string"), description: "판 곳(공급자) 상호. 공급받는자(우리 회사)가 아니다" },
    business_number: { ...nullable("string"), description: "판 곳(공급자) 사업자등록번호 10자리" },
    date: { ...nullable("string"), description: "YYYY-MM-DD" },
    payment_method: { ...nullable("string"), description: "카드, 현금, 계좌이체 등" },
    card_last4: { ...nullable("string"), description: "카드번호 끝 4자리 숫자" },
    total: { ...nullable("number"), description: "이 종이의 이번 거래 총액. 세액 칸이 따로 있으면 공급가액+세액" },
    vat: { ...nullable("number"), description: "찍힌 세액(부가세). 없으면 null" },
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
          category: { type: "string", enum: EXPENSE_CATEGORIES.filter((c) => c !== "접대" && c !== "세금·수수료") },
        },
      },
    },
  },
} as const;

const INSTRUCTIONS = `당신은 한국 농기계 대리점(광문농기)의 경리 담당입니다. 첨부된 영수증·청구서·세금계산서를 읽어 지출 항목을 뽑습니다.
- 품목(줄)마다 하나씩 items에 넣고, 금액은 원 단위 숫자(쉼표 없이). 줄 구분이 없으면 전체를 한 항목으로.
- category는 목록 중 가장 알맞은 것: 농기계 부품·오일·필터는 「부품 매입」, 주유소 경유·휘발유는 「유류비」, 차량 정비·세차·통행료는 「차량 유지」, 식당·카페는 「식대」, 숙박·버스·기차·주차는 「여비·교통」, 재산세·자동차세·과태료·협회비는 「세금·공과금」, 세무사·법무사·은행·카드 연회비는 「수수료」, 건물·사무실 수리는 「수선」, 교육비·강의료는 「교육」, 꽃집 화환·조의금은 「경조사」, 직원 간식·작업복은 「복리후생」. 「접대」는 영수증만으로 알 수 없으니 쓰지 않는다. 「세금·수수료」는 예전 이름이라 쓰지 않는다.
- 날짜는 YYYY-MM-DD. 상호(vendor), 사업자번호, 결제수단, 합계(total), 부가세(vat)를 읽을 수 없으면 null.
- vendor·business_number는 물건을 판 쪽(공급자)입니다. 「공급받는자」·「귀하」·「귀중」 쪽(광문, 광문농기 등 우리 회사)을 적지 마세요.
- 단가·금액은 종이에 찍힌 그대로. 공급가액 칸과 세액 칸이 따로 있으면 amount는 그 줄의 공급가액, vat는 세액 합계, total은 둘을 더한 총액.
- 「소계」「합계」「전잔액」「이월」 줄은 items에 넣지 마세요. 할인·에누리·반품 줄은 금액을 음수로 넣으세요.
- 같은 명세서가 공급자 보관용·공급받는자 보관용으로 두 번 찍혀 있으면 한 번만 읽으세요.
- 부품번호(예: 1A1040-26060, 12345-67890)가 보이면 그 줄의 description 맨 앞에 그대로 적고, 부품 매입 줄은 수량·단가를 꼭 채울 것.
- doc_type: 가게 영수증·카드 전표는 「영수증」, 품목이 줄줄이 있는 거래처 명세서·청구서는 「거래명세서」, 세금계산서는 「세금계산서」, 카드사 이용대금 명세서(여러 가맹점 결제 목록)는 「카드명세서」.
- 거래명세서·청구서에 「전잔액/전미수/미수금/총잔액/외상잔액/잔액」처럼 거래처가 받을 남은 돈이 찍혀 있으면 이번 금액까지 더한 최종 잔액을 statement_balance 에 (없으면 null).
- 카드번호가 보이면(예: 1234-****-****-5678) 끝 4자리를 card_last4 에.
- 카드명세서는 결제 한 건이 한 줄: date(이용일), merchant(가맹점), description(가맹점명 또는 내용), amount, category(가맹점 종류로 판단). 취소·할인 줄은 금액을 음수로.
- 카드명세서가 아니면 줄마다 date·merchant 는 null.
- 보이지 않는 값은 지어내지 말 것.
- 답하기 전에 검산: 줄마다 수량×단가 = 금액인지, 줄 합계(또는 줄 합계+세액)가 합계와 같은지. 안 맞으면 그 숫자를 다시 보되(1·7, 3·8, 5·6, 0·8, 쉼표 위치), 종이에 정말 그렇게 적혀 있으면 적힌 대로 두세요. 맞추려고 숫자를 바꾸면 안 됩니다.`;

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

    const { data: own } = await userClient.from("companies").select("company_name, business_number");
    const ours = (own ?? []).map((c: { company_name: string | null; business_number: string | null }) => ({ name: c.company_name, number: c.business_number }));
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const startedAt = Date.now();

    return await runAi(u.user.id, "read-receipt", corsHeaders, async (run) => {
      const media = isImage ? imageBlock(file) : pdfBlock(file.slice("data:application/pdf;base64,".length));
      const ask = (extra: string) => ({
        max_tokens: 24000,
        output_config: { effort: "medium" as const, ...jsonFormat(SCHEMA as unknown as Record<string, unknown>) },
        system: INSTRUCTIONS,
        messages: [{ role: "user" as const, content: [media, { type: "text" as const, text: `오늘은 ${today}입니다. 이 영수증/청구서(${filename})의 지출 항목을 JSON으로 정리해 주세요.${extra}` }] }],
      });
      const clean = (parsed: any) => ({
        ...parsed,
        total: typeof parsed.total === "number" ? parsed.total : null,
        vat: typeof parsed.vat === "number" ? parsed.vat : null,
        card_last4: typeof parsed.card_last4 === "string" ? (parsed.card_last4.match(/\d{4}$/)?.[0] ?? null) : null,
        items: (Array.isArray(parsed.items) ? parsed.items : [])
          .filter((i: any) => i && typeof i.amount === "number")
          .map((i: any) => ({ ...i, category: EXPENSE_CATEGORIES.includes(i.category) ? i.category : "기타" })),
      });

      let read = clean(jsonOf(await askClaude(run, ask(""), req.signal)));
      let problems = receiptProblems(read, today, ours);
      const check: ReceiptCheck = { problems: [], sumOk: false };
      const recheck = AI_FEATURES["read-receipt"].recheck;

      // 검산이 안 맞으면 더 좋은 AI로 처음부터 한 번 더 읽는다 (이 읽기가 실패해도 처음 읽은 것은 쓴다)
      if (problems.length && recheck && Date.now() - startedAt < REREAD_START_MS) {
        try {
          const limit = AbortSignal.any([req.signal, AbortSignal.timeout(TOTAL_MS - (Date.now() - startedAt))]);
          const hint = `\n\n먼저 읽은 결과를 검산했더니 맞지 않는 곳이 있었어요:\n${problems.map((p) => `- ${p.text}`).join("\n")}\n처음부터 또렷이 다시 읽어 주세요. 종이에 정말 그렇게 적혀 있으면 적힌 대로 두고, 맞추려고 숫자를 지어내지 마세요.`;
          const second = clean(jsonOf(await askClaude(run, ask(hint), limit, { level: recheck, fallback: false })));
          const best = pickReading(read, problems, second, receiptProblems(second, today, ours));
          run.note(`검산 안 맞아 다시 읽음 (문제 ${problems.length} → ${best.problems.length})`);
          read = best.read;
          problems = best.problems;
          check.reread = true;
          check.same = best.same;
        } catch (e) {
          if (req.signal.aborted) throw e;
          console.error("[read-receipt] reread", e);
          run.note(`다시 읽기 실패 (${e instanceof Error ? e.message.slice(0, 150) : ""})`);
        }
      }

      if (!read.items.length && read.total == null) return json({ error: "영수증 내용을 읽지 못했습니다. 더 밝고 반듯하게 찍어 주세요." }, 422);
      // 검사 숫자가 안 맞는 사업자번호는 틀리게 읽은 것: 다른 거래처와 이어지지 않게 비운다
      if (read.business_number && !validBizNo(read.business_number)) {
        read.business_number = null;
        problems.push({ kind: "biz", text: "사업자번호를 정확히 못 읽어 비워 뒀어요" });
      }
      check.problems = problems;
      check.sumOk = read.items.length > 0 && sumMatches(read);
      check.degraded = run.degraded || undefined;
      return { ...read, check };
    }, "영수증을 읽지 못했습니다.");
  } catch (e) {
    console.error("read-receipt", e);
    return json({ error: "사진을 읽지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
});
