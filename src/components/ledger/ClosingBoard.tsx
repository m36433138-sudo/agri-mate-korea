import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Calculator, FilePlus2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Note, Warn } from "@/components/accounting/AccParts";
import { FreshLine } from "@/components/books/BooksParts";
import { useAccounts, useAssetList, useGlSums } from "@/components/books/booksData";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { closingProblems, closingRows, closingVouchers, CLOSE_ACC, DEP_PAIRS, depFromAssets, emptyClosing, isClosingMemo, vatClosing, type Accrual, type CloseField, type CloseRow, type CloseVoucher, type ClosingInput } from "@/lib/closing";
import { buildIs, costState, sumByCode } from "@/lib/statements";
import { cn } from "@/lib/utils";
import { AccountPick, BookBar, BookShell, BookTable, GuidePanel, GuideSection, Money, MoneyBox, bookExcel, bookSheet, money, printBook, useBalances, useBookPick, useChart, useFreshGl, useGlStatus, useManualList, useManualSave, type BookCol, type RowKind } from "./frame";
import { EmptyGuide, MissList } from "./statements/StatementParts";

const KEEP = (company: string, to: string) => `books.closing.draft.${company}.${to}`;
const read = (company: string, to: string): ClosingInput => { try { return { ...emptyClosing(), ...(JSON.parse(sessionStorage.getItem(KEEP(company, to)) ?? "null") ?? {}) }; } catch { return emptyClosing(); } };
const kindOf = (r: CloseRow): RowKind => (r.kind === "total" ? "total" : r.kind === "group" ? "sub" : undefined);
const cellText = (r: CloseRow, v: number | null) => (v === null ? (r.kind === "group" || r.kind === "total" ? r.word ?? "" : "") : v);

/**
 * 결산자료입력: 기말 정리 항목(퇴직급여·감가상각·대손·미지급·선급·부가세 정리·법인세)에 금액을 적으면 결산 분개를 미리 보이고 손 전표 「쓰는 중」으로 만든다.
 * 저절로 승인하지 않고, 비율로 금액을 지어내지 않는다. 상품 원가는 팔 때마다 나가므로 기말 재고는 차이만 본다 (src/lib/closing.ts)
 */
