/** 회계 장부 화면과 0164 함수가 주고받는 모양. SQL 과 화면이 이 파일을 약속으로 삼는다 */
import type { GlLine } from "./glAccounts";

/** 전표 줄 + 줄마다 적는 거래처·적요 (손으로 친 전표만) */
export type BookLine = GlLine & { p?: string | null; m?: string | null; /** 거래처 코드 (gl_partners.code). 장부는 이름(p)으로 묶고 코드는 곁에 둘 뿐이다 */ pc?: number | null; /** 결차·결대(결산) 줄 */ t?: "c" };
export type ManualStatus = "draft" | "waiting" | "approved" | "rejected";
export const MANUAL_STATUS: Record<ManualStatus, string> = { draft: "쓰는 중", waiting: "승인 기다림", approved: "승인됨", rejected: "돌려보냄" };
export type ManualVoucher = {
  id: string; rev: number; no: number; d: string; company_id: string; branch: string | null; memo: string | null; lines: BookLine[]; total: number; status: ManualStatus;
  /** 0166: 전표 머리의 거래처(이름·코드)와 부가세 칸. 일반 전표는 모두 null (0166 전의 응답에는 없다) */
  partner?: string | null; pc?: number | null; vat?: ManualVat | null;
  reason: string | null; created_by: string | null; created_by_name: string | null; created_at: string; updated_at: string; decided_by_name: string | null; decided_at: string | null; closed: boolean; mine: boolean;
};
/** gl_manual_list(p {from?, to?, company?, branch?, status?, q?, limit?, offset?}). 날짜를 빼면 모든 날짜. waiting = 날짜와 상관없이 승인을 기다리는 전표 수 */
export type ManualList = { n: number; waiting: number; can_write: boolean; can_approve: boolean; rows: ManualVoucher[] };

/**
 * gl_balances(p {from, to, company?(uuid | "none"), branch?(이름 | "none" = 공통), by: account|partner|day|month, keys?}). open = 기간 전 잔액(차변 − 대변), 기초 잔액 포함.
 * by = day · month: 움직임 줄은 {k, t, open: 0, dr, cr}, 기간 전 잔액은 계정마다 따로 {k, t: null, open} 한 줄 (모두 더하면 맞는다).
 * 기초 잔액은 지점이 없어 지점을 고르면 빠지고 「공통」(none)에 든다. 기준일이 to 보다 뒤인 사업자는 줄이 없다 (openings 의 as_of 로 알린다).
 */
export type BalanceRow = { k: string; /** by=partner */ p?: string | null; /** by=day → YYYY-MM-DD, month → YYYY-MM */ t?: string | null; open: number; dr: number; cr: number };
export type Balances = {
  from: string; to: string; start_on: string;
  /** 사업자마다 쓴 기초 잔액. null = 아직 안 넣음 (잔액은 시작일부터 움직인 만큼뿐) */
  openings: { company_id: string; name: string; as_of: string | null }[];
  hidden: number; no_company: number; rows: BalanceRow[];
};
/** gl_book(p {from, to, keys?, company?, branch?, partner?("" = 거래처 없는 줄), q?, limit?(100, 2만까지), offset?}): 한 계정(열쇠 여럿)이나 거래처의 줄, 날짜 순. q 를 넣어도 bal 은 그대로고 dr·cr·n 만 걸린 줄로 센다 */
export type BookRow = { /** 전표 id (한 전표의 여러 줄이 올 수 있어 줄의 열쇠는 id + i) */ id: string; /** 전표 안에서 몇째 줄인지 (1부터) */ i: number; d: string; source: string; kind: string; partner: string | null; memo: string | null; k: string; dr: number; cr: number; /** 이 줄까지 잔액 (차변 − 대변) */ bal: number; origin_type: string | null; origin_id: string | null; others: string[] };
export type Book = { open: number; dr: number; cr: number; n: number; hidden: number; rows: BookRow[] };

