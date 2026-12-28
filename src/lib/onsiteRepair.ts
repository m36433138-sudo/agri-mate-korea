/**
 * 방문수리 ↔ 수리이력.
 * 방문수리를 끝내면 그 일을 수리 이력으로 남겨야 거래 원장에 청구되고 부품 재고가 빠진다.
 * 끝낸 방문 건은 ① 새 수리 이력, ② 이미 넣어 둔 수리 이력과 잇기, ③ 「기록 필요 없음」(이유) 셋 중 하나로 정리한다.
 */
import { isMine } from "@/lib/assignments";
import { phoneDigits, pickCustomerByPhone } from "@/lib/onsiteMove";
import { todayKst } from "@/lib/kstDate";

export type VisitLink = {
  status: string;
  repair_id?: string | null;
  no_repair_reason?: string | null;
  completed_on: string | null;
  scheduled_on: string | null;
  updated_at: string;
};

/** 수리 기록이 필요 없는 흔한 이유 (칩으로 고르고, 직접 적어도 된다) */
export const NO_REPAIR_REASONS = ["점검·상담만 했어요", "가게로 입고했어요 (작업현황판)", "다른 방문 건과 같이 기록했어요"] as const;

/** 끝냈는데 수리 이력도 없고 「기록 필요 없음」도 아닌 건 */
export const needsRepairRecord = (v: VisitLink) => v.status === "완료" && !v.repair_id && !(v.no_repair_reason ?? "").trim();

/** 일한 날: 완료일 → 가기로 한 날 → 마지막으로 고친 날 (완료일을 안 적은 옛 기록이 많다) */
export function visitWorkDate(v: VisitLink, today?: string): string {
  return v.completed_on || v.scheduled_on || (v.updated_at ? v.updated_at.slice(0, 10) : today ?? todayKst());
}

/** 「YT5113 (12345)」 → 모델 YT5113, 제조번호 12345 (방문수리 입력 창이 모델 뒤에 제조번호를 괄호로 붙인다) */
export function splitModelSerial(model: string | null | undefined): { model: string; serial: string } {
  const t = (model ?? "").trim();
  const m = t.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  return m ? { model: m[1].trim(), serial: m[2].trim() } : { model: t, serial: "" };
}

const norm = (s: string | null | undefined) => (s ?? "").replace(/[\s\-_.]/g, "").toUpperCase();

export type MachineOption = { id: string; model_name: string; serial_number: string; machine_type?: string | null };

/**
 * 그 고객의 기계 중 방문 건에 적힌 기계: 한 대뿐이면 그것, 아니면 제조번호 → 모델 → 기종 순으로 점수가 가장 높은 하나.
 * 점수가 같은 기계가 둘 이상이면 고르지 않는다 (사람이 고르게).
 */
export function pickVisitMachine<T extends MachineOption>(machines: T[], visit: { machine: string | null; model: string | null }): T | null {
  if (machines.length === 1) return machines[0];
  const { model, serial } = splitModelSerial(visit.model);
  const nm = norm(model), ns = norm(serial), nt = norm(visit.machine);
  const score = (m: T) => {
    let s = 0;
    const ms = norm(m.serial_number), mm = norm(m.model_name);
    if (ns && ms && ms === ns) s += 100;
    else if (ns && ms && ns.length >= 4 && (ms.endsWith(ns) || ns.endsWith(ms))) s += 60;
    if (nm && mm) {
      if (mm === nm) s += 40;
      else if (nm.length >= 3 && (mm.includes(nm) || nm.includes(mm))) s += 20;
    }
    if (nt && norm(m.machine_type) === nt) s += 5;
    return s;
  };
  const ranked = machines.map((m) => ({ m, s: score(m) })).sort((a, b) => b.s - a.s);
  if (!ranked.length || ranked[0].s < 20) return null;
  if (ranked[1] && ranked[1].s === ranked[0].s) return null;
  return ranked[0].m;
}

export type CustomerOption = { id: string; name: string; phone: string | null };

