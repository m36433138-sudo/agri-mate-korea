/**
 * 세무사 꾸러미: 한 사업자·한 기간의 자료를 엑셀 여러 개로 나눠 담을 내용을 만든다 (파일로 굽고 묶는 것은 화면에서).
 * 어디로도 보내지 않는다. 주민등록번호는 어느 칸에 있어도 가리고, 급여는 이름 없는 합계만 넣는다.
 */
import { BANK_ACCOUNT_DEFAULTS } from "./bankVouchers";
import { accountSheetRows, generalSheetRows, journalSheetRows, totalsSheetRows, vatSheetRows, type AccountMap } from "./douzoneExport";
import { schedule, type FixedAsset } from "./fixedAssets";
import { accCode, CLOSE_ACCOUNT_DEFAULTS, isSure, lineAccount, toVouchers, type GlVoucher } from "./glAccounts";
import { maskResident } from "./hometaxExcel";
import { plNotes, plSheetRows, type GlSums } from "./profitLoss";

export type TaxPackNote = { q: string; a: string | null; by: string; on: string };
export type TaxPack = {
  id: string; company_id: string; company: string; period_from: string; period_to: string; version: number; totals: { n: number; sales: number; buys: number; flagged: number }; notes: TaxPackNote[];
  made_by_name: string | null; made_at: string; sent_on: string | null; sent_how: string | null; sent_by_name: string | null;
};
export type PackChanged = { version: number; sent_on: string; n: number; rows: { what: "새로 생김" | "없어짐" | "바뀜"; d: string; source: string; partner: string | null; was: number | null; now: number | null }[] };
export type PayTotal = { company_id: string; branch: string | null; pay_month: string; pay_date: string; headcount: number; gross: number; nontax: number; income_tax: number; local_tax: number; emp_insurance: number; co_insurance: number; other_deduct: number; net: number };
export type PackSheet = { name: string; rows: Record<string, unknown>[] };
export type PackFile = { path: string; what: string; sheets: PackSheet[] };
export type PackInput = {
  pack: TaxPack; changed: PackChanged | null; today: string; closedThrough: string | null; startOn: string;
  vouchers: GlVoucher[]; hidden: number; accounts: AccountMap; sums: GlSums; vat: { label: string; sheets: PackSheet[] }[]; assets: FixedAsset[]; pay: PayTotal[]; /** 이 사업자의 창고만 */ stock: PackSheet[]; stockNote: string | null;
};
export const PAY_MIN = 5;
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

/** 전표에 붙은 「확인할 것」을 종류마다 센다 */
export function flagCounts(rows: Pick<GlVoucher, "flags">[]): { label: string; n: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) for (const f of r.flags) m.set(f, (m.get(f) ?? 0) + 1);
  return [...m].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
}
export function paySheet(pay: PayTotal[], company: string, from: string, to: string, hidden: boolean): Record<string, unknown>[] {
  const m = new Map<string, PayTotal>();
  for (const p of pay) {
    if (p.company_id !== company || p.pay_month < from.slice(0, 7) || p.pay_month.slice(0, 7) > to.slice(0, 7)) continue;
    const k = `${p.pay_month.slice(0, 7)}|${p.pay_date}`, o = m.get(k);
    if (!o) m.set(k, { ...p });
    else for (const f of ["headcount", "gross", "nontax", "income_tax", "local_tax", "emp_insurance", "co_insurance", "other_deduct", "net"] as const) o[f] = Number(o[f]) + Number(p[f]);
  }
  return [...m.values()].sort((a, b) => a.pay_month.localeCompare(b.pay_month)).map((p) => hidden && p.headcount < PAY_MIN
    ? { 귀속월: p.pay_month.slice(0, 7), 지급일: p.pay_date, 비고: `${PAY_MIN}명보다 적어 합계를 적지 않았어요. 급여를 볼 수 있는 사람이 묶음을 만들면 들어가요` }
    : { 귀속월: p.pay_month.slice(0, 7), 지급일: p.pay_date, 사람수: p.headcount, 지급합계: +p.gross, 비과세: +p.nontax, 소득세: +p.income_tax, 지방소득세: +p.local_tax, "4대보험 직원몫": +p.emp_insurance, "4대보험 회사몫": +p.co_insurance, 그밖의공제: +p.other_deduct, 실지급: +p.net });
}
export function assetSheet(rows: FixedAsset[], company: string, from: string, to: string): Record<string, unknown>[] {
  return rows.filter((a) => a.company_id === company && a.acquired_on <= to && (!a.disposed_on || a.disposed_on >= from)).map((a) => {
    const all = schedule(a, to), cur = all.filter((x) => x.m.slice(0, 7) >= from.slice(0, 7)).reduce((n, x) => n + x.amount, 0), done = all.at(-1)?.accumulated ?? a.opening_accumulated;
    return {
      이름: a.name, 분류: a.category, 지점: a.branch ?? "", 산날: a.acquired_on, 산값: a.cost, 방법: a.method, 내용연수: a.life_years ?? "", 상각률: a.rate ?? "", 이기간상각: cur, 상각누계: done, 남은값: a.cost - done, 판날: a.disposed_on ?? "", 판값: a.disposed_amount ?? "",
      비고: a.method === "안 정함" ? "상각 방법을 정하지 않아 상각하지 않았어요" : a.category === "토지" ? "토지는 상각하지 않아요" : a.confirmed ? "" : "내용연수·방법 세무사 확인 전",
    };
  });
}

