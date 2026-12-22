/**
 * 홈택스 매입 계산서의 공급자 ↔ 업체관리(vendors) 맞추기.
 * 사업자 관리(companies)는 우리 사업장만이고, 거래처는 업체관리에 있다.
 * 같은 사업자번호 업체가 있으면 그대로 잇고, 번호 없는 같은 이름 업체에는 번호를 채우고, 없으면 새로 등록한다 (sync_tax_vendors).
 * 고르기만 하고 저장은 「넣기」 때 한 번에 한다. 이름이 같아도 다른 번호를 가진 업체는 건드리지 않는다.
 */
import { bizDigits, type HometaxRow } from "./hometaxExcel";

export type VendorLite = { id: string; name: string; business_number: string | null };

/** 이름 비교용: (주)·주식회사 같은 법인 표시, 띄어쓰기, 기호를 뺀다 */
const CORP_WORDS = /\(주\)|㈜|\(유\)|\(합\)|\(사\)|\(재\)|주식회사|유한회사|유한책임회사|합자회사|합명회사|농업회사법인|영농조합법인|사단법인|재단법인|협동조합/g;
export function vendorNameKey(s: string | null | undefined): string {
  return String(s ?? "").normalize("NFKC").replace(CORP_WORDS, "").replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase();
}

/**
 * matched: 같은 번호 업체가 하나 있어 그대로 이어짐
 * fill: 번호 없는 같은 이름 업체가 하나 — 그 업체에 번호를 적는다
 * pick: 번호 없는 같은 이름 업체가 여럿 — 직접 골라야 한다
 * create: 맞는 업체가 없다 — 새로 등록
 * other_no: 이름은 같은데 업체관리에 다른 번호로 적혀 있다 — 기본은 그대로 둔다
 * same_no: 같은 번호를 업체 여럿이 쓰고 있다 — 업체관리에서 합치거나 고쳐야 이어진다
 * no_number: 계산서에 사업자번호가 없다 (개인 등) — 맞추지 않는다
 */
export type VendorPlanState = "matched" | "fill" | "pick" | "create" | "other_no" | "same_no" | "no_number";
export type VendorPlanRow = {
  key: string; bizNo: string | null; name: string; ceo: string | null; count: number; total: number;
  state: VendorPlanState; vendor: VendorLite | null; candidates: VendorLite[]; others: VendorLite[];
};
/** 한 줄을 어떻게 할지: 새로 등록 / 이 업체에 번호 적기 / 그대로 두기 */
export type VendorChoice = { kind: "create" } | { kind: "fill"; vendorId: string } | { kind: "skip" };

/** ownNos: 우리 사업장 번호 — 우리끼리 주고받은 계산서의 공급자는 거래처가 아니라 뺀다 */
export function planVendors(rows: HometaxRow[], vendors: VendorLite[], ownNos: (string | null | undefined)[] = []): VendorPlanRow[] {
  const own = new Set(ownNos.map(bizDigits).filter(Boolean));
  const byNo = new Map<string, VendorLite[]>();
  const noNumber: VendorLite[] = [];
  for (const v of vendors) {
    const d = bizDigits(v.business_number);
    if (d) byNo.set(d, [...(byNo.get(d) ?? []), v]); else noNumber.push(v);
  }
  const groups = new Map<string, VendorPlanRow>();
  for (const r of rows) {
    const p = r.supplier, no = p.id.type === "biz_no" ? p.id.no : null;
    if (no && own.has(no)) continue;
    const key = no ?? `name:${vendorNameKey(p.name || p.ceo)}`;
    const g = groups.get(key);
    if (g) { g.count++; g.total += r.total; if (!g.ceo && p.ceo) g.ceo = p.ceo; continue; }
    const name = (p.name || p.ceo || "").trim() || "(상호 없음)";
    const nk = vendorNameKey(name);
    const base = { key, bizNo: no, name, ceo: p.ceo, count: 1, total: r.total, vendor: null, candidates: [] as VendorLite[], others: [] as VendorLite[] };
    if (!no) { groups.set(key, { ...base, state: "no_number" }); continue; }
    const same = byNo.get(no) ?? [];
    if (same.length === 1) { groups.set(key, { ...base, state: "matched", vendor: same[0] }); continue; }
    if (same.length > 1) { groups.set(key, { ...base, state: "same_no", others: same }); continue; }
    const candidates = nk ? noNumber.filter((v) => vendorNameKey(v.name) === nk) : [];
    if (candidates.length === 1) { groups.set(key, { ...base, state: "fill", vendor: candidates[0], candidates }); continue; }
    if (candidates.length > 1) { groups.set(key, { ...base, state: "pick", candidates }); continue; }
    const others = nk ? vendors.filter((v) => bizDigits(v.business_number) && vendorNameKey(v.name) === nk) : [];
    groups.set(key, { ...base, state: others.length ? "other_no" : "create", others });
  }
  const order: VendorPlanState[] = ["pick", "other_no", "same_no", "fill", "create", "no_number", "matched"];
  return [...groups.values()].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || b.total - a.total);
}

/** 처음 고른 값: 하나뿐인 같은 이름 → 번호 채우기, 없음 → 새로, 나머지는 그대로 둔다 */
export function defaultChoice(r: VendorPlanRow): VendorChoice {
  if (r.state === "fill" && r.vendor) return { kind: "fill", vendorId: r.vendor.id };
  if (r.state === "create") return { kind: "create" };
  return { kind: "skip" };
}

/** 번호를 적을 수 있는 업체(업체관리에 번호가 없는 곳). 이름이 비슷한 것부터 */
export function fillOptions(r: VendorPlanRow, vendors: VendorLite[]): VendorLite[] {
  const nk = vendorNameKey(r.name);
  const open = vendors.filter((v) => !bizDigits(v.business_number));
  const score = (v: VendorLite) => {
    const k = vendorNameKey(v.name);
    if (!nk || !k) return 0;
    if (k === nk) return 3;
    if (k.length >= 2 && nk.length >= 2 && (k.includes(nk) || nk.includes(k))) return 2;
    return k.slice(0, 2) === nk.slice(0, 2) ? 1 : 0;
  };
  return open.map((v) => ({ v, s: score(v) })).sort((a, b) => b.s - a.s || a.v.name.localeCompare(b.v.name, "ko")).map((x) => x.v);
}

/** sync_tax_vendors 에 보낼 줄 (그대로 두는 줄·이미 이어진 줄은 빼고) */
export function syncPayload(plan: VendorPlanRow[], choices: Record<string, VendorChoice>) {
  const out: { biz_no: string; name: string; ceo: string | null; vendor_id?: string }[] = [];
  for (const r of plan) {
    if (!r.bizNo || r.state === "matched" || r.state === "same_no" || r.state === "no_number") continue;
    const c = choices[r.key] ?? defaultChoice(r);
    if (c.kind === "skip") continue;
    out.push(c.kind === "fill" ? { biz_no: r.bizNo, name: r.name, ceo: r.ceo, vendor_id: c.vendorId } : { biz_no: r.bizNo, name: r.name, ceo: r.ceo });
  }
  return out;
}

export function planCounts(plan: VendorPlanRow[], choices: Record<string, VendorChoice>) {
  const p = syncPayload(plan, choices);
  return {
    matched: plan.filter((r) => r.state === "matched").length,
    fill: p.filter((x) => x.vendor_id).length,
    create: p.filter((x) => !x.vendor_id).length,
    left: plan.filter((r) => r.state !== "matched" && r.state !== "no_number").length - p.length,
    noNumber: plan.filter((r) => r.state === "no_number").length,
  };
}
