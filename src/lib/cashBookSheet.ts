/**
 * 현금 출납부 시트(구글 시트 값 또는 엑셀·CSV) → 현금 거래 줄.
 * 저장하지 않고 읽기만 한다. 관리자가 미리보기를 확인한 뒤 import_cash_book_entries(0115)로 한 번에 넣는다.
 */
import { textOfFile } from "./bankExcel";
import { maskAccountNumbers } from "./depositSms";

export type CashBranch = "장흥" | "강진";
export const CASH_BRANCHES: CashBranch[] = ["장흥", "강진"];
export const defaultCashTab = (b: CashBranch) => `현금출납부(${b})`;
/** 탭 이름에 적힌 지점 (둘 다 있거나 없으면 null) */
export function branchOfTab(tab: string): CashBranch | null {
  const hit = CASH_BRANCHES.filter((b) => tab.includes(b));
  return hit.length === 1 ? hit[0] : null;
}

/** 읽은 곳의 이름들(자세한 것부터: 시트 이름 → 파일 이름)이 고른 지점과 맞는지. wrong = 다른 지점 것, mixed = 다른 지점 이름도 섞여 있음 */
export function branchCheck(names: string[], branch: CashBranch): { named: CashBranch | null; wrong: boolean; mixed: boolean } {
  const named = names.map(branchOfTab).find((b) => b != null) ?? null, wrong = named != null && named !== branch;
  return { named, wrong, mixed: !wrong && names.some((n) => CASH_BRANCHES.some((b) => b !== branch && n.includes(b))) };
}

export type CashDirection = "in" | "out";
export interface CashSheetRow {
  /** 시트 줄 번호 (1부터) */
  row: number;
  /** 시트에 적힌 순서 (1부터) */
  seq: number;
  date: string;
  direction: CashDirection;
  amount: number;
  category: string | null;
  description: string;
  counterparty: string | null;
  memo: string | null;
  sheetBalance: number | null;
  /** 기초 잔액부터 더해 온 시재 */
  running: number;
  /** 시트 잔액 − 시재 (시트 잔액이 없으면 null) */
  diff: number | null;
  /** 앞줄까지와 견줘 차이가 새로 생기거나 달라진 줄 (고칠 곳) */
  breaks: boolean;
}

export type CashIssueReason = "date" | "nodate" | "amount" | "decimal" | "direction" | "nolabel";
export const CASH_ISSUE_LABEL: Record<CashIssueReason, string> = {
  date: "없는 날짜이거나 날짜를 읽지 못함", nodate: "날짜가 없음", amount: "금액을 읽지 못함", decimal: "금액에 소수점이 있음",
  direction: "입금인지 출금인지 모름", nolabel: "날짜·적요 없이 금액만 있음",
};
export type CashSkipReason = "summary" | "carry" | "header" | "empty";
export const CASH_SKIP_LABEL: Record<CashSkipReason, string> = { summary: "합계 줄", carry: "중간 이월 줄", header: "되풀이된 머리글", empty: "금액이 없는 줄" };

export interface CashSheetResult {
  rows: CashSheetRow[];
  /** 인식한 열: 무엇 ← 시트의 열 이름 */
  columns: { label: string; header: string }[];
  /** 쓰지 않은 열 이름 */
  ignoredColumns: string[];
  openingBalance: number;
  /** 이 날짜 첫 거래 전 잔액이 기초 잔액 */
  openingDate: string | null;
  /** row = 이월 줄에서, derived = 첫 줄 잔액에서 거꾸로 셈, none = 알 수 없어 0 */
  openingFrom: "row" | "derived" | "none";
  totalIn: number;
  totalOut: number;
  closing: number;
  /** 시트 마지막 잔액 */
  sheetClosing: number | null;
  /** 이월 줄에 적힌 글 그대로 (계좌번호는 가림). 이월 줄이 없으면 null */
  openingNote: string | null;
  /** 기초 잔액(이월) 줄의 금액을 읽지 못함: 그 줄과 적힌 글. 이때 기초 잔액은 이월 줄에서 온 것이 아니다 */
  openingUnread: { row: number; preview: string } | null;
  mismatches: number;
  /** raw = 날짜 칸에 적힌 글, preview = 적요·금액 요약 (날짜 오류 줄과 읽지 못한 기초 잔액 줄). 계좌번호는 가린다 */
  issues: { row: number; reason: CashIssueReason; raw?: string; preview?: string }[];
  skipped: { row: number; reason: CashSkipReason }[];
  /** 연도 없이 적힌 날짜가 있음 / 그 연도를 오늘 날짜로 짐작함 */
  yearless: boolean;
  yearGuessed: boolean;
  /** 날짜가 앞줄보다 이른 줄 수 */
  backward: number;
  /** 오늘보다 뒤 날짜인 줄 수 */
  future: number;
}

