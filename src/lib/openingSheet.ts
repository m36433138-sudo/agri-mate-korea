/**
 * 세무사가 준 시산표(합계잔액시산표·잔액시산표: 엑셀·CSV 또는 복사해 붙여 넣은 표) → 기초 잔액 줄.
 * 읽기만 하고 저장하지 않는다. 미리보기를 사람이 확인한 뒤 gl_opening_save(0164)로 넣는다.
 * 칸은 머리글 이름으로 찾는다. 합계·소계·묶음 줄은 빼고, 읽지 못한 줄은 까닭과 함께 내놓으며 짐작해서 채우지 않는다.
 * 계정은 번호가 있으면 번호로, 없으면 이름이 똑같은 계정이 하나일 때만 잇는다. 나머지는 사람이 고른다.
 */
import { looksLikeHtml, parseHtmlTables, textOfFile } from "./bankExcel";
import type { Chart, ChartAccount } from "./chart";
import { maskAccountNumbers } from "./depositSms";
import type { OpeningLine } from "./ledgerBooks";

export type TrialIssueReason = "amount" | "decimal" | "both" | "noname" | "code";
export const TRIAL_ISSUE_LABEL: Record<TrialIssueReason, string> = {
  amount: "금액을 읽지 못함", decimal: "원 단위가 아닌 금액", both: "차변과 대변 잔액이 함께 있음", noname: "계정 번호도 이름도 없음", code: "계정 번호를 읽지 못함",
};
export type TrialSkipReason = "summary" | "group" | "header" | "zero";
export const TRIAL_SKIP_LABEL: Record<TrialSkipReason, string> = { summary: "합계·소계 줄", group: "묶음 이름 줄", header: "되풀이된 머리글", zero: "잔액이 0인 줄" };
/** 금액을 어떻게 읽었나. balance = 잔액 칸, sum = 합계 칸의 차변 − 대변, plain = 「차변」「대변」이라고만 적힌 칸 (잔액인지 사람이 확인) */
export type TrialMode = "balance" | "sum" | "plain";
export type TrialRow = { /** 시트의 줄 번호 (1부터) */ row: number; code: string | null; name: string; dr: number; cr: number; /** 음수 잔액이라 반대쪽으로 옮김 */ flipped?: boolean };
export type TrialResult = {
  rows: TrialRow[]; issues: { row: number; reason: TrialIssueReason; text: string }[]; skipped: { row: number; reason: TrialSkipReason }[];
  mode: TrialMode; /** 머리글에 차변·대변이 없어 계정과목 왼쪽을 차변, 오른쪽을 대변으로 읽음 */ bySide: boolean;
  columns: { label: string; from: string }[]; dr: number; cr: number;
  /** 시트의 합계 줄에 적힌 잔액 합. 우리가 더한 것과 견준다 */ sheetTotal: { dr: number; cr: number } | null;
  /** 제목에 적힌 기준 날짜 */ asOf: string | null;
};

const text = (v: unknown) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim();
const compact = (v: unknown) => text(v).replace(/\s/g, "");
const headKey = (v: unknown) => compact(v).replace(/[(（[][^)）\]]*[)）\]]/g, "").replace(/[₩*:：·.]/g, "");
/** 묶음·합계 줄을 가릴 때: 괄호·번호·로마 숫자를 뗀 이름 */
const labelKey = (v: unknown) => compact(v).replace(/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩIVX\d]+[.)]/, "").replace(/[※*★<>〈〉《》「」『』【】[\]()（）:：\-–—=~.]/g, "");
const bracketed = (v: unknown) => /^[<〈《【[(（].*[>〉》】\])）]$/.test(compact(v));
const NAME = /^(계정과목명?|계정명|과목명?|계정|계정과목및적요)$/, CODE = /^(계정)?(코드|번호)$|^과목코드$/;
const SUMMARY = /^(합계|총계|소계|누계|총합계|계|차변합계|대변합계|잔액합계)$/;
const GROUPS = new Set(["자산", "부채", "자본", "수익", "비용", "자산총계", "부채총계", "자본총계", "부채와자본총계", "부채및자본총계", "유동자산", "당좌자산", "재고자산", "비유동자산", "고정자산", "투자자산", "유형자산", "무형자산", "기타비유동자산",
  "유동부채", "비유동부채", "고정부채", "자본잉여금", "자본조정", "기타포괄손익누계액", "이익잉여금", "결손금", "매출", "매출액", "매출원가", "제조원가", "판매비와관리비", "판매비및일반관리비", "판매관리비", "영업외수익", "영업외비용", "법인세등", "손익"]);

