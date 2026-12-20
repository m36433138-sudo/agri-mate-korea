/**
 * 작업기 관리 ↔ 실제 작업기.
 * 대호 써레·휴립복토기 같은 작업기는 기계관리(machines)에 한 대씩 들어오고, 작업기 모델(attachment_catalog)과 catalog_id 로 이어진다
 * (DB 트리거가 모델명으로 저절로 잇는다: norm_model / attachment_catalog_match).
 * 트랙터·이앙기에 단 작업기도 기계관리의 한 대이고 machines.mounted_on 이 그 본기계를 가리킨다 (migration 0099·0100).
 */

export type UnitRow = {
  id: string;
  model_name: string;
  serial_number: string | null;
  status: string | null;
  machine_type?: string | null;
  entry_date: string | null;
  purchase_price: number | null;
  sale_price: number | null;
  sale_date: string | null;
  customer_id?: string | null;
  customers?: { id?: string; name: string } | null;
  notes?: string | null;
  catalog_id: string | null;
  /** 달린 본기계 (machines.mounted_on) */
  mounted_on?: string | null;
  host?: { id: string; model_name: string; serial_number: string | null; status?: string | null; customers?: { id?: string; name: string } | null } | null;
};

export type MountedRow = {
  id: string;
  machine_id: string;
  name: string;
  model: string | null;
  serial_number: string | null;
  catalog_id: string | null;
  created_at: string | null;
  /** 작업기 자신의 상태 (재고중이면 본기계와 같이 재고) */
  status?: string | null;
  machines?: { id: string; model_name: string; serial_number: string | null; status?: string | null; customers?: { id?: string; name: string } | null } | null;
};

/** 본기계에 달린 작업기만 골라 「장착」 줄로 (machine_id = 달린 본기계) */
export function mountedFromUnits(units: UnitRow[]): MountedRow[] {
  return units
    .filter((u) => !!u.mounted_on)
    .map((u) => ({
      id: u.id,
      machine_id: u.mounted_on!,
      name: u.model_name,
      model: u.model_name,
      serial_number: u.serial_number,
      catalog_id: u.catalog_id,
      created_at: null,
      status: u.status,
      machines: u.host ?? null,
    }));
}

/** DB norm_model 과 같은 규칙: 대소문자·띄어쓰기·기호 무시, + 는 남김 */
export const normModel = (s: string | null | undefined) => (s ?? "").replace(/[^0-9A-Za-z가-힣+]/g, "").toUpperCase();

export const isStock = (u: Pick<UnitRow, "status">) => u.status === "재고중";
export const isSold = (u: Pick<UnitRow, "status">) => u.status === "판매완료";

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const maxDate = (xs: (string | null | undefined)[]) => xs.filter(Boolean).sort().pop() ?? null;

export type UnitSummary = {
  total: number; stock: number; sold: number; mounted: number;
  buyAvg: number | null; buyKnown: number; sellAvg: number | null; sellKnown: number;
  lastIn: string | null; lastSale: string | null;
};

/** 한 작업기 모델의 재고·판매·장착 대수, 평균 매입가·판매가(적힌 것만), 마지막 입고·판매일 */
export function unitSummary(units: UnitRow[], mounted: MountedRow[] = []): UnitSummary {
  const buys = units.map((u) => Number(u.purchase_price ?? 0)).filter((n) => n > 0);
  const sells = units.filter(isSold).map((u) => Number(u.sale_price ?? 0)).filter((n) => n > 0);
  return {
    total: units.length,
    stock: units.filter(isStock).length,
    sold: units.filter(isSold).length,
    mounted: mounted.length,
    buyAvg: avg(buys), buyKnown: buys.length,
    sellAvg: avg(sells), sellKnown: sells.length,
    lastIn: maxDate(units.map((u) => u.entry_date)),
    lastSale: maxDate(units.filter(isSold).map((u) => u.sale_date)),
  };
}

