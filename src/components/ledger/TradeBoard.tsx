import { confirmAction } from "@/components/ui/confirmAction";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Retry } from "@/components/accounting/AccParts";
import { MonthNav } from "@/components/books/BooksParts";
import { GL_KEY } from "@/components/books/booksData";
import { FilterPick } from "@/components/page/PageParts";
import { useIsMobile } from "@/hooks/use-mobile";
import { dateOf, dayOf, dropRow, fillRow, insertRow, lastDay, newRow, nextCol, prevCell, sheetTotals, type Gubun, type SCol, type SheetRow, type SheetVoucher } from "@/lib/entrySheet";
import { MANUAL_STATUS, type ManualVoucher } from "@/lib/ledgerBooks";
import { plRange } from "@/lib/profitLoss";
import {
  isBlankTrade, newTrade, TCOLS, tradeAccounts, tradeLines, tradeOf, tradeOverlaps, tradePayload, tradeProblems, tradeRows, tradeSnap, tradeTotal, withQtyPrice, withSupply, withType, type TradeCol, type TradeForm, type TradeLine, type TradeProblem,
} from "@/lib/tradeEntry";
import { cn } from "@/lib/utils";
import { NO_DEDUCT, PAY_CODES, payName, usableTypes, VAT_TAX_TEXT, vatNotes, vatSide, vatType, type VatSide } from "@/lib/vatTypes";
import { keyAct, type SaveMode } from "@/lib/voucherEntry";
import { useManualDelete, useManualList, useManualSave, useTrades } from "./frame/bookData";
import { BookShell, type ShellAction } from "./frame/BookShell";
import { GuidePanel, GuideSection, type GuideField } from "./frame/GuidePanel";
import { PartnerPick } from "./frame/PartnerPick";
import { BOOK_KEYS } from "./frame/shortcuts";
import { SplitLines } from "./frame/SplitLines";
import { useBookPick } from "./frame/useBookPick";
import { useChart } from "./frame/useChart";
import { imeKeys, tabAsEnter } from "./entry/cellKeys";
import { errorText, isClosed, isStale, keepAuto, keepPlace, lastPlace, loadAuto, partnerCard, takeEdit } from "./entry/entryData";
import { LINES_GRID, SheetAmount, VoucherRows, type SheetApi } from "./entry/SheetCells";
import { noText, num, StatusBadge } from "./entry/VoucherParts";

const GRID = "grid grid-cols-[2.25rem_minmax(5.5rem,1fr)_4.25rem_minmax(5rem,1fr)_3rem_5rem_6rem_5.25rem_6rem_2.5rem_3.5rem_4.75rem]";
const CELL = "h-8 w-full min-w-0 rounded-none bg-transparent px-2 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:bg-primary/[0.07] focus-visible:outline-none focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))]";
const BAD = "[box-shadow:inset_0_0_0_1px_hsl(var(--destructive))]";
const STATIC = "flex h-8 min-w-0 items-center px-2 text-[13px]";
const SELECT = "h-11 min-w-0 rounded-[8px] border bg-card px-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const BRANCHES = [{ value: "", label: "공통" }, { value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }];
const AUTO_LABEL: Record<SaveMode, string> = { draft: "쓰는 중으로 저장", submit: "승인 올리기", approve: "바로 승인" };
const BASE_KEY = "books.trade.base";
const readBase = (): { sale?: string; buy?: string } => { try { return JSON.parse(localStorage.getItem(BASE_KEY) ?? "{}") ?? {}; } catch { return {}; } };
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const signed = (n: number) => `${n < 0 ? "−" : ""}${num(Math.abs(n))}`;
const typeTone = (code: string | null) => (!code ? "text-muted-foreground" : code < "50" ? "text-sky-700 dark:text-sky-300" : "text-rose-700 dark:text-rose-300");

/** 숫자 칸 (수량·단가·공급가액·부가세). 적는 동안은 친 글 그대로, 나가면 쉼표. money 면 「+」 = 000. 읽지 못하는 글은 붉게 두고 값을 바꾸지 않는다 */
function NumCell({ value, onValue, onEnter, label, money, invalid, inputRef }: { value: number | null; onValue: (n: number | null) => void; onEnter: () => void; label: string; money?: boolean; invalid?: boolean; inputRef: (el: HTMLInputElement | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const read = (t: string): number | null | undefined => { const x = t.replace(/[,\s원]/g, ""); if (!x) return null; if (!(money ? /^-?\d{1,13}$/ : /^-?\d{1,9}(\.\d{1,3})?$/).test(x)) return undefined; return Number(x); };
  const unread = text !== null && read(text) === undefined;
  const put = (t: string) => { setText(t); const n = read(t); if (n !== undefined) onValue(n); };
  return <input ref={inputRef} type="text" inputMode="decimal" autoComplete="off" aria-label={label} aria-invalid={unread || invalid || undefined} value={text ?? (value === null || (money && !value) ? "" : value.toLocaleString("ko-KR", { maximumFractionDigits: 3 }))}
    onChange={(e) => put(e.target.value)} onBlur={() => setText(null)}
    onKeyDown={(e) => {
      if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (money && e.key === "+") { e.preventDefault(); const cur = text ?? (value ? String(value) : ""); if (/\d/.test(cur)) put(`${cur.replace(/[,\s]/g, "")}000`); }
      else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!unread) { setText(null); onEnter(); } }
    }}
    className={cn(CELL, "text-right tabular-nums", (unread || invalid) && BAD)} />;
}

/**
 * 매입매출전표입력: 부가세 신고에 들어가는 거래를 적는다. 위 = 일·거래처·유형·품명·수량·단가·공급가액·부가세·합계·전자·분개, 아래 = 고른 줄의 분개.
 * 판매·매입·지출 화면이 만든 거래는 이 표에 저절로 들어와 있다(회색, 고치려면 원본 화면). 손으로 적는 것은 그 화면에 없는 것뿐이고, 겹치는 거래가 있으면 저장 전에 보여 준다.
 * 규칙은 src/lib/tradeEntry.ts · vatTypes.ts, 저장은 gl_manual_save 에 vat 를 실어 보낸다 (승인돼야 장부와 신고 자료에 들어간다).
 */
