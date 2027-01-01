import { toast } from "sonner";
import { useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import type { Chart } from "@/lib/chart";
import { cn } from "@/lib/utils";
import {
  addLine, amountText, backStep, copyLine, enterStep, fillBalance, keyAct, MAX_LINES, parseAmount, removeLine, setLine, SIDE_NAME, sideOfKey, type Col, type EntryLine, type Problem, type Side,
} from "@/lib/voucherEntry";
import { AccountPick } from "../frame/AccountPick";
import { PartnerPick } from "../frame/PartnerPick";
import { sideTone } from "./VoucherParts";

export type GridHandle = { focus: (row: number, col: Col) => void };
type Props = {
  lines: EntryLine[]; onChange: (lines: EntryLine[]) => void; chart: Chart | undefined; disabled?: boolean;
  /** 저장을 눌러 본 뒤에만 준다: 문제 있는 칸에 붉은 테두리 */
  problems: Problem[];
  /** 마지막 줄까지 적고 차·대가 맞았을 때: 저장 단추로 */
  onDone: () => void;
  handle: Ref<GridHandle>;
};
const CELL = "h-9 w-full min-w-0 rounded-none bg-transparent px-2.5 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:bg-primary/[0.06] focus-visible:outline-none focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))] disabled:opacity-50";
const FIELD = "h-11 w-full min-w-0 rounded-xl border bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const BAD = "[box-shadow:inset_0_0_0_1px_hsl(var(--destructive))]";
const GRID = "grid grid-cols-[2rem_3.25rem_minmax(9rem,1.3fr)_minmax(6rem,1fr)_minmax(6rem,1.4fr)_7.5rem_7.5rem_2.25rem]";

/**
 * 전표의 줄을 적는 표. 넓은 화면은 한 줄에 여섯 칸, 휴대폰은 줄마다 카드. 규칙(다음 칸·차액·줄 복사)은 voucherEntry.ts 에 있다.
 * 키: Enter 다음 칸, Shift+Enter 앞 칸, ↑↓ 줄 옮기기(계정·거래처 칸에서는 목록), F8 차액, Ctrl+I 줄 넣기, Ctrl+D 줄 복사, Ctrl+Backspace 줄 지우기.
 */
export function LineGrid({ lines, onChange, chart, disabled, problems, onDone, handle }: Props) {
  const phone = useIsMobile();
  const cells = useRef(new Map<string, HTMLElement>()), want = useRef<{ id: string; col: Col } | null>(null);
  const [, bump] = useState(0);
  const reg = (id: string, col: Col) => (el: HTMLElement | null) => { if (el) cells.current.set(`${id}:${col}`, el); else cells.current.delete(`${id}:${col}`); };
  useLayoutEffect(() => {
    const w = want.current;
    if (!w) return;
    const el = cells.current.get(`${w.id}:${w.col}`);
    if (!el) return;
    want.current = null;
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
    el.scrollIntoView?.({ block: "nearest" });
  });
  const go = (list: EntryLine[], row: number, col: Col) => { const l = list[Math.min(Math.max(row, 0), list.length - 1)]; if (l) { want.current = { id: l.id, col }; bump((n) => n + 1); } };
  useImperativeHandle(handle, () => ({ focus: (row, col) => go(lines, row, col) }));

  const enter = (row: number, col: Col) => {
    const step = enterStep(lines, row, col);
    if (step.lines !== lines) onChange(step.lines);
    if (step.to === "save") onDone(); else go(step.lines, step.to.row, step.to.col);
  };
  const edit = (row: number, over: Partial<EntryLine>) => onChange(setLine(lines, row, over));
  const insert = (row: number) => { const next = addLine(lines, row); if (next !== lines) { onChange(next); go(next, row + 1, "code"); } };
  const copy = (row: number) => { const next = copyLine(lines, row); if (next !== lines) { onChange(next); go(next, row + 1, "amount"); } };
  const remove = (row: number) => { const next = removeLine(lines, row); onChange(next); go(next, Math.min(row, next.length - 1), "code"); };
  const fill = (row: number) => { const next = fillBalance(lines, row); if (next !== lines) onChange(next); go(next, row, "amount"); };
  const bad = (row: number, col: Col) => problems.some((p) => p.line === row && p.col === col);

  /** 줄 안에서 누른 키. Shift+Enter 는 칸(목록 칸 포함)보다 먼저 받아 앞 칸으로 보낸다 */
  const rowKeys = (row: number) => ({
    onKeyDownCapture: (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !e.shiftKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
      const col = colOf(e.target);
      if (!col) return;
      e.preventDefault(); e.stopPropagation();
      const to = backStep(row, col); go(lines, to.row, to.col);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.nativeEvent.isComposing || e.defaultPrevented) return;
      const act = keyAct(e), col = colOf(e.target);
      if (act === "insert") insert(row); else if (act === "copy") copy(row); else if (act === "remove") remove(row); else if (act === "fill") fill(row);
      else if ((act === "up" || act === "down") && col) go(lines, row + (act === "up" ? -1 : 1), col);
      else return;
      e.preventDefault(); e.stopPropagation(); // F8 은 알림 상자(Radix Toast)도 듣는다: 거기까지 가지 않게
    },
  });
  const colOf = (t: EventTarget): Col | null => { for (const [k, el] of cells.current) if (el === t) return k.slice(k.indexOf(":") + 1) as Col; return null; };

  const sideCell = (l: EntryLine, row: number, big: boolean) => big ? (
    <div role="group" aria-label={`${row + 1}번째 줄 구분`} className="flex h-11 rounded-xl bg-foreground/[0.06] p-1">
      {(["D", "C"] as Side[]).map((s) => <button key={s} type="button" ref={s === l.s ? reg(l.id, "s") : undefined} disabled={disabled} aria-pressed={l.s === s} onClick={() => edit(row, { s })}
        className={cn("h-9 rounded-lg px-4 text-sm font-bold", l.s === s ? cn("bg-background shadow-sm", sideTone(s)) : "text-muted-foreground")}>{SIDE_NAME[s]}</button>)}
    </div>
  ) : (
    <button type="button" ref={reg(l.id, "s")} disabled={disabled} aria-label={`${row + 1}번째 줄 구분: ${SIDE_NAME[l.s]}. 3 차변, 4 대변`} title="3 차변, 4 대변, 스페이스로 바꾸기"
      onClick={() => edit(row, { s: l.s === "D" ? "C" : "D" })}
      onKeyDown={(e) => { const s = sideOfKey(e.key); if (s) { e.preventDefault(); if (s !== l.s) edit(row, { s }); } else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); enter(row, "s"); } }}
      className={cn(CELL, "px-0 text-center font-bold", sideTone(l.s))}>{SIDE_NAME[l.s]}</button>
  );
  const account = (l: EntryLine, row: number, dense: boolean) => <AccountPick chart={chart} value={l.code} dense={dense} disabled={disabled} invalid={bad(row, "code")} label={`${row + 1}번째 줄 계정`} inputRef={reg(l.id, "code")}
    onChange={(code) => edit(row, { code })} onEnter={() => enter(row, "code")} />;
  const partner = (l: EntryLine, row: number, dense: boolean) => <PartnerPick value={l.partner} dense={dense} disabled={disabled} label={`${row + 1}번째 줄 거래처`} placeholder={dense ? "" : "거래처 (없으면 비워요)"} inputRef={reg(l.id, "partner")}
    onChange={(name) => edit(row, { partner: name })} onEnter={() => enter(row, "partner")} />;
  const memo = (l: EntryLine, row: number, dense: boolean) => <input ref={reg(l.id, "memo")} type="text" value={l.memo} disabled={disabled} maxLength={100} autoComplete="off" aria-label={`${row + 1}번째 줄 적요`} placeholder={dense ? "" : "적요 (무슨 돈인지)"}
    onChange={(e) => edit(row, { memo: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.shiftKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); enter(row, "memo"); } }} className={dense ? CELL : FIELD} />;
  const amount = (l: EntryLine, row: number, dense: boolean, side: Side = l.s) => <AmountCell key={`${l.id}${side}`} value={side === l.s ? l.amount : 0} active={side === l.s} disabled={disabled} invalid={side === l.s && bad(row, "amount")} dense={dense}
    label={`${row + 1}번째 줄 ${SIDE_NAME[side]} 금액`} inputRef={side === l.s ? reg(l.id, "amount") : undefined}
    onValue={(n) => edit(row, side === l.s ? { amount: n } : { s: side, amount: n })} onEnter={() => enter(row, "amount")} onFill={() => fill(row)} />;
  const hint = (l: EntryLine) => (l.hint && (!l.code || !l.amount) ? l.hint : null);
  const more = lines.length < MAX_LINES && <Button type="button" variant="ghost" size="sm" className="h-10 gap-1 rounded-xl text-muted-foreground" disabled={disabled} onClick={() => insert(lines.length - 1)}><Plus className="h-4 w-4" />줄 넣기</Button>;

  if (phone) return (
    <div className="space-y-2">
      <ul className="space-y-2">{lines.map((l, row) => (
        <li key={l.id} {...rowKeys(row)} className="space-y-2 rounded-2xl border bg-card p-3">
          <div className="flex items-center gap-1"><span className="w-6 text-xs tabular-nums text-muted-foreground">{row + 1}</span>{sideCell(l, row, true)}<span className="flex-1" />
            <Button type="button" variant="ghost" size="icon" className="h-11 w-11 text-muted-foreground" disabled={disabled} aria-label={`${row + 1}번째 줄 복사`} onClick={() => copy(row)}><Copy className="h-4 w-4" /></Button>
            <Button type="button" variant="ghost" size="icon" className="h-11 w-11 text-muted-foreground" disabled={disabled} aria-label={`${row + 1}번째 줄 지우기`} onClick={() => remove(row)}><Trash2 className="h-4 w-4" /></Button></div>
          {account(l, row, false)}
          {hint(l) && <p className="text-xs text-muted-foreground">{hint(l)}</p>}
          <div className="grid grid-cols-2 gap-2">{partner(l, row, false)}{memo(l, row, false)}</div>
          {amount(l, row, false)}
        </li>))}</ul>
      {more}
    </div>
  );
  return (
    <div className="space-y-1">
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <div role="table" aria-label="전표 줄" className="min-w-[44rem]">
          <div role="row" className={cn(GRID, "border-b bg-muted/50 text-xs font-medium text-muted-foreground [&>span]:px-2.5 [&>span]:py-2")}>
            <span role="columnheader" className="!px-0 text-center">줄</span><span role="columnheader" className="!px-0 text-center">구분</span><span role="columnheader">계정과목</span><span role="columnheader">거래처</span><span role="columnheader">적요</span>
            <span role="columnheader" className="text-right">차변</span><span role="columnheader" className="text-right">대변</span><span role="columnheader" /></div>
          {lines.map((l, row) => (
            <div key={l.id} role="row" {...rowKeys(row)} className="group border-b last:border-b-0">
              <div className={cn(GRID, "items-stretch [&>*]:border-l [&>*:first-child]:border-l-0")}>
                <span className="flex items-center justify-center text-xs tabular-nums text-muted-foreground">{row + 1}</span>
                <div role="cell">{sideCell(l, row, false)}</div><div role="cell" className="min-w-0">{account(l, row, true)}</div><div role="cell" className="min-w-0">{partner(l, row, true)}</div><div role="cell" className="min-w-0">{memo(l, row, true)}</div>
                <div role="cell">{amount(l, row, true, "D")}</div><div role="cell">{amount(l, row, true, "C")}</div>
                <button type="button" tabIndex={-1} disabled={disabled} aria-label={`${row + 1}번째 줄 지우기`} title="줄 지우기 (Ctrl+Backspace)" onClick={() => remove(row)} className="flex items-center justify-center text-muted-foreground opacity-40 hover:text-destructive hover:opacity-100 group-focus-within:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
              {hint(l) && <p className="border-t border-dashed bg-muted/30 py-1 pl-[5.75rem] pr-3 text-xs text-muted-foreground">{hint(l)}</p>}
            </div>))}
        </div>
      </div>
      {more}
    </div>
  );
}

