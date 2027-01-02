import { confirmAction } from "@/components/ui/confirmAction";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lightbulb } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Note, Retry } from "@/components/accounting/AccParts";
import { useUserRole } from "@/hooks/useUserRole";
import { MonthNav } from "@/components/books/BooksParts";
import { GL_KEY, useGlList } from "@/components/books/booksData";
import { VoucherDialog as AutoDialog } from "@/components/books/VoucherBoard";
import {
  afterAmount, autoVoucher, copyRow, dateOf, dayOf, dropRow, fillRow, GUBUN, habitRows, habitText, hasDiff, insertRow, isBlank, isBlankRow, lastDay, modeFor, newRow, newVoucher, nextCol, prevCell, setGubun,
  sheetDraftProblems, sheetOrder, sheetPayload, sheetSnap, sheetSubmitProblems, sheetTotals, sheetVoucher, type AutoVoucher, type Gubun, type SCol, type SheetProblem, type SheetRow, type SheetVoucher,
} from "@/lib/entrySheet";
import { MANUAL_STATUS, type BulkAct, type ManualList, type ManualVoucher } from "@/lib/ledgerBooks";
import { plRange } from "@/lib/profitLoss";
import { cn } from "@/lib/utils";
import { addTemplate, keyAct, presetLines, templateLines, templateProblem, type EntryForm, type Preset, type SaveMode, type Template } from "@/lib/voucherEntry";
import { useManualDecide, useManualDelete, useManualList, useManualSave } from "../frame/bookData";
import { BookShell, type ShellAction } from "../frame/BookShell";
import { GuidePanel, GuideSection, type GuideField } from "../frame/GuidePanel";
import { BOOK_KEYS, Kbd } from "../frame/shortcuts";
import { useBookPick } from "../frame/useBookPick";
import { useChart } from "../frame/useChart";
import { bulkManual, errorText, findManual, isClosed, isStale, keepAuto, keepPlace, keepShowAuto, lastPlace, loadAuto, loadShowAuto, loadTemplates, partnerCard, storeTemplates, takeEdit } from "./entryData";
import { PresetDialog } from "./PresetDialog";
import { DateDialog, DupDialog, KeysDialog, TemplateDialog } from "./SheetDialogs";
import { AutoRows, SHEET_GRID, VoucherRows, type SheetApi } from "./SheetCells";
import { noText, num, VoucherDialog } from "./VoucherParts";

type Cur = { key: string; row: number; col: SCol };
type State = { locals: Record<string, SheetVoucher>; news: string[]; session: string[] };
const BRANCHES = [{ value: "", label: "공통" }, { value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }];
const AUTO_LABEL: Record<SaveMode, string> = { draft: "쓰는 중으로 저장", submit: "승인 올리기", approve: "바로 승인" };
const SELECT = "h-9 min-w-0 rounded-[8px] border bg-card px-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const MAX_AUTO = 400;
/** 적던 것은 탭을 옮겨도 남긴다 (새로 고치면 사라진다) */
let kept: { who: string | null; ym: string; company: string; st: State } | null = null;

/**
 * 일반전표입력: 한 달 표에 이어서 줄로 친다. 열은 □ 일 번호 구분 계정과목 거래처 적요 차변(출금) 대변(입금).
 * 같은 일·번호가 한 전표이고, 차·대가 맞으면 저절로 저장하고 다음 전표로 넘어간다. 차액이 남은 채 다른 전표로 가면 「쓰는 중」으로 남는다.
 * 규칙은 src/lib/entrySheet.ts, 저장은 gl_manual_save 그대로 (rev, client_key). 승인돼야 장부에 들어간다.
 */
