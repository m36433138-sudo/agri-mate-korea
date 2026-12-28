/**
 * 얀마 Parts Xpress 「재고 조정」 엑셀 (여러 부품 한 번에) 만들기.
 *
 * 얀마가 준 양식과 같은 모양을 우리가 새로 그린다 (원본 파일은 저장소에 넣지 않는다: 만든 사람 이름과 내부 주소가 들어 있다).
 * 4행 머리글까지 고정, 자료는 5행부터 3,000줄. 빨강 칸(B, C, G~N)만 얀마에 반영되고 회색 칸은 안 바뀐다.
 * J(Price Change)는 언제나 비운다: 비워야 얀마 가격 개정이 판매가에 저절로 따라온다 (대표가 정한 것).
 */
import { makeZip } from "./zip";

export const YANMAR_MAX_ROWS = 3000;
export const YANMAR_MAX_LOC = 8;

/** 서버(yanmar_file_rows, yanmar_file_make)가 주는 한 줄 */
export type YanmarRow = { code: string; name: string; nameEn: string | null; price: number; qty: number; main: string | null; sub: string | null };
export type YanmarRowRaw = [string, string, string | null, number, number, string | null, string | null];
export const readYanmarRow = ([code, name, nameEn, price, qty, main, sub]: YanmarRowRaw): YanmarRow => ({ code, name, nameEn, price: Number(price) || 0, qty: Number(qty) || 0, main, sub });

export type CodeKind = "yanmar" | "other" | "odd";
/**
 * 품번 모양으로 얀마 부품인지. 얀마 번호는 「5~7자-5~6자」에 꼬리(-W, -5, -YNK)가 붙기도 한다.
 * -GM 은 우리가 붙인 사제 번호, JD- 는 존디어. 글자가 이상하면 odd.
 */
export function codeKind(code: string): CodeKind {
  if (!/^[0-9A-Z][0-9A-Z./_-]*$/.test(code)) return "odd";
  if (/^JD-/.test(code) || /-GM$/.test(code)) return "other";
  return /^[0-9A-Z]{5,7}-[0-9A-Z]{5,6}(-[0-9A-Z]{1,6})*$/.test(code) ? "yanmar" : "other";
}

export type LeftOutWhy = "minus" | "loc" | "empty" | "odd" | "other";
export const LEFT_OUT_LABEL: Record<LeftOutWhy, string> = {
  minus: "수량이 마이너스", loc: "위치가 8자 넘음", empty: "품번 없음", odd: "품번에 이상한 글자", other: "얀마 번호가 아님",
};
/** 그래도 넣기로 고를 수 있는 것 (나머지는 고쳐야 넣을 수 있다) */
export const CAN_ADD: readonly LeftOutWhy[] = ["odd", "other"];

export function whyLeftOut(r: YanmarRow): LeftOutWhy | null {
  if (!r.code.trim()) return "empty";
  if (r.qty < 0) return "minus";
  if ([r.main, r.sub].some((v) => (v ?? "").length > YANMAR_MAX_LOC)) return "loc";
  const k = codeKind(r.code);
  return k === "yanmar" ? null : k;
}

export type YanmarCheck = { put: YanmarRow[]; left: { row: YanmarRow; why: LeftOutWhy }[]; noPrice: YanmarRow[] };
/** added: 「뺀 부품」에서 눌러 넣은 품번 */
export function checkRows(rows: YanmarRow[], added: ReadonlySet<string> = new Set()): YanmarCheck {
  const put: YanmarRow[] = [], left: YanmarCheck["left"] = [];
  for (const row of rows) {
    const why = whyLeftOut(row);
    if (!why || (CAN_ADD.includes(why) && added.has(row.code))) put.push(row);
    else left.push({ row, why });
  }
  return { put, left, noPrice: put.filter((r) => !(r.price > 0)) };
}

export function splitRows<T>(rows: T[], max = YANMAR_MAX_ROWS): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += max) out.push(rows.slice(i, i + max));
  return out;
}

