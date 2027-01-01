/**
 * 결산자료입력 셈. 기말 정리 항목에 금액을 적으면 손 전표(쓰는 중)로 만들 분개를 미리 보인다. 화면 없이 시험할 수 있게 순수 함수만 둔다.
 * 지키는 것: 비율(대손율·퇴직급여 추계)을 지어내지 않는다 = 사람이 적은 금액만 분개가 된다. 저절로 승인하지 않는다(쓰는 중으로만 만든다).
 * 상품 원가는 팔 때마다 이동평균으로 나가므로 기말 재고로 원가를 다시 만들지 않는다(장부 잔액과 실사 금액의 차이만 보인다).
 * 장부 자산의 감가상각은 달마다 전표가 저절로 생기므로 여기서는 이미 적힌 금액을 보이고, 더 적을 것만 받는다.
 */
import type { Chart } from "./chart";
import type { FixedAsset } from "./fixedAssets";
import { schedule } from "./fixedAssets";
import type { BookLine } from "./ledgerBooks";
import { isTotal, type Is, type IsKey, type IsStep } from "./statements";

/** 분개에 쓰는 계정 번호 (chartBase 의 표준 번호). 우리 회사 번호표가 다르면 세무사 확인 뒤 여기만 바꾼다 */
export const CLOSE_ACC = { dep: "818", bad: "835", retire: "806", retireDebt: "295", accrued: "262", prepaid: "133", vatOut: "255", vatIn: "135", taxDue: "261", refund: "120", tax: "998", taxPaid: "136", goods: "146" } as const;
/** 대손충당금을 쌓는 채권과 그 충당금 계정 (채권 바로 다음 번호) */
export const BAD_PAIRS: [string, string][] = [["108", "109"], ["110", "111"]];
/** 감가상각누계액 계정과 그 자산 */
export const DEP_PAIRS: [string, string][] = [["202", "203"], ["204", "205"], ["206", "207"], ["208", "209"], ["210", "211"], ["212", "213"]];

export type Accrual = { code: string; amount: number; memo: string };
export type ClosingInput = {
  /** 장부 자산의 전표 말고 더 적을 감가상각비와 그 누계액 계정 */ dep: number; depAcc: string;
  /** 채권 계정 번호 → 이번에 쌓을 대손충당금 */ bad: Record<string, number>;
  /** 퇴직급여충당부채 전입액 */ retire: number;
  /** 아직 안 낸 비용 (차 비용 / 대 미지급비용), 미리 낸 비용 (차 선급비용 / 대 비용) */ accrued: Accrual[]; prepaid: Accrual[];
  /** 부가세예수금과 대급금을 서로 지우는 전표를 만든다 */ vat: boolean;
  /** 법인세 추가 계상액. taxPaid = 미리 낸 세금(선납세금 잔액)도 함께 비용으로 돌린다 */ tax: number; taxPaid: boolean;
  /** 실사한 기말 상품 재고액 (차이 확인만, 분개 없음). null = 안 적음 */ stock: number | null;
};
export const emptyClosing = (): ClosingInput => ({ dep: 0, depAcc: "", bad: {}, retire: 0, accrued: [], prepaid: [], vat: false, tax: 0, taxPaid: false, stock: null });
/** 그 계정의 기말 잔액 (차변 − 대변) */
export type BalOf = (code: string) => number;
export type CloseVoucher = { key: string; title: string; memo: string; lines: BookLine[]; total: number; /** 세무사에게 물을 것 */ ask?: string };
export type CloseProblem = { key: string; text: string };

const line = (code: string, s: "D" | "C", a: number, m?: string): BookLine => ({ k: `acc:${code}`, s, a, ...(m ? { m } : {}) });
const voucher = (key: string, title: string, lines: BookLine[], ask?: string): CloseVoucher => ({ key, title, memo: `[결산] ${title}`, lines, total: lines.filter((l) => l.s === "D").reduce((n, l) => n + l.a, 0), ...(ask ? { ask } : {}) });
const whole = (n: number) => Number.isInteger(n) && n > 0;

