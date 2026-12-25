/**
 * 작업현황판(·방문수리) 임시 수리 → 수리이력: 손님과 기계를 「정확할 때만」 미리 고른다.
 *
 * - 손님: 이름과 전화번호가 둘 다 맞는 고객 한 명. 작업에 전화번호가 없으면 이름이 같은 고객이 딱 한 명일 때만.
 *   번호가 등록돼 있는데 다른 같은 이름 고객은 동명이인일 수 있어 고르지 않는다.
 * - 기계: 고른 손님의 기계 안에서만 — 제조번호 → 모델 → (모델을 모르는) 같은 기종 한 대.
 *   후보가 둘 이상이면 고르지 않는다. 다른 손님의 기계는 절대 자동으로 고르지 않는다.
 * - 모델명이 그냥 「콤바인」「트랙터」인 기계는 모델이 아니라 기종으로만 본다
 *   (작업현황판의 기계 칸 「콤바인」이 그런 기계와 「모델이 같다」고 잘못 이어지던 일을 막는다).
 * 못 고르면 비워 두고 사람이 고르게 하고, 고른 것이 작업과 다르면 boardMismatch로 확인을 받는다.
 */
import { phoneDigits } from "@/lib/onsiteMove";

export type BoardWork = {
  customerName?: string | null;
  phone?: string | null;
  /** 작업현황판 「기계」 칸 (콤바인, 농업용 트랙터…) */
  machineType?: string | null;
  /** 작업현황판 「품목」 칸 (모델: YH7140…) */
  model?: string | null;
  serial?: string | null;
};

/** 비교용 이름: 공백·괄호 덧말을 뗀다 (「고객가(관산)」 → 「고객가」) */
export function nameCore(name: string | null | undefined): string {
  return (name ?? "")
    .replace(/\([^()]*\)|\[[^[\]]*\]/g, "")
    .replace(/[\s,.·]/g, "")
    .trim();
}

export const sameName = (a: string | null | undefined, b: string | null | undefined) => {
  const x = nameCore(a);
  return !!x && x === nameCore(b);
};

/** 기종 말: 「농업용 트랙터」·「농업용트랙터」·「트랙터」 → 트랙터. 「기타」·빈칸은 모름(null) */
export function machineKind(text: string | null | undefined): string | null {
  const t = (text ?? "").replace(/\s/g, "");
  if (!t) return null;
  if (t.includes("트랙터")) return "트랙터";
  for (const k of ["콤바인", "이앙기", "관리기", "방제기", "살포기", "이식기", "드론"]) if (t.includes(k)) return k;
  return null;
}

const GENERIC_MODEL = /^(중고|새)?(농업용)?(트랙터|콤바인|이앙기|관리기|기타|미상|모름)?$/;
/** 모델명 자리에 기종 이름만 적힌 기계 (「콤바인」, 「중고 트랙터」, 빈칸) */
export const isGenericModel = (model: string | null | undefined) => GENERIC_MODEL.test((model ?? "").replace(/\s/g, ""));

const normModel = (s: string | null | undefined) => (s ?? "").replace(/[\s\-_.()]/g, "").toUpperCase();

/** 모델이 맞나: 같거나, 한쪽이 다른 쪽으로 시작하고 그 뒤가 숫자가 아님 (YH7140 = YH7140-X, VP6 ≠ VP60) */
export function modelFits(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normModel(a), y = normModel(b);
  if (x.length < 3 || y.length < 3) return false;
  if (x === y) return true;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return long.startsWith(short) && !/\d/.test(long[short.length]);
}

export type CustomerCand = { id: string; name: string; phone: string | null; phone2?: string | null };

const phonesOf = (c: CustomerCand) => [phoneDigits(c.phone), phoneDigits(c.phone2)].filter((d) => d.length >= 9);

export type CustomerPick<T> = { customer: T; how: "이름·전화번호" | "이름" } | null;

export function pickBoardCustomer<T extends CustomerCand>(work: BoardWork, cands: T[]): CustomerPick<T> {
  const name = nameCore(work.customerName);
  if (!name) return null;
  const named = cands.filter((c) => nameCore(c.name) === name);
  const d = phoneDigits(work.phone);
  if (d.length >= 9) {
    const both = named.filter((c) => phonesOf(c).includes(d));
    if (both.length === 1) return { customer: both[0], how: "이름·전화번호" };
    if (both.length > 1) return null;
    // 같은 이름 고객이 번호 없이 한 명뿐일 때만 이름으로 (번호가 다른 같은 이름 고객이 있으면 동명이인일 수 있다)
    if (named.length === 1 && phonesOf(named[0]).length === 0) return { customer: named[0], how: "이름" };
    return null;
  }
  return named.length === 1 ? { customer: named[0], how: "이름" } : null;
}