/** 고른 열 → 파일 이름에 넣을 글. 화면에 보이는 열 순서(order)로 이어진 것은 「JA-JC」 */
export function columnsLabel(picked: readonly string[], order: readonly string[]): string {
  const set = new Set(picked), runs: string[][] = [];
  let open = false;
  for (const c of order) {
    if (!set.has(c)) { open = false; continue; }
    if (open) runs[runs.length - 1].push(c); else runs.push([c]);
    open = true;
  }
  const n = runs.reduce((k, r) => k + r.length, 0);
  if (!n) return "";
  if (n === order.length && n > 1) return "전체";
  const text = runs.map((r) => (r.length > 1 ? `${r[0]}-${r[r.length - 1]}` : r[0])).join("+").replace(/\s+/g, "");
  return text.length <= 24 ? text : `${runs[0][0]}외${n - 1}열`.replace(/\s+/g, "");
}

/** 얀마재고조정_장흥_JA-JC_20270103_1.xlsx */
export const yanmarFileName = (branch: string, label: string, date: string, part: number) =>
  `얀마재고조정_${branch}_${label.replace(/[\\/:*?"<>|\s]+/g, "")}_${date.replace(/-/g, "")}_${part}.xlsx`;

/* ── 양식 ───────────────────────────────────────────── */

const TITLE = "Upload File for Parts Inventory - Plural Parts Adjustment";
const MAX_NOTE = "Max 3000 Items";
/** 4행 머리글. O 앞의 「(sub）」는 원본이 닫는 괄호를 전각으로 적었다 */
export const YANMAR_HEAD = ["No.", "Warehouse Code", "Parts No.", "Parts Name", "Parts Name (Local)", "Dealer/Dist Parts No.", "Goods Name", "Goods Name (Local)", "Unit Price", "Price Change", "Wage", "Stock Qty",
  "Location (main)", "Location (sub）", "Vendor Code", "Vendor Name (ENG)", "Vendor Name (local)", "Latest In-WH (Received) Date", "Latest Shipped (Sales) date"] as const;
const COLS = "ABCDEFGHIJKLMNOPQRS".split("");
const HEAD_STYLE = [5, 3, 4, 5, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 6, 6, 6, 8, 6];
const ROW_STYLE = [15, 11, 16, 12, 12, 13, 14, 14, 14, 14, 14, 14, 11, 11, 13, 13, 13, 13, 13];
const LAST_STYLE = [15, 17, 18, 19, 19, 20, 21, 21, 21, 21, 21, 21, 17, 17, 20, 20, 20, 20, 20];
/** 원본 A열의 가로줄 없는 칸: 5행부터 1,000행까지 8.5줄마다 */
const PLAIN_NO = new Set(Array.from({ length: 118 }, (_, k) => Math.ceil(5 + 8.5 * k)));
/** 원본에 0 이 미리 들어 있는 칸: I, K, L, R, S */
const ZERO = new Set(["I", "K", "L", "R", "S"]);
const NOTES: [cell: string, col: number, text: string, at: string][] = [
  ["B4", 1, "Input two digits Dealer WH Code \n(ex. 00, 01,..etc)", "2, 2, 1, 6, 4, 0, 2, 20"],
  ["J4", 9, "Input 1 or Blank.\n1: Sales price will not be changed automatically.\nBlank: Sales price will be updated automatically based on Yanmar sales company price revision.", "10, 24, 0, 3, 13, 40, 3, 0"],
  ["M4", 12, "8 digits are maximam for Location\n", "13, 52, 0, 16, 15, 49, 1, 9"],
  ["O4", 14, "FInput three digits Dealer WH Code \n(ex. 001, 002,..etc)", "14, 81, 1, 10, 16, 50, 2, 24"],
];

