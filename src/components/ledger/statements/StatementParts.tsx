import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ChevronRight } from "lucide-react";
import { Notes } from "@/components/books/BooksParts";
import { GuidePanel, GuideSection, Money, type BookCol, type GuideField, type RowKind } from "@/components/ledger/frame";
import { cellOf, ratioOf, ratioText, type BsCheck, type FlatRow, type Miss } from "@/lib/statements";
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
/** 열의 꾸밈: split = 계정 금액과 묶음 합계를 두 칸으로(당기·전기 머리 아래 금액 | 금액), base = 구성비의 밑(자산 합계·매출액) */
export type StatementOpt = { split?: boolean; base?: number | null; wasBase?: number | null };
const wasValue = (r: FlatRow) => (r.kind === "head" ? "" : r.was === null ? "" : r.kind === "check" && r.was === 0 ? "맞아요" : r.was);
const ratioCol = (key: string, group: string | undefined, get: (r: FlatRow) => number | null, base: number | null | undefined): BookCol<FlatRow> => ({
  key, head: "구성비", group, width: "6.25rem", align: "right", card: "hide", className: "whitespace-nowrap text-muted-foreground tabular-nums", value: (r) => (r.kind === "head" || r.kind === "check" || !get(r) ? "" : ratioText(ratioOf(get(r), base ?? null))),
});
/** 재무제표의 기본 열: 과목 | 이번 | 견줄 것 */
export function statementCols(now: string, was: string | null, opt: StatementOpt = {}): BookCol<FlatRow>[] {
  const label: BookCol<FlatRow> = { key: "label", head: "과목", grow: true, value: (r) => `${r.no ? `${r.no} ` : ""}${r.code ? `${r.code} ` : ""}${r.contra ? "(빼기) " : ""}${r.label}${r.tag ? ` (${r.tag})` : ""}`, cell: (r) => <LabelCell r={r} /> };
  const line = (r: FlatRow) => r.kind === "line";
  const pair = (key: string, group: string, get: (r: FlatRow) => number | null, text: (r: FlatRow) => string | number, isWas: boolean): BookCol<FlatRow>[] => (opt.split ? [
    { key: `${key}1`, head: "금액", group, num: true, width: "8.5rem", card: "hide", value: (r) => (line(r) ? text(r) : ""), cell: (r) => (line(r) ? <AmountCell r={r} v={get(r)} was={isWas} /> : null) },
    { key: `${key}2`, head: "금액", group, num: true, width: "9rem", card: isWas ? "value" : "main", value: (r) => (line(r) ? "" : text(r)), cell: (r) => (line(r) ? null : <AmountCell r={r} v={get(r)} was={isWas} />) },
  ] : [{ key, head: group, num: true, width: "10rem", card: isWas ? "value" : "main", value: text, cell: (r) => <AmountCell r={r} v={get(r)} was={isWas} /> }]);
  const g = (name: string) => (opt.split || opt.base !== undefined ? name : undefined);
  return [
    label, ...pair("now", now, (r) => r.value, (r) => cellOf(r), false).map((c) => ({ ...c, group: g(now) })), ...(opt.base !== undefined ? [ratioCol("nowRatio", g(now), (r) => r.value, opt.base)] : []),
    ...(was ? [...pair("was", was, (r) => r.was, wasValue, true).map((c) => ({ ...c, group: g(was) })), ...(opt.base !== undefined ? [ratioCol("wasRatio", g(was), (r) => r.was, opt.wasBase)] : [])] : []),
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
    <div className="min-w-0 rounded-xl bg-muted/50 px-3 py-2 max-sm:px-2 [container-type:inline-size]"><p className="text-xs text-muted-foreground">{label}</p><p className="whitespace-nowrap text-[clamp(0.6875rem,12cqw,1rem)] font-bold tabular-nums"><Money v={v} tone="minus" /></p><p className="truncate text-[11px] text-muted-foreground">{sub}</p></div>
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

/** 관리용/제출용과 구성비 켜기: 주소(?v=submit&ratio=1)에 적는다 */
export function useStatementView([params, setParams]: [URLSearchParams, (f: (p: URLSearchParams) => URLSearchParams, o?: { replace?: boolean }) => void]) {
  const set = (key: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v === null) n.delete(key); else n.set(key, v); return n; }, { replace: true });
  return { submit: params.get("v") === "submit", ratio: params.get("ratio") === "1", set };
}
export const RatioToggle = ({ on, set }: { on: boolean; set: (on: boolean) => void }) => (
  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border bg-background px-2.5 text-sm max-md:h-11"><input type="checkbox" className="h-4 w-4 accent-primary" checked={on} onChange={(e) => set(e.target.checked)} />구성비</label>
);

/** 오른쪽 가이드 칸: 이 화면을 읽는 법 + 요약 숫자(모르는 값은 말로) + 빠진 것 */
export type GuideRow = { label: string; v: number | null; word?: string; strong?: boolean };
export function StatementGuide({ field, title = "요약", rows, misses, children }: { field: GuideField; title?: string; rows?: GuideRow[]; misses?: Miss[]; children?: ReactNode }) {
  return (
    <GuidePanel field={field}>
      {!!rows?.length && (
        <GuideSection title={title}>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-3 pb-2.5 text-[13px] tabular-nums">
            {rows.map((r) => <div key={r.label} className="contents"><dt className={cn("min-w-0 truncate", r.strong ? "font-semibold" : "text-muted-foreground")}>{r.label}</dt><dd className={cn("text-right", r.strong && "font-semibold")}>{r.v === null ? <span className="text-muted-foreground">{r.word ?? "모름"}</span> : <Money v={r.v} tone="minus" />}</dd></div>)}
          </dl>
        </GuideSection>
      )}
      {!!misses?.length && (
        <GuideSection title={`알아 둘 것 ${misses.length}`}>
          <ul className="space-y-1.5 px-3 pb-2.5 text-xs [word-break:keep-all]">{misses.map((m) => <li key={m.key} className={m.tone === "warn" ? "text-amber-800 dark:text-amber-300" : "text-muted-foreground"}>{m.text}</li>)}</ul>
        </GuideSection>
      )}
      {children}
    </GuidePanel>
  );
}
