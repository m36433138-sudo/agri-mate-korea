import { useMemo } from "react";
import type { AccLine } from "@/lib/bookViews";
import { BookTable, type BookCol } from "../frame";

/**
 * 왼쪽 계정 목록 (총계정원장·계정별원장): Code · 계정과목. 고른 계정은 옅은 파랑. 기간에 움직였거나 잔액이 있는 계정만 온다.
 */
export function AccountList({ lines, value, onPick, loading, fetching, error, onRetry, empty }: { lines: AccLine[] | undefined; value: string; onPick: (code: string) => void; loading?: boolean; fetching?: boolean; error?: Error | null; onRetry?: () => void; empty: string }) {
  const cols: BookCol<AccLine>[] = useMemo(() => [
    { key: "code", head: "Code", width: "3.75rem", value: (a) => a.code || "없음", card: "sub" },
    { key: "name", head: "계정과목", grow: true, value: (a) => a.name },
  ], []);
  return <BookTable<AccLine> label="계정 목록" cols={cols} rows={lines} rowKey={(a) => a.code || a.keys[0]} current={value || null} loading={loading} fetching={fetching} error={error} onRetry={onRetry} canOpen={(a) => !!a.code} onOpen={(a) => onPick(a.code)} empty={empty} />;
}