const xml = (s: string) => s.normalize("NFC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "") // eslint-disable-line no-control-regex
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const text = (s: string) => `<t${/^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : ""}>${xml(s)}</t>`;
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PKG = "http://schemas.openxmlformats.org/package/2006", DRAW = "http://schemas.openxmlformats.org/drawingml/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.";

function styles(): string {
  const font = (inner: string, name = "Meiryo UI", tail = '<family val="3"/><charset val="128"/>') => `<font>${inner}<name val="${name}"/>${tail}</font>`;
  const fonts = [font('<sz val="11"/>', "ＭＳ Ｐゴシック"), font('<sz val="6"/>', "ＭＳ Ｐゴシック"), font('<sz val="6"/>', "ＭＳ Ｐゴシック", '<family val="2"/><charset val="128"/><scheme val="minor"/>'),
    font('<b/><u/><sz val="16"/>'), font('<sz val="11"/>'), font('<sz val="12"/><color indexed="9"/>'), font('<sz val="12"/><color theme="0"/>'), font('<b/><sz val="10"/><color indexed="81"/>'),
    font('<sz val="9"/><color indexed="81"/>', "MS P ゴシック", '<family val="2"/>'), font('<b/><sz val="9"/><color indexed="81"/>', "MS P ゴシック", '<family val="2"/>')];
  const solid = (c: string) => `<fill><patternFill patternType="solid"><fgColor ${c}/><bgColor indexed="64"/></patternFill></fill>`;
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', solid('indexed="10"'), solid('rgb="FFFF0000"'),
    solid('theme="0" tint="-0.14999847407452621"'), solid('theme="0" tint="-0.499984740745262"'), solid('theme="1" tint="0.499984740745262"')];
  const side = (n: string, st: string) => (st ? `<${n} style="${st}"><color indexed="64"/></${n}>` : `<${n}/>`);
  const borders = [["", "", "", ""], ["thin", "thin", "thin", "thin"], ["thin", "thin", "thin", ""], ["thin", "thin", "", ""], ["thin", "thin", "hair", "hair"], ["thin", "thin", "hair", "thin"], ["", "thin", "thin", ""]]
    .map(([l, r, t, b]) => `<border>${side("left", l)}${side("right", r)}${side("top", t)}${side("bottom", b)}<diagonal/></border>`);
  // [글꼴, 채움, 테두리, 글자 형식(49), 맞춤]
  const mid = '<alignment horizontal="center" vertical="center" wrapText="1"/>', center = '<alignment horizontal="center"/>';
  const xfs: [number, number, number, number, string][] = [[0, 0, 0, 0, ""], [3, 0, 0, 0, ""], [4, 0, 0, 0, ""], [5, 3, 6, 0, mid], [5, 2, 6, 0, mid], [6, 5, 6, 0, mid], [5, 5, 2, 0, mid], [5, 3, 2, 0, mid], [5, 6, 2, 0, mid],
    [4, 0, 0, 0, '<alignment wrapText="1"/>'], [4, 0, 3, 0, ""], [4, 0, 4, 49, ""], [4, 4, 4, 49, center], [4, 4, 4, 0, ""], [4, 0, 4, 0, ""], [4, 0, 1, 0, ""], [4, 0, 4, 49, center], [4, 0, 5, 49, ""], [4, 0, 5, 49, center],
    [4, 4, 5, 49, center], [4, 4, 5, 0, ""], [4, 0, 5, 0, ""], [4, 0, 0, 0, '<alignment vertical="center"/>']];
  const xf = ([f, l, b, n, a]: (typeof xfs)[number]) => `<xf numFmtId="${n}" fontId="${f}" fillId="${l}" borderId="${b}" xfId="0"${n ? ' applyNumberFormat="1"' : ""}${f ? ' applyFont="1"' : ""}${l ? ' applyFill="1"' : ""}${b ? ' applyBorder="1"' : ""}${a ? ` applyAlignment="1">${a}</xf>` : "/>"}`;
  return `${DECL}<styleSheet xmlns="${MAIN}"><fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="${borders.length}">${borders.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.map(xf).join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`;
}

