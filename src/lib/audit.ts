import { useQuery } from "@tanstack/react-query";
import { db } from "@/components/partReceipts/receiptData";

/** 변경 기록 한 줄 (트리거가 쌓는다) */
export type AuditEntry = {
  id: number; table_name: string; row_id: string | null; action: "등록" | "수정" | "삭제" | "되살림";
  changed: Record<string, unknown> | null; user_id: string | null; at: string;
};

export const TABLE_LABEL: Record<string, string> = {
  customers: "고객", machines: "기계", repairs: "수리", inventory: "재고", finance_records: "미수금", finance_payments: "입금",
  expenses: "지출", quotes: "견적", part_sales: "부품 판매", onsite_visits: "방문수리", insurance_repairs: "보험수리",
  employees: "직원", vendors: "거래처", part_receipts: "부품 입고", attendance_records: "출퇴근", leave_requests: "휴가",
  operation_rows: "작업현황판", vendor_payments: "거래처 입금", company_cards: "카드", part_code_links: "품번 변경", machine_50h_services: "50시간 A/S", receivable_promises: "입금 약속", diagrams: "부품 도면", photo_part_marks: "사진 부품 표시", service_notes: "정비 자료",
  machine_sale_costs: "판매 손익", customer_relations: "가족·관계",
  bank_accounts: "통장", bank_transactions: "통장 거래", bank_deposits: "입금 확인", bank_tx_allocations: "통장 거래 정리",
  tax_invoices: "세금계산서", tax_invoice_links: "세금계산서 연결",
  loans: "대출", loan_events: "대출 기록", customer_advances: "맡아 둔 계약금", customer_advance_refunds: "계약금 돌려줌",
  cash_book_entries: "현금 출납부", cash_book_settings: "현금 기초 잔액",
  stock_counts: "재고 실사",
  company_rules: "어느 사업자 일인지", company_picks: "거래의 사업자", zero_rate_rules: "영세율 품목", customer_farm_proofs: "농민 확인",
  vat_diff_reasons: "부가세 차이 까닭", company_tax_profiles: "해당되는 세금", tax_tasks: "세금 신고·납부", tax_task_payments: "세금 낸 통장 거래",
};

