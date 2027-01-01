import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Note, Retry } from "@/components/accounting/AccParts";
import { FORM_WARN, cardSheet, type CardLine, type CardParty } from "@/lib/vatForm";
import type { BuyRow } from "@/lib/vatPrep";
import { BookBar, BookShell, BookTable, bookExcel, bookSheet, printBook, printSection, useBookPick, type BookCol } from "./frame";
import { DetailSheet, buyCols, buyKey } from "./vat/Detail";
import { FormHead, Go, NeedCompany, StateTag, STATE_TEXT, VatKeyPick, useVatForm, useVatKey } from "./vat/parts";

const n = (v: number | null, s: CardLine["state"]) => (v === null ? STATE_TEXT[s] : v.toLocaleString("ko-KR"));
const amount = (v: number | null, s: CardLine["state"]) => (v === null ? STATE_TEXT[s] : v);
const money = (v: number | null, s: CardLine["state"]) => (v === null ? <StateTag state={s} /> : <span className="tabular-nums">{v.toLocaleString("ko-KR")}</span>);

/**
 * 카드·현금영수증 명세 (신용카드매출전표등 수령명세서): 카드나 현금영수증으로 사서 매입세액을 공제받는 것. 합계는 신고서 (44)와 같다.
 * 공제 안 되는 것(접대·승용차)과 아직 안 정한 것은 명세서에 적지 않으므로 아래에 따로 보인다.
 */
