/**
 * 지문 출퇴근기(장흥·강진)에서 내려받은 엑셀(「근태기록」 시트)로 근무시간·연장시간을 계산한다.
 *
 * 규칙 (회사 기준):
 * - 하루에 도장을 여러 번 찍어도 첫 도장 = 출근, 마지막 도장 = 퇴근 (기계 자체 집계는 쓰지 않는다).
 * - 도장이 없으면 출근 08:30·퇴근 17:30으로 본다 (평일에 도장이 하나도 없으면 하루 8시간).
 *   도장이 하나뿐이면 정오 전은 출근, 정오 뒤는 퇴근으로 보고 나머지는 기본 시각.
 *   관리자가 그날 출근·퇴근을 직접 고쳐 두면(fingerprint_fixes) 도장 대신 그 시각을 쓴다.
 * - 평일 인정 시간: 출근(08:30 전에 와도 친다, 설정으로 끌 수 있다)~17:30, 점심 12:00~13:00 빼고 + 저녁은 18:00 뒤만 (17:30~18:00은 안 친다).
 * - 주말·공휴일에 나온 날은 첫 도장~마지막 도장 실제 시간(점심 1시간 빼고)을 친다.
 * - 평일 공휴일은 쉬어도 8시간으로 쳐준다 (그날 일하면 일한 시간을 더한다).
 * - 월~일 한 주에 40시간을 넘긴 시간이 연장(추가 수당)이다.
 * - 달은 마지막 일요일에서 끊는다: 한 주는 일요일이 든 달로 친다 (매달 마지막 일요일 뒤 날은 다음 달로 넘어간다).
 */
import { isPublicHoliday } from "@/hooks/useAttendance";

export type FpRules = {
  start: string; end: string; eveningFrom: string; lunchFrom: string; lunchTo: string;
  /** 한 주 기준 (분) */ weeklyLimit: number;
  /** 08:30 전에 온 시간도 칠지 */ countEarly: boolean;
  /** 평일 공휴일에 쳐주는 시간 (분) */ holidayCredit: number;
  /** 도장이 하나뿐일 때 출근·퇴근을 가르는 시각 */ noon: string;
};

export const DEFAULT_FP_RULES: FpRules = {
  start: "08:30", end: "17:30", eveningFrom: "18:00", lunchFrom: "12:00", lunchTo: "13:00",
  weeklyLimit: 40 * 60, countEarly: true, holidayCredit: 8 * 60, noon: "12:00",
};

/** 관리자가 직접 고친 그날 출근·퇴근 */
export type FpFix = { in_at: string; out_at: string; note?: string | null };

export type FpPerson = { no: string; name: string; days: Map<string, string[]> };
export type FpSheet = { from: string; to: string; people: FpPerson[] };

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const validDate = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
export const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
export const hm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
/** 분 → "41시간 30분" */
export const hoursText = (min: number) => {
  const h = Math.floor(Math.abs(min) / 60), m = Math.abs(min) % 60;
  return `${min < 0 ? "-" : ""}${h}시간${m ? ` ${m}분` : ""}`;
};

/** 칸 글자 "07:09\n18:08\n" → ["07:09","18:08"] (시각 순, 같은 시각은 하나) */
export function parseStamps(cell: unknown): string[] {
  const found = String(cell ?? "").match(/\b([01]?\d|2[0-3]):[0-5]\d\b/g) ?? [];
  return [...new Set(found.map((t) => (t.length === 4 ? `0${t}` : t)))].sort();
}

/**
 * 「근태기록」 시트 (sheet_to_json header:1) 읽기.
 * 맨 위 「출근 일자 … 2026/10/28 ~ 11/27」에서 시작 연·월을 얻고, 사람마다 [날짜 줄 → 사원번호·성명 줄 → 도장 줄] 순서다.
 * 날짜 줄은 일(28,29,30,31,1,2…)만 있어서 숫자가 줄면 다음 달로 넘긴다. 없는 날(11/31)은 버린다.
 */
