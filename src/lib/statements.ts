/**
 * 재무제표 셈 (재무상태표·손익계산서·기초 잔액 확인). 화면이 없이도 시험할 수 있게 순수 함수만 둔다.
 * 자료는 gl_balances(0164)의 계정별 잔액(open = 기간 전 잔액, dr·cr = 기간 안 움직임; 모두 차변 − 대변 기준)이다.
 * 모르는 값은 0원으로 치지 않는다: 기초 잔액이 없거나 원가를 모르면 무엇이 빠졌는지 말하고, 합계와 이익을 확정된 숫자처럼 보이지 않는다.
 * 손익 계정의 이월: 회계연도(1월 1일) 전의 손익은 저장하지 않고 화면에서만 이월이익잉여금에 더해 보인다.
 */
import { groupOfCode, type AccClass, type AccGroup, type Chart, type ChartAccount, type CustomAccount } from "./chart";
import type { AccountMap } from "./douzoneExport";
import { ALL_ACCOUNTS } from "./glAccounts";
import type { Balances, BalanceRow, OpeningLine } from "./ledgerBooks";
import { buildPl, monthsOf, plNotes, plRange, type GlSums } from "./profitLoss";

/* ── 날짜 ─────────────────────────────────────────────────────── */
const pad = (n: number) => String(n).padStart(2, "0");
export const yearStart = (d: string) => `${d.slice(0, 4)}-01-01`;
export const yearEnd = (d: string) => `${d.slice(0, 4)}-12-31`;
export const prevYearEnd = (d: string) => `${Number(d.slice(0, 4)) - 1}-12-31`;
/** 한 해 전 같은 날 (2월 29일은 28일로) */
export function yearAgo(d: string): string {
  const y = Number(d.slice(0, 4)) - 1, m = Number(d.slice(5, 7)), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${pad(m)}-${pad(Math.min(Number(d.slice(8, 10)), last))}`;
}
export const dayText = (d: string) => `${Number(d.slice(0, 4))}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

/* ── 계정별로 모으기 ─────────────────────────────────────────── */
export type CodeSum = { acc: ChartAccount; open: number; dr: number; cr: number; keys: string[] };
export type Loose = { key: string; code: string; amount: number };
/** 전표 열쇠 → 계정 번호로 모은다. 번호를 모르거나 어느 묶음인지 알 수 없는 것은 loose 로 따로 (표에 섞지 않는다) */
export function sumByCode(rows: Pick<BalanceRow, "k" | "open" | "dr" | "cr">[], chart: Chart): { by: Map<string, CodeSum>; loose: Loose[] } {
  const by = new Map<string, CodeSum>(), loose = new Map<string, Loose>();
  for (const r of rows) {
    const code = chart.codeOf(r.k), known = code ? chart.byCode.get(code) : undefined;
    if (!code || (!known && !groupOfCode(code))) {
      const x = loose.get(r.k) ?? { key: r.k, code, amount: 0 };
      x.amount += r.open + r.dr - r.cr; loose.set(r.k, x);
      continue;
    }
    const x = by.get(code) ?? { acc: known ?? chart.accountOf(r.k), open: 0, dr: 0, cr: 0, keys: [] };
    x.open += r.open; x.dr += r.dr; x.cr += r.cr;
    if (!x.keys.includes(r.k)) x.keys.push(r.k);
    by.set(code, x);
  }
  return { by, loose: [...loose.values()].filter((l) => l.amount !== 0) };
}
const isPl = (c: AccClass) => c === "income" || c === "expense";
/** 같은 이름이 여럿인 차감 계정(감가상각누계액·대손충당금)은 바로 앞 번호의 계정 이름을 붙여 보인다 */
export function lineName(a: ChartAccount, chart: Chart): string {
  if (!/누계액$|^대손충당금$/.test(a.name)) return a.name;
  const parent = chart.byCode.get(String(Number(a.code) - 1));
  return parent && !/누계액$|^대손충당금$/.test(parent.name) ? `${a.name} (${parent.name})` : a.name;
}
/** 그 묶음에서 빼는 계정인지 (화면이 「빼기」로 적는다) */
export const isContra = (a: ChartAccount) => /누계액$|^대손충당금$|^인출금$|^이월결손금$|^매출환입및에누리$|^매출할인$/.test(a.name);

/* ── 알릴 것 ─────────────────────────────────────────────────── */
export type Miss = { key: string; tone: "warn" | "info"; text: string; to?: string };
const sortMiss = (l: Miss[]) => l.sort((a, b) => Number(b.tone === "warn") - Number(a.tone === "warn"));
/** 이 날짜에 쓸 수 있는 기초 잔액이 없는 사업자 */
export const openingMissing = (b: Pick<Balances, "openings">, on: string) => b.openings.filter((o) => !o.as_of || o.as_of > on);
/** 기간 끝까지 자료가 하나라도 있을 수 있는가 (시작일 뒤이거나 그 전에 넣은 기초 잔액이 있다) */
export const hasData = (b: Pick<Balances, "to" | "start_on" | "openings">) => b.to >= b.start_on || b.openings.some((o) => !!o.as_of && o.as_of <= b.to);
/**
 * 기초 잔액에 든 손익 계정을 어디에 둘까.
 * year = 기초 날짜가 이 회계연도 안이라 올해 손익(당기순이익)에 든다. before = 지난 해 것이라 이월이익잉여금으로. mixed = 사업자마다 달라 나눌 수 없다.
 */
export function plOpenMode(b: Pick<Balances, "to" | "openings">, from: string): "year" | "before" | "mixed" {
  const used = b.openings.filter((o) => !!o.as_of && o.as_of <= b.to).map((o) => o.as_of! >= from);
  return used.length && used.every(Boolean) ? "year" : used.some(Boolean) ? "mixed" : "before";
}
function commonMisses(b: Balances, on: string, loose: Loose[], out: Miss[], branch = false) {
  const never = b.openings.filter((o) => !o.as_of), later = b.openings.filter((o) => !!o.as_of && o.as_of > on), to = "/books?tab=opening";
  if (branch) out.push({ key: "branch", tone: "warn", text: "기초 잔액은 지점으로 나누지 않아요. 지점을 고르면 그 지점에 적힌 거래만 더한 숫자이고, 기초 잔액은 지점을 「공통」으로 하거나 고르지 않아야 들어가요." });
  else if (never.length && never.length === b.openings.length) out.push({ key: "opening", tone: "warn", to, text: `기초 잔액을 아직 넣지 않았어요. ${dayText(b.start_on)}부터 전산에 적힌 거래만 더한 숫자라, 그 전부터 있던 예금, 재고, 외상, 대출, 자본금은 빠져 있어요.` });
  else if (never.length) out.push({ key: "opening", tone: "warn", to, text: `${never.map((o) => o.name).join(", ")}의 기초 잔액이 아직 없어요. 그 사업자는 ${dayText(b.start_on)}부터 적힌 거래만 더했어요.` });
  if (!branch && later.length) out.push({ key: "opening_later", tone: "warn", to, text: `${later.map((o) => `${o.name}(${dayText(o.as_of!)})`).join(", ")}의 기초 잔액은 이 날짜보다 뒤의 것이라, 이 날짜에는 그 사업자의 숫자가 없어요.` });
  if (b.hidden) out.push({ key: "hidden", tone: "warn", text: `급여 전표 ${b.hidden}장은 급여를 볼 수 있는 사람에게만 보여서 여기에는 빠졌어요. 그만큼 비용이 적고 이익이 많게 보여요.` });
  if (b.no_company) out.push({ key: "no_company", tone: "warn", to: "/accounting?tab=company", text: `어느 사업자 것인지 모르는 전표 ${b.no_company}장은 이 사업자의 표에 없어요.` });
  if (loose.length) out.push({ key: "loose", tone: "warn", to: "/books?tab=chart", text: `어느 묶음인지 모르는 계정 ${loose.length}개(${loose.slice(0, 3).map((l) => l.code || l.key).join(", ")}${loose.length > 3 ? " 등" : ""})는 표에 넣지 못했어요. 계정과목에서 묶음을 정해 주세요.` });
}

/* ── 재무상태표 ─────────────────────────────────────────────── */
export type StLine = {
  /** 계정 번호. 셈으로 만든 줄은 carry · net */
  code: string; name: string; amount: number; /** 견줄 날짜의 금액. null = 견줄 자료 없음 */ was: number | null;
  kind: "account" | "carry" | "net"; contra?: boolean; guess?: boolean; custom?: boolean; /** 제출용에서 여러 계정을 묶은 줄 */ merged?: boolean; /** 눌렀을 때 원장을 부를 열쇠 */ keys: string[];
};
export type StGroup = { group: AccGroup; lines: StLine[]; total: number; was: number | null };
export type StPart = { key: string; label: string; groups: StGroup[]; total: number; was: number | null };
export type BsCheck = { assets: number; liabilities: number; equity: number; /** 자산 − (부채 + 자본). 0 이어야 한다 */ diff: number; ok: boolean };
export type Bs = {
  on: string; from: string; wasOn: string | null;
  assets: StPart[]; liabilities: StPart[]; equity: StPart;
  totals: { assets: number; liabilities: number; equity: number; wasAssets: number | null; wasLiabilities: number | null; wasEquity: number | null };
  /** 장부에 적힌 올해 손익 (수익 − 비용). 원가를 모르면 costUnknown 이 켜지고 확정이 아니다 */
  net: number; carry: number; costUnknown: boolean;
  check: BsCheck; wasCheck: BsCheck | null;
  /** 합계를 실제 잔액으로 볼 수 있는가 (기초가 있고 빠진 것이 없다) */
  final: boolean; empty: boolean; misses: Miss[];
};
const BS_ASSET: [string, string, AccGroup[]][] = [["current", "유동자산", ["당좌자산", "재고자산"]], ["fixed", "비유동자산", ["투자자산", "유형자산", "무형자산", "기타비유동자산"]]];
const BS_LIAB: [string, string, AccGroup[]][] = [["current_l", "유동부채", ["유동부채"]], ["fixed_l", "비유동부채", ["비유동부채"]]];
const BS_EQUITY: AccGroup[] = ["자본금", "자본잉여금", "자본조정", "기타포괄손익", "이익잉여금"];
export const GROUP_HINT: Partial<Record<AccGroup | "유동자산" | "비유동자산" | "자본", string>> = {
  유동자산: "한 해 안에 돈으로 바뀌는 것", 당좌자산: "현금, 예금, 받을 돈", 재고자산: "팔려고 가지고 있는 물건", 비유동자산: "오래 가지고 쓰는 것", 투자자산: "오래 넣어 둔 돈", 유형자산: "땅, 건물, 차, 기계", 무형자산: "권리, 소프트웨어",
  기타비유동자산: "보증금 등", 유동부채: "한 해 안에 갚을 돈", 비유동부채: "한 해 뒤에 갚을 돈", 자본금: "사업에 넣은 돈", 이익잉여금: "벌어서 쌓인 돈", 판매비와관리비: "월급, 임차료 같은 운영비", 영업외수익: "이자처럼 장사 밖에서 생긴 돈", 영업외비용: "대출 이자 등",
  매출원가: "판 물건을 산 값", 법인세등: "이익에 붙는 세금",
};

type Amounts = { by: Map<string, CodeSum>; amt: Map<string, number>; plOpen: number; plMove: number; loose: Loose[] };
/** 재무상태표 계정의 그날 잔액(자산은 차변, 부채·자본은 대변이 +)과 손익 계정의 합 */
function bsAmounts(b: Balances, chart: Chart): Amounts {
  const { by, loose } = sumByCode(b.rows, chart), amt = new Map<string, number>();
  let plOpen = 0, plMove = 0;
  for (const [code, x] of by) {
    if (isPl(x.acc.cls)) { plOpen -= x.open; plMove -= x.dr - x.cr; continue; }
    const bal = x.open + x.dr - x.cr;
    amt.set(code, x.acc.cls === "asset" ? bal : -bal);
  }
  return { by, amt, plOpen, plMove, loose };
}
const split = (a: Amounts, mode: "year" | "before" | "mixed") => (mode === "year" ? { carry: 0, net: a.plOpen + a.plMove } : { carry: a.plOpen, net: a.plMove });
const add = (l: { amount: number }[]) => l.reduce((n, x) => n + x.amount, 0);
const addWas = (l: { was: number | null }[], has: boolean) => (has ? l.reduce((n, x) => n + (x.was ?? 0), 0) : null);

/**
 * 재무상태표. cur = 회계연도 첫날 ~ 기준일의 계정별 잔액, was = 견줄 날짜(보통 지난해 말)의 것. was 에 자료가 없으면 견줌 칸을 비운다.
 * 자산 = 부채 + 자본 확인은 늘 셈한다 (차·대가 맞는 전표만 있으면 원가를 몰라도 맞는다. 안 맞으면 표에 못 넣은 계정이 있다는 뜻).
 */
export function buildBs(cur: Balances, chart: Chart, opts: { was?: Balances | null; costUnknown?: boolean; /** 지점을 골라 보고 있다 (기초 잔액이 빠진다) */ branch?: boolean } = {}): Bs {
  const a = bsAmounts(cur, chart), mode = plOpenMode(cur, cur.from), { carry, net } = split(a, mode);
  const wasOk = !!opts.was && hasData(opts.was), w = wasOk ? bsAmounts(opts.was!, chart) : null, ws = w ? split(w, plOpenMode(opts.was!, opts.was!.from)) : null;
  const lineOf = (code: string, x: CodeSum | undefined, wx: CodeSum | undefined): StLine => {
    const acc = (x ?? wx)!.acc;
    return { code, name: lineName(acc, chart), amount: a.amt.get(code) ?? 0, was: w ? w.amt.get(code) ?? 0 : null, kind: "account", contra: isContra(acc), guess: acc.guess, custom: acc.custom, keys: chart.keysOf(code) };
  };
  const groupOf = (g: AccGroup): StGroup => {
    const codes = new Set([...a.amt.keys(), ...(w?.amt.keys() ?? [])]);
    const lines = [...codes].filter((c) => ((a.by.get(c) ?? w?.by.get(c))!.acc.group === g)).sort().map((c) => lineOf(c, a.by.get(c), w?.by.get(c))).filter((l) => l.amount !== 0 || !!l.was || !!a.by.get(l.code)?.dr || !!a.by.get(l.code)?.cr);
    if (g === "이익잉여금") {
      if (carry || ws?.carry) lines.push({ code: "carry", name: "지난 해까지의 손익", amount: carry, was: ws ? ws.carry : null, kind: "carry", keys: [] });
      lines.push({ code: "net", name: "당기순이익", amount: net, was: ws ? ws.net : null, kind: "net", keys: [] });
    }
    return { group: g, lines, total: add(lines), was: addWas(lines, !!w) };
  };
  const part = ([key, label, groups]: [string, string, AccGroup[]]): StPart => { const gs = groups.map(groupOf); return { key, label, groups: gs, total: gs.reduce((n, g) => n + g.total, 0), was: w ? gs.reduce((n, g) => n + (g.was ?? 0), 0) : null }; };
  const assets = BS_ASSET.map(part), liabilities = BS_LIAB.map(part), equity = part(["equity", "자본", BS_EQUITY]);
  const tot = (p: StPart[]) => p.reduce((n, x) => n + x.total, 0), wtot = (p: StPart[]) => (w ? p.reduce((n, x) => n + (x.was ?? 0), 0) : null);
  const totals = { assets: tot(assets), liabilities: tot(liabilities), equity: equity.total, wasAssets: wtot(assets), wasLiabilities: wtot(liabilities), wasEquity: equity.was };
  const chk = (A: number, L: number, E: number): BsCheck => ({ assets: A, liabilities: L, equity: E, diff: A - L - E, ok: A - L - E === 0 });
  const check = chk(totals.assets, totals.liabilities, totals.equity);
  const misses: Miss[] = [], data = hasData(cur);
  if (!data) misses.push({ key: "nodata", tone: "warn", to: "/books?tab=opening", text: `${dayText(cur.to)}에는 자료가 없어요. 전산 장부는 ${dayText(cur.start_on)}부터이고, 그 전 날짜는 기초 잔액을 넣어야 볼 수 있어요.` });
  else {
    commonMisses(cur, cur.to, a.loose, misses, opts.branch);
    if (mode === "mixed") misses.push({ key: "mixed", tone: "warn", text: "사업자마다 기초 잔액 날짜가 달라, 기초에 든 손익을 올해 것과 지난 해 것으로 나누지 못했어요. 사업자를 하나 골라서 보세요." });
    if (opts.costUnknown) misses.push({ key: "cost", tone: "warn", to: "/accounting?tab=profit", text: "판 물건의 산 값(매출원가)을 다 알지 못해요. 그만큼 재고자산과 당기순이익이 실제보다 많게 적혀 있어서, 당기순이익은 확정된 숫자가 아니에요." });
    if (!check.ok) misses.push({ key: "check", tone: "warn", text: a.loose.length ? "표에 넣지 못한 계정이 있어 자산과 부채와 자본의 합이 맞지 않아요." : "자산과 부채와 자본의 합이 맞지 않아요. 시산표에서 차변과 대변 합계를 확인해 주세요.", to: "/books?tab=trial" });
    if (mode === "year" && a.plOpen) misses.push({ key: "open_pl", tone: "info", text: "기초 잔액에 든 수익과 비용은 올해 1월부터 기초 날짜까지의 누계로 보고 당기순이익에 넣었어요." });
    if (carry) misses.push({ key: "carry", tone: "info", text: "지난 해까지의 손익은 따로 결산 전표를 만들지 않고, 이 표에서만 이월이익잉여금 쪽에 더해 보여요. 저장되는 숫자는 아니에요." });
    if (opts.was && !wasOk) misses.push({ key: "nowas", tone: "info", text: `${dayText(opts.was.to)}의 자료가 없어 지난해 말과는 견주지 못해요.` });
  }
  sortMiss(misses);
  return {
    on: cur.to, from: cur.from, wasOn: w ? opts.was!.to : null, assets, liabilities, equity, totals, net, carry, costUnknown: !!opts.costUnknown, check,
    wasCheck: w ? chk(totals.wasAssets!, totals.wasLiabilities!, totals.wasEquity!) : null,
    final: data && !misses.some((m) => m.tone === "warn"), empty: !data || (!a.by.size && !a.loose.length), misses,
  };
}

/* ── 손익계산서 ─────────────────────────────────────────────── */
export type IsKey = "sales" | "cogs" | "sga" | "other_in" | "other_out" | "tax";
export type IsStep = "gross" | "operating" | "pretax" | "net";
export type IsBlock = { key: IsKey; no: string; label: string; group: AccGroup; minus: boolean; lines: StLine[]; /** null = 알 수 없음 */ total: number | null; was: number | null };
export type IsTotal = { key: IsStep; no: string; label: string; sub: string; value: number | null; was: number | null };
export type Is = {
  from: string; to: string; blocks: Record<IsKey, IsBlock>; steps: Record<IsStep, IsTotal>; /** 표의 순서대로 */ order: (IsBlock | IsTotal)[];
  costUnknown: boolean; /** 기초 잔액에 든 손익을 함께 넣었는가 */ withOpen: boolean; final: boolean; empty: boolean; misses: Miss[];
};
const IS_BLOCKS: [IsKey, string, string, AccGroup, boolean][] = [
  ["sales", "Ⅰ", "매출액", "매출액", false], ["cogs", "Ⅱ", "매출원가", "매출원가", true], ["sga", "Ⅳ", "판매비와관리비", "판매비와관리비", true],
  ["other_in", "Ⅵ", "영업외수익", "영업외수익", false], ["other_out", "Ⅶ", "영업외비용", "영업외비용", true], ["tax", "Ⅸ", "법인세등", "법인세등", true],
];
export const isTotal = (x: IsBlock | IsTotal): x is IsTotal => "value" in x;
/** 손익 계정의 금액: 수익 묶음은 대변 − 차변, 비용 묶음은 차변 − 대변. withOpen 이면 기간 전 잔액(기초에 든 누계)도 더한다 */
function plAmounts(rows: Pick<BalanceRow, "k" | "open" | "dr" | "cr">[], chart: Chart, withOpen: boolean) {
  const { by, loose } = sumByCode(rows, chart), amt = new Map<string, number>();
  let hasOpen = false;
  for (const [code, x] of by) {
    if (!isPl(x.acc.cls)) continue;
    if (x.open) hasOpen = true;
    const v = x.dr - x.cr + (withOpen ? x.open : 0);
    amt.set(code, x.acc.cls === "income" ? -v : v);
  }
  return { by, amt, hasOpen, loose: loose.filter((l) => !l.code || Number(l.code.slice(0, 3)) >= 400) };
}
/**
 * 기초 잔액에 든 손익 계정을 이 기간 손익에 넣을지.
 * 기초 날짜가 기간 안이고 기간이 그 해 1월 1일부터일 때만 넣는다 (누계라서 중간부터는 나눌 수 없다 → split 으로 알린다).
 */
export function openPlUse(b: Pick<Balances, "from" | "to" | "openings">): "none" | "with" | "split" {
  const inside = b.openings.filter((o) => !!o.as_of && o.as_of >= b.from && o.as_of <= b.to);
  return !inside.length ? "none" : b.from === yearStart(b.from) ? "with" : "split";
}
export type IsOpts = { /** 지점을 골라 보고 있다 */ branch?: boolean; was?: Balances | null; costUnknown?: boolean; wasCostUnknown?: boolean; /** 달마다 보기처럼 기초를 빼고 움직임만 */ moveOnly?: boolean; /** 원가 말고 빠진 것이 있다 (plIncomplete) */ partial?: boolean };
export function buildIs(cur: Balances, chart: Chart, opts: IsOpts = {}): Is {
  const use = opts.moveOnly ? "none" : openPlUse(cur), a = plAmounts(cur.rows, chart, use === "with");
  const wasOk = !!opts.was && hasData(opts.was), w = wasOk ? plAmounts(opts.was!.rows, chart, openPlUse(opts.was!) === "with") : null;
  const unknown = !!opts.costUnknown, wasUnknown = !!opts.wasCostUnknown;
  const blocks = Object.fromEntries(IS_BLOCKS.map(([key, no, label, group, minus]): [IsKey, IsBlock] => {
    const codes = new Set([...a.amt.keys(), ...(w?.amt.keys() ?? [])]);
    const lines = [...codes].filter((c) => (a.by.get(c) ?? w?.by.get(c))!.acc.group === group).sort().map((c): StLine => {
      const acc = (a.by.get(c) ?? w?.by.get(c))!.acc;
      return { code: c, name: acc.name, amount: a.amt.get(c) ?? 0, was: w ? w.amt.get(c) ?? 0 : null, kind: "account", contra: isContra(acc), guess: acc.guess, custom: acc.custom, keys: chart.keysOf(c) };
    }).filter((l) => l.amount !== 0 || !!l.was);
    const cost = key === "cogs";
    return [key, { key, no, label, group, minus, lines, total: cost && unknown ? null : add(lines), was: !w || (cost && wasUnknown) ? null : addWas(lines, true) }];
  })) as Record<IsKey, IsBlock>;
  const t = (k: IsKey) => blocks[k].total, tw = (k: IsKey) => blocks[k].was;
  const calc = (get: (k: IsKey) => number | null, no: boolean) => {
    if (no) return { gross: null, operating: null, pretax: null, net: null };
    const v = (k: IsKey) => get(k) ?? 0, gross = v("sales") - v("cogs"), operating = gross - v("sga"), pretax = operating + v("other_in") - v("other_out");
    return { gross, operating, pretax, net: pretax - v("tax") };
  };
  const now = calc(t, unknown), old = calc(tw, !w || wasUnknown);
  const step = (key: IsStep, no: string, label: string, sub: string): IsTotal => ({ key, no, label, sub, value: now[key], was: old[key] });
  const steps: Record<IsStep, IsTotal> = {
    gross: step("gross", "Ⅲ", "매출총이익", "매출액 − 매출원가"), operating: step("operating", "Ⅴ", "영업이익", "매출총이익 − 판매비와관리비"),
    pretax: step("pretax", "Ⅷ", "법인세차감전순이익", "영업이익 + 영업외수익 − 영업외비용"), net: step("net", "Ⅹ", "당기순이익", "세금까지 뺀 이익"),
  };
  const misses: Miss[] = [], data = hasData(cur);
  if (!data) misses.push({ key: "nodata", tone: "warn", text: `이 기간에는 자료가 없어요. 전산 장부는 ${dayText(cur.start_on)}부터예요.` });
  else {
    if (unknown) misses.push({ key: "cost", tone: "warn", to: "/accounting?tab=profit", text: "판 물건의 산 값(매출원가)을 다 알지 못하는 기간이에요. 0원으로 치지 않고 매출총이익부터 당기순이익까지 「모름」으로 두었어요." });
    if (cur.from < cur.start_on && !cur.openings.some((o) => !!o.as_of && o.as_of <= cur.to)) misses.push({ key: "before", tone: "warn", text: `${dayText(cur.start_on)} 전의 매출과 비용은 전산 전표에 없어요. 이 표는 그 뒤 것만 더했어요.` });
    if (opts.branch) misses.push({ key: "branch", tone: "info", text: "지점을 고르면 그 지점에 적힌 거래만 더해요. 급여와 기초 잔액처럼 지점이 없는 것은 「공통」에 있어요." });
    if (use === "split" && a.hasOpen) misses.push({ key: "open_split", tone: "warn", text: "기초 잔액에 든 수익과 비용은 1월부터의 누계라 이 기간 것만 떼어 낼 수 없어서 넣지 않았어요. 기간을 1월 1일부터로 하면 함께 보여요." });
    if (use === "with" && a.hasOpen) misses.push({ key: "open_pl", tone: "info", text: "기초 잔액에 든 수익과 비용(1월부터 기초 날짜까지의 누계)을 함께 넣었어요." });
    if (cur.hidden) misses.push({ key: "hidden", tone: "warn", text: `급여 전표 ${cur.hidden}장은 급여를 볼 수 있는 사람에게만 보여서 빠졌어요. 그만큼 이익이 많게 보여요.` });
    if (cur.no_company) misses.push({ key: "no_company", tone: "warn", to: "/accounting?tab=company", text: `어느 사업자 것인지 모르는 전표 ${cur.no_company}장은 이 표에 없어요.` });
    if (a.loose.length) misses.push({ key: "loose", tone: "warn", to: "/books?tab=chart", text: `어느 묶음인지 모르는 계정 ${a.loose.length}개는 표에 넣지 못했어요. 계정과목에서 묶음을 정해 주세요.` });
    if (opts.partial && !unknown) misses.push({ key: "partial", tone: "warn", to: "/accounting?tab=profit", text: "아직 빠진 원가나 급여가 있어요. 월 손익 화면의 「알아 둘 것」을 먼저 확인해 주세요." });
    if (!t("tax") && !unknown) misses.push({ key: "tax", tone: "info", text: "법인세(개인은 소득세)는 세무사가 결산할 때 정해요. 전표로 넣기 전에는 세금 내기 전 이익과 같아요." });
    if (opts.was && !wasOk) misses.push({ key: "nowas", tone: "info", text: "지난해 같은 기간은 자료가 없어 견주지 못해요." });
  }
  sortMiss(misses);
  const b = blocks, s = steps;
  return {
    from: cur.from, to: cur.to, blocks, steps, order: [b.sales, b.cogs, s.gross, b.sga, s.operating, b.other_in, b.other_out, s.pretax, b.tax, s.net],
    costUnknown: unknown, withOpen: use === "with", final: data && !misses.some((m) => m.tone === "warn"), empty: !data || !a.amt.size, misses,
  };
}
/** 달마다 보기: by=month 로 받은 줄(t = YYYY-MM)을 달마다 나눠 같은 양식으로. 기초에 든 누계는 달에 넣지 않는다 */
export function buildIsMonths(byMonth: Balances, chart: Chart, months: string[], costUnknown: (ym: string) => boolean = () => false): { ym: string; is: Is }[] {
  return months.map((ym) => ({ ym, is: buildIs({ ...byMonth, rows: byMonth.rows.filter((r) => r.t === ym) }, chart, { moveOnly: true, costUnknown: costUnknown(ym) }) }));
}

/* ── 원가를 아는가 (월 손익과 같은 규칙) ─────────────────────── */
export type CostState = { /** 매출원가를 통째로 모른다 → 이익은 「모름」 */ unknown: boolean; /** 일부 원가나 급여가 빠져 있다 → 확정 아님 */ partial: boolean };
const COST_NOTES = ["machines", "parts", "parts_from", "loose", "pay", "no_company"];
/**
 * gl_sums 의 「모르는 것」으로 이 기간의 원가를 아는지 본다 (profitLoss.ts buildPl · plNotes 와 같은 규칙).
 * 시작일 전부터인 기간은 원가를 다 알 수 없지만, 그 기간을 덮는 기초 잔액(세무사 시산표의 누계)이 있으면 그 숫자를 믿는다.
 */
export function costState(sums: GlSums, accounts: AccountMap, b: Pick<Balances, "to" | "openings">, today: string, pick: { company: boolean; branch: boolean }): CostState {
  const pl = buildPl(sums, accounts), covered = b.openings.length > 0 && b.openings.every((o) => !!o.as_of && o.as_of <= b.to);
  return { unknown: pl.noCost || (pl.mj && !covered), partial: plNotes(sums, today, pick).some((n) => COST_NOTES.includes(n.key)) };
}
/** 달마다 원가를 모르는지 */
export function monthCostUnknown(sums: GlSums, accounts: AccountMap): (ym: string) => boolean {
  const bad = new Set(monthsOf(sums.from, sums.to).filter((m) => { const [from, to] = plRange(m, "month"), pl = buildPl({ ...sums, from, to }, accounts, (x) => x === m); return pl.mj || pl.noCost; }));
  return (ym) => bad.has(ym);
}
/** 달마다 보기의 표: 과목마다 한 줄, 달마다 한 칸 + 합계. 합계는 total(기초에 든 누계까지)의 값이다 */
export type MonthRow = FlatRow & { m: (number | null)[] };
export function isMonthRows(total: Is, months: { ym: string; is: Is }[]): MonthRow[] {
  const out: MonthRow[] = [], all = [total, ...months.map((x) => x.is)];
  for (const x of total.order) {
    if (isTotal(x)) { out.push({ id: x.key, level: 0, kind: "total", no: x.no, label: x.label, hint: x.sub, value: x.value, was: null, word: x.value === null ? "모름" : undefined, m: months.map((mo) => mo.is.steps[x.key].value) }); continue; }
    out.push({ id: x.key, level: 0, kind: "group", no: x.no, label: x.label, value: x.total, was: null, word: x.total === null ? "모름" : undefined, m: months.map((mo) => mo.is.blocks[x.key].total) });
    const lines = new Map<string, StLine>();
    for (const is of all) for (const l of is.blocks[x.key].lines) if (!lines.has(l.code)) lines.set(l.code, l);
    for (const l of [...lines.values()].sort((a, b) => a.code.localeCompare(b.code))) {
      out.push({ id: `${x.key}:${l.code}`, level: 2, kind: "line", code: l.code, label: l.name, value: total.blocks[x.key].lines.find((t) => t.code === l.code)?.amount ?? 0, was: null, contra: l.contra, keys: l.keys, m: months.map((mo) => mo.is.blocks[x.key].lines.find((t) => t.code === l.code)?.amount ?? 0) });
    }
  }
  return out;
}

/* ── 표로 펴기 (화면·엑셀·인쇄가 같은 줄을 쓴다) ─────────────── */
export type FlatRow = {
  id: string; /** 0 = 큰 묶음·합계, 1 = 묶음, 2 = 계정 */ level: 0 | 1 | 2; kind: "head" | "group" | "line" | "total" | "check";
  no?: string; label: string; hint?: string; code?: string; value: number | null; was: number | null; /** 금액 대신 적을 말 (모름 등) */ word?: string; tag?: string; contra?: boolean; keys?: string[];
};
export function bsRows(bs: Bs): FlatRow[] {
  const out: FlatRow[] = [], soft = bs.final ? undefined : "확정 아님";
  const lines = (g: StGroup) => g.lines.map((l): FlatRow => ({
    id: `${g.group}:${l.code}`, level: 2, kind: "line", code: l.kind === "account" && !l.merged ? l.code : undefined, label: l.kind === "net" && bs.costUnknown ? "당기순이익 (장부에 적힌 만큼)" : l.name,
    hint: l.kind === "carry" ? "이월이익잉여금에 더해 보여요" : l.kind === "net" ? "올해 번 돈. 손익계산서와 같아요" : undefined, value: l.amount, was: l.was, contra: l.contra,
    tag: l.kind === "net" && bs.costUnknown ? "원가 모름" : l.guess ? "묶음 짐작" : undefined, keys: l.keys.length ? l.keys : undefined,
  }));
  const parts = (head: string, ps: StPart[], total: number, was: number | null, single = false) => {
    out.push({ id: `h:${head}`, level: 0, kind: "head", label: head, value: null, was: null });
    for (const p of ps) {
      const flat = p.groups.length === 1 && p.groups[0].group === p.label;
      if (!single) out.push({ id: `p:${p.key}`, level: flat ? 1 : 0, kind: "group", label: p.label, hint: GROUP_HINT[p.label as keyof typeof GROUP_HINT], value: p.total, was: p.was });
      for (const g of p.groups) {
        if (!flat) out.push({ id: `g:${g.group}`, level: 1, kind: "group", label: g.group === "기타포괄손익" ? "기타포괄손익누계액" : g.group, hint: GROUP_HINT[g.group], value: g.total, was: g.was });
        out.push(...lines(g));
      }
    }
    out.push({ id: `t:${head}`, level: 0, kind: "total", label: `${head} 합계`, value: total, was, tag: soft });
  };
  parts("자산", bs.assets, bs.totals.assets, bs.totals.wasAssets);
  parts("부채", bs.liabilities, bs.totals.liabilities, bs.totals.wasLiabilities);
  parts("자본", [bs.equity], bs.totals.equity, bs.totals.wasEquity, true);
  out.push({ id: "t:le", level: 0, kind: "total", label: "부채와 자본 합계", value: bs.totals.liabilities + bs.totals.equity, was: bs.wasCheck ? bs.wasCheck.liabilities + bs.wasCheck.equity : null, tag: soft });
  out.push({ id: "check", level: 0, kind: "check", label: "자산 − (부채 + 자본)", hint: "0이어야 맞아요", value: bs.check.diff, was: bs.wasCheck?.diff ?? null, word: bs.check.ok ? "맞아요" : undefined });
  return out;
}
export function isRows(is: Is): FlatRow[] {
  const out: FlatRow[] = [];
  for (const x of is.order) {
    if (isTotal(x)) { out.push({ id: x.key, level: 0, kind: "total", no: x.no, label: x.label, hint: x.sub, value: x.value, was: x.was, word: x.value === null ? "모름" : undefined, tag: x.value !== null && !is.final ? "확정 아님" : undefined }); continue; }
    out.push({ id: x.key, level: 0, kind: "group", no: x.no, label: x.label, hint: GROUP_HINT[x.group], value: x.total, was: x.was, word: x.total === null ? "모름" : undefined });
    for (const l of x.lines) out.push({ id: `${x.key}:${l.code}`, level: 2, kind: "line", code: l.code, label: l.name, value: l.amount, was: l.was, contra: l.contra, tag: l.guess ? "묶음 짐작" : undefined, keys: l.keys });
  }
  return out;
}
/** 엑셀·인쇄의 금액 칸: 모르는 값은 말로 */
export const cellOf = (r: FlatRow, v: number | null = r.value): string | number => (r.kind === "head" ? "" : r.kind === "check" && v === 0 ? "맞아요" : v === null ? (r.word ?? "") : v);

/* ── 기초 잔액 ─────────────────────────────────────────────── */
export type OpeningTotals = { dr: number; cr: number; diff: number; n: number };
export function openingTotals(lines: Pick<OpeningLine, "dr" | "cr">[]): OpeningTotals {
  const dr = lines.reduce((n, l) => n + (l.dr || 0), 0), cr = lines.reduce((n, l) => n + (l.cr || 0), 0);
  return { dr, cr, diff: dr - cr, n: lines.filter((l) => l.dr || l.cr).length };
}
export type OpeningProblem = { key: "empty" | "account" | "both" | "amount" | "dup" | "diff" | "date" | "side" | "pl"; block: boolean; text: string; rows?: number[] };
/** 저장하기 전에 볼 것. block 이 하나라도 있으면 저장하지 못한다. rows 는 줄 번호(0부터) */
export function openingProblems(lines: OpeningLine[], chart: Chart, asOf: string | null, startOn: string | null, won: (n: number) => string = (n) => `${n.toLocaleString("ko-KR")}원`): OpeningProblem[] {
  const out: OpeningProblem[] = [], used = lines.map((l, i) => ({ l, i })).filter((x) => x.l.k || x.l.dr || x.l.cr);
  const rows = (f: (l: OpeningLine) => boolean) => used.filter((x) => f(x.l)).map((x) => x.i);
  if (!asOf) out.push({ key: "date", block: true, text: "기준 날짜를 골라 주세요. 그날이 끝났을 때의 잔액을 넣어요." });
  else if (startOn && asOf < addDays(startOn, -1)) out.push({ key: "date", block: true, text: `기준 날짜는 ${dayText(addDays(startOn, -1))}(전산 장부를 시작하기 하루 전)이거나 그 뒤여야 해요.` });
  if (!used.length) { out.push({ key: "empty", block: true, text: "넣은 줄이 없어요." }); return out; }
  const acc = (l: OpeningLine) => { const c = chart.codeOf(l.k); return c ? chart.byCode.get(c) : undefined; };
  const noAcc = rows((l) => !acc(l)), both = rows((l) => !!l.dr && !!l.cr), bad = rows((l) => l.dr < 0 || l.cr < 0 || !Number.isInteger(l.dr || 0) || !Number.isInteger(l.cr || 0)), zero = rows((l) => !!acc(l) && !l.dr && !l.cr);
  if (noAcc.length) out.push({ key: "account", block: true, rows: noAcc, text: `계정을 고르지 않았거나 계정과목표에 없는 줄이 ${noAcc.length}개 있어요.` });
  if (both.length) out.push({ key: "both", block: true, rows: both, text: `차변과 대변을 함께 적은 줄이 ${both.length}개 있어요. 잔액은 한쪽에만 적어요.` });
  if (bad.length) out.push({ key: "amount", block: true, rows: bad, text: `금액이 0보다 작거나 원 단위가 아닌 줄이 ${bad.length}개 있어요.` });
  if (zero.length) out.push({ key: "amount", block: true, rows: zero, text: `금액이 비어 있는 줄이 ${zero.length}개 있어요. 지우거나 금액을 적어 주세요.` });
  const seen = new Map<string, number>(), dup: number[] = [];
  for (const { l, i } of used) { const c = chart.codeOf(l.k); if (!c) continue; const id = `${c}|${(l.p ?? "").trim()}`; if (seen.has(id)) dup.push(i); else seen.set(id, i); }
  if (dup.length) out.push({ key: "dup", block: true, rows: dup, text: `같은 계정(같은 거래처)을 두 번 적은 줄이 ${dup.length}개 있어요. 하나로 합쳐 주세요.` });
  const t = openingTotals(used.map((x) => x.l));
  if (t.diff) out.push({ key: "diff", block: true, text: `차변 합계가 대변 합계보다 ${won(Math.abs(t.diff))} ${t.diff > 0 ? "많아요" : "적어요"}. 두 합계가 같아야 저장할 수 있어요.` });
  const odd = rows((l) => { const a = acc(l); return !!a && !isContra(a) && !isPl(a.cls) && ((a.cls === "asset" && !!l.cr) || (a.cls !== "asset" && !!l.dr)); });
  if (odd.length) out.push({ key: "side", block: false, rows: odd, text: `보통과 반대쪽에 잔액이 있는 줄이 ${odd.length}개 있어요 (자산인데 대변, 부채·자본인데 차변). 맞는지 한 번 봐 주세요.` });
  const pl = rows((l) => { const a = acc(l); return !!a && isPl(a.cls); });
  if (pl.length && asOf) out.push({ key: "pl", block: false, rows: pl, text: asOf.slice(5) === "12-31" ? `수익과 비용 계정이 ${pl.length}개 들어 있어요. 12월 31일 잔액이면 보통 결산이 끝나 수익과 비용이 없어요. 그대로 두면 지난 해 손익으로 보고 이월이익잉여금에 더해 보여요.` : `수익과 비용 계정이 ${pl.length}개 들어 있어요. ${asOf.slice(0, 4)}년 1월 1일부터 ${dayText(asOf)}까지의 누계로 보고 그 해 손익에 넣어요.` });
  return out;
}
export function addDays(d: string, n: number): string {
  const t = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)) + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