/** 빈칸·「-」는 null, 읽지 못하면 "bad". (1,000) · △1,000 은 음수 */
function money(v: unknown): number | null | "bad" {
  if (typeof v === "number") return Number.isFinite(v) ? v : "bad";
  const s = compact(v).replace(/[,원₩￦\\]/g, "");
  if (!s || /^[-–—−]$/.test(s)) return null;
  const n = s.replace(/^\((\d.*)\)$/, "-$1").replace(/^[△▲−–]/, "-");
  return /^[+-]?\d+(\.\d+)?$/.test(n) ? Number(n) : "bad";
}
function colLetter(j: number): string {
  let s = "";
  for (let n = j + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
type Col = { name: number | null; code: number | null; drBal: number | null; crBal: number | null; drSum: number | null; crSum: number | null; dr: number | null; cr: number | null };
type Header = { at: number; last: number; col: Col; bySide: boolean; labels: { j: number; label: string }[] };

const sideOf = (s: string) => (/차변|^차$|debit/i.test(s) ? "dr" : /대변|^대$|credit/i.test(s) ? "cr" : null);
const kindOf = (s: string) => (/잔액/.test(s) ? "Bal" : /합계|누계/.test(s) ? "Sum" : null);
const isHeadWord = (v: unknown) => { const k = headKey(v); return !k || NAME.test(k) || CODE.test(k) || !!sideOf(k) || !!kindOf(k); };

/** 머리글: 「계정과목」이 든 줄 + 그 위나 아래의 차변/대변·잔액/합계 줄. 합친 칸은 왼쪽 글을 이어 받는다 */
function readHeader(sheet: unknown[][], at: number): Header | null {
  const row = sheet[at] ?? [], keys = row.map(headKey), name = keys.findIndex((k) => NAME.test(k));
  const code = keys.findIndex((k) => CODE.test(k));
  if (name < 0 && code < 0) return null;
  const wordRow = (r: unknown[] | undefined) => !!r && r.some((v) => sideOf(headKey(v)) || kindOf(headKey(v))) && r.every(isHeadWord);
  const below = wordRow(sheet[at + 1]) ? sheet[at + 1] : null, above = !below && at > 0 && wordRow(sheet[at - 1]) ? sheet[at - 1] : null;
  // 두 줄 머리글: 위 줄(합친 칸)은 오른쪽으로 이어 받는다
  const top = below ? row : above ?? null, bottom = below ?? row, width = Math.max(row.length, below?.length ?? 0, above?.length ?? 0);
  const col: Col = { name: name < 0 ? null : name, code: code < 0 ? null : code, drBal: null, crBal: null, drSum: null, crSum: null, dr: null, cr: null };
  const labels: { j: number; label: string }[] = [];
  let carry = "", sided = false;
  const loose: { j: number; kind: "Bal" | "Sum" }[] = [];
  for (let j = 0; j < width; j++) {
    if (j === name || j === code) { carry = ""; continue; }
    const t = top ? headKey(top[j]) : "", b = headKey(bottom[j]);
    if (t) carry = sideOf(t) ? t : "";
    const both = `${top && !t ? carry : t}${b === t ? "" : b}`, side = sideOf(both), kind = kindOf(both);
    if (!both) continue;
    if (side) {
      sided = true;
      const k = `${side}${kind ?? ""}` as keyof Col;
      if (col[k] == null) { col[k] = j; labels.push({ j, label: `${side === "dr" ? "차변" : "대변"}${kind === "Bal" ? " 잔액" : kind === "Sum" ? " 합계" : ""}` }); }
    } else if (kind) loose.push({ j, kind });
  }
  let bySide = false;
  // 「잔액 합계 | 계정과목 | 합계 잔액」처럼 차변·대변 글이 없는 표: 계정과목의 왼쪽이 차변, 오른쪽이 대변인 정해진 양식일 때만
  if (!sided && name >= 0 && loose.length) {
    const left = loose.filter((x) => x.j < name), right = loose.filter((x) => x.j > name);
    const one = (l: typeof loose, kind: "Bal" | "Sum") => { const m = l.filter((x) => x.kind === kind); return m.length === 1 ? m[0].j : null; };
    if (left.length && left.length === right.length && left.length <= 2) {
      col.drBal = one(left, "Bal"); col.crBal = one(right, "Bal"); col.drSum = one(left, "Sum"); col.crSum = one(right, "Sum"); bySide = true;
      for (const [k, label] of [["drBal", "차변 잔액"], ["drSum", "차변 합계"], ["crSum", "대변 합계"], ["crBal", "대변 잔액"]] as const) if (col[k] != null) labels.push({ j: col[k]!, label });
    }
  }
  const pair = (a: number | null, b: number | null) => a != null && b != null;
  if (!pair(col.drBal, col.crBal) && !pair(col.drSum, col.crSum) && !pair(col.dr, col.cr)) return null;
  if (col.code != null) labels.push({ j: col.code, label: "계정 번호" });
  if (col.name != null) labels.push({ j: col.name, label: "계정 이름" });
  return { at: above ? at - 1 : at, last: below ? at + 1 : at, col, bySide, labels: labels.sort((a, b) => a.j - b.j) };
}
function findHeader(sheet: unknown[][]): Header | null {
  for (let i = 0; i < Math.min(sheet.length, 40); i++) { const h = readHeader(sheet, i); if (h) return h; }
  return null;
}
/** 이 표를 시산표로 읽을 수 있는가 */
export const isTrialSheet = (values: unknown[][]) => !!findHeader(values);

const pad = (n: number) => String(n).padStart(2, "0");
/** 머리글 위 제목에 적힌 날짜 가운데 마지막 것 (「2026.01.01 ~ 2026.11.30」이면 뒤의 날짜). 없는 날짜는 읽지 않는다 */
function findAsOf(top: unknown[][]): string | null {
  let hit: string | null = null;
  for (const r of top) for (const v of r) {
    for (const m of text(v).matchAll(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/g)) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), t = new Date(Date.UTC(y, mo - 1, d));
      if (t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d) hit = `${y}-${pad(mo)}-${pad(d)}`;
    }
  }
  return hit;
}

