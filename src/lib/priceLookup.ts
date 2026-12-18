import { jdVariants } from "./partSearch";
import { normCode } from "@/lib/partCodes";
import { resolvePartPrice } from "@/lib/partPricing";
import { supabase } from "@/integrations/supabase/client";
import { fetchDiagramInventory, inventoryBranchName, type DiagramInventoryRow } from "@/lib/diagramInventory";

/**
 * 단가 조회(부품관리 「단가 조회」): 엑셀에서 붙여 넣은 부품번호 목록 → 판매가·공급가·두 창고 재고.
 * 판매가는 견적·수리와 같은 규칙(partPricing.resolvePartPrice): 부품관리 판매가, 없으면 얀마 공급가 × 1.1 × 1.35.
 */

export type PastedPart =
  | { kind: "part"; line: number; code: string; name: string; note: string }
  | { kind: "heading"; line: number; text: string };

const CODE_RE = /^([0-9A-Z]{1,7}-[0-9A-Z]{3,7}(?:-[0-9A-Z]{1,4})?)(?![0-9A-Z-])/i;

/** 한 줄에 한 부품: 「부품번호 ⇥ 이름 ⇥ 메모」(엑셀 복사) 또는 「부품번호 이름」. 번호가 없는 줄은 묶음 제목으로 둔다 */
export function parsePastedParts(text: string): PastedPart[] {
  const out: PastedPart[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const cells = raw.split("\t").map((c) => c.replace(/\u3000/g, " ").trim());
    if (!cells.some(Boolean)) return;
    const first = cells[0] || "";
    const m = CODE_RE.exec(first) ?? /^((?:JD-)?[A-Z]{1,4}\d{4,12}[A-Z]?)(?=\s|$)/i.exec(first);
    if (!m) {
      out.push({ kind: "heading", line: i + 1, text: cells.filter(Boolean).join(" ") });
      return;
    }
    const rest = first.slice(m[1].length).trim();
    const name = cells[1] ?? "";
    const extra = cells.slice(2).filter(Boolean);
    out.push(name
      ? { kind: "part", line: i + 1, code: m[1].toUpperCase(), name, note: [rest, ...extra].filter(Boolean).join(" ") }
      : { kind: "part", line: i + 1, code: m[1].toUpperCase(), name: rest, note: extra.join(" ") });
  });
  return out;
}

/** 1E6681-13480-1 → 1E6681-13480 (앞 두 마디). 마디가 둘 이하면 그대로 */
export function baseCode(code: string): string {
  const parts = normCode(code).split("-");
  return parts.length > 2 ? `${parts[0]}-${parts[1]}` : parts.join("-");
}

export type SupplyRow = { part_code: string; part_name: string | null; supply_price: number | null };
export type LinkRow = { old_code: string; new_code: string };
export type StockCell = { branch: string; qty: number; location: string; code: string };
export type PriceSource = "재고" | "공급가표" | "비슷한 번호";

export type PriceRow =
  | { kind: "heading"; line: number; text: string }
  | {
      kind: "part"; line: number; no: number; code: string; asked: string; name: string; englishName: string;
      price: number | null; source: PriceSource | null; usedCode: string; supply: number | null;
      stock: StockCell[]; notes: string[];
    };

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const tag = (code: string) => (/-YNK$/i.test(code) ? "(얀마코리아)" : /-GM$/i.test(code) ? "(사제)" : "");
const loc = (r: DiagramInventoryRow) => [r.location_main, r.location_sub].map((s) => (s ?? "").trim()).filter(Boolean).join("/");
const isCode = (r: DiagramInventoryRow, code: string) => jdVariants(code).some(c => normCode(r.part_code) === c || normCode(r.alt_part_code) === c);
const inFamily = (r: DiagramInventoryRow, base: string) => baseCode(r.part_code) === base || (!!r.alt_part_code && baseCode(r.alt_part_code) === base);

function stockOf(rows: DiagramInventoryRow[]): StockCell[] {
  const by = new Map<string, StockCell>();
  for (const r of rows) {
    const b = inventoryBranchName(r.branch);
    const cur = by.get(b) ?? { branch: b, qty: 0, location: "", code: normCode(r.part_code) };
    cur.qty += Number(r.quantity) || 0;
    const l = loc(r);
    if (l && !cur.location.split(", ").includes(l)) cur.location = cur.location ? `${cur.location}, ${l}` : l;
    by.set(b, cur);
  }
  return ["장흥", "강진", ...[...by.keys()].filter((b) => b !== "장흥" && b !== "강진")].flatMap((b) => (by.get(b) ? [by.get(b)!] : []));
}

/**
 * 붙여 넣은 줄 → 단가표 줄. fixes는 「적어 준 번호 → 실제 번호」(앞자리가 빠진 번호를 찾은 것).
 * 정확한 번호에 값이 없을 때만 같은 앞 두 마디(끝번호만 다른) 번호의 값을 「비슷한 번호」로 쓴다.
 */
