/**
 * 「기계 입, 출고 현황」 시트의 사람별 탭(날짜 · 출근 시간 · 퇴근 시간 · 오전 초과 · 오후 초과 · 일일 합계 …)을 읽어
 * 지문 출퇴근기 도장과 다른 날만 골라낸다.
 *
 * 시트 모양 (직원이 손으로 적어서 들쭉날쭉하다):
 * - 날짜: "2025-10-31", "25-11-14", "10-2", "04-18", "10/31", "9/5" … 연도는 자주 빠지고 줄 순서가 섞이기도 한다.
 *   연도가 없는 줄은 위아래 줄에서 이어받는다 (달이 6달 넘게 줄면 다음 해, 9달 넘게 늘면 늦게 적은 전 해 줄).
 * - 시각: "6:20", "07:12", "오전 8:00:00", "18:00:00". 퇴근 "0:00"처럼 출근보다 이르면 다음 날(자정 넘김)로 본다.
 * - G~I 칸: 정산할 때 그 기간 마지막 줄에 합계("242:15:00", "160.6")를 적는다 → 그 줄까지 정산 끝.
 *   글자("대체휴일근무")는 메모. H 칸이 「1월」「합계」 같은 월별 표 머리면 그 줄의 H·I는 월별 표라서 보지 않는다.
 *
 * 시트 계산 규칙 (초과 차이를 보여 줄 때만 쓴다):
 * - 평일: 오전 초과 = 08:30 전에 온 시간 (17:00 넘어 퇴근한 날만), 오후 초과 = 18:00 뒤 시간.
 * - 주말·공휴일: 출근~퇴근 전부.
 */
import { dayKind, toMin, hm, type FpFix } from "@/lib/fingerprintAttendance";

export type SheetDay = {
  date: string;
  /** 시트의 줄 번호 (1부터, 머리줄 포함) */ row: number;
  inAt: string | null; outAt: string | null;
  note: string | null;
};
export type SheetCutoff = { row: number; date: string; text: string };
export type SheetTab = {
  days: SheetDay[];
  cutoffs: SheetCutoff[];
  /** 마지막 정산 줄 (이 줄과 그 위는 정산 끝) */ settledRow: number | null;
};

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const validYmd = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** 시트 날짜 글자 → {연(없으면 null), 월, 일} */
export function parseSheetDate(text: unknown): { y: number | null; m: number; d: number } | null {
  const s = String(text ?? "").trim().replace(/\s+/g, "").replace(/\.$/, "");
  if (!s) return null;
  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (m) { const [y, mo, d] = [+m[1], +m[2], +m[3]]; return validYmd(y, mo, d) ? { y, m: mo, d } : null; }
  m = s.match(/^(\d{2})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (m) { const [y, mo, d] = [2000 + +m[1], +m[2], +m[3]]; return validYmd(y, mo, d) ? { y, m: mo, d } : null; }
  m = s.match(/^(\d{1,2})[-./](\d{1,2})$/) ?? s.match(/^(\d{1,2})월(\d{1,2})일?$/);
  if (m) { const [mo, d] = [+m[1], +m[2]]; return validYmd(2024, mo, d) ? { y: null, m: mo, d } : null; } // 2024: 2/29도 받는다
  return null;
}

/** 시트 시각 글자 → 분 ("오후 6:30:00" → 1110). 못 읽으면 null */
export function parseSheetTime(text: unknown): number | null {
  const s = String(text ?? "").trim();
  const m = s.match(/^(오전|오후|AM|PM|am|pm)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|am|pm)?$/);
  if (!m) return null;
  let h = +m[2];
  const min = +m[3];
  const ap = (m[1] ?? m[4] ?? "").toLowerCase();
  if (min > 59 || h > 24 || (h === 24 && min > 0)) return null;
  if ((ap === "오후" || ap === "pm") && h < 12) h += 12;
  if ((ap === "오전" || ap === "am") && h === 12) h = 0;
  return h * 60 + min;
}

/** "242:15:00" · "160.6" · "34.5" 같은 정산 합계 */
const CUTOFF = /^(\d+(\.\d+)?|\d+:\d{2}(:\d{2})?)$/;
/** H 칸이 월별 표 머리 (「1월」「합계」「2025년 총합계」「월」) */
const SUMMARY_HEAD = /(^|\d)월$|합계|년/;

/** 연도가 없는 줄에 연도를 채운다 (today: 연도를 하나도 못 찾을 때 마지막 줄을 오늘 이전으로 맞춘다) */
function fillYears(items: { y: number | null; m: number; d: number }[], today: string): number[] {
  const n = items.length;
  const years: number[] = new Array(n).fill(0);
  if (!n) return years;
  let first = items.findIndex((i) => i.y != null);
  let start: number;
  if (first < 0) {
    first = n - 1;
    const last = items[first];
    const ty = +today.slice(0, 4);
    start = isoOf(ty, last.m, last.d) <= today ? ty : ty - 1;
  } else start = items[first].y!;
  let cur = start, prevM = items[first].m;
  for (let i = first; i < n; i++) {
    const it = items[i];
    if (it.y != null) cur = it.y;
    else if (prevM - it.m > 6) cur++;
    else if (it.m - prevM > 9) cur--; // 1월 다음에 늦게 적은 12월 줄
    years[i] = cur; prevM = it.m;
  }
  cur = start; let nextM = items[first].m;
  for (let i = first - 1; i >= 0; i--) {
    const it = items[i];
    if (it.m - nextM > 6) cur--;
    else if (nextM - it.m > 9) cur++;
    years[i] = cur; nextM = it.m;
  }
  return years;
}

