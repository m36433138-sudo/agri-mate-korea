import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { AiUserError, askClaude, jsonFormat, jsonOf, runAi, serviceDb } from "../_shared/claude.ts";
import { BANK_RULES, BANK_SCHEMA, bankPrompt, EXPENSE_RULES, EXPENSE_SCHEMA, expensePrompt, readBank, readExpenses, readWords, WORDS_RULES, WORDS_SCHEMA, type BankFacts, type ExpenseFact } from "../_shared/aiBooks.ts";

/**
 * AI 경리: 정리 안 한 출금(bank), 지출(expense)을 보고 추천을 ai_book_tips 에 적어 둔다. 말로 적은 일(words)은 전표 초안을 돌려준다.
 * 자료는 부른 사람의 로그인으로 읽어서 권한이 그대로 지켜진다. 돈 기록은 하나도 바꾸지 않는다: 저장은 화면에서 사람이 누른다.
 */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await db.auth.getUser();
    if (!u?.user) return json({ error: "로그인이 필요합니다." }, 401);
    const user = u.user.id;
    const body = await req.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body.ids) ? [...new Set<string>(body.ids.filter((x: unknown): x is string => typeof x === "string" && UUID.test(x)))] : [];
    const store = async (target: "bank" | "expense", rows: unknown[]) => {
      const { error } = await serviceDb().rpc("ai_books_store", { p_target: target, p_user: user, p_rows: rows });
      if (error) { console.error("[ai-books] store", error); throw new AiUserError("AI가 본 것을 적어 두지 못했어요. 잠시 뒤 다시 해 주세요.", 503); }
    };

    if (body.action === "bank") {
      if (!ids.length || ids.length > 30) return json({ error: "한 번에 30건까지 볼 수 있어요." }, 400);
      const { data, error } = await db.rpc("ai_books_bank", { p_ids: ids });
      if (error) return json({ error: error.code === "P0001" ? error.message : "출금을 읽지 못했어요." }, 403);
      const facts = data as BankFacts;
      if (!facts.rows.length) return json({ tips: {} });
      return await runAi(user, "ai-books", corsHeaders, async (run) => {
        const msg = await askClaude(run, {
          max_tokens: 20000, output_config: { effort: "medium", ...jsonFormat(BANK_SCHEMA) },
          system: [{ type: "text", text: BANK_RULES, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: bankPrompt(facts) }],
        }, req.signal);
        const tips = readBank(jsonOf(msg), facts);
        await store("bank", tips);
        return { tips: Object.fromEntries(tips.map((t) => [t.id, t.tip])), degraded: run.degraded || undefined };
      }, "AI가 출금을 보지 못했어요.");
    }

    if (body.action === "expense") {
      if (!ids.length || ids.length > 60 || !DAY.test(body.from ?? "") || !DAY.test(body.to ?? "")) return json({ error: "한 번에 60줄까지 볼 수 있어요." }, 400);
      const { data, error } = await db.rpc("ai_books_expenses", { p_from: body.from, p_to: body.to });
      if (error) return json({ error: error.code === "P0001" ? error.message : "지출을 읽지 못했어요." }, 403);
      const want = new Set(ids), rows = (data as ExpenseFact[]).filter((r) => want.has(r.id));
      if (!rows.length) return json({ tips: {} });
      return await runAi(user, "ai-books", corsHeaders, async (run) => {
        const msg = await askClaude(run, {
          max_tokens: 20000, output_config: { effort: "medium", ...jsonFormat(EXPENSE_SCHEMA) },
          system: [{ type: "text", text: EXPENSE_RULES, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: expensePrompt(rows) }],
        }, req.signal);
        const tips = readExpenses(jsonOf(msg), rows);
        await store("expense", tips);
        return { tips: Object.fromEntries(tips.map((t) => [t.id, t.tip])), degraded: run.degraded || undefined };
      }, "AI가 지출을 보지 못했어요.");
    }

    if (body.action === "words") {
      const said = typeof body.text === "string" ? body.text.trim() : "";
      const accounts: string[] = Array.isArray(body.accounts) ? body.accounts.filter((a: unknown): a is string => typeof a === "string" && /^\d{3,6} [^\n\r]{1,40}$/.test(a)).slice(0, 600) : [];
      if (said.length < 2 || said.length > 1000 || accounts.length < 10 || !DAY.test(body.today ?? "")) return json({ error: "무슨 일이 있었는지 적어 주세요." }, 400);
      const { data: acc, error } = await db.rpc("gl_account_list");
      if (error || !(acc as { can_write?: boolean } | null)?.can_write) return json({ error: "전표 입력 권한이 있어야 해요." }, 403);
      return await runAi(user, "ai-books", corsHeaders, async (run) => {
        const msg = await askClaude(run, {
          max_tokens: 12000, output_config: { effort: "medium", ...jsonFormat(WORDS_SCHEMA) },
          system: [{ type: "text", text: `${WORDS_RULES}\n\n계정 목록:\n${accounts.join("\n")}`, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: `오늘은 ${body.today}이에요.\n\n직원이 적은 말:\n${said}` }],
        }, req.signal);
        const reply = readWords(jsonOf(msg), new Set(accounts.map((a) => a.split(" ")[0])), body.today);
        if (!reply) throw new AiUserError("AI가 전표를 맞게 만들지 못했어요. 금액과 무슨 일인지 조금 더 자세히 적어 주세요.", 422);
        return { reply, degraded: run.degraded || undefined };
      }, "AI가 읽지 못했어요.");
    }
    return json({ error: "알 수 없는 요청이에요." }, 400);
  } catch (e) {
    console.error("ai-books", e);
    return json({ error: "AI 경리가 지금 일하지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
});
