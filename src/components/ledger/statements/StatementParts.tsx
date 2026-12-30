import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ChevronRight } from "lucide-react";
import { Notes } from "@/components/books/BooksParts";
import { Money, type BookCol, type RowKind } from "@/components/ledger/frame";
import { cellOf, type BsCheck, type FlatRow, type Miss } from "@/lib/statements";
import { cn } from "@/lib/utils";

/** 재무제표 줄의 종류 → 표의 줄 모양. 묶음 안의 작은 묶음(당좌자산 …)은 들여 쓴 굵은 줄 */
export const rowKind = (r: FlatRow): RowKind => (r.kind === "head" ? "group" : r.kind === "total" || r.kind === "check" ? "total" : r.kind === "group" && r.level === 0 ? "sub" : undefined);
export const rowIndent = (r: FlatRow) => (r.kind === "line" ? 2 : r.level);
export const canOpenRow = (r: FlatRow) => r.kind === "line" && !!r.code;

const Tag = ({ children, tone = "amber" }: { children: ReactNode; tone?: "amber" | "muted" }) => (
  <span className={cn("ml-1.5 inline-block whitespace-nowrap rounded px-1.5 py-px align-middle text-[11px] font-medium", tone === "amber" ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "bg-muted text-muted-foreground")}>{children}</span>
);
/** 과목 칸: 번호(Ⅰ·101) + 이름 + 쉬운 설명 + 꼬리표 */
export function LabelCell({ r }: { r: FlatRow }) {
  return (
    <span className={cn(r.kind === "group" && r.level === 1 && "font-semibold")}>
      {r.no && <span className="mr-1.5 inline-block w-7 text-muted-foreground">{r.no}</span>}
      {r.code && <span className="mr-1.5 tabular-nums text-muted-foreground">{r.code}</span>}
      {r.contra && <span className="text-muted-foreground">(빼기) </span>}
      {r.label}
      {r.hint && <span className="ml-1.5 text-xs font-normal text-muted-foreground max-md:block max-md:ml-0">{r.hint}</span>}
      {r.tag && <Tag>{r.tag}</Tag>}
    </span>
  );
}
/** 금액 칸: 모르는 값은 말로, 음수는 붉게 */
export function AmountCell({ r, v, was }: { r: FlatRow; v: number | null; /** 견주는 칸 */ was?: boolean }) {
  if (r.kind === "head") return null;
  if (r.kind === "check") return v === null ? null : v === 0 ? <span className="font-semibold text-emerald-700 dark:text-emerald-400">맞아요</span> : <Money v={v} tone="minus" className="text-rose-600 dark:text-rose-400" />;
  if (v === null) return <span className="text-muted-foreground">{was ? "" : r.word ?? ""}</span>;
  return <Money v={v} tone="minus" />;
}
/** 재무제표의 기본 열: 과목 | 이번 | 견줄 것 */
export function statementCols(now: string, was: string | null): BookCol<FlatRow>[] {
  return [
    { key: "label", head: "과목", grow: true, value: (r) => `${r.no ? `${r.no} ` : ""}${r.code ? `${r.code} ` : ""}${r.contra ? "(빼기) " : ""}${r.label}${r.tag ? ` (${r.tag})` : ""}`, cell: (r) => <LabelCell r={r} /> },
    { key: "now", head: now, num: true, width: "10rem", card: "main", value: (r) => cellOf(r), cell: (r) => <AmountCell r={r} v={r.value} /> },
    ...(was ? [{ key: "was", head: was, num: true, width: "10rem", card: "value" as const, value: (r: FlatRow) => (r.kind === "head" ? "" : r.was === null ? "" : r.kind === "check" && r.was === 0 ? "맞아요" : r.was), cell: (r: FlatRow) => <AmountCell r={r} v={r.was} was /> }] : []),
  ];
}

/** 휴대폰 카드: 과목 왼쪽, 금액 오른쪽 (견줄 값은 그 아래 작게) */
export function StatementCard({ r, wasLabel }: { r: FlatRow; wasLabel?: string | null }) {
  const pad = r.kind === "line" ? "pl-6" : r.kind === "group" && r.level === 1 ? "pl-3" : "";
  return (
    <>
      <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", pad, r.kind !== "line" && "font-bold")}><LabelCell r={r} /></span>
      {r.kind !== "head" && (
        <span className={cn("shrink-0 text-right", r.kind !== "line" && "font-bold")}>
          <span className="block"><AmountCell r={r} v={r.value} /></span>
          {wasLabel && r.was !== null && <span className="block text-[11px] font-normal text-muted-foreground">{wasLabel} <AmountCell r={r} v={r.was} was /></span>}
        </span>
      )}
    </>
  );
}

/** 알릴 것. 빠진 것(warn)이 먼저 */
export const MissList = ({ list }: { list: Miss[] }) => (list.length ? <Notes list={list} /> : null);

/** 자산 = 부채 + 자본 확인. 늘 보인다 */
export function CheckPanel({ check, final, on }: { check: BsCheck; final: boolean; on: string }) {
  const Icon = check.ok ? CheckCircle2 : AlertTriangle;
  const cell = (label: string, v: number, sub: string) => (
    <div className="min-w-0 rounded-xl bg-muted/50 px-3 py-2"><p className="text-xs text-muted-foreground">{label}</p><p className="truncate text-base font-bold tabular-nums"><Money v={v} tone="minus" /></p><p className="truncate text-[11px] text-muted-foreground">{sub}</p></div>
  );
  return (
    <section aria-label="자산과 부채·자본 확인" className={cn("rounded-2xl border bg-card p-3 sm:p-4", !check.ok && "border-rose-500/50")}>
      <div className="grid grid-cols-3 gap-2">
        {cell("자산", check.assets, "가진 것")}{cell("부채", check.liabilities, "갚을 것")}{cell("자본", check.equity, "내 몫")}
      </div>
      <p className={cn("mt-2.5 flex items-start gap-1.5 text-sm [word-break:keep-all]", check.ok ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-300")}>
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{check.ok ? "자산 = 부채 + 자본이 맞아요." : <>자산이 부채와 자본의 합보다 <Money v={Math.abs(check.diff)} unit /> {check.diff > 0 ? "많아요" : "적어요"}. 맞지 않아요.</>}{!final && <span className="text-muted-foreground"> {on} 기준이고, 아래에 적힌 것이 빠져 있어 확정된 숫자는 아니에요.</span>}</span>
      </p>
    </section>
  );
}

/** 자료가 비었을 때: 무엇을 하면 채워지는지 */
export function EmptyGuide({ title, children, to, action }: { title: string; children: ReactNode; to?: string; action?: string }) {
  return (
    <section className="rounded-2xl border border-dashed bg-card px-4 py-5 text-sm [word-break:keep-all]">
      <h2 className="font-bold">{title}</h2>
      <div className="mt-1.5 space-y-1 text-muted-foreground">{children}</div>
      {to && action && <Link to={to} className="mt-3 inline-flex h-10 items-center gap-1 rounded-xl border bg-background px-3 font-medium hover:bg-muted">{action}<ChevronRight className="h-4 w-4" /></Link>}
    </section>
  );
}
