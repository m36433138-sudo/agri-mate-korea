import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip } from "@/components/bank/BankParts";
import { Note, Retry, Section } from "@/components/accounting/AccParts";
import { ShowMore } from "@/components/page/PageParts";
import { callRpc } from "@/lib/callRpc";
import { DIFF_REASONS, diffLabel, taxPack, vatLabel, vatLines, type DiffRow, type VatDetail, type VatReady, type ZeroData } from "@/lib/vatPrep";
import { cn } from "@/lib/utils";
import { md, useVatDetail, useVatReady, useVatSave, won } from "./vatData";

/** 예상 부가세 한 장: 큰 숫자 하나와 어떻게 나왔는지 */
export function VatSum({ r }: { r: VatReady }) {
  return (
    <section className="rounded-3xl border bg-card p-4 sm:p-5">
      <p className="text-sm text-muted-foreground">{vatLabel(r.key)} · {diffLabel(r.diff)}</p>
      <p className={cn("text-[28px] font-extrabold leading-tight tabular-nums sm:text-4xl", r.diff < 0 && "text-sky-700 dark:text-sky-300")}>{won(Math.abs(r.diff))}</p>
      <p className="text-xs text-muted-foreground">올린 계산서와 장부로 어림한 값이에요. 진짜 금액은 세무사가 정해요.</p>
      <dl className="mt-3 divide-y border-t">
        {vatLines(r).map((l) => (
          <div key={l.label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="min-w-0"><span className="block text-sm">{l.label}</span>{l.sub && <span className="block text-xs text-muted-foreground">{l.sub}</span>}</dt>
            <dd className="shrink-0 font-semibold tabular-nums">{!l.value ? "" : l.sign < 0 ? "−" : "+"}{won(l.value)}</dd>
          </div>
        ))}
        {r.prepaid > 0 && <div className="flex items-baseline justify-between gap-3 py-2 text-muted-foreground"><dt className="text-sm">예정고지로 이미 낸 돈<span className="block text-xs">위 금액에서 빼지 않았어요</span></dt><dd className="shrink-0 font-semibold tabular-nums">{won(r.prepaid)}</dd></div>}
      </dl>
    </section>
  );
}

/** 숫자를 더 맞게 만들 일들: 남은 것만 보인다 */
export function VatTodos({ r }: { r: VatReady }) {
  const list = [
    r.sales.no_customer > 0 && { t: `고객을 못 찾은 매출 계산서 ${r.sales.no_customer}장`, s: "고객을 맞추면 두 번 세는 것이 없어져요", to: "/accounting?tab=invoice" },
    r.buys.open > 0 && { t: `매입·지출과 안 이은 계산서 ${r.buys.open}장`, s: "빠진 매입을 여기서 찾아요", to: "/accounting?tab=invoice" },
    r.buys.only_book.n > 0 && { t: `계산서를 못 찾은 매입 ${r.buys.only_book.n}건`, s: `부가세 ${won(r.buys.only_book.vat)}은 아직 빼지 않았어요`, to: "/purchases" },
    r.buys.ask_n > 0 && { t: `공제되는지 안 정한 지출 ${r.buys.ask_n}건`, s: "트럭인지 승용차인지 골라 주세요", to: "/accounting?tab=deduct" },
    r.buys.card_no_vat > 0 && { t: `부가세가 안 적힌 카드 지출 ${r.buys.card_no_vat}건`, s: "영수증을 보고 적으면 더 공제받아요", to: "/accounting?tab=deduct" },
    r.farm_n > 0 && { t: `농민 확인이 없는 영세율 고객 ${r.farm_n}명`, s: "부가세 없이 판 근거예요", to: "/accounting?tab=farm" },
    r.unknown > 0 && { t: `사업자를 모르는 거래 ${r.unknown}건`, s: "정해야 이 사업자 숫자에 들어와요", to: "/accounting?tab=company" },
    r.loose.ask_n > 0 && { t: `원장보다 계산서가 적은 고객 ${r.loose.ask_n}명`, s: "아래에서 까닭을 골라 주세요", to: null },
  ].filter((x): x is { t: string; s: string; to: string | null } => !!x);
  if (!list.length) return null;
  return (
    <Section title="이것만 정리하면 더 맞아요">
      <ul className="divide-y">{list.map((x) => {
        const body = <><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{x.t}</span><span className="block text-xs text-muted-foreground">{x.s}</span></span>{x.to && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}</>;
        return <li key={x.t}>{x.to ? <Link to={x.to} className="flex min-h-12 items-center gap-2 py-2 hover:text-primary">{body}</Link> : <div className="flex min-h-12 items-center gap-2 py-2">{body}</div>}</li>;
      })}</ul>
    </Section>
  );
}

/** 원장과 계산서가 다른 고객: 까닭 한 번 누르기 */
export function DiffList({ rows, company, periodKey, can = true }: { rows: DiffRow[]; company: string; periodKey: string; can?: boolean }) {
  const save = useVatSave<{ p: unknown }>("set_vat_diff_reason");
  const [limit, setLimit] = useState(20);
  const [all, setAll] = useState(false);
  const left = rows.filter((r) => !r.reason && r.book_vat > r.inv_vat), show = all ? rows : left;
  const put = (r: DiffRow, reason: string | null) => save.mutate({ p: { company_id: company, period_key: periodKey, customer_id: r.customer_id, diff: r.book_vat - r.inv_vat, reason } }, { onError: (e) => toast.error((e as Error).message) });
  if (!rows.length) return <p className="py-3 text-sm text-muted-foreground">원장과 계산서가 다른 고객이 없어요.</p>;
  return (
    <div className="space-y-2">
      <div className="flex gap-1.5"><Chip on={!all} onClick={() => setAll(false)}>까닭 고를 것 {left.length}</Chip><Chip on={all} onClick={() => setAll(true)}>모두 {rows.length}</Chip></div>
      {!show.length && <p className="py-3 text-sm text-muted-foreground">까닭을 모두 골랐어요.</p>}
      <ul className={cn("divide-y rounded-2xl border", !show.length && "hidden")}>{show.slice(0, limit).map((r) => {
        const d = r.book_vat - r.inv_vat;
        return (
          <li key={r.customer_id} className="space-y-2 px-3 py-3">
            <div className="flex items-start justify-between gap-3"><Link to={`/customers/${r.customer_id}`} className="min-w-0 truncate font-medium hover:text-primary">{r.name}</Link><span className="shrink-0 text-right font-semibold tabular-nums">{won(Math.abs(d))}<span className="block text-[11px] font-normal text-muted-foreground">{d > 0 ? "계산서가 적어요" : "계산서가 많아요"}</span></span></div>
            <p className="text-xs tabular-nums text-muted-foreground">원장 부가세 {won(r.book_vat)} · 계산서 부가세 {won(r.inv_vat)}</p>
            {d > 0 && can && <div className="flex flex-wrap gap-1.5">{DIFF_REASONS.map((x) => <Chip key={x} on={r.reason === x} disabled={save.isPending} onClick={() => put(r, r.reason === x ? null : x)}>{x}</Chip>)}</div>}
            {r.reason && <p className="text-xs text-muted-foreground">{r.reason}{r.by ? ` · ${r.by}` : ""}</p>}
          </li>
        );
      })}</ul>
      <ShowMore shown={Math.min(limit, show.length)} total={show.length} onMore={() => setLimit((l) => l + 50)} />
    </div>
  );
}

/** 세무사에게 줄 엑셀. 파일은 이 기기에만 만들고 어디로도 보내지 않는다 */
export function TaxPackButton({ company, name, periodKey, big }: { company: string; name: string; periodKey: string; big?: boolean }) {
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const [XLSX, r] = await Promise.all([import("xlsx"), callRpc<VatReady>("vat_ready", { p_company: company, p_key: periodKey })]);
      const [d, z] = await Promise.all([callRpc<VatDetail>("vat_detail", { p_company: company, p_key: periodKey }), callRpc<ZeroData>("zero_rate_sales", { p_company: company, p_from: r.from, p_to: r.to })]);
      const wb = XLSX.utils.book_new();
      for (const s of taxPack(name, r, d, z)) {
        const ws = XLSX.utils.json_to_sheet(s.rows), keys = Object.keys(s.rows[0] ?? {});
        ws["!cols"] = keys.map((k) => ({ wch: Math.min(48, Math.max(8, k.length * 2, ...s.rows.slice(0, 200).map((x) => String(x[k] ?? "").length * 1.4))) }));
        XLSX.utils.book_append_sheet(wb, ws, s.name);
      }
      XLSX.writeFile(wb, `부가세자료_${name.replace(/[\\/:*?"<>|]/g, "")}_${vatLabel(periodKey).replace(/\s/g, "")}.xlsx`);
      toast.success("엑셀을 받았어요", { description: "거래처 이름과 금액이 들어 있으니 세무사에게만 보내 주세요." });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return <Button variant={big ? "default" : "outline"} className={cn("gap-1.5 rounded-xl", big ? "h-12 w-full" : "h-11")} disabled={busy} onClick={() => void make()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}세무사 엑셀{big ? " 받기" : ""}</Button>;
}

/** 부가세 탭에서 사업자를 고르면 보이는 것 */
export function VatReadyPanel({ company, name, periodKey }: { company: string; name: string; periodKey: string }) {
  const { data: r, isLoading, error, refetch, isFetching } = useVatReady(company, periodKey);
  const { data: d } = useVatDetail(company, periodKey, !!r);
  if (error) return <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry>;
  if (isLoading || !r) return <Skeleton className="h-80 rounded-3xl" />;
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2"><VatSum r={r} /><VatTodos r={r} /></div>
      <div className="flex flex-wrap items-center gap-2"><TaxPackButton company={company} name={name} periodKey={periodKey} />
        <p className="text-xs text-muted-foreground">홈택스 매출 {r.sales.n}장(마지막 {md(r.sales.last) || "없음"}) · 매입 {r.buys.n}장(마지막 {md(r.buys.last) || "없음"})</p></div>
      <Section title="원장과 계산서가 다른 고객">{d ? <DiffList rows={d.diffs} company={company} periodKey={periodKey} /> : <Skeleton className="h-24 rounded-2xl" />}</Section>
      {d && <NoDeduct d={d} />}
      <Note>계산서를 정본으로 보고 장부는 빠진 것을 찾는 데 써요. 천년경영에만 있는 판매도 들어 있어요{r.mj_unknown ? `(사업자를 몰라 뺀 것 ${r.mj_unknown}건)` : ""}.</Note>
    </div>
  );
}
function NoDeduct({ d }: { d: VatDetail }) {
  const [open, setOpen] = useState(false);
  const rows = d.buys.filter((b) => b.state === "공제 안 됨" || b.state === "장부에만");
  if (!rows.length) return null;
  return (
    <Section title={`공제에 넣지 않은 매입·지출 ${rows.length}건`} action={<Button size="sm" variant="ghost" className="h-10" onClick={() => setOpen((v) => !v)}>{open ? "접기" : "보기"}</Button>}>
      {open && <ul className="divide-y rounded-2xl border">{rows.map((b) => (
        <li key={`${b.src}|${b.id}`} className="flex min-h-12 items-center gap-3 px-3 py-2"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{b.party || b.item || "이름 없음"}</span><span className="block text-xs text-muted-foreground">{md(b.d)} · {b.state === "장부에만" ? "홈택스 계산서를 못 찾음" : b.reason}</span></span><span className="shrink-0 text-right text-sm font-semibold tabular-nums">{won(b.vat)}<span className="block text-[11px] font-normal text-muted-foreground">부가세</span></span></li>
      ))}</ul>}
    </Section>
  );
}
