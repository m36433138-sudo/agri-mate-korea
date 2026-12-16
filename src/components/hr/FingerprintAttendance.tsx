import { Fragment, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, Fingerprint, Loader2, Pencil, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/page/PageParts";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import { kstDate } from "@/hooks/useMyAttendance";
import { useHrEmployees } from "@/lib/hrApi";
import { SheetCompare } from "@/components/hr/SheetCompare";
import {
  DEFAULT_FP_RULES, DOW, computeWeeks, dotDate, hasAnyStamp, hoursText, monthPeriod, parseFingerprintSheet,
  type FpDay, type FpFix, type FpRules, type FpSheet, type FpWeek,
} from "@/lib/fingerprintAttendance";

const db = supabase as any;
const BRANCHES = ["장흥", "강진"] as const;
type Row = { employee_name: string; branch: string; work_date: string; stamps: string[] };
type FixRow = FpFix & { employee_name: string; work_date: string };
type Pending = { file: string; sheet: FpSheet; branch: string };

const shiftMonth = (ym: string, n: number) => { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const dowOf = (iso: string) => DOW[new Date(`${iso}T00:00:00Z`).getUTCDay()];
/** 도장이 하나뿐이라 한쪽을 기본 시각으로 채운 날 (고치기 전) */
const needsCheck = (d: FpDay) => !d.fixed && !d.later && d.stamps.length > 0 && d.defaulted.length > 0;

// 규칙이 바뀌어(08:30 전 출근도 침) 예전에 저장한 스위치는 버리고 새로 시작한다
const RULES_KEY = "hr.fingerprint.rules.v2";
function loadRules(): FpRules {
  try { return { ...DEFAULT_FP_RULES, ...JSON.parse(localStorage.getItem(RULES_KEY) ?? "{}") }; } catch { return DEFAULT_FP_RULES; }
}

/** 하루 줄: 찍힌 도장과 인정한 시간 (도장 두 개가 그대로 인정이면 한 번만 쓴다) */
function DayStamps({ d }: { d: FpDay }) {
  const muted = "text-muted-foreground";
  if (d.later) return <span className={muted}>아직 안 올림</span>;
  const range = d.inAt && d.outAt ? (
    <span>
      <span className={cn(d.defaulted.includes("in") && "text-amber-700 dark:text-amber-300")}>{d.inAt}</span>~<span className={cn(d.defaulted.includes("out") && "text-amber-700 dark:text-amber-300")}>{d.outAt}</span>
    </span>
  ) : null;
  const plain = !d.fixed && d.stamps.length === 2 && !d.defaulted.length && d.inAt === d.stamps[0] && d.outAt === d.stamps[1];
  const label = d.noData && !d.fixed ? "자료 없음" : d.stamps.length ? d.stamps.join(" · ") : "도장 없음";
  const note = d.note && d.note !== label ? d.note : null;
  return (
    <span className={muted}>
      {plain ? <span className="text-foreground">{range}</span> : (
        <>
          {label}
          {range ? <> → {d.fixed ? "고침" : "인정"} {range}</> : d.kind !== "work" ? " · 쉼" : null}
        </>
      )}
      {note && <span className={cn("ml-1", d.fixed && "text-sky-700 dark:text-sky-300")}>({note})</span>}
      {needsCheck(d) && <span className="ml-1 rounded bg-amber-500/15 px-1 text-[11px] text-amber-700 dark:text-amber-300">확인</span>}
    </span>
  );
}

type FixTarget = { name: string; d: FpDay };
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 하루 출근·퇴근 직접 고치기 (도장이 하나뿐이거나 빠진 날) — 지문 기록을 다시 올려도 남는다 */
function FixDayDialog({ target, onClose }: { target: FixTarget | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [inAt, setInAt] = useState("");
  const [outAt, setOutAt] = useState("");
  const [note, setNote] = useState("");
  const [lastKey, setLastKey] = useState("");
  const key = target ? `${target.name}|${target.d.date}` : "";
  if (key !== lastKey) {
    // 열 때마다 그날 값으로 채운다
    setLastKey(key);
    if (target) {
      const d = target.d;
      setInAt(d.fixed?.in_at ?? d.inAt ?? DEFAULT_FP_RULES.start);
      setOutAt(d.fixed?.out_at ?? d.outAt ?? DEFAULT_FP_RULES.end);
      setNote(d.fixed?.note ?? "");
    }
  }
  const problem = !HHMM.test(inAt) || !HHMM.test(outAt) ? "출근·퇴근 시각을 적어 주세요" : outAt <= inAt ? "퇴근이 출근보다 늦어야 해요" : null;
  const done = () => { qc.invalidateQueries({ queryKey: ["fingerprint-fixes"] }); onClose(); };
  const save = useMutation({
    mutationFn: async () => {
      if (!target || problem) throw new Error(problem ?? "날짜를 골라 주세요");
      const { error } = await db.from("fingerprint_fixes").upsert(
        { employee_name: target.name, work_date: target.d.date, in_at: inAt, out_at: outAt, note: note.trim() || null },
        { onConflict: "employee_name,work_date" },
      );
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("고친 시각으로 다시 계산했어요"); done(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const clear = useMutation({
    mutationFn: async () => {
      if (!target) return;
      const { error } = await db.from("fingerprint_fixes").delete().eq("employee_name", target.name).eq("work_date", target.d.date);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("도장 기록대로 되돌렸어요"); done(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const d = target?.d;
  return (
    <Dialog open={!!target} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>출근·퇴근 고치기</DialogTitle>
          <DialogDescription>
            {target?.name} · {d ? `${dotDate(d.date)} (${dowOf(d.date)})` : ""}
          </DialogDescription>
        </DialogHeader>
        {d && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              찍힌 도장: <span className="text-foreground tabular-nums">{d.stamps.length ? d.stamps.join(" · ") : d.noData && !d.fixed ? "자료 없음" : "없음"}</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-sm">출근<Input type="time" value={inAt} onChange={(e) => setInAt(e.target.value)} /></label>
              <label className="space-y-1 text-sm">퇴근<Input type="time" value={outAt} onChange={(e) => setOutAt(e.target.value)} /></label>
            </div>
            <label className="block space-y-1 text-sm">메모 (선택)
              <Input value={note} maxLength={200} placeholder="예: 퇴근 도장 깜빡함, 출장 뒤 바로 퇴근" onChange={(e) => setNote(e.target.value)} />
            </label>
            {problem && <p className="text-xs text-amber-700 dark:text-amber-300">{problem}</p>}
            <p className="text-xs text-muted-foreground">고친 시각은 지문 기록을 다시 올려도 그대로 남아요.</p>
          </div>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          {d?.fixed ? (
            <Button variant="outline" onClick={() => clear.mutate()} disabled={clear.isPending}>도장대로 되돌리기</Button>
          ) : <span />}
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={onClose}>취소</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || !!problem}>
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}저장
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 인사관리 「지문 근태」: 지문 출퇴근기 엑셀을 올려 두고, 달마다 주 40시간 넘긴 연장 시간을 본다 */
export default function FingerprintAttendance() {
  const qc = useQueryClient();
  const { data: emps = [] } = useHrEmployees(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[] | null>(null);
  const [reading, setReading] = useState(false);
  const [month, setMonth] = useState(() => kstDate().slice(0, 7));
  const [branch, setBranch] = useState<"all" | (typeof BRANCHES)[number]>("all");
  const [rules, setRules] = useState<FpRules>(loadRules);
  const [open, setOpen] = useState<string | null>(null);
  const [fixing, setFixing] = useState<FixTarget | null>(null);
  // 연장 계산 / 시트(직접 적은 시각)와 다른 날
  const [view, setView] = useState<"calc" | "sheet">("calc");
  const setRule = (patch: Partial<FpRules>) => setRules((r) => { const n = { ...r, ...patch }; try { localStorage.setItem(RULES_KEY, JSON.stringify(n)); } catch { /* 저장 못 해도 화면은 된다 */ } return n; });

  const range = useMemo(() => monthPeriod(month), [month]);
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["fingerprint-days", range.from, range.to],
    queryFn: () => fetchAllRows<Row>((a, b) => db.from("fingerprint_days").select("employee_name, branch, work_date, stamps")
      .gte("work_date", range.from).lte("work_date", range.to).order("work_date").order("id").range(a, b)),
  });
  const { data: fixRows = [] } = useQuery({
    queryKey: ["fingerprint-fixes", range.from, range.to],
    queryFn: () => fetchAllRows<FixRow>((a, b) => db.from("fingerprint_fixes").select("employee_name, work_date, in_at, out_at, note")
      .gte("work_date", range.from).lte("work_date", range.to).order("work_date").order("id").range(a, b)),
  });
  const fixesByName = useMemo(() => {
    const m = new Map<string, Map<string, FpFix>>();
    for (const f of fixRows) {
      const p = m.get(f.employee_name) ?? new Map<string, FpFix>();
      p.set(f.work_date, { in_at: f.in_at, out_at: f.out_at, note: f.note });
      m.set(f.employee_name, p);
    }
    return m;
  }, [fixRows]);
  const { data: latest } = useQuery({
    queryKey: ["fingerprint-days", "latest"],
    queryFn: async () => {
      const { data } = await db.from("fingerprint_days").select("work_date").order("work_date", { ascending: false }).limit(1);
      return (data?.[0]?.work_date as string | undefined) ?? null;
    },
  });

  const people = useMemo(() => {
    const map = new Map<string, { branches: Set<string>; days: Map<string, string[]> }>();
    for (const r of rows) {
      if (branch !== "all" && r.branch !== branch) continue;
      const p = map.get(r.employee_name) ?? { branches: new Set<string>(), days: new Map<string, string[]>() };
      p.branches.add(r.branch);
      p.days.set(r.work_date, [...new Set([...(p.days.get(r.work_date) ?? []), ...(r.stamps ?? [])])].sort());
      map.set(r.employee_name, p);
    }
    const list = [...map.entries()].map(([name, p]) => {
      // 마지막으로 올린 날 뒤는 아직 모르는 날 — 8시간으로 채우지 않는다
      const until = [...p.days.keys()].sort().pop();
      const weeks = computeWeeks(p.days, range.from, range.to, rules, undefined, until, fixesByName.get(name));
      const allDays = weeks.flatMap((w) => w.days);
      return {
        name, branches: [...p.branches].sort(), days: p.days, stamped: hasAnyStamp(p.days), weeks,
        total: weeks.reduce((s, w) => s + w.total, 0), overtime: weeks.reduce((s, w) => s + w.overtime, 0), evening: weeks.reduce((s, w) => s + w.evening, 0),
        checks: allDays.filter(needsCheck).length, fixed: allDays.filter((d) => d.fixed).length,
      };
    });
    return list.sort((a, b) => a.branches.join().localeCompare(b.branches.join()) || a.name.localeCompare(b.name));
  }, [rows, branch, range, rules, fixesByName]);
  const shown = people.filter((p) => p.stamped);
  const quiet = people.filter((p) => !p.stamped);

  const readFiles = async (files: FileList) => {
    setReading(true);
    try {
      const XLSX = await import("xlsx");
      const out: Pending[] = [];
      for (const f of Array.from(files)) {
        const wb = XLSX.read(await f.arrayBuffer());
        const name = wb.SheetNames.find((s) => s.replace(/\s/g, "") === "근태기록");
        if (!name) throw new Error(`「${f.name}」에 「근태기록」 시트가 없어요`);
        const sheet = parseFingerprintSheet(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: "" }) as unknown[][]);
        // 지점: 도장 찍은 사람들의 인사카드 지점으로 짐작 (직원이 고칠 수 있다)
        const votes = new Map<string, number>();
        for (const p of sheet.people) {
          if (!hasAnyStamp(p.days)) continue;
          const b = emps.find((e) => e.name === p.name)?.branch;
          if (b) votes.set(b, (votes.get(b) ?? 0) + 1);
        }
        const guess = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
        out.push({ file: f.name, sheet, branch: BRANCHES.includes(guess as never) ? guess : "" });
      }
      setPending(out);
    } catch (e) {
      toast.error(`지문 기록을 읽지 못했어요: ${(e as Error).message}`);
    } finally {
      setReading(false);
    }
  };

  const save = useMutation({
    mutationFn: async (list: Pending[]) => {
      if (list.some((p) => !p.branch)) throw new Error("파일마다 지점(장흥·강진)을 골라 주세요");
      const all: (Row & { source_file: string })[] = [];
      for (const p of list) for (const person of p.sheet.people) for (const [d, st] of person.days)
        all.push({ employee_name: person.name, branch: p.branch, work_date: d, stamps: st, source_file: p.file });
      for (let i = 0; i < all.length; i += 500) {
        const { error } = await db.from("fingerprint_days").upsert(all.slice(i, i + 500), { onConflict: "employee_name,branch,work_date" });
        if (error) throw new Error(error.message);
      }
      return { count: all.length, to: list.map((p) => p.sheet.to).sort().pop()! };
    },
    onSuccess: ({ count, to }) => {
      toast.success(`지문 기록 ${count.toLocaleString()}일치를 저장했어요`);
      setPending(null);
      setMonth(to.slice(0, 7));
      qc.invalidateQueries({ queryKey: ["fingerprint-days"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const weekLabel = (w: FpWeek) => `${w.monday.slice(5)}~${w.sunday.slice(5)}`;
    const weeks = shown[0]?.weeks ?? [];
    // 초과근무 현황 시트처럼 이름 · 기간 시작 · 기간 끝 · 시간을 앞에 둔다
    const sum = shown.map((p) => {
      const o: Record<string, string | number> = { 이름: p.name, 지점: p.branches.join("·"), 시작: dotDate(range.from), 끝: dotDate(range.to), "연장(시간)": +(p.overtime / 60).toFixed(2) };
      p.weeks.forEach((w) => { o[`${weekLabel(w)} 근무`] = +(w.total / 60).toFixed(2); o[`${weekLabel(w)} 연장`] = +(w.overtime / 60).toFixed(2); });
      o["저녁 18시 뒤(시간)"] = +(p.evening / 60).toFixed(2);
      o["고친 날"] = p.fixed;
      o["확인 필요"] = p.checks;
      return o;
    });
    const daily = shown.flatMap((p) => p.weeks.flatMap((w) => w.days.map((d) => ({
      이름: p.name, 날짜: d.date, 요일: dowOf(d.date), 도장: d.stamps.join(" "),
      "인정 출근": d.inAt ?? "", "인정 퇴근": d.outAt ?? "", "인정(시간)": +(d.total / 60).toFixed(2), "저녁(시간)": +(d.evening / 60).toFixed(2),
      메모: [d.noData && !d.fixed ? "자료 없음" : d.note, d.defaulted.length ? `기본 ${d.defaulted.map((x) => (x === "in" ? "출근" : "퇴근")).join("·")}` : "", needsCheck(d) ? "확인 필요" : ""].filter(Boolean).join(" · "),
    }))));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sum), "연장 요약");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(daily), "일별");
    XLSX.writeFile(wb, `지문근태_${month}${branch !== "all" ? `_${branch}` : ""}.xlsx`);
    if (!weeks.length) toast.message("이 달 자료가 없어요");
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Fingerprint className="h-5 w-5 text-primary" />
          <h3 className="font-bold">지문 근태</h3>
          <span className="text-xs text-muted-foreground">장흥·강진 지문 출퇴근기 엑셀 기준</span>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" className="gap-1.5" onClick={exportExcel} disabled={!shown.length}><Download className="h-4 w-4" />엑셀</Button>
            <Button size="sm" className="gap-1.5" onClick={() => fileRef.current?.click()} disabled={reading}>
              {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}지문 기록 올리기
            </Button>
          </div>
          <input ref={fileRef} type="file" accept=".xls,.xlsx" multiple className="hidden" onChange={(e) => { if (e.target.files?.length) void readFiles(e.target.files); e.target.value = ""; }} />
        </div>
        <ul className="text-xs text-muted-foreground space-y-0.5 list-disc pl-4">
          <li>하루에 여러 번 찍어도 <b className="text-foreground">첫 도장 = 출근, 마지막 도장 = 퇴근</b>으로 봐요.</li>
          <li>도장이 없으면 출근 {rules.start}·퇴근 {rules.end}로 봐요. 하나뿐이면 정오 전은 출근, 뒤는 퇴근으로 보고 나머지를 채워요 — <b className="text-foreground">「확인」</b> 표시된 날은 연필을 눌러 실제 시각으로 고칠 수 있어요.</li>
          <li>평일: 출근{rules.countEarly ? `(${rules.start} 전에 와도 침)` : `(${rules.start}부터)`}~{rules.end}, 점심 1시간 빼고 + 저녁은 <b className="text-foreground">{rules.eveningFrom} 뒤만</b> ({rules.end}~{rules.eveningFrom}은 안 침). 평일 공휴일은 쉬어도 8시간.</li>
          <li>주말·공휴일에 나온 날: 첫~마지막 도장 <b className="text-foreground">실제 시간</b> (점심 1시간만 빼요).</li>
          <li>월~일 한 주에 <b className="text-foreground">40시간을 넘긴 시간 = 연장</b>. 달은 <b className="text-foreground">마지막 일요일에서 끊고</b>, 그 뒤 날은 다음 달로 넘겨요.</li>
        </ul>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><Switch checked={rules.countEarly} onCheckedChange={(v) => setRule({ countEarly: v })} />{rules.start} 전에 온 시간도 치기</label>
          <label className="flex items-center gap-2"><Switch checked={rules.holidayCredit > 0} onCheckedChange={(v) => setRule({ holidayCredit: v ? 480 : 0 })} />평일 공휴일 8시간 쳐주기</label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="이전 달"><ChevronLeft className="h-4 w-4" /></Button>
          <span className="min-w-[96px] text-center font-semibold tabular-nums">{month.replace("-", "년 ")}월</span>
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="다음 달"><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs tabular-nums">계산 기간 <b>{dotDate(range.from)}({dowOf(range.from)}) ~ {dotDate(range.to)}({dowOf(range.to)})</b></span>
        <Segmented<"all" | (typeof BRANCHES)[number]> label="지점" value={branch} onChange={setBranch} options={[{ value: "all", label: "전체" }, ...BRANCHES.map((b) => ({ value: b, label: b }))]} />
        <Segmented<"calc" | "sheet"> label="보기" value={view} onChange={setView} options={[{ value: "calc", label: "연장 계산" }, { value: "sheet", label: "시트와 다른 날" }]} />
        {latest && <span className="text-xs text-muted-foreground ml-auto">마지막 기록 {latest}</span>}
      </div>

      {isLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />불러오는 중…</p>
        : view === "sheet" ? <SheetCompare people={people} from={range.from} to={range.to} fixesByName={fixesByName} />
        : !shown.length ? (
          <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            이 달 지문 기록이 없어요. 「지문 기록 올리기」로 출퇴근기에서 내려받은 엑셀(장흥·강진)을 올려 주세요.
          </p>
        ) : (
          <div className="space-y-3">
            {shown.map((p) => (
              <div key={p.name} className="rounded-2xl border bg-card">
                <button type="button" className="w-full flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left" onClick={() => setOpen(open === p.name ? null : p.name)}>
                  <span className="font-bold">{p.name}</span>
                  <span className="text-xs text-muted-foreground">{p.branches.join("·")}</span>
                  <span className="text-sm tabular-nums">근무 {hoursText(p.total)}</span>
                  <span className="text-sm tabular-nums text-muted-foreground">저녁 {hoursText(p.evening)}</span>
                  {p.checks > 0 && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">확인 필요 {p.checks}일</span>}
                  {p.fixed > 0 && <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-700 dark:text-sky-300">고친 날 {p.fixed}일</span>}
                  <span className={cn("ml-auto text-sm font-bold tabular-nums", p.overtime > 0 ? "text-primary" : "text-muted-foreground")}>연장 {hoursText(p.overtime)}</span>
                  {open === p.name ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                </button>
                <div className="border-t overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead className="text-xs text-muted-foreground">
                      <tr><th className="px-3 py-1.5 text-left font-medium">주</th><th className="px-3 py-1.5 text-right font-medium">근무</th><th className="hidden sm:table-cell px-3 py-1.5 text-right font-medium">저녁</th><th className="px-3 py-1.5 text-right font-medium">연장</th></tr>
                    </thead>
                    <tbody>
                      {p.weeks.map((w) => (
                        <Fragment key={w.monday}>
                          <tr className="border-t">
                            <td className="px-3 py-1.5 tabular-nums">{w.monday.slice(5)} ~ {w.sunday.slice(5)}{w.noDataDays ? <span className="ml-1 text-[11px] text-amber-700 dark:text-amber-300">자료 없는 평일 {w.noDataDays}일(8시간으로 봄)</span> : null}{w.laterDays ? <span className="ml-1 text-[11px] text-muted-foreground">{w.laterDays}일은 아직 안 올림</span> : null}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{hoursText(w.total)}</td>
                            <td className="hidden sm:table-cell px-3 py-1.5 text-right tabular-nums whitespace-nowrap text-muted-foreground">{hoursText(w.evening)}</td>
                            <td className={cn("px-3 py-1.5 text-right tabular-nums whitespace-nowrap font-semibold", w.overtime > 0 ? "text-primary" : "text-muted-foreground")}>{hoursText(w.overtime)}</td>
                          </tr>
                          {open === p.name && w.days.map((d) => (
                            <tr key={d.date} className={cn("text-xs", d.kind !== "work" && "bg-muted/40", d.later && "opacity-50")}>
                              <td className="pl-6 pr-3 py-1 tabular-nums">
                                <span className="whitespace-nowrap">{d.date.slice(5)} ({dowOf(d.date)})</span>{" "}
                                <DayStamps d={d} />
                              </td>
                              <td className="px-3 py-1 text-right tabular-nums whitespace-nowrap">{d.total ? hoursText(d.total) : "-"}</td>
                              <td className="hidden sm:table-cell px-3 py-1 text-right tabular-nums whitespace-nowrap text-muted-foreground">{d.evening ? hoursText(d.evening) : ""}</td>
                              <td className="px-2 py-0.5 text-right">
                                {!d.later && (
                                  <Button variant="ghost" size="icon" className={cn("h-7 w-7", needsCheck(d) ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}
                                    aria-label={`${d.date} 출근·퇴근 고치기`} onClick={() => setFixing({ name: p.name, d })}>
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            {quiet.length > 0 && <p className="text-xs text-muted-foreground">이 달 도장을 한 번도 안 찍은 사람: {quiet.map((p) => p.name).join(", ")} (계산에서 뺐어요)</p>}
          </div>
        )}

      <FixDayDialog target={fixing} onClose={() => setFixing(null)} />

      <Dialog open={!!pending} onOpenChange={(v) => !v && setPending(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>지문 기록 저장</DialogTitle>
            <DialogDescription>파일마다 지점을 확인해 주세요. 같은 사람·지점·날짜는 새 파일 기록으로 바뀌어요.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {(pending ?? []).map((p, i) => (
              <div key={p.file + i} className="rounded-xl border p-3 space-y-2">
                <p className="text-sm font-medium truncate">{p.file}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {p.sheet.from} ~ {p.sheet.to} · {p.sheet.people.length}명 (도장 찍은 사람 {p.sheet.people.filter((x) => hasAnyStamp(x.days)).length}명)
                </p>
                <p className="text-xs text-muted-foreground truncate">{p.sheet.people.filter((x) => hasAnyStamp(x.days)).map((x) => x.name).join(", ")}</p>
                <div className="flex gap-1.5">
                  {BRANCHES.map((b) => (
                    <Button key={b} size="sm" variant={p.branch === b ? "default" : "outline"} className="h-8"
                      onClick={() => setPending((list) => (list ?? []).map((x, j) => (j === i ? { ...x, branch: b } : x)))}>{b}</Button>
                  ))}
                  {!p.branch && <span className="self-center text-xs text-amber-700 dark:text-amber-300">지점을 골라 주세요</span>}
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>취소</Button>
            <Button onClick={() => pending && save.mutate(pending)} disabled={save.isPending || !pending?.length}>
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
