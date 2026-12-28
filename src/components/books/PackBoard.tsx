import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useCloseState } from "@/components/accounting/closeData";
import { Note, Retry, Warn } from "@/components/accounting/AccParts";
import { Chip } from "@/components/bank/BankParts";
import { todayKst } from "@/lib/kstDate";
import { addMonth, plRange } from "@/lib/profitLoss";
import type { PackChanged, TaxPack } from "@/lib/taxPackage";
import { cn } from "@/lib/utils";
import { md, Pick, won } from "./BooksParts";
import { GL_KEY, readPick, useGlSave, useGlStatus, usePacks, whenText } from "./booksData";
import { makePack } from "./packFiles";

type Period = { key: string; label: string; from: string; to: string };
/** 고를 수 있는 기간: 지난달·이번 달, 이번·지난 분기, 부가세 기, 올해 */
function periods(today: string): Period[] {
  const now = today.slice(0, 7), y = Number(now.slice(0, 4)), m = Number(now.slice(5)), last = addMonth(now, -1), out: Period[] = [];
  const add = (label: string, a: string, b: string) => { const p = { key: `${a}~${b}`, label, from: plRange(a, "month")[0], to: plRange(b, "month")[1] }; if (!out.some((x) => x.key === p.key)) out.push(p); };
  const ymT = (v: string) => `${v.slice(0, 4)}년 ${Number(v.slice(5))}월`;
  add(`지난달 (${ymT(last)})`, last, last); add(`이번 달 (${ymT(now)})`, now, now);
  const q = Math.ceil(m / 3), pq = q === 1 ? [y - 1, 4] : [y, q - 1], h = m <= 6 ? 1 : 2, ph = h === 1 ? [y - 1, 2] : [y, 1], p2 = (n: number) => String(n).padStart(2, "0");
  for (const [yy, qq] of [[y, q], pq]) add(`${yy}년 ${qq}분기`, `${yy}-${p2(qq * 3 - 2)}`, `${yy}-${p2(qq * 3)}`);
  for (const [yy, hh] of [[y, h], ph]) add(`${yy}년 ${hh === 1 ? "1~6월 (1기)" : "7~12월 (2기)"}`, `${yy}-${p2(hh * 6 - 5)}`, `${yy}-${p2(hh * 6)}`);
  add(`${y}년 한 해`, `${y}-01`, `${y}-12`);
  add(`${y - 1}년 한 해`, `${y - 1}-01`, `${y - 1}-12`);
  return out;
}