export function ClosingBoard() {
  const pick = useBookPick("year"), nav = useNavigate(), fresh = useFreshGl(), { data: status } = useGlStatus(fresh.ready), { chart, canWrite } = useChart(), acc = useAccounts();
  const company = pick.company && pick.company !== "none" ? pick.company : "";
  const cur = useBalances({ ...pick.args, by: "account" }, fresh.ready), sums = useGlSums(pick.from, pick.to, pick.company, pick.branch, fresh.ready);
  const assets = useAssetList(), made = useManualList({ from: pick.to, to: pick.to, ...(company ? { company } : {}), limit: 200 }, fresh.ready && !!company);
  const [x, setX] = useState<ClosingInput>(() => read(company, pick.to)), [open, setOpen] = useState<"" | "preview" | "dep" | "accrued" | "prepaid">(""), [at, setAt] = useState<CloseRow | null>(null);
  useEffect(() => { setX(read(company, pick.to)); }, [company, pick.to]);
  const set = (patch: Partial<ClosingInput>) => setX((o) => { const n = { ...o, ...patch }; try { sessionStorage.setItem(KEEP(company, pick.to), JSON.stringify(n)); } catch { /* 저장이 막혀도 그대로 */ } return n; });

  const by = useMemo(() => (cur.data && chart ? sumByCode(cur.data.rows, chart).by : null), [cur.data, chart]);
  const bal = useMemo(() => (code: string) => { const s = by?.get(code); return s ? s.open + s.dr - s.cr : 0; }, [by]);
  const is = useMemo(() => {
    if (!cur.data || !chart || !sums.data || !acc.data) return null;
    const cost = costState(sums.data, acc.data, cur.data, pick.today, { company: !!company, branch: !!pick.branch });
    return buildIs(cur.data, chart, { costUnknown: cost.unknown, partial: cost.partial, branch: !!pick.branch && pick.branch !== "none" });
  }, [cur.data, chart, sums.data, acc.data, pick.today, company, pick.branch]);
  const posted = useMemo(() => (cur.data?.rows ?? []).filter((r) => r.k === "asset:dep").reduce((n, r) => n + r.dr - r.cr, 0), [cur.data]);
  const dep = useMemo(() => (assets.data ? depFromAssets(assets.data.rows, pick.from, pick.to, company) : null), [assets.data, pick.from, pick.to, company]);
  const vouchers = useMemo(() => (chart ? closingVouchers(x, bal, chart) : []), [x, bal, chart]);
  const problems = useMemo(() => (chart ? closingProblems(x, bal, chart, { company, branch: pick.branch, to: pick.to, closedThrough: pick.closedThrough, startOn: pick.startOn }) : []), [x, bal, chart, company, pick.branch, pick.to, pick.closedThrough, pick.startOn]);
  const rows = useMemo(() => (is && chart ? closingRows(is, x, vouchers, bal, chart, { posted }) : undefined), [is, x, vouchers, bal, chart, posted]);
  const before = (made.data?.rows ?? []).filter((v) => isClosingMemo(v.memo));
  const vat = vatClosing(bal);

  const field = (r: CloseRow, f: CloseField) => {
    const num = (v: number, on: (n: number) => void, label: string) => <MoneyBox label={label} value={v || null} onChange={(n) => on(n ?? 0)} disabled={!canWrite} className="h-8 w-full max-w-[9.5rem] rounded-md border bg-background px-2 text-right text-sm tabular-nums md:ml-auto" />;
    if (f === "retire") return num(x.retire, (n) => set({ retire: n }), r.label);
    if (f === "tax") return num(x.tax, (n) => set({ tax: n }), r.label);
    if (f === "dep") return num(x.dep, (n) => set({ dep: n }), r.label);
    if (f.startsWith("bad:")) { const c = f.slice(4); return num(x.bad[c] ?? 0, (n) => set({ bad: { ...x.bad, [c]: n } }), r.label); }
    if (f === "accrued" || f === "prepaid") return <Button type="button" variant="outline" size="sm" className="h-8" disabled={!canWrite} onClick={() => setOpen(f)}>{x[f].length ? `${x[f].length}줄 ${money(x[f].reduce((n, a) => n + (a.amount || 0), 0))}` : "적기"}</Button>;
    const on = f === "vat" ? x.vat : x.taxPaid, can = f === "vat" ? vat.lines.length > 0 : bal(CLOSE_ACC.taxPaid) > 0;
    return <label className={cn("inline-flex h-8 items-center gap-1.5 text-sm", !can && "text-muted-foreground")}><input type="checkbox" className="h-4 w-4 accent-primary" checked={on} disabled={!canWrite || (!can && !on)} onChange={(e) => set(f === "vat" ? { vat: e.target.checked } : { taxPaid: e.target.checked })} />{f === "vat" ? "정리 전표 만들기" : "비용으로 돌리기"}</label>;
  };
  const cols: BookCol<CloseRow>[] = [
    { key: "label", head: "과목", grow: true, value: (r) => `${r.no ? `${r.no} ` : ""}${r.code ? `${r.code} ` : ""}${r.label}`, cell: (r) => <Label r={r} /> },
    { key: "book", head: "결산입력사항금액", num: true, width: "11rem", card: "value", value: (r) => cellText(r, r.book),
      cell: (r) => (r.field === "stock" ? <MoneyBox label={r.label} value={x.stock} onChange={(n) => set({ stock: n })} disabled={!canWrite} placeholder="안 적음" className="ml-auto h-8 w-full max-w-[9.5rem] rounded-md border bg-background px-2 text-right text-sm tabular-nums" /> : r.book === null ? <span className="text-muted-foreground">{cellText(r, null)}</span> : <Money v={r.book} tone="minus" />) },
    { key: "entry", head: "결산분개금액", num: true, width: "11rem", card: "value", className: "bg-muted/40", value: (r) => (r.field && r.field !== "stock" ? r.entry ?? "" : r.entry ?? ""),
      cell: (r) => (r.field && r.field !== "stock" ? field(r, r.field) : r.entry === null ? null : <Money v={r.entry} tone="minus" />) },
    { key: "sum", head: "결산금액(합계)", num: true, width: "10rem", card: "main", value: (r) => (r.field === "stock" ? (r.sum === null ? "" : r.sum === 0 ? "차이 없음" : r.sum) : cellText(r, r.sum)),
      cell: (r) => (r.field === "stock" ? (r.sum === null ? null : r.sum === 0 ? <span className="text-emerald-700 dark:text-emerald-400">차이 없음</span> : <span className="text-amber-700 dark:text-amber-300">차이 <Money v={r.sum} tone="minus" /></span>) : r.sum === null ? <span className="text-muted-foreground">{cellText(r, null)}</span> : <Money v={r.sum} tone="minus" />) },
  ];
  const table = { cols, rows: rows ?? [], kind: kindOf, indent: (r: CloseRow) => (r.kind === "line" || r.kind === "input" || r.kind === "info" ? 2 : 0) };
  const top = { title: "결산자료입력", company: pick.companyName, period: pick.periodText };
  const notes = ["결산 분개는 「쓰는 중」 전표로만 만들어요. 승인은 전표 승인 화면에서 따로 해요.", ...(is?.misses.map((m) => m.text) ?? [])];
  const error = (cur.error ?? sums.error) as Error | null;
  const help: Record<string, string> = {
    stock: "창고를 세어 본 금액을 적으면 장부 잔액과의 차이만 알려 줘요. 상품 원가는 팔 때마다 나가 있어서 전표는 만들지 않아요.",
    retire: "차변 퇴직급여(806) / 대변 퇴직급여충당부채(295). 세무사나 노무사가 셈한 금액을 적어요.",
    dep: "차변 감가상각비(818) / 대변 감가상각누계액. 장부 자산에 넣은 자산은 달마다 전표가 저절로 생기니, 거기에 없는 자산의 상각비만 적어요.",
    accrued: "차변 비용 / 대변 미지급비용(262). 이 기간에 쓴 비용인데 아직 내지 않은 것이에요.",
    prepaid: "차변 선급비용(133) / 대변 비용. 미리 낸 돈 가운데 다음 기간 몫이에요.",
    taxPaid: "미리 낸 세금(선납세금 136)을 법인세비용(998)으로 돌려요.",
    tax: "차변 법인세비용(998) / 대변 미지급세금(261). 세무사가 셈한 세금에서 미리 낸 것을 뺀 금액이에요.",
    vat: "차변 부가세예수금(255) / 대변 부가세대급금(135), 차액은 낼 돈(미지급세금 261)이나 받을 돈(미수금 120)으로 옮겨요.",
  };
  const fieldKey = at?.field ? (at.field.startsWith("bad:") ? "bad" : at.field) : "";
  const guide = (
    <GuidePanel field={at?.field ? { name: at.label, help: fieldKey === "bad" ? "차변 대손상각비(835) / 대변 대손충당금. 채권 잔액과 이미 쌓인 충당금을 보고 이번에 쌓을 금액을 적어요. 비율로 셈해 주지 않아요." : help[fieldKey] } : { name: "결산자료입력", help: "기말에 정리할 금액을 가운데 칸에 적고 「전표추가」를 누르면 결산 분개를 쓰는 중 전표로 만들어요. 계정 줄을 누르면 그 계정의 원장으로 내려가요.", keys: [{ keys: "+", label: "000 붙이기" }] }}>
      <GuideSection title={`만들 결산 전표 ${vouchers.length}`}>
        {vouchers.length === 0 ? <p className="px-3 pb-2.5 text-xs text-muted-foreground">아직 적은 금액이 없어요.</p> : (
          <ul className="space-y-1 px-3 pb-2.5 text-[13px]">{vouchers.map((v) => <li key={v.key} className="flex justify-between gap-2"><span className="min-w-0 truncate">{v.title}</span><span className="shrink-0 tabular-nums">{money(v.total)}</span></li>)}</ul>
        )}
      </GuideSection>
      <GuideSection title="결산 전에 볼 것">
        <ul className="space-y-1 px-3 pb-2.5 text-[13px]">
          <li><Link className="underline" to={pick.link("trial")}>합계잔액시산표</Link>에서 차변과 대변이 같은지</li>
          <li><Link className="underline" to="/accounting?tab=assets">장부 자산</Link>에 상각 방법을 안 정한 자산이 없는지{dep?.unset ? ` (지금 ${dep.unset}개)` : ""}</li>
          <li><Link className="underline" to="/accounting?tab=stock">재고 수불부</Link>의 기말 금액과 실사 금액</li>
          <li><Link className="underline" to={pick.link("approve")}>승인</Link>을 기다리는 전표가 남아 있는지</li>
        </ul>
      </GuideSection>
    </GuidePanel>
  );
  const shut = !!pick.closedThrough && pick.to <= pick.closedThrough;
  return (
    <BookShell guide={guide}
      actions={[{ key: "dep", label: "감가상각비 반영", icon: Calculator, onClick: () => setOpen("dep") }, { key: "add", label: `전표추가${vouchers.length ? ` ${vouchers.length}` : ""}`, icon: FilePlus2, tone: "primary", disabled: !canWrite || !vouchers.length, why: !canWrite ? "장부를 적을 권한이 없어요" : !vouchers.length ? "먼저 금액을 적어 주세요" : undefined, onClick: () => setOpen("preview") }]}
      more={[{ key: "accrued", label: "아직 안 낸 비용 적기", disabled: !canWrite || !company, onClick: () => setOpen("accrued") }, { key: "prepaid", label: "미리 낸 비용 적기", disabled: !canWrite || !company, onClick: () => setOpen("prepaid") }, { key: "entry", label: "일반전표입력으로", onClick: () => nav(pick.link("entry")) }, { key: "clear", label: "적은 금액 모두 비우기", disabled: !canWrite, onClick: () => set(emptyClosing()) }]}
      bar={<BookBar pick={pick} needCompany onExcel={rows ? () => bookExcel(`결산자료입력_${pick.companyName}_${pick.to}`, [bookSheet("결산자료입력", table, top)]) : undefined} onPrint={rows ? () => printBook({ ...table, ...top, notes }) : undefined} />}
      notes={<>
        <FreshLine fresh={fresh} ranAt={status?.ran_at} />
        {!company && <EmptyGuide title="사업자를 하나 골라 주세요"><p>결산 전표는 사업자마다 따로 만들어요. 위에서 사업자를 고르면 적는 칸이 열려요.</p></EmptyGuide>}
        {!!company && !canWrite && <Warn>보기만 할 수 있어요. 결산 전표를 만들려면 관리자이거나 「회계 전표 입력」 권한이 있어야 해요.</Warn>}
        {!!company && shut && <Warn>{pick.to}은 이미 마감한 기간이에요({pick.closedThrough}까지 마감). 금액을 적어 볼 수는 있지만 전표는 만들지 못해요. 마감을 다시 연 뒤에 만들어 주세요.</Warn>}
        {before.length > 0 && <Warn>{pick.to} 날짜로 이미 만든 결산 전표가 {before.length}장 있어요({before.map((v) => (v.memo ?? "").replace("[결산] ", "")).slice(0, 3).join(", ")}{before.length > 3 ? " 등" : ""}). 다시 만들면 두 번 적히니, 먼저 <Link className="underline" to={pick.link("entry")}>일반전표입력</Link>에서 지우거나 고쳐 주세요.</Warn>}
        {is && <MissList list={is.misses} />}
        <Note>전산이 이미 해 둔 것: 상품 원가는 팔 때마다 나가고, 장부 자산의 감가상각은 달마다 전표가 생겨요. 여기서는 그 밖의 기말 정리만 적어요. 비율로 셈해 주지 않으니 세무사가 알려 준 금액을 적어 주세요. 손익의 발생과 이연, 소모품 정리, 가지급금 정리처럼 여기 없는 것은 일반전표입력에서 직접 적어요.</Note>
      </>}>
      <BookTable<CloseRow> label="결산자료입력" {...table} rows={company ? rows : []} rowKey={(r) => r.id} loading={!!company && !rows && !error} fetching={cur.isFetching} error={error} onRetry={() => { void cur.refetch(); void sums.refetch(); }} maxHeight="none"
        onCursor={setAt} canOpen={(r) => r.kind === "line" && !!r.code} onOpen={(r) => nav(pick.link("account", { acc: r.code }))}
        empty="사업자를 고르면 결산 항목이 나와요."
        renderCard={(r) => (
          <div className="w-full min-w-0">
            <div className={cn("flex items-start justify-between gap-2", r.kind !== "line" && r.kind !== "input" && r.kind !== "info" && "font-bold")}>
              <span className={cn("min-w-0 [overflow-wrap:anywhere]", (r.kind === "line" || r.kind === "input" || r.kind === "info") && "pl-3")}><Label r={r} /></span>
              <span className="shrink-0 text-right">{cols[3].cell!(r)}</span>
            </div>
            {(r.field || r.book !== null || r.entry !== null) && r.kind !== "group" && r.kind !== "total" && (
              <div className="mt-1 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 pl-3 text-xs text-muted-foreground">
                {r.book !== null && r.field !== "stock" && <span>장부 <span className="text-foreground"><Money v={r.book} tone="minus" /></span></span>}
                {r.field === "stock" ? cols[1].cell!(r) : r.field ? field(r, r.field) : r.entry !== null && <span>결산 분개 <span className="text-foreground"><Money v={r.entry} tone="minus" /></span></span>}
              </div>
            )}
          </div>
        )} />
      {problems.filter((p) => p.key !== "closed").length > 0 && vouchers.length > 0 && <Warn>{problems.filter((p) => p.key !== "closed").map((p) => p.text).join(" ")}</Warn>}
      {open === "preview" && <Preview vouchers={vouchers} problems={problems.map((p) => p.text)} before={before.length} to={pick.to} company={company} chartName={(k) => { const a = chart?.accountOf(k); return a ? `${a.code} ${a.name}` : k; }} entryLink={pick.link("entry")} onClose={() => setOpen("")} onDone={() => { set(emptyClosing()); setOpen(""); }} />}
      {open === "dep" && <DepDialog dep={dep} posted={posted} x={x} set={set} chart={chart} canWrite={canWrite} onClose={() => setOpen("")} />}
      {(open === "accrued" || open === "prepaid") && chart && <AccrualDialog kind={open} rows={x[open]} chart={chart} onSave={(rows) => { set({ [open]: rows } as Partial<ClosingInput>); setOpen(""); }} onClose={() => setOpen("")} />}
    </BookShell>
  );
}