const FIELD_LABEL: Record<string, string> = {
  name: "이름", phone: "전화", address: "주소", notes: "메모", grade: "등급", customer_id: "고객", machine_id: "기계",
  model_name: "모델", serial_number: "제조번호", status: "상태", machine_type: "구분", entry_date: "입고일", sale_date: "판매일",
  purchase_price: "매입가", sales_price: "매출가", repair_date: "수리일", repair_content: "수리 내용", technician: "기사",
  labor_cost: "공임", total_cost: "총액", accounting_posted: "천년경영 기표", yds_posted: "YDS 기표", is_free_service: "무상", free_reason: "무상 사유",
  part_code: "품번", part_name: "품명", quantity: "수량", location_main: "위치", location_sub: "세부 위치", min_stock: "최소 재고",
  alt_part_code: "대체 품번", branch: "지점", amount: "금액", paid_amount: "받은 금액", due_date: "만기", is_paid: "완납",
  assignee: "담당", expense_date: "지출일", vendor: "거래처", category: "분류", description: "내용", payment_method: "결제",
  card_id: "카드", used_by: "사용자", team: "팀", position: "직급", join_date: "입사일", is_active: "재직", resigned_at: "퇴사일",
  clock_in: "출근", clock_out: "퇴근", salary: "월급", overtime_hourly_rate: "초과근무 시급", kind: "종류", start_date: "시작", end_date: "끝", days: "일수", reason: "사유",
  total_amount: "합계", doc_date: "날짜", paid_date: "입금일", method: "방법", customer_name: "고객", detail: "내역",
  scheduled_on: "예정일", technician_name: "기사", requirements: "요청 사항", status_label: "상태", is_completed: "완료",
  old_code: "구품번", new_code: "신품번", holder: "사용자", last4: "카드 끝 4자리", issuer: "카드사",
  done_on: "받은 날", hours: "사용시간", ycms_done: "YCMS 등록", ycms_done_on: "YCMS 등록일", skipped: "해당없음", skip_reason: "해당없음 이유", onsite_visit_id: "방문수리", ledger_key: "천년경영 원장",
  zip_code: "우편번호", address_detail: "상세주소", phone2: "다른 연락처", email: "이메일", business_number: "사업자번호",
  is_discount: "할인", bank_account: "받은 통장",
  promised_on: "약속일", made_on: "약속 받은 날", note: "메모", mj_balance: "천년경영 잔액", merged_into: "합친 곳",
  purchase_cost: "매입가", parts_cost: "부품대금", other_cost: "기타 비용", memo: "메모", history_id: "판매 기록",
  nickname: "통장 이름", company_id: "사업자", opening_balance: "기초 잔액", opening_date: "기준일", account_number_masked: "계좌번호", match_status: "정리 상태", match_type: "정리한 곳",
  counterparty: "보낸·받은 곳", inter_company: "사업자간 이체", cross_company: "다른 사업자 통장", depositor_name: "입금자", unallocated_amount: "남은 금액",
  counterparty_name: "거래처", write_date: "작성일", tax_type: "과세 구분", reconcile_status: "대사 상태", ignore_reason: "제외 이유", nts_send_date: "국세청 전송일", allocated_amount: "연결한 금액",
  direction: "입금·출금(in·out)", imported_at: "가져온 때", imported_tab: "가져온 탭", imported_count: "가져온 줄 수",
  bill_to: "미수 함께(대표 장부)", customer_a: "고객", customer_b: "가족", a_role: "관계", b_role: "상대 관계",
  lender: "은행", lender_office: "지점", office_phone: "지점 전화", loan_kind: "대출 종류", account_tail: "대출 계좌 끝 4자리", principal: "대출금액",
  first_maturity: "처음 만기", maturity_date: "만기", repayment_type: "상환 방식", rate_kind: "금리 종류", rate_reset_months: "금리 바뀌는 주기(개월)",
  interest_day: "이자 내는 날", interest_cycle_months: "이자 주기(개월)", pay_account_id: "이자 나가는 통장", collateral: "담보·보증", notify: "알림 받는 사람",
  interest_alert: "이자 알림", balance: "잔액", repaid_on: "다 갚은 날", loan_id: "대출", event_date: "날짜", base_rate: "기준 금리", spread: "가산 금리",
  applied_rate: "적용 금리", new_maturity: "새 만기",
  proof_type: "증빙", vat_deductible: "부가세 공제", no_deduct_reason: "공제 안 되는 까닭", guests: "누구와", vat: "부가세",
  scope: "업무", valid_from: "언제부터", origin: "거래 종류", item_class: "품목", zero_ok: "영세율로 팔 수 있음", basis: "근거", checked_on: "확인한 날", valid_until: "언제까지",
  period_key: "기간", diff: "차이", vat_prelim: "4월·10월 부가세", withholding: "원천세 내는 때", sincere_filing: "성실신고 확인 대상", rule_flags: "켜고 끈 것",
  title: "제목", due_on: "기한", state: "상태",
  price_basis: "매입가 부가세 기준", walkin: "현장 손님 장부", walkin_branch: "현장 손님 지점", onspot_paid: "그 자리에서 받은 돈", onspot_method: "받은 방법", refund_method: "돌려준 방법",
  billed_on: "청구한 날", billed_insurer_amount: "보험사에 청구", billed_customer_amount: "고객에게 청구(자기부담금)", no_ledger_reason: "장부에 안 올린 까닭", paid_elsewhere: "다른 곳에서 적은 입금",
  claim_amount: "청구금액", deductible: "자기부담금", estimate_amount: "견적금액", accident_date: "사고일", claim_number: "접수번호", claimed_at: "청구일", paid_at: "입금일",
};
/** 같은 칸 이름이 표마다 뜻이 다를 때 (통장 nickname = 통장 이름, 대출 nickname = 대출 이름) */
const TABLE_FIELD_LABEL: Record<string, Record<string, string>> = {
  loans: { nickname: "대출 이름", start_date: "대출일", company_id: "빌린 사업자" },
  loan_events: { kind: "기록 종류" },
  tax_tasks: { done_on: "신고·납부한 날" }, customer_farm_proofs: { kind: "본 서류" },
};
export const fieldLabel = (k: string, table?: string) => (table ? TABLE_FIELD_LABEL[table]?.[k] : undefined) ?? FIELD_LABEL[k] ?? k;

