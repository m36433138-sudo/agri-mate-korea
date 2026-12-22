/**
 * 홈택스 「전자(세금)계산서 목록조회」 엑셀 ↔ CSGM.
 *
 * - 읽기: 파일은 브라우저에서만 읽고, 주민등록번호 13자리는 읽는 즉시 가린다(서버 0114 _tax_mask 와 같은 규칙).
 *   알 수 없는 날짜·금액·과세 구분은 짐작하지 않고 「넣지 않는 줄」로 이유와 함께 보여 준다.
 * - 쓰기: 홈택스 「전자세금계산서 일괄발급」 양식을 본뜬 초안 (A~BG 59칸). 주민번호는 넣지 않고 빈칸으로 둔다.
 */
import type { WorkBook } from "xlsx";
import { looksLikeHtml, parseHtmlTables } from "./bankExcel";
import type { TaxType } from "./taxType";

export type Direction = "sales" | "purchase";
export type DocKind = "세금계산서" | "계산서";
export type PartyNo = { type: "biz_no" | "resident_masked" | "other"; no: string | null };
export type Party = { id: PartyNo; sub: string | null; name: string; ceo: string | null; email: string | null };
export type HometaxItem = { item_date: string | null; name: string | null; spec: string | null; quantity: number | null; unit_price: number | null; supply_amount: number | null; vat_amount: number | null; note: string | null };
export type HometaxRow = {
  /** 엑셀 줄 번호 */
  line: number;
  confirmNum: string; writeDate: string; issueDate: string | null; sendDate: string | null;
  docKind: DocKind; taxType: TaxType; purpose: "영수" | "청구" | null; modified: boolean;
  supplier: Party; buyer: Party;
  supply: number; vat: number; total: number;
  raw: Record<string, string>; items: HometaxItem[];
  /** 주민번호를 가린 줄인지 */
  masked: boolean;
};
export type HometaxFile = {
  rows: HometaxRow[];
  /** 넣지 않는 줄과 이유 */
  skipped: { line: number; reason: string; sheet?: string }[];
  /** 파일 제목에 적힌 매출/매입 */
  titleDirection: Direction | null;
  /** 주민번호를 가린 계산서 수 (미리보기에서 확인) */
  maskedCount: number;
  fromDate: string | null; toDate: string | null;
  /** 시트가 여럿인 파일: 읽은 시트와 읽지 않은 시트 */
  sheetsRead: { name: string; count: number }[];
  sheetsSkipped: { name: string; reason: string }[];
};

/* ── 주민번호 가리기 ──────────────────────────────────────────── */

/** 6자리 + 7자리: 사이에 글자·숫자가 아닌 것이 3개까지 */
const RESIDENT = /(?<![0-9])([0-9]{6})[^0-9A-Za-z가-힣]{0,3}([0-9])[0-9]{6}(?![0-9])/g;
/** 숫자를 더 잘게 띄운 13자리: 앞이 생년월일 모양일 때만 (쉼표는 금액이라 빼고 본다) */
const LOOSE = new RegExp("(?<![0-9])[0-9]S[0-9]S(0S[1-9]|1S[0-2])S(0S[1-9]|[12]S[0-9]|3S[01])S[1-8](S[0-9]){6}(?![0-9])".replace(/S/g,"[^0-9A-Za-z가-힣,]{0,2}"), "g");
/** 글 속 주민번호 뒤 6자리를 가린다: 000000-0****** (잘게 띄운 것은 모두) */
export const maskResident = (s: string) => s.normalize("NFKC").replace(RESIDENT, "$1-$2******").replace(LOOSE, "******-*******");
export const hasResident = (s: string) => { const t = s.normalize("NFKC"); return new RegExp(RESIDENT.source).test(t) || new RegExp(LOOSE.source).test(t); };

/** 등록번호 칸: 10자리 사업자번호, 13자리(또는 이미 가린) 주민번호, 그 밖 */
export function partyNo(v: unknown): PartyNo {
  const s = String(v ?? "").normalize("NFKC").trim();
  const d = s.replace(/[^0-9*]/g, "");
  if (d.includes("*")) {
    if (d.length !== 13) return { type: "other", no: null }; // 어디까지 가렸는지 알 수 없어 남기지 않는다
    const front = /^(\d{6}|\d{2}\*{4})/.exec(d)?.[1] ?? "******";
    return { type: "resident_masked", no: `${front}-${/\d/.test(d[6]) ? d[6] : "*"}******` };
  }
  // 엑셀이 숫자로 바꾸면 앞자리 0 이 사라진다 (000101-3… → 1013…)
  if (d.length === 13 || (typeof v === "number" && d.length >= 11)) { const p = d.padStart(13, "0"); return { type: "resident_masked", no: `${p.slice(0, 6)}-${p[6]}******` }; }
  if (d.length === 10) return { type: "biz_no", no: d };
  return { type: "other", no: d.length > 10 ? null : s.slice(0, 20) || null };
}

