import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchField, Segmented, ShowMore } from "@/components/page/PageParts";
import { FavoriteStar } from "@/components/customers/FavoriteStar";
import { useFavorites } from "@/lib/favorites";
import { db } from "@/components/partReceipts/receiptData";
import { cn } from "@/lib/utils";
import { BookOpenText, Download, Handshake } from "lucide-react";
import { PromiseDialog } from "@/components/receivables/PromiseDialog";
import { usePromises } from "@/components/receivables/receivableData";
import { nextPromise, STATE_LABEL, STATE_TONE } from "@/lib/promises";

type Row = { customer_id: string | null; legacy_codes: string; balance: number; last_date: string | null; last_payment: string | null };
type Cust = { id: string; name: string; phone: string | null; address: string | null };
type Sort = "balance" | "stale";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const daysSince = (d: string | null, today: string) => (d ? Math.floor((Date.parse(today) - Date.parse(d)) / 86400_000) : null);

/**
 * 천년경영 비교: 가져온 신천년 원장으로 계산한 잔액(고객마다 마지막 전기이월 + 그 뒤 거래)과
 * CSGM 거래 원장 잔액(전환일 전날 천년경영 잔액 + 전환일부터 CSGM 거래)을 나란히 보여 준다.
 * 두 곳에 같이 적는 동안 숫자가 다르면 한쪽에 빠진 거래가 있다는 뜻이다.
 */