export function parseFingerprintSheet(rows: unknown[][]): FpSheet {
  const text = rows.slice(0, 6).flat().map((c) => String(c ?? "")).join(" ");
  const pm = text.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})\s*~\s*(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})/);
  if (!pm) throw new Error("「근태기록」 시트에서 출근 일자(예: 2026/11/01 ~ 11/30)를 찾지 못했어요");
  const y0 = Number(pm[1]), m0 = Number(pm[2]), d0 = Number(pm[3]);
  const people: FpPerson[] = [];
  let lastIso = "", firstIso = "";
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] ?? [];
    if (String(r[0] ?? "").trim() !== "사원번호") continue;
    const nameAt = r.findIndex((c) => String(c ?? "").trim() === "성명");
    const name = nameAt >= 0 ? (r.slice(nameAt + 1).map((c) => String(c ?? "").trim()).find(Boolean) ?? "") : "";
    const no = r.slice(1).map((c) => String(c ?? "").trim()).find(Boolean) ?? "";
    const dayRow = rows[i - 1] ?? [];
    const stampRow = rows[i + 1] ?? [];
    const days = new Map<string, string[]>();
    let y = y0, m = m0, prev = 0;
    for (let c = 0; c < dayRow.length; c++) {
      const d = Number(String(dayRow[c] ?? "").trim());
      if (!Number.isInteger(d) || d < 1 || d > 31) continue;
      if (prev && d < prev) { m += 1; if (m > 12) { m = 1; y += 1; } }
      prev = d;
      if (!validDate(y, m, d)) continue;
      const iso = isoOf(y, m, d);
      if (!firstIso || iso < firstIso) firstIso = iso;
      if (iso > lastIso) lastIso = iso;
      // 도장 줄이 다음 사람의 날짜 줄이면 (도장이 하나도 없는 사람) 비워 둔다
      const st = String(stampRow[0] ?? "").trim() === "사원번호" || /^\d{1,2}$/.test(String(stampRow[0] ?? "").trim()) ? [] : parseStamps(stampRow[c]);
      days.set(iso, st);
    }
    if (name) people.push({ no, name, days });
  }
  if (!people.length) throw new Error("「근태기록」 시트에 사람이 없어요");
  return { from: firstIso || isoOf(y0, m0, d0), to: lastIso || isoOf(y0, m0, d0), people };
}

export type DayKind = "work" | "weekend" | "holiday";
export type FpDay = {
  date: string; kind: DayKind; stamps: string[];
  /** 인정한 출근·퇴근 (null = 그날 근무 없음) */ inAt: string | null; outAt: string | null;
  /** 기본 시각을 쓴 쪽 */ defaulted: ("in" | "out")[];
  regular: number; evening: number; early: number; credit: number; total: number;
  /** 자료 기간 밖 (기본 8시간으로 봄) */ noData?: boolean;
  /** 마지막으로 올린 기록 뒤의 날 (아직 모름 — 계산에 안 넣음) */ later?: boolean;
  /** 관리자가 출근·퇴근을 직접 고친 날 */ fixed?: FpFix;
  note: string | null;
};

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const DOW = ["일", "월", "화", "수", "목", "금", "토"];

export function dayKind(iso: string): DayKind {
  const w = dow(iso);
  if (w === 0 || w === 6) return "weekend";
  return isPublicHoliday(iso) ? "holiday" : "work";
}

