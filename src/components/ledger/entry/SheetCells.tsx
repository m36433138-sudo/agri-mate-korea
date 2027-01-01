import { memo, useState, type MutableRefObject, type ReactNode } from "react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import type { Chart } from "@/lib/chart";
import { amountSide, GUBUN, gubunOfKey, type AutoVoucher, type Gubun, type SCol, type SheetProblem, type SheetRow, type SheetVoucher } from "@/lib/entrySheet";
import { MANUAL_STATUS } from "@/lib/ledgerBooks";
import { cn } from "@/lib/utils";
import { amountText, parseAmount, type Side } from "@/lib/voucherEntry";
import { AccountPick } from "../frame/AccountPick";
import { PartnerPick } from "../frame/PartnerPick";
import { num, StatusBadge } from "./VoucherParts";

/** 표의 열: □ 일 번호 구분 계정과목 거래처 적요 차변(출금) 대변(입금) 상태 */
export const SHEET_GRID = "grid grid-cols-[2rem_2.5rem_3rem_4rem_minmax(8rem,1.2fr)_minmax(6rem,1fr)_minmax(6rem,1.3fr)_6.75rem_6.75rem_5rem]";
/** 매입매출전표의 아래 분개 칸: 구분 계정과목 거래처 적요 차변 대변 */
export const LINES_GRID = "grid grid-cols-[4rem_minmax(8rem,1.2fr)_minmax(6rem,1fr)_minmax(6rem,1.3fr)_6.75rem_6.75rem]";
const CELL = "h-8 w-full min-w-0 rounded-none bg-transparent px-2 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:bg-primary/[0.07] focus-visible:outline-none focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))] disabled:opacity-50";
const BAD = "[box-shadow:inset_0_0_0_1px_hsl(var(--destructive))]";
const STATIC = "flex h-8 min-w-0 items-center px-2 text-[13px]";
export const gubunTone = (g: Gubun) => (GUBUN[g].cash ? (g === 1 ? "text-rose-700 dark:text-rose-300" : "text-sky-700 dark:text-sky-300") : GUBUN[g].side === "D" ? "text-sky-700 dark:text-sky-300" : "text-rose-700 dark:text-rose-300");

/** 표가 줄에게 주는 일들. ref 에 담아 넘겨 줄이 다시 그려지지 않게 한다 */
export type SheetApi = {
  reg: (key: string, row: number, col: SCol | "*") => (el: HTMLElement | null) => void;
  edit: (key: string, row: number, over: Partial<SheetRow>) => void;
  setDay: (key: string, text: string) => boolean;
  setG: (key: string, row: number, g: Gubun) => void;
  enter: (key: string, row: number, col: SCol) => void;
  fill: (key: string, row: number) => void;
  go: (key: string, row: number, col: SCol) => void;
  check: (key: string, on: boolean) => void;
  open: (key: string) => void;
};
type ApiRef = MutableRefObject<SheetApi>;
const cellId = (key: string, row: number, col: SCol | "*") => `${key}:${row}:${col}`;