const text = (v: unknown) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim();
const compact = (v: unknown) => text(v).replace(/\s/g, "");
/** 「입 금 액(원)」 → 「입금액」 */
const headerKey = (v: unknown) => compact(v).replace(/[(（[][^)）\]]*[)）\]]/g, "").replace(/[₩*:：·]/g, "");
/** 「※ 전기 이월 ※」 「[합계]」 → 「전기이월」 「합계」 */
const labelKey = (v: unknown) => compact(v).replace(/[※*★<>〈〉《》「」『』【】[\]()（）:：\-–—=~]/g, "");

const COLS = {
  date: { label: "날짜", re: [/^(날짜|일자|거래일|거래일자|거래일시|일시|년월일|연월일|월일)$/] },
  year: { label: "연도", re: [/^(년|연|년도|연도)$/] },
  month: { label: "월", re: [/^월$/] },
  day: { label: "일", re: [/^일$/] },
  category: { label: "구분", re: [/^(구분|계정|계정과목|과목|분류|종류)$/] },
  // 여러 개가 있으면 앞의 것이 적요가 되고, 나머지는 비고에 붙인다
  description: { label: "적요", re: [/^적요$/, /^(내용|거래내용|사용내용|상세내용)$/, /^(내역|거래내역|사용내역|지출내역|상세내역)$/, /^(항목|품목)$/] },
  counterparty: { label: "거래처", re: [/^(거래처|거래처명|성명|이름|상호|상호명|업체|업체명|고객|고객명|지급처|사용처)$/] },
  in: { label: "입금", re: [/^(입금|입금액|입금금액|수입|수입액|수입금|수입금액|차변)$/] },
  out: { label: "출금", re: [/^(출금|출금액|출금금액|지출|지출액|지출금|지출금액|대변)$/] },
  amount: { label: "금액", re: [/^(금액|거래금액)$/] },
  balance: { label: "잔액", re: [/^(잔액|잔고|시재|시재액|시재금|현금잔액|현금시재|차인잔액|거래후잔액)$/] },
  memo: { label: "비고", re: [/^(비고|메모|참고)$/] },
} as const;
type Col = keyof typeof COLS;
type Header = { at: number; col: Partial<Record<Col, number>>; extra: number[]; ignored: number[] };

const usable = (c: Header["col"]) => (c.date != null || (c.month != null && c.day != null)) && (c.in != null || c.out != null || (c.amount != null && c.category != null));

function readHeader(cells: unknown[], at: number): Header {
  const keys = Array.from(cells, headerKey), col: Header["col"] = {}, used = new Set<number>(), extra: number[] = [];
  for (const name of Object.keys(COLS) as Col[]) {
    for (const re of COLS[name].re) keys.forEach((k, j) => {
      if (used.has(j) || !re.test(k)) return;
      if (col[name] == null) { col[name] = j; used.add(j); } else if (name === "description") { extra.push(j); used.add(j); }
    });
  }
  return { at, col, extra, ignored: keys.flatMap((k, j) => (k && !used.has(j) ? [j] : [])) };
}
/** 위 40줄 안에서 날짜와 입금·출금 열이 있는 첫 줄 */
function findHeader(sheet: unknown[][]): Header | null {
  for (let i = 0; i < Math.min(sheet.length, 40); i++) {
    const h = readHeader(sheet[i] ?? [], i);
    if (usable(h.col)) return h;
  }
  return null;
}

