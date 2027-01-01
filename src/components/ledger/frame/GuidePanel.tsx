import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import type { Chart } from "@/lib/chart";
import { addDaysKst, todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { PARTNER_KIND, type PartnerCard } from "@/lib/ledgerBooks";
import { usePartnerCard } from "./bookData";
import { Money } from "./Money";
import { Kbd, type KeyHintItem } from "./shortcuts";

/** 코드 설명 한 줄: 구분 1 출금, 과세유형 11 과세 … */
export type GuideCode = { code: string; label: string; note?: string };
/** 지금 커서가 있는 칸 */
export type GuideField = { name: string; help?: ReactNode; codes?: GuideCode[]; keys?: KeyHintItem[] };

export type GuidePanelProps = {
  /** 지금 칸에 무엇을 넣는지: 칸 이름, 풀이, 넣을 수 있는 코드 */
  field?: GuideField | null;
  /** 거래처 정보: 이름(글)이나 거래처 코드(숫자)를 주면 사업자번호·외상 잔액·최근 거래를 읽어 보인다. null 이면 묶음을 감춘다 */
  partner?: string | number | null;
  /** 계정 이름을 적는 데 쓴다 (useChart().chart) */
  chart?: Chart;
  /** 거래처 정보를 이 사업자·지점의 것만 볼 때 (pick.args 의 company·branch) */
  scope?: { company?: string; branch?: string };
  /** 「자주 쓴 분개」를 누르면 (자동분개 추천): 차·대 계정 조합과 가장 최근 전표 줄 */
  onCombo?: (habit: PartnerCard["habits"][number]) => void;
  /** 「최근 거래」의 전표를 누르면 */
  onVoucher?: (id: string) => void;
  /** 작은 달력: 고른 날. onDate 가 있으면 날을 눌러 바꾼다 */
  date?: string;
  onDate?: (d: string) => void;
  /** 달력에 점을 찍을 날 (전표가 있는 날) */
  marks?: ReadonlySet<string>;
  /** 작성자: 누가 언제 적었는지 */
  author?: { name: string | null; at?: string | null; note?: string } | null;
  /** 메모: onChange 가 없으면 읽기만 */
  memo?: { value: string; onChange?: (v: string) => void; placeholder?: string } | null;
  /** 이 화면만의 묶음: <GuideSection title="어음">…</GuideSection> */
  children?: ReactNode;
};

/** 가이드 칸의 묶음 하나 (제목을 눌러 접는다) */
export function GuideSection({ title, children, defaultOpen = true, aside }: { title: string; children: ReactNode; defaultOpen?: boolean; aside?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b last:border-b-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex h-9 w-full items-center gap-2 px-3 text-left text-[13px] font-semibold hover:bg-muted/50">
        <span className="min-w-0 flex-1 truncate">{title}</span>{aside}<ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
      </button>
      {open && <div className="px-3 pb-3 text-[13px]">{children}</div>}
    </section>
  );
}

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const pad = (n: number) => String(n).padStart(2, "0");
/** 작은 달력. 일요일부터, 오늘은 테두리, 고른 날은 채움, marks 는 점 */
export function MiniCalendar({ date, onDate, marks }: { date?: string; onDate?: (d: string) => void; marks?: ReadonlySet<string> }) {
  const today = todayKst(), [ym, setYm] = useState(() => (date ?? today).slice(0, 7));
  const [seen, setSeen] = useState(date);
  if (date !== seen) { setSeen(date); if (date && date.slice(0, 7) !== ym) setYm(date.slice(0, 7)); }
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const move = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setYm(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`); };
  const cells: (string | null)[] = [...Array.from({ length: first }, () => null), ...Array.from({ length: days }, (_, i) => `${ym}-${pad(i + 1)}`)];
  const nav = "flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <button type="button" className={nav} aria-label="앞 달" onClick={() => move(-1)}><ChevronLeft className="h-3.5 w-3.5" /></button>
        <span className="text-[13px] font-semibold tabular-nums">{y}.{pad(m)}</span>
        <button type="button" className={nav} aria-label="다음 달" onClick={() => move(1)}><ChevronRight className="h-3.5 w-3.5" /></button>
      </div>
      <div role="grid" aria-label={`${y}년 ${m}월`} className="grid grid-cols-7 text-center text-[11px]">
        {DOW.map((d, i) => <span key={d} className={cn("h-5 text-muted-foreground", i === 0 && "text-rose-600 dark:text-rose-400")}>{d}</span>)}
        {cells.map((d, i) => d === null ? <span key={`e${i}`} /> : (
          <button key={d} type="button" disabled={!onDate} aria-pressed={d === date} aria-label={`${Number(d.slice(8))}일`} onClick={() => onDate?.(d)}
            className={cn("relative mx-auto flex h-7 w-7 items-center justify-center rounded-md tabular-nums", onDate && "hover:bg-primary/10", i % 7 === 0 && "text-rose-600 dark:text-rose-400", d === today && "ring-1 ring-inset ring-primary/60", d === date && "bg-primary font-semibold text-primary-foreground hover:bg-primary")}>
            {Number(d.slice(8))}{marks?.has(d) && <span className={cn("absolute bottom-0.5 h-1 w-1 rounded-full", d === date ? "bg-primary-foreground" : "bg-primary")} />}
          </button>
        ))}
      </div>
      {onDate && <div className="mt-1 flex justify-end gap-1 text-[11px]">
        <button type="button" className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => onDate(addDaysKst(-1))}>어제</button>
        <button type="button" className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => onDate(today)}>오늘</button>
      </div>}
    </div>
  );
}

const dl = "grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 gap-y-1";
function PartnerInfo({ partner, chart, scope, onCombo, onVoucher }: Pick<GuidePanelProps, "partner" | "chart" | "scope" | "onCombo" | "onVoucher">) {
  const has = typeof partner === "number" || !!(partner ?? "").toString().trim();
  const { data, isLoading, error } = usePartnerCard({ ...(typeof partner === "number" ? { code: partner } : { name: (partner ?? "").toString().trim() }), ...scope }, has);
  const name = (k: string) => { const a = chart?.accountOf(k); return a ? a.name : k; };
  if (!has) return <p className="text-muted-foreground">거래처 칸에 이름이나 코드를 넣으면 여기에 보여요.</p>;
  if (isLoading) return <p className="text-muted-foreground">읽는 중이에요</p>;
  if (error || !data) return <p className="text-muted-foreground [word-break:keep-all]">{typeof partner === "string" ? `「${partner}」` : `코드 ${partner}`} 의 정보를 읽지 못했어요.</p>;
  const bal = data.balances.filter((b) => b.bal !== 0);
  return (
    <div className="space-y-2.5">
      <dl className={dl}>
        <dt className="text-muted-foreground">코드</dt><dd className="tabular-nums">{data.partner?.code ?? <span className="text-muted-foreground">아직 없음</span>}</dd>
        <dt className="text-muted-foreground">거래처명</dt><dd className="[overflow-wrap:anywhere]">{data.name}</dd>
        <dt className="text-muted-foreground">구분</dt><dd>{data.partner ? PARTNER_KIND[data.partner.kind] : <span className="text-muted-foreground">코드 없음</span>}</dd>
        <dt className="text-muted-foreground">사업자번호</dt><dd className="tabular-nums">{data.bizno || <span className="text-muted-foreground">없음</span>}</dd>
      </dl>
      <div>
        <p className="mb-1 text-[11px] font-semibold text-muted-foreground">남은 잔액</p>
        {bal.length ? <ul className="space-y-0.5">{bal.map((b) => <li key={b.k} className="flex justify-between gap-2"><span className="min-w-0 truncate">{name(b.k)}</span><Money v={b.bal} tone="minus" /></li>)}</ul> : <p className="text-muted-foreground">남은 잔액이 없어요.</p>}
      </div>
      {data.habits.length > 0 && <div>
        <p className="mb-1 text-[11px] font-semibold text-muted-foreground">자주 쓴 분개</p>
        <ul className="space-y-1">{data.habits.slice(0, 4).map((c, i) => { const body = <><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">(차) {c.dr.map(name).join(", ")} / (대) {c.cr.map(name).join(", ")}</span><span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{c.n}번</span></>;
          return <li key={i}>{onCombo ? <button type="button" onClick={() => onCombo(c)} className="flex w-full items-start gap-2 rounded-md border px-2 py-1 text-left hover:bg-primary/[0.06]">{body}</button> : <span className="flex items-start gap-2">{body}</span>}</li>; })}</ul>
      </div>}
      {data.recent.length > 0 && <div>
        <p className="mb-1 text-[11px] font-semibold text-muted-foreground">최근 거래</p>
        <ul className="divide-y">{data.recent.map((r) => { const body = <><span className="w-10 shrink-0 tabular-nums text-muted-foreground">{r.d.slice(5).replace("-", ".")}</span><span className="min-w-0 flex-1 truncate">{r.memo || r.source}</span><Money v={r.total} /></>;
          return <li key={r.id}>{onVoucher ? <button type="button" onClick={() => onVoucher(r.id)} className="flex w-full items-center gap-2 py-1 text-left hover:text-primary">{body}</button> : <span className="flex items-center gap-2 py-1">{body}</span>}</li>; })}</ul>
      </div>}
      {data.hidden > 0 && <p className="text-xs text-muted-foreground">볼 수 없는 전표 {data.hidden}장은 뺐어요.</p>}
    </div>
  );
}

/**
 * 오른쪽 가이드 칸의 내용. BookShell 의 guide 에 넣는다: <BookShell guide={<GuidePanel field={…} partner={name} date={d} onDate={setD} />}>
 * 준 것만 묶음으로 보인다 (차례: 지금 칸 → 이 화면의 묶음(children) → 거래처 정보 → 일정 → 작성자 → 메모).
 */
export function GuidePanel({ field, partner, chart, scope, onCombo, onVoucher, date, onDate, marks, author, memo, children }: GuidePanelProps) {
  return (
    <div>
      {field !== undefined && (
        <div className="border-b px-3 py-2.5 text-[13px]" aria-live="polite">
          {field ? <>
            <p className="font-semibold text-primary">{field.name}</p>
            {field.help && <div className="mt-0.5 text-muted-foreground [word-break:keep-all]">{field.help}</div>}
            {field.codes && <ul className={cn("mt-1.5 grid gap-x-2 gap-y-0.5", field.codes.every((c) => c.label.length <= 6) && "grid-cols-2")}>{field.codes.map((c) => <li key={c.code} className="flex min-w-0 items-baseline gap-1.5" title={c.note}><b className="w-5 shrink-0 text-right tabular-nums text-primary">{c.code}</b><span className="min-w-0 [word-break:keep-all]">{c.label}</span></li>)}</ul>}
            {field.keys && <ul className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-muted-foreground">{field.keys.map((k) => <li key={k.keys + k.label} className="flex items-center gap-1"><Kbd>{k.keys}</Kbd>{k.label}</li>)}</ul>}
          </> : <p className="text-muted-foreground">칸을 누르면 무엇을 넣는지 여기에 보여요.</p>}
        </div>
      )}
      {children}
      {partner !== undefined && partner !== null && <GuideSection title="거래처 정보"><PartnerInfo partner={partner} chart={chart} scope={scope} onCombo={onCombo} onVoucher={onVoucher} /></GuideSection>}
      {date !== undefined && <GuideSection title="일정"><MiniCalendar date={date} onDate={onDate} marks={marks} /></GuideSection>}
      {author && <GuideSection title="작성자" defaultOpen={false} aside={<span className="max-w-24 truncate text-xs font-normal text-muted-foreground">{author.name ?? "모름"}</span>}>
        <p>{author.name ?? "누가 적었는지 몰라요"}{author.at && <span className="block text-xs text-muted-foreground">{new Date(author.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>}{author.note && <span className="block text-xs text-muted-foreground">{author.note}</span>}</p>
      </GuideSection>}
      {memo && <GuideSection title="메모" defaultOpen={!!memo.value || !!memo.onChange}>
        {memo.onChange ? <textarea aria-label="메모" value={memo.value} onChange={(e) => memo.onChange!(e.target.value)} placeholder={memo.placeholder ?? "이 전표에 남길 말"} rows={3} className="w-full resize-y rounded-md border bg-background px-2 py-1.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          : <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{memo.value || <span className="text-muted-foreground">메모가 없어요.</span>}</p>}
      </GuideSection>}
    </div>
  );
}
