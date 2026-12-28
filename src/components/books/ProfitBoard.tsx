import { useMemo, useState } from "react";
import { ChevronDown, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Retry } from "@/components/accounting/AccParts";
import { Segmented } from "@/components/page/PageParts";
import { callRpc } from "@/lib/callRpc";
import { todayKst } from "@/lib/kstDate";
import { addMonth, buildPl, diffText, plIncomplete, plNotes, plRange, plSheetRows, trialRows, type GlSums, type Pl, type PlBlock } from "@/lib/profitLoss";
import { cn } from "@/lib/utils";
import { companyOptions, FreshLine, md, MonthNav, Notes, Pick, signed, won } from "./BooksParts";
import { readPick, sumArgs, useAccounts, useFreshGl, useGlStatus, useGlSums, useKeepPick } from "./booksData";

const BRANCH = [{ value: "", label: "두 지점 모두" }, { value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }, { value: "none", label: "공통" }];
type Mode = "month" | "ytd";
type Vs = "prev" | "year";

/** 월 손익: 판 돈에서 물건 값과 비용을 빼 얼마 벌었는지. 모르는 원가는 0원으로 두지 않고 말해 준다 */
export function ProfitBoard() {
  const today = todayKst(), now = today.slice(0, 7);
  const [ym, setYm] = useState(addMonth(now, -1));
  const [mode, setMode] = useState<Mode>("month");
  const [vs, setVs] = useState<Vs>("prev");
  const [company, setCompany] = useState(readPick().company ?? "");
  const [branch, setBranch] = useState(readPick().branch ?? "");
  useKeepPick(company, branch);
  const fresh = useFreshGl(), { data: status } = useGlStatus(fresh.ready), acc = useAccounts();
  const against: Vs = mode === "ytd" ? "year" : vs;
  const [from, to] = plRange(ym, mode), [wf, wt] = plRange(addMonth(ym, against === "prev" ? -1 : -12), mode);
  const cur = useGlSums(from, to, company, branch, fresh.ready), was = useGlSums(wf, wt, company, branch, fresh.ready && !!cur.data);
  const pl = useMemo(() => (cur.data && acc.data ? buildPl(cur.data, acc.data) : null), [cur.data, acc.data]);
  const old = useMemo(() => (was.data && acc.data ? buildPl(was.data, acc.data) : null), [was.data, acc.data]);
  const notes = cur.data ? plNotes(cur.data, today, { company: !!company && company !== "none", branch: !!branch }) : [];
  const names = { month: `${Number(ym.slice(5))}월`, ytd: `${ym.slice(0, 4)}년 1월부터 ${Number(ym.slice(5))}월까지` };
  const vsName = against === "prev" ? "지난달" : "작년 같은 때";
  const error = (cur.error ?? acc.error) as Error | null;
  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <MonthNav ym={ym} set={setYm} max={now} />
        <Segmented<Mode> label="기간" value={mode} onChange={setMode} options={[{ value: "month", label: "한 달" }, { value: "ytd", label: "1월부터" }]} />
        <div className="grid grid-cols-2 gap-2 sm:col-span-2">
          <Pick label="사업자" value={company} onChange={setCompany} options={companyOptions(status?.companies ?? [])} />
          <Pick label="지점" value={branch} onChange={setBranch} options={BRANCH} />
        </div>
      </div>
      <FreshLine fresh={fresh} ranAt={status?.ran_at} />
      {error ? <Retry busy={cur.isFetching} onRetry={() => { void cur.refetch(); void acc.refetch(); }}>{error.message}</Retry> : !pl ? <Skeleton className="h-96 rounded-3xl" /> : (
        <>
          <Headline pl={pl} old={old} name={names[mode]} vsName={vsName} partial={plIncomplete(notes)} running={ym === now} today={today} />
          {notes.length > 0 && <Notes list={notes} />}
          <section className="rounded-3xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <h2 className="font-bold">어떻게 나왔나요</h2>
              {mode === "month" && <Segmented<Vs> label="무엇과 견줄까요" value={vs} onChange={setVs} options={[{ value: "prev", label: "지난달과" }, { value: "year", label: "작년과" }]} />}
            </div>
            {pl.empty ? <p className="py-8 text-center text-sm text-muted-foreground">이 기간에는 적힌 거래가 없어요.</p> : <Flow pl={pl} old={old} vsName={vsName} noPay={!!branch || !!cur.data?.unknown.pay_hidden || !cur.data?.unknown.pay_months.length} />}
          </section>
          <Trial sums={cur.data!} accounts={acc.data!} />
          <div className="flex justify-end"><ExcelButton year={ym.slice(0, 4)} ym={ym} company={company} branch={branch} accounts={acc.data!} name={(company === "none" ? "모르는것" : status?.companies.find((c) => c.id === company)?.name) || "전체"} /></div>
        </>
      )}
    </div>
  );
}

