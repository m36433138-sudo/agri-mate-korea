import { useMemo, useState } from "react";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Download, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { kstDate } from "@/hooks/useMyAttendance";
import { functionErrorMessage } from "@/lib/functionError";
import { DOW, dotDate, toMin, type FpFix } from "@/lib/fingerprintAttendance";
import {
  compareMode, compareSheetToFp, deltaText, parseSheetTab,
  type CompareKind, type CompareRow, type SheetTab, type Side,
} from "@/lib/sheetTimes";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- fingerprint_fixes는 생성된 타입에 없다
const db = supabase as any;
export type ComparePerson = { name: string; branches: string[]; days: Map<string, string[]> };
type TabResult = { tab: SheetTab } | { missing: true };

const KINDS: { kind: Exclude<CompareKind, "same">; label: string; hint: string; tone: string }[] = [
  { kind: "diff", label: "시각이 달라요", hint: "출근이나 퇴근이 기준보다 더 차이 나요", tone: "bg-amber-500/15 text-amber-800 dark:text-amber-200" },
  { kind: "oneStamp", label: "도장 하나", hint: "시트엔 출근·퇴근이 다 있는데 도장은 한쪽만 찍혔어요", tone: "bg-violet-500/15 text-violet-800 dark:text-violet-200" },
  { kind: "noStamp", label: "도장 없음", hint: "시트엔 적었는데 그날 도장이 없어요", tone: "bg-rose-500/15 text-rose-800 dark:text-rose-200" },
  { kind: "noSheet", label: "시트에 없음", hint: "도장은 찍었는데 시트에 안 적었거나 한쪽만 적었어요", tone: "bg-sky-500/15 text-sky-800 dark:text-sky-200" },
];
const KIND_META = new Map(KINDS.map((k) => [k.kind, k]));
const TOLS = [5, 10, 15, 30];
const TOL_KEY = "hr.sheetCompare.tol";
const KINDS_KEY = "hr.sheetCompare.kinds";
const SIDE = { in: "출근", out: "퇴근" } as const;

const loadTol = () => { try { const v = Number(localStorage.getItem(TOL_KEY)); return TOLS.includes(v) ? v : 10; } catch { return 10; } };
const loadKinds = (): Set<CompareKind> => {
  try {
    const v = JSON.parse(localStorage.getItem(KINDS_KEY) ?? "null");
    if (Array.isArray(v)) return new Set(v.filter((k) => KIND_META.has(k)));
  } catch { /* 처음 */ }
  return new Set<CompareKind>(["diff", "oneStamp", "noStamp"]);
};
const dowOf = (iso: string) => DOW[new Date(`${iso}T00:00:00Z`).getUTCDay()];
const range = (a: string | null, b: string | null) => (a || b ? `${a ?? "?"}~${b ?? "?"}` : "-");
/** 분 → "1시간 5분" · "13분" · "0분" */
const dur = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return h ? `${h}시간${m ? ` ${m}분` : ""}` : `${m}분`; };

/** 사람 탭 하나 읽기 (탭이 없으면 missing) */
async function readTab(name: string, today: string): Promise<TabResult> {
  const { data, error } = await supabase.functions.invoke("google-sheets", { body: { tab: name } });
  const msg = error ? await functionErrorMessage(error, "시트를 읽지 못했어요") : typeof data?.error === "string" ? data.error : null;
  if (msg) {
    if (/탭이 없/.test(msg)) return { missing: true };
    throw new Error(msg);
  }
  return { tab: parseSheetTab((data?.values ?? []) as unknown[][], today) };
}