/** 부가세 정리: 예수금(대변 잔액)과 대급금(차변 잔액)을 지우고 차액을 낼 돈(미지급세금)이나 받을 돈(미수금)으로. 잔액이 반대쪽이면 만들지 않는다 */
export function vatClosing(bal: BalOf): { out: number; inn: number; due: number; odd: boolean; lines: BookLine[] } {
  const out = -bal(CLOSE_ACC.vatOut), inn = bal(CLOSE_ACC.vatIn), due = out - inn, odd = out < 0 || inn < 0;
  if (odd || (!out && !inn)) return { out, inn, due, odd, lines: [] };
  const lines: BookLine[] = [];
  if (out) lines.push(line(CLOSE_ACC.vatOut, "D", out));
  if (due < 0) lines.push(line(CLOSE_ACC.refund, "D", -due, "부가세 환급 받을 돈"));
  if (inn) lines.push(line(CLOSE_ACC.vatIn, "C", inn));
  if (due > 0) lines.push(line(CLOSE_ACC.taxDue, "C", due, "부가세 낼 돈"));
  return { out, inn, due, odd, lines };
}

/** 적은 금액으로 만들 결산 전표들. 항목 하나가 전표 한 장이고 모두 차변 = 대변이다 */
export function closingVouchers(x: ClosingInput, bal: BalOf, chart: Chart): CloseVoucher[] {
  const out: CloseVoucher[] = [], name = (c: string) => chart.byCode.get(c)?.name ?? c;
  if (whole(x.dep) && x.depAcc) out.push(voucher("dep", "감가상각비", [line(CLOSE_ACC.dep, "D", x.dep), line(x.depAcc, "C", x.dep)]));
  for (const [asset, allow] of BAD_PAIRS) { const a = x.bad[asset] ?? 0; if (whole(a)) out.push(voucher(`bad:${asset}`, `대손충당금 설정 (${name(asset)})`, [line(CLOSE_ACC.bad, "D", a), line(allow, "C", a)])); }
  if (whole(x.retire)) out.push(voucher("retire", "퇴직급여충당부채 전입", [line(CLOSE_ACC.retire, "D", x.retire), line(CLOSE_ACC.retireDebt, "C", x.retire)]));
  const acc = x.accrued.filter((r) => r.code && whole(r.amount)), pre = x.prepaid.filter((r) => r.code && whole(r.amount));
  if (acc.length) out.push(voucher("accrued", "아직 안 낸 비용 (미지급비용)", [...acc.map((r) => line(r.code, "D", r.amount, r.memo.trim() || undefined)), line(CLOSE_ACC.accrued, "C", acc.reduce((n, r) => n + r.amount, 0))]));
  if (pre.length) out.push(voucher("prepaid", "미리 낸 비용 (선급비용)", [line(CLOSE_ACC.prepaid, "D", pre.reduce((n, r) => n + r.amount, 0)), ...pre.map((r) => line(r.code, "C", r.amount, r.memo.trim() || undefined))]));
  if (x.vat) { const v = vatClosing(bal); if (v.lines.length) out.push(voucher("vat", "부가세예수금과 대급금 정리", v.lines, "부가세 신고 기간과 맞는지, 환급 받을 돈을 어느 계정에 둘지")); }
  const paid = x.taxPaid ? Math.max(bal(CLOSE_ACC.taxPaid), 0) : 0, tax = whole(x.tax) ? x.tax : 0;
  if (paid + tax > 0) out.push(voucher("tax", "법인세등 계상", [line(CLOSE_ACC.tax, "D", paid + tax), ...(paid ? [line(CLOSE_ACC.taxPaid, "C", paid)] : []), ...(tax ? [line(CLOSE_ACC.taxDue, "C", tax)] : [])], "세액은 세무사가 셈한 금액인지"));
  return out;
}

