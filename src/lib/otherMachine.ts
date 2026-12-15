/**
 * 타사기계: 손님이 다른 곳에서 산 기계 (machines.machine_type 「타사기계」, 옛 기록은 「타사구매」).
 * 우리가 판 기계가 아니라서 「판매완료」 대신 눈에 띄는 「타사기계」로 보여 준다
 * (고객에게 연결돼 있어 status는 판매완료지만, 그건 「고객 기계」라는 뜻일 뿐이다).
 * 바쁜 철에는 타사기계 수리가 어려워 접수할 때 바로 알아봐야 하므로,
 * 작업현황판 줄도 등록된 타사기계와 손님·기계가 맞으면 표시한다 (boardOtherMachine).
 */
import { modelFits, nameCore } from "@/lib/boardRepairMatch";
import { phoneDigits } from "@/lib/onsiteMove";

export const OTHER_MACHINE_TYPES = ["타사기계", "타사구매"] as const;

export const isOtherMachine = (machineType: string | null | undefined) =>
  machineType === "타사기계" || machineType === "타사구매";

/** 상태 칸에 보일 말: 타사기계는 판매 상태 대신 「타사기계」 */
export const machineStateLabel = (machineType: string | null | undefined, status: string | null | undefined) =>
  isOtherMachine(machineType) ? "타사기계" : (status ?? "");

export type OtherMachine = {
  id: string;
  model_name: string | null;
  serial_number: string | null;
  manufacturer?: string | null;
  customer_id: string | null;
  customers?: { name: string | null; phone?: string | null; phone2?: string | null } | null;
};

export type BoardMachineText = {
  /** 작업 편집 창에서 고객을 골랐으면 그 고객의 기계 안에서만 본다 (이름·전화는 안 본다) */
  customerId?: string | null;
  customerName?: string | null;
  phone?: string | null;
  model?: string | null;
  serial?: string | null;
};

const norm = (s: string | null | undefined) => (s ?? "").replace(/[\s\-_.()/]/g, "").toUpperCase();
const isUnknownSerial = (s: string | null | undefined) => !s || s.startsWith("미확인-");

/**
 * 작업현황판 줄(손님 이름·전화·품목·제조번호)이 등록된 타사기계인가.
 * - 제조번호가 같으면 (4자 이상, 「미확인-」 제외) 그 기계.
 * - 아니면 손님 이름이 같고(괄호 덧말·공백 무시) 모델이 맞는 기계. 양쪽에 전화번호가 있는데 다르면 동명이인이라 보지 않는다.
 * - 고객을 골랐으면(customerId) 그 고객의 기계 중 모델이 맞는 기계.
 * 여러 대가 맞아도 모두 타사기계이므로 첫 기계를 돌려준다.
 */
export function boardOtherMachine<T extends OtherMachine>(work: BoardMachineText, machines: T[]): T | null {
  if (work.customerId) machines = machines.filter((m) => m.customer_id === work.customerId);
  const serial = norm(work.serial);
  if (serial.length >= 4) {
    const hit = machines.find((m) => !isUnknownSerial(m.serial_number) && norm(m.serial_number) === serial);
    if (hit) return hit;
  }
  if (!work.model) return null;
  if (work.customerId) return machines.find((m) => modelFits(work.model, m.model_name)) ?? null;
  const name = nameCore(work.customerName);
  if (!name) return null;
  const d = phoneDigits(work.phone);
  return machines.find((m) => {
    const c = m.customers;
    if (!c || nameCore(c.name) !== name) return false;
    const phones = [phoneDigits(c.phone), phoneDigits(c.phone2)].filter((p) => p.length >= 9);
    if (d.length >= 9 && phones.length > 0 && !phones.includes(d)) return false;
    return modelFits(work.model, m.model_name);
  }) ?? null;
}