/** 금액 칸: 적는 동안은 친 글 그대로, 나가면 쉼표. 「+」를 누르면 000 이 붙는다. 읽지 못하는 글은 붉게 두고 금액을 바꾸지 않는다 */
export function SheetAmount({ value, onValue, onEnter, onFill, invalid, label, inputRef, data }: { value: number; onValue: (n: number) => void; onEnter: () => void; onFill: () => void; invalid?: boolean; label: string; inputRef?: (el: HTMLElement | null) => void; data?: string }) {
  const [text, setText] = useState<string | null>(null);
  const unread = text !== null && parseAmount(text) === null;
  const put = (t: string) => { setText(t); const n = parseAmount(t); if (n !== null) onValue(n); };
  return <input ref={inputRef} data-cell={data} type="text" inputMode="numeric" autoComplete="off" aria-label={label} aria-invalid={unread || invalid || undefined} value={text ?? amountText(value)}
    onChange={(e) => put(e.target.value)} onBlur={() => setText(null)}
    onKeyDown={(e) => {
      if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "+") { e.preventDefault(); const el = e.currentTarget, cur = text ?? amountText(value); if (cur.trim() && el.selectionStart !== 0) put(`${cur.replace(/[,\s]/g, "")}000`); }
      else if (e.key === " " && !value && !text?.trim()) { e.preventDefault(); onFill(); }
      else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (unread) toast.error("금액을 읽지 못했어요", { id: "sheet-amount", description: "숫자만 적어 주세요. 예: 150000" }); else { setText(null); onEnter(); } }
    }}
    className={cn(CELL, "text-right tabular-nums", (unread || invalid) && BAD)} />;
}
/** 일 칸: 숫자 두 자리. 비우고 Enter 를 치면 윗 전표의 날을 물려받는다 (표가 정한다) */
function DayCell({ v, api, invalid }: { v: SheetVoucher; api: ApiRef; invalid?: boolean }) {
  const [text, setText] = useState<string | null>(null), [bad, setBad] = useState(false);
  const settle = () => { if (text === null) return true; const ok = api.current.setDay(v.key, text); setBad(!ok); if (ok) setText(null); return ok; };
  return <input ref={api.current.reg(v.key, 0, "day")} data-cell={cellId(v.key, 0, "day")} type="text" inputMode="numeric" maxLength={2} autoComplete="off" aria-label="일" aria-invalid={bad || invalid || undefined}
    value={text ?? (v.day ? String(v.day) : "")} onChange={(e) => { setText(e.target.value.replace(/\D/g, "")); setBad(false); }} onBlur={() => { if (text !== null && text.trim()) settle(); else setText(null); }}
    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) { e.preventDefault(); const ok = text === null && !v.day ? api.current.setDay(v.key, "") : settle(); setBad(!ok); if (ok) api.current.enter(v.key, 0, "day"); } }}
    className={cn(CELL, "px-1 text-center tabular-nums", (bad || invalid) && BAD)} />;
}
/** 구분 칸: 1~6 을 누르면 바로 정해지고 다음 칸으로 간다. Enter 는 그대로 두고 다음 칸, 스페이스는 차·대 바꾸기 */
function GubunCell({ v, row, r, api }: { v: SheetVoucher; row: number; r: SheetRow; api: ApiRef }) {
  return <button type="button" ref={api.current.reg(v.key, row, "g")} data-cell={cellId(v.key, row, "g")} aria-label={`구분: ${r.g} ${GUBUN[r.g].name}. 1 출금 2 입금 3 차변 4 대변 5 결차 6 결대`}
    onKeyDown={(e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const g = gubunOfKey(e.key);
      if (g) { e.preventDefault(); api.current.setG(v.key, row, g); }
      else if (e.key === " ") { e.preventDefault(); api.current.setG(v.key, row, (r.g % 2 ? r.g + 1 : r.g - 1) as Gubun); }
      else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); api.current.enter(v.key, row, "g"); }
    }}
    className={cn(CELL, "px-1.5 text-left font-semibold", gubunTone(r.g))}><span className="tabular-nums">{r.g}</span> {GUBUN[r.g].name}</button>;
}

