/**
 * 중고 매물(used_listings + machines) → market.gwangmun.com의 equipment 한 줄.
 * 화면(src/lib/usedMachines.ts가 다시 내보냄)과 market-feed 함수가 같이 쓴다 — Deno·브라우저 전용 코드를 넣지 않는다.
 * market 쪽 칸: title, manufacturer, model, category, price, hours, horsepower, rows_count, year, region,
 *              tire_condition, description, images[], is_sold, seller_name, seller_phone (+ 우리 쪽 external_id).
 */

export type UsedStatus = "preparing" | "listed" | "reserved" | "sold" | "hidden";
export const USED_STATUS_LABEL: Record<UsedStatus, string> = {
  preparing: "판매 준비", listed: "판매중", reserved: "예약중", sold: "판매완료", hidden: "숨김",
};

export type UsedListing = {
  id: string; machine_id: string; public_id: string; status: UsedStatus; publish_market: boolean;
  title: string | null; asking_price: number | null; min_price?: number | null; price_negotiable: boolean;
  model_year: number | null; hours: number | null; horsepower: number | null; rows_count: number | null;
  grade: "A" | "B" | "C" | null; tire_condition: string | null; region: string | null; description: string | null;
  highlights: string[]; photo_ids: string[]; seller_name: string | null; seller_phone: string | null;
  memo?: string | null; listed_at: string | null; sold_at: string | null; updated_at: string;
};
export type ListingMachine = { model_name: string | null; manufacturer: string | null; classification: string | null };

/** market 종류 id (트랙터·콤바인·이앙기·굴착기·관리기·건조기·방제기·기타) */
export const MARKET_CATEGORIES: { id: string; name: string }[] = [
  { id: "tractor", name: "트랙터" }, { id: "combine", name: "콤바인" }, { id: "transplanter", name: "이앙기" },
  { id: "excavator", name: "굴착기" }, { id: "cultivator", name: "관리기" }, { id: "dryer", name: "건조기" },
  { id: "sprayer", name: "방제기" }, { id: "other", name: "기타" },
];

export function marketCategory(classification: string | null | undefined): string {
  const c = (classification ?? "").replace(/\s+/g, "");
  if (/트랙터/.test(c)) return "tractor";
  if (/콤바인/.test(c)) return "combine";
  if (/이앙기/.test(c)) return "transplanter";
  if (/굴착|굴삭/.test(c)) return "excavator";
  if (/관리기|경운기/.test(c)) return "cultivator";
  if (/건조기/.test(c)) return "dryer";
  if (/방제|SS기|스피드스프레이어|드론/.test(c)) return "sprayer";
  return "other";
}
export const categoryName = (id: string) => MARKET_CATEGORIES.find((c) => c.id === id)?.name ?? "기타";

/** market 제조사 목록에 맞춘다 (구보다 → 구보타, 목록에 없으면 기타) */
export function marketManufacturer(m: string | null | undefined): string {
  const s = (m ?? "").trim();
  if (/구보[다타]|kubota/i.test(s)) return "구보타";
  if (/얀마|yanmar/i.test(s)) return "얀마";
  if (/대동|daedong|kioti/i.test(s)) return "대동";
  if (/국제|kukje/i.test(s)) return "국제";
  if (/^ls|엘에스|LS엠트론/i.test(s)) return "LS";
  if (/tym|동양|티와이엠/i.test(s)) return "TYM";
  if (/존디어|john ?deere/i.test(s)) return "존디어";
  return "기타";
}

/** 「얀마 YT5113A 트랙터 113마력」 — 제목을 안 적었을 때 */
export function defaultTitle(l: Pick<UsedListing, "model_year" | "horsepower" | "rows_count">, m: ListingMachine): string {
  const cat = categoryName(marketCategory(m.classification));
  const maker = (m.manufacturer ?? "").trim();
  return [l.model_year ? `${l.model_year}년식` : "", maker === "기타" ? "" : maker, m.model_name ?? "", cat === "기타" ? "" : cat,
    l.horsepower ? `${l.horsepower}마력` : "", l.rows_count ? `${l.rows_count}조` : ""].filter(Boolean).join(" ");
}

/** 밖(마켓)에 보여도 되는 매물: 마켓에 올리기를 켰고 판매중·예약중, 또는 판매완료 뒤 30일 (마켓이 「판매완료」로 바꿀 수 있게) */
export function isPublicListing(l: Pick<UsedListing, "publish_market" | "status" | "sold_at">, now = Date.now(), soldDays = 30): boolean {
  if (!l.publish_market) return false;
  if (l.status === "listed" || l.status === "reserved") return true;
  if (l.status === "sold" && l.sold_at) return now - Date.parse(l.sold_at) <= soldDays * 86_400_000;
  return false;
}

/** 마켓에 올리기 전에 꼭 있어야 하는 것 */
export function publishProblems(l: Pick<UsedListing, "status" | "asking_price" | "photo_ids" | "title">, m: ListingMachine): string[] {
  const out: string[] = [];
  if (l.status !== "listed" && l.status !== "reserved") out.push("상태를 「판매중」이나 「예약중」으로 바꿔 주세요");
  if (!(l.asking_price && l.asking_price > 0)) out.push("판매 가격을 넣어 주세요");
  if (!l.photo_ids.length) out.push("마켓에 보일 사진을 1장 이상 골라 주세요");
  if (!(l.title?.trim() || m.model_name?.trim())) out.push("제목이나 모델명이 필요해요");
  return out;
}

export type MarketItem = {
  external_id: string; title: string; manufacturer: string; model: string; category: string;
  price: number; price_negotiable: boolean; hours: number; horsepower: number; rows_count: number | null; year: number | null;
  region: string; tire_condition: string; description: string; highlights: string[]; grade: string | null;
  images: string[]; is_sold: boolean; status: "listed" | "reserved" | "sold";
  seller_name: string; seller_phone: string; listed_at: string | null; updated_at: string;
};

/** 밖으로 내보내는 칸만 고른다 — 매입가·최저가·내부 메모·제조번호·고객은 절대 넣지 않는다 */
export function marketItem(l: UsedListing, m: ListingMachine, images: string[], seller: { name: string; phone: string }): MarketItem {
  const region = (l.region ?? "전남").trim().split(/\s+/)[0] || "전남";
  return {
    external_id: l.public_id,
    title: l.title?.trim() || defaultTitle(l, m),
    manufacturer: marketManufacturer(m.manufacturer),
    model: (m.model_name ?? "").trim(),
    category: marketCategory(m.classification),
    price: Math.max(0, Math.round(l.asking_price ?? 0)),
    price_negotiable: l.price_negotiable,
    hours: l.hours ?? 0,
    horsepower: l.horsepower ?? 0,
    rows_count: l.rows_count ?? null,
    year: l.model_year ?? null,
    region,
    tire_condition: l.tire_condition?.trim() || "-",
    description: (l.description ?? "").trim(),
    highlights: l.highlights ?? [],
    grade: l.grade,
    images,
    is_sold: l.status === "sold",
    status: l.status === "sold" ? "sold" : l.status === "reserved" ? "reserved" : "listed",
    seller_name: l.seller_name?.trim() || seller.name,
    seller_phone: l.seller_phone?.trim() || seller.phone,
    listed_at: l.listed_at,
    updated_at: l.updated_at,
  };
}