export const bizDigits = (s: string | null | undefined) => { const d = String(s ?? "").replace(/\D/g, ""); return d.length === 10 ? d : null; };
export const fmtBizNo = (s: string | null | undefined) => { const d = bizDigits(s); return d ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : s ?? ""; };
/** 화면에만 보여 주는 파일 이름. 글자가 끼지 않은 숫자 10자리부터는 번호로 보고 가린다 (이름은 서버로 보내지 않는다) */
export const safeInvoiceFileName = (name: string) => name.normalize("NFKC").replace(/[0-9](?:[^0-9\p{L}]{0,3}[0-9]){9,}/gu, "번호").slice(0, 120);

/* ── 칸 읽기 ──────────────────────────────────────────────────── */

const text = (v: unknown) => maskResident((v == null ? "" : String(v)).replace(/\s+/g, " ").trim());
const key = (v: unknown) => String(v ?? "").normalize("NFKC").replace(/\s|\((원|KRW)\)|[*:₩()]/g, "");
const blank = (v: unknown) => /^-?$/.test(String(v ?? "").trim());
/** 금액 (원 단위): 비면 null, 소수점·글자·1,000억 이상이면 NaN. 반올림하지 않는다 */
function money(v: unknown): number | null {
  if (blank(v)) return null;
  let n: number;
  if (typeof v === "number") n = v;
  else {
    let s = String(v).normalize("NFKC").replace(/[,원₩\s]/g, "");
    if (/^\([^()-]+\)$/.test(s)) s = `-${s.slice(1, -1)}`;
    s = s.replace(/^[△▲−–]/, "-");
    n = /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }
  return Number.isInteger(n) && Math.abs(n) < 1e11 ? n : NaN;
}
/** 수량·단가: 비면 null, 못 읽거나 10억을 넘으면 NaN (주민번호는 앞자리 0 이 사라져도 10억이 넘는다) */
function qty(v: unknown): number | null {
  if (blank(v)) return null;
  const s = String(v).normalize("NFKC").replace(/[,\s]/g, ""), n = typeof v === "number" ? v : /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  return Math.abs(n) <= 1e9 ? Number(n.toFixed(6)) : NaN;
}
const pad = (n: number) => String(n).padStart(2, "0");
const DATE = [/^(20\d{2})(\d{2})(\d{2})$/, /^(20\d{2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\.?$/, /^(20\d{2})년\s*(\d{1,2})월\s*(\d{1,2})일$/];
/** 달력에 있는 날짜만 (2월 30일은 null). 뒤에는 시각만 붙을 수 있고 다른 글자가 붙으면 읽지 않는다 */
export function realDate(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((Math.floor(v) - 25569) * 86400_000)).toISOString().slice(0, 10);
  const s = String(v ?? "").trim().replace(/[T\s]+([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "");
  const m = DATE.map((re) => re.exec(s)).find(Boolean);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d.toISOString().slice(0, 10) : null;
}
/** 승인번호: 날짜 8자리 + 영문·숫자 16자리. 다른 모양이면 null */
export function confirmNo(v: unknown): string | null {
  const s = String(v ?? "").normalize("NFKC").replace(/[-\s]/g, "").toUpperCase();
  return /^20\d{6}[0-9A-Z]{16}$/.test(s) && realDate(s.slice(0, 8)) && !hasResident(s) ? s : null;
}

type Cols = Record<string, number>;
const SINGLE: Record<string, RegExp> = {
  write: /^(작성일자|작성일)$/, num: /^(국세청)?승인번호$/, issue: /^(발급일자|발급일|발행일자)$/, send: /^(전송일자|전송일|국세청전송일자)$/,
  total: /^(합계금액|합계|총금액)$/, supply: /^(공급가액|공급가액합계)$/, vat: /^(세액|세액합계|부가세)$/,
  cls: /^전자(세금)?계산서분류$|^(세금)?계산서분류$|^분류$/, kind: /^전자(세금)?계산서종류$|^(세금)?계산서종류$|^종류$/, way: /^발급유형$/, note: /^비고$/, purpose: /^영수\/?청구(구분)?$/,
  supplierEmail: /^공급자이메일$/, buyerEmail: /^공급받는자이메일1?$/,
  iDate: /^품목일자$/, iName: /^(품목명|품목)$/, iSpec: /^(품목)?규격$/, iQty: /^(품목)?수량$/, iPrice: /^(품목)?단가$/, iSupply: /^품목공급가액$/, iVat: /^품목세액$/, iNote: /^품목비고$/,
};
const PARTY: Record<string, RegExp> = { Sub: /종사업장번호$/, Name: /(상호|법인명)$/, Ceo: /(대표자명|대표자|성명)$/ };

/** 「종사업장번호·상호·대표자명」은 두 번 나온다: 공급자 등록번호 뒤는 공급자, 공급받는자 등록번호 뒤는 공급받는자 */
function findHeader(sheet: unknown[][]): { at: number; col: Cols; headKind: DocKind | null } | null {
  for (let i = 0; i < Math.min(sheet.length, 40); i++) {
    const cells = sheet[i] ?? [], keys = cells.map(key), col: Cols = {};
    let side = "";
    keys.forEach((k, j) => {
      if (!k) return;
      if (/^공급받는자(사업자)?(등록)?번호$|^공급받는자사업자등록번호$/.test(k)) { side = "buyer"; col.buyerNo ??= j; return; }
      if (/^공급자(사업자)?(등록)?번호$|^공급자사업자등록번호$/.test(k)) { side = "supplier"; col.supplierNo ??= j; return; }
      for (const [name, re] of Object.entries(SINGLE)) if (re.test(k)) { col[name] ??= j; return; }
      const s = k.startsWith("공급받는자") ? "buyer" : k.startsWith("공급자") ? "supplier" : side;
      if (s) for (const [name, re] of Object.entries(PARTY)) if (re.test(k)) { col[s + name] ??= j; return; }
    });
    if (col.num != null && col.write != null && col.supply != null && col.supplierNo != null && col.buyerNo != null) {
      // 「전자(세금)계산서」처럼 둘 다 가리키는 머리글로는 정하지 않는다
      const heads = cells.map((c) => String(c ?? "").normalize("NFKC").replace(/\s/g, ""));
      const tax = heads.some((h) => /^(전자)?세금계산서(분류|종류)/.test(h)), exempt = heads.some((h) => /^(전자)?계산서(분류|종류)/.test(h));
      return { at: i, col, headKind: tax === exempt ? null : tax ? "세금계산서" : "계산서" };
    }
  }
  return null;
}

/** 분류·종류 칸으로 과세 구분을 정한다. 근거가 모자라면 이유를 돌려준다 */
function classify(cls: string, kind: string, hasCls: boolean, headKind: DocKind | null): { docKind: DocKind; taxType: TaxType } | string {
  const said: DocKind | null = /세금계산서/.test(cls) ? "세금계산서" : /계산서/.test(cls) ? "계산서" : null;
  if (hasCls && !said) return "분류를 몰라서 세금계산서인지 계산서(면세)인지 알 수 없어요";
  const docKind = said ?? headKind;
  if (!docKind) return "분류 칸이 없어서 세금계산서인지 계산서(면세)인지 알 수 없어요";
  if (docKind === "계산서") return /영세/.test(kind) ? "계산서(면세)인데 종류가 영세율이에요" : { docKind, taxType: "면세" };
  if (/면세/.test(kind)) return "세금계산서인데 종류가 면세예요";
  return { docKind, taxType: /영세/.test(kind) ? "영세" : "과세" };
}
/** 세액이 그 과세 구분에 맞는지. 빈칸을 0 으로 짐작하지 않는다 (영세율·면세만 빈칸 = 0) */
function vatOf(v: number | null, supply: number, t: TaxType): number | string {
  if (Number.isNaN(v)) return "세액을 읽지 못했어요 (원 단위 숫자여야 해요)";
  if (t !== "과세") return v ? `${t === "영세" ? "영세율" : "면세"}인데 세액이 있어요` : 0;
  if (v == null) return "과세인데 세액이 비어 있어요";
  if (v === 0 && Math.abs(supply) >= 10) return "과세인데 세액이 0원이에요. 영세율인지 확인해 주세요";
  if (v * supply < 0 || Math.abs(v) > Math.abs(supply)) return "세액이 공급가액과 맞지 않아요";
  return v;
}

/** 같은 승인번호가 정말 같은 계산서인지 견줄 때 쓴다 (품목만 다른 줄은 한 장으로 합친다) */
const identity = (r: HometaxRow) => JSON.stringify([r.writeDate, r.docKind, r.taxType, r.supply, r.vat, r.total, ...[r.supplier, r.buyer].flatMap((p) => [p.id.no, p.sub, p.name])]);
const finish = (rows: HometaxRow[]) => {
  const dates = rows.map((r) => r.writeDate).sort();
  return { rows, maskedCount: rows.filter((r) => r.masked).length, fromDate: dates[0] ?? null, toDate: dates[dates.length - 1] ?? null };
};

export function parseHometaxSheet(sheet: unknown[][], sheetName = ""): HometaxFile {
  const head = findHeader(sheet);
  if (!head) throw new Error("세금계산서 목록을 찾지 못했어요. 홈택스 「전자(세금)계산서 목록조회」에서 「엑셀 내려받기」로 받은 파일인지 확인해 주세요.");
  const { at, col, headKind } = head;
  const cell = (r: unknown[], k: string) => (col[k] == null ? null : r[col[k]]);
  const str = (r: unknown[], k: string) => text(cell(r, k)) || null;
  const party = (r: unknown[], s: "supplier" | "buyer"): Party => ({
    id: partyNo(cell(r, `${s}No`)), sub: str(r, `${s}Sub`), name: str(r, `${s}Name`) ?? "", ceo: str(r, `${s}Ceo`), email: str(r, `${s}Email`),
  });
  const skipped: HometaxFile["skipped"] = [], byNum = new Map<string, HometaxRow>(), clash = new Set<string>();
  for (let i = at + 1; i < sheet.length; i++) {
    const r = sheet[i] ?? [], line = i + 1;
    if (!r.some((c) => String(c ?? "").trim())) continue;
    const supply = money(cell(r, "supply"));
    if (!String(cell(r, "num") ?? "").trim() && (supply == null || r.some((c) => /합계|소계|총계/.test(String(c ?? ""))))) continue; // 합계·안내 줄
    const skip = (reason: string) => { skipped.push({ line, reason }); };
    const num = confirmNo(cell(r, "num"));
    if (!num) { skip("승인번호가 홈택스 승인번호 24자리 모양이 아니에요"); continue; }
    const writeDate = realDate(cell(r, "write"));
    if (!writeDate) { skip("작성일자를 읽지 못했어요"); continue; }
    const [issueDate, sendDate] = [realDate(cell(r, "issue")), realDate(cell(r, "send"))];
    if ((!issueDate && !blank(cell(r, "issue"))) || (!sendDate && !blank(cell(r, "send")))) { skip("발급일자나 전송일자를 읽지 못했어요"); continue; }
    if (supply == null || Number.isNaN(supply)) { skip("공급가액을 읽지 못했어요 (원 단위 숫자여야 해요)"); continue; }
    const cls = str(r, "cls") ?? "", kindText = str(r, "kind") ?? "", way = str(r, "way");
    const type = classify(cls, kindText, col.cls != null, headKind);
    if (typeof type === "string") { skip(type); continue; }
    if (col.vat == null && type.taxType === "과세") { skip("세액 칸이 없는 파일이라 부가세를 알 수 없어요"); continue; }
    const vat = vatOf(money(cell(r, "vat")), supply, type.taxType);
    if (typeof vat === "string") { skip(vat); continue; }
    if (col.total != null && money(cell(r, "total")) !== supply + vat) { skip("공급가액 + 세액이 합계금액과 달라요"); continue; }
    const item: HometaxItem = {
      item_date: realDate(cell(r, "iDate")), name: str(r, "iName"), spec: str(r, "iSpec"), quantity: qty(cell(r, "iQty")), unit_price: qty(cell(r, "iPrice")),
      supply_amount: money(cell(r, "iSupply")), vat_amount: money(cell(r, "iVat")), note: str(r, "iNote"),
    };
    const nums = [item.quantity, item.unit_price, item.supply_amount, item.vat_amount];
    if (nums.some((n) => Number.isNaN(n)) || [item.supply_amount, item.vat_amount].some((n) => Math.abs(n ?? 0) > Math.max(Math.abs(supply), 1e9))) {
      skip("품목 수량·단가·금액이 이상해요. 다른 번호가 들어간 것은 아닌지 확인해 주세요"); continue;
    }
    const purpose = str(r, "purpose") ?? "";
    const row: HometaxRow = {
      line, confirmNum: num, writeDate, issueDate, sendDate, ...type, purpose: /영수/.test(purpose) ? "영수" : /청구/.test(purpose) ? "청구" : null,
      // 양수로 발급한 수정세금계산서는 분류가 아니라 종류·발급유형에만 「수정」이라고 적히기도 한다
      modified: /수정/.test(`${cls} ${kindText} ${way ?? ""}`) || supply < 0, supplier: party(r, "supplier"), buyer: party(r, "buyer"), supply, vat, total: supply + vat,
      raw: Object.fromEntries([["분류", cls], ["종류", kindText], ["발급유형", way], ["비고", str(r, "note")]].filter((x): x is [string, string] => !!x[1])), items: item.name || item.supply_amount ? [item] : [], masked: false,
    };
    row.masked = [row.supplier, row.buyer].some((p) => p.id.type === "resident_masked") || r.some((c) => hasResident(String(c ?? "")));
    const seen = byNum.get(num);
    if (clash.has(num) || (seen && identity(seen) !== identity(row))) {
      // 어느 줄이 맞는지 알 수 없으므로 둘 다 넣지 않는다
      const why = "같은 승인번호인데 작성일·거래처·금액이 다른 줄이 있어요";
      if (seen) { skipped.push({ line: seen.line, reason: why }); byNum.delete(num); }
      clash.add(num); skip(why);
    } else if (seen) { seen.items.push(...row.items); seen.masked ||= row.masked; } // 품목 줄이 이어진 것
    else byNum.set(num, row);
  }
  const title = [sheetName, ...sheet.slice(0, at).flatMap((r) => (r ?? []).map((c) => String(c ?? "")))].join(" ");
  const s = /매출/.test(title), p = /매입/.test(title), done = finish([...byNum.values()]);
  return { ...done, skipped: skipped.sort((a, b) => a.line - b.line), titleDirection: s === p ? null : s ? "sales" : "purchase", sheetsRead: [{ name: sheetName, count: done.rows.length }], sheetsSkipped: [] };
}

/** 여러 시트를 하나로: 같은 계산서는 한 번만, 내용이 다르면 둘 다 뺀다. 매출·매입이 섞인 파일은 첫 시트 쪽만 읽고 나머지는 알려 준다 */
export function parseHometaxSheets(sheets: { name: string; rows: unknown[][] }[]): HometaxFile {
  const parts: { name: string; f: HometaxFile }[] = [], sheetsSkipped: HometaxFile["sheetsSkipped"] = [];
  let err: unknown = null;
  for (const { name, rows } of sheets) {
    if (!rows.some((r) => r?.some((c) => String(c ?? "").trim()))) { sheetsSkipped.push({ name, reason: "빈 시트예요" }); continue; }
    try {
      const f = parseHometaxSheet(rows, name), first = parts.find((x) => x.f.titleDirection)?.f.titleDirection;
      if (first && f.titleDirection && f.titleDirection !== first) sheetsSkipped.push({ name, reason: `${f.titleDirection === "sales" ? "매출" : "매입"} 목록이라 따로 올려야 해요` });
      else parts.push({ name, f });
    } catch (e) { err ??= e; sheetsSkipped.push({ name, reason: "세금계산서 목록이 아니에요" }); }
  }
  if (!parts.length) throw err ?? new Error("파일에 세금계산서가 없어요.");
  const many = parts.length > 1, skipped = parts.flatMap(({ name, f }) => f.skipped.map((s) => (many ? { ...s, sheet: name } : s)));
  const by = new Map<string, { row: HometaxRow; name: string }>(), clash = new Set<string>();
  for (const { name, f } of parts) for (const row of f.rows) {
    const old = by.get(row.confirmNum), say = (line: number, sheet: string, reason: string) => skipped.push({ line, sheet, reason });
    if (clash.has(row.confirmNum) || (old && identity(old.row) !== identity(row))) {
      const why = "다른 시트에 승인번호가 같은데 내용이 다른 계산서가 있어요";
      if (old) { say(old.row.line, old.name, why); by.delete(row.confirmNum); }
      clash.add(row.confirmNum); say(row.line, name, why);
    } else if (old) say(row.line, name, `「${old.name}」 시트에도 있는 계산서라 한 번만 넣어요`);
    else by.set(row.confirmNum, { row, name });
  }
  const kept = [...by.values()];
  return {
    ...finish(kept.map((x) => x.row)), skipped, titleDirection: parts.find((x) => x.f.titleDirection)?.f.titleDirection ?? null,
    sheetsRead: parts.map(({ name }) => ({ name, count: kept.filter((x) => x.name === name).length })), sheetsSkipped,
  };
}

/** 이름만 .xls 인 HTML 표면 글로 바꿔 준다. 엑셀 라이브러리에 맡기면 24자리 승인번호와 앞자리 0 이 숫자로 바뀌어 깨진다 */
function htmlOf(buf: ArrayBuffer): string | null {
  const bytes = new Uint8Array(buf), ascii = new TextDecoder("latin1").decode(bytes.slice(0, 2048)).replace(/^\u00EF\u00BB\u00BF/, "");
  if (!looksLikeHtml(ascii)) return null;
  const said = /charset\s*=\s*["']?([\w-]+)/i.exec(ascii)?.[1];
  for (const enc of [said, "utf-8", "euc-kr"]) if (enc) try { return new TextDecoder(enc, { fatal: true }).decode(bytes); } catch { /* 다음 글자표로 */ }
  throw new Error("파일의 글자를 읽지 못했어요. 홈택스에서 다시 받거나 엑셀에서 .xlsx로 저장해 올려 주세요.");
}

/** 파일 → 줄. xlsx 는 눌렀을 때만 내려받는다 */
export async function readHometaxFile(file: File): Promise<HometaxFile> {
  const buf = await file.arrayBuffer(), html = htmlOf(buf);
  let sheets: { name: string; rows: unknown[][] }[];
  if (html != null) sheets = [{ name: "", rows: parseHtmlTables(html) }];
  else {
    const XLSX = await import("xlsx");
    let wb: WorkBook;
    try { wb = XLSX.read(buf, { type: "array" }); } catch {
      throw new Error("파일을 열지 못했어요. 비밀번호가 걸린 파일이면 비밀번호 없이 다시 받아 주세요.");
    }
    // 빈 줄도 남겨야 엑셀에서 보이는 줄 번호와 같다
    sheets = wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }) as unknown[][] }));
  }
  const f = parseHometaxSheets(sheets);
  if (!f.rows.length && !f.skipped.length) throw new Error("파일에 세금계산서가 없어요.");
  return f;
}

