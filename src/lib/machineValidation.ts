import { z } from "zod";

export const MACHINE_TYPE_VALUES = ["새기계", "중고기계", "타사기계"] as const;
export const KNOWN_CLASSIFICATIONS = [
  "농업용트랙터",
  "콤바인",
  "이앙기",
  "관리기",
  "약제살포기",
  "묘매트살포기",
  "측조시비기",
  "이식기",
  "승용방제기",
  "콩정선기",
  "BALER",
  "기타",
];

export const machineTypeClassificationSchema = z
  .object({
    machine_type: z.string().trim().min(1, "구분을 선택해주세요."),
    classification: z.string().trim().min(1, "기종을 선택해주세요."),
  })
  .superRefine((val, ctx) => {
    if (!MACHINE_TYPE_VALUES.includes(val.machine_type as any)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["machine_type"],
        message: `구분은 ${MACHINE_TYPE_VALUES.join(" / ")} 중 하나여야 합니다.`,
      });
    }
    if (MACHINE_TYPE_VALUES.includes(val.classification as any)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["classification"],
        message: "기종 자리에 구분값(새기계/중고기계/타사기계)이 들어갈 수 없습니다. 트랙터·콤바인·이앙기 등 기계 종류를 선택하세요.",
      });
    }
  });

export type MachineTypeCheckResult =
  | { ok: true }
  | { ok: false; message: string };

export function validateMachineTypeClassification(input: {
  machine_type: string;
  classification: string;
}): MachineTypeCheckResult {
  const res = machineTypeClassificationSchema.safeParse(input);
  if (res.success) return { ok: true };
  return { ok: false, message: res.error.issues[0]?.message ?? "잘못된 값입니다." };
}

/** 얀마 기계는 제조번호가 있어야 한다 (YCMS·보증). 다른 회사 기계·중고는 모르면 비워도 된다 */
export const isYanmar = (manufacturer: string | null | undefined) => /^(얀마|yanmar)$/i.test((manufacturer ?? "").trim());

/** 제조번호를 모를 때 넣는 자리표시 (제조번호는 겹치면 안 돼서 임의 꼬리를 붙인다) */
export const unknownSerial = () => `미확인-${crypto.randomUUID().slice(0, 8)}`;
export const isUnknownSerial = (s: string | null | undefined) => (s ?? "").startsWith("미확인-");

/** 저장할 제조번호: 적은 값, 없으면 얀마가 아닐 때만 「미확인-…」. 얀마인데 비면 null(저장 못 함) */
export function serialForSave(serial: string | null | undefined, manufacturer: string | null | undefined): string | null {
  const s = (serial ?? "").trim();
  if (s) return s;
  return isYanmar(manufacturer) ? null : unknownSerial();
}

/** 기계 등록에 꼭 있어야 하는 칸: 얀마는 모델명·제조번호·입고일, 다른 회사는 모델명·제조사·기종·입고일·매입가 */
export function machineFormReady(f: { manufacturer: string; model_name: string; serial_number: string; classification: string; entry_date: string; purchase_price: string }, needPrice = false): boolean {
  if (!f.model_name.trim() || !f.entry_date) return false;
  if (isYanmar(f.manufacturer)) return !!f.serial_number.trim() && (!needPrice || !!f.purchase_price);
  return !!f.manufacturer.trim() && !!f.classification && !!f.purchase_price;
}

/**
 * 손님이 쓰는 기계를 고객에 등록할 때 비어 있는 칸. 우리가 산 기계가 아니라서 매입가는 묻기만 하고 막지 않는다
 * (막았더니 직원이 매입가에 1을 적었다). 제조번호는 얀마만 꼭 있어야 한다.
 */
export function customerMachineProblems(f: { manufacturer: string; model_name: string; serial_number: string; entry_date: string }): string[] {
  return [
    !f.model_name.trim() && "모델명을 적어 주세요",
    isYanmar(f.manufacturer) && !f.serial_number.trim() && "얀마 기계는 제조번호를 적어 주세요",
    !f.entry_date && "날짜를 골라 주세요",
  ].filter((x): x is string => !!x);
}

/** 제조사를 바꾸면 구분도 따라간다: 얀마가 아니면 「타사기계」(판매 실적·50시간 대상에서 빠진다), 얀마로 돌아오면 「새기계」 */
export function machineTypeForMaker(manufacturer: string, current: string): string {
  if (!isYanmar(manufacturer)) return "타사기계";
  return current === "타사기계" ? "새기계" : current;
}

/** 기계 키 번호(열쇠·키 봉투에 적힌 번호, 예: A5127): 앞뒤 공백·겹친 공백을 정리하고 영문은 대문자로. 비면 null */
export function keyNumberForSave(v: string | null | undefined): string | null {
  const s = (v ?? "").replace(/\s+/g, " ").trim().toUpperCase().slice(0, 40);
  return s || null;
}
