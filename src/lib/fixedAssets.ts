/** 장부 자산(고정자산)과 감가상각. 계산 규칙은 SQL _fa_schedule(0158)과 같다 (books2Sql.test.ts 가 견준다) */
export const ASSET_CATEGORIES = ["차량", "기계장치", "비품", "건물", "토지"] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];
export const ASSET_METHODS = ["정액", "정률", "안 함", "안 정함"] as const;
export type AssetMethod = (typeof ASSET_METHODS)[number];
export type FixedAsset = {
  id: string; company_id: string | null; company: string | null; branch: string | null; name: string; category: AssetCategory; source_table: string | null; source_id: string | null;
  acquired_on: string; cost: number; method: AssetMethod; life_years: number | null; rate: number | null; confirmed: boolean; opening_accumulated: number; opening_on: string | null;
  disposed_on: string | null; disposed_amount: number | null; memo: string | null; updated_by_name: string | null; updated_at: string;
  /** 지금까지 상각한 돈 · 이달 · 올해 */ done: number; month: number; year: number;
};
export type WaitingAsset = { source_table: string; source_id: string; name: string; category: AssetCategory; bought: string | null; price: number | null };
export type AssetList = { can: boolean; today: string; closed_through: string | null; companies: { id: string; name: string }[]; rows: FixedAsset[]; waiting: WaitingAsset[] };

type Rule = Pick<FixedAsset, "acquired_on" | "cost" | "method"> & Partial<Pick<FixedAsset, "life_years" | "rate" | "opening_accumulated" | "opening_on" | "disposed_on">>;
const KEEP = 1000;
const ym = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
const day1 = (m: number) => `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-01`;
/** 이미 상각한 날의 다음 날이 든 달 */
const after = (d: string) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return ym(t.toISOString().slice(0, 10)); };
/** 0.1 + 0.2 같은 소수 오차로 1원이 틀리지 않게 */
const floor = (v: number) => Math.floor(v + 1e-6);

export function schedule(a: Rule, until: string): { m: string; amount: number; accumulated: number }[] {
  if (a.method !== "정액" && a.method !== "정률") return [];
  const cap = Math.max(a.cost - KEEP, 0), first = ym(a.acquired_on), end = Math.min(ym(until), a.disposed_on ? ym(a.disposed_on) : Infinity), out: { m: string; amount: number; accumulated: number }[] = [];
  let acc = a.opening_accumulated ?? 0, year = floor(((a.cost - acc) * Number(a.rate ?? 0)) / 12);
  for (let m = a.opening_on ? after(a.opening_on) : first; m <= end && acc < cap; m++) {
    let x: number;
    if (a.method === "정액") x = m - first + 1 >= a.life_years! * 12 ? cap - acc : Math.floor(a.cost / (a.life_years! * 12));
    else { if (m % 12 === 0) year = floor(((a.cost - acc) * Number(a.rate)) / 12); x = year; }
    x = Math.min(x, cap - acc);
    if (x <= 0) break;
    acc += x; out.push({ m: day1(m), amount: x, accumulated: acc });
  }
  return out;
}

