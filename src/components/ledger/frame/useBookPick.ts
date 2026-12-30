import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useGlStatus } from "@/components/books/booksData";
import { todayKst } from "@/lib/kstDate";
import { fixRange, periodKind, periodRange, periodText, readPickParams, shiftPeriod, tabParams, writePickParams, type KeptPick, type PeriodKind, type PickState } from "./bookPick";

/** 지난번에 보던 조건 (이 기기, 창을 닫을 때까지). gl.pick 은 세무·마감의 전표·월 손익 화면과 같이 쓴다 */
const PICK = "gl.pick", PERIOD = "gl.period";
const read = (k: string): Record<string, string> => { try { return JSON.parse(sessionStorage.getItem(k) ?? "{}") ?? {}; } catch { return {}; } };
const keep = (k: string, v: unknown) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장이 막혀도 그대로 */ } };
export const keptPick = (): KeptPick => { const a = read(PICK), b = read(PERIOD); return { company: a.company, branch: a.branch, kind: b.kind as PeriodKind | undefined, from: b.from, to: b.to }; };

export type BookArgs = { from: string; to: string; company?: string; branch?: string };
export type BookPick = PickState & {
  /** 이번 달·지난달·분기·올해 가운데 어느 것과 같은지. 아니면 custom */
  period: PeriodKind;
  today: string;
  /** 「2026년 12월」처럼 읽는 기간 */
  periodText: string;
  /** 사업자 목록 (gl_status). 읽기 전에는 빈 목록 */
  companies: { id: string; name: string }[];
  /** 고른 사업자 이름. 안 골랐으면 「모든 사업자」 */
  companyName: string;
  /** 장부가 시작한 날 (ledger_switch_date). 읽기 전에는 null */
  startOn: string | null;
  /** 마감한 마지막 날. 없으면 null */
  closedThrough: string | null;
  /** RPC 의 p 에 그대로 펼쳐 넣는다: { ...pick.args, by: "account" }. 안 고른 사업자·지점은 열쇠를 뺀다 */
  args: BookArgs;
  set: (patch: Partial<PickState>) => void;
  setPeriod: (kind: Exclude<PeriodKind, "custom">) => void;
  /** 앞 기간(-1)·다음 기간(1) */
  shift: (n: number) => void;
  /** 조건을 지닌 채 다른 탭으로 가는 주소: pick.link("account", { acc: "108" }) */
  link: (tab: string, extra?: Record<string, string | null | undefined>) => string;
};

/**
 * 모든 회계 화면이 같이 쓰는 조회 조건. 주소(?co=&br=&from=&to=)에 적혀 있어 새로 고치거나 주소를 건네도 같고,
 * 탭을 바꿔도 남는다(BooksPage 가 tabParams 로 지킨다). 주소에 없으면 지난번에 보던 조건을 쓴다.
 * @param first 처음 열었을 때의 기간 (손익계산서·재무상태표는 "year")
 */
export function useBookPick(first: Exclude<PeriodKind, "custom"> = "month"): BookPick {
  const [params, setParams] = useSearchParams();
  const today = todayKst();
  const { data: status } = useGlStatus();
  const key = params.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- params 는 key 가 같으면 같은 값
  const state = useMemo(() => readPickParams(params, keptPick(), today, first), [key, today, first]);
  const set = useCallback((patch: Partial<PickState>) => setParams((p) => {
    const now = readPickParams(p, keptPick(), today, first), [from, to] = fixRange(patch.from ?? now.from, patch.to ?? now.to), next = { ...now, ...patch, from, to };
    keep(PICK, { company: next.company, branch: next.branch });
    const kind = periodKind(from, to, today);
    keep(PERIOD, kind === "custom" ? { kind, from, to } : { kind });
    return writePickParams(p, next, today);
  }, { replace: true }), [setParams, today, first]);
  return useMemo(() => {
    const companies = status?.companies ?? [], { company, branch, from, to } = state;
    return {
      ...state, today, period: periodKind(from, to, today), periodText: periodText(from, to), companies,
      companyName: !company ? "모든 사업자" : company === "none" ? "사업자 모르는 것" : companies.find((c) => c.id === company)?.name ?? "사업자",
      startOn: status?.start_on ?? null, closedThrough: status?.closed_through ?? null,
      args: { from, to, ...(company ? { company } : {}), ...(branch ? { branch } : {}) },
      set, setPeriod: (kind) => { const [f, t] = periodRange(kind, today); set({ from: f, to: t }); },
      shift: (n) => { const [f, t] = shiftPeriod(from, to, n); set({ from: f, to: t }); },
      link: (tab, extra) => `/books?${tabParams(writePickParams(new URLSearchParams(), state, today), tab, "entry", extra)}`,
    };
  }, [state, status, today, set]);
}
