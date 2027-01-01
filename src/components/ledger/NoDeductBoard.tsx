import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Note, Retry } from "@/components/accounting/AccParts";
import { FORM_WARN, noDeductSheet, type NoDeductLine } from "@/lib/vatForm";
import type { BuyRow } from "@/lib/vatPrep";
import { BookBar, BookShell, BookTable, bookExcel, bookSheet, printBook, useBookPick, type BookCol } from "./frame";
import { DetailSheet, buyCols, buyKey } from "./vat/Detail";
import { FormHead, Go, NeedCompany, StateTag, VatKeyPick, useVatForm, useVatKey } from "./vat/parts";

/**
 * 공제 못 받는 매입세액 (공제받지 못할 매입세액 명세서): 받은 세금계산서 가운데 공제 안 되는 몫을 서식의 사유 ①~⑧로. 합계 ⑨는 신고서 (53)과 같다.
 * 지출에 적어 둔 까닭이 서식의 사유와 그대로 맞는 것만 그 칸에 넣고, 나머지는 「확인 필요」 줄로 따로 보인다. 공통매입세액 안분은 전산에 없다.
 */
export function NoDeductBoard() {
  const pick = useBookPick(), vk = useVatKey();
  const [params, setParams] = useSearchParams();
  const { company, detail, error, loading, fetching, again } = useVatForm(pick, vk);
  const open = params.get("why"), setOpen = (k: string | null) => setParams((p) => { const x = new URLSearchParams(p); if (k) x.set("why", k); else x.delete("why"); return x; }, { replace: true });
  const s = useMemo(() => (detail.data ? noDeductSheet(detail.data) : undefined), [detail.data]);
  const rows = s && [...s.lines, s.total];
  const cols: BookCol<NoDeductLine>[] = useMemo(() => [
    { key: "no", head: "번호", width: "4rem", align: "center", value: (r) => r.no, card: "sub" },
    { key: "label", head: "매입세액 불공제 사유", grow: true, value: (r) => r.label, cell: (r) => <span className="flex items-center gap-1.5"><span className="truncate" title={r.label}>{r.label}</span>{r.state === "ask" && <StateTag state="ask" />}</span> },
    { key: "n", head: "매수(건)", width: "5.5rem", align: "right", value: (r) => (r.n ? r.n.toLocaleString("ko-KR") : ""), card: "sub" },
    { key: "supply", head: "공급가액", num: true, width: "10rem", value: (r) => r.supply, card: "value" },
    { key: "vat", head: "매입세액", num: true, width: "9rem", value: (r) => r.vat, card: "main" },
  ], []);
  const line = rows?.find((x) => x.id === open);
  const cardCols = useMemo(() => buyCols(s?.cards ?? [], { state: true }).filter((c) => c.key !== "biz"), [s]);
  const top = { title: "공제받지 못할 매입세액 명세서 (예상)", company: pick.companyName, period: vk.text };
  const can = !!s && (s.total.n > 0 || s.cards.length > 0);
  const flat = (s?.lines ?? []).flatMap((l) => l.rows.map((b) => ({ ...b, category: `${l.no} ${l.label}`.trim() })));
  const flatCols: BookCol<BuyRow>[] = [{ key: "why", head: "사유", width: "12rem", value: (r) => r.category ?? "" }, ...buyCols(flat, { state: true }).filter((c) => c.key !== "src")];
  const excel = can ? () => bookExcel(`공제받지못할매입세액_${vk.key}`, [bookSheet("명세", { cols, rows: rows!, kind: (r) => r.kind }, top), bookSheet("거래", { cols: flatCols, rows: flat }, top), bookSheet("카드(명세서 밖)", { cols: cardCols, rows: s!.cards }, top)]) : undefined;
  const print = can ? () => void printBook({ ...top, cols, rows: rows!, kind: (r: NoDeductLine) => r.kind, notes: [FORM_WARN, "사유는 부가가치세법 시행규칙 별지 제22호서식(2026. 3. 20. 개정)의 것이에요.", "건수는 이어 둔 지출 줄의 수예요. 공통매입세액 안분 계산(3~5번 표)은 전산에 없어요."] }) : undefined;

  return (
    <BookShell bar={<BookBar pick={pick} period="none" branch={false} needCompany onExcel={excel} onPrint={print}><VatKeyPick vk={vk} /></BookBar>}
      notes={<FormHead><Note>받은 세금계산서를 지출과 이어 두고, 그 지출이 접대·승용차처럼 공제 안 되는 것이면 여기에 나와요. 고치는 곳은 세무·마감 「지출 공제」예요. <Go to="/accounting?tab=deduct">지출 공제</Go></Note></FormHead>}>
      {!company ? <NeedCompany /> : error ? <Retry busy={fetching} onRetry={again}>부가세 자료를 읽지 못했어요. {error.message}</Retry> : (
        <>
          <BookTable<NoDeductLine> label="공제받지 못할 매입세액 명세" cols={cols} rows={rows} rowKey={(r) => r.id} kind={(r) => r.kind} loading={loading} fetching={fetching} maxHeight="none" current={open}
            canOpen={(r) => r.n > 0} onOpen={(r) => setOpen(r.id)} empty="자료가 없어요." />
          <Note>서식의 「공통매입세액 안분 계산」「정산」「납부세액 재계산」 표는 과세와 면세 사업을 함께 할 때 쓰는데, 전산에 그 자료가 없어 만들지 않았어요. 해당하면 세무사가 따로 계산해요.</Note>
          {!!s?.cards.length && <>
            <h3 className="pt-1 text-sm font-bold">카드·현금영수증 가운데 공제 안 되는 것 <span className="ml-1 text-xs font-normal text-muted-foreground">이 명세서는 세금계산서만 적어요. 카드 지출은 수령명세서에서 빼기만 해요.</span></h3>
            <BookTable<BuyRow> label="카드·현금영수증 가운데 공제 안 되는 것" cols={cardCols} rows={s.cards} rowKey={buyKey} fetching={fetching} empty="" />
          </>}
          <DetailSheet open={!!line} onClose={() => setOpen(null)} title={line ? `${line.no} ${line.label}` : ""} sub={line?.note ?? "이 줄을 이룬 세금계산서와 지출이에요."}>
            <BookTable<BuyRow> label="공제 안 되는 세금계산서" cols={buyCols(line?.rows ?? [], { state: true }).filter((c) => c.key !== "src")} rows={line?.rows ?? []} rowKey={buyKey} maxHeight="none" empty="거래가 없어요." />
          </DetailSheet>
        </>
      )}
    </BookShell>
  );
}
