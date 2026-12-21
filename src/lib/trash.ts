/**
 * 휴지통: 지운 자료 묶음(trash_groups RPC)을 사람이 읽는 제목으로 바꾼다.
 * 한 번에 지운 것(같은 트랜잭션)이 한 묶음이고, kind 는 그 묶음의 대표 자료(고객 > 기계 > 수리…)다.
 */
export type TrashRow = { row_id: string | null; data: Record<string, unknown> };

export type TrashGroup = {
  tx: number;
  deleted_at: string;
  deleted_by: string | null;
  legacy: boolean;
  restored_at: string | null;
  restored_by: string | null;
  kind: string;
  root_count: number;
  roots: TrashRow[] | null;
  others: Record<string, number> | null;
  total: number;
  blocked: string | null;
};

type KindMeta = { label: string; unit: string; note?: string };

/** 목록에 대표로 보이는 자료 (DB _trash_priority 와 같은 목록) */
export const TRASH_KINDS: Record<string, KindMeta> = {
  customers: { label: "고객", unit: "명" },
  machines: { label: "기계", unit: "대" },
  repairs: { label: "수리이력", unit: "건" },
  part_sales: { label: "부품 판매", unit: "건" },
  quotes: { label: "견적서", unit: "건" },
  onsite_visits: { label: "방문수리", unit: "건" },
  insurance_repairs: { label: "보험수리", unit: "건" },
  purchases: { label: "매입", unit: "건" },
  expenses: { label: "지출", unit: "건" },
  vendors: { label: "거래처", unit: "곳" },
  inventory: { label: "재고 품목", unit: "개" },
  finance_records: { label: "미수(직접 입력)", unit: "건" },
  finance_payments: { label: "입금", unit: "줄" },
  vendor_payments: { label: "거래처 출금", unit: "건" },
  receivable_promises: { label: "입금 약속", unit: "건" },
  repair_error_codes: { label: "에러코드 기록", unit: "건" },
  machine_50h_services: { label: "50시간 A/S", unit: "건" },
  customer_relations: { label: "가족·관계", unit: "건" },
  part_holds: { label: "빼놓은 부품", unit: "건", note: "빼놓은 부품 사진은 지울 때 같이 지워져서 돌아오지 않아요." },
  machine_attachments: { label: "장착 작업기", unit: "대" },
  loans: { label: "대출", unit: "건" },
  loan_events: { label: "대출 기록", unit: "줄" },
};

/** 묶음에 같이 들어 있는 딸린 자료 이름 */
const CHILD_LABEL: Record<string, string> = {
  repair_parts: "부품 줄", part_sale_items: "판매 부품 줄", quote_items: "견적 줄", quote_part_items: "부품 견적 줄",
  insurance_estimate_items: "보험 견적 줄", insurance_repair_photos: "보험수리 사진", machine_photos: "기계 사진",
  used_listings: "중고 매물", machine_sales_history: "판매 기록", machine_sale_costs: "판매 손익",
  customer_legacy_codes: "천년경영 거래처 코드", customer_drive_links: "드라이브 링크", ledger_entries: "천년경영 원장 줄",
  part_hold_items: "빼놓은 부품 줄", purchase_items: "매입 줄", part_receipts: "부품 입고", part_receipt_items: "입고 줄",
};

export const kindLabel = (k: string) => TRASH_KINDS[k]?.label ?? CHILD_LABEL[k] ?? k;

