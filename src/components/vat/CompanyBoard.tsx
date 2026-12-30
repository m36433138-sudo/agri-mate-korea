import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Retry, Section, Warn } from "@/components/accounting/AccParts";
import { ShowMore } from "@/components/page/PageParts";
import { Chip } from "@/components/bank/BankParts";
import { TableOut } from "@/components/accounting/TableOut";
import { BookTable, bookExcel, bookSheet, printBook, type BookCol } from "@/components/ledger/frame";
import { ORIGIN_LABEL, betweenNet, splitRows, type Company, type SplitRow, type UnknownDeal } from "@/lib/companyRules";
import { vatLabel } from "@/lib/vatPrep";
import { cn } from "@/lib/utils";
import { CompanyRulesCard } from "./CompanyRulesCard";
import { VatPick } from "./VatPick";
import { keyRange, md, useBetween, useCompanySplit, useRulesBoard, useVatPick, useVatSave, won } from "./vatData";

const SPLIT_COLS: BookCol<SplitRow>[] = [
  { key: "name", head: "사업자", grow: true, value: (r) => r.name, cell: (r) => <span className={cn(!r.id && "font-semibold text-amber-700 dark:text-amber-300")}>{r.name}</span> },
  { key: "n", head: "건수", width: "5rem", align: "right", value: (r) => r.n, cell: (r) => <span className="tabular-nums">{r.n.toLocaleString("ko-KR")}</span> },
  { key: "sale", head: "판매", num: true, value: (r) => r.sale },
  { key: "buy", head: "매입", num: true, value: (r) => r.buy },
  { key: "spend", head: "지출", num: true, value: (r) => r.spend },
];

/** 세무·마감 「사업자」: 기간의 매출·매입·지출을 사업자로 나눈 표, 모르는 거래, 사업자끼리 주고받을 돈, 업무 × 지점 규칙 */
export function CompanyBoard() {
  const { company, key, set } = useVatPick();
  const [from, to] = keyRange(key);
  const { data: b } = useRulesBoard();
  const { data, isLoading, error, refetch, isFetching } = useCompanySplit(from, to);
  const companies = useMemo(() => b?.companies ?? [], [b]);
  const mj = data?.groups.filter((g) => g.kind === "mj" && !g.company_id).reduce((s, g) => s + g.n, 0) ?? 0;
  const rows = useMemo(() => (data ? splitRows(data.groups, companies) : []), [data, companies]);
  const shown = useMemo(() => rows.filter((r) => !company || r.id === company || r.id === null), [rows, company]);
  const top = { title: "사업자별로 나눈 금액", company: companies.find((c) => c.id === company)?.name ?? "모든 사업자", period: vatLabel(key) };
  const splitNote = `직접 고른 것, 홈택스 계산서, 돈이 나간 통장·카드, 「어느 사업자 일인가요」 표 차례로 봐서 나눴어요. 천년경영에서 온 줄은 고객 지점으로 나눠요${mj ? `(지점이나 규칙이 없어 못 나눈 것 ${mj}건)` : ""}.`;
  if (b && companies.length < 2) return <p className="py-10 text-center text-sm text-muted-foreground">사업자가 하나라 나눌 것이 없어요.</p>;
  return (
    <div className="space-y-4">
      <VatPick companies={companies} company={company} periodKey={key} set={set} all />
      {b && !b.rules.length && <CompanyRulesCard />}
      {error ? <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry> : isLoading || !data ? <Skeleton className="h-56 rounded-3xl" /> : (
        <>
          {!data.has_rules && <Warn>어느 업무가 어느 사업자 일인지 아직 안 정해서 「확인 필요」가 많아요. 위의 표를 저장하면 크게 줄어요.</Warn>}
          <Section title="사업자별로 나눈 금액" action={<TableOut label="사업자별로 나눈 금액" onExcel={() => bookExcel(`사업자별금액_${from}_${to}`, [bookSheet("사업자별", { cols: SPLIT_COLS, rows: shown }, top)])} onPrint={() => printBook({ ...top, cols: SPLIT_COLS, rows: shown, notes: [splitNote] })} />}>
            <BookTable<SplitRow> label="사업자별로 나눈 금액" cols={SPLIT_COLS} rows={shown} rowKey={(r) => r.id ?? "none"} maxHeight="none"
              renderCard={(r) => (
                <span className="min-w-0 flex-1">
                  <span className={cn("block font-semibold", !r.id && "text-amber-700 dark:text-amber-300")}>{r.name} <span className="text-xs font-normal text-muted-foreground">{r.n.toLocaleString("ko-KR")}건</span></span>
                  <span className="mt-1 grid grid-cols-3 gap-2 text-sm">
                    {([["판매", r.sale], ["매입", r.buy], ["지출", r.spend]] as const).map(([l, v]) => <span key={l} className="min-w-0"><span className="block text-xs text-muted-foreground">{l}</span><span className="block font-semibold tabular-nums [overflow-wrap:anywhere]">{won(v)}</span></span>)}
                  </span>
                </span>
              )} />
            <Note>{splitNote}</Note>
          </Section>
          {data.has_rules && <UnknownDeals rows={data.unknown} total={data.unknown_n} companies={companies} />}
          {data.picked.length > 0 && <PickedDeals rows={data.picked} companies={companies} />}
          <Between from={from} to={to} companies={companies} />
        </>
      )}
      {b && b.rules.length > 0 && <CompanyRulesCard />}
    </div>
  );
}

