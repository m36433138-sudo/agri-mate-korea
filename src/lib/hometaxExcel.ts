/**
 * 홈택스 「전자(세금)계산서 목록조회」 엑셀 ↔ CSGM.
 *
 * - 읽기: 파일은 브라우저에서만 읽고, 주민등록번호 13자리는 읽는 즉시 가린다(서버 0111 _tax_mask 와 같은 규칙).
 * - 쓰기: 홈택스 「전자세금계산서 일괄발급」 양식 (A~BG 59칸). 주민번호는 넣지 않고 빈칸으로 둔다.
 */
import type { WorkBook } from "xlsx";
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
};
export type HometaxFile = {
  rows: HometaxRow[];
  /** 못 읽은 줄과 이유 */
  skipped: { line: number; reason: string }[];
  /** 파일 제목에 적힌 매출/매입 */
  titleDirection: Direction | null;
  /** 가린 주민번호 수 (미리보기에서 확인) */
  maskedCount: number;
  fromDate: string | null; toDate: string | null;
};

/* ── 주민번호 가리기 ──────────────────────────────────────────── */

const RESIDENT = /(?<![0-9])([0-9]{6})[-–—.·\s]{0,3}([0-9])[0-9]{6}(?![0-9])/g;
/** 글 속 주민번호 뒤 6자리를 가린다: 000000-0****** */
export const maskResident = (s: string) => s.normalize("NFKC").replace(RESIDENT, "$1-$2******");
export const hasResident = (s: string) => new RegExp(RESIDENT.source).test(s.normalize("NFKC"));

