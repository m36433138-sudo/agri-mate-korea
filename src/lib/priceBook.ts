/**
 * 기계 공급가·원가표 (machine_price_book, migration 0112).
 * 지정한 계정만 읽을 수 있는 표라 숫자는 DB 에만 있다. 여기에는 계산·묶기 규칙만 둔다.
 */

export type PriceRow = {
  id: string;
  product_id: string | null;
  brand: string;
  model: string;
  variant: string | null;
  edition: string | null;
  list_price: number | null;
  supply_price: number | null;
  cost_price: number | null;
  cost_basis: string | null;
  stock_qty: number | null;
  vat_excluded: boolean | null;
  price_note: string | null;
  source: string | null;
  effective_on: string | null;
  sort_order: number;
  updated_at?: string | null;
};

export type ProductRef = { id: string; name: string; brand: string | null; machine_group?: string | null };

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** DB 에서 numeric 이 문자열로 올 수 있어 숫자로 맞춘다 */
export function normalizeRow(r: Record<string, unknown>): PriceRow {
  return {
    id: String(r.id),
    product_id: (r.product_id as string | null) ?? null,
    brand: String(r.brand ?? ""),
    model: String(r.model ?? ""),
    variant: (r.variant as string | null) ?? null,
    edition: (r.edition as string | null) ?? null,
    list_price: num(r.list_price),
    supply_price: num(r.supply_price),
    cost_price: num(r.cost_price),
    cost_basis: (r.cost_basis as string | null) ?? null,
    stock_qty: num(r.stock_qty),
    vat_excluded: (r.vat_excluded as boolean | null) ?? null,
    price_note: (r.price_note as string | null) ?? null,
    source: (r.source as string | null) ?? null,
    effective_on: (r.effective_on as string | null) ?? null,
    sort_order: num(r.sort_order) ?? 0,
    updated_at: (r.updated_at as string | null) ?? null,
  };
}

export const won = (n: number | null | undefined) =>
  n === null || n === undefined ? "-" : new Intl.NumberFormat("ko-KR").format(Math.round(n));

export const pct = (rate: number | null) => (rate === null ? "-" : `${(rate * 100).toFixed(1)}%`);

/** 우리가 들여오는 값: 원가가 있으면 원가, 없으면 공급가 */
export const buyPrice = (r: Pick<PriceRow, "cost_price" | "supply_price">) => r.cost_price ?? r.supply_price ?? null;

export type Margin = { amount: number; rate: number; base: "원가" | "공급가" } | null;

/** 참고가(소비자가) − 들여오는 값. 참고가나 들여오는 값이 없으면 계산하지 않는다 */
export function marginOf(r: Pick<PriceRow, "list_price" | "cost_price" | "supply_price">): Margin {
  const buy = buyPrice(r);
  if (r.list_price === null || r.list_price <= 0 || buy === null) return null;
  const amount = r.list_price - buy;
  return { amount, rate: amount / r.list_price, base: r.cost_price !== null ? "원가" : "공급가" };
}

/** 연식·버전 이름 순서: 현행기 → 신형, 숫자 연도는 오래된 것부터 */
export function editionRank(e: string | null): number {
  const s = (e ?? "").trim();
  if (!s) return 0;
  if (/현행/.test(s)) return 1;
  if (/신형/.test(s)) return 3;
  const y = s.match(/(19|20)\d{2}/);
  return y ? 10 + (Number(y[0]) - 1900) : 2;
}

export type PriceLine = { key: string; brand: string; model: string; variant: string | null; rows: PriceRow[] };

/** 같은 모델·구분의 연식/버전을 한 줄로 묶는다 (현행기와 신형, 2025년식과 2026년식) */
export function priceLines(rows: PriceRow[]): PriceLine[] {
  const map = new Map<string, PriceLine>();
  for (const r of rows) {
    const key = [r.brand, r.model.trim().toUpperCase(), (r.variant ?? "").trim()].join("|");
    const line = map.get(key) ?? { key, brand: r.brand, model: r.model.trim(), variant: r.variant?.trim() || null, rows: [] };
    line.rows.push(r);
    map.set(key, line);
  }
  const lines = [...map.values()];
  for (const l of lines) l.rows.sort((a, b) => editionRank(a.edition) - editionRank(b.edition) || a.sort_order - b.sort_order);
  const order = (l: PriceLine) => Math.min(...l.rows.map((r) => r.sort_order));
  return lines.sort((a, b) => order(a) - order(b) || a.model.localeCompare(b.model) || (a.variant ?? "").localeCompare(b.variant ?? ""));
}