export function MjReceivables({ appOutstanding }: { appOutstanding: Map<string, number> }) {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("balance");
  const [onlyMine, setOnlyMine] = useState(false);
  const [shown, setShown] = useState(100);
  const { data: favs = [] } = useFavorites();
  const favSet = useMemo(() => new Set(favs.map((f) => f.customer_id)), [favs]);
  const { data: promiseData } = usePromises();
  const [promiseFor, setPromiseFor] = useState<{ id: string; name: string; outstanding: number } | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["mj-receivables"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [{ data: rows, error: e1 }, { data: last }] = await Promise.all([
        db.rpc("mj_receivables"),
        db.from("ledger_entries").select("entry_date").eq("book", "new").order("entry_date", { ascending: false }).limit(1),
      ]);
      if (e1) throw new Error(e1.message);
      const list = ((rows ?? []) as Row[]).map((r) => ({ ...r, balance: Number(r.balance) })).filter((r) => r.balance !== 0);
      const ids = [...new Set(list.map((r) => r.customer_id).filter(Boolean) as string[])];
      const custs: Cust[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { data: c } = await db.from("customers").select("id, name, phone, address").in("id", ids.slice(i, i + 200));
        custs.push(...((c ?? []) as Cust[]));
      }
      return { list, custs: new Map(custs.map((c) => [c.id, c])), asOf: (last?.[0]?.entry_date as string | undefined) ?? null };
    },
  });

  const rows = useMemo(() => {
    if (!data) return [];
    const t = q.trim();
    return data.list
      .map((r) => ({ ...r, c: r.customer_id ? data.custs.get(r.customer_id) : undefined }))
      .filter((r) => (!onlyMine || (r.customer_id && favSet.has(r.customer_id)))
        && (!t || [r.c?.name, r.c?.phone, r.c?.address, r.legacy_codes].some((v) => (v ?? "").includes(t))))
      .sort((a, b) => sort === "balance" ? b.balance - a.balance : (a.last_payment ?? "0000").localeCompare(b.last_payment ?? "0000"));
  }, [data, q, sort, onlyMine, favSet]);

  const pos = data?.list.filter((r) => r.balance > 0) ?? [];
  const total = pos.reduce((s, r) => s + r.balance, 0);
  const advance = (data?.list ?? []).filter((r) => r.balance < 0).reduce((s, r) => s + r.balance, 0);

  const exportXlsx = async () => {
    const XLSX = await import("xlsx"); // 엑셀 도구(약 430KB)는 누를 때만 받는다
    const ws = XLSX.utils.json_to_sheet(rows.map((r) => ({
      고객: r.c?.name ?? "(미연결)", 연락처: r.c?.phone ?? "", 천년경영코드: r.legacy_codes, 천년경영잔액: r.balance,
      CSGM잔액: r.customer_id ? appOutstanding.get(r.customer_id) ?? 0 : 0,
      차이: r.balance - (r.customer_id ? appOutstanding.get(r.customer_id) ?? 0 : 0),
      최근입금: r.last_payment ?? "", 최근거래: r.last_date ?? "",
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "천년경영 비교");
    XLSX.writeFile(wb, `천년경영_비교_${data?.asOf ?? today}.xlsx`);
  };

  if (error) return <p className="text-sm text-destructive">천년경영 미수를 불러오지 못했어요: {(error as Error).message}</p>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          ["천년경영 잔액 합계", isLoading ? "–" : won(total), `${pos.length}명`],
          ["선수금(받을 것보다 더 받음)", isLoading ? "–" : won(-advance), `${(data?.list.length ?? 0) - pos.length}명`],
          ["기준일", data?.asOf ?? "–", "마지막으로 가져온 신천년 원장"],
          ["오래 입금 없는 고객", isLoading ? "–" : `${pos.filter((r) => (daysSince(r.last_payment, today) ?? 9999) > 180).length}명`, "미수 있고 6개월 넘게 입금 없음"],
        ].map(([l, v, s]) => (
          <div key={l} className="rounded-3xl border border-border/70 bg-card card-shadow p-4 sm:p-5">
            <p className="text-[13px] sm:text-sm font-medium text-muted-foreground">{l}</p>
            <p className="mt-2 text-[20px] sm:text-[24px] leading-none font-extrabold tracking-tight tabular-nums">{v}</p>
            <p className="mt-1.5 text-xs text-muted-foreground">{s}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground rounded-2xl bg-muted/50 px-4 py-2.5">
        왼쪽 큰 숫자는 가져온 천년경영(신천년) 원장 잔액, 아래 「CSGM」은 거래 원장 잔액(장부 전환일 전날 천년경영 잔액 + 그날부터 CSGM에서 넣은 거래)이에요.
        두 곳에 같이 적는 동안 「차이」가 보이면 한쪽에 빠진 거래가 있어요. 천년경영 파일이 기준일까지만 있으면 그 뒤 CSGM 거래만큼은 차이가 나요.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<Sort> label="정렬" value={sort} onChange={setSort} options={[{ value: "balance", label: "잔액 큰 순" }, { value: "stale", label: "입금 오래된 순" }]} />
        <Button variant={onlyMine ? "default" : "outline"} className="h-11 rounded-xl" onClick={() => setOnlyMine(!onlyMine)}>★ 내 고객만</Button>
        <SearchField value={q} onChange={(v) => { setQ(v); setShown(100); }} placeholder="이름·연락처·주소·천년경영 코드" className="min-w-[12rem] max-w-md" />
        <Button variant="outline" className="h-11 rounded-xl gap-1.5 ml-auto" onClick={exportXlsx} disabled={!rows.length}><Download className="h-4 w-4" /> 엑셀</Button>
      </div>
      {isLoading ? <Skeleton className="h-60 rounded-3xl" /> : (
        <>
          <ul className="rounded-3xl border border-border/70 bg-card card-shadow divide-y overflow-hidden">
            {rows.slice(0, shown).map((r) => {
              const app = r.customer_id ? appOutstanding.get(r.customer_id) ?? 0 : 0;
              const np = r.customer_id ? nextPromise(promiseData?.views ?? [], r.customer_id) : null;
              const stale = daysSince(r.last_payment, today);
              return (
                <li key={`${r.customer_id}-${r.legacy_codes}`} className="flex items-center gap-2 px-3 sm:px-4 py-3">
                  {r.customer_id && <FavoriteStar customerId={r.customer_id} size="sm" />}
                  <div className="min-w-0 flex-1">
                    {r.customer_id ? <Link to={`/customers/${r.customer_id}`} className="font-semibold hover:text-primary">{r.c?.name ?? "고객"}</Link> : <span className="font-semibold">(고객 미연결)</span>}
                    <p className="text-xs text-muted-foreground truncate">
                      {r.c?.phone ?? ""}{r.c?.phone ? " · " : ""}코드 {r.legacy_codes}
                      {" · "}최근 입금 {r.last_payment ? <span className={cn(stale != null && stale > 180 && r.balance > 0 && "text-destructive font-semibold")}>{r.last_payment}</span> : "없음"}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={cn("font-extrabold tabular-nums", r.balance < 0 && "text-sky-600")}>{won(r.balance)}</p>
                    <p className="text-[11px] text-muted-foreground tabular-nums">CSGM {won(app)}</p>
                    {r.customer_id && r.balance !== app && <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums">차이 {won(r.balance - app)}</p>}
                    {np && <p className={cn("mt-0.5 inline-block rounded-full px-1.5 text-[11px] font-semibold tabular-nums", STATE_TONE[np.state])}>약속 {np.promised_on.slice(5)} {won(np.amount - np.received)}{np.state !== "upcoming" ? ` · ${STATE_LABEL[np.state]}` : ""}</p>}
                  </div>
                  {r.customer_id && r.balance > 0 && (
                    <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" title="입금 약속" aria-label="입금 약속"
                      onClick={() => setPromiseFor({ id: r.customer_id!, name: r.c?.name ?? "고객", outstanding: app > 0 ? app : r.balance })}>
                      <Handshake className="h-4 w-4" />
                    </Button>
                  )}
                  {r.customer_id && (
                    <Button asChild size="icon" variant="ghost" className="h-9 w-9 shrink-0" title="거래 원장 보기">
                      <Link to={`/customers/${r.customer_id}`}><BookOpenText className="h-4 w-4" /></Link>
                    </Button>
                  )}
                </li>
              );
            })}
            {rows.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">해당하는 고객이 없어요</li>}
          </ul>
          <ShowMore shown={shown} total={rows.length} onMore={() => setShown((n) => n + 100)} />
        </>
      )}
      <PromiseDialog open={!!promiseFor} onOpenChange={(v) => !v && setPromiseFor(null)} customer={promiseFor} outstanding={promiseFor?.outstanding} />
    </div>
  );
}