/* ── 어느 사업장의 매출·매입인지 ─────────────────────────────── */

export type TaxCompany = {
  id: string; company_name: string; business_number: string | null; sub_business_no?: string | null; ceo_name?: string | null; address?: string | null;
  biz_type?: string | null; biz_class?: string | null; tax_email?: string | null; entity_type?: string | null;
};

const ours = (p: Party, companies: TaxCompany[]) => p.id.type === "biz_no" && companies.some((c) => bizDigits(c.business_number) === p.id.no);

/** 사업자 관리(우리 사업장)의 번호가 공급자 쪽에 더 많으면 매출, 공급받는자 쪽에 더 많으면 매입. 같으면 모른다 */
export function directionByNumbers(rows: HometaxRow[], companies: TaxCompany[]): Direction | null {
  const sup = rows.filter((r) => ours(r.supplier, companies)).length, buy = rows.filter((r) => ours(r.buyer, companies)).length;
  return sup === buy ? null : sup > buy ? "sales" : "purchase";
}

/** 우리 번호가 공급자 쪽이면 매출, 공급받는자 쪽이면 매입. 번호로 모르면 파일 제목, 그래도 모르면 늘 같은 쪽이 우리 */
export function guessDirection(f: Pick<HometaxFile, "rows" | "titleDirection">, companies: TaxCompany[]): Direction | null {
  const byNo = directionByNumbers(f.rows, companies);
  if (byNo) return byNo;
  if (f.titleDirection) return f.titleDirection;
  const kinds = (side: "supplier" | "buyer") => new Set(f.rows.map((r) => r[side].id.no)).size;
  if (kinds("supplier") === 1 && kinds("buyer") > 1) return "sales";
  if (kinds("buyer") === 1 && kinds("supplier") > 1) return "purchase";
  return null;
}

