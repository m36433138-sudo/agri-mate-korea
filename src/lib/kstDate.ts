/**
 * 한국 날짜 (UTC+9). 「오늘」 기본값은 꼭 이걸로 만든다.
 * new Date().toISOString().slice(0, 10)은 UTC 날짜라 한국 오전 9시 전에는 어제가 된다.
 */
const KST_MS = 9 * 3600_000;

/** 지금(또는 주어진 시각)의 한국 날짜 YYYY-MM-DD */
export const todayKst = (now: number | Date = Date.now()) => new Date((typeof now === "number" ? now : now.getTime()) + KST_MS).toISOString().slice(0, 10);

/** 한국 날짜에서 n일 뒤(음수면 앞) YYYY-MM-DD */
export const addDaysKst = (n: number, now: number | Date = Date.now()) => todayKst((typeof now === "number" ? now : now.getTime()) + n * 86_400_000);
