/**
 * 자동차 정기검사: 계산·알림 문구는 매일 아침 알림 함수와 같은 파일
 * (supabase/functions/_shared/vehicleInspection.ts)을 쓴다.
 */
export * from "../../supabase/functions/_shared/vehicleInspection";
import { WINDOW_AFTER, WINDOW_BEFORE, addDays, addMonths, inspectionStatus, type InspectionTone } from "../../supabase/functions/_shared/vehicleInspection";

/** 정비 기록에서 정기검사를 뜻하는 유형 (DB 트리거가 이 값을 보고 차량 만료일을 바꾼다) */
export const INSPECTION_TYPE = "정기검사";

/** 차종별로 흔한 주기 (정확한 건 자동차등록증·검사 결과표의 다음 만료일) */
export const CYCLE_CHOICES: { months: number; label: string; hint: string }[] = [
  { months: 12, label: "1년", hint: "사업용 화물·승합, 오래된 비사업용 화물 등" },
  { months: 24, label: "2년", hint: "비사업용 승용, 4년 이하 비사업용 소형 화물 등" },
];

/** 이 기기 날짜로 오늘 (YYYY-MM-DD) */
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** 검사 기간(만료일 전 90일 ~ 뒤 31일) 안에 받았는지 */
export function inInspectionWindow(prevDue: string | null | undefined, inspectedOn: string): boolean {
  return !!prevDue && inspectedOn >= addDays(prevDue, -WINDOW_BEFORE) && inspectedOn <= addDays(prevDue, WINDOW_AFTER);
}

/** 새 유효기간을 세는 기준일: 기간 안에 받았으면 종전 만료일, 아니면 검사일 */
export function nextDueBase(prevDue: string | null | undefined, inspectedOn: string): string {
  return inInspectionWindow(prevDue, inspectedOn) ? prevDue! : inspectedOn;
}

/**
 * 검사받은 뒤 새 만료일 추천: 검사 기간 안에 받았으면 종전 만료일 + 주기,
 * 기간 밖이거나 만료일을 모르면 검사일 + 주기. 검사 결과표에 적힌 날짜가 다르면 그걸 넣는다.
 */
export function suggestNextDue(prevDue: string | null | undefined, inspectedOn: string, cycleMonths: number | null | undefined): string {
  const months = cycleMonths && cycleMonths > 0 ? cycleMonths : 12;
  return addMonths(nextDueBase(prevDue, inspectedOn), months);
}

/** 알림·홈 화면 안내를 띄우는 상태 (만료 30일 전부터) */
export const ATTENTION_TONES: InspectionTone[] = ["soon", "expired", "late"];
export const needsAttention = (tone: InspectionTone) => ATTENTION_TONES.includes(tone);

/** 상태 칸 색 (밝은·어두운 화면 둘 다) */
export const INSPECTION_TONE_STYLE: Record<InspectionTone, string> = {
  none: "bg-muted/50 text-muted-foreground border-border/60",
  later: "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/25",
  window: "bg-sky-500/10 text-sky-800 dark:text-sky-300 border-sky-500/30",
  soon: "bg-amber-500/15 text-amber-900 dark:text-amber-200 border-amber-500/40",
  expired: "bg-orange-500/15 text-orange-900 dark:text-orange-200 border-orange-500/50",
  late: "bg-red-500/15 text-red-800 dark:text-red-200 border-red-500/50",
};

/** 보낸 알림 단계 이름 */
export function stageLabel(stage: string): string {
  if (stage === "d30") return "D-30";
  if (stage === "d7") return "D-7";
  if (stage === "d0") return "만료일";
  if (stage === "last") return "마지막 주";
  return "기간 지남";
}

export const vehicleLabel = (v: { name: string; plate_number?: string | null }) =>
  v.plate_number ? `${v.name}(${v.plate_number})` : v.name;

// ── 차량 목록: 검사했는지 한눈에 ─────────────────────────────
export type VehicleFilter = "all" | "todo" | "done";
export type VehicleCheck = {
  /** 지금 검사받을 차 (만료 90일 전부터, 만료일을 모르는 차도) */
  todo: boolean;
  /** 마지막으로 검사받은 날 */
  doneOn: string | null;
  doneThisYear: boolean;
  pill: string;
  line: string;
};
const dot = (d: string) => d.replace(/-/g, ".");

/** inspections = 그 차의 정기검사 기록 날짜들 */
export function checkVehicle(v: { status: string; inspection_due: string | null }, inspections: string[], today: string): VehicleCheck {
  const doneOn = inspections.length ? inspections.reduce((a, b) => (a > b ? a : b)) : null;
  const doneThisYear = !!doneOn && doneOn.slice(0, 4) === today.slice(0, 4);
  if (v.status !== "사용중") return { todo: false, doneOn, doneThisYear, pill: v.status, line: "검사 알림을 보내지 않아요" };
  const s = inspectionStatus(v.inspection_due, today);
  if (!v.inspection_due || s.days === null) return { todo: true, doneOn, doneThisYear, pill: "날짜 없음", line: "검사 만료일을 넣어 주세요" };
  const pill = s.days < 0 ? `${-s.days}일 지남` : s.days === 0 ? "오늘까지" : `D-${s.days}`;
  return { todo: s.tone !== "later", doneOn, doneThisYear, pill, line: `${dot(v.inspection_due)}까지` };
}
export const matchesVehicleFilter = (c: VehicleCheck, f: VehicleFilter) => f === "all" || (f === "todo" ? c.todo : c.doneThisYear);

/** 만료일이 빠른 차부터, 만료일 모르는 차, 매각·폐차한 차 순 */
export function sortVehicles<T extends { status: string; inspection_due: string | null }>(list: T[]): T[] {
  const rank = (v: T) => (v.status !== "사용중" ? 2 : v.inspection_due ? 0 : 1);
  return [...list].sort((a, b) => rank(a) - rank(b) || (a.inspection_due ?? "").localeCompare(b.inspection_due ?? ""));
}
