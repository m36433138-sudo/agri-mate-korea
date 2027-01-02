import { useDeferredValue, useMemo, useState } from "react";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Note, Retry } from "@/components/accounting/AccParts";
import { FilterPick } from "@/components/page/PageParts";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { filterJournal, journalRows, journalTotal, SLIP_LABEL, slipForms, type JRow, type SlipPick, type TypePick } from "@/lib/journalViews";
import { BookBar, BookShell, BookTable, GuidePanel, SplitLines, bookExcel, bookSheet, money, useBookPick, useChart, useFreshGl, useRowSelect, type BookCol } from "./frame";
import { JournalNotes, SlipWord, useJournal, usePartnerCodes, ymd } from "./books/journalParts";
import { slipsHtml } from "./books/slipPrint";
import { GUIDE } from "./books/guides";
import { useDrill, VoucherPop } from "./books/parts";

const SLIPS: { value: SlipPick | "all"; label: string }[] = [{ value: "all", label: "0.전체" }, { value: "out", label: "1.출금" }, { value: "in", label: "2.입금" }, { value: "transfer", label: "3.대체" }, { value: "cash", label: "4.현금" }];
const TYPES: { value: TypePick | "all"; label: string }[] = [{ value: "all", label: "유형 전체" }, { value: "general", label: "일반전표" }, { value: "trade", label: "매입매출" }, { value: "close", label: "결산전표" }, { value: "adjust", label: "마감 뒤 고침" }];
const no5 = (n: number) => String(n).padStart(5, "0");
/** 한 번에 찍는 전표 수. 더 많으면 기간이나 조건을 줄이게 한다 */
const PRINT_MAX = 600, PER_SLIP = 5;
const readOpt = () => { try { return JSON.parse(localStorage.getItem("books.slips.print") ?? "{}") as { per?: 2 | 3; no?: boolean }; } catch { return {}; } };

/**
 * 전표출력: 기간의 전표를 골라 A4 에 입금·출금·대체 전표 양식으로 찍는다 (한 쪽에 두 장이나 세 장, 결재 칸).
 * 입금·출금 전표는 현금 줄을 빼고 상대 계정만 보인다: 출금은 차변(출금) 칸, 입금은 대변(입금) 칸.
 * 체크한 줄이 있으면 그 전표만, 없으면 조건에 맞는 전표를 모두 찍는다.
 */