/** 「부품 줄 3 · 입금 1」 */
export function othersText(others: Record<string, number> | null | undefined): string {
  if (!others) return "";
  return Object.entries(others)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${kindLabel(t)} ${n}`)
    .join(" · ");
}

/** 이름 찾기 (고객·기계·거래처·미수 계정 → 고객) */
export type TrashNames = {
  customer: (id: string) => string | undefined;
  machine: (id: string) => string | undefined;
  vendor: (id: string) => string | undefined;
  financeCustomer: (financeId: string) => string | undefined;
};
export const NO_NAMES: TrashNames = { customer: () => undefined, machine: () => undefined, vendor: () => undefined, financeCustomer: () => undefined };

const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const won = (v: unknown) => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? "" : `${n.toLocaleString("ko-KR")}원`;
};
const cut = (v: unknown, n = 40) => { const t = s(v).replace(/\s+/g, " "); return t.length > n ? `${t.slice(0, n)}…` : t; };
const join = (...xs: string[]) => xs.filter(Boolean).join(" · ");
/** 「미확인-…」 임시 제조번호는 보이지 않게 */
export const serialText = (v: unknown) => (s(v).startsWith("미확인-") ? "" : s(v));
export const machineText = (d: Record<string, unknown>) => join(s(d.model_name) || s(d.name) || s(d.model), serialText(d.serial_number));

/** 대출 기록 종류 (src/lib/loans.ts EVENT_KINDS 와 같은 이름; 휴지통은 무거운 모듈을 들이지 않으려고 따로 둔다) */
const LOAN_EVENT_LABEL: Record<string, string> = { 이자: "이자 냄", 상환: "원금 갚음", 추가대출: "더 빌림", 금리변경: "금리 바뀜", 만기연장: "만기 연장" };

/** 한 행의 제목과 보조 줄 */
export function rowTitle(kind: string, d: Record<string, unknown>, names: TrashNames = NO_NAMES): { title: string; sub: string } {
  const cust = (id: unknown) => (id ? names.customer(String(id)) : undefined) ?? "";
  const mach = (id: unknown) => (id ? names.machine(String(id)) : undefined) ?? "";
  switch (kind) {
    case "customers": return { title: s(d.name) || "(이름 없음)", sub: join(s(d.phone), cut(d.address, 30)) };
    case "machines": return { title: machineText(d) || "(모델 없음)", sub: join(s(d.machine_type), s(d.status), cust(d.customer_id)) };
    case "repairs": return { title: cut(d.repair_content) || "수리", sub: join(s(d.repair_date), mach(d.machine_id), won(d.total_cost)) };
    case "part_sales": return { title: `${cust(d.customer_id) || s(d.buyer_name) || "손님"} 부품 판매`, sub: join(s(d.sale_date), s(d.branch), won(d.total_amount)) };
    case "quotes": return { title: join(s(d.customer_name) || cust(d.customer_id) || "견적서", s(d.quote_number)), sub: join(s(d.quote_date), s(d.machine_model), won(d.total_amount)) };
    case "onsite_visits": return { title: `${s(d.customer_name) || cust(d.customer_id) || "고객"} 방문수리`, sub: join(s(d.completed_on) || s(d.scheduled_on), s(d.status), cut(d.detail ?? d.requested, 30)) };
    case "insurance_repairs": return { title: join(`${cust(d.customer_id) || "고객"} 보험수리`, s(d.claim_number)), sub: join(s(d.accident_date), mach(d.machine_id), won(d.estimate_amount)) };
    case "purchases": return { title: `${s(d.vendor_name) || names.vendor(s(d.vendor_id)) || "거래처"} ${d.is_return ? "반품" : "매입"}`, sub: join(s(d.purchase_date), won(d.total_amount)) };
    case "expenses": return { title: cut(d.description) || s(d.vendor) || s(d.category) || "지출", sub: join(s(d.expense_date), s(d.vendor), won(d.amount)) };
    case "vendors": return { title: s(d.name) || "거래처", sub: s(d.phone) };
    case "inventory": return { title: join(s(d.part_code), s(d.part_name)), sub: join(s(d.branch), d.quantity != null ? `재고 ${s(d.quantity)}` : "") };
    case "finance_records": return { title: `${cust(d.customer_id) || "고객"} 미수`, sub: join(won(d.amount), cut(d.notes, 30)) };
    case "finance_payments": return { title: `${names.financeCustomer(s(d.finance_id)) || "고객"} ${d.is_discount ? "할인" : "입금"}`, sub: join(s(d.paid_date), s(d.method), won(d.amount)) };
    case "vendor_payments": return { title: `${names.vendor(s(d.vendor_id)) || "거래처"} 출금`, sub: join(s(d.paid_date), s(d.method), won(d.amount)) };
    case "receivable_promises": return { title: `${cust(d.customer_id) || "고객"} 입금 약속`, sub: join(s(d.promised_on), won(d.amount)) };
    case "repair_error_codes": return { title: `에러 ${s(d.error_code) || "?"}`, sub: join(s(d.occurred_on), s(d.model_name) || mach(d.machine_id), cut(d.action_taken, 30)) };
    case "machine_50h_services": return { title: `${mach(d.machine_id) || "기계"} 50시간 A/S`, sub: join(s(d.done_on), s(d.technician)) };
    case "customer_relations": return { title: `${cust(d.customer_a) || "고객"} · ${cust(d.customer_b) || "고객"}`, sub: join(s(d.a_role), s(d.b_role)) };
    case "part_holds": return { title: `${s(d.customer_name) || cust(d.customer_id) || s(d.assignee) || "누군가"} 빼놓은 부품`, sub: join(s(d.branch), cut(d.purpose, 30)) };
    case "machine_attachments": return { title: machineText(d) || "작업기", sub: mach(d.machine_id) };
    case "loans": return { title: join(s(d.nickname) || `${s(d.lender)} ${s(d.loan_kind)}`.trim() || "대출", s(d.account_tail) ? `…${s(d.account_tail)}` : ""), sub: join(won(d.balance), s(d.maturity_date) ? `만기 ${s(d.maturity_date)}` : "") };
    case "loan_events": return { title: `대출 기록 · ${LOAN_EVENT_LABEL[s(d.kind)] ?? s(d.kind)}`, sub: join(s(d.event_date), won(d.amount), d.applied_rate != null ? `${s(d.applied_rate)}%` : "", s(d.new_maturity) ? `${s(d.new_maturity)}까지` : "") };
    default: return { title: kindLabel(kind), sub: "" };
  }
}

/** 되살린 뒤 「열기」로 갈 곳 */
export function openPath(kind: string, d: Record<string, unknown>): string | null {
  const id = s(d.id);
  switch (kind) {
    case "customers": return id ? `/customers/${id}` : null;
    case "machines": return id ? `/machines/${id}` : null;
    case "repairs": case "machine_50h_services": case "machine_attachments":
      return d.machine_id ? `/machines/${s(d.machine_id)}` : null;
    case "quotes": return id ? `/quotes/${id}` : null;
    case "vendors": return id ? `/vendors/${id}` : null;
    case "vendor_payments": return d.vendor_id ? `/vendors/${s(d.vendor_id)}` : "/vendors";
    case "part_sales": return "/part-sales";
    case "onsite_visits": return "/onsite-repairs";
    case "insurance_repairs": return "/insurance-repairs";
    case "expenses": return "/expenses";
    case "inventory": case "part_holds": return "/parts";
    case "finance_payments": return "/receivables";
    case "finance_records": case "receivable_promises":
      return d.customer_id ? `/customers/${s(d.customer_id)}` : "/receivables";
    case "customer_relations": return d.customer_a ? `/customers/${s(d.customer_a)}` : null;
    case "repair_error_codes": return "/error-codes";
    case "loans": return id ? `/bank?tab=loan&loan=${id}` : "/bank?tab=loan";
    case "loan_events": return d.loan_id ? `/bank?tab=loan&loan=${s(d.loan_id)}` : "/bank?tab=loan";
    default: return null;
  }
}

/** 이름을 찾아야 할 id 모으기 */
export function idsToLookup(groups: TrashGroup[]) {
  const customers = new Set<string>(), machines = new Set<string>(), vendors = new Set<string>(), finance = new Set<string>();
  for (const g of groups) for (const r of g.roots ?? []) {
    const d = r.data ?? {};
    for (const k of ["customer_id", "customer_a", "customer_b"]) if (d[k]) customers.add(String(d[k]));
    if (d.machine_id) machines.add(String(d.machine_id));
    if (d.vendor_id) vendors.add(String(d.vendor_id));
    if (d.finance_id) finance.add(String(d.finance_id));
  }
  return { customers: [...customers], machines: [...machines], vendors: [...vendors], finance: [...finance] };
}

/** 휴지통에 같이 있는 고객·기계 이름도 쓴다 (부모도 지워졌을 때) */
export function namesFromGroups(groups: TrashGroup[]) {
  const customers = new Map<string, string>(), machines = new Map<string, string>();
  for (const g of groups) for (const r of g.roots ?? []) {
    const id = s(r.data?.id);
    if (!id) continue;
    if (g.kind === "customers" && s(r.data.name)) customers.set(id, s(r.data.name));
    if (g.kind === "machines") machines.set(id, machineText(r.data));
  }
  return { customers, machines };
}

/** 검색: 제목·보조 줄·종류 이름 */
export function matchGroup(g: TrashGroup, q: string, names: TrashNames = NO_NAMES): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  if (kindLabel(g.kind).toLowerCase().includes(t)) return true;
  return (g.roots ?? []).some((r) => {
    const { title, sub } = rowTitle(g.kind, r.data ?? {}, names);
    return `${title} ${sub}`.toLowerCase().includes(t);
  });
}

/** 「3분 전」「어제」「12/3」 */
export function deletedWhen(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  const min = Math.max(0, Math.round((now - t) / 60_000));
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  if (min < 24 * 60) return `${Math.floor(min / 60)}시간 전`;
  const d = new Date(t + 9 * 3600_000); // 한국 날짜
  const today = new Date(now + 9 * 3600_000);
  const days = Math.round((Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) / 86_400_000);
  if (days === 1) return "어제";
  if (days < 7) return `${days}일 전`;
  return d.getUTCFullYear() === today.getUTCFullYear() ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}` : `${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
}
