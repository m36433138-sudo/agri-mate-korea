import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GL_KEY } from "@/components/books/booksData";
import { callRpc, isHint } from "@/lib/callRpc";
import { BOOK_HINTS, type BulkAct, type BulkResult, type ManualList, type ManualVoucher, type PartnerCard } from "@/lib/ledgerBooks";
import { isClosedError } from "@/lib/monthClose";
import { isOffline } from "@/lib/saveKey";
import { readTemplates, TEMPLATE_KEY, type Template } from "@/lib/voucherEntry";

/** 승인 탭에 띄울 것: 기간 없이 기다리는 전표 모두 */
export const WAITING_ARGS = { from: "2000-01-01", to: "2999-12-31", status: "waiting" as const, limit: 200 };

function useGlWrite<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => void qc.invalidateQueries({ queryKey: GL_KEY }) });
}
/** 여러 장을 차례로 승인. 한 장이 거절돼도 나머지는 이어서 하고, 못 한 것과 까닭을 돌려준다 */
export function useApproveMany() {
  return useGlWrite(async (list: { id: string; rev: number; no: number }[]) => {
    const failed: { no: number; why: string }[] = [];
    let done = 0;
    for (const v of list) {
      try { await callRpc<ManualVoucher>("gl_manual_decide", { p: { id: v.id, rev: v.rev, act: "approve", reason: null } }); done++; }
      catch (e) { failed.push({ no: v.no, why: errorText(e) }); if (isOffline(e)) break; }
    }
    return { done, failed };
  });
}

/** 다른 사람이 먼저 고친 전표 (rev 가 다름) */
export const isStale = (e: unknown) => isHint(e, BOOK_HINTS.stale) || isHint(e, BOOK_HINTS.gone) || isHint(e, BOOK_HINTS.approved);
export const isClosed = (e: unknown) => isHint(e, BOOK_HINTS.closed) || isClosedError(e instanceof Error ? e.message : "");
export function errorText(e: unknown): string {
  if (isOffline(e)) return "인터넷이 끊겨서 저장됐는지 알 수 없어요. 그대로 다시 눌러 주세요. 새 전표는 두 번 눌러도 한 장만 들어가요.";
  return e instanceof Error ? e.message : String(e);
}

/** 자주 쓰는 전표 틀: 이 기기에만 */
export const loadTemplates = (): Template[] => { try { return readTemplates(localStorage.getItem(TEMPLATE_KEY)); } catch { return []; } };
export const storeTemplates = (list: Template[]) => { try { localStorage.setItem(TEMPLATE_KEY, JSON.stringify(list)); return true; } catch { return false; } };

/** 승인 탭에서 「전표 입력에서 열기」: 그 전표를 한 번 건넨다 (주소에 금액이 남지 않게 기억에만) */
let handed: ManualVoucher | null = null;
export const handEdit = (v: ManualVoucher) => { handed = v; };
export const takeEdit = (): ManualVoucher | null => { const v = handed; handed = null; return v; };

/** 지난번에 전표를 적은 사업자·지점 (이 기기). 새 전표의 처음 값으로 쓴다 */
const LAST = "books.entry.last";
export const lastPlace = (): { company?: string; branch?: string } => { try { return JSON.parse(localStorage.getItem(LAST) ?? "{}") ?? {}; } catch { return {}; } };
export const keepPlace = (company: string, branch: string) => { try { localStorage.setItem(LAST, JSON.stringify({ company, branch })); } catch { /* 저장이 막혀도 그대로 */ } };

/** 번호(id)로 전표 한 장 찾기: 다른 화면의 「원본 열기」(/books?tab=entry&v=<id>) */
export async function findManual(id: string): Promise<ManualVoucher | null> {
  const list = await callRpc<ManualList>("gl_manual_list", { p: { id } });
  return list.rows.find((v) => v.id === id) ?? null;
}

/** 함수가 아직 없는 DB (0166 을 넣기 전): 하나짜리 함수로 돌아간다 */
const missing = (e: unknown) => e instanceof Error && (/PGRST202|42883/.test((e as { code?: string }).code ?? "") || /could not find the function|does not exist/i.test(e.message));
/**
 * 고른 전표 여러 장을 한꺼번에: 옮기기·베끼기·지우기·승인 올리기·승인 (gl_manual_bulk, 한 거래). 못 한 것은 까닭과 함께 돌려받는다.
 * 0166 이 없는 DB 에서는 한 장씩 한다 (옮기기·베끼기·지우기·올리기만).
 */
export async function bulkManual(act: BulkAct, list: ManualVoucher[], d?: string): Promise<BulkResult> {
  try { return await callRpc<BulkResult>("gl_manual_bulk", { p: { ids: list.map((v) => v.id), act, ...(d ? { d } : {}) } }); }
  catch (e) { if (!missing(e)) throw e; }
  const out: BulkResult = { done: 0, skipped: [], news: [] };
  for (const v of list) {
    try {
      const base = { d: v.d, company_id: v.company_id, branch: v.branch, memo: v.memo, lines: v.lines };
      if (act === "delete") await callRpc("gl_manual_delete", { p: { id: v.id, rev: v.rev } });
      else if (act === "copy") out.news.push((await callRpc<ManualVoucher>("gl_manual_save", { p: { ...base, d: d ?? v.d, submit: false } })).id);
      else if (act === "move") await callRpc("gl_manual_save", { p: { ...base, id: v.id, rev: v.rev, d: d ?? v.d, submit: v.status === "waiting" } });
      else if (act === "submit") await callRpc("gl_manual_save", { p: { ...base, id: v.id, rev: v.rev, submit: true } });
      else await callRpc("gl_manual_decide", { p: { id: v.id, rev: v.rev, act: "approve", reason: null } });
      out.done++;
    } catch (e) { out.skipped.push({ id: v.id, why: errorText(e) }); if (isOffline(e)) break; }
  }
  return out;
}
/** 거래처의 지난 분개·잔액 (자동분개 추천, 가이드 칸). 함수가 없거나 거절되면 null */
export const partnerCard = (name: string, company?: string) => callRpc<PartnerCard>("gl_partner_card", { p: { name, ...(company ? { company } : {}) } }).catch(() => null);
/** 저절로 저장할 때의 방식 (이 기기) */
const AUTO = "books.entry.auto";
export const loadAuto = (): "draft" | "submit" | "approve" => { try { const v = localStorage.getItem(AUTO); return v === "draft" || v === "approve" ? v : "submit"; } catch { return "submit"; } };
export const keepAuto = (v: string) => { try { localStorage.setItem(AUTO, v); } catch { /* 저장이 막혀도 그대로 */ } };
const SHOW_AUTO = "books.entry.showAuto";
export const loadShowAuto = () => { try { return localStorage.getItem(SHOW_AUTO) === "1"; } catch { return false; } };
export const keepShowAuto = (on: boolean) => { try { localStorage.setItem(SHOW_AUTO, on ? "1" : "0"); } catch { /* 그대로 */ } };
