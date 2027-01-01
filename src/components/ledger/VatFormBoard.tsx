import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Note, Retry } from "@/components/accounting/AccParts";
import { Segmented } from "@/components/page/PageParts";
import { useIsMobile } from "@/hooks/use-mobile";
import { BOX_TYPES, TYPE_NAME, boxOf, boxTrades, buildForm, formNotes, handTrades, FORM_BASIS, FORM_WARN, type FormBox } from "@/lib/vatForm";
import { diffLabel } from "@/lib/vatPrep";
import { cn } from "@/lib/utils";
import { BookBar, BookShell, BookTable, GuidePanel, GuideSection, bookExcel, bookSheet, money, printBook, printSection, useBookPick, type BookCol } from "./frame";
import { useTrades } from "./frame/bookData";
import { Cell, FormHead, Go, NeedCompany, StateTag, VatKeyPick, cellValue, useVatForm, useVatKey } from "./vat/parts";
import { TradeList, tradeOutCols } from "./vat/TradeList";

type Row = FormBox | { id: string; head: string };
const isHead = (r: Row): r is { id: string; head: string } => "head" in r;
const PART_HEAD: Record<string, string> = { sale: "과세표준 및 매출세액", buy: "매입세액", pay: "납부할 세액" };
/** 서식의 묶음(과세·영세율·세금계산서 수취분 …)마다 머리 줄을 끼운다 */
function formRows(form: FormBox[], extra: boolean): Row[] {
  const out: Row[] = []; let part = "", group = "";
  for (const b of form.filter((x) => (x.part === "extra") === extra)) {
    if (!extra && b.part !== part) { part = b.part; group = ""; out.push({ id: `h-${part}`, head: PART_HEAD[part] }); }
    if (extra && b.group !== group) { group = b.group ?? ""; out.push({ id: `g-${group}`, head: group }); }
    out.push(b);
  }
  return out;
}
const VIEWS = [{ value: "main", label: "신고내용" }, { value: "extra", label: "명세" }] as const;

/**
 * 부가세신고서: 일반과세자 부가가치세 신고서의 칸에 부가세 준비(세무·마감)의 숫자를 옮겨 놓은 것. 칸을 누르면 그 칸을 이룬 거래가 옆에 뜬다.
 * 전산이 모르는 칸은 0 이 아니라 「확인 필요」·「전산에 없음」. 저장하거나 신고하지 않는다: 세무사에게 보여 주는 예상이다.
 */
