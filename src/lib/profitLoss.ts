/**
 * 월 손익: 저장된 전표의 달 합계(gl_sums, 0157)를 「판 돈 − 물건 값 = 남은 돈 − 월급 − 그 밖의 비용 = 번 돈」으로 묶는다.
 * 모르는 원가는 0원으로 두지 않고 말로 알려 주고, 천년경영 때(시작일 전)는 원가를 다 알 수 없어 남은 돈을 「모름」으로 둔다.
 */
import type { AccountMap } from "./douzoneExport";
import { accountOf, glKey, plGroup, type PlGroup } from "./glAccounts";

export type GlSumRow = { ym: string; grp: string; k: string; dr: number; cr: number };
export type GlSums = {
  from: string; to: string; start_on: string; ran_at: string | null; rows: GlSumRow[];
  unknown: { machines: number; parts: number; machine_price: number; no_company: { /** 입금 전표까지 모두 */ all: number; n: number; sales: number }; no_branch: number; pay_hidden: number; pay_months: string[]; asset_months: string[]; adjusts: number; parts_from: string | null; /** 창고에서 빠지지 않은 거래 입력 줄 */ loose: number; bank_pending: number };
};
export type PlLine = { key: string; label: string; code: string; account: string; sure: boolean; amount: number };
export type PlBlock = { key: PlGroup; label: string; total: number; lines: PlLine[] };
export type Pl = {
  from: string; to: string; mj: boolean; /** 부품 원가를 전혀 모르는 기간 */ noCost: boolean; blocks: Record<PlGroup, PlBlock>; sales: number; /** null = 원가를 알 수 없음 */ gross: number | null; net: number | null; empty: boolean;
};
export const PL_LABEL: Record<PlGroup, string> = { sales: "판 돈", cogs: "물건 값", pay: "월급·보험", cost: "그 밖의 비용", other_in: "이자 받은 것 등", other_out: "대출 이자" };
const GROUPS = Object.keys(PL_LABEL) as PlGroup[];
const INCOME: PlGroup[] = ["sales", "other_in"];

export function buildPl(s: Pick<GlSums, "from" | "to" | "start_on" | "rows" | "unknown">, accounts: AccountMap, only?: (ym: string) => boolean): Pl {
  const sum = new Map<string, number>();
  for (const r of s.rows) {
    if (only && !only(r.ym)) continue;
    const k = glKey(r.k), g = plGroup(k);
    if (g) sum.set(k, (sum.get(k) ?? 0) + (INCOME.includes(g) ? r.cr - r.dr : r.dr - r.cr));
  }
  const blocks = Object.fromEntries(GROUPS.map((g) => {
    const lines = [...sum].filter(([k, v]) => v !== 0 && plGroup(k) === g).map(([k, amount]): PlLine => {
      const d = accountOf(k), a = accounts[k];
      return { key: k, amount, label: label(k, d?.label), code: a?.code ?? d?.code ?? "", account: a?.name ?? d?.name ?? k, sure: a?.custom || (d?.sure ?? false) };
    }).sort((a, b) => b.amount - a.amount);
    return [g, { key: g, label: PL_LABEL[g], total: lines.reduce((n, l) => n + l.amount, 0), lines }];
  })) as Record<PlGroup, PlBlock>;
  const mj = s.from < s.start_on, t = (g: PlGroup) => blocks[g].total;
  // 부품을 팔았는데 부품 원가 기록이 아직 시작되지 않은 기간: 0원으로 치지 않고 모름
  const noCost = !!s.unknown.parts_from && s.unknown.parts_from > s.to && !blocks.cogs.lines.length && blocks.sales.lines.some((l) => l.key === "sales_goods");
  const gross = mj || noCost ? null : t("sales") - t("cogs");
  return { from: s.from, to: s.to, mj, noCost, blocks, sales: t("sales"), gross, net: gross === null ? null : gross - t("pay") - t("cost") + t("other_in") - t("other_out"), empty: !sum.size };
}
/** 화면에 쓰는 쉬운 이름 */
const LABEL: Record<string, string> = {
  sales_goods: "부품과 그 밖", sales_machine: "기계", sales_labor: "공임·출장비", sales_discount: "깎아 준 돈", cogs: "나간 부품 값", "cogs:machine": "판 기계의 산 값", "cogs:repair": "재고 기계에 쓴 부품",
  "pay:wage": "월급 (모두 합쳐서)", "pay:insurance": "4대보험 회사 몫", "asset:dep": "감가상각", "bank:tax_other": "지방세 등", "bank:card_fee": "카드 수수료", "bank:loan_interest": "대출 이자", "bank:interest_income": "예금 이자", "bank:misc_income": "보조금·보험금",
};
const label = (k: string, d?: string) => LABEL[k] ?? (k.startsWith("exp:") ? k.slice(4) : d ?? k);

