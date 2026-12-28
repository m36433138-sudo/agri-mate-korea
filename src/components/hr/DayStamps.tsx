import { cn } from "@/lib/utils";
import type { FpDay } from "@/lib/fingerprintAttendance";
import { needsCheck } from "@/lib/fingerprintPeople";

/** 하루 줄: 찍힌 도장과 인정한 시간 (도장 두 개가 그대로 인정이면 한 번만 쓴다) */
export function DayStamps({ d }: { d: FpDay }) {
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
