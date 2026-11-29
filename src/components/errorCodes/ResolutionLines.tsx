import type { ErrorCodeLogRow } from "./types";

/** 에러코드 기록의 증상·원인·해결 방법·교체 부품 (해결 방법을 가장 눈에 띄게) */
export function ResolutionLines({ r }: { r: ErrorCodeLogRow }) {
  const action = r.action_taken || r.repairs?.repair_content || null;
  return (
    <div className="space-y-1">
      {r.symptom && <p className="text-sm whitespace-pre-wrap break-words"><span className="text-muted-foreground">증상 </span>{r.symptom}</p>}
      {r.cause && <p className="text-sm whitespace-pre-wrap break-words"><span className="text-muted-foreground">원인 </span>{r.cause}</p>}
      {action && (
        <p className="text-sm whitespace-pre-wrap break-words rounded-lg bg-emerald-500/15 border border-emerald-400/20 px-2.5 py-1.5">
          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{r.action_taken ? "해결 방법 " : "수리 내용 "}</span>{action}
        </p>
      )}
      {r.parts_used && <p className="text-sm break-words"><span className="text-muted-foreground">교체 부품 </span><span className="font-mono text-[13px]">{r.parts_used}</span></p>}
    </div>
  );
}