export function TradeBoard() {
  const pick = useBookPick(), { chart, isLoading: chartLoading, error: chartError, refetch: chartRetry } = useChart();
  const phone = useIsMobile(), today = pick.today, last = useMemo(lastPlace, []);
  const firstCompany = pick.company && pick.company !== "none" ? pick.company : pick.companies.some((c) => c.id === last.company) ? last.company! : pick.companies[0]?.id ?? "";
  const [ym, setYmState] = useState(today.slice(0, 7)), [company, setCompanyState] = useState(""), [branch, setBranch] = useState(pick.branch && pick.branch !== "none" ? pick.branch : last.branch ?? "");
  const [side, setSide] = useState<"all" | VatSide>("all"), [auto, setAuto] = useState<SaveMode>(loadAuto), [base, setBase] = useState(readBase);
  useEffect(() => { if (!company && firstCompany) setCompanyState(firstCompany); }, [company, firstCompany]);
  const [from, to] = plRange(ym, "month"), wide = useMemo(() => ({ from: shiftDay(from, -7), to: shiftDay(to, 7), company }), [from, to, company]);
  const trades = useTrades({ ...wide, side: "all", limit: 5000 }, !!company), manuals = useManualList({ ...wide, limit: 3000 }, !!company);
  const save = useManualSave(), del = useManualDelete();
  const can = useMemo(() => ({ write: !!manuals.data?.can_write, approve: !!manuals.data?.can_approve }), [manuals.data?.can_write, manuals.data?.can_approve]);
  const ctx = useMemo(() => (chart ? { chart, today, startOn: pick.startOn, closedThrough: pick.closedThrough } : null), [chart, today, pick.startOn, pick.closedThrough]);
  const acc = useMemo(() => (chart ? tradeAccounts(chart, base) : null), [chart, base]);
  const lines = useMemo(() => tradeLines(trades.data?.rows ?? [], manuals.data?.rows ?? []), [trades.data, manuals.data]);
  const byManual = useMemo(() => new Map((manuals.data?.rows ?? []).map((m) => [m.id, m])), [manuals.data]);
  const shown = useMemo(() => lines.filter((l) => l.d >= from && l.d <= to && (side === "all" || l.side === side)), [lines, from, to, side]);

  /* 지금 적는 줄(form)과 고른 줄(sel). 손으로 적은, 아직 승인 안 된 줄을 고르면 그 줄이 form 이 된다 */
  const [form, setFormState] = useState<TradeForm>(() => newTrade(0, { branch })), [sel, setSel] = useState<string>(form.key), [zone, setZone] = useState<"top" | "lines">("top");
  const [col, setCol] = useState<TradeCol>("day"), [lineCur, setLineCur] = useState<{ row: number; col: SCol }>({ row: 0, col: "code" });
  const [tried, setTried] = useState(false), [error, setError] = useState<string | null>(null), [ask, setAsk] = useState<{ list: TradeLine[]; mode: SaveMode } | null>(null), [reason, setReason] = useState(false), [keysOpen, setKeysOpen] = useState(false);
  const baseSnap = useRef(tradeSnap(form)), okSnap = useRef(""), newKey = useRef(form.key);
  const ref = useRef({ form, sel, shown, ym, ctx, acc, auto, can, company, col, zone, lineCur });
  ref.current = { form, sel, shown, ym, ctx, acc, auto, can, company, col, zone, lineCur };
  const editing = sel === form.key, dirty = tradeSnap(form) !== baseSnap.current && !isBlankTrade(form);
  useEffect(() => { if (!dirty) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn); }, [dirty]);
  const setForm = (fn: (f: TradeForm) => TradeForm) => { const next = fn(ref.current.form); ref.current.form = next; setFormState(next); setError(null); };

  /* ── 초점 ── */
  const cells = useRef(new Map<string, HTMLElement>()), want = useRef<string | null>(null), topBox = useRef<HTMLDivElement>(null), lineBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!want.current) return;
    const el = cells.current.get(want.current);
    if (!el) return;
    want.current = null;
    if (document.activeElement !== el) { el.focus(); if (el instanceof HTMLInputElement) el.select(); }
    el.scrollIntoView?.({ block: "nearest" });
  });
  const [, bump] = useState(0);
  const focusTop = (c: TradeCol) => { setZone("top"); setCol(c); want.current = `top:${c}`; bump((n) => n + 1); };
  const focusLine = (row: number, c: SCol) => { const n = ref.current.form.rows.length; if (!n) return focusTop("pay"); const r = Math.min(Math.max(row, 0), n - 1); setZone("lines"); setLineCur({ row: r, col: c === "day" ? "g" : c }); want.current = `L:${r}:${c === "day" ? "g" : c}`; bump((x) => x + 1); };
  const focusRow = (key: string) => { want.current = `row:${key}`; bump((n) => n + 1); };
  const regTop = (c: TradeCol) => (el: HTMLElement | null) => { if (el) cells.current.set(`top:${c}`, el); };

  /* ── 저장 ── */
  const clientKey = useRef<{ snap: string; id: string } | null>(null);
  const fresh = (f: TradeForm) => newTrade(f.day, { branch: ref.current.form.branch || branch, type: f.type, pay: f.pay });
  const startNew = (from_?: TradeForm) => { const f = fresh(from_ ?? ref.current.form); newKey.current = f.key; baseSnap.current = tradeSnap(f); ref.current.form = f; setFormState(f); setSel(f.key); setTried(false); setError(null); okSnap.current = ""; focusTop("day"); };
  /** 지금 적는 줄 저장. auto = 다 맞으면 고른 방식, 아니면 쓰는 중으로. 겹치는 거래가 있으면 먼저 묻는다 */
  const commit = useCallback(async (wantMode: SaveMode | "auto" = "auto", confirmed = false): Promise<boolean> => {
    const { form: f, ym: month, ctx: c, acc: a, auto: am, can: cn_, company: co, shown: _s } = ref.current; void _s;
    if (!c || !a || save.isPending) return false;
    if (isBlankTrade(f) && !f.id) return true;
    const explicit = wantMode !== "auto", snap = tradeSnap(f);
    if (f.id && snap === baseSnap.current && (!explicit || wantMode === "draft")) return true;
    const full = tradeProblems(f, month, co, c, a, true);
    let mode: SaveMode = explicit ? wantMode : full.length ? "draft" : f.status === "waiting" && am === "draft" ? "submit" : am;
    if (mode === "approve" && !cn_.approve) mode = "submit";
    const problems = mode === "draft" ? tradeProblems(f, month, co, c, a, false) : full;
    if (problems.length) {
      setTried(true); setError(problems[0].text);
      if (explicit || !f.id) toast.error(mode === "draft" ? "아직 저장할 수 없어요" : "아직 올릴 수 없어요", { description: problems.slice(0, 4).map((p) => p.text).join("\n") });
      const p = problems[0]; if (p.col) focusTop(p.col); else if (p.line !== undefined) focusLine(p.line, "code");
      return false;
    }
    const over = !confirmed && okSnap.current !== snap ? tradeOverlaps(f, month, lines) : [];
    if (over.length) { setAsk({ list: over, mode }); return false; }
    try {
      const wasNew = !f.id;
      if (wasNew && clientKey.current?.snap !== snap) clientKey.current = { snap, id: crypto.randomUUID() };
      const m = await save.mutateAsync({ p: tradePayload(f, month, co, mode, wasNew ? clientKey.current!.id : undefined) });
      keepPlace(co, f.branch); clientKey.current = null;
      if (f.rows[0]?.code) { const next = { ...base, [vatSide(f.type) === "sale" ? "sale" : "buy"]: f.rows[0].code }; setBase(next); try { localStorage.setItem(BASE_KEY, JSON.stringify(next)); } catch { /* 그대로 */ } }
      toast.success(`${noText(m)}번 전표를 ${mode === "draft" ? "쓰는 중으로 저장했어요" : mode === "submit" ? "승인 올렸어요" : "승인했어요"}`, { description: mode === "approve" ? "장부와 부가세 자료에 들어갔어요." : "승인돼야 장부와 부가세 자료에 들어가요." });
      startNew(f);
      return true;
    } catch (e) {
      setError(errorText(e));
      if (isStale(e)) toast.error("그사이 다른 사람이 이 전표를 바꿨어요", { description: "Esc 로 내가 고친 것을 버리고 다시 열어 주세요." });
      else if (isClosed(e)) toast.error("마감한 날짜예요", { description: errorText(e) });
      else toast.error("저장하지 못했어요", { description: errorText(e) });
      return false;
    }
  }, [save, lines, base]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── 줄 고르기 ── */
  const order = useMemo(() => { const keys = shown.map((l) => l.key); return form.id ? keys : [...keys, form.key]; }, [shown, form.id, form.key]);
  const leaveOk = async () => { if (!dirty) return true; if (await commit("auto")) return true; return await confirmAction("적던 줄이 저장되지 않았어요. 버리고 넘어갈까요?", "discard"); };
  const select = async (key: string, focus = true) => {
    if (key === ref.current.form.key) { setSel(key); if (focus) focusTop(ref.current.col); return; }
    const line = ref.current.shown.find((l) => l.key === key), m = line?.manual ? byManual.get(line.manual) : undefined;
    if (key === newKey.current && !line) { if (ref.current.form.id) { if (!(await leaveOk())) return; startNew({ ...newTrade(ref.current.form.day), type: "" } as TradeForm); } return; }
    if (!line) return;
    if (m && m.vat && chart && m.status !== "approved") {
      if (!(await leaveOk())) return;
      const f = tradeOf(m, chart, can);
      baseSnap.current = tradeSnap(f); ref.current.form = f; setFormState(f); setSel(f.key); setTried(false); setError(null); okSnap.current = tradeSnap(f);
      if (f.lock) focusRow(f.key); else if (focus) focusTop(ref.current.col);
      return;
    }
    setSel(key); setZone("top"); if (focus) focusRow(key);
  };
  const moveSel = (step: number) => { const i = order.indexOf(ref.current.sel), k = order[i + step] ?? (step > 0 && ref.current.form.id ? newKey.current : undefined); if (k) void select(k); };

  /* ── 위 줄의 칸 ── */
  const nextTop = (c: TradeCol) => {
    const f = ref.current.form;
    if (c === "day") { if (!f.day) { const prev = [...ref.current.shown].reverse().find((l) => l.kind === "manual")?.day ?? (ref.current.ym === today.slice(0, 7) ? Number(today.slice(8, 10)) : 0); if (!prev) return; setForm((x) => ({ ...x, day: prev })); } return focusTop("partner"); }
    if (c === "type") { if (!vatType(f.type)?.use) return; if (f.type === "54" && !f.nd) { setReason(true); return; } return focusTop("item"); }
    if (c === "pay") return toLines();
    focusTop(TCOLS[TCOLS.indexOf(c) + 1]);
  };
  /** 분개 칸에서 Enter: 분개를 만들고 아래로. 사람이 손댄 분개는 그대로 둔다 */
  const toLines = () => {
    const f = ref.current.form, a = ref.current.acc;
    if (!a || !vatType(f.type) || !f.supply) { setTried(true); toast.error("유형과 공급가액을 먼저 적어 주세요"); return focusTop(!vatType(f.type) ? "type" : "supply"); }
    if (!f.custom || !f.rows.length) setForm((x) => ({ ...x, rows: tradeRows(x, a, x.rows) }));
    setTimeout(() => focusLine(0, "code"), 0);
  };
  const setType = (text: string) => {
    const t = text.replace(/\D/g, "").slice(0, 2);
    setForm((x) => (vatType(t) ? withType(x, t) : { ...x, type: t }));
    if (t.length === 2 && vatType(t)?.use) setTimeout(() => nextTop("type"), 0);
  };

  /* ── 아래 분개 칸 ── */
  const editRows = (fn: (rows: SheetRow[]) => SheetRow[]) => setForm((x) => ({ ...x, rows: fn(x.rows), custom: true }));
  const lineDone = () => { const f = ref.current.form, t = sheetTotals(f.rows); return t.balanced && f.rows.every((r) => r.code && r.amount); };
  const api = useRef<SheetApi>(null as unknown as SheetApi);
  api.current = {
    reg: (_k, row, c) => (el) => { if (el) cells.current.set(`L:${row}:${c}`, el); },
    edit: (_k, row, over) => editRows((rows) => rows.map((r, i) => (i === row ? { ...r, ...over } : r))),
    setDay: () => true,
    setG: (_k, row, g) => { if (g === 3 || g === 4) { editRows((rows) => rows.map((r, i) => (i === row ? { ...r, g } : r))); focusLine(row, "code"); } },
    enter: (_k, row, c) => {
      const f = ref.current.form, lastRow = row === f.rows.length - 1;
      if (c === "code") { if (lastRow && (f.pay === "mix" || !lineDone())) return focusLine(row, "amount"); if (!lastRow) return focusLine(row + 1, "code"); return void commit("auto"); }
      if (c !== "amount") return focusLine(row, nextCol(c));
      if (!lastRow) return focusLine(row + 1, "code");
      const t = sheetTotals(f.rows);
      if (!t.diff) { if (lineDone()) void commit("auto"); else focusLine(f.rows.findIndex((r) => !r.code || !r.amount), "code"); return; }
      editRows((rows) => [...rows, newRow(t.diff > 0 ? 4 : 3, { partner: f.partner.trim(), memo: rows[row]?.memo ?? "", amount: Math.abs(t.diff) })]);
      setTimeout(() => focusLine(row + 1, "code"), 0);
    },
    fill: (_k, row) => { editRows((rows) => fillRow(rows, row)); focusLine(row, "amount"); },
    go: (_k, row, c) => focusLine(row, c), check: () => undefined, open: () => undefined,
  };
  const lineVoucher: SheetVoucher = useMemo(() => ({ key: "L", id: null, rev: null, no: null, day: 0, status: "new", company_id: company, branch: form.branch, memo: "", rows: form.rows, lock: form.lock, mine: true }), [company, form.branch, form.rows, form.lock]);

  /* ── 키 ── */
  const ime = useRef(imeKeys()).current;
  const saveKeys = (e: React.KeyboardEvent): boolean => {
    const act = keyAct(e);
    if (act !== "draft" && act !== "submit" && act !== "approve") return false;
    e.preventDefault(); e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur?.();
    const at = ref.current.zone === "top" ? `top:${ref.current.col}` : `L:${ref.current.lineCur.row}:${ref.current.lineCur.col}`;
    setTimeout(() => void commit(act).then((ok) => { if (!ok && !want.current) { want.current = at; bump((n) => n + 1); } }), 0);
    return true;
  };
  const topKeys = (e: React.KeyboardEvent) => {
    if (!topBox.current?.contains(e.target as Node) || ime.down(e)) return;
    if (tabAsEnter(e)) return;
    const t = e.target as HTMLElement, listOpen = t.getAttribute("role") === "combobox" && t.getAttribute("aria-expanded") === "true" && !!document.getElementById(t.getAttribute("aria-controls") ?? "")?.querySelector("[role=option]");
    const onForm = ref.current.sel === ref.current.form.key && !ref.current.form.lock;
    if (e.key === "Enter" && e.shiftKey && !e.ctrlKey && onForm) { e.preventDefault(); e.stopPropagation(); const i = TCOLS.indexOf(ref.current.col); if (i > 0) focusTop(TCOLS[i - 1]); return; }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.ctrlKey && !e.altKey && !e.shiftKey && !listOpen) { e.preventDefault(); e.stopPropagation(); moveSel(e.key === "ArrowDown" ? 1 : -1); return; }
    if (onForm && saveKeys(e)) return;
    if (e.key === "Escape" && onForm && dirty && !listOpen) { e.preventDefault(); e.stopPropagation(); const m = ref.current.form.id ? byManual.get(ref.current.form.id) : undefined; if (m && chart) { const f = tradeOf(m, chart, can); baseSnap.current = tradeSnap(f); ref.current.form = f; setFormState(f); } else startNew({ ...ref.current.form, type: ref.current.form.type }); toast.message("적던 것을 버렸어요"); }
  };
  const lineKeys = (e: React.KeyboardEvent) => {
    if (!lineBox.current?.contains(e.target as Node) || ime.down(e)) return;
    if (tabAsEnter(e)) return;
    const t = e.target as HTMLElement, c = ref.current.lineCur, f = ref.current.form, listOpen = t.getAttribute("role") === "combobox" && t.getAttribute("aria-expanded") === "true" && !!document.getElementById(t.getAttribute("aria-controls") ?? "")?.querySelector("[role=option]");
    if (e.key === "Enter" && e.shiftKey && !e.ctrlKey) { e.preventDefault(); e.stopPropagation(); if (c.row === 0 && (c.col === "g" || c.col === "code")) return focusTop("pay"); const to = prevCell(c.row, c.col); focusLine(to.row, to.col === "day" ? "g" : to.col); return; }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.ctrlKey && !e.altKey && !e.shiftKey && !listOpen) { e.preventDefault(); e.stopPropagation(); if (e.key === "ArrowUp" && c.row === 0) focusTop("pay"); else focusLine(c.row + (e.key === "ArrowDown" ? 1 : -1), c.col); return; }
    if (saveKeys(e)) return;
    if (e.key === "Escape" && !listOpen) { e.preventDefault(); e.stopPropagation(); focusTop("pay"); return; }
    const act = keyAct(e);
    if (act === "insert") { e.preventDefault(); e.stopPropagation(); editRows((rows) => insertRow(rows, c.row)); setTimeout(() => focusLine(c.row + 1, "code"), 0); }
    else if (act === "remove") { e.preventDefault(); e.stopPropagation(); editRows((rows) => dropRow(rows, c.row)); setTimeout(() => focusLine(Math.min(c.row, f.rows.length - 2), "code"), 0); }
    else if (act === "fill") { e.preventDefault(); e.stopPropagation(); api.current.fill("L", c.row); }
  };
  const staticKeys = (e: React.KeyboardEvent, l: TradeLine) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); moveSel(e.key === "ArrowDown" ? 1 : -1); }
    else if (e.key === "Delete" && e.ctrlKey && l.manual) { e.preventDefault(); removeManual(l.manual); }
  };
  const removeManual = async (id: string) => {
    const m = byManual.get(id);
    if (!m || m.status === "approved" || !(await confirmAction(`${noText(m)}번 전표를 지울까요? 지우면 되살릴 수 없어요.`, "delete"))) return;
    del.mutate({ p: { id: m.id, rev: m.rev } }, { onSuccess: () => { toast.success(`${noText(m)}번 전표를 지웠어요`); if (ref.current.form.id === id) startNew(); }, onError: (e) => toast.error("지우지 못했어요", { description: errorText(e) }) });
  };

  /* ── 거래처 정보와 겹침 ── */
  const partnerName = form.partner.trim();
  const card = useQuery({ queryKey: [...GL_KEY, "gl_partner_card", partnerName, company], enabled: editing && partnerName.length >= 2, staleTime: 60_000, retry: false, queryFn: () => partnerCard(partnerName, company) });
  useEffect(() => { const b = card.data?.bizno; if (b && editing && !ref.current.form.bizno && card.data?.name === ref.current.form.partner.trim()) setForm((x) => ({ ...x, bizno: b })); }, [card.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const overlaps = useMemo(() => (editing && !form.lock ? tradeOverlaps(form, ym, lines) : []), [editing, form, ym, lines]);
  const problems: TradeProblem[] = tried && ctx && acc ? tradeProblems(form, ym, company, ctx, acc, true) : [];
  const bad = (c: TradeCol) => problems.some((p) => p.col === c);
  const notes = vatType(form.type) ? vatNotes(form) : [];

  const setYm = async (next: string) => { if (next === ym || !(await leaveOk())) return; setYmState(next); startNew({ ...newTrade(0), type: form.type, pay: form.pay } as TradeForm); };
  const setCompany = async (next: string) => { if (next === company || !(await leaveOk())) return; setCompanyState(next); startNew({ ...newTrade(0), type: form.type, pay: form.pay } as TradeForm); };
  // 승인 화면에서 건넨 전표: 그 달로 가서 그 줄을 연다
  const [jump, setJump] = useState<string | null>(null);
  useEffect(() => { const v = takeEdit(); if (v?.vat) { setCompanyState(v.company_id); setYmState(v.d.slice(0, 7)); setJump(v.id); } }, []);
  useEffect(() => { if (jump && chart && shown.some((l) => l.key === jump)) { setJump(null); void select(jump); } }, [jump, shown, chart]); // eslint-disable-line react-hooks/exhaustive-deps
  const started = useRef(false);
  useEffect(() => { if (started.current || phone || !chart || !manuals.data) return; started.current = true; if (can.write && !jump) focusTop("day"); }, [chart, manuals.data, phone]); // eslint-disable-line react-hooks/exhaustive-deps

  const selLine = shown.find((l) => l.key === sel), sums = useMemo(() => shown.reduce((s, l) => ({ supply: s.supply + l.supply, vat: s.vat + l.vat, total: s.total + l.total }), { supply: 0, vat: 0, total: 0 }), [shown]);
  const types = usableTypes(side === "all" ? undefined : side);
  const field: GuideField | null = !editing || form.lock ? null : zone === "lines" ? { name: "분개", help: "첫 줄의 계정(매출이나 매입 계정)이 맞으면 Enter, 다르면 번호를 고쳐요. 차변과 대변이 맞으면 저장하고 다음 줄로 가요.", keys: [BOOK_KEYS.help, BOOK_KEYS.fill, BOOK_KEYS.insRow, BOOK_KEYS.delRow] }
    : col === "type" ? { name: "유형", help: "두 자리 번호를 치면 바로 다음 칸으로 가요. 부가세는 유형에 따라 저절로 셈해요.", codes: types.map((t) => ({ code: t.code, label: `${t.side === "sale" ? "매출" : "매입"} ${t.name}`, note: `${t.say} (부가세 ${VAT_TAX_TEXT[t.tax]})` })) }
    : col === "pay" ? { name: "분개", help: "번호를 누르면 아래에 분개가 만들어져요.", codes: PAY_CODES.map((p) => ({ code: p.no, label: p.name, note: p.say })) }
    : col === "e" ? { name: "전자", help: "전자세금계산서(전자계산서)면 1 을 눌러요. 세금계산서합계표의 「전자」 칸으로 가요.", codes: [{ code: "1", label: "전자" }, { code: "0", label: "전자 아님" }] }
    : col === "day" ? { name: "일", help: `세금계산서나 영수증에 적힌 날을 숫자로 적어요 (1~${lastDay(ym)}). 비워 두고 Enter 를 치면 윗줄의 날을 물려받아요.` }
    : col === "partner" ? { name: "거래처", help: "이름을 치면 고객과 업체가 떠요. 거래처를 적어야 세금계산서합계표에 들어가요.", keys: [BOOK_KEYS.help] }
    : col === "item" ? { name: "품명", help: "세금계산서의 품목을 적어요. 비워도 돼요." }
    : col === "supply" ? { name: "공급가액", help: vatType(form.type)?.gross ? "건별(14)은 부가세가 든 금액을 적으면 공급가액과 부가세로 나눠 줘요." : "부가세를 뺀 금액이에요. 수량과 단가를 적었으면 저절로 들어와요.", keys: [BOOK_KEYS.zeros] }
    : col === "vat" ? { name: "부가세", help: "공급가액의 10% 가 저절로 들어와요. 세금계산서의 끝전과 다르면 고쳐요." }
    : { name: col === "qty" ? "수량" : "단가", help: "수량과 단가를 둘 다 적으면 공급가액이 저절로 셈해져요. 비우고 넘어가도 돼요." };
  const actions: ShellAction[] = [];
  const more: ShellAction[] = [{ key: "keys", label: "단축키", onClick: () => setKeysOpen(true) }, ...(selLine?.manual && selLine.status !== "approved" ? [{ key: "del", label: "고른 전표 지우기", tone: "danger" as const, onClick: () => removeManual(selLine.manual!) }] : [])];
  const guide = <GuidePanel field={field} chart={chart}>
    {editing && overlaps.length > 0 && <GuideSection title="겹칠 수 있는 거래"><p className="mb-1 text-amber-700 dark:text-amber-300">같은 거래처에 같은 금액이 7일 안에 이미 있어요. 같은 거래면 적지 마세요.</p>
      <ul className="space-y-0.5">{overlaps.slice(0, 4).map((l) => <li key={l.key} className="flex justify-between gap-2"><span className="truncate"><span className="tabular-nums text-muted-foreground">{Number(l.d.slice(5, 7))}.{l.d.slice(8, 10)}</span> {l.source} {l.item}</span><span className="tabular-nums">{signed(l.total)}</span></li>)}</ul></GuideSection>}
    {editing && partnerName.length >= 2 && <GuideSection title={`거래처: ${partnerName}`}>
      <label className="block text-xs text-muted-foreground">사업자등록번호 (숫자 10자리)<input value={form.bizno} onChange={(e) => setForm((x) => ({ ...x, bizno: e.target.value.replace(/[^\d-]/g, "").slice(0, 12) }))} inputMode="numeric" className="mt-0.5 h-8 w-full rounded-md border bg-background px-2 text-[13px] tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label>
      {card.data && chart && card.data.balances.length > 0 && <ul className="mt-1.5 space-y-0.5">{card.data.balances.slice(0, 4).map((b) => <li key={b.k} className="flex justify-between gap-2"><span className="truncate">{chart.accountOf(b.k).name} 잔액</span><span className="tabular-nums">{signed(b.bal)}</span></li>)}</ul>}
    </GuideSection>}
    {editing && form.type === "54" && <GuideSection title="돌려받지 못하는 까닭"><button type="button" className="text-left text-primary underline-offset-2 hover:underline" onClick={() => setReason(true)}>{NO_DEDUCT.find((r) => r.no === form.nd)?.name ?? "까닭 고르기"}</button></GuideSection>}
  </GuidePanel>;

  if (chartError) return <Retry busy={chartLoading} onRetry={chartRetry}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  const loading = trades.isLoading || manuals.isLoading || chartLoading || !chart, failed = (trades.error ?? manuals.error) as Error | null;
  const cellStatic = (l: TradeLine) => <>
    <span className={cn(STATIC, "justify-center px-1 tabular-nums")}>{l.day}</span><span className={STATIC}><span className="truncate">{l.partner}</span></span>
    <span className={cn(STATIC, "gap-1 whitespace-nowrap px-1.5 font-semibold", typeTone(l.code))} title={l.why}>{l.code ? <><span className="tabular-nums">{l.code}</span>{vatType(l.code)?.name}{!l.sure && <span role="img" aria-label="유형 확인 전" className="font-bold text-amber-700 dark:text-amber-300">?</span>}</> : <span className="text-[11px] font-normal">증빙 없음</span>}</span>
    <span className={STATIC}><span className="truncate">{l.item}</span></span><span className={cn(STATIC, "justify-end tabular-nums")}>{l.qty ?? ""}</span><span className={cn(STATIC, "justify-end tabular-nums")}>{l.price ? num(l.price) : ""}</span>
    <span className={cn(STATIC, "justify-end tabular-nums")}>{signed(l.supply)}</span><span className={cn(STATIC, "justify-end tabular-nums")}>{l.vat ? signed(l.vat) : ""}</span><span className={cn(STATIC, "justify-end tabular-nums")}>{signed(l.total)}</span>
    <span className={cn(STATIC, "justify-center px-1")}>{l.e ? "전자" : ""}</span><span className={cn(STATIC, "px-1.5")}>{payName(l.pay)}</span>
    <span className="flex min-w-0 items-center justify-center px-1">{l.status ? <StatusBadge status={l.status} /> : <span className="truncate text-[11px]">{l.source}</span>}</span>
  </>;
  const formRow = (
    <div role="row" aria-selected className={cn(GRID, "border-b border-border/60 bg-primary/[0.07] [&>*]:border-l [&>*]:border-border/50 [&>*:first-child]:border-l-0")}>
      <input ref={regTop("day")} aria-label="일" inputMode="numeric" maxLength={2} autoComplete="off" value={form.day ? String(form.day) : ""} aria-invalid={bad("day") || undefined} onFocus={() => { setZone("top"); setCol("day"); }}
        onChange={(e) => { const t = e.target.value.replace(/\D/g, ""); setForm((x) => ({ ...x, day: t ? dayOf(t, ym) ?? (Number(t) > lastDay(ym) ? x.day : Number(t)) : 0 })); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); nextTop("day"); } }} className={cn(CELL, "px-1 text-center tabular-nums", bad("day") && BAD)} />
      <div className="min-w-0" onFocus={() => { setZone("top"); setCol("partner"); }}><PartnerPick value={form.partner} dense label="거래처" placeholder="" inputRef={regTop("partner")} className={cn("h-8 px-2", bad("partner") && BAD)} onChange={(name) => setForm((x) => ({ ...x, partner: name, bizno: name === x.partner ? x.bizno : "" }))} onEnter={() => nextTop("partner")} /></div>
      <input ref={regTop("type")} aria-label="유형" inputMode="numeric" maxLength={2} autoComplete="off" value={form.type} aria-invalid={bad("type") || undefined} onFocus={() => { setZone("top"); setCol("type"); }} onChange={(e) => setType(e.target.value)} title={vatType(form.type)?.say}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); if (!vatType(form.type)?.use) { setTried(true); toast.error(vatType(form.type)?.why ?? "유형 번호를 적어 주세요", { description: "매출 11~24, 매입 51~62. 오른쪽 안내에 번호가 있어요." }); } else nextTop("type"); } }}
        className={cn(CELL, "px-1.5 font-semibold tabular-nums", typeTone(form.type || null), (bad("type") || (form.type.length === 2 && !vatType(form.type)?.use)) && BAD)} />
      <input ref={regTop("item")} aria-label="품명" autoComplete="off" maxLength={80} value={form.item} onFocus={() => { setZone("top"); setCol("item"); }} onChange={(e) => setForm((x) => ({ ...x, item: e.target.value }))}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); nextTop("item"); } }} className={CELL} />
      <div onFocus={() => { setZone("top"); setCol("qty"); }}><NumCell label="수량" value={form.qty} inputRef={regTop("qty")} onValue={(n) => setForm((x) => withQtyPrice(x, { qty: n }))} onEnter={() => nextTop("qty")} /></div>
      <div onFocus={() => { setZone("top"); setCol("price"); }}><NumCell label="단가" money value={form.price} inputRef={regTop("price")} onValue={(n) => setForm((x) => withQtyPrice(x, { price: n }))} onEnter={() => nextTop("price")} /></div>
      <div onFocus={() => { setZone("top"); setCol("supply"); }}><NumCell label="공급가액" money value={form.supply} invalid={bad("supply")} inputRef={regTop("supply")} onValue={(n) => setForm((x) => ({ ...x, supply: n ?? 0, vat: vatType(x.type)?.gross ? x.vat : withSupply(x, n ?? 0).vat, custom: false }))}
        onEnter={() => { if (vatType(ref.current.form.type)?.gross && !ref.current.form.vat) setForm((x) => withSupply(x, x.supply)); nextTop("supply"); }} /></div>
      <div onFocus={() => { setZone("top"); setCol("vat"); }}><NumCell label="부가세" money value={form.vat} invalid={bad("vat")} inputRef={regTop("vat")} onValue={(n) => setForm((x) => ({ ...x, vat: n ?? 0, custom: false }))} onEnter={() => nextTop("vat")} /></div>
      <span className={cn(STATIC, "justify-end font-medium tabular-nums")}>{tradeTotal(form) ? signed(tradeTotal(form)) : ""}</span>
      <button type="button" ref={regTop("e")} aria-label={`전자: ${form.e ? "전자" : "아님"}. 1 전자, 0 아님`} onFocus={() => { setZone("top"); setCol("e"); }} onClick={() => setForm((x) => ({ ...x, e: !x.e }))}
        onKeyDown={(e) => { if (e.key === "1" || e.key === "0") { e.preventDefault(); setForm((x) => ({ ...x, e: e.key === "1" })); nextTop("e"); } else if (e.key === " ") { e.preventDefault(); setForm((x) => ({ ...x, e: !x.e })); } else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); nextTop("e"); } }} className={cn(CELL, "px-1 text-center")}>{form.e ? "전자" : ""}</button>
      <button type="button" ref={regTop("pay")} aria-label={`분개: ${payName(form.pay)}. 1 현금 2 외상 3 혼합 4 카드`} onFocus={() => { setZone("top"); setCol("pay"); }}
        onKeyDown={(e) => { const p = PAY_CODES.find((x) => x.no === e.key); if (p && !e.ctrlKey && !e.altKey) { e.preventDefault(); setForm((x) => ({ ...x, pay: p.pay, custom: false })); setTimeout(toLines, 0); } else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); nextTop("pay"); } }}
        className={cn(CELL, "px-1.5 text-left", bad("pay") && BAD)}><span className="tabular-nums">{PAY_CODES.find((p) => p.pay === form.pay)?.no}</span> {payName(form.pay)}</button>
      <span className="flex min-w-0 items-center justify-center px-1">{save.isPending ? <span className="text-[11px] text-muted-foreground">저장 중</span> : form.status !== "new" ? <StatusBadge status={form.status} /> : <span className="text-[11px] text-muted-foreground">{isBlankTrade(form) ? "새" : "적는 중"}</span>}</span>
    </div>);
  const lt = sheetTotals(form.rows);

  return (
    <BookShell actions={actions} more={more} guide={guide}
      bar={<div className="flex flex-wrap items-center gap-2">
        <div className="w-52"><MonthNav ym={ym} set={(v) => void setYm(v)} max="2999-12" /></div>
        <select aria-label="사업자" value={company} onChange={(e) => void setCompany(e.target.value)} className={cn(SELECT, "max-w-[14rem]")}>{!company && <option value="">사업자를 골라 주세요</option>}{pick.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="새 전표의 지점" value={form.branch} onChange={(e) => { setBranch(e.target.value); setForm((x) => ({ ...x, branch: e.target.value })); }} className={SELECT}>{BRANCHES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}</select>
        <FilterPick<"all" | VatSide> label="매출·매입" value={side} onChange={setSide} options={[{ value: "all", label: "전체" }, { value: "sale", label: "매출" }, { value: "buy", label: "매입" }]} />
      </div>}
      notes={<>
        <Note>수리, 판매, 매입, 지출 화면에서 저장한 거래는 이 표에 저절로 들어와 있어요 (회색 줄). 여기에는 그 화면에 없는 거래만 적어요. 같은 거래를 또 적으면 매출이나 매입이 두 번 잡혀요. 유형 옆의 「?」는 증빙을 보고 전산이 짐작한 것이라 확인이 필요하다는 뜻이에요.</Note>
        {phone && <Note>매입매출전표는 넓은 화면(PC)에서 적어요. 휴대폰에서는 이 달에 들어온 거래를 볼 수 있어요.</Note>}
        {manuals.data && !can.write && !phone && <Note>전표를 적으려면 「전표 입력」 권한이 있어야 해요. 관리자가 계정 관리에서 줄 수 있어요.</Note>}
      </>}>
      {phone ? (
        <ul className="space-y-2">{loading ? <Skeleton className="h-24 rounded-2xl" /> : !shown.length ? <li className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">이 달에 부가세 칸이 있는 거래가 없어요.</li> : shown.map((l) => (
          <li key={l.key} className="rounded-2xl border bg-card p-3 text-sm"><div className="flex items-baseline justify-between gap-2"><span className="min-w-0 truncate font-medium">{l.partner || "거래처 없음"}</span><span className="shrink-0 tabular-nums font-semibold">{signed(l.total)}</span></div>
            <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground"><span className="tabular-nums">{Number(l.d.slice(5, 7))}.{l.d.slice(8, 10)}</span><span className={typeTone(l.code)}>{l.code ? `${l.code} ${vatType(l.code)?.name}` : "증빙 없음"}</span><span className="min-w-0 truncate">{l.item}</span><span>공급 {signed(l.supply)}</span>{!!l.vat && <span>세액 {signed(l.vat)}</span>}<span>{l.status ? MANUAL_STATUS[l.status] : l.source}</span></p></li>))}</ul>
      ) : <>
        <div ref={topBox} role="table" aria-label="매입매출전표" onKeyDownCapture={topKeys} onCompositionEnd={(e) => { if (topBox.current?.contains(e.target as Node)) ime.end(e); }} data-book-fit className="overflow-x-auto rounded-xl border bg-card">
          <div className="min-w-[53rem]">
            <div role="row" className={cn(GRID, "border-b-2 border-foreground/30 bg-muted text-xs font-semibold [&>span]:px-2 [&>span]:py-2")}>
              <span className="!px-1 text-center">일</span><span>거래처</span><span className="!px-1.5">유형</span><span>품명</span><span className="text-right">수량</span><span className="text-right">단가</span><span className="text-right">공급가액</span><span className="text-right">부가세</span><span className="text-right">합계</span><span className="!px-1 text-center">전자</span><span className="!px-1.5">분개</span><span className="!px-1 text-center">상태</span>
            </div>
            <div className="max-h-[calc(100dvh-34rem)] min-h-[9rem] overflow-y-auto">
              {loading ? <div className="space-y-1 p-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8" />)}</div> : failed ? <div className="p-3"><Retry busy={trades.isFetching} onRetry={() => { void trades.refetch(); void manuals.refetch(); }}>거래를 읽지 못했어요. {failed.message}</Retry></div> : <>
                {shown.map((l) => l.key === form.key && !form.lock ? <div key={l.key}>{formRow}</div> : (
                  <div key={l.key} role="row" tabIndex={-1} ref={(el) => { if (el) cells.current.set(`row:${l.key}`, el); }} aria-selected={sel === l.key || undefined} onMouseDown={(e) => { e.preventDefault(); void select(l.key); }} onKeyDown={(e) => staticKeys(e, l)}
                    className={cn(GRID, "cursor-default border-b border-border/60 outline-none focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))] [&>*]:border-l [&>*]:border-border/50 [&>*:first-child]:border-l-0", l.kind === "auto" || l.status === "approved" ? "bg-muted/40 text-muted-foreground" : "", sel === l.key && "bg-primary/[0.07]")}>{cellStatic(l)}</div>))}
                {!form.id && can.write && formRow}
                {!shown.length && !can.write && <p className="p-4 text-sm text-muted-foreground">이 달에 부가세 칸이 있는 거래가 없어요.</p>}
              </>}
            </div>
            <div role="row" className={cn(GRID, "border-t-2 border-foreground/30 bg-sky-500/10 text-[13px] font-semibold [&>span]:px-2 [&>span]:py-1.5")}>
              <span /><span>합계</span><span /><span className="col-span-3 font-normal text-muted-foreground">{shown.length}건 (전산 {shown.filter((l) => l.kind === "auto").length}, 손으로 {shown.filter((l) => l.kind === "manual").length})</span>
              <span className="text-right tabular-nums">{signed(sums.supply)}</span><span className="text-right tabular-nums">{signed(sums.vat)}</span><span className="text-right tabular-nums">{signed(sums.total)}</span><span /><span /><span />
            </div>
          </div>
        </div>

        {editing ? (
          <div className="rounded-xl border bg-card">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-1.5 text-[13px]" aria-live="polite">
              <span className="font-semibold">분개</span>{form.rows.length > 0 && <><span>차변 <b className="tabular-nums">{num(lt.dr)}</b></span><span>대변 <b className="tabular-nums">{num(lt.cr)}</b></span>
                <span className={cn("font-semibold tabular-nums", lt.diff ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300")}>차액 {num(Math.abs(lt.diff))}</span></>}
              {error && <span role="alert" className="font-medium text-rose-700 dark:text-rose-300">{error}</span>}
              {notes.map((n) => <span key={n} className="text-amber-700 dark:text-amber-300">{n}</span>)}
              {form.lock && <span className="text-muted-foreground">{form.lock}</span>}
              <span className="flex-1" />
              {can.write && <label className="flex items-center gap-1.5 text-muted-foreground">다 적으면<select aria-label="다 적으면" value={auto} onChange={(e) => { const v = e.target.value as SaveMode; setAuto(v); keepAuto(v); }} className={cn(SELECT, "h-8")}>
                {(["draft", "submit", ...(can.approve ? ["approve"] : [])] as SaveMode[]).map((m) => <option key={m} value={m}>{AUTO_LABEL[m]}</option>)}</select></label>}
            </div>
            <div ref={lineBox} role="table" aria-label="분개" onKeyDownCapture={lineKeys} onCompositionEnd={(e) => { if (lineBox.current?.contains(e.target as Node)) ime.end(e); }} onFocusCapture={(e) => { if (!lineBox.current?.contains(e.target as Node)) return; for (const [id, el] of cells.current) if (el === e.target && id.startsWith("L:")) { const [, r, c] = id.split(":"); setZone("lines"); setLineCur({ row: Number(r), col: c as SCol }); } }}>
              <div role="row" className={cn(LINES_GRID, "border-b bg-muted/60 text-xs font-semibold [&>span]:px-2 [&>span]:py-1.5")}><span className="!px-1.5">구분</span><span>계정과목</span><span>거래처</span><span>적요</span><span className="text-right">차변</span><span className="text-right">대변</span></div>
              {form.rows.length && chart ? <VoucherRows v={lineVoucher} chart={chart} api={api} active={zone === "lines" && !form.lock} curRow={zone === "lines" ? lineCur.row : -1} checked={false} problems={problems.filter((p) => p.line !== undefined).map((p) => ({ text: p.text, row: p.line, col: "code" as SCol }))} lines />
                : <p className="px-3 py-3 text-[13px] text-muted-foreground">위에서 유형과 금액을 적고 분개 칸에서 1 현금, 2 외상, 3 혼합, 4 카드를 누르면 여기에 분개가 만들어져요.</p>}
            </div>
          </div>
        ) : selLine?.voucher ? <SplitLines id={selLine.voucher} /> : <p className="rounded-xl border bg-card px-3 py-3 text-[13px] text-muted-foreground">줄을 고르면 그 거래의 분개가 여기에 보여요.</p>}
        {!!manuals.data?.waiting && <p className="text-xs text-muted-foreground">승인을 기다리는 전표가 모두 {manuals.data.waiting}장 있어요. <Link to={pick.link("approve")} className="text-primary underline-offset-2 hover:underline">승인 화면에서 보기</Link></p>}
      </>}

      <AlertDialog open={!!ask} onOpenChange={(o) => { if (!o) setAsk(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>겹치는 거래가 있어요</AlertDialogTitle><AlertDialogDescription>같은 거래처에 같은 금액의 거래가 7일 안에 이미 있어요. 수리, 판매, 매입, 지출 화면에서 저장한 거래는 저절로 들어와 있으니, 같은 거래라면 여기에 또 적지 마세요.</AlertDialogDescription></AlertDialogHeader>
          <ul className="space-y-1 text-sm">{ask?.list.slice(0, 5).map((l) => <li key={l.key} className="flex justify-between gap-3 rounded-lg border px-2.5 py-1.5"><span className="min-w-0 truncate"><span className="tabular-nums text-muted-foreground">{Number(l.d.slice(5, 7))}월 {Number(l.d.slice(8, 10))}일</span> {l.source} · {l.partner} {l.item && `· ${l.item}`}</span><span className="shrink-0 tabular-nums">{signed(l.total)}</span></li>)}</ul>
          <AlertDialogFooter><AlertDialogCancel autoFocus onClick={() => { setAsk(null); focusTop("partner"); }}>다시 볼게요</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const m = ask!.mode; okSnap.current = tradeSnap(ref.current.form); setAsk(null); void commit(m, true); }}>다른 거래예요, 저장</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={reason} onOpenChange={(o) => { if (!o) { setReason(false); focusTop(ref.current.form.nd ? "item" : "type"); } }}>
        <DialogContent className="sm:max-w-md" onKeyDown={(e) => { const r = NO_DEDUCT.find((x) => x.no === e.key); if (r) { e.preventDefault(); setForm((x) => ({ ...x, nd: r.no, custom: false })); setReason(false); setTimeout(() => focusTop("item"), 0); } }}>
          <DialogHeader className="text-left"><DialogTitle>부가세를 돌려받지 못하는 까닭</DialogTitle><DialogDescription>54 불공은 까닭을 골라야 해요. 번호를 누르면 골라져요. 이 부가세는 돌려받지 못하고 원가에 들어가요.</DialogDescription></DialogHeader>
          <ul className="space-y-1">{NO_DEDUCT.map((r) => <li key={r.no}><button type="button" autoFocus={r.no === (form.nd ?? "1")} className={cn("flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", form.nd === r.no && "border-primary bg-primary/5")}
            onClick={() => { setForm((x) => ({ ...x, nd: r.no, custom: false })); setReason(false); setTimeout(() => focusTop("item"), 0); }}><b className="w-4 tabular-nums text-primary">{r.no}</b>{r.name}</button></li>)}</ul>
        </DialogContent>
      </Dialog>
      <Dialog open={keysOpen} onOpenChange={setKeysOpen}>
        <DialogContent className="sm:max-w-lg"><DialogHeader className="text-left"><DialogTitle>단축키</DialogTitle><DialogDescription>마우스 없이 이어서 적을 수 있어요.</DialogDescription></DialogHeader>
          <ul className="divide-y text-sm">{[["Enter, Tab", "다음 칸. 분개 칸에서는 아래 분개로, 분개가 맞으면 저장하고 다음 줄로"], ["Shift+Enter", "앞 칸"], ["유형 칸", "두 자리 번호를 치면 바로 다음 칸 (11 과세 매출, 51 과세 매입 …)"], ["분개 칸에서 1~4", "1 현금, 2 외상, 3 혼합, 4 카드"], ["전자 칸에서 1, 0", "1 전자, 0 아님"], ["금액 칸에서 +", "000 을 붙여요"], ["↑↓", "윗줄, 아랫줄"], ["Ctrl+S", "쓰는 중으로 저장"], ["Ctrl+Enter", "승인 올리기"], ["Esc", "적던 것 버리기. 분개 칸에서는 위로"], ["Ctrl+Insert, Ctrl+Delete", "분개 줄 넣기, 지우기"]].map(([k, d]) => <li key={k} className="flex gap-3 py-2"><span className="w-44 shrink-0 font-medium">{k}</span><span>{d}</span></li>)}</ul>
        </DialogContent>
      </Dialog>
    </BookShell>
  );
}