export type PlNote = { key: string; tone: "warn" | "info"; text: string; to?: string };
const ymText = (ym: string) => `${Number(ym.slice(5, 7))}월`;
const dayText = (d: string) => `${Number(d.slice(0, 4))}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
/** from ~ to 사이의 달 */
export function monthsOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 1, e = Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7)) - 1; m <= e; m++) out.push(`${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`);
  return out;
}
/** 이 손익을 볼 때 알아 둘 것. 빠진 것이 있으면 먼저 */
export function plNotes(s: GlSums, today: string, pick: { company: boolean; branch: boolean }): PlNote[] {
  const u = s.unknown, out: PlNote[] = [], warn = (key: string, text: string, to?: string) => out.push({ key, tone: "warn", text, to }), info = (key: string, text: string, to?: string) => out.push({ key, tone: "info", text, to });
  if (s.from < s.start_on) info("mj", `${dayText(s.start_on)} 전은 천년경영 장부예요. 그때 산 값을 다 알 수 없어 남은 돈과 번 돈은 셈하지 않아요.`);
  if (s.to >= s.start_on) {
    if (u.machines) warn("machines", `산 값을 모르는 기계가 ${u.machines}대 있어요. 그만큼 남은 돈이 실제보다 많게 보여요.`, "/used-machines?view=profit");
    if (u.parts) warn("parts", `산 값을 모르는 부품이 나간 달이 있어요. 부품관리에서 매입가를 적으면 바로 맞춰져요.`, "/accounting?tab=stock");
    if (u.parts_from && u.parts_from > s.from && u.parts_from > s.start_on) warn("parts_from", `나간 부품 값은 ${dayText(u.parts_from)}부터 알 수 있어요. 그 전 것은 물건 값에 없어요.`);
    if (u.loose) warn("loose", `창고와 이어지지 않은 판매 줄이 ${u.loose}개 있어요. 산 값을 알 수 없어 물건 값에 없어요.`);
    if (u.pay_hidden) warn("pay_hidden", "월급은 적은 사람의 합계라 급여를 볼 수 있는 사람에게만 보여요. 여기 번 돈에는 빠져 있어요.");
    const miss = monthsOf(s.from > s.start_on ? s.from : s.start_on, s.to).filter((m) => m < today.slice(0, 7) && !u.pay_months.includes(m));
    if (miss.length && pick.company && !u.pay_hidden && !pick.branch) info("pay_company", `${miss.map(ymText).join("·")} 월급이 이 사업자에는 없어요. 다른 사업자에서 주면 그대로 두면 돼요.`);
    else if (miss.length && !u.pay_hidden && !pick.branch) warn("pay", `${miss.map(ymText).join("·")} 월급이 아직 없어요. 급여를 확정하면 들어와요. 그만큼 번 돈이 많게 보여요.`);
    if (pick.branch) info("pay_branch", "월급은 지점으로 나누지 않아요. 「전체」나 「공통」에서 보여요.");
    if (!u.asset_months.length) info("asset", "감가상각은 「장부 자산」에 적으면 들어와요.", "/accounting?tab=assets");
    if (u.machine_price) info("machine_price", `기계 ${u.machine_price}대는 원가표가 비어 있어 기계에 적힌 매입가로 셈했어요.`);
  }
  if (pick.company && u.no_company.n) warn("no_company", `어느 사업자 것인지 모르는 거래 ${u.no_company.n}건은 여기 없어요.`, "/accounting?tab=company");
  if (pick.branch && u.no_branch) info("no_branch", `지점이 안 적힌 거래 ${u.no_branch}건은 「공통」에 있어요.`);
  if (u.bank_pending) info("bank", `아직 정리 안 한 통장 줄이 ${u.bank_pending}건 있어요. 정리하면 숫자가 바뀔 수 있어요.`, "/bank");
  if (u.adjusts) info("adjusts", "마감한 달을 뒤늦게 고친 금액이 이 기간에 들어 있어요. 「전표」에서 정정을 찾아보세요.", "/accounting?tab=vouchers&kind=adjust");
  return out.sort((a, b) => Number(b.tone === "warn") - Number(a.tone === "warn"));
}
/** 번 돈이 아직 온전하지 않은가 */
export const plIncomplete = (notes: PlNote[]) => notes.some((n) => ["machines", "parts", "parts_from", "loose", "pay", "pay_hidden", "no_company"].includes(n.key));

const pad = (n: number) => String(n).padStart(2, "0");
export function plRange(ym: string, mode: "month" | "ytd"): [string, string] {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)), end = `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
  return [mode === "ytd" ? `${y}-01-01` : `${ym}-01`, end];
}
const monthRange = (m: string) => { const [from, to] = plRange(m, "month"); return { from, to }; };
export const addMonth = (ym: string, n: number) => { const v = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n; return `${Math.floor(v / 12)}-${pad((v % 12) + 1)}`; };
/** 견줌: 얼마나 늘고 줄었나. 견줄 것이 없으면 null */
export function diffText(now: number | null, was: number | null | undefined, won: (n: number) => string): { text: string; up: boolean | null } | null {
  if (now === null || was == null) return null;
  const d = now - was;
  if (!d) return { text: "그대로", up: null };
  const pct = was > 0 && now >= 0 ? ` (${d > 0 ? "+" : "−"}${Math.abs(Math.round((d / was) * 100))}%)` : "";
  return { text: `${won(Math.abs(d))} ${d > 0 ? "늘었어요" : "줄었어요"}${pct}`, up: d > 0 };
}

