import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronLeft, ChevronRight, FileSpreadsheet, Loader2, Printer, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useShellSlots } from "./BookShell";
import { BRANCH_OPTIONS, PERIOD_KINDS, PERIOD_LABEL, isDate, type PeriodKind } from "./bookPick";
import { BOOK_KEYS, KeyHint, useBookKeys, type KeyHintItem } from "./shortcuts";
import type { BookPick } from "./useBookPick";

export type BookBarProps = {
  pick: BookPick;
  /** 기간 칸: range = 종류와 날짜 둘(기본), day = 기준일 하나(재무상태표: 그 해 1월 1일부터 그날까지를 본다), none = 없음 */
  period?: "range" | "day" | "none";
  /** 사업자·지점 칸을 뺄 때 false */
  company?: boolean;
  branch?: boolean;
  /** 사업자를 꼭 골라야 하는 화면(기초 잔액): 「모든 사업자」를 빼고, 안 골랐으면 칸을 강조한다 */
  needCompany?: boolean;
  /** 사업자 칸에 「모르는 것」(어느 사업자 것인지 모르는 전표만)을 더한다 (전표·월 손익) */
  unknownCompany?: boolean;
  /** 찾기 칸. F2 나 / 로 들어오고, ↓ 나 Enter 로 표에 내려간다 */
  search?: { value: string; onChange: (v: string) => void; placeholder: string };
  /** 이 화면만의 조건 (계정 고르기, 보기 방식 …). 조건 줄에 이어 놓인다 */
  children?: ReactNode;
  /** 상세검색: 조건 줄 오른쪽의 ▾ 를 누르면 그 아래에 펼쳐지는 조건들 (가끔 쓰는 조건은 여기에). 휴대폰은 조건을 펼치면 함께 보인다 */
  detail?: ReactNode;
  /** 상세검색에 값이 들어 있으면 true: ▾ 에 점을 찍고 처음부터 펼친다 */
  detailOn?: boolean;
  /** 있으면 「엑셀」 단추와 F4 */
  onExcel?: () => void | Promise<void>;
  /** 있으면 「인쇄」 단추와 F9 */
  onPrint?: () => void;
  /** 오른쪽에 더 놓을 단추 */
  actions?: ReactNode;
  /** 이 화면만의 단축키 안내 (기본 안내 뒤에 붙는다). 걸기는 화면이 useBookKeys 로 한다 */
  keys?: KeyHintItem[];
  className?: string;
};