/** 전표를 만들기 전에 볼 것. 하나라도 있으면 만들지 못한다 */
export function closingProblems(x: ClosingInput, bal: BalOf, chart: Chart, ctx: { company: string; /** 조회에서 고른 지점 */ branch?: string | null; to: string; closedThrough?: string | null; startOn?: string | null }): CloseProblem[] {
  const out: CloseProblem[] = [], bad = (n: number) => n !== 0 && !whole(n);
  if (!ctx.company || ctx.company === "none") out.push({ key: "company", text: "사업자를 하나 골라 주세요. 결산 전표는 사업자마다 따로 만들어요." });
  // 지점을 고르면 잔액(부가세·선납세금)이 그 지점 것뿐이고 기초 잔액도 빠지는데, 결산 전표는 사업자 전체의 것으로 만들어진다
  if (ctx.branch) out.push({ key: "branch", text: "지점을 「전체」로 두고 만들어 주세요. 지점을 고르면 그 지점의 잔액만 보여서 결산 금액이 맞지 않아요." });
  if (ctx.closedThrough && ctx.to <= ctx.closedThrough) out.push({ key: "closed", text: "이 기간은 이미 마감했어요. 마감을 다시 열어야 결산 전표를 넣을 수 있어요." });
  if (ctx.startOn && ctx.to < ctx.startOn) out.push({ key: "before", text: "전산 장부를 시작하기 전 기간이에요." });
  if ([x.dep, x.retire, x.tax, ...Object.values(x.bad), ...x.accrued.map((r) => r.amount), ...x.prepaid.map((r) => r.amount)].some(bad)) out.push({ key: "amount", text: "금액은 0보다 큰 원 단위 숫자로 적어 주세요." });
  if (whole(x.dep) && !x.depAcc) out.push({ key: "depAcc", text: "감가상각비를 어느 자산의 누계액에 쌓을지 골라 주세요." });
  if (x.depAcc && !DEP_PAIRS.some((p) => p[1] === x.depAcc) && chart.byCode.get(x.depAcc)?.cls !== "asset") out.push({ key: "depAcc", text: "감가상각누계액 계정을 골라 주세요." });
  const rows = [...x.accrued, ...x.prepaid].filter((r) => r.amount || r.code);
  if (rows.some((r) => !r.code || !r.amount)) out.push({ key: "accrual", text: "아직 안 낸 비용과 미리 낸 비용은 줄마다 계정과 금액을 함께 적어 주세요." });
  if (rows.some((r) => r.code && chart.byCode.get(r.code)?.cls !== "expense")) out.push({ key: "accrual", text: "아직 안 낸 비용과 미리 낸 비용에는 비용 계정만 고를 수 있어요." });
  if (x.vat && vatClosing(bal).odd) out.push({ key: "vat", text: "부가세예수금이나 부가세대급금의 잔액이 보통과 반대쪽에 있어요. 원장에서 먼저 확인해 주세요." });
  if (x.vat && !vatClosing(bal).lines.length && !vatClosing(bal).odd) out.push({ key: "vat", text: "정리할 부가세 잔액이 없어요." });
  if (x.taxPaid && bal(CLOSE_ACC.taxPaid) <= 0) out.push({ key: "tax", text: "미리 낸 세금(선납세금) 잔액이 없어요." });
  return out;
}

/** 실사한 기말 재고와 장부 잔액의 차이 (실사 − 장부). 안 적었으면 null. 분개는 만들지 않는다 */
export const stockGap = (x: Pick<ClosingInput, "stock">, bal: BalOf): number | null => (x.stock === null ? null : x.stock - bal(CLOSE_ACC.goods));

/** 장부 자산에서 불러온 감가상각: 그 기간의 계산 금액. 전표는 달마다 저절로 생기므로 「이미 장부에 있는 것」으로 보인다 */
export type DepRow = { id: string; name: string; category: string; method: string; amount: number; /** 상각 방법을 아직 안 정했다 (금액 모름) */ unset: boolean; confirmed: boolean };
export function depFromAssets(assets: Pick<FixedAsset, "id" | "name" | "category" | "method" | "acquired_on" | "cost" | "life_years" | "rate" | "opening_accumulated" | "opening_on" | "disposed_on" | "confirmed" | "company_id">[], from: string, to: string, company: string): { rows: DepRow[]; total: number; unset: number } {
  const rows = assets.filter((a) => !company || a.company_id === company).filter((a) => a.method !== "안 함").map((a): DepRow => ({
    id: a.id, name: a.name, category: a.category, method: a.method, unset: a.method === "안 정함", confirmed: a.confirmed,
    amount: schedule(a, to).filter((s) => s.m >= `${from.slice(0, 7)}-01`).reduce((n, s) => n + s.amount, 0),
  })).filter((r) => r.unset || r.amount > 0);
  return { rows, total: rows.reduce((n, r) => n + r.amount, 0), unset: rows.filter((r) => r.unset).length };
}

