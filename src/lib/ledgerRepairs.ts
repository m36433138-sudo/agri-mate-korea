/**
 * 천년경영 원장(ledger_entries) → CSGM 수리 이력.
 * 같은 고객·같은 날의 매출 줄을 한 묶음으로 보고, 공임·출장 줄이 있으면 수리로 본다.
 * 이미 앱에 있는 수리(같은 고객 ±3일)와 이미 가져온 묶음(ledger_key)은 거르고,
 * 반대로 앱에만 있고 천년경영에는 없는 미기표 수리도 찾아 준다.
 */
export type LedgerLine = {
  source_key: string; customer_id: string | null; entry_date: string; item_code: string | null; item_name: string | null;
  spec: string | null; quantity: number | null; unit_price: number | null; total_amount: number | null; is_free: boolean | null;
};
export type LineKind = "labor" | "part" | "discount" | "other" | "machine";

const LABOR_RE = /^(공임|출장|본사\s*유상\s*수리|수리비|점검비)/;
const PART_CODE_RE = /^[0-9A-Z]{3,}[-–][0-9A-Z]{2,}/i;
/** 기계 한 대 값쯤 되는 줄 (트랙터·콤바인 판매 등) */
export const MACHINE_PRICE = 3_000_000;

export function lineKind(l: LedgerLine): LineKind {
  const name = (l.item_name ?? "").trim();
  const total = Number(l.total_amount ?? 0);
  if (total < 0) return "discount";
  if (LABOR_RE.test(name)) return "labor";
  if (Number(l.unit_price ?? 0) >= MACHINE_PRICE) return "machine";
  if (l.item_code || PART_CODE_RE.test((l.spec ?? "").trim())) return "part";
  return "other";
}

/** 공임 줄에서 기사 이름: 「공임비(이동진,이재현」 괄호 안이나 규격 칸 「유호상,마성수」 */
export function techniciansOf(lines: LedgerLine[]): string[] {
  const names: string[] = [];
  for (const l of lines) {
    if (lineKind(l) !== "labor") continue;
    const inParen = /\(([^)]*)\)?/.exec(l.item_name ?? "")?.[1] ?? "";
    for (const src of [inParen, l.spec ?? ""]) {
      for (const t of src.split(/[,·/\s]+/)) if (/^[가-힣]{2,4}$/.test(t) && !names.includes(t)) names.push(t);
    }
  }
  return names;
}

export type LedgerGroup = {
  key: string; customer_id: string; date: string; lines: LedgerLine[];
  labor: LedgerLine[]; parts: LedgerLine[]; others: LedgerLine[]; discounts: LedgerLine[]; machines: LedgerLine[];
  laborCost: number; total: number; technicians: string[]; isRepair: boolean; free: boolean;
};

const amt = (l: LedgerLine) => Number(l.total_amount ?? 0);
const sum = (ls: LedgerLine[]) => ls.reduce((s, l) => s + amt(l), 0);

export const ledgerKey = (book: string, customerId: string, date: string) => `mj:${book}:${customerId}:${date}`;

/** 한 묶음(고객·날짜)의 줄들로 수리 내용을 다시 계산한다. 직원이 줄을 빼면 이걸로 다시 센다. */
export function summarize(key: string, customer_id: string, date: string, ls: LedgerLine[]): LedgerGroup {
  const by = (k: LineKind) => ls.filter((l) => lineKind(l) === k);
  const labor = by("labor"), parts = by("part"), others = by("other"), discounts = by("discount"), machines = by("machine");
  return {
    key, customer_id, date, lines: ls, labor, parts, others, discounts, machines,
    laborCost: sum(labor), total: sum(ls) - sum(machines), technicians: techniciansOf(ls),
    isRepair: labor.length > 0, free: ls.length > 0 && ls.every((l) => !!l.is_free),
  };
}