/** 목록 카드용: 작업기 모델마다 요약 */
export function summariesByCatalog(units: UnitRow[], mounted: MountedRow[]): Map<string, UnitSummary> {
  const u = new Map<string, UnitRow[]>();
  const m = new Map<string, MountedRow[]>();
  for (const r of units) if (r.catalog_id) u.set(r.catalog_id, [...(u.get(r.catalog_id) ?? []), r]);
  for (const r of mounted) if (r.catalog_id) m.set(r.catalog_id, [...(m.get(r.catalog_id) ?? []), r]);
  const out = new Map<string, UnitSummary>();
  for (const id of new Set([...u.keys(), ...m.keys()])) out.set(id, unitSummary(u.get(id) ?? [], m.get(id) ?? []));
  return out;
}

/** 연도별 입고·판매 대수 (최근 해 먼저) */
export function byYear(units: UnitRow[]): { year: string; in: number; sold: number }[] {
  const map = new Map<string, { in: number; sold: number }>();
  const add = (y: string | null | undefined, k: "in" | "sold") => {
    if (!y) return;
    const key = y.slice(0, 4);
    const v = map.get(key) ?? { in: 0, sold: 0 };
    v[k] += 1;
    map.set(key, v);
  };
  for (const u of units) {
    add(u.entry_date, "in");
    if (isSold(u)) add(u.sale_date, "sold");
  }
  return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([year, v]) => ({ year, ...v }));
}

/** 재고는 오래 들어온 것부터(먼저 팔 것), 판매는 최근 판 것부터 */
export function sortUnits(units: UnitRow[]): { stock: UnitRow[]; sold: UnitRow[]; other: UnitRow[] } {
  const by = (k: "entry_date" | "sale_date", dir: 1 | -1) => (a: UnitRow, b: UnitRow) => dir * ((a[k] ?? "").localeCompare(b[k] ?? ""));
  return {
    stock: units.filter(isStock).sort(by("entry_date", 1)),
    sold: units.filter(isSold).sort(by("sale_date", -1)),
    other: units.filter((u) => !isStock(u) && !isSold(u)),
  };
}

/** 재고로 둔 날수 (입고일부터 오늘까지) */
export function daysInStock(entryDate: string | null | undefined, today: string): number | null {
  if (!entryDate) return null;
  const d = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${entryDate.slice(0, 10)}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(d) ? Math.max(0, Math.round(d)) : null;
}

/** 천년경영 원장에서 찾을 말: 모델에서 글자와 숫자가 섞인 가장 긴 덩어리, 끝의 + 는 뺀다 (KR5500++ → KR5500) */
export function ledgerTerm(model: string | null | undefined): string | null {
  const tokens = (model ?? "").split(/[^0-9A-Za-z+-]+/).map((t) => t.replace(/\++$/, "")).filter((t) => /\d/.test(t) && /[A-Za-z]/.test(t));
  const best = tokens.sort((a, b) => b.length - a.length)[0];
  return best && best.replace(/-/g, "").length >= 4 ? best : null;
}

/** 원장 줄 중 부품·수리 줄 (발·날·핀·호스…) — 작업기 본체 판매가 아닌 것 */
const PART_WORDS = /(발|날|핀|볼트|너트|호스|와이어|스프링|링크|커버|수리|부품|실린더|브라켓|케이블|토시|ASSY|세트|셋트|조합|장착|출장|교체|클레임|봉|판|암|파이프|베어링|오일)/i;
export function isUnitLedgerLine(itemName: string, model: string | null | undefined): boolean {
  const term = ledgerTerm(model);
  if (!term) return false;
  const name = normModel(itemName);
  if (!name.includes(normModel(term))) return false;
  // 모델 글자를 뺀 나머지에 부품 낱말이 있으면 부품 줄
  return !PART_WORDS.test(itemName.replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), ""));
}

/** 연결 안 된 비슷한 기계를 찾을 숫자 (KR5100++ → 5100, T860+ → 860) */
export function digitCore(model: string | null | undefined): string | null {
  const runs = (model ?? "").match(/\d{3,}/g) ?? [];
  return runs.sort((a, b) => b.length - a.length)[0] ?? null;
}

/** 작업기 종류 (작업기 등록 「종류」) */
export const ATTACHMENT_CATEGORIES = ["로터리", "써레", "쟁기", "휴립복토기", "파종기", "제초기", "베일러", "그래플", "살포기", "적재기", "로우더", "붐스프레이어", "기타"];