/* ── 표 (과목 | 결산입력사항금액 | 결산분개금액 | 결산금액) ─────────── */
export type CloseField = "stock" | "dep" | "retire" | "tax" | `bad:${string}` | "accrued" | "prepaid" | "vat" | "taxPaid";
export type CloseRow = {
  id: string; level: 0 | 1 | 2; kind: "group" | "line" | "total" | "input" | "info";
  no?: string; code?: string; label: string; hint?: string;
  /** 장부에 적힌 금액 (결산 전). null = 모름이거나 해당 없음 */ book: number | null;
  /** 이번에 만들 결산 분개의 금액 */ entry: number | null;
  /** 결산 뒤 금액 */ sum: number | null; word?: string;
  /** 사람이 적는 칸 */ field?: CloseField;
};
const BLOCK_KEYS: IsKey[] = ["sales", "cogs", "sga", "other_in", "other_out", "tax"];
/** 결산 전표가 손익 묶음마다 더하는 금액 (비용 묶음은 차변 − 대변, 수익 묶음은 대변 − 차변) */
export function entryByCode(vs: CloseVoucher[], chart: Chart): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of vs) for (const l of v.lines) {
    const code = chart.codeOf(l.k), a = chart.byCode.get(code);
    if (!a || (a.cls !== "income" && a.cls !== "expense")) continue;
    m.set(code, (m.get(code) ?? 0) + (l.s === "D" ? 1 : -1) * (a.cls === "expense" ? 1 : -1) * l.a);
  }
  return m;
}
/**
 * 결산자료입력의 표. is = 결산 전 손익계산서(그 기간). 모르는 값(원가 모름)은 결산 뒤에도 모름으로 둔다.
 * 적는 칸은 제자리에 넣는다: 매출원가 아래 기말 재고(확인만), 판관비 아래 퇴직급여·감가상각·대손·미지급·선급, 법인세등 아래 추가 계상.
 */
