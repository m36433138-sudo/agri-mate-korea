import { isKrHoliday } from "@/lib/krHolidays";

// 앱의 출근·퇴근 버튼은 없앴다 (2026-12): 출퇴근은 지문 도장(fingerprint_days)과 직원이 시트에 직접 적은 시각으로만 본다.
// 옛 기록(attendance_records, attendance_breaks, overtime_settlements)은 관리자가 읽기만 한다 (components/overtime/OldClockRecords).
// 이 파일에는 다른 곳이 함께 쓰는 휴일 판단만 남긴다. 법정 공휴일은 src/lib/krHolidays.ts 한 목록 (DB kr_is_holiday 와 같은 날짜, migration 0106).

/** 공휴일(대체공휴일 포함)만 — 주말은 따로 본다 */
export function isPublicHoliday(dateStr: string): boolean {
  return isKrHoliday(dateStr);
}

export function isHolidayOrWeekend(dateStr: string): boolean {
  if (isKrHoliday(dateStr)) return true;
  const d = new Date(dateStr + "T00:00:00");
  const day = d.getDay();
  return day === 0 || day === 6;
}
