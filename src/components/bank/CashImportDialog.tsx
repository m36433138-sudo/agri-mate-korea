import { useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardPaste, FileSpreadsheet, Loader2, Sheet, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Note, Warn } from "@/components/accounting/AccParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { kstToday, won } from "@/components/purchases/purchaseData";
import {
  branchCheck, carryHasNote, CASH_BRANCHES, CASH_ISSUE_LABEL, CASH_SKIP_LABEL, cashSourceKeys, defaultCashTab, parseCashSheet, parseCashText, pickCashSheet, readCashFile, reasonLines, toImportRows,
  type CashBranch, type CashSheetResult,
} from "@/lib/cashBookSheet";
import { pickBankFile, safeFileName } from "@/lib/bankExcel";
import { cn } from "@/lib/utils";
import { bankRpc } from "./bankData";
import { Chip } from "./BankParts";
import { invalidateCash, readSheetTab, useCashSourceKeys, type CashSummary, type ImportResult } from "./cashData";

const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);
/** names = 지점을 확인할 이름들 (자세한 것부터: 시트 이름 → 파일 이름) */
type Loaded = { values: unknown[][]; from: string; names: string[]; source: "sheet_import" | "excel_import" };
const wrap = "[overflow-wrap:anywhere]";
/** 날짜를 못 읽은 줄에 골라 준 날짜 (시트 줄 번호 → 날짜와 그 줄의 원래 글) */
type DateFix = Record<number, { date: string; raw: string; preview: string }>;
const OPENING_FROM: Record<CashSheetResult["openingFrom"], string> = { row: "이월 줄에서 읽음", derived: "첫 줄 잔액에서 거꾸로 셈", none: "시트에 없어서 0원으로 봄" };