export function closingRows(is: Is, x: ClosingInput, vs: CloseVoucher[], bal: BalOf, chart: Chart, dep: { posted: number } = { posted: 0 }): CloseRow[] {
  const out: CloseRow[] = [], eff = entryByCode(vs, chart), name = (c: string) => chart.byCode.get(c)?.name ?? c;
  const block: Partial<Record<IsKey, number>> = {};
  for (const k of BLOCK_KEYS) block[k] = [...eff].filter(([c]) => chart.byCode.get(c)?.group === is.blocks[k].group).reduce((n, [, a]) => n + a, 0);
  const after = (k: IsKey) => (is.blocks[k].total === null ? null : is.blocks[k].total! + (block[k] ?? 0));
  const stepAfter = (s: IsStep): number | null => {
    if (is.steps[s].value === null) return null;
    const v = (k: IsKey) => after(k) ?? 0, gross = v("sales") - v("cogs"), op = gross - v("sga"), pre = op + v("other_in") - v("other_out");
    return s === "gross" ? gross : s === "operating" ? op : s === "pretax" ? pre : pre - v("tax");
  };
  const input = (id: string, field: CloseField, label: string, hint: string, book: number | null, entry: number | null): CloseRow => ({ id: `in:${id}`, level: 2, kind: "input", field, label, hint, book, entry, sum: null });
  const gap = stockGap(x, bal);
  for (const b of is.order) {
    if (isTotal(b)) { const sum = stepAfter(b.key); out.push({ id: b.key, level: 0, kind: "total", no: b.no, label: b.label, hint: b.sub, book: b.value, entry: sum === null || b.value === null ? null : sum - b.value, sum, word: sum === null ? "모름" : undefined }); continue; }
    const e = block[b.key] ?? 0;
    out.push({ id: b.key, level: 0, kind: "group", no: b.no, label: b.label, book: b.total, entry: e || null, sum: after(b.key), word: b.total === null ? "모름" : undefined });
    const codes = new Set([...b.lines.map((l) => l.code), ...[...eff.keys()].filter((c) => chart.byCode.get(c)?.group === b.group)]);
    for (const c of [...codes].sort()) {
      const l = b.lines.find((t) => t.code === c), bk = l?.amount ?? 0, en = eff.get(c) ?? 0;
      out.push({ id: `${b.key}:${c}`, level: 2, kind: "line", code: c, label: l?.name ?? name(c), book: bk, entry: en || null, sum: bk + en });
    }
    if (b.key === "cogs") {
      out.push({ id: "stock:book", level: 2, kind: "info", code: CLOSE_ACC.goods, label: "기말 상품 재고 (장부 잔액)", hint: "팔 때마다 원가가 나가서 남은 금액이에요", book: bal(CLOSE_ACC.goods), entry: null, sum: null });
      out.push({ ...input("stock", "stock", "실사한 기말 재고액", "세어 본 금액을 적으면 차이만 알려 줘요. 전표는 만들지 않아요", x.stock, null), sum: gap, word: gap === null ? undefined : gap === 0 ? "차이 없음" : undefined });
    }
    if (b.key === "sga") {
      out.push(input("retire", "retire", "퇴직급여 (충당부채 전입액)", "세무사나 노무사가 셈한 금액을 적어요", null, x.retire || null));
      out.push({ id: "dep:book", level: 2, kind: "info", code: CLOSE_ACC.dep, label: "감가상각비 (장부 자산에서 저절로 적힌 것)", hint: "달마다 전표가 생겨서 위 금액에 이미 들어 있어요", book: dep.posted, entry: null, sum: null });
      out.push(input("dep", "dep", "감가상각비 (더 적을 금액)", "장부 자산에 없는 자산의 상각비만 적어요", null, x.dep || null));
      for (const [asset, allow] of BAD_PAIRS) out.push(input(`bad:${asset}`, `bad:${asset}`, `대손상각 (${name(asset)})`, `채권 잔액과 이미 쌓인 충당금(${name(allow)})을 보고 쌓을 금액을 적어요`, bal(asset), x.bad[asset] || null));
      out.push(input("accrued", "accrued", "아직 안 낸 비용 (미지급비용)", "이 기간 비용인데 아직 안 낸 것", null, x.accrued.reduce((n, r) => n + (r.amount || 0), 0) || null));
      out.push(input("prepaid", "prepaid", "미리 낸 비용 (선급비용)", "다음 기간 몫까지 미리 낸 것", null, -x.prepaid.reduce((n, r) => n + (r.amount || 0), 0) || null));
    }
    if (b.key === "tax") {
      out.push(input("taxPaid", "taxPaid", "1) 미리 낸 세금 (선납세금 잔액)", "중간예납, 이자에서 뗀 세금", Math.max(bal(CLOSE_ACC.taxPaid), 0), x.taxPaid ? Math.max(bal(CLOSE_ACC.taxPaid), 0) || null : null));
      out.push(input("tax", "tax", "2) 추가 계상액", "세무사가 셈한 세금에서 미리 낸 것을 뺀 금액", null, x.tax || null));
    }
  }
  const v = vatClosing(bal);
  out.push({ id: "g:vat", level: 0, kind: "group", label: "부가세 정리 (손익에는 들지 않아요)", book: null, entry: null, sum: null });
  out.push({ id: "vat:out", level: 2, kind: "info", code: CLOSE_ACC.vatOut, label: "부가세예수금 잔액", hint: "판매에서 받아 둔 부가세", book: v.out, entry: x.vat && v.lines.length ? -v.out : null, sum: x.vat && v.lines.length ? 0 : v.out });
  out.push({ id: "vat:in", level: 2, kind: "info", code: CLOSE_ACC.vatIn, label: "부가세대급금 잔액", hint: "매입에서 낸 부가세", book: v.inn, entry: x.vat && v.lines.length ? -v.inn : null, sum: x.vat && v.lines.length ? 0 : v.inn });
  out.push({ ...input("vat", "vat", v.due >= 0 ? "낼 부가세 (예수금 − 대급금)" : "돌려받을 부가세 (대급금 − 예수금)", "정리 전표를 만들면 두 잔액을 지우고 이 금액을 낼 돈이나 받을 돈으로 옮겨요", Math.abs(v.due), null) });
  return out;
}
/** 이미 만든 결산 전표인지 (적요가 [결산] 으로 시작) */
export const isClosingMemo = (memo: string | null | undefined) => !!memo && memo.startsWith("[결산]");