export type EditionChange = { from: string; to: string; list: number | null; supply: number | null; supplyRate: number | null };

/** 한 줄에 버전이 둘 이상이면 처음 것 → 마지막 것의 증감 (가격이 있는 것끼리만) */
export function editionChange(line: PriceLine): EditionChange | null {
  const priced = line.rows.filter((r) => r.list_price !== null || r.supply_price !== null);
  if (priced.length < 2) return null;
  const a = priced[0], b = priced[priced.length - 1];
  const diff = (x: number | null, y: number | null) => (x === null || y === null ? null : y - x);
  const supply = diff(a.supply_price, b.supply_price);
  return {
    from: a.edition ?? "이전",
    to: b.edition ?? "지금",
    list: diff(a.list_price, b.list_price),
    supply,
    supplyRate: supply === null || !a.supply_price ? null : supply / a.supply_price,
  };
}

export type PriceSection = { key: string; title: string; brand: string; product: ProductRef | null; lines: PriceLine[] };

/** 제품 목록(카탈로그) 모델 단위로 묶는다. 카탈로그에 이어지지 않은 줄은 모델 이름으로 묶는다 */
export function priceSections(rows: PriceRow[], products: ProductRef[]): PriceSection[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const map = new Map<string, PriceSection>();
  for (const line of priceLines(rows)) {
    const pid = line.rows.find((r) => r.product_id && byId.has(r.product_id))?.product_id ?? null;
    const product = pid ? byId.get(pid)! : null;
    const key = product ? `p:${product.id}` : `m:${line.brand}|${line.model.toUpperCase()}`;
    const sec = map.get(key) ?? { key, title: product?.name ?? line.model, brand: line.brand, product, lines: [] };
    sec.lines.push(line);
    map.set(key, sec);
  }
  return [...map.values()];
}

/** 제조사 + 검색어. 모델·구분·연식·비고·카탈로그 이름에서 찾는다 (띄어쓰기·대소문자 무시) */
export function filterPriceRows(rows: PriceRow[], query: string, brand: string | null, products: ProductRef[] = []): PriceRow[] {
  const flat = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/\s+/g, "");
  const words = query.trim().split(/\s+/).filter(Boolean).map(flat);
  const names = new Map(products.map((p) => [p.id, p.name]));
  return rows.filter((r) => {
    if (brand && r.brand !== brand) return false;
    if (!words.length) return true;
    const hay = flat([r.model, r.variant, r.edition, r.price_note, r.product_id ? names.get(r.product_id) : ""].join(" "));
    return words.every((w) => hay.includes(w));
  });
}

export const brandsOf = (rows: PriceRow[]) => [...new Set(rows.map((r) => r.brand))].sort((a, b) => (a === "얀마" ? -1 : b === "얀마" ? 1 : a.localeCompare(b)));

/** 출처별 안내 (적용일·부가세) */
export function sourceNotes(rows: PriceRow[]): string[] {
  const map = new Map<string, { on: Set<string>; vat: Set<string> }>();
  for (const r of rows) {
    if (!r.source) continue;
    const m = map.get(r.source) ?? { on: new Set(), vat: new Set() };
    if (r.effective_on) m.on.add(r.effective_on);
    if (r.vat_excluded !== null) m.vat.add(r.vat_excluded ? "부가세 별도" : "부가세 포함");
    map.set(r.source, m);
  }
  return [...map.entries()].map(([s, m]) => [s, m.on.size ? `${[...m.on].sort().join(", ")} 적용` : "", [...m.vat].join("·")].filter(Boolean).join(" · "));
}

/* ───────────── 재고 한눈에 ─────────────
 * stock_qty = 공급처 안내문에 적힌 대수 (존디어 안내문의 「공급가격 / 대수」). 우리 매장 재고가 아니다.
 * 우리 매장 재고 = machines 의 재고중 새 기계 (같은 제조사·모델 이름).
 */