export type OpeningLine = { k: string; p?: string | null; dr: number; cr: number };
/** gl_opening_get(p_company). rev 0 = 아직 없음. gl_opening_save(p {company_id, rev, as_of, lines}) 는 줄이 없으면 비운다 */
export type Opening = { company_id: string; rev: number; as_of: string | null; lines: OpeningLine[]; saved_by_name: string | null; saved_at: string | null; can_write: boolean; /** 장부 시작일: 기준일은 이 하루 전이거나 그 뒤 */ start_on: string; closed_through: string | null };
/** gl_manual_save(p) 에 더 보낼 수 있는 것: client_key = 새 전표를 두 번 눌러도 한 장만 (돌려받은 것에 replayed: true) */
export type ManualSave = { id?: string; rev?: number; d: string; company_id: string; branch: string | null; memo: string | null; lines: BookLine[]; submit: boolean; approve?: boolean; client_key?: string; partner?: string | null; pc?: number | null; vat?: ManualVat | null };
/** 거절 까닭 (오류의 hint): 화면이 다시 읽거나 안내할 때 쓴다 */
export const BOOK_HINTS = { stale: "gl_stale", gone: "gl_gone", approved: "gl_approved", unbalanced: "gl_unbalanced", beforeStart: "gl_before_start", closed: "accounting_closed", accountUsed: "gl_account_used",
  /** 0166 */ vat: "gl_vat", partnerCode: "gl_partner_code", partnerUsed: "gl_partner_used", openingHasPartner: "gl_opening_has_partner" } as const;
/** gl_book_history(p {what: manual | opening | account, ref?, limit?}) */
export type BookLog = { id: number; at: string; actor_name: string | null; what: "manual" | "opening" | "account" | "partner" | "popening"; ref: string; act: string; was: unknown; now: unknown };

// ───────── 0166: 더존 방식 보완 ─────────
/**
 * 손 전표의 부가세 칸 (매입매출전표입력). type = 과세유형 번호 (매출 11~24, 매입 51~64; 이름은 src/lib/vatTypes.ts).
 * 저장 규칙: total = supply + vat, 금액은 원 단위 정수(취소·반품은 셋 다 음수). 세액이 없는 유형(12 13 16 18 19 20 23 24 · 52 53 58 59 60 62)은 vat 0.
 * 승인을 올릴 때: 분개의 부가세 계정(매출 acc:255, 매입 acc:135) 금액이 vat 와 같아야 한다. 매입에서 no_deduct 가 있으면 분개에 135 가 없어야 한다 (HINT gl_vat).
 * 승인되면 gl_vouchers.vat 에 그대로 들어가고 저절로 만든 전표와 같은 열쇠 code(= type)가 더해진다.
 */
export type VatPay = "cash" | "credit" | "mix" | "card";
export type ManualVat = {
  type: string; item?: string | null; qty?: number | null; price?: number | null; supply: number; vat: number; total: number; pay: VatPay;
  /** 거래 상대의 사업자등록번호 (숫자 10자리, 주민등록번호는 거절) */ bizno?: string | null; /** 전자(세금)계산서 */ e?: boolean; /** 공제받지 못하는 까닭의 번호. 매입만 */ no_deduct?: string | null;
};
/** gl_vouchers.vat: 저절로 만든 전표는 {code, supply, vat, total} 뿐이고 손 전표는 ManualVat 가 다 들어 있다 */
export type VoucherVat = { code: string; supply: number; vat: number; total: number } & Partial<ManualVat>;

/** gl_manual_bulk(p {ids(200장까지), act, d?}): 한 거래로. move = 날짜를 d 로 옮김, copy = d(없으면 같은 날)에 「쓰는 중」으로 베낌(news = 새 전표 id), submit = 승인 올리기, approve = 승인(관리자), delete. 못 한 것은 까닭과 함께 skipped */
export type BulkAct = "move" | "copy" | "delete" | "submit" | "approve";
export type BulkResult = { done: number; skipped: { id: string; why: string }[]; news: string[] };

/**
 * gl_voucher(p {id?(gl_vouchers.id) | key? | manual?(gl_manual.id: 아직 승인 안 된 것도)}): 전표 한 장 → 아래 분개 칸.
 * 저절로 만든 전표는 manual = null (고치지 못하고 origin_type·origin_id 로 원본을 연다). 급여를 못 보는 사람에게 secret 전표는 lines 가 비고 hidden = true.
 */
export type VoucherOne = {
  id: string | null; key: string | null; kind: "auto" | "adjust" | "manual"; source: string; d: string; company_id: string | null; company: string | null; branch: string | null;
  partner: string | null; pc: number | null; bizno: string | null; memo: string | null; vat: VoucherVat | null; flags: string[]; lines: BookLine[]; total: number;
  origin_type: string | null; origin_id: string | null; frozen: boolean; closed: boolean; hidden: boolean;
  manual: (Pick<ManualVoucher, "id" | "rev" | "no" | "status" | "reason" | "mine" | "created_by_name" | "created_at" | "updated_at" | "decided_by_name" | "decided_at"> & { can_edit: boolean; can_delete: boolean; can_approve: boolean }) | null;
};

