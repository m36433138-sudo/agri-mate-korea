import { useDeferredValue, useMemo, useState } from "react";
import { Retry } from "@/components/accounting/AccParts";
import { FilterPick } from "@/components/page/PageParts";
import { crossCheck, filterJournal, journalRows, journalTotal, SLIP_LABEL, type JRow, type SlipPick, type TypePick } from "@/lib/journalViews";
import { BookBar, BookShell, BookTable, GuidePanel, SplitLines, bookExcel, bookSheet, printBook, useBalances, useBookPick, useChart, useFreshGl, type BookCol } from "./frame";
import { CrossProof, crossText, JournalNotes, SlipWord, useJournal, usePartnerCodes, ymd } from "./books/journalParts";
import { GUIDE } from "./books/guides";
import { useDrill, VoucherPop } from "./books/parts";

const TYPES: { value: TypePick | "all"; label: string }[] = [{ value: "all", label: "0.전체" }, { value: "general", label: "1.일반" }, { value: "trade", label: "2.매출매입" }, { value: "sale", label: "3.매출" }, { value: "buy", label: "4.매입" }];
const SLIPS: { value: SlipPick | "all"; label: string }[] = [{ value: "all", label: "0.전체" }, { value: "out", label: "1.출금" }, { value: "in", label: "2.입금" }, { value: "transfer", label: "3.대체" }];
const no5 = (n: number) => String(n).padStart(5, "0");

/**
 * 분개장: 기간의 모든 분개를 날짜·순번 순으로. 입금·출금 전표의 현금 줄도 보인다.
 * 위에서 장부끼리 합계(분개장 = 시산표 = 총계정원장)가 같은지 숫자로 보이고, 줄을 고르면 그 전표의 분개가 아래에 뜬다.
 */
export function JournalBook() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, swap } = useDrill(), codes = usePartnerCodes();
  const type = (params.get("jt") ?? "") as TypePick, slip = (params.get("js") ?? "") as SlipPick, join = params.get("cash") === "sum";
  const [q, setQ] = useState(""), text = useDeferredValue(q.trim()), [sel, setSel] = useState<string | null>(null);
  const j = useJournal(pick, chart, fresh.ready);
  const trial = useBalances({ ...pick.args, by: "account" }, fresh.ready), general = useBalances({ ...pick.args, by: "month" }, fresh.ready);
  const shown = useMemo(() => (j.list ? filterJournal(j.list, { type, slip, q: text }) : undefined), [j.list, type, slip, text]);
  const rows = useMemo(() => shown && journalRows(shown, true, join), [shown, join]);
  const total = useMemo(() => (shown ? journalTotal(shown) : null), [shown]);
  const cross = useMemo(() => (chart && j.list && trial.data && general.data && !j.cut ? crossCheck(chart, j.list, trial.data, general.data.rows) : null), [chart, j.list, j.cut, trial.data, general.data]);
  const filtered = !!(type || slip || text), picked = sel ? j.list?.find((v) => v.id === sel) ?? null : null;
  const cols: BookCol<JRow>[] = useMemo(() => [
    { key: "d", head: "전표일자", width: "6rem", value: (r) => ymd(r.v.d), card: "sub" },
    { key: "no", head: "순번", width: "4.5rem", value: (r) => no5(r.v.no), align: "center", card: "sub" },
    { key: "slip", head: "구분", width: "3.25rem", value: (r) => SLIP_LABEL[r.v.slip], cell: (r) => <SlipWord kind={r.v.slip} />, align: "center", card: "sub" },
    { key: "code", head: "Code", width: "3.5rem", value: (r) => r.line.code || "없음", card: "hide" },
    { key: "acc", head: "계정과목", width: "9rem", value: (r) => r.line.name, card: "title" },
    { key: "dr", head: "차변", num: true, width: "7.5rem", value: (r) => r.dr || null, foot: total?.dr ?? null },
    { key: "cr", head: "대변", num: true, width: "7.5rem", value: (r) => r.cr || null, foot: total?.cr ?? null, card: "value" },
    { key: "pc", head: "Code", width: "4rem", value: (r) => codes.text(r.line.partner), card: "hide" },
    { key: "p", head: "거래처", width: "8rem", value: (r) => r.line.partner ?? "", card: "sub" },
    { key: "memo", head: "적요", grow: true, value: (r) => r.line.memo ?? r.v.source, card: "sub" },
  ], [total, codes]);
  const top = { title: "분개장", company: pick.companyName, period: pick.periodText };
  const sub = [type && TYPES.find((t) => t.value === type)?.label.slice(2), slip && SLIPS.find((t) => t.value === slip)?.label.slice(2), text && `찾는 말 「${text}」`, join && "현금합산"].filter(Boolean).join(" · ") || "모든 전표";
  const notes = [total ? `전표 ${total.n}장, 차변 합계와 대변 합계${total.dr === total.cr ? "가 같아요" : "가 달라요"}.` : "", ...(cross ? [crossText(cross)] : []), "순번은 그날 안의 차례예요 (일반전표 1번부터, 매입매출 50001번부터)."].filter(Boolean);
  const can = !!rows?.length, book = { cols, rows: rows ?? [], footLabel: `합계 (전표 ${total?.n ?? 0}장)` };

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <BookShell
      more={[{ key: "cash", label: join ? "현금합산 풀기" : "현금합산", onClick: () => swap({ cash: join ? null : "sum" }) }]}
      bar={<BookBar pick={pick} search={{ value: q, onChange: setQ, placeholder: "거래처, 적요, 계정, 금액" }} onExcel={can ? () => bookExcel(`분개장_${pick.from}_${pick.to}`, [bookSheet("분개장", book, { ...top, period: `${top.period}  ${sub}` })]) : undefined} onPrint={can ? () => void printBook({ ...top, sub, notes, landscape: true, ...book }) : undefined}>
        <FilterPick label="전표" many value={type || "all"} onChange={(x) => swap({ jt: x === "all" ? null : x })} options={TYPES} />
        <FilterPick label="선택" many value={slip || "all"} onChange={(x) => swap({ js: x === "all" ? null : x })} options={SLIPS} />
      </BookBar>}
      notes={<>{cross && <CrossProof c={cross} filtered={filtered} />}<JournalNotes j={j} pick={pick} /></>}
      split={<SplitLines id={picked?.id ?? null} onClose={() => setSel(null)} onChanged={() => setSel(null)} />}
      guide={<GuidePanel field={GUIDE.journal} partner={picked?.partner ?? null} chart={chart} />}>
      <BookTable<JRow> compact="journal" label="분개장" {...book} rows={rows} rowKey={(r) => r.id} current={picked ? rows?.find((r) => r.v.id === picked.id)?.id : null} loading={j.isLoading || !fresh.ready || !chart} fetching={j.isFetching} error={j.error as Error | null} onRetry={() => void j.refetch()}
        onOpen={(r) => setSel(r.v.id)} onCursor={(r) => { if (r) setSel(r.v.id); }}
        empty={filtered ? "조건에 맞는 전표가 없어요. 전표와 선택을 「전체」로 바꿔 보세요." : pick.startOn && pick.to < pick.startOn ? "장부를 시작하기 전 기간이에요." : "이 기간에는 전표가 없어요. 기간을 바꿔 보세요."} />
      <VoucherPop pick={pick} />
    </BookShell>
  );
}
