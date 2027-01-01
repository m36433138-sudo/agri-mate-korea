import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import type { Chart } from "@/lib/chart";
import { MANUAL_STATUS, type BookLine } from "@/lib/ledgerBooks";
import { cn } from "@/lib/utils";
import { AccountPick } from "./AccountPick";
import { useManualDelete, useManualSave, useVoucher } from "./bookData";
import { originOf, type SplitVoucher } from "./guideData";
import { Money, money } from "./Money";
import { MoneyBox } from "./MoneyBox";
import { PartnerPick } from "./PartnerPick";
import { useBookKeys } from "./shortcuts";
import { useChart } from "./useChart";

export type SplitLinesProps = {
  /** 고른 줄의 전표 (gl_book·gl_list 줄의 id). 없으면 「줄을 고르면 분개가 보여요」 */
  id?: string | null;
  /** id 대신 전표의 key (「manual|<id>」 …) */
  vkey?: string | null;
  /** id 대신 손 전표의 id (gl_manual.id: 아직 승인하지 않은 전표도) */
  manual?: string | null;
  /** 읽지 않고 이 전표를 그대로 보인다 (입력 화면이 들고 있는 전표) */
  voucher?: SplitVoucher | null;
  /** 닫기 (휴대폰의 창, 넓은 화면의 ×). 안 주면 × 가 없다 */
  onClose?: () => void;
  /** 손 전표의 「고치기」를 화면이 맡을 때. 안 주면 이 칸에서 바로 고친다 */
  onEdit?: (v: SplitVoucher) => void;
  /** 고치거나 지운 뒤 (장부는 저절로 다시 읽는다. 고른 줄을 풀 때 쓴다) */
  onChanged?: (what: "saved" | "deleted") => void;
  /** 줄을 고르지 않았을 때의 글 */
  empty?: ReactNode;
  className?: string;
};

type Row = { s: "D" | "C"; code: string; k: string; p: string; m: string; a: number | null };
const toRows = (lines: BookLine[], chart: Chart | undefined): Row[] => lines.map((l) => ({ s: l.s, k: l.k, code: chart ? chart.accountOf(l.k).code : l.k.replace(/^acc:/, ""), p: l.p ?? "", m: l.m ?? "", a: l.a }));
/** 고친 줄 → 저장할 줄. 계정을 바꾼 줄만 열쇠를 acc:<번호> 로 새로 쓴다 (저절로 만든 열쇠는 그대로) */
export const splitToLines = (rows: { s: "D" | "C"; code: string; k: string; p: string; m: string; a: number | null }[], codeOf: (k: string) => string): BookLine[] =>
  rows.filter((r) => r.code && r.a).map((r) => ({ k: r.k && codeOf(r.k) === r.code ? r.k : `acc:${r.code}`, s: r.s, a: r.a as number, ...(r.p.trim() ? { p: r.p.trim() } : {}), ...(r.m.trim() ? { m: r.m.trim() } : {}) }));
export const splitSums = (rows: { s: "D" | "C"; a: number | null }[]) => { const dr = rows.reduce((n, r) => n + (r.s === "D" ? r.a ?? 0 : 0), 0), cr = rows.reduce((n, r) => n + (r.s === "C" ? r.a ?? 0 : 0), 0); return { dr, cr, gap: dr - cr }; };

const th = "h-7 whitespace-nowrap border-b border-foreground/20 px-2.5 text-xs font-semibold text-foreground/75", td = "h-8 border-b px-2.5 align-middle";
/**
 * 아래 분개 칸: 장부에서 고른 줄의 전표를 차변·대변 줄로 보인다. BookShell 의 split 에 넣는다.
 *   <BookTable onCursor={(r) => setAt(r?.id ?? null)} … />   <BookShell split={<SplitLines id={at} onClose={() => setAt(null)} />}>
 * 손으로 친 전표이고 고칠 수 있으면 그 자리에서 고치거나 지운다. 저절로 만든 전표는 「원본 열기」로 그 화면에 간다.
 * 휴대폰에서는 밑에서 올라오는 창이다 (고른 전표가 있을 때만).
 */