/** 거래처 코드. 번호대: 일반 101~97999, 금융기관 98000~99599, 카드 99600~99999 */
export type PartnerKind = "customer" | "vendor" | "bank" | "card" | "etc";
export const PARTNER_KIND: Record<PartnerKind, string> = { customer: "고객", vendor: "업체", bank: "금융기관", card: "카드", etc: "기타" };
export const PARTNER_RANGE = { general: [101, 97999], bank: [98000, 99599], card: [99600, 99999] } as const;
/** name = 장부에 적히는 이름. 통장·카드는 「은행 별칭 ****1234」처럼 가린 번호만 든다. ref = 고객·업체·통장·카드의 id (기타는 null) */
export type Partner = { code: number; kind: PartnerKind; ref: string | null; name: string; bizno: string | null; is_active: boolean; memo: string | null };
/** gl_partner_list(p {q?(이름·코드·사업자번호), kind?, range?: [from, to], active?: bool, limit?(200, 5000까지), offset?}). missing = 아직 코드가 없는 고객·업체·통장·카드 수 (gl_partner_sync 로 채움) */
export type PartnerList = { n: number; can_write: boolean; missing: number; rows: Partner[] };
/** gl_partner_sync(): 코드 없는 것에 차례로 번호. 되풀이해도 같은 결과 (added 0) */
export type PartnerSync = { added: number; customer: number; vendor: number; bank: number; card: number };
/** gl_partner_save(p): code 없이 = 기타 거래처 더하기(번호는 저절로, new_code 를 주면 그 번호). code + new_code = 코드 바꾸기. 고객·업체·통장·카드의 이름·사업자번호는 그 화면에서만 바뀐다 */
export type PartnerSave = { code?: number; new_code?: number; name?: string; bizno?: string | null; is_active?: boolean; memo?: string | null; remove?: boolean };

/**
 * gl_partner_card(p {code? | name?, company?, branch?}): 오른쪽 가이드 칸과 자동분개 추천.
 * balances = 이 거래처 이름으로 적힌 계정별 잔액(오늘까지, 차변 − 대변). recent = 최근 전표 8장. habits = 최근 400일 이 거래처 전표의 차·대 계정 조합과 횟수(많은 순, 10개까지).
 */
export type PartnerCard = {
  partner: Partner | null; name: string; bizno: string | null;
  balances: { k: string; bal: number }[];
  recent: { id: string; d: string; source: string; kind: string; memo: string | null; total: number; dr: string[]; cr: string[] }[];
  habits: { dr: string[]; cr: string[]; n: number; last: string; /** 그 조합의 가장 최근 전표 줄 (금액은 참고) */ lines: BookLine[] }[];
  hidden: number;
};

/**
 * 거래처별 초기이월. 규칙: 잔액의 주인은 사업자 기초 잔액(gl_openings)이고, 이것은 그 계정 금액을 거래처로 나눈 것뿐이다.
 * · 장부는 그 계정의 기초 줄을 거래처별 줄로 바꿔 보이고, 합이 모자라거나 넘는 만큼은 거래처 없는 줄로 남긴다. 그래서 계정 합계는 언제나 gl_openings 와 같다.
 * · gl_openings 의 그 계정 줄에 이미 거래처(p)가 적혀 있으면 여기에는 넣지 못한다 (HINT gl_opening_has_partner): 한쪽만 쓴다.
 * gl_partner_opening_get(p_company) / gl_partner_opening_save(p {company_id, rev, rows}). as_of 는 gl_openings 의 것 (없으면 null 이고 저장하지 못한다).
 */
export type PartnerOpeningRow = { k: string; partner: string; pc?: number | null; dr: number; cr: number };
export type PartnerOpenings = {
  company_id: string; rev: number; as_of: string | null; rows: PartnerOpeningRow[]; can_write: boolean; saved_by_name: string | null; saved_at: string | null;
  /** 계정마다: 사업자 기초 잔액(차변 − 대변)과 거래처 합. ok = 같다. in_opening = gl_openings 줄에 거래처가 이미 적힌 계정 */
  check: { k: string; opening: number; sum: number; ok: boolean; in_opening: boolean }[];
};

/**
 * fund_daily(p_on): 일일자금명세(경리일보). 통장 권한(view_bank)이 있어야 한다. 각 묶음은 그 화면 권한이 없으면 null (0 이 아니다).
 * accounts 의 bal 은 bank_account_balances(p_on) 과 같은 값, prev 는 전날. last_on = 그 통장의 마지막 거래일(오래됐으면 화면이 알린다).
 */