/** 등록번호 칸: 10자리 사업자번호, 13자리(또는 이미 가린) 주민번호, 그 밖 */
export function partyNo(v: unknown): PartyNo {
  const s = String(v ?? "").normalize("NFKC").trim();
  const d = s.replace(/[^0-9*]/g, "");
  if (d.includes("*")) {
    if (d.length !== 13) return { type: "other", no: d.slice(0, 20) };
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
/** 홈택스가 파일 이름에 사업자번호를 넣는 일이 있어 가리고 남긴다 */
export const safeInvoiceFileName = (name: string) => name.replace(/\d[\d-]{8,}\d/g, (m) => (m.replace(/\D/g, "").length >= 10 ? "번호" : m)).slice(0, 120);

/* ── 칸 읽기 ──────────────────────────────────────────────────── */

const text = (v: unknown) => maskResident((v == null ? "" : String(v)).replace(/\s+/g, " ").trim());
const key = (v: unknown) => String(v ?? "").normalize("NFKC").replace(/\s|\((원|KRW)\)|[*:₩()]/g, "");
function money(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v) : null;
  let s = String(v ?? "").normalize("NFKC").replace(/[,원₩\s]/g, "");
  if (/^\(.+\)$/.test(s)) s = `-${s.slice(1, -1)}`;
  s = s.replace(/^[△▲−–]/, "-");
  return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(Number(s)) : null;
}
function qty(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v ?? "").replace(/[,\s]/g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}
const pad = (n: number) => String(n).padStart(2, "0");
/** 달력에 있는 날짜만 (2월 30일 같은 것은 null) */
export function realDate(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((Math.floor(v) - 25569) * 86400_000)).toISOString().slice(0, 10);
  const m = /^(20\d{2})[-./년]?\s*(\d{1,2})[-./월]?\s*(\d{1,2})(?!\d)/.exec(String(v ?? "").trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d.toISOString().slice(0, 10) : null;
}

type Cols = Record<string, number>;
const SINGLE: Record<string, RegExp> = {
  write: /^(작성일자|작성일)$/, num: /^(국세청)?승인번호$/, issue: /^(발급일자|발급일|발행일자)$/, send: /^(전송일자|전송일|국세청전송일자)$/,
  total: /^(합계금액|합계|총금액)$/, supply: /^(공급가액|공급가액합계)$/, vat: /^(세액|세액합계|부가세)$/,
  cls: /^전자(세금)?계산서분류$|^분류$/, kind: /^전자(세금)?계산서종류$|^종류$/, way: /^발급유형$/, note: /^비고$/, purpose: /^영수\/?청구(구분)?$/,
  supplierEmail: /^공급자이메일$/, buyerEmail: /^공급받는자이메일1?$/,
  iDate: /^품목일자$/, iName: /^(품목명|품목)$/, iSpec: /^(품목)?규격$/, iQty: /^(품목)?수량$/, iPrice: /^(품목)?단가$/, iSupply: /^품목공급가액$/, iVat: /^품목세액$/, iNote: /^품목비고$/,
};
const PARTY: Record<string, RegExp> = { Sub: /종사업장번호$/, Name: /(상호|법인명)$/, Ceo: /(대표자명|대표자|성명)$/ };

/** 「종사업장번호·상호·대표자명」은 두 번 나온다: 공급자 등록번호 뒤는 공급자, 공급받는자 등록번호 뒤는 공급받는자 */
function findHeader(sheet: unknown[][]): { at: number; col: Cols; taxHeader: boolean } | null {
  for (let i = 0; i < Math.min(sheet.length, 40); i++) {
    const keys = (sheet[i] ?? []).map(key), col: Cols = {};
    let side = "";
    keys.forEach((k, j) => {
      if (!k) return;
      if (/^공급받는자(사업자)?(등록)?번호$|^공급받는자사업자등록번호$/.test(k)) { side = "buyer"; col.buyerNo ??= j; return; }
      if (/^공급자(사업자)?(등록)?번호$|^공급자사업자등록번호$/.test(k)) { side = "supplier"; col.supplierNo ??= j; return; }
      for (const [name, re] of Object.entries(SINGLE)) if (re.test(k)) { col[name] ??= j; return; }
      const s = k.startsWith("공급받는자") ? "buyer" : k.startsWith("공급자") ? "supplier" : side;
      if (s) for (const [name, re] of Object.entries(PARTY)) if (re.test(k)) { col[s + name] ??= j; return; }
    });
    if (col.num != null && col.write != null && col.supply != null && col.supplierNo != null && col.buyerNo != null) return { at: i, col, taxHeader: keys.some((k) => k.startsWith("전자세금계산서")) };
  }
  return null;
}

export function parseHometaxSheet(sheet: unknown[][], sheetName = ""): HometaxFile {
  const head = findHeader(sheet);
  if (!head) throw new Error("세금계산서 목록을 찾지 못했어요. 홈택스 「전자(세금)계산서 목록조회」에서 「엑셀 내려받기」로 받은 파일인지 확인해 주세요.");
  const { at, col, taxHeader } = head;
  const cell = (r: unknown[], k: string) => (col[k] == null ? null : r[col[k]]);
  const str = (r: unknown[], k: string) => text(cell(r, k)) || null;
  const party = (r: unknown[], s: "supplier" | "buyer"): Party => ({
    id: partyNo(cell(r, `${s}No`)), sub: str(r, `${s}Sub`), name: str(r, `${s}Name`) ?? "", ceo: str(r, `${s}Ceo`), email: str(r, `${s}Email`),
  });
  const skipped: HometaxFile["skipped"] = [], byNum = new Map<string, HometaxRow>();
  let maskedCount = 0;
  for (let i = at + 1; i < sheet.length; i++) {
    const r = sheet[i] ?? [], line = i + 1;
    if (!r.some((c) => String(c ?? "").trim())) continue;
    const num = String(cell(r, "num") ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
    const supply = money(cell(r, "supply"));
    if (!num && (supply == null || r.some((c) => /합계|소계|총계/.test(String(c ?? ""))))) continue; // 합계·안내 줄
    const skip = (reason: string) => { skipped.push({ line, reason }); };
    if (num.length !== 24) { skip("승인번호가 24자리가 아니에요"); continue; }
    const writeDate = realDate(cell(r, "write"));
    if (!writeDate) { skip("작성일자를 읽지 못했어요"); continue; }
    if (supply == null) { skip("공급가액을 읽지 못했어요"); continue; }
    const cls = str(r, "cls") ?? "", kindText = str(r, "kind") ?? "";
    const docKind: DocKind = /세금계산서/.test(cls) || (!/계산서/.test(cls) && taxHeader) ? "세금계산서" : "계산서";
    const taxType: TaxType = docKind === "계산서" ? "면세" : /영세/.test(kindText) ? "영세" : "과세";
    const vatCell = cell(r, "vat"), vat = String(vatCell ?? "").trim() === "" ? 0 : money(vatCell);
    if (vat == null) { skip("세액을 읽지 못했어요"); continue; }
    if (taxType !== "과세" && vat !== 0) { skip(`${taxType === "영세" ? "영세율" : "면세"}인데 세액이 있어요`); continue; }
    const total = col.total == null ? supply + vat : money(cell(r, "total"));
    if (total !== supply + vat) { skip("공급가액 + 세액이 합계금액과 달라요"); continue; }
    const item: HometaxItem = {
      item_date: realDate(cell(r, "iDate")), name: str(r, "iName"), spec: str(r, "iSpec"), quantity: qty(cell(r, "iQty")), unit_price: qty(cell(r, "iPrice")),
      supply_amount: money(cell(r, "iSupply")), vat_amount: money(cell(r, "iVat")), note: str(r, "iNote"),
    };
    const items = item.name || item.supply_amount ? [item] : [];
    const seen = byNum.get(num);
    if (seen) { // 같은 승인번호가 또 나오면 품목 줄이 이어진 것
      if (seen.total === total) seen.items.push(...items); else skip("같은 승인번호인데 금액이 달라요");
      continue;
    }
    const row: HometaxRow = {
      line, confirmNum: num, writeDate, issueDate: realDate(cell(r, "issue")), sendDate: realDate(cell(r, "send")), docKind, taxType,
      purpose: /영수/.test(str(r, "purpose") ?? "") ? "영수" : /청구/.test(str(r, "purpose") ?? "") ? "청구" : null,
      modified: /수정/.test(cls) || supply < 0, supplier: party(r, "supplier"), buyer: party(r, "buyer"), supply, vat, total,
      raw: Object.fromEntries([["분류", cls], ["종류", kindText], ["발급유형", str(r, "way")], ["비고", str(r, "note")]].filter((x): x is [string, string] => !!x[1])), items,
    };
    if ([row.supplier, row.buyer].some((p) => p.id.type === "resident_masked")) maskedCount++;
    byNum.set(num, row);
  }
  const title = [sheetName, ...sheet.slice(0, at).flatMap((r) => (r ?? []).map((c) => String(c ?? "")))].join(" ");
  const s = /매출/.test(title), p = /매입/.test(title);
  const rows = [...byNum.values()], dates = rows.map((r) => r.writeDate).sort();
  return { rows, skipped, titleDirection: s === p ? null : s ? "sales" : "purchase", maskedCount, fromDate: dates[0] ?? null, toDate: dates[dates.length - 1] ?? null };
}

/** 파일 → 줄. xlsx 는 눌렀을 때만 내려받는다 */
export async function readHometaxFile(file: File): Promise<HometaxFile> {
  const XLSX = await import("xlsx");
  let wb: WorkBook;
  try { wb = XLSX.read(await file.arrayBuffer(), { type: "array" }); } catch {
    throw new Error("파일을 열지 못했어요. 비밀번호가 걸린 파일이면 비밀번호 없이 다시 받아 주세요.");
  }
  let err: unknown = null;
  for (const name of wb.SheetNames) {
    try {
      const r = parseHometaxSheet(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null }) as unknown[][], name);
      if (r.rows.length || r.skipped.length) return r;
    } catch (e) { err = e; }
  }
  throw err ?? new Error("파일에 세금계산서가 없어요.");
}