/** 우리 쪽 번호 + 종사업장번호별 묶음. 사업장을 못 찾으면 companyId 가 null 이고 problem 에 고칠 방법이 있다 (직접 고르지 못한다) */
export type OwnGroup = { key: string; bizNo: string | null; sub: string | null; name: string; count: number; companyId: string | null; problem: string | null };
export const ownSide = (r: HometaxRow, d: Direction) => (d === "sales" ? r.supplier : r.buyer);
export const otherSide = (r: HometaxRow, d: Direction) => (d === "sales" ? r.buyer : r.supplier);
export const ownKey = (p: Party) => `${p.id.no ?? ""}|${p.sub ?? ""}`;
const subNo = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "").replace(/^0+/, "");

/** 서버(upsert_hometax_invoices)와 같은 규칙: 사업자번호가 같아야 하고, 번호를 여럿이 쓰거나 종사업장번호를 적어 둔 곳이면 그것도 같아야 한다 */
function findCompany(p: Party, companies: TaxCompany[]): { id: string | null; problem: string | null } {
  if (p.id.type !== "biz_no") return { id: null, problem: "우리 쪽 칸에 사업자번호가 없어요. 매출·매입을 바르게 골랐는지 확인하거나 홈택스에서 다시 받은 파일로 올려 주세요." };
  const same = companies.filter((c) => bizDigits(c.business_number) === p.id.no);
  if (!same.length) return { id: null, problem: "우리 사업장 번호가 아니에요. 매출·매입이 반대로 골라졌을 수 있어요. 우리 사업장이 맞다면 견적서 관리 → 사업자 관리(우리 사업장)에 이 번호를 적어 주세요. 거래처는 사업자 관리가 아니라 업체관리에 있어요." };
  const hit = same.filter((c) => subNo(c.sub_business_no) === subNo(p.sub) || (same.length === 1 && !subNo(c.sub_business_no)));
  return hit.length === 1 ? { id: hit[0].id, problem: null } : { id: null, problem: "종사업장번호가 맞는 사업장이 없어요. 견적서 관리 → 사업자 관리의 종사업장번호를 확인하고 다시 올려 주세요." };
}