/** 시트 값(줄 × 칸) → 계정마다의 차변·대변 잔액. 머리글을 못 찾으면 오류를 던진다 */
export function parseTrialSheet(values: unknown[][]): TrialResult {
  const h = findHeader(values);
  if (!h) throw new Error("시산표의 머리글을 찾지 못했어요. 「계정과목」 칸과 「차변」「대변」(또는 「잔액」) 칸이 있는 표를 넣어 주세요.");
  const c = h.col, mode: TrialMode = c.drBal != null && c.crBal != null ? "balance" : c.drSum != null && c.crSum != null ? "sum" : "plain";
  const drCol = mode === "balance" ? c.drBal! : mode === "sum" ? c.drSum! : c.dr!, crCol = mode === "balance" ? c.crBal! : mode === "sum" ? c.crSum! : c.cr!;
  const out: TrialResult = { rows: [], issues: [], skipped: [], mode, bySide: h.bySide, columns: h.labels.map((l) => ({ label: l.label, from: `${colLetter(l.j)}열` })), dr: 0, cr: 0, sheetTotal: null, asOf: findAsOf(values.slice(0, h.at)) };
  const issue = (row: number, reason: TrialIssueReason, name: string) => out.issues.push({ row, reason, text: maskAccountNumbers(name).slice(0, 60) });
  for (let i = h.last + 1; i < values.length; i++) {
    const r = values[i] ?? [], row = i + 1;
    if (r.every((v) => !text(v))) continue;
    const rawName = c.name != null ? text(r[c.name]) : "", rawCode = c.code != null ? compact(r[c.code]) : "", key = labelKey(rawName || rawCode);
    if (readHeader(values, i) || r.every(isHeadWord)) { out.skipped.push({ row, reason: "header" }); continue; }
    const a = money(r[drCol]), b = money(r[crCol]);
    if (SUMMARY.test(key) || (!rawName && !rawCode && SUMMARY.test(labelKey(r.map(text).find(Boolean))))) {
      // 맨 아래 합계 줄의 잔액 합은 우리가 더한 값과 견줄 때 쓴다 (잔액 칸을 읽었을 때만)
      if (/합계|총계/.test(key) && mode !== "sum" && typeof a === "number" && typeof b === "number") out.sheetTotal = { dr: a, cr: b };
      out.skipped.push({ row, reason: "summary" }); continue;
    }
    const code = /^\d{3,6}$/.test(rawCode) ? rawCode : null;
    if (!code && rawName && (bracketed(rawName) || GROUPS.has(key) || /^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+[.)]/.test(compact(rawName)))) { out.skipped.push({ row, reason: "group" }); continue; }
    if (a === null && b === null) { if (rawName || rawCode) out.skipped.push({ row, reason: "zero" }); continue; }
    if (!rawName && !rawCode) { issue(row, "noname", r.map(text).filter(Boolean).join(" ")); continue; }
    if (rawCode && !code) { issue(row, "code", `${rawCode} ${rawName}`); continue; }
    if (a === "bad" || b === "bad") { issue(row, "amount", rawName || rawCode); continue; }
    if (!Number.isInteger(a ?? 0) || !Number.isInteger(b ?? 0)) { issue(row, "decimal", rawName || rawCode); continue; }
    let dr = a ?? 0, cr = b ?? 0, flipped = false;
    if (mode === "balance") {
      if (dr && cr) { issue(row, "both", rawName || rawCode); continue; }
      if (dr < 0) { cr = -dr; dr = 0; flipped = true; } else if (cr < 0) { dr = -cr; cr = 0; flipped = true; }
    } else {
      // 합계 칸(또는 이름 없는 차변·대변 칸): 잔액 = 차변 − 대변
      const net = dr - cr; dr = net > 0 ? net : 0; cr = net < 0 ? -net : 0;
    }
    if (!dr && !cr) { out.skipped.push({ row, reason: "zero" }); continue; }
    out.rows.push({ row, code, name: maskAccountNumbers(rawName), dr, cr, ...(flipped ? { flipped } : {}) });
  }
  out.dr = out.rows.reduce((n, x) => n + x.dr, 0); out.cr = out.rows.reduce((n, x) => n + x.cr, 0);
  return out;
}