function theme(): string {
  const c = (n: string, v: string) => `<a:${n}>${v.length === 6 ? `<a:srgbClr val="${v}"/>` : v}</a:${n}>`;
  const colors = c("dk1", '<a:sysClr val="windowText" lastClr="000000"/>') + c("lt1", '<a:sysClr val="window" lastClr="FFFFFF"/>') + [["dk2", "1F497D"], ["lt2", "EEECE1"], ["accent1", "4F81BD"], ["accent2", "C0504D"], ["accent3", "9BBB59"], ["accent4", "8064A2"], ["accent5", "4BACC6"], ["accent6", "F79646"], ["hlink", "0000FF"], ["folHlink", "800080"]].map(([n, v]) => c(n, v)).join("");
  const fonts = (n: string, latin: string) => `<a:${n}><a:latin typeface="${latin}"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Jpan" typeface="ＭＳ Ｐゴシック"/><a:font script="Hang" typeface="맑은 고딕"/></a:${n}>`;
  const ph = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  return `${DECL}<a:theme xmlns:a="${DRAW}/main" name="Office"><a:themeElements><a:clrScheme name="Office">${colors}</a:clrScheme><a:fontScheme name="Office">${fonts("majorFont", "Cambria")}${fonts("minorFont", "Calibri")}</a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst>${ph.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${[9525, 25400, 38100].map((w) => `<a:ln w="${w}">${ph}</a:ln>`).join("")}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${ph.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
}

/** G1~L3 의 설명 상자: 빨강 = 꼭 채우고 반영됨, 회색 = 안 바뀜 */
function drawing(): string {
  const rect = (id: number, y: number, x: number, fill: string) => `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${id}" name="Rect ${id}"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="549088" cy="179294"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill>${fill}</a:solidFill><a:ln><a:noFill/></a:ln></xdr:spPr><xdr:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US" sz="1100"/></a:p></xdr:txBody></xdr:sp>`;
  const gray = '<a:schemeClr val="bg1"><a:lumMod val="50000"/></a:schemeClr>';
  const line = (s: string) => `<a:p><a:r><a:rPr lang="en-US" sz="1100"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="Meiryo UI"/><a:ea typeface="Meiryo UI"/></a:rPr><a:t>${s}</a:t></a:r></a:p>`;
  return `${DECL}<xdr:wsDr xmlns:xdr="${DRAW}/spreadsheetDrawing" xmlns:a="${DRAW}/main"><xdr:twoCellAnchor><xdr:from><xdr:col>6</xdr:col><xdr:colOff>78439</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>104028</xdr:rowOff></xdr:from><xdr:to><xdr:col>11</xdr:col><xdr:colOff>78442</xdr:colOff><xdr:row>2</xdr:row><xdr:rowOff>182468</xdr:rowOff></xdr:to><xdr:grpSp><xdr:nvGrpSpPr><xdr:cNvPr id="5" name="Group 4"/><xdr:cNvGrpSpPr/></xdr:nvGrpSpPr><xdr:grpSpPr><a:xfrm><a:off x="6022039" y="104028"/><a:ext cx="4924428" cy="592790"/><a:chOff x="6454586" y="56029"/><a:chExt cx="5355092" cy="582705"/></a:xfrm></xdr:grpSpPr><xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="2" name="TextBox 1"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr><a:xfrm><a:off x="6454586" y="56029"/><a:ext cx="5355092" cy="582705"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:ln w="9525" cmpd="sng"><a:solidFill>${gray}</a:solidFill></a:ln></xdr:spPr><xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip" wrap="square" anchor="t"/><a:lstStyle/>${line("            ---All red columns are mandatory and updated")}${line("            ---All gray columns are unnecessary and not updated")}</xdr:txBody></xdr:sp>${rect(3, 134471, 6533030, '<a:srgbClr val="FF0000"/>')}${rect(4, 365313, 6528547, gray)}</xdr:grpSp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`;
}

const comments = () => `${DECL}<comments xmlns="${MAIN}"><authors><author></author></authors><commentList>${NOTES.map(([ref, , t]) => `<comment ref="${ref}" authorId="0" shapeId="0"><text><r><rPr><b/><sz val="9"/><color indexed="81"/><rFont val="Meiryo UI"/><family val="3"/><charset val="128"/></rPr>${text(t)}</r></text></comment>`).join("")}</commentList></comments>`;