export function ownGroups(rows: HometaxRow[], d: Direction, companies: TaxCompany[]): OwnGroup[] {
  const m = new Map<string, OwnGroup>();
  for (const r of rows) {
    const p = ownSide(r, d), k = ownKey(p), g = m.get(k);
    if (g) { g.count++; continue; }
    const { id, problem } = findCompany(p, companies);
    m.set(k, { key: k, bizNo: p.id.type === "biz_no" ? p.id.no : null, sub: p.sub, name: p.name, count: 1, companyId: id, problem });
  }
  return [...m.values()];
}

/** 이미 있는 계산서와 맞춰 본 결과: 새로 / 이미 있음 / 반대쪽만 있음(우리 사업장끼리, 새로 넣음) / 다른 사업장에 같은 방향으로 있음(넣지 않음) */
export type UploadState = "new" | "duplicate" | "internal" | "conflict";
export type ExistingInvoice = { nts_confirm_num: string; direction: string; company_id: string };
export function uploadState(row: Pick<HometaxRow, "confirmNum">, d: Direction, companyId: string | null, existing: Map<string, ExistingInvoice[]>): UploadState {
  const olds = existing.get(row.confirmNum) ?? [], same = olds.filter((e) => e.direction === d);
  if (same.some((e) => e.company_id === companyId)) return "duplicate";
  return same.length ? "conflict" : olds.length ? "internal" : "new";
}