/** 저장할 모양: 빈 줄을 빼고 열쇠를 「acc:번호」로, 번호 순으로 */
export function openingPayload(lines: OpeningLine[], chart: Chart): OpeningLine[] {
  return lines.filter((l) => l.k && (l.dr || l.cr)).map((l) => ({ k: `acc:${chart.codeOf(l.k)}`, p: l.p?.trim() || null, dr: l.dr || 0, cr: l.cr || 0 })).sort((a, b) => a.k.localeCompare(b.k) || (a.p ?? "").localeCompare(b.p ?? ""));
}
/** 묶음마다 차변·대변 합 (미리보기) */
export function openingByClass(lines: OpeningLine[], chart: Chart): { cls: AccClass; label: string; dr: number; cr: number; n: number }[] {
  const LABEL: Record<AccClass, string> = { asset: "자산", liability: "부채", equity: "자본", income: "수익", expense: "비용" };
  return (Object.keys(LABEL) as AccClass[]).map((cls) => {
    const l = lines.filter((x) => { const c = chart.codeOf(x.k); return !!c && chart.byCode.get(c)?.cls === cls; });
    return { cls, label: LABEL[cls], ...openingTotals(l) };
  }).map(({ diff: _d, ...x }) => x);
}

/* ── 계정과목표 ─────────────────────────────────────────────── */
export type ChartRow = ChartAccount & { /** 전산이 저절로 이 번호로 적는 일 */ auto: { key: string; label: string; sure: boolean }[]; active: boolean; sure: boolean };
export const CLASS_LABEL: Record<AccClass, string> = { asset: "자산", liability: "부채", equity: "자본", income: "수익", expense: "비용" };
/** 계정과목표의 줄: 끈 계정까지 모두, 전산이 저절로 쓰는 일을 붙여서. sure = false 는 번호를 세무사에게 확인하기 전 */
export function chartRows(chart: Chart, map: AccountMap, custom: CustomAccount[] = []): ChartRow[] {
  const auto = new Map<string, ChartRow["auto"]>();
  for (const a of ALL_ACCOUNTS) {
    const m = map[a.key] ?? { code: a.code, custom: false };
    auto.set(m.code, [...(auto.get(m.code) ?? []), { key: a.key, label: a.label, sure: m.custom || a.sure }]);
  }
  const off = new Set(custom.filter((c) => !c.is_active).map((c) => c.code));
  return [...chart.byCode.values()].sort((a, b) => a.code.localeCompare(b.code)).map((a) => {
    const jobs = auto.get(a.code) ?? [];
    return { ...a, auto: jobs, active: !off.has(a.code), sure: !a.guess && jobs.every((j) => j.sure) };
  });
}
/** 번호·이름·전산이 쓰는 일로 찾기 */
export function findChartRows(rows: ChartRow[], q: string, cls: AccClass | "" = "", only: "" | "auto" | "custom" | "unsure" = ""): ChartRow[] {
  const t = q.replace(/\s/g, "").toLowerCase();
  return rows.filter((r) => (!cls || r.cls === cls) && (!only || (only === "auto" ? r.auto.length > 0 : only === "custom" ? !!r.custom : !r.sure))
    && (!t || r.code.startsWith(t) || `${r.name}${r.group}${r.auto.map((j) => j.label).join("")}`.replace(/\s/g, "").toLowerCase().includes(t)));
}
/** 새 계정을 더하기 전에 볼 것. 문제가 없으면 null */
export function accountProblem(p: { code: string; name: string; grp: AccGroup | null }, chart: Chart, editing = false): string | null {
  const code = p.code.trim(), name = p.name.trim();
  if (!/^\d{3,6}$/.test(code)) return "번호는 숫자 3~6자리로 적어 주세요.";
  if (!name) return "이름을 적어 주세요.";
  if (name.length > 30) return "이름은 30자까지 적을 수 있어요.";
  const has = chart.byCode.get(code);
  if (has && !editing) return `${code}번은 이미 「${has.name}」 계정이에요.`;
  if (has && editing && !has.custom) return `${code}번은 기본 계정이라 여기서 바꾸지 못해요.`;
  if (!p.grp && !groupOfCode(code)) return "이 번호는 어느 묶음인지 정해져 있지 않아요. 묶음을 골라 주세요.";
  return null;
}