export function groupLedger(lines: LedgerLine[], book = "new"): LedgerGroup[] {
  const map = new Map<string, LedgerLine[]>();
  for (const l of lines) {
    if (!l.customer_id) continue;
    const k = ledgerKey(book, l.customer_id, l.entry_date);
    map.set(k, [...(map.get(k) ?? []), l]);
  }
  return [...map.entries()].map(([key, ls]) => summarize(key, ls[0].customer_id!, ls[0].entry_date, ls))
    .sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

export const LINE_KIND_LABEL: Record<LineKind, string> = { labor: "공임·출장", part: "부품", other: "기타", discount: "할인", machine: "기계 판매" };

/** 묶음 안에서 처음부터 뺄 줄: 기계 판매 줄 (공임과 같은 날 팔았어도 수리 금액이 아니다) */
export const defaultExcluded = (g: LedgerGroup) => new Set(g.lines.map((l, i) => (lineKind(l) === "machine" ? i : -1)).filter((i) => i >= 0));

/** 이 묶음이 왜 바로 안 들어가는지 (화면에 이유로 보여 준다) */
export function holdReasons(g: LedgerGroup, o: { existing: AppRepair | null; machineCount: number; machineId: string | null }): string[] {
  const out: string[] = [];
  if (o.existing?.ledger_key === g.key) out.push("이미 가져온 날이에요");
  else if (o.existing) out.push(`앱에 ${o.existing.repair_date} 수리가 있어요 (같은 고객 ±${NEAR_DAYS}일)`);
  if (!g.isRepair) out.push("공임·출장 줄이 없어 부품 판매로 봤어요");
  if (g.machines.length) out.push("기계 판매 줄이 있어 그 줄은 뺐어요");
  if (o.machineCount === 0) out.push("이 고객 기계가 앱에 없어요");
  else if (!o.machineId) out.push("기계가 여러 대라 어느 기계인지 골라야 해요");
  return out;
}

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const qty = (l: LedgerLine) => (Number(l.quantity ?? 1) !== 1 ? ` ×${Number(l.quantity)}` : "");

/** 수리 내용 한 줄: 공임·출장, 그리고 들어간 부품 */
export function repairContent(g: LedgerGroup): string {
  const labor = g.labor.map((l) => (l.item_name ?? "공임").replace(/\(.*$/, "").trim()).filter((v, i, a) => a.indexOf(v) === i).join("·");
  const parts = g.parts.map((l) => `${(l.item_name ?? "").trim()}${qty(l)}`).filter(Boolean);
  const shown = parts.slice(0, 8).join(", ") + (parts.length > 8 ? ` 외 ${parts.length - 8}개` : "");
  return [labor || "부품 판매", shown && `부품: ${shown}`].filter(Boolean).join(" / ");
}

/** 메모: 어디서 왔는지, 할인·기타 줄 */
export function repairNotes(g: LedgerGroup): string {
  const extra = [...g.others, ...g.discounts].map((l) => `${(l.item_name ?? "").trim()} ${won(amt(l))}`);
  return ["천년경영 원장에서 가져옴", ...extra].join(" · ");
}

/** 부품 줄 → 수리 부품 (품번은 규격 칸의 얀마 품번, 없으면 이름) */
export function repairPartsOf(g: LedgerGroup) {
  return g.parts.map((l) => {
    const spec = (l.spec ?? "").trim();
    return { code: PART_CODE_RE.test(spec) ? spec.toUpperCase() : null, name: (l.item_name ?? "부품").trim(), quantity: Number(l.quantity ?? 1) || 1, unit_price: Number(l.unit_price ?? 0) };
  });
}

/** 「YT5113A」「YH6140-X」「YT490 / YT5101」 → 비교용 핵심 기종 (YT5113, YH6140 …) */
export function modelCores(name: string | null | undefined): string[] {
  return (name ?? "").toUpperCase().split(/\s*[/,]\s*/).map((t) => /^[A-Z]{1,4}\d+/.exec(t.trim())?.[0]).filter(Boolean) as string[];
}

export type CustomerMachine = { id: string; model_name: string; classification?: string | null; sale_date?: string | null };

/**
 * 어느 기계 수리인지: 부품이 나오는 도면의 기종과 고객 기계를 맞춰 본다.
 * 기계가 하나면 그것, 도면 기종이 한 기계에만 맞으면 그것, 아니면 직원이 고른다(null).
 */
export function pickMachine(machines: CustomerMachine[], partCodes: string[], modelsByCode: Map<string, string[]>): string | null {
  if (machines.length === 1) return machines[0].id;
  if (machines.length === 0) return null;
  const score = new Map<string, number>();
  for (const code of partCodes) {
    const cores = new Set((modelsByCode.get(code) ?? []).flatMap(modelCores));
    for (const m of machines) if (modelCores(m.model_name).some((c) => cores.has(c))) score.set(m.id, (score.get(m.id) ?? 0) + 1);
  }
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0 || (ranked[1] && ranked[1][1] === ranked[0][1])) return null;
  return ranked[0][0];
}

export type AppRepair = { id: string; customer_id: string | null; repair_date: string; ledger_key: string | null; repair_content: string; accounting_posted: boolean; technician?: string | null; total_cost?: number | null; stock_repair?: boolean | null };
const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
export const NEAR_DAYS = 3;

/** 이미 앱에 있는 수리: 이 묶음에서 가져온 것, 또는 같은 고객 ±3일 안의 수리 */
export function existingFor(g: LedgerGroup, repairs: AppRepair[]): AppRepair | null {
  return repairs.find((r) => r.ledger_key === g.key)
    ?? repairs.find((r) => !r.ledger_key && r.customer_id === g.customer_id && dayDiff(r.repair_date, g.date) <= NEAR_DAYS)
    ?? null;
}

/** 앱에만 있고 천년경영 원장에는 같은 고객 ±3일 매출이 없는 미기표 수리 (기표 빠뜨림 확인) */
export function missingInLedger(repairs: AppRepair[], groups: LedgerGroup[]): AppRepair[] {
  // 재고 기계 수리는 손님 청구가 없어 기표할 것도 없다
  return repairs.filter((r) => !r.ledger_key && !r.accounting_posted && !r.stock_repair && r.customer_id
    && !groups.some((g) => g.customer_id === r.customer_id && dayDiff(g.date, r.repair_date) <= NEAR_DAYS));
}
