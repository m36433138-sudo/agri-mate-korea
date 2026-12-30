import { useState } from "react";
import { FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** 조회 줄이 따로 없는 구역(카드 안의 표)에 붙이는 「엑셀」「인쇄」 단추. 회계 장부의 조회 줄과 같은 모양 */
export function TableOut({ onExcel, onPrint, label }: { onExcel?: () => void | Promise<void>; onPrint?: () => void; /** 무엇의 엑셀·인쇄인지 (화면 낭독기) */ label: string }) {
  const [busy, setBusy] = useState(false);
  const btn = "h-10 gap-1.5 rounded-xl bg-card px-2.5 md:h-9 md:rounded-[8px] md:text-[13px]";
  return (
    <span className="flex shrink-0 items-center gap-1.5 print:hidden">
      {onExcel && <Button type="button" variant="outline" className={btn} disabled={busy} aria-label={`${label} 엑셀`} title="엑셀로 내려받기" onClick={() => { if (busy) return; setBusy(true); void Promise.resolve(onExcel()).finally(() => setBusy(false)); }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}<span className="max-md:sr-only">엑셀</span></Button>}
      {onPrint && <Button type="button" variant="outline" className={btn} aria-label={`${label} 인쇄`} title="인쇄" onClick={onPrint}><Printer className="h-4 w-4" /><span className="max-md:sr-only">인쇄</span></Button>}
    </span>
  );
}