const vml = () => `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>${NOTES.map(([, col, , at], i) => `<v:shape id="_x0000_s${1025 + i}" type="#_x0000_t202" style="position:absolute;z-index:${i + 1};visibility:visible;mso-wrap-style:tight" fillcolor="infoBackground [80]" strokecolor="none [81]" o:insetmode="auto"><v:fill color2="infoBackground [80]"/><v:shadow color="none [81]" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${at}</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>3</x:Row><x:Column>${col}</x:Column><x:Visible/></x:ClientData></v:shape>`).join("")}</xml>`;

/** 그 줄에 들어갈 값. 글자는 문자열로 두어 품번·창고 코드의 앞자리 0이 사라지지 않는다. 적지 않은 칸은 원본 빈 줄과 같다 */
export function yanmarCells(r: YanmarRow, warehouse: string): Partial<Record<string, string | number>> {
  return {
    B: warehouse, C: r.code, G: (r.nameEn ?? "").trim() || r.name, H: r.name, I: Math.max(0, Math.round(r.price)), K: 0, L: r.qty,
    ...(r.main ? { M: r.main } : {}), ...(r.sub ? { N: r.sub } : {}),
  };
}

/** xlsx 한 개 (3,000줄까지). warehouse: 얀마 창고 코드 두 자리 */
export async function yanmarWorkbook(rows: YanmarRow[], warehouse: string, opts: { store?: boolean } = {}): Promise<Uint8Array> {
  if (!/^[0-9A-Z]{2}$/.test(warehouse)) throw new Error("얀마 창고 코드 두 자리를 먼저 넣어 주세요");
  if (rows.length > YANMAR_MAX_ROWS) throw new Error(`한 파일에는 ${YANMAR_MAX_ROWS.toLocaleString("ko-KR")}줄까지 넣을 수 있어요`);
  const bad = rows.find((r) => ["empty", "minus", "loc"].includes(whyLeftOut(r) ?? ""));
  if (bad) throw new Error(`${bad.code || "품번 없는 줄"}: ${LEFT_OUT_LABEL[whyLeftOut(bad)!]}이라 넣을 수 없어요`);

  const list: string[] = [], at = new Map<string, number>();
  let used = 0;
  const s = (v: string) => { used++; let i = at.get(v); if (i === undefined) { i = list.length; list.push(v); at.set(v, i); } return i; };
  const cell = (ref: string, style: number, v?: string | number) =>
    v === undefined ? `<c r="${ref}" s="${style}"/>` : typeof v === "number" ? `<c r="${ref}" s="${style}"><v>${v}</v></c>` : `<c r="${ref}" s="${style}" t="s"><v>${s(v)}</v></c>`;
  const out = [
    `<row r="1" spans="1:19" ht="21.95">${cell("A1", 1, TITLE)}</row><row r="2" spans="1:19" ht="18.75" customHeight="1"/><row r="3" spans="1:19" ht="20.25" customHeight="1">${cell("B3", 22, MAX_NOTE)}</row>`,
    `<row r="4" spans="1:19" s="9" customFormat="1" ht="35.25" customHeight="1">${COLS.map((c, i) => cell(`${c}4`, HEAD_STYLE[i], YANMAR_HEAD[i])).join("")}</row>`,
  ];
  for (let i = 0; i < YANMAR_MAX_ROWS; i++) {
    const n = 5 + i, v = i < rows.length ? yanmarCells(rows[i], warehouse) : {}, st = i === YANMAR_MAX_ROWS - 1 ? LAST_STYLE : ROW_STYLE;
    out.push(`<row r="${n}" spans="1:19">${COLS.map((c, k) => cell(`${c}${n}`, c === "A" && PLAIN_NO.has(n) ? 10 : c === "C" && n < 12 ? 11 : st[k], c === "A" ? i + 1 : v[c] ?? (ZERO.has(c) ? 0 : undefined))).join("")}</row>`);
  }
  const wide: [number, number, string, boolean][] = [[1, 1, "6", true], [2, 2, "15.42578125", true], [3, 3, "24.42578125", true], [4, 7, "14.42578125", false], [8, 8, "18.42578125", true], [9, 10, "14.42578125", false], [11, 11, "12.140625", true],
    [12, 12, "14.42578125", false], [13, 14, "13.7109375", true], [15, 15, "14.42578125", false], [16, 16, "17.85546875", true], [17, 17, "17.140625", true], [18, 18, "21.140625", true], [19, 19, "19.140625", true], [20, 16384, "14.42578125", false]];
  const sheet = `${DECL}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><dimension ref="A1:S${YANMAR_MAX_ROWS + 4}"/><sheetViews><sheetView tabSelected="1" zoomScale="85" workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews><sheetFormatPr defaultColWidth="14.42578125" defaultRowHeight="15"/><cols>${wide.map(([a, b, w, c]) => `<col min="${a}" max="${b}" width="${w}" style="2"${c ? ' customWidth="1"' : ""}/>`).join("")}</cols><sheetData>${out.join("")}</sheetData><pageMargins left="0.75" right="0.75" top="1" bottom="1" header="0.51200000000000001" footer="0.51200000000000001"/><pageSetup paperSize="9" orientation="portrait"/><headerFooter alignWithMargins="0"/><drawing r:id="rId1"/><legacyDrawing r:id="rId2"/></worksheet>`;

  const rels = (items: [string, string][]) => `${DECL}<Relationships xmlns="${PKG}/relationships">${items.map(([t, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${t}" Target="${target}"/>`).join("")}</Relationships>`;
  const over = (p: string, t: string) => `<Override PartName="${p}" ContentType="${TYPE}${t}+xml"/>`;
  return makeZip([
    { path: "[Content_Types].xml", text: `${DECL}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="vml" ContentType="${TYPE}vmlDrawing"/><Default Extension="xml" ContentType="application/xml"/>${over("/xl/workbook.xml", "spreadsheetml.sheet.main")}${over("/xl/worksheets/sheet1.xml", "spreadsheetml.worksheet")}${over("/xl/theme/theme1.xml", "theme")}${over("/xl/styles.xml", "spreadsheetml.styles")}${over("/xl/sharedStrings.xml", "spreadsheetml.sharedStrings")}${over("/xl/drawings/drawing1.xml", "drawing")}${over("/xl/comments1.xml", "spreadsheetml.comments")}</Types>` },
    { path: "_rels/.rels", text: rels([["officeDocument", "xl/workbook.xml"]]) },
    { path: "xl/workbook.xml", text: `${DECL}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><workbookPr defaultThemeVersion="124226"/><bookViews><workbookView xWindow="-110" yWindow="-110" windowWidth="19420" windowHeight="11500"/></bookViews><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191028"/></workbook>` },
    { path: "xl/_rels/workbook.xml.rels", text: rels([["worksheet", "worksheets/sheet1.xml"], ["theme", "theme/theme1.xml"], ["styles", "styles.xml"], ["sharedStrings", "sharedStrings.xml"]]) },
    { path: "xl/worksheets/sheet1.xml", text: sheet },
    { path: "xl/worksheets/_rels/sheet1.xml.rels", text: rels([["drawing", "../drawings/drawing1.xml"], ["vmlDrawing", "../drawings/vmlDrawing1.vml"], ["comments", "../comments1.xml"]]) },
    { path: "xl/theme/theme1.xml", text: theme() },
    { path: "xl/styles.xml", text: styles() },
    { path: "xl/sharedStrings.xml", text: `${DECL}<sst xmlns="${MAIN}" count="${used}" uniqueCount="${list.length}">${list.map((v) => `<si>${text(v)}</si>`).join("")}</sst>` },
    { path: "xl/drawings/drawing1.xml", text: drawing() },
    { path: "xl/drawings/vmlDrawing1.vml", text: vml() },
    { path: "xl/comments1.xml", text: comments() },
  ], opts);
}

/** 줄 전체 → 파일 목록 (3,000줄마다 하나) */
export async function yanmarFiles(rows: YanmarRow[], o: { warehouse: string; branch: string; label: string; date: string }): Promise<{ name: string; data: Uint8Array; rows: number }[]> {
  const out: { name: string; data: Uint8Array; rows: number }[] = [];
  for (const [i, part] of splitRows(rows).entries()) out.push({ name: yanmarFileName(o.branch, o.label, o.date, i + 1), data: await yanmarWorkbook(part, o.warehouse), rows: part.length });
  return out;
}
