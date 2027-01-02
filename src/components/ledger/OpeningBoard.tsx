import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardPaste, Plus, Trash2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Retry, Warn } from "@/components/accounting/AccParts";
import { MoneyInput } from "@/components/bank/BankParts";
import { GL_KEY, whenText } from "@/components/books/booksData";
import { AccountPick, BookBar, BookShell, GuidePanel, GuideSection, Money, PartnerPick, parseMoney, plusZeros, useBookPick, useChart, useOpening, useOpeningSave } from "@/components/ledger/frame";
import type { Chart } from "@/lib/chart";
import { callRpc } from "@/lib/callRpc";
import type { BookLog, OpeningLine } from "@/lib/ledgerBooks";
import { addDays, dayText, openingByClass, openingPayload, openingProblems, openingTotals } from "@/lib/statements";
import { cn } from "@/lib/utils";
import { TrialImportDialog } from "./statements/TrialImportDialog";

/** 화면의 한 줄. code = 계정 번호, 금액은 쉼표가 든 글 */
type Row = { id: number; code: string; p: string; dr: string; cr: string };
type Draft = { rev: number; asOf: string; rows: Omit<Row, "id">[] };
const DRAFT = (company: string) => `books.opening.draft.${company}`;
const readDraft = (company: string): Draft | null => { try { return JSON.parse(sessionStorage.getItem(DRAFT(company)) ?? "null"); } catch { return null; } };
const fmt = (n: number) => (n ? n.toLocaleString("ko-KR") : "");
const blank = (id: number): Row => ({ id, code: "", p: "", dr: "", cr: "" });
const toLine = (r: Pick<Row, "code" | "p" | "dr" | "cr">): OpeningLine => ({ k: r.code ? `acc:${r.code}` : "", p: r.p.trim() || null, dr: parseMoney(r.dr) ?? 0, cr: parseMoney(r.cr) ?? 0 });
const sig = (asOf: string, rows: Pick<Row, "code" | "p" | "dr" | "cr">[]) => JSON.stringify([asOf, rows.filter((r) => r.code || r.dr || r.cr).map((r) => [r.code, r.p.trim(), parseMoney(r.dr) ?? 0, parseMoney(r.cr) ?? 0])]);

/**
 * 기초 잔액: 전산 장부를 시작하기 전부터 있던 예금·재고·외상·대출·자본금을 사업자마다 한 번 넣는다.
 * 손으로 치거나 세무사 시산표를 읽어 채우고, 차변 합 = 대변 합일 때만 저장한다. 저장 전 내용은 이 기기에 잠시 둔다 (탭을 바꿔도 남게)
 */