/** 사람 탭 (google-sheets 읽기 values, A:R) → 날짜별 출근·퇴근 + 정산 줄 */
export function parseSheetTab(values: unknown[][], today: string): SheetTab {
  type Raw = { row: number; ymd: { y: number | null; m: number; d: number }; inM: number | null; outM: number | null; note: string | null; cutoff: string | null };
  const raws: Raw[] = [];
  values.forEach((cells, i) => {
    const c = (k: number) => String(cells?.[k] ?? "").trim();
    const ymd = parseSheetDate(c(0));
    if (!ymd) return;
    const inM = parseSheetTime(c(1)), outM = parseSheetTime(c(2));
    const summary = SUMMARY_HEAD.test(c(7));
    let cutoff: string | null = null;
    const notes: string[] = [];
    for (const k of summary ? [6] : [6, 7, 8]) {
      const v = c(k);
      if (!v) continue;
      if (CUTOFF.test(v)) cutoff = v;
      else notes.push(v);
    }
    if (inM == null && outM == null && !cutoff) return;
    raws.push({ row: i + 1, ymd, inM, outM, note: notes.length ? notes.join(" · ") : null, cutoff });
  });
  const years = fillYears(raws.map((r) => r.ymd), today);
  const days: SheetDay[] = [];
  const cutoffs: SheetCutoff[] = [];
  raws.forEach((r, i) => {
    const y = years[i];
    if (!validYmd(y, r.ymd.m, r.ymd.d)) return;
    const date = isoOf(y, r.ymd.m, r.ymd.d);
    if (r.cutoff) cutoffs.push({ row: r.row, date, text: r.cutoff });
    if (r.inM == null && r.outM == null) return;
    days.push({ date, row: r.row, inAt: r.inM == null ? null : hm(r.inM), outAt: r.outM == null ? null : hm(r.outM), note: r.note });
  });
  return { days, cutoffs, settledRow: cutoffs.length ? Math.max(...cutoffs.map((c) => c.row)) : null };
}

/** 지문 쪽 그날 출근·퇴근: 10분 안 도장은 한 번, 하나뿐이면 정오 전 = 출근만 / 뒤 = 퇴근만. 고친 시각이 있으면 그것 */
export type FpSide = { inAt: string | null; outAt: string | null; stamps: string[]; fixed: boolean };
export function fpSide(stamps: string[] | undefined, fix?: FpFix, noon = "12:00"): FpSide {
  const list = stamps ?? [];
  if (fix) return { inAt: fix.in_at, outAt: fix.out_at, stamps: list, fixed: true };
  const t = list.map(toMin).sort((a, b) => a - b);
  if (!t.length) return { inAt: null, outAt: null, stamps: list, fixed: false };
  if (t[t.length - 1] - t[0] < 10) {
    return t[0] < toMin(noon)
      ? { inAt: hm(t[0]), outAt: null, stamps: list, fixed: false }
      : { inAt: null, outAt: hm(t[0]), stamps: list, fixed: false };
  }
  return { inAt: hm(t[0]), outAt: hm(t[t.length - 1]), stamps: list, fixed: false };
}

/** 퇴근이 출근보다 이르면 자정을 넘긴 것 */
const outMin = (inM: number, outM: number) => (outM < inM ? outM + 24 * 60 : outM);

/** 시트 규칙으로 그날 초과 (분). 출근·퇴근 중 하나라도 없으면 null */
export function sheetRuleOvertime(date: string, inAt: string | null, outAt: string | null): number | null {
  if (!inAt || !outAt) return null;
  const a = toMin(inAt), b = outMin(a, toMin(outAt));
  if (dayKind(date) !== "work") return b - a;
  const early = b > toMin("17:00") ? Math.max(0, toMin("08:30") - a) : 0;
  return early + Math.max(0, b - toMin("18:00"));
}