function Headline({ pl, old, name, vsName, partial, running, today }: { pl: Pl; old: Pl | null; name: string; vsName: string; partial: boolean; running: boolean; today: string }) {
  const main = pl.net ?? pl.sales, d = diffText(main, pl.net === null ? old?.sales : old?.net, won);
  return (
    <section className="rounded-3xl border bg-card p-4 sm:p-5">
      <p className="text-sm text-muted-foreground">{name} {pl.net === null ? "판 돈" : main < 0 ? "모자란 돈" : "번 돈"}{pl.net !== null && partial ? " · 아직 빠진 것이 있어요" : ""}</p>
      <p className={cn("text-[28px] font-extrabold leading-tight tabular-nums sm:text-4xl", pl.net !== null && main < 0 && "text-rose-700 dark:text-rose-300")}>{won(Math.abs(main))}</p>
      <p className="mt-1 text-sm text-muted-foreground">{d ? `${vsName}보다 ${d.text}`.replace("보다 그대로", "과 같아요") : pl.net !== null && (old?.mj || old?.noCost) ? `${vsName === "지난달" ? "지난달은" : `${vsName}는`} 산 값을 다 알 수 없어 견주지 않아요` : ""}</p>
      <p className="mt-1 text-xs text-muted-foreground">부가세를 뺀 금액이고, 소득세·법인세 내기 전이에요.{running ? ` 이번 달은 아직 ${md(today)}까지라 지난달보다 작게 보여요.` : ""}</p>
    </section>
  );
}

function Flow({ pl, old, vsName, noPay }: { pl: Pl; old: Pl | null; vsName: string; noPay: boolean }) {
  const b = pl.blocks, o = old?.blocks;
  return (
    <div className="divide-y">
      <Block b={b.sales} was={o?.sales.total} vsName={vsName} />
      <Block b={b.cogs} was={old?.mj || old?.noCost ? null : o?.cogs.total} vsName={vsName} minus unknown={pl.mj || pl.noCost ? "모름" : undefined} />
      <Total label="남은 돈" v={pl.gross} was={old?.gross} vsName={vsName} sub="판 돈에서 물건 값을 뺀 돈" />
      <Block b={b.pay} was={o?.pay.total} vsName={vsName} minus unknown={noPay && !b.pay.lines.length ? "아직 없음" : undefined} />
      <Block b={b.cost} was={o?.cost.total} vsName={vsName} minus />
      {b.other_in.lines.length > 0 && <Block b={b.other_in} was={o?.other_in.total} vsName={vsName} />}
      {b.other_out.lines.length > 0 && <Block b={b.other_out} was={o?.other_out.total} vsName={vsName} minus />}
      <Total label="번 돈" v={pl.net} was={old?.net} vsName={vsName} big sub="세금 내기 전" />
    </div>
  );
}
function Was({ now, was, vsName }: { now: number | null; was: number | null | undefined; vsName: string }) {
  if (was == null) return null;
  return <span className="block text-right text-[11px] font-normal text-muted-foreground tabular-nums">{vsName} {signed(was)}{now !== null && now !== was ? (now > was ? " ▲" : " ▼") : ""}</span>;
}
function Block({ b, was, vsName, minus, unknown }: { b: PlBlock; was?: number | null; vsName: string; minus?: boolean; unknown?: string }) {
  const [open, setOpen] = useState(false), can = b.lines.length > 0;
  return (
    <div>
      <button type="button" disabled={!can} aria-expanded={can ? open : undefined} onClick={() => setOpen((v) => !v)} className="flex min-h-14 w-full items-center gap-2 py-2.5 text-left">
        <span className="min-w-0 flex-1 text-[15px]">{minus && <span className="text-muted-foreground">− </span>}{b.label}</span>
        <span className="shrink-0"><span className={cn("block text-right text-[15px] font-semibold tabular-nums", unknown && "text-muted-foreground")}>{unknown ?? signed(b.total)}</span>{!unknown && <Was now={b.total} was={was} vsName={vsName} />}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180", !can && "opacity-0")} />
      </button>
      {open && <ul className="mb-3 space-y-1.5 rounded-2xl bg-muted/50 px-3 py-2.5">{b.lines.map((l) => (
        <li key={l.key} className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0">{l.label}</span><span className="shrink-0 tabular-nums">{signed(l.amount)}</span></li>
      ))}</ul>}
    </div>
  );
}
function Total({ label, v, was, vsName, sub, big }: { label: string; v: number | null; was?: number | null; vsName: string; sub: string; big?: boolean }) {
  return (
    <div className="flex min-h-14 items-center gap-2 bg-primary/[0.04] py-3 pr-6">
      <span className="min-w-0 flex-1 pl-2"><span className={cn("block font-bold", big && "text-lg")}>= {label}</span><span className="block text-xs text-muted-foreground">{sub}</span></span>
      <span className="shrink-0"><span className={cn("block text-right font-extrabold tabular-nums", big && "text-lg", v !== null && v < 0 && "text-rose-700 dark:text-rose-300")}>{v === null ? "모름" : signed(v)}</span><Was now={v} was={was} vsName={vsName} /></span>
    </div>
  );
}