export function MonthSheet() {
  const pick = useBookPick(), { chart, isLoading: chartLoading, error: chartError, refetch: chartRetry } = useChart();
  const { userId } = useUserRole();
  if (kept && kept.who !== (userId ?? null)) kept = null; // 다른 사람이 로그인했으면 적던 것을 잇지 않는다
  const qc = useQueryClient(), today = pick.today, last = useMemo(lastPlace, []);
  const firstCompany = pick.company && pick.company !== "none" ? pick.company : pick.companies.some((c) => c.id === last.company) ? last.company! : pick.companies[0]?.id ?? "";
  const [ym, setYmState] = useState(kept?.ym ?? today.slice(0, 7)), [company, setCompanyState] = useState(kept?.company ?? ""), [branch, setBranch] = useState(pick.branch && pick.branch !== "none" ? pick.branch : last.branch ?? "");
  const [st, setSt] = useState<State>(() => kept?.st ?? { locals: {}, news: [], session: [] }), [cur, setCurState] = useState<Cur | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({}), [saving, setSaving] = useState<Set<string>>(new Set()), [tried, setTried] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set()), [auto, setAuto] = useState<SaveMode>(loadAuto), [showAuto, setShowAuto] = useState(loadShowAuto), [diffOnly, setDiffOnly] = useState(false);
  const [dialog, setDialog] = useState<null | "preset" | "keys" | "dup" | "template" | { bulk: "move" | "copy" }>(null), [viewing, setViewing] = useState<ManualVoucher | null>(null), [autoOpen, setAutoOpen] = useState<string | null>(null);
  const [templates, setTemplates] = useState(loadTemplates), [busy, setBusy] = useState(false);
  useEffect(() => { if (!company && firstCompany) setCompanyState(firstCompany); }, [company, firstCompany]);

  const [from, to] = plRange(ym, "month"), listArgs = useMemo(() => ({ from, to, company, limit: 3000 }), [from, to, company]);
  const list = useManualList(listArgs, !!company), autoList = useGlList({ from, to, company, limit: MAX_AUTO + 200 }, showAuto && !!company);
  const save = useManualSave(), del = useManualDelete(), decide = useManualDecide();
  const can = useMemo(() => ({ write: !!list.data?.can_write, approve: !!list.data?.can_approve }), [list.data?.can_write, list.data?.can_approve]);
  const ctx = useMemo(() => (chart ? { chart, today, startOn: pick.startOn, closedThrough: pick.closedThrough } : null), [chart, today, pick.startOn, pick.closedThrough]);
  const place = useMemo(() => ({ company_id: company, branch }), [company, branch]);

  /* ── 보이는 전표 ── */
  const cache = useRef(new Map<string, { m: ManualVoucher; v: SheetVoucher }>());
  useEffect(() => { cache.current.clear(); }, [chart, can]);
  const saved = useMemo(() => {
    if (!chart || !list.data) return [] as SheetVoucher[];
    // 부가세 칸이 있는 전표는 매입매출전표입력의 것이라 이 표에는 보이지 않는다
    return list.data.rows.filter((m) => !m.vat).map((m) => { const c = cache.current.get(m.id); if (c && (c.m === m || (c.m.rev === m.rev && c.m.status === m.status && c.m.closed === m.closed && c.m.updated_at === m.updated_at))) return c.v; const v = sheetVoucher(m, chart, can); cache.current.set(m.id, { m, v }); return v; });
  }, [list.data, chart, can]);
  const byId = useMemo(() => new Map((list.data?.rows ?? []).map((m) => [m.id, m])), [list.data]);
  const autos = useMemo(() => (showAuto && chart ? (autoList.data?.rows ?? []).filter((g) => g.kind !== "manual").slice(0, MAX_AUTO).map((g) => autoVoucher(g, chart)) : []), [showAuto, autoList.data, chart]);
  const autoById = useMemo(() => new Map((autoList.data?.rows ?? []).map((g) => [`a:${g.id}`, g])), [autoList.data]);
  const manual = useMemo(() => saved.map((v) => st.locals[v.key] ?? v), [saved, st.locals]);
  const all = useMemo(() => {
    const body = sheetOrder<SheetVoucher | AutoVoucher>([...(diffOnly ? manual.filter(hasDiff) : manual), ...(diffOnly ? [] : autos)], st.session);
    return [...body, ...st.news.map((k) => st.locals[k]).filter(Boolean)];
  }, [manual, autos, st.session, st.news, st.locals, diffOnly]);
  const isAuto = (v: SheetVoucher | AutoVoucher): v is AutoVoucher => v.key.startsWith("a:");
  const flat = useMemo(() => all.flatMap((v) => v.rows.map((_, row) => ({ key: v.key, row }))), [all]);

  const ref = useRef({ st, cur, all, flat, ym, ctx, auto, can, place, saved, chart, checked, byId });
  ref.current = { st, cur, all, flat, ym, ctx, auto, can, place, saved, chart, checked, byId };
  const find = (key: string) => ref.current.all.find((v) => v.key === key);
  const sheetOf = (key: string): SheetVoucher | undefined => { const v = find(key); return v && !v.key.startsWith("a:") ? (v as SheetVoucher) : undefined; };
  useEffect(() => { kept = { who: userId ?? null, ym, company, st }; }, [userId, ym, company, st]);
  const dirtyCount = Object.values(st.locals).filter((v) => !isBlank(v)).length;
  useEffect(() => { if (!dirtyCount) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn); }, [dirtyCount]);

  // 맨 아래에는 언제나 빈 새 전표 한 줄이 있다
  useEffect(() => {
    if (!company || !can.write) return;
    const tail = st.locals[st.news[st.news.length - 1]];
    if (tail && isBlank(tail)) return;
    const v = newVoucher(0, place, 3);
    setSt((s) => ({ ...s, locals: { ...s.locals, [v.key]: v }, news: [...s.news, v.key] }));
  }, [st.news, st.locals, company, can.write, place]);

  /* ── 칸 옮기기 ── */
  const cells = useRef(new Map<string, HTMLElement>()), want = useRef<string | null>(null), box = useRef<HTMLDivElement>(null), inside = useRef(false);
  useLayoutEffect(() => {
    // want = 초점을 둘 칸의 이름. 그 칸이 지금 칸(cur)이 된 그림에서만 옮긴다 (저장 뒤 전표 열쇠가 바뀌는 사이에 옛 칸으로 가지 않게)
    if (!cur || want.current !== idOf(cur)) return;
    const el = cells.current.get(`${cur.key}:${cur.row}:${cur.col}`) ?? cells.current.get(`${cur.key}:${cur.row}:*`);
    if (!el) return;
    want.current = null;
    if (document.activeElement !== el) { el.focus(); if (el instanceof HTMLInputElement) el.select(); }
    el.scrollIntoView?.({ block: "nearest" });
  });
  const idOf = (c: Cur) => `${c.key}:${c.row}:${c.col}`;
  /** 지금 칸에 초점을 다시 둔다 (저장한 뒤, 되돌린 뒤) */
  const refocus = (c: Cur) => { want.current = idOf(c); setCurState({ ...c }); };
  const setCur = (next: Cur | null, focus: boolean) => {
    const prev = ref.current.cur;
    want.current = focus && next ? idOf(next) : null;
    if (prev?.key === next?.key && prev?.row === next?.row && prev?.col === next?.col) { if (focus) setCurState(next ? { ...next } : null); return; }
    setCurState(next);
    if (prev && prev.key !== next?.key) void commit(prev.key);
  };
  const go = (key: string, row: number, col: SCol) => { const v = ref.current.st.locals[key] ?? find(key); if (!v) return; const r = Math.min(Math.max(row, 0), v.rows.length - 1); setCur({ key, row: r, col: r > 0 && col === "day" ? "g" : col }, true); };
  const moveRow = (step: number) => {
    const c = ref.current.cur; if (!c) return;
    const i = ref.current.flat.findIndex((f) => f.key === c.key && f.row === c.row), t = ref.current.flat[i + step];
    if (t) go(t.key, t.row, c.col);
  };

  /* ── 고치기 ── */
  const patch = (key: string, fn: (v: SheetVoucher) => SheetVoucher) => {
    const base = ref.current.st.locals[key] ?? ref.current.saved.find((v) => v.key === key);
    if (!base || base.lock) return;
    const next = fn(base);
    ref.current.st = { ...ref.current.st, locals: { ...ref.current.st.locals, [key]: next } };
    setSt((s) => ({ ...s, locals: { ...s.locals, [key]: fn(s.locals[key] ?? base) } }));
    setErrors((e) => { if (!e[key]) return e; const n = { ...e }; delete n[key]; return n; });
  };
  const now = (key: string) => ref.current.st.locals[key] ?? ref.current.saved.find((v) => v.key === key);
  const prevDay = (key: string) => { const list = ref.current.all, i = list.findIndex((v) => v.key === key); for (let j = i - 1; j >= 0; j--) { const v = list[j]; if (!v.key.startsWith("a:") && v.day) return v.day; } return ref.current.ym === today.slice(0, 7) ? Number(today.slice(8, 10)) : 0; };

  /* ── 저장 ── */
  const keys = useRef(new Map<string, { snap: string; id: string }>()), inFlight = useRef(new Set<string>());
  const clientKey = (v: SheetVoucher) => { const snap = sheetSnap(v), k = keys.current.get(v.key); if (k && k.snap === snap) return k.id; const id = crypto.randomUUID(); keys.current.set(v.key, { snap, id }); return id; };
  const setErr = (key: string, text: string | null) => setErrors((e) => { if ((e[key] ?? null) === text) return e; const n = { ...e }; if (text) n[key] = text; else delete n[key]; return n; });
  const drop = (key: string) => setSt((s) => { if (!s.locals[key]) return s; const locals = { ...s.locals }; delete locals[key]; return { ...s, locals }; });
  /** 전표 하나 저장. want = auto: 맞으면 고른 방식으로, 아니면 쓰는 중으로 조용히. 그 밖에는 누른 방식으로 하고 문제를 알린다 */
  const commit = useCallback(async (key: string, wantMode: SaveMode | "auto" = "auto"): Promise<boolean> => {
    const { st: s, ym: month, ctx: c, auto: a, can: cn_ } = ref.current, explicit = wantMode !== "auto", server = ref.current.saved.find((x) => x.key === key);
    const v = s.locals[key] ?? (explicit && wantMode !== "draft" && server && !server.lock ? server : undefined);
    if (!v || inFlight.current.has(key)) return !v;
    if (!v.id && isBlank(v)) return true;
    if (server && sheetSnap(v) === sheetSnap(server) && (!explicit || (wantMode === "draft"))) { drop(key); return true; }
    if (!c) return false;
    const mode = explicit ? (wantMode === "approve" && !cn_.approve ? "submit" : wantMode) : modeFor(v, month, c, a, cn_);
    const problems = mode === "draft" ? sheetDraftProblems(v, month, c) : sheetSubmitProblems(v, month, c);
    if (problems.length) {
      setErr(key, problems[0].text);
      if (explicit) { setTried(key); toast.error(mode === "draft" ? "아직 저장할 수 없어요" : "아직 올릴 수 없어요", { description: problems.slice(0, 4).map((p) => p.text).join("\n") }); const p = problems[0]; if (p.row !== undefined && p.col) go(key, p.row, p.col); }
      return false;
    }
    const sent = sheetSnap(v), wasNew = !v.id;
    inFlight.current.add(key); setSaving((x) => new Set(x).add(key));
    try {
      const m = await save.mutateAsync({ p: sheetPayload(v, month, mode, wasNew ? clientKey(v) : undefined) });
      qc.setQueryData<ManualList>([...GL_KEY, "gl_manual_list", { p: listArgs }], (old) => (old ? { ...old, rows: old.rows.some((r) => r.id === m.id) ? old.rows.map((r) => (r.id === m.id ? m : r)) : [...old.rows, m] } : old));
      keepPlace(v.company_id, v.branch); keys.current.delete(key);
      setSt((x) => {
        const mine = x.locals[key], locals = { ...x.locals }; delete locals[key];
        if (mine && sheetSnap(mine) !== sent) locals[m.id] = { ...mine, key: m.id, id: m.id, rev: m.rev, no: m.no, status: m.status };
        return { locals, news: x.news.filter((k) => k !== key), session: wasNew && !x.session.includes(m.id) ? [...x.session, m.id] : x.session };
      });
      setErr(key, null); setTried((t) => (t === key ? null : t));
      const at = ref.current.cur;
      if (at?.key === key) { const next = { ...at, key: m.id }; if (inside.current || explicit) refocus(next); else setCurState(next); }
      if (explicit) toast.success(`${noText(m)}번 전표를 ${mode === "draft" ? "쓰는 중으로 저장했어요" : mode === "submit" ? "승인 올렸어요" : "승인했어요"}`);
      else if (v.status === "waiting" && mode === "draft") toast.message(`${noText(m)}번 전표에 차액이 있어 쓰는 중으로 내렸어요`);
      return true;
    } catch (e) {
      setErr(key, errorText(e));
      if (isStale(e)) toast.error("그사이 다른 사람이 이 전표를 바꿨어요", { description: "Esc 로 내가 고친 것을 버리면 바뀐 전표가 보여요." });
      else if (isClosed(e)) toast.error("마감한 날짜예요", { description: errorText(e) });
      else if (explicit) toast.error("저장하지 못했어요", { description: errorText(e) });
      return false;
    } finally { inFlight.current.delete(key); setSaving((x) => { const n = new Set(x); n.delete(key); return n; }); }
  }, [save, qc, listArgs]); // eslint-disable-line react-hooks/exhaustive-deps
  const commitAll = async () => { for (const k of Object.keys(ref.current.st.locals)) await commit(k); };

  /* ── 줄이 부르는 일 ── */
  const api = useRef<SheetApi>(null as unknown as SheetApi);
  api.current = {
    reg: (key, row, col) => (el) => { const id = `${key}:${row}:${col}`; if (el) cells.current.set(id, el); else if (cells.current.get(id) && !document.contains(cells.current.get(id)!)) cells.current.delete(id); },
    edit: (key, row, over) => patch(key, (v) => ({ ...v, rows: v.rows.map((r, i) => (i === row ? { ...r, ...over } : r)) })),
    setDay: (key, text) => {
      const day = text.trim() ? dayOf(text, ref.current.ym) : prevDay(key);
      if (!day) return false;
      if (now(key)?.day !== day) patch(key, (v) => ({ ...v, day }));
      return true;
    },
    setG: (key, row, g) => {
      const v = now(key); if (!v) return;
      const rows = setGubun(v.rows, row, g);
      if (rows) { patch(key, (x) => ({ ...x, rows })); go(key, rows.length === 1 ? 0 : row, "code"); return; }
      // 대체 전표 안에서 출금·입금을 누르면: 새 전표의 마지막 빈 줄일 때만 그 줄을 떼어 새 전표로 만든다
      if (v.id || row !== v.rows.length - 1 || !isBlankRow(v.rows[row])) { toast.message("출금과 입금은 한 줄이 한 전표예요", { description: "이 전표는 차변과 대변으로 적는 전표라 3, 4 를 써 주세요." }); return; }
      const fresh = { ...newVoucher(v.day, { company_id: v.company_id, branch: v.branch }, g) };
      setSt((s) => { const locals = { ...s.locals, [key]: { ...(s.locals[key] ?? v), rows: v.rows.slice(0, -1) }, [fresh.key]: fresh }, at = s.news.indexOf(key); return { ...s, locals, news: at >= 0 ? [...s.news.slice(0, at + 1), fresh.key, ...s.news.slice(at + 1)] : [fresh.key, ...s.news] }; });
      setCur({ key: fresh.key, row: 0, col: "code" }, true);
    },
    enter: (key, row, col) => {
      const v = now(key); if (!v) return;
      if (col !== "amount") { go(key, row, nextCol(col)); return; }
      const step = afterAmount(v.rows, row);
      if (step.rows !== v.rows) patch(key, (x) => ({ ...x, rows: step.rows }));
      if (step.to !== "done") { go(key, step.to.row, step.to.col); return; }
      // 전표가 끝났다: 다음 전표의 일 칸으로 (맨 아래면 새 전표). 새 전표는 같은 날, 출금·입금은 같은 구분으로 이어 적는다
      const list = ref.current.all, next = list[list.findIndex((x) => x.key === key) + 1];
      if (next && !next.key.startsWith("a:") && (next as SheetVoucher).status === "new" && isBlank(next as SheetVoucher)) {
        const g: Gubun = GUBUN[v.rows[0].g].cash ? v.rows[0].g : 3;
        setSt((s) => ({ ...s, locals: { ...s.locals, [next.key]: { ...(s.locals[next.key] as SheetVoucher), day: v.day, company_id: v.company_id, branch: v.branch, rows: [newRow(g)] } } }));
        setCur({ key: next.key, row: 0, col: "day" }, true);
      } else if (next) setCur({ key: next.key, row: 0, col: "day" }, true);
      else void commit(key);
    },
    fill: (key, row) => { const v = now(key); if (!v) return; const rows = fillRow(v.rows, row); if (rows !== v.rows) patch(key, (x) => ({ ...x, rows })); go(key, row, "amount"); },
    go,
    check: (key, on) => setChecked((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; }),
    open: (key) => { if (key.startsWith("a:")) setAutoOpen(key); else { const m = ref.current.byId.get(key); if (m) setViewing(m); } },
  };

  /* ── 키 ── */
  const ime = useRef<EventTarget | null>(null), imeAt = useRef(0);
  /** 칸 → 어느 전표의 몇째 줄 무슨 칸인지. 열쇠에 「:」가 들 수 있어 뒤에서부터 자른다 */
  const cellOf = (t: EventTarget | null): Cur | null => {
    for (const [id, el] of cells.current) if (el === t) { const b = id.lastIndexOf(":"), a = id.lastIndexOf(":", b - 1), col = id.slice(b + 1); return { key: id.slice(0, a), row: Number(id.slice(a + 1, b)), col: (col === "*" ? "day" : col) as SCol }; }
    return null;
  };
  const mine = (t: EventTarget | null) => !!box.current?.contains(t as Node | null); // 코드도움 창은 React 로는 표 안이지만 화면으로는 밖이다
  const keysCapture = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement, c = ref.current.cur;
    if (!mine(t)) return;
    // 한글을 조합하던 중의 Enter·Tab: 조합이 끝난 다음에 한 번 더 누른 것으로 친다 (두 번 누르지 않게)
    // 윈도우 크롬은 조합 중의 키를 key "Process" 로 알려 주므로 code 로 본다
    const k = e.key === "Process" || e.key === "Unidentified" ? e.nativeEvent.code.replace("Numpad", "") : e.key;
    if (e.nativeEvent.isComposing) { if (k === "Enter" || k === "Tab") { if (k === "Tab") e.preventDefault(); ime.current = t; } return; }
    if (k === "Enter" && e.isTrusted && Date.now() - imeAt.current < 80) { e.preventDefault(); e.stopPropagation(); return; } // 조합을 끝낸 Enter 가 한 번 더 오는 브라우저
    if (!c || e.altKey) return;
    const lockedHere = (() => { const v = find(c.key); return !v || v.key.startsWith("a:") || !!(v as SheetVoucher).lock; })();
    if (lockedHere && e.key === "Tab") { e.preventDefault(); e.stopPropagation(); moveRow(e.shiftKey ? -1 : 1); return; }
    const combo = t.getAttribute("role") === "combobox", listOpen = combo && t.getAttribute("aria-expanded") === "true" && !!document.getElementById(t.getAttribute("aria-controls") ?? "")?.querySelector("[role=option]");
    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); t.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, shiftKey: e.shiftKey })); return; }
    if (e.key === "Enter" && e.shiftKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); const to = prevCell(c.row, c.col); go(c.key, to.row, to.col); return; }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.ctrlKey && !e.metaKey && !e.shiftKey && !listOpen) { e.preventDefault(); e.stopPropagation(); moveRow(e.key === "ArrowDown" ? 1 : -1); return; }
  };
  const keysDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.defaultPrevented || !mine(e.target)) return;
    const c = ref.current.cur; if (!c) return;
    const v = find(c.key); if (!v) return;
    if (v.key.startsWith("a:") || (v as SheetVoucher).lock) { if (e.key === "Enter") { e.preventDefault(); api.current.open(c.key); } return; }
    const sv = v as SheetVoucher;
    if (e.altKey && /^[1-3]$/.test(e.key)) { const h = habits[Number(e.key) - 1]; if (h && chart) { e.preventDefault(); applyHabit(sv, c.row, h.lines); } return; }
    if (e.key === "Escape") {
      if (!ref.current.st.locals[c.key]) return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.(); // 칸에 치던 글도 버린다
      if (sv.id) { drop(c.key); setErr(c.key, null); refocus({ key: c.key, row: 0, col: c.col }); }
      else { patch(c.key, (x) => ({ ...x, rows: [newRow(x.rows[0]?.g ?? 3)] })); go(c.key, 0, "day"); }
      toast.message(sv.id ? "고치던 것을 버렸어요" : "적던 전표를 비웠어요"); return;
    }
    const act = keyAct(e);
    if (!act || act === "up" || act === "down") return;
    e.preventDefault(); e.stopPropagation();
    if (act === "insert") { const rows = insertRow(sv.rows, c.row); if (rows !== sv.rows) { patch(c.key, (x) => ({ ...x, rows })); setTimeout(() => go(c.key, c.row + 1, "g"), 0); } }
    else if (act === "copy") { const rows = copyRow(sv.rows, c.row); if (rows !== sv.rows) { patch(c.key, (x) => ({ ...x, rows })); setTimeout(() => go(c.key, c.row + 1, "amount"), 0); } }
    else if (act === "remove") removeRow(sv, c.row);
    else if (act === "fill") api.current.fill(c.key, c.row);
    else { (document.activeElement as HTMLElement | null)?.blur?.(); setTimeout(() => void commit(c.key, act).then((ok) => { if (!ok && !want.current && ref.current.cur) refocus(ref.current.cur); }), 0); }
  };
  const removeRow = async (v: SheetVoucher, row: number) => {
    if (v.rows.length > 1) { patch(v.key, (x) => ({ ...x, rows: dropRow(x.rows, row) })); setTimeout(() => go(v.key, Math.min(row, v.rows.length - 2), row === 0 ? "day" : "g"), 0); return; }
    if (!v.id) { patch(v.key, (x) => ({ ...x, rows: dropRow(x.rows, 0) })); setTimeout(() => go(v.key, 0, "day"), 0); return; }
    const m = byId.get(v.id);
    if (!m || !(await confirmAction(`${noText(m)}번 전표를 지울까요? 지우면 되살릴 수 없어요.`, "delete"))) return;
    const i = ref.current.flat.findIndex((f) => f.key === v.key), t = ref.current.flat.find((f, j) => j > i && f.key !== v.key) ?? ref.current.flat[i - 1];
    del.mutate({ p: { id: m.id, rev: m.rev } }, { onSuccess: () => { drop(v.key); toast.success(`${noText(m)}번 전표를 지웠어요`); if (t) go(t.key, t.row, "day"); }, onError: (e) => toast.error("지우지 못했어요", { description: errorText(e) }) });
  };

  /* ── 자동분개 추천: 지금 줄의 거래처가 지난번에 어떻게 적혔는지 ── */
  const active = cur ? (all.find((v) => v.key === cur.key) as SheetVoucher | AutoVoucher | undefined) : undefined, activeSheet = active && !isAuto(active) ? active : undefined;
  const partnerName = activeSheet?.rows[cur!.row]?.partner.trim() ?? "";
  const card = useQuery({ queryKey: [...GL_KEY, "gl_partner_card", partnerName, company], enabled: partnerName.length >= 2 && (cur?.col === "partner" || cur?.col === "memo" || cur?.col === "code" || cur?.col === "amount"), staleTime: 60_000, retry: false, queryFn: () => partnerCard(partnerName, company) });
  const habits = useMemo(() => (activeSheet && !activeSheet.lock && partnerName.length >= 2 ? (card.data?.habits ?? []).slice(0, 3) : []), [card.data, activeSheet, partnerName]);
  const applyHabit = (v: SheetVoucher, row: number, lines: ManualVoucher["lines"]) => {
    if (!chart) return;
    const r = v.rows[row], rows = habitRows(lines, chart, r.partner, r.memo);
    patch(v.key, (x) => ({ ...x, rows })); setTimeout(() => go(v.key, 0, "amount"), 0);
  };

  /* ── 달·사업자 바꾸기, 틀, 여러 장 ── */
  const leave = async () => { await commitAll(); const left = Object.values(ref.current.st.locals).filter((v) => !isBlank(v)); return !left.length || await confirmAction(`저장하지 못한 전표가 ${left.length}장 있어요. 버리고 넘어갈까요?`, "discard"); };
  const reset = () => { setSt({ locals: {}, news: [], session: [] }); ref.current.st = { locals: {}, news: [], session: [] }; setCurState(null); setErrors({}); setChecked(new Set()); cache.current.clear(); };
  const setYm = async (next: string) => { if (next === ym || !(await leave())) return; reset(); setYmState(next); };
  const setCompany = async (next: string) => { if (next === company || !(await leave())) return; reset(); setCompanyState(next); };
  const tail = () => ref.current.st.locals[ref.current.st.news[ref.current.st.news.length - 1]];
  const fillTail = (rows: SheetRow[]) => { const t = tail(); if (!t) return; patch(t.key, (x) => ({ ...x, rows })); setDialog(null); setTimeout(() => go(t.key, 0, "day"), 50); };
  const applyPreset = (p: Preset) => fillTail(presetLines(p).map((l) => newRow(p.group === "결산" ? (l.s === "D" ? 5 : 6) : l.s === "D" ? 3 : 4, { code: l.code, hint: l.hint })));
  const applyTemplate = (t: Template) => fillTail(templateLines(t).map((l) => newRow(l.s === "D" ? 3 : 4, { code: l.code, partner: l.partner, memo: l.memo, amount: l.amount })));
  const keepTemplates = (l: Template[]) => { setTemplates(l); if (!storeTemplates(l)) toast.error("이 기기에 틀을 두지 못했어요"); };
  const formOf = (v: SheetVoucher | undefined): EntryForm => ({ id: null, rev: null, d: "", company_id: company, branch, memo: v?.rows.find((r) => r.memo)?.memo ?? "", lines: (v?.rows ?? []).filter((r) => !GUBUN[r.g].cash).map((r) => ({ id: r.id, s: GUBUN[r.g].side, code: r.code, partner: r.partner, memo: r.memo, amount: r.amount })) });
  const picked = useMemo(() => [...checked].map((k) => byId.get(k)).filter((m): m is ManualVoucher => !!m), [checked, byId]);
  const bulk = async (act: BulkAct, d?: string) => {
    if (!picked.length || busy) return;
    if (act === "delete" && !(await confirmAction(`고른 ${picked.length}장을 지울까요? 승인된 전표는 건너뛰어요. 지우면 되살릴 수 없어요.`, "delete"))) return;
    if (act === "approve" && !(await confirmAction(`고른 ${picked.length}장을 승인할까요? 승인하면 장부와 재무제표에 들어가요.`))) return;
    setBusy(true);
    try {
      await commitAll();
      const r = await bulkManual(act, picked, d), word = { move: "옮겼어요", copy: "베꼈어요", delete: "지웠어요", submit: "승인 올렸어요", approve: "승인했어요" }[act];
      const why = r.skipped.slice(0, 3).map((s) => { const m = byId.get(s.id); return `${m ? noText(m) : ""}번: ${s.why}`; }).join("\n");
      if (r.skipped.length) toast.error(`${r.done}장을 ${word}. ${r.skipped.length}장은 못 했어요`, { description: why, duration: 10_000 }); else toast.success(`${r.done}장을 ${word}`, { description: d && d.slice(0, 7) !== ym ? `${Number(d.slice(5, 7))}월 표에서 볼 수 있어요.` : undefined });
      setChecked(new Set()); setDialog(null);
    } catch (e) { toast.error("하지 못했어요", { description: errorText(e) }); }
    finally { setBusy(false); void qc.invalidateQueries({ queryKey: GL_KEY }); }
  };

  // 다른 화면의 「원본 열기」(?v=<id>)와 승인 탭에서 건넨 전표: 그 달로 가서 그 전표에 선다
  const [params, setParams] = useSearchParams(), wanted = params.get("v"), [jump, setJump] = useState<string | null>(null);
  useEffect(() => {
    const handed = takeEdit();
    if (handed) { setCompanyState(handed.company_id); setYmState(handed.d.slice(0, 7)); setJump(handed.id); return; }
    if (!wanted) return;
    setParams((p) => { const n = new URLSearchParams(p); n.delete("v"); return n; }, { replace: true });
    findManual(wanted).then((v) => { if (v) { setCompanyState(v.company_id); setYmState(v.d.slice(0, 7)); setJump(v.id); } else toast.error("그 전표를 찾을 수 없어요", { description: "지워졌을 수 있어요." }); }).catch((e) => toast.error("전표를 열지 못했어요", { description: errorText(e) }));
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (jump && all.some((v) => v.key === jump)) { go(jump, 0, "day"); setJump(null); } }, [jump, all]); // eslint-disable-line react-hooks/exhaustive-deps
  // 처음 열면 맨 아래 새 전표의 일 칸에 선다
  const started = useRef(false);
  useEffect(() => { if (started.current || jump || !chart || !list.data) return; const t = tail(); if (t) { started.current = true; go(t.key, 0, "day"); } }, [chart, list.data, st.news, jump]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── 합계 ── */
  const sums = useMemo(() => { let dr = 0, cr = 0, diff = 0; for (const v of manual) { const t = sheetTotals(v.rows); dr += t.dr; cr += t.cr; if (hasDiff(v)) diff++; } for (const k of st.news) { const v = st.locals[k]; if (v && !isBlank(v)) { const t = sheetTotals(v.rows); dr += t.dr; cr += t.cr; if (hasDiff(v)) diff++; } } return { dr, cr, diff }; }, [manual, st.news, st.locals]);
  const at = activeSheet ? sheetTotals(activeSheet.rows) : null;
  const problemsOf = (v: SheetVoucher): SheetProblem[] => (tried === v.key && ctx ? sheetSubmitProblems(v, ym, ctx) : []);
  const companyName = (id: string) => pick.companies.find((c) => c.id === id)?.name;
  const act = {
    edit: (m: ManualVoucher) => { setViewing(null); go(m.id, 0, "day"); },
    remove: (m: ManualVoucher) => del.mutate({ p: { id: m.id, rev: m.rev } }, { onSuccess: () => { toast.success(`${noText(m)}번 전표를 지웠어요`); setViewing(null); drop(m.id); }, onError: (e) => toast.error("지우지 못했어요", { description: errorText(e) }) }),
    decide: (m: ManualVoucher, a: "approve" | "reject" | "reopen", reason?: string) => decide.mutate({ p: { id: m.id, rev: m.rev, act: a, reason: reason ?? null } }, {
      onSuccess: () => { toast.success(a === "approve" ? "승인했어요" : a === "reject" ? "돌려보냈어요" : "승인을 풀었어요"); setViewing(null); }, onError: (e) => toast.error("하지 못했어요", { description: errorText(e) }) }),
  };
  const firstError = Object.entries(errors).find(([k]) => k !== cur?.key) ?? Object.entries(errors)[0];

  const actions: ShellAction[] = can.write ? [{ key: "preset", label: "무엇을 적나요?", icon: Lightbulb, onClick: () => setDialog("preset") }] : [];
  const more: ShellAction[] = [
    { key: "diff", label: diffOnly ? "모든 전표 보기" : `차액전표 보기${sums.diff ? ` (${sums.diff}장)` : ""}`, onClick: () => setDiffOnly((x) => !x) },
    { key: "dup", label: "중복전표 찾기", onClick: () => setDialog("dup") },
    { key: "copy", label: "전표 복사", disabled: !picked.length, why: "먼저 왼쪽 상자로 전표를 골라 주세요", onClick: () => setDialog({ bulk: "copy" }) },
    { key: "move", label: "전표 이동", disabled: !picked.length, why: "먼저 왼쪽 상자로 전표를 골라 주세요", onClick: () => setDialog({ bulk: "move" }) },
    { key: "tpl", label: "지금 전표를 틀로 두기", disabled: !activeSheet || isBlank(activeSheet), onClick: () => setDialog("template") },
    { key: "keys", label: "단축키", onClick: () => setDialog("keys") },
  ];
  const selectActions: ShellAction[] = [
    { key: "copy", label: "복사", disabled: busy, onClick: () => setDialog({ bulk: "copy" }) }, { key: "move", label: "이동", disabled: busy, onClick: () => setDialog({ bulk: "move" }) },
    { key: "submit", label: "승인 올리기", disabled: busy, onClick: () => void bulk("submit") }, ...(can.approve ? [{ key: "approve", label: "승인", tone: "primary" as const, disabled: busy, onClick: () => void bulk("approve") }] : []),
    { key: "del", label: "삭제", tone: "danger", disabled: busy, onClick: () => void bulk("delete") },
  ];
  const field: GuideField | null = !cur || !activeSheet ? null : cur.col === "g" ? { name: "구분", help: "숫자를 누르면 바로 계정 칸으로 가요. 출금과 입금은 현금 줄이 저절로 생기고, 결차와 결대는 결산 전표예요.", codes: ([1, 2, 3, 4, 5, 6] as Gubun[]).map((n) => ({ code: String(n), label: GUBUN[n].name, note: GUBUN[n].say })) }
    : cur.col === "day" ? { name: "일", help: `거래한 날을 숫자로 적어요 (1~${lastDay(ym)}). 비워 두고 Enter 를 치면 윗 전표의 날을 물려받아요.`, keys: [BOOK_KEYS.nextCell] }
    : cur.col === "code" ? { name: "계정과목", help: "번호나 이름 두 글자를 치면 목록이 떠요. ↑↓ 로 골라 Enter.", keys: [BOOK_KEYS.help, BOOK_KEYS.nextCell] }
    : cur.col === "partner" ? { name: "거래처", help: "이름을 치면 고객과 업체가 떠요. 목록에 없는 곳은 친 글 그대로 Enter 를 쳐도 돼요. 외상 계정은 거래처를 적어야 거래처원장에 나와요.", keys: [BOOK_KEYS.help] }
    : cur.col === "memo" ? { name: "적요", help: "무슨 돈인지 짧게 적어요. 비워도 돼요." }
    : { name: GUBUN[activeSheet.rows[cur.row]?.g ?? 3].side === "D" ? "차변(출금) 금액" : "대변(입금) 금액", help: "대체 전표의 빈 금액 칸에서 Enter 는 차액을 채워요. 차변과 대변이 맞으면 저장하고 다음 전표로 가요.", keys: [BOOK_KEYS.zeros, BOOK_KEYS.fill, BOOK_KEYS.insRow, BOOK_KEYS.delRow] };
  const marks = new Set(manual.filter((v) => v.day).map((v) => dateOf(ym, v.day)));
  // 거래처 정보는 gl_partner_card 를 직접 읽어 그린다 (공통 가이드 칸의 거래처 묶음은 아직 옛 모양(combos)을 기다려서 쓰지 않는다)
  const guide = <GuidePanel field={field} chart={chart} date={activeSheet?.day ? dateOf(ym, activeSheet.day) : dateOf(ym, 1)} marks={marks}
    onDate={(d) => { if (activeSheet && !activeSheet.lock && d.slice(0, 7) === ym) { patch(activeSheet.key, (x) => ({ ...x, day: Number(d.slice(8, 10)) })); go(activeSheet.key, 0, "g"); } }}
    author={activeSheet && activeSheet.status !== "new" ? { name: activeSheet.created_by_name ?? null, note: `${MANUAL_STATUS[activeSheet.status]}${activeSheet.branch ? ` · ${activeSheet.branch}` : ""}` } : null}
    memo={activeSheet && !activeSheet.lock ? { value: activeSheet.memo, onChange: (memo) => patch(activeSheet.key, (x) => ({ ...x, memo: memo.slice(0, 100) })), placeholder: "전표 전체에 남길 말 (비워도 돼요)" } : activeSheet?.memo ? { value: activeSheet.memo } : null}>
    {partnerName.length >= 2 && <GuideSection title={`거래처: ${partnerName}`}>
      {!card.data ? <p className="text-muted-foreground">{card.isFetching ? "읽는 중이에요." : "장부에 이 이름으로 적힌 것이 없어요."}</p> : <div className="space-y-1.5">
        {card.data.bizno && <p>사업자번호 <span className="tabular-nums">{card.data.bizno}</span></p>}
        {chart && card.data.balances.length > 0 && <ul className="space-y-0.5">{card.data.balances.slice(0, 5).map((b) => <li key={b.k} className="flex justify-between gap-2"><span className="truncate">{chart.accountOf(b.k).name} 잔액</span><span className="tabular-nums">{b.bal < 0 ? "−" : ""}{num(Math.abs(b.bal))}</span></li>)}</ul>}
        {card.data.recent.length > 0 && <><p className="text-xs text-muted-foreground">최근 거래</p><ul className="space-y-0.5">{card.data.recent.slice(0, 5).map((r) => <li key={r.id} className="flex justify-between gap-2"><span className="truncate"><span className="tabular-nums text-muted-foreground">{Number(r.d.slice(5, 7))}.{r.d.slice(8, 10)}</span> {r.memo || r.source}</span><span className="tabular-nums">{num(r.total)}</span></li>)}</ul></>}
        {!card.data.balances.length && !card.data.recent.length && <p className="text-muted-foreground">이 이름으로 적힌 전표가 아직 없어요.</p>}
      </div>}
    </GuideSection>}
    {activeSheet?.status === "rejected" && <GuideSection title="돌려보낸 까닭"><p className="text-rose-700 dark:text-rose-300">{activeSheet.reason || "적지 않음"}</p></GuideSection>}
  </GuidePanel>;

  if (chartError) return <Retry busy={chartLoading} onRetry={chartRetry}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <BookShell actions={actions} more={more} guide={guide} select={{ count: picked.length, onClear: () => setChecked(new Set()), actions: selectActions, unit: "장" }}
      bar={<div className="flex flex-wrap items-center gap-2">
          <div className="w-52"><MonthNav ym={ym} set={(v) => void setYm(v)} max="2999-12" /></div>
          <select aria-label="사업자" value={company} onChange={(e) => void setCompany(e.target.value)} className={cn(SELECT, "h-11 max-w-[14rem]")}>{!company && <option value="">사업자를 골라 주세요</option>}{pick.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select aria-label="새 전표의 지점" value={branch} onChange={(e) => setBranch(e.target.value)} className={cn(SELECT, "h-11")}>{BRANCHES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}</select>
          <span className="flex-1" />
          <label className="flex items-center gap-1.5 text-[13px]"><Switch checked={showAuto} onCheckedChange={(on) => { setShowAuto(on); keepShowAuto(on); }} aria-label="전산이 만든 전표도 보기" />전산이 만든 전표도 보기</label>
        </div>}
      notes={<>
        {list.data && !can.write && <Note>전표를 직접 치려면 「전표 입력」 권한이 있어야 해요. 관리자가 계정 관리에서 줄 수 있어요. 적힌 전표는 볼 수 있어요.</Note>}
        {diffOnly && <Note>차변과 대변이 맞지 않는 전표만 보고 있어요. <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setDiffOnly(false)}>모든 전표 보기</button></Note>}
        {showAuto && (autoList.data?.n ?? 0) > MAX_AUTO && <Note>전산이 만든 전표가 {num(autoList.data!.n)}장이라 앞의 {MAX_AUTO}장만 보여요. 모두 보려면 분개장을 열어 주세요.</Note>}

      </>}>
        <div ref={box} role="table" aria-label="일반전표" onKeyDownCapture={keysCapture} onKeyDown={keysDown}
          onCompositionEnd={(e) => { const t = e.target; if (mine(t) && ime.current === t) { ime.current = null; setTimeout(() => { imeAt.current = Date.now(); t.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); }, 0); } }}
          onFocusCapture={(e) => { if (!mine(e.target)) return; inside.current = true; const c = cellOf(e.target); if (c && (c.key !== cur?.key || c.row !== cur?.row || c.col !== cur?.col) && !want.current) setCur(c, false); }}
          onBlurCapture={(e) => { if (mine(e.target) && !box.current?.contains(e.relatedTarget as Node | null)) { inside.current = false; const c = ref.current.cur; if (c && !(e.relatedTarget as HTMLElement | null)?.closest?.("[role=listbox],[role=dialog],[role=menu]")) setTimeout(() => { if (!inside.current) void commit(c.key); }, 150); } }}
          onMouseDown={(e) => {
            const t = e.target as HTMLElement, rowEl = t.closest<HTMLElement>("[data-v]"), col = t.closest<HTMLElement>("[data-col]");
            if (!rowEl || t.closest("input,button:not([data-col]),[role=checkbox]")) return;
            const key = rowEl.dataset.v!, row = Number(rowEl.dataset.row), v = find(key);
            if (!v) return;
            e.preventDefault();
            if (col?.dataset.flip && !v.key.startsWith("a:") && !(v as SheetVoucher).lock) { const r = (v as SheetVoucher).rows[row]; patch(key, (x) => ({ ...x, rows: x.rows.map((y, i) => (i === row ? { ...y, g: (r.g % 2 ? r.g + 1 : r.g - 1) as Gubun } : y)) })); go(key, row, "amount"); return; }
            go(key, row, (col?.dataset.col as SCol) ?? "day");
          }}
          data-book-fit className="overflow-x-auto rounded-xl border bg-card">
          <div className="min-w-[50.25rem]">
            <div role="row" className={cn(SHEET_GRID, "sticky top-0 z-10 border-b-2 border-foreground/30 bg-muted text-xs font-semibold [&>span]:px-2 [&>span]:py-2")}>
              <span /><span className="!px-1 text-center">일</span><span className="!px-1 text-center">번호</span><span className="!px-1.5">구분</span><span>계정과목</span><span>거래처</span><span>적요</span><span className="text-right">차변(출금)</span><span className="text-right">대변(입금)</span><span className="!px-1 text-center">상태</span>
            </div>
            <div className="max-h-[calc(100dvh-25rem)] min-h-[14rem] overflow-y-auto">
              {(list.isLoading || chartLoading || !chart) ? <div className="space-y-1 p-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-8" />)}</div>
                : list.error ? <div className="p-3"><Retry busy={list.isFetching} onRetry={() => void list.refetch()}>전표를 읽지 못했어요. {(list.error as Error).message}</Retry></div>
                : all.map((v) => isAuto(v) ? <AutoRows key={v.key} v={v} api={api} active={cur?.key === v.key} curRow={cur?.key === v.key ? cur.row : -1} />
                  : <VoucherRows key={v.key} v={v} chart={chart} api={api} active={cur?.key === v.key} curRow={cur?.key === v.key ? cur.row : -1} checked={checked.has(v.key)} problems={problemsOf(v)} error={errors[v.key]} saving={saving.has(v.key)} />)}
              {!list.isLoading && chart && !all.length && <p className="p-4 text-sm text-muted-foreground">{diffOnly ? "차액이 있는 전표가 없어요." : "이 달에 적은 전표가 없어요."}</p>}
            </div>
            <div role="row" className={cn(SHEET_GRID, "border-t-2 border-foreground/30 bg-sky-500/10 text-[13px] font-semibold [&>span]:px-2 [&>span]:py-1.5")}>
              <span /><span /><span /><span /><span>합계</span><span className="col-span-2 font-normal text-muted-foreground">손으로 적은 전표 {manual.length + st.news.filter((k) => st.locals[k] && !isBlank(st.locals[k])).length}장{sums.diff ? `, 차액전표 ${sums.diff}장` : ""}</span>
              <span className="text-right tabular-nums">{num(sums.dr)}</span><span className="text-right tabular-nums">{num(sums.cr)}</span><span />
            </div>
          </div>
        </div>

        <div className="sticky bottom-2 z-10 space-y-1.5 rounded-xl border bg-card/95 px-3 py-2 text-[13px] shadow-sm backdrop-blur" aria-live="polite">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {at && activeSheet ? <>
              <span className="font-semibold">{activeSheet.day ? `${activeSheet.day}일 ` : ""}{activeSheet.no ?? "새"}번 전표</span><span>차변 <b className="tabular-nums">{num(at.dr)}</b></span><span>대변 <b className="tabular-nums">{num(at.cr)}</b></span>
              <span className={cn("font-semibold tabular-nums", at.diff ? "text-rose-700 dark:text-rose-300" : at.balanced ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}>차액 {num(Math.abs(at.diff))}{at.diff ? (at.diff > 0 ? " (대변이 모자라요)" : " (차변이 모자라요)") : ""}</span>
              {activeSheet.lock && <span className="text-muted-foreground">{activeSheet.lock}. Enter 로 열어요</span>}
              {errors[activeSheet.key] && <span role="alert" className="font-medium text-rose-700 dark:text-rose-300">{errors[activeSheet.key]}</span>}
            </> : active && isAuto(active) ? <span className="text-muted-foreground">전산이 {active.source} 화면에서 만든 전표예요. 고치려면 Enter 로 열어 원본 화면에서 고쳐요.</span> : <span className="text-muted-foreground">줄을 누르거나 맨 아래 빈 줄에서 적기 시작해요.</span>}
            <span className="flex-1" />
            {can.write && <label className="flex items-center gap-1.5 text-muted-foreground">차·대가 맞으면<select aria-label="차변과 대변이 맞으면" value={auto} onChange={(e) => { const v = e.target.value as SaveMode; setAuto(v); keepAuto(v); }} className={cn(SELECT, "h-8")}>
              {(["draft", "submit", ...(can.approve ? ["approve"] : [])] as SaveMode[]).map((m) => <option key={m} value={m}>{AUTO_LABEL[m]}</option>)}</select></label>}
          </div>
          {habits.length > 0 && chart && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground"><span className="font-medium text-foreground">{partnerName}의 지난 분개</span>
            {habits.map((h, i) => <button key={i} type="button" tabIndex={-1} className="inline-flex items-center gap-1 rounded-md px-1 hover:bg-muted" onMouseDown={(e) => e.preventDefault()} onClick={() => activeSheet && cur && applyHabit(activeSheet, cur.row, h.lines)}><Kbd>{`Alt+${i + 1}`}</Kbd>{habitText(h, chart)} <span className="text-[11px]">{h.n}번</span></button>)}</div>}
          {firstError && firstError[0] !== cur?.key && <p className="text-rose-700 dark:text-rose-300">저장하지 못한 전표가 있어요: {firstError[1]} <button type="button" className="underline underline-offset-2" onClick={() => go(firstError[0], 0, "day")}>그 전표로 가기</button></p>}
          {!!list.data?.waiting && <p className="text-xs text-muted-foreground">승인을 기다리는 전표가 모두 {list.data.waiting}장 있어요. <Link to={pick.link("approve")} className="text-primary underline-offset-2 hover:underline">승인 화면에서 보기</Link></p>}
        </div>

      {chart && <VoucherDialog v={viewing} chart={chart} company={viewing ? companyName(viewing.company_id) : undefined} can={can} busy={del.isPending || decide.isPending} act={act} onClose={() => setViewing(null)} />}
      <AutoDialog v={autoOpen ? autoById.get(autoOpen) ?? null : null} company={companyName(company)} onClose={() => setAutoOpen(null)} />
      {chart && <PresetDialog open={dialog === "preset"} onClose={() => setDialog(null)} chart={chart} templates={templates} onPreset={applyPreset} onTemplate={applyTemplate} onDropTemplate={(name) => keepTemplates(templates.filter((x) => x.name !== name))} />}
      <TemplateDialog open={dialog === "template"} form={formOf(activeSheet)} problem={(name) => templateProblem(name, formOf(activeSheet))} onClose={() => setDialog(null)} onSave={(tpl) => { keepTemplates(addTemplate(templates, tpl)); setDialog(null); toast.success(`「${tpl.name}」 틀을 이 기기에 뒀어요`, { description: "「무엇을 적나요?」의 맨 위에서 꺼내 쓸 수 있어요." }); }} />
      <KeysDialog open={dialog === "keys"} onClose={() => setDialog(null)} />
      {chart && <DupDialog open={dialog === "dup"} onClose={() => setDialog(null)} list={[...manual, ...st.news.map((k) => st.locals[k]).filter((v) => v && !isBlank(v))]} chart={chart} onGo={(key) => { setDialog(null); setDiffOnly(false); setTimeout(() => go(key, 0, "day"), 50); }} />}
      <DateDialog open={typeof dialog === "object" && !!dialog} act={typeof dialog === "object" && dialog ? dialog.bulk : "copy"} n={picked.length} first={dateOf(ym, Math.min(Number(today.slice(8, 10)), lastDay(ym)))} busy={busy} onClose={() => setDialog(null)} onDone={(d) => void bulk(typeof dialog === "object" && dialog ? dialog.bulk : "copy", d)} />
    </BookShell>
  );
}