export function SlipsBoard() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, swap } = useDrill(), codes = usePartnerCodes();
  const slip = (params.get("js") ?? "") as SlipPick, type = (params.get("jt") ?? "") as TypePick;
  const [q, setQ] = useState(""), text = useDeferredValue(q.trim()), [at, setAt] = useState<string | null>(null), [opt, setOptState] = useState(readOpt);
  const setOpt = (o: { per?: 2 | 3; no?: boolean }) => { const next = { ...opt, ...o }; setOptState(next); try { localStorage.setItem("books.slips.print", JSON.stringify(next)); } catch { /* 기억 못 해도 그대로 */ } };
  const per = opt.per === 2 ? 2 : 3, showNo = opt.no !== false;
  const j = useJournal(pick, chart, fresh.ready);
  // 찾는 말이 숫자 다섯 자리 아래면 순번으로도 찾는다
  const shown = useMemo(() => { if (!j.list) return undefined; const byNo = /^\d{1,5}$/.test(text) ? filterJournal(j.list, { slip, type, no: Number(text) }) : []; return byNo.length ? byNo : filterJournal(j.list, { slip, type, q: text }); }, [j.list, slip, type, text]);
  const rows = useMemo(() => shown && journalRows(shown, false), [shown]);
  const total = useMemo(() => (shown ? journalTotal(shown) : null), [shown]);
  const sel = useRowSelect(rows, (r: JRow) => r.id);
  const pickedIds = useMemo(() => new Set(sel.picked.map((r) => r.v.id)), [sel.picked]);
  const sums = useMemo(() => (rows ? rows.reduce((s, r) => ({ dr: s.dr + r.dr, cr: s.cr + r.cr }), { dr: 0, cr: 0 }) : null), [rows]);
  // 입금·출금 전표에서 접어 둔 현금 줄의 몫: 이만큼 차변과 대변 합계가 달라 보인다
  const cash = useMemo(() => (shown ?? []).reduce((s, v) => { if (v.slip !== "transfer") for (const l of v.lines) if (l.cash) { if (l.side === "D") s.dr += l.amount; else s.cr += l.amount; } return s; }, { dr: 0, cr: 0 }), [shown]);
  const cols: BookCol<JRow>[] = useMemo(() => [
    { key: "d", head: "전표일자", width: "6rem", value: (r) => ymd(r.v.d), card: "sub" },
    { key: "no", head: "순번", width: "4.5rem", value: (r) => no5(r.v.no), align: "center", card: "sub" },
    { key: "slip", head: "구분", width: "3.25rem", value: (r) => SLIP_LABEL[r.v.slip], cell: (r) => <SlipWord kind={r.v.slip} />, align: "center", card: "sub" },
    { key: "code", head: "Code", width: "3.5rem", value: (r) => r.line.code || "없음", card: "hide" },
    { key: "acc", head: "계정과목", width: "9rem", value: (r) => r.line.name, card: "title" },
    { key: "dr", head: "차변(출금)", num: true, width: "7.5rem", value: (r) => r.dr || null, foot: sums?.dr ?? null },
    { key: "cr", head: "대변(입금)", num: true, width: "7.5rem", value: (r) => r.cr || null, foot: sums?.cr ?? null, card: "value" },
    { key: "pc", head: "Code", width: "4rem", value: (r) => codes.text(r.line.partner), card: "hide" },
    { key: "p", head: "거래처명", width: "8rem", value: (r) => r.line.partner ?? "", card: "sub" },
    { key: "memo", head: "적요", grow: true, value: (r) => r.line.memo ?? r.v.source, card: "sub" },
  ], [sums, codes]);
  const book = { cols, rows: rows ?? [], footLabel: `합계 (전표 ${total?.n ?? 0}장)` };
  const nameOf = (id: string | null) => pick.companies.find((c) => c.id === id)?.name;
  const print = (only: boolean) => {
    const list = (shown ?? []).filter((v) => !only || pickedIds.has(v.id));
    if (!list.length) { toast.error("찍을 전표가 없어요."); return; }
    if (list.length > PRINT_MAX) { toast.error(`전표가 ${list.length}장이에요. 한 번에 ${PRINT_MAX}장까지 찍을 수 있어요. 기간을 줄이거나 찍을 전표를 체크해 주세요.`); return; }
    printHtmlDocument(slipsHtml(list.flatMap((v) => slipForms(v, PER_SLIP, nameOf(v.company_id))), { perPage: per, showNo, perSlip: PER_SLIP, company: pick.company ? pick.companyName : undefined }));
  };
  const can = !!rows?.length, filtered = !!(slip || type || text);

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <BookShell
      actions={[{ key: "print", label: sel.count ? `고른 전표 ${pickedIds.size}장 인쇄` : "전표 인쇄", icon: Printer, tone: "primary", onClick: () => print(sel.count > 0), disabled: !can, why: "찍을 전표가 없어요", hint: "F9" }]}
      more={[
        { key: "per", label: per === 3 ? "한 쪽에 2장씩 찍기" : "한 쪽에 3장씩 찍기", onClick: () => setOpt({ per: per === 3 ? 2 : 3 }) },
        { key: "no", label: showNo ? "순번 찍지 않기" : "순번 찍기", onClick: () => setOpt({ no: !showNo }) },
      ]}
      bar={<BookBar pick={pick} search={{ value: q, onChange: setQ, placeholder: "순번, 거래처, 적요, 계정, 금액" }} onExcel={can ? () => bookExcel(`전표_${pick.from}_${pick.to}`, [bookSheet("전표", book, { title: "전표 목록", company: pick.companyName, period: pick.periodText })]) : undefined} onPrint={can ? () => print(sel.count > 0) : undefined}>
        <FilterPick label="구분" many value={slip || "all"} onChange={(x) => swap({ js: x === "all" ? null : x })} options={SLIPS} />
        <FilterPick label="유형" many value={type || "all"} onChange={(x) => swap({ jt: x === "all" ? null : x })} options={TYPES} />
      </BookBar>}
      notes={<>
        <Note>체크한 전표만, 체크가 없으면 보이는 전표를 모두 찍어요. A4 한 쪽에 {per}장, 순번 {showNo ? "찍음" : "안 찍음"} (기능모음에서 바꿔요).</Note>
        {sums && (cash.dr > 0 || cash.cr > 0) && <Note>입금·출금 전표는 현금 줄을 접어 두어서 표의 차변과 대변 합계가 달라요. 접어 둔 현금은 차변 {money(cash.dr, "0")}원, 대변 {money(cash.cr, "0")}원이고, 이것을 더하면 차변 {money(sums.dr + cash.dr, "0")}원 {sums.dr + cash.dr === sums.cr + cash.cr ? "=" : "≠"} 대변 {money(sums.cr + cash.cr, "0")}원이에요.</Note>}
        <JournalNotes j={j} pick={pick} />
      </>}
      split={<SplitLines id={at} onClose={() => setAt(null)} onChanged={() => setAt(null)} />}
      guide={<GuidePanel field={GUIDE.slips} chart={chart} partner={(at && shown?.find((v) => v.id === at)?.partner) || null} />}
      select={{ count: sel.count, onClear: sel.clear, actions: [{ key: "print", label: `전표 ${pickedIds.size}장 인쇄`, icon: Printer, tone: "primary", onClick: () => print(true) }] }}>
      <BookTable<JRow> compact="journal" label="전표 목록" {...book} rows={rows} rowKey={(r) => r.id} select={sel.select} current={at ? rows?.find((r) => r.v.id === at)?.id : null} loading={j.isLoading || !fresh.ready || !chart} fetching={j.isFetching} error={j.error as Error | null} onRetry={() => void j.refetch()}
        onOpen={(r) => setAt(r.v.id)} onCursor={(r) => { if (r) setAt(r.v.id); }}
        empty={filtered ? "조건에 맞는 전표가 없어요. 구분과 유형을 「전체」로 바꿔 보세요." : pick.startOn && pick.to < pick.startOn ? "장부를 시작하기 전 기간이에요." : "이 기간에는 전표가 없어요. 기간을 바꿔 보세요."} />
      <VoucherPop pick={pick} />
    </BookShell>
  );
}
