/**
 * 전표 직접 입력(회계 장부 「전표 입력」「승인」)의 규칙. 화면 없이 셈만 한다.
 * - 줄 고치기(더하기·복사·지우기), 차액 채우기, 칸 옮기기(Enter)
 * - 저장을 막는 문제와 알려 주기만 하는 것
 * - 「무엇을 적나요?」 틀: 계정은 모두 계정과목표(chart.ts)에 있는 번호여야 한다(시험이 본다)
 * 전산이 저절로 만드는 거래(판매·매입·지출·통장·급여·감가상각)는 여기 적으면 두 번 적힌다.
 */
import type { Chart } from "./chart";
import type { BookLine, ManualVoucher } from "./ledgerBooks";

export type Side = "D" | "C";
export type EntryLine = { id: string; s: Side; code: string; partner: string; memo: string; amount: number; /** 틀이 적어 둔 도움말 (저장하지 않는다) */ hint?: string };
export type EntryForm = { id: string | null; rev: number | null; d: string; company_id: string; branch: string; memo: string; lines: EntryLine[] };
export const MAX_LINES = 200;
export const SIDE_NAME: Record<Side, string> = { D: "차변", C: "대변" };

let seq = 0;
const uid = () => `l${++seq}`;
export const newLine = (s: Side = "D", over: Partial<EntryLine> = {}): EntryLine => ({ id: uid(), s, code: "", partner: "", memo: "", amount: 0, ...over });
export const blankForm = (d: string, company_id = "", branch = ""): EntryForm => ({ id: null, rev: null, d, company_id, branch, memo: "", lines: [newLine("D"), newLine("C")] });

/* ── 글 읽기 ─────────────────────────────────────────────── */
/** 구분 칸에 친 글자 → 차변/대변. 3·4 는 더존을 쓰던 사람의 손버릇 */
export function sideOfKey(key: string): Side | null {
  if (["3", "d", "D", "차", "ㅊ"].includes(key)) return "D";
  if (["4", "c", "C", "대", "ㄷ"].includes(key)) return "C";
  return null;
}
const UNIT: Record<string, number> = { 천: 1e3, 만: 1e4, 억: 1e8 };
/**
 * 금액 글 → 원. 빈 글은 0, 읽지 못하면 null (0 으로 치지 않는다).
 * 쉼표·「원」은 버리고, 끝의 + 하나마다 000 (1200+ = 1,200,000), 「3만5천」「1억2000만」도 읽는다. 음수와 소수는 받지 않는다.
 */
export function parseAmount(text: string): number | null {
  const t = text.replace(/[\s,원]/g, "");
  if (!t) return 0;
  const plus = /\++$/.exec(t)?.[0].length ?? 0, body = plus ? t.slice(0, -plus) : t;
  let n: number;
  if (/^\d+$/.test(body)) n = Number(body);
  else if (/^(\d+(억|만|천)?)+$/.test(body)) {
    n = 0; let part = 0;
    for (const m of body.matchAll(/(\d+)(억|만|천)?/g)) {
      const v = Number(m[1]), u = m[2];
      if (u === "천") part += v * 1e3; else if (u) { n += (part + v) * UNIT[u]; part = 0; } else part += v;
    }
    n += part;
  } else return null;
  n *= 1000 ** plus;
  return Number.isSafeInteger(n) && n <= 999_999_999_999 ? n : null;
}
export const amountText = (n: number) => (n ? n.toLocaleString("ko-KR") : "");

/* ── 합계와 차액 ─────────────────────────────────────────── */
export type Totals = { dr: number; cr: number; /** 차변 − 대변 */ diff: number; balanced: boolean };
export function totals(lines: Pick<EntryLine, "s" | "amount">[]): Totals {
  let dr = 0, cr = 0;
  for (const l of lines) if (l.s === "D") dr += l.amount; else cr += l.amount;
  return { dr, cr, diff: dr - cr, balanced: dr === cr && dr > 0 };
}
/** 차액을 말로. 「대변이 30,000원 모자라요」 */
export function diffText(t: Totals): string {
  if (!t.dr && !t.cr) return "금액을 적으면 차변과 대변 합계가 여기 보여요";
  if (!t.diff) return "차변과 대변이 같아요";
  return `${t.diff > 0 ? "대변" : "차변"}이 ${Math.abs(t.diff).toLocaleString("ko-KR")}원 모자라요`;
}
const isBlank = (l: EntryLine) => !l.code && !l.amount && !l.partner.trim() && !l.memo.trim();
/** 새 줄의 구분: 모자란 쪽. 맞아 있으면 차변 */
export const nextSide = (lines: EntryLine[]): Side => (totals(lines).diff > 0 ? "C" : "D");

