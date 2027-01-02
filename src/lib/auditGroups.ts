/**
 * 변경 기록을 「한 번에 한 일」로 묶는다 (순수 함수).
 * 기록은 표마다 한 줄씩 쌓여서, 입금 하나가 「입금 등록」과 「미수금 수정」 두 줄이 되고 수리 하나가 재고 여러 줄이 된다.
 * 같은 저장에서 나온 줄은 시각(now() = 거래 시작)과 사람이 똑같으므로 그것으로 묶고, 재고가 왜 바뀌었는지는
 * 재고 흐름 기록(inventory_moves)의 종류로 알려 준다. 종류가 없는 줄은 「재고 수정」 창에서 손으로 고친 것이다.
 */
import { TABLE_LABEL, type AuditEntry } from "@/lib/audit";

export type StockMove = {
  id: number; at: string; op: string; branch: string; part_code: string; qty: number; qty_after: number | null;
  kind: string | null; reason: string | null; ref_type: string | null; ref_id: string | null;
};
export type Subject = { name: string; code?: string; branch?: string; sub?: string; path?: string };
export type SubjectOf = (table: string, id: string | null) => Subject | undefined;

export type StockRow = {
  id: string; name: string; code?: string; branch?: string; before?: number | null; after?: number | null; delta: number;
  /** 어떤 일로 바뀌었는지 (손으로 고쳤으면 null) */ kind: string | null; note?: string; at: string;
  /** 수량 말고 같이 바뀐 것이 있으면 그 기록 */ other: AuditEntry[]; fresh?: boolean; gone?: boolean;
};
export type AuditGroup = {
  key: string; at: string; until: string; userId: string | null; title: string; action: AuditEntry["action"];
  /** 누가 봐야 하는 일인지: hand = 손으로 고친 재고 */ tone: "hand" | "normal";
  subject?: Subject; /** 주된 일이 여러 건일 때 줄마다의 이름 (기록 id → 이름) */ names: Map<number, string>; main: AuditEntry[]; stock: StockRow[]; also: AuditEntry[];
};

/** 앞일수록 그 저장의 주된 일이다. 표에 없는 것은 가운데, 따라 바뀌는 것은 맨 뒤 */
const FIRST = ["insurance_repairs", "repairs", "part_sales", "purchases", "part_receipts", "machines", "finance_payments", "bank_transactions", "bank_deposits", "expenses"];
const LAST = ["used_listings", "machine_filings", "machine_sale_costs", "bank_tx_allocations", "inventory", "finance_records"];
const rank = (t: string) => { const f = FIRST.indexOf(t), l = LAST.indexOf(t); return f >= 0 ? f : l >= 0 ? 100 + l : 50; };

const num = (v: unknown) => (typeof v === "number" ? v : null);
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

const KIND_TITLE: Record<string, string> = {
  수리: "수리에 부품을 썼어요", "재고 기계 수리": "재고 기계 수리에 부품을 썼어요", 판매: "부품을 팔았어요", "판매 취소": "부품 판매를 취소했어요",
  입고: "부품이 들어왔어요", "매입 반품": "산 부품을 돌려보냈어요", "매입 반품 취소": "매입 반품을 취소했어요", "창고 이동": "다른 창고로 옮겼어요",
  보험수리: "보험수리에 부품을 썼어요", "보험수리 취소": "보험수리 부품을 되돌렸어요", "거래 입력": "거래 입력으로 팔았어요",
  "거래 입력 반품": "손님이 부품을 돌려줬어요", "거래 입력 취소": "거래 입력을 취소했어요", 조정: "재고 수량을 고쳤어요",
};
/** 부품 줄 옆에 붙는 짧은 까닭 */
export const stockWhy = (kind: string | null, delta: number, fresh?: boolean): string => {
  if (kind === null) return fresh ? "새 부품" : "";
  if (delta > 0 && (kind === "수리" || kind === "재고 기계 수리")) return `${kind} 부품 되돌림`;
  return kind === "조정" ? "손으로 고침" : kind;
};