/* ── 제출용 (통합계정) · 구성비 ─────────────────────────────── */
/**
 * 제출용 표에서 한 줄로 묶는 계정. 설명서가 기본으로 든 셋(현금및현금성자산·매출채권·매입채무)만 둔다. 그 밖의 묶음은 세무사가 정해 주면 더한다.
 * 묶은 줄은 번호가 없어 원장으로 내려가지 않는다(관리용에서 본다).
 */
export const SUBMIT_MERGE: { name: string; codes: string[]; contra?: boolean }[] = [
  { name: "현금및현금성자산", codes: ["101", "102", "103"] }, { name: "매출채권", codes: ["108", "110"] }, { name: "대손충당금 (매출채권)", codes: ["109", "111"], contra: true }, { name: "매입채무", codes: ["251", "252"] },
];
const mergeOf = (code: string) => SUBMIT_MERGE.find((m) => m.codes.includes(code));
/** 재무제표 줄을 제출용으로: 묶는 계정은 처음 나온 자리에 한 줄로 */
export function submitLines(lines: StLine[]): StLine[] {
  const out: StLine[] = [], at = new Map<string, StLine>();
  for (const l of lines) {
    const m = l.kind === "account" ? mergeOf(l.code) : undefined;
    if (!m) { out.push(l); continue; }
    const has = at.get(m.name);
    if (has) { has.amount += l.amount; has.was = has.was === null && l.was === null ? null : (has.was ?? 0) + (l.was ?? 0); has.keys.push(...l.keys); continue; }
    const x: StLine = { ...l, code: `m:${m.name}`, name: m.name, contra: m.contra, guess: undefined, custom: undefined, keys: [...l.keys], merged: true };
    at.set(m.name, x); out.push(x);
  }
  return out;
}
/** 재무상태표 전체를 제출용으로 (합계는 그대로) */
export function submitBs(bs: Bs): Bs {
  const part = (p: StPart): StPart => ({ ...p, groups: p.groups.map((g) => ({ ...g, lines: submitLines(g.lines) })) });
  return { ...bs, assets: bs.assets.map(part), liabilities: bs.liabilities.map(part), equity: part(bs.equity) };
}
/** 구성비(%): 재무상태표는 자산 합계, 손익계산서는 매출액에 견준다. 밑이 0 이거나 값을 모르면 null (0% 로 적지 않는다) */
export const ratioOf = (v: number | null, base: number | null): number | null => (v === null || !base ? null : Math.round((v / base) * 10000) / 100);
export const ratioText = (r: number | null) => (r === null ? "" : `${r.toFixed(2)}%`);