/** 제조사 이름 맞추기 (얀마/YANMAR, 존디어/JOHN DEERE) */
export function brandKey(s: string | null | undefined): string {
  const t = (s ?? "").trim();
  if (/얀마|yanmar/i.test(t)) return "얀마";
  if (/존\s*디어|deere/i.test(t)) return "존디어";
  return t;
}

/** 제조사 + 모델 (띄어쓰기·대소문자 무시) */
export const modelKey = (brand: string | null | undefined, model: string | null | undefined) =>
  `${brandKey(brand)}|${(model ?? "").toUpperCase().replace(/\s+/g, "")}`;

export type OwnMachine = { manufacturer: string | null; model_name: string | null; machine_type: string | null; purchase_price: number | string | null };
export type OwnStock = { qty: number; purchase: number; priced: number };

/** 우리 매장 재고 (재고중 새 기계만 넘겨받는다) → 제조사·모델별 대수와 매입가 합계 */
export function ownStockCounts(machines: OwnMachine[]): Map<string, OwnStock> {
  const map = new Map<string, OwnStock>();
  for (const m of machines) {
    if (m.machine_type !== "새기계" || !m.model_name?.trim()) continue;
    const k = modelKey(m.manufacturer, m.model_name);
    const s = map.get(k) ?? { qty: 0, purchase: 0, priced: 0 };
    s.qty += 1;
    const p = num(m.purchase_price);
    if (p !== null && p > 1) { s.purchase += p; s.priced += 1; }
    map.set(k, s);
  }
  return map;
}

export type StockItem = { row: PriceRow; variant: string | null; qty: number; amount: number | null };
export type StockGroup = {
  key: string; brand: string; model: string;
  items: StockItem[]; qty: number; amount: number; unpricedQty: number;
  own: OwnStock | null;
};

/**
 * 모델별 재고: 공급처 대수가 있는 연식/구분 줄 + 우리 매장 재고.
 * 금액 = 공급가 × 대수 (공급가가 없으면 금액 없이 대수만, unpricedQty 로 센다).
 * 공급처 대수도 우리 재고도 없는 모델은 뺀다.
 */
export function stockGroups(rows: PriceRow[], own: Map<string, OwnStock> = new Map()): StockGroup[] {
  const map = new Map<string, StockGroup>();
  for (const line of priceLines(rows)) {
    const key = modelKey(line.brand, line.model);
    const g = map.get(key) ?? { key, brand: line.brand, model: line.model, items: [], qty: 0, amount: 0, unpricedQty: 0, own: own.get(key) ?? null };
    for (const r of line.rows) {
      const qty = r.stock_qty ?? 0;
      if (qty <= 0) continue;
      const amount = r.supply_price !== null ? r.supply_price * qty : null;
      g.items.push({ row: r, variant: line.variant, qty, amount });
      g.qty += qty;
      if (amount === null) g.unpricedQty += qty; else g.amount += amount;
    }
    map.set(key, g);
  }
  return [...map.values()].filter((g) => g.qty > 0 || (g.own?.qty ?? 0) > 0);
}

export type StockSummary = {
  brand: string;
  qty: number; amount: number; unpricedQty: number; models: number;
  editions: { edition: string; qty: number; amount: number }[];
  ownQty: number; ownPurchase: number; ownPriced: number;
  /** 가격이 「미정」인 줄 (공급가·참고가 둘 다 없음) */
  pending: number;
};

/** 제조사별 합계: 공급처 재고 대수·금액, 연식별, 우리 재고, 가격 미정 줄 수 */
export function stockSummary(rows: PriceRow[], own: Map<string, OwnStock> = new Map()): StockSummary[] {
  const groups = stockGroups(rows, own);
  return brandsOf(rows).map((brand) => {
    const gs = groups.filter((g) => g.brand === brand);
    const eds = new Map<string, { edition: string; qty: number; amount: number }>();
    for (const it of gs.flatMap((g) => g.items)) {
      const name = it.row.edition?.trim() || "연식 없음";
      const e = eds.get(name) ?? { edition: name, qty: 0, amount: 0 };
      e.qty += it.qty;
      e.amount += it.amount ?? 0;
      eds.set(name, e);
    }
    const sum = (f: (g: StockGroup) => number) => gs.reduce((a, g) => a + f(g), 0);
    return {
      brand,
      qty: sum((g) => g.qty),
      amount: sum((g) => g.amount),
      unpricedQty: sum((g) => g.unpricedQty),
      models: gs.filter((g) => g.qty > 0).length,
      editions: [...eds.values()].sort((a, b) => editionRank(a.edition) - editionRank(b.edition)),
      ownQty: sum((g) => g.own?.qty ?? 0),
      ownPurchase: sum((g) => g.own?.purchase ?? 0),
      ownPriced: sum((g) => g.own?.priced ?? 0),
      pending: rows.filter((r) => r.brand === brand && r.list_price === null && r.supply_price === null && r.cost_price === null).length,
    };
  });
}