/** 현금 출납부 시트 한 번 가져오기 (관리자): 읽기 → 미리보기 → 가져오기. 같은 줄은 다시 넣지 않는다 */
export function CashImportDialog({ settings, initialBranch, onClose }: { settings: CashSummary[]; initialBranch: CashBranch; onClose: () => void }) {
  const qc = useQueryClient(), today = kstToday();
  const [branch, setBranch] = useState<CashBranch>(initialBranch);
  const [tab, setTab] = useState(defaultCashTab(initialBranch));
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [startYear, setStartYear] = useState("");
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // 읽지 못한 줄 확인: 표시한 그때의 목록을 적어 두고, 목록이 달라지면 다시 묻는다
  const [okSig, setOkSig] = useState<string | null>(null);
  const [okAgain, setOkAgain] = useState(false);
  const [dateFix, setDateFix] = useState<DateFix>({});
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const input = useRef<HTMLInputElement>(null), turn = useRef(0);
  const current = settings.find((s) => s.branch === branch);

  const reset = () => { turn.current++; setLoaded(null); setErr(null); setReading(false); setOkSig(null); setOkAgain(false); setStartYear(""); setDateFix({}); };
  const read = async (get: () => Promise<Loaded>) => {
    reset();
    const mine = turn.current;
    setReading(true);
    try { const got = await get(); if (mine === turn.current) setLoaded(got); }
    catch (e) { if (mine === turn.current) setErr((e as Error).message); }
    finally { if (mine === turn.current) setReading(false); }
  };
  const readTab = () => read(async () => ({ values: await readSheetTab(tab.trim()), from: tab.trim(), names: [tab.trim()], source: "sheet_import" }));
  const readFile = (files: FileList | null) => {
    const got = pickBankFile(files);
    if (!got.file) { setErr(got.error ?? null); return; }
    const file = got.file;
    void read(async () => {
      const hit = pickCashSheet(await readCashFile(file), tab);
      if (!hit) throw new Error("파일에서 현금 출납부를 찾지 못했어요. 「날짜」와 「입금」·「출금」 열이 있는지 확인해 주세요.");
      return { values: hit.values, from: `${safeFileName(file.name)} · ${hit.name}`, names: [hit.name, file.name], source: "excel_import" };
    });
  };
  const readPaste = () => {
    reset();
    if (!pasteText.trim()) { setErr("붙여 넣은 글이 없어요. 시트에서 머리글 줄부터 끝 줄까지 복사해 붙여 넣어 주세요."); return; }
    try { setLoaded({ values: parseCashText(pasteText), from: `표 붙여넣기 (${branch})`, names: [], source: "sheet_import" }); }
    catch (e) { setErr((e as Error).message); return; }
    setPasteOpen(false);
  };
  // 지점을 바꾸면 붙여 넣어 둔 표도 비운다 (다른 지점 표가 새 지점으로 들어가지 않게)
  const pickBranch = (b: CashBranch) => { if (b === branch) return; setBranch(b); setTab(defaultCashTab(b)); setPasteText(""); setPasteOpen(false); reset(); };

  const parsed = useMemo((): { d?: CashSheetResult; error?: string } => {
    if (!loaded) return {};
    const dateOverrides = Object.fromEntries(Object.entries(dateFix).map(([row, f]) => [row, f.date]));
    try { return { d: parseCashSheet(loaded.values, { today, startYear: /^20\d{2}$/.test(startYear) ? Number(startYear) : null, dateOverrides }) }; } catch (e) { return { error: (e as Error).message }; }
  }, [loaded, today, startYear, dateFix]);
  const d = parsed.d;
  // 날짜를 못 읽은 줄 + 이미 날짜를 골라 준 줄 (고친 뒤에도 목록에 남아 지울 수 있게)
  const dateRows = useMemo(() => {
    const m = new Map<number, { row: number; raw: string; preview: string }>();
    for (const [row, f] of Object.entries(dateFix)) m.set(Number(row), { row: Number(row), raw: f.raw, preview: f.preview });
    for (const i of d?.issues ?? []) if ((i.reason === "date" || i.reason === "nodate") && !m.has(i.row)) m.set(i.row, { row: i.row, raw: i.raw ?? "", preview: i.preview ?? "" });
    return [...m.values()].sort((a, b) => a.row - b.row);
  }, [d, dateFix]);
  const fixDate = (it: { row: number; raw: string; preview: string }, date: string) => {
    setOkSig(null);
    setDateFix((prev) => {
      const next = { ...prev };
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) next[it.row] = { date, raw: it.raw, preview: it.preview }; else delete next[it.row];
      return next;
    });
  };
  const issueSig = d ? d.issues.map((i) => `${i.row}:${i.reason}`).join(",") : "", okIssues = okSig != null && okSig === issueSig;
  const known = useCashSourceKeys(branch, !!d);
  const fresh = useMemo(() => (d && known.data ? cashSourceKeys(branch, d.rows).map((k) => !known.data!.has(k)) : null), [d, known.data, branch]);
  const freshCount = fresh?.filter(Boolean).length ?? 0;
  const { named, wrong: wrongBranch, mixed: mixedBranch } = branchCheck(loaded?.names ?? [], branch);
  const again = !!current?.imported_at;
  // DB(0115)와 같은 규칙: 더 이른 기초 잔액이 이기고, 이미 가져온 지점의 같은 날짜 기초 잔액은 그대로 둔다
  const keepsOpening = !!d?.openingDate && !!current?.opening_date && (d.openingDate > current.opening_date || (d.openingDate === current.opening_date && again));
  const gapBefore = !!d && !keepsOpening && !!current?.opening_date && d.rows.length > 0 && d.rows.every((r) => r.date < current.opening_date!) && d.closing !== current.opening_balance;
  // 기초 잔액 줄을 읽지 못했고 다른 데서도 알 수 없으면 0원으로 넣지 않는다
  const noOpening = !!d?.openingUnread && d.openingFrom === "none" && !keepsOpening;

  const problems: string[] = [];
  if (!d) problems.push(reading ? "시트를 읽고 있어요" : "먼저 「시트 읽기」를 누르거나 파일을 고르거나 표를 붙여 넣어 주세요");
  else {
    if (wrongBranch) problems.push(`「${loaded!.from}」은 ${named} 것이에요. 지점을 확인해 주세요`);
    if (d.rows.length === 0) problems.push("가져올 거래가 없어요");
    else if (!fresh) problems.push(known.error ? "이미 가져온 줄을 확인하지 못했어요" : "이미 가져온 줄이 있는지 확인하고 있어요");
    else if (freshCount === 0) problems.push("새로 넣을 줄이 없어요. 모두 이미 가져왔어요");
    if (d.rows.length > 20000) problems.push("한 번에 20,000줄까지 가져올 수 있어요");
    if (d.future > 0) problems.push(`오늘보다 뒤 날짜인 줄이 ${d.future}개 있어요. 연도를 확인해 주세요`);
    if (noOpening) problems.push(`${d.openingUnread!.row}행 기초 잔액 줄의 금액을 읽지 못했어요. 시트에서 숫자로 고친 뒤 다시 읽어 주세요`);
    if (d.issues.length > 0 && !okIssues) problems.push("읽지 못한 줄을 확인하고 표시해 주세요");
    if (again && !okAgain) problems.push("이미 가져온 지점이에요. 다시 가져올지 표시해 주세요");
  }

  const save = useMutation({
    mutationFn: () => bankRpc<ImportResult>("import_cash_book_entries", {
      p_branch: branch, p_tab: loaded!.from, p_opening_balance: d!.openingBalance, p_opening_date: d!.openingDate, p_rows: toImportRows(branch, d!.rows, loaded!.source),
    }),
    onSuccess: (r) => {
      void invalidateCash(qc);
      toast.success(`${branch} 현금 출납부 ${r.inserted.toLocaleString("ko-KR")}줄을 가져왔어요`, { description: `${r.skipped ? `이미 있던 ${r.skipped}줄은 건너뛰었어요. ` : ""}지금 잔액 ${won(Number(r.balance))}`, duration: 10_000 });
      onClose();
    },
    onError: (e: Error) => toast.error("가져오지 못했어요", { description: e.message }),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-2xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="구글시트에서 가져오기" onClose={onClose} onSave={() => save.mutate()} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} saveLabel="가져오기" />
        <DialogDescription className="sr-only">현금 출납부 시트를 한 번 가져와요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          <Note>시트에 적어 온 현금 출납부를 한 번만 옮겨요. 그 뒤로는 앱에서 적어 주세요. 앱에서 적은 것은 시트에 올라가지 않아요.</Note>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">지점</p>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="지점">
              {CASH_BRANCHES.map((b) => <Chip key={b} on={branch === b} disabled={save.isPending} onClick={() => pickBranch(b)}>{b}</Chip>)}
              {again && <Badge variant="secondary" className="text-xs">{kstDate(current!.imported_at!)} 가져옴</Badge>}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cash-tab">구글 시트 탭 이름</Label>
            <div className="flex gap-2">
              <Input id="cash-tab" className="h-11 min-w-0" value={tab} disabled={save.isPending} onChange={(e) => { setTab(e.target.value); reset(); }} />
              <Button className="h-11 shrink-0" disabled={!tab.trim() || reading || save.isPending} onClick={() => void readTab()}>{reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sheet className="h-4 w-4 mr-1.5" />}{reading ? <span className="sr-only">읽는 중</span> : "시트 읽기"}</Button>
            </div>
            <div className="flex flex-wrap gap-x-3">
              <Button variant="ghost" size="sm" className="px-1 h-9 text-muted-foreground" disabled={reading || save.isPending} onClick={() => input.current?.click()}><FileSpreadsheet className="h-4 w-4 mr-1" />시트를 못 읽으면 엑셀·CSV 파일로 넣기</Button>
              <Button variant="ghost" size="sm" className="px-1 h-9 text-muted-foreground" disabled={reading || save.isPending} aria-expanded={pasteOpen} onClick={() => setPasteOpen((o) => !o)}><ClipboardPaste className="h-4 w-4 mr-1" />표 붙여넣기로 넣기</Button>
            </div>
            <input ref={input} type="file" accept=".xls,.xlsx,.csv" className="hidden" aria-label="현금 출납부 파일" onChange={(e) => { if (e.target.files?.length) readFile(e.target.files); e.target.value = ""; }} />
            {pasteOpen && (
              <div className="rounded-2xl border p-3 space-y-2">
                <Label htmlFor="cash-paste"><b>{branch}</b> 현금 출납부로 붙여넣기</Label>
                <Textarea id="cash-paste" rows={6} className="font-mono text-xs" placeholder="구글 시트나 엑셀에서 머리글 줄(날짜·입금·출금…)부터 끝 줄까지 골라 복사한 뒤 여기에 붙여 넣어 주세요" value={pasteText} disabled={save.isPending} onChange={(e) => setPasteText(e.target.value)} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">지금 고른 지점은 <b className="text-foreground">{branch}</b>이에요. 지점을 바꾸면 붙여 넣은 표는 비워져요. 붙여 넣은 글은 저장하지 않고 미리보기에만 써요.</p>
                  <Button className="h-10 ml-auto" disabled={save.isPending} onClick={readPaste}>표 읽기</Button>
                </div>
              </div>
            )}
          </div>
          {(err ?? parsed.error) && <Warn><span className={wrap}>{err ?? parsed.error}</span></Warn>}

          {again && (
            <label className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <Checkbox className="mt-0.5" checked={okAgain} onCheckedChange={(v) => setOkAgain(v === true)} />
              <span className={cn("min-w-0", wrap)}><b>{branch}은 {kstDate(current!.imported_at!)}에 이미 가져왔어요</b> ({current!.imported_tab}, {current!.imported_count.toLocaleString("ko-KR")}줄). 다시 가져오면 똑같은 줄은 건너뛰어요. 시트에서 날짜·금액·적요를 고친 줄과 앱에서 지운 줄은 새로 들어와요. 확인했으면 표시해 주세요.</span>
            </label>
          )}

          {d && loaded && (
            <section aria-label="미리보기" className="space-y-3">
              <p className="text-sm font-semibold break-all">{loaded.from}</p>
              {wrongBranch && <Warn>이름은 {named}인데 지점은 {branch}으로 골라져 있어요. 지점을 바꿔 주세요.</Warn>}
              {mixedBranch && <Warn>파일이나 시트 이름에 다른 지점 이름도 적혀 있어요. <b>{branch}</b> 현금 출납부가 맞는지 확인해 주세요.</Warn>}
              {d.yearless && (
                <div className="rounded-2xl border p-3 space-y-1.5 text-sm">
                  <Label htmlFor="cash-year">첫 줄의 연도</Label>
                  <Input id="cash-year" inputMode="numeric" maxLength={4} className="h-10 w-28" placeholder={d.rows[0]?.date.slice(0, 4)} value={startYear} onChange={(e) => { setStartYear(e.target.value.replace(/\D/g, "")); setOkSig(null); }} />
                  <p className="text-xs text-muted-foreground">{d.yearGuessed ? "시트에 연도가 없어서 짐작했어요. 아래 기간이 맞는지 꼭 확인해 주세요." : "연도 없이 적힌 날짜가 있어요. 아래 기간이 다르면 고쳐 주세요."}</p>
                </div>
              )}
              <dl className="rounded-2xl border p-3 text-sm space-y-1.5 tabular-nums">
                <Line k="기간" v={d.rows.length ? `${d.rows.reduce((m, r) => (r.date < m ? r.date : m), d.rows[0].date)} ~ ${d.rows.reduce((m, r) => (r.date > m ? r.date : m), d.rows[0].date)}` : "-"} />
                <Line k="건수" v={<>{d.rows.length.toLocaleString("ko-KR")}건{fresh && <span className="text-muted-foreground font-normal"> (새로 {freshCount.toLocaleString("ko-KR")} · 이미 있음 {(d.rows.length - freshCount).toLocaleString("ko-KR")})</span>}</>} />
                <Line k="기초 잔액" v={<>{won(d.openingBalance)}<span className="block text-xs font-normal text-muted-foreground">{OPENING_FROM[d.openingFrom]}</span>{carryHasNote(d.openingNote) && <span className="block text-xs font-normal text-muted-foreground break-words">{d.openingNote}</span>}</>} />
                <Line k="입금 합계" v={`+${won(d.totalIn)}`} />
                <Line k="출금 합계" v={`−${won(d.totalOut)}`} />
                <Line k="기말 잔액" v={<b>{won(d.closing)}</b>} />
                <Line k="시트 마지막 잔액" v={d.sheetClosing == null ? "없음" : won(d.sheetClosing)} />
                <Line k="시트 잔액과 다른 줄" v={<span className={cn(d.mismatches > 0 && "text-amber-700 dark:text-amber-300")}>{d.mismatches.toLocaleString("ko-KR")}건</span>} />
              </dl>
              {keepsOpening && <Note>기초 잔액은 이미 적힌 것({current!.opening_date}, {won(current!.opening_balance)})을 그대로 써요.</Note>}
              {d.openingUnread && (
                <Warn>
                  <span className={wrap}><b>{d.openingUnread.row}행 기초 잔액 줄의 금액을 읽지 못했어요</b>{d.openingUnread.preview && <> ({d.openingUnread.preview})</>}. {keepsOpening ? "기초 잔액은 이미 적힌 것을 그대로 써요."
                    : d.openingFrom === "derived" ? `그 줄 대신 첫 거래 줄의 잔액에서 거꾸로 세어 ${won(d.openingBalance)}으로 봤어요. 맞는지 꼭 확인해 주세요.`
                    : "0원으로 넣지 않아요. 시트에서 숫자로 고친 뒤 다시 읽어 주세요."}</span>
                </Warn>
              )}
              {!keepsOpening && !d.openingUnread && d.openingFrom === "none" && <Warn>이월 줄도 잔액 열도 없어서 기초 잔액을 모르겠어요. 가져온 뒤 「기초 잔액」에서 적어 주세요.</Warn>}
              {gapBefore && <Warn>이 시트의 마지막 잔액이 지금 기초 잔액({won(current!.opening_balance)})과 달라요. 빠진 기간이 없는지 확인해 주세요.</Warn>}
              <div className="text-xs text-muted-foreground space-y-1">
                <p className={wrap}><b>인식한 열</b> {d.columns.map((c) => (c.header === c.label ? c.label : `${c.label} ← ${c.header}`)).join(", ")}</p>
                {d.ignoredColumns.length > 0 && <p className={wrap}><b>안 쓰는 열</b> {d.ignoredColumns.join(", ")}</p>}
                {d.skipped.length > 0 && <p className="break-words"><b>건너뛴 줄 {d.skipped.length}개</b> {reasonLines(d.skipped, CASH_SKIP_LABEL)}</p>}
              </div>
              {d.mismatches > 0 && <Warn>시트 잔액과 더한 값이 다른 줄이 있어요. 처음 어긋나는 곳: {d.rows.filter((r) => r.breaks).slice(0, 8).map((r) => `${r.row}행(${won(r.diff)})`).join(", ")}{d.rows.filter((r) => r.breaks).length > 8 ? " …" : ""}. 가져온 뒤의 잔액은 시트 잔액이 아니라 입금·출금을 더한 값이에요.</Warn>}
              {d.backward > 0 && <Warn>날짜가 앞줄보다 이른 줄이 {d.backward}개 있어요. 연도가 잘못 붙지 않았는지 기간을 확인해 주세요.</Warn>}
              {d.future > 0 && <Warn>오늘보다 뒤 날짜인 줄이 {d.future}개 있어요. 연도를 고치거나 시트의 날짜를 바로잡아 주세요.</Warn>}
              {dateRows.length > 0 && (
                <div className="rounded-2xl border p-3 space-y-2 text-sm">
                  <p className="font-semibold">날짜를 못 읽은 줄 {dateRows.length}개</p>
                  <p className="text-xs text-muted-foreground">날짜를 골라 주면 그 줄도 같이 들어가고 잔액을 다시 맞춰요. 시트는 바뀌지 않아요.</p>
                  <ul className="divide-y">
                    {dateRows.map((it) => {
                      const fixed = dateFix[it.row]?.date ?? "";
                      return (
                        <li key={it.row} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          <span className="min-w-0 flex-1 basis-40">
                            <span className={cn("block tabular-nums", wrap)}>{it.row}행 · {it.raw ? `날짜 칸 「${it.raw}」` : "날짜 칸 비어 있음"}{fixed && <Badge variant="secondary" className="ml-1.5 text-xs">고침</Badge>}</span>
                            {it.preview && <span className={cn("block text-xs text-muted-foreground", wrap)}>{it.preview}</span>}
                          </span>
                          <span className="flex items-center gap-1">
                            <Input type="date" className="h-10 w-40" aria-label={`${it.row}행 날짜`} max={today} value={fixed} disabled={save.isPending} onChange={(e) => fixDate(it, e.target.value)} />
                            {fixed && <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label={`${it.row}행 고친 날짜 지우기`} disabled={save.isPending} onClick={() => fixDate(it, "")}><X className="h-4 w-4" /></Button>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {d.issues.length > 0 && (
                <label className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                  <Checkbox className="mt-0.5" checked={okIssues} onCheckedChange={(v) => setOkSig(v === true ? issueSig : null)} />
                  <span className="min-w-0 break-words"><b>읽지 못한 줄이 {d.issues.length}개 있어요.</b> {reasonLines(d.issues, CASH_ISSUE_LABEL)}. 시트에서 고친 뒤 다시 읽거나, 이 줄을 빼고 가져오려면 표시해 주세요.</span>
                </label>
              )}
              {known.error && <Warn>이미 가져온 줄을 확인하지 못했어요: {(known.error as Error).message} <button type="button" className="underline underline-offset-2" onClick={() => void known.refetch()}>다시 확인</button></Warn>}
              <ul className="rounded-2xl border divide-y text-sm">
                {d.rows.map((r, i) => ({ r, isNew: fresh?.[i] })).slice(-50).reverse().map(({ r, isNew }) => (
                  <li key={r.seq} className="px-3 py-2">
                    <span className="flex flex-wrap justify-between gap-x-3"><span className="min-w-0 break-words">{r.description}</span><span className="ml-auto tabular-nums font-semibold">{r.direction === "in" ? "+" : "−"}{won(r.amount)}</span></span>
                    <span className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground tabular-nums">
                      <span>{r.date} · {r.row}행{isNew === false && " · 이미 있음"}</span>
                      <span className={cn("ml-auto", r.diff && "text-amber-700 dark:text-amber-300")}>잔액 {won(r.running)}{r.diff ? ` (시트 ${won(r.sheetBalance)})` : ""}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {d.rows.length > 50 && <Note>마지막 50줄만 보여 줘요. 가져오기를 누르면 {d.rows.length.toLocaleString("ko-KR")}줄을 모두 맞춰요.</Note>}
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Line({ k, v }: { k: string; v: ReactNode }) {
  return <div className="flex justify-between gap-3"><dt className="shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 text-right font-semibold break-words">{v}</dd></div>;
}