/* ── 계정과 잇기 ─────────────────────────────────────────────── */
/** ok = 이었다. name = 번호는 같은데 이름이 달라 확인이 필요. pick = 같은 이름이 여럿이라 골라야 함. none = 계정과목표에 없음. dup = 같은 계정이 또 나옴 */
export type MatchState = "ok" | "name" | "pick" | "none" | "dup";
export type TrialMatch = TrialRow & { state: MatchState; account: ChartAccount | null; /** 고를 것 */ choices: ChartAccount[]; /** 앞줄을 보고 권하는 것 (저절로 넣지 않는다) */ suggest: string | null };
const nameKey = (s: string) => s.replace(/\s/g, "").replace(/[(（[][^)）\]]*[)）\]]/g, "").replace(/[·.,]/g, "").replace(/및/g, "와").toLowerCase();
/**
 * 읽은 줄을 계정과목표에 잇는다. choices 로 사람이 고른 것(줄 번호 → 계정 번호)이 먼저다.
 * 번호가 표에 있으면 그 계정, 번호가 없으면 이름이 똑같은 계정이 하나일 때만 잇는다.
 */
export function matchTrial(rows: TrialRow[], chart: Chart, picks: Record<number, string> = {}): TrialMatch[] {
  const byName = new Map<string, ChartAccount[]>();
  for (const a of chart.list) byName.set(nameKey(a.name), [...(byName.get(nameKey(a.name)) ?? []), a]);
  const seen = new Set<string>(), last: { acc: ChartAccount | null } = { acc: null };
  return rows.map((r): TrialMatch => {
    const picked = picks[r.row] ? chart.byCode.get(picks[r.row]) ?? null : null, same = byName.get(nameKey(r.name)) ?? [];
    let state: MatchState, account: ChartAccount | null = null, choices: ChartAccount[] = [], suggest: string | null = null;
    if (picked) { state = "ok"; account = picked; }
    else if (r.code) {
      account = chart.byCode.get(r.code) ?? null;
      state = !account ? "none" : !r.name || nameKey(account.name) === nameKey(r.name) ? "ok" : "name";
      if (!account) choices = same;
    } else if (same.length === 1) { state = "ok"; account = same[0]; }
    else if (same.length > 1) {
      state = "pick"; choices = same;
      const before = last.acc, next = before ? same.find((a) => Number(a.code) === Number(before.code) + 1) : undefined;
      suggest = next?.code ?? null;
    } else state = "none";
    if (account && state !== "none") {
      if (seen.has(account.code)) state = "dup"; else seen.add(account.code);
      last.acc = account;
    } else if (state === "none") last.acc = null;
    return { ...r, state, account, choices, suggest };
  });
}
export type MatchSummary = { ok: number; name: number; pick: number; none: number; dup: number; /** 저장을 막는 줄이 있는가 */ blocked: boolean };
export function matchSummary(m: TrialMatch[]): MatchSummary {
  const n = (s: MatchState) => m.filter((x) => x.state === s).length, pick = n("pick"), none = n("none"), dup = n("dup");
  return { ok: n("ok"), name: n("name"), pick, none, dup, blocked: pick + none + dup > 0 };
}
/** 이어진 줄만 기초 잔액 줄로. nameOk = 이름이 다른 계정을 사람이 확인했는가 (아니면 그 줄은 넣지 않는다) */
export function toOpeningLines(m: TrialMatch[], nameOk: boolean): OpeningLine[] {
  return m.filter((x) => x.account && (x.state === "ok" || (x.state === "name" && nameOk))).map((x) => ({ k: `acc:${x.account!.code}`, p: null, dr: x.dr, cr: x.cr }));
}

