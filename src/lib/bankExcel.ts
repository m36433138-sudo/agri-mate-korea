/**
 * NH농협 「거래내역조회」 엑셀 → 통장 거래 줄.
 * 파일은 브라우저에서만 읽고 계좌번호는 고른 통장이 맞는지 확인하는 데만 쓴다(서버로 보내지 않는다).
 * 같은 거래인지 보는 규칙은 DB(0107 _bank_fingerprint · 0111 _bank_ingest_row)와 같다.
 */
import { normalizeParty } from "./bankReconcile";
import { maskAccountNumbers } from "./depositSms";

export interface BankExcelRow {
  direction: "in" | "out";
  amount: number;
  /** +09:00 ISO */
  occurredAt: string;
  timeKnown: boolean;
  balanceAfter: number | null;
  counterparty: string | null;
  description: string | null;
  memo: string | null;
  /** 파일 안에서 시간 순서 (1부터) */
  lineNo: number;
  /** 모든 값이 같은 줄이 여러 개일 때 몇 번째인지 */
  seq: number;
}

/** 줄을 넣지 않고 뺀 까닭 */
export type SkipReason = "date" | "time" | "cancel" | "decimal" | "both" | "empty";
export const SKIP_LABEL: Record<SkipReason, string> = {
  date: "없는 날짜이거나 날짜를 읽지 못함", time: "시각이 잘못 적힘", cancel: "빼기(−) 금액과 다른 금액이 같이 적힘", decimal: "금액에 소수점이 있음",
  both: "입금과 출금이 같이 적힘", empty: "금액이 없음",
};

export interface BankExcelResult {
  rows: BankExcelRow[];
  /** 뺀 줄마다 엑셀 줄 번호와 까닭 */
  issues: { row: number; reason: SkipReason }[];
  /** 거래가 든 시트가 더 있으면 읽지 않은 시트 이름 */
  otherSheets?: string[];
  /** 파일 위쪽에 적힌 계좌번호 숫자 (확인용, 저장하지 않음) */
  accountDigits: string | null;
  /** 잔액이 앞줄과 이어지지 않는 줄 번호(lineNo) */
  breaks: number[];
  /** 첫 거래 전 잔액 */
  openingBalance: number | null;
  closingBalance: number | null;
  fromDate: string | null;
  toDate: string | null;
}

const COLS: Record<string, RegExp> = {
  datetime: /^(거래일시|거래일자|거래일|일시|일자|날짜)$/,
  time: /^(거래시간|거래시각|시간|시각)$/,
  out: /^(출금금액|출금액|출금|찾으신금액|지급금액)$/,
  in: /^(입금금액|입금액|입금|맡기신금액)$/,
  balance: /^(거래후잔액|거래후잔고|잔액|잔고|남은금액)$/,
  content: /^(거래내용|적요|거래구분|내용)$/,
  record: /^(거래기록사항|거래기록|기재내용|의뢰인\/수취인|보낸분\/받는분|받는분|거래처)$/,
  branch: /^(거래점|취급점|거래점명)$/,
  memo: /^(메모|이체메모|송금메모|비고)$/,
};

const text = (v: unknown) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim();
/** 「출금금액\n(원)」 「거래 후 잔액 [KRW]」 「입금금액(단위: 원)」 → 괄호 설명·줄바꿈·단위를 뗀 이름 */
const headerKey = (v: unknown) => text(v).replace(/[(（[][^)）\]]*[)）\]]/g, "").replace(/[\s₩*:：]/g, "");
/** 원화라 소수는 반올림하지 않고 그대로 돌려주고, 부른 쪽이 확인할 줄로 뺀다. 「(1,000)」·「△1,000」은 빼기 */
const money = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = text(v).replace(/[,원₩\s]/g, "").replace(/^\((\d.*)\)$/, "-$1").replace(/^[△▲−–]/, "-");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};
const pad = (n: number) => String(n).padStart(2, "0");