/** upsert_hometax_invoices 에 보내는 모양 */
export function toInvoiceRows(rows: HometaxRow[], d: Direction, companyOf: Record<string, string | null>) {
  return rows.map((r) => {
    const own = ownSide(r, d), o = otherSide(r, d);
    return {
      company_id: companyOf[ownKey(own)] ?? null, own_biz_no: own.id.type === "biz_no" ? own.id.no : null, own_sub_no: own.sub, doc_kind: r.docKind, direction: d, tax_type: r.taxType,
      nts_confirm_num: r.confirmNum, write_date: r.writeDate, issue_date: r.issueDate, nts_send_date: r.sendDate, purpose_type: r.purpose,
      counterparty_biz_no: o.id.no, counterparty_name: o.name || o.ceo || "(상호 없음)", counterparty_ceo: o.ceo, counterparty_email: o.email,
      supply_amount: r.supply, vat_amount: r.vat, total_amount: r.total, is_modified: r.modified, raw_summary: o.sub ? { ...r.raw, 종사업장번호: o.sub } : r.raw, items: r.items,
    };
  });
}

/* ── 홈택스 일괄발급 초안 엑셀 ─────────────────────────────────── */

export type IssueDraft = { customerId: string; name: string; bizNo: string | null; address: string | null; email: string | null; taxType: "과세" | "영세"; supply: number; vat: number };
export type IssueOptions = { writeDate: string; itemName: string; purpose: "영수" | "청구" };