/** 자동으로 못 골랐을 때 「이 고객이에요?」로 보여 줄 후보: 이름이 같은 고객, 그다음 번호가 같은 고객 (최대 5) */
export function boardCustomerSuggestions<T extends CustomerCand>(work: BoardWork, cands: T[], max = 5): T[] {
  const name = nameCore(work.customerName);
  const d = phoneDigits(work.phone);
  const score = (c: T) => (name && nameCore(c.name) === name ? 2 : 0) + (d.length >= 9 && phonesOf(c).includes(d) ? 1 : 0);
  return cands
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name, "ko"))
    .slice(0, max)
    .map((x) => x.c);
}

export type MachineCand = { id: string; model_name: string | null; serial_number: string | null; classification?: string | null };

/** 기계의 기종: 분류(classification) → 모델명이 기종 이름뿐이면 그것 */
export const kindOfMachine = (m: MachineCand) =>
  machineKind(m.classification) ?? (isGenericModel(m.model_name) ? machineKind(m.model_name) : null);

export type MachinePick<T> = { machine: T; how: "제조번호" | "모델" | "기종" | "한 대" } | null;

/** 그 손님의 기계(machines) 중 작업에 적힌 기계. 확실하지 않으면 null */
export function pickBoardMachine<T extends MachineCand>(work: BoardWork, machines: T[]): MachinePick<T> {
  const serial = normModel(work.serial);
  if (serial.length >= 4) {
    const hit = machines.filter((m) => normModel(m.serial_number) === serial);
    if (hit.length === 1) return { machine: hit[0], how: "제조번호" };
  }
  const kind = machineKind(work.machineType);
  const model = isGenericModel(work.model) ? "" : normModel(work.model);
  const kindOk = (m: T) => { const k = kindOfMachine(m); return !kind || !k || k === kind; };
  if (model.length >= 3) {
    const hits = machines.filter((m) => !isGenericModel(m.model_name) && modelFits(model, m.model_name) && kindOk(m));
    const exact = hits.filter((m) => normModel(m.model_name) === model);
    if (exact.length === 1) return { machine: exact[0], how: "모델" };
    if (hits.length === 1) return { machine: hits[0], how: "모델" };
    if (hits.length > 1) return null;
  }
  if (kind) {
    const same = machines.filter((m) => kindOfMachine(m) === kind);
    if (same.length !== 1) return null;
    // 모델이 적혀 있으면, 모델을 모르는 기계(「콤바인」으로만 등록)일 때만 기종으로 잇는다
    if (!model || isGenericModel(same[0].model_name)) return { machine: same[0], how: "기종" };
    return null;
  }
  if (!model && machines.length === 1) return { machine: machines[0], how: "한 대" };
  return null;
}

/** 고른 고객·기계가 작업과 다른 점 (사람이 「이대로 저장」을 눌러야 저장된다) */
export function boardMismatch(
  work: BoardWork,
  picked: { customerName?: string | null; machine?: MachineCand | null },
): string[] {
  const out: string[] = [];
  const wn = (work.customerName ?? "").trim();
  if (wn && picked.customerName && !sameName(wn, picked.customerName)) {
    out.push(`손님 이름이 달라요: 「${wn}」 ↔ 고른 고객 「${picked.customerName}」`);
  }
  const m = picked.machine;
  if (m) {
    const wk = machineKind(work.machineType), mk = kindOfMachine(m);
    if (wk && mk && wk !== mk) out.push(`기종이 달라요: 「${(work.machineType ?? "").trim()}」 ↔ 고른 기계 「${m.classification || m.model_name}」`);
    const wm = isGenericModel(work.model) ? "" : (work.model ?? "").trim();
    if (normModel(wm).length >= 3 && !isGenericModel(m.model_name) && !modelFits(wm, m.model_name)) {
      out.push(`모델이 달라요: 「${wm}」 ↔ 고른 기계 「${m.model_name}」`);
    }
  }
  return out;
}

/** 작업현황판 한 칸의 임시 수리 상태 */
export type DraftState =
  | { kind: "none" }
  /** 쓰는 중 */
  | { kind: "open" }
  /** 이미 수리이력으로 올림 (같은 손님) */
  | { kind: "converted"; repairId: string }
  /** repair_id를 남기기 전에 올린 작업 — 삭제로 오인하지 않고 잠근다 */
  | { kind: "legacy" }
  /** 연결됐던 수리이력이 지워짐 (같은 손님) — 다시 열 수 있다 */
  | { kind: "orphaned" }
  /** 같은 칸에 예전 다른 손님 작업이 남아 있음 — 새 작업으로 비우고 쓴다 */
  | { kind: "stale" };

export function draftState(
  draft: { is_finalized: boolean | null; repair_id?: string | null; converted_at?: string | null; customer_name: string | null } | null,
  rowCustomer: string | null | undefined,
): DraftState {
  if (!draft) return { kind: "none" };
  const a = (draft.customer_name ?? "").trim(), b = (rowCustomer ?? "").trim();
  if (a && b && !sameName(a, b)) return { kind: "stale" };
  if (draft.repair_id) return { kind: "converted", repairId: draft.repair_id };
  if (draft.is_finalized) return { kind: draft.converted_at ? "orphaned" : "legacy" };
  return { kind: "open" };
}
