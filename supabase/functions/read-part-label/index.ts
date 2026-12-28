import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { askClaude, imageBlock, jsonFormat, jsonOf, runAi } from "../_shared/claude.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const norm = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return json({ error: "로그인이 필요합니다." }, 401);
    const { data: staff } = await userClient.rpc("is_staff", { _user_id: u.user.id });
    if (!staff) return json({ error: "권한이 없습니다." }, 403);

    const body = await req.json().catch(() => ({}));
    const image = typeof body.image === "string" ? body.image : "";
    if (!image.startsWith("data:image/") || image.length > 8_000_000) return json({ error: "사진이 올바르지 않습니다." }, 400);

    return await runAi(u.user.id, "read-part-label", corsHeaders, async (run) => {
    const msg = await askClaude(run, {
      max_tokens: 4000,
      output_config: { effort: "low", ...jsonFormat({ type: "object", additionalProperties: false, required: ["codes"], properties: { codes: { type: "array", items: { type: "string" } } } }) },
      system:
        "You read part-number labels on agricultural machinery parts (Yanmar/John Deere). Read every part number printed on stickers, tags, packaging or stamped on the part. Yanmar numbers look like 1A8060-00600, 129107-44590, 26106-060162, 198268-74011 (optionally with suffix like -YNK). Put each number exactly as printed in codes. If none is readable, return an empty list. Never guess.",
      messages: [{ role: "user", content: [imageBlock(image), { type: "text", text: "이 사진의 라벨에서 부품번호를 읽어 주세요." }] }],
    }, req.signal);
    let codes: string[] = (jsonOf<{ codes?: unknown[] }>(msg).codes ?? []).filter((c): c is string => typeof c === "string");
    // 실제 부품번호(도면·재고)와 대조
    const matches: { read: string; part_code: string; part_name: string | null; source: string }[] = [];
    for (const code of codes) {
      const base = code.replace(/-(YNK|W|\d{1,3})$/, "");
      const cands = Array.from(new Set([code, base]));
      const orInv = cands.flatMap((c) => [`part_code.eq."${c}"`, `alt_part_code.eq."${c}"`, `part_code.like."${c}-*"`]).join(",");
      const [{ data: inv }, { data: hs }] = await Promise.all([
        userClient.from("inventory").select("part_code, part_name").or(orInv).limit(5),
        userClient.from("diagram_hotspots").select("part_code, part_name").in("part_code", cands).limit(5),
      ]);
      const seen = new Set<string>();
      for (const r of [...(hs ?? []).map((r) => ({ ...r, source: "도면" })), ...(inv ?? []).map((r) => ({ ...r, source: "재고" }))]) {
        if (seen.has(norm(r.part_code))) continue;
        seen.add(norm(r.part_code));
        matches.push({ read: code, part_code: r.part_code, part_name: r.part_name, source: r.source });
      }
    }
    return { codes, matches };
    }, "라벨을 읽지 못했습니다.");
  } catch (e) {
    console.error("read-part-label", e);
    return json({ error: "사진을 읽지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
});