export function SplitLines({ id, vkey, manual: manualId, voucher, onClose, onEdit, onChanged, empty, className }: SplitLinesProps) {
  const phone = useIsMobile(), { chart } = useChart();
  const askKey = id || vkey || manualId || "", [gone, setGone] = useState("");
  // 방금 지운 전표는 다시 읽지 않는다 (화면이 고른 줄을 풀 때까지 잠깐 남아 있다)
  const asked = !!askKey && askKey !== gone;
  const read = useVoucher(asked ? (id ? { id } : vkey ? { key: vkey } : { manual: manualId }) : null, voucher === undefined && asked), v = voucher !== undefined ? voucher : read.data ?? null;
  const save = useManualSave(), drop = useManualDelete();
  const [rows, setRows] = useState<Row[] | null>(null), [ask, setAsk] = useState(false), [fail, setFail] = useState("");
  const vid = v ? v.id ?? v.manual?.id ?? v.key : null;
  useEffect(() => { setRows(null); setFail(""); }, [vid]);
  const shown = useMemo(() => rows ?? (v ? toRows(v.lines, chart) : []), [rows, v, chart]);
  const sums = splitSums(shown), manual = v?.manual ?? null, canEdit = !!manual?.can_edit, origin = v && !manual ? originOf(v) : null;
  const editing = rows !== null;
  const patch = (i: number, p: Partial<Row>) => setRows((l) => (l ?? shown).map((r, j) => (j === i ? { ...r, ...p } : r)));
  const onSave = async () => {
    if (!v || !manual || !rows) return;
    setFail("");
    try {
      await save.mutateAsync({ p: { id: manual.id, rev: manual.rev, d: v.d, company_id: v.company_id ?? "", branch: v.branch, memo: v.memo, lines: splitToLines(rows, (k) => chart?.accountOf(k).code ?? ""), submit: manual.status === "waiting" } });
      setRows(null); onChanged?.("saved");
    } catch (e) { setFail((e as Error).message); }
  };
  const onDrop = async () => {
    if (!manual) return;
    setFail("");
    setGone(askKey);
    try { await drop.mutateAsync({ p: { id: manual.id, rev: manual.rev } }); setAsk(false); onChanged?.("deleted"); onClose?.(); } catch (e) { setGone(""); setAsk(false); setFail((e as Error).message); }
  };
  // 고치는 중: Ctrl+Insert 로 커서 줄 아래에 줄을 넣고 Ctrl+Delete 로 커서 줄을 지운다 (커서가 표 밖이면 맨 끝 줄)
  const tbody = useRef<HTMLTableSectionElement>(null);
  const rowAt = () => { const tr = document.activeElement?.closest("tr"); const i = tr && tbody.current?.contains(tr) ? Array.from(tbody.current.rows).indexOf(tr as HTMLTableRowElement) : -1; return i < 0 ? shown.length - 1 : i; };
  const addRow = () => { const i = rowAt(); setRows((l) => { const list = [...(l ?? shown)]; list.splice(i + 1, 0, { s: sums.gap > 0 ? "C" : "D", code: "", k: "", p: "", m: "", a: sums.gap ? Math.abs(sums.gap) : null }); return list; }); };
  useBookKeys({ "Ctrl+Insert": addRow, "Ctrl+Delete": () => { const i = rowAt(); setRows((l) => (l ?? shown).filter((_, j) => j !== i)); } }, editing);
  const busy = save.isPending || drop.isPending, none = !asked && !voucher;
  const needBalance = manual?.status === "waiting" && sums.gap !== 0;

  const head = v && (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/40 px-3 py-1.5 text-[13px]">
      <b className="shrink-0">분개</b>
      <span className="tabular-nums text-muted-foreground">{v.d.replace(/-/g, ".")}{manual ? ` · ${manual.no}번` : ""}</span>
      <span className="min-w-0 truncate">{v.source}{v.company ? ` · ${v.company}` : ""}{v.partner ? ` · ${v.partner}` : ""}{v.memo ? ` · ${v.memo}` : ""}</span>
      {manual && <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium", manual.status === "approved" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : manual.status === "rejected" ? "bg-rose-500/15 text-rose-700 dark:text-rose-300" : "bg-amber-500/15 text-amber-800 dark:text-amber-300")}>{MANUAL_STATUS[manual.status]}</span>}
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {sums.gap !== 0 && shown.length > 0 && <span className="text-rose-600 dark:text-rose-400">차액 <b className="tabular-nums">{money(Math.abs(sums.gap))}</b></span>}
        {editing ? <>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" title="줄 넣기 (Ctrl+Insert). 차액이 있으면 그 금액으로 채워요" onClick={addRow}><Plus className="h-3.5 w-3.5" />줄 넣기</Button>
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy} onClick={() => { setRows(null); setFail(""); }}>그만두기</Button>
          <Button type="button" size="sm" className="h-7 gap-1 px-2.5 text-xs" disabled={busy || needBalance} title={needBalance ? "승인을 기다리는 전표는 차변과 대변이 같아야 해요" : undefined} onClick={() => void onSave()}>{save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}저장</Button>
        </> : <>
          {canEdit && <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={() => (onEdit ? onEdit(v) : setRows(toRows(v.lines, chart)))}><Pencil className="h-3.5 w-3.5" />고치기</Button>}
          {manual?.can_delete && <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive" disabled={busy} onClick={() => setAsk(true)}><Trash2 className="h-3.5 w-3.5" />지우기</Button>}
          {manual && !canEdit && <span className="text-xs text-muted-foreground">{v.closed ? "마감한 날짜라 고칠 수 없어요" : manual.status === "approved" ? "승인된 전표라 고칠 수 없어요" : "고칠 수 없는 전표예요"}</span>}
          {origin && (origin.to ? <Button asChild size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs"><Link to={origin.to}><ExternalLink className="h-3.5 w-3.5" />원본 열기</Link></Button> : <span className="text-xs text-muted-foreground">「{origin.label}」 기록에서 만든 전표예요</span>)}
        </>}
        {onClose && !phone && !editing && <button type="button" aria-label="분개 칸 닫기" onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-3.5 w-3.5" /></button>}
      </span>
    </div>
  );
  const table = v && (
    <div className="overflow-x-auto">
      <table aria-label="분개" className="w-full table-fixed border-separate border-spacing-0 text-[13px] max-md:min-w-[34rem]">
        <colgroup><col style={{ width: "3.75rem" }} /><col style={{ width: "24%" }} /><col style={{ width: "20%" }} /><col /><col style={{ width: "7.5rem" }} /><col style={{ width: "7.5rem" }} />{editing && <col style={{ width: "2.25rem" }} />}</colgroup>
        <thead className="bg-muted/60"><tr><th className={cn(th, "text-left")}>구분</th><th className={cn(th, "text-left")}>계정과목</th><th className={cn(th, "text-left")}>거래처</th><th className={cn(th, "text-left")}>적요</th><th className={cn(th, "text-right")}>차변</th><th className={cn(th, "text-right")}>대변</th>{editing && <th className={th}><span className="sr-only">줄 지우기</span></th>}</tr></thead>
        <tbody ref={tbody}>
          {!shown.length && <tr><td colSpan={6} className="px-3 py-5 text-center text-muted-foreground">{v.hidden ? "급여 전표라 볼 수 있는 사람에게만 보여요." : "금액을 몰라 분개를 만들지 못한 전표예요."}</td></tr>}
          {shown.map((r, i) => { const a = chart?.accountOf(r.k || `acc:${r.code}`); return editing ? (
            <tr key={i}>
              <td className={cn(td, "p-0")}><button type="button" aria-label={`${i + 1}째 줄 구분`} onClick={() => patch(i, { s: r.s === "D" ? "C" : "D" })} className={cn("h-8 w-full px-2.5 text-left font-medium hover:bg-primary/[0.06]", r.s === "D" ? "text-sky-700 dark:text-sky-300" : "text-rose-600 dark:text-rose-400")}>{r.s === "D" ? "차변" : "대변"}</button></td>
              <td className={cn(td, "p-0")}><AccountPick dense chart={chart} value={r.code} onChange={(code) => patch(i, { code })} label={`${i + 1}째 줄 계정과목`} className="h-8" /></td>
              <td className={cn(td, "p-0")}><PartnerPick dense value={r.p} onChange={(p) => patch(i, { p })} label={`${i + 1}째 줄 거래처`} className="h-8" /></td>
              <td className={cn(td, "p-0")}><input aria-label={`${i + 1}째 줄 적요`} value={r.m} onChange={(e) => patch(i, { m: e.target.value })} className="h-8 w-full bg-transparent px-2.5 focus-visible:bg-primary/[0.06] focus-visible:outline-none focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))]" /></td>
              <td className={cn(td, "p-0")}>{r.s === "D" && <MoneyBox dense label={`${i + 1}째 줄 차변`} value={r.a} onChange={(a) => patch(i, { a })} className="h-8" />}</td>
              <td className={cn(td, "p-0")}>{r.s === "C" && <MoneyBox dense label={`${i + 1}째 줄 대변`} value={r.a} onChange={(a) => patch(i, { a })} className="h-8" />}</td>
              <td className={cn(td, "p-0 text-center")}><button type="button" aria-label={`${i + 1}째 줄 지우기`} onClick={() => setRows((l) => (l ?? shown).filter((_, j) => j !== i))} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"><X className="h-3.5 w-3.5" /></button></td>
            </tr>
          ) : (
            <tr key={i}>
              <td className={cn(td, "font-medium", r.s === "D" ? "text-sky-700 dark:text-sky-300" : "text-rose-600 dark:text-rose-400")}>{r.s === "D" ? "차변" : "대변"}</td>
              <td className={cn(td, "truncate")} title={a ? `${a.code} ${a.name}` : undefined}><span className="mr-1.5 tabular-nums text-muted-foreground">{a?.code ?? r.code}</span>{a?.name}</td>
              <td className={cn(td, "truncate")} title={r.p || undefined}>{r.p || v.partner || ""}</td>
              <td className={cn(td, "truncate")} title={r.m || undefined}>{r.m || v.memo || ""}</td>
              <td className={cn(td, "text-right")}>{r.s === "D" && <Money v={r.a} />}</td>
              <td className={cn(td, "text-right")}>{r.s === "C" && <Money v={r.a} />}</td>
            </tr>
          ); })}
        </tbody>
        {shown.length > 0 && <tfoot><tr className="bg-primary/[0.08] font-bold"><td className="h-8 px-2.5" colSpan={4}>합계</td><td className="px-2.5 text-right tabular-nums">{money(sums.dr, "0")}</td><td className="px-2.5 text-right tabular-nums">{money(sums.cr, "0")}</td>{editing && <td />}</tr></tfoot>}
      </table>
    </div>
  );
  // 휴대폰에서 보기만 할 때는 표 대신 두 줄짜리 목록 (옆으로 밀지 않게)
  const cards = v && (
    <ul aria-label="분개" className="divide-y text-sm">
      {!shown.length && <li className="px-4 py-5 text-center text-muted-foreground">금액을 몰라 분개를 만들지 못한 전표예요.</li>}
      {shown.map((r, i) => { const a = chart?.accountOf(r.k || `acc:${r.code}`); return (
        <li key={i} className="flex items-start gap-3 px-4 py-2.5">
          <span className={cn("w-8 shrink-0 font-medium", r.s === "D" ? "text-sky-700 dark:text-sky-300" : "text-rose-600 dark:text-rose-400")}>{r.s === "D" ? "차변" : "대변"}</span>
          <span className="min-w-0 flex-1"><span className="block [overflow-wrap:anywhere]"><span className="mr-1.5 tabular-nums text-muted-foreground">{a?.code ?? r.code}</span>{a?.name}</span>{(r.p || r.m) && <span className="block truncate text-xs text-muted-foreground">{[r.p, r.m].filter(Boolean).join(" · ")}</span>}</span>
          <Money v={r.a} className="shrink-0 font-semibold" />
        </li>
      ); })}
      {shown.length > 0 && <li className="flex justify-between gap-3 bg-primary/[0.08] px-4 py-2.5 font-bold"><span>합계</span><span className="tabular-nums">차변 {money(sums.dr, "0")} · 대변 {money(sums.cr, "0")}</span></li>}
    </ul>
  );
  const body = (
    <>
      {none ? <p className="px-3 py-5 text-center text-[13px] text-muted-foreground">{empty ?? "표에서 줄을 고르면 그 전표의 분개가 여기에 보여요."}</p>
        : read.isLoading && voucher === undefined ? <p className="px-3 py-5 text-center text-[13px] text-muted-foreground">분개를 읽는 중이에요</p>
        : !v ? <p className="px-3 py-5 text-center text-[13px] text-muted-foreground [word-break:keep-all]">{read.error ? `전표를 읽지 못했어요. ${(read.error as Error).message}` : "이 전표를 찾지 못했어요. 원래 기록이 바뀌어 전표가 새로 만들어졌을 수 있어요."}</p>
        : <>{head}{phone && !editing ? cards : table}</>}
      {fail && <p role="alert" className="border-t bg-rose-500/10 px-3 py-1.5 text-[13px] text-rose-700 dark:text-rose-300">{fail}</p>}
      <AlertDialog open={ask} onOpenChange={setAsk}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>이 전표를 지울까요?</AlertDialogTitle><AlertDialogDescription>{v ? `${v.d.replace(/-/g, ".")} ${manual ? `${manual.no}번 ` : ""}전표를 지워요. 지운 전표는 되살릴 수 없어요.` : ""}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>그만두기</AlertDialogCancel><AlertDialogAction onClick={(e) => { e.preventDefault(); void onDrop(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">지우기</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
  if (phone) {
    return (
      <Sheet open={!none} onOpenChange={(o) => { if (!o) onClose?.(); }}>
        <SheetContent side="bottom" className={cn("max-h-[75dvh] gap-0 overflow-y-auto rounded-t-2xl p-0 pt-10", className)}>
          <SheetTitle className="sr-only">분개</SheetTitle><SheetDescription className="sr-only">고른 전표의 차변과 대변</SheetDescription>
          {body}
        </SheetContent>
      </Sheet>
    );
  }
  return <section aria-label="분개" className={cn("overflow-hidden rounded-xl border bg-card print:hidden", className)}>{body}</section>;
}