type RowsProps = { v: SheetVoucher; chart: Chart; api: ApiRef; /** 지금 칸이 이 전표 안에 있으면 그 줄 (칸을 적을 수 있게 그린다) */ active: boolean; curRow: number; checked: boolean; problems: SheetProblem[]; error?: string; saving?: boolean; /** 분개 칸 모양: □·일·번호·상태 열이 없다 */ lines?: boolean };
/** 손으로 친 전표 한 장의 줄들. 지금 적는 전표만 입력 칸을 그리고 나머지는 글로만 그린다 (전표가 많아도 가볍게) */
export const VoucherRows = memo(function VoucherRows({ v, chart, api, active, curRow, checked, problems, error, saving, lines }: RowsProps) {
  const locked = !!v.lock, edit = active && !locked;
  const bad = (row: number, col: SCol) => problems.some((p) => p.row === row && p.col === col);
  const state: ReactNode = saving ? <span className="text-[11px] text-muted-foreground">저장 중</span> : error ? <span className="truncate text-[11px] font-medium text-rose-700 dark:text-rose-300" title={error}>못 저장함</span>
    : v.status === "new" ? <span className="text-[11px] text-muted-foreground">{v.rows.some((r) => r.code || r.amount) ? "적는 중" : ""}</span> : <StatusBadge status={v.status} />;
  return <>{v.rows.map((r, row) => {
    const side = amountSide(r.g), first = row === 0, here = active && curRow === row;
    const amount = (s: Side) => s !== side ? <button type="button" tabIndex={-1} aria-hidden data-col="amount" data-flip={GUBUN[r.g].cash ? undefined : "1"} className="block h-8 w-full" />
      : edit ? <SheetAmount key={r.id + s} value={r.amount} invalid={bad(row, "amount")} label={`${GUBUN[r.g].side === "D" ? "차변" : "대변"} 금액`} inputRef={api.current.reg(v.key, row, "amount")} data={cellId(v.key, row, "amount")}
          onValue={(n) => api.current.edit(v.key, row, { amount: n })} onEnter={() => api.current.enter(v.key, row, "amount")} onFill={() => api.current.fill(v.key, row)} />
        : <span data-col="amount" className={cn(STATIC, "justify-end tabular-nums")}>{r.amount ? num(r.amount) : ""}</span>;
    return (
      <div key={r.id} role="row" data-v={v.key} data-row={row} aria-selected={here || undefined} tabIndex={locked ? -1 : undefined} ref={locked ? api.current.reg(v.key, row, "*") : undefined} data-cell={locked ? cellId(v.key, row, "*") : undefined}
        className={cn(lines ? LINES_GRID : SHEET_GRID, "border-b border-border/60 outline-none [&>*]:border-l [&>*]:border-border/50 [&>*:first-child]:border-l-0", first && row === 0 && "border-t-border", here ? "bg-primary/[0.07]" : active ? "bg-primary/[0.03]" : locked && "bg-muted/30 text-muted-foreground",
          locked && "focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))]", error && !active && "bg-rose-500/[0.06]")}>
        {!lines && <span className="flex items-center justify-center">{first && v.id && <Checkbox tabIndex={-1} aria-label={`${v.no}번 전표 고르기`} checked={checked} onCheckedChange={(on) => api.current.check(v.key, on === true)} />}</span>}
        {!lines && <div role="cell">{first ? (edit ? <DayCell v={v} api={api} invalid={bad(0, "day")} /> : <span data-col="day" className={cn(STATIC, "justify-center px-1 tabular-nums")}>{v.day || ""}</span>) : <span data-col="g" className="block h-8" />}</div>}
        {!lines && <span data-col="day" className={cn(STATIC, "justify-center px-1 text-xs tabular-nums text-muted-foreground")}>{first ? (v.no ?? "새") : ""}</span>}
        <div role="cell">{edit ? <GubunCell v={v} row={row} r={r} api={api} /> : <span data-col="g" className={cn(STATIC, "px-1.5 font-semibold", !locked && gubunTone(r.g))}><span className="tabular-nums">{r.g}</span>&nbsp;{GUBUN[r.g].name}</span>}</div>
        <div role="cell" className="min-w-0">{edit ? <AccountPick chart={chart} value={r.code} dense invalid={bad(row, "code")} label="계정과목" placeholder="" inputRef={api.current.reg(v.key, row, "code")} className="h-8 px-2"
            onChange={(code) => api.current.edit(v.key, row, { code })} onEnter={() => api.current.enter(v.key, row, "code")} />
          : <span data-col="code" className={cn(STATIC, "gap-1.5")}>{r.code && <><span className="shrink-0 tabular-nums text-muted-foreground">{r.code}</span><span className="truncate">{chart.byCode.get(r.code)?.name ?? "(표에 없음)"}</span></>}</span>}</div>
        <div role="cell" className="min-w-0">{edit ? <PartnerPick value={r.partner} dense label="거래처" placeholder="" inputRef={api.current.reg(v.key, row, "partner")} className="h-8 px-2"
            onChange={(name) => api.current.edit(v.key, row, { partner: name })} onEnter={() => api.current.enter(v.key, row, "partner")} />
          : <span data-col="partner" className={STATIC}><span className="truncate">{r.partner}</span></span>}</div>
        <div role="cell" className="min-w-0">{edit ? <input ref={api.current.reg(v.key, row, "memo")} data-cell={cellId(v.key, row, "memo")} type="text" value={r.memo} maxLength={100} autoComplete="off" aria-label="적요" placeholder={r.hint ?? (first ? v.memo : "")}
            onChange={(e) => api.current.edit(v.key, row, { memo: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.shiftKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); api.current.enter(v.key, row, "memo"); } }} className={CELL} />
          : <span data-col="memo" className={STATIC}><span className="truncate">{r.memo || (first && v.memo) || (r.hint && !r.code ? <span className="text-muted-foreground">{r.hint}</span> : "")}</span></span>}</div>
        <div role="cell">{amount("D")}</div><div role="cell">{amount("C")}</div>
        {!lines && <span data-col="day" className="flex min-w-0 items-center justify-center px-1">{first && state}</span>}
      </div>);
  })}</>;
});