/** 하루 계산 (fix: 관리자가 고친 출근·퇴근이 있으면 도장 대신 쓴다) */
export function computeDay(date: string, stamps: string[] | undefined, rules: FpRules = DEFAULT_FP_RULES, fix?: FpFix): FpDay {
  const kind = dayKind(date);
  const S = toMin(rules.start), E = toMin(rules.end), EV = toMin(rules.eveningFrom), L0 = toMin(rules.lunchFrom), L1 = toMin(rules.lunchTo);
  const credit = kind === "holiday" ? rules.holidayCredit : 0;
  const base = { date, kind, stamps: stamps ?? [], early: 0, credit };
  let inM: number | null = null, outM: number | null = null;
  const defaulted: ("in" | "out")[] = [];
  let note: string | null = null;
  if (fix) {
    inM = toMin(fix.in_at); outM = toMin(fix.out_at);
    note = fix.note ? `직접 고침 · ${fix.note}` : "직접 고침";
  } else if (stamps === undefined) {
    // 파일에 없는 날: 평일이면 보통 하루(8시간)로 본다
    const regular = kind === "work" ? overlap(S, E, S, E) - overlap(S, E, L0, L1) : 0;
    return { ...base, inAt: kind === "work" ? rules.start : null, outAt: kind === "work" ? rules.end : null, defaulted: kind === "work" ? ["in", "out"] : [], regular, evening: 0, total: regular + credit, noData: true, note: "자료 없음" };
  } else {
    const t = stamps.map(toMin).sort((a, b) => a - b);
    // 10분 안에 몰린 도장은 한 번으로 본다
    const single = t.length === 1 || (t.length > 1 && t[t.length - 1] - t[0] < 10);
    if (t.length && !single) { inM = t[0]; outM = t[t.length - 1]; }
    else if (t.length) {
      if (t[0] < toMin(rules.noon)) { inM = t[0]; outM = E; defaulted.push("out"); note = "퇴근 도장 없음"; }
      else { inM = S; outM = t[0]; defaulted.push("in"); note = "출근 도장 없음"; }
    }
    if (!t.length) {
      if (kind !== "work") return { ...base, inAt: null, outAt: null, defaulted: [], regular: 0, evening: 0, total: credit, note: kind === "holiday" ? "공휴일" : null };
      inM = S; outM = E; defaulted.push("in", "out"); note = "도장 없음";
    }
    if (kind !== "work" && defaulted.length) {
      // 주말·공휴일에 도장이 하나뿐이면 몇 시간 일했는지 알 수 없어 빼 둔다 (「고치기」로 적으면 들어간다)
      return { ...base, inAt: inM != null ? hm(inM) : null, outAt: outM != null ? hm(outM) : null, defaulted, regular: 0, evening: 0, total: credit, note: "쉬는 날 도장 하나 — 시간 확인 필요" };
    }
  }
  const a = inM!, b = Math.max(inM!, outM!);
  const lunch = overlap(a, b, L0, L1);
  const evening = overlap(a, b, EV, 24 * 60);
  const fixed = fix ? { fixed: fix } : {};
  if (kind !== "work") {
    // 주말·공휴일: 나온 시간 전부 (점심만 뺀다)
    const worked = b - a - lunch;
    return { ...base, ...fixed, inAt: hm(a), outAt: hm(b), defaulted, regular: worked - evening, evening, total: worked + credit, note: note ?? (kind === "holiday" ? "공휴일 근무" : "주말 근무") };
  }
  const regular = overlap(a, b, S, E) - overlap(a, b, Math.max(L0, S), Math.min(L1, E));
  const early = rules.countEarly ? overlap(a, b, 0, S) : 0;
  return { ...base, ...fixed, inAt: hm(a), outAt: hm(b), defaulted, regular, evening, early, total: regular + evening + early + credit, note };
}

export type FpWeek = {
  monday: string; sunday: string; days: FpDay[]; total: number; evening: number; overtime: number; noDataDays: number;
  /** 이 주에 아직 기록을 안 올린 날 수 (주 중간까지만 올렸을 때) */ laterDays: number;
};

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const mondayOf = (iso: string) => addDays(iso, -((dow(iso) + 6) % 7));

