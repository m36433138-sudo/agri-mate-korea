import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Check, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterChips, ShowMore } from "@/components/page/PageParts";
import DiagramThumb from "@/components/diagrams/DiagramThumb";
import { useDiagramThumbUrls, type Diagram } from "@/hooks/useDiagrams";
import { callRpc } from "@/lib/callRpc";
import { findCommon, groupOfPart, numbersOf, PART_GROUPS, type CommonPart, type CommonParts as Data, type PartGroup } from "@/lib/commonParts";
import { branchesOf, exactRows } from "@/lib/designChange";
import { cn } from "@/lib/utils";
import { usePartsStock } from "./PartsStockList";

/** 고른 기종에서 자주 나가는 부품 (거래 원장 + 사용설명서). 자주 바뀌지 않으므로 한 시간 동안 다시 묻지 않는다 */
export function useCommonParts(models: string[], enabled = true) {
  const list = [...new Set(models)].sort();
  return useQuery({ queryKey: ["common-parts", list], enabled: enabled && list.length > 0, staleTime: 60 * 60_000, queryFn: () => callRpc<Data>("common_parts", { p_models: list }) });
}

type Props = {
  models: string[];
  /** 담은 수량 (담기 단추에 보인다) */
  have: (code: string) => number;
  onAdd: (part: CommonPart, code: string) => void;
  /** 그림을 누르면: 도면이나 3D의 그 자리로 */
  onOpen: (part: CommonPart) => void;
  openLabel?: string;
  sheetOf: (id: string) => Diagram | undefined;
  /** 이 자리의 것만 (3D의 부위) */
  only?: (part: CommonPart) => boolean;
  term?: string;
  /** 처음에 보일 개수 */
  first?: number;
  empty?: ReactNode;
};

/** 자주 나가는 부품 목록: 많이 나간 순서로, 두 창고 위치와 재고까지 보고 바로 담는다 */
export default function CommonParts({ models, have, onAdd, onOpen, openLabel = "도면 보기", sheetOf, only, term = "", first = 20, empty }: Props) {
  const { data, isPending, isError, refetch } = useCommonParts(models);
  const [group, setGroup] = useState<PartGroup | "모두">("모두");
  const [shown, setShown] = useState(first);
  const found = useMemo(() => findCommon((data?.rows ?? []).filter((p) => !only || only(p)), term), [data, only, term]);
  const counts = useMemo(() => { const m = new Map<PartGroup, number>(); for (const p of found) { const g = groupOfPart(p); m.set(g, (m.get(g) ?? 0) + 1); } return m; }, [found]);
  const now = group !== "모두" && counts.has(group) ? group : "모두";
  const list = useMemo(() => (now === "모두" ? found : found.filter((p) => groupOfPart(p) === now)), [found, now]);
  useEffect(() => setShown(first), [now, term, first, models.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = list.slice(0, shown);
  const { data: stock, isPending: counting } = usePartsStock(rows.flatMap((p) => numbersOf(p).map((x) => x.code)));
  const thumbOf = useDiagramThumbUrls(rows.flatMap((p) => sheetOf(p.diagram_id)?.image_path ?? []));

  if (isError) return <p role="alert" className="rounded-xl border p-4 text-sm text-destructive">자주 나가는 부품을 불러오지 못했어요. <Button variant="outline" size="sm" onClick={() => void refetch()}>다시 불러오기</Button></p>;
  if (isPending) return <p role="status" className="flex items-center justify-center gap-2 rounded-xl border p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> 나간 기록을 세고 있어요</p>;
  if (!found.length) return <>{empty ?? <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">{term.trim() ? "자주 나가는 부품 가운데에는 없어요. 도면에서 찾아 보세요." : "이 기종은 아직 나간 기록이 없어요."}</p>}</>;
  return (
    <div className="space-y-2.5">
      {counts.size > 1 && <FilterChips<PartGroup | "모두"> label="부품 종류" value={now} onChange={setGroup} wrap
        options={[{ value: "모두", label: "모두" }, ...PART_GROUPS.filter((g) => counts.has(g)).map((g) => ({ value: g, label: g }))]} />}
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {rows.map((p) => {
          const sheet = sheetOf(p.diagram_id), name = p.name || p.book_name || p.code;
          return (
            <li key={p.code} className="flex gap-3 p-3">
              <button type="button" onClick={() => onOpen(p)} aria-label={`${name} ${openLabel}`} title={openLabel} className="w-16 shrink-0 self-start overflow-hidden rounded-lg border bg-muted hover:border-primary">
                {sheet ? <DiagramThumb diagram={sheet} thumb={thumbOf(sheet.image_path)} /> : <span className="flex aspect-square items-center justify-center"><BookOpen className="h-5 w-5 text-muted-foreground" /></span>}
                <span className="block border-t bg-card py-0.5 text-center text-[10px] font-medium text-primary">{openLabel.replace(/ 보기$/, "")}</span>
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{name}</p>
                <p className="text-xs text-muted-foreground">{p.n > 0 ? <><b className="font-semibold text-foreground tabular-nums">{p.n.toLocaleString("ko-KR")}번</b> 나감{p.last_on && ` · 최근 ${p.last_on.slice(2).replace(/-/g, ".")}`}</> : "나간 기록 없음"}</p>
                {p.note && <p className="mt-0.5 line-clamp-2 text-xs text-sky-700 dark:text-sky-300">정비 책 · {p.note}</p>}
                <ul className="mt-1.5 space-y-1.5">
                  {numbersOf(p).map((x) => {
                    const at = branchesOf(exactRows(x.code, stock ?? [])), got = have(x.code);
                    return (
                      <li key={x.code} className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-mono text-xs font-semibold break-all">{x.code}{x.code !== p.code && <span className="font-sans font-normal text-muted-foreground"> {x.n}번</span>}</p>
                          <p className="text-xs text-muted-foreground">
                            {!stock && counting ? "재고 확인 중…" : at.length ? at.map((b, i) => (
                              <span key={b.branch} className={cn("inline-block", b.qty > 0 && "text-foreground")}>{i > 0 && <span className="px-1 text-muted-foreground">·</span>}{b.branch} <b className={cn(b.qty > 0 && "text-primary")}>{b.loc || "위치 없음"}</b> <span className="tabular-nums">{b.qty}개</span></span>
                            )) : "창고에 없는 번호"}
                          </p>
                        </div>
                        <Button type="button" size="sm" variant={got ? "secondary" : "outline"} className="h-10 min-w-[4.75rem] shrink-0 gap-1 px-2.5" aria-label={`${x.code} ${got ? `하나 더 담기, 지금 ${got}개` : "담기"}`} onClick={() => onAdd(p, x.code)}>
                          {got ? <><Check className="h-4 w-4 text-primary" /> {got}개</> : <><Plus className="h-4 w-4" /> 담기</>}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </li>
          );
        })}
      </ul>
      <ShowMore shown={shown} total={list.length} onMore={() => setShown((n) => n + 20)} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {data?.since ? `${data.since.slice(0, 4)}년부터 ` : ""}거래 원장에 적힌 횟수예요(하루에 한 손님은 한 번). 여러 기종이 같이 쓰는 부품은 다른 기종에 나간 것도 들어 있어요. 맞는 부품인지는 도면에서 확인하세요.
      </p>
    </div>
  );
}