/** 큰 금액을 「12억 3,400만」 처럼 (만 원 아래는 버림). 1만 원 미만은 원 단위 그대로 */
export function eok(n: number): string {
  const sign = n < 0 ? "−" : "";
  const a = Math.abs(Math.round(n));
  if (a < 10_000) return `${sign}${won(a)}원`;
  const e = Math.floor(a / 100_000_000);
  const m = Math.floor((a % 100_000_000) / 10_000);
  const parts = [e ? `${won(e)}억` : "", m ? `${won(m)}만` : ""].filter(Boolean);
  return `${sign}${parts.join(" ")}${parts.length ? "" : "0"}원`;
}

export type PriceForm = {
  brand: string; model: string; variant: string; edition: string;
  list_price: string; supply_price: string; cost_price: string; cost_basis: string;
  stock_qty: string; vat: "" | "excluded" | "included"; price_note: string; source: string; effective_on: string;
  product_id: string; sort_order: string;
};

export const emptyPriceForm = (brand = "얀마"): PriceForm => ({
  brand, model: "", variant: "", edition: "", list_price: "", supply_price: "", cost_price: "", cost_basis: "",
  stock_qty: "", vat: "", price_note: "", source: "", effective_on: "", product_id: "", sort_order: "0",
});

export function formOf(r: PriceRow): PriceForm {
  const s = (n: number | null) => (n === null ? "" : String(n));
  return {
    brand: r.brand, model: r.model, variant: r.variant ?? "", edition: r.edition ?? "",
    list_price: s(r.list_price), supply_price: s(r.supply_price), cost_price: s(r.cost_price), cost_basis: r.cost_basis ?? "",
    stock_qty: s(r.stock_qty), vat: r.vat_excluded === null ? "" : r.vat_excluded ? "excluded" : "included",
    price_note: r.price_note ?? "", source: r.source ?? "", effective_on: r.effective_on ?? "",
    product_id: r.product_id ?? "", sort_order: String(r.sort_order ?? 0),
  };
}

/** "1,234,000" 처럼 쉼표·원·빈칸은 지우고 숫자만 받는다 */
export const parseWon = (s: string): number | null | "bad" => {
  const t = s.replace(/[,\s원]/g, "");
  if (!t) return null;
  return /^\d{1,13}$/.test(t) ? Number(t) : "bad";
};

export function priceFormProblems(f: PriceForm): string[] {
  const out: string[] = [];
  if (!f.brand.trim()) out.push("제조사");
  if (!f.model.trim()) out.push("모델");
  const prices = [f.list_price, f.supply_price, f.cost_price].map(parseWon);
  if (prices.some((p) => p === "bad")) out.push("금액은 숫자로");
  if (f.stock_qty.trim() && !/^\d{1,6}$/.test(f.stock_qty.trim())) out.push("대수는 숫자로");
  if (prices.every((p) => p === null) && !f.price_note.trim()) out.push("가격이나 비고 중 하나");
  return out;
}

export function priceFormPayload(f: PriceForm) {
  const p = (s: string) => {
    const v = parseWon(s);
    return v === "bad" ? null : v;
  };
  const t = (s: string) => s.trim() || null;
  return {
    brand: f.brand.trim(),
    model: f.model.trim(),
    variant: t(f.variant),
    edition: t(f.edition),
    list_price: p(f.list_price),
    supply_price: p(f.supply_price),
    cost_price: p(f.cost_price),
    cost_basis: t(f.cost_basis),
    stock_qty: f.stock_qty.trim() ? Number(f.stock_qty.trim()) : null,
    vat_excluded: f.vat === "" ? null : f.vat === "excluded",
    price_note: t(f.price_note),
    source: t(f.source),
    effective_on: t(f.effective_on),
    product_id: t(f.product_id),
    sort_order: Number(f.sort_order) || 0,
  };
}
