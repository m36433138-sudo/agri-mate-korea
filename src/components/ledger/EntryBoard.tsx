import { useIsMobile } from "@/hooks/use-mobile";
import { MonthSheet } from "./entry/MonthSheet";
import { OneVoucher } from "./entry/OneVoucher";

/**
 * 일반전표입력. 넓은 화면은 한 달 표에 이어서 줄로 치고(MonthSheet), 휴대폰은 한 장씩 적는다(OneVoucher).
 * 두 방식 모두 같은 규칙(voucherEntry.ts · entrySheet.ts)과 같은 저장 함수(gl_manual_save)를 쓴다.
 */
export function EntryBoard() {
  return useIsMobile() ? <OneVoucher /> : <MonthSheet />;
}