/* ── 어느 사업장의 매출·매입인지 ─────────────────────────────── */

export type TaxCompany = {
  id: string; company_name: string; business_number: string | null; sub_business_no?: string | null; ceo_name?: string | null; address?: string | null;
  biz_type?: string | null; biz_class?: string | null; tax_email?: string | null; entity_type?: string | null;
};

const ours = (p: Party, companies: TaxCompany[]) => p.id.type === "biz_no" && companies.some((c) => bizDigits(c.business_number) === p.id.no);

/** 우리 번호가 공급자 쪽이면 매출, 공급받는자 쪽이면 매입. 번호로 모르면 파일 제목, 그래도 모르면 늘 같은 쪽이 우리 */
export function guessDirection(f: Pick<HometaxFile, "rows" | "titleDirection">, companies: TaxCompany[]): Direction | null {
  const sup = f.rows.filter((r) => ours(r.supplier, companies)).length, buy = f.rows.filter((r) => ours(r.buyer, companies)).length;
  if (sup !== buy) return sup > buy ? "sales" : "purchase";
  if (f.titleDirection) return f.titleDirection;
  const kinds = (side: "supplier" | "buyer") => new Set(f.rows.map((r) => r[side].id.no)).size;
  if (kinds("supplier") === 1 && kinds("buyer") > 1) return "sales";
  if (kinds("buyer") === 1 && kinds("supplier") > 1) return "purchase";
  return null;
}

/** 우리 쪽 번호 + 종사업장번호별 묶음. 번호가 같은 사업장이 여럿이면(본점·지점) 종사업장번호로 가린다 */
export type OwnGroup = { key: string; bizNo: string | null; sub: string | null; name: string; count: number; companyId: string | null };
export const ownSide = (r: HometaxRow, d: Direction) => (d === "sales" ? r.supplier : r.buyer);
export const otherSide = (r: HometaxRow, d: Direction) => (d === "sales" ? r.buyer : r.supplier);
export const ownKey = (p: Party) => `${p.id.no ?? ""}|${p.sub ?? ""}`;
const subNo = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "").replace(/^0+/, "");