/** 금액 칸: 적는 동안은 친 글 그대로, 나가면 쉼표를 넣는다. 읽지 못하는 글은 붉게 두고 금액을 바꾸지 않는다 */
function AmountCell({ value, active, onValue, onEnter, onFill, dense, disabled, invalid, label, inputRef }: {
  value: number; active: boolean; onValue: (n: number) => void; onEnter: () => void; onFill: () => void; dense: boolean; disabled?: boolean; invalid?: boolean; label: string; inputRef?: Ref<HTMLInputElement>;
}) {
  const [text, setText] = useState<string | null>(null);
  const unread = text !== null && parseAmount(text) === null;
  return <input ref={inputRef} type="text" inputMode="numeric" autoComplete="off" disabled={disabled} aria-label={label} aria-invalid={unread || invalid || undefined} tabIndex={active ? 0 : -1}
    placeholder={dense ? "" : "금액"} value={text ?? amountText(value)}
    onChange={(e) => { const t = e.target.value; setText(t); const n = parseAmount(t); if (n !== null) onValue(n); }}
    onBlur={() => setText(null)}
    onKeyDown={(e) => {
      if (e.nativeEvent.isComposing || e.shiftKey || e.ctrlKey || e.metaKey) return;
      if (e.key === " " && !value && !text?.trim()) { e.preventDefault(); onFill(); }
      else if (e.key === "Enter") { e.preventDefault(); if (unread) toast.error("금액을 읽지 못했어요", { id: "sheet-amount", description: "숫자만 적어 주세요. 예: 150000" }); else { setText(null); onEnter(); } }
    }}
    className={cn(dense ? CELL : FIELD, "text-right tabular-nums", (unread || invalid) && BAD, !active && "placeholder:opacity-0")} />;
}