const linkOf = (d: UnknownDeal) => (d.origin === "purchase" ? `/purchases?purchase=${d.id}` : d.origin === "expense" ? "/expenses" : null);
function DealText({ d }: { d: UnknownDeal }) {
  const to = linkOf(d);
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium">{d.party || d.title || "이름 없음"}</span>
      <span className="block truncate text-xs text-muted-foreground">{[md(d.d), ORIGIN_LABEL[d.origin] ?? d.origin, d.party ? d.title : null, d.branch].filter(Boolean).join(" · ")}{to && <> · <Link to={to} className="text-primary hover:underline" onClick={(e) => e.stopPropagation()}>열기</Link></>}</span>
    </span>
  );
}

/** 규칙으로도 모르는 거래: 골라서 사업자를 한 번에 정한다 */
function UnknownDeals({ rows, total, companies }: { rows: UnknownDeal[]; total: number; companies: Company[] }) {
  const [on, setOn] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(20);
  const save = useVatSave<{ p: unknown }>("set_company_pick");
  if (!total) return <Section title="확인 필요"><p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-emerald-600" />이 기간의 거래를 모두 나눴어요.</p></Section>;
  const id = (d: UnknownDeal) => `${d.origin}|${d.id}`, picked = rows.filter((r) => on.has(id(r)));
  const put = (items: UnknownDeal[], company_id: string) => save.mutate({ p: { items: items.map((d) => ({ origin: d.origin, id: d.id })), company_id } }, {
    onSuccess: () => { setOn(new Set()); toast.success(`${items.length}건을 정했어요`); }, onError: (e) => toast.error((e as Error).message),
  });
  const guessed = rows.filter((r) => r.guess);
  return (
    <Section title={`확인 필요 ${total.toLocaleString("ko-KR")}건`} action={guessed.length > 1 ? <Button size="sm" variant="outline" className="h-10 rounded-xl" disabled={save.isPending} onClick={() => { for (const c of companies) { const mine = guessed.filter((r) => r.guess === c.id); if (mine.length) put(mine, c.id); } }}>추천대로 {guessed.length}건</Button> : undefined}>
      <Note>지점을 몰라서 어느 사업자 것인지 정하지 못한 거래예요. 골라서 아래에서 사업자를 눌러 주세요.</Note>
      <ul className="divide-y rounded-2xl border">
        {rows.slice(0, limit).map((d) => (
          <li key={id(d)}><label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2">
            <Checkbox checked={on.has(id(d))} onCheckedChange={(v) => setOn((o) => { const n = new Set(o); if (v) n.add(id(d)); else n.delete(id(d)); return n; })} />
            <DealText d={d} />
            <span className="shrink-0 text-right text-sm font-semibold tabular-nums">{won(d.amount)}{d.guess && <span className="block max-w-28 truncate text-[11px] font-normal text-primary">추천 {companies.find((c) => c.id === d.guess)?.name}</span>}</span>
          </label></li>
        ))}
      </ul>
      <ShowMore shown={Math.min(limit, rows.length)} total={rows.length} onMore={() => setLimit((l) => l + 100)} />
      {total > rows.length && <Note>최근 {rows.length}건만 보여요. 정하면 나머지가 올라와요.</Note>}
      {picked.length > 0 && (
        <div className="sticky bottom-[calc(var(--sab)+4.5rem)] z-10 space-y-2 rounded-2xl border bg-card p-3 shadow-lg md:bottom-4">
          <p className="text-sm font-semibold">{picked.length}건 · {won(picked.reduce((s, r) => s + r.amount, 0))}은 어느 사업자 일이에요?</p>
          <div className="flex flex-wrap gap-1.5">{companies.map((c) => <Chip key={c.id} on={false} disabled={save.isPending} onClick={() => put(picked, c.id)}>{c.name}</Chip>)}</div>
        </div>
      )}
    </Section>
  );
}