export function buildPriceRows(
  parts: PastedPart[], inv: DiagramInventoryRow[], supply: SupplyRow[], links: LinkRow[], fixes: Map<string, string> = new Map(),
): PriceRow[] {
  const supplyBy = new Map(supply.filter((s) => Number(s.supply_price) > 0).map((s) => [normCode(s.part_code), s]));
  let no = 0;
  return parts.map((p): PriceRow => {
    if (p.kind === "heading") return p;
    const asked = p.code;
    const code = fixes.get(asked) ?? asked;
    const base = baseCode(code);
    const notes: string[] = [];
    if (code !== asked) notes.push(`적어 주신 ${asked} → ${code}로 찾음`);

    // 그 번호로 등록된 줄을 먼저(예전 번호로 등록하고 다른 번호 칸에 적은 줄은 뒤로)
    const exact = inv.filter((r) => isCode(r, code)).sort((a, b) => Number(normCode(b.part_code) === code) - Number(normCode(a.part_code) === code));
    const exactPrice = exact.find((r) => Number(r.sales_price) > 0)?.sales_price ?? null;
    const sup = supplyBy.get(code) ?? null;
    let resolved = resolvePartPrice(exactPrice, sup?.supply_price);
    let source: PriceSource | null = resolved?.source ?? null;
    let usedCode = code;
    let stockRows = exact;

    const familyInv = inv.filter((r) => !isCode(r, code) && inFamily(r, base));
    const familySup = [...supplyBy.values()].filter((s) => normCode(s.part_code) !== code && baseCode(s.part_code) === base);

    if (!resolved && !exact.length) {
      // 끝번호 없는 번호 → 그 밖의 비슷한 번호 순으로 값을 빌려 온다 (얀마코리아·사제 번호는 빼고)
      const genuine = (c: string) => !/-(YNK|GM)$/i.test(c);
      const candidates = [...new Set([base, ...familyInv.map((r) => normCode(r.part_code)), ...familySup.map((s) => normCode(s.part_code))])]
        .filter((c) => c !== code && genuine(c));
      for (const c of candidates) {
        const rows = inv.filter((r) => normCode(r.part_code) === c);
        const r = resolvePartPrice(rows.find((x) => Number(x.sales_price) > 0)?.sales_price ?? null, supplyBy.get(c)?.supply_price);
        if (r) { resolved = r; source = "비슷한 번호"; usedCode = c; stockRows = rows; break; }
      }
      if (usedCode !== code) notes.push(`${code}는 따로 없어 ${usedCode} 값을 씀`);
    }

    // 같은 부품의 다른 번호(끝번호·얀마코리아·사제)
    for (const r of familyInv) {
      if (normCode(r.part_code) === usedCode) continue;
      const sp = Number(r.sales_price) > 0 ? `, 판매가 ${won(Number(r.sales_price))}` : "";
      const l = loc(r);
      notes.push(`${inventoryBranchName(r.branch)}에 ${normCode(r.part_code)}${tag(r.part_code)} ${Number(r.quantity) || 0}개${l ? `(${l})` : ""}${sp}`);
    }
    for (const s of familySup) {
      if (normCode(s.part_code) === usedCode) continue;
      notes.push(`${normCode(s.part_code)}${tag(s.part_code)} 공급가 ${won(Number(s.supply_price))}`);
    }
    for (const r of exact) {
      const pc = normCode(r.part_code); const alt = normCode(r.alt_part_code);
      if (pc !== code) notes.push(`${inventoryBranchName(r.branch)}은 ${pc}로 등록${Number(r.sales_price) > 0 ? `(판매가 ${won(Number(r.sales_price))})` : ""}`);
      else if (alt && alt !== code) notes.push(`다른 번호 ${alt}`);
    }
    for (const l of links) {
      if (normCode(l.old_code) === code) notes.push(`바뀐 새 번호 ${normCode(l.new_code)}`);
      if (normCode(l.new_code) === code) notes.push(`예전 번호 ${normCode(l.old_code)}`);
    }
    if (!resolved) notes.push(exact.length ? "부품관리에 판매가가 없고 공급가표에도 없어요" : "공급가표·부품관리에 없어요 — 번호를 확인해 주세요");
    if (p.note) notes.unshift(`메모: ${p.note}`);

    const named = stockRows.find((r) => (r.part_name ?? "").trim())?.part_name?.trim() ?? "";
    const english = (sup ?? supplyBy.get(usedCode) ?? familySup[0])?.part_name?.trim() ?? "";
    no += 1;
    return {
      kind: "part", line: p.line, no, code, asked, name: p.name || named || english, englishName: english,
      price: resolved?.price ?? null, source, usedCode, supply: Number((supplyBy.get(usedCode) ?? sup)?.supply_price) || null,
      stock: stockOf(stockRows), notes: [...new Set(notes)],
    };
  });
}