const ITEM_HEAD = (n: number) => [`일자${n}\n(2자리, 작성년월 제외)`, `품목${n}`, `규격${n}`, `수량${n}`, `단가${n}`, `공급가액${n}`, `세액${n}`, `품목비고${n}`];
export const ISSUE_HEADERS = [
  "전자(세금)계산서 종류\n(01:일반, 02:영세율)", "작성일자", "공급자 등록번호\n(\"-\" 없이 입력)", "공급자\n종사업장번호", "공급자 상호", "공급자 성명", "공급자 사업장주소", "공급자 업태", "공급자 종목", "공급자 이메일",
  "공급받는자 등록번호\n(\"-\" 없이 입력)", "공급받는자\n종사업장번호", "공급받는자 상호", "공급받는자 성명", "공급받는자 사업장주소", "공급받는자 업태", "공급받는자 종목", "공급받는자 이메일1", "공급받는자 이메일2",
  "공급가액\n합계", "세액\n합계", "비고", ...ITEM_HEAD(1), ...ITEM_HEAD(2), ...ITEM_HEAD(3), ...ITEM_HEAD(4), "현금", "수표", "어음", "외상미수금", "영수(01),\n청구(02)",
];
/** 홈택스 100건 양식: 머리글 6행, 자료 7행부터 */
export const ISSUE_HEADER_ROW = 6;
export const ISSUE_PER_FILE = 100;
const MAX = { name: 70, address: 150, email: 40 };