function clock(v: unknown): string | null {
  if (typeof v === "number") {
    const f = v % 1;
    if (v < 0 || (v >= 1 && f === 0)) return null;
    const s = Math.round(f * 86400) % 86400;
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }
  const m = text(v).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m && +m[1] < 24 && +m[2] < 60 && +(m[3] ?? 0) < 60 ? `${pad(+m[1])}:${m[2]}:${m[3] ?? "00"}` : null;
}
/** 시각처럼 적혔는데 25:00 · 10:00:75 처럼 없는 시각 */
const badClock = (v: unknown) => typeof v !== "number" && /\d{1,2}:\d{2}/.test(text(v)) && !clock(v);

function day(v: unknown): string | null {
  if (typeof v === "number") {
    if (v > 20000 && v < 80000) return new Date(Math.round((Math.floor(v) - 25569) * 86400_000)).toISOString().slice(0, 10);
    if (v < 19900101 || v > 21001231) return null;
  }
  const m = text(v).match(/^(20\d{2})[-./년]?\s*(\d{1,2})[-./월]?\s*(\d{1,2})/);
  if (!m) return null;
  // 달력에 없는 날(2월 30일)이면 다음 달로 넘어가 달라진다
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])), iso = `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  return d.toISOString().slice(0, 10) === iso ? iso : null;
}

function findHeader(sheet: unknown[][]): { at: number; col: Record<string, number> } | null {
  for (let i = 0; i < Math.min(sheet.length, 40); i++) {
    const col: Record<string, number> = {};
    (sheet[i] ?? []).forEach((c, j) => {
      const k = headerKey(c);
      if (k) for (const [name, re] of Object.entries(COLS)) if (col[name] == null && re.test(k)) { col[name] = j; break; }
    });
    if (col.datetime != null && col.out != null && col.in != null) return { at: i, col };
  }
  return null;
}

function findAccount(top: unknown[][]): string | null {
  const cells = top.flatMap((r) => (r ?? []).map(text));
  for (const c of cells) {
    const m = c.match(/(?<!\d)\d{3,6}-\d{2,6}-\d{2,6}(?:-\d{1,3})?(?!\d)/) ?? c.match(/(?<!\d)\d{11,14}(?!\d)/);
    const d = m?.[0].replace(/\D/g, "") ?? "";
    if (d.length >= 10 && d.length <= 16) return d;
  }
  return null;
}

export const signed = (r: { direction: "in" | "out"; amount: number }) => (r.direction === "in" ? r.amount : -r.amount);

/** 앞줄 잔액 + 이번 입출금 ≠ 이번 잔액 인 자리 */
export function chainBreaks(rows: Pick<BankExcelRow, "direction" | "amount" | "balanceAfter">[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1].balanceAfter, b = rows[i].balanceAfter;
    if (a != null && b != null && a + signed(rows[i]) !== b) out.push(i);
  }
  return out;
}

/** 같은 거래 열쇠: 통장|방향|분까지(시각을 모르면 날짜)|금액|잔액(없으면 이름)|순번 */
export function txFingerprint(account: string, r: Pick<BankExcelRow, "direction" | "occurredAt" | "timeKnown" | "amount" | "balanceAfter" | "counterparty" | "seq">): string {
  const t = r.occurredAt.replace(/\D/g, "");
  return [account, r.direction, r.timeKnown ? t.slice(0, 12) : t.slice(0, 8), r.amount, r.balanceAfter ?? `n:${normalizeParty(r.counterparty)}`, Math.max(r.seq || 1, 1)].join("|");
}

export function parseBankSheet(sheet: unknown[][]): BankExcelResult {
  const head = findHeader(sheet);
  if (!head) throw new Error("거래내역 표를 찾지 못했어요. NH농협 인터넷뱅킹 「거래내역조회」에서 받은 엑셀인지 확인해 주세요.");
  const { at, col } = head;
  const cell = (r: unknown[], k: string) => (col[k] == null ? null : r[col[k]]);
  const issues: BankExcelResult["issues"] = [];
  // 거래처·적요 칸에 적힌 계좌번호는 여기서 가려 서버로 보내지 않는다
  const words = (r: unknown[], k: string) => maskAccountNumbers(text(cell(r, k)));
  let rows: BankExcelRow[] = [];
  for (let i = at + 1; i < sheet.length; i++) {
    const r = sheet[i] ?? [];
    if (!r.some((c) => text(c))) continue;
    const out = money(cell(r, "out")) ?? 0, inn = money(cell(r, "in")) ?? 0, bal = money(cell(r, "balance"));
    const date = day(cell(r, "datetime"));
    const skip = (reason: SkipReason) => issues.push({ row: i + 1, reason });
    if (!date) {
      // 합계·안내 줄은 조용히, 금액이 있는데 날짜를 못 읽은 줄은 알린다
      if ((out || inn) && !r.some((c) => /합계|소계|총/.test(text(c)))) skip("date");
      continue;
    }
    // 그대로 넣으면 틀릴 수 있는 줄은 사람이 보게 뺀다
    if (badClock(cell(r, "datetime")) || badClock(cell(r, "time"))) { skip("time"); continue; }
    if ([out, inn, bal ?? 0].some((x) => !Number.isInteger(x))) { skip("decimal"); continue; }
    // 입금 칸의 음수는 입금 취소(돈이 나감), 출금 칸의 음수는 출금 취소(돈이 들어옴). 은행 잔액도 그렇게 움직인다
    const cancel = (inn < 0 && out === 0) ? "입금 취소" : (out < 0 && inn === 0) ? "출금 취소" : null;
    // 음수 옆에 다른 금액도 있으면 어느 쪽인지 알 수 없다
    if (!cancel && (out < 0 || inn < 0)) { skip("cancel"); continue; }
    if (!cancel && (out > 0) === (inn > 0)) { skip(out > 0 ? "both" : "empty"); continue; }
    const time = clock(cell(r, "datetime")) ?? clock(cell(r, "time"));
    const content = words(r, "content"), record = words(r, "record"), place = words(r, "branch");
    const isIn = cancel ? cancel === "출금 취소" : inn > 0;
    rows.push({
      direction: isIn ? "in" : "out", amount: cancel ? Math.abs(inn || out) : isIn ? inn : out,
      occurredAt: `${date}T${time ?? "00:00:00"}+09:00`, timeKnown: !!time,
      balanceAfter: bal,
      counterparty: record || content || null,
      description: [cancel ?? "", record ? content : "", place].filter(Boolean).join(" · ") || null,
      memo: words(r, "memo") || null, lineNo: 0, seq: 1,
    });
  }
  // 최신순 파일은 뒤집어 시간 순서로. 시각이 모두 같으면 잔액이 더 잘 이어지는 쪽으로
  let desc = 0;
  for (let i = 1; i < rows.length; i++) desc += Math.sign(rows[i - 1].occurredAt.localeCompare(rows[i].occurredAt));
  const flipped = [...rows].reverse();
  if (desc > 0 || (desc === 0 && chainBreaks(flipped).length < chainBreaks(rows).length)) rows = flipped;
  // 시각이 있는 파일은 시각으로 정렬 (같은 시각은 파일 순서 그대로).
  // 다만 일괄이체처럼 찍힌 시각과 잔액이 움직인 순서가 다른 묶음이 있으면, 잔액이 더 잘 이어지는 파일 순서를 둔다
  if (rows.every((r) => r.timeKnown)) {
    const sorted = rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.occurredAt.localeCompare(b.r.occurredAt) || a.i - b.i).map((x) => x.r);
    if (chainBreaks(rows).length >= chainBreaks(sorted).length) rows = sorted;
  }
  const seen = new Map<string, number>();
  rows.forEach((r, i) => {
    r.lineNo = i + 1;
    const k = txFingerprint("", { ...r, seq: 1 });
    r.seq = (seen.get(k) ?? 0) + 1;
    seen.set(k, r.seq);
  });
  const first = rows[0], last = rows[rows.length - 1];
  return {
    rows, issues, accountDigits: findAccount(sheet.slice(0, at)),
    breaks: chainBreaks(rows).map((i) => i + 1),
    openingBalance: first?.balanceAfter != null ? first.balanceAfter - signed(first) : null,
    closingBalance: last?.balanceAfter ?? null,
    fromDate: first?.occurredAt.slice(0, 10) ?? null, toDate: last?.occurredAt.slice(0, 10) ?? null,
  };
}

/** 진짜 엑셀(zip·CFB)이 아니면 글로 된 파일(CSV 등): UTF-8 이 아니면 EUC-KR 로 읽는다 */
export function textOfFile(buf: ArrayBuffer): string | null {
  const b = new Uint8Array(buf);
  if ((b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf)) return null;
  // 옛 엑셀(BIFF2~4)과 UTF-16 은 엑셀 라이브러리에 맡긴다
  if (b[0] === 0x09 || (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return null;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("euc-kr").decode(b); }
}

const ENTITY: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
const decodeEntities = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
  const k = e.toLowerCase();
  if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16));
  if (k.startsWith("#") && k !== "#39") return String.fromCodePoint(Number(k.slice(1)));
  return ENTITY[k] ?? m;
});

/**
 * 「.xls」 이름으로 받는 HTML 표 (NH 「myexcel.xls」).
 * NH 파일은 줄마다 </tr> 만 있고 <tr> 이 빠져 있어 엑셀 라이브러리는 표 전체를 한 줄로 읽는다.
 * 그래서 </tr>·<tr>·</table> 마다 줄을 끊고, 칸을 합친(colspan) 자리는 빈칸으로 채워 엑셀에서 보이는 모양대로 돌려준다.
 */
export function parseHtmlTables(html: string): unknown[][] {
  const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, "");
  const rows: unknown[][] = [];
  for (const part of body.split(/<\/tr\s*>|<tr\b[^>]*>|<\/table\s*>/i)) {
    const row: unknown[] = [];
    for (const m of part.matchAll(/<(td|th)\b([^>]*)>([\s\S]*?)(?=<\/t[dh]\s*>|<t[dh]\b|$)/gi)) {
      const v = decodeEntities(m[3].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
      row.push(v || null);
      const span = Number(m[2].match(/colspan\s*=\s*["']?(\d+)/i)?.[1] ?? 1);
      for (let k = 1; k < Math.min(span, 50); k++) row.push(null);
    }
    if (row.length) rows.push(row);
  }
  return rows;
}

/** 파일 머리가 HTML 인지 (BOM·빈칸 뒤 <html·<table 등). 엑셀 2003 XML(<?xml)은 엑셀 라이브러리가 읽는다 */
export function looksLikeHtml(head: string): boolean {
  return /^\s*(<!doctype html|<html|<head|<body|<meta|<table|<style)/i.test(head.replace(/^\uFEFF/, ""));
}

function decodeHtml(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 2048));
  const declared = head.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]?.toLowerCase();
  const tryDecode = (enc: string) => { try { return new TextDecoder(enc, { fatal: true }).decode(bytes); } catch { return null; } };
  if (declared && declared !== "utf-8" && declared !== "utf8") return tryDecode(declared) ?? new TextDecoder("utf-8").decode(bytes);
  return tryDecode("utf-8") ?? tryDecode("euc-kr") ?? new TextDecoder("utf-8").decode(bytes);
}

/** 파일 → 줄. xlsx 는 눌렀을 때만 내려받는다 */
export async function readBankFile(file: File): Promise<BankExcelResult> {
  const buf = await file.arrayBuffer();
  if (looksLikeHtml(new TextDecoder("latin1").decode(new Uint8Array(buf).slice(0, 512)))) {
    const r = parseBankSheet(parseHtmlTables(decodeHtml(buf)));
    if (r.rows.length > 0 || r.issues.length > 0) return r;
    throw new Error("파일에 거래가 없어요.");
  }
  const XLSX = await import("xlsx");
  let wb;
  try {
    const plain = textOfFile(buf);
    // raw: 날짜·금액을 라이브러리가 바꾸지 않고 적힌 글자 그대로 받아 위 규칙으로 읽는다
    wb = plain == null ? XLSX.read(buf, { type: "array" }) : XLSX.read(plain, { type: "string", raw: true });
  } catch {
    throw new Error("파일을 열지 못했어요. 비밀번호가 걸린 파일이면 비밀번호 없이 다시 받아 주세요.");
  }
  let err: unknown = null;
  const read: { name: string; r: BankExcelResult }[] = [];
  for (const name of wb.SheetNames) {
    try {
      const r = parseBankSheet(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null }) as unknown[][]);
      if (r.rows.length > 0 || r.issues.length > 0) read.push({ name, r });
    } catch (e) { err = e; }
  }
  // 뺀 줄만 있는 시트가 앞에 있어도 거래가 든 시트를 고른다. 거래가 든 시트가 더 있으면 알린다
  const withRows = read.filter((x) => x.r.rows.length > 0), hit = withRows[0] ?? read[0];
  if (hit) return { ...hit.r, otherSheets: withRows.filter((x) => x !== hit).map((x) => maskAccountNumbers(x.name)) };
  throw err ?? new Error("파일에 거래가 없어요.");
}

export interface OpeningAdvice {
  /** mismatch: 통장 설정의 기초 잔액이 파일과 안 맞음 · earlier: 맞지만 파일에 기준일 전 거래도 있음 */
  kind: "mismatch" | "earlier";
  /** 맞출 기준일(파일 첫날)과 그날 첫 거래 전 잔액 */
  date: string; balance: number;
  /** 기준일 전이라 빠지는 줄 수 */
  before: number;
  /** 파일로 본, 통장 설정 기준일의 첫 거래 전 잔액 */
  expected: number | null;
}

/**
 * 아직 거래가 없는 통장에 파일을 처음 넣을 때 기준일·기초 잔액을 파일에 맞출지.
 * 기초 잔액은 「기준일 첫 거래 전 잔액」이라, 오늘 잔액을 오늘 날짜로 적으면 오늘 거래만큼 틀어진다.
 */
export function openingAdvice(r: Pick<BankExcelResult, "rows" | "fromDate" | "openingBalance">, openingDate: string, openingBalance: number, hasTx: boolean): OpeningAdvice | null {
  if (hasTx || !r.fromDate || r.openingBalance == null) return null;
  const before = r.rows.filter((x) => x.occurredAt.slice(0, 10) < openingDate).length;
  const first = r.rows.find((x) => x.occurredAt.slice(0, 10) >= openingDate);
  const expected = first?.balanceAfter != null ? first.balanceAfter - signed(first) : null;
  const base = { date: r.fromDate, balance: r.openingBalance, before, expected };
  if (expected != null && expected !== openingBalance) return { kind: "mismatch", ...base };
  if (before > 0) return { kind: "earlier", ...base };
  return null;
}

/** 가린 번호(301-****-0000-00)와 파일의 번호가 같은 통장인지: 보이는 자리가 모두 같을 때 (5자리 이상) */
export function maskMatches(masked: string, digits: string): boolean {
  const a = masked.replace(/[xX]/g, "*").replace(/[^0-9*]/g, ""), b = digits.replace(/[xX]/g, "*").replace(/[^0-9*]/g, "");
  if (a.length < 10 || a.length !== b.length) return false;
  let n = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "*" || b[i] === "*") continue;
    if (a[i] !== b[i]) return false;
    n++;
  }
  return n >= 5;
}

/** 은행이 파일 이름에 계좌번호를 넣는 일이 있어 가리고 남긴다 */
export const safeFileName = (name: string) => name.replace(/\d[\d-]{8,}\d/g, (m) => (m.replace(/\D/g, "").length >= 10 ? "계좌" : m)).slice(0, 120);

export interface ExistingTx {
  id: string; direction: "in" | "out"; amount: number; occurred_at: string; tx_date: string; time_known: boolean;
  balance_after: number | null; counterparty: string | null; source: string; tx_fingerprint: string;
}

/** 사람이 고른 것: 합칠 문자 거래 id 또는 따로 넣기("new"). 열쇠는 줄 번호(lineNo) */
export type MergeChoices = Map<number, string>;
export type MergePlan = {
  row: BankExcelRow;
  /** check = 같은 거래로 보이는 문자가 여럿이라 사람이 골라야 하는 줄 */
  state: "new" | "merge" | "duplicate" | "before_opening" | "check";
  preSwitch: boolean;
  /** 고를 수 있는 문자 거래 (여럿이거나 자정을 사이에 둔 것) */
  candidates?: ExistingTx[];
  /** 실제로 쓴 선택 */
  choice?: string;
};

/**
 * 올리기 전에 새로 들어갈 줄·문자와 합칠 줄·이미 있는 줄을 미리 보여 준다 (0111 _bank_ingest_row 와 같은 규칙).
 * 저절로 합치는 것은 한국 날짜가 같고 후보가 하나일 때뿐이다.
 */
export function planMerge(account: string, rows: BankExcelRow[], existing: ExistingTx[], openingDate: string, switchDate: string | null, choices: MergeChoices = new Map()): MergePlan[] {
  const byKey = new Map(existing.map((e) => [e.tx_fingerprint, e]));
  const used = new Set<string>();
  return rows.map((row): MergePlan => {
    const date = row.occurredAt.slice(0, 10);
    if (date < openingDate) return { row, state: "before_opening", preSwitch: false };
    const exact = byKey.get(txFingerprint(account, row));
    if (exact && !used.has(exact.id)) {
      if (exact.source === "sms") used.add(exact.id);
      return { row, state: exact.source === "sms" ? "merge" : "duplicate", preSwitch: false };
    }
    const t = Date.parse(row.occurredAt), name = normalizeParty(row.counterparty);
    const gap = (e: ExistingTx) => Math.abs(Date.parse(e.occurred_at) - t);
    const bothBalances = (e: ExistingTx) => row.balanceAfter != null && e.balance_after != null;
    const alike = existing
      .filter((e) => e.source === "sms" && !used.has(e.id) && e.direction === row.direction && Number(e.amount) === row.amount
        && (bothBalances(e) ? Number(e.balance_after) === row.balanceAfter : name.length >= 2 && normalizeParty(e.counterparty) === name))
      .sort((a, b) => gap(a) - gap(b));
    const sameDay = alike.filter((e) => e.tx_date === date && (!row.timeKnown || !e.time_known || gap(e) <= 300_000));
    const overnight = alike.filter((e) => e.tx_date !== date && row.timeKnown && e.time_known && gap(e) <= 300_000);
    const strong = sameDay.filter(bothBalances), hits = strong.length === 1 ? strong : sameDay;
    const ask = hits.length > 1 ? hits : hits.length === 0 ? overnight : [];
    const choice = choices.get(row.lineNo);
    const fresh: MergePlan = { row, state: "new", preSwitch: !!switchDate && date < switchDate };
    if (ask.length > 0 && choice === "new") return { ...fresh, candidates: ask, choice };
    const hit = hits.length === 1 ? hits[0] : ask.find((e) => e.id === choice);
    if (hit) { used.add(hit.id); return { row, state: "merge", preSwitch: false, ...(ask.length > 0 ? { candidates: ask, choice: hit.id } : {}) }; }
    if (hits.length > 1) return { row, state: "check", preSwitch: false, candidates: ask };
    return ask.length > 0 ? { ...fresh, candidates: ask } : fresh;
  });
}

/** upsert_bank_transactions 에 보내는 모양. 사람이 고른 줄에는 합칠 문자(merge_with)나 따로 넣기(distinct)를 붙인다 */
export const toUploadRows = (rows: BankExcelRow[], plan: MergePlan[] = []) => rows.map((r, i) => {
  const choice = plan[i]?.choice;
  return {
    direction: r.direction, amount: r.amount, occurred_at: r.occurredAt, time_known: r.timeKnown, balance_after: r.balanceAfter,
    counterparty: r.counterparty, description: r.description, memo: r.memo, line_no: r.lineNo, seq: r.seq,
    ...(choice === "new" ? { distinct: true } : choice ? { merge_with: choice } : {}),
  };
});

/** 끌어다 놓거나 고른 것에서 읽을 파일 하나 */
export function pickBankFile(files: ArrayLike<File> | null | undefined): { file: File; error?: undefined } | { file?: undefined; error: string } {
  if (!files || files.length === 0) return { error: "파일이 아니에요. 은행에서 받은 엑셀을 내 컴퓨터에 저장한 뒤 넣어 주세요." };
  if (files.length > 1) return { error: "한 번에 한 파일씩 넣어 주세요." };
  if (!/\.(xls|xlsx|csv)$/i.test(files[0].name)) return { error: "엑셀 파일(.xls · .xlsx · .csv)만 넣을 수 있어요." };
  return { file: files[0] };
}
