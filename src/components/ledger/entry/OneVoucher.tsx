import { confirmAction } from "@/components/ui/confirmAction";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BookmarkPlus, FilePlus2, Keyboard, Lightbulb, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Retry, Warn } from "@/components/accounting/AccParts";
import { MonthNav } from "@/components/books/BooksParts";
import { FilterChips } from "@/components/page/PageParts";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import { MANUAL_STATUS, type ManualStatus, type ManualVoucher } from "@/lib/ledgerBooks";
import { plRange } from "@/lib/profitLoss";
import { saveErrorTitle, useEditKey } from "@/lib/saveKey";
import { cn } from "@/lib/utils";
import {
  addTemplate, blankForm, copyAsNew, diffText, draftProblems, ENTRY_KEYS, entryNotes, fromVoucher, keyAct, presetLines, snapshotOf, submitProblems, summaryOf, templateLines, templateOf, templateProblem, toPayload, totals,
  type EntryForm, type Preset, type Problem, type SaveMode, type Template,
} from "@/lib/voucherEntry";
import { useManualDecide, useManualDelete, useManualList, useManualSave } from "../frame/bookData";
import { BookTable } from "../frame/BookTable";
import type { BookCol } from "../frame/bookCols";
import { Kbd, useBookKeys } from "../frame/shortcuts";
import { useBookPick } from "../frame/useBookPick";
import { useChart } from "../frame/useChart";
import { errorText, findManual, isClosed, isStale, keepPlace, lastPlace, loadTemplates, storeTemplates, takeEdit } from "./entryData";
import { LineGrid, type GridHandle } from "./LineGrid";
import { PresetDialog } from "./PresetDialog";
import { dayText, noText, num, StatusBadge, VoucherDialog } from "./VoucherParts";

const BRANCHES = [{ value: "", label: "공통 (지점 없음)" }, { value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }];
const FIELD = "h-11 w-full min-w-0 rounded-xl border bg-card px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10 md:text-sm";
/** 적던 전표는 탭을 옮겨도 남긴다 (새로 고치면 사라진다) */
let kept: { form: EntryForm; base: string } | null = null;

/**
 * 전표 입력: 전산이 만들지 않는 전표를 직접 친다. 위에 날짜·사업자·지점·적요, 아래 줄 표, 옆(좁으면 아래)에 그 달에 친 전표.
 * 규칙은 src/lib/voucherEntry.ts. 저장은 gl_manual_save 하나로 하고, 승인돼야 장부에 들어간다.
 */