/**
 * i 번째 줄의 금액을 차액으로 채운다. 그 줄을 뺀 나머지의 차액을 메우는 금액이며,
 * 줄의 구분으로는 못 메우면(반대쪽이 모자라면) 구분을 바꿔서 메운다. 메울 것이 없으면 그대로.
 */
export function fillBalance(lines: EntryLine[], i: number): EntryLine[] {
  const me = lines[i];
  if (!me) return lines;
  const rest = totals(lines.filter((_, j) => j !== i)), need = me.s === "D" ? -rest.diff : rest.diff;
  if (!need) return lines;
  return lines.map((l, j) => (j !== i ? l : need > 0 ? { ...l, amount: need } : { ...l, s: l.s === "D" ? "C" : "D", amount: -need }));
}

/* ── 줄 고치기 ───────────────────────────────────────────── */
export const setLine = (lines: EntryLine[], i: number, over: Partial<EntryLine>): EntryLine[] => lines.map((l, j) => (j === i ? { ...l, ...over } : l));
/** i 번째 줄 아래에 새 줄. 구분은 모자란 쪽, 적요는 윗줄 것을 물려받는다 */
export function addLine(lines: EntryLine[], after = lines.length - 1): EntryLine[] {
  if (lines.length >= MAX_LINES) return lines;
  const at = Math.min(Math.max(after, -1), lines.length - 1), line = newLine(nextSide(lines), { memo: lines[at]?.memo ?? "" });
  return [...lines.slice(0, at + 1), line, ...lines.slice(at + 1)];
}
/** 줄 복사: 바로 아래에 같은 줄 (금액까지) */
export function copyLine(lines: EntryLine[], i: number): EntryLine[] {
  if (!lines[i] || lines.length >= MAX_LINES) return lines;
  return [...lines.slice(0, i + 1), { ...lines[i], id: uid(), hint: undefined }, ...lines.slice(i + 1)];
}
/** 줄 지우기. 두 줄 아래로는 줄지 않고 그 줄을 비운다 */
export function removeLine(lines: EntryLine[], i: number): EntryLine[] {
  if (!lines[i]) return lines;
  return lines.length <= 2 ? lines.map((l, j) => (j === i ? newLine(l.s) : l)) : lines.filter((_, j) => j !== i);
}
/** 차변과 대변을 통째로 바꾼다 (반대 전표) */
export const swapSides = (lines: EntryLine[]): EntryLine[] => lines.map((l) => ({ ...l, s: l.s === "D" ? "C" : "D" }));

/* ── 칸 옮기기 ───────────────────────────────────────────── */
export const COLS = ["s", "code", "partner", "memo", "amount"] as const;
export type Col = (typeof COLS)[number];
export type Step = { lines: EntryLine[]; to: { row: number; col: Col } | "save" };
/**
 * Enter 를 눌렀을 때: 다음 칸으로. 금액 칸이 비어 있으면 차액을 채우고,
 * 마지막 줄의 금액 칸에서는 차·대가 맞으면 저장 단추로, 아니면 새 줄을 만들어 그 줄 계정 칸으로 간다.
 */
export function enterStep(lines: EntryLine[], row: number, col: Col): Step {
  const i = COLS.indexOf(col);
  if (col !== "amount") return { lines, to: { row, col: COLS[i + 1] } };
  const filled = lines[row] && !lines[row].amount ? fillBalance(lines, row) : lines;
  if (row < filled.length - 1) return { lines: filled, to: { row: row + 1, col: "code" } };
  if (totals(filled).balanced) return { lines: filled, to: "save" };
  const more = addLine(filled, row);
  return more === filled ? { lines: filled, to: "save" } : { lines: more, to: { row: row + 1, col: "code" } };
}
/** Shift+Enter: 앞 칸으로. 첫 칸에서는 윗줄 금액으로 */
export function backStep(row: number, col: Col): { row: number; col: Col } {
  const i = COLS.indexOf(col);
  if (i > 0) return { row, col: COLS[i - 1] };
  return row > 0 ? { row: row - 1, col: "amount" } : { row, col };
}