export function VatFormBoard() {
  const pick = useBookPick(), vk = useVatKey(), phone = useIsMobile(), nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { company, ready, detail, error, loading, fetching, again } = useVatForm(pick, vk);
  const view = params.get("fv") === "extra" ? "extra" : "main", boxId = params.get("box");
  const patch = (o: Record<string, string | null>) => setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(o)) if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const form = useMemo(() => (ready.data ? buildForm(ready.data, detail.data) : undefined), [ready.data, detail.data]);
  const rows = useMemo(() => (form ? formRows(form, view === "extra") : undefined), [form, view]);
  const box = form && boxId ? boxOf(form, boxId) : undefined;
  const trades = useMemo(() => (box && detail.data ? boxTrades(box.id, detail.data) : undefined), [box, detail.data]);
  const notes = ready.data ? formNotes(ready.data) : [];
  // 손으로 적은 매입매출전표: 부가세 준비가 세지 않으므로 칸에 더하지 않고 따로 알린다
  const trade = useTrades({ from: vk.from, to: vk.to, company: company ?? undefined, side: "all", limit: 20000 }, !!company);
  const hand = useMemo(() => (form && trade.data ? handTrades(trade.data.rows, form) : null), [form, trade.data]);

  const cols: BookCol<Row>[] = useMemo(() => [
    { key: "label", head: "구분", grow: true, value: (r) => (isHead(r) ? r.head : `${!("part" in r) || r.part === "extra" || !r.group ? "" : `${r.group} · `}${r.label}`),
      cell: (r) => (isHead(r) ? r.head : <span className="flex min-w-0 items-center gap-1.5"><span className="truncate">{r.part !== "extra" && r.group && <span className="mr-1.5 text-xs text-muted-foreground">{r.group}</span>}{r.label}</span>{r.state === "rough" && <StateTag state="rough" />}</span>) },
    { key: "no", head: "번호", width: "4.5rem", align: "center", value: (r) => (isHead(r) ? "" : r.no), card: "sub" },
    { key: "amount", head: "금액", num: true, width: "9.5rem", value: (r) => (isHead(r) ? "" : cellValue(r.amount, r.state)), cell: (r) => (isHead(r) ? null : <Cell v={r.amount} state={r.state} />), card: "value" },
    { key: "rate", head: "세율", width: "4.5rem", align: "center", value: (r) => (isHead(r) ? "" : r.rate ?? ""), card: "hide" },
    { key: "tax", head: "세액", num: true, width: "9.5rem", value: (r) => (isHead(r) ? "" : cellValue(r.tax, r.state)), cell: (r) => (isHead(r) ? null : <span className="inline-flex items-center gap-1.5">{r.mark && <span className="text-xs text-muted-foreground">{r.mark}</span>}<Cell v={r.tax} state={r.state} /></span>), card: "main" },
  ], []);
  const kind = (r: Row) => (isHead(r) ? ("group" as const) : r.kind);
  const table = (extra: boolean) => ({ cols, rows: form ? formRows(form, extra) : [], kind, indent: (r: Row) => (isHead(r) ? 0 : 1 + (r.depth ?? 0)) });
  const top = { title: "부가가치세 신고서 (예상)", company: pick.companyName, period: vk.text };
  const paperNotes = [FORM_WARN, `칸 번호: ${FORM_BASIS}`, ...notes.map((n) => n.text)];
  const can = !!form && !!detail.data;
  const excel = can ? async () => {
    const d = detail.data!, ids = ["1", "3+4", "5", "10", "15", "17", "88", "89"];
    await bookExcel(`부가세신고서_${vk.key}`, [bookSheet("신고내용", table(false), top), bookSheet("명세", table(true), top),
      ...ids.map((id) => { const t = boxTrades(id, d), b = boxOf(form!, id)!; return bookSheet(`${b.no} 거래`, { cols: tradeOutCols(t), rows: t }, { title: `${b.no} ${b.label}`, company: pick.companyName, period: vk.text }); })]);
  } : undefined;
  const print = can ? () => void printBook({ ...top, ...table(false), notes: paperNotes }, [printSection({ heading: "명세", ...table(true) })]) : undefined;

  const detailBody = box && (
    <div className="space-y-3">
      {box.note && <Note>{box.note}</Note>}
      {box.state === "none" || (trades && !trades.length && box.state === "ask") ? null : <TradeList rows={trades} loading={!detail.data && !error} label={`${box.no} ${box.label}`} />}
    </div>
  );
  const r = ready.data, task = r?.task;
  const types = box ? (BOX_TYPES[box.id] ?? BOX_TYPES[box.id === "15" || box.id === "52" ? "44" : box.id === "17" || box.id === "56" ? "53" : ""] ?? []) : [];
  const guide = (
    <GuidePanel field={box ? { name: `${box.no}${box.mark ?? ""} ${box.label}`, help: box.note ?? (box.state === "sum" ? "위 칸들을 더하거나 뺀 값이에요." : undefined), codes: types.map((t) => ({ code: t, label: TYPE_NAME[t] ?? "" })) }
      : { name: "부가세신고서", help: "칸을 누르면 그 칸을 이룬 거래와 유형이 나와요. 「확인 필요」는 전산이 모르는 칸, 「전산에 없음」은 해당할 때 신고서에 직접 적는 칸이에요." }}>
      <GuideSection title="신고 상태">
        <p className="px-3 pb-3 text-xs text-muted-foreground">{task ? `세무 달력에 「${task.state}」로 적혀 있어요.${task.amount != null ? ` 금액 ${money(task.amount, "0")}원.` : ""}${task.done_on ? ` ${task.done_on}.` : ""}` : "세무 달력에 이 기간의 신고 기록이 아직 없어요."} 신고하고 낸 것은 세무·마감 「세무 달력」에 적어요.</p>
      </GuideSection>
      <GuideSection title="홈택스 계산서">
        <p className="px-3 pb-3 text-xs text-muted-foreground">{r ? <>매출 마지막 {r.sales.last ?? "없음"} (올린 날 {r.sales.uploaded ?? "없음"})<br />매입 마지막 {r.buys.last ?? "없음"} (올린 날 {r.buys.uploaded ?? "없음"})</> : "읽는 중이에요."}</p>
      </GuideSection>
      <GuideSection title="서식" defaultOpen={false}><p className="px-3 pb-3 text-xs text-muted-foreground">{FORM_BASIS}의 칸 번호예요. 유형 번호는 매입매출전표입력의 것과 같아요.</p></GuideSection>
    </GuidePanel>
  );
  return (
    <BookShell
      actions={[{ key: "reload", label: "불러오기", icon: RefreshCw, onClick: () => { again(); void trade.refetch(); }, disabled: !company, why: "사업자를 먼저 골라 주세요", busy: fetching }]}
      more={[{ key: "prep", label: "부가세 준비 열기", onClick: () => nav("/accounting?tab=vat") }, { key: "invoice", label: "홈택스 계산서 올리기", onClick: () => nav("/accounting?tab=invoice") }, { key: "deduct", label: "지출 공제 고르기", onClick: () => nav("/accounting?tab=deduct") }, { key: "cal", label: "세무 달력", onClick: () => nav("/accounting?tab=calendar") }]}
      bar={<BookBar pick={pick} period="none" branch={false} needCompany onExcel={excel} onPrint={print}><VatKeyPick vk={vk} /></BookBar>}
      guide={guide}
      notes={<FormHead>
        {r && <p className="rounded-xl border bg-card px-3 py-2 text-sm"><span className="text-muted-foreground">{vk.label} · {diffLabel(r.diff)}</span> <span className={cn("ml-1 font-bold tabular-nums", r.diff < 0 && "text-sky-700 dark:text-sky-300")}>{money(Math.abs(r.diff), "0")}원</span>
          <span className="ml-2 text-xs text-muted-foreground">매출세액 {money(r.out_vat, "0")} − 매입세액 {money(r.in_vat, "0")}. 세무·마감 「부가세 준비」와 같은 숫자예요.</span> <Go to="/accounting?tab=vat">부가세 준비</Go></p>}
      </FormHead>}>
      {!company ? <NeedCompany /> : error ? <Retry busy={fetching} onRetry={again}>부가세 자료를 읽지 못했어요. {error.message}</Retry> : (
        <>
          {notes.length > 0 && (
            <ul className="space-y-1 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200" aria-label="신고서에 넣지 못한 것">
              {notes.map((n) => <li key={n.text} className="flex flex-wrap items-baseline gap-x-2"><span>{n.text}</span>{n.to && <Go to={n.to}>보러 가기</Go>}</li>)}
            </ul>
          )}
          {!!hand?.n && (
            <div className="rounded-xl border bg-card px-3 py-2 text-xs" role="note" aria-label="전표로 직접 적은 것">
              <p className="font-semibold">전표로 직접 적은 것 {hand.n.toLocaleString("ko-KR")}건 (매입매출전표입력)은 아래 칸에 더하지 않았어요.</p>
              <p className="mt-0.5 text-muted-foreground">부가세 준비가 홈택스 계산서와 지출·매입 기록으로 세기 때문이에요. 같은 거래의 계산서를 이미 올렸다면 두 번 세면 안 되니, 세무사에게 이 목록을 따로 보여 주세요. 다 더하면 낼 돈이 {money(Math.abs(hand.vat), "0")}원 {hand.vat < 0 ? "줄어요" : "늘어요"}.</p>
              <ul className="mt-1 space-y-0.5 tabular-nums">{hand.rows.map((h) => <li key={h.box}>{h.no} {h.label} · {h.n}건 · 금액 {money(h.supply, "0")} · 세액 {money(h.vat, "0")}</li>)}</ul>
              <Go to={pick.link("tradebook")}>매입매출장에서 보기</Go>
            </div>
          )}
          <Segmented label="신고서 쪽" value={view} onChange={(v) => patch({ fv: v === "main" ? null : v, box: null })} options={[...VIEWS]} className="h-10" />
          <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
            <BookTable<Row> label="부가가치세 신고서" cols={cols} rows={rows} rowKey={(x) => x.id} kind={kind} indent={(x) => (isHead(x) ? 0 : 1 + (x.depth ?? 0))} loading={loading} fetching={fetching}
              current={boxId} canOpen={(x) => !isHead(x)} onOpen={(x) => patch({ box: x.id })} empty="이 기간의 자료가 없어요." maxHeight="none"
              renderCard={(x) => isHead(x) ? <span className="font-bold">{x.head}</span> : <>
                <span className="min-w-0 flex-1"><span className="block [overflow-wrap:anywhere]"><span className="mr-1.5 text-xs text-muted-foreground tabular-nums">{x.no}{x.mark}</span>{x.part !== "extra" && x.group ? `${x.group} ` : ""}{x.label}</span>
                  {x.amount !== undefined && <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">금액 <Cell v={x.amount} state={x.state} /></span>}</span>
                <span className={cn("shrink-0 text-right", x.kind === "total" && "font-bold")}>{x.tax !== undefined ? <><span className="block text-[11px] text-muted-foreground">세액</span><Cell v={x.tax} state={x.state} /></> : x.state === "rough" ? <StateTag state="rough" /> : null}</span>
              </>} />
            {!phone && (
              <section aria-label="고른 칸의 거래" className="min-w-0 space-y-3 rounded-2xl border bg-card p-3 xl:sticky xl:top-20">
                {box ? <>
                  <div className="flex items-start justify-between gap-2"><h3 className="text-sm font-bold"><span className="mr-1.5 tabular-nums text-muted-foreground">{box.no}{box.mark}</span>{box.label} <StateTag state={box.state} className="ml-1" /></h3>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label="닫기" onClick={() => patch({ box: null })}><X className="h-4 w-4" /></Button></div>
                  {detailBody}
                </> : <p className="py-8 text-center text-sm text-muted-foreground">칸을 누르면 그 칸을 이룬 거래가 여기에 나와요.</p>}
              </section>
            )}
          </div>
          {phone && (
            <Sheet open={!!box} onOpenChange={(o) => { if (!o) patch({ box: null }); }}>
              <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-2xl">
                <SheetHeader className="text-left"><SheetTitle className="pr-10 text-base">{box?.no}{box?.mark} {box?.label}</SheetTitle><SheetDescription>{box ? (box.state === "none" ? "전산에 없는 칸이에요." : "이 칸을 이룬 거래예요.") : ""}</SheetDescription></SheetHeader>
                <div className="mt-2">{detailBody}</div>
              </SheetContent>
            </Sheet>
          )}
        </>
      )}
    </BookShell>
  );
}