function PickedDeals({ rows, companies }: { rows: UnknownDeal[]; companies: Company[] }) {
  const [open, setOpen] = useState(false);
  const save = useVatSave<{ p: unknown }>("set_company_pick");
  return (
    <Section title={`직접 고른 거래 ${rows.length}건`} action={<Button size="sm" variant="ghost" className="h-10" onClick={() => setOpen((v) => !v)}>{open ? "접기" : "보기"}</Button>}>
      {open && <ul className="divide-y rounded-2xl border">{rows.map((d) => (
        <li key={`${d.origin}|${d.id}`} className="flex min-h-12 items-center gap-3 px-3 py-2"><DealText d={d} />
          <span className="shrink-0 text-right text-xs"><span className="block max-w-32 truncate font-medium">{companies.find((c) => c.id === d.company_id)?.name}</span>
            <button type="button" className="min-h-8 text-primary hover:underline" disabled={save.isPending} onClick={() => save.mutate({ p: { items: [{ origin: d.origin, id: d.id }], company_id: null } }, { onSuccess: () => toast.success("고른 것을 풀었어요"), onError: (e) => toast.error((e as Error).message) })}>고른 것 풀기</button></span></li>
      ))}</ul>}
    </Section>
  );
}

/** 사업자끼리: 이체한 돈과, 다른 사업자가 대신 받거나 낸 돈 */
function Between({ from, to, companies }: { from: string; to: string; companies: Company[] }) {
  const { data, isLoading, error, refetch, isFetching } = useBetween(from, to);
  const [kind, setKind] = useState("all");
  const [limit, setLimit] = useState(10);
  const name = (id: string | null) => companies.find((c) => c.id === id)?.name ?? "모름";
  if (error) return <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry>;
  if (isLoading || !data) return <Skeleton className="h-28 rounded-3xl" />;
  const net = betweenNet(data.rows), kinds = [...new Set(data.rows.map((r) => r.kind))], rows = data.rows.filter((r) => kind === "all" || r.kind === kind);
  return (
    <Section title="사업자끼리 주고받을 돈">
      {!data.rows.length ? <p className="text-sm text-muted-foreground">이 기간에는 없어요.</p> : (
        <>
          {net.map((n) => <p key={n.from + n.to} className="flex flex-wrap items-center gap-x-2 rounded-2xl bg-muted/50 px-3 py-2.5 text-sm"><b>{name(n.from)}</b><ArrowRight className="h-4 w-4 text-muted-foreground" aria-label="에서" /><b>{name(n.to)}</b><span className="ml-auto font-bold tabular-nums">{won(n.amount)}</span></p>)}
          {!net.length && <p className="text-sm text-muted-foreground">대신 받고 낸 돈이 이체로 다 정리됐어요.</p>}
          <Note>이 기간만 본 어림이에요. 대신 받은 돈·대신 낸 돈을 더하고 실제로 이체한 돈을 뺐어요. 부품 이동은 매입가로 어림했어요. 계산서를 끊을 일인지는 세무사에게 확인해 주세요.</Note>
          <div className="flex flex-wrap gap-1.5">{["all", ...kinds].map((k) => <Chip key={k} on={kind === k} onClick={() => setKind(k)}>{k === "all" ? `모두 ${data.rows.length}` : `${k} ${data.rows.filter((r) => r.kind === k).length}`}</Chip>)}</div>
          <ul className="divide-y rounded-2xl border">{rows.slice(0, limit).map((r, i) => (
            <li key={i} className="flex min-h-12 items-center gap-3 px-3 py-2"><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{r.kind} <span className="text-xs font-normal text-muted-foreground">{md(r.d)}</span></span><span className="block text-xs text-muted-foreground">{name(r.from)} → {name(r.to)}{r.note ? ` · ${r.note}` : ""}</span></span><span className="shrink-0 text-sm font-semibold tabular-nums">{won(r.amount)}</span></li>
          ))}</ul>
          <ShowMore shown={Math.min(limit, rows.length)} total={rows.length} onMore={() => setLimit((l) => l + 50)} />
        </>
      )}
      {!data.has_stock_rule && <Note>「재고」의 사업자를 정하면 창고끼리 옮긴 부품도 여기에 나와요.</Note>}
    </Section>
  );
}
