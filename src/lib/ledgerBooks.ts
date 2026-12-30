/** 회계 장부 화면과 0164 함수가 주고받는 모양. SQL 과 화면이 이 파일을 약속으로 삼는다 */
import type { GlLine } from "./glAccounts";

/** 전표 줄 + 줄마다 적는 거래처·적요 (손으로 친 전표만) */
export type BookLine = GlLine & { p?: string | null; m?: string | null };
export type ManualStatus = "draft" | "waiting" | "approved" | "rejected";
export const MANUAL_STATUS: Record<ManualStatus, string> = { draft: "쓰는 중", waiting: "승인 기다림", approved: "승인됨", rejected: "돌려보냄" };
export type ManualVoucher = {
  id: string; rev: number; no: number; d: string; company_id: string; branch: string | null; memo: string | null; lines: BookLine[]; total: number; status: ManualStatus;
  reason: string | null; created_by: string | null; created_by_name: string | null; created_at: string; decided_by_name: string | null; decided_at: string | null; closed: boolean; mine: boolean;
};
/** gl_manual_list(p {from, to, company?, branch?, status?, q?, limit?, offset?}) */
export type ManualList = { n: number; waiting: number; can_write: boolean; can_approve: boolean; rows: ManualVoucher[] };

/** gl_balances(p {from, to, company?, branch?, by: account|partner|day|month, keys?}). open = 기간 전 잔액(차변 − 대변), 기초 잔액 포함 */
export type BalanceRow = { k: string; /** by=partner */ p?: string | null; /** by=day → YYYY-MM-DD, month → YYYY-MM */ t?: string | null; open: number; dr: number; cr: number };
export type Balances = {
  from: string; to: string; start_on: string;
  /** 사업자마다 쓴 기초 잔액. null = 아직 안 넣음 (잔액은 시작일부터 움직인 만큼뿐) */
  openings: { company_id: string; name: string; as_of: string | null }[];
  hidden: number; no_company: number; rows: BalanceRow[];
};
/** gl_book(p {from, to, keys, company?, branch?, partner?, q?, limit?, offset?}): 한 계정(열쇠 여럿)이나 거래처의 줄 */
export type BookRow = { id: string; d: string; source: string; kind: string; partner: string | null; memo: string | null; k: string; dr: number; cr: number; /** 이 줄까지 잔액 (차변 − 대변) */ bal: number; origin_type: string | null; origin_id: string | null; others: string[] };
export type Book = { open: number; dr: number; cr: number; n: number; hidden: number; rows: BookRow[] };

export type OpeningLine = { k: string; p?: string | null; dr: number; cr: number };
/** gl_opening_get(p_company) */
export type Opening = { company_id: string; rev: number; as_of: string | null; lines: OpeningLine[]; saved_by_name: string | null; saved_at: string | null; can_write: boolean };