/** 기록에 보이지 않게 할 칸 (내부 번호·좌표 등) */
// 기표한 사람·때는 트리거가 기표 칸과 같이 적으므로 기록에서는 숨긴다 (바꾼 사람 = 기록의 사람)
const HIDDEN = new Set(["mj_posted_by", "mj_posted_at", "yds_posted_by", "yds_posted_at", "id", "user_id", "created_by", "lat", "lng", "latitude_in", "longitude_in", "latitude_out", "longitude_out", "sheet_raw", "source_key", "photo_paths", "receipt_path", "receipt_group",
  "account_number_hash", "tx_fingerprint", "raw_text", "dedupe_key", "sync_run_id", "line_no", "seq_no", "decided_by", "decided_by_name", "decided_at", "allocations",
  "raw_summary", "created_by_name", "nts_confirm_num", "flagged_purchase", "created_expense",
  "billed_insurer", "billed_customer", "billed_parts", "billed_at", "billed_by", "billed_by_name", "ledger_customer_id",
  "photo_path", "picked_by_name", "picked_at", "confirmed_by_name", "checked_by", "checked_by_name", "by_name", "updated_by_name", "updated_at", "proof_checked_by"]);

/** 바뀐 사실만 보여 주고 값은 보이지 않는 칸 */
const NO_VALUE = new Set(["salary", "overtime_hourly_rate"]);

export function formatValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "(빈칸)";
  if (typeof v === "boolean") return v ? "예" : "아니오";
  if (typeof v === "number") return v.toLocaleString("ko-KR");
  if (typeof v === "string") {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return new Date(v).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v)) return "(연결 변경)";
    return v.length > 60 ? `${v.slice(0, 60)}…` : v;
  }
  return JSON.stringify(v).slice(0, 60);
}

/** 사람이 읽는 변경 줄: 수정은 「칸: 전 → 후」, 등록·삭제는 이름 같은 대표 칸 몇 개 */
export function changeLines(e: Pick<AuditEntry, "action" | "changed"> & { table_name?: string }): string[] {
  const c = e.changed ?? {};
  if (e.action === "수정") {
    return Object.entries(c).filter(([k]) => !HIDDEN.has(k)).map(([k, v]) => {
      // 월급·시급은 0139 부터 값 없이 「바뀜」만 남는다. 그 전 기록에 남은 금액도 화면에는 보이지 않게 한다
      if (NO_VALUE.has(k)) return `${fieldLabel(k, e.table_name)}: 바뀜 (금액은 남기지 않아요)`;
      const [a, b] = Array.isArray(v) ? v : [undefined, v];
      return `${fieldLabel(k, e.table_name)}: ${formatValue(a)} → ${formatValue(b)}`;
    });
  }
  const pick = ["name", "customer_name", "part_code", "part_name", "model_name", "serial_number", "repair_content", "description", "amount", "total_cost", "quantity", "kind", "start_date", "a_role", "b_role", "counterparty_name", "write_date", "allocated_amount", "loan_kind", "event_date", "applied_rate", "maturity_date", "scope", "item_class", "title", "due_on", "period_key", "state"];
  return pick.filter((k) => c[k] !== undefined && c[k] !== null && c[k] !== "").slice(0, 4).map((k) => `${fieldLabel(k, e.table_name)}: ${formatValue(c[k])}`);
}

/** 한 자료(표+행)의 변경 기록 */
export function useRowHistory(table: string, rowId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["audit-row", table, rowId],
    enabled: enabled && !!rowId,
    staleTime: 15_000,
    queryFn: async () => {
      const { data, error } = await db.from("audit_log").select("*").eq("table_name", table).eq("row_id", rowId).order("at", { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      return (data ?? []) as AuditEntry[];
    },
  });
}

export type AuditFilter = { table?: string; userId?: string; from?: string; to?: string; action?: string };

/** 관리자 변경 기록 화면: 최근 것부터 */
export function useAuditFeed(f: AuditFilter, limit: number) {
  return useQuery({
    queryKey: ["audit-feed", f, limit],
    staleTime: 10_000,
    queryFn: async () => {
      let q = db.from("audit_log").select("*").order("at", { ascending: false }).limit(limit);
      if (f.table) q = q.eq("table_name", f.table);
      if (f.userId === "system") q = q.is("user_id", null);
      else if (f.userId) q = q.eq("user_id", f.userId);
      if (f.action) q = q.eq("action", f.action);
      if (f.from) q = q.gte("at", `${f.from}T00:00:00+09:00`);
      if (f.to) q = q.lte("at", `${f.to}T23:59:59+09:00`);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return (data ?? []) as AuditEntry[];
    },
  });
}