export function issueProblems(c: TaxCompany | null, drafts: IssueDraft[], o: IssueOptions): string[] {
  const out: string[] = [];
  if (!c) out.push("발급할 사업장을 골라 주세요");
  else {
    const miss = [!bizDigits(c.business_number) && "사업자번호", !c.ceo_name?.trim() && "대표자명", !c.address?.trim() && "주소"].filter(Boolean);
    if (miss.length) out.push(`사업자 관리에서 「${c.company_name}」의 ${miss.join("·")}를 적어 주세요`);
  }
  if (!drafts.length) out.push("발급할 고객을 골라 주세요");
  if (!realDate(o.writeDate)) out.push("작성일자를 확인해 주세요");
  if (!o.itemName.trim()) out.push("품목 이름을 적어 주세요");
  return out;
}
/** 상호·주소·이메일이 길어 엑셀에서 뒤가 잘리는 고객 (조용히 자르지 않고 알려 준다) */
export const issueCuts = (drafts: IssueDraft[]) => drafts.filter((d) => (Object.keys(MAX) as (keyof typeof MAX)[]).some((k) => (d[k] ?? "").trim().length > MAX[k])).map((d) => d.name);

export function issueRow(c: TaxCompany, d: IssueDraft, o: IssueOptions): (string | number)[] {
  const s = (v: string | null | undefined, max: number) => maskResident(v ?? "").trim().slice(0, max);
  const blankItem = Array<string>(8).fill("");
  return [
    d.taxType === "영세" ? "02" : "01", o.writeDate.replace(/-/g, ""), bizDigits(c.business_number) ?? "", s(c.sub_business_no, 4), s(c.company_name, 70), s(c.ceo_name, 30), s(c.address, 150), s(c.biz_type, 40), s(c.biz_class, 40), s(c.tax_email, 40),
    bizDigits(d.bizNo) ?? "", "", s(d.name, MAX.name), s(d.name, 30), s(d.address, MAX.address), "", "", s(d.email, MAX.email), "",
    d.supply, d.vat, "", o.writeDate.slice(8, 10), s(o.itemName, 100), "", "", "", d.supply, d.vat, "", ...blankItem, ...blankItem, ...blankItem,
    "", "", "", "", o.purpose === "영수" ? "01" : "02",
  ];
}

/** 일괄발급 초안 파일들 (100건씩). XLSX 는 부르는 쪽이 넘긴다 */
export function buildHometaxIssueWorkbook(XLSX: typeof import("xlsx"), c: TaxCompany, drafts: IssueDraft[], o: IssueOptions): WorkBook[] {
  const books: WorkBook[] = [];
  for (let i = 0; i < drafts.length; i += ISSUE_PER_FILE) {
    const aoa: (string | number)[][] = [["엑셀 업로드 양식(전자세금계산서-일반(영세율))"], [], [], [], [], ISSUE_HEADERS, ...drafts.slice(i, i + ISSUE_PER_FILE).map((d) => issueRow(c, d, o))];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = ISSUE_HEADERS.map((h) => ({ wch: Math.min(24, Math.max(10, h.split("\n")[0].length * 2)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "엑셀업로드양식");
    books.push(wb);
  }
  return books;
}