/* ── 거래처 코드 · 거래처별 초기이월 ─────────────────────────── */
/** 거래처 코드의 번호대 (더존 관례): 일반 101~97999, 금융기관 98000~99599, 카드 99600~99999 */
export const PARTNER_TABS = [{ value: "general", label: "일반", range: [101, 97999] as [number, number] }, { value: "bank", label: "금융", range: [98000, 99599] as [number, number] }, { value: "card", label: "카드", range: [99600, 99999] as [number, number] }] as const;
export type PartnerTab = (typeof PARTNER_TABS)[number]["value"];
/** 코드를 바꾸거나 기타 거래처를 더하기 전에 볼 것. 문제가 없으면 null */
export function partnerProblem(p: { code: string; name: string; bizno: string }, tab: PartnerTab, opt: { isNew: boolean; nameFixed: boolean }): string | null {
  const [lo, hi] = PARTNER_TABS.find((t) => t.value === tab)!.range, code = p.code.trim(), biz = p.bizno.replace(/[^0-9]/g, "");
  if (code && !/^\d{3,5}$/.test(code)) return "코드는 숫자 3~5자리로 적어 주세요.";
  if (code && (Number(code) < lo || Number(code) > hi)) return `이 묶음의 코드는 ${lo}부터 ${hi}까지예요.`;
  if (!code && !opt.isNew) return "코드를 적어 주세요.";
  if (!opt.nameFixed && !p.name.trim()) return "거래처 이름을 적어 주세요.";
  if (!opt.nameFixed && p.name.trim().length > 60) return "이름은 60자까지 적을 수 있어요.";
  if (biz.length === 13) return "주민등록번호는 넣지 않아요. 사업자등록번호 10자리만 적어 주세요.";
  if (!opt.nameFixed && biz && biz.length !== 10) return "사업자등록번호는 숫자 10자리예요.";
  return null;
}
export const biznoText = (b: string | null | undefined) => { const d = (b ?? "").replace(/[^0-9]/g, ""); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : b ?? ""; };

/** 거래처별 초기이월의 왼쪽 줄: 기초 잔액의 계정마다 금액(차변 − 대변)과 거래처로 나눈 합, 차액 */
export type PoAccount = { code: string; name: string; k: string; /** 차변 − 대변 */ opening: number; sum: number; gap: number; /** 기초 잔액에 이미 거래처가 적혀 있어 여기서는 못 나눈다 */ locked: boolean; n: number };
export type PoRow = { code: string; partner: string; amount: number };
export function poAccounts(lines: { k: string; p?: string | null; dr: number; cr: number }[], rows: PoRow[], chart: Chart): PoAccount[] {
  const by = new Map<string, PoAccount>();
  for (const l of lines) {
    const code = chart.codeOf(l.k), a = chart.byCode.get(code);
    if (!a || a.cls === "income" || a.cls === "expense") continue;
    const x = by.get(code) ?? { code, name: a.name, k: `acc:${code}`, opening: 0, sum: 0, gap: 0, locked: false, n: 0 };
    x.opening += (l.dr || 0) - (l.cr || 0); if ((l.p ?? "").trim()) x.locked = true;
    by.set(code, x);
  }
  for (const r of rows) { const x = by.get(r.code); if (x && r.amount) { x.sum += x.opening < 0 ? -r.amount : r.amount; x.n += 1; } }
  return [...by.values()].map((x) => ({ ...x, gap: x.locked ? 0 : x.opening - x.sum })).sort((a, b) => a.code.localeCompare(b.code));
}
/** 저장할 모양: 금액은 그 계정의 기초 잔액과 같은 쪽(차변이나 대변)에 적는다 */
export function poPayload(rows: PoRow[], accounts: PoAccount[]): { k: string; partner: string; dr: number; cr: number }[] {
  const side = new Map(accounts.map((a) => [a.code, a.opening < 0 ? "cr" : "dr"] as const));
  return rows.filter((r) => r.partner.trim() && r.amount && side.has(r.code)).map((r) => ({ k: `acc:${r.code}`, partner: r.partner.trim(), dr: side.get(r.code) === "dr" ? r.amount : 0, cr: side.get(r.code) === "cr" ? r.amount : 0 }));
}
/** 저장 전에 볼 것 */
export function poProblems(rows: PoRow[], accounts: PoAccount[]): string[] {
  const out: string[] = [], used = rows.filter((r) => r.partner.trim() || r.amount);
  if (used.some((r) => !r.partner.trim() || !r.amount)) out.push("거래처와 금액을 함께 적어 주세요. 빈 줄은 지워 주세요.");
  if (used.some((r) => r.amount < 0 || !Number.isInteger(r.amount))) out.push("금액은 0보다 큰 원 단위 숫자로 적어 주세요.");
  const seen = new Set<string>();
  for (const r of used) { const id = `${r.code}|${r.partner.trim()}`; if (seen.has(id)) { out.push("같은 계정에 같은 거래처를 두 번 적었어요. 하나로 합쳐 주세요."); break; } seen.add(id); }
  const over = accounts.filter((a) => !a.locked && a.n > 0 && Math.sign(a.gap) === -Math.sign(a.opening) && a.gap !== 0);
  if (over.length) out.push(`거래처 합이 계정 금액보다 많은 계정이 있어요 (${over.map((a) => `${a.code} ${a.name}`).slice(0, 3).join(", ")}).`);
  return out;
}