function plainTitle(e: AuditEntry): string {
  const label = TABLE_LABEL[e.table_name] ?? e.table_name;
  const c = e.changed ?? {};
  if (e.table_name === "finance_payments") {
    const what = (c.is_discount === true) ? "할인" : "입금";
    return e.action === "등록" ? (what === "할인" ? "할인해 줬어요" : "입금을 적었어요") : e.action === "삭제" ? `${what}을 지웠어요` : `${what} 기록 ${e.action}`;
  }
  if (e.table_name === "finance_records" && e.action === "수정") return "미수금이 바뀌었어요";
  if ((e.table_name === "bank_transactions" || e.table_name === "bank_deposits") && e.action === "수정") {
    const to = Array.isArray(c.match_status) ? c.match_status[1] : Array.isArray(c.status) ? c.status[1] : null;
    if (to === "pending") return "통장 줄 정리를 되돌렸어요";
    if (to === "ignored") return "통장 줄을 장부에 안 넣기로 했어요";
    if (to) return "통장 줄을 정리했어요";
  }
  if (e.table_name === "part_sales" && e.action === "등록") return "부품을 팔았어요";
  if (e.table_name === "machines" && e.action === "수정" && Array.isArray(c.status)) {
    if (c.status[1] === "판매완료") return "기계를 팔았어요";
    if (c.status[1] === "재고중") return "기계가 재고로 돌아왔어요";
  }
  return `${label} ${e.action === "등록" ? "새로 등록" : e.action}`;
}

/** 같은 부품이 한 저장에서 여러 번 오르내리면(수리 수정) 처음과 끝만 남긴다. 그대로면 줄을 뺀다 */
function stockRows(entries: AuditEntry[], moves: StockMove[], subjectOf: SubjectOf): StockRow[] {
  const byId = new Map<string, AuditEntry[]>();
  for (const e of entries) { const k = e.row_id ?? `#${e.id}`; byId.set(k, [...(byId.get(k) ?? []), e]); }
  const rows: StockRow[] = [];
  for (const [id, list] of byId) {
    const order = [...list].sort((a, b) => a.id - b.id);
    const qty = order.filter((e) => e.action !== "수정" || Array.isArray(e.changed?.quantity));
    const first = qty[0], last = qty[qty.length - 1];
    const before = !first ? undefined : first.action === "수정" ? num((first.changed!.quantity as unknown[])[0]) : first.action === "삭제" ? num(first.changed?.quantity) : 0;
    const after = !last ? undefined : last.action === "수정" ? num((last.changed!.quantity as unknown[])[1]) : last.action === "삭제" ? 0 : num(last.changed?.quantity);
    const delta = before == null || after == null ? 0 : after - before;
    const other = order.filter((e) => e.action === "수정" && Object.keys(e.changed ?? {}).some((k) => k !== "quantity"));
    const kept = order.find((e) => e.action !== "수정")?.changed;
    if (qty.length && !delta && !other.length && !kept) continue;
    const s = kept ? { name: str(kept.part_name) ?? "", code: str(kept.part_code), branch: str(kept.branch) } : subjectOf("inventory", id);
    const at = order[0].at;
    const mine = moves.filter((m) => m.at === at && m.op !== "opening" && (s?.code ? m.part_code === s.code && m.branch === s.branch : m.qty === delta && m.qty_after === after));
    const named = mine.find((m) => m.kind) ?? mine[0];
    rows.push({
      id, name: s?.name || s?.code || "부품", code: s?.code, branch: s?.branch, before, after, delta, at, other,
      kind: named?.kind ?? null, note: named?.kind === "조정" || named?.kind === "입고" || named?.kind === "창고 이동" ? named.reason ?? undefined : undefined,
      fresh: order.some((e) => e.action === "등록"), gone: order[order.length - 1].action === "삭제",
    });
  }
  return rows;
}

/** 재고 흐름 기록이 시작된 때 (0103). 그 전 기록은 왜 바뀌었는지 알 수 없어 「손으로」라고 하지 않는다 */
const MOVES_FROM = Date.parse("2026-12-21T00:00:00+09:00");
const handEdit = (g: AuditGroup) => g.tone === "hand";
const MERGE_GAP = 30 * 60_000;
const dayKst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);