/** 한 사람의 도장(날짜 → 도장들)으로 from~to 가 걸친 주(월~일)를 모두 계산.
 *  until(마지막으로 올린 기록 날짜)이 있으면 그 뒤 날은 계산에 넣지 않고, 그 뒤에 시작하는 주는 뺀다.
 *  fixes(날짜 → 고친 출근·퇴근)가 있는 날은 도장 대신 그 시각으로 계산한다. */
export function computeWeeks(
  days: Map<string, string[]>, from: string, to: string, rules: FpRules = DEFAULT_FP_RULES,
  known?: { from: string; to: string }, until?: string, fixes?: Map<string, FpFix>,
): FpWeek[] {
  const out: FpWeek[] = [];
  for (let mon = mondayOf(from); mon <= to; mon = addDays(mon, 7)) {
    if (until && mon > until) break;
    const list: FpDay[] = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(mon, i);
      const fix = fixes?.get(d);
      if (until && d > until && !fix) {
        list.push({ date: d, kind: dayKind(d), stamps: [], inAt: null, outAt: null, defaulted: [], regular: 0, evening: 0, early: 0, credit: 0, total: 0, later: true, note: "아직 안 올림" });
        continue;
      }
      const inFile = days.has(d) || (known ? d >= known.from && d <= known.to : false);
      list.push(computeDay(d, inFile ? (days.get(d) ?? []) : undefined, rules, fix));
    }
    const total = list.reduce((s, d) => s + d.total, 0);
    out.push({
      monday: mon, sunday: addDays(mon, 6), days: list, total,
      evening: list.reduce((s, d) => s + d.evening, 0),
      overtime: Math.max(0, total - rules.weeklyLimit),
      noDataDays: list.filter((d) => d.noData && d.kind === "work").length,
      laterDays: list.filter((d) => d.later).length,
    });
  }
  return out;
}

/** 이 주가 어느 달 연장으로 들어가는지: 일요일이 든 달 (매달 마지막 일요일에서 끊고, 걸친 주는 다음 달로 넘긴다) */
export const weekMonth = (w: Pick<FpWeek, "monday">) => addDays(w.monday, 6).slice(0, 7);

/** 그 달 계산 기간: 지난달 마지막 일요일 다음 월요일 ~ 이 달 마지막 일요일 */
export function monthPeriod(ym: string): { from: string; to: string } {
  const [y, m] = ym.split("-").map(Number);
  const lastSunday = (yy: number, mm: number) => {
    const end = new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10); // 그 달 말일
    return addDays(end, -dow(end));
  };
  return { from: addDays(lastSunday(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1), 1), to: lastSunday(y, m) };
}

/** "2026-10-26" → "2026.10.26" (초과근무 현황 기간 글자와 같은 모양) */
export const dotDate = (iso: string) => iso.replace(/-/g, ".");

/** 여러 파일(장흥·강진, 달별)을 사람 이름으로 합친다 — 같은 날 도장은 모두 모은다 */
export function mergeSheets(sheets: FpSheet[]): { from: string; to: string; people: Map<string, Map<string, string[]>>; ranges: Map<string, { from: string; to: string }[]> } {
  const people = new Map<string, Map<string, string[]>>();
  const ranges = new Map<string, { from: string; to: string }[]>();
  let from = "", to = "";
  for (const sh of sheets) {
    if (!from || sh.from < from) from = sh.from;
    if (sh.to > to) to = sh.to;
    for (const p of sh.people) {
      const m = people.get(p.name) ?? new Map<string, string[]>();
      for (const [d, st] of p.days) m.set(d, [...new Set([...(m.get(d) ?? []), ...st])].sort());
      people.set(p.name, m);
      ranges.set(p.name, [...(ranges.get(p.name) ?? []), { from: sh.from, to: sh.to }]);
    }
  }
  return { from, to, people, ranges };
}

/** 한 사람이 도장을 한 번이라도 찍었는지 (기계에 이름만 있고 안 쓰는 사람은 화면에서 접는다) */
export const hasAnyStamp = (days: Map<string, string[]>) => [...days.values()].some((s) => s.length > 0);