/* ── 파일·붙여넣기 ───────────────────────────────────────────── */
/** 엑셀·CSV·이름만 .xls 인 HTML 파일의 시트들. 엑셀 라이브러리는 눌렀을 때만 내려받는다 */
export async function readTrialFile(file: File): Promise<{ name: string; values: unknown[][] }[]> {
  const buf = await file.arrayBuffer(), plain = textOfFile(buf);
  if (plain != null && looksLikeHtml(plain.slice(0, 512))) return [{ name: "표", values: parseHtmlTables(plain) }];
  const XLSX = await import("xlsx");
  try {
    const wb = plain == null ? XLSX.read(buf, { type: "array" }) : XLSX.read(plain, { type: "string", raw: true });
    return wb.SheetNames.map((name) => ({ name, values: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, range: 0, blankrows: true }) as unknown[][] }));
  } catch {
    throw new Error("파일을 열지 못했어요. 비밀번호가 걸린 파일이면 비밀번호 없이 다시 저장해 주세요.");
  }
}
/** 시산표로 읽히는 시트들 (여럿이면 화면이 고르게 한다) */
export const trialSheets = <T extends { name: string; values: unknown[][] }>(sheets: T[]): T[] => sheets.filter((s) => isTrialSheet(s.values));
/** 붙여 넣은 글 → 칸. 탭으로 나뉜 표(엑셀·시트에서 복사)이고, 탭이 없으면 쉼표로 나눈다(CSV). 따옴표 안의 쉼표·줄바꿈도 읽는다 */
export function parseTrialText(pasted: string): string[][] {
  const raw = pasted.replace(/^\uFEFF/, ""), sep = raw.includes("\t") ? "\t" : ",", out: string[][] = [];
  let line: string[] = [], cur = "", quoted = false, start = true, opened = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch !== '"') cur += ch;
      else if (raw[i + 1] === '"') { cur += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && start) { quoted = true; start = false; opened = out.length + 1; }
    else if (ch === sep) { line.push(cur); cur = ""; start = true; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && raw[i + 1] === "\n") i++;
      line.push(cur); out.push(line); line = []; cur = ""; start = true;
    } else { cur += ch; start = false; }
  }
  if (quoted) throw new Error(`붙여 넣은 표의 ${opened}번째 줄에서 큰따옴표(")로 연 칸이 닫히지 않았어요. 표를 다시 복사해 붙여 넣어 주세요.`);
  if (cur || line.length) { line.push(cur); out.push(line); }
  while (out.length && out[out.length - 1].every((v) => !v.trim())) out.pop();
  return out;
}
/** 「금액을 읽지 못함: 5, 9행」 */
export function reasonText<R extends string>(list: { row: number; reason: R }[], labels: Record<R, string>): string {
  const by = new Map<R, number[]>();
  for (const i of list) by.set(i.reason, [...(by.get(i.reason) ?? []), i.row]);
  return [...by].map(([why, n]) => `${labels[why]}: ${n.slice(0, 8).join(", ")}${n.length > 8 ? ` 외 ${n.length - 8}` : ""}행`).join(", ");
}