export type CompareKind = "diff" | "oneStamp" | "noStamp" | "noSheet" | "same";
export type Side = "in" | "out";
export type CompareRow = {
  date: string; kind: CompareKind;
  sheet: SheetDay | null;
  /** 같은 날 시트에 여러 줄이면 그 줄 번호들 (마지막 줄로 비교) */ dupRows: number[];
  fp: FpSide;
  /** 지문 − 시트 (분, + = 지문이 늦음) */ dIn: number | null; dOut: number | null;
  /** 시트엔 적었는데 도장이 없는 쪽 / 도장은 있는데 시트에 안 적은 쪽 */
  missing: { fp: Side[]; sheet: Side[] };
  /** 시트 규칙으로 낸 초과: 시트 시각 / 지문 시각 (지문에 없는 쪽은 시트 시각으로 채움) */
  sheetOt: number | null; fpOt: number | null;
  /** 이미 정산(합계 적은 줄 위)한 날 */ settled: boolean;
};

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * from~to 가운데 지문 기록이 올라온 기간(covered)만 날마다 비교한다.
 * - diff: 출근이나 퇴근이 tolerance(분)보다 더 차이 남
 * - oneStamp: 시트엔 출근·퇴근이 있는데 도장은 한쪽만 (빠진 쪽은 시트 시각만 있음)
 * - noStamp: 시트엔 적었는데 그날 도장이 없음
 * - noSheet: 도장은 있는데 시트에 안 적음 (출근만 적고 퇴근을 안 적은 날도)
 * - same: 차이 없음 (화면에서 숨김)
 */
export function compareSheetToFp(opts: {
  sheet: SheetTab | null;
  stamps: Map<string, string[]>;
  fixes?: Map<string, FpFix>;
  from: string; to: string;
  covered: { from: string; to: string } | null;
  tolerance: number;
}): CompareRow[] {
  const { sheet, stamps, fixes, tolerance } = opts;
  if (!opts.covered) return [];
  const from = opts.from > opts.covered.from ? opts.from : opts.covered.from;
  const to = opts.to < opts.covered.to ? opts.to : opts.covered.to;
  const byDate = new Map<string, SheetDay[]>();
  for (const d of sheet?.days ?? []) byDate.set(d.date, [...(byDate.get(d.date) ?? []), d]);
  const out: CompareRow[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const rows = byDate.get(date) ?? [];
    const sd = rows.length ? rows[rows.length - 1] : null;
    const fp = fpSide(stamps.get(date), fixes?.get(date));
    const hasFp = !!(fp.inAt || fp.outAt);
    if (!sd && !hasFp) continue;
    const settled = !!sd && sheet?.settledRow != null && sd.row <= sheet.settledRow;
    const base = { date, sheet: sd, dupRows: rows.length > 1 ? rows.map((r) => r.row) : [], fp, settled };
    const sides = (o: { inAt: string | null; outAt: string | null }) => [o.inAt ? "in" : null, o.outAt ? "out" : null].filter(Boolean) as Side[];
    if (!sd) {
      out.push({ ...base, kind: "noSheet", dIn: null, dOut: null, missing: { fp: [], sheet: sides(fp) }, sheetOt: null, fpOt: sheetRuleOvertime(date, fp.inAt, fp.outAt) });
      continue;
    }
    const sheetOt = sheetRuleOvertime(date, sd.inAt, sd.outAt);
    if (!hasFp) {
      out.push({ ...base, kind: "noStamp", dIn: null, dOut: null, missing: { fp: sides(sd), sheet: [] }, sheetOt, fpOt: null });
      continue;
    }
    const missing = {
      fp: sides(sd).filter((x) => !sides(fp).includes(x)),
      sheet: sides(fp).filter((x) => !sides(sd).includes(x)),
    };
    const dIn = fp.inAt && sd.inAt ? toMin(fp.inAt) - toMin(sd.inAt) : null;
    const dOut = fp.outAt && sd.outAt && sd.inAt
      ? outMin(toMin(sd.inAt), toMin(fp.outAt)) - outMin(toMin(sd.inAt), toMin(sd.outAt))
      : fp.outAt && sd.outAt ? toMin(fp.outAt) - toMin(sd.outAt) : null;
    const fpOt = sheetRuleOvertime(date, fp.inAt ?? sd.inAt, fp.outAt ?? sd.outAt);
    const big = (dIn != null && Math.abs(dIn) > tolerance) || (dOut != null && Math.abs(dOut) > tolerance);
    const kind: CompareKind = missing.fp.length ? "oneStamp" : missing.sheet.length ? "noSheet" : big ? "diff" : "same";
    out.push({ ...base, kind, dIn, dOut, missing, sheetOt, fpOt });
  }
  return out;
}

/** 사람 한 명 요약: 시트·도장이 둘 다 있는 사람만 날마다 비교할 만하다 */
export type CompareMode = "both" | "sheetOnly" | "stampOnly" | "none";
export function compareMode(rows: CompareRow[]): { mode: CompareMode; sheetDays: number; stampDays: number } {
  const sheetDays = rows.filter((r) => r.sheet).length;
  const stampDays = rows.filter((r) => r.fp.inAt || r.fp.outAt).length;
  const mode: CompareMode = !sheetDays && !stampDays ? "none"
    : stampDays <= 2 && sheetDays > stampDays ? "sheetOnly"
    : sheetDays <= 2 && stampDays > sheetDays ? "stampOnly"
    : "both";
  return { mode, sheetDays, stampDays };
}

/** "+12분" · "-1시간 5분" (null → "") */
export function deltaText(min: number | null): string {
  if (min == null || min === 0) return min === 0 ? "같음" : "";
  const a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
  return `${min > 0 ? "+" : "-"}${h ? `${h}시간${m ? ` ${m}분` : ""}` : `${m}분`}`;
}
