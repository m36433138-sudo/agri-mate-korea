import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** 로그아웃한 뒤 이 기기에 남길 까닭이 없는 것: 통장 이름, 붙여 넣은 단가 목록 */
const LEFTOVERS = ["purchases.lastBankAccount", "payment-slip.bank", "part-price-lookup-draft"];

function forget(qc: QueryClient) {
  qc.clear();
  try { sessionStorage.clear(); } catch { /* 저장소를 못 쓰는 창 */ }
  try { LEFTOVERS.forEach((k) => localStorage.removeItem(k)); } catch { /* 저장소를 못 쓰는 창 */ }
}

/**
 * 로그아웃하거나 다른 사람이 로그인하면 앞 사람이 본 자료를 화면 기억에서 지운다 (App 에서 한 번).
 * 같이 쓰는 PC 에서 창을 닫지 않고 바꿔 로그인해도 앞 사람의 급여·통장·대화가 잠깐이라도 보이지 않게.
 * 아직 못 보낸 재고 실사 기록은 지우지 않는다.
 */
export function forgetUserOnSignOut(qc: QueryClient): () => void {
  let uid: string | null = null;
  const { data } = supabase.auth.onAuthStateChange((_e, s) => {
    const next = s?.user?.id ?? null;
    // 새 로그인 정보가 창 저장소(자동 로그인 끔)에 막 적혔을 수 있어, 사람이 바뀐 때는 화면 기억만 지운다
    if (uid && !next) forget(qc);
    else if (uid && next !== uid) qc.clear();
    uid = next;
  });
  return () => data.subscription.unsubscribe();
}