export function ownGroups(rows: HometaxRow[], d: Direction, companies: TaxCompany[]): OwnGroup[] {
  const m = new Map<string, OwnGroup>();
  for (const r of rows) {
    const p = ownSide(r, d), k = ownKey(p), g = m.get(k);
    if (g) { g.count++; continue; }
    const same = companies.filter((c) => p.id.type === "biz_no" && bizDigits(c.business_number) === p.id.no);
    const hit = same.length > 1 ? same.filter((c) => subNo(c.sub_business_no) === subNo(p.sub)) : same;
    m.set(k, { key: k, bizNo: p.id.type === "biz_no" ? p.id.no : null, sub: p.sub, name: p.name, count: 1, companyId: hit.length === 1 ? hit[0].id : null });
  }
  return [...m.values()];
}
/** 직접 고를 수 있는 사업장: 번호가 같거나, 사업자 관리에 번호를 아직 안 적은 곳 */
export const pickableCompanies = (g: OwnGroup, companies: TaxCompany[]) => companies.filter((c) => { const n = bizDigits(c.business_number); return !n || !g.bizNo || n === g.bizNo; });

/** upsert_hometax_invoices 에 보내는 모양 */
export function toInvoiceRows(rows: HometaxRow[], d: Direction, companyOf: Record<string, string | null>) {
  return rows.map((r) => {
    const own = ownSide(r, d), o = otherSide(r, d);
    return {
      company_id: companyOf[ownKey(own)] ?? null, own_biz_no: own.id.type === "biz_no" ? own.id.no : null, doc_kind: r.docKind, direction: d, tax_type: r.taxType,
      nts_confirm_num: r.confirmNum, write_date: r.writeDate, issue_date: r.issueDate, nts_send_date: r.sendDate, purpose_type: r.purpose,
      counterparty_biz_no: o.id.no, counterparty_name: o.name || o.ceo || "(상호 없음)", counterparty_ceo: o.ceo, counterparty_email: o.email,
      supply_amount: r.supply, vat_amount: r.vat, total_amount: r.total, is_modified: r.modified, raw_summary: o.sub ? { ...r.raw, 종사업장번호: o.sub } : r.raw, items: r.items,
    };
  });
}

/* ── 홈택스 일괄발급 엑셀 ─────────────────────────────────────── */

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

export function issueProblems(c: TaxCompany | null, drafts: IssueDraft[], o: IssueOptions): string[] {
  const out: string[] = [];
  if (!c) out.push("어느 사업장으로 끊을지 골라 주세요");
  else {
    const miss = [!bizDigits(c.business_number) && "사업자번호", !c.ceo_name?.trim() && "대표자명", !c.address?.trim() && "주소"].filter(Boolean);
    if (miss.length) out.push(`사업자 관리에서 「${c.company_name}」의 ${miss.join("·")}를 적어 주세요`);
  }
  if (!drafts.length) out.push("끊을 고객을 골라 주세요");
  if (!realDate(o.writeDate)) out.push("작성일자를 확인해 주세요");
  if (!o.itemName.trim()) out.push("품목 이름을 적어 주세요");
  return out;
}

export function issueRow(c: TaxCompany, d: IssueDraft, o: IssueOptions): (string | number)[] {
  const s = (v: string | null | undefined, max: number) => maskResident(v ?? "").trim().slice(0, max);
  const blankItem = Array<string>(8).fill("");
  return [
    d.taxType === "영세" ? "02" : "01", o.writeDate.replace(/-/g, ""), bizDigits(c.business_number) ?? "", s(c.sub_business_no, 4), s(c.company_name, 70), s(c.ceo_name, 30), s(c.address, 150), s(c.biz_type, 40), s(c.biz_class, 40), s(c.tax_email, 40),
    bizDigits(d.bizNo) ?? "", "", s(d.name, 70), s(d.name, 30), s(d.address, 150), "", "", s(d.email, 40), "",
    d.supply, d.vat, "", o.writeDate.slice(8, 10), s(o.itemName, 100), "", "", "", d.supply, d.vat, "", ...blankItem, ...blankItem, ...blankItem,
    "", "", "", "", o.purpose === "영수" ? "01" : "02",
  ];
}

/** 홈택스에 올릴 파일들 (100건씩). XLSX 는 부르는 쪽이 넘긴다 */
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