export type FundDaily = {
  on: string;
  accounts: { id: string; name: string; bank: string | null; masked: string | null; company_id: string | null; company: string | null; prev: number | null; in: number; out: number; bal: number | null; last_on: string | null; gaps: number }[];
  /** 현금 출납부, 쓰는 지점만 (기준 잔액을 넣었거나 줄이 있는 지점; 안 쓰면 줄이 없다) */ cash: { branch: string; prev: number; in: number; out: number; bal: number }[] | null;
  /** 남은 어음 (세무·마감 권한) */ bills: { id: string; branch: string; due_on: string | null; left: number; late: boolean }[] | null;
  /** 대출 잔액 */ loans: { id: string; name: string; company_id: string | null; bal: number; maturity: string | null }[] | null;
  /** 그날 들고 난 줄 (통장 + 현금). 급여 줄은 급여 권한이 없으면 빠지고 hidden_payroll 로 센다 */
  moves: { src: "bank" | "cash"; at: string | null; account: string; dir: "in" | "out"; amount: number; party: string | null; memo: string | null; sorted: boolean }[];
  hidden_payroll: number;
  /** 기준일부터 7일 나갈 돈과 들어올 돈 (fund_outlook 과 같은 줄). 기준일 것도 들고, 기한이 지났는데 안 끝난 것은 late = true 로 함께 온다 */ next7: FundFlow[];
  missing: string[];
};
/** 자금 줄. src: plan = 손으로 적은 계획, 나머지는 전산이 아는 것(약속·업체 결제일·어음·정산 현금·대출 이자·만기). 급여는 넣지 않는다 */
export type FundSrc = "plan" | "promise" | "vendor" | "bill" | "settle" | "loan_interest" | "loan_due";
export type FundFlow = { on: string; dir: "in" | "out"; amount: number; title: string; src: FundSrc; id: string | null; grp: string | null; company_id: string | null; done: boolean; /** 전산이 아는 줄을 여는 화면 주소 (손으로 적은 계획은 null) */ url: string | null; /** 기한이 오늘보다 앞인데 안 끝난 것 */ late: boolean };
/** fund_outlook(p_from, p_to): 날짜별 줄 (180일까지). bal = 오늘 통장 잔액 합, cash = 현금 출납부를 쓰는 지점의 합(쓰는 지점이 없으면 null), bal_on = 그 잔액의 기준일. missing = 권한이 없어 빠진 출처 */
export type FundOutlook = { from: string; to: string; today: string; bal: number | null; cash: number | null; rows: FundFlow[]; missing: string[] };
/** fund_plan_list(p {from?, to?, done?}) / fund_plan_save(p FundPlanSave) / fund_plan_delete(p {id, rev}). repeat monthly = 같은 날짜로 달마다 (until 까지, 비우면 1년) */
export type FundPlan = { id: string; rev: number; on: string; dir: "in" | "out"; amount: number; title: string; grp: string | null; company_id: string | null; repeat: "none" | "monthly"; until: string | null; done: boolean; memo: string | null; created_by_name: string | null; updated_at: string };
export type FundPlanSave = Partial<Pick<FundPlan, "id" | "rev">> & Pick<FundPlan, "on" | "dir" | "amount" | "title"> & Partial<Pick<FundPlan, "grp" | "company_id" | "repeat" | "until" | "done" | "memo">>;
export type FundPlans = { can_write: boolean; rows: FundPlan[] };

/**
 * gl_trades(p {from, to, company?, branch?, side: sale | buy | all, type?(code), q?, limit?(500, 2만까지), offset?}): 부가세 칸이 있는 전표 (매입매출장·신고서).
 * code = 전표에 적힌 유형(손 전표는 고른 번호, 저절로 만든 전표는 짐작). 진짜 유형 번호는 화면이 proof 를 보고 정한다 (src/lib/vatTypes.ts).
 * proof: invoice = 홈택스 세금계산서와 이어졌는지(null = 알 수 없음), card·cash_receipt = 증빙, deduct = 매입세액 공제(null = 아직 안 정함), proof_type = 지출에 적힌 증빙 글.
 * sums 는 찾는 말까지 건 모든 줄의 합 (쪽과 상관없음).
 */
export type TradeRow = {
  id: string; d: string; kind: "auto" | "adjust" | "manual"; source: string; side: "sale" | "buy"; code: string; partner: string | null; bizno: string | null; memo: string | null;
  item: string | null; qty: number | null; price: number | null; supply: number; vat: number; total: number; company_id: string | null; branch: string | null; origin_type: string | null; origin_id: string | null;
  pay: VatPay | null; e: boolean | null; no_deduct: string | null;
  proof: { invoice: boolean | null; card: boolean; cash_receipt: boolean; deduct: boolean | null; proof_type: string | null };
};
export type Trades = { n: number; sums: { supply: number; vat: number; total: number }; hidden: number; no_company: number; rows: TradeRow[] };
