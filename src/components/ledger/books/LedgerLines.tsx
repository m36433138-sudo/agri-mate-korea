import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Warn } from "@/components/accounting/AccParts";
import { callRpc } from "@/lib/callRpc";
import type { Chart, ChartAccount } from "@/lib/chart";
import { isDebit } from "@/lib/chart";
import { bookLines, brokenAt, natural, periodLabel, type BookLineView } from "@/lib/bookViews";
import type { Book } from "@/lib/ledgerBooks";
import { BookTable, Money, useBook, type BookCol, type BookPick, type BookQuery, type BookRows } from "../frame";
import { HiddenNotes, Stat } from "./parts";

const md = (d: string) => `${d.slice(5, 7)}-${d.slice(8, 10)}`;
export type LedgerExport = { rows: () => Promise<BookRows<BookLineView>>; notes: string[]; ready: boolean };

/**
 * 한 계정(열쇠 여럿)의 줄: 전기이월 → 줄마다 차변·대변·잔액 → 달마다 [월계]·[누계]. 거래처를 주면 그 거래처 줄만, account 를 안 주면 그 거래처의 모든 계정 줄(총괄내용).
 * 열 순서는 회계 프로그램의 원장과 같다: 일자 · 적요 · Code · 거래처 · 차변 · 대변 · 잔액.
 * 줄을 고르면 onPick 으로 전표를 알리고(아래 분개 칸), 엑셀·인쇄는 onExport 로 받은 함수가 나머지 줄까지 다 읽어서 준다.
 */