/** 세무사 꾸러미: 고르고 → 받고 → 보내고 → 물어본 것을 적는다. 보내는 일은 사람이 한다 */
export function PackBoard() {
  const today = todayKst(), list = periods(today), qc = useQueryClient();
  const { data: status, error, refetch, isFetching } = useGlStatus(), { data: packs } = usePacks(), { data: close } = useCloseState();
  const [company, setCompany] = useState(readPick().company ?? ""), [key, setKey] = useState(list[0].key);
  const [busy, setBusy] = useState<string | null>(null), lock = useRef(false);
  const [made, setMade] = useState<{ id: string; changed: PackChanged | null; files: number; name: string } | null>(null);
  if (error) return <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry>;
  if (!status || !packs) return <Skeleton className="h-80 rounded-3xl" />;
  const co = status.companies.some((c) => c.id === company) ? company : status.companies[0]?.id ?? "", p = list.find((x) => x.key === key) ?? list[0];
  const mine = packs.filter((x) => x.company_id === co && x.period_from === p.from && x.period_to === p.to), cur = mine[0], before = p.to < status.start_on, half = p.from < status.start_on && !before;
  const run = async () => {
    if (lock.current) return;
    lock.current = true; setBusy("시작하는 중");
    try {
      const r = await makePack(co, p.from, p.to, setBusy);
      setMade({ id: r.pack.id, changed: r.changed, files: r.files, name: r.name });
      toast.success("꾸러미를 받았어요", { description: "아직 보내지 않았어요. 받은 파일을 세무사에게 보내 주세요." });
    } catch (e) { toast.error((e as Error).message); } finally { lock.current = false; setBusy(null); void qc.invalidateQueries({ queryKey: GL_KEY }); }
  };
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Step n={1} title="누구 것, 언제 것인가요" done={!!cur}>
        <div className="grid gap-2 sm:grid-cols-2">
          <Pick label="사업자" value={co} onChange={(v) => { setCompany(v); setMade(null); }} options={status.companies.map((c) => ({ value: c.id, label: c.name }))} />
          <Pick label="기간" value={p.key} onChange={(v) => { setKey(v); setMade(null); }} options={list.map((x) => ({ value: x.key, label: x.label }))} />
        </div>
        {before ? <Warn>장부를 시작하기 전 기간이에요. 이때 것은 「세무사 자료」에서 엑셀로 받아 주세요.</Warn> : half ? <Note>{md(status.start_on)} 전 것은 천년경영에 있어서 이 묶음에 없어요. 그 전 것은 「세무사 자료」에서 받아요.</Note>
          : close && (!close.closed_through || close.closed_through < p.to) ? <Note>이 기간은 아직 다 마감하지 않아서 숫자가 바뀔 수 있어요. 미리 보여 줄 때는 이대로 받아도 돼요.</Note> : null}
        <Button className="h-12 w-full gap-2 rounded-xl text-base" disabled={!co || before || !!busy} onClick={() => void run()}>{busy ? <><Loader2 className="h-5 w-5 animate-spin" />{busy}</> : <><Download className="h-5 w-5" />{cur ? "지금 숫자로 다시 받기" : "꾸러미 받기"}</>}</Button>
        <p className="text-xs text-muted-foreground">전표, 부가세, 손익, 장부 자산, 급여 합계를 엑셀로 만들어 파일 하나로 묶어요. 부가세는 고른 기간에 신고 기간이 끝날 때만 들어가요. 직원 이름과 주민등록번호는 넣지 않아요.</p>
        {made && <div className="rounded-2xl bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-800 dark:text-emerald-300"><p className="font-semibold">엑셀 {made.files}개를 받았어요</p><p className="break-all text-xs">{made.name}</p></div>}
        {made?.changed && <Changed c={made.changed} />}
      </Step>
      <Step n={2} title="세무사에게 보내기" off={!cur} done={!!cur?.sent_on}>{cur && <Sent key={cur.id} pack={cur} today={today} />}</Step>
      <Step n={3} title="세무사가 물어본 것" off={!cur}>{cur && <Asks key={cur.id} pack={cur} />}</Step>
      {packs.length > 0 && <details className="rounded-3xl border bg-card px-4"><summary className="flex min-h-12 cursor-pointer items-center text-sm text-muted-foreground">그동안 만든 꾸러미 {packs.length}개</summary>
        <ul className="divide-y pb-2">{packs.map((x) => <li key={x.id} className="flex items-start justify-between gap-3 py-2.5 text-sm"><span className="min-w-0"><span className="block font-medium">{x.company}</span><span className="block text-xs text-muted-foreground tabular-nums">{x.period_from.slice(0, 7).replace("-", ".")} ~ {x.period_to.slice(0, 7).replace("-", ".")} · {x.version}번째 · {x.made_by_name}</span></span><span className={cn("shrink-0 text-xs", x.sent_on ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}>{x.sent_on ? `${md(x.sent_on)} 보냄` : "안 보냄"}</span></li>)}</ul>
      </details>}
    </div>
  );
}
function Step({ n, title, done, off, children }: { n: number; title: string; done?: boolean; off?: boolean; children: React.ReactNode }) {
  return (
    <section className={cn("space-y-3 rounded-3xl border bg-card p-4 sm:p-5", off && "opacity-60")}>
      <h2 className="flex items-center gap-2 font-bold">{done ? <CheckCircle2 className="h-6 w-6 text-emerald-600" aria-label="했어요" /> : <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/10 text-xs text-primary">{n}</span>}{title}</h2>
      {off ? <p className="text-sm text-muted-foreground">먼저 꾸러미를 받아 주세요.</p> : children}
    </section>
  );
}
function Changed({ c }: { c: PackChanged }) {
  if (!c.n) return <Note>{md(c.sent_on)}에 보낸 것과 똑같아요. 다시 보내지 않아도 돼요.</Note>;
  return (
    <div className="space-y-2 rounded-2xl border border-amber-500/40 p-3">
      <p className="text-sm font-semibold">{md(c.sent_on)}에 보낸 뒤 {c.n}건이 달라졌어요</p>
      <ul className="divide-y">{c.rows.slice(0, 10).map((r, i) => <li key={i} className="flex items-start justify-between gap-3 py-1.5 text-sm"><span className="min-w-0"><span className="block truncate">{r.source}{r.partner ? ` · ${r.partner}` : ""}</span><span className="block text-xs text-muted-foreground">{md(r.d)} · {r.what}</span></span><span className="shrink-0 text-right text-xs tabular-nums">{r.was !== null && <span className="block text-muted-foreground line-through">{won(r.was)}</span>}{r.now !== null && <span className="block">{won(r.now)}</span>}</span></li>)}</ul>
      <p className="text-xs text-muted-foreground">{c.n > 10 ? `그 밖에 ${c.n - 10}건도 ` : "이 목록은 "}「01_안내」 엑셀의 「지난번과 달라진 것」에 있어요. 세무사에게 다시 보내 주세요.</p>
    </div>
  );
}
const HOW = ["메일", "카카오톡", "직접 줌"];
function Sent({ pack, today }: { pack: TaxPack; today: string }) {
  const save = useGlSave<{ p: Record<string, unknown> }>("tax_package_sent"), [on, setOn] = useState(today), [how, setHow] = useState(HOW[0]);
  const put = (x: { on: string | null; how?: string }) => { if (!save.isPending) save.mutate({ p: { id: pack.id, ...x } }, { onError: (e) => toast.error((e as Error).message) }); };
  if (pack.sent_on) return <div className="flex items-center justify-between gap-3 text-sm"><p>{md(pack.sent_on)}에 보냈어요{pack.sent_how ? ` (${pack.sent_how})` : ""}<span className="block text-xs text-muted-foreground">{pack.version}번째 묶음 · {pack.sent_by_name}</span></p><Button variant="ghost" className="h-11 shrink-0" disabled={save.isPending} onClick={() => put({ on: null })}>되돌리기</Button></div>;
  return (
    <div className="space-y-3">
      <p className="text-sm">받은 파일을 메일이나 카카오톡으로 직접 보내 주세요. 보낸 다음 아래를 눌러 표시해요.</p>
      <div className="flex flex-wrap items-center gap-1.5">{HOW.map((h) => <Chip key={h} on={how === h} onClick={() => setHow(h)}>{h}</Chip>)}<Input type="date" aria-label="보낸 날" value={on} min={new Date(new Date(pack.made_at).getTime() + 9 * 3600_000).toISOString().slice(0, 10)} max={today} onChange={(e) => setOn(e.target.value)} className="h-11 w-40" /></div>
      <Button className="h-12 w-full rounded-xl" disabled={save.isPending || !on} onClick={() => put({ on, how })}>보냈어요</Button>
      <p className="text-xs text-muted-foreground">{pack.version}번째 묶음 · {whenText(pack.made_at)}에 만듦 · 전표 {pack.totals.n.toLocaleString("ko-KR")}장{pack.totals.flagged ? ` · 확인할 전표 ${pack.totals.flagged}장` : ""}</p>
    </div>
  );
}
function Asks({ pack }: { pack: TaxPack }) {
  const save = useGlSave<{ p: Record<string, unknown> }>("tax_package_note"), [q, setQ] = useState(""), [at, setAt] = useState<number | null>(null), [a, setA] = useState("");
  const put = (x: Record<string, unknown>, done: () => void) => { if (!save.isPending) save.mutate({ p: { id: pack.id, ...x } }, { onSuccess: done, onError: (e) => toast.error((e as Error).message) }); };
  return (
    <div className="space-y-3">
      {pack.notes.length > 0 && <ul className="divide-y rounded-2xl border">{pack.notes.map((n, i) => (
        <li key={i} className="space-y-2 px-3 py-2.5 text-sm">
          <p className="whitespace-pre-wrap break-words font-medium">{n.q}</p>
          {at === i ? <div className="space-y-2"><Textarea aria-label="답" rows={2} maxLength={500} value={a} onChange={(e) => setA(e.target.value)} placeholder="우리가 알려 준 답" /><div className="flex gap-2"><Button className="h-11 flex-1" disabled={save.isPending || !a.trim()} onClick={() => put({ i, q: n.q, a }, () => setAt(null))}>답 적기</Button><Button variant="outline" className="h-11" onClick={() => setAt(null)}>닫기</Button><Button variant="ghost" className="h-11 text-destructive" disabled={save.isPending} onClick={() => put({ i, q: "" }, () => setAt(null))}>지우기</Button></div></div>
            : <button type="button" onClick={() => { setAt(i); setA(n.a ?? ""); }} className={cn("block min-h-9 w-full whitespace-pre-wrap break-words text-left", n.a ? "text-muted-foreground" : "text-primary")}>{n.a ?? "답 적기"}</button>}
          <p className="text-xs text-muted-foreground">{n.by} · {md(n.on)}</p>
        </li>
      ))}</ul>}
      <Textarea aria-label="세무사가 물어본 것" rows={2} maxLength={500} value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: 8월 접대비 영수증이 있나요?" />
      <Button variant="outline" className="h-11 w-full rounded-xl" disabled={save.isPending || !q.trim()} onClick={() => put({ q }, () => setQ(""))}>물어본 것 적기</Button>
      <p className="text-xs text-muted-foreground">다시 받는 꾸러미에 같이 들어가요. 주민등록번호와 계좌번호는 적지 마세요.</p>
    </div>
  );
}
