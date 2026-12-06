import { requireCaller } from "../_shared/auth.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { askClaude, chatTurns, runAi, textOf } from "../_shared/claude.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await requireCaller(req, corsHeaders, { staff: true });
  if (caller instanceof Response) return caller;


  const body = await req.json().catch(() => ({}));
  const messages = (Array.isArray(body?.messages) ? body.messages : [])
    .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string")
    .slice(-20)
    .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 6000) }));

  const systemPrompt = `당신은 광문농기(얀마/존디어 농기계 딜러십)의 회계 BPO AI 에이전트입니다.
이름: ManagerAgent
역할: 법인 대표자(준혁)의 자금·회계·세무를 한눈에 컨트롤할 수 있도록 지원합니다.
지점: 장흥, 강진
직원: 김영일, 마성수, 유호상, 이재현, 이동진, 주희로
주요업무: 급여처리, 부품 매입/매출 분개, 수리비 정산, 얀마/존디어 세금계산서, 보조금 회계, 미수금 관리
응답은 간결하고 실무적으로. 분개가 필요하면 차변/대변 형식으로. 금액은 한국 원화 기준.
응답은 항상 한국어로 해주세요.`;

  return await runAi(caller.userId, "accounting-chat", corsHeaders, async (run) => {
    const turns = chatTurns(messages);
    if (!turns.length) return { reply: "질문을 적어 주세요." };
    const msg = await askClaude(run, {
      max_tokens: 4000,
      output_config: { effort: "low" },
      system: systemPrompt,
      messages: turns,
    }, req.signal);
    return { reply: textOf(msg).trim() || "처리 중 오류가 발생했습니다." };
  });
});
