import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { Note, Retry, Warn } from "@/components/accounting/AccParts";
import { Segmented } from "@/components/page/PageParts";
import { FORM_WARN, sumMatches, taxSum, type InvRow, type SumLine, type SumParty } from "@/lib/vatForm";
import { BookBar, BookShell, BookTable, bookExcel, bookSheet, money, printBook, printSection, useBookPick, type BookCol } from "./frame";
import { DetailSheet } from "./vat/Detail";
import { FormHead, Go, NeedCompany, VatKeyPick, bizNo, companyOf, useInvoices, useVatKey } from "./vat/parts";
import { useVatReady } from "@/components/vat/vatData";

type Top = { id: string; group: string; label: string; line: SumLine; kind?: "sub" | "total" };
const SIDES = [{ value: "sales", label: "매출" }, { value: "purchase", label: "매입" }] as const;
const DOCS = [{ value: "tax", label: "세금계산서" }, { value: "free", label: "계산서" }] as const;

/**
 * 세금계산서합계표: 홈택스에서 올린 계산서를 거래처마다 매수·공급가액·세액으로. 위는 서식의 총합계(전자 / 전자 외, 사업자등록번호 / 주민등록번호 발급분),
 * 아래는 거래처별 명세. 합이 신고서의 (1)·(5)·(10)과 같은지 보인다. 주민등록번호는 어디에도 싣지 않는다.
 */
