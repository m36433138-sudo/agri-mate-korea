/**
 * 자동차 정기검사 — 화면(src/lib/vehicleInspection.ts)과 매일 아침 알림 함수(vehicle-reminders)가 같이 쓴다.
 *
 * 기준은 검사 유효기간 만료일(자동차등록증·자동차365·TS 사이버검사소에서 확인).
 * 2025-01-01부터 정기검사 기간은 만료일 전 90일 ~ 만료일 뒤 31일이고, 이 기간 안에 받으면
 * 다음 유효기간은 종전 만료일 다음 날부터 센다 → 새 만료일 = 종전 만료일 + 검사 주기.
 * 기간을 넘기면 과태료(최대 60만원)가 붙는다.
 *
 * 알림 단계(alertStage)는 DB 함수 public.vehicle_inspection_stage 와 똑같이 맞춘다 (같은 단계는 한 번만 보냄).
 */

export const WINDOW_BEFORE = 90;
export const WINDOW_AFTER = 31;
/** 이 날수 안으로 들어오면 알림·홈 화면 안내를 시작한다 */
export const ALERT_FROM = 30;

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const daysUntil = (due: string, today: string) => Math.round((ms(due) - ms(today)) / DAY);
export const addDays = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
/** 달 더하기 (말일은 그 달 말일로: 1/31 + 1달 = 2/28) */
export function addMonths(d: string, months: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return first.toISOString().slice(0, 10);
}
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export type InspectionTone = "none" | "later" | "window" | "soon" | "expired" | "late";
export type InspectionStatus = {
  tone: InspectionTone;
  /** 만료일까지 남은 날 (지났으면 음수) */
  days: number | null;
  title: string;
  detail: string;
  windowStart?: string;
  windowEnd?: string;
};

export function inspectionStatus(due: string | null | undefined, today: string): InspectionStatus {
  if (!due) return { tone: "none", days: null, title: "정기검사 만료일 없음", detail: "자동차등록증이나 자동차365에서 검사 유효기간 만료일을 확인해 넣어 주세요" };
  const days = daysUntil(due, today);
  const windowStart = addDays(due, -WINDOW_BEFORE);
  const windowEnd = addDays(due, WINDOW_AFTER);
  const base = { days, windowStart, windowEnd };
  if (days > WINDOW_BEFORE) return { ...base, tone: "later", title: `다음 정기검사 만료 ${due}`, detail: `${windowStart}부터 검사받을 수 있어요` };
  if (days > ALERT_FROM) return { ...base, tone: "window", title: `정기검사 받을 수 있어요 · D-${days}`, detail: `${md(windowStart)} ~ ${md(windowEnd)} 사이에 받아요 (일찍 받아도 다음 만료일은 그대로 늘어나요)` };
  if (days >= 0) return { ...base, tone: "soon", title: days === 0 ? "오늘이 정기검사 만료일" : `정기검사 D-${days}`, detail: `만료일 ${due} · ${md(windowEnd)}까지 받아야 과태료가 없어요` };
  if (days >= -WINDOW_AFTER) {
    const left = WINDOW_AFTER + days;
    return { ...base, tone: "expired", title: `정기검사 만료 ${-days}일 지남`, detail: left === 0 ? "오늘까지 검사받아야 과태료가 없어요" : `${md(windowEnd)}까지 ${left}일 남았어요 · 지나면 과태료` };
  }
  return { ...base, tone: "late", title: `정기검사 기간 ${-days - WINDOW_AFTER}일 지남`, detail: "과태료가 붙고 있어요 (최대 60만원). 바로 검사받고 기록을 남겨 주세요" };
}

/**
 * 알림 단계: D-30·D-7·만료일·마지막 주(만료 뒤 24일)·그 뒤 매주. 같은 (차량, 만료일, 단계)는 한 번만 보낸다.
 * 하루 알림을 놓쳐도 다음 날 지금 단계를 보내므로 빠지지 않는다.
 */
export function alertStage(due: string, today: string): string | null {
  const d = daysUntil(due, today);
  if (d > ALERT_FROM) return null;
  if (d > 7) return "d30";
  if (d > 0) return "d7";
  if (d > -24) return "d0";
  if (d >= -WINDOW_AFTER) return "last";
  return `late${Math.floor((-d - WINDOW_AFTER - 1) / 7)}`;
}

export type InspectionAlertRow = { vehicle_id: string; name: string; plate_number: string | null; due: string; days: number; stage: string };

/** 휴대폰 알림 문구 */
export function inspectionAlertMessage(r: InspectionAlertRow): { title: string; body: string; url: string; tag: string } {
  const car = r.plate_number ? `${r.name}(${r.plate_number})` : r.name;
  const end = md(addDays(r.due, WINDOW_AFTER));
  const url = "/assets?tab=vehicles";
  const tag = `vehicle-inspection-${r.vehicle_id}`;
  if (r.days > 0) return { title: `🚗 ${car} 정기검사 D-${r.days}`, body: `검사 만료일이 ${md(r.due)}예요. ${end}까지 받으면 과태료가 없어요. 받으면 자산관리에서 「정기검사 기록」을 남겨 주세요.`, url, tag };
  if (r.days >= -WINDOW_AFTER) {
    const left = WINDOW_AFTER + r.days;
    return {
      title: r.days === 0 ? `🚗 ${car} 오늘 정기검사 만료` : `⚠️ ${car} 정기검사 만료 ${-r.days}일 지남`,
      body: `${end}까지 ${left}일 남았어요. 이 날이 지나면 과태료가 붙어요.`,
      url, tag,
    };
  }
  return { title: `⚠️ ${car} 정기검사 기간 지남`, body: `검사 기간이 ${-r.days - WINDOW_AFTER}일 지나 과태료가 붙고 있어요 (최대 60만원). 바로 검사받아 주세요.`, url, tag };
}