function Label({ r }: { r: CloseRow }) {
  return (
    <span className={cn(r.kind === "input" && "font-medium")}>
      {r.no && <span className="mr-1.5 inline-block w-7 text-muted-foreground">{r.no}</span>}
      {r.code && <span className="mr-1.5 tabular-nums text-muted-foreground">{r.code}</span>}
      {r.label}
      {r.hint && <span className="ml-1.5 text-xs font-normal text-muted-foreground max-md:ml-0 max-md:block">{r.hint}</span>}
    </span>
  );
}

/** 전표추가: 만들 분개를 보이고, 누르면 항목마다 「쓰는 중」 전표 한 장씩 */
function Preview({ vouchers, problems, before, to, company, chartName, entryLink, onClose, onDone }: { vouchers: CloseVoucher[]; problems: string[]; before: number; to: string; company: string; chartName: (k: string) => string; entryLink: string; onClose: () => void; onDone: () => void }) {
  const save = useManualSave(), [busy, setBusy] = useState(false), [done, setDone] = useState<number | null>(null), [nonce] = useState(() => crypto.randomUUID());
  const run = async () => {
    setBusy(true);
    let n = 0;
    try {
      for (const v of vouchers) { await save.mutateAsync({ p: { d: to, company_id: company, branch: null, memo: v.memo, lines: v.lines, submit: false, client_key: `close|${nonce}|${v.key}` } as never }); n += 1; }
      setDone(n);
    } catch (e) {
      toast.error(n ? `${n}장은 만들었고, 그 뒤에서 멈췄어요. ${(e as Error).message}` : (e as Error).message);
      if (n) setDone(n);
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) (done ? onDone : onClose)(); }}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>결산 분개를 일반전표에 넣을까요?</DialogTitle><DialogDescription>{to} 날짜로 「쓰는 중」 전표 {vouchers.length}장을 만들어요. 장부에는 승인한 뒤에 들어가요.</DialogDescription></DialogHeader>
        {done !== null ? (
          <div className="space-y-2 text-sm"><p className="font-medium">{done}장을 만들었어요.</p><p className="text-muted-foreground">일반전표입력에서 내용을 확인하고 승인을 올려 주세요. 승인 전에는 재무제표에 들지 않아요.</p></div>
        ) : (
          <div className="space-y-3">
            {before > 0 && <Warn>같은 날짜에 이미 만든 결산 전표가 {before}장 있어요. 겹치지 않는지 먼저 봐 주세요.</Warn>}
            {problems.length > 0 && <Warn>{problems.join(" ")}</Warn>}
            {vouchers.map((v) => (
              <section key={v.key} className="rounded-xl border p-3 text-sm">
                <h3 className="font-semibold">{v.title}</h3>
                <ul className="mt-1.5 space-y-0.5">
                  {v.lines.map((l, i) => <li key={i} className="flex items-baseline justify-between gap-2"><span className="min-w-0 [overflow-wrap:anywhere]"><span className={cn("mr-1.5 inline-block w-8 text-xs", l.s === "D" ? "text-sky-700 dark:text-sky-300" : "text-rose-700 dark:text-rose-300")}>{l.s === "D" ? "차변" : "대변"}</span>{chartName(l.k)}{l.m && <span className="ml-1.5 text-xs text-muted-foreground">{l.m}</span>}</span><span className="shrink-0 tabular-nums">{money(l.a)}</span></li>)}
                </ul>
                {v.ask && <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300">세무사에게 확인: {v.ask}</p>}
              </section>
            ))}
          </div>
        )}
        <DialogFooter>
          {done !== null ? <><Button variant="outline" onClick={onDone}>닫기</Button><Button asChild><Link to={entryLink}>일반전표입력으로</Link></Button></>
            : <><Button variant="outline" onClick={onClose} disabled={busy}>취소</Button><Button onClick={run} disabled={busy || problems.length > 0}>{busy ? "만드는 중" : "쓰는 중 전표로 만들기"}</Button></>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 감가상각비 반영: 장부 자산의 그 기간 상각비. 전표는 이미 달마다 생겨 있어 견주기만 하고, 더 적을 금액과 누계액 계정만 받는다 */
function DepDialog({ dep, posted, x, set, chart, canWrite, onClose }: { dep: ReturnType<typeof depFromAssets> | null; posted: number; x: ClosingInput; set: (p: Partial<ClosingInput>) => void; chart: ReturnType<typeof useChart>["chart"]; canWrite: boolean; onClose: () => void }) {
  const gap = dep ? dep.total - posted : 0;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>감가상각비 반영</DialogTitle><DialogDescription>장부 자산에 넣은 자산의 이 기간 상각비예요. 달마다 전표가 저절로 생겨서 따로 넣지 않아도 돼요.</DialogDescription></DialogHeader>
        {!dep ? <p className="text-sm text-muted-foreground">읽는 중이에요.</p> : (
          <div className="space-y-3 text-sm">
            {dep.rows.length === 0 ? <p className="text-muted-foreground">이 기간에 상각할 장부 자산이 없어요.</p> : (
              <ul className="divide-y rounded-xl border">
                {dep.rows.map((r) => <li key={r.id} className="flex items-baseline justify-between gap-2 px-3 py-1.5"><span className="min-w-0 [overflow-wrap:anywhere]">{r.name}<span className="ml-1.5 text-xs text-muted-foreground">{r.category} {r.method}{!r.unset && !r.confirmed ? " (내용연수 확인 전)" : ""}</span></span><span className="shrink-0 tabular-nums">{r.unset ? <span className="text-amber-700 dark:text-amber-300">모름</span> : money(r.amount)}</span></li>)}
                <li className="flex justify-between gap-2 bg-muted/50 px-3 py-1.5 font-semibold"><span>계산한 상각비</span><span className="tabular-nums">{money(dep.total)}</span></li>
                <li className="flex justify-between gap-2 px-3 py-1.5"><span>장부에 이미 적힌 것</span><span className="tabular-nums">{money(posted)}</span></li>
              </ul>
            )}
            {dep.unset > 0 && <Warn>상각 방법을 아직 안 정한 자산이 {dep.unset}개 있어요. 그 자산의 상각비는 알 수 없어 0원으로 치지 않았어요. <Link className="underline" to="/accounting?tab=assets">장부 자산</Link>에서 방법과 내용연수를 정해 주세요.</Warn>}
            {gap !== 0 && <Note>계산한 금액과 장부에 적힌 금액이 {money(Math.abs(gap))} 달라요. 사업자나 지점을 골라 보고 있거나, 전표를 아직 다시 셈하지 않았을 수 있어요. 이 차이를 여기서 전표로 만들지는 않아요.</Note>}
            <div className="rounded-xl border p-3">
              <p className="font-medium">장부 자산에 없는 자산의 상각비 (더 적을 금액)</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <MoneyBox label="더 적을 감가상각비" value={x.dep || null} onChange={(n) => set({ dep: n ?? 0 })} disabled={!canWrite} placeholder="0" className="h-10 rounded-md border bg-background px-3 text-right tabular-nums" />
                <select aria-label="감가상각누계액 계정" className="h-10 rounded-md border bg-background px-2 text-sm" value={x.depAcc} disabled={!canWrite} onChange={(e) => set({ depAcc: e.target.value })}>
                  <option value="">누계액 계정 고르기</option>
                  {DEP_PAIRS.map(([asset, accum]) => <option key={accum} value={accum}>{accum} 감가상각누계액 ({chart?.byCode.get(asset)?.name ?? asset})</option>)}
                </select>
              </div>
            </div>
          </div>
        )}
        <DialogFooter><Button onClick={onClose}>결산반영</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 아직 안 낸 비용 / 미리 낸 비용: 비용 계정과 금액을 줄마다 */
function AccrualDialog({ kind, rows, chart, onSave, onClose }: { kind: "accrued" | "prepaid"; rows: Accrual[]; chart: NonNullable<ReturnType<typeof useChart>["chart"]>; onSave: (rows: Accrual[]) => void; onClose: () => void }) {
  const [list, setList] = useState<Accrual[]>(() => (rows.length ? rows : [{ code: "", amount: 0, memo: "" }]));
  const up = (i: number, p: Partial<Accrual>) => setList((l) => l.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>{kind === "accrued" ? "아직 안 낸 비용 (미지급비용)" : "미리 낸 비용 (선급비용)"}</DialogTitle>
          <DialogDescription>{kind === "accrued" ? "이 기간에 쓴 비용인데 아직 내지 않은 것을 적어요. 차변 비용, 대변 미지급비용으로 만들어요." : "낸 돈 가운데 다음 기간 몫을 적어요. 차변 선급비용, 대변 비용으로 만들어 이 기간 비용에서 빼요."}</DialogDescription></DialogHeader>
        <div className="space-y-2">
          {list.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl border p-2 sm:grid-cols-[1.3fr_1fr_1.2fr_auto]">
              <AccountPick chart={chart} value={r.code} onChange={(code) => up(i, { code })} filter={(a) => a.cls === "expense"} label={`${i + 1}째 줄 비용 계정`} />
              <MoneyBox label={`${i + 1}째 줄 금액`} value={r.amount || null} onChange={(n) => up(i, { amount: n ?? 0 })} placeholder="금액" className="h-10 rounded-md border bg-background px-3 text-right tabular-nums max-sm:col-start-1" />
              <Input aria-label={`${i + 1}째 줄 적요`} placeholder="적요" value={r.memo} maxLength={60} onChange={(e) => up(i, { memo: e.target.value })} className="max-sm:col-start-1" />
              <Button type="button" variant="ghost" size="icon" aria-label={`${i + 1}째 줄 지우기`} className="max-sm:col-start-2 max-sm:row-start-1" onClick={() => setList((l) => l.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setList((l) => [...l, { code: "", amount: 0, memo: "" }])}><Plus className="mr-1 h-4 w-4" />줄 더하기</Button>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>취소</Button><Button onClick={() => onSave(list.filter((r) => r.code || r.amount))}>넣기</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