export type SheetRow = Record<string, string | number>;
/** 엑셀: 항목마다 한 줄, 달마다 한 칸 + 합계 */
export function plSheetRows(s: GlSums, accounts: AccountMap): SheetRow[] {
  const months = monthsOf(s.from, s.to), all = buildPl(s, accounts), by = months.map((m) => buildPl({ ...s, ...monthRange(m) }, accounts, (x) => x === m));
  const cell = (v: number | null) => v ?? "모름";
  const row = (name: string, code: string, get: (p: Pl) => number | null, memo = ""): SheetRow => ({ 항목: name, 계정: code, ...Object.fromEntries(months.map((m, i) => [`${m.slice(0, 4)}.${m.slice(5)}`, cell(get(by[i]))])), 합계: cell(get(all)), 비고: memo });
  const block = (g: PlGroup) => all.blocks[g].total || all.blocks[g].lines.length ? [
    row(PL_LABEL[g], "", (p) => (g === "cogs" && (p.mj || p.noCost) ? null : p.blocks[g].total)),
    ...[...new Set([...all.blocks[g].lines, ...by.flatMap((p) => p.blocks[g].lines)].map((l) => l.key))].map((k) => { const l = [all, ...by].flatMap((p) => p.blocks[g].lines).find((x) => x.key === k)!; return row(`  ${l.label}`, `${l.code} ${l.account}`, (p) => g === "cogs" && (p.mj || p.noCost) ? null : p.blocks[g].lines.find((x) => x.key === k)?.amount ?? 0, l.sure ? "" : "계정 세무사 확인 전"); }),
  ] : [];
  const pay = block("pay"); if (!pay.length) pay.push({ ...row(PL_LABEL.pay, "", () => 0), ...Object.fromEntries([...months.map((m) => `${m.slice(0, 4)}.${m.slice(5)}`), "합계"].map((k) => [k, s.unknown.pay_hidden ? "못 봄" : "없음"])), 비고: s.unknown.pay_hidden ? "급여를 볼 수 있는 사람만 봐요" : "확정한 급여가 없어요" });
  return [...block("sales"), ...block("cogs"), row("남은 돈 (판 돈 − 물건 값)", "", (p) => p.gross), ...pay, ...block("cost"), ...block("other_in"), ...block("other_out"), row("번 돈", "", (p) => p.net, "세금 내기 전")];
}
/** 전문가용 합계 잔액: 모든 계정의 차변·대변 */
export function trialRows(s: Pick<GlSums, "rows">, accounts: AccountMap) {
  const m = new Map<string, { code: string; account: string; sure: boolean; dr: number; cr: number }>();
  for (const r of s.rows) {
    const k = glKey(r.k), d = accountOf(k), a = accounts[k], code = a?.code ?? d?.code ?? "", account = a?.name ?? d?.name ?? k, id = `${code}|${account}`, x = m.get(id) ?? { code, account, sure: true, dr: 0, cr: 0 };
    x.dr += r.dr; x.cr += r.cr; x.sure &&= a?.custom || (d?.sure ?? false); m.set(id, x);
  }
  return [...m.values()].sort((a, b) => a.code.localeCompare(b.code) || a.account.localeCompare(b.account));
}