export function priceSummary(rows: PriceRow[]) {
  const parts = rows.filter((r): r is Extract<PriceRow, { kind: "part" }> => r.kind === "part");
  return {
    total: parts.length,
    exact: parts.filter((r) => r.source === "재고" || r.source === "공급가표").length,
    similar: parts.filter((r) => r.source === "비슷한 번호").length,
    missing: parts.filter((r) => !r.source).length,
  };
}

/** 엑셀·인쇄용 표 (묶음 제목 줄은 첫 칸에만) */
export const PRICE_SHEET_HEAD = ["No", "부품번호", "부품명", "얀마 품명", "판매가(부가세 포함)", "가격 근거", "얀마 공급가(부가세 별도)", "장흥 재고", "장흥 위치", "강진 재고", "강진 위치", "비고"];

export function priceSheetRows(rows: PriceRow[]): (string | number | null)[][] {
  return rows.map((r) => {
    if (r.kind === "heading") return [r.text];
    const s = (b: string) => r.stock.find((x) => x.branch === b);
    return [r.no, r.code, r.name, r.englishName, r.price, r.source ?? "없음", r.supply,
      s("장흥")?.qty ?? null, s("장흥")?.location || null, s("강진")?.qty ?? null, s("강진")?.location || null, r.notes.join(" · ") || null];
  });
}

const db = supabase as any;
const SAFE = /^[A-Z0-9-]+$/;

/** 붙여 넣은 번호들의 재고(두 창고, 끝번호 다른 것까지)·공급가·번호 변경을 한꺼번에 읽는다 */
export async function fetchPriceLookup(parts: PastedPart[], signal?: AbortSignal): Promise<PriceRow[]> {
  const codes = [...new Set(parts.flatMap((p) => (p.kind === "part" ? [p.code] : [])))].filter((c) => SAFE.test(c));
  const supplyOf = async (bases: string[]) => {
    const out: SupplyRow[] = [];
    for (let i = 0; i < bases.length; i += 20) {
      const filter = bases.slice(i, i + 20).flatMap((b) => [`part_code.eq.${b}`, `part_code.like.${b}-*`]).join(",");
      let q = db.from("yanmar_supply_prices").select("part_code, part_name, supply_price").or(filter).limit(1000);
      if (signal) q = q.abortSignal(signal);
      const { data, error } = await q;
      if (error) throw error;
      out.push(...(data ?? []));
    }
    return out;
  };
  const bases = [...new Set(codes.map(baseCode))];
  const [inv, supply, links] = await Promise.all([
    fetchDiagramInventory(bases, signal),
    supplyOf(bases),
    (async () => {
      const out: LinkRow[] = [];
      for (let i = 0; i < codes.length; i += 80) {
        const list = codes.slice(i, i + 80).join(",");
        let q = db.from("part_code_links").select("old_code, new_code").or(`old_code.in.(${list}),new_code.in.(${list})`).limit(500);
        if (signal) q = q.abortSignal(signal);
        const { data, error } = await q;
        if (error) throw error;
        out.push(...(data ?? []));
      }
      return out;
    })(),
  ]);

  // 어디에도 없는 번호는 앞자리가 빠졌을 수 있어 「…로 끝나는 번호」를 찾아본다(하나만 나올 때만 쓴다)
  const fixes = new Map<string, string>();
  const known = (c: string) => inv.some((r) => isCode(r, c) || baseCode(r.part_code) === baseCode(c) || (!!r.alt_part_code && baseCode(r.alt_part_code) === baseCode(c)))
    || supply.some((s) => baseCode(s.part_code) === baseCode(c));
  const misses = codes.filter((c) => !known(c)).slice(0, 30);
  if (misses.length) {
    const found = await Promise.all(misses.map(async (c) => {
      let q = db.from("yanmar_supply_prices").select("part_code").like("part_code", `%${c}`).limit(3);
      let qi = db.from("inventory").select("part_code").like("part_code", `%${c}`).limit(3);
      if (signal) { q = q.abortSignal(signal); qi = qi.abortSignal(signal); }
      const [a, b] = await Promise.all([q, qi]);
      const hits = [...new Set([...(a.data ?? []), ...(b.data ?? [])].map((r: { part_code: string }) => normCode(r.part_code)))].filter((h) => h !== c);
      return [c, hits] as const;
    }));
    const extra = found.flatMap(([c, hits]) => (hits.length === 1 ? [[c, hits[0]] as const] : []));
    extra.forEach(([c, h]) => fixes.set(c, h));
    if (extra.length) {
      const more = [...new Set(extra.map(([, h]) => baseCode(h)))];
      const [inv2, sup2] = await Promise.all([fetchDiagramInventory(more, signal), supplyOf(more)]);
      inv.push(...inv2.filter((r) => !inv.some((x) => x.id === r.id)));
      supply.push(...sup2);
    }
  }
  return buildPriceRows(parts, inv, supply, links, fixes);
}