/* ── 문제 ────────────────────────────────────────────────── */
export type EntryCtx = { chart: Chart; today: string; /** 장부를 시작한 날 */ startOn?: string | null; /** 이날까지 마감 */ closedThrough?: string | null };
export type Problem = { text: string; /** 줄 번호 (0부터) */ line?: number; col?: Col | "d" | "company" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (d: string) => DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const krDay = (d: string) => `${Number(d.slice(0, 4))}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
/** 저장할 줄 (통째로 빈 줄은 뺀다) */
export const liveLines = (lines: EntryLine[]) => lines.filter((l) => !isBlank(l));

/** 「쓰는 중」으로도 저장하지 못하는 문제 */
export function draftProblems(f: EntryForm, ctx: EntryCtx): Problem[] {
  const out: Problem[] = [];
  if (!validDate(f.d)) out.push({ text: "날짜를 적어 주세요", col: "d" });
  else if (ctx.startOn && f.d < ctx.startOn) out.push({ text: `장부는 ${krDay(ctx.startOn)}부터 시작해요. 그 전 날짜는 적을 수 없어요`, col: "d" });
  else if (ctx.closedThrough && f.d <= ctx.closedThrough) out.push({ text: `${krDay(ctx.closedThrough)}까지 마감했어요. 마감한 날짜에는 적을 수 없어요`, col: "d" });
  if (!f.company_id) out.push({ text: "어느 사업자의 전표인지 골라 주세요", col: "company" });
  const live = liveLines(f.lines);
  if (!live.length) out.push({ text: "줄을 하나 이상 적어 주세요" });
  if (live.length > MAX_LINES) out.push({ text: `한 전표에 ${MAX_LINES}줄까지 적을 수 있어요` });
  f.lines.forEach((l, i) => { if (l.code && !ctx.chart.byCode.has(l.code)) out.push({ text: `${i + 1}번째 줄: ${l.code}번은 계정과목표에 없어요`, line: i, col: "code" }); });
  return out;
}
/** 승인을 올리거나 바로 승인할 때 더 보는 것 */
export function submitProblems(f: EntryForm, ctx: EntryCtx): Problem[] {
  const out = draftProblems(f, ctx), t = totals(f.lines);
  let live = 0;
  f.lines.forEach((l, i) => {
    if (isBlank(l)) return;
    live++;
    if (!l.code) out.push({ text: `${i + 1}번째 줄: 계정을 골라 주세요`, line: i, col: "code" });
    if (!l.amount) out.push({ text: `${i + 1}번째 줄: 금액을 적어 주세요`, line: i, col: "amount" });
  });
  if (live === 1) out.push({ text: "차변과 대변에 한 줄씩은 있어야 해요" });
  else if (live > 1 && (!t.dr || !t.cr) && (t.dr || t.cr)) out.push({ text: `${t.dr ? "대변" : "차변"} 줄이 없어요` });
  else if (t.diff) out.push({ text: diffText(t) });
  return out;
}
/** 전산이 저절로 쓰는 계정에 직접 적을 때의 알림. 막지 않는다 */
const AUTO_WHY: [RegExp, string][] = [
  [/^sales_/, "매출은 수리·판매·거래 입력을 저장하면 저절로 적혀요"], [/^(payable|note_payable|inventory)$/, "매입과 거래처 외상은 매입 관리에서 저절로 적혀요"],
  [/^receivable$/, "고객 외상과 입금은 거래 원장에서 저절로 적혀요"], [/^pay:/, "급여는 급여대장을 확정하면 저절로 적혀요"], [/^asset:/, "감가상각은 장부 자산에서 저절로 적혀요"], [/^cogs/, "매출원가는 결산 전표로 저절로 적혀요"],
];
export function autoNotes(f: EntryForm, chart: Chart): string[] {
  const out = new Set<string>();
  for (const l of f.lines) if (l.code) for (const k of chart.keysOf(l.code)) { const why = AUTO_WHY.find(([re]) => re.test(k)); if (why) out.add(`${l.code} ${chart.byCode.get(l.code)?.name ?? ""}: ${why[1]}. 같은 거래를 여기에 또 적으면 두 번 잡혀요`); }
  return [...out];
}
/** 알려 주기만 하는 것: 앞날 날짜, 두 번 적힐 수 있는 계정 */
export function entryNotes(f: EntryForm, ctx: EntryCtx): string[] {
  const out: string[] = [];
  if (validDate(f.d) && f.d > ctx.today) out.push("오늘보다 뒤의 날짜예요. 맞는지 봐 주세요");
  return [...out, ...autoNotes(f, ctx.chart)];
}

/* ── 주고받기 ────────────────────────────────────────────── */
export type SaveMode = "draft" | "submit" | "approve";
/** gl_manual_save 의 p. clientKey: 새 전표를 두 번 눌러도 한 장만 들어가게 하는 열쇠 (고칠 때는 rev 가 지킨다) */
export function toPayload(f: EntryForm, mode: SaveMode, clientKey?: string) {
  const text = (s: string) => s.replace(/\s+/g, " ").trim() || null;
  const lines: BookLine[] = liveLines(f.lines).map((l) => ({ k: l.code ? `acc:${l.code}` : "", s: l.s, a: l.amount, p: text(l.partner), m: text(l.memo) }));
  return { ...(f.id ? { id: f.id, rev: f.rev ?? undefined } : clientKey ? { client_key: clientKey } : {}), d: f.d, company_id: f.company_id, branch: f.branch || null, memo: text(f.memo), lines, submit: mode !== "draft", ...(mode === "approve" ? { approve: true } : {}) };
}
const lineOf = (l: BookLine, chart: Chart): EntryLine => newLine(l.s, { code: l.k ? chart.codeOf(l.k) : "", partner: l.p ?? "", memo: l.m ?? "", amount: Math.round(Number(l.a) || 0) });
/** 저장된 전표를 고치려고 열 때 */
export function fromVoucher(v: ManualVoucher, chart: Chart): EntryForm {
  const lines = v.lines.map((l) => lineOf(l, chart));
  while (lines.length < 2) lines.push(newLine(nextSide(lines)));
  return { id: v.id, rev: v.rev, d: v.d, company_id: v.company_id, branch: v.branch ?? "", memo: v.memo ?? "", lines };
}
/** 복사해서 새로: 번호 없이, 날짜만 바꿔서 */
export const copyAsNew = (v: ManualVoucher, chart: Chart, d: string): EntryForm => ({ ...fromVoucher(v, chart), id: null, rev: null, d });
/** 닫기 전에 묻는 기준. 줄의 id 와 도움말은 빼고 견준다 */
export const snapshotOf = (f: EntryForm) => JSON.stringify([f.id, f.d, f.company_id, f.branch, f.memo, liveLines(f.lines).map((l) => [l.s, l.code, l.partner, l.memo, l.amount])]);
/** 목록 한 줄에 보일 요약: 「이자비용 / 보통예금 외 1」 */
export function summaryOf(lines: BookLine[], chart: Chart): string {
  const name = (s: Side) => { const of = lines.filter((l) => l.s === s && l.k); return of.length ? `${chart.accountOf(of[0].k).name}${of.length > 1 ? ` 외 ${of.length - 1}` : ""}` : "-"; };
  return `${name("D")} / ${name("C")}`;
}

/* ── 목록에서 할 수 있는 일 · 승인 ────────────────────────── */
export type Can = { write: boolean; approve: boolean };
export type Actions = { edit: boolean; remove: boolean; copy: boolean; approve: boolean; reject: boolean; reopen: boolean; /** 못 고치는 까닭 */ why: string | null };
export function actionsOf(v: Pick<ManualVoucher, "status" | "closed" | "mine">, can: Can): Actions {
  const open = v.status !== "approved", free = !v.closed;
  const why = v.closed ? "마감한 달의 전표라 바꿀 수 없어요" : !open ? (can.approve ? "승인한 전표예요. 고치려면 먼저 승인을 풀어 주세요" : "승인한 전표예요. 고치려면 관리자에게 승인을 풀어 달라고 해 주세요") : !can.write ? "전표 입력 권한이 없어요" : null;
  return {
    edit: can.write && open && free, remove: can.write && open && free && (v.mine || can.approve), copy: can.write,
    approve: can.approve && v.status === "waiting" && free, reject: can.approve && v.status === "waiting" && free, reopen: can.approve && v.status === "approved" && free, why,
  };
}
/** 돌려보내는 까닭: 두 글자 이상 */
export const reasonProblem = (reason: string): string | null => (reason.trim().length < 2 ? "돌려보내는 까닭을 적어 주세요" : reason.trim().length > 200 ? "까닭은 200자까지 적을 수 있어요" : null);
/** 한꺼번에 승인: 고른 것 가운데 승인할 수 있는 것과 건너뛰는 것 */
export function approvePlan<V extends Pick<ManualVoucher, "id" | "status" | "closed" | "lines">>(rows: V[], picked: ReadonlySet<string>): { ok: V[]; skip: { v: V; why: string }[]; total: number } {
  const ok: V[] = [], skip: { v: V; why: string }[] = [];
  for (const v of rows) {
    if (!picked.has(v.id)) continue;
    const t = totals(v.lines.map((l) => ({ s: l.s, amount: l.a })));
    if (v.closed) skip.push({ v, why: "마감한 달" }); else if (v.status !== "waiting") skip.push({ v, why: "승인을 기다리는 전표가 아님" }); else if (!t.balanced) skip.push({ v, why: "차변과 대변이 다름" }); else ok.push(v);
  }
  return { ok, skip, total: ok.reduce((n, v) => n + totals(v.lines.map((l) => ({ s: l.s, amount: l.a }))).dr, 0) };
}

/* ── 「무엇을 적나요?」 ───────────────────────────────────── */
export type PresetLine = { s: Side; /** 빈 글 = 사람이 고른다 */ code: string; hint: string };
export type Preset = {
  id: string; group: "결산" | "자산" | "돈·자본" | "바로잡기"; title: string; /** 언제 쓰는지 쉬운 말로 */ say: string; lines: PresetLine[];
  /** 세무사가 계정이나 금액을 확인해야 하는 것 */ ask?: string; /** 다른 화면에서 저절로 적힐 수 있는 것 */ instead?: string; also?: string;
};
const P = (s: Side, code: string, hint: string): PresetLine => ({ s, code, hint });
export const PRESET_GROUPS: Preset["group"][] = ["결산", "자산", "돈·자본", "바로잡기"];
export const PRESETS: Preset[] = [
  { id: "accrued", group: "결산", title: "이번 달에 쓴 비용인데 아직 안 냈어요", say: "전기요금이나 수수료처럼 쓴 달과 내는 달이 다를 때, 쓴 달의 비용으로 잡아요. 미지급 비용이라고 해요.", also: "미지급비용 외상 비용",
    lines: [P("D", "", "쓴 비용의 계정 (전력비, 지급수수료 …)"), P("C", "262", "아직 안 낸 돈")], instead: "나중에 낼 때 지출 관리에 또 적으면 비용이 두 번 잡혀요. 낼 때는 미지급비용을 줄이는 전표로 적어 주세요." },
  { id: "prepaid", group: "결산", title: "미리 낸 비용을 다음 해 몫으로 넘겨요", say: "한 해치 보험료를 한 번에 냈을 때, 아직 지나지 않은 달의 몫을 비용에서 빼 두어요. 선급 비용이라고 해요.", also: "선급비용 보험료 미경과",
    lines: [P("D", "133", "다음 해 몫"), P("C", "821", "지출에 적었던 비용 계정 (보험료 …)")], ask: "몇 달 치를 넘길지는 세무사와 맞춰 주세요." },
  { id: "accrued_income", group: "결산", title: "받을 이자가 생겼는데 아직 안 들어왔어요", say: "정기예금 이자처럼 날짜가 지나 벌었지만 아직 통장에 안 들어온 돈이에요. 미수 수익이라고 해요.", also: "미수수익 이자",
    lines: [P("D", "116", "아직 못 받은 이자"), P("C", "901", "번 이자")], ask: "금액은 은행 자료나 세무사 계산으로 적어 주세요." },
  { id: "bad_debt", group: "결산", title: "못 받게 될 외상값을 미리 비용으로 잡아요", say: "오래된 외상 가운데 못 받을 것 같은 만큼을 비용으로 잡아 두어요. 대손충당금이라고 해요.", also: "대손상각 대손충당금 못받는 외상",
    lines: [P("D", "835", "못 받을 것으로 본 금액"), P("C", "109", "외상매출금에서 빼 보이는 금액")], ask: "얼마를 잡을지, 세금에서 인정되는지는 세무사가 정해요." },
  { id: "retire", group: "결산", title: "퇴직금으로 줄 돈을 쌓아요", say: "직원이 한 해 더 일해 늘어난 퇴직금을 그 해의 비용으로 잡아요.", also: "퇴직급여 충당부채",
    lines: [P("D", "806", "이번 해에 늘어난 퇴직금"), P("C", "295", "나중에 줄 퇴직금")], ask: "금액은 세무사나 노무사 계산으로 적어 주세요." },
  { id: "vat_close", group: "결산", title: "부가세 신고 금액을 정리해요", say: "신고 기간이 끝나면 받은 부가세와 낸 부가세를 서로 지우고, 낼 세금만 남겨요.", also: "부가세예수금 대급금 상계",
    lines: [P("D", "255", "매출 때 받은 부가세"), P("C", "135", "매입 때 낸 부가세"), P("C", "261", "신고해서 낼 세금 (돌려받으면 차변 미수금)")], ask: "신고서의 금액과 같아야 해요. 세무사가 신고한 뒤에 적어 주세요." },
  { id: "corp_tax", group: "결산", title: "올해 낼 법인세를 잡아요", say: "결산 때 계산한 법인세를 그 해의 비용으로 잡아요. 개인 사업자는 쓰지 않아요.", also: "법인세비용 미지급세금",
    lines: [P("D", "998", "올해 몫의 법인세"), P("C", "261", "아직 안 낸 세금")], ask: "금액은 세무사의 세무조정 계산서로 적어 주세요." },
  { id: "asset_sale", group: "자산", title: "차나 비품을 팔았어요 (자산 처분)", say: "장부에 올려 둔 자산을 팔면 산 값과 그동안 쌓인 감가상각을 함께 지우고, 받은 돈과의 차이를 이익이나 손실로 적어요.", also: "유형자산 처분 차량 매각 폐차",
    lines: [P("D", "103", "받은 돈 (현금이면 101, 아직 못 받았으면 120)"), P("D", "209", "그동안 쌓인 감가상각 (건물 203, 기계 207, 비품 213)"), P("C", "208", "산 값 (건물 202, 기계 206, 비품 212)"), P("C", "914", "남은 차액이 대변이면 처분이익, 차변이면 970 처분손실")],
    ask: "부가세가 붙는 거래인지와 금액은 세무사와 맞춰 주세요. 장부 자산에서도 그 자산을 「처분」으로 바꿔야 감가상각이 멈춰요.", instead: "받은 돈을 통장·자금에서 따로 정리하면 두 번 잡혀요. 한 곳에만 적어 주세요." },
  { id: "asset_buy", group: "자산", title: "아직 돈을 안 낸 자산을 샀어요", say: "차나 기계를 들여왔는데 대금은 나중에 낼 때 적어요. 자산은 늘고 줄 돈도 늘어요.", also: "차량 구입 미지급금 비품",
    lines: [P("D", "208", "산 값 (건물 202, 기계 206, 비품 212)"), P("D", "135", "세금계산서의 부가세 (없으면 줄을 지워요)"), P("C", "253", "아직 안 낸 돈")], ask: "자산으로 올릴지 바로 비용으로 볼지는 세무사와 정해 주세요.", instead: "지출 관리나 매입 관리에 이미 적은 것이면 여기 적지 마세요." },
  { id: "interest_out", group: "돈·자본", title: "통장에서 대출 이자가 나갔어요", say: "전산에 등록하지 않은 통장에서 이자가 나갔을 때만 적어요.", also: "이자비용 대출 이자",
    lines: [P("D", "951", "낸 이자"), P("C", "103", "통장에서 나간 돈")], instead: "통장·자금에 등록한 통장이면 그 화면의 「출금 정리」에서 대출 이자로 정리해 주세요. 거기서 정리하면 전표가 저절로 만들어져요." },
  { id: "capital", group: "돈·자본", title: "자본금을 넣었어요 (증자·출자)", say: "주주나 대표가 회사의 밑천으로 돈을 넣었을 때 적어요. 빌려준 돈(가수금)과는 달라요.", also: "자본금 증자 출자",
    lines: [P("D", "103", "통장에 들어온 돈"), P("C", "331", "늘어난 자본금")], ask: "등기한 금액과 같아야 해요. 세무사에게 확인해 주세요.", instead: "통장·자금에서 「대표가 넣은 돈」으로 이미 정리했으면 세무사와 상의해 한 곳만 남겨 주세요." },
  { id: "owner_out", group: "돈·자본", title: "대표가 가져간 돈을 정리해요 (가지급금)", say: "무슨 돈인지 모르고 가지급금으로 잡아 둔 것을 알맞은 계정으로 옮겨요.", also: "가지급금 정리 대표 인출",
    lines: [P("D", "", "실제로 쓴 곳의 계정 (비용, 급여 …)"), P("C", "134", "지우는 가지급금")], ask: "가지급금은 세금 문제가 생기기 쉬워요. 어느 계정으로 옮길지 세무사와 정해 주세요." },
  { id: "owner_in", group: "돈·자본", title: "대표가 넣은 돈을 정리해요 (가수금)", say: "가수금으로 잡아 둔 돈을 알맞은 계정으로 옮겨요.", also: "가수금 정리 대표 입금",
    lines: [P("D", "257", "지우는 가수금"), P("C", "", "실제 성격의 계정 (단기차입금 260, 자본금 331 …)")], ask: "어느 계정으로 옮길지 세무사와 정해 주세요." },
  { id: "cash_gap", group: "바로잡기", title: "금고의 현금이 장부와 달라요", say: "세어 본 현금이 장부보다 모자라거나 남을 때, 까닭을 찾을 때까지 따로 적어 두어요.", also: "현금과부족 시재",
    lines: [P("D", "141", "모자란 금액 (남으면 차변과 대변을 바꿔요)"), P("C", "101", "장부에서 줄이는 현금")] },
  { id: "move", group: "바로잡기", title: "계정을 잘못 넣어서 옮겨요", say: "금액은 맞는데 다른 계정에 들어간 것을 맞는 계정으로 옮겨요. 전산이 만든 전표는 원래 화면에서 고치는 것이 먼저예요.", also: "계정 대체 수정 분개 재분류",
    lines: [P("D", "", "맞는 계정"), P("C", "", "잘못 들어간 계정")] },
  { id: "misc", group: "바로잡기", title: "끝전이 안 맞아서 정리해요", say: "몇 원, 몇십 원이 남아 잔액이 안 지워질 때 잡손실이나 잡이익으로 지워요.", also: "잡손실 잡이익 단수 차이",
    lines: [P("D", "960", "지우는 끝전 (남는 돈이면 대변 930 잡이익)"), P("C", "", "끝전이 남아 있는 계정")] },
];
/** 틀을 고르면 줄이 채워진다. 금액은 사람이 적는다 */
export const presetLines = (p: Preset): EntryLine[] => p.lines.map((l) => newLine(l.s, { code: l.code, hint: l.hint }));
const flat = (s: string) => s.replace(/[\s·.,()]/g, "").toLowerCase();
/** 틀 찾기: 제목·설명·다른 이름. 낱말이 모두 들어 있어야 한다 */
export function findPresets(q: string): Preset[] {
  const words = q.trim().split(/\s+/).filter(Boolean).map(flat);
  if (!words.length) return PRESETS;
  return PRESETS.filter((p) => { const hay = flat(`${p.title} ${p.say} ${p.also ?? ""} ${p.group}`); return words.every((w) => hay.includes(w)); });
}
/** 여기 적지 않는 거래와 그것을 적는 화면 */
export const AUTO_SCREENS: { what: string; where: string; to: string }[] = [
  { what: "수리, 부품과 기계 판매, 고객 입금", where: "수리 이력, 부품 판매, 기계 판매, 거래 원장", to: "/receivables" },
  { what: "부품과 기계 매입, 거래처에 준 돈", where: "매입 관리", to: "/purchases" },
  { what: "카드와 현금으로 쓴 경비", where: "지출 관리", to: "/expenses" },
  { what: "통장으로 들어오고 나간 돈 (대출, 세금, 카드 대금, 이체)", where: "통장·자금", to: "/bank" },
  { what: "월급과 4대보험", where: "급여", to: "/payroll" },
  { what: "감가상각", where: "세무·마감의 장부 자산", to: "/accounting?tab=assets" },
];

/* ── 자주 쓰는 전표 틀 (이 기기에만) ─────────────────────── */
export const TEMPLATE_KEY = "books.entry.templates.v1";
export const MAX_TEMPLATES = 30;
export type Template = { name: string; memo: string; lines: { s: Side; code: string; partner: string; memo: string; amount: number }[] };
/** 저장해 둔 글 → 틀 목록. 모양이 다른 것은 버린다 */
export function readTemplates(json: string | null | undefined): Template[] {
  try {
    const list: unknown = JSON.parse(json ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.flatMap((t): Template[] => {
      if (!t || typeof t.name !== "string" || !t.name.trim() || !Array.isArray(t.lines)) return [];
      const lines = t.lines.filter((l: Template["lines"][number]) => l && (l.s === "D" || l.s === "C") && typeof l.code === "string" && /^\d{0,6}$/.test(l.code))
        .map((l: Template["lines"][number]) => ({ s: l.s, code: l.code, partner: String(l.partner ?? ""), memo: String(l.memo ?? ""), amount: Number.isSafeInteger(l.amount) && l.amount > 0 ? l.amount : 0 }));
      return lines.length ? [{ name: t.name.trim().slice(0, 30), memo: String(t.memo ?? ""), lines }] : [];
    }).slice(0, MAX_TEMPLATES);
  } catch { return []; }
}
/** 지금 전표를 틀로. keepAmounts 가 아니면 금액은 비운다 */
export const templateOf = (name: string, f: EntryForm, keepAmounts: boolean): Template => ({ name: name.trim().slice(0, 30), memo: f.memo, lines: liveLines(f.lines).map((l) => ({ s: l.s, code: l.code, partner: l.partner, memo: l.memo, amount: keepAmounts ? l.amount : 0 })) });
/** 같은 이름은 바꿔 넣고 맨 앞에 둔다 */
export const addTemplate = (list: Template[], t: Template): Template[] => [t, ...list.filter((x) => x.name !== t.name)].slice(0, MAX_TEMPLATES);
export const templateProblem = (name: string, f: EntryForm): string | null => (!name.trim() ? "틀의 이름을 적어 주세요" : !liveLines(f.lines).some((l) => l.code) ? "계정을 고른 줄이 있어야 틀로 둘 수 있어요" : null);
export function templateLines(t: Template): EntryLine[] {
  const lines = t.lines.map((l) => newLine(l.s, { code: l.code, partner: l.partner, memo: l.memo, amount: l.amount }));
  while (lines.length < 2) lines.push(newLine(nextSide(lines)));
  return lines;
}

/* ── 단축키 ──────────────────────────────────────────────── */
/**
 * 화면에 보이는 단축키 안내. 회계 화면 공통 키(frame/shortcuts.tsx BOOK_KEYS)와 뜻이 같아야 한다.
 * 브라우저가 페이지에 넘겨 주지 않는 키(Ctrl+W/T/N, F5, F6, F11, F12 …)는 쓰지 않는다.
 */
export const ENTRY_KEYS: { keys: string; does: string }[] = [
  { keys: "Enter", does: "다음 칸. 마지막 금액 칸에서는 새 줄, 차변과 대변이 맞으면 저장 단추로" },
  { keys: "Shift+Enter", does: "앞 칸" },
  { keys: "F8", does: "지금 줄에 차액 채우기 (빈 금액 칸에서는 Enter 나 스페이스도 돼요)" },
  { keys: "금액 뒤에 +", does: "000 을 붙여요 (1200+ 는 1,200,000)" },
  { keys: "구분 칸에서 3, 4", does: "3 차변, 4 대변 (차, 대 글자나 스페이스도 돼요)" },
  { keys: "↑↓", does: "윗줄, 아랫줄의 같은 칸" },
  { keys: "Ctrl+Insert", does: "아래에 줄 넣기 (Ctrl+I 도 돼요)" },
  { keys: "Ctrl+D", does: "지금 줄을 아래에 복사" },
  { keys: "Ctrl+Delete", does: "지금 줄 지우기 (Ctrl+Backspace 도 돼요)" },
  { keys: "Ctrl+S", does: "쓰는 중으로 저장" },
  { keys: "Ctrl+Enter", does: "승인 올리기" },
  { keys: "Ctrl+Shift+Enter", does: "바로 승인 (관리자)" },
];
export type KeyAct = "insert" | "copy" | "remove" | "fill" | "draft" | "submit" | "approve" | "up" | "down" | null;
/** 줄 표 안에서 누른 키가 무슨 일인지 (Enter 는 칸마다 달라 화면이 따로 다룬다). 한글 자판일 때의 글자(ㄴ ㅇ ㅑ)도 받는다 */
export function keyAct(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean }): KeyAct {
  const mod = !!(e.ctrlKey || e.metaKey), k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (e.altKey) return null;
  if (mod && k === "Enter") return e.shiftKey ? "approve" : "submit";
  if (mod && !e.shiftKey) return k === "s" || k === "ㄴ" ? "draft" : k === "d" || k === "ㅇ" ? "copy" : k === "i" || k === "ㅑ" || k === "Insert" ? "insert" : k === "Backspace" || k === "Delete" ? "remove" : null;
  if (mod || e.shiftKey) return null;
  return k === "F8" ? "fill" : k === "ArrowUp" ? "up" : k === "ArrowDown" ? "down" : null;
}