export function LedgerLines({ pick, chart, account, partner, q, partial, tag, ready, onExport, label, empty, heads, dayBalance, partnerCode, onPick, current, stats = true, keysOnly }: {
  pick: BookPick; chart: Chart; account?: ChartAccount; partner?: string; q: string; /** 기초 잔액이 빠져 있다 */ partial: boolean; /** 잔액 칸에 붙일 말 (기초 잔액 없이 …) */ tag: string; ready: boolean;
  onExport: (x: LedgerExport) => void; label: string; empty: ReactNode;
  /** 차변·대변 칸의 이름 (현금출납장: 입금·출금) */ heads?: { dr: string; cr: string };
  /** 일자별 잔액표시: 같은 날의 마지막 줄에만 잔액 */ dayBalance?: boolean;
  /** 거래처 이름 → 코드 글 */ partnerCode?: (name: string | null | undefined) => string;
  /** 줄을 고르면 (전표 id) */ onPick?: (voucher: string) => void; /** 지금 고른 전표 */ current?: string | null; stats?: boolean;
  /** 계정 없이 볼 때(총괄내용) 이 번호의 계정만 */ keysOnly?: (code: string) => boolean;
}) {
  const [limit, setLimit] = useState(100);
  const keys = useMemo(() => (account ? chart.keysOf(account.code) : keysOnly ? chart.list.filter((a) => keysOnly(a.code)).flatMap((a) => chart.keysOf(a.code)) : undefined), [chart, account, keysOnly]);
  const base: BookQuery = useMemo(() => ({ ...pick.args, ...(keys ? { keys } : {}), ...(partner !== undefined ? { partner } : {}), ...(q ? { q } : {}) }), [pick.args, keys, partner, q]);
  const sig = JSON.stringify(base);
  useEffect(() => setLimit(100), [sig]);
  const { data, isLoading, isFetching, error, refetch } = useBook({ ...base, limit }, ready);
  // 계정 없이(총괄내용) 보면 여러 계정이 섞이므로 잔액은 차변 − 대변 그대로
  const cls = account?.cls ?? "asset", debit = isDebit(cls);
  const lines = useMemo(() => (data ? bookLines(data, cls, { months: !q }) : undefined), [data, cls, q]);
  const lastOfDay = useMemo(() => { const s = new Set<string>(); const rows = data?.rows ?? []; rows.forEach((r, i) => { if (rows[i + 1]?.d !== r.d) s.add(`${r.id}:${r.i}`); }); return s; }, [data]);
  const broken = data && !q ? brokenAt(data) : -1;
  const openText = partial ? `기간 전 (${tag})` : "전기이월";
  const cols: BookCol<BookLineView>[] = useMemo(() => {
    const shows = (l: BookLineView) => !(l.kind === "month" || l.kind === "cum" || (l.kind === "open" && partial && !l.bal) || (l.kind === "line" && dayBalance && !lastOfDay.has(l.id)));
    return [
      { key: "d", head: "일자", width: "4rem", value: (l) => (l.kind === "line" ? md(l.row.d) : ""), card: "sub" },
      ...(account ? [] : [{ key: "ac", head: "Code", width: "3.5rem", value: (l: BookLineView) => (l.kind === "line" ? chart.codeOf(l.row.k) : ""), card: "hide" as const }, { key: "an", head: "계정과목", width: "8rem", value: (l: BookLineView) => (l.kind === "line" ? chart.accountOf(l.row.k).name : ""), card: "sub" as const }]),
      { key: "memo", head: "적요", grow: true, value: (l) => (l.kind === "open" ? (partial && !l.bal ? "[기간 전 잔액은 몰라요: 기초 잔액 없음]" : partial ? `[${openText}]` : "[전 기 이 월]") : l.kind === "line" ? l.row.memo || l.row.source : l.kind === "month" ? `[월 계] ${periodLabel(l.ym)}` : "[누 계]") },
      ...(partner === undefined ? [{ key: "pc", head: "Code", width: "4rem", value: (l: BookLineView) => (l.kind === "line" ? partnerCode?.(l.row.partner) ?? "" : ""), card: "hide" as const }, { key: "p", head: "거래처", width: "8rem", value: (l: BookLineView) => (l.kind === "line" ? l.row.partner ?? "" : ""), card: "sub" as const }] : []),
      { key: "dr", head: heads?.dr ?? "차변", num: true, width: "7.25rem", value: (l) => (l.kind === "open" ? null : l.kind === "line" ? l.row.dr : l.dr), foot: data?.dr ?? null },
      { key: "cr", head: heads?.cr ?? "대변", num: true, width: "7.25rem", value: (l) => (l.kind === "open" ? null : l.kind === "line" ? l.row.cr : l.cr), foot: data?.cr ?? null },
      { key: "bal", head: "잔액", num: true, width: "7.75rem", value: (l) => (shows(l) ? l.bal : null), cell: (l) => (l.kind === "open" && partial && !l.bal ? <span className="text-xs text-amber-700 dark:text-amber-300">모름</span> : shows(l) ? <Money v={l.bal} tone="minus" zero="0" /> : ""), foot: data && !q ? natural(data.open + data.dr - data.cr, cls) : null, card: "main" },
    ];
  }, [chart, data, partial, openText, partner, q, cls, account, heads, dayBalance, lastOfDay, partnerCode]);
  const kind = (l: BookLineView) => (l.kind === "line" ? undefined : ("sub" as const));

  useEffect(() => {
    onExport({
      ready: !!data,
      notes: [!account ? "여러 계정의 줄이 섞여 있어 잔액 = 차변 − 대변" : debit ? "잔액 = 차변 − 대변" : "이 계정은 대변에 쌓여서 잔액 = 대변 − 차변", ...(partial ? ["기초 잔액이 빠져 있어 잔액은 움직인 만큼만이에요."] : []), ...(q ? [`찾는 말 「${q}」에 걸린 줄만 담았어요.`] : [])],
      rows: async () => {
        const all = data && data.rows.length >= data.n ? data : await callRpc<Book>("gl_book", { p: { ...base, limit: 20000 } });
        return { cols: cols.map((c) => (c.key === "dr" ? { ...c, foot: all.dr } : c.key === "cr" ? { ...c, foot: all.cr } : c)), rows: bookLines(all, cls, { months: !q }), kind };
      },
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- cols 는 data 에서 나온다
  }, [data, sig, partial, dayBalance, cols]);

  const end = data ? natural(data.open + data.dr - data.cr, cls) : null, open = data ? natural(data.open, cls) : null;
  const drName = heads?.dr ?? (debit ? "차변 (늘어난 돈)" : "차변 (줄어든 돈)"), crName = heads?.cr ?? (debit ? "대변 (줄어든 돈)" : "대변 (늘어난 돈)");
  return (
    <div className="space-y-3">
      {stats && <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label={openText} v={partial && !open ? null : open} unknown="모름 (기초 잔액 없음)" />
        <Stat label={drName} v={data?.dr ?? 0} />
        <Stat label={crName} v={data?.cr ?? 0} />
        <Stat label={q ? "잔액 (찾는 중에는 안 보여요)" : partial ? `잔액 (${tag})` : "잔액"} v={q ? null : end} unknown="-" strong />
      </div>}
      {broken >= 0 && <Warn>잔액이 {broken + 1}번째 줄에서 앞 줄과 이어지지 않아요. 화면을 새로 고쳐도 같으면 관리자에게 알려 주세요.</Warn>}
      {data && <HiddenNotes hidden={data.hidden} company={pick.company} />}
      <BookTable<BookLineView> compact={account ? "ledger" : undefined} label={label} cols={cols} rows={lines} rowKey={(l) => l.id} kind={kind} loading={isLoading || !ready} fetching={isFetching} error={error as Error | null} onRetry={() => void refetch()}
        empty={empty} canOpen={(l) => l.kind === "line"} onOpen={(l) => { if (l.kind === "line") onPick?.(l.row.id); }} onCursor={(l) => { if (l?.kind === "line") onPick?.(l.row.id); }}
        current={current ? lines?.find((l) => l.kind === "line" && l.row.id === current)?.id ?? null : null}
        total={data && lines ? data.n + (lines.length - data.rows.length) : undefined} onMore={() => setLimit((n) => n + 100)} />
    </div>
  );
}