export function TaxSumBoard() {
  const pick = useBookPick(), vk = useVatKey(), company = companyOf(pick);
  const [params, setParams] = useSearchParams();
  const side = params.get("side") === "purchase" ? "purchase" : "sales", doc = params.get("doc") === "free" ? "free" : "tax", open = params.get("party");
  const patch = (o: Record<string, string | null>) => setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(o)) if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const inv = useInvoices(company, vk.from, vk.to), ready = useVatReady(company, vk.key);
  const t = useMemo(() => (inv.data ? taxSum(inv.data, side, doc) : undefined), [inv.data, side, doc]);
  const who = side === "sales" ? "매출처" : "매입처", did = side === "sales" ? "발급분" : "발급받은 분", paper = doc === "tax" ? "세금계산서" : "계산서";
  const tops: Top[] | undefined = t && [
    { id: "total", group: "", label: "합계", line: t.total, kind: "total" },
    { id: "e-biz", group: "전자", label: `사업자등록번호 ${did}`, line: t.e.biz }, { id: "e-res", group: "전자", label: `주민등록번호 ${did}`, line: t.e.resident }, { id: "e-sum", group: "전자", label: "소계", line: t.e.sum, kind: "sub" },
    { id: "p-biz", group: "전자 외", label: `사업자등록번호 ${did}`, line: t.paper.biz }, { id: "p-res", group: "전자 외", label: `주민등록번호 ${did}`, line: t.paper.resident }, { id: "p-sum", group: "전자 외", label: "소계", line: t.paper.sum, kind: "sub" },
  ];
  const topCols: BookCol<Top>[] = [
    { key: "group", head: "구분", width: "5rem", value: (r) => r.group, card: "sub" }, { key: "label", head: "", grow: true, value: (r) => r.label },
    { key: "parties", head: `${who}수`, width: "5.5rem", align: "right", value: (r) => `${r.line.parties.toLocaleString("ko-KR")}곳`, card: "sub" }, { key: "n", head: "매수", width: "5.5rem", align: "right", value: (r) => `${r.line.n.toLocaleString("ko-KR")}장`, card: "sub" },
    { key: "supply", head: "공급가액", num: true, width: "10rem", value: (r) => r.line.supply, card: "value" }, { key: "vat", head: "세액", num: true, width: "9rem", value: (r) => r.line.vat, card: "main" },
  ];
  const partyCols: BookCol<SumParty>[] = useMemo(() => [
    { key: "biz", head: "사업자등록번호", width: "8.5rem", value: (r) => (r.resident ? "주민등록번호 발급" : bizNo(r.biz_no)), card: "sub" },
    { key: "name", head: "상호(법인명)", grow: true, value: (r) => r.name },
    { key: "e", head: "구분", width: "5rem", align: "center", value: (r) => (r.e ? "전자" : "전자 외"), card: "sub" },
    { key: "n", head: "매수", width: "4.5rem", align: "right", value: (r) => r.n.toLocaleString("ko-KR"), foot: t ? t.total.n.toLocaleString("ko-KR") : null, card: "sub" },
    { key: "supply", head: "공급가액", num: true, width: "10rem", value: (r) => r.supply, foot: t?.total.supply ?? null, card: "value" },
    { key: "vat", head: "세액", num: true, width: "9rem", value: (r) => r.vat, foot: t?.total.vat ?? null, card: "main" },
  ], [t]);
  const party = t?.parties.find((p) => p.key === open), mine = useMemo(() => { const ids = new Set(party?.ids); return (inv.data ?? []).filter((x) => ids.has(x.id)); }, [party, inv.data]);
  const invCols: BookCol<InvRow>[] = [
    { key: "d", head: "작성일", width: "6.5rem", value: (r) => r.write_date }, { key: "tax", head: "과세", width: "4.5rem", value: (r) => (r.tax_type === "영세" ? "영세율" : r.tax_type), card: "sub" },
    { key: "e", head: "전자", width: "4.5rem", align: "center", value: (r) => (r.nts_confirm_num ? "전자" : "전자 외"), card: "sub" },
    { key: "supply", head: "공급가액", num: true, grow: true, value: (r) => r.supply_amount, foot: party?.supply ?? null, card: "value" }, { key: "vat", head: "세액", num: true, width: "8rem", value: (r) => r.vat_amount, foot: party?.vat ?? null, card: "main" },
  ];
  const match = t && ready.data && doc === "tax" ? sumMatches(t, ready.data, side) : [];
  const title = `${who}별 ${paper}합계표`, top = { title: `${title} (예상)`, company: pick.companyName, period: vk.text };
  const can = !!t?.parties.length, notes = [FORM_WARN, "홈택스에서 받은 목록을 올린 계산서만 들어 있어요."];
  const excel = can ? () => bookExcel(`${title}_${vk.key}`, [bookSheet("총합계", { cols: topCols, rows: tops! }, top), bookSheet(`${who}별`, { cols: partyCols, rows: t!.parties }, top)]) : undefined;
  const print = can ? () => void printBook({ ...top, cols: topCols, rows: tops!, kind: (r: Top) => r.kind, notes }, [printSection({ heading: `${who}별 명세`, cols: partyCols, rows: t!.parties })]) : undefined;
  const only = ready.data?.buys.only_book;

  return (
    <BookShell bar={<BookBar pick={pick} period="none" branch={false} needCompany onExcel={excel} onPrint={print}>
        <VatKeyPick vk={vk} />
        <div className="flex min-w-0 flex-wrap gap-2 max-md:basis-full">
          <Segmented label="매출·매입" value={side} onChange={(v) => patch({ side: v === "sales" ? null : v, party: null })} options={[...SIDES]} className="h-11 md:h-9" />
          <Segmented label="서류" value={doc} onChange={(v) => patch({ doc: v === "tax" ? null : v, party: null })} options={[...DOCS]} className="h-11 md:h-9" />
        </div>
      </BookBar>}
      notes={<FormHead />}>
      {!company ? <NeedCompany /> : inv.error ? <Retry busy={inv.isFetching} onRetry={() => void inv.refetch()}>계산서를 읽지 못했어요. {(inv.error as Error).message}</Retry> : (
        <>
          {match.map((m) => m.ok
            ? <p key={m.label} className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5 shrink-0" />{m.label}: {money(m.sheet, "0")}원으로 같아요.</p>
            : <Warn key={m.label}>{m.label}: 합계표 {money(m.sheet, "0")}원, 신고서 {money(m.form, "0")}원으로 달라요. 방금 계산서를 올렸다면 잠시 뒤 다시 열어 보세요.</Warn>)}
          {t && !t.total.n && <Note>이 기간에 올린 {side === "sales" ? "매출" : "매입"} {paper}가 없어요. 홈택스에서 받은 목록을 올리면 채워져요. <Go to="/accounting?tab=invoice">계산서 올리기</Go></Note>}
          {side === "purchase" && doc === "tax" && !!only?.n && <Note>홈택스 계산서를 못 찾은 매입이 {only.n.toLocaleString("ko-KR")}건(부가세 {money(only.vat, "0")}원) 있어요. 종이로 받은 계산서라면 「전자 외」로 신고해야 하는데, 전산은 종이 계산서인지 알 수 없어 합계표에 넣지 않았어요. <Go to="/accounting?tab=invoice">보러 가기</Go></Note>}
          <BookTable<Top> label={`${title} 총합계`} cols={topCols} rows={tops} rowKey={(r) => r.id} kind={(r) => r.kind} loading={inv.isLoading} fetching={inv.isFetching} maxHeight="none" empty="계산서가 없어요." />
          <h3 className="pt-1 text-sm font-bold">{who}별 명세 <span className="ml-1 text-xs font-normal text-muted-foreground">같은 사업자등록번호는 한 줄로 합쳤어요. 누르면 계산서가 한 장씩 보여요.</span></h3>
          <BookTable<SumParty> label={`${who}별 명세`} cols={partyCols} rows={t?.parties} rowKey={(r) => r.key} loading={inv.isLoading} fetching={inv.isFetching} current={open} onOpen={(r) => patch({ party: r.key })}
            empty={`이 기간에 올린 ${side === "sales" ? "매출" : "매입"} ${paper}가 없어요.`} />
          <DetailSheet open={!!party} onClose={() => patch({ party: null })} title={party?.name} sub={party ? `${party.resident ? "주민등록번호 발급분" : bizNo(party.biz_no)} · ${party.e ? "전자" : "전자 외"} ${party.n}장` : ""}>
            <BookTable<InvRow> label="계산서" cols={invCols} rows={mine} rowKey={(r) => r.id} maxHeight="none" empty="계산서가 없어요." />
            <Note>계산서를 매입·지출과 잇거나 고객을 맞추는 일은 세무·마감 「세금계산서」에서 해요. <Go to="/accounting?tab=invoice">세금계산서</Go></Note>
          </DetailSheet>
        </>
      )}
    </BookShell>
  );
}
