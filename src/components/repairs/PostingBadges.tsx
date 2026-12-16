import { Check } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  POSTING_LABEL,
  postedByText,
  postingState,
  type PostingRow,
  type PostingSystem,
} from "@/lib/repairPosting";

/** 기표 배지 하나: 천년경영 또는 YDS. 눌러서 바꾸고, 한 사람 이름·날을 작게 붙인다 */
export function PostingBadge({ sys, row, disabled, onToggle }: {
  sys: PostingSystem;
  row: PostingRow;
  disabled?: boolean;
  onToggle: (sys: PostingSystem, value: boolean) => void;
}) {
  const s = postingState(row, sys);
  const label = POSTING_LABEL[sys];
  const who = s.done ? postedByText(s) : "";
  const text = s.done ? label : s.needed ? `${label} 미기표` : `${label} 해당없음`;
  const title = s.done
    ? `${label} 기표완료${who ? ` (${who})` : ""} · 눌러서 미기표로 바꾸기`
    : s.needed
      ? `눌러서 ${label} 기표완료로 바꾸기`
      : `${label}에 안 올리는 기계예요 (얀마 기계만). 올렸으면 눌러서 기표완료로 바꾸기`;
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onToggle(sys, !s.done); }}
        disabled={disabled}
        aria-pressed={s.done}
        title={title}
        className={cn(
          "inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-50 shrink-0",
          s.done
            ? "bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400"
            : s.needed
              ? "bg-amber-500/15 text-amber-700 hover:bg-amber-500/20 dark:text-amber-400"
              : "bg-muted text-muted-foreground hover:bg-muted/80",
        )}
      >
        {s.done && <Check className="h-3 w-3" strokeWidth={3} />}
        {text}
      </button>
      {who && <span className="text-[11px] leading-tight text-muted-foreground whitespace-nowrap truncate">{who}</span>}
    </span>
  );
}

/** 천년경영 · YDS 두 배지 */
export function PostingBadges({ row, disabled, onToggle, className }: {
  row: PostingRow;
  disabled?: boolean;
  onToggle: (sys: PostingSystem, value: boolean) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-start gap-1", className)}>
      <PostingBadge sys="mj" row={row} disabled={disabled} onToggle={onToggle} />
      <PostingBadge sys="yds" row={row} disabled={disabled} onToggle={onToggle} />
    </div>
  );
}

/** 수리 등록·수정 창의 기표 체크 두 개. 이미 기표된 건 누가 언제 했는지 작게 보여 준다 */
export function PostingChecks({ idPrefix, mj, yds, onMj, onYds, saved }: {
  idPrefix: string;
  mj: boolean;
  yds: boolean;
  onMj: (v: boolean) => void;
  onYds: (v: boolean) => void;
  /** 저장돼 있던 값 (수정 창). 그대로면 한 사람·날을 붙인다 */
  saved?: PostingRow | null;
}) {
  const items: [PostingSystem, boolean, (v: boolean) => void][] = [["mj", mj, onMj], ["yds", yds, onYds]];
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {items.map(([sys, checked, set]) => {
        const s = saved ? postingState(saved, sys) : null;
        const who = s && s.done && checked ? postedByText(s) : "";
        const id = `${idPrefix}-${sys}`;
        return (
          <div key={sys} className="flex items-center gap-2">
            <Checkbox id={id} checked={checked} onCheckedChange={(v) => set(!!v)} />
            <Label htmlFor={id} className="cursor-pointer text-sm">{POSTING_LABEL[sys]} 기표 완료</Label>
            {who && <span className="text-[11px] text-muted-foreground">{who}</span>}
          </div>
        );
      })}
    </div>
  );
}
