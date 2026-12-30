import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GL_KEY } from "@/components/books/booksData";
import { callRpc, isHint } from "@/lib/callRpc";
import { BOOK_HINTS, type ManualList, type ManualVoucher } from "@/lib/ledgerBooks";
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

/** 번호(id)로 전표 한 장 찾기: 다른 화면의 「원본 열기」(/books?tab=entry&v=<id>). 목록 함수에 id 조건이 없어 날짜 없이 모두 읽어 찾는다 */
export async function findManual(id: string): Promise<ManualVoucher | null> {
  const list = await callRpc<ManualList>("gl_manual_list", { p: { limit: 5000 } });
  return list.rows.find((v) => v.id === id) ?? null;
}
