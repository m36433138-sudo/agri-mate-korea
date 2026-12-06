import { requireCaller } from "../_shared/auth.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { chatTurns, runAi, streamChat } from "../_shared/claude.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await requireCaller(req, corsHeaders, {});
  if (caller instanceof Response) return caller;


  try {
    const body = await req.json();
    // Only plain user/assistant turns from the caller; the system prompt is ours alone.
    const messages = (Array.isArray(body?.messages) ? body.messages : [])
      .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string")
      .slice(-30)
      .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 8000) }));
    if (!messages.length || messages.at(-1).role !== "user") {
      return new Response(JSON.stringify({ error: "질문을 적어 주세요." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    // 문서 검색(지식베이스)용 임베딩만 기존 게이트웨이를 쓴다. 없거나 실패하면 검색 없이 답한다.
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");

    // Read business data as the caller so row rules decide what they may see.
    const supabase = caller.userClient;

    // Fetch current data context
    const [machinesRes, customersRes, repairsRes] = await Promise.all([
      supabase.from("machines").select("id, model_name, serial_number, machine_type, status, entry_date, purchase_price, sale_price, sale_date, customer_id, notes"),
      supabase.from("customers").select("id, name, phone, address"),
      supabase.from("repair_history").select("id, machine_id, repair_date, repair_content, parts_used, cost, technician"),
    ]);

    const machines = machinesRes.data || [];
    const customers = customersRes.data || [];
    const repairs = repairsRes.data || [];

    // Build context summary
    const stockMachines = machines.filter((m) => m.status === "재고중");
    const soldMachines = machines.filter((m) => m.status === "판매완료");
    const newMachines = machines.filter((m) => m.machine_type === "새기계");
    const usedMachines = machines.filter((m) => m.machine_type === "중고기계");

    const contextSummary = `
## 현재 데이터베이스 현황

### 기계 현황 (총 ${machines.length}대)
- 재고중: ${stockMachines.length}대 (새기계: ${stockMachines.filter(m => m.machine_type === "새기계").length}, 중고: ${stockMachines.filter(m => m.machine_type === "중고기계").length})
- 판매완료: ${soldMachines.length}대
- 새기계: ${newMachines.length}대 / 중고기계: ${usedMachines.length}대

### 기계 목록
${machines.map((m) => {
  const customer = m.customer_id ? customers.find((c) => c.id === m.customer_id) : null;
  return `- ${m.model_name} (${m.serial_number}) | ${m.machine_type} | ${m.status} | 입고일: ${m.entry_date} | 매입가: ${m.purchase_price?.toLocaleString()}원${m.sale_price ? ` | 판매가: ${m.sale_price.toLocaleString()}원` : ""}${m.sale_date ? ` | 판매일: ${m.sale_date}` : ""}${customer ? ` | 고객: ${customer.name}` : ""}${m.notes ? ` | 메모: ${m.notes}` : ""}`;
}).join("\n")}

### 고객 목록 (총 ${customers.length}명)
${customers.map((c) => `- ${c.name} | ${c.phone}${c.address ? ` | ${c.address}` : ""}`).join("\n")}

### 수리 이력 (총 ${repairs.length}건)
${repairs.map((r) => {
  const machine = machines.find((m) => m.id === r.machine_id);
  return `- ${r.repair_date} | ${machine?.model_name || "알 수 없음"} (${machine?.serial_number || ""}) | ${r.repair_content}${r.parts_used ? ` | 부품: ${r.parts_used}` : ""}${r.cost ? ` | 비용: ${r.cost.toLocaleString()}원` : ""}${r.technician ? ` | 기사: ${r.technician}` : ""}`;
}).join("\n")}
`;

    // ---------- RAG: 업로드한 자료(지식베이스)에서 관련 청크 검색 ----------
    let knowledgeContext = "";
    try {
      const lastUserMsg = [...messages].reverse().find((m: any) => m.role === "user")?.content;
      if (LOVABLE_API_KEY && lastUserMsg && typeof lastUserMsg === "string") {
        const embResp = await fetch("https://ai.gateway.lovable.dev/v1/embeddings", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${LOVABLE_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "openai/text-embedding-3-small",
            input: lastUserMsg.slice(0, 4000),
          }),
        });
        if (embResp.ok) {
          const embData = await embResp.json();
          const queryEmbedding = embData.data?.[0]?.embedding;
          if (queryEmbedding) {
            const { data: matches } = await supabase.rpc("match_knowledge_chunks", {
              query_embedding: queryEmbedding,
              match_count: 6,
            });
            if (matches && matches.length > 0) {
              knowledgeContext = "\n\n## 참고 자료 (사용자가 업로드한 문서에서 검색됨)\n" +
                matches
                  .filter((m: any) => m.similarity > 0.3)
                  .map((m: any, i: number) => `[자료 ${i + 1}: ${m.document_title}]\n${m.content}`)
                  .join("\n\n---\n\n");
            }
          }
        }
      }
    } catch (e) {
      console.error("RAG search failed:", e);
    }

    const instructions = `당신은 광문농기 농기계 관리 전산의 AI 어시스턴트입니다.
사용자가 재고 현황, 수리 이력, 고객 정보, 매출 분석 등에 대해 질문하면 아래 데이터를 기반으로 정확하고 친절하게 답변해 주세요.
답변은 항상 한국어로 해주세요. 숫자는 천 단위 구분자를 사용하세요.
분석이나 요약을 요청받으면 표나 목록 형태로 깔끔하게 정리해 주세요.
데이터에 없는 내용은 지어내지 말고 모른다고 말해 주세요.
"참고 자료" 섹션이 있으면 해당 내용을 우선 근거로 활용하고, 답변 끝에 "📎 참고: [자료명]" 형식으로 출처를 밝혀 주세요.

${contextSummary}`;

    // 데이터 요약은 대화 동안 그대로라 캐시해 두고, 질문마다 바뀌는 참고 자료는 뒤에 붙인다
    return await runAi(caller.userId, "chat", corsHeaders, async (run) =>
      streamChat(run, {
        max_tokens: 8000,
        output_config: { effort: "low" },
        system: [
          { type: "text", text: instructions, cache_control: { type: "ephemeral" } },
          ...(knowledgeContext ? [{ type: "text" as const, text: knowledgeContext.trim() }] : []),
        ],
        messages: chatTurns(messages),
      }, req.signal, corsHeaders),
      "AI 서비스 오류가 발생했습니다.");
  } catch (e) {
    console.error("chat error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
