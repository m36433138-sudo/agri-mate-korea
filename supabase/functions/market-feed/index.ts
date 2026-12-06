// market.gwangmun.com 연동용 공개 목록 (로그인 없이 읽는다).
//  GET /market-feed                → 「마켓에 올리기」를 켠 판매중·예약중 매물 + 판매된 지 30일 안 된 매물(is_sold: true)
//  GET /market-feed?id=<public_id> → 한 건 (안 보이는 매물이면 404)
//  GET /market-feed?photo=<public_id>.<n> → 그 매물에 고른 n번째 사진 (매물이 안 보이게 되면 사진도 404)
// 밖으로 나가는 칸은 _shared/marketMap.ts marketItem이 정한 것뿐이다 (매입가·최저가·메모·제조번호·고객 없음). 아무것도 쓰지 않는다.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.99.1";
import { isPublicListing, marketItem, type UsedListing } from "../_shared/marketMap.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
};
const json = (body: unknown, status = 200, maxAge = 60) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${maxAge}` } });

const LISTING_COLS = "id, machine_id, public_id, status, publish_market, title, asking_price, price_negotiable, model_year, hours, horsepower, rows_count, grade, tire_condition, region, description, highlights, photo_ids, seller_name, seller_phone, listed_at, sold_at, updated_at";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "GET") return json({ error: "GET only" }, 405, 0);

  const base = Deno.env.get("SUPABASE_URL")!;
  const db = createClient(base, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const url = new URL(req.url);

  try {
    // 사진: 고른 사진만, 매물이 밖에 보일 때만
    const photo = url.searchParams.get("photo");
    if (photo) {
      const m = /^([a-z0-9]{6,32})\.(\d{1,2})$/.exec(photo);
      if (!m) return json({ error: "not found" }, 404, 0);
      const { data: l } = await db.from("used_listings").select("machine_id, status, publish_market, sold_at, photo_ids").eq("public_id", m[1]).maybeSingle();
      const photoId = l && isPublicListing(l) ? (l.photo_ids ?? [])[Number(m[2])] : null;
      if (!photoId) return json({ error: "not found" }, 404, 0);
      const { data: p } = await db.from("machine_photos").select("file_path, mime_type, bucket").eq("id", photoId).eq("machine_id", l!.machine_id).maybeSingle();
      if (!p) return json({ error: "not found" }, 404, 0);
      // 기계 사진, 또는 매입관리에서 올린 매입 사진(part-photos/purchases/…)만 내보낸다
      const bucket = p.bucket || "machine-photos";
      if (bucket !== "machine-photos" && !(bucket === "part-photos" && String(p.file_path).startsWith("purchases/"))) return json({ error: "not found" }, 404, 0);
      const { data: blob, error } = await db.storage.from(bucket).download(p.file_path);
      if (error || !blob) return json({ error: "not found" }, 404, 0);
      return new Response(blob, { headers: { ...cors, "Content-Type": p.mime_type || "image/jpeg", "Cache-Control": "public, max-age=3600" } });
    }

    const id = url.searchParams.get("id");
    let q = db.from("used_listings").select(`${LISTING_COLS}, machines(model_name, manufacturer, classification, status)`).eq("publish_market", true)
      .in("status", ["listed", "reserved", "sold"]).order("listed_at", { ascending: false, nullsFirst: false });
    if (id) q = q.eq("public_id", id);
    const { data: rows, error } = await q.limit(500);
    if (error) throw error;

    // 지워진 사진은 빼고 내보낸다 (고른 뒤에 기계 사진에서 지운 경우)
    const visible = (rows ?? []).filter((r: any) => isPublicListing(r, Date.now()));
    const wanted = [...new Set(visible.flatMap((r: any) => r.photo_ids ?? []))];
    const alive = new Set<string>();
    for (let i = 0; i < wanted.length; i += 200) {
      const { data: ph } = await db.from("machine_photos").select("id").in("id", wanted.slice(i, i + 200));
      for (const p of ph ?? []) alive.add(p.id as string);
    }
    for (const r of rows ?? []) (r as any).photo_ids = ((r as any).photo_ids ?? []).filter((id: string) => alive.has(id));

    const { data: company } = await db.from("companies").select("company_name, phone").order("is_default", { ascending: false }).order("sort_order").limit(1).maybeSingle();
    const seller = { name: company?.company_name ?? "광문농기", phone: company?.phone ?? "" };
    const now = Date.now();
    const items = (rows ?? [])
      .filter((r: any) => isPublicListing(r, now) && (r.status === "sold" || r.machines?.status === "재고중"))
      .map((r: any) => {
        const v = Date.parse(r.updated_at) || 0;
        const images = (r.photo_ids ?? []).slice(0, 20).map((_: string, i: number) => `${base}/functions/v1/market-feed?photo=${r.public_id}.${i}&v=${v}`);
        return marketItem(r as UsedListing, r.machines ?? { model_name: null, manufacturer: null, classification: null }, images, seller);
      });
    if (id) return items[0] ? json(items[0]) : json({ error: "not found" }, 404, 0);
    return json({ source: "광문농기 CSGM", generated_at: new Date(now).toISOString(), count: items.length, items });
  } catch (e) {
    console.error("market-feed", e);
    return json({ error: "목록을 만들지 못했어요" }, 500, 0);
  }
});