/** entries 는 최근 것부터. 손으로 고친 재고가 잇달아 있으면(같은 사람, 30분 안) 한 칸으로 모은다 */
export function groupAudit(entries: AuditEntry[], moves: StockMove[], subjectOf: SubjectOf): AuditGroup[] {
  const saves: AuditEntry[][] = [];
  const at = new Map<string, AuditEntry[]>();
  for (const e of entries) {
    const k = `${e.at}|${e.user_id}`;
    const g = at.get(k);
    if (g) g.push(e); else { const n = [e]; at.set(k, n); saves.push(n); }
  }
  const movesAt = new Map<string, StockMove[]>();
  for (const m of moves) movesAt.set(m.at, [...(movesAt.get(m.at) ?? []), m]);
  const out: AuditGroup[] = [];
  for (const list of saves) {
    const e0 = list[0];
    const top = [...list].sort((a, b) => rank(a.table_name) - rank(b.table_name) || a.id - b.id)[0];
    const here = movesAt.get(e0.at) ?? [];
    const stock = stockRows(list.filter((e) => e.table_name === "inventory"), here, subjectOf);
    const g: AuditGroup = {
      key: `${e0.at}|${e0.user_id}`, at: e0.at, until: e0.at, userId: e0.user_id, title: plainTitle(top), action: top.action, tone: "normal",
      main: [], names: new Map(), stock, also: [], subject: subjectOf(top.table_name, top.row_id),
    };
    if (top.table_name === "inventory") {
      if (!stock.length) continue; // 올렸다 내려서 그대로인 것
      const moved = stock.find((s) => s.delta && s.kind) ?? stock[0];
      const ref = here.find((m) => m.ref_type === "repair" && m.ref_id);
      g.subject = ref ? subjectOf("repairs", ref.ref_id) : undefined;
      if (stock.every((s) => s.gone)) g.title = "재고에서 부품을 지웠어요";
      else if (stock.every((s) => s.fresh) && !moved.kind) g.title = "부품을 새로 등록했어요";
      else if (!stock.some((s) => s.delta)) g.title = "부품 위치·단가 등을 고쳤어요";
      else if (!moved.kind && Date.parse(e0.at) < MOVES_FROM) g.title = "재고 수량이 바뀌었어요";
      else if (!moved.kind && !e0.user_id) g.title = "재고 수량을 한꺼번에 바로잡았어요";
      else if (!moved.kind) { g.title = "재고 수량을 손으로 고쳤어요"; g.tone = "hand"; }
      else g.title = moved.delta > 0 && /수리$/.test(moved.kind) ? "수리에 적은 부품을 되돌렸어요" : KIND_TITLE[moved.kind] ?? moved.kind;
      if (moved.kind === "조정") g.tone = "hand";
    } else {
      if (top.table_name === "part_receipts" && top.action === "수정" && stock.some((s) => s.kind === "입고")) g.title = KIND_TITLE["입고"];
      g.main = list.filter((e) => e.table_name === top.table_name);
      for (const e of g.main) { const n = subjectOf(e.table_name, e.row_id); if (n) g.names.set(e.id, n.name); }
      if (g.main.length > 1 && new Set(g.main.map((e) => g.names.get(e.id))).size > 1) g.subject = undefined; else g.names.clear();
      g.also = list.filter((e) => e.table_name !== top.table_name && e.table_name !== "inventory");
    }
    const prev = out[out.length - 1];
    if (prev && handEdit(prev) && handEdit(g) && prev.userId === g.userId && dayKst(prev.until) === dayKst(g.at)
      && Date.parse(prev.until) - Date.parse(g.at) <= MERGE_GAP) {
      prev.stock.push(...g.stock); prev.until = g.at; continue;
    }
    out.push(g);
  }
  return out;
}

/** 입금에 따라 바뀐 미수금 한 줄: 「이 손님이 낸 돈 모두 3,600,000 → 4,122,000원 · 다 받음」 */
export function accountLine(e: AuditEntry): string | null {
  const c = e.changed ?? {};
  if (e.table_name !== "finance_records" || e.action !== "수정") return null;
  const won = (v: unknown) => (num(v) ?? 0).toLocaleString("ko-KR");
  const pair = (k: string) => (Array.isArray(c[k]) ? (c[k] as unknown[]) : null);
  const out: string[] = [];
  const amount = pair("amount"), paid = pair("paid_amount"), done = pair("is_paid");
  if (amount) out.push(`청구한 돈 모두 ${won(amount[0])} → ${won(amount[1])}원`);
  if (paid) out.push(`받은 돈 모두 ${won(paid[0])} → ${won(paid[1])}원`);
  if (done) out.push(done[1] ? "이제 다 받음" : "받을 돈 남음");
  return out.length ? out.join(" · ") : null;
}