/* ── 기간별 손익 (월·분기·반기, 전년 대비) ───────────────────── */
export type BucketUnit = "month" | "quarter" | "half";
export type Bucket = { id: string; label: string; months: string[] };
/** 조회한 달들을 달·분기·반기로 묶는다. 묶음에는 조회 기간 안의 달만 든다 */
export function bucketsOf(months: string[], unit: BucketUnit): Bucket[] {
  const out: Bucket[] = [];
  for (const ym of months) {
    const y = ym.slice(0, 4), m = Number(ym.slice(5, 7));
    const [id, label] = unit === "month" ? [ym, `${m}월`] : unit === "quarter" ? [`${y}-Q${Math.ceil(m / 3)}`, `${Math.ceil(m / 3)}분기`] : [`${y}-H${m <= 6 ? 1 : 2}`, m <= 6 ? "상반기" : "하반기"];
    const last = out[out.length - 1];
    if (last?.id === id) last.months.push(ym); else out.push({ id, label, months: [ym] });
  }
  return out;
}
/** 묶음마다 손익계산서. 묶음 안의 어느 달이든 원가를 모르면 그 묶음의 이익은 모름 */
export function buildIsBuckets(byMonth: Balances, chart: Chart, buckets: Bucket[], costUnknown: (ym: string) => boolean = () => false): { ym: string; is: Is }[] {
  return buckets.map((b) => ({ ym: b.id, is: buildIs({ ...byMonth, rows: byMonth.rows.filter((r) => !!r.t && b.months.includes(r.t)) }, chart, { moveOnly: true, costUnknown: b.months.some(costUnknown) }) }));
}
/** 한 해 앞의 같은 달 */
export const monthYearAgo = (ym: string) => `${Number(ym.slice(0, 4)) - 1}${ym.slice(4)}`;
/** 전년 대비 표: 당기 줄에 전기 값을 붙인다 (w = 묶음마다 전기, wasSum = 전기 합계). 전기에만 있는 계정도 줄로 나온다 */
export type YoyRow = MonthRow & { w: (number | null)[]; wasSum: number | null };
export function yoyRows(cur: MonthRow[], was: MonthRow[] | null): YoyRow[] {
  const n = cur[0]?.m.length ?? 0, none = Array.from({ length: n }, () => null as number | null), old = new Map((was ?? []).map((r) => [r.id, r]));
  const out: YoyRow[] = [], seen = new Set(cur.map((r) => r.id));
  const extra = (block: string) => (was ?? []).filter((r) => r.kind === "line" && r.id.startsWith(`${block}:`) && !seen.has(r.id)).map((r): YoyRow => ({ ...r, value: 0, m: none.map(() => 0), w: r.m, wasSum: r.value }));
  cur.forEach((r, i) => {
    const o = old.get(r.id);
    out.push({ ...r, w: o ? o.m : was && r.kind === "line" ? none.map(() => 0) : none, wasSum: o ? o.value : was && r.kind === "line" ? 0 : null });
    const next = cur[i + 1];
    if ((r.kind === "group" || r.kind === "line") && (!next || next.kind !== "line")) out.push(...extra(r.id.split(":")[0]));
  });
  return out;
}
/** 합계잔액시산표를 제출용으로: 묶는 계정의 네 칸을 그대로 더한다 (합계줄은 그대로라 차변 = 대변 확인이 바뀌지 않는다) */
export function submitTrial<L extends { kind: string; id: string; name: string; code?: string; keys?: string[]; guess?: boolean; drBal: number; drSum: number; crSum: number; crBal: number }>(lines: L[]): L[] {
  const out: L[] = [], at = new Map<string, L>();
  for (const l of lines) {
    const m = l.kind === "account" && l.code ? mergeOf(l.code) : undefined;
    if (!m) { out.push(l); continue; }
    const has = at.get(m.name);
    if (has) { has.drBal += l.drBal; has.drSum += l.drSum; has.crSum += l.crSum; has.crBal += l.crBal; has.keys = [...(has.keys ?? []), ...(l.keys ?? [])]; continue; }
    const x: L = { ...l, id: `m:${m.name}`, name: m.name, code: "", guess: false, keys: [...(l.keys ?? [])] };
    at.set(m.name, x); out.push(x);
  }
  return out;
}