/** 하루 줄: 시트 ↔ 지문, 차이와 초과 변화 */
function DayRow({ r, tol, onAccept, accepting }: { r: CompareRow; tol: number; onAccept?: () => void; accepting: boolean }) {
  const meta = KIND_META.get(r.kind as Exclude<CompareKind, "same">);
  const big = (d: number | null) => d != null && Math.abs(d) > tol;
  const otChanged = r.sheetOt != null && r.fpOt != null && r.sheetOt !== r.fpOt;
  const missingText = (sides: Side[], who: string) => sides.length ? `${sides.map((s) => SIDE[s]).join("·")} ${who}` : null;
  return (
    <li className="px-3 py-2 sm:px-4 space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold tabular-nums">{r.date.slice(5).replace("-", ".")} ({dowOf(r.date)})</span>
        {meta && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", meta.tone)}>{meta.label}</span>}
        {r.settled && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">정산 끝남</span>}
        {r.fp.fixed && <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-700 dark:text-sky-300">지문 쪽 고친 시각</span>}
        {r.dupRows.length > 1 && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">시트에 같은 날 {r.dupRows.length}줄 ({r.dupRows.join("·")}행, 아래 줄로 비교)</span>}
        {r.sheet?.note && <span className="text-[11px] text-muted-foreground">메모: {r.sheet.note}</span>}
        {onAccept && (
          <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-xs" disabled={accepting} onClick={onAccept}
            title="이 날 출근·퇴근을 시트 시각으로 고쳐 두면 「연장 계산」도 그 시각으로 계산해요">
            {accepting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}시트대로 인정
          </Button>
        )}
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm tabular-nums">
        <span className="text-xs text-muted-foreground self-center">시트{r.sheet ? ` ${r.sheet.row}행` : ""}</span>
        <span>{r.sheet ? range(r.sheet.inAt, r.sheet.outAt) : <span className="text-muted-foreground">안 적음</span>}</span>
        <span className="text-xs text-muted-foreground self-center">지문</span>
        <span>
          {r.fp.inAt || r.fp.outAt ? range(r.fp.inAt, r.fp.outAt) : <span className="text-muted-foreground">도장 없음</span>}
          {r.fp.stamps.length > 2 && <span className="ml-1.5 text-xs text-muted-foreground">(도장 {r.fp.stamps.join(" · ")})</span>}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
        {r.dIn != null && r.dIn !== 0 && <span className={cn(big(r.dIn) ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>출근 {deltaText(r.dIn)}</span>}
        {r.dOut != null && r.dOut !== 0 && <span className={cn(big(r.dOut) ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>퇴근 {deltaText(r.dOut)}</span>}
        {r.kind === "oneStamp" && <span className="text-violet-700 dark:text-violet-300">{missingText(r.missing.fp, "도장 없음 — 시트 시각 확인 안 됨")}</span>}
        {r.kind !== "noSheet" || r.sheet ? null : <span className="text-sky-700 dark:text-sky-300">시트에 이 날 줄이 없어요</span>}
        {r.sheet && missingText(r.missing.sheet, "시트에 안 적음") && <span className="text-sky-700 dark:text-sky-300">{missingText(r.missing.sheet, "시트에 안 적음")}</span>}
        {otChanged && (
          <span className="font-semibold text-primary">초과 {dur(r.sheetOt!)} → 지문대로면 {dur(r.fpOt!)} ({deltaText(r.fpOt! - r.sheetOt!)})</span>
        )}
        {r.kind === "diff" && !otChanged && r.sheetOt != null && <span className="text-muted-foreground">초과는 그대로 ({dur(r.sheetOt)})</span>}
      </div>
    </li>
  );
}

/**
 * 인사관리 「지문 근태」 → 「시트와 다른 날」: 「기계 입, 출고 현황」 사람별 탭에 직접 적은 출근·퇴근과
 * 지문 도장을 날마다 맞대 보고 다른 날만 보여 준다 (지문 기록이 올라온 날만).
 */
export function SheetCompare({ people, from, to, fixesByName, readOnly }: {
  people: ComparePerson[]; from: string; to: string; fixesByName: Map<string, Map<string, FpFix>>;
  /** 직원이 자기 것을 볼 때: 「시트대로 인정」과 엑셀 없이 보기만 */ readOnly?: boolean;
}) {
  const qc = useQueryClient();
  const today = kstDate();
  const [tol, setTolState] = useState(loadTol);
  const [kinds, setKindsState] = useState<Set<CompareKind>>(loadKinds);
  const setTol = (v: number) => { setTolState(v); try { localStorage.setItem(TOL_KEY, String(v)); } catch { /* 화면은 된다 */ } };
  const toggleKind = (k: CompareKind) => setKindsState((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k); else n.add(k);
    try { localStorage.setItem(KINDS_KEY, JSON.stringify([...n])); } catch { /* 화면은 된다 */ }
    return n;
  });

  const tabs = useQueries({
    queries: people.map((p) => ({
      queryKey: ["sheet-times", p.name],
      queryFn: () => readTab(p.name, today),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });

  const list = useMemo(() => people.map((p, i) => {
    const q = tabs[i];
    const res = q?.data;
    const tab = res && "tab" in res ? res.tab : null;
    const dates = [...p.days.keys()].sort();
    const covered = dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null;
    const rows = compareSheetToFp({ sheet: tab, stamps: p.days, fixes: fixesByName.get(p.name), from, to, covered, tolerance: tol });
    const { mode, sheetDays, stampDays } = compareMode(rows);
    const counts = new Map<CompareKind, number>();
    for (const r of rows) counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1);
    const otDelta = rows.filter((r) => r.kind === "diff" && r.sheetOt != null && r.fpOt != null).reduce((s, r) => s + (r.fpOt! - r.sheetOt!), 0);
    const lastSheet = tab?.days.map((d) => d.date).filter((d) => d >= from && d <= to).sort().pop() ?? null;
    return {
      ...p, rows, mode, sheetDays, stampDays, counts, otDelta, covered, lastSheet,
      loading: !!q?.isLoading, error: q?.error ? (q.error as Error).message : null, missingTab: !!res && "missing" in res,
    };
  }), [people, tabs, fixesByName, from, to, tol]);

  const totals = new Map<CompareKind, number>();
  for (const p of list) if (p.mode === "both") for (const [k, n] of p.counts) totals.set(k, (totals.get(k) ?? 0) + n);

  const accept = useMutation({
    mutationFn: async ({ name, r }: { name: string; r: CompareRow }) => {
      if (!r.sheet?.inAt || !r.sheet.outAt) throw new Error("시트에 출근·퇴근이 다 있어야 해요");
      if (toMin(r.sheet.outAt) <= toMin(r.sheet.inAt)) throw new Error("자정을 넘긴 날은 「연장 계산」에서 직접 고쳐 주세요");
      const { error } = await db.from("fingerprint_fixes").upsert(
        { employee_name: name, work_date: r.date, in_at: r.sheet.inAt, out_at: r.sheet.outAt, note: "시트대로 인정" },
        { onConflict: "employee_name,work_date" },
      );
      if (error) throw new Error(error.message);
    },
    onSuccess: (_d, { name, r }) => {
      toast.success(`${name} ${dotDate(r.date)} 시트 시각으로 고쳤어요`, { description: "「연장 계산」도 이 시각으로 계산해요" });
      qc.invalidateQueries({ queryKey: ["fingerprint-fixes"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const out = list.filter((p) => p.mode === "both").flatMap((p) => p.rows.filter((r) => r.kind !== "same" && kinds.has(r.kind)).map((r) => ({
      이름: p.name, 날짜: r.date, 요일: dowOf(r.date), 구분: KIND_META.get(r.kind as Exclude<CompareKind, "same">)?.label ?? "",
      "시트 출근": r.sheet?.inAt ?? "", "시트 퇴근": r.sheet?.outAt ?? "", "지문 도장": r.fp.stamps.join(" "),
      "지문 출근": r.fp.inAt ?? "", "지문 퇴근": r.fp.outAt ?? "",
      "출근 차이(분)": r.dIn ?? "", "퇴근 차이(분)": r.dOut ?? "",
      "시트 초과(분)": r.sheetOt ?? "", "지문 초과(분)": r.fpOt ?? "",
      정산: r.settled ? "끝남" : "", "시트 줄": r.sheet?.row ?? "", 메모: r.sheet?.note ?? "",
    })));
    if (!out.length) { toast.message("내보낼 다른 날이 없어요"); return; }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(out), "시트와 다른 날");
    XLSX.writeFile(wb, `시트_지문_비교_${from}_${to}.xlsx`);
  };

  const anyLoading = list.some((p) => p.loading);
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border bg-card p-3 sm:p-4 space-y-2.5">
        <p className="text-sm">
          「기계 입, 출고 현황」 시트의 <b>{readOnly ? "내 이름 탭" : "사람별 탭"}</b>에 적은 출근·퇴근과 <b>지문 도장</b>을 날마다 맞대 봐요.
          지문 기록을 올린 날만 비교하고, 같은 날은 숨겨요.
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground mr-1">차이 기준</span>
          {TOLS.map((t) => (
            <Button key={t} size="sm" variant={tol === t ? "default" : "outline"} className="h-8 px-3" onClick={() => setTol(t)}>{t}분 넘게</Button>
          ))}
          <div className="ml-auto flex gap-1.5">
            <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={anyLoading} onClick={() => qc.invalidateQueries({ queryKey: ["sheet-times"] })}>
              <RefreshCw className={cn("h-4 w-4", anyLoading && "animate-spin")} />시트 다시 읽기
            </Button>
            {!readOnly && <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={exportExcel}><Download className="h-4 w-4" />엑셀</Button>}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {KINDS.map((k) => (
            <button key={k.kind} type="button" aria-pressed={kinds.has(k.kind)} title={k.hint} onClick={() => toggleKind(k.kind)}
              className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                kinds.has(k.kind) ? cn(k.tone, "border-transparent") : "text-muted-foreground hover:bg-muted")}>
              {kinds.has(k.kind) && <Check className="mr-1 inline h-3 w-3" />}{k.label} <span className="tabular-nums">{totals.get(k.kind) ?? 0}</span>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          초과는 시트 규칙(평일 08:30 전 + 18:00 뒤, 주말·공휴일은 전부)으로 양쪽을 똑같이 계산해서, 차이가 초과에 영향을 주는지 보여 줘요.
          {" "}{readOnly ? "시트에 잘못 적은 날은 시트에서 고치고, 도장이 빠진 날은 관리자에게 실제 시각을 알려 주세요." : "「시트대로 인정」을 누르면 그날 지문 쪽을 시트 시각으로 고쳐 「연장 계산」에 반영해요."}
        </p>
      </div>

      {!people.length && (
        <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">이 달 지문 기록이 없어요. 먼저 「지문 기록 올리기」로 올려 주세요.</p>
      )}
      {list.map((p) => {
        const shown = p.rows.filter((r) => r.kind !== "same" && kinds.has(r.kind));
        const status = p.loading ? <span className="flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" />시트 읽는 중…</span>
          : p.error ? <span className="text-rose-700 dark:text-rose-300">시트를 못 읽었어요: {p.error}</span>
          : p.missingTab ? (readOnly ? "시트에 내 이름과 같은 탭이 없어요. 탭 이름이 다르면 관리자에게 말해 주세요 (연장 시간은 지문으로만 계산해요)" : "시트에 이 사람 탭이 없어요 — 지문으로만 계산해요")
          : p.mode === "sheetOnly" ? `도장을 거의 안 찍어요 (도장 ${p.stampDays}일 · 시트 ${p.sheetDays}일) — 시트 시각만 있어서 맞대 볼 게 없어요`
          : p.mode === "stampOnly" ? `이 기간 시트에 거의 안 적었어요 (시트 ${p.sheetDays}일 · 도장 ${p.stampDays}일) — 지문으로 계산해요`
          : p.mode === "none" ? "이 기간 시트·도장 둘 다 없어요"
          : null;
        return (
          <div key={p.name} className="rounded-2xl border bg-card">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:px-4">
              <span className="font-bold">{p.name}</span>
              <span className="text-xs text-muted-foreground">{p.branches.join("·")}</span>
              {p.covered && <span className="text-xs text-muted-foreground tabular-nums">지문 {p.covered.from.slice(5).replace("-", ".")}~{p.covered.to.slice(5).replace("-", ".")}</span>}
              {p.mode === "both" && p.lastSheet && p.covered && p.lastSheet < p.covered.to && (
                <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-700 dark:text-sky-300">시트는 {p.lastSheet.slice(5).replace("-", ".")}까지 적혀 있어요</span>
              )}
              {p.mode === "both" && (
                <span className="ml-auto flex flex-wrap gap-1.5 text-xs">
                  {KINDS.filter((k) => p.counts.get(k.kind)).map((k) => (
                    <span key={k.kind} className={cn("rounded-full px-2 py-0.5", k.tone)}>{k.label} {p.counts.get(k.kind)}</span>
                  ))}
                  {p.otDelta !== 0 && <span className="rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">지문대로면 초과 {deltaText(p.otDelta)}</span>}
                </span>
              )}
            </div>
            {status ? <p className="border-t px-3 py-2.5 text-sm text-muted-foreground sm:px-4">{status}</p>
              : !shown.length ? <p className="border-t px-3 py-2.5 text-sm text-muted-foreground sm:px-4">고른 구분에 다른 날이 없어요 {p.counts.get("same") ? `(같은 날 ${p.counts.get("same")}일)` : ""}</p>
              : (
                <ul className="divide-y border-t">
                  {shown.map((r) => (
                    <DayRow key={r.date} r={r} tol={tol}
                      accepting={accept.isPending && accept.variables?.name === p.name && accept.variables?.r.date === r.date}
                      onAccept={!readOnly && r.sheet?.inAt && r.sheet.outAt && !r.fp.fixed && r.kind !== "noSheet" && toMin(r.sheet.outAt) > toMin(r.sheet.inAt)
                        ? () => accept.mutate({ name: p.name, r }) : undefined} />
                  ))}
                </ul>
              )}
          </div>
        );
      })}
    </div>
  );
}