export function OpeningBoard() {
  const pick = useBookPick(), nav = useNavigate(), company = pick.company && pick.company !== "none" ? pick.company : "";
  const { chart, error: chartError, refetch: chartAgain } = useChart();
  const opening = useOpening(company), save = useOpeningSave();
  const seq = useRef(1), [asOf, setAsOf] = useState(""), [rows, setRows] = useState<Row[]>([]), [base, setBase] = useState(""), [restored, setRestored] = useState(false), [importing, setImporting] = useState(false);
  const data = opening.data, loaded = !!data && data.company_id === company && !!chart;
  const fill = (a: string, list: Omit<Row, "id">[]) => { setAsOf(a); setRows([...list.map((r) => ({ ...r, id: seq.current++ })), ...(list.length ? [] : [blank(seq.current++), blank(seq.current++), blank(seq.current++)])]); };
  // 저장된 값(또는 이 기기에 두었던 쓰던 내용)으로 채운다. 사업자가 바뀌거나 저장 뒤 rev 가 바뀔 때마다
  useEffect(() => {
    if (!loaded) return;
    const saved = data.lines.map((l) => ({ code: chart.codeOf(l.k), p: l.p ?? "", dr: fmt(l.dr), cr: fmt(l.cr) })), d = readDraft(company);
    setBase(sig(data.as_of ?? "", saved));
    if (d && d.rev === data.rev && sig(d.asOf, d.rows) !== sig(data.as_of ?? "", saved)) { fill(d.asOf, d.rows); setRestored(true); }
    else { fill(data.as_of ?? "", saved); setRestored(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 저장된 값이 바뀔 때만 다시 채운다
  }, [loaded, company, data?.rev]);
  const dirty = loaded && sig(asOf, rows) !== base, canWrite = !!data?.can_write;
  useEffect(() => {
    if (!loaded) return;
    try { if (dirty) sessionStorage.setItem(DRAFT(company), JSON.stringify({ rev: data.rev, asOf, rows: rows.map(({ id: _id, ...r }) => r) } satisfies Draft)); else sessionStorage.removeItem(DRAFT(company)); } catch { /* 저장이 막혀도 그대로 */ }
  }, [dirty, loaded, company, data?.rev, asOf, rows]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const lines = useMemo(() => rows.map(toLine), [rows]), totals = openingTotals(lines);
  const startOn = data?.start_on ?? pick.startOn;
  const problems = useMemo(() => (chart ? openingProblems(lines, chart, asOf || null, startOn) : []), [lines, chart, asOf, startOn]);
  const blocks = problems.filter((p) => p.block), bad = new Set(blocks.flatMap((p) => p.rows ?? []));
  const classes = useMemo(() => (chart ? openingByClass(lines, chart).filter((c) => c.n) : []), [lines, chart]);
  const set = (id: number, patch: Partial<Row>) => setRows((l) => l.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const addRow = () => setRows((l) => [...l, blank(seq.current++)]);
  const firstDay = startOn ? addDays(startOn, -1) : null;
  const submit = async () => {
    if (!chart || !data || blocks.length || save.isPending) return;
    try {
      await save.mutateAsync({ p: { company_id: company, rev: data.rev, as_of: asOf, lines: openingPayload(lines, chart) } });
      toast.success("기초 잔액을 저장했어요. 장부와 재무제표에 바로 들어가요.");
    } catch (e) { toast.error((e as Error).message); }
  };
  const clear = async () => {
    if (!data?.as_of || save.isPending || !(await confirmAction("저장된 기초 잔액을 모두 비울까요? 장부와 재무제표의 잔액에서 빠져요.", "discard"))) return;
    try { await save.mutateAsync({ p: { company_id: company, rev: data.rev, as_of: data.as_of, lines: [] } }); toast.success("기초 잔액을 비웠어요."); } catch (e) { toast.error((e as Error).message); }
  };
  const discard = () => { if (!data || !chart) return; try { sessionStorage.removeItem(DRAFT(company)); } catch { /* 그대로 */ } fill(data.as_of ?? "", data.lines.map((l) => ({ code: chart.codeOf(l.k), p: l.p ?? "", dr: fmt(l.dr), cr: fmt(l.cr) }))); setRestored(false); };
  const focusCell = (id: number, col: number) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-open-cell="${id}-${col}"] input, input[data-open-cell="${id}-${col}"]`)?.focus());
  const next = (i: number, col: number) => {
    if (col < 3) return focusCell(rows[i].id, col + 1);
    if (i === rows.length - 1) { const id = seq.current; addRow(); focusCell(id, 0); } else focusCell(rows[i + 1].id, 0);
  };
  const error = (opening.error ?? chartError) as Error | null;

  const sideSum = (cls: string[]) => classes.filter((c) => cls.includes(c.cls)).reduce((n, c) => n + c.dr - c.cr, 0);
  const guide = (
    <GuidePanel field={{ name: "전기이월 (기초 잔액)", help: "기준 날짜가 끝났을 때의 계정 잔액을 넣어요. 자산은 차변, 부채와 자본은 대변에 적어요. 대손충당금과 감가상각누계액은 빼기(−)로 적지 않고 대변에 적어요.", keys: [{ keys: "Enter", label: "다음 칸" }, { keys: "+", label: "000 붙이기" }, { keys: "F2", label: "코드도움" }] }}
      author={data?.saved_at ? { name: data.saved_by_name, at: data.saved_at } : null}>
      <GuideSection title="자산과 부채, 자본">
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-3 pb-2.5 text-[13px] tabular-nums">
          <dt className="text-muted-foreground">자산</dt><dd className="text-right"><Money v={sideSum(["asset"])} tone="minus" /></dd>
          <dt className="text-muted-foreground">부채</dt><dd className="text-right"><Money v={-sideSum(["liability"])} tone="minus" /></dd>
          <dt className="text-muted-foreground">자본</dt><dd className="text-right"><Money v={-sideSum(["equity"])} tone="minus" /></dd>
          <dt className="text-muted-foreground">수익 − 비용</dt><dd className="text-right"><Money v={-sideSum(["income", "expense"])} tone="minus" /></dd>
          <dt className="font-semibold">차변 합 / 대변 합</dt><dd className="text-right font-semibold">{totals.dr.toLocaleString("ko-KR")} / {totals.cr.toLocaleString("ko-KR")}</dd>
          <dt className="font-semibold">차액</dt><dd className={cn("text-right font-semibold", totals.diff ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400")}>{totals.diff ? Math.abs(totals.diff).toLocaleString("ko-KR") : "없음"}</dd>
        </dl>
      </GuideSection>
    </GuidePanel>
  );
  return (
    <BookShell guide={guide} bar={<BookBar pick={pick} period="none" branch={false} needCompany />}
      actions={loaded && canWrite ? [{ key: "trial", label: "시산표 읽어 오기", icon: ClipboardPaste, onClick: () => setImporting(true) }, { key: "save", label: "저장", tone: "primary", disabled: !dirty || blocks.length > 0, why: !dirty ? "바뀐 것이 없어요" : blocks[0]?.text, busy: save.isPending, onClick: () => void submit() }] : undefined}
      more={loaded ? [{ key: "po", label: "거래처별 초기이월로", onClick: () => nav(pick.link("popening")) }, { key: "bs", label: "재무상태표 보기", onClick: () => nav(pick.link("bs")) }] : undefined}>
    <div className="space-y-4">
      <Guide firstDay={firstDay} filled={!!data?.as_of} />
      {!company ? <p className="rounded-2xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">위에서 사업자를 골라 주세요. 기초 잔액은 사업자마다 따로 넣어요.</p>
        : error ? <Retry busy={opening.isFetching} onRetry={() => { void opening.refetch(); chartAgain(); }}>{error.message}</Retry>
        : !loaded ? <Skeleton className="h-72 rounded-2xl" /> : (
          <>
            {data.as_of ? <Note>{dayText(data.as_of)} 잔액으로 저장돼 있어요{data.saved_by_name ? ` (${data.saved_by_name}, ${whenText(data.saved_at)})` : ""}. 고친 뒤 다시 저장하면 그 값으로 바뀌어요.</Note> : <Note>이 사업자는 아직 기초 잔액이 없어요. 다 모이지 않았으면 아는 것만 넣어 두고 나중에 더해도 돼요. 다만 저장은 차변 합과 대변 합이 같아야 해요.</Note>}
            {!canWrite && <Warn>보기만 할 수 있어요. 고치려면 관리자이거나 「회계 전표 입력」 권한이 있어야 해요.</Warn>}
            {restored && <div className="flex flex-wrap items-center gap-2 rounded-xl bg-sky-500/10 px-3 py-2 text-sm text-sky-900 dark:text-sky-200"><span className="min-w-0 flex-1 [word-break:keep-all]">저장하지 않고 두었던 내용을 다시 열었어요.</span><Button type="button" variant="outline" className="h-9 rounded-lg bg-card" onClick={discard}>버리고 저장된 값 보기</Button></div>}

            <Step n={1} title="언제의 잔액인가요" sub="그날이 끝났을 때의 잔액을 넣어요. 시산표에 적힌 날짜와 같아야 해요.">
              <div className="flex flex-wrap items-center gap-2">
                <input type="date" aria-label="기준 날짜" disabled={!canWrite} value={asOf} min={firstDay ?? undefined} onChange={(e) => setAsOf(e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base md:h-9 md:rounded-lg md:text-[13px]" />
                {firstDay && canWrite && asOf !== firstDay && <Button type="button" variant="outline" className="h-11 rounded-xl md:h-9 md:rounded-lg md:text-[13px]" onClick={() => setAsOf(firstDay)}>{dayText(firstDay)}로 (전산 시작 하루 전)</Button>}
              </div>
            </Step>

            <Step n={2} title="계정마다 잔액 넣기" sub="자산은 보통 차변, 부채와 자본은 대변에 적어요. 외상은 거래처를 적으면 거래처별 원장에도 나와요(안 적어도 돼요). 거래처는 여기에 적거나 「거래처별 초기이월」에서 나누거나 한 곳에서만 해요. 대손충당금과 감가상각누계액은 빼기로 적지 않고 대변에 적어요."
              action={canWrite && <Button type="button" variant="outline" className="h-11 gap-1.5 rounded-xl md:h-9 md:rounded-lg md:text-[13px]" onClick={() => setImporting(true)}><ClipboardPaste className="h-4 w-4" />시산표 읽어 오기</Button>}>
              <div role="table" aria-label="기초 잔액 줄" className="overflow-hidden rounded-xl border bg-card">
                <div role="row" className="hidden grid-cols-[2.25rem_minmax(0,1.4fr)_minmax(0,1fr)_9rem_9rem_2.5rem] border-b bg-muted text-xs font-semibold text-muted-foreground md:grid">
                  {["", "Code / 계정과목", "거래처 (선택)", "차변", "대변", ""].map((h, i) => <span key={i} role="columnheader" className={cn("flex h-9 items-center px-2.5", i > 2 && i < 5 && "justify-end")}>{h}</span>)}
                </div>
                {rows.map((r, i) => (
                  <div key={r.id} role="row" className={cn("grid grid-cols-2 gap-2 border-b p-3 last:border-b-0 md:grid-cols-[2.25rem_minmax(0,1.4fr)_minmax(0,1fr)_9rem_9rem_2.5rem] md:gap-0 md:p-0", bad.has(i) && "bg-rose-500/[0.06]")}>
                    <span className="hidden items-center justify-center text-xs tabular-nums text-muted-foreground md:flex">{i + 1}</span>
                    <div role="cell" data-open-cell={`${r.id}-0`} className="col-span-2 md:col-span-1 md:border-l"><AccountPick chart={chart} dense value={r.code} disabled={!canWrite} onChange={(code) => set(r.id, { code })} onEnter={() => next(i, 0)} label={`${i + 1}번째 줄 계정`} className="max-md:[&_input]:h-11 max-md:[&_input]:rounded-xl max-md:[&_input]:border" /></div>
                    <div role="cell" data-open-cell={`${r.id}-1`} className="col-span-2 md:col-span-1 md:border-l"><PartnerPick dense value={r.p} disabled={!canWrite} onChange={(p) => set(r.id, { p })} onEnter={() => next(i, 1)} label={`${i + 1}번째 줄 거래처`} placeholder="거래처 (선택)" className="max-md:[&_input]:h-11 max-md:[&_input]:rounded-xl max-md:[&_input]:border" /></div>
                    <label role="cell" className="md:border-l"><span className="text-xs text-muted-foreground md:hidden">차변</span><Amount id={`${r.id}-2`} label={`${i + 1}번째 줄 차변`} value={r.dr} disabled={!canWrite} onChange={(dr) => set(r.id, { dr, ...(dr ? { cr: "" } : {}) })} onEnter={() => next(i, r.dr ? 3 : 2)} /></label>
                    <label role="cell" className="md:border-l"><span className="text-xs text-muted-foreground md:hidden">대변</span><Amount id={`${r.id}-3`} label={`${i + 1}번째 줄 대변`} value={r.cr} disabled={!canWrite} onChange={(cr) => set(r.id, { cr, ...(cr ? { dr: "" } : {}) })} onEnter={() => next(i, 3)} /></label>
                    <div role="cell" className="col-span-2 flex justify-end md:col-span-1 md:border-l">{canWrite && <Button type="button" variant="ghost" size="icon" aria-label={`${i + 1}번째 줄 지우기`} className="h-9 w-9 text-muted-foreground" onClick={() => setRows((l) => l.filter((x) => x.id !== r.id))}><Trash2 className="h-4 w-4" /></Button>}</div>
                  </div>
                ))}
                {!rows.length && <p className="px-4 py-8 text-center text-sm text-muted-foreground">줄이 없어요. 「줄 더하기」나 「시산표 읽어 오기」로 채워 주세요.</p>}
                {rows.length > 0 && (
                  <div role="row" aria-label="합계와 차액" className="grid grid-cols-2 gap-x-2 border-t bg-primary/5 px-3 py-2 text-sm font-semibold tabular-nums md:grid-cols-[2.25rem_minmax(0,1.4fr)_minmax(0,1fr)_9rem_9rem_2.5rem] md:px-0 md:py-0">
                    <span className="hidden md:block" /><span className="col-span-2 flex items-center md:col-span-2 md:h-9 md:px-2.5">합계{totals.diff !== 0 && <span className="ml-3 font-medium text-rose-700 dark:text-rose-300">차액 <Money v={Math.abs(totals.diff)} /></span>}{totals.diff === 0 && totals.n > 0 && <span className="ml-3 font-medium text-emerald-700 dark:text-emerald-400">차액 없음</span>}</span>
                    <span className="flex items-center justify-between md:h-9 md:justify-end md:border-l md:px-2.5"><span className="text-xs font-normal text-muted-foreground md:hidden">차변</span><Money v={totals.dr} /></span>
                    <span className="flex items-center justify-between md:h-9 md:justify-end md:border-l md:px-2.5"><span className="text-xs font-normal text-muted-foreground md:hidden">대변</span><Money v={totals.cr} /></span>
                  </div>
                )}
              </div>
              {canWrite && <Button type="button" variant="outline" className="h-11 w-full gap-1.5 rounded-xl md:h-9 md:w-auto md:rounded-lg md:text-[13px]" onClick={addRow}><Plus className="h-4 w-4" />줄 더하기</Button>}
            </Step>

            <Step n={3} title="맞는지 확인하기" sub="차변 합과 대변 합이 같아야 해요. 세무사 시산표의 맨 아래 합계와도 견줘 보세요.">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="min-w-0 rounded-xl bg-muted/50 px-2 py-2 [container-type:inline-size]"><p className="text-xs text-muted-foreground">차변 합</p><p className="whitespace-nowrap text-[clamp(0.6875rem,12cqw,1rem)] font-bold"><Money v={totals.dr} /></p></div>
                <div className="min-w-0 rounded-xl bg-muted/50 px-2 py-2 [container-type:inline-size]"><p className="text-xs text-muted-foreground">대변 합</p><p className="whitespace-nowrap text-[clamp(0.6875rem,12cqw,1rem)] font-bold"><Money v={totals.cr} /></p></div>
                <div className={cn("min-w-0 rounded-xl px-2 py-2 [container-type:inline-size]", !totals.n ? "bg-muted/50" : totals.diff ? "bg-rose-500/10" : "bg-emerald-500/10")}><p className="text-xs text-muted-foreground">차액</p><p className={cn("whitespace-nowrap text-[clamp(0.6875rem,12cqw,1rem)] font-bold", totals.diff ? "text-rose-700 dark:text-rose-300" : totals.n ? "text-emerald-700 dark:text-emerald-400" : "")}>{!totals.n ? "-" : totals.diff ? <Money v={totals.diff} /> : "맞아요"}</p></div>
              </div>
              {classes.length > 0 && <p className="text-xs text-muted-foreground tabular-nums [word-break:keep-all]">{classes.map((c) => `${c.label} ${c.n}줄 (차변 ${c.dr.toLocaleString("ko-KR")}, 대변 ${c.cr.toLocaleString("ko-KR")})`).join(" / ")}</p>}
              {totals.n > 0 && <ul className="space-y-1.5">{problems.map((p, i) => <li key={i}>{p.block ? <Warn>{p.text}{p.rows?.length ? ` (${p.rows.slice(0, 6).map((n) => n + 1).join(", ")}번째 줄${p.rows.length > 6 ? " 등" : ""})` : ""}</Warn> : <Note>{p.text}</Note>}</li>)}</ul>}
            </Step>

            {canWrite && (
              <div className="sticky bottom-[calc(4.5rem+var(--sab))] z-10 flex flex-wrap items-center gap-2 rounded-2xl border bg-card/95 p-2 shadow-sm backdrop-blur md:bottom-3">
                <span className="min-w-0 flex-1 px-1 text-sm text-muted-foreground [word-break:keep-all]">{!dirty ? "바뀐 것이 없어요." : blocks.length ? blocks[0].text : "저장하면 장부와 재무제표에 바로 들어가요."}</span>
                {data.as_of && !dirty && <Button type="button" variant="ghost" className="h-11 rounded-xl text-muted-foreground" disabled={save.isPending} onClick={() => void clear()}>모두 비우기</Button>}
                <Button type="button" className="h-11 rounded-xl px-5" disabled={!dirty || blocks.length > 0 || save.isPending} onClick={() => void submit()}>{save.isPending ? "저장하는 중" : "저장"}</Button>
              </div>
            )}
            <History company={company} rev={data.rev} />
            {importing && <TrialImportDialog chart={chart as Chart} hasLines={totals.n > 0} onClose={() => setImporting(false)} onApply={(l, d) => { fill(asOf || d || "", l.map((x) => ({ code: chart.codeOf(x.k), p: "", dr: fmt(x.dr), cr: fmt(x.cr) }))); setImporting(false); toast.success(`${l.length}줄을 채웠어요. 확인한 뒤 「저장」을 눌러 주세요.`); }} />}
          </>
        )}
    </div>
    </BookShell>
  );
}

/** 누가 언제 바꿨는지 (gl_book_history). 금액은 적지 않고 줄 수와 날짜만 */
function History({ company, rev }: { company: string; rev: number }) {
  const log = useQuery({ queryKey: [...GL_KEY, "gl_book_history", "opening", company, rev], enabled: rev > 0, staleTime: 60_000, queryFn: () => callRpc<BookLog[]>("gl_book_history", { p: { what: "opening", ref: company, limit: 20 } }) });
  if (!log.data?.length) return null;
  const n = (v: unknown) => (Array.isArray((v as { lines?: unknown[] } | null)?.lines) ? (v as { lines: unknown[] }).lines.length : 0), day = (v: unknown) => (v as { as_of?: string | null } | null)?.as_of ?? null;
  return (
    <details className="rounded-2xl border bg-card px-4 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center text-muted-foreground">바꾼 기록 {log.data.length}번</summary>
      <ul className="space-y-1 pb-3 text-xs text-muted-foreground">{log.data.map((l) => <li key={l.id}>{whenText(l.at)} {l.actor_name ?? "누군가"}: {n(l.now) ? `${day(l.now) ? `${dayText(day(l.now)!)} 기준 ` : ""}${n(l.now)}줄로 저장` : "비움"}{n(l.was) ? ` (전에는 ${n(l.was)}줄)` : ""}</li>)}</ul>
    </details>
  );
}
function Amount({ id, label, value, onChange, onEnter, disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; onEnter: () => void; disabled?: boolean }) {
  return <div data-open-cell={id} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter(); } else if (e.key === "+" && !disabled) { e.preventDefault(); const n = parseMoney(plusZeros(value)); onChange(n ? n.toLocaleString("ko-KR") : ""); } }}><MoneyInput label={label} value={value} onChange={onChange} disabled={disabled} placeholder="" className="h-11 rounded-xl md:h-9 md:rounded-none md:border-0 md:text-[13px] md:shadow-none md:focus-visible:ring-0 md:focus-visible:bg-primary/[0.06] md:focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))]" /></div>;
}
function Step({ n, title, sub, action, children }: { n: number; title: string; sub: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1"><h2 className="flex items-center gap-2 font-bold"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">{n}</span>{title}</h2><p className="mt-0.5 text-xs text-muted-foreground [word-break:keep-all]">{sub}</p></div>
        {action}
      </div>
      {children}
    </section>
  );
}
/** 무엇을 세무사에게 받아야 하는지. 아직 안 넣었으면 펼쳐 둔다 */
function Guide({ firstDay, filled }: { firstDay: string | null; filled: boolean }) {
  const day = firstDay ? dayText(firstDay) : "전산 장부를 시작하기 하루 전";
  return (
    <details open={!filled} className="rounded-2xl border bg-card px-4 text-sm [word-break:keep-all]">
      <summary className="flex min-h-12 cursor-pointer items-center font-bold">기초 잔액이 무엇이고, 세무사에게 무엇을 받으면 되나요</summary>
      <div className="space-y-2 pb-4 text-muted-foreground">
        <p>전산은 장부를 시작한 날부터의 거래만 알아요. 그 전부터 있던 예금, 재고, 받을 돈, 갚을 돈, 대출, 자본금을 한 번 넣어 주면 재무상태표와 장부의 잔액이 실제와 맞아요. 안 넣어도 다른 화면은 그대로 쓸 수 있어요.</p>
        <p className="font-medium text-foreground">세무사에게 이렇게 부탁해 보세요</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>{day} 기준 합계잔액시산표를 엑셀로 (사업자마다 한 장씩). 가장 중요해요.</li>
          <li>외상매출금과 외상매입금의 거래처별 잔액 명세 (거래처별 원장을 맞출 때 써요)</li>
          <li>고정자산 명세: 건물, 차량, 기계마다 산 값과 감가상각누계액</li>
          <li>차입금 명세: 대출마다 남은 원금</li>
          <li>세무사가 쓰는 계정과목 번호표 (우리 표와 번호가 다르면 「계정과목」에서 맞춰요)</li>
        </ol>
        <p>받은 시산표는 2번의 「시산표 읽어 오기」에 붙여 넣으면 줄이 채워져요. 한 해가 끝난 날(12월 31일)의 표가 아니면 그 해 1월부터의 수익과 비용도 함께 들어 있는데, 그대로 넣으면 돼요.</p>
      </div>
    </details>
  );
}