export type AssetForm = {
  name: string; category: AssetCategory; company_id: string; branch: string; acquired_on: string; cost: string; method: AssetMethod; life_years: string; rate: string; confirmed: boolean;
  opening_accumulated: string; opening_on: string; disposed_on: string; disposed_amount: string; memo: string; source_table: string | null; source_id: string | null;
};
const digits = (s: string) => Number(s.replace(/[^\d]/g, "")) || 0;
export const emptyAsset = (x: Partial<AssetForm> = {}): AssetForm => ({ name: "", category: "차량", company_id: "", branch: "", acquired_on: "", cost: "", method: "안 정함", life_years: "", rate: "", confirmed: false, opening_accumulated: "", opening_on: "", disposed_on: "", disposed_amount: "", memo: "", source_table: null, source_id: null, ...x });
export const formOf = (a: FixedAsset): AssetForm => ({
  name: a.name, category: a.category, company_id: a.company_id ?? "", branch: a.branch ?? "", acquired_on: a.acquired_on, cost: a.cost.toLocaleString("ko-KR"), method: a.method, life_years: a.life_years ? String(a.life_years) : "",
  rate: a.rate ? String(Math.round(a.rate * 100000) / 1000) : "", confirmed: a.confirmed, opening_accumulated: a.opening_accumulated ? a.opening_accumulated.toLocaleString("ko-KR") : "", opening_on: a.opening_on ?? "", disposed_on: a.disposed_on ?? "",
  disposed_amount: a.disposed_amount != null ? a.disposed_amount.toLocaleString("ko-KR") : "", memo: a.memo ?? "", source_table: a.source_table, source_id: a.source_id,
});
export const formWaiting = (w: WaitingAsset): AssetForm => emptyAsset({ name: w.name, category: w.category, acquired_on: w.bought ?? "", cost: w.price ? w.price.toLocaleString("ko-KR") : "", method: w.category === "토지" ? "안 함" : "안 정함", source_table: w.source_table, source_id: w.source_id });

export function assetProblems(f: AssetForm): string[] {
  const out: string[] = [], dep = f.category !== "토지" && (f.method === "정액" || f.method === "정률"), cost = digits(f.cost);
  if (!f.name.trim()) out.push("이름을 적어 주세요");
  if (!f.acquired_on) out.push("산 날을 골라 주세요");
  if (cost < 1) out.push("산 값을 적어 주세요");
  if (dep && !(digits(f.life_years) >= 1 && digits(f.life_years) <= 60)) out.push("몇 해로 나눌지 1~60 사이로 적어 주세요");
  if (dep && f.method === "정률" && !(Number(f.rate) > 0 && Number(f.rate) < 100)) out.push("세무사가 알려 준 상각률(%)을 적어 주세요");
  if (digits(f.opening_accumulated) > cost) out.push("이미 상각한 돈이 산 값보다 커요");
  if (digits(f.opening_accumulated) > 0 && !f.opening_on) out.push("이미 상각한 돈이 언제까지 것인지 골라 주세요");
  if (f.opening_on && f.acquired_on && f.opening_on < f.acquired_on) out.push("상각한 날이 산 날보다 빨라요");
  if (f.disposed_on && f.acquired_on && f.disposed_on < f.acquired_on) out.push("판 날이 산 날보다 빨라요");
  return out;
}
const s = (v: string) => v.trim() || null;
export const assetPayload = (f: AssetForm, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: f.name.trim(), category: f.category, company_id: s(f.company_id), branch: s(f.branch), acquired_on: s(f.acquired_on), cost: digits(f.cost), method: f.category === "토지" ? "안 함" : f.method,
  life_years: digits(f.life_years) || null, rate: f.method === "정률" && Number(f.rate) ? Math.round(Number(f.rate) * 1000) / 100000 : null, confirmed: f.confirmed, opening_accumulated: digits(f.opening_accumulated),
  opening_on: s(f.opening_on), disposed_on: s(f.disposed_on), disposed_amount: f.disposed_on && f.disposed_amount.trim() ? digits(f.disposed_amount) : null, memo: s(f.memo), source_table: f.source_table, source_id: f.source_id, ...extra,
});
/** 적는 동안 보여 줄 미리보기 */
export function preview(f: AssetForm, today: string) {
  if (assetProblems(f).length) return null;
  const p = assetPayload(f) as unknown as Rule, list = schedule(p, "2200-12-31");
  if (!list.length) return null;
  const now = list.filter((x) => x.m <= today).at(-1);
  return { first: list[0], last: list.at(-1)!, now: now?.accumulated ?? digits(f.opening_accumulated), left: digits(f.cost) - (now?.accumulated ?? digits(f.opening_accumulated)) };
}