export function buildPackFiles(x: PackInput): PackFile[] {
  const { pack: p, accounts } = x, from = p.period_from, to = p.period_to, vs = toVouchers(x.vouchers, accounts), unknown = x.vouchers.filter((v) => !v.lines.length), adjusts = x.vouchers.filter((v) => v.kind === "adjust");
  const dr = vs.reduce((n, v) => n + v.lines.reduce((s, l) => s + (l.side === "차변" ? l.amount : 0), 0), 0), cr = vs.reduce((n, v) => n + v.lines.reduce((s, l) => s + (l.side === "대변" ? l.amount : 0), 0), 0);
  const flags = flagCounts(x.vouchers), pay = paySheet(x.pay, p.company_id, from, to, x.hidden > 0), assets = assetSheet(x.assets, p.company_id, from, to), notes = plNotes(x.sums, x.today, { company: true, branch: false });
  const locked = !!x.closedThrough && x.closedThrough >= to;
  const files: PackFile[] = [
    { path: "02_전표.xlsx", what: "더존에 옮길 전표", sheets: [
      { name: "매입매출", rows: vatSheetRows(vs) }, { name: "일반전표", rows: generalSheetRows(vs) }, { name: "분개장", rows: journalSheetRows(vs) }, { name: "계정별 합계", rows: totalsSheetRows(vs) },
      { name: "계정 대응", rows: [...accountSheetRows(accounts), ...[...BANK_ACCOUNT_DEFAULTS, ...CLOSE_ACCOUNT_DEFAULTS].map((d) => ({ 구분: d.group, 쓰는곳: d.label, 계정코드: accounts[d.key]?.code ?? d.code, 계정과목: accounts[d.key]?.name ?? d.name, 더존기본: `${d.code} ${d.name}`, 바꿈: accounts[d.key]?.custom ? "바꿈" : isSure(d.key) ? "" : "세무사 확인 전" })), ...manualAccounts(x.vouchers, accounts)] },
      ...(adjusts.length ? [{ name: "정정", rows: adjusts.flatMap((v) => (v.detail?.length ? v.detail : [null]).map((d) => ({ 정정날짜: v.d, 어느달것: v.for_month?.slice(0, 7) ?? "", 까닭: d?.why ?? "", 종류: d?.source ?? "", 원래날짜: d?.d ?? "", 거래처: d?.partner ?? "", 전: d?.was ?? "", 후: d?.now ?? "" }))) }] : []),
      ...(unknown.length ? [{ name: "금액 모름", rows: unknown.map((v) => ({ 날짜: v.d, 종류: v.source, 거래처: v.partner ?? "", 내용: v.memo ?? "", 까닭: v.flags.join(", ") })) }] : []),
    ] },
    ...x.vat.map((v) => ({ path: `03_부가세_${v.label.replace(/\s/g, "")}.xlsx`, what: `부가세 자료 (${v.label})`, sheets: v.sheets })),
    { path: "04_손익.xlsx", what: "달마다 번 돈", sheets: [{ name: "손익", rows: plSheetRows(x.sums, accounts) }, { name: "알아 둘 것", rows: notes.map((n) => ({ 내용: n.text })) }] },
    { path: "05_장부자산.xlsx", what: "감가상각", sheets: [{ name: "장부 자산", rows: assets }] },
    { path: "06_급여합계.xlsx", what: "이름 없는 합계만", sheets: [{ name: "급여 합계", rows: pay }] },
    ...(x.stock.length ? [{ path: "07_재고.xlsx", what: "부품 재고 금액", sheets: x.stock }] : []),
  ];
  const guide: [string, string | number][] = [
    ["사업자", p.company], ["기간", `${from} ~ ${to}`], ["묶음", `${p.version}번째 · ${new Date(Date.parse(p.made_at) + 9 * 3600_000).toISOString().slice(0, 10)}에 만듦`],
    ["월마감", locked ? `${x.closedThrough}까지 잠갔어요. 이 기간 숫자는 바뀌지 않아요` : "아직 다 잠그지 않았어요. 숫자가 바뀔 수 있어요"],
    ["전표 수", vs.length], ["차변 합 = 대변 합", dr === cr ? `맞음 (${won(dr)})` : `안 맞음 (${won(dr)} / ${won(cr)})`], ["매출 (부가세 포함)", p.totals.sales], ["매입 (부가세 포함)", p.totals.buys],
    ...(from < x.startOn ? [["장부 시작일", `${x.startOn} 전 전표는 없어요. 그 전 매출은 CSGM 「세무사 자료」에서 따로 받아요`] as [string, string]] : []),
    ...(x.hidden ? [["급여 전표", `적은 사람의 합계라 빠진 전표가 ${x.hidden}장 있어요. 급여를 볼 수 있는 사람이 만들면 들어가요`] as [string, string]] : []),
    ["신고", "이 자료로 CSGM이 신고하거나 보낸 것은 없어요. 모두 세무사 확인 전 숫자예요"], ["거래처코드·유형", "거래처코드는 비어 있고, 유형은 과세 구분으로만 나눴어요. 실제 증빙에 맞게 고쳐 주세요"], ["주민등록번호", "가려서 넣었어요. 필요하면 따로 직접 주고받아요"],
    ...(x.stockNote ? [["재고", x.stockNote] as [string, string]] : []),
  ];
  const ask = [
    ...flags.map((f) => ({ 확인할것: f.label, 건수: f.n, 비고: "「02_전표」의 확인 칸에 같은 말이 적혀 있어요" })),
    ...notes.filter((n) => n.tone === "warn" || n.key === "pay_company").map((n) => ({ 확인할것: n.text, 건수: "", 비고: "손익에 영향" })),
    ...(x.sums.unknown.no_company.all ? [{ 확인할것: "어느 사업자 것인지 몰라 이 묶음에 없는 전표 (입금 포함)", 건수: x.sums.unknown.no_company.all, 비고: "CSGM 「전표」에서 사업자를 「모르는 것」으로 고르면 보여요" }] : []),
  ];
  files.unshift({ path: "01_안내.xlsx", what: "먼저 볼 것", sheets: [
    { name: "안내", rows: guide.map(([항목, 내용]) => ({ 항목, 내용 })) }, { name: "들어 있는 파일", rows: files.map((f) => ({ 파일: f.path, 내용: f.what, 줄수: f.sheets.reduce((n, s) => n + s.rows.length, 0) })) },
    { name: "확인할 것", rows: ask },
    ...(x.changed ? [{ name: "지난번과 달라진 것", rows: x.changed.rows.map((r) => ({ 무엇: r.what, 날짜: r.d, 종류: r.source, 거래처: r.partner ?? "", 전: r.was ?? "", 후: r.now ?? "" })) }] : []),
    ...(p.notes.length ? [{ name: "물음과 답", rows: p.notes.map((n) => ({ 날짜: n.on, 물음: n.q, 답: n.a ?? "아직" })) }] : []),
  ] });
  return files.map((f) => ({ ...f, sheets: f.sheets.map((s) => ({ name: s.name, rows: s.rows.map(maskRow) })) }));
}
/** 손으로 친 전표가 쓴 계정: 번호를 사람이 골랐으니 「계정 대응」에 그대로 적는다 */
function manualAccounts(vouchers: GlVoucher[], accounts: AccountMap): Record<string, unknown>[] {
  const keys = [...new Set(vouchers.flatMap((v) => v.lines.map((l) => l.k)).filter((k) => accCode(k) !== null))].sort();
  return keys.map((k) => { const a = lineAccount(k, accounts); return { 구분: "직접 입력", 쓰는곳: "손으로 친 전표", 계정코드: a.code, 계정과목: a.name, 더존기본: "", 바꿈: accounts[k]?.custom ? "우리가 더한 계정" : "" }; });
}
/** 어느 칸이든 주민등록번호처럼 보이면 가린다 */
const maskRow = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" ? maskText(v) : v]));
const maskText = (v: string) => { const m = maskResident(v); return m === v.normalize("NFKC") ? v : m; };
export const packName = (p: Pick<TaxPack, "company" | "period_from" | "period_to" | "version">) => `세무사꾸러미_${p.company.replace(/[\\/:*?"<>|]/g, "")}_${p.period_from.slice(0, 7)}_${p.period_to.slice(0, 7)}_${p.version}.zip`;

/** 이 기간에 꼭 맞게 끝나는 부가세 신고 기간들 (예: 7~12월 → 2기) */
export function vatKeysIn(from: string, to: string): string[] {
  const y = from.slice(0, 4), a = Number(from.slice(5, 7)), b = Number(to.slice(5, 7));
  if (to.slice(0, 4) !== y) return [];
  const halves = [1, 2].filter((h) => a <= h * 6 - 5 && b >= h * 6);
  if (halves.length) return halves.map((h) => `${y}h${h}`);
  return [1, 2, 3, 4].filter((q) => a <= q * 3 - 2 && b >= q * 3).map((q) => `${y}q${q}`);
}