export function OneVoucher() {
  const pick = useBookPick(), { chart, isLoading: chartLoading, error: chartError, refetch: chartRetry } = useChart();
  const today = pick.today, last = useMemo(lastPlace, []);
  // 새 전표의 사업자: 조회 조건에서 고른 것, 지난번에 적은 것, 하나뿐이면 그것
  const firstCompany = pick.company && pick.company !== "none" ? pick.company : pick.companies.some((c) => c.id === last.company) ? last.company! : pick.companies.length === 1 ? pick.companies[0].id : "";
  const [form, setFormState] = useState<EntryForm>(() => kept?.form ?? blankForm(today, firstCompany, pick.branch && pick.branch !== "none" ? pick.branch : last.branch ?? ""));
  const [carried, setCarried] = useState(() => !!kept && kept.base !== snapshotOf(kept.form));
  const [tried, setTried] = useState<SaveMode | null>(null), [presetOpen, setPresetOpen] = useState(false), [keysOpen, setKeysOpen] = useState(false), [tplOpen, setTplOpen] = useState(false);
  const [templates, setTemplates] = useState(loadTemplates), [viewing, setViewing] = useState<ManualVoucher | null>(null);
  const [ym, setYm] = useState(today.slice(0, 7)), [status, setStatus] = useState<ManualStatus | "">("");
  const grid = useRef<GridHandle>(null), saveBtn = useRef<HTMLButtonElement>(null), dateRef = useRef<HTMLInputElement>(null), memoRef = useRef<HTMLInputElement>(null), companyRef = useRef<HTMLSelectElement>(null);
  const latest = useRef(form); latest.current = form;
  const saveKey = useEditKey();

  const [from, to] = plRange(ym, "month");
  const list = useManualList({ from, to, ...(status ? { status } : {}), limit: 300 });
  const save = useManualSave(), decide = useManualDecide(), del = useManualDelete();
  const can = { write: !!list.data?.can_write, approve: !!list.data?.can_approve };
  const busy = save.isPending || decide.isPending || del.isPending;

  const snapshot = snapshotOf(form);
  const guard = useUnsavedGuard({ open: true, snapshot, onClose: () => undefined });
  const dirty = guard.dirty || carried;
  const base = useRef(kept?.base ?? snapshot);
  useEffect(() => { kept = { form, base: base.current }; }, [form]);
  useEffect(() => { if (!dirty) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn); }, [dirty]);
  // 사업자가 하나뿐이면 골라 둔다 (목록을 늦게 읽었을 때)
  useEffect(() => { if (!form.company_id && firstCompany && !form.id) { setFormState((f) => (f.company_id ? f : { ...f, company_id: firstCompany })); base.current = snapshotOf({ ...latest.current, company_id: firstCompany }); guard.markClean(); } }, [firstCompany]); // eslint-disable-line react-hooks/exhaustive-deps

  const setForm = (over: Partial<EntryForm>) => setFormState((f) => ({ ...f, ...over }));
  /** 다른 전표로 바꾸기 (새 전표·고치기·복사). 적던 것이 있으면 먼저 묻는다 */
  const load = useCallback((next: EntryForm, clean: boolean, focus: "date" | "line" = "line") => {
    setFormState(next); setTried(null); setCarried(!clean);
    base.current = clean ? snapshotOf(next) : "";
    if (clean) guard.markClean();
    setTimeout(() => (focus === "date" ? dateRef.current?.focus() : grid.current?.focus(0, "code")), 0);
  }, [guard]);
  const leaveOk = async () => !dirty || await confirmAction("적던 전표가 저장되지 않았어요. 그래도 바꿀까요?", "discard");
  const fresh = (keep = latest.current) => blankForm(keep.d || today, keep.company_id, keep.branch);

  // 다른 화면의 「원본 열기」: ?v=<전표 id> 를 한 번 읽어 그 전표를 보여 주고 주소에서 지운다
  const [params, setParams] = useSearchParams(), wanted = params.get("v");
  useEffect(() => {
    if (!wanted) return;
    setParams((p) => { const n = new URLSearchParams(p); n.delete("v"); return n; }, { replace: true });
    findManual(wanted).then((v) => { if (v) { setYm(v.d.slice(0, 7)); setStatus(""); setViewing(v); } else toast.error("그 전표를 찾을 수 없어요", { description: "지워졌을 수 있어요." }); })
      .catch((e) => toast.error("전표를 열지 못했어요", { description: errorText(e) }));
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  // 승인 탭에서 건넨 전표 열기
  useEffect(() => { if (!chart) return; const v = takeEdit(); if (v) void leaveOk().then((ok) => { if (ok) load(fromVoucher(v, chart), true); }); }, [chart]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx = useMemo(() => (chart ? { chart, today, startOn: pick.startOn, closedThrough: pick.closedThrough } : null), [chart, today, pick.startOn, pick.closedThrough]);
  const t = totals(form.lines);
  const problemsFor = (mode: SaveMode): Problem[] => (!ctx ? [{ text: "계정과목표를 읽는 중이에요" }] : mode === "draft" ? draftProblems(form, ctx) : submitProblems(form, ctx));
  const shown = tried ? problemsFor(tried) : [];
  const notes = ctx ? entryNotes(form, ctx) : [];

  const run = (mode: SaveMode) => {
    if (busy || !can.write || (mode === "approve" && !can.approve)) return;
    const at = document.activeElement as HTMLElement | null, back = () => { if (document.activeElement === document.body) at?.focus?.(); };
    at?.blur?.(); // 치던 칸의 글을 먼저 값으로
    setTimeout(() => {
      const f = latest.current, c = ctx;
      if (!c) return;
      const problems = mode === "draft" ? draftProblems(f, c) : submitProblems(f, c);
      setTried(mode);
      if (problems.length) {
        toast.error(mode === "draft" ? "아직 저장할 수 없어요" : "아직 올릴 수 없어요", { description: problems.slice(0, 4).map((p) => p.text).join("\n") });
        const p = problems[0];
        if (p.col === "d") dateRef.current?.focus(); else if (p.col === "company") companyRef.current?.focus(); else if (p.line !== undefined && p.col) grid.current?.focus(p.line, p.col); else back();
        return;
      }
      save.mutate({ p: toPayload(f, mode, saveKey({ f: snapshotOf(f), mode })) }, {
        onSuccess: (v) => {
          saveKey.done(); keepPlace(f.company_id, f.branch);
          toast.success(`${noText(v)}번 전표를 ${mode === "draft" ? "쓰는 중으로 저장했어요" : mode === "submit" ? "승인 올렸어요" : "승인했어요"}`, { description: mode === "draft" ? "승인을 올려야 장부에 들어가요." : mode === "submit" ? "관리자가 승인하면 장부에 들어가요." : "장부와 재무제표에 들어갔어요." });
          if (v.d.slice(0, 7) !== ym) setYm(v.d.slice(0, 7));
          if (mode === "draft" && chart) load(fromVoucher(v, chart), true); else load(fresh(f), true);
        },
        onError: (e) => {
          back();
          if (isStale(e)) toast.error("그사이 다른 사람이 이 전표를 바꿨어요", { description: "목록에서 다시 열어 주세요. 지금 적은 것은 「복사해서 새로」처럼 새 전표로 남길 수 있어요.", action: { label: "새 전표로 남기기", onClick: () => load({ ...latest.current, id: null, rev: null }, false) } });
          else if (isClosed(e)) { toast.error("마감한 날짜예요", { description: errorText(e) }); dateRef.current?.focus(); }
          else toast.error(saveErrorTitle(e), { description: errorText(e) });
        },
      });
    }, 0);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const act = keyAct(e);
    if (act !== "draft" && act !== "submit" && act !== "approve") return;
    e.preventDefault(); e.stopPropagation();
    run(act === "approve" && !can.approve ? "submit" : act);
  };
  // 칸 밖(빈 곳)에 초점이 있어도 저장 단축키는 듣는다
  useBookKeys({ "Ctrl+S": () => run("draft"), "Ctrl+Enter": () => run("submit"), "Ctrl+Shift+Enter": () => run(can.approve ? "approve" : "submit") }, can.write);
  const next = (to: "company" | "memo" | "line") => (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (to === "company" && !form.company_id) companyRef.current?.focus(); else if (to === "line") grid.current?.focus(0, form.lines[0]?.code ? "amount" : "code"); else memoRef.current?.focus();
  };

  const usePreset = async (p: Preset) => { if (!(await leaveOk())) return; setPresetOpen(false); load({ ...fresh(), lines: presetLines(p) }, false, "date"); };
  const useTemplate = async (tpl: Template) => { if (!(await leaveOk())) return; setPresetOpen(false); load({ ...fresh(), memo: tpl.memo, lines: templateLines(tpl) }, false); };
  const keepTemplates = (l: Template[]) => { setTemplates(l); if (!storeTemplates(l)) toast.error("이 기기에 틀을 두지 못했어요"); };

  const act = {
    edit: async (v: ManualVoucher) => { if (!chart || !(await leaveOk())) return; setViewing(null); load(fromVoucher(v, chart), true); },
    copy: async (v: ManualVoucher) => { if (!chart || !(await leaveOk())) return; setViewing(null); load(copyAsNew(v, chart, today), false, "date"); },
    remove: (v: ManualVoucher) => del.mutate({ p: { id: v.id, rev: v.rev } }, {
      onSuccess: () => { toast.success(`${noText(v)}번 전표를 지웠어요`); setViewing(null); if (latest.current.id === v.id) load(fresh(), true); },
      onError: (e) => toast.error("지우지 못했어요", { description: isStale(e) ? "그사이 다른 사람이 바꿨어요. 목록을 다시 읽었으니 다시 열어 주세요." : errorText(e) }),
    }),
    decide: (v: ManualVoucher, a: "approve" | "reject" | "reopen", reason?: string) => decide.mutate({ p: { id: v.id, rev: v.rev, act: a, reason: reason ?? null } }, {
      onSuccess: () => { toast.success(a === "approve" ? "승인했어요" : a === "reject" ? "돌려보냈어요" : "승인을 풀었어요"); setViewing(null); },
      onError: (e) => toast.error(a === "approve" ? "승인하지 못했어요" : a === "reject" ? "돌려보내지 못했어요" : "승인을 풀지 못했어요", { description: isStale(e) ? "그사이 다른 사람이 바꿨어요. 목록을 다시 읽었으니 다시 열어 주세요." : errorText(e) }),
    }),
  };
  const companyName = (id: string) => pick.companies.find((c) => c.id === id)?.name;
  const cols: BookCol<ManualVoucher>[] = [
    { key: "no", head: "번호", width: "4.75rem", value: (v) => noText(v), card: "sub" },
    { key: "d", head: "날짜", width: "3.5rem", value: (v) => dayText(v.d), card: "sub" },
    { key: "what", head: "내용", grow: true, value: (v) => v.memo || (chart ? summaryOf(v.lines, chart) : ""), cell: (v) => <span className="block truncate" title={chart ? summaryOf(v.lines, chart) : undefined}>{v.memo || (chart ? summaryOf(v.lines, chart) : "")}</span> },
    { key: "co", head: "사업자", width: "9rem", value: (v) => `${companyName(v.company_id) ?? ""}${v.branch ? ` ${v.branch}` : ""}`, card: "hide", cell: (v) => <span className="block truncate">{companyName(v.company_id)}{v.branch ? ` ${v.branch}` : ""}</span> },
    { key: "who", head: "적은 사람", width: "5.5rem", value: (v) => v.created_by_name ?? "", card: "hide" },
    { key: "total", head: "금액", num: true, width: "7.5rem", value: (v) => v.total },
    { key: "status", head: "상태", width: "5.5rem", value: (v) => MANUAL_STATUS[v.status], cell: (v) => <StatusBadge status={v.status} />, card: "sub" },
  ];
  const editing = form.id ? list.data?.rows.find((v) => v.id === form.id) : undefined;
  const primary: SaveMode = can.approve ? "approve" : "submit";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 basis-72"><Note>판매, 매입, 지출, 통장, 급여처럼 다른 화면에서 저장하는 거래는 전표가 저절로 만들어져요. 여기에는 그 밖의 것(결산 정리, 자산 처분, 계정 바로잡기)만 적어요. 같은 거래를 또 적으면 두 번 잡혀요.</Note></div>
        <div className="flex flex-wrap gap-2">
          {can.write && <Button variant="outline" className="h-11 gap-1.5 rounded-xl bg-card" onClick={() => setPresetOpen(true)}><Lightbulb className="h-4 w-4" />무엇을 적나요?</Button>}
          <Button variant="ghost" className="hidden h-11 gap-1.5 rounded-xl md:inline-flex" onClick={() => setKeysOpen(true)}><Keyboard className="h-4 w-4" />단축키</Button>
        </div>
      </div>
      {chartError && <Retry busy={chartLoading} onRetry={chartRetry}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>}

      <div className="space-y-6">
        {/* 적는 곳 */}
        {list.data && !can.write ? (
          <section className="rounded-3xl border bg-card p-4 text-sm text-muted-foreground">전표를 직접 치려면 「전표 입력」 권한이 있어야 해요. 관리자가 계정 관리에서 줄 수 있어요. 적힌 전표는 볼 수 있어요.</section>
        ) : (
          <section aria-label="전표 적기" onKeyDownCapture={keys} className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 flex-1 font-bold">{form.id ? <>전표 {editing ? noText(editing) : ""} 고치는 중 {editing && <StatusBadge status={editing.status} className="ml-1 align-middle" />}</> : "새 전표"}{dirty && <span className="ml-2 text-xs font-normal text-muted-foreground">저장 안 함</span>}</h2>
              <Button variant="ghost" size="sm" className="h-10 gap-1 rounded-xl" disabled={busy} onClick={() => setTplOpen(true)}><BookmarkPlus className="h-4 w-4" />틀로 두기</Button>
              <Button variant="ghost" size="sm" className="h-10 gap-1 rounded-xl" disabled={busy} onClick={async () => { if (await leaveOk()) load(fresh(), true, "date"); }}><FilePlus2 className="h-4 w-4" />새 전표</Button>
            </div>
            {editing?.status === "rejected" && <Warn>돌려보낸 전표예요. 까닭: {editing.reason || "적지 않음"}. 고쳐서 다시 올려 주세요.</Warn>}
            {editing?.status === "waiting" && <Note>승인을 기다리는 전표예요. 고쳐서 저장하면 고친 내용으로 다시 기다려요.</Note>}
            <div className="grid grid-cols-2 gap-2 md:grid-cols-[9.5rem_minmax(0,1fr)_9rem]">
              <label className="space-y-1 text-xs text-muted-foreground">날짜<input ref={dateRef} type="date" value={form.d} max="2999-12-31" disabled={busy} onChange={(e) => setForm({ d: e.target.value })} onKeyDown={next("company")} aria-invalid={shown.some((p) => p.col === "d") || undefined}
                className={cn(FIELD, "text-foreground tabular-nums", shown.some((p) => p.col === "d") && "border-destructive")} /></label>
              <label className="space-y-1 text-xs text-muted-foreground max-md:order-3 max-md:col-span-2">사업자<select ref={companyRef} value={form.company_id} disabled={busy} onChange={(e) => setForm({ company_id: e.target.value })} onKeyDown={next("memo")} aria-invalid={shown.some((p) => p.col === "company") || undefined}
                className={cn(FIELD, "text-foreground", shown.some((p) => p.col === "company") && "border-destructive")}><option value="">사업자를 골라 주세요</option>{pick.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label className="space-y-1 text-xs text-muted-foreground">지점<select value={form.branch} disabled={busy} onChange={(e) => setForm({ branch: e.target.value })} onKeyDown={next("memo")} className={cn(FIELD, "text-foreground")}>{BRANCHES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}</select></label>
              <label className="col-span-2 space-y-1 text-xs text-muted-foreground max-md:order-4 md:col-span-3">적요 (전표 전체의 설명)<input ref={memoRef} type="text" value={form.memo} maxLength={100} disabled={busy} autoComplete="off" placeholder="예: 12월 전기요금 미지급" onChange={(e) => setForm({ memo: e.target.value })} onKeyDown={next("line")} className={cn(FIELD, "text-foreground")} /></label>
            </div>
            {chartLoading ? <Skeleton className="h-40 rounded-2xl" /> : <LineGrid handle={grid} lines={form.lines} chart={chart} disabled={busy} problems={shown} onChange={(lines) => setForm({ lines })} onDone={() => saveBtn.current?.focus()} />}

            <div className="sticky bottom-[calc(4.5rem+var(--sab))] z-10 space-y-2 rounded-2xl border bg-card/95 p-3 shadow-sm backdrop-blur md:bottom-2">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm" aria-live="polite">
                <span>차변 <b className="tabular-nums">{num(t.dr)}</b></span><span>대변 <b className="tabular-nums">{num(t.cr)}</b></span>
                <span className={cn("font-medium", t.balanced ? "text-emerald-700 dark:text-emerald-300" : t.diff ? "text-rose-700 dark:text-rose-300" : "text-muted-foreground")}>{diffText(t)}</span>
              </div>
              {shown.length > 0 && <ul role="alert" className="space-y-0.5 text-xs text-rose-700 dark:text-rose-300">{shown.slice(0, 5).map((p, i) => <li key={i}>{p.text}</li>)}{shown.length > 5 && <li>그 밖에 {shown.length - 5}가지</li>}</ul>}
              {notes.map((n) => <Warn key={n}>{n}</Warn>)}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="h-11 flex-1 rounded-xl" disabled={busy || !can.write} onClick={() => run("draft")}>쓰는 중으로 저장<Kbd className="ml-2 hidden md:inline-flex">Ctrl+S</Kbd></Button>
                {can.approve && <Button variant="outline" className="h-11 flex-1 rounded-xl" disabled={busy} onClick={() => run("submit")}>승인 올리기</Button>}
                <Button ref={saveBtn} className="h-11 flex-1 rounded-xl" disabled={busy || !can.write} onClick={() => run(primary)}>{save.isPending ? "저장 중..." : primary === "approve" ? "바로 승인" : "승인 올리기"}<Kbd className="ml-2 hidden bg-primary-foreground/15 text-primary-foreground md:inline-flex">{primary === "approve" ? "Ctrl+Shift+Enter" : "Ctrl+Enter"}</Kbd></Button>
              </div>
            </div>
          </section>
        )}

        {/* 그 달에 친 전표 */}
        <section aria-label="직접 친 전표 목록" className="min-w-0 space-y-2">
          <div className="flex items-center gap-2"><h2 className="flex-1 font-bold">직접 친 전표</h2><Button variant="ghost" size="icon" className="h-10 w-10" aria-label="목록 다시 읽기" disabled={list.isFetching} onClick={() => void list.refetch()}><RefreshCcw className={cn("h-4 w-4", list.isFetching && "animate-spin")} /></Button></div>
          <MonthNav ym={ym} set={setYm} max="2999-12" />
          <FilterChips<ManualStatus | ""> label="상태" value={status} onChange={setStatus} options={[{ value: "", label: "모두" }, ...(["draft", "waiting", "rejected", "approved"] as ManualStatus[]).map((s) => ({ value: s, label: MANUAL_STATUS[s] }))]} />
          {!!list.data?.waiting && <p className="text-xs text-muted-foreground">승인을 기다리는 전표가 모두 {list.data.waiting}장 있어요. <Link to={pick.link("approve")} className="text-primary underline-offset-2 hover:underline">승인 탭에서 보기</Link></p>}
          <BookTable<ManualVoucher> label="직접 친 전표" cols={cols} rows={list.data?.rows} rowKey={(v) => v.id} loading={list.isLoading} fetching={list.isFetching} error={list.error as Error | null} onRetry={() => void list.refetch()}
            onOpen={setViewing} current={form.id} maxHeight="26rem"
            empty={status ? "이 상태의 전표가 없어요." : "이 달에 직접 친 전표가 없어요. 전산이 만든 전표는 세무·마감의 「전표」에서 볼 수 있어요."} />
        </section>
      </div>

      {chart && <VoucherDialog v={viewing} chart={chart} company={viewing ? companyName(viewing.company_id) : undefined} can={can} busy={busy} act={act} onClose={() => setViewing(null)} />}
      {chart && <PresetDialog open={presetOpen} onClose={() => setPresetOpen(false)} chart={chart} templates={templates} onPreset={usePreset} onTemplate={useTemplate} onDropTemplate={(name) => keepTemplates(templates.filter((x) => x.name !== name))} />}
      <TemplateDialog open={tplOpen} form={form} onClose={() => setTplOpen(false)} onSave={(tpl) => { keepTemplates(addTemplate(templates, tpl)); setTplOpen(false); toast.success(`「${tpl.name}」 틀을 이 기기에 뒀어요`, { description: "「무엇을 적나요?」의 맨 위에서 꺼내 쓸 수 있어요." }); }} />
      <Dialog open={keysOpen} onOpenChange={setKeysOpen}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader className="text-left"><DialogTitle>단축키</DialogTitle><DialogDescription>마우스 없이 전표 한 장을 끝까지 적을 수 있어요.</DialogDescription></DialogHeader>
          <ul className="divide-y text-sm">{ENTRY_KEYS.map((k) => <li key={k.keys} className="flex items-start gap-3 py-2"><span className="w-40 shrink-0"><Kbd>{k.keys}</Kbd></span><span className="min-w-0">{k.does}</span></li>)}</ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** 지금 적은 전표를 자주 쓰는 틀로 (이 기기에만) */
function TemplateDialog({ open, form, onClose, onSave }: { open: boolean; form: EntryForm; onClose: () => void; onSave: (t: Template) => void }) {
  const [name, setName] = useState(""), [amounts, setAmounts] = useState(false);
  useEffect(() => { if (open) { setName(form.memo.slice(0, 30)); setAmounts(false); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = templateProblem(name, form);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-left"><DialogTitle>자주 쓰는 틀로 두기</DialogTitle><DialogDescription>달마다 되풀이하는 전표를 이 기기에 두고 꺼내 써요. 다른 기기에서는 보이지 않아요.</DialogDescription></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!bad) onSave(templateOf(name, form, amounts)); }}>
          <label className="block space-y-1 text-sm">틀 이름<Input autoFocus value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="예: 월말 전기요금" className="h-11 rounded-xl" /></label>
          <label className="flex min-h-11 items-center gap-2 text-sm"><Checkbox checked={amounts} onCheckedChange={(v) => setAmounts(v === true)} />금액도 같이 두기 (달마다 같은 금액일 때)</label>
          {bad && name.trim() && <p className="text-xs text-rose-700 dark:text-rose-300">{bad}</p>}
          <div className="flex gap-2"><Button type="button" variant="outline" className="h-11 flex-1 rounded-xl" onClick={onClose}>취소</Button><Button type="submit" className="h-11 flex-1 rounded-xl" disabled={!!bad}>두기</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