const field = "h-11 rounded-xl border bg-card px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:rounded-[8px] md:px-2.5 md:text-[13px]";
const trigger = "h-11 min-w-0 gap-1 rounded-xl bg-card px-3 text-left text-base md:h-9 md:rounded-[8px] md:px-2.5 md:text-[13px] [&>span]:truncate";
function Choose({ label, value, onChange, options, className, invalid, placeholder }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string; invalid?: boolean; placeholder?: string }) {
  return (
    // 「모두」가 목록에 없는데(꼭 골라야 하는 칸) 값이 비었으면 빈칸이 아니라 placeholder 가 보이게 값을 비운다
    <Select value={value || (options.some((o) => !o.value) ? "all" : "")} onValueChange={(v) => onChange(v === "all" ? "" : v)}>
      <SelectTrigger aria-label={label} aria-invalid={invalid || undefined} className={cn(trigger, invalid && "border-amber-500 text-amber-700 dark:text-amber-300", className)}><SelectValue placeholder={placeholder ?? label} /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value || "all"} className="min-h-10 md:min-h-8 md:text-[13px]">{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
const DateBox = ({ label, value, onChange, min, max }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string }) => (
  <input type="date" aria-label={label} value={value} min={min} max={max} onChange={(e) => { if (isDate(e.target.value)) onChange(e.target.value); }} className={cn(field, "min-w-0 flex-1 tabular-nums max-md:px-2.5 max-md:text-[15px] md:w-[8.25rem] md:flex-none dark:[color-scheme:dark]")} />
);

/**
 * 장부 위쪽의 조회 조건 한 줄: 사업자, 지점, 기간, 찾기, 화면만의 조건 + 오른쪽 「엑셀」「인쇄」와 단축키 안내.
 * 휴대폰에서는 고른 조건을 한 줄로 줄여 보여 주고, 누르면 두 줄로 펼쳐진다.
 */
export function BookBar({ pick, period = "range", company = true, branch = true, needCompany, unknownCompany, search, children, detail, detailOn, onExcel, onPrint, actions, keys = [], className }: BookBarProps) {
  const phone = useIsMobile(), slots = useShellSlots();
  const [open, setOpen] = useState(false), [saving, setSaving] = useState(false), [more, setMore] = useState(!!detailOn);
  const find = useRef<HTMLInputElement>(null);
  const excel = onExcel && (async () => { if (saving) return; setSaving(true); try { await onExcel(); } finally { setSaving(false); } });
  const focusFind = search ? () => { find.current?.focus(); find.current?.select(); } : undefined;
  const range = period === "range";
  useBookKeys({ F2: focusFind, "/": focusFind, F4: excel ? () => { void excel(); } : undefined, F9: onPrint, "[": range ? () => pick.shift(-1) : undefined, "]": range ? () => pick.shift(1) : undefined });
  const toTable = () => document.querySelector<HTMLElement>("[data-book-table]")?.focus();

  const noCompany = !!needCompany && (!pick.company || pick.company === "none");
  const companies = [...(needCompany ? [] : [{ value: "", label: "모든 사업자" }]), ...pick.companies.map((c) => ({ value: c.id, label: c.name })), ...(unknownCompany && !needCompany ? [{ value: "none", label: "모르는 것" }] : [])];
  const companyBox = company && <Choose label={needCompany ? "사업자 고르기" : "사업자"} value={noCompany ? "" : pick.company} onChange={(v) => pick.set({ company: v })} options={companies} invalid={noCompany} placeholder="사업자를 골라 주세요" className={cn(noCompany ? "md:w-44 [&>span]:after:content-none" : "md:w-36")} />;
  // 사업자가 하나뿐이면 고를 것이 없다: 저절로 고른다
  const only = noCompany && pick.companies.length === 1 ? pick.companies[0].id : null, setPick = pick.set;
  useEffect(() => { if (only) setPick({ company: only }); }, [only, setPick]);
  const branchBox = branch && <Choose label="지점" value={pick.branch} onChange={(v) => pick.set({ branch: v })} options={BRANCH_OPTIONS} className="md:w-[7.25rem]" />;
  const kindBox = range && <Choose label="기간" value={pick.period} onChange={(v) => { if (v && v !== "custom") pick.setPeriod(v as Exclude<PeriodKind, "custom">); }} options={PERIOD_KINDS.map((k) => ({ value: k, label: PERIOD_LABEL[k] }))} className="md:w-[6.5rem]" />;
  const step = (n: number, label: string, Icon: typeof ChevronLeft) => <Button type="button" variant="outline" size="icon" aria-label={label} title={`${label} (${n < 0 ? "[" : "]"})`} className="h-11 w-11 shrink-0 rounded-xl bg-card md:h-9 md:w-8 md:rounded-[8px]" onClick={() => pick.shift(n)}><Icon className="h-4 w-4" /></Button>;
  const fromBox = <DateBox label="시작일" value={pick.from} onChange={(v) => pick.set({ from: v, to: v > pick.to ? v : pick.to })} />;
  const toBox = <DateBox label="끝일" value={pick.to} onChange={(v) => pick.set({ to: v, from: v < pick.from ? v : pick.from })} />;
  const tilde = <span className="text-muted-foreground" aria-hidden>~</span>;
  const dayBox = period === "day" && <label className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground"><span className="shrink-0">기준일</span><DateBox label="기준일" value={pick.to} onChange={(v) => pick.set({ from: `${v.slice(0, 4)}-01-01`, to: v })} /></label>;
  const searchBox = search && (
    <div className="relative min-w-0 flex-1 md:min-w-36 md:max-w-64">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground md:left-2.5 md:h-3.5 md:w-3.5" />
      <input ref={find} type="search" aria-label="찾기" autoComplete="off" value={search.value} placeholder={search.placeholder} onChange={(e) => search.onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "ArrowDown" || (e.key === "Enter" && !e.nativeEvent.isComposing)) { e.preventDefault(); toTable(); } else if (e.key === "Escape" && search.value) { e.preventDefault(); search.onChange(""); } }}
        className={cn(field, "w-full pl-10 pr-9 md:pl-8 md:pr-8 [&::-webkit-search-cancel-button]:hidden")} />
      {search.value && <button type="button" aria-label="찾는 말 지우기" onClick={() => { search.onChange(""); find.current?.focus(); }} className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/[0.06]"><X className="h-3.5 w-3.5" /></button>}
    </div>
  );
  const btn = "h-11 gap-1.5 rounded-xl bg-card px-3 md:h-9 md:rounded-[8px] md:px-2.5 md:text-[13px]";
  const out = (
    <>
      {excel && <Button type="button" variant="outline" className={btn} disabled={saving} onClick={() => void excel()} title="엑셀로 내려받기 (F4)" aria-label="엑셀">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}<span className="max-md:sr-only">엑셀</span></Button>}
      {onPrint && <Button type="button" variant="outline" className={btn} onClick={onPrint} title="인쇄 (F9)" aria-label="인쇄"><Printer className="h-4 w-4" /><span className="max-md:sr-only">인쇄</span></Button>}
      {actions}
    </>
  );
  const hints: KeyHintItem[] = [...(search ? [BOOK_KEYS.find] : []), ...(range ? [{ keys: "[", also: "]", label: "앞뒤 기간" }] : []), ...(excel ? [BOOK_KEYS.excel] : []), ...(onPrint ? [BOOK_KEYS.print] : []), ...keys];

  if (phone) {
    const summary = [company && (noCompany ? "사업자를 골라 주세요" : pick.companyName), branch && pick.branch && (pick.branch === "none" ? "공통" : pick.branch), range ? pick.periodText : period === "day" ? `${pick.to.replace(/-/g, ".")} 기준` : null].filter(Boolean).join(" · ");
    const any = company || branch || period !== "none";
    return (
      <div className={cn("space-y-2 print:hidden", className)} role="search" aria-label="조회 조건">
        <div className="flex items-center gap-2">
          {any && <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn("flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border bg-card px-3 text-left text-sm font-medium", noCompany && "border-amber-500 text-amber-700 dark:text-amber-300")}>
            <span className="min-w-0 flex-1 truncate">{summary}</span><ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} /></button>}
          {!any && <span className="flex-1" />}
          {out}
        </div>
        {open && any && (
          <div className="space-y-2 rounded-2xl border bg-muted/40 p-2">
            {(company || branch) && <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2">{companyBox}{branchBox}</div>}
            {range && <>
              <div className="flex items-center gap-2"><div className="min-w-0 flex-1 [&>button]:w-full">{kindBox}</div>{step(-1, "앞 기간", ChevronLeft)}{step(1, "다음 기간", ChevronRight)}</div>
              <div className="flex min-w-0 items-center gap-1.5" role="group" aria-label="기간 날짜">{fromBox}{tilde}{toBox}</div>
            </>}
            {dayBox}
            {detail && <div className="flex flex-wrap items-center gap-2 border-t pt-2 [&>*]:min-w-0 [&>*]:flex-1">{detail}</div>}
          </div>
        )}
        {children && <div className="flex flex-wrap items-center gap-2 [&>*]:min-w-0 [&>*]:flex-1">{children}</div>}
        {searchBox && <div className="flex">{searchBox}</div>}
      </div>
    );
  }
  return (
    <div className={cn("space-y-1.5 print:hidden", className)} role="search" aria-label="조회 조건">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-xl border bg-card p-2">
        {companyBox}{branchBox}
        {(company || branch) && period !== "none" && <span className="h-5 w-px bg-border" aria-hidden />}
        {kindBox}
        {range && <div className="flex min-w-0 items-center gap-1" role="group" aria-label="기간 날짜">{step(-1, "앞 기간", ChevronLeft)}{fromBox}{tilde}{toBox}{step(1, "다음 기간", ChevronRight)}</div>}
        {dayBox}
        {children}
        {searchBox}
        <div className="ml-auto flex items-center gap-2">
          {detail && <Button type="button" variant="outline" aria-expanded={more} aria-label="상세검색" title="상세검색" onClick={() => setMore((v) => !v)} className={cn("relative h-9 gap-1 rounded-[8px] bg-card px-2.5 text-[13px]", more && "border-primary text-primary")}>상세<ChevronDown className={cn("h-3.5 w-3.5 transition-transform", more && "rotate-180")} />{detailOn && !more && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary" />}</Button>}
          {slots.out ? createPortal(out, slots.out) : out}
        </div>
        {detail && more && <div className="flex w-full flex-wrap items-center gap-2 border-t pt-2" role="group" aria-label="상세검색">{detail}</div>}
      </div>
      {slots.keys ? createPortal(<KeyHint items={hints} className="flex-nowrap justify-end" />, slots.keys) : <KeyHint items={hints} className="justify-end px-1" />}
    </div>
  );
}
