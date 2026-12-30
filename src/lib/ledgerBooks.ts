/** 회계 장부 화면과 0164 함수가 주고받는 모양. SQL 과 화면이 이 파일을 약속으로 삼는다 */
import type { GlLine } from "./glAccounts";

/** 전표 줄 + 줄마다 적는 거래처·적요 (손으로 친 전표만) */
export type BookLine = GlLine & { p?: string | null; m?: string | null };
export type ManualStatus = "draft" | "waiting" | "approved" | "rejected";
export const MANUAL_STATUS: Record<ManualStatus, string> = { draft: "쓰는 중", waiting: "승인 기다림", approved: "승인됨", rejected: "돌려보냄" };
export type ManualVoucher = {
  id: string; rev: number; no: number; d: string; company_id: string; branch: string | null; memo: string | null; lines: BookLine[]; total: number; status: ManualStatus;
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
export type ManualSave = { id?: string; rev?: number; d: string; company_id: string; branch: string | null; memo: string | null; lines: BookLine[]; submit: boolean; approve?: boolean; client_key?: string };
/** 거절 까닭 (오류의 hint): 화면이 다시 읽거나 안내할 때 쓴다 */
export const BOOK_HINTS = { stale: "gl_stale", gone: "gl_gone", approved: "gl_approved", unbalanced: "gl_unbalanced", beforeStart: "gl_before_start", closed: "accounting_closed", accountUsed: "gl_account_used" } as const;
/** gl_book_history(p {what: manual | opening | account, ref?, limit?}) */
export type BookLog = { id: number; at: string; actor_name: string | null; what: "manual" | "opening" | "account"; ref: string; act: string; was: unknown; now: unknown };
