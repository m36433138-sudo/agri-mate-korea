import { Skeleton } from "@/components/ui/skeleton";
import { Retry } from "@/components/accounting/AccParts";
import { DiffList, TaxPackButton, VatSum } from "@/components/vat/VatReadyParts";
import { TaxTaskDialog } from "@/components/vat/TaxDialogs";
import { useTaxCalendar, useVatDetail, useVatReady } from "@/components/vat/vatData";
import { vatLabel } from "@/lib/vatPrep";
import type { FlowPartProps, FlowParts } from "./index";

/** 지금까지 모인 숫자 (기간 확인·보내기 단계의 「자세히 보기」) */
function Sum({ run }: FlowPartProps) {
  const { data: r, error, refetch, isFetching } = useVatReady(run.company, run.subject);
  if (error) return <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry>;
  return r ? <VatSum r={r} /> : <Skeleton className="h-60 rounded-2xl" />;
}
function Diffs({ run }: FlowPartProps) {
  const { data: d, error, refetch, isFetching } = useVatDetail(run.company, run.subject);
  if (error) return <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry>;
  return d && run.company ? <DiffList rows={d.diffs} company={run.company} periodKey={run.subject} can={run.can} /> : <Skeleton className="h-40 rounded-2xl" />;
}
function Pack(p: FlowPartProps) {
  const name = useCompanyName(p.run.company);
  return <div className="space-y-3"><Sum {...p} />{p.run.company && <TaxPackButton big company={p.run.company} name={name ?? "사업자"} periodKey={p.run.subject} />}</div>;
}
const span = (key: string): [string, string] => { const y = Number(key.slice(0, 4)); return [`${y}-04-01`, `${y + 1}-02-28`]; };
const useCompanyName = (id: string | null) => { const { data } = useTaxCalendar("2027-01-01", "2027-12-31"); return data?.companies.find((c) => c.id === id)?.name; };

/** 마지막 단계: 세무 달력의 그 신고 줄을 열어 금액을 적는다 */
function Result({ run, onDone, onClose }: FlowPartProps) {
  const [from, to] = span(run.subject);
  const { data, isLoading, error } = useTaxCalendar(from, to);
  if (isLoading) return null;
  const item = data?.items.find((i) => i.company_id === run.company && i.period_key === run.subject && (i.rule_key === "vat" || i.rule_key === "vat_pre"));
  if (!item || error) { return <p className="mt-3 rounded-xl bg-amber-500/10 px-3 py-2 text-sm">{error ? (error as Error).message : `세무 달력에서 ${vatLabel(run.subject)} 신고를 찾지 못했어요. 세무 달력의 「해당되는 일」에서 부가세를 켜 주세요.`}</p>; }
  return <TaxTaskDialog item={item} companies={data!.companies} force={item.state === "냄" ? "냄" : "신고됨"} onClose={onClose} onSaved={onDone} />;
}

export default { action: { result: Result }, detail: { period: Sum, compare: Diffs, send: Pack } } satisfies FlowParts;