export function CardSumBoard() {
  const pick = useBookPick(), vk = useVatKey();
  const [params, setParams] = useSearchParams();
  const { company, ready, detail, error, loading, fetching, again } = useVatForm(pick, vk);
  const open = params.get("party"), setOpen = (k: string | null) => setParams((p) => { const x = new URLSearchParams(p); if (k) x.set("party", k); else x.delete("party"); return x; }, { replace: true });
  const s = useMemo(() => (detail.data ? cardSheet(detail.data) : undefined), [detail.data]);
  const lineCols: BookCol<CardLine>[] = [
    { key: "no", head: "번호", width: "4.5rem", align: "center", value: (r) => r.no, card: "sub" },
    { key: "label", head: "구분", grow: true, value: (r) => r.label, cell: (r) => <span className="flex items-center gap-1.5"><span className="truncate">{r.label}</span>{r.state === "rough" && <StateTag state="rough" />}</span> },
    { key: "n", head: "거래건수", width: "6.5rem", align: "right", value: (r) => n(r.n, r.state), cell: (r) => (r.n === null ? <StateTag state={r.state} /> : r.n.toLocaleString("ko-KR")), card: "sub" },
    { key: "supply", head: "공급가액", num: true, width: "10rem", value: (r) => amount(r.supply, r.state), cell: (r) => money(r.supply, r.state), card: "value" },
    { key: "vat", head: "세액", num: true, width: "9rem", value: (r) => amount(r.vat, r.state), cell: (r) => money(r.vat, r.state), card: "main" },
  ];
  const partyCols: BookCol<CardParty>[] = useMemo(() => [
    { key: "src", head: "증빙", width: "6rem", value: (r) => r.src, card: "sub" }, { key: "party", head: "가맹점(공급자)", grow: true, value: (r) => r.party },
    { key: "n", head: "거래건수", width: "6rem", align: "right", value: (r) => r.n.toLocaleString("ko-KR"), card: "sub" },
    { key: "supply", head: "공급가액", num: true, width: "10rem", value: (r) => r.supply, foot: s ? s.lines[0].supply : null, card: "value" }, { key: "vat", head: "세액", num: true, width: "9rem", value: (r) => r.vat, foot: s ? s.lines[0].vat : null, card: "main" },
  ], [s]);
  const party = s?.parties.find((p) => p.key === open), mine = useMemo(() => (party && s ? s.rows.filter((b) => b.src === party.src && ((b.party ?? "").trim() || "가맹점 모름") === party.party) : []), [party, s]);
  const leftCols = useMemo(() => buyCols(s?.left ?? [], { state: true }).filter((c) => c.key !== "biz"), [s]);
  const r = ready.data, top = { title: "신용카드매출전표등 수령명세서 (예상)", company: pick.companyName, period: vk.text };
  const can = !!s && s.rows.length + s.left.length > 0;
  const allCols = buyCols(s?.rows ?? []).filter((c) => c.key !== "biz");
  const excel = can ? () => bookExcel(`카드현금영수증명세_${vk.key}`, [bookSheet("합계", { cols: lineCols, rows: s!.lines }, top), bookSheet("가맹점별", { cols: partyCols, rows: s!.parties }, top), bookSheet("거래", { cols: allCols, rows: s!.rows }, top), bookSheet("적지 않은 것", { cols: leftCols, rows: s!.left }, top)]) : undefined;
  const print = can ? () => void printBook({ ...top, cols: lineCols, rows: s!.lines, kind: (x: CardLine) => x.kind, notes: [FORM_WARN, "공제되는 카드·현금영수증만 적었어요. 사업용 신용카드로 등록했는지에 따라 ⑦과 ⑧로 나눠야 해요."] }, [printSection({ heading: "가맹점별", cols: partyCols, rows: s!.parties })]) : undefined;

  return (
    <BookShell bar={<BookBar pick={pick} period="none" branch={false} needCompany onExcel={excel} onPrint={print}><VatKeyPick vk={vk} /></BookBar>}
      notes={<FormHead><Note>카드나 현금영수증으로 <b>판</b> 것(신용카드매출전표 발행집계표)은 전산이 결제 수단을 나누지 못해 만들지 않았어요. 카드사 매출 자료를 세무사에게 따로 주세요.</Note></FormHead>}>
      {!company ? <NeedCompany /> : error ? <Retry busy={fetching} onRetry={again}>부가세 자료를 읽지 못했어요. {error.message}</Retry> : (
        <>
          {!!r?.buys.card_no_vat && <Note>부가세가 안 적힌 카드·현금영수증 지출이 {r.buys.card_no_vat.toLocaleString("ko-KR")}건 있어요. 영수증에 부가세가 있으면 적어야 공제돼요. <Go to="/accounting?tab=deduct">지출 공제</Go></Note>}
          <BookTable<CardLine> label="신용카드 등 매입명세 합계" cols={lineCols} rows={s?.lines} rowKey={(x) => x.id} kind={(x) => x.kind} indent={(x) => (x.id === "7+8" ? 1 : 0)} loading={loading} fetching={fetching} maxHeight="none" empty="자료가 없어요." />
          <h3 className="pt-1 text-sm font-bold">가맹점별 <span className="ml-1 text-xs font-normal text-muted-foreground">누르면 거래가 한 줄씩 보여요.</span></h3>
          <BookTable<CardParty> label="가맹점별" cols={partyCols} rows={s?.parties} rowKey={(x) => x.key} loading={loading} fetching={fetching} current={open} onOpen={(x) => setOpen(x.key)} empty="이 기간에 공제되는 카드·현금영수증 지출이 없어요." />
          {!!s?.left.length && <>
            <h3 className="pt-1 text-sm font-bold">명세서에 적지 않은 것 <span className="ml-1 text-xs font-normal text-muted-foreground">공제 안 되는 것과 아직 안 정한 것이에요. 틀렸으면 고쳐 주세요. <Go to="/accounting?tab=deduct">지출 공제</Go></span></h3>
            <BookTable<BuyRow> label="명세서에 적지 않은 것" cols={leftCols} rows={s.left} rowKey={buyKey} fetching={fetching} empty="" />
          </>}
          <DetailSheet open={!!party} onClose={() => setOpen(null)} title={party?.party} sub={party ? `${party.src} ${party.n}건` : ""}>
            <BookTable<BuyRow> label="카드·현금영수증 거래" cols={buyCols(mine).filter((c) => !["biz", "party", "src"].includes(c.key))} rows={mine} rowKey={buyKey} maxHeight="none" empty="거래가 없어요." />
          </DetailSheet>
        </>
      )}
    </BookShell>
  );
}