/** 빈칸·「-」는 null, 읽지 못하면 "bad" */
function money(v: unknown): number | null | "bad" {
  if (typeof v === "number") return Number.isFinite(v) ? v : "bad";
  const s = compact(v).replace(/[,원₩￦\\]/g, "");
  if (!s || /^[-–—−]$/.test(s)) return null;
  const n = s.replace(/^\((\d.*)\)$/, "-$1").replace(/^[△▲−–]/, "-");
  return /^[+-]?\d+(\.\d+)?$/.test(n) ? Number(n) : "bad";
}

const pad = (n: number) => String(n).padStart(2, "0");
/** 0 → A, 26 → AA */
function colLetter(j: number): string {
  let s = "";
  for (let n = j + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
type RawDate = { y?: number; m: number; d: number };
const full = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/** 날짜 칸. 빈칸(또는 〃)은 null, 읽지 못하면 "bad" */
function rawDate(v: unknown): RawDate | null | "bad" {
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Math.round((Math.floor(v) - 25569) * 86400_000));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  }
  const s = text(v).replace(/^'/, "");
  if (!s || /^["〃″”]+$/.test(s)) return null;
  let m = s.match(/^(20\d{2})(\d{2})(\d{2})(?!\d)/);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = s.match(/^(\d{1,2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{4})(?!\d)/);
  if (m) return { y: +m[3], m: +m[1], d: +m[2] };
  m = s.match(/^(\d{4}|\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/);
  if (m) return { y: full(m[1]), m: +m[2], d: +m[3] };
  m = s.match(/^(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/);
  return m ? { m: +m[1], d: +m[2] } : "bad";
}
/** 달력에 있는 날이면 YYYY-MM-DD */
function realDate(y: number, m: number, d: number): string | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** 연도 없는 날짜에 연도를 붙인다: 달이 크게 줄면 다음 해. 시작 연도는 직접 고른 것 → 제목 → 연도가 적힌 줄 → 마지막 줄이 오늘을 넘지 않는 해 */
function resolveYears(ds: RawDate[], start: number | null, today: string): number[] {
  const rel: number[] = [];
  let off = 0;
  ds.forEach((d, i) => {
    if (i > 0) { const p = ds[i - 1].m; if (p - d.m > 6) off++; else if (d.m - p > 6) off--; }
    rel.push(off);
  });
  const known = ds.findIndex((d) => d.y != null);
  let base = start ?? (known >= 0 ? ds[known].y! - rel[known] : NaN);
  if (Number.isNaN(base) && ds.length) {
    const last = ds[ds.length - 1], ty = Number(today.slice(0, 4));
    base = ty - off - (`${ty}-${pad(last.m)}-${pad(last.d)}` > today ? 1 : 0);
  }
  return ds.map((d, i) => { if (d.y != null) base = d.y - rel[i]; return base + rel[i]; });
}

/** 이월 낱말만 적힌 줄 */
const CARRY_PLAIN = /^(\d{0,4}[년월]?)?(전기|전월|전일|전년|전년도|전달|지난달|작년)?(에서)?이월(금|액|금액|잔액|잔고|시재)?$|^기초(잔액|잔고|시재|현금|금액)?$|^(시작|이전|전일|전월)(잔액|잔고|시재)$/;
/** 앞의 꾸밈 기호와 빈칸만 뗀 글. 낱말 뒤의 괄호·쉼표는 남긴다 */
const leadKey = (v: unknown) => compact(v).replace(/^[※*★<>〈〉《》「」『』【】[\]()（）=~]+/, "");
/**
 * 뒤에 설명이 붙어도 이월로 보는 긴 낱말 (「기초 잔액(상품권 포함)」). 낱말 바로 뒤가 끝이거나 괄호·쉼표 같은 구분 기호일 때만이다.
 * 「이월금 반환」「전월이월분 지급」「기초잔액 정정 입금」처럼 글이 곧바로 이어지면 거래로 본다. 「이월」「기초」 한 낱말은 혼자 있을 때만 이월이다
 */
const CARRY_LEAD = /^(기초(잔액|잔고|시재|현금|금액)|(\d{0,4}[년월]?)?(전기|전월|전일|전년|전년도|전달|지난달|작년)(에서)?이월(금액|잔액|잔고|시재|금|액)?|이월(잔액|잔고|시재|금액|금)|(시작|이전|전일|전월)(잔액|잔고|시재))($|[(（[【,:：\-–—/·\])）】])/;
const isCarryCell = (v: unknown) => CARRY_PLAIN.test(labelKey(v)) || CARRY_LEAD.test(leadKey(v));
/** 기초 잔액 줄의 글에 이월 낱말 말고 설명이 더 있는지 */
export const carryHasNote = (note: string | null | undefined) => !!note && !CARRY_PLAIN.test(labelKey(note));
const SUMMARY = /^[\d년월일./]*(월|일|주|년)?(간)?(합계|소계|총계|총합계|월계|누계|일계|연계|계)$|^(입금|출금|수입|지출)(합계|총계|계)$|^(차기|차월|다음달)이월(금|액|잔액)?$/;

/** 시트 값 → 줄. 머리글을 못 찾으면 던진다 */
export function parseCashSheet(values: unknown[][], opts: { today: string; startYear?: number | null; /** 날짜를 못 읽은 줄 고치기: 시트 줄 번호(1부터) → YYYY-MM-DD */ dateOverrides?: Record<number, string> }): CashSheetResult {
  const h = findHeader(values);
  if (!h) throw new Error("머리글을 찾지 못했어요. 「날짜」와 「입금」·「출금」 열이 있는 탭인지 확인해 주세요.");
  const c = h.col, header = values[h.at];
  const cell = (r: unknown[], name: Col) => (c[name] == null ? null : r[c[name]!]);
  const str = (r: unknown[], name: Col) => maskAccountNumbers(text(cell(r, name)));
  const issues: CashSheetResult["issues"] = [], skipped: CashSheetResult["skipped"] = [];
  // 비고 열이 없을 때: 머리글이 빈 열 가운데 본문에 글이 적힌 열을 비고로 쓴다
  const taken = new Set<number>([...Object.values(c), ...h.extra, ...h.ignored]);
  const width = values.slice(h.at).reduce((m, r) => Math.max(m, r?.length ?? 0), 0);
  // 그 열에서도 글이 적힌 칸만 비고로 붙인다 (숫자·빈칸은 버린다). 적요가 아니어서 빈 줄·「금액만 있음」 판정에는 넣지 않는다
  const isNote = (v: unknown) => typeof v === "string" && !!compact(v) && money(v) === "bad";
  const loose = c.memo != null ? [] : Array.from({ length: width }, (_, j) => j).filter((j) => !taken.has(j) && !headerKey(header[j])
    && values.slice(h.at + 1).some((r) => isNote(r?.[j])));
  const looseMemo = (r: unknown[]) => loose.filter((j) => isNote(r[j])).map((j) => maskAccountNumbers(text(r[j])));
  const fixedDate = (row: number): RawDate | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(opts.dateOverrides?.[row] ?? "");
    return m && realDate(+m[1], +m[2], +m[3]) ? { y: +m[1], m: +m[2], d: +m[3] } : null;
  };
  const num = (n: number) => n.toLocaleString("ko-KR");
  let openingNote: string | null = null, openingUnread: CashSheetResult["openingUnread"] = null;

  type Draft = { row: number; when: number; raw: string; preview: string; cash: { direction: CashDirection; amount: number }[]; category: string | null; description: string; counterparty: string | null; memo: string | null; balance: number | null };
  const dates: (RawDate & { row: number })[] = [], drafts: Draft[] = [];
  let last = -1, carry: { when: number; balance: number } | null = null;
  let year: number | undefined, month: number | null = null, day: number | null = null;

  for (let i = h.at + 1; i < values.length; i++) {
    const r = values[i] ?? [], row = i + 1;
    if (r.every((v) => !compact(v))) continue;
    if (usable(readHeader(r, i).col)) { skipped.push({ row, reason: "header" }); continue; }

    const amounts = [cell(r, "in"), cell(r, "out"), cell(r, "amount")].map(money), bal = money(cell(r, "balance"));
    const named = [cell(r, "date"), cell(r, "month"), cell(r, "day"), cell(r, "category"), cell(r, "description"), cell(r, "counterparty")];
    const labels = named.map(labelKey).filter(Boolean), isCarry = named.some(isCarryCell);
    if (!isCarry && labels.some((k) => SUMMARY.test(k))) { skipped.push({ row, reason: "summary" }); continue; }

    const fixed = fixedDate(row);
    const hasDate = !!fixed || (c.date != null ? !!compact(cell(r, "date")) : !!compact(cell(r, "month")) || !!compact(cell(r, "day")));
    const words = [str(r, "category"), str(r, "description"), str(r, "counterparty"), str(r, "memo"), ...h.extra.map((j) => maskAccountNumbers(text(r[j])))].filter(Boolean);
    const hasMoney = amounts.some((a) => a === "bad" || (a != null && a !== 0));
    // 잔액 수식이나 날짜만 끌어내린 빈 줄
    if (!hasMoney && !isCarry && words.length === 0) continue;

    // 날짜: 비어 있으면 앞줄 날짜를 잇는다
    let when: number | "bad" | null = last >= 0 ? last : null;
    if (fixed) {
      dates.push({ ...fixed, row }); when = dates.length - 1;
      // 고른 날짜의 연도는 그 줄에만 쓴다. 아래 줄까지 물려주면 해를 넘긴 1월이 지난해 1월이 된다
      month = fixed.m; day = fixed.d;
    } else if (c.date != null) {
      const d = isCarry && !/\d/.test(text(cell(r, "date"))) ? null : rawDate(cell(r, "date"));
      if (d === "bad") when = "bad"; else if (d) { dates.push({ ...d, row }); when = dates.length - 1; }
    } else if (hasDate || compact(cell(r, "year"))) {
      const n = (name: Col) => { const s = text(cell(r, name)).replace(/[년월일.\s]/g, ""); return s ? (/^\d{1,4}$/.test(s) ? Number(s) : NaN) : null; };
      const y = n("year"), m = n("month"), d = n("day");
      if (y != null) year = y < 100 ? 2000 + y : y;
      if (m != null) month = m;
      if (d != null) day = d; else if (m != null) day = null;
      if ([year ?? 0, month, day].some((x) => Number.isNaN(x))) when = "bad";
      else if (month == null || day == null) when = isCarry ? when : "bad";
      else { dates.push({ y: year, m: month, d: day, row }); when = dates.length - 1; }
    }

    if (isCarry) {
      const [a, b, one] = amounts, all = [...amounts, bal], unread = all.includes("bad") || all.every((x) => x == null);
      if (drafts.length > 0 || carry || openingUnread) skipped.push({ row, reason: "carry" });
      else if (unread || all.some((x) => typeof x === "number" && !Number.isInteger(x))) {
        // 기초 잔액이 될 줄인데 금액이 없거나 읽히지 않는다: 0원으로 치지 않고 확인하게 한다
        const cells = (["in", "out", "amount", "balance"] as Col[]).map((k) => { const t = str(r, k); return t ? `${COLS[k].label} 「${t}」` : ""; });
        openingUnread = { row, preview: [...words.slice(0, 2), ...cells].filter(Boolean).join(" · ").slice(0, 120) };
        issues.push({ row, reason: unread ? "amount" : "decimal", preview: openingUnread.preview });
      } else {
        carry = { when: typeof when === "number" ? when : -1, balance: typeof bal === "number" ? bal : (typeof a === "number" ? a : 0) - (typeof b === "number" ? b : 0) || (typeof one === "number" ? one : 0) };
        const at = (["description", "category", "counterparty", "date"] as Col[]).find((k) => isCarryCell(cell(r, k)));
        openingNote = [at ? str(r, at) : "", ...h.extra.map((j) => maskAccountNumbers(text(r[j]))), at === "memo" ? "" : str(r, "memo"), ...looseMemo(r)].filter(Boolean).join(" · ").slice(0, 300) || null;
      }
      if (typeof when === "number") last = when;
      continue;
    }
    if (!hasMoney) { skipped.push({ row, reason: "empty" }); if (typeof when === "number") last = when; continue; }
    if (!hasDate && words.length === 0) { issues.push({ row, reason: "nolabel" }); continue; }
    const raw = maskAccountNumbers(c.date != null ? text(cell(r, "date")) : (["year", "month", "day"] as Col[]).map((k) => text(cell(r, k))).filter(Boolean).join("/"));
    const preview = [...words.slice(0, 2), ...amounts.map((a, k) => (typeof a === "number" && a !== 0 ? `${["입금 ", "출금 ", ""][k]}${num(a)}` : ""))].filter(Boolean).join(" · ").slice(0, 120);
    if (when === "bad") { last = -1; issues.push({ row, reason: "date", raw, preview }); continue; }
    if (when == null) { issues.push({ row, reason: "nodate", raw, preview }); continue; }
    last = when;
    if (amounts.includes("bad") || bal === "bad") { issues.push({ row, reason: "amount" }); continue; }
    if ([...amounts, bal].some((a) => a != null && !Number.isInteger(a))) { issues.push({ row, reason: "decimal" }); continue; }

    const [a, b, one] = amounts as (number | null)[], cash: Draft["cash"] = [];
    // 빼기 금액은 취소: 입금 칸이면 나간 돈, 출금 칸이면 들어온 돈
    const add = (dir: CashDirection, n: number) => cash.push(n > 0 ? { direction: dir, amount: n } : { direction: dir === "in" ? "out" : "in", amount: -n });
    if (a) add("in", a);
    if (b) add("out", b);
    if (!cash.length && one) {
      const k = labelKey(cell(r, "category")), dir = /^(입금|수입|입)$/.test(k) ? "in" : /^(출금|지출|출)$/.test(k) ? "out" : null;
      if (!dir) { issues.push({ row, reason: "direction" }); continue; }
      add(dir, one);
    }
    const extra = h.extra.map((j) => maskAccountNumbers(text(r[j]))).filter(Boolean);
    const main = [str(r, "description"), ...extra].filter(Boolean);
    const category = str(r, "category") || null, counterparty = str(r, "counterparty") || null;
    drafts.push({
      row, when, raw, preview, cash, category: category?.slice(0, 60) ?? null, counterparty: counterparty?.slice(0, 100) ?? null,
      description: (main[0] || category || counterparty || str(r, "memo") || "(적요 없음)").slice(0, 300),
      memo: [...main.slice(1), str(r, "memo"), ...looseMemo(r)].filter(Boolean).join(" · ").slice(0, 500) || null, balance: bal as number | null,
    });
  }

  const titleYear = values.slice(0, h.at).flat().map((v) => text(v).match(/(?<!\d)(20\d{2})(?!\d)/)?.[1]).find(Boolean);
  const yearless = dates.some((d) => d.y == null);
  const start = opts.startYear ?? (titleYear ? Number(titleYear) : null);
  const years = resolveYears(dates, start, opts.today);
  const iso = dates.map((d, i) => realDate(years[i], d.m, d.d));

  const rows: CashSheetRow[] = [];
  const good = drafts.filter((d) => { if (iso[d.when]) return true; issues.push({ row: d.row, reason: "date", raw: d.raw, preview: d.preview }); return false; });
  let opening = carry?.balance ?? 0, openingFrom: CashSheetResult["openingFrom"] = carry ? "row" : "none";
  const signedOf = (d: Draft) => d.cash.reduce((s, x) => s + (x.direction === "in" ? x.amount : -x.amount), 0);
  if (!carry && good[0]?.balance != null) { opening = good[0].balance - signedOf(good[0]); openingFrom = "derived"; }

  let running = opening, prevDiff = 0, backward = 0;
  for (const d of good) d.cash.forEach((x, i) => {
    running += x.direction === "in" ? x.amount : -x.amount;
    const sheetBalance = i === d.cash.length - 1 ? d.balance : null, diff = sheetBalance == null ? null : sheetBalance - running;
    const date = iso[d.when]!;
    if (rows.length && date < rows[rows.length - 1].date) backward++;
    rows.push({
      row: d.row, seq: rows.length + 1, date, direction: x.direction, amount: x.amount, category: d.category, description: d.description,
      counterparty: d.counterparty, memo: d.memo, sheetBalance, running, diff, breaks: diff != null && diff !== prevDiff,
    });
    if (diff != null) prevDiff = diff;
  });
  const carryDate = carry && carry.when >= 0 ? iso[carry.when] : null;
  const openingDate = [carryDate, ...rows.map((r) => r.date)].filter((d): d is string => !!d).reduce<string | null>((m, d) => (m == null || d < m ? d : m), null);
  const sum = (dir: CashDirection) => rows.reduce((s, r) => (r.direction === dir ? s + r.amount : s), 0);
  return {
    rows, issues: issues.sort((a, b) => a.row - b.row), skipped,
    columns: (Object.keys(COLS) as Col[]).filter((k) => c[k] != null).map((k) => ({ label: COLS[k].label as string, header: maskAccountNumbers(text(header[c[k]!])) }))
      .concat(h.extra.map((j) => ({ label: "비고에 붙임", header: maskAccountNumbers(text(header[j])) })))
      .concat(loose.map((j) => ({ label: "비고(이름 없는 열)", header: `${colLetter(j)}열` }))),
    ignoredColumns: h.ignored.map((j) => maskAccountNumbers(text(header[j]))),
    openingBalance: opening, openingDate, openingFrom, openingNote, openingUnread, totalIn: sum("in"), totalOut: sum("out"), closing: running,
    sheetClosing: [...rows].reverse().find((r) => r.sheetBalance != null)?.sheetBalance ?? null,
    mismatches: rows.filter((r) => r.diff).length,
    yearless, yearGuessed: yearless && start == null && !dates.some((d) => d.y != null),
    backward, future: rows.filter((r) => r.date > opts.today).length,
  };
}

/** 시트·엑셀에서 복사해 붙여 넣은 표(탭으로 나뉜 글) → 칸. 큰따옴표로 감싼 칸 안의 탭·줄바꿈·"" 도 읽는다 */
export function parseCashText(pasted: string): string[][] {
  const raw = pasted.replace(/^\uFEFF/, ""), out: string[][] = [];
  let line: string[] = [], cur = "", quoted = false, start = true, opened = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch !== '"') cur += ch;
      else if (raw[i + 1] === '"') { cur += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && start) { quoted = true; start = false; opened = out.length + 1; }
    else if (ch === "\t") { line.push(cur); cur = ""; start = true; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && raw[i + 1] === "\n") i++;
      line.push(cur); out.push(line); line = []; cur = ""; start = true;
    } else { cur += ch; start = false; }
  }
  if (quoted) throw new Error(`붙여 넣은 표의 ${opened}번째 줄에서 큰따옴표(")로 연 칸이 닫히지 않았어요. 표를 다시 복사해 붙여 넣거나 그 칸 맨 앞의 큰따옴표를 지워 주세요.`);
  if (cur || line.length) { line.push(cur); out.push(line); }
  while (out.length && out[out.length - 1].every((v) => !v.trim())) out.pop();
  return out;
}

/** 줄마다의 열쇠. 시트에 줄이 끼어들어도 바뀌지 않게 줄 번호 대신 내용으로 만들고, 똑같은 줄은 몇 번째인지로 나눈다. 계좌번호는 가린 채로 세고, DB(0115)도 _bank_mask_text 로 한 번 더 가린다 */
export function cashSourceKeys(branch: CashBranch, rows: Pick<CashSheetRow, "date" | "direction" | "amount" | "description" | "counterparty">[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const k = maskAccountNumbers(["sheet", branch, r.date, r.direction, r.amount, compact(r.description), compact(r.counterparty)].join("|")), n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return `${k}|${n}`;
  });
}

/** import_cash_book_entries 의 p_rows */
export function toImportRows(branch: CashBranch, rows: CashSheetRow[], source: "sheet_import" | "excel_import") {
  const keys = cashSourceKeys(branch, rows);
  return rows.map((r, i) => ({
    entry_date: r.date, seq_no: r.seq, direction: r.direction, amount: r.amount, category: r.category, description: r.description,
    counterparty: r.counterparty, memo: r.memo, sheet_balance: r.sheetBalance, source, source_key: keys[i],
  }));
}

/** 「없는 날짜: 3, 8행 · 금액을 읽지 못함: 5행」 */
export function reasonLines<R extends string>(list: { row: number; reason: R }[], labels: Record<R, string>): string {
  const by = new Map<R, number[]>();
  for (const i of list) by.set(i.reason, [...(by.get(i.reason) ?? []), i.row]);
  return [...by].map(([why, n]) => `${labels[why]}: ${n.slice(0, 8).join(", ")}${n.length > 8 ? ` 외 ${n.length - 8}` : ""}행`).join(" · ");
}

/** 엑셀·CSV 파일의 시트들. 엑셀 라이브러리는 눌렀을 때만 내려받는다 */
export async function readCashFile(file: File): Promise<{ name: string; values: unknown[][] }[]> {
  const buf = await file.arrayBuffer(), plain = textOfFile(buf);
  const XLSX = await import("xlsx");
  try {
    const wb = plain == null ? XLSX.read(buf, { type: "array" }) : XLSX.read(plain, { type: "string", raw: true });
    return wb.SheetNames.map((name) => ({ name, values: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, range: 0, blankrows: true }) as unknown[][] }));
  } catch {
    throw new Error("파일을 열지 못했어요. 비밀번호가 걸린 파일이면 비밀번호 없이 다시 저장해 주세요.");
  }
}
/** 파일에서 읽을 시트: 탭 이름과 같은 것 → 현금 출납부로 읽히는 첫 시트 */
export function pickCashSheet<T extends { name: string; values: unknown[][] }>(sheets: T[], tab: string): T | null {
  const ok = sheets.filter((s) => findHeader(s.values));
  return ok.find((s) => compact(s.name) === compact(tab)) ?? ok[0] ?? null;
}

// ── 화면 ─────────────────────────────────────────────────────
export interface CashEntry {
  id: string; branch: CashBranch; entry_date: string; seq_no: number; direction: CashDirection; amount: number;
  category: string | null; description: string; counterparty: string | null; memo: string | null; sheet_balance: number | null;
  source: "app" | "sheet_import" | "excel_import"; created_by_name: string | null; created_at: string;
}
/** 날짜·순서대로 놓인 줄에 지점마다의 그때 시재를 붙인다 (before = 기간 첫 거래 전 잔액) */
export function withRunning(entries: CashEntry[], before: Record<string, number>): (CashEntry & { running: number })[] {
  const now: Record<string, number> = { ...before };
  return entries.map((e) => ({ ...e, running: (now[e.branch] = (now[e.branch] ?? 0) + (e.direction === "in" ? e.amount : -e.amount)) }));
}
export function matchesCash(e: CashEntry, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [e.description, e.counterparty, e.category, e.memo].join(" ").toLowerCase();
  return words.every((w) => { const n = w.replace(/[,원]/g, ""); return hay.includes(w) || (/^\d+$/.test(n) && String(e.amount).includes(n)); });
}