/** 세무사·전문가가 보는 계정 합계. 늘 접혀 있다 */
function Trial({ sums, accounts }: { sums: GlSums; accounts: Parameters<typeof trialRows>[1] }) {
  const rows = useMemo(() => trialRows(sums, accounts), [sums, accounts]), dr = rows.reduce((n, r) => n + r.dr, 0), cr = rows.reduce((n, r) => n + r.cr, 0);
  return (
    <details className="rounded-3xl border bg-card px-4 sm:px-5">
      <summary className="flex min-h-12 cursor-pointer items-center text-sm text-muted-foreground">세무사가 보는 표 (계정별 합계)</summary>
      <div className="pb-4">
        <ul className="divide-y">{rows.map((r) => (
          <li key={r.code + r.account} className="flex items-start justify-between gap-3 py-2 text-sm">
            <span className="min-w-0"><span className="tabular-nums text-muted-foreground">{r.code}</span> {r.account}{!r.sure && <span className="block text-[11px] text-amber-700 dark:text-amber-300">세무사 확인 전</span>}</span>
            <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground"><span className="block">차변 {won(r.dr)}</span><span className="block">대변 {won(r.cr)}</span></span>
          </li>
        ))}</ul>
        <p className="border-t pt-2 text-xs text-muted-foreground tabular-nums">차변 합 {won(dr)} · 대변 합 {won(cr)} · {dr === cr ? "맞아요" : "맞지 않아요"}</p>
      </div>
    </details>
  );
}
function ExcelButton({ year, ym, company, branch, accounts, name }: { year: string; ym: string; company: string; branch: string; accounts: Parameters<typeof plSheetRows>[1]; name: string }) {
  const [busy, setBusy] = useState(false);
  const make = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const [XLSX, s] = await Promise.all([import("xlsx"), callRpc<GlSums>("gl_sums", sumArgs(`${year}-01-01`, plRange(ym, "month")[1], company, branch))]);
      const wb = XLSX.utils.book_new(), ws = XLSX.utils.json_to_sheet(plSheetRows(s, accounts));
      ws["!cols"] = [{ wch: 26 }, { wch: 18 }];
      XLSX.utils.book_append_sheet(wb, ws, "손익");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(plNotes(s, todayKst(), { company: !!company, branch: !!branch }).map((n) => ({ "알아 둘 것": n.text }))), "알아 둘 것");
      XLSX.writeFile(wb, `월손익_${name.replace(/[\\/:*?"<>|]/g, "")}${branch && branch !== "none" ? `_${branch}` : ""}_${year}.xlsx`);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return <Button variant="outline" className="h-11 gap-1.5 rounded-xl" disabled={busy} onClick={() => void make()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{year}년 엑셀</Button>;
}