/** 전산이 만든 전표: 회색 줄, 고치지 못한다. 누르면 전표를 열어 원본으로 간다 */
export const AutoRows = memo(function AutoRows({ v, api, active, curRow }: { v: AutoVoucher; api: ApiRef; active: boolean; curRow: number }) {
  return <>{v.rows.map((r, row) => (
    <div key={row} role="row" data-v={v.key} data-row={row} tabIndex={-1} ref={api.current.reg(v.key, row, "*")} data-cell={cellId(v.key, row, "*")} onDoubleClick={() => api.current.open(v.key)}
      className={cn(SHEET_GRID, "border-b border-border/60 bg-muted/40 text-muted-foreground outline-none focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))] [&>*]:border-l [&>*]:border-border/50 [&>*:first-child]:border-l-0", active && curRow === row && "bg-primary/[0.07]")}>
      <span /><span className={cn(STATIC, "justify-center px-1 tabular-nums")}>{row === 0 ? v.day : ""}</span><span className={cn(STATIC, "justify-center px-1 text-[11px]")}>{row === 0 ? "전산" : ""}</span>
      <span className={cn(STATIC, "px-1.5")}><span className="tabular-nums">{r.g}</span>&nbsp;{GUBUN[r.g].name}</span>
      <span className={cn(STATIC, "gap-1.5")}><span className="shrink-0 tabular-nums">{r.code}</span><span className="truncate">{r.name}</span></span>
      <span className={STATIC}><span className="truncate">{row === 0 ? v.partner : ""}</span></span><span className={STATIC}><span className="truncate">{row === 0 ? v.memo || v.source : ""}</span></span>
      <span className={cn(STATIC, "justify-end tabular-nums")}>{r.g === 3 ? num(r.amount) : ""}</span><span className={cn(STATIC, "justify-end tabular-nums")}>{r.g === 4 ? num(r.amount) : ""}</span>
      <span className={cn(STATIC, "justify-center px-1 text-[11px]")}>{row === 0 ? v.source : ""}</span>
    </div>))}</>;
});
export const statusWord = (s: SheetVoucher["status"]) => (s === "new" ? "새 전표" : MANUAL_STATUS[s]);