/** 방문 건의 고객: 이미 이어진 고객 → 같은 전화번호 고객이 딱 한 명 → 같은 이름 고객이 딱 한 명 */
export function resolveVisitCustomer<T extends CustomerOption>(
  visit: { customer_id: string | null; customer_name: string; phone: string | null },
  candidates: T[],
): { customer: T; how: "연결됨" | "전화번호" | "이름" } | null {
  if (visit.customer_id) {
    const c = candidates.find((x) => x.id === visit.customer_id);
    if (c) return { customer: c, how: "연결됨" };
  }
  const byPhone = visit.phone ? pickCustomerByPhone(visit.phone, candidates) : null;
  if (byPhone) return { customer: byPhone, how: "전화번호" };
  const name = visit.customer_name.trim();
  if (name) {
    const same = candidates.filter((c) => c.name.trim() === name);
    // 전화번호가 둘 다 있는데 다르면 동명이인일 수 있어 잇지 않는다
    const d = phoneDigits(visit.phone);
    const ok = same.filter((c) => !(d.length >= 9 && phoneDigits(c.phone).length >= 9 && phoneDigits(c.phone) !== d));
    if (ok.length === 1) return { customer: ok[0], how: "이름" };
  }
  return null;
}

/** 전화번호 뒷자리 8개로 서버에서 넓게 찾을 때 쓰는 ilike 패턴 (형식이 010-1234-5678 / 01012345678 어느 쪽이든 걸리게) */
export function phoneLikePattern(phone: string | null | undefined): string | null {
  const d = phoneDigits(phone);
  if (d.length < 8) return null;
  return `%${d.slice(-8, -4)}%${d.slice(-4)}%`;
}

export type RepairCandidate = { id: string; repair_date: string; total_cost: number | null; repair_content: string | null };

/** 일한 날 앞뒤 days일 안의 수리 이력 중 다른 방문 건에 아직 안 이어진 것, 날이 가까운 순 */
export function repairCandidates<T extends RepairCandidate>(repairs: T[], workDate: string, linked: Set<string>, days = 14): (T & { gap: number })[] {
  const base = Date.parse(workDate);
  return repairs
    .filter((r) => !linked.has(r.id))
    .map((r) => ({ ...r, gap: Math.round((Date.parse(r.repair_date) - base) / 86_400_000) }))
    .filter((r) => Math.abs(r.gap) <= days)
    .sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap) || a.repair_date.localeCompare(b.repair_date));
}

/** 「같은 날」, 「3일 뒤」, 「2일 전」 */
export const gapLabel = (gap: number) => (gap === 0 ? "같은 날" : gap > 0 ? `${gap}일 뒤` : `${-gap}일 전`);

/** 수리 입력 창 기본값 (RepairInputModal DraftPrefill 모양) */
export function onsiteRepairPrefill(
  v: { id?: string; customer_name: string; phone: string | null; machine: string | null; model: string | null; technician: string | null; detail: string | null; address: string | null } & VisitLink,
  pick: { customerId?: string | null; machineId?: string | null } = {},
) {
  const { model } = splitModelSerial(v.model);
  return {
    sourceLabel: "방문수리",
    visitId: v.id,
    customerId: pick.customerId || undefined,
    machineId: pick.machineId || undefined,
    customerName: v.customer_name,
    customerPhone: v.phone ?? undefined,
    machineType: v.machine ?? undefined,
    model: model || undefined,
    technician: v.technician ?? undefined,
    repairContent: v.detail ?? undefined,
    repairDate: visitWorkDate(v),
    notes: ["방문수리", v.address].filter(Boolean).join(" · "),
  };
}

export type PartsVisit = VisitLink & { id: string; technician: string | null };

const PARTS_STATUS_RANK: Record<string, number> = { 진행중: 0, 대기: 1, 보류: 2, 완료: 3 };

/**
 * 「사진으로 부품 넣기」에서 고를 방문 건: 「기록 필요 없음」으로 정리한 건과 recentDays일보다 오래전에 끝낸 건은 빼고,
 * 내 담당 → 진행중·대기·보류·끝낸 건 → 일한 날이 오늘과 가까운 순.
 */
export function visitsForParts<T extends PartsVisit>(visits: T[], me: string | null | undefined, today: string, recentDays = 30): (T & { mine: boolean })[] {
  const base = Date.parse(today);
  const away = (v: T) => Math.abs(Date.parse(visitWorkDate(v, today)) - base);
  return visits
    .filter((v) => !(v.no_repair_reason ?? "").trim())
    .filter((v) => v.status !== "완료" || base - Date.parse(visitWorkDate(v, today)) <= recentDays * 86_400_000)
    .map((v) => ({ ...v, mine: isMine(v.technician, me) }))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || (PARTS_STATUS_RANK[a.status] ?? 9) - (PARTS_STATUS_RANK[b.status] ?? 9) || away(a) - away(b));
}
