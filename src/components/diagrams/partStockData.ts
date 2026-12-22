import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { db } from "@/components/partReceipts/receiptData";
import { fetchDiagramInventory, fetchInventoryWhere } from "@/lib/diagramInventory";
import { altLinks, linkedCodes, similarParts, similarPatterns, type SimilarPart, type StockRow } from "@/lib/designChange";
import { normCode, splitVariant, type CodeLink } from "@/lib/partCodes";

const safe = (c: string) => /^[A-Z0-9-]+$/.test(c);

/** 여러 품번의 설계 변경 연결 (part_code_links, 세 단계까지) */
async function fetchLinks(codes: string[], signal?: AbortSignal): Promise<CodeLink[]> {
  const found = new Map<string, CodeLink>();
  const asked = new Set<string>();
  let front = [...new Set(codes.flatMap((c) => [normCode(c), splitVariant(c).base]))].filter(safe);
  for (let hop = 0; hop < 3 && front.length; hop++) {
    const next: string[] = [];
    for (let i = 0; i < front.length; i += 60) {
      const list = front.slice(i, i + 60).map((c) => `"${c}"`).join(",");
      let q = db.from("part_code_links").select("old_code, new_code, kind, source").or(`old_code.in.(${list}),new_code.in.(${list})`).limit(1000);
      if (signal) q = q.abortSignal(signal);
      const { data, error } = await q;
      if (error) throw error;
      for (const l of (data ?? []) as CodeLink[]) {
        const key = `${l.old_code}>${l.new_code}`;
        if (found.has(key)) continue;
        found.set(key, l);
        next.push(normCode(l.old_code), normCode(l.new_code));
      }
    }
    front.forEach((c) => asked.add(c));
    front = [...new Set(next)].filter((c) => !asked.has(c) && safe(c));
  }
  return [...found.values()];
}

async function fetchSupplyNames(codes: string[], signal?: AbortSignal): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const list = [...new Set(codes)].filter(safe);
  for (let i = 0; i < list.length; i += 150) {
    let q = db.from("yanmar_supply_prices").select("part_code, part_name").in("part_code", list.slice(i, i + 150));
    if (signal) q = q.abortSignal(signal);
    const { data, error } = await q;
    if (error) throw error;
    for (const r of (data ?? []) as { part_code: string; part_name: string | null }[]) if (r.part_name) out.set(normCode(r.part_code), r.part_name);
  }
  return out;
}

export type PartStock = { codes: string[]; rows: StockRow[]; links: CodeLink[]; supplyNames: Map<string, string> };

/** 고른 부품들의 재고와, 설계 변경·한두 자리만 다른 번호의 재고를 한 번에 가져온다 */
export async function fetchPartStock(codes: string[], signal?: AbortSignal): Promise<PartStock> {
  const list = [...new Set(codes.map(normCode))].filter(safe);
  const [own, near, links] = await Promise.all([
    fetchDiagramInventory(list, signal),
    fetchInventoryWhere([...new Set(list.flatMap(similarPatterns))].map((p) => `part_code.like.${p}`), signal),
    fetchLinks(list, signal),
  ]);
  const rows = new Map<string, StockRow>([...own, ...near].map((r) => [r.id, r]));
  const have = () => new Set([...rows.values()].map((r) => normCode(r.part_code)));
  const linkedNow = () => [...new Set(list.flatMap((c) => [...linkedCodes(c, [...altLinks([...rows.values()]), ...links]).keys()]))];
  const got = have();
  const more = linkedNow().filter((c) => !got.has(c));
  if (more.length) for (const r of await fetchDiagramInventory(more, signal)) rows.set(r.id, r);
  const supplyNames = await fetchSupplyNames([...list, ...linkedNow()], signal).catch(() => new Map<string, string>());
  return { codes: list, rows: [...rows.values()], links, supplyNames };
}

export type StockPart = { code: string; name?: string | null };

/** 고른 부품들의 재고 줄 + 부품마다 같이 보여 줄 설계 변경·비슷한 번호 */
export function usePartStock(parts: StockPart[], enabled = true) {
  const codes = useMemo(() => [...new Set(parts.map((p) => normCode(p.code)))].sort(), [parts]);
  const q = useQuery<PartStock>({
    queryKey: ["part-stock-family", codes],
    enabled: enabled && codes.length > 0,
    staleTime: 60_000,
    // 하나 더 담거나 뺄 때 목록이 통째로 사라지지 않게
    placeholderData: (prev) => prev,
    queryFn: ({ signal }) => fetchPartStock(codes, signal),
  });
  const similar = useMemo(() => {
    const out = new Map<string, SimilarPart[]>();
    if (q.data) for (const p of parts) out.set(normCode(p.code), similarParts(p, q.data.rows, q.data.links, q.data.supplyNames));
    return out;
  }, [q.data, parts]);
  const known = useMemo(() => new Set(q.data?.codes ?? []), [q.data]);
  return {
    ...q, rows: q.data?.rows ?? [],
    similarOf: (code: string) => similar.get(normCode(code)) ?? [],
    /** 이 번호의 재고를 이미 받아 왔는지 (방금 담은 번호를 「없음」으로 보여 주지 않게) */
    ready: (code: string) => known.has(normCode(code)) || (!!q.data && !safe(normCode(code))),
  };
}
