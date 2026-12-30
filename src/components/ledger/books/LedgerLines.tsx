import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Warn } from "@/components/accounting/AccParts";
import { callRpc } from "@/lib/callRpc";
import type { Chart, ChartAccount } from "@/lib/chart";
import { isDebit } from "@/lib/chart";
import { bookLines, brokenAt, natural, periodLabel, type BookLineView } from "@/lib/bookViews";
import type { Book } from "@/lib/ledgerBooks";
import { BookTable, Money, useBook, type BookCol, type BookPick, type BookQuery, type BookRows } from "../frame";
import { HiddenNotes, Stat, useDrill, voucherAt } from "./parts";

const md = (d: string) => `${d.slice(5, 7)}.${d.slice(8, 10)}`;
export type LedgerExport = { rows: () => Promise<BookRows<BookLineView>>; notes: string[]; ready: boolean };

/**
 * 한 계정(열쇠 여럿)의 줄: 기간 전 잔액 → 줄마다 차변·대변·잔액 → 달마다 월계·누계. 거래처를 주면 그 거래처 줄만.
 * 줄을 누르면 전표 상세로 내려간다. 엑셀·인쇄는 onExport 로 받은 함수가 나머지 줄까지 다 읽어서 준다.
 */
export function LedgerLines({ pick, chart, account, partner, q, partial, tag, ready, onExport, label, empty }: {
  pick: BookPick; chart: Chart; account: ChartAccount; partner?: string; q: string; /** 기초 잔액이 빠져 있다 */ partial: boolean; /** 잔액 칸에 붙일 말 (기초 잔액 없이 …) */ tag: string; ready: boolean;
  onExport: (x: LedgerExport) => void; label: string; empty: ReactNode;
}) {
  const { down } = useDrill();
  const [limit, setLimit] = useState(100);
  const keys = useMemo(() => chart.keysOf(account.code), [chart, account.code]);
  const base: BookQuery = useMemo(() => ({ ...pick.args, keys, ...(partner !== undefined ? { partner } : {}), ...(q ? { q } : {}) }), [pick.args, keys, partner, q]);
  const sig = JSON.stringify(base);
  useEffect(() => setLimit(100), [sig]);
  const { data, isLoading, isFetching, error, refetch } = useBook({ ...base, limit }, ready);
  const cls = account.cls, debit = isDebit(cls);
  const lines = useMemo(() => (data ? bookLines(data, cls, { months: !q }) : undefined), [data, cls, q]);
  const broken = data && !q ? brokenAt(data) : -1;
  const openText = partial ? `기간 전 (${tag})` : "전기이월";
  const cols: BookCol<BookLineView>[] = useMemo(() => {
    const others = (l: BookLineView) => (l.kind === "line" ? [...new Set(l.row.others.map((k) => chart.accountOf(k).name))].join(", ") : "");
    return [
      { key: "d", head: "날짜", width: "4.25rem", value: (l) => (l.kind === "line" ? md(l.row.d) : ""), card: "sub" },
      { key: "src", head: "종류", width: "5.25rem", value: (l) => (l.kind === "line" ? l.row.source : ""), card: "sub" },
      ...(partner === undefined ? [{ key: "p", head: "거래처", width: "7.5rem", value: (l: BookLineView) => (l.kind === "line" ? l.row.partner ?? "" : ""), card: "sub" as const }] : []),
      { key: "memo", head: "적요", grow: true, value: (l) => (l.kind === "open" ? (partial && !l.bal ? "기간 전 잔액은 몰라요 (기초 잔액 없음)" : openText) : l.kind === "line" ? l.row.memo || l.row.partner || l.row.source : l.kind === "month" ? `[월계] ${periodLabel(l.ym)}` : "[누계]") },
      { key: "oth", head: "상대 계정", width: "8rem", value: others, card: "sub" },
      { key: "dr", head: "차변", num: true, width: "6.75rem", value: (l) => (l.kind === "open" ? null : l.kind === "line" ? l.row.dr : l.dr), foot: data?.dr ?? null },
      { key: "cr", head: "대변", num: true, width: "6.75rem", value: (l) => (l.kind === "open" ? null : l.kind === "line" ? l.row.cr : l.cr), foot: data?.cr ?? null },
      { key: "bal", head: "잔액", num: true, width: "7.5rem", value: (l) => (l.kind === "month" || (l.kind === "open" && partial && !l.bal) ? null : l.bal), cell: (l) => (l.kind === "month" ? "" : l.kind === "open" && partial && !l.bal ? <span className="text-xs text-amber-700 dark:text-amber-300">모름</span> : <Money v={l.bal} tone="minus" zero="0" />), foot: data && !q ? natural(data.open + data.dr - data.cr, cls) : null, card: "main" },
    ];
  }, [chart, data, partial, openText, partner, q, cls]);
  const kind = (l: BookLineView) => (l.kind === "line" ? undefined : ("sub" as const));

  useEffect(() => {
    onExport({
      ready: !!data,
      notes: [debit ? "잔액 = 차변 − 대변" : "이 계정은 대변에 쌓여서 잔액 = 대변 − 차변", ...(partial ? ["기초 잔액이 빠져 있어 잔액은 움직인 만큼만이에요."] : []), ...(q ? [`찾는 말 「${q}」에 걸린 줄만 담았어요.`] : [])],
      rows: async () => {
        const all = data && data.rows.length >= data.n ? data : await callRpc<Book>("gl_book", { p: { ...base, limit: 20000 } });
        return { cols: cols.map((c) => (c.key === "dr" ? { ...c, foot: all.dr } : c.key === "cr" ? { ...c, foot: all.cr } : c)), rows: bookLines(all, cls, { months: !q }), kind };
      },
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- cols 는 data 에서 나온다
  }, [data, sig, partial]);

  const end = data ? natural(data.open + data.dr - data.cr, cls) : null, open = data ? natural(data.open, cls) : null;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label={openText} v={partial && !open ? null : open} unknown="모름 (기초 잔액 없음)" />
        <Stat label={debit ? "차변 (늘어난 돈)" : "차변 (줄어든 돈)"} v={data?.dr ?? 0} />
        <Stat label={debit ? "대변 (줄어든 돈)" : "대변 (늘어난 돈)"} v={data?.cr ?? 0} />
        <Stat label={q ? "잔액 (찾는 중에는 안 보여요)" : partial ? `잔액 (${tag})` : "잔액"} v={q ? null : end} unknown="-" strong />
      </div>
      {broken >= 0 && <Warn>잔액이 {broken + 1}번째 줄에서 앞 줄과 이어지지 않아요. 화면을 새로 고쳐도 같으면 관리자에게 알려 주세요.</Warn>}
      {data && <HiddenNotes hidden={data.hidden} company={pick.company} />}
      <BookTable<BookLineView> label={label} cols={cols} rows={lines} rowKey={(l) => l.id} kind={kind} loading={isLoading || !ready} fetching={isFetching} error={error as Error | null} onRetry={() => void refetch()}
        empty={empty} canOpen={(l) => l.kind === "line"} onOpen={(l) => { if (l.kind === "line") down(voucherAt(l.row)); }}
        total={data && lines ? data.n + (lines.length - data.rows.length) : undefined} onMore={() => setLimit((n) => n + 100)} />
    </div>
  );
}
